// Shared calendar format with Field Companion. Only partial/full payments
// have a cumulative total. The original deposit remains a separate record.
export function partyPaymentDraft(row) {
  const deposit = row?.deposit === true;
  const status = row?.paymentStatus;
  const paymentStatus = status === 'partial' || status === 'full' ? status : 'basic';
  const cents = row?.paidAmountCents;
  const paidAmount = paymentStatus !== 'basic' && Number.isSafeInteger(cents) && cents > 0
    ? Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0') : '';
  return {
    deposit, depositAmt: deposit ? String(row.depositAmt ?? '') : '',
    receipt: String(row?.receipt ?? ''), paymentStatus, paidAmount,
  };
}

export function samePartyPayment(draft, expected) {
  return Boolean(draft && expected && draft.deposit === expected.deposit && draft.depositAmt === expected.depositAmt &&
    draft.receipt === expected.receipt && draft.paymentStatus === expected.paymentStatus && draft.paidAmount === expected.paidAmount);
}

function amountInCents(input) {
  if (typeof input !== 'string') return null;
  const amount = input.trim().replace(/^\$\s*/, '');
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?|\.\d{1,2})$/.test(amount)) return null;
  const [whole, fraction = ''] = amount.replace(/,/g, '').split('.');
  const cents = Number(whole + fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function partyPaymentError(draft) {
  if (typeof draft?.deposit !== 'boolean' || !['basic', 'partial', 'full'].includes(draft.paymentStatus) ||
      typeof draft.receipt !== 'string' || typeof draft.depositAmt !== 'string' || typeof draft.paidAmount !== 'string') {
    return 'Check the payment status and amounts.';
  }
  const deposit = draft.deposit ? amountInCents(draft.depositAmt) : 0;
  if (deposit === null) return 'Enter a positive deposit amount with up to two decimal places.';
  if (draft.paymentStatus !== 'basic') {
    const total = amountInCents(draft.paidAmount);
    if (total === null) return 'Enter a positive total paid with up to two decimal places.';
    if (total < deposit) return 'Total paid must include the deposit.';
    if (draft.paymentStatus === 'partial' && total === deposit) return 'For just a deposit, select Deposit only.';
  }
  return '';
}

export function partyPaymentFields(draft) {
  const error = partyPaymentError(draft);
  if (error) throw new Error(error);
  const { deposit, depositAmt, receipt, paymentStatus, paidAmount } = draft;
  // Firebase deletes null properties, including a total removed on edit.
  return {
    deposit, depositAmt: deposit ? depositAmt.trim() : 0,
    receipt: (deposit || paymentStatus !== 'basic') ? receipt.trim() || null : null,
    paymentStatus: paymentStatus === 'basic' ? null : paymentStatus,
    paidAmountCents: paymentStatus === 'basic' ? null : amountInCents(paidAmount),
  };
}
