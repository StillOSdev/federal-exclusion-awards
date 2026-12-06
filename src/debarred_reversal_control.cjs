#!/usr/bin/env node
// debarred_reversal_control.cjs - THE CONTROL THAT WAS MISSING.
//
// An order placed with an excluded firm and then DEOBLIGATED is the agency
// CATCHING ITSELF, not the agency paying a debarred firm. The in-window join
// only ever looked forward from the exclusion date, so it could not see the
// reversal that came later.
//
// Found by hand-verifying two named cases: both Jaynoon Logistics orders
// checked carried a mod P00001 on 2026-08-19 reversing the full amount, and
// ATI's $1.9M "new money" modification repeats the base award's exact figure,
// which is an FPDS re-report and not a second payment.
//
// This pulls the ENTIRE action history of every PIID touched by a hit - every
// mod, before and after the exclusion - and computes:
//   net_obligated        sum of every action on that contract
//   reversed_in_full     a later action cancels the in-window amount exactly
//   amount_repeats_base  an in-window mod repeats the base award figure, i.e.
//                        an FPDS correction rather than new money
//
// Nothing here is reported as a payment to a debarred firm unless the money
// stayed.

const fs = require('fs');
const path = require('path');

const FEED = 'https://www.fpds.gov/ezsearch/FEEDS/ATOM?FEEDNAME=PUBLIC';
const IN = process.env.HITS || require('path').join(__dirname,'..','data','awards-after-exclusion.json');
const OUT = process.env.OUT || require('path').join(__dirname,'..','data','reversal-control.json');
const CSV = process.env.CSV || require('path').join(__dirname,'..','data','new-orders-while-excluded.csv');
const CONCURRENCY = 4;
const MAX_PAGES = 20;

const num = (v) => (v == null ? 0 : parseFloat(v) || 0);
function tag(x, n) { const m = x.match(new RegExp(`<ns1:${n}>([^<]*)</ns1:${n}>`)); return m ? m[1].trim() : null; }
function entries(x) { return x.match(/<entry>[\s\S]*?<\/entry>/g) || []; }

async function historyFor(piid) {
  const rows = [];
  const seen = new Set();
  for (let p = 0; p < MAX_PAGES; p++) {
    const res = await fetch(`${FEED}&q=PIID%3A%22${encodeURIComponent(piid)}%22&start=${p * 10}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const es = entries(xml);
    for (const e of es) {
      const r = {
        piid,
        mod: tag(e, 'modNumber'),
        txn: tag(e, 'transactionNumber'),
        signed: (tag(e, 'signedDate') || '').slice(0, 10),
        obligated: num(tag(e, 'obligatedAmount')),
        uei: tag(e, 'UEI'),
      };
      const k = `${r.mod}|${r.txn}|${r.signed}`;
      if (seen.has(k)) continue;
      seen.add(k);
      rows.push(r);
    }
    if (es.length < 10) break;
  }
  return rows;
}

// THE FOUR DERIVED FIELDS. These were hand-added to the dataset once and had
// NO producer anywhere on the box, so the verifier was re-asserting README
// numbers against a hand-edited file - it could not have caught a typed one.
// Each formula below was re-derived against the 1,150-row shipped dataset and
// matched it 1,150 of 1,150 before this became the producer.
function enrich(h) {
  return {
    ...h,
    // EPA Clean Air / Clean Water listings bar work AT A LISTED FACILITY, not
    // the entity. Held out of every headline. CONTROLS.md control 1.
    epa_facility_listing: h.excluding_agency === 'EPA',
    excluding_agency_name: h.excluding_agency_name || h.excluding_agency_desc || null,
    days_after_exclusion:
      h.signed_date && h.activation_date
        ? Math.round((new Date(h.signed_date) - new Date(h.activation_date)) / 864e5)
        : null,
  };
}
// excluding_agency is null on a real slice of records, so the match is on the
// human name. A null name can never match, which UNDERcounts - the safe side.
function sameAgencyBought(h) {
  const a = h.excluding_agency_name, b = h.buying_agency;
  return !!(a && b && a.trim().toUpperCase() === b.trim().toUpperCase());
}

function selfTest() {
  let bad = 0;
  const t = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
  };
  const e = enrich({ excluding_agency: 'EPA', excluding_agency_desc: 'ENVIRONMENTAL PROTECTION AGENCY', activation_date: '2024-04-09', signed_date: '2025-07-30' });
  t('EPA rows are flagged as facility-scoped', e.epa_facility_listing, true);
  t('a non-EPA row is not', enrich({ excluding_agency: 'ICE' }).epa_facility_listing, false);
  t('the agency name carries over from desc', e.excluding_agency_name, 'ENVIRONMENTAL PROTECTION AGENCY');
  t('days after exclusion is signed minus activation', e.days_after_exclusion, 477);
  t('a missing date yields null, never 0', enrich({ signed_date: '2025-01-01' }).days_after_exclusion, null);
  t('same agency matches case- and space-insensitively', sameAgencyBought({ excluding_agency_name: ' ice ', buying_agency: 'ICE' }), true);
  t('a null agency name never matches', sameAgencyBought({ excluding_agency_name: null, buying_agency: 'ICE' }), false);
  t('a different buyer does not match', sameAgencyBought({ excluding_agency_name: 'TSA', buying_agency: 'FEDERAL ACQUISITION SERVICE' }), false);
  // the control classes themselves
  t('a later action cancelling the exact amount is a reversal',
    classify({ uei: 'U', piid: 'P', mod_number: 'P00001', signed_date: '2026-01-01', obligated: '100' },
      [{ uei: 'U', mod: '0', signed: '2025-01-01', obligated: 50 }, { uei: 'U', mod: 'P00001', signed: '2026-01-01', obligated: 100 }, { uei: 'U', mod: 'P00002', signed: '2026-02-01', obligated: -100 }]).control,
    'REVERSED_IN_FULL');
  t('a mod repeating the base figure is an FPDS re-report',
    classify({ uei: 'U', piid: 'P', mod_number: 'P00001', signed_date: '2026-01-01', obligated: '500' },
      [{ uei: 'U', mod: '0', signed: '2025-01-01', obligated: 500 }, { uei: 'U', mod: 'P00001', signed: '2026-01-01', obligated: 500 }]).control,
    'REPEATS_BASE_AWARD_FIGURE');
  t('money that stayed is the only headline class',
    classify({ uei: 'U', piid: 'P', mod_number: '0', signed_date: '2026-01-01', obligated: '100' },
      [{ uei: 'U', mod: '0', signed: '2026-01-01', obligated: 100 }]).control,
    'MONEY_STAYED');
  t('a failed history read is UNVERIFIED, never MONEY_STAYED',
    classify({ uei: 'U', piid: 'P', obligated: '100' }, null).control, 'UNVERIFIED_FETCH_FAILED');
  console.log('');
  console.log(bad === 0 ? 'SELFTEST PASS' : `SELFTEST FAIL - ${bad}`);
  process.exit(bad === 0 ? 0 : 1);
}

// The CSV is the copy a reader opens in a spreadsheet, so it must be generated
// from the same rows as the JSON - it had no producer either.
// EPA rows are CARRIED and labelled NOT_CONTROLLED_EPA rather than dropped: a
// row missing from the file reads as a row that does not exist.
const CSV_COLS = ['uei', 'firm', 'excluding_agency', 'exclusion_type', 'activation_date',
  'termination_date', 'epa_facility_listing', 'signed_date', 'days_after_exclusion', 'piid',
  'mod_number', 'action_type', 'buying_agency', 'same_agency_bought', 'obligated_usd',
  'control', 'contract_net_obligated', 'reversed_on', 'description'];
function newOrderCsv(hits) {
  // collapse whitespace runs: FPDS description text carries fixed-width
  // padding that turns a spreadsheet cell into a wall.
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""').replace(/\s+/g, ' ').trim()}"`;
  const lines = [CSV_COLS.join(',')];
  for (const h of hits.filter((x) => x.kind === 'NEW_AWARD')) {
    lines.push([
      // the firm name is SAM's, from the exclusion record - FPDS's uei_name is
      // the vendor name as the buyer typed it and disagrees on real rows
      h.uei, h.excluded_title || h.uei_name, h.excluding_agency_name, h.exclusion_type,
      h.activation_date, h.termination_date, h.epa_facility_listing, h.signed_date,
      h.days_after_exclusion, h.piid, h.mod_number, h.action_type, h.buying_agency,
      h.same_agency_bought, num(h.obligated).toFixed(2),
      h.epa_facility_listing ? 'NOT_CONTROLLED_EPA' : h.control,
      h.contract_net_obligated == null ? '' : h.contract_net_obligated,
      h.reversed_on, h.description,
    ].map(q).join(','));
  }
  return lines.join('\n') + '\n';
}

function classify(h, rows) {
  if (!rows) return { ...h, control: 'UNVERIFIED_FETCH_FAILED' };
  const mine = rows.filter((r) => r.uei === h.uei);
  const net = mine.reduce((s, r) => s + r.obligated, 0);
  const base = mine.find((r) => /^0+$/.test(r.mod || ''));
  const inWindowAmt = num(h.obligated);
  // a later action that cancels this exact amount
  const reversal = mine.find((r) => r.signed > h.signed_date && Math.abs(r.obligated + inWindowAmt) < 0.005 && inWindowAmt !== 0);
  const repeatsBase = !!(base && base.mod !== h.mod_number && Math.abs(base.obligated - inWindowAmt) < 0.005 && inWindowAmt !== 0);
  let control = 'MONEY_STAYED';
  if (reversal) control = 'REVERSED_IN_FULL';
  else if (repeatsBase) control = 'REPEATS_BASE_AWARD_FIGURE';
  else if (net <= 0) control = 'CONTRACT_NET_ZERO_OR_NEGATIVE';
  return {
    ...h,
    control,
    contract_net_obligated: Math.round(net * 100) / 100,
    contract_action_count: mine.length,
    reversed_on: reversal ? reversal.signed : null,
    reversed_by_mod: reversal ? reversal.mod : null,
  };
}

async function main() {
  const src = JSON.parse(fs.readFileSync(IN, 'utf8'));
  if (!src || !Array.isArray(src.hits) || src.hits.length === 0) {
    console.error('NO_INPUT: the join output holds no hits array');
    process.exit(2);
  }
  // enrich EVERY row first - the EPA cut and the agency cut are read off these
  src.hits = src.hits.map(enrich).map((h) => ({ ...h, same_agency_bought: sameAgencyBought(h) }));
  // the rows that carry a headline: non-EPA new orders, and non-EPA
  // modifications that ADD money. A mod that removes money cannot be a payment.
  const headline = (h) => !h.epa_facility_listing
    && (h.kind === 'NEW_AWARD' || (h.kind === 'MODIFICATION' && num(h.obligated) > 0));
  const rowIndex = src.hits.map((h, n) => (headline(h) ? n : -1)).filter((n) => n >= 0);
  const hits = rowIndex.map((n) => src.hits[n]);
  const piids = [...new Set(hits.map((h) => h.piid).filter(Boolean))];
  if (piids.length === 0) { console.error('NO_INPUT: no PIIDs to control'); process.exit(2); }

  const hist = {};
  const errors = [];
  let i = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (i < piids.length) {
      const p = piids[i++];
      try { hist[p] = await historyFor(p); } catch (e) { errors.push({ piid: p, error: String(e.message || e) }); }
    }
  }));

  const judged = hits.map((h) => classify(h, hist[h.piid]));

  // Write the verdicts back onto the dataset the verifier reads, so a headline
  // number is never a figure typed into a file by hand.
  // BY ROW INDEX, never by field key: one firm can carry TWO exclusion records
  // under one UEI, so a uei|piid|mod key collapsed two rows and overwrote one
  // row's excluded_title with the other's. Caught by diffing the rebuild
  // against the shipped dataset - 2 rows, which is exactly why that diff ran.
  judged.forEach((j, n) => { src.hits[rowIndex[n]] = j; });

  const sum = (a) => Math.round(a.reduce((s, x) => s + num(x.obligated), 0));
  const orders = judged.filter((x) => x.kind === 'NEW_AWARD');
  const mods = judged.filter((x) => x.kind === 'MODIFICATION');
  const og = (c) => orders.filter((x) => x.control === c);
  const mg = (c) => mods.filter((x) => x.control === c);
  const stayed = og('MONEY_STAYED');
  const modStayed = mg('MONEY_STAYED');
  src.reversal_control = {
    applied_to: 'every non-EPA new order and every money-adding non-EPA modification',
    new_orders_in: orders.length,
    new_orders_usd_in: sum(orders),
    new_orders_reversed_in_full: { orders: og('REVERSED_IN_FULL').length, usd: sum(og('REVERSED_IN_FULL')) },
    new_orders_net_zero_or_negative: { orders: og('CONTRACT_NET_ZERO_OR_NEGATIVE').length, usd: sum(og('CONTRACT_NET_ZERO_OR_NEGATIVE')) },
    new_orders_money_stayed: { orders: stayed.length, firms: new Set(stayed.map((x) => x.uei)).size, usd: sum(stayed) },
    mods_money_stayed: { mods: modStayed.length, firms: new Set(modStayed.map((x) => x.uei)).size, usd: sum(modStayed) },
    mods_repeats_base_award_figure: { mods: mg('REPEATS_BASE_AWARD_FIGURE').length, usd: sum(mg('REPEATS_BASE_AWARD_FIGURE')) },
    mods_reversed: { mods: mg('REVERSED_IN_FULL').length, usd: sum(mg('REVERSED_IN_FULL')) },
  };
  // a fetch failure anywhere keeps the dataset a FLOOR
  if (errors.length > 0 || judged.some((x) => x.control === 'UNVERIFIED_FETCH_FAILED')) src.is_floor = true;
  if (!process.env.NO_WRITEBACK) {
    fs.writeFileSync(IN, JSON.stringify(src, null, 1));
    fs.writeFileSync(CSV, newOrderCsv(src.hits));
  }

  const g = (c) => judged.filter((x) => x.control === c);
  const out = {
    generated: new Date().toISOString(),
    control: 'reversal and re-report control over every non-EPA new order',
    piids_checked: piids.length,
    fetch_errors: errors.length,
    is_floor: errors.length > 0,
    orders_in: hits.length,
    usd_in: sum(hits),
    reversed_in_full: { orders: g('REVERSED_IN_FULL').length, usd: sum(g('REVERSED_IN_FULL')) },
    repeats_base_award_figure: { orders: g('REPEATS_BASE_AWARD_FIGURE').length, usd: sum(g('REPEATS_BASE_AWARD_FIGURE')) },
    contract_net_zero_or_negative: { orders: g('CONTRACT_NET_ZERO_OR_NEGATIVE').length, usd: sum(g('CONTRACT_NET_ZERO_OR_NEGATIVE')) },
    unverified: g('UNVERIFIED_FETCH_FAILED').length,
    // scoped explicitly: a bare "money_stayed" over orders AND mods together
    // read as a new-order figure once, which is the one number this file exists
    // to keep honest.
    money_stayed_all_actions: { actions: g('MONEY_STAYED').length, firms: new Set(g('MONEY_STAYED').map((x) => x.uei)).size, usd: sum(g('MONEY_STAYED')) },
    money_stayed_new_orders: { orders: stayed.length, firms: new Set(stayed.map((x) => x.uei)).size, usd: sum(stayed) },
    money_stayed_modifications: { mods: modStayed.length, firms: new Set(modStayed.map((x) => x.uei)).size, usd: sum(modStayed) },
    orders: judged,
    error_detail: errors,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

  console.log(`piids checked              ${out.piids_checked}  errors ${out.fetch_errors}`);
  console.log(`actions in (orders + mods) ${out.orders_in}  $${out.usd_in}`);
  console.log(`REVERSED IN FULL           ${out.reversed_in_full.orders}  $${out.reversed_in_full.usd}`);
  console.log(`repeats base award figure  ${out.repeats_base_award_figure.orders}  $${out.repeats_base_award_figure.usd}`);
  console.log(`contract net <= 0          ${out.contract_net_zero_or_negative.orders}  $${out.contract_net_zero_or_negative.usd}`);
  console.log(`unverified                 ${out.unverified}`);
  console.log(`MONEY STAYED, all actions  ${out.money_stayed_all_actions.actions}, ${out.money_stayed_all_actions.firms} firms, $${out.money_stayed_all_actions.usd}`);
  const rc = src.reversal_control;
  console.log(`  of which NEW ORDERS      ${rc.new_orders_money_stayed.orders} orders, ${rc.new_orders_money_stayed.firms} firms, $${rc.new_orders_money_stayed.usd}`);
  console.log(`  of which MODIFICATIONS   ${rc.mods_money_stayed.mods} mods, ${rc.mods_money_stayed.firms} firms, $${rc.mods_money_stayed.usd}`);
  console.log(`-> ${OUT}`);
  console.log(`-> ${IN} (verdicts written back)`);
}

if (require.main === module) {
  if (process.argv.includes('--self-test')) selfTest();
  else main();
}
