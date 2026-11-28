'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tokenize } = require('../src/numbers');
const { parsePromise, applyCorrection, classifyYesNo, parseUnit } = require('../src/parse');

const nums = (t) => tokenize(t).filter((x) => x.t === 'num').map((x) => x.v);

test('spoken numbers: Hinglish, Devanagari, digits, English', () => {
  assert.deepEqual(nums('pachaas hazaar'), [50000]);
  assert.deepEqual(nums('dedh lakh'), [150000]);
  assert.deepEqual(nums('do lakh pachaas hazaar'), [250000]);
  assert.deepEqual(nums('saadhe teen hazaar'), [3500]);
  assert.deepEqual(nums('सवा लाख'), [125000]);
  assert.deepEqual(nums('डेढ़ लाख'), [150000]);
  assert.deepEqual(nums('पचास हज़ार'), [50000]);
  assert.deepEqual(nums('₹1,50,000'), [150000]);
  assert.deepEqual(nums('50k'), [50000]);
  assert.deepEqual(nums('४७००'), [4700]);
  assert.deepEqual(nums('twenty five thousand'), [25000]);
  assert.deepEqual(nums('do pratishat'), [2]);
  assert.deepEqual(nums('2 percent'), [2]);
});

test('ambiguous words are not numbers on their own', () => {
  assert.deepEqual(nums('guarantor ke saath aana'), []);
  assert.deepEqual(nums('paise do'), []);
  assert.deepEqual(nums('pachaas hazaar ek saal'), [50000, 1]);
});

test('full promise in Hinglish', () => {
  const f = parsePromise('pachaas hazaar ka loan, byaaj do pratishat mahina, ek saal ke liye, kisht 4700 rupaye, sona girvi rakhna hoga, guarantor ki zaroorat nahi');
  assert.equal(f.amount, 50000);
  assert.equal(f.rate, 2);
  assert.equal(f.rateUnit, 'month');
  assert.equal(f.emi, 4700);
  assert.equal(f.tenureMonths, 12);
  assert.equal(f.collateral, 'gold');
  assert.equal(f.guarantor, false);
});

test('full promise in Devanagari', () => {
  const f = parsePromise('पचास हज़ार का लोन, दो प्रतिशत महीना, एक साल, किस्त 4700 रुपये, सोना गिरवी, गारंटर की ज़रूरत नहीं');
  assert.deepEqual([f.amount, f.rate, f.rateUnit, f.emi, f.tenureMonths, f.collateral, f.guarantor], [50000, 2, 'month', 4700, 12, 'gold', false]);
});

test('rate unit detection', () => {
  assert.equal(parsePromise('saal ka 24% byaaj, har mahine 5000 rupaye kisht').rateUnit, 'year');
  assert.equal(parsePromise('har mahine 2 pratishat').rateUnit, 'month');
  assert.equal(parsePromise('18 pratishat saalana').rateUnit, 'year');
  // "12 mahine" is the duration, so the rate unit is unclear → app must ask
  const f = parsePromise('12 mahine ke liye 2 pratishat byaaj, 50000 rupaye');
  assert.equal(f.rateUnit, null);
  assert.equal(f.tenureMonths, 12);
});

test('no collateral', () => {
  assert.equal(parsePromise('do lakh ka loan, kuch girvi nahi').collateral, 'none');
  assert.equal(parsePromise('bina girvi ke loan milega').collateral, 'none');
});

test('yes / no / unit answers', () => {
  assert.equal(classifyYesNo('haan'), 'yes');
  assert.equal(classifyYesNo('हाँ जी'), 'yes');
  assert.equal(classifyYesNo('sahi hai'), 'yes');
  assert.equal(classifyYesNo('sahi nahi hai'), 'no');
  assert.equal(classifyYesNo('ji nahi'), 'no');
  assert.equal(classifyYesNo('नहीं'), 'no');
  assert.equal(parseUnit('har mahine'), 'month');
  assert.equal(parseUnit('साल का'), 'year');
  assert.equal(parseUnit('pata nahi'), null);
});

test('corrections', () => {
  const cur = parsePromise('pachaas hazaar ka loan, 2% mahina, kisht 4700, 12 mahine');
  let r = applyCorrection(cur, 'nahi, saath hazaar');
  assert.equal(r.answer, 'no');
  assert.deepEqual(r.changed, ['amount']);
  assert.equal(r.fields.amount, 60000);
  assert.equal(applyCorrection(cur, 'नहीं, साठ हज़ार').fields.amount, 60000);
  assert.equal(applyCorrection(cur, 'nahi, kisht 5000').fields.emi, 5000);
  assert.equal(applyCorrection(cur, 'nahi saal ka').fields.rateUnit, 'year');
  assert.equal(applyCorrection(cur, 'nahi, 3 pratishat').fields.rate, 3);
  assert.equal(applyCorrection(cur, 'haan, lekin kisht 5000').answer, 'no');
  r = applyCorrection(cur, 'haan');
  assert.equal(r.answer, 'yes');
  assert.deepEqual(r.changed, []);
});
