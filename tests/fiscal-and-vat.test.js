import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = {
  _d: {},
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; }
};
globalThis.window = { location: { hostname: 'localhost', origin: 'https://lasermagic.be' } };

const { BELGIAN_COMPANY_LEGAL, getLegalDocumentHtml, getEmailLegalFooterHtml } = await import('../src/legalConfig.js');
const { computeVatBreakdown, generateStructuredCommunication, store } = await import('../src/store.js');
const { buildFiscalDocumentFromBooking, generatePeppolUblXml } = await import('../src/billingEngine.js');

test('Belgian legal entity identity matches KDS Vilvoorde BV / BCE BE0632827109 / Peppol 0208', () => {
  assert.equal(BELGIAN_COMPANY_LEGAL.legalName, 'KDS Vilvoorde BV');
  assert.equal(BELGIAN_COMPANY_LEGAL.vatNumber, 'BE0632827109');
  assert.equal(BELGIAN_COMPANY_LEGAL.peppolParticipantId, '0208:0632827109');
  assert.ok(BELGIAN_COMPANY_LEGAL.registeredAddress.includes('Leuvensesteenweg 331'));
  for (const docType of ['cgv', 'privacy', 'withdrawal', 'allergens']) {
    for (const lang of ['fr', 'nl', 'en']) {
      const html = getLegalDocumentHtml(docType, lang);
      assert.ok(html.length > 300, `${docType}/${lang} should be populated`);
    }
  }
  const marketingFooter = getEmailLegalFooterHtml('fr', {
    isMarketing: true,
    unsubscribeUrl: 'https://lasermagic.be/.netlify/functions/gdpr-optout?id=LM-1&token=tok'
  });
  assert.ok(marketingFooter.includes('gdpr-optout') && marketingFooter.includes('BE 0632.827.109'));
});

test('Split Belgian VAT (6% sport / 12% food / 21% drinks) sums exactly to TVAC', () => {
  const res = computeVatBreakdown({ games6: 25, food12: 30, drinks21: 15 }, 14);
  assert.equal(res.totalTvac, 980);
  assert.equal(Math.round((res.totalHt + res.totalVat - res.totalTvac) * 100), 0);
});

test('Belgian Modulo 97 structured communication checksum matches base % 97 || 97', () => {
  for (let n = 40; n <= 99; n += 7) {
    const comm = generateStructuredCommunication(n);
    assert.match(comm, /^\+\+\+\d{3}\/\d{4}\/\d{5}\+\+\+$/);
    const digits = comm.replace(/\D/g, '');
    const base = BigInt(digits.slice(0, 10));
    const mod = Number(base % 97n) || 97;
    assert.equal(digits.slice(10), String(mod).padStart(2, '0'));
  }
});

test('Sequential FAC/NC numbering never collides and Peppol BIS 3.0 UBL XML validates 380 & 381', () => {
  const n1 = store.getNextFiscalNumber('invoice');
  const n2 = store.getNextFiscalNumber('invoice');
  assert.notEqual(n1, n2);
  assert.ok(n1.startsWith(`FAC-${new Date().getFullYear()}-`));

  const b2b = store.addBooking({
    customerName: 'Claire Van Damme',
    email: 'claire@kbc.be',
    phone: '+32475910233',
    companyName: 'KBC Bank NV',
    vatNumber: 'BE 0403.262.553',
    billingAddress: 'Havenlaan 2, 1080 Brussel',
    packageId: 'tb_pizza',
    packageName: 'Team Building Pizza',
    date: '2026-12-20',
    timeSlot: '18:00 - 21:30',
    players: 20,
    unitPrice: 70,
    subtotal: 1400,
    totalAmount: 1400,
    depositPaid: 20,
    vatSplit: { games6: 25, food12: 30, drinks21: 15 }
  });
  const invBooking = store.issueInvoiceForBooking(b2b.id);
  const invDoc = buildFiscalDocumentFromBooking(invBooking, {
    docType: 'invoice',
    docNumber: invBooking.invoiceNumber,
    vatSplit: { games6: 25, food12: 30, drinks21: 15 }
  });
  assert.equal(Math.round((invDoc.totalHt + invDoc.totalVat - invDoc.totalTvac) * 100), 0);

  const xmlInv = generatePeppolUblXml(invDoc);
  assert.ok(xmlInv.includes('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>'));
  assert.ok(xmlInv.includes('0632827109') && xmlInv.includes('0403262553'));
  assert.ok(xmlInv.includes('urn:fdc:peppol.eu:2017:poacc:billing:3.0'));

  const cancelRes = store.cancelBookingSilently(invBooking.id, { permanentDelete: true });
  assert.equal(cancelRes.action, 'credit_note_created');
  const ncDoc = buildFiscalDocumentFromBooking(cancelRes.booking, {
    docType: 'credit_note',
    docNumber: cancelRes.creditNoteNumber,
    relatedInvoiceNumber: invBooking.invoiceNumber,
    vatSplit: { games6: 25, food12: 30, drinks21: 15 }
  });
  const xmlNc = generatePeppolUblXml(ncDoc);
  assert.ok(xmlNc.includes('<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>'));
  assert.ok(xmlNc.includes(`<cbc:ID>${invBooking.invoiceNumber}</cbc:ID>`));
});
