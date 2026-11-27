// Apple Tahoe (macOS HIG) Liquid Glass Date Picker Popover
// Grounded in apple-design-skill (pickers.md, popovers.md, liquid-glass.md),
// apple-tahoe-tenant-design (--tenant-accent), and modern-web-guidance (popover="auto" & spatial grid nav).

import { getLang } from './i18n.js';

const PICKER_I18N = {
  fr: {
    months: ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'],
    weekdays: ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'],
    today: "Aujourd'hui",
    clear: 'Effacer',
    prevMonth: 'Mois précédent',
    nextMonth: 'Mois suivant',
    dialogLabel: 'Sélecteur de date',
    bookingsHint: 'réservation(s)'
  },
  nl: {
    months: ['Januari', 'Februari', 'Maart', 'April', 'Mei', 'Juni', 'Juli', 'Augustus', 'September', 'Oktober', 'November', 'December'],
    weekdays: ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'],
    today: 'Vandaag',
    clear: 'Wissen',
    prevMonth: 'Vorige maand',
    nextMonth: 'Volgende maand',
    dialogLabel: 'Datumkiezer',
    bookingsHint: 'boeking(en)'
  },
  en: {
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    today: 'Today',
    clear: 'Clear',
    prevMonth: 'Previous month',
    nextMonth: 'Next month',
    dialogLabel: 'Date picker',
    bookingsHint: 'booking(s)'
  }
};

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(year, month1to12, day) {
  return `${year}-${pad2(month1to12)}-${pad2(day)}`;
}

export function parseIsoParts(isoStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoStr || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function shiftYearMonth(year, month1to12, deltaMonths) {
  const idx = year * 12 + (month1to12 - 1) + deltaMonths;
  const nextYear = Math.floor(idx / 12);
  const nextMonth = ((idx % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

/**
 * Pure calendar matrix (Monday-first 42 cells = 6 weeks x 7 days, UTC-safe zero timezone drift)
 */
export function buildCalendarMonthGrid(year, month1to12) {
  const firstUtc = new Date(Date.UTC(year, month1to12 - 1, 1));
  const jsDay = firstUtc.getUTCDay(); // 0=Sun..6=Sat
  const mondayOffset = (jsDay + 6) % 7; // 0=Mon..6=Sun
  const startMs = Date.UTC(year, month1to12 - 1, 1 - mondayOffset);

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startMs + i * 86400000);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    cells.push({
      iso: formatIsoDate(y, m, day),
      year: y,
      month: m,
      day,
      inMonth: y === year && m === month1to12
    });
  }
  return cells;
}

export function getPickerDict(lang) {
  const l = ['fr', 'nl', 'en'].includes(lang) ? lang : 'fr';
  return PICKER_I18N[l];
}

let activeSession = null;
let outsideBound = false;

function ensureStylesAndContainer() {
  if (typeof document === 'undefined') return null;
  if (!document.getElementById('apple-date-popover-styles')) {
    const style = document.createElement('style');
    style.id = 'apple-date-popover-styles';
    style.textContent = `
      .apple-date-popover {
        position: fixed;
        inset: auto;
        margin: 0;
        width: 288px;
        max-width: calc(100vw - 16px);
        padding: 14px;
        border-radius: 18px;
        background: var(--ui-glass-popover, rgba(255, 255, 255, 0.86));
        color: var(--lm-ink, #1D1D1F);
        border: 0.5px solid var(--ui-glass-border, rgba(0, 0, 0, 0.095));
        backdrop-filter: blur(32px) saturate(190%);
        -webkit-backdrop-filter: blur(32px) saturate(190%);
        box-shadow:
          0 0 0 0.5px rgba(0, 0, 0, 0.08),
          0 16px 40px -10px rgba(0, 0, 0, 0.22),
          inset 0 1px 0 rgba(255, 255, 255, 0.72);
        font-family: var(--font-system, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif);
        z-index: 9995;
        display: none;
        box-sizing: border-box;
      }
      :root[data-theme="dark"] .apple-date-popover,
      html.dark .apple-date-popover {
        background: var(--ui-glass-popover, rgba(28, 28, 30, 0.90));
        color: var(--lm-ink, #F5F5F7);
        border-color: var(--ui-glass-border, rgba(255, 255, 255, 0.13));
        box-shadow:
          0 0 0 0.5px rgba(255, 255, 255, 0.12),
          0 20px 44px -8px rgba(0, 0, 0, 0.65),
          inset 0 1px 0 rgba(255, 255, 255, 0.10);
      }
      .apple-date-popover:popover-open,
      .apple-date-popover.is-open {
        display: block;
      }
      .apple-date-popover::backdrop {
        background: transparent;
      }
      @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
        .apple-date-popover {
          backdrop-filter: none;
          -webkit-backdrop-filter: none;
          background: var(--lm-card, #FFFFFF);
          border: 1px solid var(--lm-border-strong, rgba(0, 0, 0, 0.24));
        }
        :root[data-theme="dark"] .apple-date-popover,
        html.dark .apple-date-popover {
          background: var(--lm-card, #1C1C1E);
          border-color: rgba(255, 255, 255, 0.28);
        }
      }
      .adp-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin-bottom: 10px;
      }
      .adp-month-label {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--lm-ink, #1D1D1F);
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .adp-year-select {
        appearance: none;
        background: transparent;
        border: none;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--lm-ink, #1D1D1F);
        cursor: pointer;
        padding: 2px 4px;
        border-radius: 6px;
      }
      .adp-year-select:hover {
        background: var(--lm-hover-tint, rgba(0, 0, 0, 0.06));
      }
      .adp-nav-group {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .adp-nav-btn {
        width: 34px;
        height: 34px;
        min-height: 34px;
        border-radius: 50%;
        border: 1px solid var(--lm-border, rgba(0, 0, 0, 0.1));
        background: var(--lm-card-sub, rgba(0, 0, 0, 0.04));
        color: var(--lm-ink, #1D1D1F);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        font-size: 13px;
      }
      .adp-nav-btn:hover {
        background: var(--lm-hover-tint, rgba(0, 0, 0, 0.08));
      }
      .adp-weekdays {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
        margin-bottom: 4px;
        text-align: center;
        font-size: 11px;
        font-weight: 600;
        color: var(--lm-ink-dim, #6E6E73);
      }
      .adp-grid {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .adp-week-row {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
      }
      .adp-day-btn {
        position: relative;
        width: 34px;
        height: 34px;
        min-height: 34px;
        margin: 0 auto;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--lm-ink, #1D1D1F);
        font-size: 12.5px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
      }
      .adp-day-btn.is-outside {
        color: var(--lm-ink-dim, #8E8E93);
        opacity: 0.48;
      }
      .adp-day-btn:hover:not(.is-selected) {
        background: var(--lm-hover-tint, rgba(0, 0, 0, 0.07));
      }
      .adp-day-btn.is-today:not(.is-selected) {
        box-shadow: inset 0 0 0 1.5px var(--tenant-accent, #18181B);
        color: var(--lm-brand-ink, var(--tenant-accent, #18181B));
        font-weight: 700;
      }
      .adp-day-btn.is-selected {
        background: var(--tenant-accent, #18181B);
        color: var(--tenant-accent-fg, #FFFFFF);
        font-weight: 700;
        box-shadow: 0 2px 8px color-mix(in oklch, var(--tenant-accent, #18181B) 34%, transparent);
      }
      .adp-day-btn:focus-visible {
        outline: 2px solid var(--tenant-accent, #18181B);
        outline-offset: 2px;
      }
      .adp-dot {
        width: 4px;
        height: 4px;
        border-radius: 50%;
        background: var(--tenant-accent, #18181B);
        position: absolute;
        bottom: 3px;
      }
      .adp-day-btn.is-selected .adp-dot {
        background: var(--tenant-accent-fg, #FFFFFF);
      }
      .adp-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--lm-divider, rgba(0, 0, 0, 0.08));
      }
      .adp-footer-btn {
        height: 34px;
        min-height: 34px;
        padding: 0 14px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
      }
      .adp-footer-btn.secondary {
        background: var(--lm-card-sub, rgba(0, 0, 0, 0.05));
        color: var(--lm-ink-muted, #48484A);
        border: 1px solid var(--lm-border-strong, rgba(0, 0, 0, 0.14));
      }
      .adp-footer-btn.primary {
        background: var(--lm-brand-soft, color-mix(in oklch, var(--tenant-accent, #18181B) 10%, transparent));
        color: var(--lm-brand-ink, var(--tenant-accent, #18181B));
        border: 1px solid var(--lm-brand-border, color-mix(in oklch, var(--tenant-accent, #18181B) 28%, transparent));
      }
      [data-apple-date-input] {
        cursor: pointer;
        font-variant-numeric: tabular-nums;
      }
    `;
    document.head.appendChild(style);
  }

  let pop = document.getElementById('apple-date-popover');
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'apple-date-popover';
    pop.className = 'apple-date-popover';
    pop.setAttribute('popover', 'auto');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    document.body.appendChild(pop);

    pop.addEventListener('toggle', (ev) => {
      if (ev.newState === 'closed' && activeSession) {
        const anchor = activeSession.anchorEl;
        if (anchor) anchor.setAttribute('aria-expanded', 'false');
        activeSession = null;
      }
    });
  }

  if (!outsideBound) {
    outsideBound = true;
    document.addEventListener('pointerdown', (ev) => {
      if (!activeSession) return;
      if (pop.matches(':popover-open')) return; // native auto light-dismiss handles it
      if (!pop.contains(ev.target) && !activeSession.anchorEl?.contains(ev.target)) {
        closeAppleDatePicker(true);
      }
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && activeSession) {
        closeAppleDatePicker(true);
      }
    });
  }

  return pop;
}

export function closeAppleDatePicker(restoreFocus = false) {
  if (typeof document === 'undefined') return;
  const pop = document.getElementById('apple-date-popover');
  const prevAnchor = activeSession?.anchorEl || null;
  if (pop) {
    try {
      if (typeof pop.hidePopover === 'function' && pop.matches(':popover-open')) {
        pop.hidePopover();
      }
    } catch {}
    pop.classList.remove('is-open');
  }
  if (prevAnchor) {
    prevAnchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus && typeof prevAnchor.focus === 'function') prevAnchor.focus();
  }
  activeSession = null;
}

function positionPopover(pop, anchorEl) {
  if (!anchorEl) return;
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth || 1200;
  const vh = window.innerHeight || 800;
  const popW = 288;
  const popH = 340;

  let left = rect.left;
  if (left + popW > vw - 10) left = Math.max(8, rect.right - popW);
  if (left < 8) left = 8;

  let top = rect.bottom + 6;
  if (top + popH > vh - 10 && rect.top - popH - 6 >= 8) {
    top = rect.top - popH - 6;
  }

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function renderPopoverContent(pop) {
  if (!activeSession) return;
  const { viewYear, viewMonth, selectedIso, todayIso, onSelect, onClear, getDayCount, focusedIso } = activeSession;
  const dict = getPickerDict(getLang() || 'fr');
  pop.setAttribute('aria-label', dict.dialogLabel);

  const cells = buildCalendarMonthGrid(viewYear, viewMonth);
  const targetFocusIso = focusedIso || selectedIso || todayIso;

  const currentYearNum = new Date().getFullYear();
  const years = [];
  for (let y = Math.min(viewYear, currentYearNum) - 2; y <= Math.max(viewYear, currentYearNum) + 3; y++) {
    years.push(y);
  }

  const weeksHtml = [];
  for (let w = 0; w < 6; w++) {
    const slice = cells.slice(w * 7, w * 7 + 7);
    const rowHtml = slice.map(cell => {
      const isSelected = cell.iso === selectedIso;
      const isToday = cell.iso === todayIso;
      const count = typeof getDayCount === 'function' ? Number(getDayCount(cell.iso) || 0) : 0;
      const isRoving = cell.iso === targetFocusIso;
      const classes = [
        'adp-day-btn',
        !cell.inMonth ? 'is-outside' : '',
        isToday ? 'is-today' : '',
        isSelected ? 'is-selected' : ''
      ].filter(Boolean).join(' ');

      return `
        <button type="button" role="gridcell" class="${classes}" data-iso="${cell.iso}"
          tabindex="${isRoving ? '0' : '-1'}"
          aria-selected="${isSelected ? 'true' : 'false'}"
          aria-label="${cell.iso}${count > 0 ? ` · ${count} ${dict.bookingsHint}` : ''}"
          title="${count > 0 ? `${count} ${dict.bookingsHint}` : cell.iso}">
          <span>${cell.day}</span>
          ${count > 0 ? '<span class="adp-dot" aria-hidden="true"></span>' : ''}
        </button>
      `;
    }).join('');
    weeksHtml.push(`<div class="adp-week-row" role="row">${rowHtml}</div>`);
  }

  pop.innerHTML = `
    <div class="adp-header">
      <div class="adp-month-label">
        <span>${dict.months[viewMonth - 1]}</span>
        <select class="adp-year-select" id="adp-year-select" aria-label="Year">
          ${years.map(y => `<option value="${y}" ${y === viewYear ? 'selected' : ''}>${y}</option>`).join('')}
        </select>
      </div>
      <div class="adp-nav-group">
        <button type="button" class="adp-nav-btn" id="adp-prev-month" aria-label="${dict.prevMonth}" title="${dict.prevMonth}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <button type="button" class="adp-nav-btn" id="adp-next-month" aria-label="${dict.nextMonth}" title="${dict.nextMonth}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>
    </div>
    <div class="adp-weekdays" aria-hidden="true">
      ${dict.weekdays.map(d => `<span>${d}</span>`).join('')}
    </div>
    <div class="adp-grid" role="grid" aria-label="${dict.months[viewMonth - 1]} ${viewYear}">
      ${weeksHtml.join('')}
    </div>
    <div class="adp-footer">
      ${onClear ? `<button type="button" class="adp-footer-btn secondary" id="adp-clear-btn">${dict.clear}</button>` : '<span></span>'}
      <button type="button" class="adp-footer-btn primary" id="adp-today-btn">${dict.today}</button>
    </div>
  `;

  pop.querySelector('#adp-prev-month')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const shifted = shiftYearMonth(activeSession.viewYear, activeSession.viewMonth, -1);
    activeSession.viewYear = shifted.year;
    activeSession.viewMonth = shifted.month;
    activeSession.focusedIso = formatIsoDate(shifted.year, shifted.month, 1);
    renderPopoverContent(pop);
  });

  pop.querySelector('#adp-next-month')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const shifted = shiftYearMonth(activeSession.viewYear, activeSession.viewMonth, 1);
    activeSession.viewYear = shifted.year;
    activeSession.viewMonth = shifted.month;
    activeSession.focusedIso = formatIsoDate(shifted.year, shifted.month, 1);
    renderPopoverContent(pop);
  });

  pop.querySelector('#adp-year-select')?.addEventListener('change', (e) => {
    const nextY = Number(e.target.value);
    if (!isNaN(nextY)) {
      activeSession.viewYear = nextY;
      activeSession.focusedIso = formatIsoDate(nextY, activeSession.viewMonth, 1);
      renderPopoverContent(pop);
    }
  });

  pop.querySelectorAll('.adp-day-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const chosen = btn.dataset.iso;
      const cb = activeSession?.onSelect;
      closeAppleDatePicker(true);
      if (cb && chosen) cb(chosen);
    });
  });

  pop.querySelector('#adp-today-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const tIso = activeSession?.todayIso;
    const cb = activeSession?.onSelect;
    closeAppleDatePicker(true);
    if (cb && tIso) cb(tIso);
  });

  pop.querySelector('#adp-clear-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const cb = activeSession?.onClear;
    closeAppleDatePicker(true);
    if (cb) cb();
  });

  // Spatial arrow-key grid navigation (ArrowLeft/Right/Up/Down, PageUp/PageDown, Home/End)
  const grid = pop.querySelector('.adp-grid');
  grid?.addEventListener('keydown', (ev) => {
    const cellBtn = ev.target?.closest?.('.adp-day-btn');
    if (!cellBtn) return;
    const parts = parseIsoParts(cellBtn.dataset.iso);
    if (!parts) return;

    let dayOffset = 0;
    if (ev.key === 'ArrowLeft') dayOffset = -1;
    else if (ev.key === 'ArrowRight') dayOffset = 1;
    else if (ev.key === 'ArrowUp') dayOffset = -7;
    else if (ev.key === 'ArrowDown') dayOffset = 7;
    else if (ev.key === 'Home') {
      const dow = (new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay() + 6) % 7;
      dayOffset = -dow;
    } else if (ev.key === 'End') {
      const dow = (new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay() + 6) % 7;
      dayOffset = 6 - dow;
    } else if (ev.key === 'PageUp') {
      ev.preventDefault();
      const s = shiftYearMonth(parts.year, parts.month, -1);
      activeSession.viewYear = s.year;
      activeSession.viewMonth = s.month;
      activeSession.focusedIso = formatIsoDate(s.year, s.month, Math.min(parts.day, 28));
      renderPopoverContent(pop);
      pop.querySelector(`.adp-day-btn[data-iso="${activeSession.focusedIso}"]`)?.focus();
      return;
    } else if (ev.key === 'PageDown') {
      ev.preventDefault();
      const s = shiftYearMonth(parts.year, parts.month, 1);
      activeSession.viewYear = s.year;
      activeSession.viewMonth = s.month;
      activeSession.focusedIso = formatIsoDate(s.year, s.month, Math.min(parts.day, 28));
      renderPopoverContent(pop);
      pop.querySelector(`.adp-day-btn[data-iso="${activeSession.focusedIso}"]`)?.focus();
      return;
    } else {
      return;
    }

    ev.preventDefault();
    const nextDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + dayOffset));
    const nY = nextDate.getUTCFullYear();
    const nM = nextDate.getUTCMonth() + 1;
    const nD = nextDate.getUTCDate();
    const nIso = formatIsoDate(nY, nM, nD);
    activeSession.viewYear = nY;
    activeSession.viewMonth = nM;
    activeSession.focusedIso = nIso;
    renderPopoverContent(pop);
    pop.querySelector(`.adp-day-btn[data-iso="${nIso}"]`)?.focus();
  });
}

export function openAppleDatePicker({ anchorEl, value, todayIso, onSelect, onClear, getDayCount } = {}) {
  const pop = ensureStylesAndContainer();
  if (!pop || !anchorEl) return null;

  // Toggle closed if clicking same anchor already open
  if (activeSession?.anchorEl === anchorEl && (pop.classList.contains('is-open') || (typeof pop.matches === 'function' && pop.matches(':popover-open')))) {
    closeAppleDatePicker(false);
    return null;
  }

  if (activeSession) closeAppleDatePicker(false);

  const fallbackToday = todayIso || new Date().toISOString().slice(0, 10);
  const parsed = parseIsoParts(value) || parseIsoParts(fallbackToday) || { year: 2026, month: 11, day: 27 };

  activeSession = {
    anchorEl,
    selectedIso: parseIsoParts(value) ? value : fallbackToday,
    todayIso: fallbackToday,
    viewYear: parsed.year,
    viewMonth: parsed.month,
    focusedIso: parseIsoParts(value) ? value : fallbackToday,
    onSelect,
    onClear,
    getDayCount
  };

  renderPopoverContent(pop);
  positionPopover(pop, anchorEl);
  anchorEl.setAttribute('aria-expanded', 'true');

  if (typeof pop.showPopover === 'function') {
    try { pop.showPopover(); } catch { pop.classList.add('is-open'); }
  } else {
    pop.classList.add('is-open');
  }
  positionPopover(pop, anchorEl);

  const activeDayBtn = pop.querySelector('.adp-day-btn[tabindex="0"]') || pop.querySelector('.adp-day-btn');
  activeDayBtn?.focus();
  return pop;
}

/**
 * Bind an <input type="text" readonly> (or trigger element) to open the Apple Tahoe Date Picker popover
 * on click or Enter/Space/ArrowDown, syncing `.value` and firing a bubbling `change` event on selection.
 */
export function bindAppleDateInput(inputEl, { anchorEl, getToday, onSelect, onClear, getDayCount } = {}) {
  if (!inputEl || inputEl._appleDateBound) return inputEl;
  inputEl._appleDateBound = true;
  if (inputEl.tagName === 'INPUT' && inputEl.type !== 'hidden') {
    inputEl.type = 'text';
    inputEl.readOnly = true;
    inputEl.setAttribute('data-apple-date-input', 'true');
  }
  const host = anchorEl || inputEl;
  host.setAttribute('aria-haspopup', 'dialog');
  if (!host.hasAttribute('aria-expanded')) host.setAttribute('aria-expanded', 'false');

  const triggerOpen = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const todayIso = typeof getToday === 'function' ? getToday() : new Date().toISOString().slice(0, 10);
    openAppleDatePicker({
      anchorEl: host,
      value: inputEl.value || todayIso,
      todayIso,
      getDayCount,
      onSelect: (picked) => {
        inputEl.value = picked;
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
        if (typeof onSelect === 'function') onSelect(picked);
      },
      onClear: typeof onClear === 'function'
        ? () => {
            onClear();
          }
        : undefined
    });
  };

  inputEl.addEventListener('click', triggerOpen);
  inputEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'ArrowDown') {
      triggerOpen(ev);
    }
  });
  return inputEl;
}
