// 2. Bookings Master Table, Bulk Actions & Multi-Sheet XLSX Export Module
import { t, getLang, getPackageTitle, getFlagSvg, formatMoney, escapeHtml } from './i18n.js';
import { store, getLocalTodayDateStr } from './store.js';
import { icon } from './icons.js';
import { adminState, adminCallbacks, showAdminToast, formatBirthDate } from './adminState.js';
import { downloadMultiSheetXlsx } from './officeExport.js';

export function getFilteredBookings() {
  const allBookings = store.getAll();
  let bookings = [...allBookings];

  // Apply status or period filter
  if (adminState.currentFilter === 'date') {
    const targetDate = adminState.selectedDate || getLocalTodayDateStr();
    bookings = bookings.filter(b => b.date === targetDate);
  } else if (adminState.currentFilter === 'today') {
    const today = getLocalTodayDateStr();
    bookings = bookings.filter(b => b.date === today);
  } else if (adminState.currentFilter === 'weekend') {
    bookings = bookings.filter(b => {
      if (!b.date) return false;
      const d = new Date(b.date + 'T12:00:00');
      return d.getDay() === 0 || d.getDay() === 6;
    });
  } else if (adminState.currentFilter !== 'all') {
    bookings = bookings.filter(b => b.status === adminState.currentFilter);
  }

  // Apply search query (including daily order number, child name, customer info)
  if (adminState.searchQuery.trim()) {
    const q = adminState.searchQuery.toLowerCase();
    bookings = bookings.filter(b => 
      b.id.toLowerCase().includes(q) ||
      (b.orderCode && b.orderCode.toLowerCase().includes(q)) ||
      (b.orderNumber && String(b.orderNumber).includes(q)) ||
      b.customerName.toLowerCase().includes(q) ||
      b.email.toLowerCase().includes(q) ||
      b.phone.toLowerCase().includes(q) ||
      (b.childName && b.childName.toLowerCase().includes(q))
    );
  }
  return bookings;
}

export function renderBookingsTable() {
  const tbody = document.getElementById('bookings-table-body');
  if (!tbody) return;

  setupTableFilters();

  const dateChip = document.getElementById('bookings-chip-date');
  if (dateChip) {
    if (adminState.currentFilter === 'date') {
      dateChip.style.display = 'inline-flex';
      dateChip.textContent = adminState.selectedDate || getLocalTodayDateStr();
      document.querySelectorAll('.filter-chips .chip-btn').forEach(b => b.classList.toggle('active', b === dateChip));
    } else {
      dateChip.style.display = 'none';
    }
  }

  const allBookings = store.getAll();
  
  // Clean up selected IDs that might no longer exist in the store
  const existingIds = new Set(allBookings.map(b => b.id));
  for (const id of adminState.selectedBookingIds) {
    if (!existingIds.has(id)) {
      adminState.selectedBookingIds.delete(id);
    }
  }

  const bookings = getFilteredBookings();

  // Update search badge and summary footer
  const searchCountEl = document.getElementById('bookings-search-count');
  if (searchCountEl) {
    if (adminState.searchQuery.trim()) {
      searchCountEl.style.display = 'inline-block';
      searchCountEl.textContent = `${bookings.length} / ${allBookings.length}`;
    } else {
      searchCountEl.style.display = 'none';
    }
  }

  const countLabelEl = document.getElementById('bookings-count-label');
  const totalRevEl = document.getElementById('bookings-total-revenue-sum');
  if (countLabelEl) {
    countLabelEl.textContent = String(bookings.length);
  }
  if (totalRevEl) {
    const totalRev = bookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);
    totalRevEl.textContent = formatMoney(totalRev);
  }

  // Pagination calculation
  const totalCount = bookings.length;
  let pagedBookings = bookings;
  let startIndex = 0;
  let endIndex = totalCount;
  let totalPages = 1;

  if (adminState.bookingsPageSize !== 'all') {
    const pageSize = parseInt(adminState.bookingsPageSize, 10) || 25;
    totalPages = Math.ceil(totalCount / pageSize) || 1;
    if (adminState.bookingsCurrentPage > totalPages) adminState.bookingsCurrentPage = totalPages;
    if (adminState.bookingsCurrentPage < 1) adminState.bookingsCurrentPage = 1;
    startIndex = (adminState.bookingsCurrentPage - 1) * pageSize;
    endIndex = Math.min(startIndex + pageSize, totalCount);
    pagedBookings = bookings.slice(startIndex, endIndex);
  }

  // Update range label
  const rangeEl = document.getElementById('bookings-pagination-range');
  if (rangeEl) {
    const template = t('showingRange');
    if (totalCount === 0) {
      rangeEl.textContent = template.replace('{start}', '0').replace('{end}', '0').replace('{total}', '0');
    } else if (adminState.bookingsPageSize === 'all') {
      rangeEl.textContent = template.replace('{start}', '1').replace('{end}', totalCount).replace('{total}', totalCount);
    } else {
      rangeEl.textContent = template.replace('{start}', startIndex + 1).replace('{end}', endIndex).replace('{total}', totalCount);
    }
  }

  // Update pagination navigation buttons
  const navEl = document.getElementById('bookings-pagination-nav');
  if (navEl) {
    if (adminState.bookingsPageSize === 'all' || totalPages <= 1) {
      navEl.innerHTML = '';
    } else {
      let navHtml = '';
      
      // Prev button
      navHtml += `
        <button type="button" class="pagination-page-btn" ${adminState.bookingsCurrentPage === 1 ? 'disabled' : ''} onclick="window.changeBookingsPage(${adminState.bookingsCurrentPage - 1})" title="${t('pagePrev')}">
          ${icon('chevronLeft', '', 14)}
        </button>
      `;

      // Page numbers: window around current page
      const startP = Math.max(1, adminState.bookingsCurrentPage - 2);
      const endP = Math.min(totalPages, adminState.bookingsCurrentPage + 2);
      
      if (startP > 1) {
        navHtml += `<button type="button" class="pagination-page-btn" onclick="window.changeBookingsPage(1)">1</button>`;
        if (startP > 2) {
          navHtml += `<span style="color:var(--text-muted); font-size:0.8rem; padding:0 2px;">...</span>`;
        }
      }

      for (let p = startP; p <= endP; p++) {
        navHtml += `
          <button type="button" class="pagination-page-btn ${p === adminState.bookingsCurrentPage ? 'active' : ''}" onclick="window.changeBookingsPage(${p})">
            ${p}
          </button>
        `;
      }

      if (endP < totalPages) {
        if (endP < totalPages - 1) {
          navHtml += `<span style="color:var(--text-muted); font-size:0.8rem; padding:0 2px;">...</span>`;
        }
        navHtml += `<button type="button" class="pagination-page-btn" onclick="window.changeBookingsPage(${totalPages})">${totalPages}</button>`;
      }

      // Next button
      navHtml += `
        <button type="button" class="pagination-page-btn" ${adminState.bookingsCurrentPage === totalPages ? 'disabled' : ''} onclick="window.changeBookingsPage(${adminState.bookingsCurrentPage + 1})" title="${t('pageNext')}">
          ${icon('chevronRight', '', 14)}
        </button>
      `;

      navEl.innerHTML = navHtml;
    }
  }

  // Sync Select All checkbox & Bulk Actions Bar
  const bulkBar = document.getElementById('bookings-bulk-bar');
  const bulkCountEl = document.getElementById('bulk-selected-count');
  if (bulkBar && bulkCountEl) {
    if (adminState.selectedBookingIds.size > 0) {
      bulkBar.style.display = 'flex';
      bulkCountEl.textContent = `${adminState.selectedBookingIds.size} ${adminState.selectedBookingIds.size > 1 ? t('selectedCountPlural') : t('selectedCountSingular')}`;
    } else {
      bulkBar.style.display = 'none';
    }
  }

  const selectAllCb = document.getElementById('bookings-select-all');
  if (selectAllCb) {
    const pageIds = pagedBookings.map(b => b.id);
    const selectedOnPage = pageIds.filter(id => adminState.selectedBookingIds.has(id));
    if (pageIds.length > 0 && selectedOnPage.length === pageIds.length) {
      selectAllCb.checked = true;
      selectAllCb.indeterminate = false;
    } else if (selectedOnPage.length > 0) {
      selectAllCb.checked = false;
      selectAllCb.indeterminate = true;
    } else {
      selectAllCb.checked = false;
      selectAllCb.indeterminate = false;
    }
  }

  // Empty state
  if (bookings.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center; padding:40px; color:var(--text-muted);">
          ${t('emptyBookings')}
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = pagedBookings.map((b, index) => {
    const isClientConfirmed = !!b.clientConfirmedAt;
    const orderNum = String(b.orderNumber || 42).padStart(3, '0');
    const isSelected = adminState.selectedBookingIds.has(b.id);
    const lang = getLang() || 'fr';
    const localizedPkg = (b.packageId && getPackageTitle(b.packageId, lang)) || b.packageName;
    const statusDotMap = {
      confirmed: '#10B981',
      pending: '#F59E0B',
      option: '#F59E0B',
      option_expired: '#94A3B8',
      in_progress: '#2563EB',
      completed: '#64748B',
      cancelled: '#EF4444'
    };
    const dotColor = statusDotMap[b.status] || '#F59E0B';
    const statusLabel = b.status === 'option'
      ? (lang === 'nl' ? 'Optie (7d)' : (lang === 'en' ? 'Option (7d)' : 'Option (7j)'))
      : (b.status === 'option_expired'
        ? (lang === 'nl' ? 'Optie verlopen' : (lang === 'en' ? 'Expired option' : 'Option expirée'))
        : t({ pending: 'statusPending', confirmed: 'statusConfirmed', in_progress: 'statusInProgress', completed: 'statusCompleted', cancelled: 'statusCancelled' }[b.status] || 'statusPending'));
    const detailsText = lang === 'nl' ? 'Details' : (lang === 'en' ? 'Details' : 'Détails');

    return `
      <tr class="booking-table-row ${isSelected ? 'row-selected' : ''}" onclick="window.viewBooking('${b.id}')" title="${t('rowClickDetails').replace('{id}', b.id)}">
        <td style="text-align: center; padding: 6px 4px;" onclick="event.stopPropagation();">
          <input type="checkbox" class="booking-row-cb" data-id="${b.id}" ${isSelected ? 'checked' : ''} onchange="window.toggleSelectBooking('${b.id}', this.checked)" style="cursor: pointer; width: 14px; height: 14px; accent-color: #007AFF;">
        </td>
        <td style="white-space: nowrap;">
          <div style="display:flex; flex-direction:column; gap:1px; align-items:flex-start;">
            <span style="font-weight: 600; font-size: 12.5px; color: var(--text-white); font-variant-numeric: tabular-nums;" title="${t('dailyOrderNumber')}">#${orderNum}</span>
            <span style="font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums;">
              ${b.id}
            </span>
          </div>
        </td>
        <td style="white-space: nowrap;">
          <div style="font-weight: 600; color: var(--text-white); font-size: 12.5px; font-variant-numeric: tabular-nums;">
            ${b.date}
          </div>
          <div style="font-size: 11.5px; color: var(--text-secondary); margin-top: 1px; font-variant-numeric: tabular-nums;">
            ${b.timeSlot} <span style="color:var(--text-muted);">(${b.players}p)</span>
          </div>
        </td>
        <td>
          <div style="display:flex; flex-direction:column; gap:1px;">
            <div style="display:flex; align-items:center; gap:5px; white-space:nowrap;">
              <strong style="color:var(--text-white); font-size:13px; font-weight:600;">${escapeHtml(localizedPkg)}</strong>
              ${b.childName ? `<span style="font-size:12px; color:var(--text-secondary); font-weight:500;">· ${escapeHtml(b.childName)}${b.childAge ? ` (${b.childAge}a)` : ''}</span>` : ''}
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); display:flex; align-items:center; gap:4px; white-space:nowrap;">
              <span>${b.arena === 'jungle' ? 'Jungle' : (b.arena === 'prison' ? 'Prison' : 'Fusion')}</span> · <span>T${b.tableNumber || 1}</span>
              ${b.invoiceNumber ? `· <span style="color:var(--lm-brand-ink); font-weight:700;">${escapeHtml(b.invoiceNumber)}</span>` : ''}
            </div>
          </div>
        </td>
        <td style="white-space: nowrap;">
          <div class="customer-cell">
            <div style="display:flex; align-items:center; gap:5px; white-space:nowrap;">
              <span class="customer-name" style="font-weight:600; color:var(--text-white); font-size:12.5px;">${escapeHtml(b.companyName || b.customerName)}</span>
              <span style="font-size:10px; font-weight:700; padding:1px 7px; border-radius:999px; background:var(--lm-track); border:1px solid var(--lm-border); color: var(--lm-ink-muted);">${escapeHtml((b.lang || 'fr').toUpperCase())}</span>
              ${isClientConfirmed ? `<span title="Présence validée en ligne par le client" style="color:#10B981; display:inline-flex; align-items:center;">${icon('checkCircle', 'text-green', 12)}</span>` : ''}
            </div>
            <div class="customer-contact" style="font-size:11px; color:var(--text-secondary); margin-top:1px; white-space:nowrap; font-variant-numeric:tabular-nums;" title="${escapeHtml(b.email)}">
              ${escapeHtml(b.phone)}
            </div>
          </div>
        </td>
        <td style="white-space: nowrap;">
          <span class="status-pill status-${b.status}" style="display:inline-flex; align-items:center; gap:5px; text-transform:none !important;">
            <span style="width:6px; height:6px; border-radius:50%; background:${dotColor}; flex-shrink:0;"></span>
            <span>${statusLabel}</span>
          </span>
        </td>
        <td style="text-align: right; white-space: nowrap;">
          <div class="total-amount-val" style="font-weight: 600; font-size: 13px; color: var(--text-white); font-variant-numeric: tabular-nums;">
            ${formatMoney(b.totalAmount || 0)}
          </div>
          <div style="font-size: 11px; margin-top: 1px; color: ${b.balanceDue > 0 ? 'var(--text-secondary)' : 'var(--lm-ok-ink)'}; font-weight: 500; font-variant-numeric: tabular-nums;">
            ${b.balanceDue > 0 ? `${t('balanceDuePrefix')} ${formatMoney(b.balanceDue)}` : t('paidInFull')}
          </div>
        </td>
        <td style="text-align: right; white-space: nowrap; width: 145px;" onclick="event.stopPropagation();">
          <div class="macos-row-actions" style="justify-content: flex-end;">
            <button type="button" class="macos-row-details-btn" onclick="window.viewBooking('${b.id}')" title="${t('tooltipViewBooking')}">
              <span>${detailsText}</span>
            </button>
            <button type="button" class="macos-row-btn" onclick="window.openWhatsApp('${b.id}')" title="${t('tooltipWhatsApp')}">
              ${icon('phone', '', 13)}
            </button>
            <button type="button" class="macos-row-btn" onclick="window.previewEmail('${b.id}')" title="${t('tooltipEmail')} (${b.email})">
              ${icon('mail', '', 13)}
            </button>
            <button type="button" class="macos-row-btn" onclick="window.openClientPortal('${b.id}')" title="Portail client (#${b.id})">
              ${icon('externalLink', '', 13)}
            </button>
            <button type="button" class="macos-row-btn" onclick="window.printBookingSheet('${b.id}')" title="${t('printTableSheet') || 'Imprimer'}">
              ${icon('printer', '', 13)}
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

export function setupTableFilters() {
  const searchInput = document.getElementById('bookings-search-input');
  if (searchInput && !searchInput._bound) {
    searchInput._bound = true;
    searchInput.oninput = (e) => {
      adminState.searchQuery = e.target.value;
      adminState.bookingsCurrentPage = 1;
      renderBookingsTable();
      adminCallbacks.renderKPIs();
    };
  }

  document.querySelectorAll('.filter-chips .chip-btn').forEach(btn => {
    if (!btn._bound) {
      btn._bound = true;
      btn.onclick = (e) => {
        adminState.currentFilter = e.currentTarget.dataset.filter;
        document.querySelectorAll('.filter-chips .chip-btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        adminState.bookingsCurrentPage = 1;
        renderBookingsTable();
        adminCallbacks.renderKPIs();
      };
    }
  });
}

// Window Bulk Actions & Pagination Handlers
window.toggleSelectBooking = (id, isSelected) => {
  if (isSelected) {
    adminState.selectedBookingIds.add(id);
  } else {
    adminState.selectedBookingIds.delete(id);
  }
  renderBookingsTable();
};

window.toggleSelectAllBookings = (isSelected) => {
  const filtered = getFilteredBookings();
  if (isSelected) {
    filtered.forEach(b => adminState.selectedBookingIds.add(b.id));
  } else {
    filtered.forEach(b => adminState.selectedBookingIds.delete(b.id));
  }
  renderBookingsTable();
};

window.clearBookingSelection = () => {
  adminState.selectedBookingIds.clear();
  renderBookingsTable();
};

window.changeBookingsPage = (page) => {
  adminState.bookingsCurrentPage = page;
  renderBookingsTable();
};

window.changeBookingsPageSize = (size) => {
  adminState.bookingsPageSize = size === 'all' ? 'all' : parseInt(size, 10);
  adminState.bookingsCurrentPage = 1;
  renderBookingsTable();
};

window.bulkUpdateStatus = (status) => {
  const count = adminState.selectedBookingIds.size;
  if (count === 0) return;
  const ids = Array.from(adminState.selectedBookingIds);
  ids.forEach(id => {
    store.updateBooking(id, { status });
  });
  showAdminToast(`${count} réservation(s) passée(s) au statut "${status}".`);
  renderBookingsTable();
};

window.bulkDeleteBookings = () => {
  const count = adminState.selectedBookingIds.size;
  if (count === 0) return;
  const confirmed = window.confirm(`Êtes-vous sûr de vouloir supprimer / annuler ${count} réservation(s) sélectionnée(s) ?\n\nLimite légale belge : les dossiers facturés créent une Note de crédit (NC) et tout acompte/paiement encaissé est archivé (Art. 60 CTVA 7-10 ans).`);
  if (!confirmed) return;

  const ids = Array.from(adminState.selectedBookingIds);
  let deletedCount = 0;
  let creditNoteCount = 0;
  let archivedCount = 0;
  ids.forEach(id => {
    const res = store.cancelBookingSilently(id, { permanentDelete: true });
    if (res?.action === 'credit_note_created') creditNoteCount++;
    else if (res?.action === 'archived_fiscal_protection') archivedCount++;
    else if (res?.success) deletedCount++;
  });
  adminState.selectedBookingIds.clear();
  if (creditNoteCount > 0 || archivedCount > 0) {
    showAdminToast(`${deletedCount} supprimée(s) · ${creditNoteCount} Note(s) de Crédit · ${archivedCount} archivée(s) (protection fiscale).`);
  } else {
    showAdminToast(`${deletedCount} réservation(s) supprimée(s) avec succès.`);
  }
  renderBookingsTable();
  adminCallbacks.renderKPIs();
};

window.exportToExcel = (onlySelected = false) => {
  let list = [];
  if (onlySelected) {
    if (adminState.selectedBookingIds.size === 0) {
      showAdminToast('Aucune réservation sélectionnée à exporter.', 'error');
      return;
    }
    list = store.getAll().filter(b => adminState.selectedBookingIds.has(b.id));
  } else {
    list = getFilteredBookings();
  }
  if (list.length === 0) {
    showAdminToast('Aucune réservation à exporter.', 'error');
    return;
  }

  const headers = [
    'Nr Crt', 'N° Commande', 'Référence Dossier', 'Date de Réservation', 'Créneau Horaire',
    'Statut', 'Validation Client', 'Formule', 'Arène', 'Table', 'Prénom Enfant', 'Âge',
    'Minimisation RGPD', 'Nom Client', 'Téléphone', 'Email', 'Langue', 'Nombre Joueurs',
    'Acompte Payé (€)', 'Solde Dû (€)', 'Total TTC (€)', 'Gâteau', 'Boissons',
    'Opt-In Marketing RGPD', 'Date de Création'
  ];
  const rows = list.map((b, idx) => [
    idx + 1,
    `N° ${String(b.orderNumber || 0).padStart(3, '0')}`,
    b.id,
    b.date || '',
    b.timeSlot || '',
    b.status || '',
    b.clientConfirmedAt ? 'Confirmé' : 'En attente',
    b.packageName || '',
    b.arena || '',
    b.tableNumber || '',
    b.childName || '',
    b.childAge ? `${b.childAge} ans` : '',
    '(Minimisation RGPD)',
    b.customerName || '',
    b.phone || '',
    b.email || '',
    (b.lang || 'fr').toUpperCase(),
    Number(b.players || 0),
    Number(b.depositPaid || 0),
    Number(b.balanceDue || 0),
    Number(b.totalAmount || 0),
    b.hasCake ? 'Oui' : 'Non',
    b.drinksIncluded ? 'Oui' : 'Non',
    b.marketingOptIn ? 'Opt-In' : 'Non',
    b.createdAt ? new Date(b.createdAt).toLocaleString('fr-BE') : ''
  ]);

  const totalTtc = list.reduce((s, b) => s + Number(b.totalAmount || 0), 0);
  const totalDeposit = list.reduce((s, b) => s + Number(b.depositPaid || 0), 0);
  const totalBalance = list.reduce((s, b) => s + Number(b.balanceDue || 0), 0);
  const timestamp = getLocalTodayDateStr();

  downloadMultiSheetXlsx(`laser_magic_reservations_${timestamp}.xlsx`, [
    { name: 'Réservations', headers, rows },
    {
      name: 'Synthèse Soldes',
      headers: ['Indicateur', 'Valeur'],
      rows: [
        ['Nombre de dossiers exportés', list.length],
        ['Total CA TTC (€)', Math.round(totalTtc * 100) / 100],
        ['Acomptes encaissés (€)', Math.round(totalDeposit * 100) / 100],
        ['Soldes restants (€)', Math.round(totalBalance * 100) / 100]
      ]
    }
  ]);

  showAdminToast(`Export Excel (.xlsx) réussi : ${list.length} réservation(s) exportée(s).`);
};

