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

const { reconcileBankTransactions, buildWeeklyPlanningSheets } = await import('../src/bankReconciler.js');
const { store } = await import('../src/store.js');

test('Milestone 3: Bank reconciliation auto-matches Modulo 97 +++xxx/xxxx/xxxxx+++ & flags ambiguous in A verifier', () => {
  const bookings = [
    {
      id: 'LM-BNK-1',
      customerName: 'Solvay Events',
      companyName: 'Solvay NV',
      structuredComm: '+++090/9337/55493+++',
      totalAmount: 500,
      depositPaid: 0,
      balanceDue: 500,
      status: 'confirmed'
    },
    {
      id: 'LM-BNK-2',
      customerName: 'Sophie Dubois',
      companyName: 'Dubois Consult',
      structuredComm: '+++123/4567/89012+++',
      totalAmount: 360,
      depositPaid: 0,
      balanceDue: 360,
      status: 'confirmed'
    }
  ];

  const txs = [
    {
      id: 'TX-1',
      date: '2026-11-27',
      amount: 500,
      counterparty: 'SOLVAY NV',
      remittanceInfo: 'Virement +++090/9337/55493+++ facture team building'
    },
    {
      id: 'TX-2',
      date: '2026-11-27',
      amount: 360,
      counterparty: 'DUBOIS S.',
      remittanceInfo: 'Facture Laser Magic sans communication'
    },
    {
      id: 'TX-3',
      date: '2026-11-27',
      amount: 42.5,
      counterparty: 'INCONNU BV',
      remittanceInfo: 'Paiement divers'
    }
  ];

  const res = reconcileBankTransactions(txs, bookings);
  assert.equal(res.matched.length, 1);
  assert.equal(res.matched[0].bookingId, 'LM-BNK-1');
  assert.equal(res.needsReview.length, 1);
  assert.equal(res.needsReview[0].suggestedBookingId, 'LM-BNK-2');
  assert.equal(res.unmatched.length, 1);
});

test('Milestone 3: Weekly planning builder creates Mon-Sun schedule + kitchen summary sheets', () => {
  const sheets = buildWeeklyPlanningSheets('2026-11-23', [
    { id: 'LM-W1', date: '2026-11-23', timeSlot: '14:00 - 16:00', arena: 'jungle', packageName: 'Fun', customerName: 'Lucas', players: 12, tableNumber: 2, status: 'confirmed', balanceDue: 292 }
  ]);
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].name, 'Planning Semaine');
  assert.ok(sheets[0].rows.some(r => r.includes('LM-W1')));
});

test('Milestone 3: Store cascade unlock detection, abandoned cart GDPR opt-in & 1-click bank approval', () => {
  assert.equal(typeof store.saveAbandonedCartDraft, 'function');
  assert.equal(typeof store.getCascadeUnlockAlerts, 'function');
  assert.equal(typeof store.approveBankReviewMatch, 'function');

  // Blocked without Opt-In
  const blocked = store.saveAbandonedCartDraft({ email: 'noopt@test.be', marketingOptIn: false, universe: 'birthday' });
  assert.equal(blocked.stored, false);

  const saved = store.saveAbandonedCartDraft({ email: 'optin@test.be', marketingOptIn: true, universe: 'birthday', date: '2026-12-20', playersCount: 12 });
  assert.equal(saved.stored, true);
  store.clearAbandonedCartDraft('optin@test.be');

  const cascades = store.getCascadeUnlockAlerts('2026-12-20');
  assert.equal(typeof cascades.triggered, 'boolean');

  // Auto-reconcile exact structured comm & 1-click approve needsReview in Store
  const b1 = store.addBooking({
    id: 'LM-SYNC-1',
    customerName: 'Sync Auto NV',
    email: 'auto@sync.be',
    phone: '+32470000111',
    date: '2026-12-21',
    timeSlot: '18:00 - 20:00',
    totalAmount: 400,
    depositPaid: 0,
    balanceDue: 400,
    structuredComm: '+++090/9337/55493+++'
  });
  const b2 = store.addBooking({
    id: 'LM-SYNC-2',
    customerName: 'Dupont Jean',
    email: 'dupont@sync.be',
    phone: '+32470000222',
    date: '2026-12-21',
    timeSlot: '19:00 - 21:00',
    totalAmount: 275,
    depositPaid: 0,
    balanceDue: 275,
    structuredComm: '+++111/2222/33333+++'
  });

  const recRes = store.applyBankReconciliationMatches([
    { id: 'TX-AUTO-1', amount: 400, counterparty: 'SYNC AUTO NV', remittanceInfo: 'Virement +++090/9337/55493+++', date: '2026-11-27' },
    { id: 'TX-REV-2', amount: 275, counterparty: 'DUPONT JEAN', remittanceInfo: 'Paiement Laser', date: '2026-11-27' }
  ]);
  assert.equal(recRes.matched.length, 1);
  assert.equal(store.getById(b1.id).balanceDue, 0);
  assert.equal(store.getBankReviewQueue().some(q => q.txId === 'TX-REV-2'), true);

  store.approveBankReviewMatch('TX-REV-2', b2.id);
  assert.equal(store.getById(b2.id).balanceDue, 0);
  assert.equal(store.getBankReviewQueue().some(q => q.txId === 'TX-REV-2'), false);

  store.bookings = store.bookings.filter(item => item.id !== b1.id && item.id !== b2.id);
  store.notify(true);
});
