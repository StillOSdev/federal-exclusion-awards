# Paid while debarred

**12 firms the US government had actively excluded from federal contracting kept
$200,848 of new federal orders. Nine more took $8,489,632 of new money added to
contracts they already held.**

The Defense Logistics Agency debarred Jaynoon Logistics, LLC effective
2026-05-19, through 2029-05-19. DLA placed a new order with it on **2026-05-20,
the next day**, and 13 more after that. **Then, 92 days later, DLA reversed 12 of
the 14 in a single afternoon** — 2026-08-19, one deobligating modification per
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
activation date. 48,635 FPDS contract actions read. 0 fetch errors.

**Orders placed, before asking whether the money stayed:**

| | orders | firms | dollars |
|---|---|---|---|
| new orders placed while actively excluded | 55 | 17 | $454,954 |

**After the reversal control — the money is traced to the end of the contract:**

| | orders | firms | dollars |
|---|---|---|---|
| reversed in full by a later deobligation | 20 | | $142,334 |
| on a contract that nets zero or negative | 5 | | $111,772 |
| **money stayed** | **30** | **12** | **$200,848** |

Of the 30 that stayed: **15 orders, $46,616, were placed by the very agency that
excluded the firm**, and 23 orders, $161,102, landed more than 30 days after the
exclusion took effect — past any plausible data-entry lag.

**Modifications, controlled the same way:** 18 modifications added $8,489,632 of
new money to 9 excluded firms' existing contracts. The largest holder is
**ATI Government Solutions** (UEI `C1ZLDAS18FJ3`), excluded by SBA 2025-10-21 to
2027-04-21, with $4,993,726 added across the IRS, the Department of Energy, the
Navy and USDA. One $4.6M IRS row is a contract-termination settlement rather than
new work, and is flagged in the data as such. A further $1,911,369 was **dropped**
from that total because the modification repeats the base award's exact figure —
an FPDS re-report, not a second payment.

## The controls

Five of them, and **three changed the headline by more than fivefold**:

1. **EPA listings are facility-scoped.** 93 of 148 raw hits and $1.53M were EPA
   Clean Air / Clean Water Act listings, which bar work at a named facility, not
   the entity. The largest holder of those was **TARGET CORPORATION**. Held out.
2. **A new order and a modification are different acts.** 1,002 modifications are
   reported separately and never summed with the 55 orders.
3. **The feed repeats transactions across pages.** 1,201 duplicates dropped.
4. **`excludingAgency` is null on a real slice of records.** Using only the short
   code undercounted the same-agency cut from 8 firms to 5.
5. **An order that gets deobligated is the agency catching itself.** 20 of 55
   orders, $142,334, were reversed in full. This control was added after
   hand-verifying two named cases and finding both of them wrong in the
   direction of the more alarming story.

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

No API keys. No credentials. Three commands, about eight minutes.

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
- **It is a floor, not a total.** Individual (133,898) and Special Entity
  Designation (25,548) exclusions exceed the pagination cap and are unpulled, and
  97 UEIs hit the 300-action read ceiling with later pages unread. The dataset
  carries `is_floor: true` and the verifier fails if that is ever flipped.
- **SAM exposes no record-creation date**, so an exclusion entered after its own
  effective date cannot be ruled out. That is why the 23 orders past 30 days are
  reported separately from the 30 total.
- **This is a records discrepancy, not an accusation.** Agency heads can authorize
  continued dealings with an excluded firm for compelling reasons (FAR 9.405-1),
  and the 20 reversals show at least one agency enforcing the rule on itself,
  late. What the data shows is that the discrepancy exists and nobody is counting
  it.

## Files

```
src/sam_exclusions_pull.cjs        SAM.gov exclusions, sliced under the 10k cap
src/debarred_award_join.cjs        FPDS ATOM join, positive control, dedupe, windowing
src/debarred_reversal_control.cjs  full action history per PIID, reversal detection
src/verify.cjs                     asserts every README claim against the data
data/awards-after-exclusion.json   every hit, with each control as an explicit field
data/new-orders-while-excluded.csv 148 orders, flat, with the control verdict per row
CONTROLS.md                        the five controls and what each one changed
```

Data sources are US federal public records (SAM.gov, FPDS-NG). Code is MIT.
