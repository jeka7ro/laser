// Online Gift Voucher Storefront (Section 6 bis) — Laser Magic Vilvoorde
import { store, IS_DEMO_MODE } from './store.js';
import { getLang, setLang, formatMoney, escapeHtml } from './i18n.js';
import { getLegalFooterHtml, getLegalConfig, bindLegalModalTriggers, applyTenantTheme } from './legalConfig.js';
import { downloadPdfDocument } from './officeExport.js';

const vState = {
  theme: 'anniversaire',
  amount: 50,
  kind: 'gift',
  recipientName: '',
  buyerName: '',
  buyerEmail: '',
  message: '',
  paymentMethod: 'bancontact',
  issuedVoucher: null
};

const THEME_OPTIONS = [
  { id: 'anniversaire', label: { fr: 'Anniversaire', nl: 'Verjaardag', en: 'Birthday' }, tagline: 'Laser Game Fluo & Gourmandises' },
  { id: 'noel', label: { fr: 'Noël & Fêtes', nl: 'Kerst & Feest', en: 'Holiday Gift' }, tagline: 'Édition Spéciale Hiver' },
  { id: 'paques', label: { fr: 'Pâques & Printemps', nl: 'Pasen & Lente', en: 'Spring & Easter' }, tagline: 'Aventure Multi-Arènes' },
  { id: 'entreprise', label: { fr: 'Entreprise & EVG', nl: 'Bedrijf & Vrijgezellen', en: 'Corporate & EVG' }, tagline: 'Team Building / Enterrement de vie' }
];

function downloadVoucherPdf(v) {
  const legal = getLegalConfig();
  downloadPdfDocument(`Bon-Cadeau-${v.code}.pdf`, {
    title: 'BON CADEAU OFFICIEL · LASER MAGIC',
    subtitle: `${legal.displayName} · ${legal.legalName} (${legal.vatDisplay})`,
    lines: [
      `Code unique à présenter : ${v.code}`,
      `Valeur faciale : ${formatMoney(v.initialAmount)} TVAC`,
      `Thème : ${v.theme.toUpperCase()}`,
      `Bénéficiaire : ${v.recipientName || 'Porteur du bon'}`,
      `Offert par : ${v.buyerName || 'Laser Magic'}`,
      `Émis le : ${new Date(v.createdAt).toLocaleDateString('fr-BE')}`,
      `Valable jusqu'au : ${new Date(v.expiresAt).toLocaleDateString('fr-BE')} (NON PROLONGEABLE — CGV Art. 6 bis)`,
      v.batchNote ? `Dédicace / Note : ${v.batchNote}` : ''
    ].filter(Boolean),
    footer: `${legal.venueAccessAddress} · ${legal.phone} · ${legal.email}`
  });
}

function renderVoucherStore() {
  const root = document.getElementById('vc-root');
  if (!root) return;
  const lang = getLang() || 'fr';
  const expiresPreview = new Date(Date.now() + 365 * 86400000).toLocaleDateString('fr-BE');

  if (vState.issuedVoucher) {
    const v = vState.issuedVoucher;
    root.innerHTML = `
      <div class="vc-card" style="max-width:640px; margin:0 auto;">
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <h1 style="margin:0; font-size:1.25rem; color:var(--ok-ink);">Bon cadeau émis et activé</h1>
          <span style="padding:4px 12px; border-radius:999px; background:var(--ok-bg); color:var(--ok-ink); font-weight:700; font-size:0.82rem;">ACTIF · 12 MOIS</span>
        </div>

        <div class="vc-preview-ticket" data-theme-card="${escapeHtml(v.theme)}">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
            <div>
              <div style="font-size:0.75rem; opacity:0.85; text-transform:uppercase; letter-spacing:0.06em;">Laser Magic Vilvoorde</div>
              <div style="font-size:1.45rem; font-weight:800; margin-top:4px; font-family:monospace;">${escapeHtml(v.code)}</div>
            </div>
            <div style="font-size:1.75rem; font-weight:800;">${formatMoney(v.initialAmount)}</div>
          </div>
          <div style="margin-top:16px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px; font-size:0.84rem; opacity:0.95;">
            <span>Pour : <strong>${escapeHtml(v.recipientName || 'À offrir')}</strong></span>
            <span>Valable jusqu'au <strong>${new Date(v.expiresAt).toLocaleDateString('fr-BE')}</strong> (non prolongeable)</span>
          </div>
        </div>

        <p style="font-size:0.86rem; color:var(--ink-secondary); margin:0 0 16px 0;">
          Utilisez ce code à l'étape Paiement du module de réservation en ligne ou directement à l'accueil. Une copie peut être téléchargée ci-dessous au format PDF imprimable.
        </p>

        <div style="display:flex; flex-wrap:wrap; gap:10px;">
          <button type="button" class="vc-btn-primary" id="btn-vc-download-pdf" style="flex:1; min-width:220px;">
            Télécharger le Bon Cadeau PDF
          </button>
          <button type="button" class="vc-btn-secondary" id="btn-vc-new-voucher">
            Commander un autre bon
          </button>
        </div>
      </div>
    `;

    document.getElementById('btn-vc-download-pdf')?.addEventListener('click', () => downloadVoucherPdf(v));
    document.getElementById('btn-vc-new-voucher')?.addEventListener('click', () => {
      vState.issuedVoucher = null;
      renderVoucherStore();
    });
    return;
  }

  root.innerHTML = `
    <div style="margin-bottom:18px;">
      <h1 style="margin:0 0 6px 0; font-size:1.55rem; font-weight:800;">Offrir un Bon Cadeau ou Pack EVG Laser Magic</h1>
      <p style="margin:0; font-size:0.92rem; color:var(--ink-secondary);">
        Bon officiel valable sur toutes les formules Anniversaires, Parties Libres, Team Building &amp; EVG à Vilvoorde. Validité 1 an (non prolongeable).
      </p>
    </div>

    <div class="vc-grid">
      <form class="vc-card" id="vc-purchase-form">
        <h2 class="vc-section-title">1. Thème visuel du bon</h2>
        <div class="vc-pill-grid">
          ${THEME_OPTIONS.map(th => `
            <button type="button" class="vc-option-btn ${vState.theme === th.id ? 'active' : ''}" data-vc-theme="${th.id}">
              <span>${escapeHtml(th.label[lang] || th.label.fr)}</span>
            </button>
          `).join('')}
        </div>

        <h2 class="vc-section-title">2. Montant du bon (TVAC)</h2>
        <div class="vc-amount-grid">
          ${[25, 50, 100, 120].map(amt => `
            <button type="button" class="vc-option-btn ${vState.amount === amt ? 'active' : ''}" data-vc-amt="${amt}">
              <span>${amt === 120 ? '120 € (EVG)' : `${amt} €`}</span>
            </button>
          `).join('')}
        </div>

        <label class="vc-label" for="vc-custom-amount">Montant personnalisé (€ · min 12 €, max 500 €)</label>
        <input type="number" id="vc-custom-amount" class="vc-input" min="12" max="500" step="1" value="${Number(vState.amount)}">

        <h2 class="vc-section-title">3. Bénéficiaire &amp; acheteur</h2>
        <label class="vc-label" for="vc-recipient">Nom du bénéficiaire *</label>
        <input type="text" id="vc-recipient" class="vc-input" required maxlength="100" value="${escapeHtml(vState.recipientName)}" placeholder="Ex: Claire Peeters">

        <label class="vc-label" for="vc-buyer-name">Votre nom *</label>
        <input type="text" id="vc-buyer-name" class="vc-input" required maxlength="100" value="${escapeHtml(vState.buyerName)}" placeholder="Ex: Thomas Peeters">

        <label class="vc-label" for="vc-buyer-email">Votre e-mail (envoi du PDF &amp; reçu) *</label>
        <input type="email" id="vc-buyer-email" class="vc-input" required maxlength="140" value="${escapeHtml(vState.buyerEmail)}" placeholder="nom@exemple.be">

        <label class="vc-label" for="vc-message">Message personnel (optionnel)</label>
        <input type="text" id="vc-message" class="vc-input" maxlength="160" value="${escapeHtml(vState.message)}" placeholder="Bon anniversaire &amp; excellente session laser !">

        <div id="vc-form-error" style="color:var(--err-ink); font-size:0.84rem; font-weight:600; margin-bottom:10px; display:none;"></div>

        <button type="submit" class="vc-btn-primary" id="btn-vc-submit">
          <span>Commander le Bon (${formatMoney(vState.amount)})</span>
        </button>
      </form>

      <aside class="vc-card">
        <h2 class="vc-section-title">Aperçu en temps réel</h2>
        <div class="vc-preview-ticket" data-theme-card="${escapeHtml(vState.theme)}">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
            <div>
              <div style="font-size:0.75rem; opacity:0.85; text-transform:uppercase; letter-spacing:0.06em;">Laser Magic · Bon Officiel</div>
              <div style="font-size:1rem; font-weight:700; margin-top:4px;">${escapeHtml(THEME_OPTIONS.find(t => t.id === vState.theme)?.tagline || '')}</div>
            </div>
            <div style="font-size:1.75rem; font-weight:800;">${formatMoney(vState.amount)}</div>
          </div>
          <div style="margin-top:24px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.2); font-size:0.84rem;">
            <div>Pour : <strong>${escapeHtml(vState.recipientName || 'Votre invité')}</strong></div>
            <div style="margin-top:4px; opacity:0.88;">Valable jusqu'au ${expiresPreview} (non prolongeable)</div>
          </div>
        </div>

        <div style="background:var(--surface-sub); border:1px solid var(--border-soft); border-radius:12px; padding:12px; font-size:0.8rem; color:var(--ink-secondary); line-height:1.45;">
          <strong style="color:var(--ink-primary); display:block; margin-bottom:4px;">Conditions officielles (Section 6 bis)</strong>
          • Code unique vérifiable en ligne et à la réception.<br>
          • Utilisable en plusieurs fois sur les formules &amp; boissons jusqu'à épuisement du solde.<br>
          • Validité ferme de 12 mois, non remboursable et non prolongeable après échéance.
        </div>
      </aside>
    </div>
  `;

  root.querySelectorAll('[data-vc-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      vState.theme = btn.dataset.vcTheme;
      renderVoucherStore();
    });
  });

  root.querySelectorAll('[data-vc-amt]').forEach(btn => {
    btn.addEventListener('click', () => {
      vState.amount = Number(btn.dataset.vcAmt) || 50;
      vState.kind = vState.amount === 120 ? 'evg' : 'gift';
      renderVoucherStore();
    });
  });

  const customAmt = document.getElementById('vc-custom-amount');
  if (customAmt) {
    customAmt.addEventListener('input', (e) => {
      const val = Math.max(12, Math.min(500, Number(e.target.value) || 50));
      vState.amount = val;
      const subBtn = document.getElementById('btn-vc-submit');
      if (subBtn) subBtn.innerHTML = `<span>Commander le Bon (${formatMoney(vState.amount)})</span>`;
    });
  }

  document.getElementById('vc-recipient')?.addEventListener('input', (e) => { vState.recipientName = e.target.value; });
  document.getElementById('vc-buyer-name')?.addEventListener('input', (e) => { vState.buyerName = e.target.value; });
  document.getElementById('vc-buyer-email')?.addEventListener('input', (e) => { vState.buyerEmail = e.target.value; });
  document.getElementById('vc-message')?.addEventListener('input', (e) => { vState.message = e.target.value; });

  document.getElementById('vc-purchase-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('vc-form-error');
    const rec = (vState.recipientName || '').trim();
    const buyer = (vState.buyerName || '').trim();
    const mail = (vState.buyerEmail || '').trim();
    if (!rec || !buyer || !mail.includes('@')) {
      if (errEl) {
        errEl.textContent = 'Veuillez renseigner le bénéficiaire, votre nom et une adresse e-mail valide.';
        errEl.style.display = 'block';
      }
      return;
    }

    const voucher = store.createGiftVoucher({
      amount: vState.amount,
      theme: vState.theme,
      recipientName: rec,
      buyerName: buyer,
      buyerEmail: mail,
      kind: vState.kind,
      validityDays: 365,
      batchNote: (vState.message || '').trim()
    });

    if (!IS_DEMO_MODE && typeof fetch !== 'undefined') {
      try {
        await fetch('/.netlify/functions/public-booking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'purchase_voucher', voucher })
        });
      } catch { }
    }

    vState.issuedVoucher = voucher;
    renderVoucherStore();
  });
}

export function initVoucherStore() {
  applyTenantTheme(getLegalConfig().brandPrimaryHex, getLegalConfig().brandSecondaryHex);
  const urlLang = new URLSearchParams(window.location.search).get('lang');
  if (urlLang && ['fr', 'nl', 'en'].includes(urlLang)) setLang(urlLang, false);

  document.querySelectorAll('.vc-lang-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.lang === (getLang() || 'fr'));
    btn.addEventListener('click', () => {
      setLang(btn.dataset.lang);
      document.querySelectorAll('.vc-lang-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderVoucherStore();
    });
  });

  renderVoucherStore();
  const footer = document.getElementById('vc-legal-footer');
  if (footer) {
    footer.innerHTML = getLegalFooterHtml(getLang() || 'fr', 'portal');
    bindLegalModalTriggers(footer);
  }
}
