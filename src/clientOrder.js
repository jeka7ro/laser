// Laser Magic - Client Mobile Table Ordering Controller
// Supports direct QR table scan (?table=3) or booking link (?booking=LM-8421&table=3)
// Automatic resolution of active booking on table, real-time sync with KDS & bar tab
// Zero emojis, 100% vector SVG icons, dark glassmorphism

import { store, verifyBookingAccessToken, IS_DEMO_MODE } from './store.js';
import { BAR_PRODUCTS_CATALOG } from './barPos.js';
import { icon } from './icons.js';
import { formatMoney, escapeHtml } from './i18n.js';
import { getLegalFooterHtml, bindLegalModalTriggers, getAllergenSummaryForCategory } from './legalConfig.js';

const I18N_ORDER = {
  fr: {
    brandSubtitle: "Commande Mobile à Table",
    tableLabel: "Table",
    activeTabLabel: "Ardoise actuelle",
    walkInBooking: "Client Table",
    searchPlaceholder: "Rechercher une boisson, pizza, snack...",
    all: "Tous les produits",
    drinks_soft: "Softs & Pichets",
    drinks_alcohol: "Bières & Vins",
    food_snacks: "Pizzas & Snacks",
    desserts: "Desserts & Friandises",
    addBtn: "Ajouter",
    cartCount: "article(s)",
    cartBtn: "Voir la commande",
    sheetTitle: "Votre Commande à Table",
    emptyCart: "Votre panier est vide",
    notesPlaceholder: "Instructions bar / cuisine (ex: sans glaçons, sauce à part...)",
    payModeTab: "Ajouter sur la note de la Table (Ardoise)",
    payModeTabSub: "À régler à la caisse d'accueil à la fin de votre session",
    payModeDirect: "Payer immédiatement par Bancontact / Payconiq",
    payModeDirectSub: "Règlement instantané sécurisé par mobile",
    pinLabel: "Sécurité : 4 derniers chiffres du tél. de l'organisateur",
    pinError: "Numéro de sécurité incorrect (4 derniers chiffres du téléphone organisateur)",
    submitBtn: "Confirmer & Envoyer en Préparation",
    sendingBtn: "Transmission en cours...",
    orderSuccessTitle: "Commande Transmise !",
    step1: "1. Commande reçue",
    step1Sub: "Votre commande est transmise au bar et en cuisine.",
    step2: "2. En préparation",
    step2Sub: "Notre équipe prépare vos consommations.",
    step3: "3. Prête à servir",
    step3Sub: "Servie directement à votre Table {table} !",
    orderMore: "Commander d'autres articles",
    tableNotFound: "Table non renseignée. Veuillez scanner le QR code de votre table.",
    tableSelectorTitle: "Sélectionnez votre Table",
    tableSelectorBtn: "Accéder au Menu Table"
  },
  nl: {
    brandSubtitle: "Mobiel Bestellen aan Tafel",
    tableLabel: "Tafel",
    activeTabLabel: "Huidige rekening",
    walkInBooking: "Tafel Klant",
    searchPlaceholder: "Zoek een drankje, pizza, snack...",
    all: "Alle producten",
    drinks_soft: "Frisdrank & Kannen",
    drinks_alcohol: "Bieren & Wijn",
    food_snacks: "Pizza's & Snacks",
    desserts: "Desserts & Snoep",
    addBtn: "Toevoegen",
    cartCount: "item(s)",
    cartBtn: "Bekijk bestelling",
    sheetTitle: "Uw Tafelbestelling",
    emptyCart: "Uw winkelmand is leeg",
    notesPlaceholder: "Opmerkingen voor bar/keuken (bijv. geen ijs, saus apart...)",
    payModeTab: "Op de tafelrekening zetten (Ardoise)",
    payModeTabSub: "Te betalen aan het onthaal bij vertrek",
    payModeDirect: "Direct betalen via Bancontact / Payconiq",
    payModeDirectSub: "Veilige mobiele betaling",
    pinLabel: "Beveiliging: laatste 4 cijfers van tel. van organisator",
    pinError: "Ongeldige beveiligingscode (laatste 4 cijfers van organisator)",
    submitBtn: "Bevestigen & Doorsturen naar Keuken",
    sendingBtn: "Verzenden...",
    orderSuccessTitle: "Bestelling Doorgestuurd!",
    step1: "1. Bestelling ontvangen",
    step1Sub: "Doorgestuurd naar de bar en keuken.",
    step2: "2. In voorbereiding",
    step2Sub: "Ons team maakt uw bestelling klaar.",
    step3: "3. Klaar om te serveren",
    step3Sub: "Wordt direct geserveerd aan Tafel {table}!",
    orderMore: "Nog iets bestellen",
    tableNotFound: "Geen tafel geselecteerd. Scan de QR-code op uw tafel.",
    tableSelectorTitle: "Selecteer uw Tafel",
    tableSelectorBtn: "Naar Tafelmenu"
  },
  en: {
    brandSubtitle: "Mobile Table Ordering",
    tableLabel: "Table",
    activeTabLabel: "Current tab",
    walkInBooking: "Table Guest",
    searchPlaceholder: "Search drink, pizza, snack...",
    all: "All items",
    drinks_soft: "Soft Drinks & Pitchers",
    drinks_alcohol: "Beers & Wines",
    food_snacks: "Pizzas & Snacks",
    desserts: "Desserts & Sweets",
    addBtn: "Add",
    cartCount: "item(s)",
    cartBtn: "View Order",
    sheetTitle: "Your Table Order",
    emptyCart: "Your cart is empty",
    notesPlaceholder: "Kitchen / bar notes (e.g. no ice, sauce on side...)",
    payModeTab: "Add to Table Tab (Pay at exit)",
    payModeTabSub: "Settle at reception desk at the end of your visit",
    payModeDirect: "Pay now via Bancontact / Payconiq / Card",
    payModeDirectSub: "Instant secure mobile checkout",
    pinLabel: "Security check: last 4 digits of organizer phone",
    pinError: "Invalid security code (last 4 digits of organizer phone)",
    submitBtn: "Confirm & Send to Kitchen",
    sendingBtn: "Transmitting order...",
    orderSuccessTitle: "Order Received!",
    step1: "1. Order received",
    step1Sub: "Transmitted directly to bar and kitchen.",
    step2: "2. Being prepared",
    step2Sub: "Our team is preparing your food & drinks.",
    step3: "3. Ready to serve",
    step3Sub: "Delivered straight to Table {table}!",
    orderMore: "Order more items",
    tableNotFound: "No table specified. Please scan the QR code on your table.",
    tableSelectorTitle: "Select your Table",
    tableSelectorBtn: "Open Table Menu"
  }
};

class ClientOrderController {
  constructor() {
    this.currentLang = localStorage.getItem('laser_order_lang') || 'fr';
    this.tableNumber = null;
    this.booking = null;
    this.cart = new Map(); // productId -> { product, qty, notes }
    this.activeCategory = 'all';
    this.searchQuery = '';
    this.lastOrderId = null;
    this.verifiedBookingAccess = false;
    this.remoteTableInfo = null;
    this.pinFailures = 0;
    this.pinLockedUntil = 0;

    this.init();
  }

  t(key, replacements = {}) {
    let str = (I18N_ORDER[this.currentLang] && I18N_ORDER[this.currentLang][key]) || I18N_ORDER.fr[key] || key;
    Object.entries(replacements).forEach(([k, v]) => {
      str = str.replace(`{${k}}`, v);
    });
    return str;
  }

  init() {
    this.parseUrlParams();
    this.resolveBooking();
    this.setupEventListeners();
    this.renderHeaderAndBanner();
    this.renderCategoryNav();
    this.renderProductGrid();
    this.updateCartBar();

    // Listen to real-time store changes (e.g. order preparation status change)
    store.subscribe(() => {
      if (this.booking && !this.booking.isRemote) {
        const fresh = store.getById(this.booking.id);
        if (fresh) {
          this.booking = fresh;
          this.updateBalanceDisplay();
          this.updateLiveTracker();
        }
      }
    });

    if (!IS_DEMO_MODE || !this.booking) {
      this.fetchRemoteTableInfo();
    }
  }

  async fetchRemoteTableInfo() {
    if (typeof fetch === 'undefined') return;
    if (typeof window !== 'undefined' && window.__LASER_AUDIT_OFFLINE__) return;
    try {
      const qs = new URLSearchParams({ action: 'table_info', table: String(this.tableNumber || 1) });
      if (this.bookingIdParam && this.urlToken) {
        qs.set('booking', this.bookingIdParam);
        qs.set('token', this.urlToken);
      }
      const res = await fetch(`/.netlify/functions/public-booking?${qs.toString()}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) return;

      this.remoteTableInfo = data;
      if (data.hasActiveBooking) {
        const summary = data.bookingSummary || {};
        this.verifiedBookingAccess = Boolean(data.verifiedBookingAccess);
        this.booking = {
          id: summary.id || `TABLE-${data.tableNumber}`,
          orderCode: summary.orderCode || summary.id || '',
          tableNumber: data.tableNumber,
          players: summary.players || 10,
          customerName: summary.customerName || '',
          childName: summary.childName || '',
          barTabTotal: Number(data.barTabTotal || 0),
          barTabOrders: Array.isArray(summary.barTabOrders) ? summary.barTabOrders : [],
          lang: data.lang || this.currentLang,
          isRemote: true,
          requiresOrganizerPin: Boolean(data.requiresOrganizerPin),
          category: data.isChildrenEvent ? 'birthday' : 'small_group'
        };
        if (data.lang && !localStorage.getItem('laser_order_lang')) {
          this.currentLang = data.lang;
        }
        this.renderHeaderAndBanner();
        this.renderCategoryNav();
        this.renderProductGrid();
        this.updateCartBar();
      }
    } catch {
      // Offline / Vite local dev server cleanly keeps local fallback
    }
  }

  parseUrlParams() {
    const urlParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));

    const rawTable = urlParams.get('table') || hashParams.get('table');
    if (rawTable) {
      this.tableNumber = parseInt(rawTable, 10);
    }

    const rawBooking = urlParams.get('booking') || hashParams.get('booking') || urlParams.get('id');
    if (rawBooking) {
      this.bookingIdParam = rawBooking.trim();
    }

    this.urlToken = urlParams.get('token') || hashParams.get('token') || '';

    const rawLang = urlParams.get('lang') || hashParams.get('lang');
    if (rawLang && ['fr', 'nl', 'en'].includes(rawLang.toLowerCase())) {
      this.currentLang = rawLang.toLowerCase();
    }
  }

  resolveBooking() {
    this.verifiedBookingAccess = false;
    // 1. If explicit booking ID provided, require token for PII access (strictly blocked without token in production)
    if (this.bookingIdParam) {
      const candidate = store.getById(this.bookingIdParam) || store.getBookingByIdOrCode(this.bookingIdParam);
      if (this.urlToken) {
        if (candidate && verifyBookingAccessToken(candidate, this.urlToken)) {
          this.booking = candidate;
          this.verifiedBookingAccess = true;
          if (!this.tableNumber && this.booking.tableNumber) {
            this.tableNumber = this.booking.tableNumber;
          }
          if (this.booking.lang && !localStorage.getItem('laser_order_lang')) {
            this.currentLang = this.booking.lang;
          }
          return;
        }
        // Wrong/tampered token: deny access completely
        this.booking = null;
        return;
      }
      if (IS_DEMO_MODE && candidate) {
        // Demo-only fallback without token: bind booking internally for PIN/table validation while redacting all PII in UI
        this.booking = candidate;
        this.verifiedBookingAccess = false;
        if (!this.tableNumber && this.booking.tableNumber) {
          this.tableNumber = this.booking.tableNumber;
        }
        if (this.booking.lang && !localStorage.getItem('laser_order_lang')) {
          this.currentLang = this.booking.lang;
        }
        return;
      }
      // Production explicit booking ID without token: deny access to private booking details
      this.booking = null;
      return;
    }

    // 2. If table number provided, resolve internally without exposing child/parent PII on public QR scans
    if (this.tableNumber) {
      const active = store.getActiveBookingForTable(this.tableNumber);
      if (active) {
        this.booking = active;
        if (active.lang && !localStorage.getItem('laser_order_lang')) {
          this.currentLang = active.lang;
        }
      }
    } else {
      // Default to table 1 if neither table nor booking was passed
      this.tableNumber = 1;
      const active = store.getActiveBookingForTable(1);
      if (active) this.booking = active;
    }
  }

  isChildrenTableEvent() {
    if (this.remoteTableInfo && typeof this.remoteTableInfo.isChildrenEvent === 'boolean') {
      return this.remoteTableInfo.isChildrenEvent;
    }
    if (!this.booking) return false;
    return Boolean(
      this.booking.category === 'birthday' ||
      this.booking.universe === 'birthday' ||
      this.booking.category === 'school' ||
      this.booking.universe === 'school' ||
      this.booking.childName
    );
  }

  setLang(lang) {
    this.currentLang = lang;
    localStorage.setItem('laser_order_lang', lang);
    this.renderHeaderAndBanner();
    this.renderCategoryNav();
    this.renderProductGrid();
    this.updateCartBar();
    if (document.getElementById('order-cart-modal').classList.contains('active')) {
      this.renderCartModalBody();
    }
  }

  renderHeaderAndBanner() {
    const brandSub = document.getElementById('order-brand-sub');
    if (brandSub) brandSub.textContent = this.t('brandSubtitle');

    // Language buttons
    document.querySelectorAll('.order-lang-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lang === this.currentLang);
    });

    // Table banner
    const tBadgeNum = document.getElementById('order-table-badge-num');
    const tBadgeLbl = document.getElementById('order-table-badge-lbl');
    const bNameEl = document.getElementById('order-booking-name');
    const bSubEl = document.getElementById('order-booking-sub');
    const balValEl = document.getElementById('order-table-balance-val');
    const balLblEl = document.getElementById('order-table-balance-lbl');

    if (tBadgeNum) tBadgeNum.textContent = this.tableNumber || 1;
    if (tBadgeLbl) tBadgeLbl.textContent = this.t('tableLabel');

    if (this.booking) {
      if (bNameEl) {
        // GDPR Art. 5(1)(c) & Art. 32: Never expose child/parent full names on unauthenticated Table QR scan
        if (this.verifiedBookingAccess) {
          bNameEl.textContent = this.booking.childName
            ? `Anniversaire ${this.booking.childName} (${this.booking.customerName})`
            : this.booking.customerName;
        } else {
          bNameEl.textContent = `${this.t('tableLabel')} ${this.tableNumber || 1} · ${this.currentLang === 'nl' ? 'Actieve reservatie' : (this.currentLang === 'en' ? 'Active Table Session' : 'Session Table Active')}`;
        }
      }
      if (bSubEl) {
        bSubEl.innerHTML = this.verifiedBookingAccess
          ? `${icon('users', '', 12)} <span>${escapeHtml(this.booking.players || 10)} joueurs</span> · <span>#${escapeHtml(this.booking.orderCode || this.booking.id)}</span>`
          : `<span>${this.currentLang === 'nl' ? 'Tafelmenu · Ticket via POSGARD' : (this.currentLang === 'en' ? 'Table Menu · Receipt via POSGARD' : 'Menu Table · Ticket TVA au comptoir POSGARD')}</span>`;
      }
      if (balValEl) balValEl.textContent = this.verifiedBookingAccess ? formatMoney(this.booking.barTabTotal || 0) : 'PIN requis';
      if (balLblEl) balLblEl.textContent = this.t('activeTabLabel');
    } else {
      if (bNameEl) bNameEl.textContent = `${this.t('walkInBooking')} ${this.tableNumber || 1}`;
      if (bSubEl) bSubEl.innerHTML = `<span>Commande directe Bar</span>`;
      if (balValEl) balValEl.textContent = formatMoney(0);
      if (balLblEl) balLblEl.textContent = this.t('activeTabLabel');
    }

    const legalFooter = document.getElementById('order-legal-footer');
    if (legalFooter) {
      legalFooter.innerHTML = getLegalFooterHtml(this.currentLang, { compact: true });
      bindLegalModalTriggers(legalFooter, () => this.currentLang || 'fr');
    }
  }

  updateBalanceDisplay() {
    const balValEl = document.getElementById('order-table-balance-val');
    if (balValEl && this.booking) {
      balValEl.textContent = formatMoney(this.booking.barTabTotal || 0);
    }
  }

  renderCategoryNav() {
    const nav = document.getElementById('order-cat-nav');
    if (!nav) return;

    const blockAlcohol = this.isChildrenTableEvent();
    const categories = [
      { id: 'all', iconName: 'sparkles' },
      { id: 'drinks_soft', iconName: 'coffee' },
      ...(!blockAlcohol ? [{ id: 'drinks_alcohol', iconName: 'beer' }] : []),
      { id: 'food_snacks', iconName: 'utensils' },
      { id: 'desserts', iconName: 'cake' }
    ];

    if (blockAlcohol && this.activeCategory === 'drinks_alcohol') {
      this.activeCategory = 'all';
    }

    nav.innerHTML = categories.map(cat => `
      <button type="button" class="order-cat-btn ${this.activeCategory === cat.id ? 'active' : ''}" data-cat="${cat.id}">
        ${icon(cat.iconName, '', 14)}
        <span>${this.t(cat.id)}</span>
      </button>
    `).join('');

    nav.querySelectorAll('.order-cat-btn').forEach(btn => {
      btn.onclick = () => {
        this.activeCategory = btn.dataset.cat;
        this.renderCategoryNav();
        this.renderProductGrid();
      };
    });
  }

  renderProductGrid() {
    const grid = document.getElementById('order-products-grid');
    if (!grid) return;

    const blockAlcohol = this.isChildrenTableEvent();
    let items = BAR_PRODUCTS_CATALOG;
    if (blockAlcohol) {
      items = items.filter(p => p.category !== 'drinks_alcohol');
    }
    if (this.activeCategory !== 'all') {
      items = items.filter(p => p.category === this.activeCategory);
    }

    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      items = items.filter(p => p.name.toLowerCase().includes(q) || (p.volume && p.volume.toLowerCase().includes(q)));
    }

    const complianceBannerHtml = `
      <div style="grid-column: 1 / -1; background: rgba(14,165,233,0.08); border: 1px solid rgba(14,165,233,0.3); border-radius: 12px; padding: 10px 14px; font-size: 0.78rem; color: var(--order-text, #0F172A); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
        <div>
          <strong>${this.currentLang === 'nl' ? 'Allergenen & Alcoholwetgeving :' : (this.currentLang === 'en' ? 'Allergens & Alcohol Law:' : 'Allergènes & Loi Alcool (BE) :')}</strong>
          ${blockAlcohol
        ? (this.currentLang === 'nl' ? 'Kinderfeesttafel: alcoholische dranken uitgeschakeld (Wet 24/01/1977).' : (this.currentLang === 'en' ? 'Kids birthday table: alcohol disabled under Belgian Law.' : 'Table anniversaire enfants : alcool désactivé (Loi 24/01/1977).'))
        : (this.currentLang === 'nl' ? 'Verkoop verboden <16j (bier/wijn) & <18j (sterke drank). Raadpleeg de 14 allergenen.' : (this.currentLang === 'en' ? 'Alcohol sale prohibited <16 (beer/wine) & <18 (spirits). Check 14 allergens.' : 'Alcool interdit <16 ans (bière/vin) et <18 ans (alcools forts). Vérifiez nos 14 allergènes.'))}
        </div>
        <button type="button" data-legal-doc="allergens" style="background:#23457C; color:#fff; border:none; border-radius:999px; padding:5px 12px; font-size:0.74rem; font-weight:700; cursor:pointer;">
          ${this.currentLang === 'nl' ? 'Allergenenlijst' : (this.currentLang === 'en' ? '14 Allergens' : 'Voir les 14 Allergènes')}
        </button>
      </div>
    `;

    if (items.length === 0) {
      grid.innerHTML = `${complianceBannerHtml}
        <div style="grid-column: 1 / -1; text-align:center; padding: 40px 20px; color:var(--order-text-muted, #64748B);">
          ${icon('search', '', 32)}
          <div style="margin-top:10px; font-weight:600; color:var(--order-text, #0F172A);">Aucun produit trouvé</div>
        </div>
      `;
      bindLegalModalTriggers(grid, () => this.currentLang || 'fr');
      return;
    }

    grid.innerHTML = complianceBannerHtml + items.map(p => {
      const cartItem = this.cart.get(p.id);
      const qty = cartItem ? cartItem.qty : 0;
      const safeName = escapeHtml(p.name);
      const safeVol = escapeHtml(p.volume || p.vatLabel || '');
      const allergenTip = getAllergenSummaryForCategory(p.category, this.currentLang);
      const badgeHtml = p.badge ? `<div class="order-card-badge ${p.popular ? '' : 'cyan'}">${escapeHtml(p.badge)}</div>` : '';

      return `
        <div class="order-product-card" data-product-id="${escapeHtml(p.id)}">
          <div class="order-card-img-wrap">
            <img src="${escapeHtml(p.image)}" alt="${safeName}" class="order-card-img ${p.imgFit === 'contain' ? 'contain' : ''}" loading="lazy" onerror="this.src='/images/belgian-fries.jpg'">
            ${badgeHtml}
          </div>
          <div class="order-card-body">
            <div>
              <div class="order-card-title">${safeName}</div>
              <div class="order-card-volume">${safeVol}</div>
              ${allergenTip ? `<div style="font-size:0.68rem; color:var(--order-text-muted, #64748B); margin-top:4px; line-height:1.3;">${escapeHtml(allergenTip)}</div>` : ''}
            </div>
            <div class="order-card-bottom">
              <span class="order-card-price">${formatMoney(p.price)}</span>
              ${qty === 0 ? `
                <button type="button" class="order-add-btn" data-action="add" data-id="${p.id}">
                  ${icon('plus', '', 14)}
                  <span>${this.t('addBtn')}</span>
                </button>
              ` : `
                <div class="order-qty-ctrl">
                  <button type="button" class="order-qty-btn" data-action="decrease" data-id="${p.id}">${icon('cross', '', 12)}</button>
                  <span class="order-qty-num">${qty}</span>
                  <button type="button" class="order-qty-btn" data-action="increase" data-id="${p.id}">${icon('plus', '', 12)}</button>
                </div>
              `}
            </div>
          </div>
        </div>
      `;
    }).join('');
    bindLegalModalTriggers(grid, () => this.currentLang || 'fr');

    // Attach actions
    grid.querySelectorAll('[data-action]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;
        const id = btn.dataset.id;
        const product = BAR_PRODUCTS_CATALOG.find(p => p.id === id);
        if (!product) return;

        if (action === 'add' || action === 'increase') {
          this.addToCart(product);
        } else if (action === 'decrease') {
          this.removeFromCart(product);
        }
      };
    });
  }

  addToCart(product) {
    const existing = this.cart.get(product.id);
    if (existing) {
      existing.qty += 1;
    } else {
      this.cart.set(product.id, { product, qty: 1, notes: '' });
    }
    this.renderProductGrid();
    this.updateCartBar();
  }

  removeFromCart(product) {
    const existing = this.cart.get(product.id);
    if (!existing) return;
    if (existing.qty > 1) {
      existing.qty -= 1;
    } else {
      this.cart.delete(product.id);
    }
    this.renderProductGrid();
    this.updateCartBar();
  }

  getCartTotals() {
    let totalItems = 0;
    let totalPrice = 0;
    this.cart.forEach(item => {
      totalItems += item.qty;
      totalPrice += item.qty * item.product.price;
    });
    return { totalItems, totalPrice };
  }

  updateCartBar() {
    const bar = document.getElementById('order-cart-bar');
    const countEl = document.getElementById('order-cart-items-count');
    const totalEl = document.getElementById('order-cart-total-price');
    const btnTextEl = document.getElementById('order-cart-btn-text');

    const { totalItems, totalPrice } = this.getCartTotals();

    if (totalItems > 0) {
      if (bar) bar.classList.add('active');
      if (countEl) countEl.textContent = `${totalItems} ${this.t('cartCount')}`;
      if (totalEl) totalEl.textContent = formatMoney(totalPrice);
      if (btnTextEl) btnTextEl.textContent = `${this.t('cartBtn')} · ${formatMoney(totalPrice)}`;
    } else {
      if (bar) bar.classList.remove('active');
    }
  }

  setupEventListeners() {
    // Search input
    const searchInput = document.getElementById('order-search-input');
    if (searchInput) {
      searchInput.placeholder = this.t('searchPlaceholder');
      searchInput.oninput = (e) => {
        this.searchQuery = e.target.value.trim();
        this.renderProductGrid();
      };
    }

    // Language buttons
    document.querySelectorAll('.order-lang-btn').forEach(btn => {
      btn.onclick = () => this.setLang(btn.dataset.lang);
    });

    // Cart Bar button opens modal
    const checkoutBtn = document.getElementById('order-cart-checkout-btn');
    if (checkoutBtn) {
      checkoutBtn.onclick = () => this.openCartModal();
    }

    // Modal close
    const closeModalBtn = document.getElementById('order-sheet-close');
    const modalOverlay = document.getElementById('order-cart-modal');
    if (closeModalBtn) closeModalBtn.onclick = () => this.closeCartModal();
    if (modalOverlay) {
      modalOverlay.onclick = (e) => {
        if (e.target === modalOverlay) this.closeCartModal();
      };
    }

    // Submit order button
    const submitBtn = document.getElementById('order-submit-btn');
    if (submitBtn) {
      submitBtn.onclick = () => this.handleOrderSubmission();
    }
  }

  openCartModal() {
    const modal = document.getElementById('order-cart-modal');
    if (!modal) return;
    this.renderCartModalBody();
    modal.classList.add('active');
  }

  closeCartModal() {
    const modal = document.getElementById('order-cart-modal');
    if (modal) modal.classList.remove('active');
  }

  renderCartModalBody() {
    const titleEl = document.getElementById('order-sheet-title');
    if (titleEl) titleEl.textContent = this.t('sheetTitle');

    const itemsContainer = document.getElementById('order-sheet-items-list');
    if (!itemsContainer) return;

    const { totalItems, totalPrice } = this.getCartTotals();

    if (totalItems === 0) {
      itemsContainer.innerHTML = `<div style="text-align:center; padding:20px; color:var(--order-text-muted, #64748B);">${escapeHtml(this.t('emptyCart'))}</div>`;
      return;
    }

    itemsContainer.innerHTML = Array.from(this.cart.values()).map(item => `
      <div class="order-sheet-item">
        <div class="order-sheet-item-info">
          <div class="order-sheet-item-name">${escapeHtml(item.product.name)}</div>
          <div class="order-sheet-item-price">${item.qty} × ${formatMoney(item.product.price)}</div>
        </div>
        <div style="display:flex; align-items:center; gap:10px;">
          <div class="order-qty-ctrl">
            <button type="button" class="order-qty-btn" data-modal-action="decrease" data-id="${escapeHtml(item.product.id)}">-</button>
            <span class="order-qty-num">${item.qty}</span>
            <button type="button" class="order-qty-btn" data-modal-action="increase" data-id="${escapeHtml(item.product.id)}">+</button>
          </div>
          <strong style="color:var(--order-accent); font-size:0.95rem; min-width:60px; text-align:right;">
            ${formatMoney(item.qty * item.product.price)}
          </strong>
        </div>
      </div>
    `).join('');

    itemsContainer.querySelectorAll('[data-modal-action]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.id;
        const p = BAR_PRODUCTS_CATALOG.find(x => x.id === id);
        if (!p) return;
        if (btn.dataset.modalAction === 'increase') this.addToCart(p);
        else this.removeFromCart(p);
        this.renderCartModalBody();
      };
    });

    // Update texts in modal
    const notesInput = document.getElementById('order-sheet-notes');
    if (notesInput) notesInput.placeholder = this.t('notesPlaceholder');

    const tabRadioLbl = document.getElementById('order-pay-tab-lbl');
    const tabRadioSub = document.getElementById('order-pay-tab-sub');
    const dirRadioLbl = document.getElementById('order-pay-dir-lbl');
    const dirRadioSub = document.getElementById('order-pay-dir-sub');
    const pinLbl = document.getElementById('order-pin-label');
    const submitBtnText = document.getElementById('order-submit-btn-text');

    if (tabRadioLbl) tabRadioLbl.textContent = this.t('payModeTab');
    if (tabRadioSub) tabRadioSub.textContent = this.t('payModeTabSub');
    if (dirRadioLbl) dirRadioLbl.textContent = this.t('payModeDirect');
    if (dirRadioSub) dirRadioSub.textContent = this.t('payModeDirectSub');
    if (pinLbl) pinLbl.textContent = this.t('pinLabel');
    if (submitBtnText) submitBtnText.textContent = `${this.t('submitBtn')} (${formatMoney(totalPrice)})`;

    // Manage payment mode toggle
    const radioTab = document.getElementById('order-mode-tab');
    const radioDirect = document.getElementById('order-mode-direct');
    const pinWrap = document.getElementById('order-pin-wrapper');

    const updatePayUI = () => {
      const isTab = radioTab && radioTab.checked;
      const pinDigits = (this.booking?.phone || '').replace(/[^0-9]/g, '');
      const requiresPin = (pinDigits.length >= 4) || Boolean(this.booking?.isRemote && this.booking?.requiresOrganizerPin);
      if (pinWrap) {
        // Show PIN check only when booking has a real >=4-digit phone number (or server requires PIN)
        pinWrap.style.display = (isTab && this.booking && !this.booking.gdprAnonymized && requiresPin) ? 'block' : 'none';
      }
      document.querySelectorAll('.order-payment-opt').forEach(opt => {
        const input = opt.querySelector('input[type="radio"]');
        opt.classList.toggle('active', input && input.checked);
      });
    };

    if (radioTab) radioTab.onchange = updatePayUI;
    if (radioDirect) radioDirect.onchange = updatePayUI;
    updatePayUI();
  }

  async handleOrderSubmission() {
    const { totalItems, totalPrice } = this.getCartTotals();
    if (totalItems === 0) return;

    const radioTab = document.getElementById('order-mode-tab');
    const isTab = radioTab ? radioTab.checked : true;
    const pinInput = document.getElementById('order-pin-input');
    const pinErr = document.getElementById('order-pin-error');
    const notesInput = document.getElementById('order-sheet-notes');
    const specialNotes = notesInput ? notesInput.value.trim() : '';

    // Security PIN verification for table tab with brute-force cooldown
    const phoneDigits = (this.booking?.phone || '').replace(/[^0-9]/g, '');
    if (isTab && this.booking && !this.booking.gdprAnonymized && phoneDigits.length >= 4 && pinInput) {
      if (Date.now() < this.pinLockedUntil) {
        if (pinErr) {
          pinErr.textContent = this.currentLang === 'nl'
            ? 'Te veel foute pogingen. Wacht 60 seconden.'
            : (this.currentLang === 'en' ? 'Too many invalid attempts. Please wait 60 seconds.' : 'Trop de tentatives erronées. Patientez 60 secondes.');
          pinErr.style.display = 'block';
        }
        return;
      }

      const expectedLast4 = phoneDigits.slice(-4);
      const enteredCode = pinInput.value.trim();

      if (expectedLast4 && enteredCode !== expectedLast4) {
        this.pinFailures += 1;
        if (this.pinFailures >= 5) {
          this.pinLockedUntil = Date.now() + 60000;
          this.pinFailures = 0;
        }
        if (pinErr) {
          pinErr.textContent = this.t('pinError');
          pinErr.style.display = 'block';
        }
        pinInput.focus();
        return;
      }
      this.pinFailures = 0;
    }

    // Belgian Alcohol Law defense-in-depth check
    if (this.isChildrenTableEvent() && Array.from(this.cart.values()).some(item => item.product.category === 'drinks_alcohol')) {
      alert(this.currentLang === 'nl'
        ? 'Alcoholische dranken zijn geblokkeerd voor kinderfeestjes (Belgische wet).'
        : 'Commande d\'alcool bloquée sur les tables d\'anniversaire enfants (Loi belge).');
      return;
    }

    const submitBtn = document.getElementById('order-submit-btn');
    const submitBtnText = document.getElementById('order-submit-btn-text');
    if (submitBtn) submitBtn.disabled = true;
    if (submitBtnText) submitBtnText.textContent = this.t('sendingBtn');

    // Build order items
    const orderItems = [];
    this.cart.forEach(item => {
      orderItems.push({
        id: item.product.id,
        name: item.product.name,
        price: item.product.price,
        qty: item.qty,
        subtotal: item.qty * item.product.price,
        category: item.product.category,
        volume: item.product.volume || ''
      });
    });

    const orderId = `ORD-T${this.tableNumber || 1}-${Math.floor(100 + Math.random() * 900)}`;

    const orderPayload = {
      orderId,
      createdAt: new Date().toISOString(),
      items: orderItems,
      subtotal: totalPrice,
      tableNumber: this.tableNumber || 1,
      paymentStatus: isTab ? 'tab_pending' : 'paid',
      paymentMethod: isTab ? 'table_tab' : 'online_mobile',
      status: 'sent',
      notes: specialNotes,
      orderSource: 'mobile_table_qr',
      customerName: (this.verifiedBookingAccess && this.booking) ? this.booking.customerName : `Table ${this.tableNumber || 1}`
    };

    const canCallServer = !(typeof window !== 'undefined' && window.__LASER_AUDIT_OFFLINE__) && (!IS_DEMO_MODE || Boolean(this.booking?.isRemote));
    let handledOnServer = false;
    if (canCallServer && typeof fetch !== 'undefined') {
      try {
        const res = await fetch('/.netlify/functions/public-booking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'table_order_submit',
            tableNumber: this.tableNumber || 1,
            bookingId: this.bookingIdParam || (this.booking?.id && !String(this.booking.id).startsWith('TABLE-') ? this.booking.id : ''),
            token: this.urlToken || '',
            payToTab: isTab,
            pinCode: pinInput ? pinInput.value.trim() : '',
            notes: specialNotes,
            items: orderItems
          })
        });
        if (res.status !== 404 && res.status !== 503) {
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.ok) {
            if (pinErr) {
              pinErr.textContent = data?.error || this.t('pinError');
              pinErr.style.display = 'block';
            }
            if (submitBtn) submitBtn.disabled = false;
            if (submitBtnText) submitBtnText.textContent = `${this.t('submitBtn')} (${formatMoney(totalPrice)})`;
            return;
          }
          handledOnServer = true;
          if (data.order) {
            orderPayload.orderId = data.order.orderId || orderPayload.orderId;
          }
          if (this.booking && typeof data.barTabTotal === 'number') {
            this.booking.barTabTotal = data.barTabTotal;
            this.updateBalanceDisplay();
          }
        }
      } catch {
        // Network error / offline falls through cleanly when in local mode
      }
    }

    if (!handledOnServer) {
      // Ensure we have a booking object in local store (dev/offline/demo)
      if (!this.booking) {
        this.booking = store.createWalkInTableBooking(this.tableNumber || 1);
      }
      store.addBarTabOrder(this.booking.id, orderPayload);
    }

    // Play subtle synth sound alert
    this.playSuccessBeep();

    this.lastOrderId = orderId;
    this.cart.clear();
    this.updateCartBar();
    this.closeCartModal();

    if (submitBtn) submitBtn.disabled = false;

    // Show live order tracking view
    this.showLiveTracker(orderPayload);
  }

  showLiveTracker(order) {
    const trackerModal = document.getElementById('order-tracker-modal');
    if (!trackerModal) return;

    const tTableEl = document.getElementById('tracker-table-num');
    const tOrderEl = document.getElementById('tracker-order-id');
    const tItemsEl = document.getElementById('tracker-items-summary');

    if (tTableEl) tTableEl.textContent = order.tableNumber;
    if (tOrderEl) tOrderEl.textContent = order.orderId;
    if (tItemsEl) {
      tItemsEl.textContent = order.items.map(i => `${i.qty}× ${i.name}`).join(', ');
    }

    this.updateLiveTracker();
    trackerModal.classList.add('active');

    const moreBtn = document.getElementById('btn-order-more');
    if (moreBtn) {
      moreBtn.onclick = () => {
        trackerModal.classList.remove('active');
        this.renderProductGrid();
      };
    }
  }

  updateLiveTracker() {
    if (!this.lastOrderId || !this.booking) return;
    const targetOrder = (this.booking.barTabOrders || []).find(o => o.orderId === this.lastOrderId);
    const status = targetOrder ? targetOrder.status : 'sent';

    const step1 = document.getElementById('tracker-step-1');
    const step2 = document.getElementById('tracker-step-2');
    const step3 = document.getElementById('tracker-step-3');

    if (step1 && step2 && step3) {
      step1.className = 'order-tracker-step done';
      if (status === 'sent') {
        step2.className = 'order-tracker-step active';
        step3.className = 'order-tracker-step';
      } else if (status === 'preparing') {
        step2.className = 'order-tracker-step active';
        step3.className = 'order-tracker-step';
      } else if (status === 'ready' || status === 'delivered') {
        step2.className = 'order-tracker-step done';
        step3.className = 'order-tracker-step done';
      }
    }
  }

  playSuccessBeep() {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.1); // A5
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.35);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.35);
    } catch (e) {
      // AudioContext not allowed or not supported, ignore gracefully
    }
  }
}

// Instantiate on DOM load
document.addEventListener('DOMContentLoaded', () => {
  window.clientOrderController = new ClientOrderController();
});
