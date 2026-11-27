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
  buildSeasonalAudience,
  getSeasonalCampaignTemplates,
  summarizeGuestDietaries,
  buildInviteEmailContent
} = await import('../src/phase2Engine.js');
const { store } = await import('../src/store.js');

test('Milestone 4: B2B Nominative Invites Normal vs Surprise hide venue in surprise mode + RSVP dietaries aggregate', () => {
  const normalMail = buildInviteEmailContent({
    mode: 'normal',
    booking: { id: 'LM-INV1', companyName: 'Delhaize', date: '2026-12-18', timeSlot: '18:00 - 21:00' },
    guestEmail: 'alice@delhaize.be',
    rsvpUrl: 'https://lasermagic.be/confirm.html?id=LM-INV1&rsvp=abc'
  });
  assert.ok(normalMail.subject.includes('Delhaize'));
  assert.ok(normalMail.html.includes('Vilvoorde'));

  const surpriseMail = buildInviteEmailContent({
    mode: 'surprise',
    booking: { id: 'LM-INV1', companyName: 'Delhaize', date: '2026-12-18', timeSlot: '18:00 - 21:00' },
    guestEmail: 'bob@delhaize.be',
    rsvpUrl: 'https://lasermagic.be/confirm.html?id=LM-INV1&rsvp=def'
  });
  assert.ok(surpriseMail.subject.toLowerCase().includes('surprise'));
  assert.equal(surpriseMail.html.includes('Laser Magic'), false);

  const summary = summarizeGuestDietaries([
    { status: 'going', dietary: 'halal', allergies: '' },
    { status: 'going', dietary: 'vegetarian', allergies: 'Noix' },
    { status: 'going', dietary: 'halal', allergies: '' },
    { status: 'declined', dietary: 'halal', allergies: '' }
  ]);
  assert.equal(summary.goingCount, 3);
  assert.equal(summary.halalCount, 2);
  assert.equal(summary.vegetarianCount, 1);
  assert.deepEqual(summary.allergies, ['Noix']);
});

test('Milestone 4: Seasonal FWB vs Vlaanderen campaign audience enforces strict GDPR Opt-In only', () => {
  const templates = getSeasonalCampaignTemplates();
  assert.ok(templates.some(t => t.id === 'fwb_rentree'));
  assert.ok(templates.some(t => t.id === 'vl_rentree'));
  assert.ok(templates.some(t => t.id === 'noel'));
  assert.ok(templates.some(t => t.id === 'nouvel_an'));

  const audience = buildSeasonalAudience({
    bookings: [
      { email: 'fr.optin@test.be', lang: 'fr', universe: 'birthday', marketingOptIn: true },
      { email: 'nl.optin@test.be', lang: 'nl', universe: 'birthday', marketingOptIn: true },
      { email: 'no.optin@test.be', lang: 'fr', universe: 'birthday', marketingOptIn: false },
      { email: 'unsub@test.be', lang: 'fr', universe: 'birthday', marketingOptIn: true, marketingUnsubscribedAt: '2026-10-01T00:00:00Z' }
    ],
    regionFilter: 'fr'
  });
  assert.equal(audience.length, 1);
  assert.equal(audience[0].email, 'fr.optin@test.be');
});

test('Milestone 4: Store HR invites batch, RSVP submit, L+1 review (unconditional Google URL), HR history & Staff shifts', () => {
  assert.equal(typeof store.sendHrGuestInvites, 'function');
  assert.equal(typeof store.submitGuestRsvp, 'function');
  assert.equal(typeof store.submitEventReview, 'function');
  assert.equal(typeof store.getCompanyPortalHistory, 'function');
  assert.equal(typeof store.saveStaffShift, 'function');

  const b = store.addBooking({
    id: 'LM-P2-1',
    customerName: 'HR Proximus',
    companyName: 'Proximus SA',
    vatNumber: 'BE0202239951',
    email: 'hr@proximus.be',
    phone: '+32477001122',
    isCorporate: true,
    universe: 'teambuilding',
    date: '2026-12-22',
    timeSlot: '18:00 - 21:00',
    players: 15,
    totalAmount: 500,
    status: 'confirmed'
  });

  const invited = store.sendHrGuestInvites(b.id, ['u1@proximus.be', 'u2@proximus.be'], { mode: 'surprise' });
  assert.equal(invited.invites.length, 2);
  assert.equal(invited.booking.inviteMode, 'surprise');

  const token = invited.invites[0].rsvpToken;
  const rsvpRes = store.submitGuestRsvp(b.id, { rsvpToken: token, name: 'Jean U1', status: 'going', dietary: 'halal', allergies: 'Arachides' });
  assert.equal(rsvpRes.ok, true);
  assert.equal(rsvpRes.summary.halalCount, 1);

  const review = store.submitEventReview(b.id, { rating: 3, comment: 'Musique un peu forte' });
  assert.equal(review.rating, 3);
  assert.equal(review.feedbackType, 'internal_followup');

  const hist = store.getCompanyPortalHistory(b);
  assert.ok(hist.some(h => h.id === b.id));

  const shift = store.saveStaffShift({ staffName: 'Karim El Amrani', role: 'Animateur / Briefing', date: '2026-12-22', startTime: '17:00', endTime: '22:00', contractType: 'student', hourlyRate: 14.5 });
  assert.equal(shift.contractType, 'student');
  assert.equal(shift.dimonaReminderRequired, true);

  store.bookings = store.bookings.filter(item => item.id !== b.id);
  store.notify(true);
});
