// 3. Kitchen & Group Preparation Module
import { t, getLang, getPackageTitle, formatMoney, escapeHtml } from './i18n.js';
import { store, getLocalTodayDateStr } from './store.js';
import { icon } from './icons.js';
import { adminState, adminCallbacks, showAdminToast } from './adminState.js';
import { bindAppleDateInput } from './appleDatePicker.js';

// Section 7 PDF: Simple "Soldé" checkbox for POSGARD cash register
window.handleKitchenPosgardToggle = (bookingId, isPaid) => {
  const b = store.getById(bookingId);
  if (!b) return;
  if (isPaid) {
    store.recordBalancePayment(bookingId, Number(b.balanceDue || 0), 'caisse_posgard');
    store.updateBooking(bookingId, { posgardPaid: true });
    showAdminToast(`#${bookingId} marqué Soldé (POSGARD).`);
  } else {
    store.updateBooking(bookingId, {
      posgardPaid: false,
      paymentStatus: (b.depositPaid || 0) > 0 ? 'deposit_paid' : 'unpaid',
      balanceDue: Math.max(0, Number(b.totalAmount || 0) - Number(b.depositPaid || 0))
    });
    showAdminToast(`#${bookingId} marqué non soldé.`);
  }
  renderKitchenView();
  adminCallbacks.renderKPIs();
};

window.printKitchenPrepSheet = () => {
  const dateStr = adminState.selectedDate || getLocalTodayDateStr();
  const list = store.getBookingsByDate(dateStr).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired');
  const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  if (!win) {
    showAdminToast('Autorisez les fenêtres contextuelles pour imprimer la fiche cuisine.', 'error');
    return;
  }
  const rowsHtml = list.map(b => `
    <tr>
      <td><strong>${escapeHtml(b.timeSlot || b.startTime || '')}</strong><br><small>${escapeHtml((b.arena || 'jungle').toUpperCase())}</small></td>
      <td>Table ${b.tableNumber || 1}</td>
      <td><strong>${escapeHtml(b.companyName || b.childName || b.customerName)}</strong><br><small>${b.players || 0} joueurs${b.playingParents ? ` + ${b.playingParents} parents` : ''}</small></td>
      <td>${escapeHtml(b.packageName || b.packageId || '')}</td>
      <td>${escapeHtml(b.specialNotes || '—')}${b.budgetLimitedNoExtras ? ' · <strong>BUDGET LIMITÉ</strong>' : ''}</td>
      <td>${(b.posgardPaid || b.balanceDue === 0) ? 'Soldé POSGARD' : `Solde : ${formatMoney(b.balanceDue || 0)}`}</td>
    </tr>
  `).join('');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Fiche Accueil & Cuisine · ${escapeHtml(dateStr)}</title><style>body{font-family:sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;font-size:12px;margin-top:12px}th,td{border:1px solid #CBD5E1;padding:8px;text-align:left}th{background:#F1F5F9}</style></head><body><h2>Laser Magic · Fiche Accueil &amp; Cuisine du ${escapeHtml(dateStr)}</h2><table><thead><tr><th>Heure &amp; Arène</th><th>Table</th><th>Groupe &amp; Effectif</th><th>Formule</th><th>Régimes / Allergies / Remarques</th><th>Caisse POSGARD</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="6">Aucun groupe ce jour.</td></tr>'}</tbody></table><script>window.print();</script></body></html>`);
  win.document.close();
};

// 3. KITCHEN & GROUP PREP VIEW
export function renderKitchenView() {
  const datePicker = document.getElementById('kitchen-date-picker');
  if (datePicker) {
    datePicker.value = adminState.selectedDate;
    bindAppleDateInput(datePicker, {
      anchorEl: document.getElementById('kitchen-date-wrap') || datePicker,
      getToday: getLocalTodayDateStr,
      getDayCount: (iso) => store.getBookingsByDate(iso).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired').length
    });
    datePicker.onchange = (e) => {
      adminState.selectedDate = e.target.value;
      renderKitchenView();
      adminCallbacks.renderKPIs();
    };
  }

  const dateBookings = store.getBookingsByDate(adminState.selectedDate).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired');

  // Calculate aggregated food requirements across all B2C, School & Team Building packages
  let donutsCount = 0;
  let friesCount = 0;
  let vipMealsCount = 0;
  let cakesCount = 0;
  let arcadeTokensCount = 0;
  let champagneCount = 0;

  dateBookings.forEach(b => {
    const p = b.players || 0;
    if (b.packageId === 'sweet') {
      donutsCount += p * 3; // 3 mini donuts per kid
      arcadeTokensCount += p;
    } else if (b.packageId === 'fun' || b.packageId === 'fun_party_laser' || b.packageId === 'school_fritday') {
      friesCount += p;
      arcadeTokensCount += p;
    } else if (b.packageId === 'vip' || b.packageId === 'tb_vip') {
      vipMealsCount += p;
      champagneCount += Math.ceil(p / 4); // 1 bottle per 4 players
      arcadeTokensCount += p;
    } else if (b.packageId === 'pizza_laser' || b.packageId === 'tb_pizza' || b.packageId === 'pizza_party' || b.packageId === 'kermis_laser') {
      vipMealsCount += p;
    }

    if (b.addons) {
      b.addons.forEach(a => {
        if (a.id === 'cake') cakesCount += Math.ceil(p / 10);
        if (a.id === 'arcade') arcadeTokensCount += (a.qty || 0);
      });
    }
  });

  const dEl = document.getElementById('count-donuts');
  const fEl = document.getElementById('count-fries');
  const vEl = document.getElementById('count-vip');
  const cEl = document.getElementById('count-cakes');
  const aEl = document.getElementById('count-arcade');
  const chEl = document.getElementById('count-champagne');

  if (dEl) dEl.textContent = donutsCount;
  if (fEl) fEl.textContent = friesCount;
  if (vEl) vEl.textContent = vipMealsCount;
  if (cEl) cEl.textContent = cakesCount;
  if (aEl) aEl.textContent = arcadeTokensCount;
  if (chEl) chEl.textContent = champagneCount;

  // Render Kitchen Group Cards
  const listEl = document.getElementById('kitchen-groups-list');
  if (!listEl) return;

  if (dateBookings.length === 0) {
    listEl.innerHTML = `<div style="color:var(--text-muted); text-align:center; padding:30px;">${t('noGroupsToday')}</div>`;
    return;
  }

  listEl.innerHTML = dateBookings.map(b => {
    const lang = getLang();
    const localizedPkg = (b.packageId && getPackageTitle(b.packageId, lang)) || b.packageName;
    let snackText = 'Mini Donuts';
    if (b.packageId === 'fun' || b.packageId === 'fun_party_laser' || b.packageId === 'school_fritday') {
      snackText = lang === 'nl' ? 'Friet & Frikandel' : (lang === 'en' ? 'Fries & Fricadelle' : 'Frites & Fricadelle');
    } else if (b.packageId === 'vip' || b.packageId === 'tb_vip') {
      snackText = lang === 'nl' ? 'Kip Tenders & Friet' : (lang === 'en' ? 'Chicken Tenders & Fries' : 'Tenders & Frites');
    } else if (b.packageId === 'pizza_laser' || b.packageId === 'tb_pizza' || b.packageId === 'pizza_party') {
      snackText = 'Pizza Party';
    } else if (b.packageId === 'kermis_laser') {
      snackText = 'Buffet Kermis';
    } else if (String(b.packageId || '').startsWith('standard')) {
      snackText = lang === 'nl' ? 'Enkel spel' : (lang === 'en' ? 'Game only' : 'Jeu seul (sans repas)');
    }
    const hasCake = b.addons && b.addons.some(a => a.id === 'cake');
    const cakeHtml = hasCake 
      ? `<span style="color:var(--laser-pink); display:inline-flex; align-items:center; gap:4px; font-weight:700;">${icon('cake', '', 12)} ${t('chocolateCake')}</span>` 
      : `<span style="color:var(--text-muted);">${t('notIncluded')}</span>`;

    return `
      <div class="glass-panel kitchen-card" onclick="window.viewBooking('${escapeHtml(b.id)}')" title="${t('tooltipViewBooking')}">
        <!-- Header: Order & Child + Status & Action Buttons -->
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
          <div style="min-width:0; flex:1;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span class="badge-order" style="font-size:0.75rem; padding:2px 8px; cursor:pointer;" title="${t('tooltipViewBooking')}">N° ${String(b.orderNumber || 42).padStart(3, '0')}</span>
              <strong style="color:var(--text-white); font-size:0.98rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(b.childName ? `${t('birthdayOf')} ${b.childName} (${b.childAge} ${t('yearsOld')})` : b.customerName)}">
                ${escapeHtml(b.childName ? `${t('birthdayOf')} ${b.childName} (${b.childAge} ${t('yearsOld')})` : b.customerName)}
              </strong>
            </div>
            <div style="font-size:0.8rem; color:var(--laser-cyan); display:flex; align-items:center; gap:6px; margin-top:3px; flex-wrap:wrap;">
              <span>Table ${b.tableNumber}</span>
              <span>·</span>
              <span style="display:inline-flex; align-items:center; gap:4px;">${icon('clock', '', 12)} ${escapeHtml(b.timeSlot)}</span>
              <span>·</span>
              <span style="display:inline-flex; align-items:center; gap:4px;">${icon('users', '', 12)} ${b.players} ${t('kidsCount')}</span>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
            <span class="status-pill status-${escapeHtml(b.status)}" style="font-size:11px; padding:2px 8px;">${t('status' + b.status.charAt(0).toUpperCase() + b.status.slice(1))}</span>
            
            <button type="button" class="macos-row-details-btn" onclick="event.stopPropagation(); window.viewBooking('${escapeHtml(b.id)}')" title="${t('viewOrder')}">
              <span>${getLang() === 'nl' ? 'Details' : (getLang() === 'en' ? 'Details' : 'Détails')}</span>
            </button>

            <button type="button" class="macos-row-btn" onclick="event.stopPropagation(); window.printBookingSheet('${escapeHtml(b.id)}')" title="${t('printTableSheet')}">
              ${icon('printer', '', 13)}
            </button>
          </div>
        </div>

        <!-- 2x2 Compact Info Grid -->
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:4px 10px; background:var(--bg-surface); padding:8px 10px; border-radius:8px; font-size:0.78rem;">
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span style="color:var(--text-muted);">${t('menuLabel')}:</span> <strong style="color:var(--text-white);">${escapeHtml(localizedPkg)}</strong></div>
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span style="color:var(--text-muted);">${t('snackLabel')}:</span> <strong style="color:var(--text-white);">${snackText}</strong></div>
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span style="color:var(--text-muted);">${t('cakeLabel')}:</span> ${cakeHtml}</div>
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span style="color:var(--text-muted);">${t('arcadeTokensLabel')}:</span> <strong style="color:var(--laser-amber);">${b.players}&nbsp;${t('tokensUnit')}</strong></div>
        </div>

        ${(b.guestDietarySummary && (b.guestDietarySummary.halalCount || b.guestDietarySummary.vegetarianCount || b.guestDietarySummary.veganCount || (b.guestDietarySummary.allergies || []).length)) ? `
          <div style="padding:4px 8px; margin-bottom:4px; background:var(--lm-warn-bg); border-left:3px solid var(--lm-warn-border); border-radius:4px; font-size:0.74rem; color:var(--lm-warn-ink); font-weight:600;">
            RSVP Invités (${b.guestDietarySummary.goingCount} présents) : ${b.guestDietarySummary.halalCount ? `${b.guestDietarySummary.halalCount} Halal` : ''} ${b.guestDietarySummary.vegetarianCount ? `· ${b.guestDietarySummary.vegetarianCount} Végé` : ''} ${b.guestDietarySummary.veganCount ? `· ${b.guestDietarySummary.veganCount} Vegan` : ''} ${(b.guestDietarySummary.allergies || []).length ? `· Allergies : ${escapeHtml(b.guestDietarySummary.allergies.join(', '))}` : ''}
          </div>
        ` : ''}

        <!-- Compact Slim Allergies / Notes line -->
        ${b.specialNotes ? `
          <div style="padding:4px 8px; background:rgba(239, 68, 68, 0.08); border-left:3px solid var(--laser-red); border-radius:4px; font-size:0.74rem; display:flex; align-items:center; gap:6px; min-height:22px; overflow:hidden;">
            <span style="flex-shrink:0; display:flex; align-items:center;">${icon('alertCircle', 'text-red', 13)}</span>
            <strong style="color:var(--laser-red); flex-shrink:0;">${t('allergiesNotesLabel')}:</strong>
            <span style="color:var(--text-primary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${b.specialNotes}">${b.specialNotes}</span>
          </div>
        ` : ''}

        <!-- Simple "Soldé POSGARD" Checkbox (Section 7 PDF) -->
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:8px; margin-top:4px; border-top:1px solid var(--border-subtle); flex-wrap:wrap;" onclick="event.stopPropagation();">
          <label style="display:inline-flex; align-items:center; gap:7px; font-size:12px; font-weight:700; cursor:pointer; color:var(--lm-ink);">
            <input type="checkbox" ${Boolean(b.posgardPaid || b.paymentStatus === 'fully_paid' || Number(b.balanceDue || 0) === 0) ? 'checked' : ''} onchange="window.handleKitchenPosgardToggle('${escapeHtml(b.id)}', this.checked)" style="width:15px; height:15px; accent-color:var(--tenant-accent);">
            <span>Soldé POSGARD</span>
          </label>
          ${Number(b.balanceDue || 0) > 0 ? `<span style="font-size:11.5px; font-weight:700; color:var(--lm-warn-ink);">Reste POSGARD : ${formatMoney(b.balanceDue)}</span>` : '<span style="font-size:11.5px; font-weight:700; color:var(--lm-ok-ink);">Soldé</span>'}
        </div>
      </div>
    `;
  }).join('');
}

// ==========================================
// 4. CRM & CLIENT DATABASE CONTROLLER
// ==========================================
