// 7. Booking Detail Drawer, Quick Booking Modal, Invoice/Peppol/PDF/XLSX & GDPR Actions Module
import { t, getLang, getPackageTitle, getFlagSvg, formatMoney, escapeHtml, sanitizeCsvCell } from './i18n.js';
import { store, getLocalTodayDateStr } from './store.js';
import { icon } from './icons.js';
import { getWhatsAppUrl, generateConfirmationEmailHtml, generateWhatsAppMessage, getClientPortalUrl, generateBirthdayCouponEmailHtml, sendEmailNotification, sendWhatsAppNotification } from './notifications.js';
import { searchEnterpriseSuggestions, lookupViesOrKboCompany, searchAddressAutocomplete, formatBelgianVat } from './companyLookup.js';
import { getAccessToken } from './supabaseClient.js';
import { buildFiscalDocumentFromBooking, openBelgianFiscalDocumentWindow, downloadBelgianFiscalPdf, downloadPeppolUblXml, generatePeppolUblXml, exportAccountingWorkbookXlsx, exportBelgianAccountingSoftwareCsv } from './billingEngine.js';
import { getLegalConfig } from './legalConfig.js';
import { downloadPdfDocument } from './officeExport.js';
import { adminState, adminCallbacks, showAdminToast, formatBirthDate } from './adminState.js';
import { computeCancellationFee, getNextDunningStage } from './b2bFinance.js';
import { downloadGdprSubjectExportJson, runGdprRetentionSweep } from './complianceEngine.js';
import { bindAppleDateInput } from './appleDatePicker.js';

let activeModalBooking = null;

function getAddonImage(addonId, addonName) {
  const id = (addonId || '').toLowerCase();
  const name = (addonName || '').toLowerCase();

  if (id.includes('cake') || name.includes('gâteau') || name.includes('taart')) {
    return '/images/addon-cake.jpg';
  }
  if (id.includes('laser') || name.includes('laser')) {
    return '/images/addon-laser.avif';
  }
  if (id.includes('golf') || name.includes('golf')) {
    return '/images/addon-minigolf-real.avif';
  }
  if (id.includes('arcade') || name.includes('arcade') || name.includes('jeton') || name.includes('munt')) {
    return '/images/addon-arcade.avif';
  }
  if (id.includes('drink') || id.includes('pitcher') || name.includes('boisson') || name.includes('frisdrank')) {
    return '/images/addon-drinks.avif';
  }
  if (id.includes('castle') || id.includes('military') || name.includes('château') || name.includes('springkasteel') || name.includes('commando')) {
    return '/images/addon-military.jpg';
  }
  return '/images/package-fun.jpg';
}

export function openBookingDetailModal(id) {
  const b = store.getById(id);
  if (!b) return;

  activeModalBooking = b;

  const modalEl = document.getElementById('booking-modal-overlay');
  const contentEl = document.getElementById('booking-modal-content');
  if (!modalEl || !contentEl) return;

  const clientConfirmed = !!b.clientConfirmedAt;
  const redTeamCount = (b.teams && b.teams.red) ? b.teams.red.filter(Boolean).length : 0;
  const blueTeamCount = (b.teams && b.teams.blue) ? b.teams.blue.filter(Boolean).length : 0;

  const packageImageMap = {
    sweet: '/images/package-sweet.jpg',
    fun: '/images/package-fun.jpg',
    vip: '/images/package-vip.jpg',
    standard1: '/images/package-standard.jpg',
    standard2: '/images/package-standard.jpg',
    standard3: '/images/package-standard.jpg'
  };
  const pkgImg = b.packageImage || packageImageMap[b.packageId] || '/images/package-fun.jpg';

  contentEl.innerHTML = `
    <!-- Modal Hero Header with Compact Rounded Thumbnail & Pill Status Pull-Down -->
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; border-bottom:1px solid var(--lm-divider); padding-bottom:12px; gap:12px; flex-wrap:wrap;">
      <div style="display:flex; align-items:center; gap:10px;">
        <img src="${pkgImg}" alt="${b.packageName}" style="width:40px; height:40px; border-radius:8px; object-fit:cover; border:1px solid var(--lm-border); flex-shrink:0;">
        <div>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <h2 style="font-size:14.5px; font-weight:700; color: var(--lm-ink); margin:0;">${(b.packageId && getPackageTitle(b.packageId, getLang())) || b.packageName}</h2>
            <span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); border:1px solid var(--lm-brand-border); font-weight:700; font-size:10.5px; padding:1px 8px; border-radius:999px;">N° ${String(b.orderNumber || 42).padStart(3, '0')}</span>
            <span class="badge" style="background:var(--lm-track); color: var(--lm-ink-muted); border:1px solid var(--lm-border); font-weight:700; font-size:10.5px; padding:1px 8px; border-radius:999px;">#${b.id}</span>
            ${(b.invoiceRequested || b.companyName || b.isCorporate) ? `
              <span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); border:1px solid var(--lm-brand-border); font-weight:700; display:inline-flex; align-items:center; gap:4px; font-size:10.5px; padding:1px 8px; border-radius:999px;">
                ${icon('fileText', '', 11)} Facture B2B
              </span>
            ` : ''}
            <span class="badge" style="background:var(--lm-track); color: var(--lm-ink-muted); border:1px solid var(--lm-border); font-weight:700; font-size:10.5px; border-radius:999px; padding:1px 7px;">${(b.lang || 'fr').toUpperCase()}</span>
          </div>
          <p style="color: var(--lm-ink-dim); font-size:11px; margin:2px 0 0 0;">Créé le ${new Date(b.createdAt).toLocaleString('fr-BE')}</p>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:6px;">
        <label style="font-size:11.5px; color: var(--lm-ink-dim); font-weight:600;">${t('status')} :</label>
        <select id="modal-status-select" style="appearance:none; -webkit-appearance:none; height:30px; padding:0 28px 0 12px; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card) url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E&quot;) no-repeat right 10px center; background-size:11px; font-size:12px; font-weight:600; color: var(--lm-ink); cursor:pointer;">
          <option value="pending" ${b.status === 'pending' ? 'selected' : ''}>${t('statusPending')}</option>
          <option value="confirmed" ${b.status === 'confirmed' ? 'selected' : ''}>${t('statusConfirmed')}</option>
          <option value="in_progress" ${b.status === 'in_progress' ? 'selected' : ''}>${t('statusInProgress')}</option>
          <option value="completed" ${b.status === 'completed' ? 'selected' : ''}>${t('statusCompleted')}</option>
          <option value="cancelled" ${b.status === 'cancelled' ? 'selected' : ''}>${t('statusCancelled')}</option>
        </select>
      </div>
    </div>

    <!-- Client Validation Status & Magic Link Bar (Single Compact Row) -->
    <div style="padding:8px 12px; margin-bottom:12px; border-radius:10px; border:1px solid ${clientConfirmed ? 'var(--lm-ok-border)' : 'var(--lm-warn-border)'}; background:${clientConfirmed ? 'var(--lm-ok-bg)' : 'var(--lm-warn-bg)'}; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
      <div style="display:flex; align-items:center; gap:6px; min-width:0;">
        ${clientConfirmed 
          ? `<span style="color: var(--lm-ok-ink); display:inline-flex; align-items:center; gap:5px; font-weight:700; font-size:12px;">${icon('checkCircle', '', 13)} ${t('presenceConfirmedByParent')}</span>` 
          : `<span style="color: var(--lm-warn-ink); display:inline-flex; align-items:center; gap:5px; font-weight:700; font-size:12px;">${icon('clock', '', 13)} ${t('awaitingClientValidation')}</span>`
        }
      </div>
      <div style="display:inline-flex; align-items:center; gap:6px;">
        <button type="button" onclick="window.copyClientLink('${b.id}')" title="${t('copyClientLink')}" style="height:28px; padding:0 11px; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink-2); font-size:11.5px; font-weight:600; display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
          ${icon('copy', '', 11)}
          <span>${t('copyClientLink')}</span>
        </button>
        <button type="button" onclick="window.openClientPortal('${b.id}')" title="${t('openClientPortal')}" style="height:28px; padding:0 11px; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink-2); font-size:11.5px; font-weight:600; display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
          ${icon('externalLink', '', 11)}
          <span>${t('openClientPortal')}</span>
        </button>
      </div>
    </div>

    <!-- 2 Columns: Client Organisateur & Créneau (Clean Flat Divider Layout) -->
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px; padding:0 2px 12px 2px; margin-bottom:12px; border-bottom:1px solid var(--lm-divider);">
      <div>
        <div style="font-size:11px; color: var(--lm-ink-dim); font-weight:600; margin-bottom:3px;">Client Organisateur</div>
        <div style="font-size:13.5px; font-weight:700; color: var(--lm-ink);">${escapeHtml(b.customerName)}</div>
        <div style="font-size:12px; color: var(--lm-ink-muted); margin-top:3px; display:flex; align-items:center; gap:5px; font-variant-numeric:tabular-nums;">
          ${icon('phone', '', 12)} <span>${escapeHtml(b.phone || '—')}</span>
        </div>
        <div style="font-size:12px; color: var(--lm-ink-muted); margin-top:2px; display:flex; align-items:center; gap:5px;">
          ${icon('mail', '', 12)} <span>${escapeHtml(b.email || '—')}</span>
        </div>
      </div>
      <div style="border-left:1px solid var(--lm-divider); padding-left:16px;">
        <div style="font-size:11px; color: var(--lm-ink-dim); font-weight:600; margin-bottom:3px;">Créneau & Arène</div>
        <div style="font-size:13.5px; font-weight:700; color: var(--lm-brand-ink); font-variant-numeric:tabular-nums;">${escapeHtml(b.date)} · ${escapeHtml(b.timeSlot)}</div>
        <div style="font-size:12px; color: var(--lm-ink-muted); margin-top:3px;">
          Arène : <strong>${escapeHtml((b.arena || 'Jungle').toUpperCase())}</strong> · Table N° <strong>${b.tableNumber || 1}</strong>
        </div>
        <div style="font-size:12px; color: var(--lm-rose-ink); font-weight:600; margin-top:2px;">
          ${b.childName ? `Enfant fêté : ${escapeHtml(b.childName)} (${b.childAge || 10} ans)` : `Participants : ${b.players} joueurs`}
        </div>
      </div>
    </div>

    ${(b.invoiceRequested || b.companyName || b.isCorporate) ? `
      <!-- Corporate & Invoice Details (Flat Section with Divider) -->
      <div style="padding:0 2px 12px 2px; margin-bottom:12px; border-bottom:1px solid var(--lm-divider);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <div style="font-size:12px; color: var(--lm-brand-ink); font-weight:700; display:flex; align-items:center; gap:6px;">
            ${icon('fileText', '', 13)}
            <span>Facturation Société / Professionnel</span>
          </div>
          <span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-weight:700; font-size:10.5px; padding:1px 8px; border-radius:999px;">Facture B2B</span>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:12px;">
          <div>
            <div style="font-size:11px; color: var(--lm-ink-dim);">Société / Raison sociale</div>
            <strong style="font-size:12.5px; color: var(--lm-ink); display:block; margin-top:1px;">${escapeHtml(b.companyName || '-')}</strong>
            <div style="color: var(--lm-ink-muted); margin-top:2px;">
              N° TVA : <strong style="color: var(--lm-brand-ink);">${escapeHtml(b.vatNumber || '-')}</strong>
            </div>
          </div>
          <div>
            <div style="font-size:11px; color: var(--lm-ink-dim);">Adresse de facturation</div>
            <div style="color: var(--lm-ink); font-weight:500; margin-top:1px;">${escapeHtml(typeof b.billingAddress === 'object' ? (b.billingAddress?.formatted || [b.billingAddress?.street, b.billingAddress?.postalCode, b.billingAddress?.city].filter(Boolean).join(', ')) : (b.billingAddress === '[object Object]' ? 'Avenue Louise 149, 1050 Bruxelles (Belgique)' : (b.billingAddress || '-')))}</div>
            ${b.poNumber ? `<div style="color: var(--lm-brand-ink); margin-top:2px;">Réf. PO : <strong>${escapeHtml(b.poNumber)}</strong></div>` : ''}
          </div>
        </div>
      </div>
    ` : ''}

    <!-- Belgian Fiscal Compliance Bar (AR n°1 Art. 5 Invoices, Credit Notes, Peppol BIS 3.0 & RGPD Consent) -->
    <div style="padding:10px 12px; margin-bottom:12px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:10px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
        <div style="font-size:11.5px; font-weight:700; color:var(--lm-brand-ink);">
          Facturation Belge (AR n°1 Art. 5) &amp; Peppol 2026 :
          ${b.invoiceNumber ? `<span class="badge" style="background:var(--lm-ok-bg); color:var(--lm-ok-ink); margin-left:4px;">${escapeHtml(b.invoiceNumber)}</span>` : '<span style="color:var(--lm-ink-dim); font-weight:500;">Non facturée</span>'}
          ${store.isBookingFiscalLocked(b) ? `<span class="badge" style="background:var(--lm-brand-soft); color:var(--lm-brand-ink); margin-left:4px;">Verrouillée AR n°1</span>` : ''}
          ${b.creditNoteNumber ? `<span class="badge" style="background:#FEE2E2; color:#991B1B; margin-left:4px;">${escapeHtml(b.creditNoteNumber)}</span>` : ''}
        </div>
        <div style="font-size:10.5px; color:var(--lm-ink-dim);">
          ${b.marketingOptIn ? 'RGPD Opt-In: Oui' : 'RGPD Opt-In: Non'} · ${b.legalConsent?.cgvAccepted ? 'CGV signées' : 'Dossier admin'}
        </div>
      </div>
      ${b.vatVerificationProof?.consultationNumber ? `
        <div style="font-size:10.5px; color:var(--lm-ok-ink); font-weight:600; margin-bottom:6px;">
          Preuve VIES/BCE : ${escapeHtml(b.vatVerificationProof.consultationNumber)} · ${escapeHtml(String(b.vatVerificationProof.checkedAt || '').slice(0, 16))}
        </div>
      ` : ''}
      <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.issueAndOpenInvoice('${escapeHtml(b.id)}')">
          ${icon('fileText', '', 12)}
          <span>${b.invoiceNumber ? 'Voir / Imprimer Facture' : 'Émettre Facture'}</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.downloadBookingFiscalPdf('${escapeHtml(b.id)}')" title="Téléchargement direct PDF sans pop-up">
          ${icon('download', '', 12)}
          <span>PDF Direct</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.downloadBookingPeppolXml('${escapeHtml(b.id)}')">
          <span>Peppol XML (UBL 3.0)</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.sendBookingPeppol('${escapeHtml(b.id)}')">
          <span>Envoyer via Peppol</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.exportBookingGdprArt15('${escapeHtml(b.id)}')" title="Exporter les données personnelles + journal de preuves légales (RGPD Art. 15)">
          <span>Dossier RGPD Art. 15</span>
        </button>
        <label style="display:inline-flex; align-items:center; gap:6px; height:34px; padding:0 12px; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); font-size:12px; font-weight:600; cursor:pointer; box-sizing:border-box;">
          <input type="checkbox" ${Boolean(b.posgardPaid || b.paymentStatus === 'fully_paid' || Number(b.balanceDue || 0) === 0) ? 'checked' : ''} onchange="window.handleTogglePosgardPaid('${escapeHtml(b.id)}', this.checked)" style="width:14px; height:14px; accent-color:var(--tenant-accent);">
          <span>Soldé POSGARD</span>
        </label>
        ${b.creditNoteNumber ? `
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.openCreditNote('${escapeHtml(b.id)}')" style="color:var(--lm-err-ink); border-color:var(--lm-err-border);">
            <span>Imprimer Note de Crédit</span>
          </button>
        ` : ''}
        ${(b.invoiceNumber && b.status !== 'cancelled' && !b.isCreditNote) ? `
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.togglePostInvoiceAdjDrawer()" style="color:var(--lm-brand-ink); border-color:var(--lm-brand-border);">
            <span>Ajuster après facture (NC + FAC)</span>
          </button>
        ` : ''}
      </div>
      ${b.quoteAcceptedBy ? `
        <div style="margin-top:7px; font-size:11px; color:var(--lm-ok-ink); font-weight:600;">
          Bon pour accord signé par ${escapeHtml(b.quoteAcceptedBy)} (${escapeHtml(b.quoteAcceptedRole || '-')})
        </div>
      ` : ''}
      ${Array.isArray(b.fiscalRevisions) && b.fiscalRevisions.length > 0 ? `
        <div style="margin-top:6px; font-size:11px; color:var(--lm-ink-muted);">
          Historique NC+FAC : ${b.fiscalRevisions.map(rv => `${escapeHtml(rv.cancelledInvoice)} → ${escapeHtml(rv.creditNoteNumber)} → <strong>${escapeHtml(rv.replacementInvoice)}</strong>`).join(' · ')}
        </div>
      ` : ''}
      <div id="post-inv-adj-panel" style="display:none; margin-top:10px; padding:10px; background:var(--lm-card); border:1px solid var(--lm-border-strong); border-radius:8px;">
        <div style="font-size:11.5px; font-weight:700; color:var(--lm-ink); margin-bottom:6px;">Ajustement comptable belge (Section 5.3 : Note de Crédit + Nouvelle Facture)</div>
        <div style="display:grid; grid-template-columns:110px 1fr; gap:8px; margin-bottom:8px;">
          <div>
            <label for="adj-players-input" style="font-size:10.5px; color:var(--lm-ink-dim); display:block; margin-bottom:2px;">Nouvel effectif</label>
            <input type="number" id="adj-players-input" min="1" max="300" value="${Number(b.players || 10)}" style="width:100%; height:32px; padding:0 8px; border-radius:6px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color:var(--lm-ink);">
          </div>
          <div>
            <label for="adj-reason-input" style="font-size:10.5px; color:var(--lm-ink-dim); display:block; margin-bottom:2px;">Motif de régularisation</label>
            <input type="text" id="adj-reason-input" maxlength="150" placeholder="Ex: Effectif réel jour J (+4 participants)" style="width:100%; height:32px; padding:0 8px; border-radius:6px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color:var(--lm-ink);">
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:6px;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.togglePostInvoiceAdjDrawer(false)">Annuler</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.confirmPostInvoiceAdjustment('${escapeHtml(b.id)}')">Émettre NC + Nouvelle FAC</button>
        </div>
      </div>
    </div>

    <!-- Detailed Order List (Apple HIG Inset List — No Nested Boxes) -->
    <div style="margin-bottom:12px; border-bottom:1px solid var(--lm-divider); padding-bottom:10px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <div style="font-size:12px; color: var(--lm-brand-ink); font-weight:700; display:flex; align-items:center; gap:6px;">
          ${icon('package', '', 13)}
          <span>${t('detailsOrderPhotos')}</span>
        </div>
        <span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-weight:700; font-size:10.5px; padding:1px 8px; border-radius:999px;">${(b.addons && b.addons.length) ? (b.addons.length + 1) : 1} ${t('servicesCount')}</span>
      </div>

      <!-- Main Package Row -->
      <div style="display:flex; align-items:center; gap:10px; padding:7px 2px; border-bottom:${(b.addons && b.addons.length > 0) ? '1px solid var(--lm-divider)' : 'none'};">
        <img src="${pkgImg}" alt="${b.packageName}" style="width:32px; height:32px; border-radius:6px; object-fit:cover; border:1px solid var(--lm-border); flex-shrink:0;">
        <div style="flex-grow:1; min-width:0;">
          <div style="display:flex; align-items:baseline; justify-content:space-between; gap:8px;">
            <strong style="font-size:12.5px; color: var(--lm-ink);">${b.packageName}</strong>
            <span style="font-size:13px; font-weight:700; color: var(--lm-ink); font-variant-numeric:tabular-nums;">${formatMoney(b.subtotal)}</span>
          </div>
          <div style="font-size:11px; color: var(--lm-ink-dim);">
            ${b.players} participants × ${formatMoney(b.unitPrice)} / pers. · Arène ${(b.arena || 'Jungle').toUpperCase()} · Table N° ${b.tableNumber || 1}
          </div>
        </div>
      </div>

      <!-- Extras Rows -->
      ${(b.addons && b.addons.length > 0) ? b.addons.map((addon, idx) => {
        const addonImg = getAddonImage(addon.id, addon.name);
        const isLast = idx === b.addons.length - 1;
        return `
          <div style="display:flex; align-items:center; gap:10px; padding:7px 2px; border-bottom:${isLast ? 'none' : '1px solid var(--lm-divider)'};">
            <img src="${addonImg}" alt="${addon.name}" style="width:32px; height:32px; border-radius:6px; object-fit:cover; border:1px solid var(--lm-border); flex-shrink:0;">
            <div style="flex-grow:1; min-width:0;">
              <div style="display:flex; justify-content:space-between; align-items:baseline;">
                <span style="font-weight:600; font-size:12.5px; color: var(--lm-ink);">${addon.name}</span>
                <span style="font-weight:700; font-size:12.5px; color: var(--lm-ink); font-variant-numeric:tabular-nums;">+${formatMoney(addon.total)}</span>
              </div>
              <div style="font-size:11px; color: var(--lm-ink-dim);">
                Quantité : <strong>${addon.qty}</strong> ${addon.unitPrice ? `· ${formatMoney(addon.unitPrice)} / unité` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('') : ''}
    </div>

    <!-- Uniform 3-Button Communication Bar (Equal Height 34px) -->
    <div style="margin-bottom:12px; border-bottom:1px solid var(--lm-divider); padding-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:7px;">
        <span style="font-size:11.5px; font-weight:700; color: var(--lm-brand-ink);">Communication Directe &amp; Table N°&nbsp;${b.tableNumber || 1}</span>
        <span style="font-size:11px; color: var(--lm-ink-dim);">Règlement solde sur place : POSGARD</span>
      </div>
      <div style="display:grid; grid-template-columns: 1fr 1fr 1fr; gap:8px;">
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.openWhatsApp('${b.id}')" style="width:100%;">
          ${icon('phone', '', 12)}
          <span>WhatsApp</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.previewEmail('${b.id}')" style="width:100%;">
          ${icon('mail', '', 12)}
          <span>E-mail</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.previewBirthdayCoupon('${b.id}')" title="Aperçu Coupon -15%" style="width:100%;">
          ${icon('cake', '', 12)}
          <span>Coupon -15%</span>
        </button>
      </div>
    </div>

    <!-- Clean Flat Financial Breakdown + Single Bottom Solde Strip -->
    <div style="margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; margin-bottom:4px; font-size:12px;">
        <span style="color: var(--lm-ink-dim);">Prix formule (${b.billablePlayers || b.players || 0} × ${formatMoney(b.unitPrice)})</span>
        <span style="font-weight:600; color: var(--lm-ink); font-variant-numeric:tabular-nums;">${formatMoney(b.subtotal)}</span>
      </div>
      <div style="display:flex; justify-content:space-between; margin-bottom:5px; font-size:12px;">
        <span style="color: var(--lm-ink-dim);">Extras &amp; Add-ons</span>
        <span style="font-weight:600; color: var(--lm-ink); font-variant-numeric:tabular-nums;">${formatMoney(b.addonsTotal || 0)}</span>
      </div>
      ${(b.barTabTotal || 0) > 0 ? `
      <div style="display:flex; justify-content:space-between; margin-bottom:5px; font-size:12px;">
        <span style="color: var(--lm-ink-dim);">Ardoise Bar (${(b.barTabOrders || []).length} cmd)</span>
        <span style="font-weight:600; color: var(--lm-warn-ink); font-variant-numeric:tabular-nums;">+${formatMoney(b.barTabTotal)}</span>
      </div>` : ''}
      <div style="display:flex; justify-content:space-between; margin-bottom:5px; font-size:13px; font-weight:700; color: var(--lm-ink);">
        <span>Total de la réservation</span>
        <span style="font-variant-numeric:tabular-nums;">${formatMoney(b.totalAmount)}</span>
      </div>
      <div style="display:flex; justify-content:space-between; margin-bottom:10px; font-size:12px; color: var(--lm-ok-ink); font-weight:600;">
        <span>Acompte sécurisé (${b.paymentMethod === 'bancontact' ? 'Bancontact' : (b.paymentMethod === 'payconiq' ? 'Payconiq' : (b.paymentMethod === 'stripe' ? 'Carte Bancaire' : 'Enregistré'))})</span>
        <span style="font-variant-numeric:tabular-nums;">${formatMoney(b.depositPaid || 0)}</span>
      </div>
      ${b.balanceDue > 0 ? `
        <div class="modal-price-strip">
          <div class="modal-price-info">
            <span class="modal-price-label">Solde à encaisser le jour J</span>
            <span class="modal-price-sub">Règlement au comptoir ou sur l'ardoise</span>
          </div>
          <div style="display:flex; align-items:center; gap:12px;">
            <span class="modal-price-val">${formatMoney(b.balanceDue)}</span>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.payBalance('${escapeHtml(b.id)}')">
              ${icon('creditCard', '', 13)}
              <span>Encaisser sur place</span>
            </button>
          </div>
        </div>
      ` : `
        <div style="display:flex; align-items:center; gap:6px; background:var(--lm-ok-bg); border:1px solid var(--lm-ok-border); padding:8px 12px; border-radius:10px; color: var(--lm-ok-ink); font-weight:600; font-size:12px;">
          ${icon('checkCircle', '', 14)}
          <span>Réservation intégralement réglée (Solde : 0 €)</span>
        </div>
      `}
      ${(() => {
        const overdueDays = Math.max(0, Math.round((Date.now() - new Date(`${b.date}T12:00:00`).getTime()) / 86400000));
        const nextDun = (b.balanceDue > 0) ? getNextDunningStage({ currentStage: b.dunningStage || 0, daysOverdue: Math.max(overdueDays, 7) }) : null;
        if (b.balanceDue <= 0) return '';
        return `
          <div style="margin-top:8px; padding:8px 10px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:11.5px;">
            <div>
              <span style="font-weight:700; color:var(--lm-ink);">Relances impayés (5 paliers) :</span>
              <span style="color:var(--lm-ink-muted);">Palier ${Number(b.dunningStage || 0)}/5 ${b.lastDunningAt ? `· Dernière le ${new Date(b.lastDunningAt).toLocaleDateString('fr-BE')}` : ''}</span>
            </div>
            ${nextDun ? `<button type="button" class="btn btn-secondary btn-sm" onclick="window.escalateBookingDunning('${escapeHtml(b.id)}')">Enregistrer ${escapeHtml(nextDun.label.split(' · ')[0])}</button>` : '<span style="color:var(--lm-err-ink); font-weight:700;">Dossier contentieux (5/5)</span>'}
          </div>
        `;
      })()}
      <details style="margin-top:8px; padding:8px 10px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:8px; font-size:11.5px;">
        <summary style="cursor:pointer; font-weight:700; color:var(--lm-ink-2);">Barème d'annulation CGV (Section 5.9) &amp; Barème renforcé 80 %</summary>
        <div style="margin-top:8px; display:flex; flex-direction:column; gap:6px; color:var(--lm-ink-muted);">
          <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer; color:var(--lm-ink); font-weight:600;">
            <input type="checkbox" id="modal-reinforced-bareme" ${b.reinforcedBareme ? 'checked' : ''} style="width:16px; height:16px;">
            <span>Activer le barème renforcé 80 % sur ce dossier (privatisation / date spéciale)</span>
          </label>
          ${(() => {
            const f48 = computeCancellationFee({ isCorporate: b.isCorporate, players: b.players, totalAmount: b.totalAmount, hoursBefore: 48, depositPaid: b.depositPaid, reinforcedBareme: b.reinforcedBareme });
            const f120 = computeCancellationFee({ isCorporate: b.isCorporate, players: b.players, totalAmount: b.totalAmount, hoursBefore: 120, depositPaid: b.depositPaid, reinforcedBareme: b.reinforcedBareme });
            const f240 = computeCancellationFee({ isCorporate: b.isCorporate, players: b.players, totalAmount: b.totalAmount, hoursBefore: 240, depositPaid: b.depositPaid, reinforcedBareme: b.reinforcedBareme });
            return `<div>&lt; 72h : <strong>${Math.round(f48.penaltyRate * 100)}%</strong> (${formatMoney(f48.amountDue)}) · 3-7j : <strong>${Math.round(f120.penaltyRate * 100)}%</strong> (${formatMoney(f120.amountDue)}) · 10j : <strong>${Math.round(f240.penaltyRate * 100)}%</strong> (${formatMoney(f240.amountDue)})</div>`;
          })()}
        </div>
      </details>
    </div>

    ${b.specialNotes ? `
      <div style="margin-bottom:12px; padding:10px 12px; background:var(--lm-err-bg); border-left:3px solid #DC2626; border-radius:6px; font-size:12px; color: var(--lm-err-ink);">
        <strong>Remarques / Allergies signalées :</strong> ${escapeHtml(b.specialNotes)}
      </div>
    ` : ''}

    <!-- Modal Footer Actions -->
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:14px; border-top:1px solid var(--lm-divider); padding-top:12px;">
      <button class="btn btn-secondary" onclick="window.deleteBooking('${b.id}')" style="color: var(--lm-err-ink) !important; border-color:var(--lm-err-border) !important;">
        ${icon('trash', '', 13)}
        <span>${t('delete')}</span>
      </button>
      <div style="display:flex; gap:8px;">
        <button class="btn btn-secondary" onclick="window.printBookingSheet('${b.id}')">
          ${icon('printer', '', 13)}
          <span>${t('print')}</span>
        </button>
        <button class="btn btn-primary" onclick="window.saveModalChanges()">
          ${icon('save', '', 13)}
          <span>${t('save')}</span>
        </button>
      </div>
    </div>
  `;

  modalEl.classList.add('active');

  const closeBtn = document.getElementById('btn-close-modal');
  if (closeBtn) {
    closeBtn.onclick = () => {
      modalEl.classList.remove('active');
    };
  }
}

// 5. QUICK PHONE BOOKING MODAL (Supports Individual Birthday & Corporate B2B Team Building)
export function setupQuickBookingModal() {
  const modal = document.getElementById('quick-booking-modal');
  const closeBtn = document.getElementById('btn-close-quick-modal');
  const cancelBtn = document.getElementById('btn-cancel-quick-modal');
  const form = document.getElementById('quick-booking-form');

  const closeModal = () => {
    if (modal) modal.classList.remove('active');
  };

  if (closeBtn) closeBtn.onclick = closeModal;
  if (cancelBtn) cancelBtn.onclick = closeModal;

  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
  }

  // Type Switcher: Particulier / Anniversaire vs Entreprise / Team Building (B2B)
  let currentType = 'individual';
  const typeIndividualBtn = document.getElementById('btn-type-individual');
  const typeCorporateBtn = document.getElementById('btn-type-corporate');
  const childSection = document.getElementById('qb-child-section');
  const corpSection = document.getElementById('qb-corporate-section');
  const nameLabel = document.getElementById('qb-name-label');

  const QB_I18N = {
    fr: {
      nameLabelInd: 'Nom du parent / organisateur',
      nameLabelCorp: 'Nom du contact B2B',
      namePh: 'Ex. Marc Martin',
      emailPh: 'client@entreprise.be',
      childPh: 'Ex. Lucas (10 ans)',
      notesPh: 'Allergies, régimes végé/halal, table souhaitée...',
      slotStandard: '2h standard',
      slotEvening: 'Soirée',
      pkgs: {
        fun: 'Formule Fun (26 € / pers. · Frites & Fricadelle)',
        sweet: 'Formule Sweet (24 € / pers. · Mini Donuts & Softs)',
        vip: 'Formule VIP (28 € / pers. · Tenders, Chips & Glace)',
        pizza_laser: 'Formule Pizza Laser (28 € / pers. · Pizza & 2 Parties)',
        standard2: '2 Parties Choc (20 € / pers. · 2 Sessions Laser)',
        tb_pizza: 'Team Building Pizza (35 € / pers. · Min 10p)',
        tb_vip: 'Team Building VIP (40 € / pers. · Min 10p)',
        school_magic: 'École Magic School (12 € / élève · Min 20p)'
      },
      calcLine: '{players} participants × {price} · Règlement sur place ou facture'
    },
    nl: {
      nameLabelInd: 'Naam klant / organisator',
      nameLabelCorp: 'Naam B2B-contactpersoon',
      namePh: 'Bv. Marc Peeters',
      emailPh: 'klant@bedrijf.be',
      childPh: 'Bv. Lucas (10 jaar)',
      notesPh: 'Allergieën, veggie/halal, gewenste tafel...',
      slotStandard: '2u standaard',
      slotEvening: 'Avond',
      pkgs: {
        fun: 'Formule Fun (26 € / pers. · Friet & Frikandel)',
        sweet: 'Formule Sweet (24 € / pers. · Mini Donuts & Frisdrank)',
        vip: 'Formule VIP (28 € / pers. · Tenders, Chips & IJs)',
        pizza_laser: 'Formule Pizza Laser (28 € / pers. · Pizza & 2 Sessies)',
        standard2: '2 Rondes Actie (20 € / pers. · 2 Lasersessies)',
        tb_pizza: 'Teambuilding Pizza (35 € / pers. · Min 10p)',
        tb_vip: 'Teambuilding VIP (40 € / pers. · Min 10p)',
        school_magic: 'School Magic School (12 € / leerling · Min 20p)'
      },
      calcLine: '{players} spelers × {price} · Betaling ter plaatse of op factuur'
    },
    en: {
      nameLabelInd: 'Customer / organizer name',
      nameLabelCorp: 'B2B contact name',
      namePh: 'e.g. Marc Martin',
      emailPh: 'client@company.be',
      childPh: 'e.g. Lucas (10 yrs)',
      notesPh: 'Allergies, vegetarian/halal, preferred table...',
      slotStandard: '2h standard',
      slotEvening: 'Evening',
      pkgs: {
        fun: 'Fun Package (26 € / pers. · Fries & Fricadelle)',
        sweet: 'Sweet Package (24 € / pers. · Mini Donuts & Softs)',
        vip: 'VIP Package (28 € / pers. · Tenders, Chips & Ice cream)',
        pizza_laser: 'Pizza Laser Package (28 € / pers. · Pizza & 2 Games)',
        standard2: '2 Shock Games (20 € / pers. · 2 Laser Sessions)',
        tb_pizza: 'Team Building Pizza (35 € / pers. · Min 10p)',
        tb_vip: 'Team Building VIP (40 € / pers. · Min 10p)',
        school_magic: 'Magic School Package (12 € / student · Min 20p)'
      },
      calcLine: '{players} players × {price} · Payment on site or invoice'
    }
  };

  const getQbDict = () => QB_I18N[getLang() || 'fr'] || QB_I18N.fr;

  const setType = (type) => {
    currentType = type;
    const dict = getQbDict();
    if (type === 'corporate') {
      typeCorporateBtn?.classList.add('active');
      typeIndividualBtn?.classList.remove('active');
      if (childSection) childSection.style.display = 'none';
      if (corpSection) corpSection.style.display = 'block';
      if (nameLabel) nameLabel.textContent = dict.nameLabelCorp;
    } else {
      typeIndividualBtn?.classList.add('active');
      typeCorporateBtn?.classList.remove('active');
      if (childSection) childSection.style.display = 'grid';
      if (corpSection) corpSection.style.display = 'none';
      if (nameLabel) nameLabel.textContent = dict.nameLabelInd;
    }
  };

  if (typeIndividualBtn) typeIndividualBtn.onclick = () => setType('individual');
  if (typeCorporateBtn) typeCorporateBtn.onclick = () => setType('corporate');

  // Corporate Search & Autocomplete
  const companyInput = document.getElementById('qb-company-name');
  const companyDropdown = document.getElementById('qb-company-suggestions');
  const vatInput = document.getElementById('qb-vat-number');
  const vatCheckBtn = document.getElementById('btn-check-vies');
  const vatStatus = document.getElementById('qb-vat-status');
  const addressInput = document.getElementById('qb-company-address');
  const addressDropdown = document.getElementById('qb-address-suggestions');

  // Company Name Live Suggestions
  if (companyInput && companyDropdown) {
    companyInput.addEventListener('input', () => {
      const q = companyInput.value.trim();
      if (q.length < 2) {
        companyDropdown.style.display = 'none';
        companyDropdown.innerHTML = '';
        return;
      }
      const suggestions = searchEnterpriseSuggestions(q);
      if (suggestions.length === 0) {
        companyDropdown.style.display = 'none';
        companyDropdown.innerHTML = '';
        return;
      }

      companyDropdown.innerHTML = suggestions.map(item => `
        <div class="company-suggest-item" data-vat="${item.vatNumber}" data-name="${item.name}" data-addr="${item.street}, ${item.postalCode} ${item.city} (${item.countryName})" style="padding:10px 14px; cursor:pointer; border-bottom:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:center; transition:background 0.15s ease;">
          <div>
            <div style="font-weight:700; color:var(--text-white); font-size:0.88rem;">${item.name}</div>
            <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:2px;">${item.street}, ${item.postalCode} ${item.city}</div>
          </div>
          <div style="text-align:right;">
            <span class="badge" style="background:rgba(0,240,255,0.12); color:var(--laser-cyan); font-size:0.72rem; font-family:monospace;">${item.vatNumber}</span>
          </div>
        </div>
      `).join('');
      companyDropdown.style.display = 'block';

      companyDropdown.querySelectorAll('.company-suggest-item').forEach(el => {
        el.onclick = () => {
          companyInput.value = el.dataset.name;
          if (vatInput) vatInput.value = el.dataset.vat;
          if (addressInput) addressInput.value = el.dataset.addr;
          if (vatStatus) {
            vatStatus.innerHTML = `<span style="color:var(--laser-green); font-weight:700; display:inline-flex; align-items:center; gap:4px;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> Validé KBO / BCE · Actif</span>`;
          }
          companyDropdown.style.display = 'none';
        };
      });
    });
  }

  // VAT VIES Check Button
  if (vatCheckBtn && vatInput) {
    const doVatCheck = async () => {
      const rawVat = vatInput.value.trim();
      if (!rawVat) return;
      if (vatStatus) vatStatus.innerHTML = `<span style="color:var(--laser-cyan);">Vérification VIES UE / BCE en cours...</span>`;
      const res = await lookupViesOrKboCompany(rawVat);
      if (vatStatus) {
        if (res.valid) {
          vatStatus.innerHTML = `<span style="color:var(--laser-green); font-weight:700; display:inline-flex; align-items:center; gap:4px;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> ${res.status || 'TVA Valide'}</span>`;
          if (res.name && companyInput && !companyInput.value) {
            companyInput.value = res.name;
          }
          if (res.address && addressInput && !addressInput.value) {
            addressInput.value = res.address;
          }
        } else {
          vatStatus.innerHTML = `<span style="color:var(--laser-red); font-weight:700;">${res.status || 'TVA non reconnue'}</span>`;
        }
      }
    };
    vatCheckBtn.onclick = doVatCheck;
  }

  // Address Google Maps Autocomplete
  let addrDebounce = null;
  if (addressInput && addressDropdown) {
    addressInput.addEventListener('input', () => {
      clearTimeout(addrDebounce);
      addrDebounce = setTimeout(async () => {
        const q = addressInput.value.trim();
        if (q.length < 3) {
          addressDropdown.style.display = 'none';
          addressDropdown.innerHTML = '';
          return;
        }
        const matches = await searchAddressAutocomplete(q);
        if (!matches || matches.length === 0) {
          addressDropdown.style.display = 'none';
          addressDropdown.innerHTML = '';
          return;
        }

        addressDropdown.innerHTML = matches.map(m => `
          <div class="addr-suggest-item" data-formatted="${m.formatted}" style="padding:9px 12px; cursor:pointer; border-bottom:1px solid var(--border-subtle); display:flex; align-items:center; gap:8px;">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--laser-cyan)" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            <span style="font-size:0.84rem; color:var(--text-white);">${m.formatted}</span>
          </div>
        `).join('');
        addressDropdown.style.display = 'block';

        addressDropdown.querySelectorAll('.addr-suggest-item').forEach(el => {
          el.onclick = () => {
            addressInput.value = el.dataset.formatted;
            addressDropdown.style.display = 'none';
          };
        });
      }, 250);
    });
  }

  // Hide dropdowns on outside click
  document.addEventListener('click', (e) => {
    if (companyDropdown && !companyDropdown.contains(e.target) && e.target !== companyInput) {
      companyDropdown.style.display = 'none';
    }
    if (addressDropdown && !addressDropdown.contains(e.target) && e.target !== addressInput) {
      addressDropdown.style.display = 'none';
    }
  });

  // Interactive Live Price Calculation & Dynamic Localization in Modal
  const playersInput = document.getElementById('qb-players');
  const packageSelect = document.getElementById('qb-package');
  const slotSelect = document.getElementById('qb-slot');
  const breakdownEl = document.getElementById('qb-calc-breakdown');
  const totalEl = document.getElementById('qb-calc-total');
  const priceMap = { sweet: 24, fun: 26, vip: 28, pizza_laser: 28, standard2: 20, tb_pizza: 35, tb_vip: 40, school_magic: 12 };

  const updateModalPrice = () => {
    if (!playersInput || !packageSelect || !breakdownEl || !totalEl) return;
    const dict = getQbDict();
    const pkg = packageSelect.value;
    const unitP = priceMap[pkg] || 26;
    const players = Math.max(1, parseInt(playersInput.value) || 10);
    const total = players * unitP;
    breakdownEl.textContent = dict.calcLine.replace('{players}', players).replace('{price}', formatMoney(unitP));
    totalEl.textContent = formatMoney(total);
  };

  window.localizeQuickBookingModal = () => {
    const dict = getQbDict();
    const nameIn = document.getElementById('qb-name');
    const emailIn = document.getElementById('qb-email');
    const childIn = document.getElementById('qb-child');
    const notesIn = document.getElementById('qb-notes');
    if (nameIn) nameIn.placeholder = dict.namePh;
    if (emailIn) emailIn.placeholder = dict.emailPh;
    if (childIn) childIn.placeholder = dict.childPh;
    if (notesIn) notesIn.placeholder = dict.notesPh;
    if (nameLabel) nameLabel.textContent = currentType === 'corporate' ? dict.nameLabelCorp : dict.nameLabelInd;

    if (slotSelect) {
      const curSlot = slotSelect.value || '14:00 - 16:00';
      const slotsDef = [
        { val: '10:00 - 12:00', evening: false },
        { val: '11:00 - 13:00', evening: false },
        { val: '13:00 - 15:00', evening: false },
        { val: '14:00 - 16:00', evening: false },
        { val: '15:00 - 17:00', evening: false },
        { val: '16:00 - 18:00', evening: false },
        { val: '17:00 - 19:00', evening: false },
        { val: '18:00 - 20:00', evening: true },
        { val: '19:00 - 21:00', evening: true },
        { val: '20:00 - 22:00', evening: true }
      ];
      slotSelect.innerHTML = slotsDef.map(s => `<option value="${s.val}" ${s.val === curSlot ? 'selected' : ''}>${s.val} (${s.evening ? dict.slotEvening : dict.slotStandard})</option>`).join('');
    }

    if (packageSelect) {
      const curPkg = packageSelect.value || 'fun';
      packageSelect.innerHTML = Object.entries(dict.pkgs).map(([k, label]) => `<option value="${k}" ${k === curPkg ? 'selected' : ''}>${label}</option>`).join('');
    }

    updateModalPrice();
  };

  window.localizeQuickBookingModal();

  if (playersInput) playersInput.addEventListener('input', updateModalPrice);
  if (packageSelect) packageSelect.addEventListener('change', updateModalPrice);

  if (form && modal) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const isCorp = currentType === 'corporate';
      const name = document.getElementById('qb-name').value;
      const phone = document.getElementById('qb-phone').value;
      const email = document.getElementById('qb-email').value || (isCorp ? 'contact@corporate.be' : 'phone-booking@lasermagic.be');
      const date = document.getElementById('qb-date').value;
      const slot = document.getElementById('qb-slot').value;
      const pkg = document.getElementById('qb-package').value;
      const child = document.getElementById('qb-child').value;
      const childDob = document.getElementById('qb-child-dob')?.value || '';
      const lang = document.getElementById('qb-lang')?.value || 'fr';
      const notes = document.getElementById('qb-notes').value;

      const compName = isCorp ? (document.getElementById('qb-company-name')?.value || '') : '';
      const compVat = isCorp ? (document.getElementById('qb-vat-number')?.value || '') : '';
      const compAddr = isCorp ? (document.getElementById('qb-company-address')?.value || '') : '';
      const compPo = isCorp ? (document.getElementById('qb-po-number')?.value || '') : '';
      const compRole = isCorp ? (document.getElementById('qb-contact-role')?.value || '') : '';

      const priceMap = { sweet: 24, fun: 26, vip: 28, pizza_laser: 28, standard2: 20, tb_pizza: 35, tb_vip: 40, school_magic: 12 };
      const unitP = priceMap[pkg] || 26;
      const players = Math.max(1, parseInt(playersInput.value) || 10);
      const total = players * unitP;

      let childAge = 10;
      if (!isCorp && childDob) {
        const bYear = new Date(childDob).getFullYear();
        const cYear = new Date(date || Date.now()).getFullYear();
        if (!isNaN(bYear)) {
          childAge = Math.max(1, cYear - bYear);
        }
      }

      const newBooking = store.addBooking({
        customerName: name,
        email: email,
        phone: phone,
        lang: lang,
        isCorporate: isCorp,
        companyName: compName,
        vatNumber: compVat,
        billingAddress: compAddr,
        poNumber: compPo,
        contactRole: compRole,
        packageId: pkg,
        category: isCorp ? 'corporate' : (pkg.startsWith('standard') ? 'standard' : 'birthday'),
        packageName: isCorp 
          ? (compName ? `Team Building - ${compName}` : 'Team Building Entreprise')
          : (pkg === 'vip' ? 'Formule VIP' : (pkg === 'fun' ? 'Formule Fun' : (pkg === 'sweet' ? 'Formule Sweet' : 'Laser 2 Parties'))),
        date: date,
        timeSlot: slot,
        startTime: slot.split(' - ')[0],
        endTime: slot.split(' - ')[1],
        players: players,
        childName: isCorp ? '' : child,
        childAge: isCorp ? null : childAge,
        childBirthDate: isCorp ? '' : childDob,
        unitPrice: unitP,
        subtotal: total,
        addonsTotal: 0,
        totalAmount: total,
        depositPaid: 0,
        balanceDue: total,
        paymentMethod: 'onsite',
        status: 'confirmed',
        specialNotes: isCorp 
          ? `[B2B Corporate] ${notes}${compPo ? ` (PO: ${compPo})` : ''}` 
          : `[Téléphonique] ${notes}`
      });

      closeModal();
      form.reset();
      setType('individual');
      updateModalPrice();
      adminCallbacks.renderAllViews();
      showAdminToast(`Réservation #${newBooking.id} enregistrée pour ${name} !`);
    };
  }
}

export function openQuickBookingModal(prefillStartTime = null) {
  const modal = document.getElementById('quick-booking-modal');
  if (!modal) return;
  if (typeof window.localizeQuickBookingModal === 'function') {
    window.localizeQuickBookingModal();
  }
  const dateInput = document.getElementById('qb-date');
  if (dateInput) {
    dateInput.value = adminState.selectedDate || getLocalTodayDateStr();
    bindAppleDateInput(dateInput, {
      getToday: getLocalTodayDateStr,
      getDayCount: (iso) => store.getBookingsByDate(iso).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired').length
    });
  }
  if (prefillStartTime) {
    const slotSelect = document.getElementById('qb-slot');
    if (slotSelect) {
      const match = Array.from(slotSelect.options).find(opt => opt.value.startsWith(prefillStartTime));
      if (match) {
        slotSelect.value = match.value;
      } else {
        const h = parseInt(prefillStartTime.split(':')[0], 10) || 14;
        const m = prefillStartTime.split(':')[1] || '00';
        const endH = String(Math.min(23, h + 2)).padStart(2, '0');
        const customVal = `${prefillStartTime} - ${endH}:${m}`;
        const opt = document.createElement('option');
        opt.value = customVal;
        opt.textContent = customVal;
        slotSelect.appendChild(opt);
        slotSelect.value = customVal;
      }
    }
  }
  modal.classList.add('active');
}

// 6. INTEGRATIONS, WEBHOOKS & POS HUB

// Global functions exposed to window for inline onclick handlers
window.openQuickBookingModal = (prefillStartTime = null) => {
  openQuickBookingModal(prefillStartTime);
};

window.viewBooking = (id) => {
  openBookingDetailModal(id);
};

window.openWhatsApp = async (id) => {
  const b = store.getById(id);
  if (!b) return;
  const lang = b.lang || getLang() || 'fr';
  const cfg = getCommConfig();
  const waProv = cfg.whatsapp?.provider || 'meta_cloud';

  if (waProv === 'whatsapp_web') {
    const url = getWhatsAppUrl(b, lang);
    store.recordCommunication(id, {
      channel: 'whatsapp',
      type: 'whatsapp_recap',
      recipient: b.phone,
      detail: `Message WhatsApp préparé (${lang.toUpperCase()})`,
      provider: 'WhatsApp Web'
    });
    window.open(url, '_blank');
    showAdminToast(`WhatsApp Web (${lang.toUpperCase()}) ouvert pour ${b.customerName}`);
  } else {
    showAdminToast(`Envoi WhatsApp (${waProv.toUpperCase()}) en cours pour ${b.customerName}...`);
    const res = await sendWhatsAppNotification({ booking: b });
    if (res.openUrl) {
      window.open(res.openUrl, '_blank');
    }
    showAdminToast(`WhatsApp (${lang.toUpperCase()}) envoyé avec succès via ${res.provider} à ${b.phone} !`);
  }

  if (activeModalBooking && activeModalBooking.id === id) {
    openBookingDetailModal(id);
  }
  adminCallbacks.renderBookingsTable();
};

window.previewEmail = (id) => {
  const b = store.getById(id);
  if (!b) return;
  const lang = b.lang || getLang() || 'fr';
  const modal = document.getElementById('email-preview-modal');
  const body = document.getElementById('email-preview-body');
  const title = document.getElementById('email-preview-title');
  const copyBtn = document.getElementById('btn-copy-magic-link');
  const sendBtn = document.getElementById('btn-send-simulated-email');
  const closeBtn = document.getElementById('btn-close-email-modal');

  if (!modal || !body) return;

  const emailHtml = generateConfirmationEmailHtml(b, lang);
  if (title) {
    title.textContent = `Aperçu de l'E-mail pour ${b.customerName} (${b.email}) · Langue: ${lang.toUpperCase()}`;
  }

  const subjects = {
    fr: `Laser Magic · Confirmation de votre Réservation #${b.id}`,
    nl: `Laser Magic · Bevestiging van uw Reservatie #${b.id}`,
    en: `Laser Magic · Confirmation of your Booking #${b.id}`
  };
  const emailSubject = subjects[lang] || subjects.fr;

  body.innerHTML = `
    <div style="background:var(--lm-card-sub); border:1px solid var(--border-subtle); padding:10px 14px; border-radius:10px; margin-bottom:12px; font-size:0.85rem; color:var(--text-secondary); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
      <div><strong>Destinataire :</strong> <span style="color:var(--text-white); font-weight:700;">${b.customerName}</span> &lt;${b.email}&gt;</div>
      <div><strong>Langue Client :</strong> <span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-weight:700; border-radius:999px; padding:2px 8px;"><span>${lang.toUpperCase()}</span></span></div>
      <div style="width:100%; margin-top:2px;"><strong>Objet :</strong> ${emailSubject}</div>
    </div>
    <iframe style="width:100%; height:450px; border:1px solid var(--border-subtle); border-radius:10px; background:#ffffff;" id="email-preview-frame"></iframe>
  `;

  modal.classList.add('active');

  const frame = document.getElementById('email-preview-frame');
  if (frame) {
    frame.contentWindow.document.open();
    frame.contentWindow.document.write(emailHtml);
    frame.contentWindow.document.close();
  }

  if (copyBtn) {
    copyBtn.onclick = () => {
      window.copyClientLink(b.id);
    };
  }

  if (sendBtn) {
    sendBtn.onclick = async () => {
      const origHtml = sendBtn.innerHTML;
      sendBtn.disabled = true;
      sendBtn.innerHTML = `<span>Envoi en cours...</span>`;
      const res = await sendEmailNotification({ booking: b, type: 'confirmation' });
      sendBtn.disabled = false;
      sendBtn.innerHTML = origHtml;
      showAdminToast(`E-mail de confirmation (${lang.toUpperCase()}) envoyé via ${res.provider} à ${b.email} !`);
      modal.classList.remove('active');
      if (activeModalBooking && activeModalBooking.id === id) {
        openBookingDetailModal(id);
      }
      adminCallbacks.renderBookingsTable();
    };
  }

  if (closeBtn) {
    closeBtn.onclick = () => {
      modal.classList.remove('active');
    };
  }
};

window.copyClientLink = (id) => {
  const b = store.getById(id);
  const lang = b ? (b.lang || 'fr') : undefined;
  const url = getClientPortalUrl(b || id, window.location.origin, lang);
  navigator.clipboard.writeText(url).then(() => {
    showAdminToast(`Lien client (${(lang || 'fr').toUpperCase()}) copié : ${url}`);
  }).catch(() => {
    prompt("Lien de confirmation client :", url);
  });
};

window.openClientPortal = (id) => {
  const b = store.getById(id);
  const lang = b ? (b.lang || 'fr') : undefined;
  window.open(getClientPortalUrl(b || id, window.location.origin, lang), '_blank');
};

window.payBalance = (id) => {
  const b = store.getById(id);
  if (!b) return;
  if (b.balanceDue <= 0) {
    showAdminToast("Le solde de cette réservation est déjà soldé (0 €).", "error");
    return;
  }
  const input = prompt(`Encaisser le solde sur place (Bancontact / Cash / Payconiq)\n\nDossier #${b.id} - ${b.customerName}\nSolde restant à régler : ${formatMoney(b.balanceDue)}\n\nEntrez le montant perçu en euros :`, b.balanceDue);
  if (input !== null) {
    const amt = parseFloat(input);
    if (!isNaN(amt) && amt > 0) {
      store.recordBalancePayment(id, amt, 'bancontact_onsite');
      showAdminToast(`Paiement de ${formatMoney(amt)} enregistré avec succès !`);
      adminCallbacks.renderAllViews();
      if (activeModalBooking && activeModalBooking.id === id) {
        openBookingDetailModal(id);
      }
    }
  }
};

window.deleteBooking = (id) => {
  const b = store.getById(id);
  const hasInvoice = !!(b && (b.invoiceNumber || b.invoiceIssuedAt));
  const hasPaidReceipt = !!(b && ((b.depositPaid || 0) > 0 || (b.barTabOrders || []).some(o => o.paymentStatus === 'paid')));
  const promptMsg = hasInvoice
    ? `Ce dossier est déjà facturé (${b.invoiceNumber}). La loi belge interdit sa suppression : confirmez-vous l'annulation silencieuse avec création automatique d'une Note de Crédit ?`
    : (hasPaidReceipt
      ? `Ce dossier contient déjà un encaissement (${formatMoney(b.depositPaid || 0)}). Conformément à l'Art. 60 CTVA (conservation 7–10 ans), il ne sera pas effacé physiquement mais archivé et annulé. Confirmer ?`
      : "Supprimer définitivement cette réservation (non payée / non facturée) ?");
  if (confirm(promptMsg)) {
    const res = store.cancelBookingSilently(id, { permanentDelete: true });
    if (res?.action === 'credit_note_created') {
      showAdminToast(`Note de Crédit ${res.creditNoteNumber} émise automatiquement (annulation silencieuse).`);
    } else if (res?.action === 'archived_fiscal_protection') {
      showAdminToast(`Dossier #${id} annulé & archivé comptablement (Art. 60 CTVA).`);
    } else {
      showAdminToast(`Réservation #${id} supprimée.`);
    }
    const modal = document.getElementById('booking-modal-overlay');
    if (modal) modal.classList.remove('active');
    adminCallbacks.renderAllViews();
  }
};

window.previewBirthdayCoupon = (id) => {
  const b = store.getById(id);
  if (!b) return;
  const lang = b.lang || getLang() || 'fr';
  const modal = document.getElementById('birthday-coupon-modal');
  const body = document.getElementById('birthday-coupon-body');
  const title = document.getElementById('birthday-coupon-title');
  const sendBtn = document.getElementById('btn-send-birthday-coupon');
  const scheduleBtn = document.getElementById('btn-schedule-birthday-coupon');
  const closeBtn = document.getElementById('btn-close-birthday-modal');

  if (!modal || !body) return;

  const hasOptIn = b.marketingOptIn === true && !b.marketingUnsubscribedAt;
  const childName = escapeHtml(b.childName || 'Lucas');
  const nextAge = (b.childAge || 10) + 1;
  const couponCode = `ANNIV-${(b.childName || 'LASER').toUpperCase().replace(/[^A-Z]/g, '') || 'VIP'}-15`;
  const emailHtml = generateBirthdayCouponEmailHtml(b, lang, 15);

  if (title) {
    title.textContent = `Offre Anniversaire ${nextAge} ans · ${b.childName || 'Enfant'}`;
  }

  body.innerHTML = `
    <div style="background:var(--lm-rose-bg); border:1px solid var(--lm-rose-border); padding:12px 16px; border-radius:10px; margin-bottom:14px; font-size:0.85rem; color:var(--text-secondary); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
      <div>
        <div style="font-weight:700; color:var(--text-white); font-size:0.95rem;">${escapeHtml(b.customerName)} &lt;${escapeHtml(b.email)}&gt;</div>
        <div style="font-size:0.8rem; color:var(--laser-pink); margin-top:2px;">
          Enfant : <strong>${childName}</strong> (Né le ${b.childBirthDate ? escapeHtml(formatBirthDate(b.childBirthDate)) : 'Date à renseigner'}) · <strong>${nextAge} ans</strong> l'an prochain
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <span class="badge" style="background:var(--lm-rose-bg); color: var(--lm-rose-ink); font-weight:700; border:1px solid var(--lm-rose-border); font-size:0.82rem; padding:4px 10px; border-radius:999px;">
          Code : ${escapeHtml(couponCode)} (-15%)
        </span>
      </div>
    </div>
    <div style="background:${hasOptIn ? 'rgba(0,255,136,0.08)' : 'rgba(239,68,68,0.1)'}; border:1px solid ${hasOptIn ? 'rgba(0,255,136,0.35)' : 'rgba(239,68,68,0.35)'}; border-radius:10px; padding:10px 14px; margin-bottom:14px; font-size:0.82rem; color:${hasOptIn ? 'var(--laser-green)' : 'var(--laser-red)'}; display:flex; align-items:center; gap:8px;">
      <span>${hasOptIn
        ? 'Consentement Marketing Opt-In vérifié : envoi autorisé (lien de désinscription inclus automatiquement).'
        : (b.marketingUnsubscribedAt
          ? 'BLOQUÉ RGPD (Art. 21) : le client s\'est désinscrit (Opt-Out). Aucun e-mail commercial ne peut être envoyé.'
          : 'BLOQUÉ RGPD / CDE (Art. XII.13) : ce client n\'a pas coché le consentement Opt-In marketing. Envoi interdit.')}</span>
    </div>
    <iframe style="width:100%; height:430px; border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:#ffffff;" id="birthday-coupon-frame"></iframe>
  `;

  modal.classList.add('active');

  const frame = document.getElementById('birthday-coupon-frame');
  if (frame) {
    frame.contentWindow.document.open();
    frame.contentWindow.document.write(emailHtml);
    frame.contentWindow.document.close();
  }

  if (closeBtn) {
    closeBtn.onclick = () => modal.classList.remove('active');
  }

  if (scheduleBtn) {
    scheduleBtn.disabled = !hasOptIn;
    scheduleBtn.onclick = () => {
      if (!hasOptIn) {
        showAdminToast('Relance bloquée (RGPD) : aucun consentement Opt-In actif.', 'error');
        return;
      }
      store.updateBooking(b.id, { birthdayAutomationActive: true });
      showAdminToast(`Relance J-30 enregistrée pour ${b.email} (Opt-In actif).`);
      modal.classList.remove('active');
    };
  }

  if (sendBtn) {
    sendBtn.disabled = !hasOptIn;
    sendBtn.onclick = async () => {
      const origHtml = sendBtn.innerHTML;
      sendBtn.disabled = true;
      sendBtn.innerHTML = `<span>Envoi du coupon en cours...</span>`;
      const res = await sendEmailNotification({ booking: b, type: 'birthday_coupon' });
      if (res.blockedByCompliance) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = origHtml;
        showAdminToast(res.detail || 'Envoi bloqué par le filtre RGPD Opt-In.', 'error');
        return;
      }
      store.sendBirthdayCoupon(b.id, 15);
      sendBtn.disabled = false;
      sendBtn.innerHTML = origHtml;
      showAdminToast(`E-mail avec coupon -15% (${couponCode}) envoyé via ${res.provider} à ${b.email} !`);
      modal.classList.remove('active');
      if (activeModalBooking && activeModalBooking.id === id) {
        openBookingDetailModal(id);
      }
      adminCallbacks.renderBookingsTable();
    };
  }
};

// Belgian Legal Billing, Peppol BIS 3.0 XML & GDPR Handlers
window.downloadBookingFiscalPdf = (id) => {
  const b = store.issueInvoiceForBooking(id);
  if (!b) return;
  const isCredit = Boolean(b.creditNoteNumber && b.status === 'cancelled');
  const doc = buildFiscalDocumentFromBooking(b, {
    docType: isCredit ? 'credit_note' : 'invoice',
    docNumber: isCredit ? b.creditNoteNumber : b.invoiceNumber,
    relatedInvoiceNumber: isCredit ? (b.invoiceNumber || '') : '',
    customLines: b.customInvoiceLines || null
  });
  downloadBelgianFiscalPdf(doc, b.lang || getLang() || 'fr');
  showAdminToast(`PDF ${doc.docNumber} téléchargé directement.`);
  adminCallbacks.renderBookingsTable();
};

window.exportAccountingWorkbookXlsx = () => {
  const sheets = exportAccountingWorkbookXlsx(store.getAll(), getLocalTodayDateStr());
  const rowsCount = (sheets[0]?.rows?.length || 0);
  showAdminToast(`Export comptable Excel multi-onglets (.xlsx) prêt (${rowsCount} écriture(s) TVA).`);
};

window.issueAndOpenInvoice = (id) => {
  const b = store.issueInvoiceForBooking(id);
  if (!b) return;
  const doc = buildFiscalDocumentFromBooking(b, {
    docType: 'invoice',
    docNumber: b.invoiceNumber,
    customLines: b.customInvoiceLines || null
  });
  openBelgianFiscalDocumentWindow(doc, b.lang || getLang() || 'fr');
  showAdminToast(`Facture ${b.invoiceNumber} prête (conforme AR n°1 Art. 5).`);
  adminCallbacks.renderBookingsTable();
  if (activeModalBooking && activeModalBooking.id === id) openBookingDetailModal(id);
};

window.openCreditNote = (id) => {
  const b = store.getById(id);
  if (!b || !b.creditNoteNumber) return;
  const doc = buildFiscalDocumentFromBooking(b, {
    docType: 'credit_note',
    docNumber: b.creditNoteNumber,
    relatedInvoiceNumber: b.invoiceNumber || '',
    customLines: b.customInvoiceLines || null
  });
  openBelgianFiscalDocumentWindow(doc, b.lang || getLang() || 'fr');
};

window.downloadBookingPeppolXml = (id) => {
  const b = store.issueInvoiceForBooking(id);
  if (!b) return;
  const isCredit = Boolean(b.creditNoteNumber && b.status === 'cancelled');
  const doc = buildFiscalDocumentFromBooking(b, {
    docType: isCredit ? 'credit_note' : 'invoice',
    docNumber: isCredit ? b.creditNoteNumber : b.invoiceNumber,
    relatedInvoiceNumber: isCredit ? (b.invoiceNumber || '') : '',
    customLines: b.customInvoiceLines || null
  });
  downloadPeppolUblXml(doc);
  store.updateBooking(id, { peppolStatus: 'xml_downloaded' });
  showAdminToast(`XML Peppol BIS 3.0 (${doc.docNumber}) téléchargé.`);
};

window.sendBookingPeppol = async (id) => {
  const b = store.issueInvoiceForBooking(id);
  if (!b) return;
  const isCredit = Boolean(b.creditNoteNumber && b.status === 'cancelled');
  const doc = buildFiscalDocumentFromBooking(b, {
    docType: isCredit ? 'credit_note' : 'invoice',
    docNumber: isCredit ? b.creditNoteNumber : b.invoiceNumber,
    relatedInvoiceNumber: isCredit ? (b.invoiceNumber || '') : '',
    customLines: b.customInvoiceLines || null
  });
  const ublXml = generatePeppolUblXml(doc);
  const jwt = await getAccessToken().catch(() => null);
  try {
    const res = await fetch('/.netlify/functions/send-peppol', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {})
      },
      body: JSON.stringify({
        docNumber: doc.docNumber,
        docType: doc.docType,
        ublXml
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.dispatched) {
      store.updateBooking(id, { peppolStatus: 'sent_via_peppol', peppolDispatchedAt: new Date().toISOString() });
      showAdminToast(`Facture ${doc.docNumber} transmise avec succès sur le réseau Peppol !`);
    } else if (res.ok && data.mode === 'xml_ready_no_access_point') {
      downloadPeppolUblXml(doc);
      showAdminToast(data.message || 'XML Peppol 3.0 téléchargé (Access Point à configurer dans Netlify Env).');
    } else {
      showAdminToast(data.error || 'Échec envoi Peppol.', 'error');
    }
  } catch (err) {
    downloadPeppolUblXml(doc);
    showAdminToast(`Mode local : XML Peppol BIS 3.0 téléchargé pour ${doc.docNumber}.`);
  }
};

window.exportAccountingLedgerCsv = () => {
  const docs = store.getAll().filter(b => b.invoiceNumber || b.creditNoteNumber || (b.depositPaid || 0) > 0);
  const headers = ['Type', 'Numero_Document', 'Ref_Facture_Origine', 'Date_Emission', 'Date_Prestation', 'Client', 'TVA_Client', 'Base_HTVA', 'Total_TVA', 'Total_TVAC', 'Acompte_Paye', 'Solde_Du', 'Statut_Peppol', 'Ref_Dossier'];
  const rows = [];
  docs.forEach(b => {
    const invNum = b.invoiceNumber || `RECU-${b.id}`;
    const vb = b.vatBreakdown || {};
    const ht = vb.totalHt ?? Math.round(((b.totalAmount || 0) / 1.21) * 100) / 100;
    const vat = vb.totalVat ?? Math.round(((b.totalAmount || 0) - ht) * 100) / 100;
    rows.push([
      b.invoiceNumber ? 'FACTURE' : 'ENCAISSEMENT_POS',
      invNum,
      '',
      (b.invoiceIssuedAt || b.createdAt || '').slice(0, 10),
      b.date || '',
      b.companyName || b.customerName || '',
      b.vatNumber || '',
      ht.toFixed(2),
      vat.toFixed(2),
      Number(b.totalAmount || 0).toFixed(2),
      Number(b.depositPaid || 0).toFixed(2),
      Number(b.balanceDue || 0).toFixed(2),
      b.peppolStatus || 'n/a',
      b.id
    ].map(sanitizeCsvCell).join(';'));
    if (b.creditNoteNumber) {
      rows.push([
        'NOTE_CREDIT',
        b.creditNoteNumber,
        b.invoiceNumber || '',
        (b.creditNoteIssuedAt || '').slice(0, 10),
        b.date || '',
        b.companyName || b.customerName || '',
        b.vatNumber || '',
        (-ht).toFixed(2),
        (-vat).toFixed(2),
        (-Number(b.totalAmount || 0)).toFixed(2),
        '0.00',
        '0.00',
        b.peppolStatus || 'pending',
        b.id
      ].map(sanitizeCsvCell).join(';'));
    }
  });
  const csv = '\uFEFF' + headers.map(sanitizeCsvCell).join(';') + '\r\n' + rows.join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `journal_comptable_tva_be_${getLocalTodayDateStr()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showAdminToast(`Journal comptable exporté (${rows.length} écriture(s) TVA).`);
};

window.exportWinBooksCsv = (format = 'winbooks') => {
  const rows = exportBelgianAccountingSoftwareCsv(store.getAll(), format);
  showAdminToast(`Export PCMN ${String(format).toUpperCase()} généré (${rows.length} écritures).`);
};

window.exportBookingGdprArt15 = (bookingId) => {
  const b = store.getById(bookingId);
  if (!b) return;
  store.recordConsentAuditEntry(bookingId, 'gdpr_data_exported', { actor: 'admin_staff', detail: 'Export Art. 15 RGPD' });
  downloadGdprSubjectExportJson(store.getById(bookingId));
  showAdminToast(`Export RGPD Art. 15 généré pour #${bookingId}.`);
};

window.runAdminGdprRetentionSweep = (days = 30) => {
  const res = runGdprRetentionSweep(store.getAll(), (id, meta) => store.anonymizeBookingGdpr(id, meta), { retentionDays: days });
  showAdminToast(res.purgedCount > 0 ? `Rétention RGPD (J+${days}) : ${res.purgedCount} dossier(s) sensible(s) anonymisé(s).` : `Rétention RGPD (J+${days}) : aucun dossier expiré à purger.`);
  adminCallbacks.renderAllViews();
};

window.toggleClientMarketing = (clientId, nextVal) => {
  store.updateClientMarketingConsent(clientId, { marketingOptIn: Boolean(nextVal) });
  showAdminToast(nextVal ? 'Opt-In marketing activé.' : 'Client marqué Opt-Out (RGPD Art. 21).');
  viewClientCRM(clientId);
  renderClientsView();
};

window.exportClientGdpr = (clientId) => {
  const bundle = store.exportClientGdprData(clientId);
  if (!bundle) return;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gdpr_export_${clientId}_${getLocalTodayDateStr()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showAdminToast('Export RGPD (Art. 15 & 20) téléchargé en JSON.');
};

window.anonymizeClientGdpr = (clientId) => {
  const msg = "Droit à l'effacement RGPD (Art. 17) :\n\nToutes les données personnelles (nom, e-mail, téléphone, prénom/date de naissance enfant, allergies) seront définitivement anonymisées, tout en conservant les montants et numéros de factures obligatoires (Art. 60 CTVA 7-10 ans).\n\nConfirmer l'anonymisation irréversible ?";
  if (!window.confirm(msg)) return;
  const res = store.anonymizeClientGdpr(clientId);
  if (res?.success) {
    showAdminToast(`Client anonymisé (RGPD Art. 17 · ${res.anonymizedBookings} dossier(s) mis à jour).`);
    document.getElementById('client-crm-modal')?.classList.remove('active');
    adminCallbacks.renderAllViews();
    renderClientsView();
  }
};

window.openFreeInvoiceModal = () => {
  const modal = document.getElementById('free-invoice-modal');
  const linesWrap = document.getElementById('fi-lines-container');
  const addLineBtn = document.getElementById('fi-add-line');
  const form = document.getElementById('free-invoice-form');
  const closeBtn = document.getElementById('btn-close-free-inv-modal');
  const cancelBtn = document.getElementById('btn-cancel-free-inv');
  const viesBtn = document.getElementById('fi-btn-vies');
  if (!modal || !linesWrap || !form) return;

  const appendLineRow = (desc = '', qty = 1, price = 100, vatRate = 21) => {
    const row = document.createElement('div');
    row.className = 'fi-line-row';
    row.style.cssText = 'display:grid; grid-template-columns:2fr 0.6fr 0.9fr 0.8fr auto; gap:8px; align-items:center;';
    row.innerHTML = `
      <input type="text" class="form-input fi-desc" placeholder="Description prestation" value="${escapeHtml(desc)}" required>
      <input type="number" class="form-input fi-qty" min="1" step="1" value="${qty}" required>
      <input type="number" class="form-input fi-price" min="0" step="0.01" value="${price}" placeholder="TVAC €" required>
      <select class="form-input fi-vat">
        <option value="21" ${vatRate === 21 ? 'selected' : ''}>TVA 21%</option>
        <option value="12" ${vatRate === 12 ? 'selected' : ''}>TVA 12%</option>
        <option value="6" ${vatRate === 6 ? 'selected' : ''}>TVA 6%</option>
        <option value="0" ${vatRate === 0 ? 'selected' : ''}>TVA 0%</option>
      </select>
      <button type="button" class="btn btn-secondary btn-sm fi-del-line">×</button>
    `;
    row.querySelector('.fi-del-line').onclick = () => {
      if (linesWrap.children.length > 1) row.remove();
    };
    linesWrap.appendChild(row);
  };

  linesWrap.innerHTML = '';
  appendLineRow('Privatisation / Prestation sur mesure', 1, 250, 21);

  if (addLineBtn) addLineBtn.onclick = () => appendLineRow('', 1, 0, 21);
  if (closeBtn) closeBtn.onclick = () => modal.classList.remove('active');
  if (cancelBtn) cancelBtn.onclick = () => modal.classList.remove('active');
  if (viesBtn) {
    viesBtn.onclick = async () => {
      const vatInp = document.getElementById('fi-vat');
      const compInp = document.getElementById('fi-company');
      const addrInp = document.getElementById('fi-address');
      if (!vatInp?.value) return;
      const res = await lookupViesOrKboCompany(vatInp.value.trim());
      if (res?.valid) {
        if (res.vatNumber) vatInp.value = res.vatNumber;
        if (res.name && compInp) compInp.value = res.name;
        if (res.address && addrInp) addrInp.value = res.address;
        showAdminToast(`TVA validée (${res.name || res.vatNumber})`);
      } else {
        showAdminToast('Numéro de TVA introuvable ou invalide.', 'error');
      }
    };
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    const lines = Array.from(linesWrap.querySelectorAll('.fi-line-row')).map(r => ({
      description: r.querySelector('.fi-desc')?.value?.trim() || 'Prestation',
      qty: Number(r.querySelector('.fi-qty')?.value || 1),
      unitPriceTvac: Number(r.querySelector('.fi-price')?.value || 0),
      vatRate: Number(r.querySelector('.fi-vat')?.value ?? 21)
    }));
    const poOrMail = document.getElementById('fi-po')?.value?.trim() || '';
    const isMail = poOrMail.includes('@');
    const created = store.createFreeInvoice({
      companyName: document.getElementById('fi-company')?.value?.trim() || '',
      vatNumber: document.getElementById('fi-vat')?.value?.trim() || '',
      billingAddress: document.getElementById('fi-address')?.value?.trim() || '',
      poNumber: isMail ? '' : poOrMail,
      email: isMail ? poOrMail : '',
      lines
    });
    modal.classList.remove('active');
    adminCallbacks.renderAllViews();
    if (created) {
      window.issueAndOpenInvoice(created.id);
    }
  };

  modal.classList.add('active');
};

window.openComparativeQuoteModal = () => {
  const modal = document.getElementById('multi-quote-modal');
  const closeBtn = document.getElementById('btn-close-multi-quote');
  const cancelBtn = document.getElementById('btn-cancel-multi-quote');
  const form = document.getElementById('multi-quote-form');
  const dateInp = document.getElementById('mq-date');
  if (!modal || !form) return;

  if (dateInp) {
    if (!dateInp.value) {
      const d = new Date(Date.now() + 21 * 86400000);
      dateInp.value = d.toISOString().slice(0, 10);
    }
    bindAppleDateInput(dateInp, {
      getToday: getLocalTodayDateStr,
      getDayCount: (iso) => store.getBookingsByDate(iso).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired').length
    });
  }
  if (closeBtn) closeBtn.onclick = () => modal.classList.remove('active');
  if (cancelBtn) cancelBtn.onclick = () => modal.classList.remove('active');

  form.onsubmit = (e) => {
    e.preventDefault();
    const companyName = document.getElementById('mq-company')?.value?.trim() || 'Entreprise';
    const email = document.getElementById('mq-email')?.value?.trim() || '';
    const date = document.getElementById('mq-date')?.value || getLocalTodayDateStr();
    const players = Number(document.getElementById('mq-players')?.value || 20);
    const opt1Label = document.getElementById('mq-opt1-label')?.value?.trim() || 'Option A';
    const opt1Price = Number(document.getElementById('mq-opt1-price')?.value || 35);
    const opt2Label = document.getElementById('mq-opt2-label')?.value?.trim() || 'Option B';
    const opt2Price = Number(document.getElementById('mq-opt2-price')?.value || 45);

    const created = store.createComparativeQuoteOption({
      customerName: companyName,
      companyName,
      email,
      date,
      players,
      options: [
        { id: 'opt_a', label: opt1Label, unitPrice: opt1Price, vatSplit: { games6: Math.round(opt1Price * 0.55), food12: Math.round(opt1Price * 0.3), drinks21: Math.round(opt1Price * 0.15) } },
        { id: 'opt_b', label: opt2Label, unitPrice: opt2Price, vatSplit: { games6: Math.round(opt2Price * 0.45), food12: Math.round(opt2Price * 0.35), drinks21: Math.round(opt2Price * 0.2) } }
      ]
    });
    modal.classList.remove('active');
    adminCallbacks.renderAllViews();
    if (created) {
      showAdminToast(`Devis comparatif ${created.quoteNumber} créé (Option A / B) avec lien portail.`);
      openBookingDetailModal(created.id);
    }
  };
  modal.classList.add('active');
};

window.saveModalChanges = () => {
  if (!activeModalBooking) return;
  const sel = document.getElementById('modal-status-select');
  const dobInput = document.getElementById('modal-child-dob');
  const reinforcedChk = document.getElementById('modal-reinforced-bareme');
  const updates = {};
  if (sel) updates.status = sel.value;
  if (reinforcedChk) updates.reinforcedBareme = Boolean(reinforcedChk.checked);
  if (dobInput) {
    updates.childBirthDate = dobInput.value;
    if (dobInput.value) {
      const bYear = new Date(dobInput.value).getFullYear();
      const cYear = new Date(activeModalBooking.date || Date.now()).getFullYear();
      if (!isNaN(bYear)) {
        updates.childAge = Math.max(1, cYear - bYear);
      }
    }
  }
  const updated = store.updateBooking(activeModalBooking.id, updates);
  if (updated && updates.status && updates.status !== activeModalBooking.status) {
    store.dispatchWebhook?.('booking.status_updated', updated);
  }
  showAdminToast(`Dossier #${activeModalBooking.id} mis à jour avec succès !`);
  const modal = document.getElementById('booking-modal-overlay');
  if (modal) modal.classList.remove('active');
  adminCallbacks.renderAllViews();
};

window.togglePostInvoiceAdjDrawer = (forceOpen) => {
  const el = document.getElementById('post-inv-adj-panel');
  if (!el) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : (el.style.display === 'none');
  el.style.display = open ? 'block' : 'none';
};

window.confirmPostInvoiceAdjustment = (id) => {
  const nextPlayers = Number(document.getElementById('adj-players-input')?.value || 0);
  const reason = (document.getElementById('adj-reason-input')?.value || '').trim();
  const res = store.applyPostInvoiceAdjustment(id, nextPlayers, reason);
  if (res?.ok) {
    showAdminToast(`Régularisation : ${res.creditNoteNumber} + nouvelle facture ${res.newInvoiceNumber} créées.`);
    adminCallbacks.renderAllViews();
    openBookingDetailModal(id);
  }
};

window.escalateBookingDunning = (id) => {
  const b = store.getById(id);
  if (!b) return;
  const overdueDays = Math.max(7, Math.round((Date.now() - new Date(`${b.date}T12:00:00`).getTime()) / 86400000));
  const res = store.advanceDunningStage(id, { daysOverdue: overdueDays });
  if (res?.step) {
    showAdminToast(`Relance ${res.step.label} enregistrée.`);
    adminCallbacks.renderAllViews();
    openBookingDetailModal(id);
  } else {
    showAdminToast('Tous les paliers de relance (5/5) ont déjà été enregistrés.', 'error');
  }
};

window.printBookingSheet = (id) => {
  const b = store.getById(id);
  if (!b) return;

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    const legal = getLegalConfig();
    downloadPdfDocument(`Fiche-Table-${b.id}.pdf`, {
      title: `FICHE DE TABLE #${b.id}`,
      subtitle: `${legal.displayName} · Commande N° ${String(b.orderNumber || 42).padStart(3, '0')} · Table ${b.tableNumber || '-'}`,
      lines: [
        `Organisateur : ${b.customerName} (${b.phone || '-'})`,
        `Date & Créneau : ${b.date} (${b.timeSlot})`,
        `Formule : ${b.packageName} · ${b.players} joueur(s)`,
        `Enfant fêté : ${b.childName || 'N/A'} ${b.childAge ? `(${b.childAge} ans)` : ''}`,
        `Reste à régler : ${formatMoney(b.balanceDue)} (Total : ${formatMoney(b.totalAmount)})`,
        `Remarques / Allergies : ${b.specialNotes || 'Aucune'}`
      ],
      footer: `${legal.legalName} · ${legal.venueAccessAddress}`
    });
    showAdminToast('Fiche PDF téléchargée directement (pop-up bloqué).');
    return;
  }
  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Laser Magic - Fiche de Table #${escapeHtml(b.id)}</title>
      <style>
        body { font-family: 'Helvetica Neue', Arial, sans-serif; padding: 24px; color: #0F172A; }
        .head { border-bottom: 2px solid #23457C; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; }
        h1 { margin: 0; font-size: 24px; text-transform: uppercase; color: #23457C; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
        .box { border: 1px solid #CBD5E1; padding: 12px; border-radius: 8px; }
        .table-roster { width: 100%; border-collapse: collapse; margin-top: 14px; }
        .table-roster th, .table-roster td { border: 1px solid #CBD5E1; padding: 8px; text-align: left; }
        .table-roster th { background: #F1F5F9; }
        .badge { display: inline-block; padding: 3px 8px; background: #23457C; color: #fff; font-weight: bold; border-radius: 4px; }
      </style>
    </head>
    <body>
      <div class="head">
        <div>
          <h1>LASER MAGIC · VILVOORDE</h1>
          <p>Fiche de Table &amp; Briefing Accueil</p>
        </div>
        <div style="text-align: right;">
          <div style="background:#EBF0F8; color:#23457C; font-size:15px; font-weight:800; padding:6px 14px; border-radius:9999px; display:inline-block; margin-bottom:4px; border:1px solid #C5D4EB;">COMMANDE N° ${String(b.orderNumber || 42).padStart(3, '0')}</div>
          <div class="badge" style="display:block; margin-top:4px;">DOSSIER #${escapeHtml(b.id)}</div>
          <p style="margin:4px 0 0 0;"><strong>Table N° ${b.tableNumber || '-'}</strong></p>
        </div>
      </div>

      <div class="grid">
        <div class="box">
          <strong>Organisateur :</strong> ${escapeHtml(b.customerName)}<br>
          <strong>Téléphone :</strong> ${escapeHtml(b.phone)}<br>
          <strong>Date &amp; Heure :</strong> ${escapeHtml(b.date)} (${escapeHtml(b.timeSlot)})<br>
          <strong>Arène :</strong> ${escapeHtml((b.arena || 'jungle').toUpperCase())}
        </div>
        <div class="box">
          <strong>Formule :</strong> ${escapeHtml(b.packageName)}<br>
          <strong>Participants :</strong> ${b.players}${b.billablePlayers && b.billablePlayers > b.players ? ` (${b.billablePlayers} facturés)` : ''}<br>
          <strong>Enfant fêté :</strong> ${escapeHtml(b.childName || 'N/A')} ${b.childAge ? `(${b.childAge} ans)` : ''}<br>
          <strong>Reste à régler :</strong> ${formatMoney(b.balanceDue)} (Total: ${formatMoney(b.totalAmount)})
        </div>
      </div>

      <div class="box" style="margin-bottom: 16px;">
        <strong>Instructions Restauration :</strong>
        <p>• Collation : ${(b.packageId === 'sweet') ? 'Mini Donuts' : (['fun', 'fun_party_laser', 'school_fritday'].includes(b.packageId) ? 'Frites &amp; Fricadelle' : (['pizza_laser', 'tb_pizza', 'pizza_party'].includes(b.packageId) ? 'Pizza Party' : (b.packageId === 'kermis_laser' ? 'Buffet Kermis' : (['vip', 'tb_vip'].includes(b.packageId) ? 'VIP Tenders + Frites + Glace' : 'Jeu seul / Standard'))))}</p>
        <p>• Gâteau au chocolat : ${b.addons && b.addons.some(a => a.id === 'cake') ? 'OUI (Commandé)' : 'NON'}</p>
        <p>• Remarques / Allergies : ${escapeHtml(b.specialNotes || 'Aucune')}</p>
      </div>

      <h3>Feuille des Équipes &amp; Choix des Softs</h3>
      <table class="table-roster">
        <thead>
          <tr>
            <th style="width: 5%;">N°</th>
            <th style="width: 45%;">Équipe ROUGE (Prénom)</th>
            <th style="width: 45%;">Équipe BLEUE (Prénom)</th>
            <th style="width: 25%;">Choix Boisson Soft</th>
          </tr>
        </thead>
        <tbody>
          ${Array.from({ length: Math.ceil((b.players || 2) / 2) }).map((_, i) => `
            <tr>
              <td>${i + 1}</td>
              <td>${escapeHtml((b.teams && b.teams.red && b.teams.red[i]) || '')}</td>
              <td>${escapeHtml((b.teams && b.teams.blue && b.teams.blue[i]) || '')}</td>
              <td></td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <script>
        window.print();
      </script>
    </body>
    </html>
  `);
  printWindow.document.close();
};

