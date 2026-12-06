#!/usr/bin/env node
// debarred_award_join.cjs - does one federal agency still award money to an
// entity another federal agency has ACTIVELY excluded?
//
// Side one: SAM.gov exclusions (keyless, Accept: application/hal+json),
//           already pulled to state/sam-exclusions/active-uei.json.
// Side two: FPDS-NG ATOM feed (keyless GET). USAspending's POST search is
//           403 Access Denied from this box; FPDS answers the same question
//           for CONTRACTS and carries the UEI in the payload, so the join is
//           identifier-exact and no name matching is involved.
//
// CONTROLS, per the handoff:
//   - an action only counts if signedDate is AFTER activationDate and, when a
//     terminationDate exists, BEFORE it.
//   - a MODIFICATION of a contract signed before the exclusion is a different
//     act from a NEW award to an excluded firm. Both are kept, split, never
//     merged into one number.
//   - FALSE-ZERO LAW: any UEI whose fetch failed is counted and reported. A
//     run with errors reports a FLOOR, never a zero.
//
// Scope honesty: FPDS is CONTRACTS ONLY. Grants/loans (FAADS, usaspending
// assistance) are NOT in this feed, so a zero here is not a zero of federal
// money - it is a zero of contract actions.

const fs = require('fs');
const path = require('path');

const ROOT = process.env.ROOT || process.cwd();
const IN = process.env.EXCLUSIONS || path.join(ROOT, 'data/exclusions-firm-vessel.json');
const OUTDIR = path.join(ROOT, 'data');
const FEED = 'https://www.fpds.gov/ezsearch/FEEDS/ATOM?FEEDNAME=PUBLIC';
const PAGE = 10; // ATOM page size is fixed at 10
// A UEI that fills all MAX_PAGES is reported truncated, which makes the whole
// run a floor. 97 of 8,382 did at 30 pages, so the ceiling is raisable rather
// than inherent - it is an env knob so the floor can be closed by re-running
// the named offenders instead of re-pulling everything.
const MAX_PAGES = Number(process.env.MAX_PAGES || 30);
const CONCURRENCY = 4;

function tag(xml, name) {
  const m = xml.match(new RegExp(`<ns1:${name}>([^<]*)</ns1:${name}>`));
  return m ? m[1].trim() : null;
}
// several FPDS elements carry the human-readable value in an ATTRIBUTE, not
// the text node - contractingOfficeAgencyID name=, departmentName=,
// contractActionType description=. Reading the text node alone returns a bare
// code and loses which agency actually bought.
function attr(xml, name, which) {
  const m = xml.match(new RegExp(`<ns1:${name}\\b([^>]*)>`));
  if (!m) return null;
  const a = m[1].match(new RegExp(`${which}="([^"]*)"`));
  return a ? a[1] : null;
}
function allEntries(xml) {
  const out = [];
  const re = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

async function fetchPage(uei, start) {
  const url = `${FEED}&q=VENDOR_UEI%3A%22${encodeURIComponent(uei)}%22&start=${start}`;
  const res = await fetch(url, { headers: { Accept: 'application/atom+xml' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function parseEntry(frag) {
  const piid = tag(frag, 'PIID');
  const mod = tag(frag, 'modNumber');
  const idv = tag(frag, 'referencedIDVPIID');
  return {
    piid,
    mod_number: mod,
    transaction_number: tag(frag, 'transactionNumber'),
    idv_piid: idv,
    signed_date: (tag(frag, 'signedDate') || '').slice(0, 10) || null,
    effective_date: (tag(frag, 'effectiveDate') || '').slice(0, 10) || null,
    obligated: tag(frag, 'obligatedAmount'),
    total_obligated: tag(frag, 'totalObligatedAmount'),
    action_type: attr(frag, 'contractActionType', 'description') || tag(frag, 'contractActionType'),
    buying_department: attr(frag, 'contractingOfficeAgencyID', 'departmentName'),
    buying_agency: attr(frag, 'contractingOfficeAgencyID', 'name'),
    funding_agency: attr(frag, 'fundingRequestingAgencyID', 'name'),
    contracting_office: tag(frag, 'contractingOfficeID'),
    description: tag(frag, 'descriptionOfContractRequirement'),
    uei_in_award: tag(frag, 'UEI'),
    uei_name: tag(frag, 'UEILegalBusinessName'),
    // a mod number other than 0/empty means this action amends an existing
    // contract. FPDS writes '0' or 'P00001'-style values.
    is_modification: !!(mod && !/^0+$/.test(mod)),
  };
}

async function awardsFor(uei) {
  const rows = [];
  // the feed returns the same transaction more than once across pages; a
  // contract action is identified by PIID + mod + transaction number, so
  // anything repeating that triple is one action, not two.
  const seen = new Set();
  let dupes = 0;
  for (let p = 0; p < MAX_PAGES; p++) {
    const xml = await fetchPage(uei, p * PAGE);
    const ents = allEntries(xml);
    for (const e of ents) {
      const r = parseEntry(e);
      const k = `${r.piid}|${r.mod_number}|${r.transaction_number}|${r.signed_date}`;
      if (seen.has(k)) { dupes++; continue; }
      seen.add(k);
      rows.push(r);
    }
    if (ents.length < PAGE) return { rows, truncated: false, dupes };
  }
  return { rows, truncated: true, dupes };
}

function inWindow(signed, activation, termination) {
  if (!signed || !activation) return false;
  if (signed <= activation) return false;
  if (termination && signed >= termination) return false;
  return true;
}

// A zero here must never be a silent instrument failure. Before reading one
// debarred UEI, prove the query shape still returns awards for a UEI that
// certainly has them. If this yields nothing, the feed or the field name
// changed and every downstream zero is meaningless.
const CONTROL_UEI = 'D1VSC7TATMG6'; // LOCKHEED MARTIN CORPORATION
async function positiveControl() {
  const xml = await fetchPage(CONTROL_UEI, 0);
  const n = allEntries(xml).length;
  const parsed = n ? parseEntry(allEntries(xml)[0]) : null;
  if (!n || !parsed.signed_date || parsed.uei_in_award !== CONTROL_UEI) {
    console.error(`CONTROL_FAILED: VENDOR_UEI query on ${CONTROL_UEI} returned ${n} usable entries - feed or field names changed, a zero would be meaningless`);
    process.exit(2);
  }
  return n;
}

async function main() {
  const limit = Number(process.env.LIMIT || 0);
  const includeOfac = process.env.INCLUDE_OFAC === '1';
  const raw = JSON.parse(fs.readFileSync(IN, 'utf8'));
  if (!raw || !Array.isArray(raw.active_uei) || raw.active_uei.length === 0) {
    console.error('NO_INPUT: active-uei.json holds no active_uei array');
    process.exit(2);
  }
  let targets = raw.active_uei.filter((r) => r.ueiSam);
  if (!includeOfac) targets = targets.filter((r) => !/OFAC/i.test(r.excludingAgency || ''));
  // only exclusions with a start date can be windowed at all
  const undated = targets.filter((r) => !r.activationDate).length;
  targets = targets.filter((r) => r.activationDate);
  if (limit) targets = targets.slice(0, limit);

  const controlEntries = await positiveControl();
  console.log(`positive control ${CONTROL_UEI} -> ${controlEntries} award actions, query shape OK`);

  const hits = [];
  const errors = [];
  let scanned = 0, actions = 0, truncated = 0, dupesDropped = 0;
  const truncatedUeis = [];

  let i = 0;
  async function worker() {
    while (i < targets.length) {
      const rec = targets[i++];
      try {
        const { rows, truncated: tr, dupes: dp } = await awardsFor(rec.ueiSam);
        scanned++;
        actions += rows.length;
        dupesDropped += dp;
        // NAME THE OFFENDERS. A bare count of 97 truncated UEIs cannot be
        // re-run; it can only be re-pulled in full. The list is what makes
        // the floor closable.
        if (tr) { truncated++; truncatedUeis.push(rec.ueiSam); }
        for (const a of rows) {
          if (!inWindow(a.signed_date, rec.activationDate, rec.terminationDate)) continue;
          hits.push({
            uei: rec.ueiSam,
            excluded_title: rec.title,
            excluding_agency: rec.excludingAgency,
            // excludingAgency is null on a real slice of records; the human
            // name is the only reliable field, so carry it or the "same
            // agency excluded it and bought from it" cut undercounts.
            excluding_agency_desc: rec.excludingAgencyDesc,
            exclusion_type: rec.exclusionType,
            classification: rec.classification && rec.classification.code,
            activation_date: rec.activationDate,
            termination_date: rec.terminationDate,
            kind: a.is_modification ? 'MODIFICATION' : 'NEW_AWARD',
            ...a,
          });
        }
      } catch (e) {
        errors.push({ uei: rec.ueiSam, error: String(e.message || e) });
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const newAwards = hits.filter((h) => h.kind === 'NEW_AWARD');
  const mods = hits.filter((h) => h.kind === 'MODIFICATION');
  const out = {
    generated: new Date().toISOString(),
    source_side_one: 'sam.gov exclusions (state/sam-exclusions/active-uei.json)',
    source_side_two: 'FPDS-NG ATOM PUBLIC feed, VENDOR_UEI exact',
    scope: 'CONTRACT ACTIONS ONLY - FPDS carries no grants or loans',
    targets: targets.length,
    scanned,
    excluded_no_activation_date: undated,
    fpds_actions_read: actions,
    duplicate_transactions_dropped: dupesDropped,
    uei_with_paging_truncated: truncated,
    max_pages_per_uei: MAX_PAGES,
    uei_truncated_list: truncatedUeis,
    errors: errors.length,
    is_floor: errors.length > 0 || truncated > 0,
    entities_with_action_in_window: new Set(hits.map((h) => h.uei)).size,
    new_awards: newAwards.length,
    modifications: mods.length,
    hits,
    error_detail: errors.slice(0, 50),
  };
  const outFile = path.join(OUTDIR, process.env.OUTNAME || 'awards-after-exclusion.json');
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1));

  console.log(`targets          ${out.targets}`);
  console.log(`scanned          ${out.scanned}`);
  console.log(`fpds actions     ${out.fpds_actions_read}`);
  console.log(`errors           ${out.errors}`);
  console.log(`truncated UEIs   ${out.uei_with_paging_truncated}`);
  console.log(`entities hit     ${out.entities_with_action_in_window}`);
  console.log(`NEW awards       ${out.new_awards}`);
  console.log(`modifications    ${out.modifications}`);
  console.log(out.is_floor ? 'FLOOR - some reads failed or paged out' : 'COMPLETE for this slice');
  console.log(`-> ${outFile}`);
}

if (require.main === module) main();

// exported so the test suite can exercise the pure logic without a network
module.exports = { tag, attr, allEntries, parseEntry, inWindow, CONTROL_UEI };
