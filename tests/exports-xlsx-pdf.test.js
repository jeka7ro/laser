import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = {
  _d: {},
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; }
};
globalThis.window = { location: { hostname: 'localhost', origin: 'https://lasermagic.be' } };

const { buildMultiSheetXlsxBytes, buildPdfDocumentBytes } = await import('../src/officeExport.js');
const { getLegalConfig, configureTenantLegal, resetTenantLegal, applyTenantTheme, BELGIAN_COMPANY_LEGAL } = await import('../src/legalConfig.js');

test('Multi-sheet XLSX builder emits authentic ZIP OOXML container with 3 worksheets & formula neutralization', () => {
  const bytes = buildMultiSheetXlsxBytes([
    {
      name: 'Journal Ventes',
      headers: ['Date', 'Référence', 'Client', 'Total TVAC (€)'],
      rows: [
        ['2026-12-20', 'FAC-2026-0001', '=CMD|"/C calc"!A0', 1400],
        ['2026-12-21', 'NC-2026-0001', 'KBC Bank NV', -240]
      ]
    },
    {
      name: 'Ventilation TVA',
      headers: ['Taux TVA', 'Base HT (€)', 'TVA (€)'],
      rows: [['21%', 100, 21]]
    },
    {
      name: 'Bar & POSGARD',
      headers: ['Table', 'Article', 'Statut POSGARD'],
      rows: [[3, 'Jupiler 25cl', 'Encaissé']]
    }
  ]);

  assert.ok(bytes instanceof Uint8Array && bytes.length > 500);
  // ZIP local file magic bytes PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const text = Buffer.from(bytes).toString('utf8');
  assert.ok(text.includes('xl/workbook.xml'));
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('xl/worksheets/sheet2.xml'));
  assert.ok(text.includes('xl/worksheets/sheet3.xml'));
  assert.ok(text.includes('Journal Ventes'));
  // Formula payload must be neutralized with leading apostrophe while negative number stays numeric
  assert.ok(!text.includes('<t>=CMD|'), 'Raw leading = formula must never appear in XLSX XML');
  assert.ok(text.includes('&apos;=CMD|') || text.includes("'=CMD|"), 'Formula injection string must be neutralized in XLSX XML');
  assert.ok(text.includes('<v>-240</v>'), 'Negative numeric accounting cell must stay numeric');
});

test('Direct PDF generator emits standards-compliant %PDF-1.4 document with WinAnsi € support', () => {
  const pdfBytes = buildPdfDocumentBytes({
    title: 'FACTURE FAC-2026-0001',
    subtitle: 'KDS Vilvoorde BV · BCE BE0632827109',
    lines: [
      'Client : KBC Bank NV (TVA BE0403262553)',
      'Montant total : 1.400,00 EUR (€)',
      'Communication structurée : +++042/2026/00097+++'
    ]
  });

  assert.ok(pdfBytes instanceof Uint8Array && pdfBytes.length > 300);
  const ascii = Buffer.from(pdfBytes).toString('latin1');
  assert.ok(ascii.startsWith('%PDF-1.4\n'));
  assert.ok(ascii.includes('/Encoding /WinAnsiEncoding'));
  assert.ok(ascii.includes('xref\n'));
  assert.ok(ascii.trimEnd().endsWith('%%EOF'));
});

test('Multi-tenant configuration overrides BELGIAN_COMPANY_LEGAL and cleanly resets', () => {
  assert.equal(getLegalConfig().legalName, 'KDS Vilvoorde BV');
  configureTenantLegal({
    brandName: 'Arena Ghent',
    legalName: 'Ghent Leisure BV',
    vatNumber: 'BE0999888777'
  }, false);
  assert.equal(getLegalConfig().legalName, 'Ghent Leisure BV');
  assert.equal(BELGIAN_COMPANY_LEGAL.vatNumber, 'BE0999888777');

  resetTenantLegal(false);
  assert.equal(getLegalConfig().legalName, 'KDS Vilvoorde BV');
  assert.equal(BELGIAN_COMPANY_LEGAL.vatNumber, 'BE0632827109');
});

test('Apple Tahoe applyTenantTheme enforces WCAG AA foreground across extreme colors (#0F172A, #FACC15, #E11D48)', () => {
  const darkNavy = applyTenantTheme('#0F172A');
  assert.equal(darkNavy.foreground, '#FFFFFF');
  const brightYellow = applyTenantTheme('#FACC15');
  assert.equal(brightYellow.foreground, '#111113');
  const vividCoral = applyTenantTheme('#E11D48');
  assert.equal(vividCoral.foreground, '#FFFFFF');
});
