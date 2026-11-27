// Shared State & Persistence for Laser Magic (Vilvoorde / Brussels)
// Handles live capacity, reservation status transitions, and cross-tab sync
import {
  supabase,
  isSupabaseConfigured,
  getAdminSession,
  TABLE_BOOKINGS,
  TABLE_CLIENTS,
  TABLE_SETTINGS,
  bookingToSupabaseRow,
  supabaseRowToBooking,
  clientToSupabaseRow,
  supabaseRowToClient
} from './supabaseClient.js';
import {
  computeB2bPaymentSchedule,
  computeCancellationFee,
  getNextDunningStage
} from './b2bFinance.js';
import { reconcileBankTransactions } from './bankReconciler.js';
import { summarizeGuestDietaries } from './phase2Engine.js';

const STORAGE_KEY = 'laser_magic_reservations_v3';
const CUSTOM_CLIENTS_KEY = 'laser_magic_custom_clients';
const AGENDA_CONFIG_KEY = 'laser_magic_agenda_slots_v1';
const FISCAL_COUNTERS_KEY = 'laser_magic_fiscal_counters_v1';
const VOUCHERS_STORAGE_KEY = 'laser_magic_gift_vouchers_v1';
const PACKAGES_STORAGE_KEY = 'laser_magic_custom_catalog_v1';
const BANK_QUEUE_STORAGE_KEY = 'laser_magic_bank_queue_v1';
const BANK_LOG_STORAGE_KEY = 'laser_magic_bank_logs_v1';
const ABANDONED_CARTS_KEY = 'laser_magic_abandoned_carts_v1';
const STAFF_SHIFTS_KEY = 'laser_magic_staff_shifts_v1';
const CAMPAIGNS_LOG_KEY = 'laser_magic_campaign_logs_v1';
const broadcastChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('laser_magic_sync') : null;
if (broadcastChannel && typeof broadcastChannel.unref === 'function') broadcastChannel.unref();

export function toLocalDateStr(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalTodayDateStr() {
  return toLocalDateStr(new Date());
}

const isLocalHost = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
const envDemoFlag = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env.VITE_DEMO_MODE : undefined;
export const IS_DEMO_MODE = envDemoFlag === 'true' || (envDemoFlag !== 'false' && isLocalHost);

export function generateAccessToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  }
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 12; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function verifyBookingAccessToken(booking, token) {
  if (!booking) return false;
  const urlTok = (token || '').trim();
  const expectedTok = (booking.accessToken || '').trim();
  if (!IS_DEMO_MODE) {
    return Boolean(expectedTok && urlTok && expectedTok === urlTok);
  }
  if (urlTok) {
    return Boolean(expectedTok && expectedTok === urlTok);
  }
  return true;
}

// ============================================================================
// ANNEX 8 — OFFICIAL CATALOG OF FORMULAS, PRICES, MINIMUMS & VAT (6% / 12% / 21%)
// Source: Cahier des charges Jonathan Denblinden (KDS Vilvoorde BV)
// ============================================================================
export const OFFICIAL_PACKAGES_CATALOG = {
  birthday: [
    {
      id: 'sweet',
      universe: 'birthday',
      agendaCategory: 'birthday',
      title: { fr: 'Formule Sweet', nl: 'Sweet Formule', en: 'Sweet Package' },
      tagline: { fr: '2 parties Laser + Mini Donuts & Boisson', nl: '2 Lasergames + Mini Donuts & Drankje', en: '2 Laser Games + Mini Donuts & Drink' },
      price: 24,
      minPlayers: 8,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      depositFixed: 20,
      vatSplit: { games6: 14.00, food12: 6.00, drinks21: 4.00 },
      mealDescription: {
        fr: 'mini donuts et leur boisson',
        nl: 'mini donuts en hun drankje',
        en: 'mini donuts and their drink'
      },
      features: {
        fr: ['2 parties de Laser Game (2× 15 min)', 'Portion de mini donuts gourmands', '1 boisson au choix par enfant', '1 jeton Luna Park (arcade) offert', 'Table d\'anniversaire réservée (2h)'],
        nl: ['2 sessies Lasergame (2× 15 min)', 'Portie mini donuts', '1 drankje naar keuze per kind', '1 Luna Park arcademunt inbegrepen', 'Gereserveerde verjaardagstafel (2u)'],
        en: ['2 Laser Game sessions (2× 15 min)', 'Portion of mini donuts', '1 drink of choice per child', '1 free Luna Park arcade token', 'Reserved birthday table (2h)']
      },
      image: '/images/package-sweet.jpg',
      isPopular: false
    },
    {
      id: 'fun',
      universe: 'birthday',
      agendaCategory: 'birthday',
      title: { fr: 'Formule Fun', nl: 'Fun Formule', en: 'Fun Package' },
      tagline: { fr: '2 parties Laser + Frites & Fricadelle', nl: '2 Lasergames + Frietjes & Frikandel', en: '2 Laser Games + Fries & Frikandel' },
      price: 26,
      minPlayers: 8,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      depositFixed: 20,
      vatSplit: { games6: 14.00, food12: 8.00, drinks21: 4.00 },
      mealDescription: {
        fr: 'frites et fricadelle et leur boisson',
        nl: 'frietjes en frikandel en hun drankje',
        en: 'fries and frikandel and their drink'
      },
      features: {
        fr: ['2 parties de Laser Game (2× 15 min)', 'Repas chaud : Frites & Fricadelle', '1 boisson au choix par enfant', '1 jeton Luna Park (arcade) offert', 'Cadeau souvenir pour l\'enfant fêté'],
        nl: ['2 sessies Lasergame (2× 15 min)', 'Warme maaltijd: Frietjes & Frikandel', '1 drankje naar keuze per kind', '1 Luna Park arcademunt inbegrepen', 'Verjaardagscadeau voor de jarige'],
        en: ['2 Laser Game sessions (2× 15 min)', 'Hot meal: Fries & Frikandel', '1 drink of choice per child', '1 free Luna Park arcade token', 'Gift for the birthday child']
      },
      image: '/images/package-fun.jpg',
      isPopular: true,
      badge: { fr: 'Le plus choisi', nl: 'Meest gekozen', en: 'Most Popular' }
    },
    {
      id: 'vip',
      universe: 'birthday',
      agendaCategory: 'birthday',
      title: { fr: 'Formule VIP', nl: 'VIP Formule', en: 'VIP Package' },
      tagline: { fr: 'Champagne Kidibul, Tenders, Frites, Chips, Popcorn & Glace', nl: 'Kidibul, Tenders, Frietjes, Chips, Popcorn & IJs', en: 'Kidibul Champagne, Tenders, Fries, Popcorn & Ice Cream' },
      price: 28,
      minPlayers: 8,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      depositFixed: 20,
      vatSplit: { games6: 14.00, food12: 9.00, drinks21: 5.00 },
      mealDescription: {
        fr: 'champagne sans alcool, chips, popcorn, frites, tenders et glace et leur boisson',
        nl: 'alcoholvrije champagne, chips, popcorn, frietjes, tenders en ijs en hun drankje',
        en: 'non-alcoholic champagne, chips, popcorn, fries, chicken tenders and ice cream'
      },
      features: {
        fr: ['2 parties de Laser Game (2× 15 min)', 'Champagne sans alcool + Chips & Popcorn', 'Frites chaudes & Tenders de poulet + Glace', '1 jeton Luna Park (arcade) offert', 'Table VIP décorée & photo souvenir'],
        nl: ['2 sessies Lasergame (2× 15 min)', 'Alcoholvrije champagne + Chips & Popcorn', 'Warme frietjes & Kip tenders + IJsje', '1 Luna Park arcademunt inbegrepen', 'VIP tafel & groepsfoto'],
        en: ['2 Laser Game sessions (2× 15 min)', 'Non-alcoholic champagne + Chips & Popcorn', 'Hot fries & Chicken tenders + Ice cream', '1 free Luna Park arcade token', 'VIP table & group photo']
      },
      image: '/images/package-vip.jpg',
      isPopular: false,
      badge: { fr: 'Coup de cœur', nl: 'Aanrader', en: 'Staff Pick' }
    }
  ],
  family: [
    {
      id: 'budget_laser',
      universe: 'family',
      agendaCategory: 'small_group',
      title: { fr: 'Budget Laser', nl: 'Budget Laser', en: 'Budget Laser' },
      tagline: { fr: 'Sortie fun entre amis ou en famille (2h)', nl: 'Leuk uitje met vrienden of familie (2u)', en: 'Fun outing with friends or family (2h)' },
      price: 25,
      minPlayers: 10,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      depositFixed: 20,
      vatSplit: { games6: 18.00, food12: 0.00, drinks21: 7.00 },
      features: {
        fr: ['2 parties de Laser Game intenses', '1 boisson soft incluse par personne', 'Table réservée pendant 2h (dès 10 pers.)'],
        nl: ['2 intensieve Lasergame sessies', '1 frisdrank inbegrepen per persoon', 'Gereserveerde tafel gedurende 2u (vanaf 10 pers.)'],
        en: ['2 intense Laser Game sessions', '1 soft drink included per guest', 'Reserved table for 2h (min. 10 guests)']
      },
      image: '/images/package-standard.jpg',
      isPopular: false
    },
    {
      id: 'fun_party_laser',
      universe: 'family',
      agendaCategory: 'small_group',
      title: { fr: 'Fun Party Laser (EVG / EVJF)', nl: 'Fun Party Laser (Vrijgezellen)', en: 'Fun Party Laser (Bachelor/Stag)' },
      tagline: { fr: '2h de jeu + Frites, Fricadelle & Boisson (Partie offerte au futur marié)', nl: '2u spel + Frietjes, Frikandel & Drank', en: '2h action + Fries, Snack & Drink' },
      price: 35,
      minPlayers: 10,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      depositFixed: 20,
      vatSplit: { games6: 18.00, food12: 11.00, drinks21: 6.00 },
      features: {
        fr: ['2 parties de Laser Game (Jungle & Prison)', 'Frites chaudes & Fricadelle + Boisson', 'Bon partie offerte en EVG / EVJF', 'Dès 10 participants (2h)'],
        nl: ['2 Lasergame sessies (Jungle & Prison)', 'Frietjes & Frikandel + Drankje', 'Gratis spelbon bij vrijgezellenfeest', 'Vanaf 10 deelnemers (2u)'],
        en: ['2 Laser Game sessions (Jungle & Prison)', 'Hot Fries & Frikandel + Drink', 'Free game voucher for stag/hen party', 'From 10 guests (2h)']
      },
      image: '/images/addon-laser.avif',
      isPopular: true,
      badge: { fr: 'Le plus choisi', nl: 'Meest gekozen', en: 'Most Popular' }
    },
    {
      id: 'kermis_laser',
      universe: 'family',
      agendaCategory: 'large_group',
      groupType: 'dinner',
      title: { fr: 'Kermis Laser', nl: 'Kermis Laser', en: 'Kermis Laser' },
      tagline: { fr: 'Soirée 3h conviviale avec buffet friterie belge (dès 20 pers.)', nl: '3u gezellige avond met Belgisch frietbuffet (vanaf 20 pers.)', en: '3h festive evening with Belgian fry buffet (min. 20 guests)' },
      price: 43,
      minPlayers: 20,
      durationMinutes: 180,
      durationLabel: { fr: '3 heures', nl: '3 uur', en: '3 hours' },
      depositFixed: 20,
      isBuffet: true,
      vatSplit: { games6: 18.00, food12: 17.00, drinks21: 8.00 },
      features: {
        fr: ['2 parties de Laser Game', 'Buffet Kermis : Frites & snacks à volonté', 'Boissons incluses (au-delà de 3h : +7 €/pers./h)', 'Dès 20 personnes (3h)'],
        nl: ['2 Lasergame sessies', 'Kermisbuffet: Frietjes & snacks', 'Dranken inbegrepen (na 3u: +7 €/pers./u)', 'Vanaf 20 personen (3u)'],
        en: ['2 Laser Game sessions', 'Kermis Buffet: Fries & Belgian snacks', 'Drinks included (beyond 3h: +7 €/guest/h)', 'Min. 20 guests (3h)']
      },
      image: '/images/addon-drinks.avif',
      isPopular: false
    },
    {
      id: 'pizza_laser',
      universe: 'family',
      agendaCategory: 'large_group',
      groupType: 'dinner',
      title: { fr: 'Pizza Laser', nl: 'Pizza Laser', en: 'Pizza Laser' },
      tagline: { fr: 'Formule repas 3h avec pizzas artisanales & boissons (dès 15 pers.)', nl: '3u formule met ambachtelijke pizza\'s & drank (vanaf 15 pers.)', en: '3h dinner package with artisan pizzas & drinks (min. 15 guests)' },
      price: 47,
      minPlayers: 15,
      durationMinutes: 180,
      durationLabel: { fr: '3 heures', nl: '3 uur', en: '3 hours' },
      depositFixed: 20,
      isBuffet: true,
      vatSplit: { games6: 18.00, food12: 20.00, drinks21: 9.00 },
      features: {
        fr: ['2 parties de Laser Game', 'Assortiment de Pizzas chaudes + Dessert', 'Boissons incluses (au-delà de 3h : +7 €/pers./h)', 'Dès 15 personnes (3h)'],
        nl: ['2 Lasergame sessies', 'Selectie warme pizza\'s + Dessert', 'Dranken inbegrepen (na 3u: +7 €/pers./u)', 'Vanaf 15 personen (3u)'],
        en: ['2 Laser Game sessions', 'Hot artisan pizzas + Dessert', 'Drinks included (beyond 3h: +7 €/guest/h)', 'Min. 15 guests (3h)']
      },
      image: '/images/addon-drinks.avif',
      isPopular: false,
      badge: { fr: 'Coup de cœur', nl: 'Aanrader', en: 'Staff Pick' }
    },
    {
      id: 'chicken_laser',
      universe: 'family',
      agendaCategory: 'large_group',
      groupType: 'dinner',
      title: { fr: 'Chicken Laser', nl: 'Chicken Laser', en: 'Chicken Laser' },
      tagline: { fr: 'Formule repas 3h poulet rôti, frites & boissons (dès 15 pers.)', nl: '3u formule gebraden kip, frietjes & drank (vanaf 15 pers.)', en: '3h dinner package with roast chicken, fries & drinks (min. 15)' },
      price: 47,
      minPlayers: 15,
      durationMinutes: 180,
      durationLabel: { fr: '3 heures', nl: '3 uur', en: '3 hours' },
      depositFixed: 20,
      isBuffet: true,
      vatSplit: { games6: 18.00, food12: 20.00, drinks21: 9.00 },
      features: {
        fr: ['2 parties de Laser Game', 'Poulet rôti & frites dorées + Dessert', 'Boissons incluses (au-delà de 3h : +7 €/pers./h)', 'Dès 15 personnes (3h)'],
        nl: ['2 Lasergame sessies', 'Gebraden kip & frietjes + Dessert', 'Dranken inbegrepen (na 3u: +7 €/pers./u)', 'Vanaf 15 personen (3u)'],
        en: ['2 Laser Game sessions', 'Roast chicken & golden fries + Dessert', 'Drinks included (beyond 3h: +7 €/guest/h)', 'Min. 15 guests (3h)']
      },
      image: '/images/package-standard.jpg',
      isPopular: false
    },
    {
      id: 'game2',
      universe: 'family',
      agendaCategory: 'small_group',
      isFreePlay: true,
      title: { fr: 'Parties Libres : 2 Parties Laser', nl: 'Losse Spellen: 2 Lasergames', en: 'Open Play: 2 Laser Games' },
      tagline: { fr: 'Sans minimum mer. 12h–17h & week-end 10h–17h (1 partie 12€ · 2 parties 22€ · 3 parties 30€)', nl: 'Zonder minimum woe 12u–17u & weekend 10u–17u', en: 'No minimum Wed 12–17h & Weekend 10–17h' },
      price: 22,
      minPlayers: 2,
      offPeakMinPlayers: 10,
      durationMinutes: 60,
      durationLabel: { fr: '1 heure', nl: '1 uur', en: '1 hour' },
      depositFixed: 20,
      vatSplit: { games6: 22.00, food12: 0.00, drinks21: 0.00 },
      features: {
        fr: ['2 sessions de 15 min (Jungle & Prison)', '1 partie : 12 € · 2 parties : 22 € · 3 parties : 30 €', 'Encodage adultes / enfants obligatoire', 'Mini-golf 12 trous en option (10 €/pers.)'],
        nl: ['2 sessies van 15 min (Jungle & Prison)', '1 spel: 12 € · 2 spellen: 22 € · 3 spellen: 30 €', 'Aantal volwassenen / kinderen verplicht', 'Mini-golf 12 holes optioneel (10 €/pers.)'],
        en: ['2× 15-min sessions (Jungle & Prison)', '1 game: €12 · 2 games: €22 · 3 games: €30', 'Adult / child count required', '12-hole Mini-golf optional (€10/guest)']
      },
      image: '/images/package-standard.jpg',
      isPopular: false
    }
  ],
  teambuilding: [
    {
      id: 'tb_quick',
      universe: 'teambuilding',
      agendaCategory: 'teambuilding',
      groupType: 'short',
      title: { fr: 'Quick Laser (Formule Courte)', nl: 'Quick Laser (Korte Formule)', en: 'Quick Laser (Short Format)' },
      tagline: { fr: 'Session Team Building dynamique de 2h avec boisson & bon cadeau 12 € offert', nl: 'Dynamische Team Building van 2u met drankje & 12 € cadeaubon', en: 'Dynamic 2h Team Building session with drink & €12 gift voucher' },
      price: 25,
      minPlayers: 10,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      vatSplit: { games6: 18.00, food12: 0.00, drinks21: 7.00 },
      features: {
        fr: ['2 parties de Laser Game (capacité 44 joueurs / 2 arènes)', '1 boisson incluse par collaborateur', 'Bon cadeau de 12 € offert à chaque participant', 'Ventilation TVA : Jeux 6% · Boissons 21%'],
        nl: ['2 Lasergame sessies (capaciteit 44 spelers / 2 arena\'s)', '1 drankje inbegrepen per deelnemer', 'Cadeaubon van 12 € voor elke deelnemer', 'BTW-uitsplitsing: Spel 6% · Drank 21%'],
        en: ['2 Laser Game sessions (44 simultaneous players / 2 arenas)', '1 drink included per team member', '€12 gift voucher included for every participant', 'Split VAT invoice: Games 6% · Drinks 21%']
      },
      image: '/images/package-standard.jpg',
      isPopular: false
    },
    {
      id: 'tb_afterwork',
      universe: 'teambuilding',
      agendaCategory: 'teambuilding',
      groupType: 'short',
      title: { fr: 'Afterwork Party Laser (Formule Courte)', nl: 'Afterwork Party Laser (Korte Formule)', en: 'Afterwork Party Laser (Short Format)' },
      tagline: { fr: 'L\'afterwork idéal de 2h : compétition laser, tapas/snacks & boissons', nl: 'De ideale afterwork van 2u: lasergame, snacks & dranken', en: 'The ideal 2h afterwork: laser tournament, snacks & drinks' },
      price: 46,
      minPlayers: 10,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      vatSplit: { games6: 20.00, food12: 14.00, drinks21: 12.00 },
      features: {
        fr: ['Tournoi Laser Game inter-équipes (2h)', 'Assortiment apéritif & finger food chaud', 'Forfait boissons afterwork inclus', 'Bon cadeau de 12 € offert à chaque participant'],
        nl: ['Lasergame teamtoernooi (2u)', 'Aperitiefhapjes & warme fingerfood', 'Afterwork drankenforfait inbegrepen', 'Cadeaubon van 12 € voor elke deelnemer'],
        en: ['Inter-team Laser Game tournament (2h)', 'Aperitif platters & hot finger food', 'Afterwork beverage package included', '€12 gift voucher for every participant']
      },
      image: '/images/addon-laser.avif',
      isPopular: true,
      badge: { fr: 'Le plus choisi', nl: 'Meest gekozen', en: 'Most Popular' }
    },
    {
      id: 'tb_kermis',
      universe: 'teambuilding',
      agendaCategory: 'teambuilding',
      groupType: 'dinner',
      isBuffet: true,
      title: { fr: 'Kermis Party Laser (Formule Dînatoire)', nl: 'Kermis Party Laser (Dinerformule)', en: 'Kermis Party Laser (Dinner Package)' },
      tagline: { fr: '3h30 d\'événement corporate convivial dès 20 pers. (options pizza ou nems +7 €)', nl: '3u30 corporate event vanaf 20 pers. (optie pizza of loempia\'s +7 €)', en: '3h30 corporate dinner event from 20 guests (pizza/spring rolls +€7)' },
      price: 66,
      minPlayers: 20,
      durationMinutes: 210,
      durationLabel: { fr: '3h30', nl: '3u30', en: '3h30' },
      vatSplit: { games6: 22.00, food12: 28.00, drinks21: 16.00 },
      features: {
        fr: ['Tournoi Laser Game & Arcades (3h30)', 'Buffet Kermis belge (option Pizza ou Nems +7 €/pers.)', 'Forfait boissons inclus + Café & Dessert', 'Bon cadeau de 12 € offert à chaque participant'],
        nl: ['Lasergame & Arcade toernooi (3u30)', 'Belgisch Kermisbuffet (optie Pizza of Nems +7 €/pers.)', 'Drankenforfait + Koffie & Dessert', 'Cadeaubon van 12 € voor elke deelnemer'],
        en: ['Laser Game & Arcade tournament (3h30)', 'Belgian Kermis Buffet (Pizza/Spring rolls option +€7)', 'Beverage package + Coffee & Dessert', '€12 gift voucher for every participant']
      },
      image: '/images/addon-drinks.avif',
      isPopular: false
    },
    {
      id: 'tb_pizza',
      universe: 'teambuilding',
      agendaCategory: 'teambuilding',
      groupType: 'dinner',
      isBuffet: true,
      title: { fr: 'Pizza Party Laser (Formule Dînatoire)', nl: 'Pizza Party Laser (Dinerformule)', en: 'Pizza Party Laser (Dinner Package)' },
      tagline: { fr: '3h30 de cohésion d\'équipe : tournoi laser, buffet pizzas, boissons & dessert (dès 10 pers.)', nl: '3u30 teambuilding: lasergame, pizzabuffet, dranken & dessert (vanaf 10 pers.)', en: '3h30 team building: laser tournament, pizza buffet & drinks (min. 10)' },
      price: 70,
      minPlayers: 10,
      durationMinutes: 210,
      durationLabel: { fr: '3h30', nl: '3u30', en: '3h30' },
      vatSplit: { games6: 22.00, food12: 32.00, drinks21: 16.00 },
      features: {
        fr: ['Tournoi Laser Game en 2 arènes (3h30)', 'Buffet Pizzas artisanales, salades & dessert', 'Boissons comprises (option Bière & Vin à volonté disponible)', 'Bon cadeau de 12 € offert à chaque participant'],
        nl: ['Lasergame toernooi in 2 arena\'s (3u30)', 'Ambachtelijk pizzabuffet, salades & dessert', 'Dranken inbegrepen (optie Bier & Wijn à volonté)', 'Cadeaubon van 12 € voor elke deelnemer'],
        en: ['2-Arena Laser Game tournament (3h30)', 'Artisan Pizza buffet, salads & dessert', 'Drinks included (unlimited Beer & Wine option available)', '€12 gift voucher for every participant']
      },
      image: '/images/addon-drinks.avif',
      isPopular: true,
      badge: { fr: 'Coup de cœur', nl: 'Aanrader', en: 'Corporate Pick' }
    },
    {
      id: 'tb_grill',
      universe: 'teambuilding',
      agendaCategory: 'teambuilding',
      groupType: 'dinner',
      isBuffet: true,
      title: { fr: 'Grill & Chill Laser (Formule Dînatoire)', nl: 'Grill & Chill Laser (Dinerformule)', en: 'Grill & Chill Laser (Dinner Package)' },
      tagline: { fr: '3h30 de réception grillades premium, tournoi laser & lounge (dès 30 pers.)', nl: '3u30 premium grillreceptie, lasergame & lounge (vanaf 30 pers.)', en: '3h30 premium grill reception, laser tournament & lounge (min. 30)' },
      price: 95,
      minPlayers: 30,
      durationMinutes: 210,
      durationLabel: { fr: '3h30', nl: '3u30', en: '3h30' },
      vatSplit: { games6: 25.00, food12: 46.00, drinks21: 24.00 },
      features: {
        fr: ['Privatisation & Tournoi Laser + Mini-Golf (3h30)', 'Buffet Grill & Chill (viandes grillées, options végétarien/halal)', 'Forfait boissons & apéritif de bienvenue', 'Bon cadeau de 12 € offert à chaque participant'],
        nl: ['Privatisering & Lasergame + Mini-Golf (3u30)', 'Grill & Chill Buffet (gegrild vlees, veggie/halal opties)', 'Drankenforfait & welkomstaperitief', 'Cadeaubon van 12 € voor elke deelnemer'],
        en: ['Private event & Laser + Mini-Golf tournament (3h30)', 'Grill & Chill Buffet (grilled meats, vegetarian/halal options)', 'Welcome aperitif & drinks package', '€12 gift voucher for every participant']
      },
      image: '/images/package-vip.jpg',
      isPopular: false
    },
    {
      id: 'tb_vip',
      universe: 'teambuilding',
      agendaCategory: 'teambuilding',
      groupType: 'dinner',
      isBuffet: true,
      title: { fr: 'VIP Experience Laser (Formule Dînatoire)', nl: 'VIP Experience Laser (Dinerformule)', en: 'VIP Experience Laser (Dinner Package)' },
      tagline: { fr: 'Prestation prestige 3h30 tout compris pour entreprises (dès 30 pers.)', nl: '3u30 all-inclusive prestige pakket voor bedrijven (vanaf 30 pers.)', en: '3h30 all-inclusive prestige corporate package (min. 30 guests)' },
      price: 115,
      minPlayers: 30,
      durationMinutes: 210,
      durationLabel: { fr: '3h30', nl: '3u30', en: '3h30' },
      vatSplit: { games6: 30.00, food12: 55.00, drinks21: 30.00 },
      features: {
        fr: ['Expérience VIP multi-activités illimitée (3h30)', 'Menu gastronomique & réceptions sur mesure', 'Open bar softs, bières & sélection de vins', 'Bon cadeau de 12 € offert à chaque participant'],
        nl: ['Onbeperkte VIP multi-activiteiten (3u30)', 'Gastronomisch buffet & receptie op maat', 'Open bar frisdranken, bieren & wijnen', 'Cadeaubon van 12 € voor elke deelnemer'],
        en: ['Unlimited VIP multi-activity access (3h30)', 'Gourmet catering & reception', 'Open bar soft drinks, beers & wines', '€12 gift voucher for every participant']
      },
      image: '/images/package-vip.jpg',
      isPopular: false
    },
    {
      id: 'tb_buffet',
      universe: 'teambuilding',
      agendaCategory: 'teambuilding',
      groupType: 'dinner',
      isBuffet: true,
      quoteOnly: true,
      title: { fr: 'Buffet Autour du Monde (150 à 300 pers.)', nl: 'Wereldbuffet (150 tot 300 pers.)', en: 'World Buffet (150 to 300 guests)' },
      tagline: { fr: 'Grands événements d\'entreprise de 150 à 300 collaborateurs — Sur devis uniquement', nl: 'Grote bedrijfsevenementen van 150 tot 300 medewerkers — Enkel op offerte', en: 'Large corporate events from 150 to 300 guests — Quote only' },
      price: 76,
      minPlayers: 150,
      maxPlayers: 300,
      durationMinutes: 240,
      durationLabel: { fr: '4 heures', nl: '4 uur', en: '4 hours' },
      vatSplit: { games6: 20.00, food12: 38.00, drinks21: 18.00 },
      features: {
        fr: ['Privatisation complète du complexe (150 à 300 pers.)', 'Buffet gastronomique Autour du Monde', 'Devis instantané & option bloquée 7 jours dans l\'agenda', 'Facturation Peppol & numéro de PO pris en charge'],
        nl: ['Volledige privatisering van het centrum (150 tot 300 pers.)', 'Gastronomisch Wereldbuffet', 'Directe offerte & 7 dagen optie in de agenda', 'Peppol e-facturatie & PO-nummer ondersteund'],
        en: ['Full venue privatization (150 to 300 guests)', 'World Buffet gourmet catering', 'Instant quote & 7-day agenda option hold', 'Peppol e-invoicing & PO workflow supported']
      },
      image: '/images/package-vip.jpg',
      isPopular: false
    }
  ],
  school: [
    {
      id: 'school_basic',
      universe: 'school',
      agendaCategory: 'large_group',
      title: { fr: 'Basic Laser Scolaire', nl: 'Basic Laser Schooluitstap', en: 'Basic School Laser' },
      tagline: { fr: 'Sortie scolaire encadrée de 30 à 300 élèves · Accompagnateurs gratuits', nl: 'Begeleide schooluitstap van 30 tot 300 leerlingen · Begeleiders gratis', en: 'Supervised school outing for 30 to 300 students · Teachers free' },
      price: 17,
      minPlayers: 30,
      maxPlayers: 300,
      durationMinutes: 120,
      durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
      vatSplit: { games6: 14.00, food12: 0.00, drinks21: 3.00 },
      features: {
        fr: ['Sessions Laser Game adaptées par classe d\'âge (30 à 300 élèves)', 'Encadrement dédié & sécurité garantie', 'Accompagnateurs 100 % gratuits (encodés séparément)', 'Facture officielle (Peppol / PDF) avec numéro de PO'],
        nl: ['Lasergame sessies per leeftijdsgroep (30 tot 300 leerlingen)', 'Professionele begeleiding & veiligheid', 'Leerkrachten / begeleiders 100% gratis', 'Officiële factuur (Peppol / PDF) met bestelbon (PO)'],
        en: ['Age-matched Laser Game sessions (30 to 300 students)', 'Dedicated supervision & safety briefing', 'Teachers & chaperones 100% free (encoded separately)', 'Official invoice (Peppol / PDF) with PO number']
      },
      image: '/images/package-standard.jpg',
      isPopular: false
    },
    {
      id: 'school_fritday',
      universe: 'school',
      agendaCategory: 'large_group',
      title: { fr: 'Laser Frit\'Day Scolaire', nl: 'Laser Frit\'Day Schooluitstap', en: 'School Laser Frit\'Day' },
      tagline: { fr: 'Activité Laser + Repas Frites & Boisson (30 à 150 élèves) · Accompagnateurs gratuits', nl: 'Lasergame + Frietjes & Drankje (30 tot 150 leerlingen) · Begeleiders gratis', en: 'Laser Game + Fries & Drink (30 to 150 students) · Teachers free' },
      price: 25,
      minPlayers: 30,
      maxPlayers: 150,
      durationMinutes: 180,
      durationLabel: { fr: '3 heures', nl: '3 uur', en: '3 hours' },
      vatSplit: { games6: 14.00, food12: 8.00, drinks21: 3.00 },
      features: {
        fr: ['Sessions Laser Game & Mini-Golf (30 à 150 élèves)', 'Repas Frites chaudes + Boisson fraîche inclus', 'Accompagnateurs 100 % gratuits', 'Facturation établissement scolaire via Peppol / PDF'],
        nl: ['Lasergame & Mini-Golf (30 tot 150 leerlingen)', 'Warme frietjes + frisdrank inbegrepen', 'Begeleiders 100% gratis', 'Schoolfactuur via Peppol / PDF'],
        en: ['Laser Game & Mini-Golf (30 to 150 students)', 'Hot fries + soft drink included', 'Teachers & chaperones 100% free', 'School invoice via Peppol / PDF']
      },
      image: '/images/package-fun.jpg',
      isPopular: true,
      badge: { fr: 'Le plus choisi', nl: 'Meest gekozen', en: 'Most Popular' }
    },
    {
      id: 'school_campus',
      universe: 'school',
      agendaCategory: 'large_group',
      title: { fr: 'Campus Party (Écoles & Hautes Écoles)', nl: 'Campus Party (Scholen & Studenten)', en: 'Campus Party (Schools & Colleges)' },
      tagline: { fr: 'Journée complète multi-activités & repas (30 à 300 élèves) · Accompagnateurs gratuits', nl: 'Volledige multi-activiteitendag & maaltijd (30 tot 300 leerlingen)', en: 'Full multi-activity day & meal (30 to 300 students)' },
      price: 35,
      minPlayers: 30,
      maxPlayers: 300,
      durationMinutes: 210,
      durationLabel: { fr: '3h30', nl: '3u30', en: '3h30' },
      vatSplit: { games6: 18.00, food12: 12.00, drinks21: 5.00 },
      features: {
        fr: ['Accès Laser Game, Mini-Golf & Arcades (30 à 300 élèves)', 'Repas complet & boissons incluses', 'Accompagnateurs 100 % gratuits', 'Facture école avec numéro de PO'],
        nl: ['Toegang Lasergame, Mini-Golf & Arcades (30 tot 300 leerlingen)', 'Volledige maaltijd & drankjes inbegrepen', 'Begeleiders 100% gratis', 'Schoolfactuur met PO-nummer'],
        en: ['Laser Game, Mini-Golf & Arcades (30 to 300 students)', 'Full meal & drinks included', 'Chaperones 100% free', 'School invoice with PO number']
      },
      image: '/images/package-vip.jpg',
      isPopular: false
    }
  ]
};

// Generate all 31 half-hour slots from 07:00 to 22:00
export const ALL_HALF_HOUR_SLOTS = [];
for (let h = 7; h <= 22; h++) {
  ALL_HALF_HOUR_SLOTS.push(`${String(h).padStart(2, '0')}:00`);
  if (h < 22) {
    ALL_HALF_HOUR_SLOTS.push(`${String(h).padStart(2, '0')}:30`);
  }
}

export function computeVatBreakdown(unitSplit, qty, extraLines = []) {
  const gamesTvac = (unitSplit?.games6 || 0) * qty;
  const foodTvac = (unitSplit?.food12 || 0) * qty;
  const drinksTvac = (unitSplit?.drinks21 || 0) * qty;

  let extra6 = 0;
  let extra12 = 0;
  let extra21 = 0;
  (extraLines || []).forEach(l => {
    const rate = Number(l.vatRate || 21);
    const lineTvac = Number(l.total || 0);
    if (rate === 6) extra6 += lineTvac;
    else if (rate === 12) extra12 += lineTvac;
    else extra21 += lineTvac;
  });

  const total6Tvac = gamesTvac + extra6;
  const total12Tvac = foodTvac + extra12;
  const total21Tvac = drinksTvac + extra21;

  const ht6 = total6Tvac / 1.06;
  const vat6 = total6Tvac - ht6;

  const ht12 = total12Tvac / 1.12;
  const vat12 = total12Tvac - ht12;

  const ht21 = total21Tvac / 1.21;
  const vat21 = total21Tvac - ht21;

  const totalHt = ht6 + ht12 + ht21;
  const totalVat = vat6 + vat12 + vat21;
  const totalTvac = total6Tvac + total12Tvac + total21Tvac;

  return {
    rate6: { tvac: Number(total6Tvac.toFixed(2)), ht: Number(ht6.toFixed(2)), vat: Number(vat6.toFixed(2)) },
    rate12: { tvac: Number(total12Tvac.toFixed(2)), ht: Number(ht12.toFixed(2)), vat: Number(vat12.toFixed(2)) },
    rate21: { tvac: Number(total21Tvac.toFixed(2)), ht: Number(ht21.toFixed(2)), vat: Number(vat21.toFixed(2)) },
    totalHt: Number(totalHt.toFixed(2)),
    totalVat: Number(totalVat.toFixed(2)),
    totalTvac: Number(totalTvac.toFixed(2))
  };
}

export function generateStructuredCommunication(orderNum = 42) {
  // Belgian +++xxx/xxxx/xxxxx+++ modulo 97 format
  const currentYear = new Date().getFullYear();
  const baseStr = String(currentYear * 1000000 + Number(orderNum || 42)).padStart(10, '0').slice(0, 10);
  const baseNum = parseInt(baseStr, 10);
  let mod = baseNum % 97;
  if (mod === 0) mod = 97;
  const check = String(mod).padStart(2, '0');
  const full = baseStr + check;
  return `+++${full.slice(0, 3)}/${full.slice(3, 7)}/${full.slice(7, 12)}+++`;
}


// Initial seed reservations if local storage is empty (only in Demo Mode)
function getInitialBookings() {
  if (!IS_DEMO_MODE) return [];
  const now = new Date();
  const todayStr = toLocalDateStr(now);

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = toLocalDateStr(tomorrow);

  // Upcoming Saturday
  const sat = new Date(now);
  sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7 || 7));
  const satStr = toLocalDateStr(sat);

  const initialBookings = [
    {
      id: "LM-8421",
      orderNumber: 42,
      orderCode: "CMD-042",
      lang: "fr",
      customerName: "Jean-François Moreau",
      email: "jf.moreau@skynet.be",
      phone: "+32 472 88 19 20",
      packageId: "fun",
      category: "birthday",
      packageName: "Formule Fun",
      date: todayStr,
      timeSlot: "14:00 - 16:00",
      startTime: "14:00",
      endTime: "16:00",
      players: 10,
      childName: "Lucas",
      childAge: 10,
      childBirthDate: "2016-10-15",
      arena: "jungle",
      tableNumber: 3,
      addons: [
        { id: "cake", name: "Gâteau chocolat", qty: 10, unitPrice: 6, total: 60 },
        { id: "arcade", name: "Jetons arcade extra", qty: 10, unitPrice: 2, total: 20 }
      ],
      unitPrice: 26,
      subtotal: 260,
      addonsTotal: 80,
      totalAmount: 340,
      depositPaid: 20,
      balanceDue: 320,
      lockedPlayersAtJ7: 10,
      retainedPlayersLastWeek: 10,
      playingParents: 0,
      paymentMethod: "bancontact",
      status: "confirmed",
      specialNotes: "1 enfant allergique aux arachides. Lucas est fan de Star Wars.",
      teams: {
        red: ["Lucas (Cap)", "Maxime", "Arthur", "Noah", "Emma"],
        blue: ["Thomas (Cap)", "Hugo", "Jules", "Sacha", "Léa"]
      },
      createdAt: new Date(Date.now() - 3600000 * 24).toISOString()
    },
    {
      id: "LM-8422",
      orderNumber: 43,
      orderCode: "CMD-043",
      lang: "nl",
      customerName: "Anke Van den Bossche",
      email: "anke.vdbossche@telenet.be",
      phone: "+32 495 12 34 56",
      packageId: "vip",
      category: "birthday",
      packageName: "Formule VIP",
      date: todayStr,
      timeSlot: "16:00 - 18:00",
      startTime: "16:00",
      endTime: "18:00",
      players: 14,
      childName: "Mats",
      childAge: 12,
      childBirthDate: "2014-06-20",
      arena: "prison",
      tableNumber: 1,
      addons: [
        { id: "extra_game", name: "Ronde laser extra", qty: 14, unitPrice: 7, total: 98 }
      ],
      unitPrice: 28,
      subtotal: 392,
      addonsTotal: 98,
      totalAmount: 490,
      depositPaid: 20,
      balanceDue: 470,
      lockedPlayersAtJ7: 14,
      retainedPlayersLastWeek: 14,
      playingParents: 0,
      paymentMethod: "bancontact",
      status: "in_progress",
      specialNotes: "VIP champagne zonder alcohol goed gekoeld voor de kinderen.",
      teams: {
        red: ["Mats (Cap)", "Lars", "Finn", "Sem", "Daan", "Bram", "Milan"],
        blue: ["Stan (Cap)", "Wout", "Tuur", "Liam", "Noah", "Jonas", "Kobe"]
      },
      createdAt: new Date(Date.now() - 3600000 * 12).toISOString()
    },
    {
      id: "LM-8423",
      orderNumber: 44,
      orderCode: "CMD-044",
      lang: "fr",
      customerName: "David Sterling",
      email: "david.sterling@eu-consulting.com",
      phone: "+32 468 90 44 11",
      packageId: "tb_pizza",
      universe: "teambuilding",
      category: "teambuilding",
      agendaCategory: "teambuilding",
      packageName: "Pizza Party Laser (Formule Dînatoire)",
      date: todayStr,
      timeSlot: "18:00 - 21:30",
      startTime: "18:00",
      endTime: "21:30",
      players: 20,
      childName: "",
      childAge: null,
      childBirthDate: "",
      arena: "combined",
      tableNumber: 5,
      addons: [
        { id: "photobooth", name: "Option Photobooth", qty: 1, unitPrice: 200, total: 200 }
      ],
      unitPrice: 70,
      subtotal: 1400,
      addonsTotal: 200,
      quoteNumber: "LM-2026-044",
      optionExpiresAt: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
      dietaryRegimes: { vegetarianCount: 3, halalPercent: 25, allergies: "1 sans gluten" },
      budgetLimitedNoExtras: true,
      structuredComm: "+++202/6000/04407+++",
      barTabOrders: [
        {
          orderId: "TAB-044-1",
          timestamp: new Date(Date.now() - 3600000 * 1.5).toISOString(),
          items: [
            { id: "pitcher_soft", name: "Pichet Géant Soft au choix", qty: 2, unitPrice: 9.5, total: 19, category: "drinks_soft" },
            { id: "leffe_blonde", name: "Leffe Blonde d’Abbaye", qty: 4, unitPrice: 4.5, total: 18, category: "drinks_alcohol" },
            { id: "nachos", name: "Nachos Fromage Fondu & Guacamole", qty: 2, unitPrice: 6.5, total: 13, category: "food_snacks" }
          ],
          subtotal: 50,
          status: "served",
          paymentStatus: "unpaid",
          paymentMethod: "tab_pending"
        }
      ],
      barTabTotal: 50,
      totalAmount: 1650,
      depositPaid: 0,
      balanceDue: 1650,
      isCorporate: true,
      companyName: "EU Consulting & Tech Partners SPRL",
      vatNumber: "BE 0477.123.456",
      enterpriseNumber: "0477.123.456",
      billingAddress: {
        street: "Avenue Louise 149",
        postalCode: "1050",
        city: "Bruxelles",
        country: "BE",
        formatted: "Avenue Louise 149, 1050 Bruxelles (Belgique)"
      },
      contactRole: "Lead Tech & Event Organizer",
      poNumber: "PO-2026-EU448",
      vatValidation: {
        valid: true,
        name: "EU Consulting & Tech Partners SPRL",
        address: "Avenue Louise 149, 1050 Bruxelles",
        checkedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
        provider: "VIES (Commission Européenne) & BCE / KBO"
      },
      paymentMethod: "invoice",
      status: "option",
      specialNotes: "Option Devis B2B (valable 7 jours). Régimes : 3 végétariens, 25% halal. Budget limité : aucun supplément au bar.",
      createdAt: new Date(Date.now() - 3600000 * 2).toISOString()
    },
    {
      id: "LM-8420",
      orderNumber: 39,
      orderCode: "CMD-039",
      quoteNumber: "LM-2026-039",
      lang: "fr",
      customerName: "Claire Van Damme (KBC Team)",
      companyName: "KBC Bank NV",
      vatNumber: "BE 0403.262.553",
      isCorporate: true,
      email: "claire.vandamme@kbc.be",
      phone: "+32 475 91 02 33",
      packageId: "tb_afterwork",
      universe: "teambuilding",
      category: "teambuilding",
      agendaCategory: "teambuilding",
      packageName: "Afterwork Party Laser",
      date: todayStr,
      timeSlot: "14:00 - 16:00",
      startTime: "14:00",
      endTime: "16:00",
      players: 18,
      unitPrice: 46,
      subtotal: 828,
      addonsTotal: 0,
      totalAmount: 828,
      depositPaid: 0,
      balanceDue: 828,
      arena: "prison",
      tableNumber: 2,
      paymentMethod: "invoice",
      status: "option_expired",
      optionExpiredAt: new Date(Date.now() - 3600000 * 5).toISOString(),
      specialNotes: "Devis expiré après 7 jours sans confirmation — place libérée, réactivable en 1 clic.",
      createdAt: new Date(Date.now() - 3600000 * 170).toISOString()
    },
    {
      id: "LM-8424",
      orderNumber: 45,
      orderCode: "CMD-045",
      lang: "fr",
      customerName: "Sophie Delaunois",
      email: "sophie.delaunois@gmail.com",
      phone: "+32 477 33 22 11",
      packageId: "sweet",
      category: "birthday",
      packageName: "Formule Sweet",
      date: tomorrowStr,
      timeSlot: "14:00 - 16:00",
      startTime: "14:00",
      endTime: "16:00",
      players: 9,
      childName: "Chloé",
      childAge: 9,
      childBirthDate: "2017-11-04",
      arena: "jungle",
      tableNumber: 4,
      addons: [
        { id: "cake", name: "Gâteau chocolat", qty: 9, unitPrice: 6, total: 54 }
      ],
      unitPrice: 24,
      subtotal: 216,
      addonsTotal: 54,
      totalAmount: 270,
      depositPaid: 81,
      balanceDue: 189,
      paymentMethod: "stripe",
      status: "confirmed",
      specialNotes: "Chloé aimerait l'animation bougies avec la musique Reine des Neiges si possible.",
      createdAt: new Date(Date.now() - 3600000 * 4).toISOString()
    },
    {
      id: "LM-8425",
      orderNumber: 46,
      orderCode: "CMD-046",
      lang: "nl",
      customerName: "Karel De Smet",
      email: "karel.desmet@bpost.be",
      phone: "+32 491 55 66 77",
      packageId: "vip",
      category: "birthday",
      packageName: "Formule VIP",
      date: satStr,
      timeSlot: "11:00 - 14:00",
      startTime: "11:00",
      endTime: "14:00",
      players: 16,
      childName: "Ruben",
      childAge: 11,
      childBirthDate: "2015-08-12",
      arena: "prison",
      tableNumber: 2,
      addons: [
        { id: "military", name: "Parcours commando", qty: 16, unitPrice: 2, total: 32 }
      ],
      unitPrice: 28,
      subtotal: 448,
      addonsTotal: 32,
      totalAmount: 480,
      depositPaid: 144,
      balanceDue: 336,
      paymentMethod: "stripe",
      status: "confirmed",
      specialNotes: "16 enthousiaste kinderen. Grote parkeerplaats nodig voor minibus.",
      createdAt: new Date(Date.now() - 3600000 * 8).toISOString()
    }
  ];

  // Generate 45 additional realistic bookings to reach exactly 50 total
  const firstNames = ["Maxime", "Charlotte", "Thomas", "Sarah", "Lucas", "Emma", "Nicolas", "Camille", "Arthur", "Juliette", "Daan", "Lotte", "Milan", "Noor", "Lars", "Fien", "Oliver", "Emily", "James", "Chloe", "Julien", "Elena"];
  const lastNames = ["Vandamme", "Claes", "Peeters", "Maes", "Wouters", "Dubois", "Lambert", "Dupont", "Martin", "Renard", "Vermeulen", "Janssens", "Mertens", "Willems", "Goossens", "Smith", "Johnson", "Brown", "Taylor", "Wilson"];
  const packageConfigs = [
    { id: 'fun', name: 'Formule Fun', price: 26, category: 'birthday', addons: [{ id: 'cake', name: 'Gâteau chocolat', qty: 10, unitPrice: 6, total: 60 }] },
    { id: 'vip', name: 'Formule VIP', price: 28, category: 'birthday', addons: [{ id: 'arcade', name: 'Jetons arcade extra', qty: 12, unitPrice: 2, total: 24 }] },
    { id: 'sweet', name: 'Formule Sweet', price: 24, category: 'birthday', addons: [{ id: 'pitcher', name: 'Pichet soft 1.5L', qty: 3, unitPrice: 9, total: 27 }] },
    { id: 'standard2', name: '2 Parties Choc', price: 22, category: 'standard', addons: [{ id: 'minigolf', name: 'Minigolf fluo 18 trous', qty: 8, unitPrice: 8, total: 64 }] }
  ];

  const timeSlots = [
    { slot: "11:00 - 13:00", start: "11:00", end: "13:00" },
    { slot: "13:30 - 15:30", start: "13:30", end: "15:30" },
    { slot: "14:00 - 16:00", start: "14:00", end: "16:00" },
    { slot: "16:00 - 18:00", start: "16:00", end: "18:00" },
    { slot: "16:30 - 18:30", start: "16:30", end: "18:30" },
    { slot: "18:30 - 20:30", start: "18:30", end: "20:30" },
    { slot: "19:00 - 21:00", start: "19:00", end: "21:00" }
  ];

  for (let i = 6; i <= 50; i++) {
    const fn = firstNames[(i * 3) % firstNames.length];
    const ln = lastNames[(i * 5) % lastNames.length];
    const customerName = `${fn} ${ln}`;
    const lang = i % 5 === 0 ? 'en' : (i % 2 === 0 ? 'nl' : 'fr');
    const domain = lang === 'nl' ? 'telenet.be' : (lang === 'en' ? 'gmail.com' : 'skynet.be');
    const email = `${fn.toLowerCase()}.${ln.toLowerCase()}@${domain}`;
    const phone = `+32 4${(70 + (i % 29)).toString().padStart(2, '0')} ${((i * 13) % 90 + 10)} ${((i * 29) % 90 + 10)} ${((i * 47) % 90 + 10)}`;

    // Status: 25 Confirmed (1..25), 8 In Progress (26..33), 17 Pending (34..50)
    let status = 'confirmed';
    if (i > 33) {
      status = 'pending';
    } else if (i > 25) {
      status = 'in_progress';
    }

    // Dates: 5 today (1..5), 18 weekend (6..23), remaining across month
    let date = todayStr;
    if (i > 5 && i <= 23) {
      date = satStr;
    } else if (i > 23) {
      const offsetDays = ((i % 14) - 5);
      const d = new Date(now);
      d.setDate(d.getDate() + offsetDays);
      date = toLocalDateStr(d);
    }

    const tSlot = timeSlots[i % timeSlots.length];
    const pkg = packageConfigs[i % packageConfigs.length];
    const players = 8 + (i % 9); // 8 to 16 players
    const subtotal = players * pkg.price;
    const addonsTotal = pkg.addons.reduce((sum, a) => sum + (a.total || 0), 0);
    const totalAmount = subtotal + addonsTotal;
    const isConfirmed = status === 'confirmed';
    const depositPaid = isConfirmed ? Math.round(totalAmount * 0.3) : (status === 'in_progress' ? Math.round(totalAmount * 0.3) : 0);
    const balanceDue = totalAmount - depositPaid;
    const arena = i % 3 === 0 ? 'jungle' : (i % 3 === 1 ? 'prison' : 'combined');
    const tableNumber = 1 + (i % 5);
    const orderNumber = 40 + i;
    const orderCode = `CMD-${String(orderNumber).padStart(3, '0')}`;

    initialBookings.push({
      id: `LM-${8420 + i}`,
      orderNumber,
      orderCode,
      lang,
      customerName,
      email,
      phone,
      packageId: pkg.id,
      category: pkg.category,
      packageName: pkg.name,
      date,
      timeSlot: tSlot.slot,
      startTime: tSlot.start,
      endTime: tSlot.end,
      players,
      childName: fn,
      childAge: 7 + (i % 8),
      childBirthDate: `${new Date().getFullYear() - (7 + (i % 8))}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + ((i * 3) % 27)).padStart(2, '0')}`,
      arena,
      tableNumber,
      addons: [...pkg.addons],
      unitPrice: pkg.price,
      subtotal,
      addonsTotal,
      totalAmount,
      depositPaid,
      balanceDue,
      paymentMethod: status === 'pending' ? 'onsite' : 'stripe',
      status,
      clientConfirmedAt: isConfirmed ? new Date(Date.now() - 3600000 * (i * 2)).toISOString() : null,
      specialNotes: i % 4 === 0 ? "Anniversaire surprise pour l'enfant. Prévoir bougies fluo." : "",
      teams: {
        red: [`${fn} (Cap)`, "Alex", "Sam", "Leo"],
        blue: ["Max (Cap)", "Zoe", "Tom", "Mia"]
      },
      createdAt: new Date(Date.now() - 3600000 * (i * 5)).toISOString()
    });
  }

  return initialBookings;
}

function formatBillingAddressStr(addr) {
  if (!addr) return '';
  if (typeof addr === 'string') return addr === '[object Object]' ? 'Avenue Louise 149, 1050 Bruxelles (Belgique)' : addr;
  if (typeof addr === 'object') {
    return addr.formatted || [addr.street, [addr.postalCode, addr.city].filter(Boolean).join(' '), addr.country].filter(Boolean).join(', ') || '';
  }
  return String(addr);
}

class Store {
  constructor() {
    this.bookings = [];
    this.customClients = [];
    this.listeners = [];
    this._cloudBookingQueues = new Map();
    this._remoteAvailabilityByDate = new Map();
    this._remoteAgendaConfig = null;
    this.cloudSyncStatus = isSupabaseConfigured ? 'connecting' : 'local_only';
    this.supabaseChannel = null;
    this.init();
    if (isSupabaseConfigured) {
      this.initSupabaseSync();
    }
  }

  _enqueueBookingCloudOp(bookingId, opFn) {
    if (!isSupabaseConfigured || !supabase || !bookingId) return;
    const prev = this._cloudBookingQueues.get(bookingId) || Promise.resolve();
    const next = prev
      .catch(() => { })
      .then(() => Promise.resolve(opFn()))
      .catch(e => console.warn('[Supabase Booking Op Error]:', e));
    this._cloudBookingQueues.set(bookingId, next);
  }

  isCloudConnected() {
    return isSupabaseConfigured && Boolean(supabase);
  }

  async initSupabaseSync() {
    if (!isSupabaseConfigured || !supabase) return;

    try {
      const session = await getAdminSession();
      if (!IS_DEMO_MODE && !session) {
        // Production RLS blocks anon SELECT/UPDATE; public pages use /.netlify/functions/public-booking
        this.cloudSyncStatus = 'public_gateway';
        return;
      }

      const { data: cloudBookings, error: bError } = await supabase
        .from(TABLE_BOOKINGS)
        .select('*')
        .order('date', { ascending: false });

      if (bError) {
        console.warn('[Supabase] Erreur chargement réservations:', bError);
        this.cloudSyncStatus = 'error';
      } else if (Array.isArray(cloudBookings)) {
        if (cloudBookings.length > 0) {
          this.bookings = cloudBookings.map(supabaseRowToBooking);
          this._normalizeBookings(this.bookings);
          this.ensureTodayDemoBookings();
          this.persist(false);
          this.notify(false);
        } else if (this.bookings.length > 0) {
          // Baza cloud este proaspăt creată -> sincronizăm automat rezervările existente
          console.log('[Supabase] Initialisation de la base distante avec les données de démarrage...');
          await this.syncAllToSupabase();
        }
      }

      const { data: cloudClients, error: cError } = await supabase
        .from(TABLE_CLIENTS)
        .select('*');

      if (!cError && Array.isArray(cloudClients) && cloudClients.length > 0) {
        this.customClients = cloudClients.map(supabaseRowToClient);
        this.persistCustomClients(false);
        this.notify(false);
      }

      if (this.supabaseChannel) {
        supabase.removeChannel(this.supabaseChannel);
      }

      this.supabaseChannel = supabase
        .channel('laser_magic_realtime_sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: TABLE_BOOKINGS }, (payload) => {
          this.handleCloudBookingChange(payload);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: TABLE_CLIENTS }, (payload) => {
          this.handleCloudClientChange(payload);
        })
        .subscribe((status) => {
          this.cloudSyncStatus = status === 'SUBSCRIBED' ? 'connected' : status;
          this.notify(false);
        });

    } catch (err) {
      console.warn('[Supabase Sync Init Exception]:', err);
      this.cloudSyncStatus = 'error';
    }
  }

  handleCloudBookingChange(payload) {
    if (!payload) return;
    const { eventType, new: newRow, old: oldRow } = payload;

    if (eventType === 'INSERT' || eventType === 'UPDATE') {
      const incoming = supabaseRowToBooking(newRow);
      if (!incoming || !incoming.id) return;

      const idx = this.bookings.findIndex(b => b.id === incoming.id);
      if (idx >= 0) {
        this.bookings[idx] = incoming;
      } else {
        this.bookings.unshift(incoming);
      }
      this.persist(false);
      this.notify(false);
    } else if (eventType === 'DELETE' && oldRow && oldRow.id) {
      this.bookings = this.bookings.filter(b => b.id !== oldRow.id);
      this.persist(false);
      this.notify(false);
    }
  }

  handleCloudClientChange(payload) {
    if (!payload) return;
    const { eventType, new: newRow, old: oldRow } = payload;

    if (eventType === 'INSERT' || eventType === 'UPDATE') {
      const incoming = supabaseRowToClient(newRow);
      if (!incoming || !incoming.id) return;

      const idx = this.customClients.findIndex(c => c.id === incoming.id);
      if (idx >= 0) {
        this.customClients[idx] = incoming;
      } else {
        this.customClients.push(incoming);
      }
      this.persistCustomClients(false);
      this.notify(false);
    } else if (eventType === 'DELETE' && oldRow && oldRow.id) {
      this.customClients = this.customClients.filter(c => c.id !== oldRow.id);
      this.persistCustomClients(false);
      this.notify(false);
    }
  }

  async syncAllToSupabase() {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, reason: 'not_configured' };
    }
    try {
      if (this.bookings && this.bookings.length > 0) {
        const bookingRows = this.bookings.map(bookingToSupabaseRow);
        const { error: bErr } = await supabase.from(TABLE_BOOKINGS).upsert(bookingRows);
        if (bErr) throw bErr;
      }

      if (this.customClients && this.customClients.length > 0) {
        const clientRows = this.customClients.map(clientToSupabaseRow);
        const { error: cErr } = await supabase.from(TABLE_CLIENTS).upsert(clientRows);
        if (cErr) throw cErr;
      }

      return {
        success: true,
        bookingsCount: this.bookings.length,
        clientsCount: this.customClients.length
      };
    } catch (err) {
      console.error('[Supabase Sync All Error]:', err);
      return { success: false, error: err.message };
    }
  }

  _normalizeBookings(list) {
    if (!Array.isArray(list)) return false;
    let backfilled = false;
    list.forEach((b, idx) => {
      if (!b || typeof b !== 'object') return;
      if (!b.accessToken) {
        b.accessToken = generateAccessToken();
        backfilled = true;
      }
      if (!b.orderNumber) {
        b.orderNumber = 41 + idx;
        b.orderCode = `CMD-${String(b.orderNumber).padStart(3, '0')}`;
        backfilled = true;
      }
      if (!b.lang) {
        if (b.id === 'LM-8422' || b.id === 'LM-8425') b.lang = 'nl';
        else if (b.id === 'LM-8423') b.lang = 'en';
        else b.lang = 'fr';
        backfilled = true;
      }
      if (b.billingAddress && typeof b.billingAddress === 'object') {
        b.billingAddress = formatBillingAddressStr(b.billingAddress);
        backfilled = true;
      }
      if (b.billingAddress === '[object Object]') {
        b.billingAddress = 'Avenue Louise 149, 1050 Bruxelles (Belgique)';
        backfilled = true;
      }
      if (!b.childBirthDate && (b.childAge || b.childName)) {
        const age = b.childAge || 10;
        const bYear = new Date().getFullYear() - age;
        const bMonth = String(1 + ((idx * 2) % 12)).padStart(2, '0');
        const bDay = String(1 + ((idx * 3) % 27)).padStart(2, '0');
        b.childBirthDate = `${bYear}-${bMonth}-${bDay}`;
        backfilled = true;
      }
    });
    return backfilled;
  }

  init() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        const validStored = IS_DEMO_MODE
          ? (Array.isArray(parsed) && parsed.length >= 25)
          : Array.isArray(parsed);
        if (validStored) {
          this.bookings = parsed;
          if (this._normalizeBookings(this.bookings)) {
            this.persist(false);
          }
          this.ensureTodayDemoBookings();
        } else {
          this.bookings = getInitialBookings();
          this._normalizeBookings(this.bookings);
          this.persist();
        }
      } else {
        this.bookings = getInitialBookings();
        this._normalizeBookings(this.bookings);
        this.persist();
      }
    } catch (e) {
      console.warn("Storage error, resetting bookings", e);
      this.bookings = getInitialBookings();
      this._normalizeBookings(this.bookings);
    }

    try {
      const storedClients = localStorage.getItem(CUSTOM_CLIENTS_KEY);
      if (storedClients) {
        this.customClients = JSON.parse(storedClients);
      }
    } catch (e) {
      this.customClients = [];
    }

    try {
      const storedVouchers = localStorage.getItem(VOUCHERS_STORAGE_KEY);
      if (storedVouchers) {
        this.giftVouchers = JSON.parse(storedVouchers);
      } else if (IS_DEMO_MODE) {
        this.giftVouchers = [
          { code: 'BON-2026-25', initialAmount: 25, remainingBalance: 25, status: 'active', expiresAt: '2027-12-31T23:59:59Z', createdAt: '2026-01-01T00:00:00Z' },
          { code: 'BON-2026-50', initialAmount: 50, remainingBalance: 50, status: 'active', expiresAt: '2027-12-31T23:59:59Z', createdAt: '2026-01-01T00:00:00Z' },
          { code: 'BON-2026-VIP25', initialAmount: 25, remainingBalance: 25, status: 'active', expiresAt: '2027-12-31T23:59:59Z', createdAt: '2026-01-01T00:00:00Z' }
        ];
        localStorage.setItem(VOUCHERS_STORAGE_KEY, JSON.stringify(this.giftVouchers));
      } else {
        this.giftVouchers = [];
      }
    } catch (e) {
      this.giftVouchers = [];
    }

    try {
      const storedPkgOverrides = localStorage.getItem(PACKAGES_STORAGE_KEY);
      this.packageOverrides = storedPkgOverrides ? JSON.parse(storedPkgOverrides) : {};
    } catch (e) {
      this.packageOverrides = {};
    }

    if (broadcastChannel) {
      broadcastChannel.onmessage = (event) => {
        if (event.data && event.data.type === 'SYNC') {
          const fresh = localStorage.getItem(STORAGE_KEY);
          if (fresh) {
            this.bookings = JSON.parse(fresh);
            this.notify(false);
          }
        } else if (event.data && event.data.type === 'SYNC_CLIENTS') {
          const freshClients = localStorage.getItem(CUSTOM_CLIENTS_KEY);
          if (freshClients) {
            this.customClients = JSON.parse(freshClients);
            this.notify(false);
          }
        } else if (event.data && event.data.type === 'SYNC_CATALOG') {
          const freshCat = localStorage.getItem(PACKAGES_STORAGE_KEY);
          this.packageOverrides = freshCat ? JSON.parse(freshCat) : {};
          this.notify(false);
        } else if (event.data && event.data.type === 'SYNC_VOUCHERS') {
          const freshVouchers = localStorage.getItem(VOUCHERS_STORAGE_KEY);
          if (freshVouchers) {
            this.giftVouchers = JSON.parse(freshVouchers);
            this.notify(false);
          }
        }
      };
    }
  }

  persist(broadcast = true) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bookings));
    if (broadcast && broadcastChannel) {
      broadcastChannel.postMessage({ type: 'SYNC', timestamp: Date.now() });
    }
  }

  // Ensures that today's date always has realistic active bookings & B2B options for live demo
  ensureTodayDemoBookings() {
    if (!IS_DEMO_MODE) return;
    const todayStr = getLocalTodayDateStr();
    const hasToday = this.bookings.some(b => b.date === todayStr && b.status !== 'cancelled');
    if (hasToday) return;

    const freshSeed = getInitialBookings();
    const todaySeed = freshSeed.filter(b => b.date === todayStr);
    todaySeed.forEach(tb => {
      const existingIdx = this.bookings.findIndex(b => b.id === tb.id);
      if (existingIdx >= 0) {
        this.bookings[existingIdx] = { ...this.bookings[existingIdx], ...tb, date: todayStr };
      } else {
        this.bookings.unshift(tb);
      }
    });
  }

  persistCustomClients(broadcast = true) {
    localStorage.setItem(CUSTOM_CLIENTS_KEY, JSON.stringify(this.customClients));
    if (broadcast && broadcastChannel) {
      broadcastChannel.postMessage({ type: 'SYNC_CLIENTS', timestamp: Date.now() });
    }
  }

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  notify(broadcast = true) {
    this.listeners.forEach(listener => listener(this.bookings));
    if (broadcast) {
      this.persist(true);
    }
  }

  getAll() {
    return [...this.bookings];
  }

  getById(id) {
    return this.bookings.find(b => b.id === id);
  }

  getClients() {
    const clientMap = new Map();

    this.bookings.forEach(b => {
      const cleanPhone = (b.phone || '').replace(/[^0-9]/g, '');
      const cleanEmail = (b.email || '').toLowerCase().trim();
      const clientKey = cleanPhone || cleanEmail || (b.customerName ? b.customerName.toLowerCase().replace(/\s+/g, '_') : 'client');

      if (!clientMap.has(clientKey)) {
        clientMap.set(clientKey, {
          id: `cli_${clientKey.substring(0, 16)}`,
          customerName: b.customerName,
          phone: b.phone || '',
          email: b.email || '',
          lang: b.lang || 'fr',
          isCorporate: !!b.isCorporate,
          companyName: b.companyName || '',
          vatNumber: b.vatNumber || '',
          billingAddress: formatBillingAddressStr(b.billingAddress),
          contactRole: b.contactRole || '',
          poNumber: b.poNumber || '',
          firstSeen: b.date || b.createdAt,
          lastSeen: b.date || b.createdAt,
          bookingsCount: 0,
          totalSpent: 0,
          totalDeposit: 0,
          barTabTotal: 0,
          children: [],
          bookings: [],
          notes: b.specialNotes || '',
          marketingOptIn: Boolean(b.marketingOptIn),
          marketingUnsubscribedAt: b.marketingUnsubscribedAt || null,
          gdprAnonymizedAt: b.gdprAnonymizedAt || null
        });
      }

      const client = clientMap.get(clientKey);
      client.bookingsCount += 1;
      client.totalSpent += (b.totalAmount || 0);
      client.totalDeposit += (b.depositPaid || 0);
      client.barTabTotal += (b.barTabTotal || 0);
      if (b.marketingUnsubscribedAt) {
        client.marketingOptIn = false;
        client.marketingUnsubscribedAt = b.marketingUnsubscribedAt;
      } else if (b.marketingOptIn && !client.marketingUnsubscribedAt) {
        client.marketingOptIn = true;
      }
      if (b.gdprAnonymizedAt) {
        client.gdprAnonymizedAt = b.gdprAnonymizedAt;
      }

      if (b.isCorporate) {
        client.isCorporate = true;
        if (b.companyName) client.companyName = b.companyName;
        if (b.vatNumber) client.vatNumber = b.vatNumber;
        if (b.billingAddress) client.billingAddress = formatBillingAddressStr(b.billingAddress);
        if (b.contactRole) client.contactRole = b.contactRole;
        if (b.poNumber) client.poNumber = b.poNumber;
      }

      if (b.childName && !client.children.some(c => c.name === b.childName)) {
        client.children.push({
          name: b.childName,
          dob: b.childBirthDate || null,
          age: b.childAge || null
        });
      }

      if (b.date && (!client.lastSeen || b.date > client.lastSeen)) {
        client.lastSeen = b.date;
      }

      client.bookings.push({
        id: b.id,
        orderNumber: b.orderNumber,
        orderCode: b.orderCode,
        date: b.date,
        timeSlot: b.timeSlot,
        packageName: b.packageName,
        players: b.players,
        totalAmount: b.totalAmount,
        depositPaid: b.depositPaid || 0,
        balanceDue: b.balanceDue || 0,
        status: b.status,
        barTabTotal: b.barTabTotal || 0
      });
    });

    // Merge custom / imported clients from Amelia
    (this.customClients || []).forEach(cc => {
      const cleanPhone = (cc.phone || '').replace(/[^0-9]/g, '');
      const cleanEmail = (cc.email || '').toLowerCase().trim();
      const clientKey = cleanPhone || cleanEmail || (cc.customerName ? cc.customerName.toLowerCase().replace(/\s+/g, '_') : cc.id);

      if (!clientMap.has(clientKey)) {
        clientMap.set(clientKey, {
          id: cc.id || `cli_${clientKey.substring(0, 16)}`,
          customerName: cc.customerName || 'Client Amelia',
          phone: cc.phone || '',
          email: cc.email || '',
          lang: cc.lang || 'fr',
          isCorporate: !!cc.isCorporate,
          companyName: cc.companyName || '',
          vatNumber: cc.vatNumber || '',
          billingAddress: formatBillingAddressStr(cc.billingAddress),
          contactRole: cc.contactRole || '',
          poNumber: cc.poNumber || '',
          firstSeen: cc.firstSeen || getLocalTodayDateStr(),
          lastSeen: cc.lastSeen || getLocalTodayDateStr(),
          bookingsCount: cc.bookingsCount || 1,
          totalSpent: cc.totalSpent || 0,
          totalDeposit: cc.totalDeposit || 0,
          barTabTotal: 0,
          children: cc.children || [],
          bookings: cc.bookings || [],
          notes: cc.notes || '',
          source: cc.source || 'amelia',
          marketingOptIn: Boolean(cc.marketingOptIn),
          marketingUnsubscribedAt: cc.marketingUnsubscribedAt || null,
          gdprAnonymizedAt: cc.gdprAnonymizedAt || null
        });
      } else {
        const existing = clientMap.get(clientKey);
        if (cc.marketingUnsubscribedAt) {
          existing.marketingOptIn = false;
          existing.marketingUnsubscribedAt = cc.marketingUnsubscribedAt;
        }
        if (cc.gdprAnonymizedAt) existing.gdprAnonymizedAt = cc.gdprAnonymizedAt;
        if (cc.customerName && !existing.customerName) existing.customerName = cc.customerName;
        if (cc.notes) existing.notes = (existing.notes ? `${existing.notes} | ` : '') + cc.notes;
        if (cc.isCorporate) {
          existing.isCorporate = true;
          if (cc.companyName) existing.companyName = cc.companyName;
          if (cc.vatNumber) existing.vatNumber = cc.vatNumber;
          if (cc.billingAddress) existing.billingAddress = formatBillingAddressStr(cc.billingAddress);
        }
        if (cc.children && cc.children.length > 0) {
          existing.children = existing.children || [];
          cc.children.forEach(ch => {
            if (!existing.children.some(c => c.name === ch.name)) {
              existing.children.push(ch);
            }
          });
        }
        if (cc.bookingsCount && (!existing.bookingsCount || existing.bookingsCount < cc.bookingsCount)) {
          existing.bookingsCount = Math.max(existing.bookingsCount, cc.bookingsCount);
        }
        if (cc.totalSpent && existing.totalSpent === 0) {
          existing.totalSpent = cc.totalSpent;
        }
      }
    });

    return Array.from(clientMap.values()).sort((a, b) => b.totalSpent - a.totalSpent);
  }

  importAmeliaClients(clientsList) {
    if (!Array.isArray(clientsList) || clientsList.length === 0) {
      return { added: 0, updated: 0, total: 0 };
    }

    let addedCount = 0;
    let updatedCount = 0;

    clientsList.forEach(rawItem => {
      const item = this.sanitizeBookingFields(rawItem || {});
      const cleanPhone = (item.phone || '').replace(/[^0-9]/g, '');
      const cleanEmail = (item.email || '').toLowerCase().trim();

      const existingIdx = this.customClients.findIndex(c => {
        const cPhone = (c.phone || '').replace(/[^0-9]/g, '');
        const cEmail = (c.email || '').toLowerCase().trim();
        return (cleanPhone && cPhone && cleanPhone === cPhone) ||
          (cleanEmail && cEmail && cleanEmail === cEmail);
      });

      if (existingIdx >= 0) {
        const existing = this.customClients[existingIdx];
        if (item.customerName) existing.customerName = item.customerName;
        if (item.phone) existing.phone = item.phone;
        if (item.email) existing.email = item.email;
        if (item.notes) existing.notes = (existing.notes ? `${existing.notes} | ` : '') + item.notes;
        if (item.companyName) {
          existing.companyName = item.companyName;
          existing.isCorporate = true;
        }
        if (item.vatNumber) {
          existing.vatNumber = item.vatNumber;
          existing.isCorporate = true;
        }
        if (item.billingAddress) existing.billingAddress = item.billingAddress;
        if (item.bookingsCount) existing.bookingsCount = Math.max(existing.bookingsCount || 1, item.bookingsCount);
        if (item.totalSpent) existing.totalSpent = Math.max(existing.totalSpent || 0, item.totalSpent);
        if (item.children && item.children.length > 0) {
          existing.children = existing.children || [];
          item.children.forEach(ch => {
            if (!existing.children.some(c => c.name === ch.name)) {
              existing.children.push(ch);
            }
          });
        }
        updatedCount++;
      } else {
        const id = item.id || `cli_am_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        this.customClients.push({
          id,
          customerName: item.customerName || 'Client Amelia',
          phone: item.phone || '',
          email: item.email || '',
          lang: item.lang || 'fr',
          isCorporate: !!item.isCorporate,
          companyName: item.companyName || '',
          vatNumber: item.vatNumber || '',
          billingAddress: item.billingAddress || '',
          firstSeen: item.firstSeen || getLocalTodayDateStr(),
          lastSeen: item.lastSeen || getLocalTodayDateStr(),
          bookingsCount: item.bookingsCount || 1,
          totalSpent: item.totalSpent || 0,
          totalDeposit: item.totalDeposit || 0,
          barTabTotal: 0,
          children: item.children || [],
          bookings: item.bookings || [],
          notes: item.notes || '',
          source: 'amelia'
        });
        addedCount++;
      }
    });

    this.persistCustomClients();
    this.notify();
    if (isSupabaseConfigured && supabase && Array.isArray(this.customClients)) {
      const rows = this.customClients.map(clientToSupabaseRow);
      Promise.resolve(supabase.from(TABLE_CLIENTS).upsert(rows)).catch(e => console.warn('[Supabase Clients Upsert Error]:', e));
    }
    return { added: addedCount, updated: updatedCount, total: clientsList.length };
  }

  getClientById(id) {
    return this.getClients().find(c => c.id === id);
  }

  validateGiftVoucher(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return { valid: false, amount: 0, reason: 'empty' };
    const found = (this.giftVouchers || []).find(v => String(v.code || '').toUpperCase() === code);
    if (!found) return { valid: false, amount: 0, reason: 'not_found' };
    if (found.status !== 'active' || Number(found.remainingBalance || 0) <= 0) {
      return { valid: false, amount: 0, reason: 'already_used_or_inactive' };
    }
    if (found.expiresAt && new Date(found.expiresAt).getTime() < Date.now()) {
      return { valid: false, amount: 0, reason: 'expired', expiresAt: found.expiresAt };
    }
    return { valid: true, code: found.code, amount: Number(found.remainingBalance), expiresAt: found.expiresAt };
  }

  redeemGiftVoucher(rawCode, bookingId, amountUsed = null) {
    const res = this.validateGiftVoucher(rawCode);
    if (!res.valid) return res;
    const idx = this.giftVouchers.findIndex(v => String(v.code || '').toUpperCase() === res.code);
    if (idx < 0) return { valid: false, amount: 0 };
    const voucher = this.giftVouchers[idx];
    const used = amountUsed !== null ? Math.min(voucher.remainingBalance, Number(amountUsed)) : voucher.remainingBalance;
    const nextBalance = Math.max(0, Math.round((voucher.remainingBalance - used) * 100) / 100);
    voucher.remainingBalance = nextBalance;
    voucher.status = nextBalance <= 0 ? 'used' : 'active';
    voucher.usageHistory = voucher.usageHistory || [];
    voucher.usageHistory.push({ bookingId, amountUsed: used, usedAt: new Date().toISOString() });
    try { localStorage.setItem(VOUCHERS_STORAGE_KEY, JSON.stringify(this.giftVouchers)); } catch (e) { }
    return { valid: true, code: voucher.code, amountUsed: used, remainingBalance: nextBalance };
  }

  exportClientGdprData(clientId) {
    const client = this.getClientById(clientId);
    if (!client) return null;
    const cleanPhone = (client.phone || '').replace(/[^0-9]/g, '');
    const cleanEmail = (client.email || '').toLowerCase().trim();
    const matchingBookings = this.bookings.filter(b => {
      const bPhone = (b.phone || '').replace(/[^0-9]/g, '');
      const bEmail = (b.email || '').toLowerCase().trim();
      return (cleanPhone && bPhone && cleanPhone === bPhone) || (cleanEmail && bEmail && cleanEmail === bEmail);
    });
    return {
      exportedAt: new Date().toISOString(),
      gdprArticle: 'Articles 15 & 20 RGPD (Droit d\'accès & Portabilité)',
      controller: 'KDS Vilvoorde BV (BE 0632.827.109) · Leuvensesteenweg 331, 1800 Vilvoorde',
      clientProfile: {
        id: client.id,
        customerName: client.customerName,
        phone: client.phone,
        email: client.email,
        lang: client.lang,
        isCorporate: client.isCorporate,
        companyName: client.companyName,
        vatNumber: client.vatNumber,
        billingAddress: client.billingAddress,
        marketingOptIn: Boolean(client.marketingOptIn),
        marketingUnsubscribedAt: client.marketingUnsubscribedAt || null,
        children: client.children || []
      },
      bookings: matchingBookings.map(b => ({
        id: b.id,
        date: b.date,
        timeSlot: b.timeSlot,
        packageName: b.packageName,
        players: b.players,
        totalAmount: b.totalAmount,
        depositPaid: b.depositPaid,
        invoiceNumber: b.invoiceNumber || null,
        creditNoteNumber: b.creditNoteNumber || null,
        legalConsent: b.legalConsent || null,
        createdAt: b.createdAt
      }))
    };
  }

  updateClientMarketingConsent(clientId, { marketingOptIn }) {
    const client = this.getClientById(clientId);
    if (!client) return null;
    const cleanPhone = (client.phone || '').replace(/[^0-9]/g, '');
    const cleanEmail = (client.email || '').toLowerCase().trim();
    const nowIso = new Date().toISOString();
    const unsubAt = marketingOptIn ? null : nowIso;

    this.bookings.forEach(b => {
      const bPhone = (b.phone || '').replace(/[^0-9]/g, '');
      const bEmail = (b.email || '').toLowerCase().trim();
      if ((cleanPhone && bPhone && cleanPhone === bPhone) || (cleanEmail && bEmail && cleanEmail === bEmail)) {
        this.updateBooking(b.id, {
          marketingOptIn: Boolean(marketingOptIn),
          marketingUnsubscribedAt: unsubAt
        });
      }
    });

    (this.customClients || []).forEach(cc => {
      const cPhone = (cc.phone || '').replace(/[^0-9]/g, '');
      const cEmail = (cc.email || '').toLowerCase().trim();
      if (cc.id === clientId || (cleanPhone && cPhone && cleanPhone === cPhone) || (cleanEmail && cEmail && cleanEmail === cEmail)) {
        cc.marketingOptIn = Boolean(marketingOptIn);
        cc.marketingUnsubscribedAt = unsubAt;
      }
    });
    this.persistCustomClients();
    this.notify(true);
    return this.getClientById(clientId);
  }

  anonymizeClientGdpr(clientId) {
    const client = this.getClientById(clientId);
    if (!client) return { success: false, reason: 'not_found' };
    const cleanPhone = (client.phone || '').replace(/[^0-9]/g, '');
    const cleanEmail = (client.email || '').toLowerCase().trim();
    const nowIso = new Date().toISOString();
    let updatedBookings = 0;

    this.bookings.forEach(b => {
      const bPhone = (b.phone || '').replace(/[^0-9]/g, '');
      const bEmail = (b.email || '').toLowerCase().trim();
      const match = (cleanPhone && bPhone && cleanPhone === bPhone) || (cleanEmail && bEmail && cleanEmail === bEmail);
      if (match) {
        // Art. 17 RGPD + Art. 60 CTVA / Art. III.86 CDE: strip all PII while retaining statutory tax/VAT ledger numbers & amounts!
        const commLog = Array.isArray(b.communicationLog) ? b.communicationLog : [];
        commLog.unshift({
          timestamp: nowIso,
          channel: 'gdpr_compliance',
          type: 'gdpr_anonymized',
          status: 'completed',
          detail: `Données personnelles anonymisées (Art. 17 RGPD). Pièces comptables conservées (${b.invoiceNumber || b.id}).`
        });
        this.updateBooking(b.id, {
          customerName: 'Client Anonymisé (RGPD Art. 17)',
          phone: '',
          email: '',
          childName: '',
          childAge: null,
          childBirthDate: '',
          specialNotes: '',
          teams: { red: [], blue: [] },
          dietaryRegimes: { vegetarianCount: 0, halalPercent: 0, allergies: '' },
          marketingOptIn: false,
          marketingUnsubscribedAt: nowIso,
          gdprAnonymizedAt: nowIso,
          communicationLog: commLog
        });
        updatedBookings++;
      }
    });

    this.customClients = (this.customClients || []).map(cc => {
      const cPhone = (cc.phone || '').replace(/[^0-9]/g, '');
      const cEmail = (cc.email || '').toLowerCase().trim();
      if (cc.id === clientId || (cleanPhone && cPhone && cleanPhone === cPhone) || (cleanEmail && cEmail && cleanEmail === cEmail)) {
        return {
          ...cc,
          customerName: 'Client Anonymisé (RGPD Art. 17)',
          phone: '',
          email: '',
          notes: '',
          children: [],
          marketingOptIn: false,
          marketingUnsubscribedAt: nowIso,
          gdprAnonymizedAt: nowIso
        };
      }
      return cc;
    });
    this.persistCustomClients();
    this.notify(true);
    return { success: true, anonymizedBookings: updatedBookings, anonymizedAt: nowIso };
  }

  sanitizeBookingFields(data = {}) {
    if (!data || typeof data !== 'object') return data;
    const cleanStr = (s) => (typeof s === 'string' ? s.replace(/</g, '&lt;').replace(/>/g, '&gt;') : s);
    const cleaned = { ...data };
    const textKeys = [
      'customerName', 'childName', 'companyName', 'specialNotes', 'notes',
      'poNumber', 'contactRole', 'bongoCode', 'email', 'phone', 'vatNumber',
      'enterpriseNumber', 'vat', 'timeSlot', 'packageName', 'invoiceNumber',
      'quoteNumber', 'orderCode', 'quoteAcceptedBy', 'quoteAcceptedRole',
      'b2bCustomNote', 'creditNoteNumber'
    ];
    for (const k of textKeys) {
      if (typeof cleaned[k] === 'string') {
        cleaned[k] = cleanStr(cleaned[k]);
      }
    }
    if (typeof cleaned.billingAddress === 'string') {
      cleaned.billingAddress = cleanStr(cleaned.billingAddress);
    } else if (cleaned.billingAddress && typeof cleaned.billingAddress === 'object') {
      const ba = { ...cleaned.billingAddress };
      Object.keys(ba).forEach(bk => {
        if (typeof ba[bk] === 'string') ba[bk] = cleanStr(ba[bk]);
      });
      cleaned.billingAddress = ba;
    }
    if (cleaned.teams && typeof cleaned.teams === 'object') {
      cleaned.teams = {
        red: Array.isArray(cleaned.teams.red) ? cleaned.teams.red.map(cleanStr) : [],
        blue: Array.isArray(cleaned.teams.blue) ? cleaned.teams.blue.map(cleanStr) : []
      };
    }
    if (Array.isArray(cleaned.barTabOrders)) {
      cleaned.barTabOrders = cleaned.barTabOrders.map(o => ({
        ...o,
        notes: cleanStr(o?.notes),
        customerName: cleanStr(o?.customerName),
        items: Array.isArray(o?.items) ? o.items.map(it => ({ ...it, name: cleanStr(it?.name) })) : []
      }));
    }
    if (Array.isArray(cleaned.children)) {
      cleaned.children = cleaned.children.map(ch => ({ ...ch, name: cleanStr(ch?.name) }));
    }
    return cleaned;
  }

  addBooking(rawBookingData) {
    const bookingData = this.sanitizeBookingFields(rawBookingData);
    const id = bookingData.id || ("LM-" + Math.floor(1000 + Math.random() * 9000));
    const isOnlinePaid = bookingData.paymentMethod === 'stripe' || bookingData.paymentMethod === 'bancontact';
    const clientLang = bookingData.lang || 'fr';
    const maxOrder = this.bookings.reduce((max, b) => Math.max(max, b.orderNumber || 0), 40);
    const orderNumber = maxOrder + 1;
    const orderCode = `CMD-${String(orderNumber).padStart(3, '0')}`;

    const newBooking = {
      id,
      orderNumber,
      orderCode,
      accessToken: bookingData.accessToken || generateAccessToken(),
      lang: clientLang,
      createdAt: new Date().toISOString(),
      clientConfirmedAt: null,
      paymentStatus: isOnlinePaid ? 'deposit_paid' : 'unpaid',
      status: bookingData.status || (isOnlinePaid ? 'confirmed' : 'pending'),
      arena: bookingData.arena || (Math.random() > 0.5 ? 'jungle' : 'prison'),
      tableNumber: bookingData.tableNumber || Math.floor(1 + Math.random() * 8),
      teams: {
        red: [],
        blue: []
      },
      isCorporate: !!bookingData.isCorporate,
      companyName: bookingData.companyName || '',
      vatNumber: bookingData.vatNumber || '',
      enterpriseNumber: bookingData.enterpriseNumber || '',
      billingAddress: bookingData.billingAddress || null,
      contactRole: bookingData.contactRole || '',
      poNumber: bookingData.poNumber || '',
      vatValidation: bookingData.vatValidation || null,
      barTabOrders: bookingData.barTabOrders || [],
      barTabTotal: bookingData.barTabTotal || 0,
      communicationLog: [
        {
          timestamp: new Date().toISOString(),
          channel: 'email',
          type: 'booking_confirmation',
          status: 'sent',
          detail: `E-mail de confirmation & acompte envoyé à ${bookingData.email}`
        },
        {
          timestamp: new Date().toISOString(),
          channel: 'whatsapp',
          type: 'whatsapp_recap',
          status: 'ready',
          detail: `Message WhatsApp prêt pour ${bookingData.phone}`
        }
      ],
      ...bookingData
    };

    this.bookings.unshift(newBooking);
    this.notify(true);
    if (isSupabaseConfigured && supabase) {
      this._enqueueBookingCloudOp(newBooking.id, () =>
        supabase.from(TABLE_BOOKINGS).upsert(bookingToSupabaseRow(newBooking))
      );
    }
    this.dispatchWebhook('booking.created', newBooking);
    return newBooking;
  }

  confirmByClient(id, updates = {}) {
    const b = this.getById(id);
    if (!b) return null;

    const commLog = b.communicationLog || [];
    commLog.push({
      timestamp: new Date().toISOString(),
      channel: 'email_portal',
      type: 'client_confirmed',
      status: 'confirmed',
      detail: 'Présence confirmée par le client via le lien magique'
    });

    return this.updateBooking(id, {
      status: 'confirmed',
      clientConfirmedAt: new Date().toISOString(),
      communicationLog: commLog,
      ...updates
    });
  }

  recordCommunication(id, data = {}) {
    const b = this.getById(id);
    if (!b) return null;

    const channel = data.channel || data.type || 'email';
    const messageType = data.messageType || data.type || 'confirmation';
    const status = data.status || 'sent';
    const recipient = data.recipient || (channel === 'whatsapp' ? b.phone : b.email);
    const detail = data.detail || data.notes || '';
    const provider = data.provider || 'default';
    const sentAt = data.sentAt || data.timestamp || new Date().toISOString();
    const error = data.error || null;
    const messageId = data.messageId || data.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const commLog = b.communicationLog || [];
    commLog.unshift({
      id: messageId,
      timestamp: sentAt,
      sentAt,
      channel,
      type: channel,
      messageType,
      recipient,
      status,
      detail,
      notes: detail,
      provider,
      error
    });

    recordCommLog({
      id: messageId,
      timestamp: sentAt,
      bookingId: b.id,
      orderNumber: b.orderNumber,
      orderCode: b.orderCode,
      customerName: b.customerName,
      channel,
      messageType,
      recipient,
      status,
      detail,
      provider,
      error
    });

    return this.updateBooking(id, { communicationLog: commLog });
  }

  recordBalancePayment(id, amount, method = 'onsite_bancontact') {
    const b = this.getById(id);
    if (!b) return null;

    const commLog = b.communicationLog || [];
    commLog.unshift({
      timestamp: new Date().toISOString(),
      channel: 'onsite',
      type: 'balance_paid',
      status: 'paid',
      detail: `Solde de ${amount} € réglé sur place (${method})`
    });

    return this.updateBooking(id, {
      depositPaid: b.totalAmount,
      balanceDue: 0,
      paymentStatus: 'fully_paid',
      paymentMethod: method,
      status: b.status === 'pending' ? 'confirmed' : b.status,
      communicationLog: commLog
    });
  }

  addBarTabOrder(id, orderData) {
    const b = this.getById(id);
    if (!b) return null;

    const currentOrders = b.barTabOrders || [];
    const newOrder = {
      orderId: orderData.orderId || `ORD-${Date.now().toString(36).toUpperCase()}`,
      createdAt: orderData.createdAt || new Date().toISOString(),
      items: orderData.items || [],
      subtotal: orderData.subtotal || 0,
      paymentStatus: orderData.paymentStatus || 'tab_pending',
      paymentMethod: orderData.paymentMethod || 'table_tab',
      tableNumber: orderData.tableNumber || b.tableNumber || 1,
      customerName: orderData.customerName || b.customerName || `Table ${b.tableNumber}`,
      status: orderData.status || 'sent', // 'sent' -> 'preparing' -> 'ready' -> 'delivered'
      notes: orderData.notes || '',
      orderSource: orderData.orderSource || 'mobile_table_qr'
    };

    const updatedOrders = [...currentOrders, newOrder];
    const barTabTotal = updatedOrders.reduce((sum, o) => sum + (o.subtotal || 0), 0);
    const totalAmount = (b.subtotal || 0) + (b.addonsTotal || 0) + barTabTotal;

    let depositPaid = b.depositPaid || 0;
    if (orderData.paymentStatus === 'paid') {
      depositPaid += orderData.subtotal;
    }
    const balanceDue = Math.max(0, totalAmount - depositPaid);

    const commLog = b.communicationLog || [];
    commLog.unshift({
      timestamp: new Date().toISOString(),
      channel: 'onsite',
      type: 'bar_consumption',
      status: orderData.paymentStatus === 'paid' ? 'paid' : 'tab_recorded',
      detail: `Consommations Bar ajoutées (#${newOrder.orderId}) : ${(newOrder.items || []).map(i => `${i.qty}× ${i.name}`).join(', ')} (${(orderData.subtotal || 0).toLocaleString('fr-BE', { minimumFractionDigits: 2 })} €)`
    });

    return this.updateBooking(id, {
      barTabOrders: updatedOrders,
      barTabTotal: barTabTotal,
      totalAmount: totalAmount,
      depositPaid: depositPaid,
      balanceDue: balanceDue,
      communicationLog: commLog
    });
  }

  updateBarOrderStatus(bookingId, orderId, newStatus) {
    const b = this.getById(bookingId);
    if (!b || !b.barTabOrders) return null;

    let found = false;
    const updatedOrders = b.barTabOrders.map(o => {
      if (o.orderId === orderId) {
        found = true;
        return { ...o, status: newStatus, updatedAt: new Date().toISOString() };
      }
      return o;
    });

    if (!found) return null;
    return this.updateBooking(bookingId, { barTabOrders: updatedOrders });
  }

  getActiveBookingForTable(tableNumber, targetDate = null) {
    const tNum = parseInt(tableNumber, 10);
    if (isNaN(tNum) || tNum < 1) return null;

    const dateStr = targetDate || getLocalTodayDateStr();
    const validBookings = this.bookings.filter(b => b.tableNumber === tNum && b.status !== 'cancelled' && !b.gdprAnonymized && !b.isCreditNote);

    if (validBookings.length === 0) return null;

    // 1. Try exact date match with active status
    const onDate = validBookings.filter(b => b.date === dateStr);
    if (onDate.length > 0) {
      // Prioritize arrived or in_game, then confirmed, then pending
      const activeMatch = onDate.find(b => b.status === 'in_game' || b.status === 'arrived');
      if (activeMatch) return activeMatch;
      const confirmedMatch = onDate.find(b => b.status === 'confirmed');
      if (confirmedMatch) return confirmedMatch;
      return onDate[0];
    }

    // 2. If no booking on dateStr, find closest upcoming or most recent booking for this table
    const sorted = [...validBookings].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return sorted[0] || null;
  }

  getBookingByIdOrCode(query) {
    if (!query) return null;
    const q = String(query).trim().toLowerCase();
    const cleanDigits = q.replace(/[^0-9]/g, '');

    return this.bookings.find(b => {
      if (b.id && b.id.toLowerCase() === q) return true;
      if (b.orderCode && b.orderCode.toLowerCase() === q) return true;
      if (b.orderNumber && String(b.orderNumber) === q) return true;
      if (q.startsWith('lm-') && b.id && b.id.toLowerCase().includes(q)) return true;
      if (cleanDigits.length >= 4) {
        const bPhone = (b.phone || '').replace(/[^0-9]/g, '');
        if (bPhone.endsWith(cleanDigits)) return true;
      }
      return false;
    }) || null;
  }

  createWalkInTableBooking(tableNumber) {
    const tNum = parseInt(tableNumber, 10) || 1;
    const today = getLocalTodayDateStr();
    const maxOrder = this.bookings.reduce((max, b) => Math.max(max, b.orderNumber || 0), 40);
    const orderNumber = maxOrder + 1;
    const id = `LM-BAR-T${tNum}-${Math.floor(100 + Math.random() * 900)}`;

    const newBooking = {
      id,
      orderNumber,
      orderCode: `BAR-T${tNum}-${orderNumber}`,
      lang: 'fr',
      createdAt: new Date().toISOString(),
      clientConfirmedAt: new Date().toISOString(),
      paymentStatus: 'unpaid',
      status: 'arrived',
      arena: 'jungle',
      date: today,
      timeSlot: 'Consommations Table',
      packageName: 'Bar & Petite Restauration',
      packageId: 'bar_only',
      players: 1,
      pricePerPlayer: 0,
      subtotal: 0,
      addonsTotal: 0,
      totalAmount: 0,
      depositPaid: 0,
      balanceDue: 0,
      customerName: `Client Table ${tNum}`,
      phone: '',
      email: '',
      tableNumber: tNum,
      barTabOrders: [],
      barTabTotal: 0,
      communicationLog: [{
        timestamp: new Date().toISOString(),
        channel: 'onsite',
        type: 'walk_in_opened',
        status: 'active',
        detail: `Compte Bar ouvert automatiquement pour la Table ${tNum}`
      }]
    };

    this.bookings.unshift(newBooking);
    this.persist(true);
    this.notify(true);
    if (isSupabaseConfigured && supabase) {
      this._enqueueBookingCloudOp(newBooking.id, () =>
        supabase.from(TABLE_BOOKINGS).upsert(bookingToSupabaseRow(newBooking))
      );
    }
    return newBooking;
  }

  getAllPendingBarOrders() {
    const list = [];
    this.bookings.forEach(b => {
      (b.barTabOrders || []).forEach(o => {
        if (o.status === 'sent' || o.status === 'preparing') {
          list.push({
            ...o,
            bookingId: b.id,
            bookingCustomerName: b.customerName,
            bookingTableNumber: b.tableNumber
          });
        }
      });
    });
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  settleBarTab(id, amount = null) {
    const b = this.getById(id);
    if (!b) return null;

    const currentOrders = b.barTabOrders || [];
    const unpaidAmount = currentOrders
      .filter(o => o.paymentStatus !== 'paid')
      .reduce((sum, o) => sum + (o.subtotal || 0), 0);
    const settleAmount = amount !== null ? amount : unpaidAmount;

    const settledOrders = currentOrders.map(o => ({
      ...o,
      paymentStatus: 'paid',
      settledAt: new Date().toISOString()
    }));

    const depositPaid = (b.depositPaid || 0) + settleAmount;
    const balanceDue = Math.max(0, (b.totalAmount || 0) - depositPaid);

    const commLog = b.communicationLog || [];
    commLog.unshift({
      timestamp: new Date().toISOString(),
      channel: 'onsite',
      type: 'tab_settled',
      status: 'paid',
      detail: `Ardoise bar soldée sur place : ${settleAmount.toLocaleString('fr-BE', { minimumFractionDigits: 2 })} € encaissés`
    });

    return this.updateBooking(id, {
      barTabOrders: settledOrders,
      depositPaid: depositPaid,
      balanceDue: balanceDue,
      communicationLog: commLog
    });
  }

  updateCorporateDetails(id, corporateData) {
    return this.updateBooking(id, {
      isCorporate: true,
      companyName: corporateData.companyName || '',
      vatNumber: corporateData.vatNumber || '',
      enterpriseNumber: corporateData.enterpriseNumber || '',
      billingAddress: corporateData.billingAddress || null,
      contactRole: corporateData.contactRole || '',
      poNumber: corporateData.poNumber || '',
      vatValidation: corporateData.vatValidation || null
    });
  }

  updateBooking(id, rawPartial) {
    const partial = this.sanitizeBookingFields(rawPartial);
    const idx = this.bookings.findIndex(b => b.id === id);
    if (idx !== -1) {
      this.bookings[idx] = { ...this.bookings[idx], ...partial };
      const updated = this.bookings[idx];
      this.notify(true);
      if (isSupabaseConfigured && supabase) {
        this._enqueueBookingCloudOp(updated.id, () =>
          supabase.from(TABLE_BOOKINGS).upsert(bookingToSupabaseRow(updated))
        );
      }
      return updated;
    }
    return null;
  }

  updateStatus(id, newStatus) {
    const updated = this.updateBooking(id, { status: newStatus });
    if (updated) {
      this.dispatchWebhook('booking.status_updated', updated);
    }
    return updated;
  }

  deleteBooking(id) {
    const b = this.getById(id);
    this.bookings = this.bookings.filter(b => b.id !== id);
    this.notify(true);
    if (isSupabaseConfigured && supabase) {
      this._enqueueBookingCloudOp(id, () =>
        supabase.from(TABLE_BOOKINGS).delete().eq('id', id)
      );
    }
    if (b) {
      this.dispatchWebhook('booking.cancelled', b);
    }
  }

  sendBirthdayCoupon(id, customDiscount = 15) {
    const b = this.getById(id);
    if (!b) return null;
    if (b.marketingUnsubscribedAt || b.marketingOptIn !== true) {
      return {
        blockedByCompliance: true,
        reason: b.marketingUnsubscribedAt ? 'unsubscribed' : 'no_marketing_opt_in'
      };
    }
    const commLog = b.communicationLog || [];
    const code = `ANNIV-${(b.childName || 'LASER').toUpperCase().replace(/[^A-Z]/g, '') || 'VIP'}-${customDiscount}`;
    commLog.push({
      timestamp: new Date().toISOString(),
      channel: 'email',
      type: 'birthday_coupon',
      status: 'sent',
      sentAt: new Date().toISOString(),
      recipient: b.email,
      notes: `Coupon Anniversaire -${customDiscount}% (${code}) envoyé (Opt-In vérifié)`
    });
    const updated = this.updateBooking(id, {
      communicationLog: commLog,
      lastBirthdayCouponSentAt: new Date().toISOString(),
      activeBirthdayCoupon: {
        code,
        discountPercent: customDiscount,
        sentAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString()
      }
    });
    this.dispatchWebhook('marketing.birthday_coupon_sent', {
      booking_id: b.id,
      marketing_opt_in: true,
      coupon_code: code,
      discount_percent: customDiscount,
      recipient_email: b.email
    });
    return updated;
  }

  // Webhook Dispatcher (RGPD Data Minimization: omits minor birthdates & sensitive allergy strings)
  dispatchWebhook(eventType, booking) {
    if (!booking) return;
    const config = getWebhookConfig();
    if (!config.enabled) return;

    const payload = {
      event: eventType,
      timestamp: new Date().toISOString(),
      webhook_id: `wh_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      order: {
        order_number: booking.orderNumber || 0,
        order_code: booking.orderCode || `CMD-${String(booking.orderNumber || 0).padStart(3, '0')}`,
        booking_id: booking.id || booking.booking_id,
        source: "LaserMagic_Backoffice",
        customer: {
          name: booking.customerName || '',
          phone: booking.phone || '',
          email: booking.email || booking.recipient_email || '',
          language: booking.lang || 'fr',
          marketing_opt_in: Boolean(booking.marketingOptIn)
        },
        booking: {
          date: booking.date || '',
          time_slot: booking.timeSlot || '',
          arena: booking.arena || '',
          table_number: booking.tableNumber || null,
          package_name: booking.packageName || '',
          players_count: booking.players || 0
        },
        items: [
          { type: "package", name: booking.packageName || '', qty: booking.players || 0, unit_price: booking.unitPrice || 0, total: booking.subtotal || 0 },
          ...(booking.addons || []).map(a => ({ type: "addon", name: a.name, qty: a.qty, unit_price: a.unitPrice, total: a.total }))
        ],
        financials: {
          total_amount: booking.totalAmount || 0,
          deposit_paid: booking.depositPaid || 0,
          balance_due: booking.balanceDue || 0,
          currency: "EUR",
          payment_method: booking.paymentMethod || '',
          status: booking.status || ''
        }
      }
    };

    recordWebhookLog({
      event: eventType,
      orderNumber: booking.orderNumber || 42,
      orderCode: booking.orderCode || `CMD-${String(booking.orderNumber || 42).padStart(3, '0')}`,
      bookingId: booking.id,
      status: 200,
      url: config.url,
      payload
    });
  }

  // Get active bookings for a specific date
  getBookingsByDate(dateStr, includeExpiredOptions = false) {
    return this.bookings.filter(b => {
      if (b.date !== dateStr) return false;
      if (b.status === 'cancelled') return false;
      if (!includeExpiredOptions && b.status === 'option_expired') return false;
      return true;
    });
  }

  // ==========================================================================
  // SECTION 1 (CAHIER DES CHARGES): 5-PLACES / 30-MINUTE AGENDA & SLOT ENGINE
  // ==========================================================================
  upsertRemoteBookingForCache(booking) {
    if (!booking || !booking.id) return null;
    const idx = this.bookings.findIndex(b => b.id === booking.id);
    if (idx >= 0) {
      this.bookings[idx] = { ...this.bookings[idx], ...booking };
    } else {
      this.bookings.unshift(booking);
    }
    this.persist(false);
    this.notify(false);
    return this.getById(booking.id);
  }

  async fetchPublicDayAvailability(dateStr) {
    if (!dateStr || typeof fetch === 'undefined') return null;
    if (typeof window !== 'undefined' && window.__LASER_AUDIT_OFFLINE__) return null;
    try {
      const res = await fetch(`/.netlify/functions/public-booking?action=availability&date=${encodeURIComponent(dateStr)}`);
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (!data || !data.ok) return null;
      this._remoteAvailabilityByDate.set(dateStr, data.byTime || {});
      if (data.agendaConfig && typeof data.agendaConfig === 'object') {
        this._remoteAgendaConfig = data.agendaConfig;
      }
      return data;
    } catch {
      return null;
    }
  }

  getAgendaConfig() {
    try {
      const raw = localStorage.getItem(AGENDA_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) { }
    if (this._remoteAgendaConfig && typeof this._remoteAgendaConfig === 'object') {
      return this._remoteAgendaConfig;
    }
    return {
      // Global settings
      playingParentPrice: 12,
      onsiteDepositThresholdEur: 750,
      b2bDepositDaysThreshold: 30,
      b2bDepositGroupThreshold: 30,
      smallLargeGroupThreshold: 15,
      cascadeDefaultThreshold: 3,
      // Vacation blocks for formula groups: [{ id, groupType: 'dinner'|'short', startDate, endDate, reason }]
      vacationBlocks: [],
      // Per-date overrides: { [dateStr]: { closedDay: false, cascadeAfter16: true, slots: { ["14:00"]: { open: true, places: [true,true,true,true,false], categories: { birthday:true, teambuilding:true, small_group:true, large_group:true } } } } }
      dates: {}
    };
  }

  saveAgendaConfig(cfg) {
    localStorage.setItem(AGENDA_CONFIG_KEY, JSON.stringify(cfg));
    if (isSupabaseConfigured && supabase) {
      Promise.resolve(
        supabase.from(TABLE_SETTINGS).upsert({
          key: 'agenda_config',
          value: cfg,
          updated_at: new Date().toISOString()
        })
      ).catch(e => console.warn('[Supabase Settings Upsert Error]:', e));
    }
    this.notify(true);
  }

  /**
   * Default rule from Jonathan's Cahier des charges (Section 1):
   * - Half-hour slots from 07:00 to 22:00
   * - Full hours (10:00..16:00) open by default; half-hours (10:30, 11:30...) closed by default
   * - Late slots after 16:00 (17:00..21:00) closed by default for birthdays until opened manually or via cascade
   * - 5 places per slot: 4 active by default ([true, true, true, true, false]), 5th disabled
   * - 4 categories per slot: birthday, teambuilding, small_group, large_group
   */
  getDefaultSlotState(dateStr, timeStr) {
    const [hStr, mStr] = (timeStr || '14:00').split(':');
    const hour = parseInt(hStr, 10);
    const isHalfHour = mStr === '30';
    const d = dateStr ? new Date(dateStr + 'T12:00:00') : new Date();
    const dayOfWeek = d.getDay(); // 0=Sun, 3=Wed, 6=Sat
    const isNoMinWindow = (dayOfWeek === 3 && hour >= 12 && hour <= 17) || ((dayOfWeek === 0 || dayOfWeek === 6) && hour >= 10 && hour <= 17);

    // By default: full hours between 10:00 and 16:00 are open; 17:00-21:00 open for corporate/large groups on full hours
    const isFullHourDaytime = !isHalfHour && hour >= 10 && hour <= 16;
    const isFullHourEvening = !isHalfHour && hour >= 17 && hour <= 21;
    const isOpen = isFullHourDaytime || isFullHourEvening;

    return {
      time: timeStr,
      isHalfHour,
      open: isOpen,
      places: [true, true, true, true, false], // 4 active by default, 5th disabled
      categories: {
        birthday: isFullHourDaytime, // After 16:00 closed by default for birthdays (cascade opens 17:00 -> 18:00...)
        teambuilding: isOpen,
        small_group: isFullHourDaytime && isNoMinWindow, // Free play / small groups open by default Wed 12-17 & Weekend 10-17
        large_group: isOpen
      }
    };
  }

  getAgendaDayState(dateStr) {
    return this.getDayAgendaState(dateStr);
  }

  computeSplitVatBreakdown(pkgIdOrSplit, qty = 1, extraLines = []) {
    let vatSplit = pkgIdOrSplit;
    if (typeof pkgIdOrSplit === 'string') {
      let foundPkg = null;
      Object.values(OFFICIAL_PACKAGES_CATALOG).forEach(list => {
        const match = list.find(p => p.id === pkgIdOrSplit);
        if (match) foundPkg = match;
      });
      vatSplit = foundPkg?.vatSplit || { games6: foundPkg?.price || 26, food12: 0, drinks21: 0 };
    }
    const res = computeVatBreakdown(vatSplit, qty, extraLines);
    return {
      ...res,
      totalHt: res.totalHt,
      totalTtc: res.totalTvac
    };
  }

  createQuoteOption(data = {}) {
    let foundPkg = null;
    Object.values(OFFICIAL_PACKAGES_CATALOG).forEach(list => {
      const match = list.find(p => p.id === data.packageId);
      if (match) foundPkg = match;
    });
    const players = Math.max(1, parseInt(data.players, 10) || 10);
    const unitPrice = data.unitPrice || foundPkg?.price || 36;
    const subtotal = players * unitPrice;
    const addonsTotal = data.addonsTotal || 0;
    const totalAmount = data.totalAmount || (subtotal + addonsTotal);
    const maxOrder = this.bookings.reduce((max, b) => Math.max(max, b.orderNumber || 0), 40);
    const nextOrderNumber = maxOrder + 1;
    const quoteNumber = data.quoteNumber || `DEV-${new Date().getFullYear()}-${String(nextOrderNumber).padStart(4, '0')}`;
    const structuredComm = data.structuredComm || generateStructuredCommunication(nextOrderNumber);
    const optionExpiresAt = data.optionExpiresAt || new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

    return this.addBooking({
      ...data,
      status: 'option',
      isCorporate: true,
      category: data.category || 'teambuilding',
      universe: data.universe || 'teambuilding',
      agendaCategory: data.agendaCategory || 'teambuilding',
      packageName: data.packageName || foundPkg?.name || 'Team Building',
      players,
      unitPrice,
      subtotal,
      addonsTotal,
      totalAmount,
      depositPaid: 0,
      balanceDue: totalAmount,
      quoteNumber,
      structuredComm,
      optionExpiresAt
    });
  }

  getPackagesCatalog({ includeInactive = false } = {}) {
    const overrides = (this.packageOverrides && typeof this.packageOverrides === 'object') ? this.packageOverrides : {};
    const out = {};
    const universes = ['birthday', 'family', 'teambuilding', 'school'];
    universes.forEach(u => {
      const baseList = (OFFICIAL_PACKAGES_CATALOG[u] || []).map(p => ({
        ...p,
        title: { ...(p.title || {}) },
        tagline: p.tagline ? { ...p.tagline } : undefined,
        durationLabel: p.durationLabel ? { ...p.durationLabel } : undefined,
        vatSplit: p.vatSplit ? { ...p.vatSplit } : { games6: p.price || 26, food12: 0, drinks21: 0 },
        features: p.features ? {
          fr: [...(p.features.fr || [])],
          nl: [...(p.features.nl || [])],
          en: [...(p.features.en || [])]
        } : undefined,
        active: true
      }));

      const merged = baseList.map(pkg => {
        const ov = overrides[pkg.id];
        if (!ov) return pkg;
        return {
          ...pkg,
          ...ov,
          title: { ...(pkg.title || {}), ...(ov.title || {}) },
          vatSplit: ov.vatSplit ? { ...ov.vatSplit } : pkg.vatSplit,
          active: ov.active !== false
        };
      });

      Object.values(overrides).forEach(ov => {
        if (!ov || !ov.id || ov.universe !== u) return;
        if (merged.some(p => p.id === ov.id)) return;
        merged.push({
          universe: u,
          agendaCategory: u === 'teambuilding' ? 'teambuilding' : (u === 'birthday' ? 'birthday' : 'small_group'),
          durationMinutes: 120,
          durationLabel: { fr: '2 heures', nl: '2 uur', en: '2 hours' },
          depositFixed: 20,
          image: '/images/package-fun.jpg',
          features: { fr: ['Formule personnalisée Laser Magic'], nl: ['Aangepaste formule'], en: ['Custom package'] },
          vatSplit: { games6: Number(ov.price || 26), food12: 0, drinks21: 0 },
          ...ov,
          active: ov.active !== false
        });
      });

      out[u] = includeInactive ? merged : merged.filter(p => p.active !== false);
    });
    return out;
  }

  findPackageById(packageId) {
    if (!packageId) return null;
    const cat = this.getPackagesCatalog({ includeInactive: true });
    for (const list of Object.values(cat)) {
      const found = (list || []).find(p => p.id === packageId);
      if (found) return found;
    }
    return null;
  }

  savePackageOverride(pkgData = {}) {
    const id = String(pkgData.id || '').trim();
    if (!id) return { ok: false, reason: 'missing_id' };
    const existing = this.findPackageById(id);
    const universe = pkgData.universe || existing?.universe || 'birthday';
    const current = (this.packageOverrides && this.packageOverrides[id]) || {};
    const nextPrice = pkgData.price !== undefined ? Math.max(0, Number(pkgData.price) || 0) : (existing?.price ?? 26);

    const saved = {
      ...current,
      ...pkgData,
      id,
      universe,
      price: nextPrice,
      minPlayers: pkgData.minPlayers !== undefined ? Math.max(1, Math.round(Number(pkgData.minPlayers) || 1)) : (existing?.minPlayers ?? 8),
      groupType: pkgData.groupType !== undefined ? pkgData.groupType : (existing?.groupType ?? null),
      active: pkgData.active !== undefined ? Boolean(pkgData.active) : (existing?.active !== false),
      updatedAt: new Date().toISOString()
    };

    if (!this.packageOverrides || typeof this.packageOverrides !== 'object') this.packageOverrides = {};
    this.packageOverrides[id] = saved;
    try {
      localStorage.setItem(PACKAGES_STORAGE_KEY, JSON.stringify(this.packageOverrides));
      if (broadcastChannel) broadcastChannel.postMessage({ type: 'SYNC_CATALOG', timestamp: Date.now() });
    } catch (e) { }
    this.notify(true);
    return { ok: true, package: this.findPackageById(id), catalog: this.getPackagesCatalog({ includeInactive: true }) };
  }

  resetPackagesCatalog() {
    this.packageOverrides = {};
    try {
      localStorage.removeItem(PACKAGES_STORAGE_KEY);
      if (broadcastChannel) broadcastChannel.postMessage({ type: 'SYNC_CATALOG', timestamp: Date.now() });
    } catch (e) { }
    this.notify(true);
    return this.getPackagesCatalog({ includeInactive: true });
  }

  listGiftVouchers() {
    const nowMs = Date.now();
    return (this.giftVouchers || []).map(v => ({
      ...v,
      isExpired: Boolean(v.expiresAt && new Date(v.expiresAt).getTime() < nowMs)
    }));
  }

  createGiftVoucher({
    amount = 50,
    theme = 'anniversaire',
    recipientName = '',
    buyerName = '',
    buyerEmail = '',
    kind = 'gift',
    validityDays = 365,
    batchNote = '',
    bookingId = null,
    prefix = ''
  } = {}) {
    const val = Math.round((Math.max(1, Number(amount) || 50) + Number.EPSILON) * 100) / 100;
    const year = new Date().getFullYear();
    const codePrefix = (prefix || (kind === 'b2b_12' ? 'B2B12' : 'BON')).toUpperCase();
    const suffix = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6).padEnd(6, 'X');
    const code = `${codePrefix}-${year}-${suffix}`;
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + Math.max(30, Number(validityDays || 365)) * 86400000).toISOString();

    const voucher = {
      code,
      initialAmount: val,
      remainingBalance: val,
      status: 'active',
      kind,
      theme: String(theme || 'anniversaire'),
      recipientName: String(recipientName || '').slice(0, 120),
      buyerName: String(buyerName || '').slice(0, 120),
      buyerEmail: String(buyerEmail || '').slice(0, 160),
      batchNote: String(batchNote || '').slice(0, 200),
      bookingId: bookingId || null,
      nonExtendable: true,
      createdAt,
      expiresAt
    };

    if (!Array.isArray(this.giftVouchers)) this.giftVouchers = [];
    this.giftVouchers.unshift(voucher);
    try {
      localStorage.setItem(VOUCHERS_STORAGE_KEY, JSON.stringify(this.giftVouchers));
      if (broadcastChannel) broadcastChannel.postMessage({ type: 'SYNC_VOUCHERS', timestamp: Date.now() });
    } catch (e) { }
    this.notify(true);
    return voucher;
  }

  generateB2bEventVouchers(bookingId, { count = 10, unitValue = 12, companyName = '', buyerEmail = '' } = {}) {
    const b = bookingId ? this.getById(bookingId) : null;
    const qty = Math.min(200, Math.max(1, Math.round(Number(count || b?.players || 10))));
    const orgName = companyName || b?.companyName || b?.customerName || 'Équipe B2B';
    const mail = buyerEmail || b?.email || '';
    const batch = [];
    for (let i = 0; i < qty; i++) {
      batch.push(this.createGiftVoucher({
        amount: unitValue,
        theme: 'entreprise',
        recipientName: `${orgName} · Invité #${i + 1}`,
        buyerName: orgName,
        buyerEmail: mail,
        kind: 'b2b_12',
        validityDays: 365,
        bookingId: bookingId || null,
        batchNote: `Batch B2B ${unitValue}€ (${bookingId || orgName})`
      }));
    }
    if (b) {
      const commLog = [...(b.communicationLog || [])];
      commLog.unshift({
        timestamp: new Date().toISOString(),
        channel: 'internal',
        type: 'b2b_vouchers_generated',
        status: 'recorded',
        detail: `${batch.length} bons cadeaux B2B (${unitValue} € chacun, non prolongeables) générés pour ${orgName}`
      });
      this.updateBooking(b.id, { b2bVoucherCodes: batch.map(v => v.code), communicationLog: commLog });
    }
    return batch;
  }

  createComparativeQuoteOption({
    customerName = 'Entreprise B2B',
    companyName = '',
    vatNumber = '',
    billingAddress = '',
    email = '',
    phone = '',
    date = '',
    timeSlot = '18:00 - 21:30',
    players = 20,
    options = [],
    notes = ''
  } = {}) {
    const normalizedOptions = (Array.isArray(options) && options.length > 0 ? options : [
      { id: 'opt_short', label: 'Option A · Formule Courte (±35 €)', unitPrice: 35, vatSplit: { games6: 18, food12: 12, drinks21: 5 } },
      { id: 'opt_dinner', label: 'Option B · Formule Dînatoire (±45 €)', unitPrice: 45, vatSplit: { games6: 18, food12: 18, drinks21: 9 } }
    ]).map((o, idx) => ({
      id: o.id || `opt_${idx + 1}`,
      label: String(o.label || `Option ${String.fromCharCode(65 + idx)}`).slice(0, 120),
      unitPrice: Math.max(0, Number(o.unitPrice || 35)),
      vatSplit: o.vatSplit || { games6: Number(o.unitPrice || 35), food12: 0, drinks21: 0 },
      description: String(o.description || '').slice(0, 240)
    }));

    const first = normalizedOptions[0];
    const pax = Math.max(1, Math.round(Number(players || 20)));
    const vatBreakdown = computeVatBreakdown(first.vatSplit, pax, []);

    return this.createQuoteOption({
      customerName,
      companyName: companyName || customerName,
      vatNumber,
      billingAddress,
      email,
      phone,
      date: date || getLocalTodayDateStr(),
      timeSlot,
      players: pax,
      billablePlayers: pax,
      packageId: first.id,
      packageName: first.label,
      unitPrice: first.unitPrice,
      vatBreakdown,
      specialNotes: notes,
      quoteOptions: normalizedOptions,
      selectedQuoteOptionIndex: 0
    });
  }

  selectComparativeQuoteOption(id, optionIndex) {
    const b = this.getById(id);
    if (!b || !Array.isArray(b.quoteOptions)) return null;
    const idx = Math.max(0, Math.min(b.quoteOptions.length - 1, Math.floor(Number(optionIndex || 0))));
    const opt = b.quoteOptions[idx];
    if (!opt) return null;
    const pax = Math.max(1, Number(b.billablePlayers || b.players || 10));
    const unitPrice = Math.max(0, Number(opt.unitPrice || 0));
    const subtotal = Math.round((pax * unitPrice + Number.EPSILON) * 100) / 100;
    const addonsTotal = Number(b.addonsTotal || 0);
    const voucherDeduction = Number(b.voucherDeduction || 0);
    const totalAmount = Math.max(0, Math.round((subtotal + addonsTotal - voucherDeduction + Number.EPSILON) * 100) / 100);
    const balanceDue = Math.max(0, Math.round((totalAmount - Number(b.depositPaid || 0) + Number.EPSILON) * 100) / 100);
    const vatBreakdown = computeVatBreakdown(opt.vatSplit || { games6: unitPrice, food12: 0, drinks21: 0 }, pax, b.addons || []);

    return this.updateBooking(id, {
      selectedQuoteOptionIndex: idx,
      packageId: opt.id,
      packageName: opt.label,
      unitPrice,
      subtotal,
      totalAmount,
      balanceDue,
      vatBreakdown
    });
  }

  getCascadeUnlockAlerts(dateStr) {
    const day = this.getDayAgendaState(dateStr);
    const unlocked = (day?.slotsList || []).filter(s => s.cascadeOpened);
    return {
      triggered: unlocked.length > 0,
      count: unlocked.length,
      slots: unlocked.map(s => s.time)
    };
  }

  listAbandonedCartDrafts() {
    try {
      const list = JSON.parse(localStorage.getItem(ABANDONED_CARTS_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  saveAbandonedCartDraft(draft = {}) {
    const email = String(draft.email || '').trim().toLowerCase();
    if (!draft.marketingOptIn || !email || !email.includes('@')) {
      return { stored: false, reason: !draft.marketingOptIn ? 'no_marketing_opt_in' : 'invalid_email' };
    }
    const existing = this.listAbandonedCartDrafts().filter(d => d.email !== email);
    const entry = {
      email,
      customerName: String(draft.customerName || '').slice(0, 100),
      universe: draft.universe || 'birthday',
      packageId: draft.packageId || '',
      date: draft.date || '',
      timeSlot: draft.timeSlot || '',
      playersCount: Number(draft.playersCount || 10),
      lang: draft.lang || 'fr',
      marketingOptIn: true,
      updatedAt: new Date().toISOString(),
      recoveredAt: null
    };
    existing.unshift(entry);
    try {
      localStorage.setItem(ABANDONED_CARTS_KEY, JSON.stringify(existing.slice(0, 100)));
    } catch { }
    return { stored: true, draft: entry };
  }

  clearAbandonedCartDraft(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return;
    const filtered = this.listAbandonedCartDrafts().filter(d => d.email !== clean);
    try {
      localStorage.setItem(ABANDONED_CARTS_KEY, JSON.stringify(filtered));
    } catch { }
  }

  getBankReviewQueue() {
    try {
      const q = JSON.parse(localStorage.getItem(BANK_QUEUE_STORAGE_KEY) || '[]');
      return Array.isArray(q) ? q : [];
    } catch {
      return [];
    }
  }

  getBankSyncLogs() {
    try {
      const l = JSON.parse(localStorage.getItem(BANK_LOG_STORAGE_KEY) || '[]');
      return Array.isArray(l) ? l : [];
    } catch {
      return [];
    }
  }

  applyBankReconciliationMatches(transactions = []) {
    const res = reconcileBankTransactions(transactions, this.bookings);
    const logs = this.getBankSyncLogs();
    const existingLogIds = new Set(logs.map(l => l.txId));

    res.matched.forEach(m => {
      if (existingLogIds.has(m.txId)) return;
      this.recordBalancePayment(m.bookingId, m.amount, 'bank_transfer_ponto');
      logs.unshift({
        txId: m.txId,
        bookingId: m.bookingId,
        amount: m.amount,
        reason: m.reason,
        timestamp: new Date().toISOString()
      });
    });

    const curQueue = this.getBankReviewQueue();
    const qMap = new Map(curQueue.map(x => [x.txId, x]));
    res.needsReview.forEach(item => {
      if (!existingLogIds.has(item.txId)) qMap.set(item.txId, item);
    });

    try {
      localStorage.setItem(BANK_LOG_STORAGE_KEY, JSON.stringify(logs.slice(0, 200)));
      localStorage.setItem(BANK_QUEUE_STORAGE_KEY, JSON.stringify(Array.from(qMap.values())));
    } catch { }
    this.notify(true);
    return res;
  }

  approveBankReviewMatch(txId, targetBookingId = null) {
    const queue = this.getBankReviewQueue();
    const item = queue.find(q => q.txId === txId);
    if (!item) return null;
    const bookingId = targetBookingId || item.suggestedBookingId;
    if (!bookingId) return null;

    const updated = this.recordBalancePayment(bookingId, item.amount, 'bank_transfer_approved');
    if (!updated) return null;

    const remaining = queue.filter(q => q.txId !== txId);
    const logs = this.getBankSyncLogs();
    logs.unshift({
      txId,
      bookingId,
      amount: item.amount,
      reason: 'manual_1click_approved',
      timestamp: new Date().toISOString()
    });
    try {
      localStorage.setItem(BANK_QUEUE_STORAGE_KEY, JSON.stringify(remaining));
      localStorage.setItem(BANK_LOG_STORAGE_KEY, JSON.stringify(logs.slice(0, 200)));
    } catch { }
    this.notify(true);
    return updated;
  }

  sendHrGuestInvites(bookingId, emailsInput = [], { mode = 'normal' } = {}) {
    const b = this.getById(bookingId);
    if (!b) return null;
    const rawEmails = Array.isArray(emailsInput)
      ? emailsInput
      : String(emailsInput || '').split(/[\s,;]+/);
    const cleanEmails = Array.from(new Set(
      rawEmails.map(e => String(e || '').trim().toLowerCase()).filter(e => e.includes('@'))
    )).slice(0, 150);

    const existing = Array.isArray(b.guestInvites) ? [...b.guestInvites] : [];
    const byEmail = new Map(existing.map(g => [String(g.email || '').toLowerCase(), g]));
    cleanEmails.forEach(email => {
      if (!byEmail.has(email)) {
        byEmail.set(email, {
          email,
          name: '',
          status: 'pending',
          dietary: 'standard',
          allergies: '',
          rsvpToken: generateAccessToken().slice(0, 12),
          invitedAt: new Date().toISOString()
        });
      }
    });
    const invites = Array.from(byEmail.values());
    const guestDietarySummary = summarizeGuestDietaries(invites);
    const commLog = [...(b.communicationLog || [])];
    commLog.unshift({
      timestamp: new Date().toISOString(),
      channel: 'email_invite',
      type: `hr_invites_${mode === 'surprise' ? 'surprise' : 'normal'}`,
      status: 'sent',
      detail: `${cleanEmails.length} invitation(s) nominative(s) générée(s) (mode ${mode === 'surprise' ? 'Surprise' : 'Normal'})`
    });
    const updated = this.updateBooking(bookingId, {
      inviteMode: mode === 'surprise' ? 'surprise' : 'normal',
      guestInvites: invites,
      guestDietarySummary,
      communicationLog: commLog
    });
    return { invites, booking: updated, summary: guestDietarySummary };
  }

  submitGuestRsvp(bookingId, { rsvpToken = '', name = '', status = 'going', dietary = 'standard', allergies = '', dob = '', marketingOptIn = false } = {}) {
    const b = this.getById(bookingId);
    if (!b) return { ok: false, reason: 'not_found' };
    const invites = Array.isArray(b.guestInvites) ? [...b.guestInvites] : [];
    const cleanTok = String(rsvpToken || '').trim();
    const idx = cleanTok ? invites.findIndex(g => g.rsvpToken === cleanTok) : -1;
    const entry = {
      email: idx !== -1 ? invites[idx].email : `guest-${invites.length + 1}@event.local`,
      rsvpToken: cleanTok || generateAccessToken().slice(0, 12),
      name: String(name || '').trim().slice(0, 100),
      status: status === 'declined' ? 'declined' : 'going',
      dietary: String(dietary || 'standard').slice(0, 40),
      allergies: String(allergies || '').trim().slice(0, 140),
      dob: marketingOptIn && dob ? String(dob).slice(0, 10) : '',
      marketingOptIn: Boolean(marketingOptIn),
      respondedAt: new Date().toISOString()
    };
    if (idx !== -1) invites[idx] = { ...invites[idx], ...entry };
    else invites.push(entry);

    const summary = summarizeGuestDietaries(invites);
    const updated = this.updateBooking(bookingId, {
      guestInvites: invites,
      guestDietarySummary: summary
    });
    return { ok: true, summary, booking: updated };
  }

  submitEventReview(bookingId, { rating = 5, comment = '' } = {}) {
    const b = this.getById(bookingId);
    if (!b) return null;
    const stars = Math.min(5, Math.max(1, Math.round(Number(rating || 5))));
    const review = {
      rating: stars,
      comment: String(comment || '').trim().slice(0, 500),
      feedbackType: stars <= 4 ? 'internal_followup' : 'public_eligible',
      submittedAt: new Date().toISOString()
    };
    const commLog = [...(b.communicationLog || [])];
    commLog.unshift({
      timestamp: review.submittedAt,
      channel: 'portal_review',
      type: 'l1_satisfaction_review',
      status: review.feedbackType,
      detail: `Avis client L+1 : ${stars}/5 étoiles${review.comment ? ` — "${review.comment.slice(0, 80)}"` : ''}`
    });
    this.updateBooking(bookingId, { clientReview: review, communicationLog: commLog });
    return review;
  }

  getCompanyPortalHistory(booking) {
    if (!booking) return [];
    const targetVat = String(booking.vatNumber || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const targetComp = String(booking.companyName || '').trim().toLowerCase();
    const targetMail = String(booking.email || '').trim().toLowerCase();
    return this.bookings
      .filter(item => {
        if (!item || item.gdprAnonymized || item.isCreditNote) return false;
        const itemVat = String(item.vatNumber || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
        const itemComp = String(item.companyName || '').trim().toLowerCase();
        const itemMail = String(item.email || '').trim().toLowerCase();
        return (targetVat && itemVat === targetVat) || (targetComp && itemComp === targetComp) || (targetMail && itemMail === targetMail);
      })
      .sort((a, c) => String(c.date || '').localeCompare(String(a.date || '')));
  }

  listStaffShifts() {
    try {
      const list = JSON.parse(localStorage.getItem(STAFF_SHIFTS_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  saveStaffShift(shiftData = {}) {
    const contractType = ['student', 'flexi', 'cdi'].includes(shiftData.contractType) ? shiftData.contractType : 'student';
    const shift = {
      id: shiftData.id || `SH-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      staffName: String(shiftData.staffName || 'Équipier').trim().slice(0, 100),
      role: String(shiftData.role || 'Animateur').trim().slice(0, 100),
      date: String(shiftData.date || getLocalTodayDateStr()).slice(0, 10),
      startTime: String(shiftData.startTime || '13:30').slice(0, 5),
      endTime: String(shiftData.endTime || '18:30').slice(0, 5),
      contractType,
      hourlyRate: Math.max(0, Number(shiftData.hourlyRate || 14.5)),
      dimonaReminderRequired: contractType === 'student' || contractType === 'flexi',
      createdAt: new Date().toISOString()
    };
    const all = this.listStaffShifts().filter(x => x.id !== shift.id);
    all.unshift(shift);
    try { localStorage.setItem(STAFF_SHIFTS_KEY, JSON.stringify(all)); } catch { }
    this.notify(true);
    return shift;
  }

  deleteStaffShift(shiftId) {
    const next = this.listStaffShifts().filter(x => x.id !== shiftId);
    try { localStorage.setItem(STAFF_SHIFTS_KEY, JSON.stringify(next)); } catch { }
    this.notify(true);
  }

  listCampaignLogs() {
    try {
      const list = JSON.parse(localStorage.getItem(CAMPAIGNS_LOG_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  recordCampaignSend({ templateId, subject = '', recipientCount = 0, regionFilter = 'all', formulaFilter = 'all' } = {}) {
    const entry = {
      id: `CMP-${Date.now()}`,
      templateId: String(templateId || 'custom'),
      subject: String(subject || '').slice(0, 160),
      recipientCount: Number(recipientCount || 0),
      regionFilter,
      formulaFilter,
      sentAt: new Date().toISOString()
    };
    const logs = this.listCampaignLogs();
    logs.unshift(entry);
    try { localStorage.setItem(CAMPAIGNS_LOG_KEY, JSON.stringify(logs.slice(0, 100))); } catch { }
    return entry;
  }

  getDayAgendaState(dateStr) {
    const cfg = this.getAgendaConfig();
    const dayOverride = (cfg.dates && cfg.dates[dateStr]) || {};
    const cascadeAfter16 = dayOverride.cascadeAfter16 !== undefined ? dayOverride.cascadeAfter16 : true;
    const cascadeThreshold = dayOverride.cascadeThreshold || cfg.cascadeDefaultThreshold || 3;
    const closedDay = !!dayOverride.closedDay;

    // Bookings on this date (including active quote options and expired options for display)
    const dayBookings = this.bookings.filter(b => b.date === dateStr && b.status !== 'cancelled');
    const remoteDay = this._remoteAvailabilityByDate?.get(dateStr) || null;

    const slotsMap = {};
    ALL_HALF_HOUR_SLOTS.forEach(timeStr => {
      const def = this.getDefaultSlotState(dateStr, timeStr);
      const ov = (dayOverride.slots && dayOverride.slots[timeStr]) || {};
      const places = Array.isArray(ov.places) && ov.places.length === 5 ? [...ov.places] : [...def.places];
      const categories = {
        ...def.categories,
        ...(ov.categories || {})
      };
      const open = closedDay ? false : (ov.open !== undefined ? !!ov.open : def.open);

      // Find bookings starting on this 30-min slot
      const slotBookings = dayBookings.filter(b => {
        const bStart = b.startTime || (b.timeSlot ? b.timeSlot.split(' - ')[0].trim() : '14:00');
        return bStart === timeStr;
      });

      const activeBookings = slotBookings.filter(b => b.status !== 'option_expired');
      const expiredOptions = slotBookings.filter(b => b.status === 'option_expired');
      const remoteSlot = remoteDay && remoteDay[timeStr] ? remoteDay[timeStr] : null;

      const activePlacesCount = open ? places.filter(Boolean).length : 0;
      const occupiedPlacesCount = Math.max(activeBookings.length, Number(remoteSlot?.occupiedCount || 0));
      const remainingPlacesCount = Math.max(0, activePlacesCount - occupiedPlacesCount);

      const hasTeamBuilding = activeBookings.some(b =>
        b.category === 'teambuilding' || b.universe === 'teambuilding' || b.agendaCategory === 'teambuilding' || b.isCorporate
      ) || Boolean(remoteSlot?.hasTeamBuilding);
      const birthdayCount = Math.max(
        activeBookings.filter(b =>
          b.category === 'birthday' || b.universe === 'birthday' || b.agendaCategory === 'birthday'
        ).length,
        Number(remoteSlot?.birthdayCount || 0)
      );

      slotsMap[timeStr] = {
        time: timeStr,
        isHalfHour: def.isHalfHour,
        open,
        places,
        categories,
        activePlacesCount,
        occupiedPlacesCount,
        remainingPlacesCount,
        bookings: activeBookings,
        expiredOptions,
        hasTeamBuilding,
        birthdayCount,
        cascadeOpened: false
      };
    });

    // Apply automatic Cascade Opening after 16:00 for birthdays if enabled
    if (cascadeAfter16 && !closedDay) {
      const daytimeFullHours = ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'];
      const totalDaytimeBirthdays = daytimeFullHours.reduce((sum, t) => sum + (slotsMap[t]?.birthdayCount || 0), 0);
      const slot16Full = (slotsMap['16:00']?.birthdayCount || 0) >= cascadeThreshold || totalDaytimeBirthdays >= cascadeThreshold * 2;

      const lateHours = ['17:00', '18:00', '19:00', '20:00'];
      let prevTriggered = slot16Full;
      lateHours.forEach(lh => {
        const ov = (dayOverride.slots && dayOverride.slots[lh]) || {};
        const explicitlyClosed = ov.categories && ov.categories.birthday === false;
        if (prevTriggered && !explicitlyClosed && slotsMap[lh]) {
          slotsMap[lh].open = true;
          slotsMap[lh].categories.birthday = true;
          slotsMap[lh].cascadeOpened = true;
          slotsMap[lh].activePlacesCount = slotsMap[lh].places.filter(Boolean).length;
          slotsMap[lh].remainingPlacesCount = Math.max(0, slotsMap[lh].activePlacesCount - slotsMap[lh].occupiedPlacesCount);
        }
        prevTriggered = (slotsMap[lh]?.birthdayCount || 0) >= cascadeThreshold;
      });
    }

    return {
      date: dateStr,
      closedDay,
      cascadeAfter16,
      cascadeThreshold,
      slots: slotsMap,
      slotsList: ALL_HALF_HOUR_SLOTS.map(t => slotsMap[t])
    };
  }

  // Toggle a single place (0..4) on a 30-min slot
  toggleSlotPlace(dateStr, timeStr, placeIndex) {
    const cfg = this.getAgendaConfig();
    if (!cfg.dates[dateStr]) cfg.dates[dateStr] = { slots: {} };
    if (!cfg.dates[dateStr].slots) cfg.dates[dateStr].slots = {};

    const currentDay = this.getDayAgendaState(dateStr);
    const slotState = currentDay.slots[timeStr] || this.getDefaultSlotState(dateStr, timeStr);
    const nextPlaces = [...slotState.places];
    nextPlaces[placeIndex] = !nextPlaces[placeIndex];

    const anyActive = nextPlaces.some(Boolean);
    cfg.dates[dateStr].slots[timeStr] = {
      ...(cfg.dates[dateStr].slots[timeStr] || {}),
      open: anyActive ? true : slotState.open,
      places: nextPlaces,
      categories: { ...slotState.categories }
    };
    this.saveAgendaConfig(cfg);
    return this.getDayAgendaState(dateStr).slots[timeStr];
  }

  // Open or close an entire 30-min slot (e.g. opening 10:30 or blocking 14:00)
  toggleSlotOpen(dateStr, timeStr, forceState = null) {
    const cfg = this.getAgendaConfig();
    if (!cfg.dates[dateStr]) cfg.dates[dateStr] = { slots: {} };
    if (!cfg.dates[dateStr].slots) cfg.dates[dateStr].slots = {};

    const currentDay = this.getDayAgendaState(dateStr);
    const slotState = currentDay.slots[timeStr] || this.getDefaultSlotState(dateStr, timeStr);
    const nextOpen = forceState !== null ? !!forceState : !slotState.open;

    // When opening a closed half-hour slot, enable all 4 default categories and 4 default places
    const nextCategories = nextOpen
      ? { birthday: true, teambuilding: true, small_group: true, large_group: true, ...(cfg.dates[dateStr].slots[timeStr]?.categories || {}) }
      : { ...slotState.categories };

    cfg.dates[dateStr].slots[timeStr] = {
      ...(cfg.dates[dateStr].slots[timeStr] || {}),
      open: nextOpen,
      places: [...slotState.places],
      categories: nextCategories
    };
    this.saveAgendaConfig(cfg);
    return this.getDayAgendaState(dateStr).slots[timeStr];
  }

  // Toggle a category ('birthday' | 'teambuilding' | 'small_group' | 'large_group') on a specific 30-min slot
  toggleSlotCategory(dateStr, timeStr, categoryKey, forceState = null) {
    const cfg = this.getAgendaConfig();
    if (!cfg.dates[dateStr]) cfg.dates[dateStr] = { slots: {} };
    if (!cfg.dates[dateStr].slots) cfg.dates[dateStr].slots = {};

    const currentDay = this.getDayAgendaState(dateStr);
    const slotState = currentDay.slots[timeStr] || this.getDefaultSlotState(dateStr, timeStr);
    const currentVal = !!slotState.categories[categoryKey];
    const nextVal = forceState !== null ? !!forceState : !currentVal;

    cfg.dates[dateStr].slots[timeStr] = {
      ...(cfg.dates[dateStr].slots[timeStr] || {}),
      open: nextVal ? true : slotState.open,
      places: [...slotState.places],
      categories: {
        ...slotState.categories,
        [categoryKey]: nextVal
      }
    };
    this.saveAgendaConfig(cfg);
    return this.getDayAgendaState(dateStr).slots[timeStr];
  }

  // Bulk toggle a category or slot state across an entire day or time range
  setDayCategoryBulk(dateStr, categoryKey, enabled, startHour = '07:00', endHour = '22:00') {
    const cfg = this.getAgendaConfig();
    if (!cfg.dates[dateStr]) cfg.dates[dateStr] = { slots: {} };
    if (!cfg.dates[dateStr].slots) cfg.dates[dateStr].slots = {};

    const currentDay = this.getDayAgendaState(dateStr);
    ALL_HALF_HOUR_SLOTS.forEach(timeStr => {
      if (timeStr >= startHour && timeStr <= endHour) {
        const st = currentDay.slots[timeStr];
        if (categoryKey === 'all') {
          cfg.dates[dateStr].slots[timeStr] = {
            ...(cfg.dates[dateStr].slots[timeStr] || {}),
            open: enabled,
            places: [...st.places],
            categories: {
              birthday: enabled,
              teambuilding: enabled,
              small_group: enabled,
              large_group: enabled
            }
          };
        } else {
          cfg.dates[dateStr].slots[timeStr] = {
            ...(cfg.dates[dateStr].slots[timeStr] || {}),
            open: enabled ? true : st.open,
            places: [...st.places],
            categories: {
              ...st.categories,
              [categoryKey]: enabled
            }
          };
        }
      }
    });
    this.saveAgendaConfig(cfg);
  }

  toggleDayCascade(dateStr) {
    const cfg = this.getAgendaConfig();
    if (!cfg.dates[dateStr]) cfg.dates[dateStr] = { slots: {} };
    const current = cfg.dates[dateStr].cascadeAfter16 !== undefined ? cfg.dates[dateStr].cascadeAfter16 : true;
    cfg.dates[dateStr].cascadeAfter16 = !current;
    this.saveAgendaConfig(cfg);
    return cfg.dates[dateStr].cascadeAfter16;
  }

  // Vacation mode: block/unblock a group of formulas ('dinner' or 'short') over a date range
  addVacationBlock({ groupType = 'dinner', startDate, endDate, label = 'Mode Vacances (Formules dînatoires bloquées)' }) {
    const cfg = this.getAgendaConfig();
    cfg.vacationBlocks = cfg.vacationBlocks || [];
    const block = {
      id: 'vac_' + Date.now(),
      groupType,
      startDate,
      endDate,
      label
    };
    cfg.vacationBlocks.push(block);
    this.saveAgendaConfig(cfg);
    return block;
  }

  removeVacationBlock(blockId) {
    const cfg = this.getAgendaConfig();
    cfg.vacationBlocks = (cfg.vacationBlocks || []).filter(b => b.id !== blockId);
    this.saveAgendaConfig(cfg);
  }

  isFormulaGroupBlockedOnDate(groupType, dateStr) {
    if (!groupType || !dateStr) return false;
    const cfg = this.getAgendaConfig();
    return (cfg.vacationBlocks || []).some(b =>
      b.groupType === groupType && dateStr >= b.startDate && dateStr <= b.endDate
    );
  }

  // Check if a weekday slot has a Team Building (no children allowed on weekday slot with Team Building)
  hasWeekdayTeamBuildingConflict(dateStr, startTime) {
    if (!dateStr || !startTime) return false;
    const d = new Date(dateStr + 'T12:00:00');
    const day = d.getDay();
    const isWeekday = day >= 1 && day <= 5;
    if (!isWeekday) return false;

    const dayState = this.getDayAgendaState(dateStr);
    const slot = dayState.slots[startTime];
    return !!(slot && slot.hasTeamBuilding);
  }

  _parseClockToMins(clockStr, fallback = null) {
    const clean = String(clockStr || '').trim();
    const m = /^(\d{1,2}):(\d{2})$/.exec(clean);
    if (!m) return fallback;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  _getBookingDurationMinutes(b, fallback = 120) {
    if (!b) return fallback;
    if (Number(b.durationMinutes) > 0) return Number(b.durationMinutes);
    let sTime = b.startTime;
    let eTime = b.endTime;
    if ((!sTime || !eTime) && b.timeSlot) {
      const parts = String(b.timeSlot).split(' - ');
      sTime = sTime || parts[0]?.trim();
      eTime = eTime || parts[1]?.trim();
    }
    const sMins = this._parseClockToMins(sTime, null);
    const eMins = this._parseClockToMins(eTime, null);
    if (sMins !== null && eMins !== null && eMins > sMins) return eMins - sMins;
    return fallback;
  }

  // Move booking to another slot / resource (Drag & Drop in Agenda & Floorplan)
  moveBookingToSlot(bookingId, newDate, newStartTime, durationOrOpts = 120) {
    const b = this.getById(bookingId);
    if (!b) return null;
    const opts = (durationOrOpts && typeof durationOrOpts === 'object')
      ? durationOrOpts
      : { durationMinutes: Number(durationOrOpts) || 120 };

    const targetDate = newDate || b.date;
    const startClock = newStartTime || b.startTime || (b.timeSlot ? b.timeSlot.split(' - ')[0].trim() : '14:00');
    const [h, m] = startClock.split(':').map(Number);
    const durMins = this._getBookingDurationMinutes(b, opts.durationMinutes || 120);
    const totalEndMins = h * 60 + m + durMins;
    const endH = String(Math.floor(totalEndMins / 60) % 24).padStart(2, '0');
    const endM = String(totalEndMins % 60).padStart(2, '0');
    const newEndTime = `${endH}:${endM}`;

    this._lastTimelineMove = {
      bookingId: b.id,
      prev: {
        date: b.date,
        startTime: b.startTime || (b.timeSlot ? b.timeSlot.split(' - ')[0].trim() : '14:00'),
        endTime: b.endTime || '',
        timeSlot: b.timeSlot || '',
        durationMinutes: b.durationMinutes,
        arena: b.arena || 'jungle',
        tableNumber: b.tableNumber || 1,
        addons: Array.isArray(b.addons) ? JSON.parse(JSON.stringify(b.addons)) : []
      }
    };

    if (opts.activatePlaceIdx !== undefined && opts.activatePlaceIdx !== null) {
      const slotInfo = this.getDayAgendaState(targetDate).slots[startClock];
      if (!slotInfo || !slotInfo.open || !slotInfo.places?.[opts.activatePlaceIdx]) {
        this.toggleSlotPlace(targetDate, startClock, opts.activatePlaceIdx);
      }
    }

    const patch = {
      date: targetDate,
      startTime: startClock,
      endTime: newEndTime,
      timeSlot: `${startClock} - ${newEndTime}`,
      durationMinutes: durMins
    };
    if (opts.arena) patch.arena = opts.arena;
    if (opts.tableNumber != null && !isNaN(Number(opts.tableNumber))) patch.tableNumber = Number(opts.tableNumber);
    if (Array.isArray(opts.addons)) patch.addons = opts.addons;

    return this.updateBooking(bookingId, patch);
  }

  undoLastTimelineMove() {
    if (!this._lastTimelineMove) return null;
    const { bookingId, prev } = this._lastTimelineMove;
    this._lastTimelineMove = null;
    return this.updateBooking(bookingId, prev);
  }

  getArenaEquipmentConfig() {
    let raw = {};
    try {
      raw = JSON.parse(localStorage.getItem('laser_magic_arena_equipment') || '{}') || {};
    } catch { raw = {}; }
    const baseJungle = 22;
    const basePrison = 22;
    const maintenanceJungle = Math.max(0, Math.min(baseJungle, Number(raw.maintenanceJungle || 0)));
    const maintenancePrison = Math.max(0, Math.min(basePrison, Number(raw.maintenancePrison || 0)));
    const jungleMax = Math.max(0, baseJungle - maintenanceJungle);
    const prisonMax = Math.max(0, basePrison - maintenancePrison);
    return {
      baseJungle,
      basePrison,
      maintenanceJungle,
      maintenancePrison,
      jungleMax,
      prisonMax,
      totalMax: jungleMax + prisonMax
    };
  }

  setArenaVestsInMaintenance({ jungle, prison } = {}) {
    const cur = this.getArenaEquipmentConfig();
    const next = {
      maintenanceJungle: jungle !== undefined ? Math.max(0, Math.min(22, Number(jungle) || 0)) : cur.maintenanceJungle,
      maintenancePrison: prison !== undefined ? Math.max(0, Math.min(22, Number(prison) || 0)) : cur.maintenancePrison,
      updatedAt: new Date().toISOString()
    };
    try { localStorage.setItem('laser_magic_arena_equipment', JSON.stringify(next)); } catch {}
    this.notify(false);
    return this.getArenaEquipmentConfig();
  }

  canDropBookingOnTarget(bookingId, targetDate, targetTime, opts = {}) {
    const b = this.getById(bookingId);
    if (!b) return { allowed: false, reason: 'Dossier introuvable.' };
    const dateStr = targetDate || b.date;
    const timeStr = (targetTime || b.startTime || '14:00').split(' - ')[0].trim();
    const eq = this.getArenaEquipmentConfig();
    const targetArena = opts.targetArena || null;

    // Weekday Team Building vs Kids conflict
    const isKidsBooking = Boolean(b.category === 'birthday' || b.universe === 'birthday' || b.childName);
    if (isKidsBooking && this.hasWeekdayTeamBuildingConflict(dateStr, timeStr)) {
      return {
        allowed: false,
        reason: `Conflit Team Building en semaine sur ${timeStr} (0 enfant autorisé).`
      };
    }

    if (targetArena === 'jungle' || targetArena === 'prison' || targetArena === 'combined') {
      const dropStartMins = this._parseClockToMins(timeStr, 14 * 60);
      const dropEndMins = dropStartMins + this._getBookingDurationMinutes(b, 120);

      const overlappingOthers = this.bookings.filter(other => {
        if (!other || other.id === b.id) return false;
        if (other.date !== dateStr || other.status === 'cancelled' || other.status === 'option_expired') return false;
        const oStart = other.startTime || (other.timeSlot ? other.timeSlot.split(' - ')[0].trim() : '14:00');
        const oStartMins = this._parseClockToMins(oStart, 14 * 60);
        const oEndMins = oStartMins + this._getBookingDurationMinutes(other, 120);
        if (!(oStartMins < dropEndMins && oEndMins > dropStartMins)) return false;
        const oArena = (other.arena || 'jungle').toLowerCase();
        if (targetArena === 'combined') return true;
        return oArena === targetArena || oArena === 'combined' || oArena === 'fusion';
      });
      const occupiedPlayers = overlappingOthers.reduce((s, o) => s + Number(o.players || 0), 0);
      const players = Number(b.players || 0);
      const arenaCap = targetArena === 'jungle' ? eq.jungleMax : (targetArena === 'prison' ? eq.prisonMax : eq.totalMax);
      if (occupiedPlayers + players > arenaCap) {
        // Only auto-upgrade to Mode Fusion when the dragged group itself exceeds a single arena capacity (> 22p)
        if (targetArena !== 'combined' && players > arenaCap && occupiedPlayers + players <= eq.totalMax) {
          return {
            allowed: true,
            upgradeToCombined: true,
            arenaUsed: occupiedPlayers + players,
            arenaMax: arenaCap,
            warning: `Groupe > ${arenaCap}p — bascule automatique en Mode Fusion (${eq.totalMax}p).`
          };
        }
        return {
          allowed: false,
          arenaUsed: occupiedPlayers,
          arenaMax: arenaCap,
          reason: `Capacité ${targetArena} saturée sur ${timeStr} (${occupiedPlayers}+${players}/${arenaCap} gilets).`
        };
      }
      return { allowed: true, arenaUsed: occupiedPlayers + players, arenaMax: arenaCap };
    }

    return { allowed: true, arenaUsed: Number(b.players || 0), arenaMax: eq.totalMax };
  }

  // Atomic Sequential Belgian Fiscal Counter (AR n°1 Art. 5 — Never collides on || 42)
  getNextFiscalNumber(type = 'invoice') {
    const year = new Date().getFullYear();
    const prefix = type === 'credit_note' ? `NC-${year}-` : `FAC-${year}-`;
    const prop = type === 'credit_note' ? 'creditNoteNumber' : 'invoiceNumber';
    let maxSeq = 0;

    try {
      const saved = JSON.parse(localStorage.getItem(FISCAL_COUNTERS_KEY) || '{}');
      const key = `${type}_${year}`;
      if (saved[key]) maxSeq = Math.max(maxSeq, Number(saved[key]) || 0);
    } catch (e) { }

    (this.bookings || []).forEach(b => {
      const val = String(b[prop] || '');
      if (val.startsWith(prefix)) {
        const seq = parseInt(val.slice(prefix.length), 10);
        if (!isNaN(seq)) maxSeq = Math.max(maxSeq, seq);
      }
    });

    const nextSeq = maxSeq + 1;
    try {
      const saved = JSON.parse(localStorage.getItem(FISCAL_COUNTERS_KEY) || '{}');
      saved[`${type}_${year}`] = nextSeq;
      localStorage.setItem(FISCAL_COUNTERS_KEY, JSON.stringify(saved));
    } catch (e) { }

    return `${prefix}${String(nextSeq).padStart(4, '0')}`;
  }

  issueInvoiceForBooking(id) {
    const b = this.getById(id);
    if (!b) return null;
    if (b.invoiceNumber) return b;
    const invoiceNumber = this.getNextFiscalNumber('invoice');
    const structComm = b.structuredComm || generateStructuredCommunication(b.orderNumber || Math.floor(100 + Math.random() * 899));
    return this.updateBooking(id, {
      invoiceNumber,
      invoiceIssuedAt: new Date().toISOString(),
      fiscalLocked: true,
      fiscalLockedAt: new Date().toISOString(),
      structuredComm: structComm,
      peppolStatus: b.peppolStatus || 'pending'
    });
  }

  isBookingFiscalLocked(bookingOrId) {
    const b = typeof bookingOrId === 'string' ? this.getById(bookingOrId) : bookingOrId;
    return Boolean(b && (b.fiscalLocked || b.invoiceNumber));
  }

  findBookingByQrOrCode(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return null;
    let extractedId = raw;
    if (raw.includes('?')) {
      try {
        const q = raw.slice(raw.indexOf('?'));
        const params = new URLSearchParams(q);
        extractedId = params.get('booking') || params.get('id') || extractedId;
      } catch {}
    } else if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        extractedId = parsed.bookingId || parsed.id || parsed.orderCode || extractedId;
      } catch {}
    }
    const clean = String(extractedId).trim().toLowerCase();
    const digitsOnly = clean.replace(/\D/g, '');
    return this.bookings.find(b =>
      String(b.id || '').toLowerCase() === clean ||
      String(b.orderCode || '').toLowerCase() === clean ||
      (digitsOnly && String(b.orderNumber || '') === String(Number(digitsOnly)))
    ) || null;
  }

  updateOperationalStage(bookingId, stage) {
    const allowedStages = ['confirmed', 'arrived', 'briefing', 'in_game', 'snack_table', 'posgard_settled'];
    const cleanStage = allowedStages.includes(stage) ? stage : 'arrived';
    const b = this.getById(bookingId);
    if (!b) return null;
    const nowIso = new Date().toISOString();
    const patch = {
      operationalStage: cleanStage,
      operationalUpdatedAt: nowIso
    };
    if (cleanStage === 'arrived' && !b.checkedInAt) patch.checkedInAt = nowIso;
    if (cleanStage === 'briefing' && b.status === 'confirmed') patch.status = 'in_progress';
    if (cleanStage === 'in_game') patch.status = 'in_progress';
    if (cleanStage === 'posgard_settled') {
      patch.status = 'completed';
      patch.posgardPaid = true;
    }
    const log = Array.isArray(b.communicationLog) ? [...b.communicationLog] : [];
    log.unshift({
      timestamp: nowIso,
      channel: 'reception_ops',
      detail: `Check-in / statut salle mis à jour : ${cleanStage}`
    });
    patch.communicationLog = log;
    return this.updateBooking(bookingId, patch);
  }

  recordConsentAuditEntry(bookingId, action, meta = {}) {
    const b = this.getById(bookingId);
    if (!b) return null;
    const auditLog = Array.isArray(b.legalAuditLog) ? [...b.legalAuditLog] : [];
    const entry = {
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestampUtc: new Date().toISOString(),
      action: String(action || 'consent_event'),
      actor: String(meta.actor || 'client_or_staff'),
      documentVersion: String(meta.documentVersion || 'CGV-BE-2026.1'),
      digest: String(meta.digest || ''),
      detail: String(meta.detail || '')
    };
    auditLog.unshift(entry);
    return this.updateBooking(bookingId, { legalAuditLog: auditLog });
  }

  anonymizeBookingGdpr(bookingId, meta = {}) {
    const b = this.getById(bookingId);
    if (!b) return null;
    const nowIso = new Date().toISOString();
    const auditLog = Array.isArray(b.legalAuditLog) ? [...b.legalAuditLog] : [];
    auditLog.unshift({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestampUtc: nowIso,
      action: 'gdpr_auto_anonymized',
      actor: String(meta.actor || 'retention_policy'),
      documentVersion: 'CGV-BE-2026.1',
      detail: String(meta.reason || 'Anonymisation RGPD Art. 17 / Politique de rétention')
    });
    return this.updateBooking(bookingId, {
      customerName: 'Client Anonymisé (RGPD Art. 17)',
      phone: '',
      email: '',
      childName: '',
      childAge: null,
      childBirthDate: '',
      specialNotes: '',
      dietaryRegimes: { vegetarianCount: 0, halalPercent: 0, allergies: '' },
      teams: { red: [], blue: [] },
      marketingOptIn: false,
      marketingUnsubscribedAt: nowIso,
      gdprAnonymized: true,
      gdprSensitivePurgedAt: nowIso,
      legalAuditLog: auditLog
    });
  }

  getCancellationRules() {
    const cfg = this.getAgendaConfig();
    return {
      reinforcedBareme: Boolean(cfg.cancellationRules?.reinforcedBareme),
      b2bHoursFull: Number(cfg.cancellationRules?.b2bHoursFull ?? 72),
      b2bHoursPartial: Number(cfg.cancellationRules?.b2bHoursPartial ?? 168),
      b2bLargeGroupThreshold: Number(cfg.cancellationRules?.b2bLargeGroupThreshold ?? 60),
      b2bLargeGroupHours: Number(cfg.cancellationRules?.b2bLargeGroupHours ?? 336),
      reinforcedRate: Number(cfg.cancellationRules?.reinforcedRate ?? 0.8),
      ...(cfg.cancellationRules || {})
    };
  }

  saveCancellationRules(rules = {}) {
    const cfg = this.getAgendaConfig();
    cfg.cancellationRules = { ...this.getCancellationRules(), ...rules };
    this.saveAgendaConfig(cfg);
    return cfg.cancellationRules;
  }

  evaluateCancellationFee(id, { hoursBefore = 0, cancelledByVenue = false } = {}) {
    const b = this.getById(id);
    if (!b) return null;
    const rules = this.getCancellationRules();
    return computeCancellationFee({
      isCorporate: Boolean(b.isCorporate || b.universe === 'teambuilding' || b.category === 'teambuilding'),
      players: Number(b.players || 10),
      totalAmount: Number(b.totalAmount || 0),
      hoursBefore,
      depositPaid: Number(b.depositPaid || 0),
      cancelledByVenue,
      reinforcedBareme: Boolean(b.reinforcedBareme ?? rules.reinforcedBareme)
    });
  }

  submitPoNumber(id, poNumber, source = 'client_portal') {
    const b = this.getById(id);
    if (!b) return null;
    const cleanPo = String(poNumber || '').trim().slice(0, 80);
    const nowIso = new Date().toISOString();
    const commLog = [...(b.communicationLog || [])];
    commLog.unshift({
      timestamp: nowIso,
      channel: source,
      type: 'po_submitted',
      status: 'recorded',
      detail: cleanPo ? `Bon de commande (PO) encodé : ${cleanPo}` : 'Référence PO effacée'
    });
    return this.updateBooking(id, {
      poNumber: cleanPo,
      poSubmittedAt: nowIso,
      communicationLog: commLog
    });
  }

  acceptQuoteOption(id, signatureData = {}) {
    const b = this.getById(id);
    if (!b) return { ok: false, reason: 'not_found' };
    const hasExplicitSignerPayload = Boolean(
      signatureData && (Object.prototype.hasOwnProperty.call(signatureData, 'signerName') || Object.prototype.hasOwnProperty.call(signatureData, 'signerRole'))
    );
    const cleanName = String(signatureData?.signerName ?? signatureData?.signedBy ?? b.customerName ?? '').trim().slice(0, 120);
    const cleanRole = hasExplicitSignerPayload
      ? String(signatureData?.signerRole ?? signatureData?.role ?? '').trim().slice(0, 100)
      : String(signatureData?.role || b.contactRole || 'Direction / RH').trim().slice(0, 100);
    if (!cleanName || !cleanRole) {
      return { ok: false, reason: 'missing_signer_details' };
    }
    const nowIso = new Date().toISOString();
    const cfg = this.getAgendaConfig();
    const eventMs = b.date ? new Date(`${b.date}T12:00:00`).getTime() : Date.now() + 30 * 86400000;
    const daysBefore = Math.max(0, Math.round((eventMs - Date.now()) / 86400000));
    const schedule = computeB2bPaymentSchedule({
      totalAmount: b.totalAmount || 0,
      daysBefore,
      paymentMethod: b.paymentMethod || 'invoice',
      onsiteDepositThresholdEur: cfg.onsiteDepositThresholdEur ?? 750,
      b2bDepositDaysThreshold: cfg.b2bDepositDaysThreshold ?? 30,
      b2bDepositGroupThreshold: cfg.b2bDepositGroupThreshold ?? 30,
      players: b.players || 10
    });
    const invoiceNum = b.invoiceNumber || this.getNextFiscalNumber('invoice');
    const structComm = b.structuredComm || generateStructuredCommunication(b.orderNumber || Math.floor(100 + Math.random() * 899));
    const commLog = [...(b.communicationLog || [])];
    commLog.unshift({
      timestamp: nowIso,
      channel: 'client_portal',
      type: 'quote_bon_pour_accord',
      status: 'confirmed',
      detail: `Bon pour accord électronique signé par ${cleanName} (${cleanRole}) · Échéancier : ${schedule.mode}`
    });
    const updated = this.updateBooking(id, {
      status: 'confirmed',
      quoteAcceptedAt: nowIso,
      quoteAcceptedBy: cleanName,
      quoteAcceptedRole: cleanRole,
      clientConfirmedAt: b.clientConfirmedAt || nowIso,
      optionExpiresAt: null,
      electronicSignature: {
        signedBy: cleanName,
        role: cleanRole,
        signedAt: nowIso,
        bonPourAccord: true,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : '',
        snapshotTotalTvac: b.totalAmount,
        snapshotPlayers: b.billablePlayers || b.players,
        snapshotQuoteNumber: b.quoteNumber || null
      },
      invoiceNumber: invoiceNum,
      invoiceIssuedAt: b.invoiceIssuedAt || nowIso,
      structuredComm: structComm,
      peppolStatus: b.peppolStatus || 'pending',
      b2bPaymentSchedule: schedule,
      b2bDepositDue: schedule.depositDue,
      communicationLog: commLog
    });
    this.dispatchWebhook('booking.quote_accepted', updated);
    return { ...updated, ok: true, booking: updated, schedule };
  }

  // Section 5.3: Belgian legal post-invoice adjustment (Credit Note on old invoice + new replacement FAC)
  applyPostInvoiceAdjustment(id, newPlayers, reason = '') {
    const b = this.getById(id);
    if (!b) return { ok: false, reason: 'not_found' };
    const issuedInv = b.invoiceNumber || this.issueInvoiceForBooking(id)?.invoiceNumber;
    const nextPlayers = Math.max(1, Math.round(Number(newPlayers || b.players || 10)));
    const pkg = this.findPackageById?.(b.packageId);
    const minP = Number(pkg?.minPlayers || b.minPlayers || 1);
    const billablePlayers = Math.max(minP, nextPlayers);
    const unitPrice = Number(b.unitPrice || pkg?.price || 26);
    const newSubtotal = Math.round((billablePlayers * unitPrice + Number.EPSILON) * 100) / 100;

    const updatedAddons = (Array.isArray(b.addons) ? b.addons : []).map(a => {
      if (!a || a.id === 'arcade' || a.id === 'photobooth' || a.id === 'dj' || a.id === 'playing_parents') return a;
      const tot = Math.round((billablePlayers * Number(a.unitPrice || 0) + Number.EPSILON) * 100) / 100;
      return { ...a, qty: billablePlayers, total: tot };
    });
    const addonsTotal = updatedAddons.reduce((s, a) => s + Number(a?.total || 0), 0);
    const barTabTotal = Number(b.barTabTotal || 0);
    const voucherDeduction = Number(b.voucherDeduction || 0);
    const newTotal = Math.max(0, Math.round((newSubtotal + addonsTotal + barTabTotal - voucherDeduction + Number.EPSILON) * 100) / 100);
    const newBalance = Math.max(0, Math.round((newTotal - Number(b.depositPaid || 0) + Number.EPSILON) * 100) / 100);

    const creditNoteNumber = this.getNextFiscalNumber('credit_note');
    const newInvoiceNumber = this.getNextFiscalNumber('invoice');
    const nowIso = new Date().toISOString();
    const revisions = [...(b.fiscalRevisions || [])];
    revisions.push({
      revisedAt: nowIso,
      cancelledInvoice: issuedInv,
      creditNoteNumber,
      replacementInvoice: newInvoiceNumber,
      previousPlayers: b.players,
      newPlayers: nextPlayers,
      previousTotal: b.totalAmount,
      newTotal,
      reason: String(reason || 'Ajustement post-facturation').slice(0, 200)
    });

    const commLog = [...(b.communicationLog || [])];
    commLog.unshift({
      timestamp: nowIso,
      channel: 'internal_legal',
      type: 'post_invoice_nc_fac',
      status: 'recorded',
      detail: `Ajustement post-facture (${nextPlayers} pers., ${reason || 'effet réel'}) : ${issuedInv} annulée par ${creditNoteNumber} → Nouvelle facture ${newInvoiceNumber} (${newTotal.toFixed(2)} €).`
    });

    const updated = this.updateBooking(id, {
      players: nextPlayers,
      billablePlayers,
      subtotal: newSubtotal,
      addons: updatedAddons,
      addonsTotal,
      totalAmount: newTotal,
      balanceDue: newBalance,
      creditNoteNumber,
      creditNoteIssuedAt: nowIso,
      invoiceNumber: newInvoiceNumber,
      invoiceIssuedAt: nowIso,
      fiscalRevisions: revisions,
      communicationLog: commLog
    });

    return {
      ok: true,
      booking: updated,
      previousInvoiceNumber: issuedInv,
      creditNoteNumber,
      newInvoiceNumber,
      revisions
    };
  }

  advanceDunningStage(id, { daysOverdue } = {}) {
    const b = this.getById(id);
    if (!b || Number(b.balanceDue || 0) <= 0) return null;
    const computedOverdue = typeof daysOverdue === 'number'
      ? daysOverdue
      : Math.max(0, Math.round((Date.now() - new Date(`${b.date}T12:00:00`).getTime()) / 86400000));
    const step = getNextDunningStage({ currentStage: b.dunningStage || 0, daysOverdue: computedOverdue });
    if (!step) return null;

    const nowIso = new Date().toISOString();
    const commLog = [...(b.communicationLog || [])];
    commLog.unshift({
      timestamp: nowIso,
      channel: 'dunning',
      type: `dunning_stage_${step.nextStage}`,
      status: 'sent',
      detail: `${step.label} (${step.feeOrAction}) · Solde ${Number(b.balanceDue || 0).toFixed(2)} €`
    });
    const updated = this.updateBooking(id, {
      dunningStage: step.nextStage,
      lastDunningAt: nowIso,
      communicationLog: commLog
    });
    return { step, booking: updated };
  }

  createFreeInvoice(data = {}) {
    const lines = Array.isArray(data.lines) ? data.lines : [];
    const totalTvac = lines.reduce((s, l) => s + ((Number(l.qty || 1)) * Number(l.unitPriceTvac || l.unitPrice || 0)), 0);
    const invoiceNumber = this.getNextFiscalNumber('invoice');
    const orderNum = this.bookings.reduce((m, x) => Math.max(m, x.orderNumber || 0), 40) + 1;
    const structComm = generateStructuredCommunication(orderNum);
    const nowIso = new Date().toISOString();

    const freeBooking = this.addBooking({
      customerName: data.customerName || data.companyName || 'Client Facture Libre',
      email: data.email || '',
      phone: data.phone || '',
      lang: data.lang || 'fr',
      universe: 'teambuilding',
      category: 'free_invoice',
      packageId: 'free_invoice',
      packageName: `Facture libre (${lines.length} ligne(s))`,
      date: data.serviceDate || getLocalTodayDateStr(),
      timeSlot: 'Facture Hors Formule',
      players: 1,
      billablePlayers: 1,
      unitPrice: totalTvac,
      subtotal: totalTvac,
      addonsTotal: 0,
      totalAmount: Math.round(totalTvac * 100) / 100,
      depositPaid: 0,
      balanceDue: Math.round(totalTvac * 100) / 100,
      customInvoiceLines: lines,
      paymentMethod: 'invoice',
      paymentStatus: 'unpaid',
      status: 'confirmed',
      isCorporate: true,
      invoiceRequested: true,
      companyName: data.companyName || data.customerName || '',
      vatNumber: data.vatNumber || '',
      enterpriseNumber: data.enterpriseNumber || '',
      billingAddress: data.billingAddress || '',
      poNumber: data.poNumber || '',
      invoiceNumber,
      invoiceIssuedAt: nowIso,
      structuredComm: structComm,
      peppolStatus: 'pending',
      specialNotes: data.notes || '',
      legalConsent: { cgvAccepted: true, staffIssuedInvoiceAt: nowIso }
    });
    return freeBooking;
  }

  // Silent Cancel or Permanent Delete with Legal Credit Note + 7-10y Paid Receipt Retention (AR n°1 / Art. 60 CTVA)
  cancelBookingSilently(id, { permanentDelete = false } = {}) {
    const b = this.getById(id);
    if (!b) return { success: false, reason: 'not_found' };

    const hasIssuedInvoice = !!(b.invoiceNumber || b.invoiceIssuedAt);
    const hasFinancialReceipt = Number(b.depositPaid || 0) > 0 ||
      (Array.isArray(b.barTabOrders) && b.barTabOrders.some(o => o.paymentStatus === 'paid')) ||
      b.paymentStatus === 'deposit_paid' ||
      b.paymentStatus === 'fully_paid';
    const retentionUntil = new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000).toISOString();

    if (permanentDelete && hasIssuedInvoice) {
      // Legal limit: if an invoice was already issued, it cannot be erased; generate a sequential Credit Note silently
      const creditNoteNumber = b.creditNoteNumber || this.getNextFiscalNumber('credit_note');
      const commLog = b.communicationLog || [];
      commLog.unshift({
        timestamp: new Date().toISOString(),
        channel: 'internal_legal',
        type: 'credit_note_silent',
        status: 'recorded',
        detail: `Annulation silencieuse (aucun e-mail envoyé). Facture ${b.invoiceNumber} → Note de crédit légale ${creditNoteNumber} émise.`
      });
      const updated = this.updateBooking(id, {
        status: 'cancelled',
        cancelledSilently: true,
        creditNoteNumber,
        creditNoteIssuedAt: b.creditNoteIssuedAt || new Date().toISOString(),
        archivedFiscalRetentionUntil: retentionUntil,
        communicationLog: commLog
      });
      return {
        success: true,
        action: 'credit_note_created',
        creditNoteNumber,
        booking: updated
      };
    }

    if (permanentDelete && hasFinancialReceipt) {
      // Art. 60 CTVA & Art. III.86 CDE: Paid deposits / Bancontact / Bar POS receipts cannot be hard-deleted!
      const commLog = b.communicationLog || [];
      commLog.unshift({
        timestamp: new Date().toISOString(),
        channel: 'internal_legal',
        type: 'fiscal_archive_cancel',
        status: 'archived',
        detail: `Suppression bloquée (Art. 60 CTVA) : acompte/encaissement de ${b.depositPaid || 0} € conservé dans les archives comptables (10 ans).`
      });
      const updated = this.updateBooking(id, {
        status: 'cancelled',
        cancelledSilently: true,
        fiscalArchived: true,
        archivedFiscalRetentionUntil: retentionUntil,
        communicationLog: commLog
      });
      return {
        success: true,
        action: 'archived_fiscal_protection',
        booking: updated
      };
    }

    if (permanentDelete) {
      this.deleteBooking(id);
      return { success: true, action: 'deleted_permanently' };
    }

    const commLog = b.communicationLog || [];
    commLog.unshift({
      timestamp: new Date().toISOString(),
      channel: 'internal',
      type: 'silent_cancel',
      status: 'recorded',
      detail: 'Réservation annulée silencieusement par l\'administrateur (aucun message envoyé au client).'
    });
    const updated = this.updateBooking(id, {
      status: 'cancelled',
      cancelledSilently: true,
      communicationLog: commLog
    });
    return { success: true, action: 'cancelled_silently', booking: updated };
  }

  // B2B Quote Option Lifecycle (Section 4.3: 7-day option in agenda, expire to greyed, 1-click reactivate)
  expireQuoteOption(id) {
    const b = this.getById(id);
    if (!b) return null;
    return this.updateBooking(id, {
      status: 'option_expired',
      optionExpiredAt: new Date().toISOString()
    });
  }

  reactivateQuoteOption(id) {
    const b = this.getById(id);
    if (!b) return null;
    const nextExpiry = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    return this.updateBooking(id, {
      status: 'option',
      optionExpiresAt: nextExpiry,
      optionExpiredAt: null
    });
  }

  // ==========================================================================
  // SECTION 2 (CAHIER DES CHARGES): 3-STATE CLIENT HEADCOUNT MODIFICATION
  // Screen 1: Weekly link (> J-7 or > J-15 for buffets) -> Free modification
  // Screen 2: Last week (J-7 to J-1) -> Max -3 children from J-7 baseline (or -20% buffets), cannot increase freely
  // Screen 3: Day J -> Additional tolerance of -2 children from retained count
  // ==========================================================================
  getParticipantModificationState(booking, simulatedStage = null) {
    if (!booking) return null;
    const isBuffetOrCorp = !!(booking.isCorporate || booking.isBuffet || booking.category === 'teambuilding' || booking.universe === 'teambuilding');
    const lockDaysBefore = isBuffetOrCorp ? 15 : 7;

    // Find formula minimum
    let formulaMin = booking.minPlayers || 8;
    Object.values(OFFICIAL_PACKAGES_CATALOG).forEach(list => {
      const found = list.find(p => p.id === booking.packageId);
      if (found && found.minPlayers) formulaMin = found.minPlayers;
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const eventDate = booking.date ? new Date(booking.date + 'T00:00:00') : new Date();
    const diffDays = Math.round((eventDate - today) / (1000 * 3600 * 24));

    let stage = simulatedStage;
    if (!stage) {
      if (diffDays > lockDaysBefore) stage = 'weekly_open';
      else if (diffDays >= 1) stage = 'last_week';
      else stage = 'day_j';
    }

    const baselineAtLock = booking.lockedPlayersAtJ7 || booking.baselineAtLock || booking.initialPlayers || booking.players || 10;
    const retainedLastWeek = booking.retainedPlayersLastWeek || booking.retainedLastWeek || booking.players || baselineAtLock;

    let minAllowed = formulaMin;
    let maxAllowed = 44;
    let billableFloor = formulaMin;

    if (stage === 'weekly_open') {
      minAllowed = formulaMin;
      maxAllowed = booking.maxPlayers || 60;
      billableFloor = formulaMin;
    } else if (stage === 'last_week') {
      // Cannot increase freely; decrease max 3 children (or 20% for buffets) below J-7 baseline
      const maxDrop = isBuffetOrCorp ? Math.floor(baselineAtLock * 0.2) : 3;
      billableFloor = Math.max(formulaMin, baselineAtLock - maxDrop);
      minAllowed = formulaMin;
      maxAllowed = baselineAtLock;
    } else if (stage === 'day_j') {
      // Day J: additional 2 children tolerance below retained count
      const maxDropDayJ = isBuffetOrCorp ? 0 : 2;
      billableFloor = Math.max(formulaMin, retainedLastWeek - maxDropDayJ);
      minAllowed = formulaMin;
      maxAllowed = retainedLastWeek;
    }

    return {
      stage, // 'weekly_open' | 'last_week' | 'day_j'
      diffDays,
      lockDaysBefore,
      isBuffetOrCorp,
      formulaMin,
      baselineAtLock,
      retainedLastWeek,
      minAllowed,
      maxAllowed,
      billableFloor
    };
  }

  updateParticipantCountByClient(id, { players, playingParents = null, simulatedStage = null }) {
    const b = this.getById(id);
    if (!b) return null;

    const modState = this.getParticipantModificationState(b, simulatedStage);
    const requestedPlayers = Math.max(1, parseInt(players, 10) || b.players || 10);
    const billablePlayers = Math.max(modState.billableFloor, requestedPlayers);

    const cfg = this.getAgendaConfig();
    const parentRate = cfg.playingParentPrice || 12;
    const nextParents = playingParents !== null ? Math.max(0, parseInt(playingParents, 10) || 0) : (b.playingParents || 0);

    const unitPrice = b.unitPrice || 26;
    const packageSubtotal = billablePlayers * unitPrice;

    // Recalculate per-person addons + playing parents option
    const existingAddons = (b.addons || []).filter(a => a.id !== 'playing_parents');
    const updatedAddons = existingAddons.map(a => {
      if (a.id === 'arcade') return a; // token count is fixed
      const newQty = billablePlayers;
      return {
        ...a,
        qty: newQty,
        total: Math.round(newQty * (a.unitPrice || 0) * 100) / 100
      };
    });

    if (nextParents > 0) {
      updatedAddons.push({
        id: 'playing_parents',
        name: 'Option Parents Joueurs',
        qty: nextParents,
        unitPrice: parentRate,
        total: nextParents * parentRate
      });
    }

    const addonsTotal = updatedAddons.reduce((sum, a) => sum + (a.total || 0), 0);
    const barTabTotal = b.barTabTotal || 0;
    const totalAmount = packageSubtotal + addonsTotal + barTabTotal;
    const depositPaid = b.depositPaid || 0;
    const balanceDue = Math.max(0, totalAmount - depositPaid);

    const updates = {
      players: requestedPlayers,
      billablePlayers,
      playingParents: nextParents,
      addons: updatedAddons,
      subtotal: packageSubtotal,
      addonsTotal,
      totalAmount,
      balanceDue,
      lastClientModAt: new Date().toISOString(),
      lastClientModStage: modState.stage
    };

    if (modState.stage === 'weekly_open') {
      updates.lockedPlayersAtJ7 = requestedPlayers;
      updates.retainedPlayersLastWeek = requestedPlayers;
    } else if (modState.stage === 'last_week') {
      updates.retainedPlayersLastWeek = billablePlayers;
    }

    const commLog = b.communicationLog || [];
    commLog.unshift({
      timestamp: new Date().toISOString(),
      channel: 'client_portal',
      type: 'headcount_updated',
      status: 'updated',
      detail: `Nombre de participants mis à jour via le lien client (${modState.stage}) : ${requestedPlayers} présents (${billablePlayers} facturés)${nextParents > 0 ? ` + ${nextParents} parent(s) joueur(s)` : ''}. Nouveau solde : ${balanceDue} €.`
    });
    updates.communicationLog = commLog;

    return this.updateBooking(id, updates);
  }

  // Check arena & 5-place capacity for a time slot
  getSlotCapacity(dateStr, timeSlot, arena = null, categoryKey = null) {
    const startTime = (timeSlot || '14:00').split(' - ')[0].trim();
    const dayState = this.getDayAgendaState(dateStr);
    const slotState = dayState.slots[startTime];

    const relevant = this.bookings.filter(b =>
      b.date === dateStr &&
      (b.timeSlot === timeSlot || b.startTime === startTime) &&
      b.status !== 'cancelled' &&
      b.status !== 'option_expired' &&
      (!arena || b.arena === arena || b.arena === 'combined')
    );

    const playersBooked = relevant.reduce((sum, b) => sum + (b.players || 0), 0);
    const eqCfg = this.getArenaEquipmentConfig();
    const maxCapacity = arena === 'jungle'
      ? eqCfg.jungleMax
      : (arena === 'prison' ? eqCfg.prisonMax : eqCfg.totalMax);
    const remainingPlayers = Math.max(0, maxCapacity - playersBooked);

    if (slotState) {
      const catAllowed = !categoryKey || slotState.categories[categoryKey] !== false;
      const isOpen = slotState.open && catAllowed && slotState.remainingPlacesCount > 0;
      return {
        booked: playersBooked,
        max: maxCapacity,
        remaining: slotState.remainingPlacesCount,
        remainingPlaces: slotState.remainingPlacesCount,
        activePlaces: slotState.activePlacesCount,
        occupiedPlaces: slotState.occupiedPlacesCount,
        remainingPlayers,
        isOpen,
        catAllowed,
        hasTeamBuilding: slotState.hasTeamBuilding,
        isFull: !isOpen || slotState.remainingPlacesCount <= 0
      };
    }

    return {
      booked: playersBooked,
      max: maxCapacity,
      remaining: remainingPlayers,
      remainingPlaces: 4,
      activePlaces: 4,
      occupiedPlaces: relevant.length,
      remainingPlayers,
      isOpen: true,
      catAllowed: true,
      hasTeamBuilding: false,
      isFull: remainingPlayers <= 0
    };
  }

  // Reset to demo data
  resetDemoData() {
    this.bookings = getInitialBookings();
    this.persist(true);
    this.notify(false);
  }
}

// Webhook Configuration & Logs Management
const WEBHOOK_CONFIG_KEY = 'laser_magic_webhook_config';
const WEBHOOK_LOG_KEY = 'laser_magic_webhook_logs';

export function getWebhookConfig() {
  try {
    const stored = localStorage.getItem(WEBHOOK_CONFIG_KEY);
    if (stored) return JSON.parse(stored);
  } catch (e) { }
  return {
    url: 'https://api.lasermagic.be/webhook/orders',
    secret: 'whsec_laser_' + Math.random().toString(36).substring(2, 10),
    events: ['booking.created', 'booking.client_confirmed', 'payment.deposit_received', 'pos.order_sync'],
    enabled: true
  };
}

export function saveWebhookConfig(config) {
  localStorage.setItem(WEBHOOK_CONFIG_KEY, JSON.stringify(config));
}

export function getWebhookLogs() {
  try {
    const stored = localStorage.getItem(WEBHOOK_LOG_KEY);
    if (stored) return JSON.parse(stored);
  } catch (e) { }
  return [
    {
      id: "wh_log_init_1",
      timestamp: new Date(Date.now() - 3600000 * 2).toISOString(),
      event: "booking.created",
      orderNumber: 42,
      orderCode: "CMD-042",
      bookingId: "LM-8421",
      status: 200,
      url: "https://api.lasermagic.be/webhook/orders",
      payload: {
        event: "booking.created",
        order_number: 42,
        order_code: "CMD-042",
        source: "LaserMagic_Backoffice",
        customer: "Jean-François Moreau",
        formula: "Formule Fun",
        total: 340
      }
    }
  ];
}

export function recordWebhookLog(logEntry) {
  const logs = getWebhookLogs();
  logs.unshift({
    id: "wh_log_" + Date.now(),
    timestamp: new Date().toISOString(),
    ...logEntry
  });
  if (logs.length > 25) logs.pop();
  localStorage.setItem(WEBHOOK_LOG_KEY, JSON.stringify(logs));
}

// Communications (Email & WhatsApp) Configuration & Audit Logs
const COMM_CONFIG_KEY = 'laser_magic_comm_config';
const COMM_LOGS_KEY = 'laser_magic_comm_logs';

export function getCommConfig() {
  try {
    const stored = localStorage.getItem(COMM_CONFIG_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      let cleanedCache = false;
      if (parsed.email) {
        if (parsed.email.apiKey) {
          // Never store live provider secrets in browser localStorage; handled server-side by Netlify Functions
          parsed.email.apiKey = '';
          cleanedCache = true;
        }
        if (!parsed.email.senderEmail || parsed.email.senderEmail === 'jeka7ro@gmail.com') {
          parsed.email.senderEmail = 'reservations@lasermagic.be';
          cleanedCache = true;
        }
      }
      if (parsed.whatsapp) {
        if (parsed.whatsapp.metaAccessToken === 'EAAG_laser_live_access_token_v19') {
          parsed.whatsapp.metaPhoneNumberId = '';
          parsed.whatsapp.metaAccessToken = '';
          cleanedCache = true;
        }
        if (parsed.whatsapp.twilioAuthToken === 'auth_laser_twilio_live') {
          parsed.whatsapp.twilioAccountSid = '';
          parsed.whatsapp.twilioAuthToken = '';
          cleanedCache = true;
        }
      }
      if (cleanedCache) saveCommConfig(parsed);
      return parsed;
    }
  } catch (e) { }
  const defaultConfig = {
    email: {
      provider: 'brevo', // 'brevo' | 'resend' | 'sendgrid' | 'webhook_proxy' | 'simulated' (API key lives server-side in Netlify Env)
      apiKey: '',
      senderEmail: 'reservations@lasermagic.be',
      senderName: 'Laser Magic Vilvoorde',
      webhookUrl: 'https://api.lasermagic.be/mail/send',
      autoSendOnBooking: true,
      autoSendOnConfirmation: true
    },
    whatsapp: {
      provider: 'meta_cloud', // 'meta_cloud' | 'twilio' | 'webhook_proxy' | 'whatsapp_web'
      metaPhoneNumberId: '',
      metaAccessToken: '',
      twilioAccountSid: '',
      twilioAuthToken: '',
      twilioFromNumber: 'whatsapp:+3222532222',
      webhookUrl: 'https://api.lasermagic.be/whatsapp/send',
      autoSendOnBooking: false,
      autoSendOnConfirmation: true
    }
  };
  saveCommConfig(defaultConfig);
  return defaultConfig;
}

export function saveCommConfig(config) {
  localStorage.setItem(COMM_CONFIG_KEY, JSON.stringify(config));
}

export function getCommLogs() {
  try {
    const stored = localStorage.getItem(COMM_LOGS_KEY);
    if (stored) return JSON.parse(stored);
  } catch (e) { }
  return [
    {
      id: "msg_init_01",
      timestamp: new Date(Date.now() - 3600000 * 24).toISOString(),
      bookingId: "LM-8421",
      orderNumber: 42,
      orderCode: "CMD-042",
      customerName: "Jean-François Moreau",
      channel: "email",
      messageType: "booking_confirmation",
      recipient: "jf.moreau@skynet.be",
      status: "delivered",
      detail: "Confirmation de réservation #LM-8421 avec acompte Bancontact",
      provider: "Resend",
      error: null
    },
    {
      id: "msg_init_02",
      timestamp: new Date(Date.now() - 3600000 * 12).toISOString(),
      bookingId: "LM-8422",
      orderNumber: 43,
      orderCode: "CMD-043",
      customerName: "Anke Van den Bossche",
      channel: "whatsapp",
      messageType: "whatsapp_recap",
      recipient: "+32 495 12 34 56",
      status: "sent",
      detail: "Récapitulatif WhatsApp envoyé (NL) avec lien portail client",
      provider: "Meta WhatsApp Cloud",
      error: null
    },
    {
      id: "msg_init_03",
      timestamp: new Date(Date.now() - 3600000 * 2).toISOString(),
      bookingId: "LM-8424",
      orderNumber: 45,
      orderCode: "CMD-045",
      customerName: "Sophie Delaunois",
      channel: "email",
      messageType: "booking_confirmation",
      recipient: "sophie.delaunois@gmail.com",
      status: "delivered",
      detail: "Confirmation de réservation #LM-8424 avec acompte Bancontact",
      provider: "Resend",
      error: null
    }
  ];
}

export function recordCommLog(logEntry) {
  const logs = getCommLogs();
  logs.unshift({
    id: logEntry.id || "msg_" + Date.now(),
    timestamp: logEntry.timestamp || new Date().toISOString(),
    ...logEntry
  });
  if (logs.length > 50) logs.pop();
  localStorage.setItem(COMM_LOGS_KEY, JSON.stringify(logs));
}

export const store = new Store();

