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
const {
  buildBelgianAccountingSoftwareRows,
  buildFiscalDocumentFromBooking
} = await import('../src/billingEngine.js');
const {
  computeConsentDigest,
  buildGdprSubjectExportPayload,
  runGdprRetentionSweep,
  saveCookieConsentState,
  getCookieConsentState
} = await import('../src/complianceEngine.js');
const {
  buildCalendarMonthGrid,
  shiftYearMonth,
  getPickerDict,
  parseIsoParts
} = await import('../src/appleDatePicker.js');

test('Planning Drag & Drop target validation (weekday B2B conflict + Fusion upgrade) & 1-click Undo', () => {
  store.resetDemoData();
  const b2b = store.addBooking({
    customerName: 'Big Corp Team',
    email: 'hr@bigcorp.be',
    phone: '+32477112233',
    isCorporate: true,
    category: 'teambuilding',
    packageId: 'tb_pizza',
    packageName: 'Team Building Pizza',
    date: '2026-12-26',
    startTime: '18:00',
    timeSlot: '18:00 - 20:00',
    players: 25,
    unitPrice: 35,
    totalAmount: 875,
    arena: 'combined'
  });

  // Dropping a 25-player group onto single Jungle (22 max) automatically suggests Mode Fusion (44 max)
  const checkDrop = store.canDropBookingOnTarget(b2b.id, '2026-12-26', '18:00', { targetArena: 'jungle' });
  assert.equal(checkDrop.allowed, true);
  assert.equal(checkDrop.upgradeToCombined, true);

  // Two normal groups (14p + 10p = 24p > 22p) overlapping at 18:30 must NOT silently fuse into combined
  const g1 = store.addBooking({
    customerName: 'Group 10',
    email: 'g10@test.be',
    phone: '+32470000010',
    date: '2026-12-28',
    startTime: '18:00',
    endTime: '20:00',
    timeSlot: '18:00 - 20:00',
    players: 10,
    arena: 'jungle'
  });
  const g2 = store.addBooking({
    customerName: 'Group 14',
    email: 'g14@test.be',
    phone: '+32470000014',
    date: '2026-12-28',
    startTime: '16:00',
    endTime: '18:00',
    timeSlot: '16:00 - 18:00',
    players: 14,
    arena: 'prison'
  });
  const overlapCheck = store.canDropBookingOnTarget(g2.id, '2026-12-28', '19:00', { targetArena: 'jungle' });
  assert.equal(overlapCheck.allowed, false);
  assert.ok(overlapCheck.reason.includes('jungle'));

  // Preserve non-2h duration (e.g. 210 min 18:00-21:30) and restore addons on Undo
  const bLong = store.addBooking({
    customerName: 'Long Event',
    email: 'long@test.be',
    phone: '+32470000020',
    date: '2026-12-29',
    startTime: '18:00',
    endTime: '21:30',
    timeSlot: '18:00 - 21:30',
    players: 18,
    arena: 'combined',
    addons: []
  });
  const movedLong = store.moveBookingToSlot(bLong.id, '2026-12-29', '17:00', {
    addons: [{ id: 'minigolf', name: 'Minigolf Fluo 18 Trous', qty: 18 }]
  });
  assert.equal(movedLong.endTime, '20:30');
  assert.equal(movedLong.addons.length, 1);
  const undoneLong = store.undoLastTimelineMove();
  assert.equal(undoneLong.startTime, '18:00');
  assert.equal(undoneLong.addons.length, 0);

  const moved = store.moveBookingToSlot(b2b.id, '2026-12-27', '15:30', { arena: 'combined', tableNumber: 6, activatePlaceIdx: 4 });
  assert.equal(moved.date, '2026-12-27');
  assert.equal(moved.startTime, '15:30');
  assert.equal(moved.tableNumber, 6);

  const undone = store.undoLastTimelineMove();
  assert.equal(undone.date, '2026-12-26');
  assert.equal(undone.startTime, '18:00');
});

test('AR n°1 Fiscal Lock, VIES consultation proof & WinBooks/Exact Belgian PCMN accounting export', () => {
  store.resetDemoData();
  const invTarget = store.addBooking({
    customerName: 'KBC Event',
    companyName: 'KBC Bank NV',
    vatNumber: 'BE0403262553',
    vatVerificationProof: {
      consultationNumber: 'VIES-BE0403262553-202611271550',
      checkedAt: '2026-11-27T15:50:00.000Z',
      provider: 'VIES (API Directe Commission Européenne)'
    },
    email: 'events@kbc.be',
    phone: '+3224291111',
    isCorporate: true,
    packageId: 'tb_vip',
    packageName: 'Team Building VIP',
    date: '2026-12-12',
    startTime: '14:00',
    timeSlot: '14:00 - 16:00',
    players: 15,
    unitPrice: 40,
    subtotal: 600,
    totalAmount: 600,
    depositPaid: 180,
    balanceDue: 420,
    vatSplit: { games6: 25, food12: 10, drinks21: 5 }
  });

  const issued = store.issueInvoiceForBooking(invTarget.id);
  assert.equal(store.isBookingFiscalLocked(issued), true);
  assert.ok(issued.invoiceNumber.startsWith('FAC-'));

  const doc = buildFiscalDocumentFromBooking(issued);
  assert.equal(doc.vatVerificationProof.consultationNumber, 'VIES-BE0403262553-202611271550');

  const pcmnRows = buildBelgianAccountingSoftwareRows([issued], 'winbooks');
  assert.ok(pcmnRows.some(r => r.account === '400000' && r.journal === 'VEN' && r.amountEur === 600));
  assert.ok(pcmnRows.some(r => r.account === '700100' && r.vatCode === 'BE6'));
  assert.ok(pcmnRows.some(r => r.account === '451000'));
});

test('Simple POSGARD Soldé flag, Legal Audit Trail, GDPR Art. 15 export, ePrivacy & J+30 retention sweep', async () => {
  store.resetDemoData();
  const birthday = store.addBooking({
    customerName: 'Sophie Laurent',
    email: 'sophie.laurent@test.be',
    phone: '+32476998877',
    category: 'birthday',
    childName: 'Noa',
    childAge: 9,
    specialNotes: 'Allergie arachides + Halal',
    packageId: 'fun',
    packageName: 'Formule Fun',
    date: '2026-09-01',
    startTime: '14:00',
    timeSlot: '14:00 - 16:00',
    players: 10,
    unitPrice: 26,
    totalAmount: 260,
    depositPaid: 20,
    balanceDue: 240,
    status: 'confirmed',
    tableNumber: 3
  });

  // Section 7 PDF simple POSGARD "soldé" mark
  store.recordBalancePayment(birthday.id, 240, 'caisse_posgard');
  store.updateBooking(birthday.id, { posgardPaid: true });
  assert.equal(store.getById(birthday.id).posgardPaid, true);
  assert.equal(store.getById(birthday.id).balanceDue, 0);

  const digest = await computeConsentDigest(`${birthday.id}:cgv:signed`);
  assert.ok(digest.length >= 8);
  const audited = store.recordConsentAuditEntry(birthday.id, 'cgv_accepted', { actor: 'Sophie Laurent', digest });
  assert.equal(audited.legalAuditLog[0].action, 'cgv_accepted');

  const gdprExport = buildGdprSubjectExportPayload(audited);
  assert.equal(gdprExport.subject.bookingId, birthday.id);
  assert.equal(gdprExport.accountingRetention.totalTvacEur, 260);

  const sweep = runGdprRetentionSweep(store.getAll(), (id, meta) => store.anonymizeBookingGdpr(id, meta), {
    retentionDays: 30,
    referenceDateStr: '2026-11-27'
  });
  assert.ok(sweep.purgedIds.includes(birthday.id));

  const postPurge = store.getById(birthday.id);
  assert.equal(postPurge.gdprAnonymized, true);
  assert.equal(postPurge.totalAmount, 260);
  assert.equal(postPurge.depositPaid, 260);

  saveCookieConsentState({ analytics: false, marketing: false });
  assert.equal(getCookieConsentState().analytics, false);
});

test('Apple Tahoe Date Picker grid matrix, UTC month shifting & FR/NL/EN dictionary (zero OS locale leakage)', () => {
  const nov2026 = buildCalendarMonthGrid(2026, 11);
  assert.equal(nov2026.length, 42);
  assert.equal(nov2026[0].iso, '2026-10-26');
  assert.equal(nov2026[0].inMonth, false);
  assert.equal(nov2026[6].iso, '2026-11-01');
  assert.equal(nov2026[6].inMonth, true);
  assert.equal(nov2026[35].iso, '2026-11-30');
  assert.equal(nov2026[35].inMonth, true);
  assert.equal(nov2026[41].iso, '2026-12-06');
  assert.equal(nov2026[41].inMonth, false);

  const febLeap = buildCalendarMonthGrid(2024, 2);
  assert.ok(febLeap.some(c => c.iso === '2024-02-29' && c.inMonth));
  const febCommon = buildCalendarMonthGrid(2026, 2);
  assert.equal(febCommon.some(c => c.iso === '2026-02-29'), false);

  assert.deepEqual(shiftYearMonth(2026, 1, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftYearMonth(2026, 12, 1), { year: 2027, month: 1 });

  assert.deepEqual(parseIsoParts('2026-11-27'), { year: 2026, month: 11, day: 27 });
  assert.equal(parseIsoParts('invalid-date'), null);

  for (const [lang, todayLbl, clearLbl] of [
    ['fr', "Aujourd'hui", 'Effacer'],
    ['nl', 'Vandaag', 'Wissen'],
    ['en', 'Today', 'Clear']
  ]) {
    const d = getPickerDict(lang);
    assert.equal(d.today, todayLbl);
    assert.equal(d.clear, clearLbl);
    assert.equal(d.months.length, 12);
    assert.equal(d.weekdays.length, 7);
    assert.equal(JSON.stringify(d).includes('Astăzi'), false);
    assert.equal(JSON.stringify(d).includes('Şterge'), false);
  }
});
