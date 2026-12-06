#!/usr/bin/env node
// verify.cjs - re-derive every headline number in the README from the shipped
// dataset, and exit non-zero if any of them is wrong.
//
// This exists so a reader does not have to trust the README. The claims are
// asserted here against data/awards-after-exclusion.json, so `npm run verify`
// is the whole audit.

const fs = require('fs');
const path = require('path');

const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'awards-after-exclusion.json'), 'utf8'));
const amt = (x) => parseFloat(x.obligated || '0') || 0;
const uniq = (rows) => new Set(rows.map((r) => r.uei)).size;
const sum = (rows) => Math.round(rows.reduce((s, r) => s + amt(r), 0));

// EPA Clean Air / Clean Water Act listings bar contracts for work performed AT
// A LISTED FACILITY, not the whole entity. Not entity-wide debarments, excluded
// from every headline. See CONTROLS.md control 1.
const entityWide = d.hits.filter((h) => !h.epa_facility_listing);
const newOrders = entityWide.filter((h) => h.kind === 'NEW_AWARD');

// CONTROL 5: an order placed and then deobligated is the agency catching
// itself. Only orders whose money stayed are a payment to an excluded firm.
const stayed = newOrders.filter((h) => h.control === 'MONEY_STAYED');
const reversed = newOrders.filter((h) => h.control === 'REVERSED_IN_FULL');
const netZero = newOrders.filter((h) => h.control === 'CONTRACT_NET_ZERO_OR_NEGATIVE');
const rc = d.reversal_control;

const claims = [
  // scope
  ['exclusions scanned', d.scanned, 6944],
  ['fpds contract actions read', d.fpds_actions_read, 132859],
  ['fetch errors', d.errors, 0],
  ['duplicate transactions dropped', d.duplicate_transactions_dropped, 5505],
  ['EPA facility-listed rows held out', d.hits.filter((h) => h.epa_facility_listing && h.kind === 'NEW_AWARD').length, 93],
  ['UEIs still paging out at 300 pages', d.uei_with_paging_truncated, 13],

  // orders placed, before the reversal control
  ['new orders placed while excluded', newOrders.length, 82],
  ['firms that received them', uniq(newOrders), 22],
  ['usd of orders placed', sum(newOrders), 758877],

  // the reversal control
  ['orders REVERSED in full', reversed.length, 29],
  ['usd reversed', sum(reversed), 237473],
  ['orders on a contract netting <= 0', netZero.length, 6],
  ['usd netting <= 0', sum(netZero), 112267],
  ['orders left unverified by the control', newOrders.filter((h) => h.control === 'UNVERIFIED_FETCH_FAILED').length, 0],

  // what survives it - these are the headline
  ['orders where the MONEY STAYED', stayed.length, 47],
  ['firms that kept the money', uniq(stayed), 15],
  ['usd that stayed', sum(stayed), 409138],
  ['of those, placed by the excluding agency', stayed.filter((h) => h.same_agency_bought).length, 24],
  ['usd placed by the excluding agency', sum(stayed.filter((h) => h.same_agency_bought)), 83368],
  ['of those, landed 30+ days after', stayed.filter((h) => h.days_after_exclusion > 30).length, 36],
  ['usd landed 30+ days after', sum(stayed.filter((h) => h.days_after_exclusion > 30)), 347573],

  // modifications, controlled the same way
  ['mods adding money that stayed', rc.mods_money_stayed.mods, 33],
  ['firms taking added money', rc.mods_money_stayed.firms, 15],
  ['usd added by modification', rc.mods_money_stayed.usd, 11488601],
  ['mods that only repeat the base figure', rc.mods_repeats_base_award_figure.mods, 3],
  ['usd dropped as an FPDS re-report', rc.mods_repeats_base_award_figure.usd, 1919347],
];

let bad = 0;
for (const [label, got, want] of claims) {
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label.padEnd(44)} ${got}${ok ? '' : `  expected ${want}`}`);
}

// the named case the README leads with
const jay = newOrders.filter((h) => h.uei === 'VZLQJKQB5JJ5');
const jayRev = jay.filter((h) => h.control === 'REVERSED_IN_FULL');
const firstLag = Math.min(...jay.map((h) => h.days_after_exclusion));
const lastRev = jay.map((h) => h.reversed_on).filter(Boolean).sort().pop();
const jOk = jay.length === 19 && jayRev.length === 16 && firstLag === 1 && lastRev === '2026-08-19';
if (!jOk) bad++;
console.log(`${jOk ? 'OK  ' : 'FAIL'} ${'Jaynoon: 19 orders, +1 day, 16 reversed'.padEnd(44)} ${jay.length}/${firstLag}/${jayRev.length}/${lastRev}`);

// no headline row may be uncontrolled
const allControlled = stayed.every((h) => h.control === 'MONEY_STAYED' && h.contract_net_obligated !== null);
if (!allControlled) bad++;
console.log(`${allControlled ? 'OK  ' : 'FAIL'} ${'every headline row carries its net total'.padEnd(44)} ${allControlled}`);

// the dataset must never silently claim completeness it does not have
const floorOk = d.is_floor === true;
if (!floorOk) bad++;
console.log(`${floorOk ? 'OK  ' : 'FAIL'} ${'reported as a FLOOR, not a total'.padEnd(44)} ${d.is_floor}`);

console.log('');
console.log(bad === 0 ? 'ALL CLAIMS VERIFIED against the shipped dataset' : `${bad} CLAIM(S) DO NOT MATCH THE DATA`);
process.exit(bad === 0 ? 0 : 1);
