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

async function main() {
  const src = JSON.parse(fs.readFileSync(IN, 'utf8'));
  // only the rows that actually carry a headline: new orders, non-EPA
  const hits = src.hits.filter((h) => h.kind === 'NEW_AWARD' && h.excluding_agency !== 'EPA');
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

  const judged = hits.map((h) => {
    const rows = hist[h.piid];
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
  });

  const g = (c) => judged.filter((x) => x.control === c);
  const sum = (a) => Math.round(a.reduce((s, x) => s + num(x.obligated), 0));
  const stayed = g('MONEY_STAYED');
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
    money_stayed: { orders: stayed.length, firms: new Set(stayed.map((x) => x.uei)).size, usd: sum(stayed) },
    orders: judged,
    error_detail: errors,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

  console.log(`piids checked              ${out.piids_checked}  errors ${out.fetch_errors}`);
  console.log(`orders in                  ${out.orders_in}  $${out.usd_in}`);
  console.log(`REVERSED IN FULL           ${out.reversed_in_full.orders}  $${out.reversed_in_full.usd}`);
  console.log(`repeats base award figure  ${out.repeats_base_award_figure.orders}  $${out.repeats_base_award_figure.usd}`);
  console.log(`contract net <= 0          ${out.contract_net_zero_or_negative.orders}  $${out.contract_net_zero_or_negative.usd}`);
  console.log(`unverified                 ${out.unverified}`);
  console.log(`MONEY STAYED               ${out.money_stayed.orders} orders, ${out.money_stayed.firms} firms, $${out.money_stayed.usd}`);
  console.log(`-> ${OUT}`);
}

if (require.main === module) main();
