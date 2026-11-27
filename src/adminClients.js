// 4. CRM Clients, Amelia Importer & Table QR Posters Module
import { t, getLang, formatMoney, escapeHtml, sanitizeCsvCell } from './i18n.js';
import { store, getLocalTodayDateStr } from './store.js';
import { icon } from './icons.js';
import { parseAmeliaCSV, normalizeBelgianPhone, generateAmeliaSampleCSV } from './ameliaImporter.js';
import { generateQrSvg } from './qrGenerator.js';
import { adminState, adminCallbacks, showAdminToast, formatBirthDate } from './adminState.js';

let clientsFilter = 'all';
let clientsSearchQuery = '';

export function renderClientsView() {
  const clients = store.getClients();
  const sidebarCount = document.getElementById('sidebar-clients-count');
  if (sidebarCount) sidebarCount.textContent = clients.length;

  // KPI Metrics
  const totalCountEl = document.getElementById('crm-total-count');
  const corporateCountEl = document.getElementById('crm-corporate-count');
  const totalSpentEl = document.getElementById('crm-total-spent');
  const repeatCountEl = document.getElementById('crm-repeat-count');
  const avgSpentEl = document.getElementById('crm-avg-spent');

  const corporateClients = clients.filter(c => c.isCorporate);
  const repeatClients = clients.filter(c => c.bookingsCount > 1);
  const totalRevenue = clients.reduce((sum, c) => sum + (c.totalSpent || 0), 0);
  const avgSpent = clients.length > 0 ? (totalRevenue / clients.length) : 0;

  if (totalCountEl) totalCountEl.textContent = clients.length;
  if (corporateCountEl) corporateCountEl.textContent = corporateClients.length;
  if (totalSpentEl) totalSpentEl.textContent = formatMoney(totalRevenue);
  if (repeatCountEl) repeatCountEl.textContent = repeatClients.length;
  if (avgSpentEl) avgSpentEl.textContent = formatMoney(avgSpent);

  // Filter Pill Badges
  const pillAll = document.getElementById('pill-clients-all');
  const pillInd = document.getElementById('pill-clients-ind');
  const pillCorp = document.getElementById('pill-clients-corp');
  const pillVip = document.getElementById('pill-clients-vip');

  if (pillAll) pillAll.textContent = clients.length;
  if (pillInd) pillInd.textContent = clients.filter(c => !c.isCorporate).length;
  if (pillCorp) pillCorp.textContent = corporateClients.length;
  if (pillVip) pillVip.textContent = repeatClients.length;

  // Filter & Search
  let filtered = [...clients];

  if (clientsFilter === 'individual') {
    filtered = filtered.filter(c => !c.isCorporate);
  } else if (clientsFilter === 'corporate') {
    filtered = filtered.filter(c => c.isCorporate);
  } else if (clientsFilter === 'vip') {
    filtered = filtered.filter(c => c.bookingsCount > 1);
  }

  if (clientsSearchQuery.trim()) {
    const q = clientsSearchQuery.toLowerCase().trim();
    filtered = filtered.filter(c => {
      const addrStr = typeof c.billingAddress === 'object' ? (c.billingAddress?.formatted || '') : String(c.billingAddress || '');
      return (c.customerName && c.customerName.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.companyName && c.companyName.toLowerCase().includes(q)) ||
        (c.vatNumber && c.vatNumber.toLowerCase().includes(q)) ||
        (addrStr && addrStr.toLowerCase().includes(q)) ||
        (c.children && c.children.some(ch => ch.name.toLowerCase().includes(q)));
    });
  }

  const tbody = document.getElementById('clients-table-body');
  if (!tbody) return;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding:40px; color:var(--text-muted);">
          Aucun client trouvé pour cette recherche ou filtre.
        </td>
      </tr>
    `;
    return;
  }

  const lang = getLang() || 'fr';
  const detailsText = lang === 'nl' ? 'Details' : (lang === 'en' ? 'Details' : 'Détails');

  tbody.innerHTML = filtered.map(c => {
    const initials = (c.customerName || 'Client').split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'CL';
    const lastDate = c.lastSeen ? new Date(c.lastSeen).toLocaleDateString('fr-BE') : 'N/A';
    const hasChildren = c.children && c.children.length > 0;
    const rawAddr = typeof c.billingAddress === 'object'
      ? (c.billingAddress?.formatted || [c.billingAddress?.street, c.billingAddress?.postalCode, c.billingAddress?.city].filter(Boolean).join(', '))
      : String(c.billingAddress || '');
    const cleanAddr = (!rawAddr || rawAddr === '[object Object]') ? 'Avenue Louise 149, 1050 Bruxelles (Belgique)' : rawAddr;

    return `
      <tr class="booking-table-row" onclick="window.viewClientCRM('${c.id}')" style="cursor:pointer;" title="Cliquer pour ouvrir la fiche client">
        <!-- Client Name & Type -->
        <td>
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="width:32px; height:32px; border-radius:50%; background:${c.isCorporate ? 'var(--lm-brand-soft)' : 'var(--lm-rose-bg)'}; color:${c.isCorporate ? 'var(--lm-brand-ink)' : 'var(--lm-rose-ink)'}; font-weight:700; font-size:11.5px; display:flex; align-items:center; justify-content:center; border:1px solid ${c.isCorporate ? 'var(--lm-brand-border)' : 'var(--lm-rose-border)'}; flex-shrink:0;">
              ${initials}
            </div>
            <div>
              <div style="font-weight:600; color:var(--text-white); font-size:12.5px; display:flex; align-items:center; gap:5px;">
                <span>${escapeHtml(c.customerName)}</span>
                <span style="font-size:10px; font-weight:700; padding:1px 7px; border-radius:999px; background:var(--lm-track); border:1px solid var(--lm-border); color: var(--lm-ink-muted);">${escapeHtml((c.lang || 'fr').toUpperCase())}</span>
              </div>
              <div style="margin-top:2px;">
                ${c.isCorporate 
                  ? `<span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-size:10.5px; font-weight:600; padding:1px 7px; border-radius:999px;">B2B · ${escapeHtml(c.companyName || 'Entreprise')}</span>` 
                  : `<span class="badge" style="background:var(--lm-track); color: var(--lm-ink-dim); font-size:10.5px; font-weight:500; padding:1px 7px; border-radius:999px;">${t('crmIndividuals')}</span>`
                }
                ${c.bookingsCount > 1 ? `<span class="badge" style="background:var(--lm-ok-bg); color: var(--lm-ok-ink); font-size:10.5px; font-weight:700; padding:1px 6px; border-radius:999px; margin-left:4px;">VIP</span>` : ''}
                ${c.marketingOptIn ? `<span class="badge" style="background:#DCFCE7; color:#166534; font-size:10px; font-weight:700; padding:1px 6px; border-radius:999px; margin-left:4px;">Opt-In</span>` : ''}
                ${c.gdprAnonymizedAt ? `<span class="badge" style="background:#FEE2E2; color:#991B1B; font-size:10px; font-weight:700; padding:1px 6px; border-radius:999px; margin-left:4px;">RGPD Anonymisé</span>` : ''}
              </div>
            </div>
          </div>
        </td>

        <!-- Contact & Phone -->
        <td>
          <div style="font-size:12.5px; color:var(--text-primary); font-weight:600; font-variant-numeric:tabular-nums;">${escapeHtml(c.phone || t('crmNotSpecified'))}</div>
          <div style="font-size:11px; color:var(--text-secondary); margin-top:1px; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; max-width:200px;" title="${escapeHtml(c.email)}">
            ${escapeHtml(c.email || '—')}
          </div>
        </td>

        <!-- Filiation / Tax -->
        <td>
          ${c.isCorporate ? `
            <div style="font-size:11.5px; color: var(--lm-brand-ink); font-weight:700; font-variant-numeric:tabular-nums;">${escapeHtml(c.vatNumber || 'TVA enregistrée')}</div>
            <div style="font-size:11px; color:var(--text-secondary); margin-top:1px; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; max-width:220px;" title="${escapeHtml(cleanAddr)}">
              ${escapeHtml(cleanAddr)}
            </div>
          ` : `
            ${hasChildren ? `
              <div style="font-size:12px; color: var(--lm-rose-ink); font-weight:600; display:flex; align-items:center; gap:4px;">
                ${icon('cake', 'text-pink', 12)}
                <span>${escapeHtml(c.children.map(ch => `${ch.name} (${ch.age || 10} ans)`).join(', '))}</span>
              </div>
              <div style="font-size:11px; color:var(--text-secondary); margin-top:1px;">
                ${c.children[0]?.dob ? `Anniversaire: ${escapeHtml(formatBirthDate(c.children[0].dob))}` : 'Enfant enregistré'}
              </div>
            ` : `
              <span style="font-size:11.5px; color:var(--text-muted);">${t('crmNoChildren')}</span>
            `}
          `}
        </td>

        <!-- Bookings Count -->
        <td style="text-align:center;">
          <span class="status-pill" style="background:var(--lm-track); color: var(--lm-ink); font-weight:600; font-size:11px; padding:2px 9px; border-radius:999px;">
            ${c.bookingsCount} ${lang === 'nl' ? (c.bookingsCount > 1 ? 'dossiers' : 'dossier') : (lang === 'en' ? (c.bookingsCount > 1 ? 'bookings' : 'booking') : (c.bookingsCount > 1 ? 'dossiers' : 'dossier'))}
          </span>
        </td>

        <!-- Last Visit -->
        <td style="font-size:12px; color:var(--text-secondary); white-space:nowrap; font-variant-numeric:tabular-nums;">
          ${lastDate}
        </td>

        <!-- LTV -->
        <td style="text-align:right;">
          <div style="font-weight:700; font-size:13px; color:var(--text-white); font-variant-numeric:tabular-nums;">
            ${formatMoney(c.totalSpent)}
          </div>
          ${c.barTabTotal > 0 ? `
            <div style="font-size:11px; color: var(--lm-warn-ink); font-weight:600;">
              dont bar: ${formatMoney(c.barTabTotal)}
            </div>
          ` : ''}
        </td>

        <!-- Actions -->
        <td style="text-align:right; white-space:nowrap;" onclick="event.stopPropagation();">
          <div class="macos-row-actions" style="justify-content:flex-end;">
            <button type="button" class="macos-row-details-btn" onclick="window.viewClientCRM('${c.id}')" title="Fiche client">
              <span>${detailsText}</span>
            </button>
            <button type="button" class="macos-row-btn" onclick="window.openWhatsAppDirect('${c.phone}', '${c.lang || 'fr'}')" title="WhatsApp">
              ${icon('phone', '', 13)}
            </button>
            <button type="button" class="macos-row-btn" onclick="window.openEmailDirect('${c.email}', '${c.customerName}')" title="E-mail">
              ${icon('mail', '', 13)}
            </button>
            <button type="button" class="macos-row-btn" onclick="window.newBookingForClient('${c.id}')" title="Nouvelle réservation">
              ${icon('plus', '', 13)}
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

export function setupClientsToolbar() {
  const searchInput = document.getElementById('clients-search-input');
  if (searchInput) {
    searchInput.oninput = (e) => {
      clientsSearchQuery = e.target.value;
      renderClientsView();
    };
  }

  const filterBtns = document.querySelectorAll('#clients-filter-pills .pill-filter-btn');
  filterBtns.forEach(btn => {
    btn.onclick = (e) => {
      filterBtns.forEach(b => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      clientsFilter = e.currentTarget.dataset.filter || 'all';
      renderClientsView();
    };
  });

  const exportBtn = document.getElementById('btn-export-clients');
  if (exportBtn) {
    exportBtn.onclick = () => exportClientsToCsv();
  }

  const closeCrmModalBtn = document.getElementById('btn-close-crm-modal');
  const crmModal = document.getElementById('client-crm-modal');
  if (closeCrmModalBtn && crmModal) {
    closeCrmModalBtn.onclick = () => crmModal.classList.remove('active');
    crmModal.onclick = (e) => {
      if (e.target === crmModal) crmModal.classList.remove('active');
    };
  }

  setupAmeliaImport();
}

let pendingAmeliaClients = [];

function setupAmeliaImport() {
  const openBtn = document.getElementById('btn-open-import-amelia');
  const modal = document.getElementById('amelia-import-modal');
  const closeBtn = document.getElementById('btn-close-amelia-modal');
  const cancelBtn = document.getElementById('btn-cancel-amelia-modal');
  const dropZone = document.getElementById('amelia-drop-zone');
  const fileInput = document.getElementById('amelia-file-input');
  const browseBtn = document.getElementById('btn-browse-amelia-file');
  const sampleBtn = document.getElementById('btn-download-amelia-sample');
  const pasteTextarea = document.getElementById('amelia-paste-textarea');
  const parsePastedBtn = document.getElementById('btn-parse-pasted-csv');
  const previewArea = document.getElementById('amelia-preview-area');
  const countBadge = document.getElementById('amelia-preview-count-badge');
  const filenameEl = document.getElementById('amelia-preview-filename');
  const clearBtn = document.getElementById('btn-clear-amelia-preview');
  const previewTbody = document.getElementById('amelia-preview-tbody');
  const confirmBtn = document.getElementById('btn-confirm-amelia-import');
  const confirmText = document.getElementById('btn-confirm-amelia-text');

  const optPhone = document.getElementById('amelia-opt-phone');
  const optChildren = document.getElementById('amelia-opt-children');
  const optMerge = document.getElementById('amelia-opt-merge');

  if (!modal) return;

  const openModal = () => {
    modal.classList.add('active');
  };

  const closeModal = () => {
    modal.classList.remove('active');
  };

  if (openBtn) openBtn.onclick = openModal;
  if (closeBtn) closeBtn.onclick = closeModal;
  if (cancelBtn) cancelBtn.onclick = closeModal;
  modal.onclick = (e) => {
    if (e.target === modal) closeModal();
  };

  if (browseBtn && fileInput) {
    browseBtn.onclick = (e) => {
      e.stopPropagation();
      fileInput.click();
    };
  }

  if (dropZone) {
    dropZone.onclick = () => fileInput && fileInput.click();

    ['dragenter', 'dragover'].forEach(eventName => {
      dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.style.borderColor = 'var(--laser-cyan)';
        dropZone.style.background = 'rgba(0, 240, 255, 0.08)';
      }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
      dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.style.borderColor = 'rgba(0, 240, 255, 0.4)';
        dropZone.style.background = 'rgba(0, 240, 255, 0.03)';
      }, false);
    });

    dropZone.addEventListener('drop', (e) => {
      const dt = e.dataTransfer;
      const files = dt.files;
      if (files && files.length > 0) {
        handleFile(files[0]);
      }
    });
  }

  if (fileInput) {
    fileInput.onchange = (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleFile(e.target.files[0]);
      }
    };
  }

  function handleFile(file) {
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv') && !file.type.includes('text')) {
      showAdminToast("Veuillez sélectionner un fichier .CSV valide exporté depuis Amelia", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target.result;
      processCSVContent(content, file.name);
    };
    reader.readAsText(file, 'UTF-8');
  }

  if (parsePastedBtn && pasteTextarea) {
    parsePastedBtn.onclick = () => {
      const text = pasteTextarea.value.trim();
      if (!text) {
        showAdminToast("Veuillez coller le contenu CSV à analyser", "error");
        return;
      }
      processCSVContent(text, "Texte CSV collé manuellement");
    };
  }

  if (sampleBtn) {
    sampleBtn.onclick = (e) => {
      e.stopPropagation();
      const csvStr = generateAmeliaSampleCSV();
      const encodedUri = encodeURI('data:text/csv;charset=utf-8,\uFEFF' + csvStr);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', 'amelia_customers_export_sample.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showAdminToast("Modèle CSV Amelia téléchargé !");
    };
  }

  function processCSVContent(content, sourceName) {
    const parseRes = parseAmeliaCSV(content, {
      normalizePhone: optPhone ? optPhone.checked : true,
      detectChildren: optChildren ? optChildren.checked : true,
      defaultLang: getLang() || 'fr'
    });

    if (!parseRes.success || parseRes.clients.length === 0) {
      showAdminToast(parseRes.error || "Aucun client valide trouvé dans ce fichier CSV", "error");
      return;
    }

    pendingAmeliaClients = parseRes.clients;

    if (previewArea) previewArea.style.display = 'block';
    if (countBadge) countBadge.textContent = `${pendingAmeliaClients.length} clients valides détectés`;
    if (filenameEl) filenameEl.textContent = `Fichier : ${sourceName}`;
    if (confirmBtn) {
      confirmBtn.disabled = false;
      if (confirmText) confirmText.textContent = `Valider & Importer ${pendingAmeliaClients.length} clients`;
    }

    renderPreviewRows();
  }

  function renderPreviewRows() {
    if (!previewTbody) return;
    previewTbody.innerHTML = pendingAmeliaClients.slice(0, 8).map(c => {
      const hasKids = c.children && c.children.length > 0;
      return `
        <tr>
          <td>
            <div style="font-weight:700; color:var(--text-white);">${c.customerName}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">${c.bookingsCount} résa · Source Amelia</div>
          </td>
          <td>
            <div style="font-family:monospace; color:var(--laser-cyan); font-weight:700;">${c.phone || '—'}</div>
            ${(c.originalPhone && c.originalPhone !== c.phone) ? `<div style="font-size:0.7rem; color:var(--text-muted);">Orig: ${c.originalPhone}</div>` : ''}
          </td>
          <td style="color:var(--text-secondary);">${c.email || '—'}</td>
          <td>
            ${c.isCorporate 
              ? `<span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-weight:700; border-radius:999px; padding:2px 8px;">${c.companyName || 'B2B'} ${c.vatNumber ? `(${c.vatNumber})` : ''}</span>` 
              : `<span class="badge" style="background:var(--lm-track); color: var(--lm-ink-muted); border-radius:999px; padding:2px 8px;">Particulier</span>`
            }
          </td>
          <td>
            ${hasKids ? `
              <div style="color:var(--laser-pink); font-size:0.78rem; font-weight:600;">
                ${c.children.map(ch => `${ch.name} (${ch.age || 10} ans)`).join(', ')}
              </div>
            ` : '<span style="color:var(--text-muted); font-size:0.75rem;">—</span>'}
          </td>
          <td style="max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-muted); font-size:0.75rem;" title="${c.notes || ''}">
            ${c.notes || '—'}
          </td>
        </tr>
      `;
    }).join('') + (pendingAmeliaClients.length > 8 ? `
      <tr>
        <td colspan="6" style="text-align:center; padding:8px; color:var(--text-muted); font-size:0.75rem; background:rgba(255,255,255,0.02);">
          ... et ${pendingAmeliaClients.length - 8} autres clients prêts à être importés
        </td>
      </tr>
    ` : '');
  }

  if (clearBtn) {
    clearBtn.onclick = () => {
      pendingAmeliaClients = [];
      if (previewArea) previewArea.style.display = 'none';
      if (confirmBtn) {
        confirmBtn.disabled = true;
        if (confirmText) confirmText.textContent = 'Importer les clients dans le CRM';
      }
      if (fileInput) fileInput.value = '';
      if (pasteTextarea) pasteTextarea.value = '';
    };
  }

  if (confirmBtn) {
    confirmBtn.onclick = () => {
      if (pendingAmeliaClients.length === 0) return;

      const result = store.importAmeliaClients(pendingAmeliaClients);
      showAdminToast(`${result.total} clients Amelia importés avec succès (${result.added} nouveaux, ${result.updated} mis à jour) !`);

      pendingAmeliaClients = [];
      if (previewArea) previewArea.style.display = 'none';
      if (fileInput) fileInput.value = '';
      if (pasteTextarea) pasteTextarea.value = '';
      confirmBtn.disabled = true;
      closeModal();

      renderClientsView();
    };
  }
}

export function setupTableQrsModal() {
  const modal = document.getElementById('table-qrs-modal');
  const openBtn = document.getElementById('btn-print-table-qrs');
  const closeBtn = document.getElementById('btn-close-table-qrs-modal');
  const container = document.getElementById('table-qrs-grid-container');

  const closeModal = () => {
    if (modal) modal.classList.remove('active');
  };

  const openModal = async () => {
    if (!modal || !container) return;
    modal.classList.add('active');
    container.innerHTML = `<div style="text-align:center; padding:40px; color:var(--text-muted);">Génération des QR Codes vectoriels pour les tables...</div>`;

    const origin = window.location.origin;
    const tables = [1, 2, 3, 4, 5, 6, 7, 8];
    const cardsHtml = [];

    for (const num of tables) {
      const activeBooking = store.getActiveBookingForTable(num, adminState.selectedDate);
      const tableUrl = `${origin}/order.html?table=${num}`;
      const bookingUrl = activeBooking
        ? `${origin}/order.html?booking=${encodeURIComponent(activeBooking.id)}&table=${num}${activeBooking.accessToken ? `&token=${encodeURIComponent(activeBooking.accessToken)}` : ''}`
        : null;
      const targetUrl = tableUrl;

      let qrSvg = '';
      try {
        qrSvg = await generateQrSvg(targetUrl, {
          width: 170,
          darkColor: '#04070f',
          lightColor: '#ffffff'
        });
      } catch (e) {
        qrSvg = `<div style="width:170px; height:170px; background:#fff; display:flex; align-items:center; justify-content:center; color:#000;">Table ${num}</div>`;
      }

      cardsHtml.push(`
        <div class="glass-panel table-qr-card-print" style="padding:16px; border:1px solid var(--lm-border); border-radius:14px; background:var(--lm-card-sub) !important; display:flex; flex-direction:column; align-items:center; text-align:center;">
          <div style="display:flex; align-items:center; justify-content:space-between; width:100%; margin-bottom:8px;">
            <div style="display:flex; align-items:center; gap:6px;">
              <span class="badge" style="background:var(--lm-brand); color:#FFFFFF; font-weight:700; font-size:11.5px; padding:2px 9px; border-radius:999px;">
                Table ${num}
              </span>
              <span style="font-size:11px; color: var(--lm-brand-ink); font-weight:700;">Laser Magic</span>
            </div>
            ${activeBooking ? `
              <span class="badge" style="background:var(--lm-ok-bg); color: var(--lm-ok-ink); font-size:10.5px; font-weight:700; border-radius:999px; padding:2px 8px;">
                #${activeBooking.orderCode || activeBooking.id}
              </span>
            ` : `
              <span class="badge" style="background:var(--lm-track); color: var(--lm-ink-dim); font-size:10.5px; border-radius:999px; padding:2px 8px;">
                Libre
              </span>
            `}
          </div>

          <!-- Crisp QR Vector Container with White Padding for Camera Scanability -->
          <div style="background:#ffffff; padding:10px; border-radius:12px; border:1px solid #E2E8F0; box-shadow:0 2px 6px rgba(15,23,42,0.05); display:inline-flex; align-items:center; justify-content:center; margin:6px 0;">
            ${qrSvg}
          </div>

          <div style="margin-top:6px; width:100%;">
            <div style="font-size:12.5px; font-weight:700; color: var(--lm-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
              ${activeBooking ? (activeBooking.childName ? `Anniversaire ${escapeHtml(activeBooking.childName)} (${escapeHtml(activeBooking.customerName)})` : escapeHtml(activeBooking.customerName)) : `Table ${num} · Commande Bar`}
            </div>
            <div style="font-size:11px; color: var(--lm-ink-dim); margin-top:2px;">
              Scannez pour commander sur la note de table
            </div>
          </div>

          <div class="no-print" style="margin-top:10px; display:flex; gap:6px; width:100%;">
            <a href="${tableUrl}" target="_blank" class="btn btn-secondary btn-sm" style="flex:1; justify-content:center; text-decoration:none;">
              Tester QR Table
            </a>
            ${bookingUrl ? `
              <a href="${bookingUrl}" target="_blank" class="btn btn-primary btn-sm" style="flex:1; justify-content:center; text-decoration:none;">
                Dossier #${activeBooking.id}
              </a>
            ` : ''}
          </div>
        </div>
      `);
    }

    container.innerHTML = `
      <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap:16px;" class="table-qr-print-grid">
        ${cardsHtml.join('')}
      </div>
    `;
  };

  window.openTableQrModal = openModal;
  window.closeTableQrModal = closeModal;
  window.printTableQrs = () => {
    window.print();
  };

  if (openBtn) openBtn.onclick = openModal;
  if (closeBtn) closeBtn.onclick = closeModal;
  if (modal) {
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };
  }
}

function exportClientsToCsv() {
  const clients = store.getClients();
  const headers = ['ID', 'Nom', 'Entreprise', 'TVA', 'Telephone', 'Email', 'Langue', 'Type', 'Reservations', 'Total_Depense_EUR', 'Derniere_Visite'];
  const rows = clients.map(c => [
    c.id,
    c.customerName || '',
    c.companyName || '',
    c.vatNumber || '',
    c.phone || '',
    c.email || '',
    c.lang || 'fr',
    c.isCorporate ? 'Entreprise' : 'Particulier',
    c.bookingsCount,
    (c.totalSpent || 0).toFixed(2),
    c.lastSeen || ''
  ].map(sanitizeCsvCell).join(';'));

  const csvContent = '\uFEFF' + [headers.map(sanitizeCsvCell).join(';'), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `laser_magic_clients_${getLocalTodayDateStr()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showAdminToast(`Fichier exporté avec ${clients.length} clients !`);
}

window.viewClientCRM = (clientId) => {
  const client = store.getClientById(clientId);
  if (!client) return;

  const modal = document.getElementById('client-crm-modal');
  const nameEl = document.getElementById('crm-modal-name');
  const subEl = document.getElementById('crm-modal-subtitle');
  const contentEl = document.getElementById('crm-modal-content');
  if (!modal || !contentEl) return;

  nameEl.innerHTML = `
    <div style="display:flex; align-items:center; gap:8px;">
      <span>${escapeHtml(client.customerName)}</span>
      <span style="font-size:10.5px; font-weight:700; padding:1px 7px; border-radius:999px; background:var(--lm-track); border:1px solid var(--lm-border); color: var(--lm-ink-muted);">${escapeHtml((client.lang || 'fr').toUpperCase())}</span>
      ${client.isCorporate ? `<span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-size:10.5px; border-radius:999px; padding:1px 8px;">B2B Entreprise</span>` : ''}
      ${client.marketingOptIn ? `<span class="badge" style="background:#DCFCE7; color:#166534; font-size:10.5px; border-radius:999px; padding:1px 8px;">Opt-In Marketing</span>` : `<span class="badge" style="background:#FEF3C7; color:#92400E; font-size:10.5px; border-radius:999px; padding:1px 8px;">Opt-Out / Sans Opt-In</span>`}
    </div>
  `;
  subEl.textContent = `Client depuis le ${new Date(client.firstSeen).toLocaleDateString('fr-BE')} · ${client.bookingsCount} événement(s)`;

  contentEl.innerHTML = `
    <!-- Top Stats Ribbon -->
    <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:10px; margin-bottom:14px;">
      <div style="background:var(--lm-card); border:1px solid var(--lm-border); border-radius:10px; padding:10px 12px;">
        <div style="font-size:16px; font-weight:700; color: var(--lm-brand-ink); font-variant-numeric:tabular-nums;">${formatMoney(client.totalSpent)}</div>
        <div style="font-size:11px; color: var(--lm-ink-dim); font-weight:600; margin-top:2px;">Total Dépensé (LTV)</div>
      </div>
      <div style="background:var(--lm-card); border:1px solid var(--lm-border); border-radius:10px; padding:10px 12px;">
        <div style="font-size:16px; font-weight:700; color: var(--lm-ok-ink); font-variant-numeric:tabular-nums;">${client.bookingsCount}</div>
        <div style="font-size:11px; color: var(--lm-ink-dim); font-weight:600; margin-top:2px;">Dossiers Réservés</div>
      </div>
      <div style="background:var(--lm-card); border:1px solid var(--lm-border); border-radius:10px; padding:10px 12px;">
        <div style="font-size:16px; font-weight:700; color: var(--lm-warn-ink); font-variant-numeric:tabular-nums;">${formatMoney(client.barTabTotal)}</div>
        <div style="font-size:11px; color: var(--lm-ink-dim); font-weight:600; margin-top:2px;">Total Bar & Snacks</div>
      </div>
      <div style="background:var(--lm-card); border:1px solid var(--lm-border); border-radius:10px; padding:10px 12px;">
        <div style="font-size:16px; font-weight:700; color: var(--lm-ink); font-variant-numeric:tabular-nums;">${client.lastSeen ? new Date(client.lastSeen).toLocaleDateString('fr-BE') : 'N/A'}</div>
        <div style="font-size:11px; color: var(--lm-ink-dim); font-weight:600; margin-top:2px;">Dernière Visite</div>
      </div>
    </div>

    <!-- Contact & Fiscal Info Section (Flat Layout with Divider) -->
    <div style="padding:0 2px 14px 2px; border-bottom:1px solid var(--lm-divider); margin-bottom:14px;">
      <div style="font-size:12px; color: var(--lm-brand-ink); font-weight:700; margin-bottom:8px; display:flex; align-items:center; gap:6px;">
        ${icon('users', '', 13)}
        <span>Coordonnées & Informations Légales</span>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:12.5px;">
        <div>
          <span style="color: var(--lm-ink-dim); display:block; font-size:11px;">Téléphone portable</span>
          <strong style="color: var(--lm-ink); font-size:13px; font-variant-numeric:tabular-nums;">${escapeHtml(client.phone || 'Non renseigné')}</strong>
        </div>
        <div>
          <span style="color: var(--lm-ink-dim); display:block; font-size:11px;">E-mail</span>
          <strong style="color: var(--lm-ink);">${escapeHtml(client.email || '—')}</strong>
        </div>
        ${client.isCorporate ? `
          <div>
            <span style="color: var(--lm-ink-dim); display:block; font-size:11px;">Société</span>
            <strong style="color: var(--lm-brand-ink);">${escapeHtml(client.companyName || '—')}</strong>
          </div>
          <div>
            <span style="color: var(--lm-ink-dim); display:block; font-size:11px;">N° TVA Intracommunautaire</span>
            <strong style="color: var(--lm-brand-ink); font-family:monospace;">${escapeHtml(client.vatNumber || '—')}</strong>
          </div>
          <div style="grid-column: span 2;">
            <span style="color: var(--lm-ink-dim); display:block; font-size:11px;">Adresse de facturation</span>
            <strong style="color: var(--lm-ink);">${escapeHtml(typeof client.billingAddress === 'object' ? (client.billingAddress?.formatted || '') : (client.billingAddress === '[object Object]' ? 'Avenue Louise 149, 1050 Bruxelles (Belgique)' : (client.billingAddress || '—')))}</strong>
          </div>
        ` : ''}
        ${(client.children && client.children.length > 0) ? `
          <div style="grid-column: span 2; background:var(--lm-rose-bg); padding:8px 12px; border-radius:8px; border:1px solid var(--lm-rose-border);">
            <span style="color: var(--lm-rose-ink); display:block; font-size:11px; font-weight:700;">Enfants &amp; Anniversaires rattachés</span>
            <div style="margin-top:2px; font-weight:600; color: var(--lm-ink); font-size:12.5px;">
              ${escapeHtml(client.children.map(ch => `${ch.name} (${ch.age || 10} ans)${ch.dob ? ` · Né(e) le ${formatBirthDate(ch.dob)}` : ''}`).join(', '))}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- Uniform 3-Column Action Buttons Row -->
      <div style="display:grid; grid-template-columns:1fr 1fr 1.2fr; gap:8px; margin-top:12px;">
        <button class="btn btn-secondary btn-sm" onclick="window.openWhatsAppDirect('${escapeHtml(client.phone)}', '${escapeHtml(client.lang || 'fr')}')" style="width:100%;">
          ${icon('phone', '', 13)}
          <span>WhatsApp</span>
        </button>
        <button class="btn btn-secondary btn-sm" onclick="window.openEmailDirect('${escapeHtml(client.email)}', '${escapeHtml(client.customerName)}')" style="width:100%;">
          ${icon('mail', '', 13)}
          <span>Envoyer E-mail</span>
        </button>
        <button class="btn btn-primary btn-sm" onclick="window.newBookingForClient('${escapeHtml(client.id)}')" style="width:100%;">
          ${icon('plus', '', 13)}
          <span>Nouvelle Réservation</span>
        </button>
      </div>

      <!-- RGPD Compliance Bar (Art. 15 Portabilité, Art. 17 Anonymisation, Art. 21 Opt-Out) -->
      <div style="margin-top:10px; padding:10px 12px; background:var(--lm-card-sub); border:1px solid var(--lm-border); border-radius:10px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
        <div style="font-size:11.5px; color:var(--lm-ink-dim);">
          <strong>RGPD (UE 2016/679) :</strong>
          ${client.marketingUnsubscribedAt
            ? `Désinscrit marketing le ${new Date(client.marketingUnsubscribedAt).toLocaleDateString('fr-BE')}`
            : (client.marketingOptIn ? 'Consentement Marketing Opt-In actif' : 'Aucun Opt-In marketing')}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.toggleClientMarketing('${escapeHtml(client.id)}', ${client.marketingOptIn ? 'false' : 'true'})">
            ${client.marketingOptIn ? 'Révoquer Opt-In (Opt-Out)' : 'Activer Opt-In'}
          </button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.exportClientGdpr('${escapeHtml(client.id)}')">
            Export RGPD (Art. 15/20)
          </button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.anonymizeClientGdpr('${escapeHtml(client.id)}')" style="color: var(--lm-err-ink) !important; border-color:var(--lm-err-border) !important;">
            Anonymiser PII (Art. 17)
          </button>
        </div>
      </div>
    </div>

    <!-- Booking History List (Clean Inset Divider Rows — No Nested Gray Container) -->
    <div>
      <div style="font-size:12px; color: var(--lm-brand-ink); font-weight:700; margin-bottom:8px; display:flex; align-items:center; gap:6px;">
        ${icon('clock', '', 13)}
        <span>Historique des Événements & Commandes (${client.bookings.length})</span>
      </div>
      <div style="display:flex; flex-direction:column;">
        ${client.bookings.map((b, idx) => `
          <div style="padding:9px 2px; border-bottom:${idx === client.bookings.length - 1 ? 'none' : '1px solid var(--lm-divider)'}; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div>
              <div style="display:flex; align-items:center; gap:8px;">
                <span class="badge" style="background:var(--lm-brand-soft); color: var(--lm-brand-ink); font-weight:700; font-size:10.5px; padding:1px 8px; border-radius:999px;">${b.orderCode || b.id}</span>
                <strong style="color: var(--lm-ink); font-size:12.5px;">${b.packageName}</strong>
                <span class="status-pill status-${b.status}">${b.status}</span>
              </div>
              <div style="font-size:11.5px; color: var(--lm-ink-dim); margin-top:2px;">
                ${b.date} · ${b.timeSlot} · <strong>${b.players} joueurs</strong>
                ${b.barTabTotal > 0 ? `· <span style="color: var(--lm-warn-ink); font-weight:600;">Ardoise Bar: ${formatMoney(b.barTabTotal)}</span>` : ''}
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:10px;">
              <strong style="font-size:13px; color: var(--lm-ink); font-variant-numeric:tabular-nums;">${formatMoney(b.totalAmount)}</strong>
              <button type="button" class="macos-row-details-btn" onclick="document.getElementById('client-crm-modal').classList.remove('active'); window.viewBooking('${b.id}');">
                <span>Détails</span>
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  modal.classList.add('active');
};

window.openWhatsAppDirect = (phone, lang = 'fr') => {
  if (!phone) {
    showAdminToast("Numéro de téléphone manquant.", "error");
    return;
  }
  const cleanPhone = phone.replace(/[^0-9]/g, '');
  const greeting = lang === 'nl' 
    ? "Hallo! Dit is Laser Magic Vilvoorde. We contacteren u in verband met uw reservaties."
    : "Bonjour ! Ici Laser Magic Vilvoorde. Nous vous contactons concernant votre dossier.";
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(greeting)}`, '_blank');
};

window.openEmailDirect = (email, name) => {
  if (!email) {
    showAdminToast("Adresse email manquante.", "error");
    return;
  }
  window.open(`mailto:${email}?subject=${encodeURIComponent("Laser Magic Vilvoorde - Fiche Client")}`, '_blank');
};

window.newBookingForClient = (clientId) => {
  const client = store.getClientById(clientId);
  if (!client) return;

  const crmModal = document.getElementById('client-crm-modal');
  if (crmModal) crmModal.classList.remove('active');

  const qbModal = document.getElementById('quick-booking-modal');
  if (!qbModal) return;

  // Pre-fill form
  const nameInput = document.getElementById('qb-name');
  const phoneInput = document.getElementById('qb-phone');
  const emailInput = document.getElementById('qb-email');
  const langSelect = document.getElementById('qb-lang');

  if (nameInput) nameInput.value = client.customerName || '';
  if (phoneInput) phoneInput.value = client.phone || '';
  if (emailInput) emailInput.value = client.email || '';
  if (langSelect) langSelect.value = client.lang || 'fr';

  if (client.isCorporate) {
    const corpBtn = document.getElementById('btn-type-corporate');
    if (corpBtn) corpBtn.click();
    const compName = document.getElementById('qb-company-name');
    const compVat = document.getElementById('qb-vat-number');
    const compAddr = document.getElementById('qb-company-address');
    const compPo = document.getElementById('qb-po-number');
    const compRole = document.getElementById('qb-contact-role');

    if (compName) compName.value = client.companyName || '';
    if (compVat) compVat.value = client.vatNumber || '';
    if (compAddr) compAddr.value = client.billingAddress || '';
    if (compPo) compPo.value = client.poNumber || '';
    if (compRole) compRole.value = client.contactRole || '';
  } else {
    const indBtn = document.getElementById('btn-type-individual');
    if (indBtn) indBtn.click();
    if (client.children && client.children.length > 0) {
      const childName = document.getElementById('qb-child');
      const childDob = document.getElementById('qb-child-dob');
      if (childName) childName.value = client.children[0].name || '';
      if (childDob) childDob.value = client.children[0].dob || '';
    }
  }

  qbModal.classList.add('active');
  showAdminToast(`Formulaire pré-rempli pour ${client.customerName} !`);
};

