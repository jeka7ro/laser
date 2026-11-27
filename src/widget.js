// Laser Magic - Client Booking Widget Controller
// Multi-lingual: FR, NL, EN (No Romanian)

import { t, getLang, setLang, translations, formatMoney, escapeHtml } from './i18n.js';
import { store, IS_DEMO_MODE, generateAccessToken, OFFICIAL_PACKAGES_CATALOG, computeVatBreakdown, generateStructuredCommunication, toLocalDateStr } from './store.js';
import { icon } from './icons.js';
import { getWhatsAppUrl, generateConfirmationEmailHtml, getClientPortalUrl } from './notifications.js';
import { formatBelgianVat, lookupViesOrKboCompany, searchEnterpriseSuggestions } from './companyLookup.js';
import { getLegalFooterHtml, getLegalConfig, bindLegalModalTriggers } from './legalConfig.js';
import { downloadPdfDocument } from './officeExport.js';
import { computeB2bPaymentSchedule } from './b2bFinance.js';
import { buildConsentAuditEntry, initCookieConsentBanner } from './complianceEngine.js';

// Global Widget State (Supports the 4 Client Universes from Section 0 bis & Annex 8)
const state = {
  step: 1,
  universe: 'birthday', // 'birthday' | 'family' | 'teambuilding' | 'school'
  category: 'birthday',
  subFilter: 'all', // 'all' | 'short' | 'dinner'
  selectedPackage: null,
  selectedDate: null,
  selectedSlot: null,
  playersCount: 10,
  playingParents: 0,
  schoolChaperones: 3,
  freePlayAdults: 6,
  freePlayChildren: 4,
  dietaryRegimes: {
    vegetarianCount: 0,
    halalPercent: 0,
    allergies: ''
  },
  childName: '',
  childAge: 10,
  childBirthDate: '',
  addons: {
    extra_laser: false,
    extra_minigolf: false,
    cake: false,
    castle: false,
    arcade_tokens: 0,
    extra_drinks: false,
    b2b_photobooth: false,
    b2b_dj: false,
    b2b_quiz: false,
    b2b_beerwine: false,
    b2b_kermis_food: false,
    b2b_extra_hour: false
  },
  b2bCustomNote: '',
  organizer: {
    name: '',
    email: '',
    phone: '',
    notes: '',
    termsAgreed: false,
    art9Consent: false,
    marketingOptIn: false
  },
  invoice: {
    requested: false,
    companyName: '',
    vatNumber: '',
    billingAddress: '',
    poNumber: '',
    budgetLimitedNoExtras: false
  },
  voucherCode: '',
  remoteVoucher: null,
  hasBongo: false,
  b2bValidationMode: 'invoice', // 'invoice' (firm booking) | 'quote_option' (7-day option in agenda)
  paymentMethod: 'bancontact', // 'bancontact', 'payconiq', 'stripe', 'onsite', 'invoice'
  depositMode: '30', // '30' (Fixed 20€ for B2C!) or '100'
  currentMonthDate: new Date(),
  lastCreatedBooking: null
};

// Map official Annex 8 catalog for all 4 universes
const packagesData = OFFICIAL_PACKAGES_CATALOG;

function getPkgTitle(pkg) {
  if (!pkg) return 'Formule Laser Magic';
  const lang = getLang() || 'fr';
  if (pkg.title && typeof pkg.title === 'object') return pkg.title[lang] || pkg.title.fr;
  if (pkg.titleKey && t(pkg.titleKey) !== pkg.titleKey) return t(pkg.titleKey);
  return pkg.titleDefault || pkg.id;
}

function getPkgTagline(pkg) {
  if (!pkg) return '';
  const lang = getLang() || 'fr';
  if (pkg.tagline && typeof pkg.tagline === 'object') return pkg.tagline[lang] || pkg.tagline.fr;
  if (pkg.taglineKey && t(pkg.taglineKey) !== pkg.taglineKey) return t(pkg.taglineKey);
  return pkg.tagline || '';
}

function getPkgDuration(pkg) {
  if (!pkg) return '2h';
  const lang = getLang() || 'fr';
  if (pkg.durationLabel && typeof pkg.durationLabel === 'object') return pkg.durationLabel[lang] || pkg.durationLabel.fr;
  if (pkg.durationKey && t(pkg.durationKey) !== pkg.durationKey) return t(pkg.durationKey);
  return pkg.duration || '2h';
}

function getPkgFeatures(pkg) {
  if (!pkg) return [];
  const lang = getLang() || 'fr';
  if (pkg.features && !Array.isArray(pkg.features) && typeof pkg.features === 'object') {
    return pkg.features[lang] || pkg.features.fr || [];
  }
  if (pkg.featuresKey && Array.isArray(t(pkg.featuresKey))) return t(pkg.featuresKey);
  return Array.isArray(pkg.features) ? pkg.features : [];
}


// Available time slots based on category and duration
const timeSlots = {
  birthday_2h: [
    "13:30 - 15:30",
    "14:00 - 16:00",
    "14:30 - 16:30",
    "16:00 - 18:00",
    "16:30 - 18:30",
    "17:00 - 19:00"
  ],
  birthday_3h: [
    "11:00 - 14:00",
    "14:00 - 17:00",
    "15:00 - 18:00",
    "16:30 - 19:30"
  ],
  standard: [
    "14:00 - 14:45",
    "15:00 - 15:45",
    "16:00 - 16:45",
    "17:00 - 17:45",
    "18:00 - 18:45",
    "19:00 - 19:45",
    "20:00 - 20:45",
    "21:00 - 21:45"
  ]
};

export function initWidget() {
  const urlParams = new URLSearchParams(window.location.search);
  const requestedLang = urlParams.get('lang') || localStorage.getItem('laser_magic_lang') || localStorage.getItem('laser_admin_lang');
  if (requestedLang && ['fr', 'nl', 'en'].includes(requestedLang.toLowerCase())) {
    setLang(requestedLang.toLowerCase(), false);
  }

  const reqUniverse = urlParams.get('universe');
  if (reqUniverse && ['birthday', 'family', 'teambuilding', 'school'].includes(reqUniverse)) {
    state.universe = reqUniverse;
    state.category = reqUniverse;
  }

  // Default package for active universe
  const liveCatalog = store.getPackagesCatalog();
  const initialList = liveCatalog[state.universe] || liveCatalog.birthday || packagesData[state.universe] || packagesData.birthday;
  state.selectedPackage = initialList[1] || initialList[0];

  // Default date to upcoming Saturday or today (local Brussels timezone safe)
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
  state.selectedDate = toLocalDateStr(d);
  state.selectedSlot = "14:00 - 16:00";

  setupEventListeners();

  const activeLang = getLang();
  document.querySelectorAll('.lang-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.lang === activeLang);
  });

  applyUniverseTheme(state.universe);
  renderAll();
  initCookieConsentBanner(getLang() || 'fr');

  // Listen to live store changes (so opening a :30 slot or blocking a place in Admin updates Widget immediately!)
  store.subscribe(() => {
    if (state.step === 1) renderStep1();
    if (state.step === 2) renderStep2();
    if (state.step === 3) renderStep3();
  });

  const requestedStep = parseInt(urlParams.get('step'));
  if (requestedStep && requestedStep >= 1 && requestedStep <= 5) {
    if (requestedStep === 5) {
      const demoBooking = store.getAll()[0];
      if (demoBooking) {
        state.lastCreatedBooking = demoBooking;
        renderSuccessScreen(demoBooking);
      }
    }
    goToStep(requestedStep);
  }

  notifyParentResize();
}

function applyUniverseTheme(univ) {
  state.universe = univ;
  state.category = univ;

  const containerEl = document.querySelector('.widget-container');
  if (containerEl) {
    containerEl.setAttribute('data-universe', univ);
  }

  document.querySelectorAll('.universe-pill').forEach(pill => {
    const isAct = pill.dataset.universe === univ;
    pill.classList.toggle('active', isAct);
    pill.setAttribute('aria-selected', isAct ? 'true' : 'false');
  });

  // Update universe context banner & headings
  const bannerEl = document.getElementById('universe-context-banner');
  const headEl = document.getElementById('step1-universe-heading');
  const subEl = document.getElementById('step1-universe-subheading');

  if (univ === 'birthday') {
    state.invoice.requested = false;
    state.paymentMethod = 'bancontact';
    if (headEl) headEl.textContent = "Anniversaires Enfants (7–15 ans)";
    if (subEl) subEl.textContent = "2 parties de Laser Game + goûter/repas + 1 jeton Luna Park (arcade) offert à chaque enfant. Acompte fixe : 20 €.";
    if (bannerEl) {
      bannerEl.innerHTML = `
        <span style="color:var(--laser-cyan); font-weight:700; display:inline-flex; align-items:center; gap:6px;">
          ${icon('cake', '', 15)}
          <span>Formules Anniversaire Laser Magic · Dès 8 enfants (min. 7 ans)</span>
        </span>
        <span style="color:var(--text-secondary); font-size:0.76rem;">Acompte fixe 20 € · Nombre modifiable librement chaque semaine jusqu'à J-7 via votre lien personnel</span>
      `;
    }
  } else if (univ === 'teambuilding') {
    state.invoice.requested = true;
    state.paymentMethod = 'invoice';
    if (headEl) headEl.textContent = "Team Building & Événements d'Entreprise (B2B)";
    if (subEl) subEl.textContent = "Capacité de 44 joueurs simultanés (2 arènes de 22) · Devis instantané avec TVA ventilée (6% / 12% / 21%) · Facturation Peppol & PO.";
    if (bannerEl) {
      bannerEl.innerHTML = `
        <span style="color:var(--laser-cyan); font-weight:700; display:inline-flex; align-items:center; gap:6px;">
          ${icon('building', '', 15)}
          <span>Références : Deloitte · Solvay · Proximus · ING · KBC (44 joueurs simultanés / 2 arènes)</span>
        </span>
        <span style="color:var(--text-secondary); font-size:0.76rem;">Bon cadeau 12 € offert/pers. · Devis instantané PDF + Option 7 jours · Envoi Peppol</span>
      `;
    }
  } else if (univ === 'school') {
    state.invoice.requested = true;
    state.paymentMethod = 'invoice';
    if (headEl) headEl.textContent = "Sorties Scolaires & Journées Écoles (30 à 300 élèves)";
    if (subEl) subEl.textContent = "Encadrement dédié, sécurité maximale, gratuité totale pour les professeurs accompagnateurs et facturation officielle (Peppol / PO).";
    if (bannerEl) {
      bannerEl.innerHTML = `
        <span style="color:var(--laser-cyan); font-weight:700; display:inline-flex; align-items:center; gap:6px;">
          ${icon('graduationCap', '', 15)}
          <span>Sorties Scolaires Encadrées · Accompagnateurs 100 % Gratuits</span>
        </span>
        <span style="color:var(--text-secondary); font-size:0.76rem;">De 30 à 300 élèves · Facture école obligatoire (avec numéro de PO si requis)</span>
      `;
    }
  } else {
    state.invoice.requested = false;
    state.paymentMethod = 'bancontact';
    if (headEl) headEl.textContent = "Famille, Amis, EVG / EVJF & Parties Libres";
    if (subEl) subEl.textContent = "Formules fun 2h, soirées repas 3h (Pizza, Kermis, Chicken) ou parties libres sans minimum le mercredi après-midi et le week-end.";
    if (bannerEl) {
      bannerEl.innerHTML = `
        <span style="color:var(--laser-cyan); font-weight:700; display:inline-flex; align-items:center; gap:6px;">
          ${icon('zap', '', 15)}
          <span>Sorties Fun, EVG/EVJF (partie offerte au futur marié) & Parties Libres</span>
        </span>
        <span style="color:var(--text-secondary); font-size:0.76rem;">Sans minimum mer. 12h–17h & week-end 10h–17h · Acompte fixe 20 €</span>
      `;
    }
  }
}

function setupEventListeners() {
  // Language buttons
  document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const lang = e.currentTarget.dataset.lang;
      setLang(lang);
      document.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      applyUniverseTheme(state.universe);
      renderAll();
      notifyParentResize();
    });
  });

  // 4-Universe Selector Pills
  document.querySelectorAll('.universe-pill').forEach(pill => {
    pill.addEventListener('click', (e) => {
      const univ = e.currentTarget.dataset.universe;
      state.subFilter = 'all';
      applyUniverseTheme(univ);

      const pkgs = getAvailablePackagesForUniverse(univ);
      state.selectedPackage = pkgs[0] || packagesData.birthday[0];
      state.playersCount = Math.max(state.selectedPackage.minPlayers || 8, univ === 'school' ? 30 : 10);

      if (state.step !== 1) {
        goToStep(1);
      } else {
        renderAll();
      }
      notifyParentResize();
    });
  });

  // Footer Navigation
  const btnPrev = document.getElementById('btn-prev-step');
  const btnNext = document.getElementById('btn-next-step');

  if (btnPrev) {
    btnPrev.addEventListener('click', () => {
      if (state.step > 1) {
        goToStep(state.step - 1);
      }
    });
  }

  if (btnNext) {
    btnNext.addEventListener('click', () => {
      if (state.step < 4) {
        goToStep(state.step + 1);
      } else if (state.step === 4) {
        submitBooking();
      }
    });
  }
}

function getAvailablePackagesForUniverse(univ) {
  const catalog = store.getPackagesCatalog();
  const rawList = catalog[univ] || catalog.birthday || packagesData[univ] || packagesData.birthday;
  // Filter out formula groups blocked in Vacation Mode (Section 1, page 4: "Pendant cette période, les formules bloquées n'apparaissent plus comme réservables sur le site")
  return rawList.filter(pkg => {
    if (pkg.groupType && store.isFormulaGroupBlockedOnDate(pkg.groupType, state.selectedDate)) {
      return false;
    }
    if (state.subFilter !== 'all' && pkg.groupType && pkg.groupType !== state.subFilter) {
      return false;
    }
    return true;
  });
}

function goToStep(stepNum) {
  state.step = stepNum;

  document.querySelectorAll('.wizard-step').forEach((el, idx) => {
    const s = idx + 1;
    el.classList.remove('active', 'completed');
    if (s === stepNum) el.classList.add('active');
    else if (s < stepNum) el.classList.add('completed');
  });

  document.querySelectorAll('.step-section').forEach((sec, idx) => {
    sec.classList.remove('active');
    if (idx + 1 === stepNum) sec.classList.add('active');
  });

  const btnPrev = document.getElementById('btn-prev-step');
  const btnNext = document.getElementById('btn-next-step');
  const footerEl = document.getElementById('widget-footer');

  if (stepNum === 1 || stepNum === 5) {
    if (footerEl) footerEl.style.display = 'none';
  } else {
    if (footerEl) footerEl.style.display = 'flex';
    if (btnPrev) btnPrev.style.visibility = 'visible';
    if (btnNext) {
      if (stepNum === 4) {
        const lang = getLang() || 'fr';
        if (state.universe === 'teambuilding' || state.universe === 'school') {
          btnNext.textContent = state.b2bValidationMode === 'quote_option'
            ? (lang === 'nl' ? 'Offerte & 7-dagen optie aanvragen (zonder betaalverplichting)' : (lang === 'en' ? 'Confirm Quote & 7-Day Option (no payment obligation)' : 'Valider le Devis & Bloquer l\'Option 7 jours (sans obligation)'))
            : (lang === 'nl' ? 'Bestelling bevestigen met betaalverplichting (Factuur / PO)' : (lang === 'en' ? 'Confirm Firm Order with Obligation to Pay (Invoice)' : 'Valider la commande ferme (facture · obligation de paiement)'));
        } else {
          btnNext.textContent = t('completeBookingBtn') || 'Confirmer et payer (obligation de paiement)';
        }
        btnNext.className = 'btn btn-primary';
      } else {
        btnNext.textContent = t('step' + (stepNum + 1) + 'Title') + ' →';
        btnNext.className = 'btn btn-primary';
      }
    }
  }

  if (stepNum === 2) renderStep2();
  if (stepNum === 3) renderStep3();
  if (stepNum === 4) renderStep4();

  window.scrollTo({ top: 0, behavior: 'smooth' });
  notifyParentResize();
}

function renderAll() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    el.textContent = t(key);
  });

  applyUniverseTheme(state.universe);
  renderStep1();
  renderStep2();
  renderStep3();
  renderStep4();
  if (state.step === 5 && state.lastCreatedBooking) {
    renderSuccessScreen(state.lastCreatedBooking);
  }
}

// STEP 1: Packages per Universe (with Vacation Mode group filtering)
function renderStep1() {
  const container = document.getElementById('package-cards-container');
  const subTabsEl = document.getElementById('universe-subfilter-tabs');
  if (!container) return;

  // Render sub-filter tabs for Team Building (Formules courtes vs Formules dînatoires)
  if (subTabsEl) {
    if (state.universe === 'teambuilding') {
      const dinnerBlocked = store.isFormulaGroupBlockedOnDate('dinner', state.selectedDate);
      subTabsEl.style.display = 'flex';
      subTabsEl.innerHTML = `
        <button type="button" class="cat-tab ${state.subFilter === 'all' ? 'active' : ''}" data-sub="all">Toutes les formules disponibles</button>
        <button type="button" class="cat-tab ${state.subFilter === 'short' ? 'active' : ''}" data-sub="short">Formules Courtes (2h · Quick & Afterwork)</button>
        ${!dinnerBlocked ? `<button type="button" class="cat-tab ${state.subFilter === 'dinner' ? 'active' : ''}" data-sub="dinner">Formules Dînatoires (3h30 · Pizza, Kermis, Grill, VIP)</button>` : ''}
      `;
      subTabsEl.querySelectorAll('.cat-tab').forEach(btn => {
        btn.onclick = () => {
          state.subFilter = btn.dataset.sub;
          renderStep1();
        };
      });
    } else {
      subTabsEl.style.display = 'none';
    }
  }

  const packages = getAvailablePackagesForUniverse(state.universe);
  if (!state.selectedPackage || !packages.some(p => p.id === state.selectedPackage.id)) {
    state.selectedPackage = packages[0] || packagesData.birthday[0];
  }

  const lang = getLang() || 'fr';

  container.innerHTML = packages.map(pkg => {
    const isSelected = state.selectedPackage && state.selectedPackage.id === pkg.id;
    const title = getPkgTitle(pkg);
    const duration = getPkgDuration(pkg);
    const features = getPkgFeatures(pkg);
    const isPopular = pkg.isPopular;
    const badgeText = pkg.badge ? (pkg.badge[lang] || pkg.badge.fr) : '';
    const tagline = getPkgTagline(pkg);
    const unitLabel = state.universe === 'birthday' ? t('perChild') : (state.universe === 'school' ? '/ élève (TVAC)' : '/ pers. (TVAC)');

    return `
      <div class="package-card ${isPopular ? 'popular' : ''} ${isSelected ? 'selected' : ''}" data-pkg-id="${pkg.id}">
        <div class="package-img-wrap">
          <img src="${pkg.image}" alt="${title}" class="package-card-img" loading="lazy">
          <div class="package-img-gradient"></div>
          <div class="package-badges-float">
            <span class="badge badge-duration" style="white-space:nowrap !important;">${icon('clock', '', 11)} <span style="white-space:nowrap !important;">${duration} · Dès ${pkg.minPlayers || 8} pers.</span></span>
            ${badgeText ? `<span class="badge badge-pink" style="white-space:nowrap !important;">${badgeText}</span>` : ''}
          </div>
        </div>
        <div class="package-content">
          <div class="package-header">
            <h3 class="package-title">${title}</h3>
            ${tagline ? `<p class="package-tagline">${tagline}</p>` : ''}
          </div>
          <div class="package-price-wrap">
            <div class="package-price">${formatMoney(pkg.price)}</div>
            <div class="package-unit">${unitLabel}</div>
          </div>
          <ul class="package-features">
            ${features.map(f => `
              <li>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                <span>${f}</span>
              </li>
            `).join('')}
          </ul>
          <button type="button" class="btn btn-primary package-select-btn" style="width: 100%; justify-content: center; gap: 6px;">
            <span>${pkg.quoteOnly ? 'Demander un devis instantané' : (t('selectService') || 'Choisir cette formule')}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('.package-card').forEach(card => {
    const id = card.dataset.pkgId;
    const pkg = packages.find(p => p.id === id);
    const selectBtn = card.querySelector('.package-select-btn');

    const pickPackage = () => {
      state.selectedPackage = pkg;
      state.playersCount = Math.max(pkg.minPlayers || 8, state.playersCount);
      if (pkg.quoteOnly) {
        state.b2bValidationMode = 'quote_option';
      }
      goToStep(2);
    };

    if (selectBtn) {
      selectBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        pickPackage();
      });
    }
    card.addEventListener('click', pickPackage);
  });
}

// STEP 2: Calendar & Live 5-Place / 30-Minute Slots
async function refreshRemoteDateAvailability(dateStr) {
  if (!dateStr || IS_DEMO_MODE) return;
  const data = await store.fetchPublicDayAvailability(dateStr);
  if (data && state.step === 2 && state.selectedDate === dateStr) {
    renderCalendar();
    renderTimeSlots();
    notifyParentResize();
  }
}

function renderStep2() {
  renderCalendar();
  renderTimeSlots();
  if (state.selectedDate) {
    refreshRemoteDateAvailability(state.selectedDate);
  }
}

function renderCalendar() {
  const monthTitleEl = document.getElementById('cal-month-title');
  const gridEl = document.getElementById('cal-days-grid');
  if (!monthTitleEl || !gridEl) return;

  const year = state.currentMonthDate.getFullYear();
  const month = state.currentMonthDate.getMonth();

  const monthFormatter = new Intl.DateTimeFormat(getLang(), { month: 'long', year: 'numeric' });
  monthTitleEl.textContent = monthFormatter.format(state.currentMonthDate);

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const totalDays = lastDay.getDate();

  let startDayOfWeek = firstDay.getDay() - 1;
  if (startDayOfWeek === -1) startDayOfWeek = 6;

  let html = '';
  for (let i = 0; i < startDayOfWeek; i++) {
    html += `<div class="cal-day disabled"></div>`;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let day = 1; day <= totalDays; day++) {
    const currentIterDate = new Date(year, month, day);
    const dateStr = toLocalDateStr(currentIterDate);
    const isPast = currentIterDate < today;
    const isSelected = state.selectedDate === dateStr;

    // Check if the day has at least one open slot for this package's agendaCategory
    const dayAgenda = store.getDayAgendaState(dateStr);
    const catKey = state.selectedPackage?.agendaCategory || (state.universe === 'birthday' ? 'birthday' : 'small_group');
    const hasOpenSlot = !isPast && !dayAgenda.closedDay && dayAgenda.slotsList.some(s => s.open && s.categories[catKey] && s.remainingPlacesCount > 0);

    html += `
      <button type="button" 
        class="cal-day ${hasOpenSlot ? 'has-slots' : 'disabled'} ${isSelected ? 'selected' : ''}" 
        data-date="${dateStr}"
        ${!hasOpenSlot ? 'disabled' : ''}>
        ${day}
      </button>
    `;
  }

  gridEl.innerHTML = html;

  const prevBtn = document.getElementById('cal-prev-month');
  const nextBtn = document.getElementById('cal-next-month');

  if (prevBtn) {
    prevBtn.onclick = () => {
      state.currentMonthDate.setMonth(state.currentMonthDate.getMonth() - 1);
      renderCalendar();
      notifyParentResize();
    };
  }

  if (nextBtn) {
    nextBtn.onclick = () => {
      state.currentMonthDate.setMonth(state.currentMonthDate.getMonth() + 1);
      renderCalendar();
      notifyParentResize();
    };
  }

  gridEl.querySelectorAll('.cal-day:not(.disabled)').forEach(btn => {
    btn.addEventListener('click', (e) => {
      state.selectedDate = e.currentTarget.dataset.date;
      renderCalendar();
      renderTimeSlots();
      notifyParentResize();
      refreshRemoteDateAvailability(state.selectedDate);
    });
  });
}

function renderTimeSlots() {
  const container = document.getElementById('slots-container');
  const subtitleEl = document.querySelector('.slots-subtitle');
  if (!container) return;

  const pkg = state.selectedPackage || packagesData.birthday[0];
  const catKey = pkg.agendaCategory || (state.universe === 'birthday' ? 'birthday' : 'small_group');
  const durationMins = pkg.durationMinutes || 120;

  if (subtitleEl) {
    subtitleEl.textContent = `Minimum facturé : ${pkg.minPlayers || 8} participants · Durée : ${getPkgDuration(pkg)}`;
  }

  // Pull live 30-minute slots from store's 5-place engine!
  // Any slot or place closed/disabled in Admin disappears immediately here ("Une place bloquée ou désactivée disparaît immédiatement côté client")
  const dayAgenda = store.getDayAgendaState(state.selectedDate);
  const openSlots = dayAgenda.slotsList.filter(s => s.open && s.categories[catKey] && s.remainingPlacesCount > 0);

  if (openSlots.length === 0) {
    container.innerHTML = `
      <div style="padding:18px; background:var(--bg-surface); border:1px dashed var(--border-medium); border-radius:12px; text-align:center; color:var(--text-secondary); font-size:0.86rem;">
        Aucun créneau ouvert pour cette catégorie à cette date. Veuillez choisir une autre date.
      </div>
    `;
    return;
  }

  const formattedSlots = openSlots.map(s => {
    const [h, m] = s.time.split(':').map(Number);
    const endTotal = h * 60 + m + durationMins;
    const endH = String(Math.floor(endTotal / 60) % 24).padStart(2, '0');
    const endM = String(endTotal % 60).padStart(2, '0');
    const rangeLabel = `${s.time} - ${endH}:${endM}`;
    return {
      startTime: s.time,
      rangeLabel,
      remainingPlaces: s.remainingPlacesCount,
      activePlaces: s.activePlacesCount,
      hasTeamBuilding: s.hasTeamBuilding
    };
  });

  if (!state.selectedSlot || !formattedSlots.some(item => item.rangeLabel === state.selectedSlot)) {
    state.selectedSlot = formattedSlots[0].rangeLabel;
  }

  container.innerHTML = formattedSlots.map(item => {
    const isSelected = state.selectedSlot === item.rangeLabel;
    const weekdayAdultOnly = store.hasWeekdayTeamBuildingConflict(state.selectedDate, item.startTime);

    return `
      <div class="slot-item ${isSelected ? 'selected' : ''}" data-slot="${item.rangeLabel}" data-start="${item.startTime}" style="min-height:48px;">
        <div>
          <div class="slot-time">${item.rangeLabel}</div>
          ${weekdayAdultOnly && state.universe !== 'teambuilding' ? `<div style="font-size:0.7rem; color:var(--laser-amber); font-weight:700;">Créneau réservé aux adultes (Team Building présent)</div>` : ''}
        </div>
        <div class="slot-capacity">
          <span class="badge ${item.remainingPlaces <= 1 ? 'badge-amber' : 'badge-green'}">
            ${item.remainingPlaces} place(s) groupe dispo
          </span>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('.slot-item').forEach(item => {
    item.addEventListener('click', (e) => {
      state.selectedSlot = e.currentTarget.dataset.slot;
      renderTimeSlots();
      notifyParentResize();
    });
  });
}

// STEP 3: Customization, Participant Counters, Régimes & Suggested Options
function renderStep3() {
  const pkg = state.selectedPackage || packagesData.birthday[0];
  const minPlayers = pkg.minPlayers || 8;
  const maxPlayers = pkg.maxPlayers || (state.universe === 'school' || state.universe === 'teambuilding' ? 300 : 44);

  if (state.playersCount < minPlayers) state.playersCount = minPlayers;

  const countEl = document.getElementById('players-count-val');
  const mainLabelEl = document.getElementById('players-main-label');
  const rowSubEl = document.getElementById('players-row-subtitle');

  if (countEl) countEl.textContent = state.playersCount;
  if (mainLabelEl) {
    mainLabelEl.textContent = state.universe === 'birthday'
      ? `Nombre d'enfants (minimum facturé : ${minPlayers} enfants) :`
      : (state.universe === 'school'
        ? `Nombre d'élèves (de ${minPlayers} à ${maxPlayers} élèves) :`
        : `Nombre de participants (minimum facturé : ${minPlayers} pers.) :`);
  }
  if (rowSubEl) {
    rowSubEl.textContent = state.universe === 'birthday'
      ? "Enfants présents à la fête :"
      : (state.universe === 'school' ? "Élèves participants :" : "Participants prévus :");
  }

  const btnDec = document.getElementById('btn-dec-players');
  const btnInc = document.getElementById('btn-inc-players');

  if (btnDec) {
    btnDec.onclick = () => {
      if (state.playersCount > minPlayers) {
        state.playersCount--;
        if (countEl) countEl.textContent = state.playersCount;
        updateStep3AddonsPricing();
      }
    };
  }

  if (btnInc) {
    btnInc.onclick = () => {
      if (state.playersCount < maxPlayers) {
        state.playersCount++;
        if (countEl) countEl.textContent = state.playersCount;
        updateStep3AddonsPricing();
      }
    };
  }

  // 1. Playing Parents (Birthday option — Section 2, page 6)
  const parentsBox = document.getElementById('playing-parents-box');
  const parentsVal = document.getElementById('playing-parents-val');
  if (parentsBox) {
    parentsBox.style.display = state.universe === 'birthday' ? 'block' : 'none';
    if (parentsVal) parentsVal.textContent = state.playingParents;
    const decP = document.getElementById('btn-dec-parents');
    const incP = document.getElementById('btn-inc-parents');
    if (decP) decP.onclick = () => {
      if (state.playingParents > 0) {
        state.playingParents--;
        if (parentsVal) parentsVal.textContent = state.playingParents;
        updateStep3AddonsPricing();
      }
    };
    if (incP) incP.onclick = () => {
      if (state.playingParents < 20) {
        state.playingParents++;
        if (parentsVal) parentsVal.textContent = state.playingParents;
        updateStep3AddonsPricing();
      }
    };
  }

  // 2. School Chaperones (Free — Section 5.8, page 14)
  const chapBox = document.getElementById('school-chaperones-box');
  const chapVal = document.getElementById('school-chaperones-val');
  if (chapBox) {
    chapBox.style.display = state.universe === 'school' ? 'block' : 'none';
    if (chapVal) chapVal.textContent = state.schoolChaperones;
    const decC = document.getElementById('btn-dec-chaperones');
    const incC = document.getElementById('btn-inc-chaperones');
    if (decC) decC.onclick = () => {
      if (state.schoolChaperones > 1) {
        state.schoolChaperones--;
        if (chapVal) chapVal.textContent = state.schoolChaperones;
      }
    };
    if (incC) incC.onclick = () => {
      if (state.schoolChaperones < 30) {
        state.schoolChaperones++;
        if (chapVal) chapVal.textContent = state.schoolChaperones;
      }
    };
  }

  // 3. Free Play Adults / Children Mandatory Split & Weekday Team Building Rule (Section 1, page 5)
  const fpBox = document.getElementById('freeplay-adults-children-box');
  const tbMsg = document.getElementById('weekday-tb-adults-only-msg');
  const inpAdults = document.getElementById('input-freeplay-adults');
  const inpChildren = document.getElementById('input-freeplay-children');
  if (fpBox) {
    const isFreePlay = state.universe === 'family';
    fpBox.style.display = isFreePlay ? 'block' : 'none';
    const startTime = (state.selectedSlot || '14:00').split(' - ')[0].trim();
    const hasTbConflict = store.hasWeekdayTeamBuildingConflict(state.selectedDate, startTime);

    if (tbMsg) tbMsg.style.display = hasTbConflict ? 'block' : 'none';
    if (inpChildren) {
      if (hasTbConflict) {
        state.freePlayChildren = 0;
        inpChildren.value = 0;
        inpChildren.disabled = true;
      } else {
        inpChildren.disabled = false;
        inpChildren.value = state.freePlayChildren;
      }
      inpChildren.oninput = (e) => {
        state.freePlayChildren = Math.max(0, parseInt(e.target.value, 10) || 0);
        state.playersCount = Math.max(minPlayers, state.freePlayAdults + state.freePlayChildren);
        if (countEl) countEl.textContent = state.playersCount;
      };
    }
    if (inpAdults) {
      inpAdults.value = state.freePlayAdults;
      inpAdults.oninput = (e) => {
        state.freePlayAdults = Math.max(1, parseInt(e.target.value, 10) || 1);
        state.playersCount = Math.max(minPlayers, state.freePlayAdults + state.freePlayChildren);
        if (countEl) countEl.textContent = state.playersCount;
      };
    }
  }

  // 4. Team Building Dietary Regimes (Vegetarian exact count, Halal %, Allergies — Section 4.1, page 10)
  const tbDietBox = document.getElementById('teambuilding-dietary-box');
  if (tbDietBox) {
    tbDietBox.style.display = (state.universe === 'teambuilding' || state.universe === 'school') ? 'block' : 'none';
    const vInp = document.getElementById('input-tb-vegetarian');
    const hInp = document.getElementById('input-tb-halal-pct');
    const aInp = document.getElementById('input-tb-allergies');
    if (vInp) {
      vInp.value = state.dietaryRegimes.vegetarianCount;
      vInp.oninput = (e) => { state.dietaryRegimes.vegetarianCount = Math.max(0, parseInt(e.target.value, 10) || 0); };
    }
    if (hInp) {
      hInp.value = state.dietaryRegimes.halalPercent;
      hInp.oninput = (e) => { state.dietaryRegimes.halalPercent = Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0)); };
    }
    if (aInp) {
      aInp.value = state.dietaryRegimes.allergies;
      aInp.oninput = (e) => { state.dietaryRegimes.allergies = e.target.value; };
    }
  }

  // 5. Birthday Child Fields
  const childFields = document.getElementById('birthday-child-fields');
  if (childFields) {
    childFields.style.display = state.universe === 'birthday' ? 'block' : 'none';
  }

  const childNameInput = document.getElementById('input-child-name');
  if (childNameInput) {
    childNameInput.value = state.childName;
    childNameInput.oninput = (e) => { state.childName = e.target.value; };
  }

  const childAgeInput = document.getElementById('input-child-age');
  const childDobInput = document.getElementById('input-child-dob');

  if (childAgeInput) {
    childAgeInput.value = state.childAge;
    childAgeInput.oninput = (e) => {
      state.childAge = Math.max(7, parseInt(e.target.value) || 10);
    };
  }

  if (childDobInput) {
    childDobInput.value = state.childBirthDate || '';
    childDobInput.oninput = (e) => {
      state.childBirthDate = e.target.value;
      if (e.target.value) {
        const bYear = new Date(e.target.value).getFullYear();
        const currentYear = new Date().getFullYear();
        if (!isNaN(bYear)) {
          state.childAge = Math.max(7, currentYear - bYear);
          if (childAgeInput) childAgeInput.value = state.childAge;
        }
      }
    };
  }

  // Toggle B2B vs B2C Addons Lists
  const b2bAddonsList = document.getElementById('b2b-addons-list');
  const b2cAddonsList = document.getElementById('b2c-addons-list');
  if (b2bAddonsList && b2cAddonsList) {
    const isB2B = state.universe === 'teambuilding';
    b2bAddonsList.style.display = isB2B ? 'flex' : 'none';
    b2cAddonsList.style.display = 'flex';
  }

  // Seasonal visibility for Château Gonflable (April to October only — Section 2, page 8)
  const castleRow = document.getElementById('addon-castle');
  if (castleRow && state.selectedDate) {
    const m = new Date(state.selectedDate + 'T12:00:00').getMonth() + 1; // 1..12
    const isInSeason = m >= 4 && m <= 10;
    castleRow.style.display = isInSeason ? 'flex' : 'none';
    if (!isInSeason) state.addons.castle = false;
  }

  setupAddonToggle('addon-laser', 'extra_laser');
  setupAddonToggle('addon-minigolf', 'extra_minigolf');
  setupAddonToggle('addon-cake', 'cake');
  setupAddonToggle('addon-castle', 'castle');
  setupAddonToggle('addon-drinks', 'extra_drinks');

  // B2B options toggles
  setupAddonToggle('addon-b2b-photobooth', 'b2b_photobooth');
  setupAddonToggle('addon-b2b-dj', 'b2b_dj');
  setupAddonToggle('addon-b2b-quiz', 'b2b_quiz');
  setupAddonToggle('addon-b2b-beerwine', 'b2b_beerwine');
  setupAddonToggle('addon-b2b-kermis', 'b2b_kermis_food');
  setupAddonToggle('addon-b2b-hour', 'b2b_extra_hour');

  const b2bCustomInput = document.getElementById('input-b2b-custom-line');
  if (b2bCustomInput) {
    b2bCustomInput.value = state.b2bCustomNote || '';
    b2bCustomInput.oninput = (e) => {
      state.b2bCustomNote = e.target.value;
    };
  }

  const btnDecArcade = document.getElementById('btn-dec-arcade');
  const btnIncArcade = document.getElementById('btn-inc-arcade');
  const arcadeValEl = document.getElementById('arcade-qty-val');
  const arcadeRow = document.getElementById('addon-arcade-row');

  if (btnDecArcade) {
    btnDecArcade.onclick = (e) => {
      e.stopPropagation();
      if (state.addons.arcade_tokens > 0) {
        state.addons.arcade_tokens--;
        if (arcadeValEl) arcadeValEl.textContent = state.addons.arcade_tokens;
        if (arcadeRow) arcadeRow.classList.toggle('active', state.addons.arcade_tokens > 0);
        updateStep3AddonsPricing();
      }
    };
  }

  if (btnIncArcade) {
    btnIncArcade.onclick = (e) => {
      e.stopPropagation();
      if (state.addons.arcade_tokens < 50) {
        state.addons.arcade_tokens++;
        if (arcadeValEl) arcadeValEl.textContent = state.addons.arcade_tokens;
        if (arcadeRow) arcadeRow.classList.toggle('active', state.addons.arcade_tokens > 0);
        updateStep3AddonsPricing();
      }
    };
  }

  updateStep3AddonsPricing();
}

function setupAddonToggle(elementId, addonKey) {
  const row = document.getElementById(elementId);
  if (!row) return;

  row.classList.toggle('active', !!state.addons[addonKey]);
  const chk = row.querySelector('.custom-chk');
  if (chk) chk.innerHTML = state.addons[addonKey] ? icon('check', '', 14) : '';

  row.onclick = () => {
    state.addons[addonKey] = !state.addons[addonKey];
    row.classList.toggle('active', state.addons[addonKey]);
    if (chk) chk.innerHTML = state.addons[addonKey] ? icon('check', '', 14) : '';
    updateStep3AddonsPricing();
  };
}

function updateStep3AddonsPricing() {
  const n = state.playersCount;
  const lang = getLang() || 'fr';
  const playersSuffix = lang === 'fr' ? `pour ${n} joueurs` : (lang === 'nl' ? `voor ${n} spelers` : `for ${n} players`);

  const pbPriceEl = document.getElementById('addon-photobooth-price');
  const isDinnerPkg = state.selectedPackage?.groupType === 'dinner';
  if (pbPriceEl) {
    pbPriceEl.textContent = isDinnerPkg ? '+200 € forfait (Dîner)' : '+100 € forfait (Courte)';
  }

  const laserEl = document.getElementById('addon-laser-calc');
  if (laserEl) laserEl.textContent = `+${formatMoney(7 * n)} ${playersSuffix}`;

  const minigolfEl = document.getElementById('addon-minigolf-calc');
  if (minigolfEl) minigolfEl.textContent = `+${formatMoney(7 * n)} ${playersSuffix}`;

  const cakeEl = document.getElementById('addon-cake-calc');
  if (cakeEl) cakeEl.textContent = `+${formatMoney(6 * n)} ${playersSuffix}`;

  const castleEl = document.getElementById('addon-castle-calc');
  if (castleEl) castleEl.textContent = `+${formatMoney(2 * n)} ${playersSuffix}`;

  const drinksEl = document.getElementById('addon-drinks-calc');
  if (drinksEl) {
    const drinksTotal = (3.2 * n).toFixed(2).replace(/\.00$/, '');
    drinksEl.textContent = `+${formatMoney(drinksTotal)} ${playersSuffix}`;
  }

  const arcadeEl = document.getElementById('addon-arcade-calc');
  if (arcadeEl) {
    const tokens = state.addons.arcade_tokens;
    const tokensCost = tokens * 2;
    arcadeEl.textContent = tokens > 0 ? `${tokens} jeton(s) sélectionné(s) (+${formatMoney(tokensCost)})` : `0 jeton sélectionné (0 €)`;
  }
}

function computeBookingFinancials() {
  const pkg = state.selectedPackage || packagesData.birthday[0];
  const minPlayers = pkg.minPlayers || 8;
  const billablePlayers = Math.max(minPlayers, state.playersCount);
  const pkgPrice = pkg.price || 26;
  const packageSubtotal = billablePlayers * pkgPrice;

  let addonsTotal = 0;
  const addonItems = [];

  if (state.universe === 'birthday' && state.playingParents > 0) {
    const parentRate = store.getAgendaConfig().playingParentPrice || 12;
    const cost = state.playingParents * parentRate;
    addonsTotal += cost;
    addonItems.push({ id: 'playing_parents', name: `Option Parents Joueurs (${state.playingParents}×)`, qty: state.playingParents, unitPrice: parentRate, total: cost, vatRate: 6 });
  }

  if (state.addons.extra_laser) {
    const cost = billablePlayers * 7;
    addonsTotal += cost;
    addonItems.push({ id: 'extra_laser', name: t('addonLaserGame'), qty: billablePlayers, unitPrice: 7, total: cost, vatRate: 6 });
  }
  if (state.addons.extra_minigolf) {
    const cost = billablePlayers * 7;
    addonsTotal += cost;
    addonItems.push({ id: 'extra_minigolf', name: t('addonMiniGolf'), qty: billablePlayers, unitPrice: 7, total: cost, vatRate: 6 });
  }
  if (state.addons.cake) {
    const cost = billablePlayers * 6;
    addonsTotal += cost;
    addonItems.push({ id: 'cake', name: t('addonCake'), qty: billablePlayers, unitPrice: 6, total: cost, vatRate: 12 });
  }
  if (state.addons.castle) {
    const cost = billablePlayers * 2;
    addonsTotal += cost;
    addonItems.push({ id: 'castle', name: t('addonCastle'), qty: billablePlayers, unitPrice: 2, total: cost, vatRate: 6 });
  }
  if (state.addons.extra_drinks) {
    const cost = Math.round(billablePlayers * 3.2);
    addonsTotal += cost;
    addonItems.push({ id: 'extra_drinks', name: t('addonDrinks'), qty: billablePlayers, unitPrice: 3.2, total: cost, vatRate: 21 });
  }
  if (state.addons.arcade_tokens > 0) {
    const cost = state.addons.arcade_tokens * 2;
    addonsTotal += cost;
    addonItems.push({ id: 'arcade', name: `${t('addonArcade')} (x${state.addons.arcade_tokens})`, qty: state.addons.arcade_tokens, unitPrice: 2, total: cost, vatRate: 21 });
  }

  if (state.universe === 'teambuilding') {
    const isDinner = pkg.groupType === 'dinner';
    if (state.addons.b2b_photobooth) {
      const cost = isDinner ? 200 : 100;
      addonsTotal += cost;
      addonItems.push({ id: 'photobooth', name: 'Option Photobooth Entreprise', qty: 1, unitPrice: cost, total: cost, vatRate: 21 });
    }
    if (state.addons.b2b_dj && isDinner) {
      addonsTotal += 400;
      addonItems.push({ id: 'dj', name: 'Animation DJ Privé (Soirée Dîner)', qty: 1, unitPrice: 400, total: 400, vatRate: 21 });
    }
    if (state.addons.b2b_quiz) {
      const cost = billablePlayers * 10;
      addonsTotal += cost;
      addonItems.push({ id: 'quiz_karaoke', name: 'Pack Quiz Musical / Jukebox / Karaoké', qty: billablePlayers, unitPrice: 10, total: cost, vatRate: 6 });
    }
    if (state.addons.b2b_beerwine && isDinner) {
      const cost = billablePlayers * 12;
      addonsTotal += cost;
      addonItems.push({ id: 'beer_wine', name: 'Forfait Bière & Vin à volonté', qty: billablePlayers, unitPrice: 12, total: cost, vatRate: 21 });
    }
    if (state.addons.b2b_kermis_food) {
      const cost = billablePlayers * 7;
      addonsTotal += cost;
      addonItems.push({ id: 'b2b_kermis_food', name: 'Option Kermis Pizza & Nems', qty: billablePlayers, unitPrice: 7, total: cost, vatRate: 12 });
    }
    if (state.addons.b2b_extra_hour) {
      const cost = billablePlayers * 7;
      addonsTotal += cost;
      addonItems.push({ id: 'b2b_extra_hour', name: 'Heure supplémentaire salle & animation', qty: billablePlayers, unitPrice: 7, total: cost, vatRate: 6 });
    }
    if (state.b2bCustomNote && state.b2bCustomNote.trim()) {
      addonItems.push({ id: 'b2b_custom_note', name: `Besoin sur-mesure (à chiffrer) : ${state.b2bCustomNote.trim()}`, qty: 1, unitPrice: 0, total: 0, vatRate: 21 });
    }
  }

  // Gift voucher validation against store (or server remoteVoucher cache) & VAT-coherent deduction
  let voucherDeduction = 0;
  let voucherValid = false;
  const trimmedVoucher = (state.voucherCode || '').trim().toUpperCase();
  if (trimmedVoucher) {
    const vRes = store.validateGiftVoucher(trimmedVoucher);
    if (vRes.valid) {
      voucherValid = true;
      voucherDeduction = Math.min(vRes.amount, packageSubtotal + addonsTotal);
    } else if (state.remoteVoucher && state.remoteVoucher.valid && state.remoteVoucher.code === trimmedVoucher) {
      voucherValid = true;
      voucherDeduction = Math.min(state.remoteVoucher.remainingBalance || 0, packageSubtotal + addonsTotal);
    }
  }

  const rawTotal = packageSubtotal + addonsTotal;
  const grandTotal = Math.max(0, Math.round((rawTotal - voucherDeduction) * 100) / 100);
  const isB2B = state.universe === 'teambuilding' || state.universe === 'school';

  let deposit = 0;
  let b2bSchedule = null;
  if (isB2B) {
    deposit = 0; // Paid by bank transfer invoice, never online card
    const cfg = store.getAgendaConfig();
    const eventMs = state.selectedDate ? new Date(`${state.selectedDate}T12:00:00`).getTime() : Date.now() + 30 * 86400000;
    const daysBefore = Math.max(0, Math.round((eventMs - Date.now()) / 86400000));
    b2bSchedule = computeB2bPaymentSchedule({
      totalAmount: grandTotal,
      daysBefore,
      paymentMethod: 'invoice',
      onsiteDepositThresholdEur: cfg.onsiteDepositThresholdEur ?? 750,
      b2bDepositDaysThreshold: cfg.b2bDepositDaysThreshold ?? 30,
      b2bDepositGroupThreshold: cfg.b2bDepositGroupThreshold ?? 30,
      players: billablePlayers
    });
  } else {
    deposit = state.depositMode === '100' ? grandTotal : Math.min(grandTotal, pkg.depositFixed || 20);
  }
  const balanceDue = Math.max(0, Math.round((grandTotal - deposit) * 100) / 100);

  const rawVb = computeVatBreakdown(pkg.vatSplit || { games6: pkgPrice, food12: 0, drinks21: 0 }, billablePlayers, addonItems);
  let vatBreakdown = rawVb;
  if (voucherDeduction > 0 && rawTotal > 0) {
    const factor = grandTotal / rawTotal;
    const scaleBucket = (b) => {
      const tvac = Math.round((b.tvac * factor) * 100) / 100;
      const rate = b === rawVb.rate6 ? 0.06 : (b === rawVb.rate12 ? 0.12 : 0.21);
      const ht = Math.round((tvac / (1 + rate)) * 100) / 100;
      const vat = Math.round((tvac - ht) * 100) / 100;
      return { ht, vat, tvac };
    };
    const rate6 = scaleBucket(rawVb.rate6);
    const rate12 = scaleBucket(rawVb.rate12);
    const rate21 = scaleBucket(rawVb.rate21);
    vatBreakdown = {
      rate6,
      rate12,
      rate21,
      totalHt: Math.round((rate6.ht + rate12.ht + rate21.ht) * 100) / 100,
      totalVat: Math.round((rate6.vat + rate12.vat + rate21.vat) * 100) / 100,
      totalTvac: Math.round((rate6.tvac + rate12.tvac + rate21.tvac) * 100) / 100
    };
  }

  return {
    pkg,
    minPlayers,
    billablePlayers,
    pkgPrice,
    packageSubtotal,
    addonsTotal,
    addonItems,
    voucherDeduction,
    voucherValid,
    grandTotal,
    isB2B,
    b2bSchedule,
    deposit,
    balanceDue,
    vatBreakdown
  };
}

// STEP 4: Review, Details, Split VAT & Payment / Instant Quote
function renderStep4() {
  const nameInp = document.getElementById('input-org-name');
  const emailInp = document.getElementById('input-org-email');
  const phoneInp = document.getElementById('input-org-phone');
  const notesInp = document.getElementById('input-special-notes');

  if (nameInp) nameInp.oninput = (e) => { state.organizer.name = e.target.value; };
  if (emailInp) emailInp.oninput = (e) => { state.organizer.email = e.target.value; };
  if (phoneInp) phoneInp.oninput = (e) => { state.organizer.phone = e.target.value; };
  if (notesInp) notesInp.oninput = (e) => { state.organizer.notes = e.target.value; };

  const isB2B = state.universe === 'teambuilding' || state.universe === 'school';
  if (isB2B) {
    state.invoice.requested = true;
  }

  const b2cPaySec = document.getElementById('b2c-payment-section');
  const b2bPaySec = document.getElementById('b2b-payment-section');
  const payDetailsSec = document.getElementById('payment-method-details');
  if (b2cPaySec) b2cPaySec.style.display = isB2B ? 'none' : 'block';
  if (b2bPaySec) b2bPaySec.style.display = isB2B ? 'block' : 'none';
  if (payDetailsSec) payDetailsSec.style.display = isB2B ? 'none' : 'block';

  // Budget limité checkbox
  const budgetLimChk = document.getElementById('input-b2b-budget-limited');
  if (budgetLimChk) {
    budgetLimChk.checked = !!state.invoice.budgetLimitedNoExtras;
    budgetLimChk.onchange = (e) => {
      state.invoice.budgetLimitedNoExtras = e.target.checked;
      renderStep4();
    };
  }

  // Gift voucher & Bongo inputs
  const bongoChk = document.getElementById('input-has-bongo');
  const voucherInp = document.getElementById('input-gift-voucher-code');
  if (bongoChk) {
    bongoChk.checked = !!state.hasBongo;
    bongoChk.onchange = (e) => {
      state.hasBongo = e.target.checked;
      renderStep4();
    };
  }
  let voucherCheckTimer = null;
  if (voucherInp) {
    voucherInp.value = state.voucherCode || '';
    voucherInp.oninput = (e) => {
      state.voucherCode = e.target.value;
      state.remoteVoucher = null;
      renderStep4();
      const code = state.voucherCode.trim().toUpperCase();
      if (!IS_DEMO_MODE && code.length >= 4 && typeof fetch !== 'undefined') {
        clearTimeout(voucherCheckTimer);
        voucherCheckTimer = setTimeout(async () => {
          try {
            const res = await fetch('/.netlify/functions/public-booking', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'validate_voucher', code })
            });
            const data = await res.json().catch(() => null);
            if (data && data.ok && data.valid && state.voucherCode.trim().toUpperCase() === code) {
              state.remoteVoucher = data;
              renderStep4();
            }
          } catch { }
        }, 350);
      }
    };
  }

  // B2B Validation Mode (Firm Invoice vs Instant Quote + 7-day Agenda Option)
  const b2bInvCard = document.getElementById('b2b-mode-invoice');
  const b2bQuoteCard = document.getElementById('b2b-mode-quote');
  const btnNext = document.getElementById('btn-next-step');
  if (b2bInvCard && b2bQuoteCard) {
    b2bInvCard.classList.toggle('active', state.b2bValidationMode === 'invoice');
    b2bQuoteCard.classList.toggle('active', state.b2bValidationMode === 'quote_option');

    b2bInvCard.onclick = () => {
      state.b2bValidationMode = 'invoice';
      if (btnNext && state.step === 4) {
        const l = getLang() || 'fr';
        btnNext.textContent = l === 'nl' ? 'Bestelling bevestigen met betaalverplichting (Factuur / PO)' : (l === 'en' ? 'Confirm Firm Order with Obligation to Pay (Invoice)' : 'Valider la commande ferme (facture · obligation de paiement)');
      }
      renderStep4();
    };
    b2bQuoteCard.onclick = () => {
      state.b2bValidationMode = 'quote_option';
      if (btnNext && state.step === 4) {
        const l = getLang() || 'fr';
        btnNext.textContent = l === 'nl' ? 'Offerte & 7-dagen optie aanvragen (zonder betaalverplichting)' : (l === 'en' ? 'Confirm Quote & 7-Day Option (no payment obligation)' : 'Valider le Devis & Bloquer l\'Option 7 jours (sans obligation)');
      }
      renderStep4();
    };
  }

  const btnQuotePdf = document.getElementById('btn-download-instant-quote-pdf');
  if (btnQuotePdf) {
    btnQuotePdf.onclick = () => openInstantQuotePdfWindow();
  }

  // Invoice toggle and VIES / BCE lookup
  const invChk = document.getElementById('input-request-invoice');
  const invBox = document.getElementById('invoice-details-fields');
  const invComp = document.getElementById('input-invoice-company');
  const invVat = document.getElementById('input-invoice-vat');
  const invAddr = document.getElementById('input-invoice-address');
  const invPo = document.getElementById('input-invoice-po');
  const vatStatus = document.getElementById('invoice-vat-status');
  const vatCheckBtn = document.getElementById('btn-check-invoice-vat');
  const compSuggestions = document.getElementById('invoice-company-suggestions');

  if (invChk && invBox) {
    invChk.checked = !!state.invoice.requested;
    invBox.style.display = state.invoice.requested ? 'block' : 'none';
    invChk.onchange = (e) => {
      state.invoice.requested = e.target.checked;
      invBox.style.display = state.invoice.requested ? 'block' : 'none';
      renderStep4();
      notifyParentResize();
    };
  }

  let vatLookupTimer = null;
  const triggerVatLookup = async (forceOverwrite = false) => {
    if (!invVat) return;
    const rawVal = invVat.value.trim();
    const cleanDigits = rawVal.replace(/[^A-Z0-9]/gi, '');
    if (!cleanDigits || cleanDigits.length < 6) {
      if (vatStatus) vatStatus.style.display = 'none';
      return;
    }
    const res = await lookupViesOrKboCompany(rawVal);
    if (!res) return;
    if (res.valid) {
      if (res.vatNumber) {
        state.invoice.vatNumber = res.vatNumber;
        invVat.value = res.vatNumber;
      }
      if (res.name && (forceOverwrite || !invComp.value || invComp.value === state.invoice.companyName)) {
        state.invoice.companyName = res.name;
        if (invComp) invComp.value = res.name;
      }
      if (res.address && (forceOverwrite || !invAddr.value || invAddr.value === state.invoice.billingAddress)) {
        state.invoice.billingAddress = res.address;
        if (invAddr) invAddr.value = res.address;
      }
      state.invoice.vatValidation = res;
      if (vatStatus) {
        vatStatus.style.display = 'block';
        vatStatus.style.background = 'rgba(0,255,136,0.08)';
        vatStatus.style.borderColor = 'rgba(0,255,136,0.35)';
        vatStatus.innerHTML = `<span style="color:var(--laser-green); font-weight:700;">✓ ${res.name || 'TVA Validée'} (${res.provider || 'BCE / VIES'})</span>`;
      }
      renderStep4();
    }
  };

  if (invVat) {
    invVat.value = state.invoice.vatNumber || '';
    invVat.oninput = (e) => {
      state.invoice.vatNumber = e.target.value;
      clearTimeout(vatLookupTimer);
      if (e.target.value.replace(/[^A-Z0-9]/gi, '').length >= 8) {
        vatLookupTimer = setTimeout(() => triggerVatLookup(false), 600);
      }
    };
  }
  if (vatCheckBtn) {
    vatCheckBtn.onclick = (e) => { e.preventDefault(); triggerVatLookup(true); };
  }
  if (invComp) {
    invComp.value = state.invoice.companyName || '';
    invComp.oninput = (e) => {
      const q = e.target.value;
      state.invoice.companyName = q;
      if (!compSuggestions) return;
      if (!q || q.trim().length < 2) {
        compSuggestions.style.display = 'none';
        return;
      }
      const matches = searchEnterpriseSuggestions(q);
      if (!matches || matches.length === 0) {
        compSuggestions.style.display = 'none';
        return;
      }
      compSuggestions.innerHTML = matches.map(m => `
        <div class="comp-suggest-item" data-vat="${escapeHtml(m.vatNumber)}" data-name="${escapeHtml(m.name)}" data-addr="${escapeHtml(`${m.street}, ${m.postalCode} ${m.city}`)}" style="padding:10px 14px; cursor:pointer; border-bottom:1px solid var(--border-subtle);">
          <div style="font-weight:700; font-size:0.86rem; color:var(--text-white);">${escapeHtml(m.name)}</div>
          <div style="font-size:0.74rem; color:var(--laser-cyan);">${escapeHtml(m.vatNumber)} · ${escapeHtml(m.city)}</div>
        </div>
      `).join('');
      compSuggestions.style.display = 'block';
      compSuggestions.querySelectorAll('.comp-suggest-item').forEach(item => {
        item.onclick = () => {
          state.invoice.companyName = item.dataset.name;
          state.invoice.vatNumber = item.dataset.vat;
          state.invoice.billingAddress = item.dataset.addr;
          if (invComp) invComp.value = item.dataset.name;
          if (invVat) invVat.value = item.dataset.vat;
          if (invAddr) invAddr.value = item.dataset.addr;
          compSuggestions.style.display = 'none';
          renderStep4();
        };
      });
    };
  }
  if (invAddr) {
    invAddr.value = state.invoice.billingAddress || '';
    invAddr.oninput = (e) => { state.invoice.billingAddress = e.target.value; };
  }
  if (invPo) {
    invPo.value = state.invoice.poNumber || '';
    invPo.oninput = (e) => { state.invoice.poNumber = e.target.value; };
  }

  const fin = computeBookingFinancials();
  const pkgTitle = getPkgTitle(fin.pkg);

  const b2bDynBody = document.getElementById('b2b-schedule-dynamic-body');
  if (b2bDynBody && fin.b2bSchedule) {
    const sch = fin.b2bSchedule;
    const ruleHeadline = sch.mode === 'deposit_30'
      ? `Facture d'acompte immédiate de 30 % (${formatMoney(sch.depositDue)}) par virement bancaire structuré ; solde (${formatMoney(sch.balanceDue)}) après gel J-15.`
      : (sch.mode === 'full_100'
        ? `Événement à moins de 15 jours : facture totale immédiate (100 % · ${formatMoney(fin.grandTotal)}) payable par virement.`
        : `Délai entre 15 et 30 jours : 0 € d'acompte immédiat. Lien de confirmation envoyé à J-18, puis gel & facture finale à J-15.`);
    b2bDynBody.innerHTML = `
      <strong>Échéancier automatique pour cette date :</strong> ${ruleHeadline}<br>
      <span style="opacity:0.85;">Facturation électronique Peppol BIS 3.0 &amp; PDF ventilé TVA 6% / 12% / 21%.</span>
    `;
  }

  const dFixedTitle = document.getElementById('deposit-fixed-title');
  const d30Val = document.getElementById('deposit-30-val');
  const d100Val = document.getElementById('deposit-100-val');
  if (dFixedTitle) dFixedTitle.textContent = `Acompte fixe ${formatMoney(fin.pkg.depositFixed || 20)}`;
  if (d30Val) d30Val.textContent = `Solde de ${formatMoney(Math.max(0, fin.grandTotal - (fin.pkg.depositFixed || 20)))} sur place le jour J`;
  if (d100Val) d100Val.textContent = `${formatMoney(fin.grandTotal)} (Solde à 0 €)`;

  // Render Order Summary + Split VAT (6% / 12% / 21%)
  const receiptEl = document.getElementById('order-summary-details');
  if (receiptEl) {
    const vb = fin.vatBreakdown;
    receiptEl.innerHTML = `
      <div class="summary-pkg-card">
        <img src="${fin.pkg.image}" alt="${pkgTitle}" class="summary-pkg-thumb">
        <div class="summary-pkg-info">
          <div class="summary-pkg-title">${pkgTitle}</div>
          <div class="summary-pkg-tag">${getPkgDuration(fin.pkg)} · Min. ${fin.minPlayers} pers.</div>
        </div>
        <div class="summary-pkg-price" style="font-weight:700; color:var(--laser-cyan); font-size:1.05rem;">
          ${formatMoney(fin.packageSubtotal)}
        </div>
      </div>

      ${state.playersCount < fin.minPlayers ? `
        <div style="padding:8px 10px; background:rgba(217,119,6,0.14); border:1px solid rgba(217,119,6,0.4); border-radius:8px; font-size:0.76rem; color:var(--laser-amber); margin-bottom:10px; display:flex; align-items:center; gap:6px;">
          ${icon('alertCircle', '', 14)}
          <span>Minimum facturé de la formule : calculé sur <strong>${fin.minPlayers} participants</strong>.</span>
        </div>
      ` : ''}

      <div class="summary-row bold">
        <span>${pkgTitle} (${fin.billablePlayers} facturés)</span>
        <span>${formatMoney(fin.packageSubtotal)}</span>
      </div>
      ${state.universe === 'school' ? `
        <div class="summary-row" style="color:#2dd4bf; font-weight:700;">
          <span>+ ${state.schoolChaperones} Accompagnateur(s) école</span>
          <span>GRATUIT (0,00 €)</span>
        </div>
      ` : ''}
      <div class="summary-row" style="font-size:0.82rem; margin-top:-4px;">
        <span>${state.selectedDate} · ${state.selectedSlot}</span>
        <span>${fin.billablePlayers} × ${formatMoney(fin.pkgPrice)}</span>
      </div>
      ${fin.addonItems.map(a => `
        <div class="summary-row">
          <span>+ ${a.name}</span>
          <span>${formatMoney(a.total)}</span>
        </div>
      `).join('')}
      ${fin.voucherDeduction > 0 ? `
        <div class="summary-row" style="color:var(--laser-green); font-weight:700;">
          <span>- Bon cadeau (${escapeHtml(state.voucherCode)})</span>
          <span>-${formatMoney(fin.voucherDeduction)}</span>
        </div>
      ` : ''}
      ${state.hasBongo ? `
        <div class="summary-row" style="color:var(--laser-amber); font-weight:700;">
          <span>✓ Chèque Bongo déclaré</span>
          <span>Déduit sur place au comptoir</span>
        </div>
      ` : ''}

      <!-- Ventilation TVA Belge 6% Jeux / 12% Nourriture / 21% Boissons (Section 4.1) -->
      <div style="margin:12px 0; padding:10px 12px; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:10px; font-size:0.76rem;">
        <div style="font-weight:800; color:var(--text-white); margin-bottom:6px; display:flex; justify-content:space-between;">
          <span>Ventilation TVA (6% / 12% / 21%)</span>
          <span style="color:var(--laser-cyan);">HTVA : ${formatMoney(vb.totalHt)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; color:var(--text-secondary);">
          <span>• Jeux & Activités (TVA 6%) :</span>
          <span>HT ${formatMoney(vb.rate6.ht)} + TVA ${formatMoney(vb.rate6.vat)}</span>
        </div>
        ${vb.rate12.tvac > 0 ? `
        <div style="display:flex; justify-content:space-between; color:var(--text-secondary);">
          <span>• Restauration / Repas (TVA 12%) :</span>
          <span>HT ${formatMoney(vb.rate12.ht)} + TVA ${formatMoney(vb.rate12.vat)}</span>
        </div>` : ''}
        ${vb.rate21.tvac > 0 ? `
        <div style="display:flex; justify-content:space-between; color:var(--text-secondary);">
          <span>• Boissons & Options (TVA 21%) :</span>
          <span>HT ${formatMoney(vb.rate21.ht)} + TVA ${formatMoney(vb.rate21.vat)}</span>
        </div>` : ''}
      </div>

      <div class="summary-divider"></div>
      ${!fin.isB2B ? `
        <div class="summary-row">
          <span>Acompte à régler en ligne :</span>
          <span style="color:var(--laser-green); font-weight:700;">${formatMoney(fin.deposit)}</span>
        </div>
        <div class="summary-row">
          <span>Solde sur place le jour J :</span>
          <span style="color:var(--laser-cyan); font-weight:600;">${formatMoney(fin.balanceDue)}</span>
        </div>
      ` : `
        <div class="summary-row">
          <span>Mode B2B / École :</span>
          <span style="color:var(--laser-cyan); font-weight:700;">${state.b2bValidationMode === 'quote_option' ? 'Devis + Option 7 jours' : 'Facture Peppol / Virement'}</span>
        </div>
      `}
      <div class="summary-divider"></div>
      <div class="summary-total">
        <span>Total TVAC</span>
        <span>${formatMoney(fin.grandTotal)}</span>
      </div>
    `;
  }

  // B2C payment cards
  const methods = ['bancontact', 'payconiq', 'stripe'];
  methods.forEach(m => {
    const card = document.getElementById(`pay-opt-${m}`);
    if (card) {
      card.onclick = () => {
        state.paymentMethod = m;
        methods.forEach(other => {
          const c = document.getElementById(`pay-opt-${other}`);
          if (c) c.classList.toggle('active', other === m);
        });
        const bDesc = document.getElementById('bancontact-desc');
        const pDesc = document.getElementById('payconiq-desc');
        const sDesc = document.getElementById('stripe-desc');
        if (bDesc) bDesc.style.display = m === 'bancontact' ? 'block' : 'none';
        if (pDesc) pDesc.style.display = m === 'payconiq' ? 'block' : 'none';
        if (sDesc) sDesc.style.display = m === 'stripe' ? 'block' : 'none';
        renderStep4();
      };
    }
  });

  const dep30 = document.getElementById('deposit-mode-30');
  const dep100 = document.getElementById('deposit-mode-100');
  if (dep30 && dep100) {
    dep30.onclick = () => {
      state.depositMode = '30';
      dep30.classList.add('active');
      dep100.classList.remove('active');
      renderStep4();
    };
    dep100.onclick = () => {
      state.depositMode = '100';
      dep100.classList.add('active');
      dep30.classList.remove('active');
      renderStep4();
    };
  }

  // Legal consents binding & footer injection (CDE / RGPD)
  const cgvChk = document.getElementById('input-mandatory-cgv');
  const art9Chk = document.getElementById('input-gdpr-art9-consent');
  const mktChk = document.getElementById('input-marketing-optin');
  if (cgvChk) {
    cgvChk.checked = Boolean(state.organizer.termsAgreed);
    cgvChk.onchange = (e) => { state.organizer.termsAgreed = e.target.checked; };
  }
  if (art9Chk) {
    art9Chk.checked = Boolean(state.organizer.art9Consent);
    art9Chk.onchange = (e) => { state.organizer.art9Consent = e.target.checked; };
  }
  if (mktChk) {
    mktChk.checked = Boolean(state.organizer.marketingOptIn);
    mktChk.onchange = (e) => {
      state.organizer.marketingOptIn = e.target.checked;
      if (state.organizer.marketingOptIn && state.organizer.email && state.organizer.email.includes('@')) {
        const draftPayload = {
          email: state.organizer.email,
          customerName: state.organizer.name,
          universe: state.universe,
          packageId: state.selectedPackage?.id || '',
          date: state.selectedDate,
          timeSlot: state.selectedSlot,
          playersCount: state.playersCount,
          lang: getLang() || 'fr',
          marketingOptIn: true
        };
        store.saveAbandonedCartDraft(draftPayload);
        if (!IS_DEMO_MODE && typeof fetch !== 'undefined') {
          fetch('/.netlify/functions/public-booking', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'save_abandoned_cart', draft: draftPayload })
          }).catch(() => { });
        }
      }
    };
  }

  const footnoteEl = document.getElementById('order-summary-footnote');
  if (footnoteEl) {
    footnoteEl.innerHTML = getLegalFooterHtml(getLang() || 'fr', { compact: true });
  }
  bindLegalModalTriggers(document.body, () => getLang() || 'fr');
}

// Instant Quote PDF Generator (Section 4.1: Devis Instantané en ligne avec TVA ventilée 6/12/21% & Bon pour accord)
function openInstantQuotePdfWindow() {
  const fin = computeBookingFinancials();
  const vb = fin.vatBreakdown;
  const quoteNum = `LM-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 899))}`;
  const validUntil = new Date(Date.now() + 7 * 24 * 3600 * 1000).toLocaleDateString('fr-BE');
  const pkgTitle = getPkgTitle(fin.pkg);

  const win = window.open('', '_blank', 'width=860,height=920');
  if (!win) {
    const legal = getLegalConfig();
    downloadPdfDocument(`Devis-${quoteNum}.pdf`, {
      title: `DEVIS OFFICIEL ${quoteNum}`,
      subtitle: `${legal.legalName} · TVA ${legal.vatFormatted} · Validité option : ${validUntil}`,
      lines: [
        `Émetteur : ${legal.legalName} · ${legal.registeredAddress}`,
        `Client / Société : ${state.invoice.companyName || state.organizer.name || 'Société Cliente'}`,
        `TVA Cliente : ${state.invoice.vatNumber || 'À compléter'}`,
        `Date événement : ${state.selectedDate} (${state.selectedSlot})`,
        `Participants : ${fin.billablePlayers} personnes · Formule : ${pkgTitle}`,
        '',
        '== VENTILATION TVA BELGE ==',
        `TVA 6%  : HT ${formatMoney(vb.rate6.ht)} | TVA ${formatMoney(vb.rate6.vat)} | TVAC ${formatMoney(vb.rate6.tvac)}`,
        `TVA 12% : HT ${formatMoney(vb.rate12.ht)} | TVA ${formatMoney(vb.rate12.vat)} | TVAC ${formatMoney(vb.rate12.tvac)}`,
        `TVA 21% : HT ${formatMoney(vb.rate21.ht)} | TVA ${formatMoney(vb.rate21.vat)} | TVAC ${formatMoney(vb.rate21.tvac)}`,
        '',
        `TOTAL GÉNÉRAL : ${formatMoney(vb.totalHt)} HTVA | ${formatMoney(vb.totalVat)} TVA | ${formatMoney(vb.totalTvac)} TVAC`,
        'Validité : option bloquée 7 jours. Paiement B2B via facture Peppol ou virement.'
      ],
      footer: `${legal.legalName} · ${legal.bceNumber} · ${legal.email}`
    });
    return;
  }
  win.document.write(`
    <!DOCTYPE html>
    <html lang="fr">
    <head>
      <meta charset="UTF-8">
      <title>Devis ${quoteNum} - Laser Magic (KDS Vilvoorde BV)</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; color: #0f172a; padding: 36px; max-width: 800px; margin: 0 auto; line-height: 1.45; }
        .head { display:flex; justify-content:space-between; border-bottom:2px solid #23457C; padding-bottom:16px; margin-bottom:24px; }
        .badge { background:#23457C; color:#fff; padding:4px 10px; border-radius:6px; font-weight:700; font-size:12px; display:inline-block; }
        table { width:100%; border-collapse:collapse; margin:18px 0; font-size:13px; }
        th, td { border:1px solid #cbd5e1; padding:10px 12px; text-align:left; }
        th { background:#f1f5f9; font-weight:700; }
        .sign-box { margin-top:28px; border:2px dashed #23457C; border-radius:10px; padding:18px; background:#f8fafc; }
      </style>
    </head>
    <body>
      <div class="head">
        <div>
          <h1 style="margin:0; font-size:22px; color:#0f172a;">LASER MAGIC · VILVOORDE</h1>
          <div style="font-size:12px; color:#475569; margin-top:4px;">
            <strong>KDS Vilvoorde BV</strong> · Siège social : Leuvensesteenweg 331, 1800 Vilvoorde (Belgique)<br>
            Parking &amp; Accès : Schaarbeeklei 26, 1800 Vilvoorde · Tél : +32 2 253 22 22 · info@lasermagic.be<br>
            BCE / KBO : <strong>0632.827.109</strong> · TVA : <strong>BE 0632.827.109</strong> · RPM Brussel · Peppol : <strong>0208:0632827109</strong>
          </div>
        </div>
        <div style="text-align:right;">
          <span class="badge">DEVIS OFFICIEL N° ${quoteNum}</span>
          <div style="font-size:12px; color:#475569; margin-top:6px;">
            Date d'émission : ${new Date().toLocaleDateString('fr-BE')}<br>
            <strong>Validité de l'option : 1 semaine (jusqu'au ${validUntil})</strong>
          </div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:20px; font-size:13px;">
        <div style="background:#f8fafc; padding:12px; border-radius:8px; border:1px solid #e2e8f0;">
          <strong>Client / Société :</strong><br>
          ${escapeHtml(state.invoice.companyName || state.organizer.name || 'Société Cliente')}<br>
          TVA : ${escapeHtml(state.invoice.vatNumber || 'À compléter')}<br>
          ${escapeHtml(state.invoice.billingAddress || '')}<br>
          ${state.invoice.poNumber ? `N° de PO : <strong>${escapeHtml(state.invoice.poNumber)}</strong>` : ''}
        </div>
        <div style="background:#f8fafc; padding:12px; border-radius:8px; border:1px solid #e2e8f0;">
          <strong>Détails de l'événement (Option bloquée) :</strong><br>
          Date : <strong>${escapeHtml(state.selectedDate)}</strong> (${escapeHtml(state.selectedSlot)})<br>
          Participants : <strong>${fin.billablePlayers} personnes</strong>${state.universe === 'school' ? ` (+ ${state.schoolChaperones} accompagnateurs gratuits)` : ''}<br>
          Régimes : Végétariens (${state.dietaryRegimes.vegetarianCount}) · Halal (${state.dietaryRegimes.halalPercent}%)
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th>Qté</th>
            <th>Prix Unitaire TVAC</th>
            <th>Total TVAC</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${escapeHtml(pkgTitle)}</strong><br><span style="font-size:11px; color:#64748b;">Composantes ventilées : Jeux 6% · Nourriture 12% · Boissons 21%</span></td>
            <td>${fin.billablePlayers}</td>
            <td>${formatMoney(fin.pkgPrice)}</td>
            <td><strong>${formatMoney(fin.packageSubtotal)}</strong></td>
          </tr>
          ${fin.addonItems.map(a => `
            <tr>
              <td>Option : ${escapeHtml(a.name)} (TVA ${a.vatRate || 21}%)</td>
              <td>${a.qty}</td>
              <td>${formatMoney(a.unitPrice)}</td>
              <td>${formatMoney(a.total)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <h3 style="font-size:14px; margin-bottom:6px;">Ventilation Légale de la TVA (Belgique)</h3>
      <table>
        <thead>
          <tr>
            <th>Taux de TVA</th>
            <th>Base HTVA</th>
            <th>Montant TVA</th>
            <th>Total TVAC</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>TVA 6 %</strong> (Jeux & Activités sportives/loisirs)</td>
            <td>${formatMoney(vb.rate6.ht)}</td>
            <td>${formatMoney(vb.rate6.vat)}</td>
            <td>${formatMoney(vb.rate6.tvac)}</td>
          </tr>
          <tr>
            <td><strong>TVA 12 %</strong> (Restauration & Repas sur place)</td>
            <td>${formatMoney(vb.rate12.ht)}</td>
            <td>${formatMoney(vb.rate12.vat)}</td>
            <td>${formatMoney(vb.rate12.tvac)}</td>
          </tr>
          <tr>
            <td><strong>TVA 21 %</strong> (Boissons & Prestations annexes)</td>
            <td>${formatMoney(vb.rate21.ht)}</td>
            <td>${formatMoney(vb.rate21.vat)}</td>
            <td>${formatMoney(vb.rate21.tvac)}</td>
          </tr>
          <tr style="background:#f1f5f9; font-weight:800;">
            <td>TOTAL GÉNÉRAL</td>
            <td>${formatMoney(vb.totalHt)} HTVA</td>
            <td>${formatMoney(vb.totalVat)} TVA</td>
            <td style="color:#23457C; font-size:15px;">${formatMoney(vb.totalTvac)} TVAC</td>
          </tr>
        </tbody>
      </table>

      <div class="sign-box">
        <strong>Acceptation électronique / Bon pour accord (transforme l'option en réservation confirmée) :</strong>
        <p style="font-size:12px; color:#475569; margin:6px 0;">
          Conditions entreprises : acompte de 30 % par facture si réservation à plus de 30 jours. Lien automatique envoyé à J-18 pour confirmer le nombre définitif. Facture finale envoyée via Peppol / PDF à J-15 (baisse maximale de 20 % par rapport au nombre réservé, dans le respect du minimum de la formule).
        </p>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-top:14px; font-size:12px;">
          <div>Nom & Fonction du signataire : ___________________________</div>
          <div>Mention « Bon pour accord » & Signature : ___________________</div>
        </div>
      </div>
      <script>window.print();</script>
    </body>
    </html>
  `);
  win.document.close();
}

// Submit Booking or B2B 7-Day Quote Option
async function submitBooking() {
  const lang = getLang() || 'fr';
  const nameEl = document.getElementById('input-org-name');
  const emailEl = document.getElementById('input-org-email');
  const phoneEl = document.getElementById('input-org-phone');
  const compEl = document.getElementById('input-invoice-company');

  const rawName = (nameEl ? nameEl.value : state.organizer.name).trim();
  const rawEmail = (emailEl ? emailEl.value : state.organizer.email).trim();
  const rawPhone = (phoneEl ? phoneEl.value : state.organizer.phone).trim();
  const rawCompany = (compEl ? compEl.value : state.invoice.companyName).trim();

  state.organizer.name = rawName;
  state.organizer.email = rawEmail;
  state.organizer.phone = rawPhone;
  state.invoice.companyName = rawCompany;

  const isB2B = state.universe === 'teambuilding' || state.universe === 'school';
  const msgMap = {
    fr: {
      cgv: 'Veuillez cocher et accepter les Conditions Générales (CGV), la Politique de confidentialité et l\'absence de droit de rétractation (Art. VI.53, 12° CDE).',
      art9: 'Veuillez cocher la case de confirmation parentale / consentement explicite (Art. 9 RGPD) pour le traitement des données d\'enfants ou allergies.',
      name: 'Veuillez indiquer votre nom complet ou le nom du responsable.',
      email: 'Veuillez saisir une adresse e-mail valide pour recevoir votre confirmation.',
      phone: 'Veuillez saisir un numéro de téléphone GSM valide (min. 8 chiffres).',
      company: 'Veuillez indiquer le nom de votre société / école pour la facturation.'
    },
    nl: {
      cgv: 'Gelieve de Algemene Voorwaarden, het Privacybeleid en de uitzondering op het herroepingsrecht (Art. VI.53, 12° WER) aan te vinken.',
      art9: 'Gelieve de ouderkwestie / expliciete AVG Art. 9-toestemming voor allergie- en kindgegevens aan te vinken.',
      name: 'Vul de naam van de organisator of verantwoordelijke in.',
      email: 'Geef een geldig e-mailadres op om uw bevestiging te ontvangen.',
      phone: 'Geef een geldig gsm-nummer op (min. 8 cijfers).',
      company: 'Geef de naam van uw bedrijf of school op voor de facturatie.'
    },
    en: {
      cgv: 'Please accept the Terms & Conditions, Privacy Policy, and the statutory withdrawal exclusion (Art. VI.53, 12° CDE).',
      art9: 'Please confirm parental authorization / explicit GDPR Art. 9 consent for processing child and dietary allergy data.',
      name: 'Please enter your full name or organizer name.',
      email: 'Please enter a valid email address to receive your confirmation.',
      phone: 'Please enter a valid mobile phone number (at least 8 digits).',
      company: 'Please provide your company or school name for invoicing.'
    }
  }[lang] || {};

  const cgvChk = document.getElementById('input-mandatory-cgv');
  const art9Chk = document.getElementById('input-gdpr-art9-consent');
  const mktChk = document.getElementById('input-marketing-optin');
  if (cgvChk && !cgvChk.checked) {
    alert(msgMap.cgv);
    cgvChk.focus();
    return;
  }
  const hasMinorOrSensitiveData = state.universe === 'birthday' ||
    Boolean(state.dietaryRegimes.allergies && state.dietaryRegimes.allergies.trim()) ||
    Number(state.dietaryRegimes.halalPercent || 0) > 0 ||
    Boolean((state.organizer.notes || '').trim());
  if (art9Chk && hasMinorOrSensitiveData && !art9Chk.checked) {
    alert(msgMap.art9);
    art9Chk.focus();
    return;
  }
  if (!rawName && !rawCompany) {
    alert(msgMap.name);
    if (nameEl) nameEl.focus();
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail)) {
    alert(msgMap.email);
    if (emailEl) emailEl.focus();
    return;
  }
  if (rawPhone.replace(/[^0-9]/g, '').length < 8) {
    alert(msgMap.phone);
    if (phoneEl) phoneEl.focus();
    return;
  }
  if ((isB2B || state.invoice.requested) && !rawCompany) {
    alert(msgMap.company);
    if (compEl) compEl.focus();
    return;
  }

  // Enforce weekday Team Building 0-children rule on submission
  const startOnly = (state.selectedSlot || '14:00').split(' - ')[0].trim();
  if (state.universe === 'family' && store.hasWeekdayTeamBuildingConflict(state.selectedDate, startOnly)) {
    state.freePlayChildren = 0;
  }

  const name = rawName || rawCompany;
  const email = rawEmail;
  const phone = rawPhone;

  const fin = computeBookingFinancials();
  const times = (state.selectedSlot || '14:00 - 16:00').split(' - ');
  const startTime = times[0] || "14:00";
  const endTime = times[1] || "16:00";
  const clientLang = getLang() || 'fr';

  const isQuoteOption = fin.isB2B && state.b2bValidationMode === 'quote_option';
  const quoteNumber = isQuoteOption ? `LM-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 899))}` : null;
  const structComm = generateStructuredCommunication(Math.floor(100 + Math.random() * 900));
  const nowIso = new Date().toISOString();
  const marketingOptIn = Boolean(mktChk ? mktChk.checked : state.organizer.marketingOptIn);
  const art9Consent = Boolean(art9Chk ? art9Chk.checked : state.organizer.art9Consent);

  const preBookingId = `LM-${Math.floor(1000 + Math.random() * 9000)}`;
  const preAccessToken = generateAccessToken();

  let pspCheckoutUrl = null;
  let pspSessionId = null;
  let pspMode = 'preprod_pending';
  if (!fin.isB2B && fin.deposit > 0) {
    try {
      const successPortalUrl = `${window.location.origin}/confirm.html?id=${encodeURIComponent(preBookingId)}&token=${encodeURIComponent(preAccessToken)}&lang=${encodeURIComponent(clientLang)}&paid=1&session_id={CHECKOUT_SESSION_ID}`;
      const pspRes = await fetch('/.netlify/functions/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: preBookingId,
          paymentMethod: state.paymentMethod,
          amountEur: fin.deposit,
          customerEmail: email,
          description: `Acompte Laser Magic · ${getPkgTitle(fin.pkg)} (${state.selectedDate})`,
          successUrl: successPortalUrl,
          cancelUrl: window.location.href
        })
      });
      if (pspRes.ok) {
        const pspData = await pspRes.json().catch(() => null);
        if (pspData?.live && pspData?.checkoutUrl) {
          pspCheckoutUrl = pspData.checkoutUrl;
          pspSessionId = pspData.sessionId || null;
          pspMode = pspData.provider || 'live';
        }
      }
    } catch (e) {
      // Offline / dev mode stays in preprod_pending cleanly
    }
  }

  const newBooking = store.addBooking({
    id: preBookingId,
    accessToken: preAccessToken,
    customerName: name,
    email,
    phone,
    lang: clientLang,
    universe: state.universe,
    packageId: fin.pkg.id,
    packageImage: fin.pkg.image,
    category: state.universe,
    agendaCategory: fin.pkg.agendaCategory || state.universe,
    packageName: getPkgTitle(fin.pkg),
    date: state.selectedDate,
    timeSlot: state.selectedSlot,
    startTime,
    endTime,
    durationMinutes: fin.pkg.durationMinutes || 120,
    players: state.playersCount,
    billablePlayers: fin.billablePlayers,
    lockedPlayersAtJ7: state.playersCount,
    retainedPlayersLastWeek: state.playersCount,
    playingParents: state.universe === 'birthday' ? state.playingParents : 0,
    schoolChaperones: state.universe === 'school' ? state.schoolChaperones : 0,
    freePlayAdults: state.universe === 'family' ? state.freePlayAdults : null,
    freePlayChildren: state.universe === 'family' ? state.freePlayChildren : null,
    dietaryRegimes: { ...state.dietaryRegimes },
    childName: state.universe === 'birthday' ? state.childName : '',
    childAge: state.universe === 'birthday' ? state.childAge : null,
    childBirthDate: state.universe === 'birthday' ? (state.childBirthDate || '') : '',
    addons: fin.addonItems,
    unitPrice: fin.pkgPrice,
    subtotal: fin.packageSubtotal,
    addonsTotal: fin.addonsTotal,
    voucherDeduction: fin.voucherDeduction,
    totalAmount: fin.grandTotal,
    depositPaid: pspCheckoutUrl ? 0 : fin.deposit,
    balanceDue: pspCheckoutUrl ? fin.grandTotal : fin.balanceDue,
    b2bPaymentSchedule: fin.b2bSchedule || null,
    b2bDepositDue: fin.b2bSchedule?.depositDue || 0,
    b2bCustomNote: (state.b2bCustomNote || '').trim(),
    vatBreakdown: fin.vatBreakdown,
    paymentMethod: fin.isB2B ? 'invoice' : state.paymentMethod,
    paymentStatus: pspCheckoutUrl ? 'pending_psp_redirect' : (fin.deposit >= fin.grandTotal && fin.grandTotal > 0 ? 'fully_paid' : (fin.deposit > 0 ? 'deposit_paid' : 'unpaid')),
    pspMode,
    pspSessionId,
    status: isQuoteOption ? 'option' : 'confirmed',
    quoteNumber,
    optionExpiresAt: isQuoteOption ? new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString() : null,
    structuredComm: structComm,
    budgetLimitedNoExtras: !!state.invoice.budgetLimitedNoExtras,
    bongoCode: state.hasBongo ? (state.voucherCode || 'BONGO-SUR-PLACE') : '',
    voucherCode: fin.voucherValid ? state.voucherCode.trim().toUpperCase() : '',
    specialNotes: state.organizer.notes || state.dietaryRegimes.allergies || '',
    isCorporate: fin.isB2B || !!state.invoice.requested,
    invoiceRequested: fin.isB2B || !!state.invoice.requested,
    companyName: state.invoice.companyName.trim() || (fin.isB2B ? name : ''),
    vatNumber: state.invoice.vatNumber.trim(),
    vatVerificationProof: state.invoice.vatValidation ? {
      consultationNumber: state.invoice.vatValidation.consultationNumber || '',
      checkedAt: state.invoice.vatValidation.checkedAt || nowIso,
      provider: state.invoice.vatValidation.provider || 'VIES/BCE',
      cleanVat: state.invoice.vatValidation.cleanVat || ''
    } : null,
    billingAddress: state.invoice.billingAddress.trim(),
    poNumber: state.invoice.poNumber.trim(),
    marketingOptIn,
    marketingUnsubscribedAt: null,
    legalAuditLog: [
      buildConsentAuditEntry('cgv_accepted', { actor: email, detail: `CGV acceptées (TVAC ${fin.grandTotal}€)` }),
      buildConsentAuditEntry('art9_parental_confirmed', { actor: email, detail: `Consentement parental / Art. 9 confirmé (${art9Consent})` }),
      ...(marketingOptIn ? [buildConsentAuditEntry('marketing_optin_granted', { actor: email, detail: 'Opt-In marketing coché librement' })] : [])
    ],
    legalConsent: {
      cgvAccepted: true,
      cgvVersion: '2026-11-26',
      privacyPolicyVersion: '2026-11-26',
      withdrawalWaiverAcknowledged: true,
      art9AllergyConsent: art9Consent,
      parentalAuthConfirmed: art9Consent,
      marketingOptIn,
      obligationToPayConfirmed: !isQuoteOption,
      acceptedAt: nowIso
    }
  });

  store.clearAbandonedCartDraft(email);
  if (!IS_DEMO_MODE && typeof fetch !== 'undefined' && email) {
    fetch('/.netlify/functions/public-booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear_abandoned_cart', email })
    }).catch(() => { });
  }

  if (fin.voucherValid && fin.voucherDeduction > 0) {
    store.redeemGiftVoucher(state.voucherCode, newBooking.id, fin.voucherDeduction);
    if (!IS_DEMO_MODE && typeof fetch !== 'undefined') {
      fetch('/.netlify/functions/public-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'redeem_voucher', code: state.voucherCode, bookingId: newBooking.id, amount: fin.voucherDeduction })
      }).catch(() => { });
    }
  }

  if (pspCheckoutUrl) {
    // Wait briefly for Supabase cloud row upsert to commit before redirecting out to Stripe/Mollie
    try {
      const pendingCloud = store._cloudBookingQueues?.get(newBooking.id);
      if (pendingCloud) {
        await Promise.race([pendingCloud, new Promise(r => setTimeout(r, 1500))]);
      }
    } catch { }
    window.location.href = pspCheckoutUrl;
    return;
  }

  state.lastCreatedBooking = newBooking;
  renderSuccessScreen(newBooking);
  goToStep(5);
}

function renderSuccessScreen(booking) {
  const refEl = document.getElementById('success-booking-ref');
  const detailsEl = document.getElementById('success-booking-details');
  const currentLanguage = booking.lang || getLang() || 'fr';

  if (refEl) refEl.textContent = booking.quoteNumber ? `DEVIS #${booking.quoteNumber} (${booking.id})` : `#${booking.id}`;
  if (detailsEl) {
    const isBirthday = booking.universe === 'birthday' || booking.category === 'birthday';
    const isOption = booking.status === 'option';

    // Signature "Ticket de Manège" effect for Birthday Confirmations (Section 0 bis, page 1)
    if (isBirthday) {
      detailsEl.innerHTML = `
        <div class="carousel-ticket-card">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-subtle); padding-bottom:12px; margin-bottom:14px;">
            <div>
              <span class="badge badge-cyan" style="display:inline-flex; align-items:center; gap:5px;">
                ${icon('ticket', '', 13)}
                <span>Fête confirmée</span>
              </span>
              <h3 style="font-size:1.35rem; color:var(--text-white); margin:6px 0 0 0;">Anniversaire de ${escapeHtml(booking.childName || 'votre enfant')} · ${escapeHtml(booking.packageName)}</h3>
            </div>
            <div style="text-align:right;">
              <div style="font-size:0.75rem; color:var(--laser-cyan); font-weight:700;">Table ${booking.tableNumber || 1}</div>
              <div style="font-size:1.1rem; font-weight:800; color:var(--text-white);">#${escapeHtml(booking.id)}</div>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; font-size:0.86rem; margin-bottom:14px;">
            <div><span style="color:var(--text-secondary);">Date &amp; Créneau :</span><br><strong>${escapeHtml(booking.date)} (${escapeHtml(booking.timeSlot)})</strong></div>
            <div><span style="color:var(--text-secondary);">Participants :</span><br><strong>${booking.players} enfants${booking.playingParents ? ` + ${booking.playingParents} parent(s) joueur(s)` : ''}</strong></div>
            <div><span style="color:var(--text-secondary);">Acompte fixe réglé :</span><br><strong style="color:var(--laser-green);">${formatMoney(booking.depositPaid || 20)}</strong></div>
            <div><span style="color:var(--text-secondary);">Solde sur place le jour J :</span><br><strong style="color:var(--laser-cyan);">${formatMoney(booking.balanceDue)}</strong></div>
          </div>

          <div style="padding:10px 12px; background:var(--bg-surface); border-radius:10px; font-size:0.78rem; color:var(--text-primary); display:flex; align-items:flex-start; gap:8px;">
            <span style="color:var(--laser-cyan); flex-shrink:0; margin-top:1px;">${icon('sparkles', '', 14)}</span>
            <span><strong>Chaque semaine jusqu'à J-7</strong>, vous recevrez votre lien personnel pour ajouter ou retirer des enfants et télécharger vos invitations avec le pictogramme officiel.</span>
          </div>
        </div>
      `;
    } else {
      detailsEl.innerHTML = `
        <div style="background:var(--bg-card); border:1px solid var(--border-subtle); border-radius:var(--radius-lg); overflow:hidden; max-width:540px; margin:0 auto; text-align:left; box-shadow:var(--shadow-lg); padding:22px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; padding-bottom:12px; border-bottom:1px solid var(--border-subtle);">
            <div>
              <span class="badge ${isOption ? 'badge-amber' : 'badge-cyan'}">${isOption ? 'Option bloquée 7 jours' : 'Réservation confirmée'}</span>
              <h3 style="font-size:1.25rem; color:var(--text-white); margin:6px 0 0 0;">${escapeHtml(booking.packageName)}</h3>
            </div>
            <strong style="font-size:1.2rem; color:var(--laser-cyan);">${formatMoney(booking.totalAmount)} TVAC</strong>
          </div>
          <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:0.88rem;">
            <span style="color:var(--text-secondary);">Client / Société :</span>
            <strong>${escapeHtml(booking.companyName || booking.customerName)}</strong>
          </div>
          <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:0.88rem;">
            <span style="color:var(--text-secondary);">Date &amp; Créneau :</span>
            <strong>${escapeHtml(booking.date)} (${escapeHtml(booking.timeSlot)})</strong>
          </div>
          <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:0.88rem;">
            <span style="color:var(--text-secondary);">Participants :</span>
            <strong>${booking.players} pers.${booking.schoolChaperones ? ` (+ ${booking.schoolChaperones} accomp. gratuits)` : ''}</strong>
          </div>
          ${booking.structuredComm ? `
          <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:0.84rem;">
            <span style="color:var(--text-secondary);">Communication structurée BNP :</span>
            <strong style="color:var(--laser-cyan);">${escapeHtml(booking.structuredComm)}</strong>
          </div>` : ''}
          <div style="margin-top:12px; padding:10px; background:var(--bg-surface); border-radius:8px; font-size:0.78rem; color:var(--text-secondary);">
            ${isOption
          ? 'Votre option bloque une place dans notre agenda pendant 7 jours. Vous pouvez la confirmer à tout moment depuis votre portail client / Espace RH.'
          : 'Vous recevrez automatiquement un lien pour confirmer votre nombre définitif (J-18 pour entreprises / chaque semaine pour groupes privés).'}
          </div>
        </div>
      `;
    }
  }

  const btnWhatsApp = document.getElementById('btn-whatsapp-recap');
  if (btnWhatsApp) {
    btnWhatsApp.href = getWhatsAppUrl(booking, currentLanguage);
  }
  const btnPortal = document.getElementById('btn-client-portal');
  if (btnPortal) {
    btnPortal.href = getClientPortalUrl(booking, window.location.origin, currentLanguage);
  }
  const btnEmail = document.getElementById('btn-preview-email');
  const emailModal = document.getElementById('widget-email-modal');
  const emailFrame = document.getElementById('widget-email-iframe');
  const closeEmailBtn = document.getElementById('btn-close-widget-email');

  if (btnEmail && emailModal && emailFrame) {
    btnEmail.onclick = () => {
      const emailHtml = generateConfirmationEmailHtml(booking, currentLanguage);
      emailModal.style.display = 'flex';
      emailFrame.contentWindow.document.open();
      emailFrame.contentWindow.document.write(emailHtml);
      emailFrame.contentWindow.document.close();
    };
  }
  if (closeEmailBtn && emailModal) {
    closeEmailBtn.onclick = () => { emailModal.style.display = 'none'; };
  }
  const btnRestart = document.getElementById('btn-restart-booking');
  if (btnRestart) {
    btnRestart.onclick = () => { goToStep(1); };
  }
  const btnCal = document.getElementById('btn-add-calendar');
  if (btnCal) {
    btnCal.onclick = () => { generateIcsFile(booking); };
  }
}

function generateIcsFile(booking) {
  const icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Laser Magic//Booking Widget//FR
BEGIN:VEVENT
UID:${booking.id}@lasermagic.be
DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z
DTSTART:${booking.date.replace(/-/g, '')}T${booking.startTime.replace(':', '')}00
DTEND:${booking.date.replace(/-/g, '')}T${booking.endTime.replace(':', '')}00
SUMMARY:Laser Magic - ${booking.packageName} (${booking.id})
DESCRIPTION:Réservation Laser Magic\\nFormule: ${booking.packageName}\\nJoueurs: ${booking.players}\\nLieu: Vilvoorde (15 min de Bruxelles)
LOCATION:Laser Magic, Vilvoorde
STATUS:CONFIRMED
END:VEVENT
END:VCALENDAR`;

  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `LaserMagic-${booking.id}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

// Auto-height notification for responsive Iframe embed in Webflow
let lastSentHeight = 0;
let resizeTimer = null;

function notifyParentResize() {
  if (window.parent && window.parent !== window) {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const container = document.querySelector('.widget-container');
      const height = container ? Math.ceil(container.getBoundingClientRect().height) : document.body.offsetHeight;
      if (height > 100 && Math.abs(height - lastSentHeight) > 4) {
        lastSentHeight = height;
        window.parent.postMessage({
          type: 'LASER_MAGIC_IFRAME_RESIZE',
          height: height + 16
        }, '*');
      }
    }, 50);
  }
}

// Listen to window resizes
window.addEventListener('resize', notifyParentResize);

