# Paid while debarred

**15 firms the US government had actively excluded from federal contracting kept
$409,138 of new federal orders. 15 more took $11,488,601 of new money added to
contracts they already held.**

The Defense Logistics Agency debarred Jaynoon Logistics, LLC effective
2026-05-19, through 2029-05-19. DLA placed a new order with it on **2026-05-20,
the next day**, and 18 more after that. **Then, 92 days later, DLA reversed 16 of
the 19 in a single afternoon** — 2026-08-19, one deobligating modification per
order.

That reversal is the most interesting thing in this dataset, and an earlier
version of this repo did not know about it. See
[CONTROLS.md control 5](CONTROLS.md).

Every number on this page is re-derived from the shipped dataset by one command:

```
npm run verify
```

---

## What this is

Two federal systems hold the same identified entity, and only one of them knows
about the ban.

- **SAM.gov** publishes the exclusion list — who is barred, by which agency, from
  which date to which date, keyed by UEI.
- **FPDS-NG** publishes every federal contract action — who got paid, by which
  office, on which date, also keyed by UEI.

Nobody joins them. This does, on the identifier, with no name matching.

## The finding

Scope: 6,944 **actively excluded** firms and vessels carrying a UEI and an
activation date. 132,859 FPDS contract actions read. 0 fetch errors.

**Orders placed, before asking whether the money stayed:**

| | orders | firms | dollars |
|---|---|---|---|
| new orders placed while actively excluded | 82 | 22 | $758,877 |

**After the reversal control — the money is traced to the end of the contract:**

| | orders | firms | dollars |
|---|---|---|---|
| reversed in full by a later deobligation | 29 | | $237,473 |
| on a contract that nets zero or negative | 6 | | $112,267 |
| **money stayed** | **47** | **15** | **$409,138** |

Of the 47 that stayed: **24 orders, $83,368, were placed by the very agency that
excluded the firm**, and 36 orders, $347,573, landed more than 30 days after the
exclusion took effect — past any plausible data-entry lag.

**Modifications, controlled the same way:** 33 modifications added $11,488,601 of
new money to 15 excluded firms' existing contracts. The largest holder is
**NOVA DATACOM LLC** (UEI `NFN5E1XTXHM4`), excluded by the Small Business
Administration on 2011-11-02 with **no end date**, carrying $5,562,660 added by
the Defense Counterintelligence and Security Agency and the Defense Contract
Management Agency. Second is **ATI Government Solutions** (UEI `C1ZLDAS18FJ3`),
excluded by SBA 2025-10-21 to 2027-04-21, with $4,908,725 across the IRS, the
Department of Energy, the Navy and USDA. One $4.6M IRS row is a
contract-termination settlement rather than new work, and is flagged in the data
as such. A further $1,919,347 was **dropped** from that total because the
modification repeats the base award's exact figure — an FPDS re-report, not a
second payment.

**NOVA DATACOM was invisible to the first version of this dataset**, which read
at most 300 contract actions per firm. The firms with the most federal business
are exactly the firms that page out, so the read ceiling was censoring the
largest holders specifically. See [CONTROLS.md control 7](CONTROLS.md).

## The controls

Six of them, and **four changed the headline by more than fivefold**:

1. **EPA listings are facility-scoped.** 93 of 175 raw hits and $1.53M were EPA
   Clean Air / Clean Water Act listings, which bar work at a named facility, not
   the entity. The largest holder of those was **TARGET CORPORATION**. Held out.
2. **A new order and a modification are different acts.** 2,061 modifications are
   reported separately and never summed with the 82 orders.
3. **The feed repeats transactions across pages.** 5,505 duplicates dropped.
4. **`excludingAgency` is null on a real slice of records.** Using only the short
   code matches nothing at all — SAM says DLA, FPDS says DEFENSE LOGISTICS AGENCY.
5. **An order that gets deobligated is the agency catching itself.** 29 of 82
   orders, $237,473, were reversed in full. This control was added after
   hand-verifying two named cases and finding both of them wrong in the
   direction of the more alarming story.
6. **A read ceiling censors the biggest firms first.** Raising the per-firm page
   limit from 30 pages to 300 cut the number of firms still paging out from 97 to
   13, nearly tripled the actions read, and surfaced a $5.5M holder the first
   version could not see. Every number here is still a **floor**.

Full detail, including the version of this work that was deleted:
[CONTROLS.md](CONTROLS.md).

## The part that was actually hard

**USAspending is not usable from a server.** Its award search is POST-only and
Akamai returns 403 to every route, GET included. So the second side of the join
had to come from somewhere else.

**FPDS-NG's ATOM feed** answers it, keyless, and carries the UEI in the payload:

```
https://www.fpds.gov/ezsearch/FEEDS/ATOM?FEEDNAME=PUBLIC&q=VENDOR_UEI%3A%22<uei>%22&start=N
```

`VENDOR_UEI` is the working field name. `UEI` returns nothing. The documented
date-range syntax (`SIGNED_DATE`, `DATE_SIGNED`) silently returns zero rows, so
date filtering is done locally instead of being trusted to the server. Querying
by `PIID` returns a contract's whole action history, which is what makes the
reversal control possible.

**SAM.gov's exclusion API caps `page * size` at 10,000** of its 169,150 records,
which is why this join does not already exist. But `classification` is a real
server-side filter, and its four values sum to the global total exactly:

```
Firm                         8,382   fits under the cap
Vessel                       1,322   fits under the cap
Special Entity Designation  25,548   over the cap
Individual                 133,898   over the cap
```

So the universe of excluded **firms** — the only class that holds prime contracts
— is pullable complete. It also needs `Accept: application/hal+json`; plain
`application/json` is an HTTP 406.

## Reproduce it

No API keys. No credentials. Four commands. The join reads up to 3,000 contract
actions per firm and takes about 40 minutes; set MAX_PAGES lower for a faster,
shallower run.

```
npm run pull       # SAM.gov exclusions -> data/exclusions-firm-vessel.json
npm run join       # FPDS join          -> data/awards-after-exclusion.json
npm run control    # reversal control   -> data/reversal-control.json
npm run verify     # re-assert every number in this README against the data
```

`src/debarred_award_join.cjs` runs a **positive control before it reads one
excluded UEI**: it queries a UEI that certainly has awards (Lockheed Martin) and
exits 2 if the query shape stops returning them. A zero from this tool can
therefore never be a silent instrument failure.

## What this is not

- **FPDS carries contracts only.** Grants, loans and other federal assistance are
  not in it. None of these figures bound federal money, only contract actions.
- **It is a floor, not a total.** 13 UEIs still fill all 300 pages, i.e. 3,000
  contract actions, with later pages unread. Individual exclusions (133,898)
  exceed the pagination cap and are unpulled. The dataset carries
  `is_floor: true` and the verifier fails if that is ever flipped.
- **Special Entity Designation is pulled complete and found nothing.** All 25,548
  were recovered past the cap by token slicing, and the 21,227 carrying an
  activation date were swept against FPDS: **one identifier match, zero
  confirmed.** It is documented as an open question in
  [CONTROLS.md control 6](CONTROLS.md), not counted here.
- **SAM exposes no record-creation date**, so an exclusion entered after its own
  effective date cannot be ruled out. That is why the 36 orders past 30 days are
  reported separately from the 47 total.
- **This is a records discrepancy, not an accusation.** Agency heads can authorize
  continued dealings with an excluded firm for compelling reasons (FAR 9.405-1),
  and the 29 reversals show at least one agency enforcing the rule on itself,
  late. What the data shows is that the discrepancy exists and nobody is counting
  it.

## Files

```
src/sam_exclusions_pull.cjs        SAM.gov exclusions, sliced under the 10k cap
src/debarred_award_join.cjs        FPDS ATOM join, positive control, dedupe, windowing
src/debarred_reversal_control.cjs  derived fields, full action history per PIID, reversal detection, CSV
src/verify.cjs                     asserts every README claim against the data
data/awards-after-exclusion.json   every hit, with each control as an explicit field
data/new-orders-while-excluded.csv 148 orders, flat, with the control verdict per row
CONTROLS.md                        the five controls and what each one changed
```

Data sources are US federal public records (SAM.gov, FPDS-NG). Code is MIT.
