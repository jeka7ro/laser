import test from 'node:test';
import assert from 'node:assert/strict';

if (!globalThis.localStorage) {
  globalThis.localStorage = {
    _d: {},
    getItem(k) { return this._d[k] ?? null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  };
}
if (!globalThis.window) {
  globalThis.window = { location: { hostname: 'localhost', origin: 'https://lasermagic.be' } };
}

const {
  computeB2bPaymentSchedule,
  computeCancellationFee,
  getNextDunningStage
} = await import('../src/b2bFinance.js');

test('Section 5.2 B2B automatic payment schedule: >30d requires 30% deposit invoice, 15-30d=0 deposit, <15d=100% immediate', () => {
  const gt30 = computeB2bPaymentSchedule({ totalAmount: 1000, daysBefore: 40, paymentMethod: 'invoice', players: 20 });
  assert.equal(gt30.mode, 'deposit_30');
  assert.equal(gt30.depositDue, 300);
  assert.equal(gt30.immediateInvoiceType, 'deposit');

  const mid = computeB2bPaymentSchedule({ totalAmount: 1000, daysBefore: 20, paymentMethod: 'invoice', players: 20 });
  assert.equal(mid.mode, 'wait_j15');
  assert.equal(mid.depositDue, 0);
  assert.equal(mid.triggerImmediateFinalLink, false);

  const at17 = computeB2bPaymentSchedule({ totalAmount: 1000, daysBefore: 17, paymentMethod: 'invoice', players: 20 });
  assert.equal(at17.mode, 'wait_j15');
  assert.equal(at17.triggerImmediateFinalLink, true);

  const lt15 = computeB2bPaymentSchedule({ totalAmount: 1000, daysBefore: 10, paymentMethod: 'invoice', players: 20 });
  assert.equal(lt15.mode, 'full_100');
  assert.equal(lt15.depositDue, 1000);
  assert.equal(lt15.immediateInvoiceType, 'full');

  // Onsite threshold guard (Sec 5.2: high onsite amounts >= threshold still require 30% deposit)
  const onsiteBig = computeB2bPaymentSchedule({ totalAmount: 1200, daysBefore: 40, paymentMethod: 'onsite', onsiteDepositThresholdEur: 750, players: 20 });
  assert.equal(onsiteBig.depositDue, 360);
  assert.equal(onsiteBig.mode, 'deposit_30');

  const onsiteSmall = computeB2bPaymentSchedule({ totalAmount: 500, daysBefore: 40, paymentMethod: 'onsite', onsiteDepositThresholdEur: 750, players: 12 });
  assert.equal(onsiteSmall.depositDue, 0);
  assert.equal(onsiteSmall.mode, 'onsite');
});

test('Section 5.9 Belgian cancellation penalties: standard CGV vs reinforced 80% bareme + B2C reciprocity', () => {
  const b2cLate = computeCancellationFee({ isCorporate: false, totalAmount: 260, hoursBefore: 48, depositPaid: 20 });
  assert.equal(b2cLate.penaltyRate, 1.0);
  assert.equal(b2cLate.amountDue, 260);
  assert.equal(b2cLate.netBalanceDue, 240);

  const b2cByVenue = computeCancellationFee({ isCorporate: false, totalAmount: 260, hoursBefore: 48, depositPaid: 20, cancelledByVenue: true });
  assert.equal(b2cByVenue.venueRefundAndIndemnity, 260);

  const corp60Late = computeCancellationFee({ isCorporate: true, players: 65, totalAmount: 5000, hoursBefore: 24 * 10 });
  assert.equal(corp60Late.penaltyRate, 0.7);
  assert.equal(corp60Late.amountDue, 3500);

  const corpReinforced = computeCancellationFee({ isCorporate: true, players: 20, totalAmount: 1000, hoursBefore: 24 * 20, reinforcedBareme: true });
  assert.equal(corpReinforced.penaltyRate, 0.8);
  assert.equal(corpReinforced.amountDue, 800);
});

test('Section 5.3 & 5.9 5-stage unpaid dunning progression escalates J+7 -> J+14 -> J+21 -> J+30 -> J+45 formal notice', () => {
  assert.equal(getNextDunningStage({ currentStage: 0, daysOverdue: 8 }).nextStage, 1);
  assert.equal(getNextDunningStage({ currentStage: 1, daysOverdue: 15 }).nextStage, 2);
  assert.equal(getNextDunningStage({ currentStage: 4, daysOverdue: 50 }).nextStage, 5);
  assert.equal(getNextDunningStage({ currentStage: 5, daysOverdue: 60 }), null);
});

test('Store integration: PO submit, quote electronic Bon pour accord, NC+FAC post-invoice adjustment & reinforced bareme', async () => {
  const { store } = await import('../src/store.js');
  const futureDate = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  const b = store.addBooking({
    id: 'LM-TEST-B2B1',
    customerName: 'Sophie Laurent',
    email: 'sophie@corp.be',
    phone: '+32470112233',
    universe: 'teambuilding',
    category: 'teambuilding',
    isCorporate: true,
    packageId: 'tb_laser_only',
    packageName: 'Team Building Laser',
    date: futureDate,
    timeSlot: '14:00 - 16:00',
    players: 15,
    billablePlayers: 15,
    unitPrice: 25,
    subtotal: 375,
    addonsTotal: 0,
    totalAmount: 375,
    depositPaid: 0,
    balanceDue: 375,
    status: 'option',
    optionExpiresAt: new Date(Date.now() + 7 * 86400000).toISOString()
  });

  const withPo = store.submitPoNumber(b.id, 'PO-2026-BEL99');
  assert.equal(withPo.poNumber, 'PO-2026-BEL99');

  const missingRole = store.acceptQuoteOption(b.id, { signerName: 'Sophie', signerRole: '' });
  assert.equal(missingRole.ok, false);

  const accepted = store.acceptQuoteOption(b.id, { signerName: 'Sophie Laurent', signerRole: 'HR Director' });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.booking.status, 'confirmed');
  assert.equal(accepted.booking.quoteAcceptedBy, 'Sophie Laurent');
  assert.equal(accepted.booking.quoteAcceptedRole, 'HR Director');
  assert.equal(accepted.schedule.mode, 'deposit_30');
  assert.equal(accepted.schedule.depositDue, 112.5);

  const adj = store.applyPostInvoiceAdjustment(b.id, 20, 'Effectif final jour J');
  assert.equal(adj.ok, true);
  assert.match(adj.creditNoteNumber, /^NC-\d{4}-\d{4}$/);
  assert.match(adj.newInvoiceNumber, /^FAC-\d{4}-\d{4}$/);
  assert.equal(adj.booking.totalAmount, 500);
  assert.equal(adj.revisions.length, 1);

  store.saveCancellationRules({ reinforcedBareme: true });
  const cancelQuote = store.evaluateCancellationFee(b.id, { hoursBefore: 240 });
  assert.equal(cancelQuote.penaltyRate, 0.8);

  const dun = store.advanceDunningStage(b.id, { daysOverdue: 9 });
  assert.equal(dun.step.nextStage, 1);
  assert.equal(dun.booking.dunningStage, 1);

  store.saveCancellationRules({ reinforcedBareme: false });
  store.bookings = store.bookings.filter(item => item.id !== b.id);
  store.notify(true);
});
