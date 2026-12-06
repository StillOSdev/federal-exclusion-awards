const { test } = require('node:test');
const assert = require('node:assert');
const { tag, attr, allEntries, parseEntry, inWindow } = require('../src/debarred_award_join.cjs');

const ENTRY = `<entry><ns1:award><ns1:awardID><ns1:awardContractID>
<ns1:PIID>SPE7L026F5242</ns1:PIID><ns1:modNumber>0</ns1:modNumber>
<ns1:transactionNumber>0</ns1:transactionNumber></ns1:awardContractID></ns1:awardID>
<ns1:signedDate>2026-07-01 00:00:00</ns1:signedDate>
<ns1:obligatedAmount>2210.00</ns1:obligatedAmount>
<ns1:contractingOfficeAgencyID name="DEFENSE LOGISTICS AGENCY" departmentID="9700" departmentName="DEPT OF DEFENSE">97AS</ns1:contractingOfficeAgencyID>
<ns1:contractActionType description="DELIVERY ORDER">C</ns1:contractActionType>
<ns1:UEI>VZLQJKQB5JJ5</ns1:UEI><ns1:UEILegalBusinessName>JAYNOON LOGISTICS, LLC</ns1:UEILegalBusinessName>
</entry>`;

test('an agency name in an attribute is not lost to the text node', () => {
  // reading the text node alone yields the bare code 97AS and loses which
  // agency actually bought. This was a real defect in the first version.
  assert.strictEqual(tag(ENTRY, 'contractingOfficeAgencyID'), null);
  assert.strictEqual(attr(ENTRY, 'contractingOfficeAgencyID', 'name'), 'DEFENSE LOGISTICS AGENCY');
  assert.strictEqual(attr(ENTRY, 'contractingOfficeAgencyID', 'departmentName'), 'DEPT OF DEFENSE');
  assert.strictEqual(attr(ENTRY, 'contractActionType', 'description'), 'DELIVERY ORDER');
});

test('a mod number of 0 is a new order, anything else is a modification', () => {
  assert.strictEqual(parseEntry(ENTRY).is_modification, false);
  assert.strictEqual(parseEntry(ENTRY.replace('<ns1:modNumber>0<', '<ns1:modNumber>P00001<')).is_modification, true);
  // '00' is still zero - a string compare would have called this a mod
  assert.strictEqual(parseEntry(ENTRY.replace('<ns1:modNumber>0<', '<ns1:modNumber>00<')).is_modification, false);
});

test('the signed date is truncated to a day, not left as a timestamp', () => {
  assert.strictEqual(parseEntry(ENTRY).signed_date, '2026-07-01');
});

test('allEntries finds every entry and no nesting artefacts', () => {
  assert.strictEqual(allEntries(ENTRY).length, 1);
  assert.strictEqual(allEntries(ENTRY + ENTRY).length, 2);
  assert.strictEqual(allEntries('<feed></feed>').length, 0);
});

test('an action ON the activation date is NOT after it', () => {
  // the exclusion takes effect that day; same-day is ambiguous, so it is
  // excluded rather than counted in our favour
  assert.strictEqual(inWindow('2026-05-19', '2026-05-19', null), false);
  assert.strictEqual(inWindow('2026-05-20', '2026-05-19', null), true);
});

test('an action after the exclusion ENDS is not in the window', () => {
  assert.strictEqual(inWindow('2029-06-01', '2026-05-19', '2029-05-19'), false);
  assert.strictEqual(inWindow('2028-01-01', '2026-05-19', '2029-05-19'), true);
});

test('a missing activation date can never produce a hit', () => {
  // an exclusion with no start date cannot be windowed at all, and must not
  // default to "always in window"
  assert.strictEqual(inWindow('2026-07-01', null, null), false);
  assert.strictEqual(inWindow(null, '2026-05-19', null), false);
});
