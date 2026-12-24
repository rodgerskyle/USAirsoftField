// Shared with Field Companion. The total paid already includes the deposit.
function dollars(cents) {
  return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
}

export function partyPaymentDraft(row) {
  const deposit = row?.deposit === true;
  const status = row?.paymentStatus;
  const paymentStatus = status === 'partial' || status === 'full' ? status : 'basic';
  const cents = row?.paidAmountCents;
  const cost = row?.totalCostCents;
  return {
    deposit, depositAmt: deposit ? String(row.depositAmt ?? '') : '',
    receipt: String(row?.receipt ?? ''), paymentStatus,
    paidAmount: paymentStatus !== 'basic' && Number.isSafeInteger(cents) && cents > 0 ? dollars(cents) : '',
    ...(Number.isSafeInteger(cost) && cost > 0 && { totalCost: dollars(cost) }),
  };
}

export function samePartyPayment(draft, expected) {
  return Boolean(draft && expected && draft.deposit === expected.deposit && draft.depositAmt === expected.depositAmt &&
    draft.receipt === expected.receipt && draft.paymentStatus === expected.paymentStatus && draft.paidAmount === expected.paidAmount &&
    (draft.totalCost ?? '') === (expected.totalCost ?? ''));
}

function amountInCents(input) {
  if (typeof input !== 'string') return null;
  const amount = input.trim().replace(/^\$\s*/, '');
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?|\.\d{1,2})$/.test(amount)) return null;
  const [whole, fraction = ''] = amount.replace(/,/g, '').split('.');
  const cents = Number(whole + fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

// Derive the balance each time so edits never leave a stale amount on the booking.
function amounts(draft) {
  const deposit = draft.deposit ? amountInCents(draft.depositAmt) : 0;
  const paid = draft.paymentStatus === 'basic' ? deposit : amountInCents(draft.paidAmount);
  return { deposit, paid, cost: amountInCents(draft.totalCost) };
}

export function partyBalance(draft) {
  const { deposit, paid, cost } = amounts(draft);
  if (cost === null || paid === null || deposit === null || paid < deposit || paid > cost) return null;
  const [whole, cents] = dollars(cost - paid).split('.');
  return '$' + Number(whole).toLocaleString('en-US') + '.' + cents;
}

export function partyPaymentError(draft) {
  if (typeof draft?.deposit !== 'boolean' || !['basic', 'partial', 'full'].includes(draft.paymentStatus) ||
      typeof draft.receipt !== 'string' || typeof draft.depositAmt !== 'string' || typeof draft.paidAmount !== 'string' ||
      (draft.totalCost !== undefined && typeof draft.totalCost !== 'string')) {
    return 'Check the payment status and amounts.';
  }
  const { deposit, paid, cost } = amounts(draft);
  if (draft.totalCost?.trim() && cost === null) return 'Enter a positive party cost with up to two decimal places.';
  if (deposit === null) return 'Enter a positive deposit amount with up to two decimal places.';
  if (cost !== null && deposit > cost) return 'The deposit cannot exceed the party cost.';
  if (paid === null) return 'Enter a positive total paid with up to two decimal places.';
  if (paid < deposit) return 'Total paid must include the deposit.';
  if (draft.paymentStatus === 'partial' && paid === deposit) return 'For just a deposit, select Deposit only.';
  if (cost !== null) {
    if (paid > cost) return 'Total paid cannot exceed the party cost.';
    if (draft.paymentStatus === 'full' && paid !== cost) return 'For Paid in full, total paid must equal the party cost.';
    if (draft.paymentStatus !== 'full' && paid === cost) return 'The full cost is covered. Select Paid in full and enter the total paid.';
  }
  return '';
}

export function partyPaymentFields(draft) {
  const error = partyPaymentError(draft);
  if (error) throw new Error(error);
  const { deposit, depositAmt, receipt, paymentStatus, paidAmount, totalCost } = draft;
  // Firebase deletes null properties. A blank total clears the quoted price.
  return {
    deposit, depositAmt: deposit ? depositAmt.trim() : 0,
    receipt: (deposit || paymentStatus !== 'basic') ? receipt.trim() || null : null,
    paymentStatus: paymentStatus === 'basic' ? null : paymentStatus,
    paidAmountCents: paymentStatus === 'basic' ? null : amountInCents(paidAmount),
    totalCostCents: amountInCents(totalCost),
  };
}
