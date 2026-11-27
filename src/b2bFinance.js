// Pure domain logic for Belgian B2B payment schedules, cancellation baremes & 5-stage dunning (Sections 5.2, 5.3, 5.4, 5.9)

function roundEur(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Section 5.2: Automatic B2B payment schedule.
 * - `onsite`: allowed without online deposit ONLY below `onsiteDepositThresholdEur` (default 750 €).
 *   At or above threshold, a 30% deposit (or 100% if <15 days before event) is enforced.
 * - `invoice` / standard:
 *   - `< 15 days` before event -> `full_100` (100% immediate invoice)
 *   - `15..30 days` before event (unless group >= `b2bDepositGroupThreshold`) -> `wait_j15` (`0 €` upfront; J-18 link triggered when `daysBefore <= 18`)
 *   - `> 30 days` (or large group `>= 30` players with `>= 15 days`) -> `deposit_30` (30% immediate deposit invoice)
 */
export function computeB2bPaymentSchedule({
  totalAmount = 0,
  daysBefore = 30,
  paymentMethod = 'invoice',
  onsiteDepositThresholdEur = 750,
  b2bDepositDaysThreshold = 30,
  b2bDepositGroupThreshold = 30,
  players = 10
} = {}) {
  const total = Math.max(0, roundEur(totalAmount));
  const d = Number(daysBefore);
  const safeDays = Number.isFinite(d) ? d : 30;
  const pax = Math.max(1, Number(players || 10));
  const threshold = Number.isFinite(Number(onsiteDepositThresholdEur)) ? Number(onsiteDepositThresholdEur) : 750;
  const daysLimit = Number.isFinite(Number(b2bDepositDaysThreshold)) ? Number(b2bDepositDaysThreshold) : 30;
  const groupLimit = Number.isFinite(Number(b2bDepositGroupThreshold)) ? Number(b2bDepositGroupThreshold) : 30;

  if (paymentMethod === 'onsite' && total < threshold) {
    return {
      mode: 'onsite',
      depositDue: 0,
      balanceDue: total,
      immediateInvoiceType: null,
      triggerImmediateFinalLink: safeDays <= 18
    };
  }

  if (safeDays < 15) {
    return {
      mode: 'full_100',
      depositDue: total,
      balanceDue: 0,
      immediateInvoiceType: 'full',
      triggerImmediateFinalLink: true
    };
  }

  if (safeDays > daysLimit || pax >= groupLimit || (paymentMethod === 'onsite' && total >= threshold)) {
    const dep = roundEur(total * 0.3);
    return {
      mode: 'deposit_30',
      depositDue: dep,
      balanceDue: roundEur(Math.max(0, total - dep)),
      immediateInvoiceType: 'deposit',
      triggerImmediateFinalLink: safeDays <= 18
    };
  }

  return {
    mode: 'wait_j15',
    depositDue: 0,
    balanceDue: total,
    immediateInvoiceType: null,
    triggerImmediateFinalLink: safeDays <= 18
  };
}

/**
 * Section 5.9: Belgian CGV cancellation baremes + B2C reciprocity (Art. VI.83 CDE).
 */
export function computeCancellationFee({
  isCorporate = false,
  players = 10,
  totalAmount = 0,
  hoursBefore = 0,
  depositPaid = 0,
  cancelledByVenue = false,
  reinforcedBareme = false
} = {}) {
  const total = Math.max(0, roundEur(totalAmount));
  const dep = Math.max(0, roundEur(depositPaid));
  const h = Number.isFinite(Number(hoursBefore)) ? Number(hoursBefore) : 0;
  const pax = Math.max(1, Number(players || 10));

  if (cancelledByVenue) {
    return {
      penaltyRate: 0,
      amountDue: 0,
      netBalanceDue: 0,
      venueRefundAndIndemnity: total
    };
  }

  let penaltyRate = 0;
  if (reinforcedBareme) {
    penaltyRate = h < 72 ? 1.0 : 0.8;
  } else if (!isCorporate) {
    if (h < 72) penaltyRate = 1.0;
    else if (h < 168) penaltyRate = 0.7;
    else penaltyRate = 0;
  } else {
    if (h < 72) penaltyRate = 1.0;
    else if (h < 168) penaltyRate = 0.7;
    else if (pax >= 60 && h < 336) penaltyRate = 0.7;
    else penaltyRate = 0;
  }

  const amountDue = roundEur(total * penaltyRate);
  const netBalanceDue = roundEur(Math.max(0, amountDue - dep));

  return {
    penaltyRate,
    amountDue,
    netBalanceDue,
    venueRefundAndIndemnity: 0
  };
}

const DUNNING_STAGES = [
  { stage: 1, minDays: 7, label: 'J+7 · 1er rappel amiable (e-mail)', feeOrAction: '0 € (rappel amiable)' },
  { stage: 2, minDays: 14, label: 'J+14 · 2e rappel + alerte WhatsApp', feeOrAction: 'Relance + alerte gérant' },
  { stage: 3, minDays: 21, label: 'J+21 · 3e rappel avant majoration', feeOrAction: 'Préavis intérêts légaux belges' },
  { stage: 4, minDays: 30, label: 'J+30 · Mise en demeure formelle', feeOrAction: 'Clause pénale CGV (+10 %, min 40 € B2B)' },
  { stage: 5, minDays: 45, label: 'J+45 · Sommation finale / Contentieux', feeOrAction: 'Transmission recouvrement / huissier' }
];

/**
 * Section 5.3 & 5.9: Progressive 5-stage unpaid invoice dunning sequence.
 */
export function getNextDunningStage({ currentStage = 0, daysOverdue = 0 } = {}) {
  const cur = Math.max(0, Math.floor(Number(currentStage || 0)));
  const overdue = Number(daysOverdue || 0);
  if (cur >= DUNNING_STAGES.length) return null;

  const candidate = DUNNING_STAGES[cur];
  if (!candidate || overdue < candidate.minDays) return null;

  return {
    nextStage: candidate.stage,
    minDays: candidate.minDays,
    label: candidate.label,
    feeOrAction: candidate.feeOrAction
  };
}
