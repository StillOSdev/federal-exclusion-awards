# Controls

Five controls sit between the raw join and the numbers in the README. Every one
changed a number, and three of them changed it by more than fivefold. Control 5
was added after hand-verifying two named cases and finding both of them wrong in
the direction of the more alarming story.

## 1. EPA exclusions are facility-scoped, not entity-wide

**What it changed: 148 new orders down to 55, and $1,989,668 down to $454,954.**

EPA's listing under Clean Air Act s306 and Clean Water Act s508 bars federal
contracts for work performed **at a named violating facility**. It does not bar
the entity from federal contracting. SAM.gov records it with the same
`exclusionType: Prohibition/Restriction` and the same `isActive: true` as a real
debarment, so the two are indistinguishable without knowing the statute.

The tell that caught it: the largest holder of in-window awards was
**TARGET CORPORATION** — a company nobody has debarred. 93 of 148 raw hits were
EPA rows.

Carried in the data as `epa_facility_listing`, excluded from every headline.

## 2. A new award and a modification are different acts

**What it changed: 1,002 modifications are reported separately and never summed
with the 55 new orders.**

A modification to a contract signed *before* the exclusion is not the same act as
placing a new order with an excluded firm. Summing them inflates the count by
roughly twenty to one.

The split also exposed the opposite of a finding. TSA-excluded
**Shore T3W Solutions JV LLC** had exactly two in-window actions: a complete
termination for convenience of the government, and a base contract closeout.
That is the government *unwinding* the contract. Counted as "activity after
exclusion" it would have read as a violation. It is the control working.

Of the 1,002 modifications, only 20 non-EPA ones add money, and control 5 then
removes two of those. The surviving 18 are reported with their own figure
($8,489,632) and never merged into the new-order total.

Note on what a "new order" is: all 55 are delivery orders, purchase orders or BPA
calls, not new definitive contracts. Under FAR 9.405-1 an agency may not place
new orders against an existing contract with a debarred contractor absent a
compelling-reason determination, so these remain the relevant act — but the
distinction is stated rather than hidden.

## 3. The FPDS feed repeats transactions across pages

**What it changed: 1,201 duplicate rows dropped, about 2.4% of everything read.**

A federal contract action is identified by PIID + modification number +
transaction number. The ATOM feed returns the same triple on more than one page.
Counting rows instead of actions inflates every total.

Deduplication key: `PIID | modNumber | transactionNumber | signedDate`.

## 4. `excludingAgency` is null on a real slice of records

**What it changed: the "same agency excluded it and bought from it" count went
from 5 firms to 8.**

Some exclusion records carry `excludingAgency: null` while still naming the
agency in `excludingAgencyDesc` and `organizationHierarchy`. Reading only the
short code silently dropped three DLA-excluded firms — including Bella Mia Donna
LLC and Defense Technologies Manufacturing LLC, both bought from by DLA — out of
the sharpest cut in the dataset.

An undercount from a null field reads exactly like a smaller problem.

## 5. An order that gets deobligated is the agency catching itself

**What it changed: 55 orders / $454,954 down to 30 orders / $200,848, and
$10,429,397 of modification money down to $8,489,632.**

This control did not exist in the first version of this repo. It was added after
hand-verifying the two named cases the README leads with, **and both of them were
wrong in the direction of the more alarming story.**

The join only ever looked *forward* from the exclusion date, so it could see an
order being placed and could not see the order being cancelled afterwards.

Querying FPDS by `PIID` instead of by vendor returns a contract's entire action
history. Jaynoon Logistics' orders then read like this:

```
SPE7L026F5242  mod 0        2026-07-01   +$2,210
SPE7L026F5242  mod P00001   2026-08-19   -$2,210
SPE7M126F3830  mod 0        2026-06-04  +$24,750
SPE7M126F3830  mod P00001   2026-08-19  -$24,750
```

**12 of the 14 Jaynoon orders carry a full reversal, and every reversal is dated
2026-08-19.** DLA placed the orders starting the day after it debarred the firm,
and 92 days later unwound almost all of them in one afternoon. Only $5,650 stayed.

The same check on modifications found ATI Government Solutions' largest
"new money" row — $1,911,368.90 on `1605TB24C0001` mod P00005 — repeating the
base award's figure to the cent. That is an FPDS re-report, not a second payment,
and $1.9M came out of the total.

Three verdicts are now carried per row, and only the first is a payment to an
excluded firm:

```
MONEY_STAYED                    30 orders   $200,848
REVERSED_IN_FULL                20 orders   $142,334
CONTRACT_NET_ZERO_OR_NEGATIVE    5 orders   $111,772
```

The reversals are not a correction that weakens the finding. They are a second
finding: **the orders were really placed, the agency really did catch itself, and
it took up to 92 days.** A dataset that only showed the placement would have
missed the enforcement, and a dataset that only showed the net would have missed
the placement.

**The general rule: if a number can be undone by a later row, pull the whole
history before reporting the first one.**

---

## 6. The OFAC class was swept separately, and its one hit is UNCONFIRMED

**What it changed: it kept a sensational single row out of the dataset.**

The shipped set covers the Firm and Vessel classifications, which are the only
ones that fit SAM's 10,000-row page window. SAM's **Special Entity
Designation** class holds 25,548 records, was over the cap, and was recorded by
nobody. Those records do carry a `ueiSam`, so they are joinable exactly like a
debarred firm. They were pulled complete on 2026-12-06 by title-token slicing
with the union asserted against SAM's own stated total: 25,548 of 25,548,
25,544 with a UEI, 21,655 distinct entities, 21,227 carrying an activation date
and therefore windowable.

All 21,227 were swept against FPDS with `INCLUDE_OFAC=1`. Zero errors, zero
truncated UEIs, so this is a complete slice and not a floor.

    UEIs swept                 21,227
    FPDS contract actions       1
    entities with any action    1
    confirmed                   0

**The single action: UEI `MA65JMMALKU5`, carried in SAM as FINANCIERA CIMEX
S.A, OFAC Prohibition/Restriction active since 2020-12-21.** Purchase order
`19CU0422P0198`, Department of State, $16,250 signed 2022-05-06, described as
FUEL CARDS CHARGING under PSC M1NA. The identifier matches exactly, the
exclusion was live on the signing date, and the PIID has one row in its whole
history, so nothing was deobligated later.

**It is reported as UNCONFIRMED and excluded from the dataset, for three
reasons, and the third is the one that matters most.**

1. **FPDS publishes no vendor name on this row.** The award title reads
   "awarded to  for the amount of $16,250" with the name blank, so the name
   control that governs every other row in this work cannot be applied at all.
   The same office's other awards all carry real vendor names.
2. **The award's own country code is AFG, Afghanistan.** The designated entity
   is Cuban. Every other sampled award from that contracting office reads USA.
   One of the two records is wrong and this work cannot say which.
3. **A US agency buying a local service at a post is not an OFAC violation.**
   OFAC sanctions bind US persons; official US government activity is not
   situated the same way, and operations at a post can be authorized outright.
   Reading this row as wrongdoing would be an accusation the evidence does not
   support.

**The honest result of the OFAC sweep is zero confirmed awards in 21,227
entities, with one identifier-only match published as an open question.**

---

## Controls that are built into the tool, not applied afterwards

**Positive control before any measurement.** `debarred_award_join.cjs` queries a
UEI that certainly has federal awards and exits 2 if the query shape stops
returning them. Without this, a field rename upstream turns the whole run into a
confident zero.

**Floor, never a total.** Any failed page, any UEI that hits the read ceiling, and
any exclusion class that exceeds the API's pagination cap sets `is_floor: true`.
`verify.cjs` fails if that flag is ever absent. A truncated read must never be
presentable as a complete one.

**No input, not an empty answer.** An unreadable or empty exclusion file exits
non-zero rather than reporting zero hits. A failed data load degrading into a
clean zero is the single most dangerous failure mode in this kind of work,
because the output looks identical to a real negative result.

## A control that killed an earlier version of this work entirely

An earlier pass at the same question joined two **person** registries on name.
Base-rate control: rebuild the names by recombining real first and last names at
random, then re-run the join. The real join matched 5.3%. The random join matched
5.6%. The apparent signal was entirely a name-collision floor, so that version
was discarded and this one was built identifier-exact.

Any join on names needs that control run before the result is believed.
