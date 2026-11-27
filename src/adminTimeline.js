// 1. Timeline & 5-Place / 30-Minute Agenda Composer Module
import { t, getLang, getPackageTitle, formatMoney, escapeHtml } from './i18n.js';
import { store, toLocalDateStr, getLocalTodayDateStr } from './store.js';
import { icon } from './icons.js';
import { adminState, adminCallbacks, showAdminToast } from './adminState.js';
import { downloadMultiSheetXlsx } from './officeExport.js';
import { buildWeeklyPlanningSheets } from './bankReconciler.js';
import { bindAppleDateInput } from './appleDatePicker.js';

// 1. TIMELINE & 5-PLACE AGENDA COMPOSER + FLOORPLAN VIEW (Apple macOS HIG)
let agendaViewMode = 'slots5'; // 'slots5' | 'weekly_recap' | 'gantt' | 'floorplan'
let showAllHalfHours07to22 = false;
let floorplanHourFilter = 'all';
let activeDraggedBookingId = null;
let activeDragContext = null;

function clearTimelineDragState() {
  activeDraggedBookingId = null;
  activeDragContext = null;
  document.getElementById('timeline-grid-body')?.classList?.remove('is-grid-dragging');
  document.querySelectorAll('.is-dragging, .agenda-drop-valid, .agenda-drop-invalid').forEach(el => {
    el.classList.remove('is-dragging', 'agenda-drop-valid', 'agenda-drop-invalid');
  });
}

function hasMinigolfAddon(b) {
  return Array.isArray(b?.addons) && b.addons.some(a => a && (a.id === 'minigolf' || /minigolf/i.test(String(a.name || ''))));
}

function parseClockMinutes(clockStr, fallbackMins) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(clockStr || '').trim());
  if (!m) return fallbackMins;
  return Number(m[1]) * 60 + Number(m[2]);
}

function getBookingTimeSpan(b) {
  let startStr = b?.startTime;
  let endStr = b?.endTime;
  if ((!startStr || !endStr) && b?.timeSlot) {
    const parts = String(b.timeSlot).split(' - ');
    startStr = startStr || parts[0]?.trim();
    endStr = endStr || parts[1]?.trim();
  }
  startStr = startStr || '14:00';
  const startMins = parseClockMinutes(startStr, 14 * 60);
  const explicitEndMins = parseClockMinutes(endStr, null);
  const durMins = Number(b?.durationMinutes) > 0
    ? Number(b.durationMinutes)
    : (explicitEndMins !== null && explicitEndMins > startMins ? explicitEndMins - startMins : 120);
  const endMins = explicitEndMins !== null && explicitEndMins > startMins ? explicitEndMins : startMins + durMins;
  const eH = String(Math.floor(endMins / 60) % 24).padStart(2, '0');
  const eM = String(endMins % 60).padStart(2, '0');
  return {
    startStr,
    endStr: endStr || `${eH}:${eM}`,
    startMins,
    endMins,
    startHour: Math.floor(startMins / 60),
    endHourCeil: Math.ceil(endMins / 60)
  };
}

function packGanttLanes(items) {
  const sorted = [...items].sort((a, b) => (a.startCol - b.startCol) || (a.endCol - b.endCol));
  const laneEndCols = [];
  return sorted.map(item => {
    let laneIdx = laneEndCols.findIndex(endCol => endCol <= item.startCol);
    if (laneIdx === -1) {
      laneIdx = laneEndCols.length;
      laneEndCols.push(item.endCol);
    } else {
      laneEndCols[laneIdx] = item.endCol;
    }
    return { ...item, lane: laneIdx + 1 };
  });
}

function resolveIntendedDropTime(booking, targetResId, rawTargetTime, dragCtx) {
  const span = getBookingTimeSpan(booking);
  if (!rawTargetTime) return span.startStr;
  const dropHour = parseInt(String(rawTargetTime).split(':')[0], 10);
  if (isNaN(dropHour)) return span.startStr;

  const isSameRow = dragCtx?.sourceResId && dragCtx.sourceResId === targetResId;
  const insideCurrentSpan = dropHour >= span.startHour && dropHour < span.endHourCeil;

  // Moving vertically between rows inside the booking's existing hours preserves original time (e.g. Table 1 -> Table 4)
  if (!isSameRow && insideCurrentSpan) return span.startStr;
  // Dropping on Minigolf preserves start time inside existing hours
  if (targetResId === 'minigolf' && insideCurrentSpan) return span.startStr;
  // Dropping on the exact same row & starting hour stays a no-op
  if (isSameRow && dropHour === span.startHour) return span.startStr;
  return rawTargetTime;
}

const AGENDA_I18N = {
  fr: {
    segSlots5: '5 Places / 30 min',
    segWeekly: 'Planning & Commandes',
    segGantt: 'Arènes & Tables',
    segFloorplan: 'Carte Salles & Tables',
    cascadeLabel: 'Cascade >16h',
    active: 'Active',
    inactive: 'Désactivée',
    vacationLabel: 'Mode vacances (Dîners)',
    blocked: 'Bloqué',
    openState: 'Ouvert',
    closedState: 'Fermé',
    gridFull: 'Grille 07:00–22:00 (:30)',
    gridCompact: 'Heures standard (10:00–21:00)',
    dayActionsMenu: 'Actions journée',
    blockBirthdays: 'Bloquer les anniversaires',
    blockTeambuilding: 'Bloquer le team building',
    openSmallGroup: 'Ouvrir les jeux sans minimum (soirée)',
    resetDay: 'Réinitialiser toute la journée',
    closeDay: 'Privatiser / fermer la journée',
    colSlot: 'Créneau',
    colCategories: 'Catégories autorisées',
    colPlaces: 'Places de réservation (1 à 4 actives par défaut · 5e en réserve · glisser-déposer)',
    halfHour: 'Demi-heure',
    freeShort: 'libres',
    catBirthday: 'Anniv.',
    catTeambuilding: 'Team B.',
    catSmallGroup: 'Petit grp',
    catLargeGroup: 'Grand grp',
    catBirthdayFull: 'Anniversaires',
    catTeambuildingFull: 'Team Building',
    catSmallGroupFull: 'Petit groupe (sans min.)',
    catLargeGroupFull: 'Grand groupe',
    allDay: 'Toute la journée',
    tbZeroKidsWarn: 'Team building semaine : 0 enfant autorisé',
    option7d: 'Option 7j',
    budgetLimited: 'Budget limité',
    posgardPaid: 'Soldé Posgard',
    balancePrefix: 'Solde',
    acceptOption: 'Valider',
    expireOption: 'Expirer',
    moveTooltip: 'Déplacer vers un autre créneau',
    silentCancel: 'Annuler sans e-mail',
    placeLabel: 'Place',
    reserve5th: '5e réserve',
    closedPlace: 'Fermée',
    freePlace: 'Libre',
    activate5th: '+ 5e place',
    activatePlace: '+ Activer',
    disablePlaceTooltip: 'Désactiver cette place',
    clickToBook: 'Cliquer pour encoder',
    expiredOptionPrefix: 'Option expirée :',
    reactivate1Click: 'Réactiver (7j)',
    recapCakes: "Gâteaux d'anniversaire",
    recapDonuts: 'Portions Mini Donuts (Sweet)',
    recapFun: 'Frites & Fricadelles (Fun)',
    recapVip: 'Tenders, Chips & Glace (VIP)',
    recapPizzas: 'Pizzas & Buffets Dîner',
    dayUnit: 'jour',
    weekUnit: 'sem.',
    thTimeArena: 'Heure & Arène',
    thTable: 'Table',
    thClient: 'Client / Société',
    thFormula: 'Formule',
    thGuests: 'Participants & Parents',
    thRegimes: 'Gâteau & Régimes',
    thOptions: 'Options & Bongo',
    thPosgard: 'Caisse Posgard',
    childPrefix: 'Enfant :',
    yearsShort: 'ans',
    playingParentsSuffix: 'parent(s) joueur(s)',
    cakeYes: 'Gâteau commandé',
    vegShort: 'Végé',
    halalShort: 'Halal',
    budgetZeroExtra: 'Budget limité (0 suppl.)',
    paidShort: 'Soldé',
    remShort: 'Reste',
    promptMove: 'Déplacer la réservation #{id} ({name}) vers quel créneau (ex. 14:00, 14:30, 16:00) ?',
    invalidTime: 'Format horaire invalide (utilisez HH:MM, ex. 15:00)',
    toastSlotOpen: 'Créneau {time} ouvert aux réservations',
    toastSlotClosed: 'Créneau {time} fermé côté client',
    toastPlaceOn: 'Créneau {time} · Place {num} activée',
    toastPlaceOff: 'Créneau {time} · Place {num} désactivée',
    toastMoved: 'Réservation #{id} déplacée sur le créneau {time}'
  },
  nl: {
    segSlots5: '5 Plaatsen / 30 min',
    segWeekly: 'Planning & Bestellingen',
    segGantt: "Arena's & Tafels",
    segFloorplan: 'Plattegrond & Tafels',
    cascadeLabel: 'Cascade >16u',
    active: 'Actief',
    inactive: 'Uit',
    vacationLabel: 'Vakantiemodus (Diners)',
    blocked: 'Geblokkeerd',
    openState: 'Open',
    closedState: 'Gesloten',
    gridFull: 'Rooster 07:00–22:00 (:30)',
    gridCompact: 'Standaarduren (10:00–21:00)',
    dayActionsMenu: 'Dagacties',
    blockBirthdays: 'Verjaardagen blokkeren',
    blockTeambuilding: 'Teambuilding blokkeren',
    openSmallGroup: 'Spellen zonder min. openen (avond)',
    resetDay: 'Volledige dag resetten',
    closeDay: 'Dag privatiseren / sluiten',
    colSlot: 'Tijdslot',
    colCategories: 'Toegestane categorieën',
    colPlaces: 'Reservatieplaatsen (1–4 standaard actief · 5e reserve · slepen & neerzetten)',
    halfHour: 'Halfuur',
    freeShort: 'vrij',
    catBirthday: 'Verjaardag',
    catTeambuilding: 'Team B.',
    catSmallGroup: 'Kleine grp',
    catLargeGroup: 'Grote grp',
    catBirthdayFull: 'Verjaardagen',
    catTeambuildingFull: 'Teambuilding',
    catSmallGroupFull: 'Kleine groep (zonder min.)',
    catLargeGroupFull: 'Grote groep',
    allDay: 'Volledige dag',
    tbZeroKidsWarn: 'Teambuilding weekdag: 0 kinderen toegestaan',
    option7d: 'Optie 7d',
    budgetLimited: 'Beperkt budget',
    posgardPaid: 'Voldaan Posgard',
    balancePrefix: 'Saldo',
    acceptOption: 'Valideren',
    expireOption: 'Verlopen',
    moveTooltip: 'Verplaatsen naar een ander tijdslot',
    silentCancel: 'Stil annuleren',
    placeLabel: 'Plaats',
    reserve5th: '5e reserve',
    closedPlace: 'Gesloten',
    freePlace: 'Vrij',
    activate5th: '+ 5e plaats',
    activatePlace: '+ Activeren',
    disablePlaceTooltip: 'Deze plaats uitschakelen',
    clickToBook: 'Klik om in te voeren',
    expiredOptionPrefix: 'Verlopen optie:',
    reactivate1Click: 'Heractiveren (7d)',
    recapCakes: 'Verjaardagstaarten',
    recapDonuts: 'Porties Mini Donuts (Sweet)',
    recapFun: 'Frieten & Frikandellen (Fun)',
    recapVip: 'Tenders, Chips & IJs (VIP)',
    recapPizzas: "Pizza's & Dinerbuffetten",
    dayUnit: 'dag',
    weekUnit: 'week',
    thTimeArena: 'Uur & Arena',
    thTable: 'Tafel',
    thClient: 'Klant / Bedrijf',
    thFormula: 'Formule',
    thGuests: 'Deelnemers & Ouders',
    thRegimes: 'Taart & Dieet',
    thOptions: 'Opties & Bongo',
    thPosgard: 'Posgard Kassa',
    childPrefix: 'Jarige:',
    yearsShort: 'jaar',
    playingParentsSuffix: 'spelende ouder(s)',
    cakeYes: 'Taart besteld',
    vegShort: 'Veggie',
    halalShort: 'Halal',
    budgetZeroExtra: 'Beperkt budget (0 extra)',
    paidShort: 'Voldaan',
    remShort: 'Rest',
    promptMove: 'Verplaats boeking #{id} ({name}) naar welk tijdslot (bv. 14:00, 14:30, 16:00)?',
    invalidTime: 'Ongeldig tijdformaat (gebruik UU:MM, bv. 15:00)',
    toastSlotOpen: 'Tijdslot {time} geopend voor boekingen',
    toastSlotClosed: 'Tijdslot {time} gesloten voor klanten',
    toastPlaceOn: 'Tijdslot {time} · Plaats {num} geactiveerd',
    toastPlaceOff: 'Tijdslot {time} · Plaats {num} uitgeschakeld',
    toastMoved: 'Boeking #{id} verplaatst naar {time}'
  },
  en: {
    segSlots5: '5 Slots / 30 min',
    segWeekly: 'Planning & Orders',
    segGantt: 'Arenas & Tables',
    segFloorplan: 'Floorplan & Tables',
    cascadeLabel: 'Cascade >16:00',
    active: 'Active',
    inactive: 'Off',
    vacationLabel: 'Holiday mode (Dinners)',
    blocked: 'Blocked',
    openState: 'Open',
    closedState: 'Closed',
    gridFull: '07:00–22:00 Grid (:30)',
    gridCompact: 'Standard hours (10:00–21:00)',
    dayActionsMenu: 'Day actions',
    blockBirthdays: 'Block birthdays',
    blockTeambuilding: 'Block team building',
    openSmallGroup: 'Open no-minimum games (evening)',
    resetDay: 'Reset full day',
    closeDay: 'Privatize / close full day',
    colSlot: 'Time slot',
    colCategories: 'Allowed categories',
    colPlaces: 'Booking slots (1–4 active by default · 5th reserve · drag & drop)',
    halfHour: 'Half-hour',
    freeShort: 'free',
    catBirthday: 'Birthday',
    catTeambuilding: 'Team B.',
    catSmallGroup: 'Small grp',
    catLargeGroup: 'Large grp',
    catBirthdayFull: 'Birthdays',
    catTeambuildingFull: 'Team Building',
    catSmallGroupFull: 'Small group (no min.)',
    catLargeGroupFull: 'Large group',
    allDay: 'Full day',
    tbZeroKidsWarn: 'Weekday team building: 0 children allowed',
    option7d: '7d Option',
    budgetLimited: 'Limited budget',
    posgardPaid: 'Paid Posgard',
    balancePrefix: 'Balance',
    acceptOption: 'Confirm',
    expireOption: 'Expire',
    moveTooltip: 'Move to another time slot',
    silentCancel: 'Silent cancel',
    placeLabel: 'Slot',
    reserve5th: '5th reserve',
    closedPlace: 'Closed',
    freePlace: 'Free',
    activate5th: '+ 5th slot',
    activatePlace: '+ Enable',
    disablePlaceTooltip: 'Disable this slot',
    clickToBook: 'Click to book',
    expiredOptionPrefix: 'Expired option:',
    reactivate1Click: 'Reactivate (7d)',
    recapCakes: 'Birthday cakes',
    recapDonuts: 'Mini Donuts portions (Sweet)',
    recapFun: 'Fries & Fricadelles (Fun)',
    recapVip: 'Tenders, Chips & Ice cream (VIP)',
    recapPizzas: 'Pizzas & Dinner buffets',
    dayUnit: 'day',
    weekUnit: 'wk',
    thTimeArena: 'Time & Arena',
    thTable: 'Table',
    thClient: 'Customer / Company',
    thFormula: 'Package',
    thGuests: 'Players & Parents',
    thRegimes: 'Cake & Dietary',
    thOptions: 'Options & Bongo',
    thPosgard: 'Posgard POS',
    childPrefix: 'Child:',
    yearsShort: 'yrs',
    playingParentsSuffix: 'playing parent(s)',
    cakeYes: 'Cake ordered',
    vegShort: 'Veg',
    halalShort: 'Halal',
    budgetZeroExtra: 'Limited budget (0 extras)',
    paidShort: 'Paid',
    remShort: 'Due',
    promptMove: 'Move booking #{id} ({name}) to which time slot (e.g. 14:00, 14:30, 16:00)?',
    invalidTime: 'Invalid time format (use HH:MM, e.g. 15:00)',
    toastSlotOpen: 'Slot {time} opened for bookings',
    toastSlotClosed: 'Slot {time} closed for customers',
    toastPlaceOn: 'Slot {time} · Slot {num} enabled',
    toastPlaceOff: 'Slot {time} · Slot {num} disabled',
    toastMoved: 'Booking #{id} moved to {time}'
  }
};

function agT(key) {
  const l = getLang() || 'fr';
  return (AGENDA_I18N[l] && AGENDA_I18N[l][key]) || AGENDA_I18N.fr[key] || key;
}

window.setAgendaViewMode = (mode) => {
  agendaViewMode = mode;
  document.querySelectorAll('#agenda-mode-segmented .agenda-seg-btn').forEach(btn => {
    const isAct = btn.dataset.agendaMode === mode;
    btn.classList.toggle('active', isAct);
    btn.removeAttribute('style');
  });
  renderTimeline();
};

window.toggleAgendaShowAllHalfHours = () => {
  showAllHalfHours07to22 = !showAllHalfHours07to22;
  renderTimeline();
};

window.handleToggleSlotOpen = (dateStr, timeStr) => {
  const updated = store.toggleSlotOpen(dateStr, timeStr);
  showAdminToast(updated.open ? agT('toastSlotOpen').replace('{time}', timeStr) : agT('toastSlotClosed').replace('{time}', timeStr));
  renderTimeline();
};

window.handleToggleSlotPlace = (dateStr, timeStr, placeIdx) => {
  const updated = store.toggleSlotPlace(dateStr, timeStr, placeIdx);
  const isAct = updated.places[placeIdx];
  showAdminToast((isAct ? agT('toastPlaceOn') : agT('toastPlaceOff')).replace('{time}', timeStr).replace('{num}', placeIdx + 1));
  renderTimeline();
};

window.handleToggleSlotCategory = (dateStr, timeStr, catKey) => {
  const updated = store.toggleSlotCategory(dateStr, timeStr, catKey);
  const catNames = {
    birthday: agT('catBirthdayFull'),
    teambuilding: agT('catTeambuildingFull'),
    small_group: agT('catSmallGroupFull'),
    large_group: agT('catLargeGroupFull')
  };
  const isAct = updated.categories[catKey];
  showAdminToast(`${timeStr} · ${catNames[catKey] || catKey} : ${isAct ? agT('openState') : agT('blocked')}`);
  renderTimeline();
};

window.handleBulkDayCategory = (dateStr, catKey, enable) => {
  store.setDayCategoryBulk(dateStr, catKey, enable, '10:00', '21:00');
  const catNames = {
    all: agT('allDay'),
    birthday: agT('catBirthdayFull'),
    teambuilding: agT('catTeambuildingFull'),
    small_group: agT('catSmallGroupFull'),
    large_group: agT('catLargeGroupFull')
  };
  showAdminToast(`${catNames[catKey]} : ${enable ? agT('openState') : agT('blocked')}`);
  renderTimeline();
};

window.handleToggleDayCascade = (dateStr) => {
  const enabled = store.toggleDayCascade(dateStr);
  showAdminToast(`${agT('cascadeLabel')} : ${enabled ? agT('active') : agT('inactive')}`);
  renderTimeline();
};

window.handleToggleVacationBlock = () => {
  const cfg = store.getAgendaConfig();
  const blocks = cfg.vacationBlocks || [];
  if (blocks.length > 0) {
    store.removeVacationBlock(blocks[0].id);
    showAdminToast(`${agT('vacationLabel')} : ${agT('openState')}`);
  } else {
    const start = adminState.selectedDate;
    const dEnd = new Date(adminState.selectedDate + 'T12:00:00');
    dEnd.setDate(dEnd.getDate() + 14);
    const end = toLocalDateStr(dEnd);
    store.addVacationBlock({
      groupType: 'dinner',
      startDate: start,
      endDate: end,
      label: `${agT('vacationLabel')} (${start} → ${end})`
    });
    showAdminToast(`${agT('vacationLabel')} : ${agT('blocked')} (${start} → ${end})`);
  }
  renderTimeline();
};

window.handleAcceptQuoteOption = (bookingId) => {
  const updated = store.acceptQuoteOption(bookingId);
  if (updated) {
    showAdminToast(`#${updated.quoteNumber || updated.id} → ${updated.invoiceNumber}`);
    renderTimeline();
    adminCallbacks.renderKPIs();
  }
};

window.handleExpireQuoteOption = (bookingId) => {
  const updated = store.expireQuoteOption(bookingId);
  if (updated) {
    showAdminToast(`#${updated.quoteNumber || updated.id} : ${agT('expireOption')}`);
    renderTimeline();
    adminCallbacks.renderKPIs();
  }
};

window.handleReactivateQuoteOption = (bookingId) => {
  const updated = store.reactivateQuoteOption(bookingId);
  if (updated) {
    showAdminToast(`#${updated.quoteNumber || updated.id} : ${agT('reactivate1Click')}`);
    renderTimeline();
    adminCallbacks.renderKPIs();
  }
};

window.handleSilentCancelBooking = (bookingId, permanent = false) => {
  const b = store.getById(bookingId);
  if (!b) return;
  const res = store.cancelBookingSilently(bookingId, { permanentDelete: permanent });
  if (res.action === 'credit_note_created') {
    showAdminToast(`#${bookingId} → ${res.creditNoteNumber}`);
  } else {
    showAdminToast(`#${bookingId} : ${agT('silentCancel')}`);
  }
  renderTimeline();
  adminCallbacks.renderKPIs();
};

window.lmTimelineDragStart = (event, bookingId, sourceResId = '', sourceKind = '') => {
  activeDraggedBookingId = bookingId;
  activeDragContext = { bookingId, sourceResId, sourceKind };
  if (event?.dataTransfer) {
    event.dataTransfer.setData('text/plain', bookingId);
    try {
      event.dataTransfer.setData('application/x-lm-drag', JSON.stringify(activeDragContext));
    } catch {}
    event.dataTransfer.effectAllowed = 'move';
  }
  event?.currentTarget?.classList?.add('is-dragging');
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (activeDraggedBookingId) {
        document.getElementById('timeline-grid-body')?.classList?.add('is-grid-dragging');
      }
    });
  }
};

window.lmTimelineDragEnd = () => {
  clearTimelineDragState();
};

window.lmTimelineDragOver = (event, targetTime = '', targetArena = null, targetResId = '') => {
  event.preventDefault();
  const bid = activeDraggedBookingId || event?.dataTransfer?.getData('text/plain');
  const el = event?.currentTarget;
  if (!el) return;
  if (!bid) {
    el.classList.add('agenda-drop-valid');
    return;
  }
  const b = store.getById(bid);
  const resForCheck = targetResId || targetArena || el.dataset?.res || '';
  const intendedTime = b ? resolveIntendedDropTime(b, resForCheck, targetTime, activeDragContext) : targetTime;
  const check = store.canDropBookingOnTarget(bid, adminState.selectedDate, intendedTime, { targetArena });
  el.classList.toggle('agenda-drop-valid', Boolean(check.allowed));
  el.classList.toggle('agenda-drop-invalid', !check.allowed);
};

window.lmTimelineDragLeave = (event) => {
  event?.currentTarget?.classList?.remove('agenda-drop-valid', 'agenda-drop-invalid');
};

function notifyMoveWithUndo(text) {
  const toast = document.getElementById('admin-toast');
  if (!toast) { showAdminToast(text); return; }
  toast.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = text + ' ';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Annuler';
  btn.style.cssText = 'margin-left:8px; padding:2px 9px; border-radius:999px; border:1px solid rgba(255,255,255,0.45); background:rgba(255,255,255,0.18); color:#FFF; font-weight:700; font-size:11px; cursor:pointer;';
  btn.onclick = () => window.undoLastTimelineDrag();
  toast.appendChild(span);
  toast.appendChild(btn);
  toast.style.background = '#2563EB';
  toast.style.color = '#FFFFFF';
  toast.style.display = 'flex';
  toast.style.alignItems = 'center';
  toast.style.gap = '6px';
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { toast.style.display = 'none'; }, 5500);
}

window.undoLastTimelineDrag = () => {
  const restored = store.undoLastTimelineMove();
  if (restored) {
    showAdminToast(`Déplacement annulé (#${restored.id} → ${restored.startTime || restored.timeSlot}).`);
    renderTimeline();
    adminCallbacks.renderKPIs();
  }
};

window.lmTimelineDropOnSlot = (event, targetTime, placeIdx = null, shouldActivatePlace = false) => {
  event.preventDefault();
  const bid = event?.dataTransfer?.getData('text/plain') || activeDraggedBookingId;
  clearTimelineDragState();
  if (!bid) return;

  const check = store.canDropBookingOnTarget(bid, adminState.selectedDate, targetTime);
  if (!check.allowed) {
    showAdminToast(check.reason || 'Déplacement refusé sur ce créneau.', 'error');
    return;
  }

  const moved = store.moveBookingToSlot(bid, adminState.selectedDate, targetTime, {
    activatePlaceIdx: shouldActivatePlace ? placeIdx : null
  });
  if (moved) {
    notifyMoveWithUndo(agT('toastMoved').replace('{id}', moved.id).replace('{time}', targetTime));
    renderTimeline();
    adminCallbacks.renderKPIs();
  }
};

window.lmTimelineDropOnResource = (event, resId, targetTime = '') => {
  event.preventDefault();
  let dragCtx = activeDragContext;
  if (!dragCtx) {
    try {
      const rawJson = event?.dataTransfer?.getData('application/x-lm-drag');
      if (rawJson) dragCtx = JSON.parse(rawJson);
    } catch {}
  }
  const bid = event?.dataTransfer?.getData('text/plain') || activeDraggedBookingId || dragCtx?.bookingId;
  clearTimelineDragState();
  if (!bid) return;
  const b = store.getById(bid);
  if (!b) return;

  const origSpan = getBookingTimeSpan(b);
  const destTime = resolveIntendedDropTime(b, resId, targetTime, dragCtx);
  const isArena = resId === 'jungle' || resId === 'prison' || resId === 'combined';
  const isTable = String(resId).startsWith('table');
  const destTable = isTable ? (parseInt(String(resId).replace('table', ''), 10) || 1) : null;
  const curArena = (b.arena || 'jungle').toLowerCase();

  // No-op guard if dropped onto its own exact resource & identical start time
  const sameArena = isArena && (curArena === resId || (resId === 'combined' && curArena === 'fusion'));
  const sameTable = isTable && Number(b.tableNumber || 1) === destTable;
  const sameMinigolf = resId === 'minigolf' && hasMinigolfAddon(b);
  if (destTime === origSpan.startStr && (sameArena || sameTable || sameMinigolf)) {
    return;
  }

  const check = store.canDropBookingOnTarget(bid, adminState.selectedDate, destTime, {
    targetArena: isArena ? resId : null
  });
  if (!check.allowed) {
    showAdminToast(check.reason || 'Capacité insuffisante sur cette ressource.', 'error');
    return;
  }

  const opts = {};
  if (isArena) opts.arena = check.upgradeToCombined ? 'combined' : resId;
  if (isTable) opts.tableNumber = destTable;
  if (resId === 'minigolf' && !hasMinigolfAddon(b)) {
    const addons = Array.isArray(b.addons) ? [...b.addons] : [];
    addons.push({ id: 'minigolf', name: 'Minigolf Fluo 18 Trous', qty: b.players || 1 });
    opts.addons = addons;
  }

  const moved = store.moveBookingToSlot(bid, adminState.selectedDate, destTime, opts);
  if (moved) {
    const label = check.upgradeToCombined
      ? 'Mode Fusion (Jungle + Prison)'
      : (isTable ? `Table ${destTable}` : (resId === 'combined' ? 'Mode Fusion' : resId));
    notifyMoveWithUndo(check.warning || `#${moved.id} déplacé → ${label} (${destTime})`);
    renderTimeline();
    adminCallbacks.renderKPIs();
  }
};

window.lmRemoveMinigolfAddon = (bookingId) => {
  const b = store.getById(bookingId);
  if (!b) return;
  const curAddons = Array.isArray(b.addons) ? b.addons : [];
  const nextAddons = curAddons.filter(a => !(a && (a.id === 'minigolf' || /minigolf/i.test(String(a.name || '')))));
  store.moveBookingToSlot(bookingId, b.date, b.startTime || getBookingTimeSpan(b).startStr, { addons: nextAddons });
  notifyMoveWithUndo(`Option Minigolf retirée (#${bookingId})`);
  renderTimeline();
  adminCallbacks.renderKPIs();
};

window.setFloorplanHourFilter = (hourVal) => {
  floorplanHourFilter = hourVal || 'all';
  renderTimeline();
};

window.adjustArenaMaintenanceVests = (arenaKey, delta) => {
  const eq = store.getArenaEquipmentConfig();
  const cur = arenaKey === 'jungle' ? eq.maintenanceJungle : eq.maintenancePrison;
  store.setArenaVestsInMaintenance({ [arenaKey]: cur + delta });
  renderTimeline();
  adminCallbacks.renderKPIs();
};

window.handleMoveBookingPrompt = (bookingId) => {
  const b = store.getById(bookingId);
  if (!b) return;
  const newTime = window.prompt(agT('promptMove').replace('{id}', b.id).replace('{name}', b.customerName), b.startTime || '14:00');
  if (!newTime) return;
  const clean = newTime.trim();
  if (!/^\d{2}:\d{2}$/.test(clean)) {
    showAdminToast(agT('invalidTime'), 'error');
    return;
  }
  store.moveBookingToSlot(bookingId, b.date, clean);
  notifyMoveWithUndo(agT('toastMoved').replace('{id}', b.id).replace('{time}', clean));
  renderTimeline();
};

window.handleUpdateBookingTable = (bookingId, newTableNum) => {
  const tNum = parseInt(newTableNum, 10);
  if (isNaN(tNum) || tNum < 1) return;
  store.updateBooking(bookingId, { tableNumber: tNum });
  showAdminToast(`Table ${tNum} → #${bookingId}`);
  renderTimeline();
};

window.handleTogglePosgardPaid = (bookingId, isPaid) => {
  const b = store.getById(bookingId);
  if (!b) return;
  if (isPaid) {
    store.recordBalancePayment(bookingId, b.balanceDue || 0, 'caisse_posgard');
    showAdminToast(`#${bookingId} : ${agT('posgardPaid')}`);
  } else {
    store.updateBooking(bookingId, { paymentStatus: 'deposit_paid', balanceDue: Math.max(0, (b.totalAmount || 0) - 20) });
  }
  renderTimeline();
  adminCallbacks.renderKPIs();
};

export function renderTimeline() {
  try {
    // Sync segmented control labels to current language (FR / NL / EN)
    const segSlotsBtn = document.querySelector('#agenda-mode-segmented [data-agenda-mode="slots5"]');
    const segWeeklyBtn = document.querySelector('#agenda-mode-segmented [data-agenda-mode="weekly_recap"]');
    const segGanttBtn = document.querySelector('#agenda-mode-segmented [data-agenda-mode="gantt"]');
    const segFloorBtn = document.querySelector('#agenda-mode-segmented [data-agenda-mode="floorplan"]');
    if (segSlotsBtn) segSlotsBtn.textContent = agT('segSlots5');
    if (segWeeklyBtn) segWeeklyBtn.textContent = agT('segWeekly');
    if (segGanttBtn) segGanttBtn.textContent = agT('segGantt');
    if (segFloorBtn) segFloorBtn.textContent = agT('segFloorplan');

    const dateInput = document.getElementById('timeline-date-picker');
    if (dateInput) {
      dateInput.value = adminState.selectedDate;
      bindAppleDateInput(dateInput, {
        anchorEl: document.getElementById('timeline-date-wrap') || dateInput,
        getToday: getLocalTodayDateStr,
        getDayCount: (iso) => store.getBookingsByDate(iso).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired').length
      });
      dateInput.onchange = (e) => {
        if (e.target.value) {
          adminState.selectedDate = e.target.value;
          renderTimeline();
          adminCallbacks.renderKPIs();
        }
      };
    }

    const shiftDate = (offsetDays) => {
      try {
        const parts = (adminState.selectedDate || '').split('-').map(Number);
        const d = (parts.length === 3 && !isNaN(parts[0])) 
          ? new Date(parts[0], parts[1] - 1, parts[2]) 
          : new Date();
        d.setDate(d.getDate() + offsetDays);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        adminState.selectedDate = `${y}-${m}-${day}`;
        if (dateInput) dateInput.value = adminState.selectedDate;
        renderTimeline();
        adminCallbacks.renderKPIs();
      } catch (err) {
        console.error('Error shifting date in timeline:', err);
      }
    };

    const prevDateBtn = document.getElementById('timeline-prev-date');
    const nextDateBtn = document.getElementById('timeline-next-date');
    if (prevDateBtn) prevDateBtn.onclick = () => shiftDate(-1);
    if (nextDateBtn) nextDateBtn.onclick = () => shiftDate(1);

    const gridEl = document.getElementById('timeline-grid-body');
    const controlsBarEl = document.getElementById('agenda-controls-bar');
    if (!gridEl) return;

    const dayState = store.getDayAgendaState(adminState.selectedDate);
    const cfg = store.getAgendaConfig();
    const activeVacBlock = (cfg.vacationBlocks || [])[0] || null;

    // Render Single-Row Micro Sub-Toolbar (24px micro-chips + 24px Pull-Down Menu)
    if (controlsBarEl) {
      const cascadeAlert = store.getCascadeUnlockAlerts(adminState.selectedDate);
      controlsBarEl.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <button type="button" onclick="window.handleToggleDayCascade('${adminState.selectedDate}')" style="height:34px; padding:0 12px; font-size:12px; font-weight:600; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink-muted); display:inline-flex; align-items:center; gap:6px; cursor:pointer; box-shadow:0 1px 2px rgba(15,23,42,0.03);">
              <span style="width:7px; height:7px; border-radius:50%; background:${dayState.cascadeAfter16 ? '#10B981' : '#94A3B8'};"></span>
              <span>${agT('cascadeLabel')} : <strong>${dayState.cascadeAfter16 ? agT('active') : agT('inactive')}</strong></span>
            </button>
            <button type="button" onclick="window.handleToggleVacationBlock()" style="height:34px; padding:0 12px; font-size:12px; font-weight:600; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink-muted); display:inline-flex; align-items:center; gap:6px; cursor:pointer; box-shadow:0 1px 2px rgba(15,23,42,0.03);">
              <span style="width:7px; height:7px; border-radius:50%; background:${activeVacBlock ? '#F59E0B' : '#10B981'};"></span>
              <span>${agT('vacationLabel')} : <strong>${activeVacBlock ? agT('blocked') : agT('openState')}</strong></span>
            </button>
            <button type="button" onclick="window.toggleAgendaShowAllHalfHours()" style="height:34px; padding:0 12px; font-size:12px; font-weight:600; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink-muted); display:inline-flex; align-items:center; gap:6px; cursor:pointer; box-shadow:0 1px 2px rgba(15,23,42,0.03);">
              <span>${showAllHalfHours07to22 ? agT('gridCompact') : agT('gridFull')}</span>
            </button>
          </div>

          <details class="macos-pulldown">
            <summary style="height:34px; padding:0 13px; font-size:12px; font-weight:600; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink-2); display:inline-flex; align-items:center; gap:6px; cursor:pointer; list-style:none; box-shadow:0 1px 2px rgba(15,23,42,0.03);">
              <span>${agT('dayActionsMenu')} (${adminState.selectedDate})</span>
              <span style="display:inline-flex; align-items:center; opacity:0.7;">${icon('chevronDown', '', 12)}</span>
            </summary>
            <div class="macos-pulldown-menu">
              <button type="button" onclick="window.handleBulkDayCategory('${adminState.selectedDate}', 'birthday', false); this.closest('details').removeAttribute('open');">${agT('blockBirthdays')}</button>
              <button type="button" onclick="window.handleBulkDayCategory('${adminState.selectedDate}', 'teambuilding', false); this.closest('details').removeAttribute('open');">${agT('blockTeambuilding')}</button>
              <button type="button" onclick="window.handleBulkDayCategory('${adminState.selectedDate}', 'small_group', true); this.closest('details').removeAttribute('open');">${agT('openSmallGroup')}</button>
              <div class="menu-divider"></div>
              <button type="button" onclick="window.exportWeeklyPlanningXlsx('${adminState.selectedDate}'); this.closest('details').removeAttribute('open');">Export Semaine Excel (.xlsx)</button>
              <button type="button" onclick="window.printWeeklyPlanning('${adminState.selectedDate}'); this.closest('details').removeAttribute('open');">Imprimer Fiche Semaine</button>
              <button type="button" onclick="window.copyOutlookIcsUrl(); this.closest('details').removeAttribute('open');">Copier Flux Outlook (.ics)</button>
              <div class="menu-divider"></div>
              <button type="button" onclick="window.handleBulkDayCategory('${adminState.selectedDate}', 'all', true); this.closest('details').removeAttribute('open');">${agT('resetDay')}</button>
              <button type="button" class="destructive" onclick="window.handleBulkDayCategory('${adminState.selectedDate}', 'all', false); this.closest('details').removeAttribute('open');">${agT('closeDay')}</button>
            </div>
          </details>
        </div>
        ${cascadeAlert.triggered ? `
          <div style="margin-top:8px; padding:6px 12px; border-radius:8px; background:var(--lm-warn-bg); border:1px solid var(--lm-warn-border); color:var(--lm-warn-ink); font-size:12px; font-weight:600; display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span>Alerte Cascade &gt;16h déclenchée : ${cascadeAlert.count} créneau(x) du soir débloqué(s) (${cascadeAlert.slots.join(', ')}) suite au remplissage journée.</span>
          </div>
        ` : ''}
      `;
    }

    // MODE A: 5 PLACES / 30 MIN COMPOSER (Fluid 100% Width — Compact GetApp.Food Micro-Pills)
    if (agendaViewMode === 'slots5') {
      gridEl.style.display = 'block';
      const filteredSlots = dayState.slotsList.filter(s => {
        if (showAllHalfHours07to22) return true;
        const h = parseInt(s.time.split(':')[0], 10);
        if (s.bookings.length > 0 || s.expiredOptions.length > 0 || (s.isHalfHour && s.open)) return true;
        return !s.isHalfHour && h >= 10 && h <= 21;
      });

      const catDefs = [
        { key: 'birthday', label: agT('catBirthday'), dot: '#E11D48' },
        { key: 'teambuilding', label: agT('catTeambuilding'), dot: '#2563EB' },
        { key: 'small_group', label: agT('catSmallGroup'), dot: '#10B981' },
        { key: 'large_group', label: agT('catLargeGroup'), dot: '#7C3AED' }
      ];

      let rowsHtml = filteredSlots.map(slot => {
        const isHalf = slot.isHalfHour;
        const isOpen = slot.open;
        const weekdayTbConflict = store.hasWeekdayTeamBuildingConflict(adminState.selectedDate, slot.time);

        const placesHtml = [0, 1, 2, 3, 4].map(pIdx => {
          const isPlaceActive = slot.places[pIdx];
          const booking = slot.bookings[pIdx] || null;

          if (booking) {
            const isOption = booking.status === 'option';
            const isPosgardPaid = booking.paymentStatus === 'fully_paid' || booking.balanceDue === 0;
            const title = booking.companyName || (booking.childName ? `${booking.childName} (${booking.childAge || 10}a)` : booking.customerName);
            const borderAccent = isOption ? '#F59E0B' : (booking.isCorporate ? '#2563EB' : (booking.category === 'birthday' ? '#E11D48' : '#10B981'));
            const localizedPkg = (booking.packageId && getPackageTitle(booking.packageId, getLang())) || booking.packageName;

            return `
              <div class="agenda-place-card occupied" draggable="true" ondragstart="window.lmTimelineDragStart(event, '${booking.id}')" ondragend="window.lmTimelineDragEnd(event)" style="background:var(--lm-card); border:1px solid var(--lm-border-strong); border-left:3px solid ${borderAccent}; border-radius:8px; padding:5px 8px; display:flex; flex-direction:column; justify-content:space-between; gap:3px; min-height:48px; box-shadow:0 1px 2px rgba(15,23,42,0.03); min-width:0;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; min-width:0;">
                  <div style="font-weight:700; font-size:11.5px; color: var(--lm-ink); line-height:1.2; cursor:pointer; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" onclick="window.openBookingDetailModal && window.openBookingDetailModal('${booking.id}')">
                    ${isOption ? `<span style="color: var(--lm-warn-ink);">[${agT('option7d')}]</span> ` : ''}${title}
                  </div>
                  <span style="font-size:10px; font-weight:700; padding:1px 7px; border-radius:999px; background:var(--lm-track); border:1px solid var(--lm-border); color: var(--lm-ink-muted); white-space:nowrap; flex-shrink:0;">
                    T${booking.tableNumber || 1}·${booking.players}p
                  </span>
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; font-size:10.5px; color: var(--lm-ink-dim); min-width:0;">
                  <div style="display:flex; align-items:center; gap:3px; min-width:0; overflow:hidden;">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${localizedPkg}</span>
                    <span style="flex-shrink:0;">·</span>
                    <strong style="color:${isPosgardPaid ? 'var(--lm-ok-ink)' : 'var(--lm-ink)'}; flex-shrink:0; white-space:nowrap; font-variant-numeric:tabular-nums;">${isOption ? formatMoney(booking.totalAmount) : (isPosgardPaid ? agT('paidShort') : formatMoney(booking.balanceDue))}</strong>
                  </div>
                  <div style="display:inline-flex; align-items:center; gap:3px; flex-shrink:0;">
                    ${isOption ? `
                      <button type="button" onclick="window.handleAcceptQuoteOption('${booking.id}')" style="width:22px; height:22px; background:var(--lm-ok-bg); color: var(--lm-ok-ink); border:1px solid var(--lm-ok-border); border-radius:50%; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0;">${icon('check', '', 11)}</button>
                      <button type="button" onclick="window.handleExpireQuoteOption('${booking.id}')" style="width:22px; height:22px; background:var(--lm-warn-bg); color: var(--lm-warn-ink); border:1px solid var(--lm-warn-border); border-radius:50%; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0;">${icon('cross', '', 11)}</button>
                    ` : `
                      <button type="button" style="width:22px; height:22px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink-muted); border-radius:50%; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0; box-shadow:0 1px 1px rgba(15,23,42,0.03);" onclick="window.handleMoveBookingPrompt('${booking.id}')" title="${agT('moveTooltip')}">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/></svg>
                      </button>
                      <button type="button" style="width:22px; height:22px; border:1px solid var(--lm-err-border); background:var(--lm-err-bg); color: var(--lm-err-ink); border-radius:50%; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0;" onclick="window.handleSilentCancelBooking('${booking.id}', false)" title="${agT('silentCancel')}">${icon('cross', '', 11)}</button>
                    `}
                  </div>
                </div>
              </div>
            `;
          }

          if (!isOpen || !isPlaceActive) {
            return `
              <div class="agenda-place-card disabled" onclick="window.handleToggleSlotPlace('${adminState.selectedDate}', '${slot.time}', ${pIdx})" ondragover="window.lmTimelineDragOver(event, '${slot.time}')" ondragleave="window.lmTimelineDragLeave(event)" ondrop="window.lmTimelineDropOnSlot(event, '${slot.time}', ${pIdx}, true)" style="background:transparent; border:1px dashed var(--lm-border-strong); border-radius:8px; padding:0 8px; display:flex; align-items:center; justify-content:center; height:32px; cursor:pointer; color: var(--lm-ink-dim); font-size:11px; font-weight:600;">
                <span>${pIdx === 4 ? agT('activate5th') : `${agT('activatePlace')} ${pIdx + 1}`}</span>
              </div>
            `;
          }

          // Free & Active place (Sleek 32px horizontal micro-slot pill with circular + and × buttons)
          return `
            <div class="agenda-place-card free" onclick="window.openQuickBookingModal && window.openQuickBookingModal('${slot.time}')" ondragover="window.lmTimelineDragOver(event, '${slot.time}')" ondragleave="window.lmTimelineDragLeave(event)" ondrop="window.lmTimelineDropOnSlot(event, '${slot.time}', ${pIdx}, false)" title="${agT('clickToBook')} (${slot.time})" style="background:var(--lm-card-sub); border:1px solid var(--lm-border-strong); border-radius:8px; padding:0 7px; display:flex; align-items:center; justify-content:space-between; height:32px; cursor:pointer; min-width:0;">
              <span style="font-size:11px; font-weight:600; color: var(--lm-ink-2); display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
                <span style="width:5px; height:5px; border-radius:50%; background:#10B981;"></span>
                <span>${agT('placeLabel')} ${pIdx + 1}</span>
              </span>
              <div style="display:inline-flex; align-items:center; gap:4px;">
                <span style="width:20px; height:20px; border-radius:50%; border:1px solid var(--lm-brand-border); background:var(--lm-brand-soft); color: var(--lm-brand-ink); display:inline-flex; align-items:center; justify-content:center;">${icon('plus', '', 11)}</span>
                <button type="button" onclick="event.stopPropagation(); window.handleToggleSlotPlace('${adminState.selectedDate}', '${slot.time}', ${pIdx})" title="${agT('disablePlaceTooltip')}" style="width:20px; height:20px; background:var(--lm-card); border:1px solid var(--lm-border-strong); border-radius:50%; color: var(--lm-ink-dim); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0;">${icon('cross', '', 11)}</button>
              </div>
            </div>
          `;
        }).join('');

        const expiredHtml = (slot.expiredOptions && slot.expiredOptions.length > 0) ? `
          <div style="margin-top:4px; display:flex; flex-wrap:wrap; gap:6px;">
            ${slot.expiredOptions.map(ex => `
              <div style="background:var(--lm-card-sub); border:1px dashed var(--lm-border-strong); border-radius:999px; padding:2px 10px; display:inline-flex; align-items:center; gap:8px;">
                <span style="font-size:11px; color: var(--lm-ink-dim); text-decoration:line-through;">
                  ${agT('expiredOptionPrefix')} ${ex.quoteNumber || ex.id} · ${ex.companyName || ex.customerName} (${ex.players}p · ${formatMoney(ex.totalAmount)})
                </span>
                <button type="button" onclick="window.handleReactivateQuoteOption('${ex.id}')" style="background:var(--lm-card); color: var(--lm-brand-ink); border:1px solid var(--lm-border-strong); border-radius:999px; height:22px; padding:0 9px; font-size:10.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                  ${icon('refresh', '', 10)}
                  <span>${agT('reactivate1Click')}</span>
                </button>
              </div>
            `).join('')}
          </div>
        ` : '';

        return `
          <div class="agenda-slot-row" style="display:grid; grid-template-columns: 106px 324px 1fr; gap:14px; padding:8px 14px; border-bottom:1px solid var(--lm-divider); align-items:center; background:${isHalf ? 'var(--lm-card-sub)' : 'var(--lm-card)'};">
            <!-- Col 1: Time & Compact Status Badge on One Line -->
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
              <span style="font-size:13px; font-weight:700; color:${isOpen ? 'var(--lm-ink)' : 'var(--lm-ink-dim)'}; font-variant-numeric:tabular-nums;">
                ${slot.time}
              </span>
              <button type="button" onclick="window.handleToggleSlotOpen('${adminState.selectedDate}', '${slot.time}')" style="height:24px; padding:0 8px; border-radius:999px; font-size:11px; font-weight:600; cursor:pointer; border:1px solid ${isOpen ? 'rgba(16,185,129,0.28)' : 'var(--lm-border)'}; background:${isOpen ? 'var(--lm-ok-bg)' : 'var(--lm-track)'}; color:${isOpen ? 'var(--lm-ok-ink)' : 'var(--lm-ink-dim)'}; display:inline-flex; align-items:center; gap:4px; white-space:nowrap;">
                <span style="width:5px; height:5px; border-radius:50%; background:${isOpen ? '#10B981' : '#94A3B8'};"></span>
                <span style="font-variant-numeric:tabular-nums;">${isOpen ? `${slot.remainingPlacesCount}/${slot.activePlacesCount}` : agT('closedState')}</span>
              </button>
            </div>

            <!-- Col 2: Clean Single-Row Horizontal Category Pills (No 2x2 Cramming, No Ellipsis) -->
            <div style="display:flex; flex-direction:column; gap:4px;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:nowrap;">
                ${catDefs.map(cat => {
                  const catOn = isOpen && slot.categories[cat.key];
                  return `
                    <button type="button" onclick="window.handleToggleSlotCategory('${adminState.selectedDate}', '${slot.time}', '${cat.key}')" style="height:26px; padding:0 9px; border-radius:999px; font-size:11px; font-weight:600; cursor:pointer; border:1px solid ${catOn ? 'var(--lm-border-strong)' : 'var(--lm-border)'}; background:${catOn ? 'var(--lm-card)' : 'var(--lm-card-sub)'}; color:${catOn ? 'var(--lm-ink-2)' : 'var(--lm-ink-dim)'}; opacity:${catOn ? '1' : '0.6'}; display:inline-flex; align-items:center; gap:5px; white-space:nowrap; flex-shrink:0; box-shadow:${catOn ? '0 1px 2px rgba(15,23,42,0.03)' : 'none'};">
                      <span style="width:6px; height:6px; border-radius:50%; background:${catOn ? cat.dot : '#CBD5E1'}; flex-shrink:0;"></span>
                      <span>${cat.label}</span>
                    </button>
                  `;
                }).join('')}
              </div>
              ${weekdayTbConflict ? `
                <span style="font-size:10px; font-weight:600; color: var(--lm-warn-ink); background:var(--lm-warn-bg); padding:2px 8px; border-radius:6px; align-self:flex-start;">
                  ${agT('tbZeroKidsWarn')}
                </span>
              ` : ''}
            </div>

            <!-- Col 3: Fluid 5 Places Grid + Expired Options -->
            <div style="min-width:0;">
              <div style="display:grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap:6px;">
                ${placesHtml}
              </div>
              ${expiredHtml}
            </div>
          </div>
        `;
      }).join('');

      gridEl.innerHTML = `
        <div style="width:100%; min-width:0;">
          <div style="display:grid; grid-template-columns: 106px 324px 1fr; gap:14px; padding:8px 14px; background:var(--lm-card-sub); border-bottom:1px solid var(--lm-border); font-size:11px; font-weight:600; color: var(--lm-ink-dim);">
            <div>${agT('colSlot')}</div>
            <div>${agT('colCategories')}</div>
            <div>${agT('colPlaces')}</div>
          </div>
          ${rowsHtml}
        </div>
      `;
      return;
    }

    // MODE B: WEEKLY PLANNING & SUPPLIER / KITCHEN ORDER RECAP (Section 7 — Replaces Excel)
    if (agendaViewMode === 'weekly_recap') {
      gridEl.style.display = 'block';
      const allActive = store.getAll().filter(b => b.status !== 'cancelled' && b.status !== 'option_expired');
      const dayBookings = allActive.filter(b => b.date === adminState.selectedDate);

      const computeOrderRecap = (list) => {
        let cakes = 0, sweetDonuts = 0, funMeals = 0, vipMeals = 0, pizzas = 0, vegetarian = 0, bongoCount = 0, playingParents = 0;
        list.forEach(b => {
          const p = b.players || 0;
          if (b.packageId === 'sweet') sweetDonuts += p;
          if (b.packageId === 'fun' || b.packageId === 'fun_party_laser' || b.packageId === 'school_fritday') funMeals += p;
          if (b.packageId === 'vip' || b.packageId === 'tb_vip') vipMeals += p;
          if (b.packageId === 'pizza_laser' || b.packageId === 'tb_pizza' || b.packageId === 'pizza_party') pizzas += p;
          if ((b.addons || []).some(a => a.id === 'cake')) cakes += 1;
          if (b.dietaryRegimes && b.dietaryRegimes.vegetarianCount) vegetarian += Number(b.dietaryRegimes.vegetarianCount);
          if (b.bongoCode || b.hasBongo) bongoCount += 1;
          if (b.playingParents) playingParents += Number(b.playingParents);
        });
        return { cakes, sweetDonuts, funMeals, vipMeals, pizzas, vegetarian, bongoCount, playingParents };
      };

      const refDate = new Date((adminState.selectedDate || getLocalTodayDateStr()) + 'T12:00:00');
      const monIdx = (refDate.getDay() + 6) % 7;
      const weekStartD = new Date(refDate);
      weekStartD.setDate(refDate.getDate() - monIdx);
      const weekEndD = new Date(weekStartD);
      weekEndD.setDate(weekStartD.getDate() + 6);
      const weekStartStr = toLocalDateStr(weekStartD);
      const weekEndStr = toLocalDateStr(weekEndD);
      const weekBookings = allActive.filter(b => b.date >= weekStartStr && b.date <= weekEndStr);

      const dayRecap = computeOrderRecap(dayBookings);
      const weekRecap = computeOrderRecap(weekBookings);

      gridEl.innerHTML = `
        <div style="padding:16px 18px; background:var(--lm-card);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
            <div style="font-size:12.5px; font-weight:700; color:var(--lm-ink);">
              Planning Hebdomadaire (Lun ${escapeHtml(weekStartStr)} → Dim ${escapeHtml(weekEndStr)}) · ${weekBookings.length} session(s)
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.exportWeeklyPlanningXlsx('${escapeHtml(adminState.selectedDate)}')">Exporter Semaine (.xlsx)</button>
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.printWeeklyPlanning('${escapeHtml(adminState.selectedDate)}')">Imprimer Semaine</button>
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.copyOutlookIcsUrl()">Flux Outlook (.ics)</button>
            </div>
          </div>
          <div style="display:grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap:10px; margin-bottom:16px;">
            <div class="kpi-card" style="padding:12px 14px; background:var(--lm-card); border:1px solid var(--lm-border); border-radius:12px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="font-size:11.5px; color: var(--lm-ink-dim); font-weight:600;">${agT('recapCakes')}</div>
                <span style="width:24px; height:24px; border-radius:50%; background:var(--lm-rose-bg); color: var(--lm-rose-ink); display:inline-flex; align-items:center; justify-content:center;">${icon('cake', '', 12)}</span>
              </div>
              <div style="font-size:20px; font-weight:700; color: var(--lm-ink); margin-top:4px; font-variant-numeric:tabular-nums;">${dayRecap.cakes} <span style="font-size:11.5px; font-weight:500; color: var(--lm-ink-dim);">${agT('dayUnit')} · ${weekRecap.cakes} ${agT('weekUnit')}</span></div>
            </div>
            <div class="kpi-card" style="padding:12px 14px; background:var(--lm-card); border:1px solid var(--lm-border); border-radius:12px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="font-size:11.5px; color: var(--lm-ink-dim); font-weight:600;">${agT('recapDonuts')}</div>
                <span style="width:24px; height:24px; border-radius:50%; background:var(--lm-brand-soft); color: var(--lm-brand-ink); display:inline-flex; align-items:center; justify-content:center;">${icon('sparkles', '', 12)}</span>
              </div>
              <div style="font-size:20px; font-weight:700; color: var(--lm-ink); margin-top:4px; font-variant-numeric:tabular-nums;">${dayRecap.sweetDonuts} <span style="font-size:11.5px; font-weight:500; color: var(--lm-ink-dim);">${agT('dayUnit')} · ${weekRecap.sweetDonuts} ${agT('weekUnit')}</span></div>
            </div>
            <div class="kpi-card" style="padding:12px 14px; background:var(--lm-card); border:1px solid var(--lm-border); border-radius:12px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="font-size:11.5px; color: var(--lm-ink-dim); font-weight:600;">${agT('recapFun')}</div>
                <span style="width:24px; height:24px; border-radius:50%; background:var(--lm-warn-bg); color: var(--lm-warn-ink); display:inline-flex; align-items:center; justify-content:center;">${icon('utensils', '', 12)}</span>
              </div>
              <div style="font-size:20px; font-weight:700; color: var(--lm-ink); margin-top:4px; font-variant-numeric:tabular-nums;">${dayRecap.funMeals} <span style="font-size:11.5px; font-weight:500; color: var(--lm-ink-dim);">${agT('dayUnit')} · ${weekRecap.funMeals} ${agT('weekUnit')}</span></div>
            </div>
            <div class="kpi-card" style="padding:12px 14px; background:var(--lm-card); border:1px solid var(--lm-border); border-radius:12px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="font-size:11.5px; color: var(--lm-ink-dim); font-weight:600;">${agT('recapVip')}</div>
                <span style="width:24px; height:24px; border-radius:50%; background:var(--lm-ok-bg); color: var(--lm-ok-ink); display:inline-flex; align-items:center; justify-content:center;">${icon('crown', '', 12)}</span>
              </div>
              <div style="font-size:20px; font-weight:700; color: var(--lm-ink); margin-top:4px; font-variant-numeric:tabular-nums;">${dayRecap.vipMeals} <span style="font-size:11.5px; font-weight:500; color: var(--lm-ink-dim);">${agT('dayUnit')} · ${weekRecap.vipMeals} ${agT('weekUnit')}</span></div>
            </div>
            <div class="kpi-card" style="padding:12px 14px; background:var(--lm-card); border:1px solid var(--lm-border); border-radius:12px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="font-size:11.5px; color: var(--lm-ink-dim); font-weight:600;">${agT('recapPizzas')}</div>
                <span style="width:24px; height:24px; border-radius:50%; background:var(--lm-brand-soft); color: var(--lm-brand-ink); display:inline-flex; align-items:center; justify-content:center;">${icon('flame', '', 12)}</span>
              </div>
              <div style="font-size:20px; font-weight:700; color: var(--lm-ink); margin-top:4px; font-variant-numeric:tabular-nums;">${dayRecap.pizzas} <span style="font-size:11.5px; font-weight:500; color: var(--lm-ink-dim);">${agT('dayUnit')} · ${weekRecap.pizzas} ${agT('weekUnit')}</span></div>
            </div>
          </div>

          <table class="data-table" style="width:100%;">
            <thead>
              <tr>
                <th>${agT('thTimeArena')}</th>
                <th>${agT('thTable')}</th>
                <th>${agT('thClient')}</th>
                <th>${agT('thFormula')}</th>
                <th>${agT('thGuests')}</th>
                <th>${agT('thRegimes')}</th>
                <th>${agT('thOptions')}</th>
                <th style="text-align:right;">${agT('thPosgard')}</th>
              </tr>
            </thead>
            <tbody>
              ${dayBookings.map(b => {
                const hasCake = (b.addons || []).some(a => a.id === 'cake');
                const veg = b.dietaryRegimes?.vegetarianCount || 0;
                const halalPct = b.dietaryRegimes?.halalPercent || 0;
                const isPosgardPaid = b.paymentStatus === 'fully_paid' || b.balanceDue === 0;
                const localizedPkg = (b.packageId && getPackageTitle(b.packageId, getLang())) || b.packageName;
                const arenaKey = (b.arena || 'jungle').toLowerCase();
                const arenaDisplay = arenaKey === 'prison' ? 'Arène Prison' : (arenaKey === 'combined' || arenaKey === 'fusion' ? 'Mode Fusion' : 'Arène Jungle');
                return `
                  <tr class="booking-table-row" onclick="window.viewBooking('${b.id}')" style="cursor:pointer;">
                    <td>
                      <strong style="color: var(--lm-ink); font-variant-numeric:tabular-nums;">${b.timeSlot || b.startTime}</strong>
                      <div style="font-size:11.5px; color: var(--lm-ink-dim); margin-top:1px;">${arenaDisplay}</div>
                    </td>
                    <td onclick="event.stopPropagation();">
                      <select onchange="window.handleUpdateBookingTable('${b.id}', this.value)" style="appearance:none; -webkit-appearance:none; background:var(--lm-card) url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E&quot;) no-repeat right 9px center; background-size:11px; color: var(--lm-ink); border:1px solid var(--lm-border-strong); border-radius:999px; height:28px; padding:0 26px 0 11px; font-weight:600; font-size:12px; cursor:pointer;">
                        ${[1,2,3,4,5,6,7,8].map(n => `<option value="${n}" ${Number(b.tableNumber) === n ? 'selected' : ''}>${agT('thTable')} ${n}</option>`).join('')}
                      </select>
                    </td>
                    <td><strong>${b.companyName || b.customerName}</strong>${b.childName ? `<br><span style="font-size:11.5px; color: var(--lm-ink-dim);">${agT('childPrefix')} ${b.childName} (${b.childAge || 10} ${agT('yearsShort')})</span>` : ''}</td>
                    <td>${localizedPkg}</td>
                    <td>
                      <strong>${b.players} p.</strong>
                      ${b.playingParents ? `<br><span style="font-size:11.5px; color: var(--lm-ink-dim);">+ ${b.playingParents} ${agT('playingParentsSuffix')}</span>` : ''}
                    </td>
                    <td>
                      ${hasCake ? `<span style="color: var(--lm-ink); font-weight:600; display:inline-flex; align-items:center; gap:4px;">${icon('cake', '', 13)} <span>${agT('cakeYes')}</span></span><br>` : ''}
                      ${(veg > 0 || halalPct > 0) ? `<span style="font-size:12px;">${agT('vegShort')}: <strong>${veg}</strong> · ${agT('halalShort')}: <strong>${halalPct}%</strong></span>` : `<span style="font-size:12px; color: var(--lm-ink-dim);">${b.specialNotes || '—'}</span>`}
                    </td>
                    <td>
                      ${b.budgetLimitedNoExtras ? `<span style="background:var(--lm-err-bg); color: var(--lm-err-ink); border:1px solid var(--lm-err-border); padding:2px 8px; border-radius:999px; font-weight:600; font-size:11px;">${agT('budgetZeroExtra')}</span> ` : ''}
                      ${b.bongoCode ? `<span style="background:var(--lm-warn-bg); color: var(--lm-warn-ink); border:1px solid var(--lm-warn-border); padding:2px 8px; border-radius:999px; font-weight:600; font-size:11px;">Bongo: ${b.bongoCode}</span>` : ''}
                      ${!b.budgetLimitedNoExtras && !b.bongoCode ? `<span style="color: var(--lm-ink-dim); font-size:12px;">—</span>` : ''}
                    </td>
                    <td style="text-align:right; white-space:nowrap;" onclick="event.stopPropagation();">
                      <div style="display:inline-flex; align-items:center; gap:6px; justify-content:flex-end;">
                        ${isPosgardPaid ? `
                          <button type="button" onclick="window.handleTogglePosgardPaid('${b.id}', false)" style="height:28px; padding:0 11px; border-radius:999px; border:1px solid var(--lm-ok-border); background:var(--lm-ok-bg); color: var(--lm-ok-ink); font-size:11.5px; font-weight:700; display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
                            ${icon('check', '', 12)}
                            <span>${agT('paidShort')}</span>
                          </button>
                        ` : `
                          <button type="button" onclick="window.handleTogglePosgardPaid('${b.id}', true)" style="height:28px; padding:0 11px; border-radius:999px; border:1px solid var(--lm-border-strong); background:var(--lm-card); color: var(--lm-ink); font-size:11.5px; font-weight:600; display:inline-flex; align-items:center; gap:5px; cursor:pointer;" title="Cliquer pour marquer comme encaissé">
                            <span style="width:6px; height:6px; border-radius:50%; background:#F59E0B;"></span>
                            <span>${agT('remShort')} ${formatMoney(b.balanceDue)}</span>
                          </button>
                        `}
                        <button type="button" class="macos-row-details-btn" onclick="window.viewBooking('${b.id}')">
                          <span>${getLang() === 'nl' ? 'Details' : (getLang() === 'en' ? 'Details' : 'Détails')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    // MODE D: INTERACTIVE FLOORPLAN & TABLES MAP (Drag & Drop across Arenas 1-2, Fusion, Minigolf & Tables 1-8 + Live Vest Maintenance)
    if (agendaViewMode === 'floorplan') {
      gridEl.style.display = 'block';
      const eq = store.getArenaEquipmentConfig();
      const dayBookingsAll = (store.getBookingsByDate(adminState.selectedDate) || []).filter(b => b.status !== 'cancelled' && b.status !== 'option_expired');
      const filtered = floorplanHourFilter === 'all'
        ? dayBookingsAll
        : dayBookingsAll.filter(b => {
            const s = (b.startTime || (b.timeSlot ? b.timeSlot.split(' - ')[0].trim() : '14:00')).slice(0, 2);
            return s === floorplanHourFilter.slice(0, 2);
          });

      const renderChip = (b, chipResId, chipKind) => {
        const title = escapeHtml(b.companyName || (b.childName ? `${b.childName} (${b.childAge || 10}a)` : b.customerName));
        const timeStr = escapeHtml(b.startTime || (b.timeSlot ? b.timeSlot.split(' - ')[0] : '14:00'));
        const hasDiet = Boolean(b.specialNotes && b.specialNotes.trim());
        const due = Number(b.balanceDue || 0);
        return `
          <div class="floorplan-booking-chip" draggable="true"
               ondragstart="window.lmTimelineDragStart(event, '${escapeHtml(b.id)}', '${chipResId}', '${chipKind}')"
               ondragend="window.lmTimelineDragEnd()"
               onclick="window.openBookingDetailModal && window.openBookingDetailModal('${escapeHtml(b.id)}')">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <strong style="font-size:12px; color:var(--lm-ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${title}</strong>
              <span style="font-size:11px; font-weight:700; color:var(--lm-brand-ink); white-space:nowrap;">${timeStr} · ${b.players || 0}p</span>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:11px; color:var(--lm-ink-dim);">
              <span>${escapeHtml((b.packageId && getPackageTitle(b.packageId, getLang())) || b.packageName)} · T${b.tableNumber || 1}</span>
              <span>
                ${hasDiet ? '<span style="color:var(--lm-warn-ink); font-weight:700;">Allergies</span> · ' : ''}
                ${due > 0 ? `<strong style="color:var(--lm-warn-ink);">Solde ${formatMoney(due)}</strong>` : '<strong style="color:var(--lm-ok-ink);">Soldé</strong>'}
              </span>
            </div>
          </div>
        `;
      };

      const renderZone = (resId, title, badgeText, list) => {
        const chipKind = String(resId).startsWith('table') ? 'table' : (resId === 'minigolf' ? 'minigolf' : 'arena');
        return `
        <div class="floorplan-zone" data-drop-res="${resId}"
             ondragover="window.lmTimelineDragOver(event, '', '${resId === 'jungle' || resId === 'prison' || resId === 'combined' ? resId : ''}', '${resId}')"
             ondragleave="window.lmTimelineDragLeave(event)"
             ondrop="window.lmTimelineDropOnResource(event, '${resId}')">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; border-bottom:1px solid var(--lm-divider); padding-bottom:6px;">
            <strong style="font-size:12.5px; color:var(--lm-ink);">${title}</strong>
            <span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; background:var(--lm-track); color:var(--lm-ink-muted); border:1px solid var(--lm-border);">${badgeText}</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${list.length ? list.map(b => renderChip(b, resId, chipKind)).join('') : '<div style="font-size:11.5px; color:var(--lm-ink-dim); padding:10px 4px; text-align:center;">Glisser un groupe ici</div>'}
          </div>
        </div>
      `;
      };

      const jungleList = filtered.filter(b => (b.arena || 'jungle') === 'jungle');
      const prisonList = filtered.filter(b => b.arena === 'prison');
      const fusionList = filtered.filter(b => b.arena === 'combined' || b.arena === 'fusion');
      const golfList = filtered.filter(hasMinigolfAddon);

      const junglePlayers = jungleList.concat(fusionList).reduce((s, b) => s + Number(b.players || 0), 0);
      const prisonPlayers = prisonList.concat(fusionList).reduce((s, b) => s + Number(b.players || 0), 0);

      const hoursOpts = ['all', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];

      gridEl.innerHTML = `
        <div class="floorplan-wrap">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <div class="segmented-pills-bar">
              ${hoursOpts.map(h => `
                <button type="button" class="pill-filter-btn ${floorplanHourFilter === h ? 'active' : ''}" onclick="window.setFloorplanHourFilter('${h}')">
                  ${h === 'all' ? 'Toute la journée' : h}
                </button>
              `).join('')}
            </div>
            <span style="font-size:12px; color:var(--lm-ink-dim); font-weight:600;">
              Glisser-déposer une réservation sur une arène ou une table pour la déplacer
            </span>
          </div>

          <div class="floorplan-arenas-grid">
            ${renderZone('jungle', 'Arène 1 · Jungle (22 max)', `${junglePlayers} joueurs (${jungleList.length} grps)`, jungleList)}
            ${renderZone('prison', 'Arène 2 · Prison (22 max)', `${prisonPlayers} joueurs (${prisonList.length} grps)`, prisonList)}
            ${renderZone('combined', 'Mode Fusion (2 Arènes · 44 max)', `${fusionList.length} groupe(s)`, fusionList)}
            ${renderZone('minigolf', 'Minigolf Fluo 18 Trous', `${golfList.length} groupe(s)`, golfList)}
          </div>

          <div style="font-size:12.5px; font-weight:700; color:var(--lm-ink); margin-top:4px;">Tables Anniversaires & Restauration (Glisser-déposer pour réassigner)</div>
          <div class="floorplan-tables-grid">
            ${[1, 2, 3, 4, 5, 6, 7, 8].map(tNum => {
              const tList = filtered.filter(b => Number(b.tableNumber || 1) === tNum);
              const tTitle = tNum === 1 ? 'Table 1 (VIP)' : `Table ${tNum}`;
              return renderZone(`table${tNum}`, tTitle, `${tList.length} groupe(s)`, tList);
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    // MODE C: CONTINUOUS-SPAN ARENAS & TABLES GANTT VIEW (Zero hourly duplicates + Section Separation)
    gridEl.style.display = 'block';
    const hours = ["11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00"];
    const arenaResources = [
      { id: "jungle", name: t('arenaJungle') || 'Arène 1 · Jungle (Max 22)', type: "arena", iconSvg: icon('tree', 'text-green', 15) },
      { id: "prison", name: t('arenaPrison') || 'Arène 2 · Prison (Max 22)', type: "arena", iconSvg: icon('lock', 'text-cyan', 15) },
      { id: "combined", name: "Mode Fusion (2 Arènes · Max 44)", type: "arena", iconSvg: icon('sparkles', 'text-pink', 15) },
      { id: "minigolf", name: t('facilityMinigolf') || 'Minigolf Fluo 18 Trous', type: "facility", iconSvg: icon('flag', 'text-amber', 15) }
    ];
    const tableResources = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
      id: `table${n}`,
      name: n === 1 ? 'Table 1 (VIP)' : `Table ${n} (${t('snack') || 'Goûter'})`,
      type: 'table',
      iconSvg: icon(n === 1 ? 'crown' : 'table', n === 1 ? 'text-pink' : 'text-secondary', 15)
    }));

    let dateBookings = [];
    try {
      dateBookings = (store.getBookingsByDate(adminState.selectedDate) || []).filter(b => b && b.status !== 'cancelled' && b.status !== 'option_expired');
    } catch (err) {
      console.warn('Error fetching bookings by date:', err);
      dateBookings = [];
    }

    const renderResourceRow = (res) => {
      const rowBookings = dateBookings.filter(b => {
        if (res.type === 'arena') {
          const arenaVal = (b.arena || 'jungle').toLowerCase();
          if (res.id === 'combined') return arenaVal === 'combined' || arenaVal === 'fusion';
          return arenaVal === res.id;
        }
        if (res.type === 'table') {
          const tNum = parseInt(res.id.replace('table', ''), 10);
          const bookingTable = b.tableNumber != null ? Number(b.tableNumber) : null;
          return bookingTable === tNum;
        }
        if (res.id === 'minigolf') return hasMinigolfAddon(b);
        return false;
      });

      const placedItems = packGanttLanes(rowBookings.map(booking => {
        const span = getBookingTimeSpan(booking);
        const rawStartCol = Math.floor(span.startMins / 60) - 11; // 0..11
        const startCol0 = Math.max(0, Math.min(11, rawStartCol));
        const endColExcl = Math.max(startCol0 + 1, Math.min(12, Math.ceil(span.endMins / 60) - 11));
        return {
          booking,
          span,
          startCol: startCol0 + 1, // 1-based CSS grid column (1..12)
          endCol: endColExcl + 1,  // 1-based exclusive end column
          colSpan: Math.max(1, endColExcl - startCol0)
        };
      }));

      const cellsHtml = hours.map((h, hIdx) => {
        const dropArenaArg = res.type === 'arena' ? res.id : '';
        return `<div class="timeline-cell" style="grid-column:${hIdx + 1};" data-res="${res.id}" data-hour="${h}" ondragover="window.lmTimelineDragOver(event, '${h}', '${dropArenaArg}', '${res.id}')" ondragleave="window.lmTimelineDragLeave(event)" ondrop="window.lmTimelineDropOnResource(event, '${res.id}', '${h}')"></div>`;
      }).join('');

      const barsHtml = placedItems.map(({ booking, span, startCol, colSpan, lane }) => {
        const pkgClass = booking.packageId === 'sweet' ? 'block-sweet' :
                         booking.packageId === 'fun' ? 'block-fun' :
                         booking.packageId === 'vip' ? 'block-vip' : 'block-standard';
        const displayTitle = escapeHtml(booking.companyName || (booking.childName ? `${booking.childName} (${booking.childAge || 10}a)` : (booking.customerName || `Dossier #${booking.id}`)));
        const dragKind = res.type === 'table' ? 'table' : (res.id === 'minigolf' ? 'minigolf' : 'arena');
        const tableChip = res.type !== 'table' ? `T${booking.tableNumber || 1} · ` : '';
        const minigolfRemoveBtn = res.id === 'minigolf'
          ? `<button type="button" onclick="event.stopPropagation(); window.lmRemoveMinigolfAddon('${escapeHtml(booking.id)}')" title="Retirer Minigolf" style="width:18px; height:18px; border-radius:50%; border:1px solid var(--lm-border-strong); background:var(--lm-card); color:var(--lm-ink-dim); font-size:11px; line-height:1; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; padding:0; flex-shrink:0;">×</button>`
          : '';

        return `
          <div class="booking-block ${pkgClass}" style="grid-column:${startCol} / span ${colSpan}; grid-row:${lane};"
               data-id="${escapeHtml(booking.id)}" data-res="${res.id}"
               draggable="true"
               ondragstart="window.lmTimelineDragStart(event, '${escapeHtml(booking.id)}', '${res.id}', '${dragKind}')"
               ondragend="window.lmTimelineDragEnd()"
               title="${displayTitle} · ${span.startStr}–${span.endStr} · ${booking.players || 0} pers. · Table ${booking.tableNumber || 1}">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:4px; min-width:0;">
              <div class="block-title">${displayTitle}</div>
              ${minigolfRemoveBtn}
            </div>
            <div class="block-sub">
              <span style="display:inline-flex; align-items:center; gap:3px; font-weight:600;">${icon('users', '', 11)} ${booking.players || 0}p</span>
              <span style="opacity:0.88;">· ${tableChip}${span.startStr}–${span.endStr}</span>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="gantt-row" data-resource-row="${res.id}">
          <div class="resource-header-cell">
            <span style="display:inline-flex; align-items:center;">${res.iconSvg}</span>
            <span>${res.name}</span>
          </div>
          <div class="gantt-track" data-track-res="${res.id}">
            ${cellsHtml}
            ${barsHtml}
          </div>
        </div>
      `;
    };

    const hoursHeaderHtml = `
      <div class="gantt-row">
        <div class="resource-header-cell">${t('colResource') || 'Ressources & Salles'}</div>
        <div class="gantt-hours-header">
          ${hours.map(h => `<div class="time-header-cell">${h}</div>`).join('')}
        </div>
      </div>
    `;

    gridEl.innerHTML = `
      <div class="timeline-gantt-board">
        ${hoursHeaderHtml}
        <div class="gantt-section-divider">Arènes Laser &amp; Activités (glisser pour changer d'arène ou d'horaire)</div>
        ${arenaResources.map(renderResourceRow).join('')}
        <div class="gantt-section-divider">Tables Anniversaires &amp; Repas (glisser entre Tables 1 → 8)</div>
        ${tableResources.map(renderResourceRow).join('')}
      </div>
    `;

    // Attach click handler on booking blocks
    gridEl.querySelectorAll('.booking-block').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = e.currentTarget.dataset.id;
        openBookingDetailModal(id);
      });
    });

    // Attach click handler on empty cells to quick book
    gridEl.querySelectorAll('.timeline-cell').forEach(cell => {
      cell.addEventListener('click', (e) => {
        if (e.target.closest('.booking-block')) return;
        const resId = cell.dataset.res;
        const hour = cell.dataset.hour;
        const qbDateInput = document.getElementById('qb-date');
        if (qbDateInput) qbDateInput.value = adminState.selectedDate;
        adminCallbacks.openQuickBookingModal();
      });
    });
  } catch (fatalErr) {
    console.error('Fatal error in renderTimeline():', fatalErr);
  }
}

window.exportWeeklyPlanningXlsx = (refDateStr) => {
  const sheets = buildWeeklyPlanningSheets(refDateStr || adminState.selectedDate, store.getAll());
  downloadMultiSheetXlsx(`LaserMagic-Planning-Semaine-${refDateStr || adminState.selectedDate}.xlsx`, sheets);
  showAdminToast('Classeur Excel Planning Semaine (.xlsx) téléchargé.');
};

window.printWeeklyPlanning = (refDateStr) => {
  const sheets = buildWeeklyPlanningSheets(refDateStr || adminState.selectedDate, store.getAll());
  const rows = sheets[0]?.rows || [];
  const win = window.open('', '_blank');
  if (!win) {
    showAdminToast('Autorisez les fenêtres contextuelles pour imprimer la feuille semaine.', 'error');
    return;
  }
  const head = rows[0] || [];
  const body = rows.slice(1);
  win.document.write(`<!DOCTYPE html><html><head><title>Planning Semaine Laser Magic</title><style>body{font-family:sans-serif;padding:20px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style></head><body><h2>Laser Magic · Planning Semaine (${escapeHtml(refDateStr || '')})</h2><table><thead><tr>${head.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table><script>window.print();</script></body></html>`);
  win.document.close();
};

window.copyOutlookIcsUrl = async () => {
  const icsUrl = `${window.location.origin}/.netlify/functions/calendar-feed?token=YOUR_CALENDAR_FEED_TOKEN`;
  try {
    await navigator.clipboard?.writeText(icsUrl);
    showAdminToast('URL du flux Outlook (.ics) copiée ! Remplacez par votre CALENDAR_FEED_TOKEN.');
  } catch {
    showAdminToast(`Flux Outlook (.ics) : ${icsUrl}`);
  }
};

// 2. BOOKINGS MASTER TABLE VIEW & BULK ACTIONS
