#!/usr/bin/env node
// verify.cjs - re-derive every headline number in the README from the shipped
// dataset, and exit non-zero if any of them is wrong.
//
// This exists so a reader does not have to trust the README. The claims are
// asserted here against data/awards-after-exclusion.json, so `npm run verify`
// is the whole audit.

const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data', 'awards-after-exclusion.json');
const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));

const amt = (x) => parseFloat(x.obligated || '0') || 0;
const uniq = (rows) => new Set(rows.map((r) => r.uei)).size;
const sum = (rows) => Math.round(rows.reduce((s, r) => s + amt(r), 0));

// EPA Clean Air / Clean Water Act listings bar contracts for work performed AT
// A LISTED FACILITY, not the whole entity. They are NOT entity-wide debarments
// and are excluded from every headline. See CONTROLS.md.
const entityWide = d.hits.filter((h) => !h.epa_facility_listing);
const newOrders = entityWide.filter((h) => h.kind === 'NEW_AWARD');
const sameAgency = newOrders.filter((h) => h.same_agency_bought);
const past30 = newOrders.filter((h) => h.days_after_exclusion > 30);
const moneyMods = entityWide.filter((h) => h.kind === 'MODIFICATION' && amt(h) > 0);

const epaNew = d.hits.filter((h) => h.epa_facility_listing && h.kind === 'NEW_AWARD');

const claims = [
  ['exclusions scanned', d.scanned, 6944],
  ['fpds contract actions read', d.fpds_actions_read, 48635],
  ['fetch errors', d.errors, 0],
  ['duplicate transactions dropped', d.duplicate_transactions_dropped, 1201],
  ['firms paid while excluded', uniq(newOrders), 17],
  ['new orders while excluded', newOrders.length, 55],
  ['usd of new orders', sum(newOrders), 454954],
  ['orders placed by the excluding agency', sameAgency.length, 34],
  ['usd placed by the excluding agency', sum(sameAgency), 187707],
  ['orders landed 30+ days after exclusion', past30.length, 38],
  ['usd landed 30+ days after exclusion', sum(past30), 251515],
  ['modifications adding money', moneyMods.length, 20],
  ['usd added by modification', sum(moneyMods), 10429397],
  ['EPA facility-listed rows held out', epaNew.length, 93],
];

let bad = 0;
for (const [label, got, want] of claims) {
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label.padEnd(40)} ${got}${ok ? '' : `  expected ${want}`}`);
}

// the single named case the README leads with
const jaynoon = newOrders.filter((h) => h.uei === 'VZLQJKQB5JJ5');
const firstLag = Math.min(...jaynoon.map((h) => h.days_after_exclusion));
const jOk = jaynoon.length === 14 && firstLag === 1 && sum(jaynoon) === 113731;
if (!jOk) bad++;
console.log(`${jOk ? 'OK  ' : 'FAIL'} ${'Jaynoon: 14 orders, +1 day, $113,731'.padEnd(40)} ${jaynoon.length}/${firstLag}/${sum(jaynoon)}`);

// the dataset must never silently claim completeness it does not have
const floorOk = d.is_floor === true;
if (!floorOk) bad++;
console.log(`${floorOk ? 'OK  ' : 'FAIL'} ${'reported as a FLOOR, not a total'.padEnd(40)} ${d.is_floor}`);

console.log('');
console.log(bad === 0 ? 'ALL CLAIMS VERIFIED against the shipped dataset' : `${bad} CLAIM(S) DO NOT MATCH THE DATA`);
process.exit(bad === 0 ? 0 : 1);
