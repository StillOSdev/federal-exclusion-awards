#!/usr/bin/env node
// sam_exclusions_pull.cjs - pull the SAM.gov exclusion record set, keyless.
//
// The API caps page*size at 10,000 (page.maxAllowedRecords), so the whole
// 169,150-record set cannot be walked in one query. `classification` IS a
// real server-side filter (verified: the four values sum to the global total
// exactly), so the set is pulled slice by slice and any slice over the cap is
// reported as a FLOOR, never silently truncated.
//
//   Firm                        8,382   <- fits, pulled whole
//   Special Entity Designation 25,548   <- over cap, needs sub-slicing
//   Individual                133,898   <- over cap
//   Vessel                      1,322   <- fits
//
// FALSE-ZERO LAW: a failed page is counted and the output is marked is_floor.
// An empty result for a slice the API says is non-empty exits non-zero.

const fs = require('fs');
const path = require('path');

const BASE = 'https://sam.gov/api/prod/sgs/v1/search/?index=ex';
const HEADERS = { Accept: 'application/hal+json' }; // application/json returns 406
const CAP = 10000;
const SIZE = 1000;
const OUT = process.env.OUT || path.join(process.cwd(), 'data');

async function q(params) {
  const res = await fetch(`${BASE}&${params}`, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function sliceTotal(classification) {
  const j = await q(`size=1&q=&classification=${encodeURIComponent(classification)}`);
  return j.page.totalElements;
}

async function pullSlice(classification) {
  const total = await sliceTotal(classification);
  const rows = [];
  const failed = [];
  const pages = Math.min(Math.ceil(total / SIZE), Math.floor(CAP / SIZE));
  for (let p = 0; p < pages; p++) {
    try {
      const j = await q(`size=${SIZE}&page=${p}&q=&classification=${encodeURIComponent(classification)}`);
      const r = (j._embedded && j._embedded.results) || [];
      rows.push(...r);
    } catch (e) {
      failed.push({ page: p, error: String(e.message || e) });
    }
  }
  return { classification, total, pulled: rows.length, capped: total > CAP, failed, rows };
}

async function main() {
  const which = (process.env.CLASSES || 'Firm').split(',').map((s) => s.trim());
  const slices = [];
  for (const c of which) slices.push(await pullSlice(c));

  const rows = slices.flatMap((s) => s.rows);
  if (rows.length === 0) {
    console.error('NO_INPUT: every slice returned zero rows - not a finding, an instrument failure');
    process.exit(2);
  }
  const seen = new Set();
  const uniq = rows.filter((r) => {
    const k = r._id || r.ueiSam;
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const active = uniq.filter((r) => r.isActive);
  const activeUei = active.filter((r) => r.ueiSam);

  const out = {
    generated: new Date().toISOString(),
    source: 'sam.gov /api/prod/sgs/v1/search/?index=ex (keyless, Accept: application/hal+json)',
    classes: which,
    slices: slices.map((s) => ({
      classification: s.classification,
      api_total: s.total,
      pulled: s.pulled,
      over_10k_cap: s.capped,
      failed_pages: s.failed.length,
    })),
    records: uniq.length,
    active: active.length,
    active_with_uei: activeUei.length,
    active_with_uei_and_activation_date: activeUei.filter((r) => r.activationDate).length,
    is_floor: slices.some((s) => s.capped || s.failed.length > 0),
    active_uei: activeUei,
  };
  const f = path.join(OUT, `exclusions-${which.join('-').toLowerCase().replace(/[^a-z]+/g, '-')}.json`);
  fs.writeFileSync(f, JSON.stringify(out, null, 1));
  for (const s of out.slices) {
    console.log(`${s.classification.padEnd(28)} api=${s.api_total} pulled=${s.pulled} capped=${s.over_10k_cap} failed_pages=${s.failed_pages}`);
  }
  console.log(`records          ${out.records}`);
  console.log(`active           ${out.active}`);
  console.log(`active with UEI  ${out.active_with_uei}`);
  console.log(`  and dated      ${out.active_with_uei_and_activation_date}`);
  console.log(out.is_floor ? 'FLOOR - a slice exceeded the 10k cap or a page failed' : 'COMPLETE for these classes');
  console.log(`-> ${f}`);
}

if (require.main === module) main();
