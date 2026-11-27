// Shared UI state & cross-module callback registry for Admin Back-Office
import { store, getLocalTodayDateStr } from './store.js';

export const adminState = {
  activeTab: 'reports',
  currentFilter: 'all',
  searchQuery: '',
  selectedDate: getLocalTodayDateStr(),
  selectedBookingIds: new Set(),
  bookingsCurrentPage: 1,
  bookingsPageSize: 25,
  currentReportsPeriod: 'all'
};

export const adminCallbacks = {
  renderKPIs: () => {},
  renderAllViews: () => {},
  renderTimeline: () => {},
  renderBookingsTable: () => {},
  renderClientsView: () => {},
  renderReportsView: () => {},
  renderKitchenView: () => {},
  setupEmbedTab: () => {},
  openBookingDetailModal: () => {},
  openQuickBookingModal: () => {}
};

export function formatBirthDate(dobStr) {
  if (!dobStr) return '';
  const parts = dobStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dobStr;
}

export function showAdminToast(message, type = 'success') {
  const toast = document.getElementById('admin-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.style.background = type === 'error' ? '#DC2626' : '#2563EB';
  toast.style.color = '#FFFFFF';
  toast.style.display = 'block';
  toast.style.animation = 'fadeInUp 0.25s ease-out';
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.style.display = 'none';
  }, 3500);
}

if (typeof window !== 'undefined') {
  window.showAdminToast = showAdminToast;
  window.store = store;
}
