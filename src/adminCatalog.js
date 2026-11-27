// Admin Dynamic Catalog Editor + Online Gift Voucher / B2B 12€ Batch Manager
import { store } from './store.js';
import { formatMoney, escapeHtml } from './i18n.js';
import { getLegalConfig } from './legalConfig.js';
import { downloadPdfDocument } from './officeExport.js';
import { adminCallbacks, showAdminToast } from './adminState.js';

let activeCatalogUniverse = 'all';
let editingPkgId = null;

function downloadAdminVoucherPdf(v) {
  const legal = getLegalConfig();
  downloadPdfDocument(`Bon-${v.code}.pdf`, {
    title: v.kind === 'b2b_12' ? 'BON CADEAU ENTREPRISE (-12 €) · LASER MAGIC' : 'BON CADEAU OFFICIEL · LASER MAGIC',
    subtitle: `${legal.displayName} · ${legal.legalName}`,
    lines: [
      `Code unique : ${v.code}`,
      `Valeur : ${formatMoney(v.initialAmount)} TVAC (Solde : ${formatMoney(v.remainingBalance)})`,
      `Thème : ${(v.theme || 'anniversaire').toUpperCase()}`,
      `Bénéficiaire : ${v.recipientName || '-'}`,
      `Valable jusqu'au : ${v.expiresAt ? new Date(v.expiresAt).toLocaleDateString('fr-BE') : '-'} (non prolongeable)`,
      v.batchNote ? `Référence : ${v.batchNote}` : ''
    ].filter(Boolean),
    footer: `${legal.venueAccessAddress} · ${legal.phone}`
  });
}

export function renderCatalogAndVouchersView() {
  const container = document.getElementById('subview-catalog');
  if (!container) return;

  const catalog = store.getPackagesCatalog({ includeInactive: true });
  const allPackages = [
    ...(catalog.birthday || []).map(p => ({ ...p, _uLabel: 'Anniversaires' })),
    ...(catalog.family || []).map(p => ({ ...p, _uLabel: 'Famille / Libre' })),
    ...(catalog.teambuilding || []).map(p => ({ ...p, _uLabel: 'Team Building' })),
    ...(catalog.school || []).map(p => ({ ...p, _uLabel: 'Écoles' }))
  ];
  const filtered = activeCatalogUniverse === 'all'
    ? allPackages
    : allPackages.filter(p => p.universe === activeCatalogUniverse);

  const editPkg = editingPkgId ? store.findPackageById(editingPkgId) : null;
  const vouchers = store.listGiftVouchers();
  const b2bBookings = store.getAll().filter(b => b.isCorporate && b.status !== 'cancelled').slice(0, 20);

  container.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
      <div>
        <h3 style="margin:0 0 4px 0; font-size:1.05rem; font-weight:800; color:var(--lm-ink);">Catalogue des Formules &amp; Tarifs Dynamiques</h3>
        <p style="margin:0; font-size:12px; color:var(--lm-ink-dim);">Toute modification (prix, minimum joueurs, groupe courte/dîner, TVA) met immédiatement à jour le widget client.</p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-cat-reset-defaults">Réinitialiser catalogue officiel</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-cat-new-pkg">+ Ajouter une formule</button>
      </div>
    </div>

    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px;">
      ${[['all', 'Tous'], ['birthday', 'Anniversaires'], ['family', 'Famille'], ['teambuilding', 'Team Building'], ['school', 'Écoles']].map(([k, lbl]) => `
        <button type="button" class="chip-btn ${activeCatalogUniverse === k ? 'active' : ''}" data-cat-univ="${k}">${lbl}</button>
      `).join('')}
    </div>

    <div id="cat-editor-drawer" style="display:${editingPkgId !== null ? 'block' : 'none'}; margin-bottom:16px; padding:14px; background:var(--lm-card-sub); border:1px solid var(--lm-border-strong); border-radius:12px;">
      <h4 style="margin:0 0 10px 0; font-size:13px; color:var(--lm-ink);">${editPkg ? `Modifier la formule : ${escapeHtml(editPkg.title?.fr || editPkg.id)}` : 'Créer une nouvelle formule personnalisée'}</h4>
      <form id="cat-pkg-form" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px;">
        <div>
          <label class="form-label" style="font-size:11px;">ID technique *</label>
          <input type="text" id="cat-pkg-id" class="form-input" required ${editPkg ? 'readonly' : ''} value="${escapeHtml(editPkg?.id || '')}" placeholder="ex: tb_cocktail">
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Univers *</label>
          <select id="cat-pkg-universe" class="form-input">
            ${['birthday', 'family', 'teambuilding', 'school'].map(u => `<option value="${u}" ${(editPkg?.universe || 'teambuilding') === u ? 'selected' : ''}>${u}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Titre (FR) *</label>
          <input type="text" id="cat-pkg-title-fr" class="form-input" required value="${escapeHtml(editPkg?.title?.fr || '')}" placeholder="Ex: Formule Soirée VIP">
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Prix / pers. TVAC (€)</label>
          <input type="number" id="cat-pkg-price" class="form-input" step="0.5" min="0" value="${Number(editPkg?.price ?? 35)}">
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Minimum joueurs</label>
          <input type="number" id="cat-pkg-min" class="form-input" min="1" max="200" value="${Number(editPkg?.minPlayers ?? 10)}">
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Groupe Agenda / B2B</label>
          <select id="cat-pkg-group" class="form-input">
            <option value="">Standard / Sans groupe</option>
            <option value="short" ${editPkg?.groupType === 'short' ? 'selected' : ''}>Formule Courte (short)</option>
            <option value="dinner" ${editPkg?.groupType === 'dinner' ? 'selected' : ''}>Formule Dînatoire (dinner)</option>
          </select>
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Part Jeux 6% (€)</label>
          <input type="number" id="cat-vat-6" class="form-input" step="0.5" min="0" value="${Number(editPkg?.vatSplit?.games6 ?? editPkg?.price ?? 35)}">
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Part Repas 12% (€)</label>
          <input type="number" id="cat-vat-12" class="form-input" step="0.5" min="0" value="${Number(editPkg?.vatSplit?.food12 ?? 0)}">
        </div>
        <div>
          <label class="form-label" style="font-size:11px;">Part Boissons 21% (€)</label>
          <input type="number" id="cat-vat-21" class="form-input" step="0.5" min="0" value="${Number(editPkg?.vatSplit?.drinks21 ?? 0)}">
        </div>
        <div style="display:flex; align-items:center; gap:8px; padding-top:18px;">
          <input type="checkbox" id="cat-pkg-active" ${editPkg?.active !== false ? 'checked' : ''} style="width:16px; height:16px;">
          <label for="cat-pkg-active" style="font-size:12px; font-weight:600; color:var(--lm-ink);">Visible en ligne</label>
        </div>
        <div style="grid-column:1 / -1; display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-cat-cancel-edit">Annuler</button>
          <button type="submit" class="btn btn-primary btn-sm">Enregistrer la formule</button>
        </div>
      </form>
    </div>

    <div class="data-table-wrap" style="margin-bottom:24px;">
      <table class="data-table" style="font-size:12.5px;">
        <thead>
          <tr>
            <th>Formule</th>
            <th>Univers &amp; Groupe</th>
            <th>Prix TVAC</th>
            <th>Min.</th>
            <th>TVA (6/12/21)</th>
            <th>Statut</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map(pkg => `
            <tr>
              <td>
                <strong>${escapeHtml(pkg.title?.fr || pkg.id)}</strong>
                <div style="font-size:11px; color:var(--lm-ink-dim); font-family:monospace;">${escapeHtml(pkg.id)}</div>
              </td>
              <td>
                ${escapeHtml(pkg._uLabel)}
                ${pkg.groupType ? `<span class="badge" style="margin-left:4px; background:var(--lm-brand-soft); color:var(--lm-brand-ink);">${escapeHtml(pkg.groupType)}</span>` : ''}
              </td>
              <td><strong>${formatMoney(pkg.price || 0)}</strong></td>
              <td>${pkg.minPlayers || 8} pers.</td>
              <td style="font-size:11.5px; color:var(--lm-ink-muted);">${pkg.vatSplit?.games6 || 0}€ / ${pkg.vatSplit?.food12 || 0}€ / ${pkg.vatSplit?.drinks21 || 0}€</td>
              <td>
                <span class="badge" style="background:${pkg.active !== false ? 'var(--lm-ok-bg)' : 'var(--lm-track)'}; color:${pkg.active !== false ? 'var(--lm-ok-ink)' : 'var(--lm-ink-dim)'};">
                  ${pkg.active !== false ? 'Actif' : 'Masqué'}
                </span>
              </td>
              <td>
                <button type="button" class="btn btn-secondary btn-sm" data-cat-edit="${escapeHtml(pkg.id)}">Modifier</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- Section 6 bis: Gift Vouchers, EVG & B2B 12€ Batch Generator -->
    <div style="border-top:1px solid var(--lm-divider); padding-top:18px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
        <div>
          <h3 style="margin:0 0 4px 0; font-size:1.05rem; font-weight:800; color:var(--lm-ink);">Bons Cadeaux, EVG &amp; Lots Team Building (12 €)</h3>
          <p style="margin:0; font-size:12px; color:var(--lm-ink-dim);">Émission immédiate (non prolongeable 12 mois) ou ouverture de la boutique publique.</p>
        </div>
        <a href="./vouchers.html" target="_blank" class="btn btn-secondary btn-sm" style="text-decoration:none;">Ouvrir Boutique Bons Cadeaux</a>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:14px;">
        <form id="admin-new-voucher-form" style="padding:12px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:12px; display:flex; flex-direction:column; gap:8px;">
          <strong style="font-size:12.5px; color:var(--lm-ink);">Créer un Bon Cadeau / EVG unitaire</strong>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <input type="number" id="av-amount" class="form-input" min="12" max="500" value="50" placeholder="Montant €">
            <select id="av-theme" class="form-input">
              <option value="anniversaire">Thème Anniversaire</option>
              <option value="noel">Thème Noël</option>
              <option value="paques">Thème Pâques</option>
              <option value="entreprise">Thème Entreprise / EVG</option>
            </select>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <input type="text" id="av-recipient" class="form-input" placeholder="Nom bénéficiaire" required>
            <button type="submit" class="btn btn-primary btn-sm">Créer &amp; Activer</button>
          </div>
        </form>

        <form id="admin-b2b-batch-form" style="padding:12px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:12px; display:flex; flex-direction:column; gap:8px;">
          <strong style="font-size:12.5px; color:var(--lm-ink);">Générer Lot Bons B2B (12 € / collaborateur)</strong>
          <div style="display:grid; grid-template-columns:1.5fr 0.7fr; gap:8px;">
            <select id="av-b2b-booking" class="form-input">
              ${b2bBookings.length > 0 ? b2bBookings.map(bk => `<option value="${escapeHtml(bk.id)}">${escapeHtml(bk.companyName || bk.customerName)} (${bk.players} pax · ${bk.date})</option>`).join('') : '<option value="">Lot libre Entreprise</option>'}
            </select>
            <input type="number" id="av-batch-count" class="form-input" min="1" max="100" value="10" title="Nombre de bons">
          </div>
          <div style="display:flex; justify-content:flex-end;">
            <button type="submit" class="btn btn-secondary btn-sm">Générer le lot de bons 12 €</button>
          </div>
        </form>
      </div>

      <div class="data-table-wrap">
        <table class="data-table" style="font-size:12.5px;">
          <thead>
            <tr>
              <th>Code Bon</th>
              <th>Type &amp; Thème</th>
              <th>Bénéficiaire</th>
              <th>Solde / Initial</th>
              <th>Échéance</th>
              <th>Statut</th>
              <th>PDF</th>
            </tr>
          </thead>
          <tbody>
            ${vouchers.slice(0, 30).map(v => `
              <tr>
                <td><strong style="font-family:monospace;">${escapeHtml(v.code)}</strong></td>
                <td>${escapeHtml(v.kind === 'b2b_12' ? 'B2B 12 €' : (v.kind === 'evg' ? 'EVG' : 'Cadeau'))} · ${escapeHtml(v.theme || 'standard')}</td>
                <td>${escapeHtml(v.recipientName || v.buyerName || '-')}</td>
                <td><strong>${formatMoney(v.remainingBalance)}</strong> / ${formatMoney(v.initialAmount)}</td>
                <td>${v.expiresAt ? new Date(v.expiresAt).toLocaleDateString('fr-BE') : '-'}</td>
                <td><span class="badge" style="background:${v.status === 'active' && !v.isExpired ? 'var(--lm-ok-bg)' : 'var(--lm-track)'}; color:${v.status === 'active' && !v.isExpired ? 'var(--lm-ok-ink)' : 'var(--lm-ink-dim)'};">${v.isExpired ? 'Expiré' : (v.status || 'active')}</span></td>
                <td><button type="button" class="btn btn-secondary btn-sm" data-vc-pdf="${escapeHtml(v.code)}">PDF</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-cat-univ]').forEach(btn => {
    btn.onclick = () => {
      activeCatalogUniverse = btn.dataset.catUniv;
      renderCatalogAndVouchersView();
    };
  });

  document.getElementById('btn-cat-new-pkg')?.addEventListener('click', () => {
    editingPkgId = '';
    renderCatalogAndVouchersView();
  });

  document.getElementById('btn-cat-cancel-edit')?.addEventListener('click', () => {
    editingPkgId = null;
    renderCatalogAndVouchersView();
  });

  document.getElementById('btn-cat-reset-defaults')?.addEventListener('click', () => {
    store.resetPackagesCatalog();
    editingPkgId = null;
    showAdminToast('Catalogue réinitialisé sur les formules officielles Laser Magic.');
    renderCatalogAndVouchersView();
  });

  container.querySelectorAll('[data-cat-edit]').forEach(btn => {
    btn.onclick = () => {
      editingPkgId = btn.dataset.catEdit;
      renderCatalogAndVouchersView();
    };
  });

  document.getElementById('cat-pkg-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('cat-pkg-id')?.value?.trim();
    const universe = document.getElementById('cat-pkg-universe')?.value || 'teambuilding';
    const titleFr = document.getElementById('cat-pkg-title-fr')?.value?.trim() || id;
    const price = Number(document.getElementById('cat-pkg-price')?.value || 0);
    const minPlayers = Number(document.getElementById('cat-pkg-min')?.value || 8);
    const groupType = document.getElementById('cat-pkg-group')?.value || null;
    const g6 = Number(document.getElementById('cat-vat-6')?.value || 0);
    const f12 = Number(document.getElementById('cat-vat-12')?.value || 0);
    const d21 = Number(document.getElementById('cat-vat-21')?.value || 0);
    const active = Boolean(document.getElementById('cat-pkg-active')?.checked);

    const existing = store.findPackageById(id);
    store.savePackageOverride({
      id,
      universe,
      price,
      minPlayers,
      groupType: groupType || null,
      active,
      title: { ...(existing?.title || {}), fr: titleFr, nl: existing?.title?.nl || titleFr, en: existing?.title?.en || titleFr },
      vatSplit: { games6: g6, food12: f12, drinks21: d21 }
    });
    editingPkgId = null;
    showAdminToast(`Formule "${titleFr}" enregistrée et synchronisée avec le widget.`);
    renderCatalogAndVouchersView();
  });

  document.getElementById('admin-new-voucher-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = Number(document.getElementById('av-amount')?.value || 50);
    const theme = document.getElementById('av-theme')?.value || 'anniversaire';
    const recipient = document.getElementById('av-recipient')?.value?.trim() || 'Invité';
    const created = store.createGiftVoucher({ amount, theme, recipientName: recipient, buyerName: 'Accueil Laser Magic' });
    showAdminToast(`Bon cadeau ${created.code} (${formatMoney(created.initialAmount)}) créé.`);
    renderCatalogAndVouchersView();
  });

  document.getElementById('admin-b2b-batch-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const bookingId = document.getElementById('av-b2b-booking')?.value || null;
    const count = Number(document.getElementById('av-batch-count')?.value || 10);
    const batch = store.generateB2bEventVouchers(bookingId, { count, unitValue: 12 });
    showAdminToast(`${batch.length} bons cadeaux de 12 € créés (${batch[0]?.code}...).`);
    renderCatalogAndVouchersView();
    adminCallbacks.renderAllViews?.();
  });

  container.querySelectorAll('[data-vc-pdf]').forEach(btn => {
    btn.onclick = () => {
      const v = store.listGiftVouchers().find(item => item.code === btn.dataset.vcPdf);
      if (v) downloadAdminVoucherPdf(v);
    };
  });
}

export function setupCatalogTab() {
  renderCatalogAndVouchersView();
}
