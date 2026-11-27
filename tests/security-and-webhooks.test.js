import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import esbuild from 'esbuild';

globalThis.localStorage = {
  _d: {},
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); },
  removeItem(k) { delete this._d[k]; }
};
globalThis.window = { location: { hostname: 'localhost', origin: 'https://lasermagic.be' } };

const { escapeHtml, sanitizeCsvCell } = await import('../src/i18n.js');

async function loadTsFunction(filePath, envEntries = []) {
  const envMap = new Map(envEntries);
  globalThis.Netlify = { env: { get: (k) => envMap.get(k) } };
  const built = esbuild.buildSync({
    entryPoints: [filePath],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false
  });
  return await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
}

test('escapeHtml and sanitizeCsvCell neutralize XSS and CSV formula injection', () => {
  const xss = escapeHtml('" onerror="alert(1)" <script>');
  assert.ok(!xss.includes('"') && !xss.includes('<') && !xss.includes('>'));
  const formula = sanitizeCsvCell('=HYPERLINK("http://evil","x")');
  const neg = sanitizeCsvCell('-20.50');
  assert.ok(formula.startsWith('"\'='));
  assert.equal(neg, '"-20.50"');
});

test('payment-webhook.mts verifies Stripe HMAC-SHA256 signatures & rejects forged signatures', async () => {
  const mod = await loadTsFunction('./netlify/functions/payment-webhook.mts', [
    ['SUPABASE_URL', 'https://example.supabase.co'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'srv_key_123456'],
    ['STRIPE_WEBHOOK_SECRET', 'whsec_test_999']
  ]);
  const handler = mod.default;

  const forgedRes = await handler(new Request('https://lasermagic.be/.netlify/functions/payment-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=00deadbeef` },
    body: JSON.stringify({ type: 'checkout.session.completed' })
  }));
  assert.equal(forgedRes.status, 401);

  const ts = Math.floor(Date.now() / 1000);
  const raw = JSON.stringify({ id: 'evt_test', type: 'payment_intent.created', data: { object: {} } });
  const sig = crypto.createHmac('sha256', 'whsec_test_999').update(`${ts}.${raw}`).digest('hex');
  const okRes = await handler(new Request('https://lasermagic.be/.netlify/functions/payment-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': `t=${ts},v1=${sig}` },
    body: raw
  }));
  assert.equal(okRes.status, 200);
});

test('send-whatsapp.mts, public-booking.mts & scheduled-automation.mts enforce auth & schedules', async () => {
  const env = [
    ['SUPABASE_URL', 'https://example.supabase.co'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'srv_key_123456'],
    ['VITE_DEMO_MODE', 'false']
  ];
  const waHandler = (await loadTsFunction('./netlify/functions/send-whatsapp.mts', env)).default;
  const waRes = await waHandler(new Request('https://lasermagic.be/.netlify/functions/send-whatsapp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ toPhone: '+32475112233', message: 'Promo' })
  }));
  assert.equal(waRes.status, 401);

  const pbHandler = (await loadTsFunction('./netlify/functions/public-booking.mts', env)).default;
  const badDate = await pbHandler(new Request('https://lasermagic.be/.netlify/functions/public-booking?action=availability&date=2026/12/01'));
  assert.equal(badDate.status, 400);
  const noTok = await pbHandler(new Request('https://lasermagic.be/.netlify/functions/public-booking?action=get_portal&id=LM-8420'));
  assert.equal(noTok.status, 401);

  const cronMod = await loadTsFunction('./netlify/functions/scheduled-automation.mts', env);
  assert.equal(cronMod.config?.schedule, '0 * * * *');
});
