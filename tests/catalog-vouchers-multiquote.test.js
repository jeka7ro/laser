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

const { store } = await import('../src/store.js');

test('Milestone 2: Admin can edit packages, move groups (short/dinner) & add custom package dynamically', () => {
  assert.equal(typeof store.getPackagesCatalog, 'function');
  assert.equal(typeof store.savePackageOverride, 'function');

  store.savePackageOverride({
    id: 'tb_afterwork',
    universe: 'teambuilding',
    groupType: 'dinner',
    price: 49,
    minPlayers: 12,
    title: { fr: 'Afterwork XL (Personnalisé)', nl: 'Afterwork XL', en: 'Afterwork XL' }
  });

  store.savePackageOverride({
    id: 'tb_custom_gala',
    universe: 'teambuilding',
    groupType: 'dinner',
    price: 59,
    minPlayers: 20,
    durationMinutes: 210,
    vatSplit: { games6: 20, food12: 25, drinks21: 14 },
    title: { fr: 'Soirée Gala Custom', nl: 'Gala Custom', en: 'Custom Gala' },
    active: true
  });

  const cat = store.getPackagesCatalog();
  const updatedAfterwork = cat.teambuilding.find(p => p.id === 'tb_afterwork');
  const customPkg = cat.teambuilding.find(p => p.id === 'tb_custom_gala');

  assert.equal(updatedAfterwork.price, 49);
  assert.equal(updatedAfterwork.groupType, 'dinner');
  assert.equal(updatedAfterwork.minPlayers, 12);
  assert.ok(customPkg);
  assert.equal(customPkg.price, 59);

  store.resetPackagesCatalog();
});

test('Milestone 2: Online Gift Voucher creation, EVG/B2B 12€ batch, strict non-extendable expiry & redemption', () => {
  assert.equal(typeof store.createGiftVoucher, 'function');
  assert.equal(typeof store.generateB2bEventVouchers, 'function');

  const v = store.createGiftVoucher({
    amount: 75,
    theme: 'noel',
    recipientName: 'Claire Vermeulen',
    buyerName: 'Jean Vermeulen',
    buyerEmail: 'jean@vermeulen.be',
    validityDays: 365
  });

  assert.match(v.code, /^BON-\d{4}-/);
  assert.equal(v.nonExtendable, true);
  assert.equal(v.theme, 'noel');
  assert.equal(store.validateGiftVoucher(v.code).valid, true);

  const batch = store.generateB2bEventVouchers('LM-BATCH-1', { count: 3, unitValue: 12, companyName: 'Delhaize' });
  assert.equal(batch.length, 3);
  assert.equal(batch[0].initialAmount, 12);
  assert.equal(batch[0].kind, 'b2b_12');
});

test('Milestone 2: Multi-Formula Comparative Quote (Option A ±35€ vs Option B ±45€) switches pricing before Bon pour accord', () => {
  assert.equal(typeof store.createComparativeQuoteOption, 'function');
  assert.equal(typeof store.selectComparativeQuoteOption, 'function');

  const futureDate = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
  const quote = store.createComparativeQuoteOption({
    customerName: 'Laura De Smet',
    companyName: 'Proximus Team',
    vatNumber: 'BE0202239951',
    email: 'laura@proximus.be',
    phone: '+32477889900',
    date: futureDate,
    timeSlot: '18:00 - 21:30',
    players: 20,
    options: [
      { id: 'opt_pizza', label: 'Formule Pizza Team (±35 €)', unitPrice: 35, vatSplit: { games6: 18, food12: 12, drinks21: 5 } },
      { id: 'opt_vip', label: 'Formule Grill & VIP (±45 €)', unitPrice: 45, vatSplit: { games6: 18, food12: 18, drinks21: 9 } }
    ]
  });

  assert.equal(quote.status, 'option');
  assert.equal(quote.quoteOptions.length, 2);
  assert.equal(quote.totalAmount, 700); // Option A: 20 * 35

  const switched = store.selectComparativeQuoteOption(quote.id, 1);
  assert.equal(switched.selectedQuoteOptionIndex, 1);
  assert.equal(switched.unitPrice, 45);
  assert.equal(switched.totalAmount, 900); // Option B: 20 * 45

  const signed = store.acceptQuoteOption(quote.id, { signerName: 'Laura De Smet', signerRole: 'HR Partner' });
  assert.equal(signed.ok, true);
  assert.equal(signed.booking.totalAmount, 900);

  store.bookings = store.bookings.filter(item => item.id !== quote.id);
  store.notify(true);
});
