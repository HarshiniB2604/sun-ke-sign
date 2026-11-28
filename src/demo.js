'use strict';
// Built-in demo so the whole flow runs with zero API keys.
// "Sapnalok Finance" is a FICTIONAL lender. The agreement is in
// public/demo/agreement.svg; these are its fields, pre-extracted.

const DEMO_PROMISE_TEXT =
  'Agent ne bola pachaas hazaar ka loan milega, byaaj sirf do pratishat mahina, ek saal ke liye, ' +
  'kisht lagbhag 4700 rupaye. Sona girvi rakhna hoga. Guarantor ki zaroorat nahi.';

const DEMO_PAPER = {
  lender: 'Sapnalok Finance Pvt. Ltd. (fictional sample)',
  amount: 50000,
  rate: 36, // hidden in clause 7 small print
  rateUnit: 'year',
  rateType: 'reducing',
  emi: 5023,
  tenureMonths: 12,
  collateral: 'gold',
  collateralDetail: '25 g gold ornaments',
  guarantor: true,
  processingFee: 1500,
  clauses: [
    { type: 'auction', quote: 'If the Borrower fails to pay any two consecutive instalments, the Lender may sell or auction the pledged gold ornaments without further notice to the Borrower.', amount: null, percent: null },
    { type: 'guarantor_liability', quote: 'The Guarantor shall be jointly and severally liable with the Borrower for the entire outstanding amount, interest, penal charges and costs.', amount: null, percent: null },
    { type: 'penalty', quote: 'Late payment charge of Rs. 500 per instalment plus penal interest at 2% per month on the overdue amount.', amount: 500, percent: 2 },
    { type: 'prepayment', quote: 'Foreclosure or part-prepayment of the loan shall attract a charge of 5% of the principal outstanding.', amount: null, percent: 5 },
    { type: 'fee', quote: 'A processing fee of 3% of the loan amount (Rs. 1,500) shall be deducted at the time of disbursal.', amount: 1500, percent: 3 },
  ],
  source: 'demo',
};

module.exports = { DEMO_PROMISE_TEXT, DEMO_PAPER, DEMO_IMAGE_URL: '/demo/agreement.svg' };
