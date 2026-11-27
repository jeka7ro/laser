import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = {
  _d: {},
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; }
};
globalThis.window = { location: { hostname: 'localhost', origin: 'https://lasermagic.be' } };

const { store } = await import('../src/store.js');
const { sendEmailNotification, sendWhatsAppNotification } = await import('../src/notifications.js');

test('5-Place / 30-Min Agenda engine generates 31 slots and enforces reserve place 5 toggle', () => {
  const testDate = '2026-12-09';
  const day = store.getDayAgendaState(testDate);
  assert.equal(day.slotsList.length, 31);
  const slot14 = day.slots['14:00'];
  assert.equal(slot14.activePlacesCount, 4);
  assert.equal(slot14.places[4], false);

  store.toggleSlotPlace(testDate, '14:00', 4);
  const updated = store.getDayAgendaState(testDate).slots['14:00'];
  assert.equal(updated.activePlacesCount, 5);
  assert.equal(updated.places[4], true);
});

test('Weekday Team Building conflict detector blocks children on occupied weekday slot', () => {
  const testDate = '2026-12-16'; // Wednesday
  const tb = store.createQuoteOption({
    date: testDate,
    startTime: '18:00',
    timeSlot: '18:00 - 20:00',
    packageId: 'tb_pizza',
    players: 14,
    companyName: 'Test Conflict NV',
    customerName: 'Marc',
    vatNumber: 'BE0477123456',
    phone: '+32470998877',
    email: 'marc@conflict.be'
  });
  assert.equal(tb.status, 'option');
  assert.equal(store.hasWeekdayTeamBuildingConflict(testDate, '18:00'), true);
  store.expireQuoteOption(tb.id);
  assert.equal(store.getById(tb.id).status, 'option_expired');
  store.reactivateQuoteOption(tb.id);
  assert.equal(store.getById(tb.id).status, 'option');
  store.acceptQuoteOption(tb.id);
  assert.equal(store.getById(tb.id).status, 'confirmed');
});

test('3-Stage J-7 / J-1 / Day-J modification floors enforce -3 and -2 margins + playing parents', () => {
  const bday = store.addBooking({
    customerName: 'Parent Test',
    phone: '+32471223344',
    email: 'parent-mod@test.be',
    packageId: 'fun',
    packageName: 'Formule Fun',
    category: 'birthday',
    date: '2026-12-12',
    timeSlot: '14:00 - 16:00',
    startTime: '14:00',
    players: 14,
    baselineAtLock: 14,
    retainedLastWeek: 12,
    unitPrice: 26,
    totalAmount: 364,
    depositPaid: 20,
    balanceDue: 344
  });

  const s1 = store.getParticipantModificationState(bday, 'weekly_open');
  const s2 = store.getParticipantModificationState(bday, 'last_week');
  const s3 = store.getParticipantModificationState(bday, 'day_j');
  assert.equal(s1.billableFloor, 8);
  assert.equal(s2.billableFloor, 11);
  assert.equal(s3.billableFloor, 10);

  store.updateParticipantCountByClient(bday.id, { players: 9, playingParents: 2, simulatedStage: 'day_j' });
  const after = store.getById(bday.id);
  assert.equal(after.players, 9);
  assert.equal(after.billablePlayers, 10);
  assert.equal(after.totalAmount, 284);
});

test('Belgian deposit non-deletion, GDPR Opt-In guard & Art. 17 anonymization preserve ledger amounts', async () => {
  const booking = store.addBooking({
    customerName: 'Deposit GDPR Test',
    email: 'gdpr-dep@test.be',
    phone: '+32472556677',
    packageName: 'Formule Fun',
    date: '2026-12-21',
    timeSlot: '14:00 - 16:00',
    players: 10,
    unitPrice: 26,
    totalAmount: 260,
    depositPaid: 20,
    paymentMethod: 'bancontact',
    marketingOptIn: false
  });

  const blockedEmail = await sendEmailNotification({ booking, type: 'birthday_coupon' });
  const blockedWa = await sendWhatsAppNotification({ booking, type: 'birthday_coupon' });
  assert.equal(blockedEmail.blockedByCompliance, true);
  assert.equal(blockedWa.blockedByCompliance, true);

  const delRes = store.cancelBookingSilently(booking.id, { permanentDelete: true });
  assert.equal(delRes.action, 'archived_fiscal_protection');
  assert.ok(store.getById(booking.id));

  const cli = store.getClients().find(c => c.email === 'gdpr-dep@test.be');
  const exported = store.exportClientGdprData(cli.id);
  assert.equal(exported.clientProfile.customerName, 'Deposit GDPR Test');

  const anon = store.anonymizeClientGdpr(cli.id);
  assert.equal(anon.success, true);
  assert.equal(store.getById(booking.id).customerName, 'Client Anonymisé (RGPD Art. 17)');
  assert.equal(store.getById(booking.id).depositPaid, 20);
  assert.equal(store.getActiveBookingForTable(store.getById(booking.id).tableNumber, '2026-12-21')?.id === booking.id, false);
});
