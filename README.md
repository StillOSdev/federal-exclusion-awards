# Paid while debarred

**17 firms the US government had actively excluded from federal contracting took
55 new federal orders worth $454,954 anyway. 34 of those orders — $187,707 — were
placed by the very agency that excluded them.**

The Defense Logistics Agency debarred Jaynoon Logistics, LLC effective
2026-05-19, through 2029-05-19. DLA placed a new order with it on **2026-05-20,
the next day**, and 13 more through 2026-08-26: $113,731 of gaskets, seals and
mounting brackets.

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

| | count | dollars |
|---|---|---|
| firms paid while excluded | 17 | $454,954 |
| orders placed **by the excluding agency** | 34 | $187,707 |
| orders landed **more than 30 days** after the exclusion took effect | 38 | $251,515 |
| modifications adding **new money** to an excluded firm's contract | 20 | $10,429,397 |

Largest single exposure: **ATI Government Solutions** (UEI `C1ZLDAS18FJ3`),
excluded by SBA 2025-10-21 to 2027-04-21, received $6.9M of new money by
modification from the IRS, the Department of Energy, the Navy, USDA and
HHS. One $4.6M IRS row is described as a termination settlement and is flagged
in the data rather than counted as new work.

Eight firms were bought from by the agency that excluded them, seven of those by
DLA: Jaynoon Logistics, Bella Mia Donna, Defense Technologies Manufacturing,
Paragon Defense Solutions, Clem Federal Solutions, A&E Electronics,
SP One Global, and Aypik Savunma Sistemleri (a Turkish supplier).

## The control that mattered most

The raw join returns 148 new orders. **93 of them, and $1.53M, are wrong to
count, and the largest holder is TARGET CORPORATION.**

EPA's Clean Air Act / Clean Water Act listing bars contracts for work performed
**at a specific listed facility**, not from the entity. A new award to the company
for work somewhere else is lawful. Merging those rows into an entity-wide
debarment number would have produced a confident, wrong, publishable headline.

They are held out of every figure above and carried in the data as
`epa_facility_listing: true`.

Three more controls, each of which changed a number:
[CONTROLS.md](CONTROLS.md).

## The part that was actually hard

**USAspending is not usable from a server.** Its award search is POST-only and
Akamai returns 403 to every route, GET included. So the whole second side of the
join had to come from somewhere else.

**FPDS-NG's ATOM feed** answers it, keyless, and carries the UEI in the payload:

```
https://www.fpds.gov/ezsearch/FEEDS/ATOM?FEEDNAME=PUBLIC&q=VENDOR_UEI%3A%22<uei>%22&start=N
```

`VENDOR_UEI` is the working field name. `UEI` returns nothing. The documented
date-range syntax (`SIGNED_DATE`, `DATE_SIGNED`) silently returns zero rows, so
date filtering is done locally instead of being trusted to the server.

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

No API keys. No credentials. Two commands, about eight minutes.

```
npm run pull     # SAM.gov exclusions -> data/exclusions-firm-vessel.json
npm run join     # FPDS join          -> data/awards-after-exclusion.json
npm run verify   # re-assert every number in this README against that file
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
  effective date cannot be ruled out. That explains the cases where an order
  landed one to four days later. It explains none of the 38 orders past 30 days.
- **This is a records discrepancy, not an accusation.** Agency heads can authorize
  continued dealings with an excluded firm for compelling reasons (FAR 9.405-1).
  What the data shows is that the discrepancy exists and that nobody is counting
  it.

## Files

```
src/sam_exclusions_pull.cjs    SAM.gov exclusions, sliced under the 10k cap
src/debarred_award_join.cjs    FPDS ATOM join, positive control, dedupe, windowing
src/verify.cjs                 asserts every README claim against the data
data/awards-after-exclusion.json   every hit, with controls as explicit fields
data/new-orders-while-excluded.csv 148 new orders, flat, for non-programmers
CONTROLS.md                    the four controls and what each one changed
```

Data sources are US federal public records (SAM.gov, FPDS-NG). Code is MIT.
