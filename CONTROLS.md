# Controls

Seven controls sit between the raw join and the numbers in the README. Every one
changed a number, and four of them changed it by more than fivefold. Control 5
was added after hand-verifying two named cases and finding both of them wrong in
the direction of the more alarming story. Control 7 doubled the headline in the
other direction, by proving the read ceiling had been hiding the largest firms.

## 1. EPA exclusions are facility-scoped, not entity-wide

**What it changed: 175 new orders down to 82, and $2,293,591 down to $758,877.**

EPA's listing under Clean Air Act s306 and Clean Water Act s508 bars federal
contracts for work performed **at a named violating facility**. It does not bar
the entity from federal contracting. SAM.gov records it with the same
`exclusionType: Prohibition/Restriction` and the same `isActive: true` as a real
debarment, so the two are indistinguishable without knowing the statute.

The tell that caught it: the largest holder of in-window awards was
**TARGET CORPORATION** — a company nobody has debarred. 93 of 175 raw hits were
EPA rows.

Carried in the data as `epa_facility_listing`, excluded from every headline.

## 2. A new award and a modification are different acts

**What it changed: 2,061 modifications are reported separately and never summed
with the 82 new orders.**

A modification to a contract signed *before* the exclusion is not the same act as
placing a new order with an excluded firm. Summing them inflates the count by
roughly twenty to one.

The split also exposed the opposite of a finding. TSA-excluded
**Shore T3W Solutions JV LLC** had exactly two in-window actions: a complete
termination for convenience of the government, and a base contract closeout.
That is the government *unwinding* the contract. Counted as "activity after
exclusion" it would have read as a violation. It is the control working.

Of the 2,061 modifications, only 44 non-EPA ones add money, and control 5 then
removes 11 of those. The surviving 33 are reported with their own figure
($11,488,601 of $13,653,860 gross) and never merged into the new-order total.

Note on what a "new order" is: all 82 are delivery orders, purchase orders or BPA
calls, not new definitive contracts. Under FAR 9.405-1 an agency may not place
new orders against an existing contract with a debarred contractor absent a
compelling-reason determination, so these remain the relevant act — but the
distinction is stated rather than hidden.

## 3. The FPDS feed repeats transactions across pages

**What it changed: 5,505 duplicate rows dropped, about 4.0% of everything read.**

A federal contract action is identified by PIID + modification number +
transaction number. The ATOM feed returns the same triple on more than one page.
Counting rows instead of actions inflates every total.

Deduplication key: `PIID | modNumber | transactionNumber | signedDate`.

## 4. `excludingAgency` is null on a real slice of records

**What it changed: the "same agency excluded it and bought from it" cut is 24
orders across 6 firms on the human name, and 0 on the short code.**

Some exclusion records carry `excludingAgency: null` while still naming the
agency in `excludingAgencyDesc` and `organizationHierarchy` — 7 of the 47
headline rows carry a null code. Worse, the short code and the buyer's name are
written in different vocabularies: SAM says `DLA`, FPDS says
`DEFENSE LOGISTICS AGENCY`. Matching on the code alone therefore matches
**nothing at all**, and would have reported the sharpest cut in this dataset as
zero.

The match is on `excludingAgencyDesc` against `buying_agency`, case- and
space-insensitive. A null name can never match, so this cut still
**undercounts** — the safe direction.

**A zero out of a field-name mismatch is indistinguishable from a real zero.
That is the same defect class as control 7, arriving through a different door.**

## 5. An order that gets deobligated is the agency catching itself

**What it changed: 82 orders / $758,877 down to 47 orders / $409,138, and
$13,653,860 of modification money down to $11,488,601.**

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

**16 of the 19 Jaynoon orders carry a full reversal, and every reversal is dated
2026-08-19.** DLA placed the orders starting the day after it debarred the firm,
and 92 days later unwound almost all of them in one afternoon. Only 3 orders and
$19,600 stayed.

The same check on modifications found ATI Government Solutions' largest
"new money" row — $1,911,368.90 on `1605TB24C0001` mod P00005 — repeating the
base award's figure to the cent. That is an FPDS re-report, not a second payment,
and $1.9M came out of the total.

Three verdicts are now carried per row, and only the first is a payment to an
excluded firm:

```
MONEY_STAYED                    47 orders   $409,138
REVERSED_IN_FULL                29 orders   $237,473
CONTRACT_NET_ZERO_OR_NEGATIVE    6 orders   $112,267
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

## 7. A per-firm read ceiling censors the largest holders first

**What it changed: $200,848 to $409,138 on new orders, and $8,489,632 to
$11,488,601 on modifications. The headline roughly doubled on both sides.**

The join reads a firm's FPDS history page by page and stops at `MAX_PAGES`. At
the original 30 pages that is **300 contract actions per firm**, and **97 of
6,944 firms filled it** — every page after the 300th was simply never read.

That is not a random 1.4% sample loss. **A firm pages out precisely because it
has a lot of federal business**, so the truncation lands on exactly the firms
with the most money moving. The censoring is correlated with the quantity being
measured, which is the worst shape a sampling defect can have.

Re-running at `MAX_PAGES=300` — 3,000 actions per firm:

```
firms still paging out      97  ->  13
FPDS actions read       48,635  ->  132,859
new orders, money stayed    30  ->  47   ($200,848 -> $409,138)
mods, money stayed          18  ->  33   ($8,489,632 -> $11,488,601)
```

The single clearest case: **NOVA DATACOM LLC** (UEI `NFN5E1XTXHM4`), excluded by
the Small Business Administration on 2011-11-02 with no end date, holds
**$5,562,660** of money-adding modifications from two Defense agencies. It is now
the largest holder in the dataset. At 30 pages it was present but its
modifications were past the ceiling, so the first version of this work reported
a different firm as the largest and was wrong about it.

**13 firms still page out, so every figure here remains a floor.** The join names
them in `uei_truncated_list` rather than reporting a bare count, so the remaining
gap is closable by re-reading 13 firms instead of re-pulling 6,944.

**The law: a read limit is a measurement instrument, and a limit correlated with
the thing being measured is a biased one. Report what hit the limit, by name.**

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
