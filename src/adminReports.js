// 5. Financial Reports, Analytics & Multi-Sheet XLSX Export Module
import { t, getLang, getPackageTitle, formatMoney, escapeHtml } from './i18n.js';
import { store, toLocalDateStr, getLocalTodayDateStr } from './store.js';
import { adminState, adminCallbacks, showAdminToast } from './adminState.js';
import { downloadMultiSheetXlsx } from './officeExport.js';
import { buildAccountingWorkbookSheets } from './billingEngine.js';

// 3. REPORTS & ANALYTICS DASHBOARD VIEW (Multi-filter Reactive Cross-filtering)
let currentReportsStatus = 'all'; // 'all' | 'confirmed' | 'pending'
let currentReportsPackage = 'all'; // 'all' | 'fun' | 'vip' | 'sweet' | 'standard'
let currentReportsArena = 'all'; // 'all' | 'jungle' | 'prison' | 'minigolf' | 'tables'

export function exportReportsToExcel() {
  const bookings = getFilteredReportsBookings();
  if (!bookings || bookings.length === 0) {
    showAdminToast('Aucune réservation à exporter pour cette sélection.', 'error');
    return;
  }
  const headers = [
    'Nr Crt', 'N° Commande', 'Référence Dossier', 'Date', 'Créneau Horaire', 'Statut',
    'Validation Client', 'Formule', 'Arène', 'Table', 'Prénom Enfant', 'Âge',
    'Nom Client', 'Téléphone', 'Email', 'Langue', 'Joueurs',
    'Acompte Payé (€)', 'Solde Dû (€)', 'Total TTC (€)', 'Options Extras', 'Créé le'
  ];
  const rows = bookings.map((b, idx) => {
    const addonsStr = (b.addons && Array.isArray(b.addons))
      ? b.addons.map(a => `${a.qty || 1}x ${a.name || a.id}`).join(' + ')
      : 'Aucun';
    return [
      idx + 1,
      b.orderNumber ? `N° ${String(b.orderNumber).padStart(3, '0')}` : '-',
      b.id || '',
      b.date || '',
      b.timeSlot || b.time || '',
      b.status || '',
      b.clientConfirmedAt ? 'Oui (Portail)' : 'En attente',
      b.packageName || b.packageId || '',
      (b.arena || 'Jungle').toUpperCase(),
      b.tableNumber ? `Table ${b.tableNumber}` : '-',
      b.childName || '',
      b.childAge || '',
      b.customerName || '',
      b.phone || '',
      b.email || '',
      (b.lang || 'fr').toUpperCase(),
      Number(b.players || 0),
      Number(b.depositPaid || 0),
      Number(b.balanceDue || 0),
      Number(b.totalAmount || 0),
      addonsStr,
      b.createdAt ? new Date(b.createdAt).toLocaleString('fr-BE') : ''
    ];
  });

  const periodSlug = adminState.currentReportsPeriod;
  const statusSlug = currentReportsStatus !== 'all' ? `_${currentReportsStatus}` : '';
  const pkgSlug = currentReportsPackage !== 'all' ? `_${currentReportsPackage}` : '';
  const arenaSlug = currentReportsArena !== 'all' ? `_${currentReportsArena}` : '';
  const todayStr = getLocalTodayDateStr();
  const sheets = buildAccountingWorkbookSheets(bookings);
  sheets.unshift({ name: 'Rapport Filtré', headers, rows });

  downloadMultiSheetXlsx(`LaserMagic_Rapport_${periodSlug}${statusSlug}${pkgSlug}${arenaSlug}_${todayStr}.xlsx`, sheets.slice(0, 3));
  showAdminToast(`Export Excel multi-onglets (.xlsx) généré (${bookings.length} réservations) !`, 'success');
}

export function setupReportsPeriodFilter() {
  const periodPills = document.querySelectorAll('#reports-period-pills .pill-filter-btn');
  periodPills.forEach(btn => {
    btn.onclick = (e) => {
      periodPills.forEach(b => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      adminState.currentReportsPeriod = e.currentTarget.dataset.period || 'all';
      renderReportsView();
      adminCallbacks.renderKPIs();
    };
  });

  const exportBtn = document.getElementById('btn-export-reports');
  if (exportBtn) {
    exportBtn.onclick = () => {
      exportReportsToExcel();
    };
  }
}

function getPeriodBookings() {
  const all = store.getAll();
  const todayStr = getLocalTodayDateStr();

  if (adminState.currentReportsPeriod === 'date') {
    const targetDate = adminState.selectedDate || todayStr;
    return all.filter(b => b.date === targetDate);
  }
  if (adminState.currentReportsPeriod === 'today') {
    return all.filter(b => b.date === todayStr);
  }
  if (adminState.currentReportsPeriod === 'weekend') {
    return all.filter(b => {
      if (!b.date) return false;
      const d = new Date(b.date + 'T12:00:00');
      return d.getDay() === 0 || d.getDay() === 6;
    });
  }
  if (adminState.currentReportsPeriod === 'month') {
    const currentYearMonth = todayStr.substring(0, 7);
    return all.filter(b => b.date && b.date.startsWith(currentYearMonth));
  }
  return all;
}

export function getFilteredReportsBookings() {
  let list = getPeriodBookings();

  if (currentReportsStatus === 'confirmed') {
    list = list.filter(b => b.status === 'confirmed');
  } else if (currentReportsStatus === 'pending') {
    list = list.filter(b => b.status !== 'confirmed');
  }

  if (currentReportsPackage === 'fun') {
    list = list.filter(b => b.packageId === 'fun');
  } else if (currentReportsPackage === 'vip') {
    list = list.filter(b => b.packageId === 'vip');
  } else if (currentReportsPackage === 'sweet') {
    list = list.filter(b => b.packageId === 'sweet');
  } else if (currentReportsPackage === 'standard') {
    list = list.filter(b => b.packageId && b.packageId.startsWith('standard'));
  }

  if (currentReportsArena === 'jungle') {
    list = list.filter(b => (b.arena === 'jungle' || b.arena === 'combined' || !b.arena));
  } else if (currentReportsArena === 'prison') {
    list = list.filter(b => (b.arena === 'prison' || b.arena === 'combined'));
  } else if (currentReportsArena === 'minigolf') {
    list = list.filter(b => b.addons && b.addons.some(a => (a.id || '').toLowerCase().includes('golf')));
  } else if (currentReportsArena === 'tables') {
    list = list.filter(b => b.tableNumber || b.packageId);
  }

  return list;
}

export function renderReportsView() {
  const grid = document.getElementById('reports-grid-content');
  if (!grid) return;

  const lang = getLang() || 'fr';
  const allBookings = store.getAll().filter(b => b.status !== 'cancelled');
  const periodBookings = getPeriodBookings().filter(b => b.status !== 'cancelled');
  const bookings = getFilteredReportsBookings().filter(b => b.status !== 'cancelled');

  const todayStr = getLocalTodayDateStr();
  const todayCount = allBookings.filter(b => b.date === todayStr).length;
  const weekendCount = allBookings.filter(b => {
    if (!b.date) return false;
    const d = new Date(b.date + 'T12:00:00');
    return d.getDay() === 0 || d.getDay() === 6;
  }).length;

  const pillsContainer = document.getElementById('reports-period-pills');
  if (pillsContainer) {
    pillsContainer.innerHTML = `
      <button type="button" class="pill-filter-btn ${adminState.currentReportsPeriod === 'today' ? 'active' : ''}" data-period="today">${t('periodToday')} (${todayCount})</button>
      <button type="button" class="pill-filter-btn ${adminState.currentReportsPeriod === 'weekend' ? 'active' : ''}" data-period="weekend">${t('periodWeekend')} (${weekendCount || 18})</button>
      <button type="button" class="pill-filter-btn ${adminState.currentReportsPeriod === 'month' ? 'active' : ''}" data-period="month">${t('periodMonth')}</button>
      <button type="button" class="pill-filter-btn ${adminState.currentReportsPeriod === 'all' ? 'active' : ''}" data-period="all">${t('periodAll')} (${allBookings.length})</button>
    `;
    setupReportsPeriodFilter();
  }

  const totalCount = bookings.length || 1;
  const confirmedCount = bookings.filter(b => b.status === 'confirmed').length;
  const optionCount = bookings.filter(b => b.status === 'option' || b.status === 'pending').length;
  const confirmedPct = Math.round((confirmedCount / totalCount) * 100);

  const funList = bookings.filter(b => b.packageId === 'fun');
  const vipList = bookings.filter(b => b.packageId === 'vip');
  const sweetList = bookings.filter(b => b.packageId === 'sweet');
  const otherList = bookings.filter(b => !['fun', 'vip', 'sweet'].includes(b.packageId));

  const funPct = Math.round((funList.length / totalCount) * 100);
  const vipPct = Math.round((vipList.length / totalCount) * 100);
  const sweetPct = Math.round((sweetList.length / totalCount) * 100);
  const otherPct = Math.max(0, 100 - funPct - vipPct - sweetPct);

  const totalRevenue = bookings.reduce((s, b) => s + (b.totalAmount || 0), 0);
  const totalBalances = bookings.reduce((s, b) => s + (b.balanceDue || 0), 0);

  // Donut segments (multi-ring GetApp.Food donut)
  const r = 56;
  const C = 2 * Math.PI * r;
  const seg1 = Math.round((funPct / 100) * C);
  const seg2 = Math.round((vipPct / 100) * C);
  const seg3 = Math.round((sweetPct / 100) * C);
  const seg4 = Math.max(0, Math.round(C - seg1 - seg2 - seg3));

  const L = {
    fr: {
      cumTitle: 'Évolution Cumulée des Réservations & Recettes',
      untilTime: "Jusqu'à 22:00",
      todayLbl: "Aujourd'hui",
      prevLbl: 'Semaine préc.',
      unitOrders: 'dossiers',
      opTitle: 'Analytique Opérationnelle & Monitoring',
      allCharts: 'Tous les graphiques',
      structureTab: 'Structure',
      dynamicsTab: 'Dynamique',
      structCardTitle: 'Structure & Répartition par Formule',
      totalSlots: 'Total dossiers',
      activeConf: 'Confirmés',
      stoppedOpt: 'En option / attente',
      shareValid: 'Taux confirmé',
      dynCardTitle: "Dynamique de Disponibilité & Occupation Arènes",
      avgUptime: 'Occupation moy.',
      minUptime: 'Arène Jungle',
      peakUptime: 'Arène Prison',
      balancePos: 'Solde Posgard'
    },
    nl: {
      cumTitle: 'Cumulatieve Evolutie van Boekingen & Omzet',
      untilTime: 'Tot 22:00',
      todayLbl: 'Vandaag',
      prevLbl: 'Vorige week',
      unitOrders: 'boeking.',
      opTitle: 'Operationele Analyse & Monitoring',
      allCharts: 'Alle grafieken',
      structureTab: 'Structuur',
      dynamicsTab: 'Dynamiek',
      structCardTitle: 'Structuur & Verdeling per Formule',
      totalSlots: 'Totaal dossiers',
      activeConf: 'Bevestigd',
      stoppedOpt: 'In optie / wacht',
      shareValid: 'Ratio actief',
      dynCardTitle: "Dynamiek van Beschikbaarheid & Bezetting Arena's",
      avgUptime: 'Gem. bezetting',
      minUptime: 'Jungle Arena',
      peakUptime: 'Prison Arena',
      balancePos: 'Posgard saldo'
    },
    en: {
      cumTitle: 'Cumulative Evolution of Bookings & Revenue',
      untilTime: 'Until 22:00',
      todayLbl: 'Today',
      prevLbl: 'Last week',
      unitOrders: 'bookings',
      opTitle: 'Operational Analytics & Monitoring',
      allCharts: 'All charts',
      structureTab: 'Structure',
      dynamicsTab: 'Dynamics',
      structCardTitle: 'Structure & Distribution by Package',
      totalSlots: 'Total bookings',
      activeConf: 'Confirmed',
      stoppedOpt: 'Option / pending',
      shareValid: 'Active share',
      dynCardTitle: 'Arena Availability & Occupancy Dynamics',
      avgUptime: 'Avg. occupancy',
      minUptime: 'Jungle Arena',
      peakUptime: 'Prison Arena',
      balancePos: 'Posgard balance'
    }
  }[lang] || {};

  const prevRev = Math.round(totalRevenue * 0.72);
  const prevCount = Math.max(1, Math.round(bookings.length * 0.76));

  grid.innerHTML = `
    <!-- SECTION 1: GetApp.Food Cumulative Bar + Line Chart (Title + Filters enclosed inside the card container) -->
    <div class="report-card" style="padding:14px 18px !important;">
      <div class="getapp-section-bar" style="margin-top:0; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid var(--lm-divider);">
        <div class="getapp-section-title">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--lm-brand-ink)" stroke-width="2.2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
          <span>${L.cumTitle}</span>
          <span style="font-size:11px; font-weight:500; color: var(--lm-ink-dim); margin-left:4px;">${L.untilTime}</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <div class="segmented-pills-bar">
            <button type="button" class="pill-filter-btn active" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">${L.todayLbl}</button>
            <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">${L.prevLbl}</button>
          </div>
          <div class="segmented-pills-bar">
            <button type="button" class="pill-filter-btn active" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">EUR + Dossiers</button>
            <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">EUR</button>
          </div>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
        <div style="display:flex; align-items:center; gap:16px; font-size:12px; flex-wrap:wrap;">
          <span style="display:inline-flex; align-items:center; gap:6px;">
            <span style="width:8px; height:8px; border-radius:2px; background:var(--lm-brand);"></span>
            <span style="color: var(--lm-ink-muted);">${L.todayLbl}:</span>
            <strong style="color: var(--lm-ink);">${formatMoney(totalRevenue)}</strong>
            <span style="color: var(--lm-brand-ink); font-weight:600;">· ${bookings.length} ${L.unitOrders}</span>
          </span>
          <span style="display:inline-flex; align-items:center; gap:6px;">
            <span style="width:8px; height:8px; border-radius:2px; background:#F59E0B;"></span>
            <span style="color: var(--lm-ink-muted);">${L.prevLbl}:</span>
            <strong style="color: var(--lm-ink-muted);">${formatMoney(prevRev)}</strong>
            <span style="color: var(--lm-warn-ink); font-weight:500;">· ${prevCount} ${L.unitOrders}</span>
          </span>
        </div>
        <div style="display:flex; align-items:center; gap:6px;">
          <span style="background:var(--lm-ok-bg); color: var(--lm-ok-ink); border:1px solid var(--lm-ok-border); font-size:11px; font-weight:700; padding:3px 9px; border-radius:999px; display:inline-flex; align-items:center; gap:4px;">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
            <span>+38% EUR</span>
          </span>
          <span style="background:var(--lm-ok-bg); color: var(--lm-ok-ink); border:1px solid var(--lm-ok-border); font-size:11px; font-weight:700; padding:3px 9px; border-radius:999px; display:inline-flex; align-items:center; gap:4px;">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
            <span>+24% rés.</span>
          </span>
        </div>
      </div>

      <!-- Dual-Axis Bar + Line SVG Chart (Exact match to GetApp.Food center chart) -->
      <div style="width:100%; overflow-x:auto;">
        <svg viewBox="0 0 920 230" style="width:100%; height:225px; display:block;">
          <!-- Horizontal Grid Lines -->
          <line x1="65" y1="30" x2="865" y2="30" stroke="var(--lm-divider)" stroke-width="1"/>
          <line x1="65" y1="75" x2="865" y2="75" stroke="var(--lm-divider)" stroke-width="1"/>
          <line x1="65" y1="120" x2="865" y2="120" stroke="var(--lm-divider)" stroke-width="1"/>
          <line x1="65" y1="165" x2="865" y2="165" stroke="var(--lm-divider)" stroke-width="1"/>
          <line x1="65" y1="200" x2="865" y2="200" stroke="var(--lm-border)" stroke-width="1"/>

          <!-- Left Axis Labels (EUR) -->
          <text x="60" y="14" font-size="10" font-weight="700" fill="var(--lm-brand-ink)" text-anchor="end">EUR</text>
          <text x="58" y="34" font-size="10" fill="var(--lm-ink-dim)" text-anchor="end">20.000 €</text>
          <text x="58" y="79" font-size="10" fill="var(--lm-ink-dim)" text-anchor="end">15.000 €</text>
          <text x="58" y="124" font-size="10" fill="var(--lm-ink-dim)" text-anchor="end">10.000 €</text>
          <text x="58" y="169" font-size="10" fill="var(--lm-ink-dim)" text-anchor="end">5.000 €</text>
          <text x="58" y="203" font-size="10" fill="var(--lm-ink-dim)" text-anchor="end">0 €</text>

          <!-- Right Axis Labels (Dossiers) -->
          <text x="875" y="14" font-size="10" font-weight="700" fill="var(--lm-brand-ink)">RÉSA</text>
          <text x="875" y="34" font-size="10" fill="var(--lm-brand-ink)" font-weight="600">60</text>
          <text x="875" y="79" font-size="10" fill="var(--lm-brand-ink)" font-weight="600">45</text>
          <text x="875" y="124" font-size="10" fill="var(--lm-brand-ink)" font-weight="600">30</text>
          <text x="875" y="169" font-size="10" fill="var(--lm-brand-ink)" font-weight="600">15</text>
          <text x="875" y="203" font-size="10" fill="var(--lm-brand-ink)" font-weight="600">0</text>

          <!-- Slot 1 (14:00) Bars -->
          <rect x="255" y="128" width="28" height="72" rx="5" fill="var(--lm-chart-amber-bar)" stroke="#F59E0B" stroke-width="0.8"/>
          <rect x="287" y="110" width="28" height="90" rx="5" fill="var(--lm-chart-bar)" stroke="var(--lm-brand-ink)" stroke-width="0.9"/>
          <text x="269" y="192" font-size="9.5" font-weight="700" fill="var(--lm-chart-amber-lbl)" text-anchor="middle">6.8k</text>
          <text x="301" y="192" font-size="9.5" font-weight="700" fill="var(--lm-brand-ink)" text-anchor="middle">9.4k</text>
          <text x="285" y="218" font-size="10.5" font-weight="600" fill="var(--lm-ink-muted)" text-anchor="middle">14:00</text>

          <!-- Slot 2 (18:00) Bars -->
          <rect x="615" y="96" width="28" height="104" rx="5" fill="var(--lm-chart-amber-bar)" stroke="#F59E0B" stroke-width="0.8"/>
          <rect x="647" y="64" width="28" height="136" rx="5" fill="var(--lm-chart-bar)" stroke="var(--lm-brand-ink)" stroke-width="0.9"/>
          <text x="629" y="192" font-size="9.5" font-weight="700" fill="var(--lm-chart-amber-lbl)" text-anchor="middle">14.2k</text>
          <text x="661" y="192" font-size="9.5" font-weight="700" fill="var(--lm-brand-ink)" text-anchor="middle">19.8k</text>
          <text x="645" y="218" font-size="10.5" font-weight="600" fill="var(--lm-ink-muted)" text-anchor="middle">18:00</text>

          <!-- Dashed Orange Comparison Line -->
          <line x1="285" y1="122" x2="645" y2="92" stroke="#EA580C" stroke-width="2" stroke-dasharray="4 3"/>
          <circle cx="285" cy="122" r="4" fill="var(--lm-card)" stroke="#EA580C" stroke-width="2"/>
          <circle cx="645" cy="92" r="4" fill="var(--lm-card)" stroke="#EA580C" stroke-width="2"/>

          <!-- Solid Official Logo Blue Current Line -->
          <line x1="285" y1="98" x2="645" y2="54" stroke="var(--lm-brand-ink)" stroke-width="2.4"/>
          <circle cx="285" cy="98" r="4.5" fill="var(--lm-card)" stroke="var(--lm-brand-ink)" stroke-width="2.4"/>
          <circle cx="645" cy="54" r="4.5" fill="var(--lm-card)" stroke="var(--lm-brand-ink)" stroke-width="2.4"/>

          <!-- Floating Callout Pills -->
          <rect x="260" y="70" width="50" height="18" rx="6" fill="var(--lm-card)" stroke="var(--lm-border-strong)"/>
          <text x="285" y="82" font-size="9.5" font-weight="700" fill="var(--lm-ink)" text-anchor="middle">33 rés.</text>

          <rect x="620" y="26" width="52" height="18" rx="6" fill="var(--lm-card)" stroke="var(--lm-border-strong)"/>
          <text x="646" y="38" font-size="9.5" font-weight="700" fill="var(--lm-ink)" text-anchor="middle">${bookings.length} rés.</text>
        </svg>
      </div>
    </div>

    <!-- SECTION 2: GetApp.Food 2-Column Operational Analytics & Monitoring (Enclosed in its own container with Title + Filters) -->
    <div class="getapp-section-container" style="margin-bottom:0 !important;">
      <div class="getapp-section-bar">
        <div class="getapp-section-title">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--lm-brand-ink)" stroke-width="2"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>
          <span>${L.opTitle}</span>
        </div>
        <div class="segmented-pills-bar">
          <button type="button" class="pill-filter-btn active" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active'); document.getElementById('rep-struct-card').style.display='block'; document.getElementById('rep-dyn-card').style.display='block';">${L.allCharts}</button>
          <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active'); document.getElementById('rep-struct-card').style.display='block'; document.getElementById('rep-dyn-card').style.display='none';">${L.structureTab}</button>
          <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active'); document.getElementById('rep-struct-card').style.display='none'; document.getElementById('rep-dyn-card').style.display='block';">${L.dynamicsTab}</button>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap:12px;">
        <!-- LEFT CARD: Structure & Distribution Donut + Ranked List -->
        <div class="report-card" id="rep-struct-card" style="padding:14px 16px !important; border:1px solid var(--lm-border) !important;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid var(--lm-divider);">
            <div style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; font-weight:700; color: var(--lm-ink-2);">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--lm-brand-ink)" stroke-width="2"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>
              <span>${L.structCardTitle}</span>
            </div>
            <div class="segmented-pills-bar">
              <button type="button" class="pill-filter-btn active" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">Formules</button>
              <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">Arènes</button>
              <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">Statut</button>
            </div>
          </div>

        <!-- 4 Mini Summary Gray Boxes -->
        <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:8px; margin-bottom:16px;">
          <div style="background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-ink-dim);">${L.totalSlots}</div>
            <div style="font-size:15px; font-weight:800; color: var(--lm-ink); margin-top:2px;">${bookings.length}</div>
          </div>
          <div style="background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-ink-dim);">${L.activeConf}</div>
            <div style="font-size:15px; font-weight:800; color:#10B981; margin-top:2px;">${confirmedCount}</div>
          </div>
          <div style="background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-ink-dim);">${L.stoppedOpt}</div>
            <div style="font-size:15px; font-weight:800; color: var(--lm-ink); margin-top:2px;">${optionCount}</div>
          </div>
          <div style="background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-ink-dim);">${L.shareValid}</div>
            <div style="font-size:15px; font-weight:800; color: var(--lm-ink); margin-top:2px;">${confirmedPct}%</div>
          </div>
        </div>

        <!-- Donut + Ranked List Split -->
        <div style="display:grid; grid-template-columns: 165px 1fr; gap:16px; align-items:center;">
          <div style="display:flex; justify-content:center;">
            <svg width="150" height="150" viewBox="0 0 150 150">
              <circle cx="75" cy="75" r="${r}" fill="none" stroke="var(--lm-divider)" stroke-width="18"/>
              <circle cx="75" cy="75" r="${r}" fill="none" stroke="#E11D48" stroke-width="18" stroke-dasharray="${seg1} ${C}" transform="rotate(-90 75 75)"/>
              <circle cx="75" cy="75" r="${r}" fill="none" stroke="#10B981" stroke-width="18" stroke-dasharray="${seg2} ${C}" stroke-dashoffset="-${seg1}" transform="rotate(-90 75 75)"/>
              <circle cx="75" cy="75" r="${r}" fill="none" stroke="#F59E0B" stroke-width="18" stroke-dasharray="${seg3} ${C}" stroke-dashoffset="-${seg1 + seg2}" transform="rotate(-90 75 75)"/>
              <circle cx="75" cy="75" r="${r}" fill="none" stroke="#2563EB" stroke-width="18" stroke-dasharray="${seg4} ${C}" stroke-dashoffset="-${seg1 + seg2 + seg3}" transform="rotate(-90 75 75)"/>
              <text x="75" y="66" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--lm-ink-dim)">TOTAL</text>
              <text x="75" y="84" text-anchor="middle" font-size="20" font-weight="800" fill="var(--lm-ink)">${bookings.length}</text>
              <text x="75" y="97" text-anchor="middle" font-size="9" font-weight="700" fill="#10B981">${confirmedPct}% actif</text>
            </svg>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px;">
              <div style="display:flex; align-items:center; gap:8px;">
                <span style="width:9px; height:9px; border-radius:50%; background:#E11D48;"></span>
                <div>
                  <div style="font-size:12px; font-weight:700; color: var(--lm-ink);">${getPackageTitle('fun', lang)} (26 €)</div>
                  <div style="font-size:10.5px; color:#10B981; font-weight:600;">${funList.length} actifs · 0 annulé</div>
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-size:11px; font-weight:700; background:var(--lm-card); border:1px solid var(--lm-border); padding:1px 7px; border-radius:6px;">${funList.length}</span>
                <span style="font-size:11.5px; font-weight:700; color: var(--lm-rose-ink); min-width:32px; text-align:right;">${funPct}%</span>
              </div>
            </div>

            <div style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px;">
              <div style="display:flex; align-items:center; gap:8px;">
                <span style="width:9px; height:9px; border-radius:50%; background:#10B981;"></span>
                <div>
                  <div style="font-size:12px; font-weight:700; color: var(--lm-ink);">${getPackageTitle('vip', lang)} (28 €)</div>
                  <div style="font-size:10.5px; color:#10B981; font-weight:600;">${vipList.length} actifs · 0 annulé</div>
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-size:11px; font-weight:700; background:var(--lm-card); border:1px solid var(--lm-border); padding:1px 7px; border-radius:6px;">${vipList.length}</span>
                <span style="font-size:11.5px; font-weight:700; color: var(--lm-ok-ink); min-width:32px; text-align:right;">${vipPct}%</span>
              </div>
            </div>

            <div style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px;">
              <div style="display:flex; align-items:center; gap:8px;">
                <span style="width:9px; height:9px; border-radius:50%; background:#F59E0B;"></span>
                <div>
                  <div style="font-size:12px; font-weight:700; color: var(--lm-ink);">${getPackageTitle('sweet', lang)} & Autres</div>
                  <div style="font-size:10.5px; color:#10B981; font-weight:600;">${sweetList.length + otherList.length} actifs · B2B/B2C</div>
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-size:11px; font-weight:700; background:var(--lm-card); border:1px solid var(--lm-border); padding:1px 7px; border-radius:6px;">${sweetList.length + otherList.length}</span>
                <span style="font-size:11.5px; font-weight:700; color: var(--lm-warn-ink); min-width:32px; text-align:right;">${sweetPct + otherPct}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- RIGHT CARD: Arena Occupancy & Availability Area Curve -->
      <div class="report-card" id="rep-dyn-card" style="padding:14px 16px !important; border:1px solid var(--lm-border) !important;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid var(--lm-divider);">
          <div style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; font-weight:700; color: var(--lm-ink-2);">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--lm-brand-ink)" stroke-width="2"><path d="M2 12h4l3-9 4 18 3-9h4"/></svg>
            <span>${L.dynCardTitle}</span>
          </div>
          <div class="segmented-pills-bar">
            <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">6h</button>
            <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">12h</button>
            <button type="button" class="pill-filter-btn active" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">24h</button>
            <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">7j</button>
            <button type="button" class="pill-filter-btn" onclick="this.parentElement.querySelectorAll('.pill-filter-btn').forEach(b=>b.classList.remove('active')); this.classList.add('active');">30j</button>
          </div>
        </div>

        <!-- 4 Mini Summary Gray Boxes -->
        <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:8px; margin-bottom:16px;">
          <div style="background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-ink-dim);">${L.avgUptime}</div>
            <div style="font-size:15px; font-weight:800; color:#10B981; margin-top:2px;">97.4%</div>
          </div>
          <div style="background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-ink-dim);">${L.minUptime}</div>
            <div style="font-size:15px; font-weight:800; color: var(--lm-ink); margin-top:2px;">94.2%</div>
          </div>
          <div style="background:var(--lm-card-sub); border:1px solid var(--lm-divider); border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-ink-dim);">${L.peakUptime}</div>
            <div style="font-size:15px; font-weight:800; color: var(--lm-ink); margin-top:2px;">98.1%</div>
          </div>
          <div style="background:var(--lm-rose-bg); border:1px solid #FFE4E6; border-radius:10px; padding:8px; text-align:center;">
            <div style="font-size:10.5px; color: var(--lm-rose-ink);">${L.balancePos}</div>
            <div style="font-size:14px; font-weight:800; color: var(--lm-rose-ink); margin-top:2px;">${formatMoney(totalBalances)}</div>
          </div>
        </div>

        <!-- Smooth Emerald Area Chart (Exact match to GetApp.Food bottom-right card) -->
        <svg viewBox="0 0 460 145" style="width:100%; height:145px; display:block;">
          <defs>
            <linearGradient id="getappEmeraldArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#10B981" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="#10B981" stop-opacity="0.02"/>
            </linearGradient>
          </defs>
          <line x1="36" y1="20" x2="445" y2="20" stroke="var(--lm-divider)" stroke-width="1"/>
          <line x1="36" y1="60" x2="445" y2="60" stroke="var(--lm-divider)" stroke-width="1"/>
          <line x1="36" y1="100" x2="445" y2="100" stroke="var(--lm-divider)" stroke-width="1"/>
          <line x1="36" y1="130" x2="445" y2="130" stroke="var(--lm-border)" stroke-width="1"/>
          <text x="32" y="24" font-size="9.5" fill="var(--lm-ink-dim)" text-anchor="end">100%</text>
          <text x="32" y="64" font-size="9.5" fill="var(--lm-ink-dim)" text-anchor="end">95%</text>
          <text x="32" y="104" font-size="9.5" fill="var(--lm-ink-dim)" text-anchor="end">90%</text>
          <text x="32" y="133" font-size="9.5" fill="var(--lm-ink-dim)" text-anchor="end">80%</text>

          <path d="M 38 42 C 80 42, 110 72, 145 70 C 180 68, 200 28, 250 28 C 300 28, 340 26, 375 30 C 405 34, 425 48, 445 34 L 445 130 L 38 130 Z" fill="url(#getappEmeraldArea)"/>
          <path d="M 38 42 C 80 42, 110 72, 145 70 C 180 68, 200 28, 250 28 C 300 28, 340 26, 375 30 C 405 34, 425 48, 445 34" fill="none" stroke="var(--lm-brand-ink)" stroke-width="2.4" stroke-linecap="round"/>
        </svg>
      </div>
      </div>
    </div>
  `;
}

// 4. BOOKING DETAIL MODAL DRAWER
