// Laser Magic - Back-Office Pro Coordinator (Vilvoorde / Brussels)
// Orchestrates modular tabs, auth, theme, Brussels clock & live KPI strips.
import { t, getLang, setLang, formatMoney } from './i18n.js';
import { store, getLocalTodayDateStr } from './store.js';
import { closeBarPosModal } from './barPos.js';
import { initAdminAuthGate } from './adminAuth.js';
import { adminState, adminCallbacks, formatBirthDate, showAdminToast } from './adminState.js';
import { renderTimeline } from './adminTimeline.js';
import { getFilteredBookings, renderBookingsTable } from './adminBookings.js';
import { renderKitchenView } from './adminKitchen.js';
import { renderClientsView, setupClientsToolbar, setupTableQrsModal } from './adminClients.js';
import { getFilteredReportsBookings, renderReportsView } from './adminReports.js';
import { setupEmbedTab } from './adminIntegrations.js';
import { openBookingDetailModal, setupQuickBookingModal, openQuickBookingModal } from './adminModals.js';
import { applyTenantTheme, getLegalConfig } from './legalConfig.js';
import { openAppleDatePicker } from './appleDatePicker.js';

export { formatBirthDate, showAdminToast, renderClientsView, setupTableQrsModal };

adminCallbacks.renderKPIs = renderKPIs;
adminCallbacks.renderAllViews = renderAllViews;
adminCallbacks.renderTimeline = renderTimeline;
adminCallbacks.renderBookingsTable = renderBookingsTable;
adminCallbacks.renderClientsView = renderClientsView;
adminCallbacks.renderReportsView = renderReportsView;
adminCallbacks.renderKitchenView = renderKitchenView;
adminCallbacks.setupEmbedTab = setupEmbedTab;
adminCallbacks.openBookingDetailModal = openBookingDetailModal;
adminCallbacks.openQuickBookingModal = openQuickBookingModal;

export function initAdmin() {
  applyTenantTheme(getLegalConfig().brandPrimaryHex, getLegalConfig().brandSecondaryHex);
  if (typeof window !== 'undefined') window.__applyTenantTheme = applyTenantTheme;
  initAdminAuthGate({
    onAuthenticated: () => {
      renderAllViews();
      showAdminToast('Session Staff Laser Magic ouverte.');
    }
  });
  setupNavbar();
  setupBrusselsClock();
  setupStoreSubscription();
  setupQuickBookingModal();
  setupClientsToolbar();
  setupTableQrsModal();

  // Sync active language buttons to getLang()
  const activeLang = getLang();
  document.querySelectorAll('.lang-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.lang === activeLang);
  });

  const urlParams = new URLSearchParams(window.location.search);
  const savedTab = localStorage.getItem('laser_admin_active_tab');
  const requestedTab = urlParams.get('tab') || savedTab;
  if (requestedTab && ['reports', 'timeline', 'bookings', 'clients', 'kitchen', 'embed'].includes(requestedTab)) {
    switchTab(requestedTab);
  } else {
    switchTab('reports');
  }

  renderAllViews();
}

function setupNavbar() {
  // Navigation tabs in sidebar
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const tab = e.currentTarget.dataset.tab;
      switchTab(tab);
    });
  });

  // Language selector buttons
  document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const lang = e.currentTarget.dataset.lang;
      setLang(lang);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('laser_magic_lang', lang);
        localStorage.setItem('laser_admin_lang', lang);
      }
      document.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll(`.lang-btn[data-lang="${lang}"]`).forEach(b => b.classList.add('active'));
      const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(currentTheme);
      renderAllViews();
    });
  });

  // Theme toggle button
  setupThemeToggle();

  // Quick booking button
  document.querySelectorAll('.btn-open-quick-booking, #btn-new-phone-booking').forEach(btn => {
    btn.addEventListener('click', () => {
      openQuickBookingModal();
    });
  });

  // Bar POS Modal Close handlers
  const closeBarPosBtn = document.getElementById('btn-close-bar-pos');
  const barPosModal = document.getElementById('bar-pos-modal');
  if (closeBarPosBtn) closeBarPosBtn.onclick = () => closeBarPosModal();
  if (barPosModal) {
    barPosModal.addEventListener('click', (e) => {
      if (e.target === barPosModal) closeBarPosModal();
    });
  }
}

function getSystemColorScheme() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function resolveEffectiveTheme() {
  const stored = localStorage.getItem('laser_admin_theme');
  if (stored === 'light' || stored === 'dark') return stored;
  return getSystemColorScheme();
}

function setupThemeToggle() {
  applyTheme(resolveEffectiveTheme(), localStorage.getItem('laser_admin_theme'));

  const btn = document.getElementById('btn-theme-toggle');
  if (btn) {
    btn.onclick = () => {
      const currentRendered = resolveEffectiveTheme();
      const target = currentRendered === 'dark' ? 'light' : 'dark';
      const systemPref = getSystemColorScheme();

      if (target === systemPref) {
        // Returning to OS default removes manual override rather than pinning it
        localStorage.removeItem('laser_admin_theme');
        applyTheme(target, null);
      } else {
        localStorage.setItem('laser_admin_theme', target);
        applyTheme(target, target);
      }
    };
  }

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleOsChange = (e) => {
      const stored = localStorage.getItem('laser_admin_theme');
      if (stored !== 'light' && stored !== 'dark') {
        applyTheme(e.matches ? 'dark' : 'light', null);
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', handleOsChange);
    else if (mq.addListener) mq.addListener(handleOsChange);
  }

  window.addEventListener('storage', (e) => {
    if (e.key === 'laser_admin_theme') {
      applyTheme(resolveEffectiveTheme(), e.newValue);
    }
  });
}

function applyTheme(theme, storedOverride = localStorage.getItem('laser_admin_theme')) {
  const validOverride = storedOverride === 'light' || storedOverride === 'dark';
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = validOverride ? storedOverride : 'light dark';
  }
  document.documentElement.setAttribute('data-theme', theme);
  const textEl = document.getElementById('theme-text-val');
  if (textEl) {
    textEl.textContent = theme === 'light' ? t('themeModeDark') : t('themeModeLight');
  }
  const btn = document.getElementById('btn-theme-toggle');
  if (btn) {
    btn.setAttribute('aria-pressed', String(theme === 'dark'));
    btn.setAttribute('aria-label', theme === 'dark' ? t('themeModeLight') : t('themeModeDark'));
  }
}

function switchTab(tabId) {
  adminState.activeTab = tabId;
  localStorage.setItem('laser_admin_active_tab', tabId);
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tabId);
    window.history.replaceState({ tab: tabId }, '', url.toString());
  } catch (e) {}

  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.tab === tabId);
  });

  document.querySelectorAll('.tab-view').forEach(view => {
    view.classList.toggle('active', view.id === `tab-${tabId}`);
  });

  // Dynamic Topbar Header Titles & Subtitles
  const titles = {
    reports: {
      title: t('topbarReportsTitle'),
      sub: t('topbarReportsSub')
    },
    timeline: {
      title: t('topbarTimelineTitle'),
      sub: t('topbarTimelineSub')
    },
    bookings: {
      title: t('topbarBookingsTitle'),
      sub: t('topbarBookingsSub')
    },
    kitchen: {
      title: t('topbarKitchenTitle'),
      sub: t('topbarKitchenSub')
    },
    clients: {
      title: t('topbarClientsTitle'),
      sub: t('topbarClientsSub')
    },
    embed: {
      title: t('topbarEmbedTitle'),
      sub: t('topbarEmbedSub')
    }
  };

  const currentInfo = titles[tabId] || titles.reports;
  const titleEl = document.getElementById('topbar-title');
  const subEl = document.getElementById('topbar-sub');
  if (titleEl) titleEl.textContent = currentInfo.title;
  if (subEl) subEl.textContent = currentInfo.sub;

  // Update sidebar bookings count badge
  const countBadge = document.getElementById('sidebar-bookings-count');
  if (countBadge) {
    const today = getLocalTodayDateStr();
    const todayCount = store.getAll().filter(b => b.date === today && b.status !== 'cancelled').length;
    countBadge.textContent = todayCount;
  }

  // Update sidebar clients count badge
  const clientsBadge = document.getElementById('sidebar-clients-count');
  if (clientsBadge) {
    clientsBadge.textContent = store.getClients().length;
  }

  if (tabId === 'timeline') renderTimeline();
  if (tabId === 'bookings') renderBookingsTable();
  if (tabId === 'clients') renderClientsView();
  if (tabId === 'reports') renderReportsView();
  if (tabId === 'kitchen') renderKitchenView();
  if (tabId === 'embed') setupEmbedTab();
  renderKPIs();
}

function setupBrusselsClock() {
  const clockEl = document.getElementById('brussels-clock-val');
  if (!clockEl) return;

  function update() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('fr-BE', { timeZone: 'Europe/Brussels', hour12: false });
    clockEl.textContent = `Brussels: ${timeStr} CET`;
  }
  update();
  setInterval(update, 1000);
}

function updateCloudSyncIndicator() {
  const el = document.getElementById('cloud-sync-indicator');
  const textEl = document.getElementById('cloud-sync-text');
  if (!el || !textEl) return;

  if (store.isCloudConnected()) {
    const status = store.cloudSyncStatus;
    if (status === 'connected') {
      el.className = 'cloud-sync-badge status-connected';
      textEl.textContent = 'Supabase Live';
      el.title = 'Bază de date Supabase sincronizată în timp real';
    } else if (status === 'error') {
      el.className = 'cloud-sync-badge status-warning';
      textEl.textContent = 'Supabase Sync Warning';
      el.title = 'A apărut o problemă la sincronizarea Supabase';
    } else {
      el.className = 'cloud-sync-badge status-connecting';
      textEl.textContent = 'Supabase Connecting...';
      el.title = 'Conectare la Supabase...';
    }
  } else {
    el.className = 'cloud-sync-badge status-local';
    textEl.textContent = 'Mode Local (Demo)';
    el.title = 'Date stocate local în browser. Adăugați VITE_SUPABASE_URL în .env sau Netlify pentru sincronizare cloud.';
  }
}

function setupStoreSubscription() {
  updateCloudSyncIndicator();
  store.subscribe(() => {
    updateCloudSyncIndicator();
    renderKPIs();
    if (adminState.activeTab === 'timeline') renderTimeline();
    if (adminState.activeTab === 'bookings') renderBookingsTable();
    if (adminState.activeTab === 'clients') renderClientsView();
    if (adminState.activeTab === 'reports') renderReportsView();
    if (adminState.activeTab === 'kitchen') renderKitchenView();
  });
}


function renderAllViews() {
  // Update localized text for elements with data-i18n
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    el.textContent = t(key);
  });

  // Update localized placeholders
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.dataset.i18nPlaceholder;
    el.placeholder = t(key);
  });

  // Update localized titles
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.dataset.i18nTitle;
    el.title = t(key);
  });

  // Re-sync topbar title & sub for the active tab in the selected language
  const titles = {
    reports: { title: t('topbarReportsTitle'), sub: t('topbarReportsSub') },
    timeline: { title: t('topbarTimelineTitle'), sub: t('topbarTimelineSub') },
    bookings: { title: t('topbarBookingsTitle'), sub: t('topbarBookingsSub') },
    clients: { title: t('topbarClientsTitle'), sub: t('topbarClientsSub') },
    kitchen: { title: t('topbarKitchenTitle'), sub: t('topbarKitchenSub') },
    embed: { title: t('topbarEmbedTitle'), sub: t('topbarEmbedSub') }
  };
  const currentInfo = titles[adminState.activeTab] || titles.reports;
  const titleEl = document.getElementById('topbar-title');
  const subEl = document.getElementById('topbar-sub');
  if (titleEl) titleEl.textContent = currentInfo.title;
  if (subEl) subEl.textContent = currentInfo.sub;

  const clientsBadge = document.getElementById('sidebar-clients-count');
  if (clientsBadge) {
    clientsBadge.textContent = store.getClients().length;
  }

  if (typeof window.localizeQuickBookingModal === 'function') {
    window.localizeQuickBookingModal();
  }

  renderKPIs();
  renderTimeline();
  renderBookingsTable();
  renderClientsView();
  renderReportsView();
  renderKitchenView();
  setupEmbedTab();
}

// Render Top KPI Cards (Exact GetApp.Food 2-Strip Anatomy)
function renderKPIs() {
  const allBookings = store.getAll();
  const todayStr = getLocalTodayDateStr();
  let activeBookings = [];
  let periodContext = 'all';

  if (adminState.activeTab === 'bookings') {
    activeBookings = getFilteredBookings();
    periodContext = adminState.currentFilter;
  } else if (adminState.activeTab === 'reports') {
    activeBookings = getFilteredReportsBookings();
    periodContext = adminState.currentReportsPeriod;
  } else if (adminState.activeTab === 'timeline' || adminState.activeTab === 'kitchen') {
    activeBookings = store.getBookingsByDate(adminState.selectedDate);
    periodContext = (adminState.selectedDate === todayStr) ? 'today' : 'custom_date';
  } else {
    activeBookings = allBookings;
    periodContext = 'all';
  }

  const validBookings = activeBookings.filter(b => b.status !== 'cancelled');
  const count = validBookings.length;
  const players = validBookings.reduce((sum, b) => sum + (b.players || 0), 0);
  const revenue = validBookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);
  const deposits = validBookings.reduce((sum, b) => sum + (b.depositPaid || 0), 0);
  const balances = validBookings.reduce((sum, b) => sum + (b.balanceDue || 0), 0);
  const avgTicket = count > 0 ? (revenue / count) : 0;

  const lang = getLang() || 'fr';
  const strip1Container = document.getElementById('strip1-container');
  const strip2Container = document.getElementById('strip2-container');

  // Show Strip 1 container (Title + 44/44 badge + 5 Arena cards) only on Dashboard ('reports').
  // Show Strip 2 container (Title + Date pill + Period filter pills + 4 KPI cards) together on Dashboard ('reports'), Planning ('timeline'), and Bookings ('bookings').
  // Hide both global containers on Clients ('clients'), Kitchen ('kitchen'), and Settings ('embed') which have their own dedicated enclosed section containers.
  if (strip1Container) strip1Container.style.display = adminState.activeTab === 'reports' ? 'block' : 'none';
  if (strip2Container) strip2Container.style.display = ['reports', 'timeline', 'bookings'].includes(adminState.activeTab) ? 'block' : 'none';

  const strip1Title = document.getElementById('strip1-title');
  const strip1Badge = document.getElementById('strip1-badge');
  const strip2Title = document.getElementById('strip2-title');
  const strip2DateText = document.getElementById('strip2-date-text');
  const syncTimeEl = document.getElementById('workspace-sync-time');

  if (strip1Title) {
    strip1Title.textContent = lang === 'nl' ? "Status Arena's & Infrastructuur" : (lang === 'en' ? 'Arena & Infrastructure Status' : 'État des Arènes & Infrastructure');
  }
  if (strip1Badge) {
    strip1Badge.textContent = lang === 'nl' ? '44/44 online' : (lang === 'en' ? '44/44 online' : '44/44 en ligne');
  }
  if (strip2Title) {
    strip2Title.textContent = lang === 'nl' ? 'Overzicht Boekingen & Kanalen' : (lang === 'en' ? 'Bookings & Channels Summary' : 'Synthèse des Réservations & Canaux');
  }
  if (strip2DateText) {
    strip2DateText.textContent = adminState.selectedDate || todayStr;
  }
  syncStrip2DateFilterUi();
  if (syncTimeEl) {
    const nowTime = new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    syncTimeEl.textContent = `${lang === 'nl' ? 'Gesynchroniseerd' : (lang === 'en' ? 'Synced' : 'Synchronisé')}: ${nowTime}`;
  }

  document.querySelectorAll('.st-online-lbl').forEach(el => {
    el.textContent = lang === 'nl' ? 'Online' : (lang === 'en' ? 'Online' : 'En ligne');
  });

  const uBookings = document.getElementById('kpi-unit-bookings');
  const uPlayers = document.getElementById('kpi-unit-players');
  const uPending = document.getElementById('kpi-unit-pending');
  if (uBookings) uBookings.textContent = lang === 'nl' ? 'dossiers' : (lang === 'en' ? 'bookings' : 'dossiers');
  if (uPlayers) uPlayers.textContent = lang === 'nl' ? 'spelers' : (lang === 'en' ? 'players' : 'joueurs');
  if (uPending) uPending.textContent = lang === 'nl' ? '/ dossier' : (lang === 'en' ? '/ booking' : '/ dossier');

  const bVal = document.getElementById('kpi-today-bookings');
  const pVal = document.getElementById('kpi-today-players');
  const rVal = document.getElementById('kpi-today-revenue');
  const peVal = document.getElementById('kpi-pending-approvals');

  const bSubEl = bVal?.closest('.kpi-card')?.querySelector('.kpi-sub');
  const pSubEl = pVal?.closest('.kpi-card')?.querySelector('.kpi-sub');
  const rSubEl = document.getElementById('kpi-sub-revenue');
  const peSubEl = document.getElementById('kpi-sub-pending');

  if (bVal) bVal.textContent = count;
  if (bSubEl) {
    bSubEl.innerHTML = `<span style="color: var(--lm-ok-ink); font-weight:700;">${formatMoney(revenue)}</span> · ${t('kpiDepositsLabel')}: ${formatMoney(deposits)}`;
  }

  if (pVal) pVal.textContent = players;
  if (pSubEl) {
    const jCount = validBookings.filter(b => b.arena === 'jungle' || !b.arena).length;
    const pCount = validBookings.filter(b => b.arena === 'prison').length;
    pSubEl.innerHTML = `Jungle: <strong>${jCount}</strong> · Prison: <strong>${pCount}</strong>`;
  }

  if (rVal) {
    rVal.textContent = formatMoney(revenue);
    if (rSubEl) {
      rSubEl.innerHTML = `${t('kpiDepositsLabel')}: <strong>${formatMoney(deposits)}</strong> · ${t('kpiBalanceLabel')}: <strong>${formatMoney(balances)}</strong>`;
    }
  }

  if (peVal) {
    peVal.textContent = formatMoney(Math.round(avgTicket));
    if (peSubEl) {
      peSubEl.innerHTML = `Top: <span style="color: var(--lm-brand-ink); font-weight:700;">Formule Fun (26 €)</span>`;
    }
  }
}

function applyStrip2DateSelection(picked) {
  const clean = String(picked || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return;
  adminState.selectedDate = clean;

  if (adminState.activeTab === 'reports') {
    adminState.currentReportsPeriod = 'date';
  } else if (adminState.activeTab === 'bookings') {
    adminState.currentFilter = 'date';
    adminState.bookingsCurrentPage = 1;
  } else {
    adminState.currentReportsPeriod = 'date';
  }
  renderAllViews();
}

function clearStrip2DateFilter() {
  adminState.currentReportsPeriod = 'all';
  if (adminState.currentFilter === 'date') {
    adminState.currentFilter = 'all';
    adminState.bookingsCurrentPage = 1;
  }
  renderAllViews();
}

function setupStrip2DateFilter() {
  const dateInput = document.getElementById('strip2-date-input');
  const datePill = document.getElementById('strip2-date-pill');
  const clearBtn = document.getElementById('strip2-date-clear');

  if (datePill && !datePill._bound) {
    datePill._bound = true;
    datePill.addEventListener('click', (e) => {
      e.preventDefault();
      const todayIso = getLocalTodayDateStr();
      openAppleDatePicker({
        anchorEl: datePill,
        value: adminState.selectedDate || todayIso,
        todayIso,
        getDayCount: (iso) => store.getBookingsByDate(iso).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired').length,
        onSelect: applyStrip2DateSelection,
        onClear: clearStrip2DateFilter
      });
    });
  }

  if (dateInput && !dateInput._bound) {
    dateInput._bound = true;
    dateInput.addEventListener('change', (e) => {
      applyStrip2DateSelection(e.target.value);
    });
  }

  if (clearBtn && !clearBtn._bound) {
    clearBtn._bound = true;
    clearBtn.addEventListener('click', clearStrip2DateFilter);
  }
}

function syncStrip2DateFilterUi() {
  const todayStr = getLocalTodayDateStr();
  const dateVal = adminState.selectedDate || todayStr;
  const dateInput = document.getElementById('strip2-date-input');
  const datePill = document.getElementById('strip2-date-pill');
  const clearBtn = document.getElementById('strip2-date-clear');
  const timelinePicker = document.getElementById('timeline-date-picker');
  const kitchenPicker = document.getElementById('kitchen-date-picker');

  if (dateInput && dateInput.value !== dateVal) dateInput.value = dateVal;
  if (timelinePicker && timelinePicker.value !== dateVal) timelinePicker.value = dateVal;
  if (kitchenPicker && kitchenPicker.value !== dateVal) kitchenPicker.value = dateVal;

  const isDateActive =
    (adminState.activeTab === 'reports' && adminState.currentReportsPeriod === 'date') ||
    (adminState.activeTab === 'bookings' && adminState.currentFilter === 'date');

  if (datePill) datePill.classList.toggle('active', isDateActive);
  if (clearBtn) clearBtn.hidden = !isDateActive;
  setupStrip2DateFilter();
}

