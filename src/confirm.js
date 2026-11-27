// Laser Magic - Client Confirmation Portal Controller
// Multi-lingual: FR, NL, EN (No Romanian)

import { store, IS_DEMO_MODE, verifyBookingAccessToken } from './store.js';
import { icon } from './icons.js';
import { t, getLang, setLang, getPackageTitle, formatMoney, escapeHtml } from './i18n.js';
import { getLegalFooterHtml, getLegalConfig, bindLegalModalTriggers, applyTenantTheme } from './legalConfig.js';
import { downloadPdfDocument } from './officeExport.js';
import { getNextDunningStage } from './b2bFinance.js';
import { summarizeGuestDietaries } from './phase2Engine.js';
import { initCookieConsentBanner } from './complianceEngine.js';

let currentBooking = null;
let simulatedModStage = null; // null (auto from date) | 'weekly_open' | 'last_week' | 'day_j'
let portalAccessDenied = false;
let portalAccessToken = '';
let isRemotePortalBooking = false;

async function syncPortalUpdateRemote(bookingId, payload) {
  if (IS_DEMO_MODE && !isRemotePortalBooking) return null;
  if (!portalAccessToken || portalAccessToken.length < 12) return null;
  if (typeof window !== 'undefined' && window.__LASER_AUDIT_OFFLINE__) return null;
  try {
    const res = await fetch('/.netlify/functions/public-booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_portal',
        id: bookingId,
        token: portalAccessToken,
        ...payload
      })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}`, status: res.status };
    }
    if (data?.booking) {
      currentBooking = store.upsertRemoteBookingForCache(data.booking);
      renderPortal();
    }
    return data;
  } catch (err) {
    return null;
  }
}

function addMinutesToTimeStr(timeStr, minsToAdd) {
  const [h, m] = (timeStr || '14:00').split(':').map(Number);
  const total = ((h * 60 + m + minsToAdd) % (24 * 60) + (24 * 60)) % (24 * 60);
  const nh = String(Math.floor(total / 60)).padStart(2, '0');
  const nm = String(total % 60).padStart(2, '0');
  return `${nh}:${nm}`;
}

function buildPartyTimelineCardHtml(b, lang = 'fr') {
  const isBirthday = b.category === 'birthday' || b.universe === 'birthday' || !!b.childName;
  if (!isBirthday) return '';

  const start = b.startTime || (b.timeSlot ? b.timeSlot.split(' - ')[0].trim() : '14:00');
  const tArrival = addMinutesToTimeStr(start, -15);
  const tGame1 = addMinutesToTimeStr(start, 15);
  const tTable = addMinutesToTimeStr(start, 40);
  const tGame2 = addMinutesToTimeStr(start, 70);
  const tEnd = b.endTime || addMinutesToTimeStr(start, 120);

  const childName = escapeHtml(b.childName || (lang === 'nl' ? 'uw kind' : (lang === 'en' ? 'your child' : 'votre enfant')));
  const hasCake = Array.isArray(b.addons) && b.addons.some(a => a.id === 'cake');

  // Seasonal rule: Château gonflable displayed ONLY for parties between April (4) and October (10) (Section 2, page 8)
  const bookingMonth = b.date ? (new Date(b.date + 'T12:00:00').getMonth() + 1) : 6;
  const isCastleSeason = bookingMonth >= 4 && bookingMonth <= 10;

  let mealFormulaTextFr = 'frites et fricadelle';
  let mealFormulaTextNl = 'frietjes en frikandel';
  let mealFormulaTextEn = 'fries and frikandel';
  if (b.packageId === 'sweet') {
    mealFormulaTextFr = 'mini donuts';
    mealFormulaTextNl = 'mini donuts';
    mealFormulaTextEn = 'mini donuts';
  } else if (b.packageId === 'vip') {
    mealFormulaTextFr = 'champagne sans alcool, chips, popcorn, frites, tenders et glace';
    mealFormulaTextNl = 'alcoholvrije champagne, chips, popcorn, frietjes, tenders en ijs';
    mealFormulaTextEn = 'non-alcoholic champagne, chips, popcorn, fries, chicken tenders and ice cream';
  }

  // Mandatory No Food / No Drink / No Water Bottle (Gourde) SVG Pictogram (Section 2, page 8)
  const noFoodDrinkGourdeBadge = `
    <div style="display:inline-flex; align-items:center; gap:8px; padding:6px 14px; background:#FEF2F2; border:1px solid #FECACA; border-radius:999px; color:#DC2626; font-weight:700; font-size:12px;">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#DC2626" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/>
        <path d="M9 7v10M12 7v4a2 2 0 0 1-2 2M15 7h2v10"/>
        <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" stroke="#DC2626" stroke-width="2.5"/>
      </svg>
      <span>${lang === 'nl' ? 'Geen eigen eten, drinken of drinkbussen, bedankt!' : (lang === 'en' ? 'No outside food, drinks or water bottles, thank you!' : 'Pas de nourriture, de boissons ni de gourdes, merci !')}</span>
    </div>
  `;

  if (lang === 'nl') {
    return `
      <div class="portal-card" style="border-left:4px solid var(--laser-cyan);">
        <div class="portal-card-header" style="flex-wrap:wrap; gap:10px;">
          <div class="portal-card-title">
            ${icon('clock', 'text-cyan', 20)}
            <span>Hoe verloopt het feestje van ${childName}?</span>
          </div>
          ${noFoodDrinkGourdeBadge}
        </div>
        <div style="display:flex; flex-direction:column; gap:12px; font-size:0.9rem; color:var(--text-primary); line-height:1.5;">
          <div><strong>Uw aankomst (${tArrival}) :</strong> Gelieve <strong>15 minuten voor het geplande uur (om ${tArrival})</strong> aanwezig te zijn zodat wij u kunnen verwelkomen. De andere kinderen kunnen op het geplande uur (<strong>${start}</strong>) aankomen. Aan het onthaal verwelkomen we elke ouder, noteren we de voornamen, vormen we de teams en noteren we het drankje van elk kind.</div>
          <div><strong>1e spel (rond ${tGame1}) :</strong> Zodra alle kinderen aanwezig zijn, bekijken ze een korte briefingvideo (3 minuten). Daarna gaan ze naar de uitrustingsruimte en nemen we een groepsfoto. Na 30 seconden aftellen om zich te verstoppen, spelen ze <strong>15 minuten lasergame</strong> en ontdekken ze hun scores op het scherm.</div>
          <div><strong>Aan tafel (rond ${tTable}) :</strong> De kinderen gaan aan tafel voor hun formule (<strong>${mealFormulaTextNl}</strong>) en hun drankje. We geven hen een goed halfuur om te eten. ${!hasCake ? '<em>(Verjaardagsanimatie tijdens de maaltijd.)</em>' : ''}</div>
          <div><strong>2e spel (rond ${tGame2}) :</strong> Na het eten vertrekken de kinderen voor hun tweede sessie. ${hasCake ? '<strong>Met taart :</strong> de verjaardagstaart en animatie vinden meteen na dit spel plaats.' : ''} Bij het verlaten krijgt elk kind <strong>een jeton voor het Luna Park (arcade)</strong>.</div>
          <div><strong>Einde van het feestje (${tEnd}) :</strong> De ouders kunnen de kinderen komen ophalen om <strong>${tEnd}</strong>.</div>
        </div>

        <div style="margin-top:18px; padding-top:14px; border-top:1px solid var(--border-subtle); font-size:0.84rem; color:var(--text-secondary);">
          <strong style="color:var(--text-white); display:block; margin-bottom:6px;">Huisregels (kort beloofd) :</strong>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>De ouders blijven de kapiteins :</strong> Tijdens het hele feestje blijven de kinderen onder de verantwoordelijkheid van hun ouders.</li>
            <li><strong>Rennen in de arena, stappen in de zaal.</strong> Platte schoenen of sneakers verplicht.</li>
            <li><strong>Hier zorgen wij voor de keuken :</strong> Geen meegebracht eten of drinken, inclusief drinkbussen (ook niet van andere ouders) en geen picknick op de parking.</li>
            ${isCastleSeason ? `<li><strong>Springkasteel met geel bandje (april tot oktober) :</strong> 2 € per kind ingeschreven voor een activiteit (lasergame/mini-golf), 5 € zonder activiteit.</li>` : ''}
            <li><strong>De mini-golf is een parcours (12 holes) :</strong> Elke persoon die het parcours betreedt betaalt toegang, ook om "even mee te lopen".</li>
          </ul>
        </div>
      </div>
    `;
  }

  if (lang === 'en') {
    return `
      <div class="portal-card" style="border-left:4px solid var(--laser-cyan);">
        <div class="portal-card-header" style="flex-wrap:wrap; gap:10px;">
          <div class="portal-card-title">
            ${icon('clock', 'text-cyan', 20)}
            <span>How will ${childName}'s birthday party unfold?</span>
          </div>
          ${noFoodDrinkGourdeBadge}
        </div>
        <div style="display:flex; flex-direction:column; gap:12px; font-size:0.9rem; color:var(--text-primary); line-height:1.5;">
          <div><strong>Your arrival (${tArrival}) :</strong> Please arrive <strong>15 minutes before the scheduled start (at ${tArrival})</strong> so we can welcome you. Other guests may arrive at <strong>${start}</strong>. At reception, we greet parents, encode each child's first name, form teams and note drink choices.</div>
          <div><strong>1st Game (around ${tGame1}) :</strong> Once all children are present, they watch a short 3-minute briefing video, gear up, take a group photo, get a 30-second countdown to hide, and play for <strong>15 minutes</strong> before checking their scores.</div>
          <div><strong>At the Table (around ${tTable}) :</strong> Children sit down to enjoy their package meal (<strong>${mealFormulaTextEn}</strong>) and drink for half an hour. ${!hasCake ? '<em>(Birthday celebration during the meal.)</em>' : ''}</div>
          <div><strong>2nd Game (around ${tGame2}) :</strong> After eating, children head back for their second game. ${hasCake ? '<strong>With birthday cake :</strong> cake and birthday song take place right after this second game.' : ''} At the exit, every child receives <strong>one arcade token for Luna Park</strong>.</div>
          <div><strong>End of the party (${tEnd}) :</strong> Parents can pick up the children at <strong>${tEnd}</strong>.</div>
        </div>

        <div style="margin-top:18px; padding-top:14px; border-top:1px solid var(--border-subtle); font-size:0.84rem; color:var(--text-secondary);">
          <strong style="color:var(--text-white); display:block; margin-bottom:6px;">House Rules (short & sweet) :</strong>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>Parents remain the captains :</strong> Throughout the party, children remain under their parents' supervision between games.</li>
            <li><strong>We run in the arena, we walk in the dining hall.</strong> Flat shoes or sneakers mandatory.</li>
            <li><strong>We handle the kitchen :</strong> No outside food, drinks or water bottles (gourdes) allowed, and no picnics on our parking lot.</li>
            ${isCastleSeason ? `<li><strong>Bouncy castle with the yellow wristband (April to October) :</strong> €2 per child registered in an activity (laser/mini-golf), €5 without activity.</li>` : ''}
            <li><strong>Mini-golf is a 12-hole course, not a shortcut :</strong> Everyone entering the course pays admission, even if "just accompanying".</li>
          </ul>
        </div>
      </div>
    `;
  }

  // Default French (Exact wording from Section 2, pages 7-8 of Jonathan's Cahier des charges)
  return `
    <div class="portal-card" style="border-left:4px solid var(--laser-cyan);">
      <div class="portal-card-header" style="flex-wrap:wrap; gap:10px;">
        <div class="portal-card-title">
          ${icon('clock', 'text-cyan', 20)}
          <span>Comment va se dérouler la fête de ${childName} ?</span>
        </div>
        ${noFoodDrinkGourdeBadge}
      </div>

      <div style="display:flex; flex-direction:column; gap:12px; font-size:0.9rem; color:var(--text-primary); line-height:1.55;">
        <div><strong>Votre arrivée :</strong> Merci d'arriver <strong>15 minutes avant l'heure prévue (à ${tArrival})</strong> pour nous permettre de vous accueillir. Les autres enfants peuvent arriver à <strong>l'heure prévue (${start})</strong>. À l'accueil, nous saluons chaque parent, encodons le prénom de chaque enfant, formons les équipes et notons la boisson de chacun.</div>
        <div><strong>1re partie (vers ${tGame1}) :</strong> Une fois tous les enfants présents, ils regardent une courte vidéo de briefing (3 minutes). Ils passent ensuite dans la salle d'équipement : on les aide à enfiler leur équipement et on prend une photo du groupe. Un compte à rebours de 30 secondes leur laisse le temps d'aller se cacher, puis c'est parti pour <strong>15 minutes de jeu</strong>. À la sortie, on range le matériel et les enfants découvrent leurs scores sur l'écran.</div>
        <div><strong>À table (vers ${tTable}) :</strong> Les enfants passent à table, où les attend leur formule : <strong>${mealFormulaTextFr}</strong> et leur boisson. On leur laisse une bonne demi-heure pour manger et digérer. ${!hasCake ? '<em>(Animation anniversaire pendant le repas.)</em>' : ''}</div>
        <div><strong>2e partie (vers ${tGame2}) :</strong> Après le repas, les enfants repartent pour leur deuxième partie, qui va un peu plus vite. ${hasCake ? '<strong>Avec gâteau :</strong> le gâteau et l\'animation anniversaire ont lieu juste après cette partie.' : ''} À la sortie, chaque enfant reçoit <strong>un jeton pour jouer au Luna Park (arcade)</strong>.</div>
        <div><strong>Fin de la fête (${tEnd}) :</strong> Les parents peuvent venir rechercher les enfants à <strong>${tEnd}</strong>.</div>
      </div>

      <div style="margin-top:18px; padding-top:14px; border-top:1px solid var(--border-subtle); font-size:0.84rem; color:var(--text-secondary); line-height:1.5;">
        <strong style="color:var(--text-white); display:block; margin-bottom:6px;">Bon à savoir & Petit règlement de la maison (promis, il est court) :</strong>
        <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:5px;">
          <li><strong>Tranches d'âge :</strong> Les enfants jouent par tranche d'âge proche (jamais des enfants de 7 ans avec des jeunes de 15 ans). Chaussures plates ou baskets obligatoires.</li>
          <li><strong>Les parents restent les capitaines :</strong> Pendant toute la fête, les enfants présents sont sous la responsabilité de leurs parents. Nous, on s'occupe du jeu ; vous, de vos super-héros entre deux missions.</li>
          <li><strong>On court dans l'arène, on marche en salle :</strong> Côté restaurant, entre les tables, les boissons, les plats et les bougies d'anniversaire, on coupe les turbos.</li>
          <li><strong>Les arcades aiment la douceur :</strong> On y joue autant qu'on veut, sans taper sur les machines.</li>
          <li><strong>Ici, la cuisine, c'est nous :</strong> Pas de nourriture ni de boissons apportées, <strong>gourdes comprises (même celles des autres parents)</strong>. Et pas de pique-nique sur notre parking.</li>
          ${isCastleSeason ? `<li><strong>Le château gonflable, c'est avec le bracelet jaune (d'avril à octobre) :</strong> En option à <strong>2 € par enfant</strong> déjà inscrit à une activité chez nous (laser game ou mini-golf), <strong>5 €</strong> pour les enfants qui ne font aucune activité sur place.</li>` : ''}
          <li><strong>Le mini-golf, c'est un parcours, pas un raccourci :</strong> Chaque personne qui va sur le parcours paie son entrée de mini-golf, même pour « juste accompagner ». Les 12 trous n'ont pas de section spectateurs !</li>
        </ul>
      </div>

      <div style="margin-top:16px; padding-top:14px; border-top:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <span style="font-size:0.82rem; color:var(--text-secondary);">Carte d'invitation pré-remplie avec pictogramme officiel « Sans gourde ni nourriture » :</span>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-print-birthday-invitation" style="border-color:var(--laser-cyan); color:var(--laser-cyan); display:inline-flex; align-items:center; gap:6px;">
          ${icon('printer', '', 14)}
          <span>Télécharger / Imprimer l'Invitation Anniversaire</span>
        </button>
      </div>
    </div>
  `;
}

function buildHeadcountEditorCardHtml(b, lang = 'fr') {
  const effectiveSimStage = IS_DEMO_MODE ? simulatedModStage : null;
  const modState = store.getParticipantModificationState(b, effectiveSimStage);
  const currentPlayers = b.players || 10;
  const billablePlayers = Math.max(modState.billableFloor, currentPlayers);
  const playingParents = b.playingParents || 0;
  const isBirthday = b.category === 'birthday' || b.universe === 'birthday';

  const stageTitlesMap = {
    fr: {
      weekly_open: {
        badge: "ÉCRAN 1 · LIEN HEBDOMADAIRE (> J-7)",
        badgeColor: "var(--laser-green)",
        title: "Modification libre du nombre de participants",
        desc: `Vous pouvez ajouter ou retirer librement des participants jusqu'à J-${modState.lockDaysBefore} (minimum de la formule : ${modState.formulaMin} participants). Inutile de nous envoyer un e-mail : chaque modification met à jour notre agenda en direct.`
      },
      last_week: {
        badge: "ÉCRAN 2 · DERNIÈRE SEMAINE (J-7 À J-1)",
        badgeColor: "var(--laser-amber)",
        title: `Dernière semaine : Marge de ${modState.isBuffetOrCorp ? '20 %' : '3 enfants'} en moins`,
        desc: `Nombre encodé à J-${modState.lockDaysBefore} : ${modState.baselineAtLock} participants. Le nombre ne peut plus augmenter librement ; une baisse jusqu'à ${modState.billableFloor} participants est acceptée. Au-delà, le minimum retenu (${modState.billableFloor}) sera facturé.`
      },
      day_j: {
        badge: "ÉCRAN 3 · LE JOUR J",
        badgeColor: "var(--laser-pink)",
        title: "Jour J : Tolérance finale de 2 enfants",
        desc: `Nombre retenu : ${modState.retainedLastWeek} participants. Tolérance supplémentaire de 2 enfants de différence le jour J (plancher facturé : ${modState.billableFloor} participants, dans le respect du minimum de la formule de ${modState.formulaMin}).`
      }
    },
    nl: {
      weekly_open: {
        badge: "SCHERM 1 · WEKELIJKSE LINK (> J-7)",
        badgeColor: "var(--laser-green)",
        title: "Aantal deelnemers vrij aanpassen",
        desc: `U kan tot J-${modState.lockDaysBefore} vrij deelnemers toevoegen of verwijderen (formuleminimum: ${modState.formulaMin} deelnemers). Elke wijziging werkt onze live agenda onmiddellijk bij.`
      },
      last_week: {
        badge: "SCHERM 2 · LAATSTE WEEK (J-7 TOT J-1)",
        badgeColor: "var(--laser-amber)",
        title: `Laatste week: Marge van ${modState.isBuffetOrCorp ? '20%' : '3 kinderen'} minder`,
        desc: `Aantal vastgelegd op J-${modState.lockDaysBefore}: ${modState.baselineAtLock} deelnemers. Verhogen is niet meer vrij mogelijk; een daling tot ${modState.billableFloor} deelnemers wordt aanvaard (minimum gefactureerd: ${modState.billableFloor}).`
      },
      day_j: {
        badge: "SCHERM 3 · DAG ZELF",
        badgeColor: "var(--laser-pink)",
        title: "Dag zelf: Laatste tolerantie van 2 kinderen",
        desc: `Weerhouden aantal: ${modState.retainedLastWeek} deelnemers. Extra tolerantie van 2 kinderen op de dag zelf (gefactureerde ondergrens: ${modState.billableFloor}, met formuleminimum ${modState.formulaMin}).`
      }
    },
    en: {
      weekly_open: {
        badge: "SCREEN 1 · WEEKLY LINK (> J-7)",
        badgeColor: "var(--laser-green)",
        title: "Freely adjust participant count",
        desc: `You can add or remove participants freely until D-${modState.lockDaysBefore} (package minimum: ${modState.formulaMin} participants). Every change updates our live schedule automatically.`
      },
      last_week: {
        badge: "SCREEN 2 · FINAL WEEK (D-7 TO D-1)",
        badgeColor: "var(--laser-amber)",
        title: `Final week: Margin of ${modState.isBuffetOrCorp ? '20%' : '3 children'} fewer`,
        desc: `Count locked at D-${modState.lockDaysBefore}: ${modState.baselineAtLock} participants. Count can no longer increase freely; a reduction down to ${modState.billableFloor} is accepted (minimum billed floor: ${modState.billableFloor}).`
      },
      day_j: {
        badge: "SCREEN 3 · EVENT DAY",
        badgeColor: "var(--laser-pink)",
        title: "Event day: Final tolerance of 2 children",
        desc: `Retained count: ${modState.retainedLastWeek} participants. Additional tolerance of 2 fewer children on event day (billed floor: ${modState.billableFloor}, respecting package minimum of ${modState.formulaMin}).`
      }
    }
  };
  const stageTitles = stageTitlesMap[lang] || stageTitlesMap.fr;
  const stInfo = stageTitles[modState.stage] || stageTitles.weekly_open;
  const hcText = {
    fr: {
      title: "Modifier le nombre de participants (Lien Personnel)",
      pill1: "1. Lien Hebdo (>J-7)",
      pill2: "2. Dernière Sem. (-3)",
      pill3: "3. Jour J (-2)",
      childrenPresent: "Nombre d'enfants présents",
      participants: "Nombre de participants",
      billedLabel: "Facturés selon barème :",
      persUnit: "pers.",
      parentsOpt: "Option : Parents joueurs",
      parentsSub: "+12 € / parent qui joue dans l'arène"
    },
    nl: {
      title: "Aantal deelnemers wijzigen (Persoonlijke Link)",
      pill1: "1. Wekelijkse link (>J-7)",
      pill2: "2. Laatste week (-3)",
      pill3: "3. Dag zelf (-2)",
      childrenPresent: "Aantal aanwezige kinderen",
      participants: "Aantal deelnemers",
      billedLabel: "Gefactureerd volgens barema:",
      persUnit: "pers.",
      parentsOpt: "Optie: Meespelende ouders",
      parentsSub: "+12 € / ouder die meespeelt in de arena"
    },
    en: {
      title: "Update participant count (Personal Link)",
      pill1: "1. Weekly Link (>D-7)",
      pill2: "2. Final Week (-3)",
      pill3: "3. Event Day (-2)",
      childrenPresent: "Children attending",
      participants: "Number of participants",
      billedLabel: "Billed per tier:",
      persUnit: "guests",
      parentsOpt: "Add-on: Playing parents",
      parentsSub: "+12 € / parent playing in the arena"
    }
  }[lang] || {
    title: "Modifier le nombre de participants (Lien Personnel)",
    pill1: "1. Lien Hebdo (>J-7)",
    pill2: "2. Dernière Sem. (-3)",
    pill3: "3. Jour J (-2)",
    childrenPresent: "Nombre d'enfants présents",
    participants: "Nombre de participants",
    billedLabel: "Facturés selon barème :",
    persUnit: "pers.",
    parentsOpt: "Option : Parents joueurs",
    parentsSub: "+12 € / parent qui joue dans l'arène"
  };
  const incPlayersDisabled = modState.stage !== 'weekly_open' && currentPlayers >= modState.maxAllowed;

  return `
    <div class="portal-card" style="border:1.5px solid var(--border-cyan);">
      <div class="portal-card-header" style="flex-wrap:wrap; gap:10px;">
        <div class="portal-card-title">
          ${icon('users', 'text-cyan', 20)}
          <span>${hcText.title}</span>
        </div>

        ${IS_DEMO_MODE ? `
        <!-- Demo-only 3-Stage Simulator Pill Switcher (hidden in production so clients cannot bypass deadlines) -->
        <div style="display:inline-flex; background:#EEF2F6; padding:3px; border-radius:999px; border:1px solid #E2E8F0; gap:2px; font-size:11px;">
          <button type="button" class="stage-sim-btn" data-stage="weekly_open" style="padding:4px 11px; border:none; border-radius:999px; cursor:pointer; font-weight:600; background:${modState.stage === 'weekly_open' ? '#23457C' : 'transparent'}; color:${modState.stage === 'weekly_open' ? '#FFFFFF' : '#475569'};">
            ${hcText.pill1}
          </button>
          <button type="button" class="stage-sim-btn" data-stage="last_week" style="padding:4px 11px; border:none; border-radius:999px; cursor:pointer; font-weight:600; background:${modState.stage === 'last_week' ? '#23457C' : 'transparent'}; color:${modState.stage === 'last_week' ? '#FFFFFF' : '#475569'};">
            ${hcText.pill2}
          </button>
          <button type="button" class="stage-sim-btn" data-stage="day_j" style="padding:4px 11px; border:none; border-radius:999px; cursor:pointer; font-weight:600; background:${modState.stage === 'day_j' ? '#23457C' : 'transparent'}; color:${modState.stage === 'day_j' ? '#FFFFFF' : '#475569'};">
            ${hcText.pill3}
          </button>
        </div>
        ` : ''}
      </div>

      <div style="padding:12px 14px; background:var(--bg-surface); border-radius:10px; border-left:3.5px solid ${stInfo.badgeColor}; margin-bottom:16px;">
        <div style="font-size:0.72rem; font-weight:800; color:${stInfo.badgeColor}; letter-spacing:0.03em;">${stInfo.badge}</div>
        <div style="font-weight:700; font-size:0.95rem; color:var(--text-white); margin-top:2px;">${stInfo.title}</div>
        <div style="font-size:0.81rem; color:var(--text-secondary); margin-top:4px; line-height:1.45;">${stInfo.desc}</div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap:14px; align-items:center;">
        <div style="background:var(--bg-surface); padding:14px 16px; border-radius:12px; border:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-weight:700; font-size:0.9rem; color:var(--text-white);">${isBirthday ? hcText.childrenPresent : hcText.participants}</div>
            <div style="font-size:0.76rem; color:var(--text-secondary);">${hcText.billedLabel} <strong style="color:var(--laser-cyan);">${billablePlayers} ${hcText.persUnit}</strong> (min. ${modState.formulaMin})</div>
          </div>
          <div style="display:inline-flex; align-items:center; gap:10px;">
            <button type="button" id="btn-portal-dec-players" style="width:34px; height:34px; border-radius:50%; border:1px solid #CBD5E1; background:#FFFFFF; color:#0F172A; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; padding:0;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
            <span id="portal-mod-players-val" style="font-size:1.15rem; font-weight:700; color:#0F172A; min-width:28px; text-align:center; font-variant-numeric:tabular-nums;">${currentPlayers}</span>
            <button type="button" id="btn-portal-inc-players" ${incPlayersDisabled ? 'disabled' : ''} style="width:34px; height:34px; border-radius:50%; border:1px solid #CBD5E1; background:#FFFFFF; color:#0F172A; display:inline-flex; align-items:center; justify-content:center; cursor:${incPlayersDisabled ? 'not-allowed' : 'pointer'}; opacity:${incPlayersDisabled ? '0.4' : '1'}; padding:0;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
          </div>
        </div>

        ${isBirthday ? `
        <div style="background:var(--bg-surface); padding:14px 16px; border-radius:12px; border:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:center;">
          <div>
            <div style="font-weight:700; font-size:0.9rem; color:var(--text-white);">${hcText.parentsOpt}</div>
            <div style="font-size:0.76rem; color:var(--text-secondary);">${hcText.parentsSub}</div>
          </div>
          <div style="display:inline-flex; align-items:center; gap:10px;">
            <button type="button" id="btn-portal-dec-parents" style="width:34px; height:34px; border-radius:50%; border:1px solid #CBD5E1; background:#FFFFFF; color:#0F172A; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; padding:0;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
            <span id="portal-mod-parents-val" style="font-size:1.15rem; font-weight:700; color:#23457C; min-width:28px; text-align:center; font-variant-numeric:tabular-nums;">${playingParents}</span>
            <button type="button" id="btn-portal-inc-parents" style="width:34px; height:34px; border-radius:50%; border:1px solid #CBD5E1; background:#FFFFFF; color:#0F172A; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; padding:0;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
          </div>
        </div>
        ` : ''}
      </div>
    </div>
  `;
}


export function initConfirmPortal() {
  applyTenantTheme(getLegalConfig().brandPrimaryHex, getLegalConfig().brandSecondaryHex);
  setupLanguageSwitcher();
  loadBookingFromUrl();
}

function setupLanguageSwitcher() {
  document.querySelectorAll('.portal-nav .lang-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const lang = e.currentTarget.dataset.lang;
      setLang(lang);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('laser_magic_lang', lang);
        localStorage.setItem('laser_admin_lang', lang);
      }
      document.querySelectorAll('.portal-nav .lang-btn').forEach(b => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      renderPortal();
    });
  });
}

async function loadBookingFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const id = (params.get('id') || '').trim();
  const urlToken = (params.get('token') || '').trim();
  const urlLang = params.get('lang');
  const paidFlag = params.get('paid') === '1';
  portalAccessDenied = false;
  portalAccessToken = urlToken;
  isRemotePortalBooking = false;

  if (id) {
    const found = store.getById(id);
    if (found && verifyBookingAccessToken(found, urlToken)) {
      currentBooking = found;
    } else if (urlToken && urlToken.length >= 12 && !(typeof window !== 'undefined' && window.__LASER_AUDIT_OFFLINE__)) {
      const root = document.getElementById('portal-root');
      if (root) {
        root.innerHTML = `<div class="portal-card" style="text-align:center; padding:44px;"><p style="color:var(--text-secondary);">Chargement sécurisé de votre dossier...</p></div>`;
      }
      try {
        const res = await fetch(`/.netlify/functions/public-booking?action=get_portal&id=${encodeURIComponent(id)}&token=${encodeURIComponent(urlToken)}`);
        const data = await res.json().catch(() => null);
        if (res.ok && data?.ok && data.booking) {
          isRemotePortalBooking = true;
          currentBooking = store.upsertRemoteBookingForCache(data.booking);
        } else {
          currentBooking = null;
          portalAccessDenied = res.status === 401 || res.status === 403 || Boolean(found || !IS_DEMO_MODE);
        }
      } catch {
        currentBooking = null;
        portalAccessDenied = Boolean(found || urlToken || !IS_DEMO_MODE);
      }
    } else {
      currentBooking = null;
      portalAccessDenied = Boolean(found || urlToken || !IS_DEMO_MODE);
    }
  } else if (IS_DEMO_MODE) {
    // Fallback to first available booking only in local Demo Mode when no ?id= was requested
    const all = store.getAll();
    if (all.length > 0) {
      currentBooking = all[0];
    }
  }

  // Priority: URL lang param > Saved user preference > Booking's saved language > Default
  const savedPref = (typeof localStorage !== 'undefined' ? (localStorage.getItem('laser_magic_lang') || localStorage.getItem('laser_admin_lang')) : null);
  const targetLang = urlLang || savedPref || currentBooking?.lang || 'fr';
  if (['fr', 'nl', 'en'].includes(targetLang)) {
    setLang(targetLang, false);
    document.querySelectorAll('.portal-nav .lang-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.lang === targetLang);
    });
  }

  renderPortal();

  if (paidFlag && currentBooking) {
    const paidToast = targetLang === 'nl'
      ? 'Betaling geregistreerd! Uw reservatie staat in orde.'
      : (targetLang === 'en' ? 'Payment recorded! Your booking is confirmed.' : 'Paiement enregistré ! Votre réservation est confirmée.');
    showToast(paidToast);
  }

  // Listen to store updates
  store.subscribe(() => {
    if (currentBooking) {
      const fresh = store.getById(currentBooking.id);
      if (fresh) {
        currentBooking = fresh;
        renderPortal();
      }
    }
  });
}

function renderPortal() {
  const root = document.getElementById('portal-root');
  if (!root) return;

  const lang = getLang() || 'fr';

  // Update header subtitle
  const headerSub = document.getElementById('portal-brand-sub');
  if (headerSub) {
    headerSub.textContent = lang === 'nl'
      ? 'Klanten Bevestigingsportaal'
      : (lang === 'en' ? 'Client Confirmation Portal' : 'Espace Confirmation Client');
  }

  if (!currentBooking) {
    const notFoundTitles = {
      fr: portalAccessDenied
        ? { title: "Accès refusé · Lien invalide ou expiré", desc: "Le jeton de sécurité de votre espace client ne correspond pas à ce dossier.", btn: "Retourner à l'accueil" }
        : { title: "Dossier introuvable", desc: "Aucune réservation ne correspond à cet identifiant.", btn: "Retourner à l'accueil" },
      nl: portalAccessDenied
        ? { title: "Toegang geweigerd · Ongeldige link", desc: "De beveiligingssleutel van dit portaal komt niet overeen met uw dossier.", btn: "Terug naar startpagina" }
        : { title: "Dossier niet gevonden", desc: "Geen reservatie gevonden voor dit identificatienummer.", btn: "Terug naar startpagina" },
      en: portalAccessDenied
        ? { title: "Access Denied · Invalid Link", desc: "The security token for this client portal link does not match this booking.", btn: "Return to Homepage" }
        : { title: "Booking Not Found", desc: "No booking found matching this reference.", btn: "Return to Homepage" }
    };
    const nf = notFoundTitles[lang] || notFoundTitles.fr;
    root.innerHTML = `
      <div class="portal-card" id="portal-access-error-card" style="text-align:center; padding:50px;">
        <h2 style="color:var(--laser-red);">${nf.title}</h2>
        <p style="color:var(--text-secondary); margin-top:8px;">${nf.desc}</p>
        <a href="./index.html" class="btn btn-primary" style="margin-top:20px;">${nf.btn}</a>
      </div>
    `;
    const errFooter = document.getElementById('portal-legal-footer');
    if (errFooter) {
      errFooter.innerHTML = getLegalFooterHtml(lang);
      bindLegalModalTriggers(errFooter, () => getLang() || lang || 'fr');
    }
    return;
  }

  const b = currentBooking;
  const isConfirmed = !!b.clientConfirmedAt || b.status === 'confirmed';
  const child = b.childName
    ? `${b.childName} (${b.childAge || 10} ${lang === 'nl' ? 'jaar' : (lang === 'en' ? 'yrs' : 'ans')})`
    : null;
  const depositPaid = b.depositPaid || 0;
  const balanceDue = b.balanceDue ?? Math.max(0, (b.totalAmount || 0) - depositPaid);

  // Update HTML document title
  document.title = lang === 'nl'
    ? `Bevestiging van Reservatie #${b.id} - Laser Magic`
    : (lang === 'en' ? `Booking Confirmation #${b.id} - Laser Magic` : `Confirmation de Réservation #${b.id} - Laser Magic`);

  const labels = {
    fr: {
      statusConfirmedTitle: "Présence confirmée par l'organisateur",
      statusConfirmedSub: b.clientConfirmedAt ? `Validé en ligne le ${new Date(b.clientConfirmedAt).toLocaleDateString('fr-BE')} à ${new Date(b.clientConfirmedAt).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}` : "Votre créneau est verrouillé et réservé.",
      statusPendingTitle: "Action requise : Confirmez votre réservation",
      statusPendingSub: "Merci de valider votre venue en 1 clic pour que notre équipe prépare les gilets et le goûter.",
      btnConfirmNow: "Je confirme ma présence",
      bookingDetails: "Détails de l'événement",
      clientName: "Organisateur",
      package: "Formule choisie",
      dateTime: "Date & Créneau",
      arena: "Arène de jeu",
      players: "Nombre de joueurs",
      playersSuffix: "participants",
      celebrant: "Enfant fêté",
      finance: "Règlement & Acompte",
      totalPrice: "Total formule",
      depositPaid: "Acompte réglé",
      balanceDue: "Solde restant à régler sur place",
      balanceDesc: `Le solde restant de ${formatMoney(balanceDue)} est payable directement au comptoir de Laser Magic à votre arrivée (Bancontact, Carte ou Espèces).`,
      depositValidated: "Acompte 30% Validé",
      depositPending: "À régler sur place",
      rosterTitle: "Composition des Équipes (Préparation des Blasters)",
      rosterSub: "Indiquez les prénoms des enfants pour préparer les feuilles de score et les gilets personnalisés.",
      teamRed: "Équipe Rouge",
      teamBlue: "Équipe Bleue",
      playerPlaceholder: "Prénom joueur",
      maxPlayersText: "joueurs max",
      btnSaveRoster: "Enregistrer la composition",
      dietaryTitle: "Régimes alimentaires & Remarques",
      dietaryPlaceholder: "Allergies aux arachides, intolérance au gluten, préférence bonbons sans gélatine...",
      btnSaveNotes: "Mettre à jour les remarques",
      guidelinesTitle: "Recommandations importantes le jour J",
      guideline1: "Arrivez impérativement 15 minutes avant le début pour le briefing tactique et l'habillage des gilets.",
      guideline2: "Chaussures plates ou baskets obligatoires pour courir dans les arènes (pas de talons, tongs ou sabots).",
      guideline3: "Parking gratuit à disposition directement devant le bâtiment Laser Magic.",
      addToCal: "Ajouter à mon agenda (.ics)",
      openMaps: "Itinéraire Google Maps",
      callCenter: "Appeler le centre",
      statusValidatedPill: `Dossier #${b.id} Validé`,
      categoryBirthday: "Anniversaire Laser Magic",
      categoryStandard: "Session Laser Game",
      tableLabel: "Table N°",
      addonsTitle: "Options incluses :",
      tableOrderTitle: "Commander à votre Table (Boissons & Pizzas)",
      tableOrderSub: "Commandez directement vos rafraîchissements, carafes et snacks sur la note de votre table.",
      tableOrderBtn: "Ouvrir le Menu de Commande à Table"
    },
    nl: {
      statusConfirmedTitle: "Aanwezigheid bevestigd door organisator",
      statusConfirmedSub: b.clientConfirmedAt ? `Online gevalideerd op ${new Date(b.clientConfirmedAt).toLocaleDateString('nl-BE')} om ${new Date(b.clientConfirmedAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}` : "Uw tijdslot is vergrendeld en gereserveerd.",
      statusPendingTitle: "Actie vereist: Bevestig uw reservatie",
      statusPendingSub: "Gelieve uw komst in 1 klik te bevestigen zodat ons team de harnassen en het vieruurtje kan voorbereiden.",
      btnConfirmNow: "Ik bevestig mijn aanwezigheid",
      bookingDetails: "Details van het evenement",
      clientName: "Organisator",
      package: "Gekozen formule",
      dateTime: "Datum & Tijdslot",
      arena: "Laser arena",
      players: "Aantal spelers",
      playersSuffix: "deelnemers",
      celebrant: "Jarige",
      finance: "Betaling & Voorschot",
      totalPrice: "Totaalbedrag formule",
      depositPaid: "Voldaan voorschot",
      balanceDue: "Resterend saldo ter plaatse",
      balanceDesc: `Het resterende saldo van ${formatMoney(balanceDue)} kan bij aankomst aan de receptie van Laser Magic worden betaald (Bancontact, Kaart of Contant).`,
      depositValidated: "Voorschot voldaan",
      depositPending: "Ter plaatse te betalen",
      rosterTitle: "Teamsamenstelling (Voorbereiding Blasters)",
      rosterSub: "Geef de voornamen van de kinderen door voor de gepersonaliseerde scorebladen en vesten.",
      teamRed: "Rode Team",
      teamBlue: "Blauwe Team",
      playerPlaceholder: "Voornaam speler",
      maxPlayersText: "max spelers",
      btnSaveRoster: "Samenstelling opslaan",
      dietaryTitle: "Dieetwensen & Opmerkingen",
      dietaryPlaceholder: "Pinda-allergieën, glutenvrij, halal...",
      btnSaveNotes: "Opmerkingen bijwerken",
      guidelinesTitle: "Belangrijke richtlijnen op de dag zelf",
      guideline1: "Kom 15 minuten vooraf aan voor de tactische briefing en uitrusting.",
      guideline2: "Platte schoenen of sportschoenen verplicht om te rennen in de arena's.",
      guideline3: "Gratis parking beschikbaar recht voor het Laser Magic gebouw.",
      addToCal: "Toevoegen aan agenda (.ics)",
      openMaps: "Google Maps routebeschrijving",
      callCenter: "Centrum bellen",
      statusValidatedPill: `Dossier #${b.id} Bevestigd`,
      categoryBirthday: "Laser Magic Verjaardagsfeest",
      categoryStandard: "Laser Game Sessie",
      tableLabel: "Tafel Nr.",
      addonsTitle: "Inbegrepen opties :",
      tableOrderTitle: "Bestellen aan uw Tafel (Drankjes & Snacks)",
      tableOrderSub: "Bestel uw drankjes, kannen en pizza's rechtstreeks op de rekening van uw tafel.",
      tableOrderBtn: "Open Tafel Bestelmenu"
    },
    en: {
      statusConfirmedTitle: "Attendance confirmed by organizer",
      statusConfirmedSub: b.clientConfirmedAt ? `Validated online on ${new Date(b.clientConfirmedAt).toLocaleDateString('en-GB')} at ${new Date(b.clientConfirmedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : "Your slot is locked and ready.",
      statusPendingTitle: "Action required: Confirm your booking",
      statusPendingSub: "Please confirm your attendance in 1 click so our team can prepare vests and party snacks.",
      btnConfirmNow: "Confirm my attendance",
      bookingDetails: "Party Details",
      clientName: "Organizer",
      package: "Selected Package",
      dateTime: "Date & Time Slot",
      arena: "Game Arena",
      players: "Number of guests",
      playersSuffix: "guests",
      celebrant: "Birthday child",
      finance: "Payment & Deposit",
      totalPrice: "Total package amount",
      depositPaid: "Deposit paid online",
      balanceDue: "Balance due on-site",
      balanceDesc: `The remaining balance of ${formatMoney(balanceDue)} is payable at the Laser Magic front desk upon arrival (Bancontact, Card or Cash).`,
      depositValidated: "Deposit confirmed",
      depositPending: "Due on arrival",
      rosterTitle: "Team Rosters (Blaster Preparation)",
      rosterSub: "Provide children's first names for personalized scorecards and laser vests.",
      teamRed: "Red Team",
      teamBlue: "Blue Team",
      playerPlaceholder: "Player name",
      maxPlayersText: "max players",
      btnSaveRoster: "Save team rosters",
      dietaryTitle: "Dietary Requirements & Notes",
      dietaryPlaceholder: "Peanut allergies, gluten-free, halal snack preferences...",
      btnSaveNotes: "Update dietary notes",
      guidelinesTitle: "Important Guidelines for Game Day",
      guideline1: "Please arrive 15 minutes early for safety briefing and vest gear-up.",
      guideline2: "Closed-toe athletic shoes mandatory (no sandals or heels allowed).",
      guideline3: "Free on-site parking available directly in front of Laser Magic.",
      addToCal: "Add to Calendar (.ics)",
      openMaps: "Google Maps Directions",
      callCenter: "Call Center",
      statusValidatedPill: `Booking #${b.id} Confirmed`,
      categoryBirthday: "Laser Magic Birthday Party",
      categoryStandard: "Laser Game Session",
      tableLabel: "Table No.",
      addonsTitle: "Included add-ons :",
      tableOrderTitle: "Order at your Table (Drinks & Snacks)",
      tableOrderSub: "Order your drinks, pitchers and pizzas directly on your table tab.",
      tableOrderBtn: "Open Table Ordering Menu"
    }
  }[lang] || {};

  const arenaMap = {
    fr: { jungle: 'Arène Jungle', prison: 'Arène Prison', combined: 'Mode Fusion (2 Arènes)' },
    nl: { jungle: 'Jungle Arena', prison: 'Prison Arena', combined: 'Gekoppelde Modus (2 Arena\'s)' },
    en: { jungle: 'Jungle Arena', prison: 'Prison Arena', combined: 'Fusion Mode (2 Arenas)' }
  };
  const arenaName = (arenaMap[lang] && arenaMap[lang][b.arena]) || arenaMap.fr[b.arena] || 'Jungle Arena';
  const packageName = getPackageTitle(b.packageId, lang) || b.packageName;

  // Roster arrays
  const redTeam = (b.teams && b.teams.red) || [];
  const blueTeam = (b.teams && b.teams.blue) || [];
  const halfPlayers = Math.ceil(b.players / 2);

  const packageImageMap = {
    sweet: '/images/package-sweet.jpg',
    fun: '/images/package-fun.jpg',
    vip: '/images/package-vip.jpg',
    standard1: '/images/package-standard.jpg',
    standard2: '/images/package-standard.jpg',
    standard3: '/images/package-standard.jpg'
  };
  const pkgImg = b.packageImage || packageImageMap[b.packageId] || '/images/package-fun.jpg';

  root.innerHTML = `
    <!-- Status Banner -->
    <div class="status-banner ${isConfirmed ? 'confirmed' : 'pending'}">
      <div class="status-info">
        <div class="status-badge-icon ${isConfirmed ? 'confirmed' : 'pending'}">
          ${isConfirmed ? icon('check', '', 28) : icon('clock', '', 28)}
        </div>
        <div>
          <h2 style="font-size:1.35rem; color:var(--text-white); margin:0 0 4px 0;">
            ${isConfirmed ? labels.statusConfirmedTitle : labels.statusPendingTitle}
          </h2>
          <p style="color:var(--text-secondary); margin:0; font-size:0.88rem;">
            ${isConfirmed ? labels.statusConfirmedSub : labels.statusPendingSub}
          </p>
        </div>
      </div>
      <div>
        ${!isConfirmed ? `
          <button type="button" class="btn btn-primary btn-lg" id="btn-portal-confirm-attendance">
            ${icon('check', '', 18)}
            <span>${labels.btnConfirmNow}</span>
          </button>
        ` : `
          <div style="display:flex; align-items:center; gap:8px; color:var(--laser-green); font-weight:700;">
            ${icon('check', '', 18)}
            <span>${labels.statusValidatedPill}</span>
          </div>
        `}
      </div>
    </div>

    ${(b.status === 'option' || b.status === 'quote') ? `
    <!-- Section 4.1: Electronic Quote Acceptance ("Bon pour accord") -->
    <div class="portal-card" style="border-left:4px solid var(--laser-cyan);">
      <div class="portal-card-header">
        <div class="portal-card-title">
          ${icon('fileText', 'text-cyan', 20)}
          <span>${lang === 'nl' ? 'Offerte & Optie (7 dagen) — Elektronisch akkoord' : (lang === 'en' ? 'Quote & 7-Day Option — Electronic Sign-Off' : 'Devis & Option 7 Jours — Bon pour accord électronique')}</span>
        </div>
        <span class="badge" style="background:#EFF6FF; color:#1D4ED8; border:1px solid #BFDBFE; font-weight:700; font-size:0.75rem;">
          ${b.optionExpiresAt ? `${lang === 'en' ? 'Expires' : 'Expire le'} ${new Date(b.optionExpiresAt).toLocaleDateString('fr-BE')}` : 'Option 7j'}
        </span>
      </div>
      <p style="font-size:0.86rem; color:var(--text-secondary); margin:0 0 14px 0; line-height:1.45;">
        ${lang === 'nl'
        ? 'Onderteken dit elektronische akkoord (naam en functie) om uw optie om te zetten in een definitieve reservatie met betaalverplichting volgens het B2B-facturatieschema.'
        : (lang === 'en'
          ? 'Enter your full name and job role to sign this quote electronically ("Bon pour accord") and convert your 7-day hold into a confirmed corporate booking.'
          : 'Renseignez votre nom complet et votre fonction pour signer électroniquement le « Bon pour accord » et transformer cette option en réservation ferme avec facturation.')}
      </p>
      ${Array.isArray(b.quoteOptions) && b.quoteOptions.length > 1 ? `
        <div style="margin-bottom:14px;">
          <div style="font-size:0.8rem; font-weight:700; color:var(--text-white); margin-bottom:8px;">
            Comparer et sélectionner votre formule avant signature (${b.billablePlayers || b.players} participants) :
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px;">
            ${b.quoteOptions.map((opt, idx) => {
            const isPicked = Number(b.selectedQuoteOptionIndex || 0) === idx;
            const estTotal = Math.round(((b.billablePlayers || b.players || 10) * Number(opt.unitPrice || 0)) * 100) / 100;
            return `
                <button type="button" class="btn ${isPicked ? 'btn-primary' : 'btn-secondary'}" data-pick-quote-opt="${idx}" style="height:auto !important; min-height:54px !important; max-height:none !important; padding:10px 14px !important; border-radius:12px !important; justify-content:space-between; text-align:left; white-space:normal !important;">
                  <div>
                    <div style="font-weight:700; font-size:0.84rem;">${escapeHtml(opt.label)}</div>
                    <div style="font-size:0.74rem; opacity:0.85;">${formatMoney(opt.unitPrice)} / pers.</div>
                  </div>
                  <strong style="font-size:0.95rem;">${formatMoney(estTotal)}</strong>
                </button>
              `;
          }).join('')}
          </div>
        </div>
      ` : ''}
      <form id="portal-quote-accept-form" style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div>
          <label for="portal-quote-signer-name" style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">${lang === 'nl' ? 'Volledige naam' : (lang === 'en' ? 'Full name' : 'Nom et prénom du signataire')}</label>
          <input type="text" id="portal-quote-signer-name" class="player-tag-input" required value="${escapeHtml(b.customerName || '')}" placeholder="Ex: Marc Peeters">
        </div>
        <div>
          <label for="portal-quote-signer-role" style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">${lang === 'nl' ? 'Functie / Dienst' : (lang === 'en' ? 'Role / Department' : 'Fonction / Service')}</label>
          <input type="text" id="portal-quote-signer-role" class="player-tag-input" required value="${escapeHtml(b.contactRole || '')}" placeholder="Ex: HR Manager / Office Coordinator">
        </div>
        <div id="portal-quote-error" style="grid-column:span 2; font-size:0.8rem; color:var(--laser-red); font-weight:600; display:none;"></div>
        <div style="grid-column:span 2; display:flex; justify-content:flex-end;">
          <button type="submit" class="btn btn-primary" id="btn-portal-accept-quote">
            ${icon('check', '', 16)}
            <span>${lang === 'nl' ? 'Offerte ondertekenen (Akkoord & Bevestigen)' : (lang === 'en' ? 'Sign Electronic Quote Approval' : 'Signer le Bon pour accord (Commande ferme)')}</span>
          </button>
        </div>
      </form>
    </div>
    ` : ''}

    <!-- Booking Details Card with Hero Photo Banner -->
    <div class="portal-card" style="padding:0; overflow:hidden;">
      <div class="portal-package-hero" style="background-image:url('${pkgImg}');">
        <div class="portal-package-hero-overlay"></div>
        <div class="portal-package-hero-content">
          <div>
            <span class="badge ${b.packageId === 'vip' ? 'badge-pink' : 'badge-cyan'}" style="margin-bottom:6px; display:inline-block; font-size:0.75rem;">
              ${b.category === 'birthday' ? labels.categoryBirthday : labels.categoryStandard}
            </span>
            <h2 style="font-size:1.6rem; color:#fff; margin:0; font-family:var(--font-display);">${escapeHtml(packageName)}</h2>
          </div>
          <div style="text-align:right;">
            <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
              <span class="badge" style="background:rgba(255,255,255,0.92); color:#23457C; font-weight:800; border:1px solid #C5D4EB; padding:3px 10px; border-radius:9999px; font-size:0.75rem;">
                TICKET N° ${String(b.orderNumber || 42).padStart(3, '0')}
              </span>
              <span class="status-pill status-${escapeHtml(b.status)}">${t('status' + b.status.charAt(0).toUpperCase() + b.status.slice(1))}</span>
              <div style="font-size:0.8rem; color:rgba(255,255,255,0.85);">#${escapeHtml(b.id)}</div>
            </div>
          </div>
        </div>
      </div>

      <div style="padding: 24px;">
        <div class="details-grid">
          <div class="detail-item">
            <div class="detail-label">${labels.clientName}</div>
            <div class="detail-val">${escapeHtml(b.customerName)}</div>
            <div style="font-size:0.78rem; color:var(--text-secondary); margin-top:2px;">${escapeHtml(b.phone)}</div>
          </div>
          <div class="detail-item">
            <div class="detail-label">${labels.dateTime}</div>
            <div class="detail-val" style="color:var(--laser-cyan);">${escapeHtml(b.date)}</div>
            <div style="font-size:0.82rem; color:var(--text-secondary); margin-top:2px;">${escapeHtml(b.timeSlot)}</div>
          </div>
          <div class="detail-item">
            <div class="detail-label">${labels.package}</div>
            <div class="detail-val">${escapeHtml(packageName)}</div>
            <div style="font-size:0.78rem; color:var(--text-secondary); margin-top:2px;">${labels.tableLabel} ${b.tableNumber}</div>
          </div>
          <div class="detail-item">
            <div class="detail-label">${labels.arena} & ${labels.players}</div>
            <div class="detail-val">${escapeHtml(arenaName)}</div>
            <div style="font-size:0.82rem; color:var(--laser-pink); font-weight:700; margin-top:2px;">${b.players} ${labels.playersSuffix}${b.billablePlayers && b.billablePlayers > b.players ? ` (${b.billablePlayers} facturés)` : ''}</div>
          </div>
          ${child ? `
          <div class="detail-item" style="border-left: 3px solid var(--laser-pink);">
            <div class="detail-label" style="color:var(--laser-pink);">${labels.celebrant}</div>
            <div class="detail-val">${escapeHtml(child)}</div>
          </div>` : ''}
        </div>

        ${(b.addons && b.addons.length > 0) ? `
          <div style="margin-top:16px; padding-top:16px; border-top:1px solid var(--border-subtle); display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
            <span style="font-size:0.8rem; color:var(--text-muted); font-weight:600; text-transform:uppercase;">${labels.addonsTitle}</span>
            ${b.addons.map(a => `
              <span class="badge" style="background:#EBF0F8; border:1px solid #C5D4EB; color:#23457C; padding:4px 10px; font-size:0.82rem; border-radius:999px;">
                + ${escapeHtml(a.name)} (${a.qty}×)
              </span>
            `).join('')}
          </div>
        ` : ''}
      </div>
    </div>

    <!-- SECTION 2 (CAHIER DES CHARGES): 3-STATE HEADCOUNT MODIFICATION BLOCK (Directly above Règlement & Acompte) -->
    ${buildHeadcountEditorCardHtml(b, lang)}

    <!-- Payment & Deposit Card -->
    <div class="portal-card">
      <div class="portal-card-header">
        <div class="portal-card-title">
          ${icon('creditCard', 'text-green', 20)}
          <span>${labels.finance}</span>
        </div>
        <span style="font-size:0.82rem; color:var(--laser-green); font-weight:700;">
          ${depositPaid > 0 ? labels.depositValidated : labels.depositPending}
        </span>
      </div>

      ${(b.barTabTotal || 0) > 0 ? `
      <div class="finance-row">
        <span style="color:var(--text-secondary);">Formule &amp; Extras :</span>
        <strong style="color:var(--text-white);">${formatMoney((b.subtotal || 0) + (b.addonsTotal || 0))}</strong>
      </div>
      <div class="finance-row">
        <span style="color:var(--text-secondary);">Ardoise Bar &amp; Snacks :</span>
        <strong style="color:var(--laser-amber);">+${formatMoney(b.barTabTotal)}</strong>
      </div>` : ''}
      <div class="finance-row">
        <span style="color:var(--text-secondary);">${labels.totalPrice} :</span>
        <strong style="color:var(--text-white);">${formatMoney(b.totalAmount)}</strong>
      </div>
      <div class="finance-row">
        <span style="color:var(--text-secondary);">${labels.depositPaid} :</span>
        <strong style="color:var(--laser-green);">${formatMoney(depositPaid)}</strong>
      </div>
      <div class="finance-row" style="font-size:1.1rem; padding-top:14px;">
        <span style="color:var(--text-white); font-weight:700;">${labels.balanceDue} :</span>
        <strong style="color:var(--laser-cyan); font-weight:800;">${formatMoney(balanceDue)}</strong>
      </div>
      <p style="font-size:0.78rem; color:var(--text-muted); margin-top:10px;">
        ${labels.balanceDesc}
      </p>
    </div>

    <!-- SECTION 2 (CAHIER DES CHARGES): DYNAMIC PARTY TIMELINE & HOUSE RULES ("Comment va se dérouler la fête") -->
    ${buildPartyTimelineCardHtml(b, lang)}

    ${b.isCorporate ? `
    <!-- Corporate / B2B Facturation Card -->
    <div class="portal-card" style="border-left:4px solid var(--laser-cyan);">
      <div class="portal-card-header">
        <div class="portal-card-title">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--laser-cyan)" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
          <span>Facturation Entreprise & Team Building (B2B)</span>
        </div>
        <span class="badge" style="background:#EBF8F1; color:#15803D; border:1px solid #BBF7D0; font-weight:700; font-size:0.75rem;">
          TVA Validée VIES UE
        </span>
      </div>
      <div class="details-grid">
        <div class="detail-item">
          <div class="detail-label">Entreprise</div>
          <div class="detail-val">${escapeHtml(b.companyName || b.customerName)}</div>
          ${b.contactRole ? `<div style="font-size:0.78rem; color:var(--text-secondary); margin-top:2px;">${escapeHtml(b.contactRole)}</div>` : ''}
        </div>
        <div class="detail-item">
          <div class="detail-label">N° de TVA Intracommunautaire</div>
          <div class="detail-val" style="color:var(--laser-cyan); font-family:monospace;">${escapeHtml(b.vatNumber || 'BE 0477.123.456')}</div>
        </div>
        <div class="detail-item" style="grid-column: span 2;">
          <div class="detail-label">Adresse de facturation (Google Maps)</div>
          <div class="detail-val" style="font-size:0.92rem; font-weight:600;">${escapeHtml(typeof b.billingAddress === 'object' ? (b.billingAddress?.formatted || 'Avenue Louise 149, 1050 Bruxelles, Belgique') : (b.billingAddress === '[object Object]' ? 'Avenue Louise 149, 1050 Bruxelles, Belgique' : (b.billingAddress || 'Avenue Louise 149, 1050 Bruxelles, Belgique')))}</div>
        </div>
        <div class="detail-item" style="grid-column: span 2;">
          <div class="detail-label">Bon de commande / Référence PO (Section 5.4 · Encodage avant J-15)</div>
          <form id="portal-po-form" style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:4px;">
            <input type="text" id="portal-po-input" class="player-tag-input" style="flex:1; min-width:180px; margin-bottom:0;" maxlength="80" placeholder="Ex: PO-2026-FIN42" value="${escapeHtml(b.poNumber || '')}">
            <button type="submit" class="btn btn-secondary btn-sm" id="btn-portal-save-po">
              ${icon('save', '', 14)}
              <span>${b.poNumber ? 'Mettre à jour le PO' : 'Enregistrer le N° PO'}</span>
            </button>
          </form>
          ${b.poSubmittedAt ? `<div style="font-size:0.75rem; color:var(--laser-green); margin-top:4px;">PO encodé le ${new Date(b.poSubmittedAt).toLocaleDateString('fr-BE')}</div>` : ''}
        </div>
        ${b.quoteAcceptedBy ? `
        <div class="detail-item" style="grid-column: span 2; border-left:3px solid var(--laser-green);">
          <div class="detail-label" style="color:var(--laser-green);">Bon pour accord électronique enregistré</div>
          <div class="detail-val" style="font-size:0.9rem;">${escapeHtml(b.quoteAcceptedBy)} (${escapeHtml(b.quoteAcceptedRole || 'Signataire')}) · ${b.quoteAcceptedAt ? new Date(b.quoteAcceptedAt).toLocaleString('fr-BE') : ''}</div>
        </div>` : ''}
      </div>
    </div>
    ` : ''}

    <!-- Team Rosters Form -->
    <div class="portal-card">
      <div class="portal-card-header">
        <div class="portal-card-title">
          ${icon('users', 'text-cyan', 20)}
          <span>${labels.rosterTitle}</span>
        </div>
      </div>
      <p style="color:var(--text-secondary); font-size:0.88rem; margin-bottom:18px;">
        ${labels.rosterSub}
      </p>

      <form id="portal-roster-form">
        <div class="roster-grid">
          <div class="team-box red">
            <div class="team-title" style="color:var(--laser-pink);">
              <span>${labels.teamRed}</span>
              <span style="font-size:0.75rem; color:var(--text-muted);">${halfPlayers} ${labels.maxPlayersText}</span>
            </div>
            ${Array.from({ length: halfPlayers }).map((_, i) => `
              <input type="text" class="player-tag-input" data-team="red" data-idx="${i}" placeholder="${labels.playerPlaceholder} ${i + 1}" value="${escapeHtml(redTeam[i] || '')}">
            `).join('')}
          </div>

          <div class="team-box blue">
            <div class="team-title" style="color:var(--laser-cyan);">
              <span>${labels.teamBlue}</span>
              <span style="font-size:0.75rem; color:var(--text-muted);">${halfPlayers} ${labels.maxPlayersText}</span>
            </div>
            ${Array.from({ length: halfPlayers }).map((_, i) => `
              <input type="text" class="player-tag-input" data-team="blue" data-idx="${i}" placeholder="${labels.playerPlaceholder} ${i + 1}" value="${escapeHtml(blueTeam[i] || '')}">
            `).join('')}
          </div>
        </div>

        <div style="margin-top:18px; display:flex; justify-content:flex-end;">
          <button type="submit" class="btn btn-secondary btn-sm">
            ${icon('save', '', 14)}
            <span>${labels.btnSaveRoster}</span>
          </button>
        </div>
      </form>
    </div>

      <!-- Dietary Notes & Special Requests -->
    <div class="portal-card">
      <div class="portal-card-header">
        <div class="portal-card-title">
          ${icon('utensils', 'text-amber', 20)}
          <span>${labels.dietaryTitle}</span>
        </div>
        <button type="button" data-legal-doc="allergens" style="background:none; border:none; padding:0; color:var(--laser-cyan); font-size:0.78rem; font-weight:700; text-decoration:underline; cursor:pointer;">
          ${lang === 'nl' ? 'Allergenen (EU 1169/2011)' : (lang === 'en' ? 'Allergens (EU 1169/2011)' : 'Allergènes (UE 1169/2011)')}
        </button>
      </div>
      <p style="font-size:0.76rem; color:var(--text-muted); margin:0 0 10px 0;">
        ${lang === 'nl'
      ? 'AVG Art. 9: Deze gegevens worden uitsluitend gebruikt voor de keukenveiligheid en na het evenement gewist.'
      : (lang === 'en'
        ? 'GDPR Art. 9: Processed solely for catering food safety and removed/anonymized after the event.'
        : 'RGPD Art. 9 : Ces informations ne servent qu\'à la sécurité alimentaire de l\'événement et sont purgées après celui-ci.')}
      </p>
      <form id="portal-dietary-form">
        <textarea id="portal-notes-input" class="form-textarea" rows="3" placeholder="${labels.dietaryPlaceholder}" style="width:100%; box-sizing:border-box;">${escapeHtml(b.specialNotes || '')}</textarea>
        <div style="margin-top:14px; display:flex; justify-content:flex-end;">
          <button type="submit" class="btn btn-secondary btn-sm">
            ${icon('save', '', 14)}
            <span>${labels.btnSaveNotes}</span>
          </button>
        </div>
      </form>
    </div>

    <!-- Important Guidelines & GPS Navigation -->
    <div class="portal-card">
      <div class="portal-card-header">
        <div class="portal-card-title">
          ${icon('shield', 'text-green', 20)}
          <span>${labels.guidelinesTitle}</span>
        </div>
      </div>

      <div class="checklist-item">
        <div style="color:var(--laser-green);">${icon('check', '', 18)}</div>
        <span>${labels.guideline1}</span>
      </div>
      <div class="checklist-item">
        <div style="color:var(--laser-green);">${icon('check', '', 18)}</div>
        <span>${labels.guideline2}</span>
      </div>
      <div class="checklist-item">
        <div style="color:var(--laser-green);">${icon('check', '', 18)}</div>
        <span>${labels.guideline3}</span>
      </div>

      <div style="display:flex; gap:12px; flex-wrap:wrap; margin-top:24px; padding-top:18px; border-top:1px solid var(--border-subtle);">
        <button type="button" class="btn btn-secondary" id="btn-download-portal-ics">
          ${icon('calendar', '', 16)}
          <span>${labels.addToCal}</span>
        </button>
        <button type="button" class="btn btn-secondary" id="btn-download-wallet-pass">
          ${icon('download', '', 16)}
          <span>Billet Wallet Pass (PDF)</span>
        </button>
        <a href="https://maps.google.com/?q=Laser+Magic+Vilvoorde" target="_blank" class="btn btn-secondary">
          ${icon('mapPin', '', 16)}
          <span>${labels.openMaps}</span>
        </a>
        <a href="tel:+3222532222" class="btn btn-secondary">
          ${icon('phone', '', 16)}
          <span>${labels.callCenter} (+32 2 253 22 22)</span>
        </a>
      </div>
    </div>

    ${(() => {
      const rsvpTok = new URLSearchParams(window.location.search).get('rsvp') || '';
      const showRsvpSection = b.isCorporate || Boolean(rsvpTok);
      if (!showRsvpSection) return '';
      const invites = Array.isArray(b.guestInvites) ? b.guestInvites : [];
      const summary = b.guestDietarySummary || summarizeGuestDietaries(invites);
      const isSurprise = b.inviteMode === 'surprise';
      return `
        <div class="portal-card" id="portal-rsvp-card">
          <div class="portal-card-header">
            <div class="portal-card-title">
              ${icon('users', 'text-cyan', 20)}
              <span>${rsvpTok ? 'Confirmation de Présence (RSVP Invité)' : 'Invitations Nominatives & Régimes (Normal / Surprise)'}</span>
            </div>
            <span class="badge" style="background:#EFF6FF; color:#1D4ED8; border:1px solid #BFDBFE; font-weight:700; font-size:0.75rem;">
              Mode : ${isSurprise ? 'Mystère / Surprise' : 'Normal'}
            </span>
          </div>

          ${rsvpTok ? `
            <p style="font-size:0.86rem; color:var(--text-secondary); margin:0 0 12px 0;">
              ${isSurprise ? 'Vous participez à un événement surprise ! Confirmez votre présence et précisez vos préférences alimentaires.' : `Événement du ${escapeHtml(b.date)} (${escapeHtml(b.timeSlot)}). Confirmez votre venue et vos éventuelles allergies pour la cuisine.`}
            </p>
            <form id="portal-guest-rsvp-form" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Votre prénom et nom *</label>
                <input type="text" id="rsvp-guest-name" class="player-tag-input" required placeholder="Ex: Camille Martin">
              </div>
              <div>
                <label style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Statut de participation *</label>
                <select id="rsvp-guest-status" class="player-tag-input">
                  <option value="going">Je participe</option>
                  <option value="declined">Je ne pourrai pas venir</option>
                </select>
              </div>
              <div>
                <label style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Préférence alimentaire</label>
                <select id="rsvp-guest-diet" class="player-tag-input">
                  <option value="standard">Standard</option>
                  <option value="halal">Halal</option>
                  <option value="vegetarian">Végétarien</option>
                  <option value="vegan">Vegan</option>
                </select>
              </div>
              <div>
                <label style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Allergies éventuelles</label>
                <input type="text" id="rsvp-guest-allergies" class="player-tag-input" placeholder="Ex: Fruits à coque, lactose">
              </div>
              <div>
                <label style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Date de naissance (optionnel)</label>
                <input type="date" id="rsvp-guest-dob" class="player-tag-input">
              </div>
              <div style="display:flex; align-items:center; gap:8px; padding-top:16px;">
                <input type="checkbox" id="rsvp-guest-optin" style="width:18px; height:18px;">
                <label for="rsvp-guest-optin" style="font-size:0.76rem; color:var(--text-secondary);">Accord RGPD pour conserver ma date de naissance (offres anniv.)</label>
              </div>
              <div style="grid-column:span 2; display:flex; justify-content:flex-end;">
                <button type="submit" class="btn btn-primary">Valider mon RSVP</button>
              </div>
            </form>
          ` : `
            <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
              <span class="badge" style="background:#ECFDF5; color:#15803D; border:1px solid #BBF7D0; padding:4px 10px;">Confirmés : ${summary.goingCount}</span>
              <span class="badge" style="background:#FEF3C7; color:#B45309; border:1px solid #FDE68A; padding:4px 10px;">En attente : ${summary.pendingCount}</span>
              <span class="badge" style="background:#EBF0F8; color:#23457C; border:1px solid #C5D4EB; padding:4px 10px;">Halal : ${summary.halalCount} · Végé : ${summary.vegetarianCount} · Vegan : ${summary.veganCount}</span>
            </div>
            <form id="portal-hr-invite-form" style="display:flex; flex-direction:column; gap:10px;">
              <div style="display:grid; grid-template-columns:1fr 220px; gap:10px; align-items:end;">
                <div>
                  <label for="portal-hr-emails" style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Coller les e-mails des collaborateurs (séparés par virgule ou retour à la ligne)</label>
                  <textarea id="portal-hr-emails" class="form-textarea" rows="2" style="width:100%; box-sizing:border-box;" placeholder="alice@entreprise.be, bob@entreprise.be"></textarea>
                </div>
                <div>
                  <label for="portal-hr-invite-mode" style="display:block; font-size:0.78rem; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Mode d'envoi</label>
                  <select id="portal-hr-invite-mode" class="player-tag-input" style="margin-bottom:0;">
                    <option value="normal" ${!isSurprise ? 'selected' : ''}>Mode Normal (Lieu affiché)</option>
                    <option value="surprise" ${isSurprise ? 'selected' : ''}>Mode Surprise (Lieu masqué)</option>
                  </select>
                </div>
              </div>
              <div style="display:flex; justify-content:flex-end;">
                <button type="submit" class="btn btn-primary btn-sm">Générer les liens d'invitation nominatifs</button>
              </div>
            </form>
            ${invites.length > 0 ? `
              <div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--border-subtle); font-size:0.8rem;">
                <strong>Invitations générées (${invites.length}) :</strong>
                <div style="display:flex; flex-direction:column; gap:4px; margin-top:6px; max-height:140px; overflow-y:auto;">
                  ${invites.map(inv => `
                    <div style="display:flex; justify-content:space-between; gap:8px; padding:5px 8px; background:var(--bg-surface); border-radius:6px; border:1px solid var(--border-subtle);">
                      <span>${escapeHtml(inv.name || inv.email)} · <strong>${inv.status === 'going' ? 'Présent' : (inv.status === 'declined' ? 'Absent' : 'En attente')}</strong>${inv.dietary && inv.dietary !== 'standard' ? ` (${escapeHtml(inv.dietary)})` : ''}</span>
                      <span style="font-family:monospace; font-size:0.74rem; color:var(--laser-cyan);">rsvp=${escapeHtml(inv.rsvpToken)}</span>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          `}
        </div>

        ${!rsvpTok ? `
        <div class="portal-card" id="portal-hr-history-card">
          <div class="portal-card-header">
            <div class="portal-card-title">
              ${icon('briefcase', 'text-cyan', 20)}
              <span>Espace Entreprise · Historique RH &amp; Réservation rapide</span>
            </div>
            <a href="./widget.html?universe=teambuilding&lang=${encodeURIComponent(lang)}" class="btn btn-secondary btn-sm" style="text-decoration:none;">Réitérer un événement</a>
          </div>
          <div style="display:flex; flex-direction:column; gap:6px; font-size:0.84rem;">
            ${store.getCompanyPortalHistory(b).slice(0, 6).map(h => `
              <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:8px;">
                <div><strong>${escapeHtml(h.date)}</strong> · ${escapeHtml(h.packageName)} (${h.players} pax)</div>
                <div style="font-weight:700; color:var(--laser-cyan);">${formatMoney(h.totalAmount)}</div>
              </div>
            `).join('')}
          </div>
        </div>` : ''}
      `;
    })()}

    <!-- L+1 Satisfaction & Unconditional Google Review Link (PDF p. 17: Google link NEVER gated by star score) -->
    <div class="portal-card" id="portal-review-card">
      <div class="portal-card-header">
        <div class="portal-card-title">
          ${icon('sparkles', 'text-amber', 20)}
          <span>Votre expérience chez Laser Magic</span>
        </div>
        <a href="https://www.google.com/search?q=Laser+Magic+Vilvoorde+avis" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="text-decoration:none;">Laisser un avis sur Google Maps</a>
      </div>
      ${b.clientReview ? `
        <div style="padding:10px 14px; background:#ECFDF5; border:1px solid #BBF7D0; border-radius:10px; font-size:0.86rem; color:#15803D;">
          Merci pour votre note de <strong>${b.clientReview.rating}/5 étoiles</strong> !${b.clientReview.feedbackType === 'internal_followup' ? ' Votre remarque a été transmise directement à notre direction pour suivi.' : ''}
        </div>
      ` : `
        <form id="portal-review-form" style="display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; gap:8px; flex-wrap:wrap;" id="portal-review-stars">
            ${[1, 2, 3, 4, 5].map(st => `
              <button type="button" class="btn btn-secondary" data-review-star="${st}" style="min-width:48px; min-height:44px !important; border-radius:10px !important;">${st} ★</button>
            `).join('')}
          </div>
          <input type="hidden" id="portal-review-rating" value="5">
          <textarea id="portal-review-comment" class="form-textarea" rows="2" placeholder="Un mot sur l'accueil, les arènes ou la restauration..."></textarea>
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <span style="font-size:0.78rem; color:var(--text-muted);">Vous pouvez également publier librement votre avis public sur Google Maps ci-dessus à tout moment.</span>
            <button type="submit" class="btn btn-primary btn-sm">Envoyer mon avis</button>
          </div>
        </form>
      `}
    </div>
  `;

  // Attach event handlers
  setupPortalActions(b, lang);

  const footerEl = document.getElementById('portal-legal-footer');
  if (footerEl) {
    footerEl.innerHTML = getLegalFooterHtml(lang);
    bindLegalModalTriggers(footerEl, () => getLang() || lang || 'fr');
  }
  bindLegalModalTriggers(root, () => getLang() || lang || 'fr');
}

function setupPortalActions(b, lang) {
  // 3-Stage Simulator Switcher (Demo mode only — blocked in production)
  if (IS_DEMO_MODE) {
    document.querySelectorAll('.stage-sim-btn').forEach(btn => {
      btn.onclick = () => {
        simulatedModStage = btn.dataset.stage;
        renderPortal();
      };
    });
  }

  // Headcount Modification Steppers
  const effectiveSimStage = IS_DEMO_MODE ? simulatedModStage : null;
  const modState = store.getParticipantModificationState(b, effectiveSimStage);
  const btnDecPlayers = document.getElementById('btn-portal-dec-players');
  const btnIncPlayers = document.getElementById('btn-portal-inc-players');
  const btnDecParents = document.getElementById('btn-portal-dec-parents');
  const btnIncParents = document.getElementById('btn-portal-inc-parents');

  if (btnDecPlayers) {
    btnDecPlayers.onclick = async () => {
      const cur = b.players || 10;
      if (cur > modState.formulaMin) {
        const nextP = cur - 1;
        store.updateParticipantCountByClient(b.id, { players: nextP, simulatedStage: modState.stage });
        const remoteRes = await syncPortalUpdateRemote(b.id, { players: nextP });
        if (remoteRes && remoteRes.ok === false) {
          showToast(remoteRes.error || 'Modification refusée par le serveur');
          return;
        }
        const billed = Math.max(modState.billableFloor, nextP);
        showToast(nextP < modState.billableFloor
          ? `Présents : ${nextP} (Facturé selon barème ${modState.stage} : ${billed} participants)`
          : `Nombre mis à jour : ${nextP} participants (agenda et solde recalculés)`);
      } else {
        showToast(`Minimum facturé de la formule : ${modState.formulaMin} participants`);
      }
    };
  }

  if (btnIncPlayers) {
    btnIncPlayers.onclick = async () => {
      const cur = b.players || 10;
      if (modState.stage !== 'weekly_open' && cur >= modState.maxAllowed) {
        showToast('Dernière semaine : pour augmenter au-delà du nombre réservé, contactez le centre.');
        return;
      }
      const nextP = cur + 1;
      store.updateParticipantCountByClient(b.id, { players: nextP, simulatedStage: modState.stage });
      const remoteRes = await syncPortalUpdateRemote(b.id, { players: nextP });
      if (remoteRes && remoteRes.ok === false) {
        showToast(remoteRes.error || 'Modification refusée par le serveur');
        return;
      }
      showToast(`Nombre mis à jour : ${nextP} participants (agenda et solde recalculés)`);
    };
  }

  if (btnDecParents) {
    btnDecParents.onclick = async () => {
      const curPar = b.playingParents || 0;
      if (curPar > 0) {
        const nextParents = curPar - 1;
        store.updateParticipantCountByClient(b.id, { players: b.players, playingParents: nextParents, simulatedStage: modState.stage });
        await syncPortalUpdateRemote(b.id, { playingParents: nextParents });
        showToast(`Option Parents joueurs mise à jour : ${nextParents} parent(s)`);
      }
    };
  }

  if (btnIncParents) {
    btnIncParents.onclick = async () => {
      const curPar = b.playingParents || 0;
      const nextParents = curPar + 1;
      store.updateParticipantCountByClient(b.id, { players: b.players, playingParents: nextParents, simulatedStage: modState.stage });
      await syncPortalUpdateRemote(b.id, { playingParents: nextParents });
      showToast(`Option Parents joueurs mise à jour : ${nextParents} parent(s) (+12 €/parent)`);
    };
  }

  // Printable Birthday Invitation with Mandatory "No Food / No Drinks / No Gourdes" Pictogram (Section 2, page 8)
  const btnInvite = document.getElementById('btn-print-birthday-invitation');
  if (btnInvite) {
    btnInvite.onclick = () => {
      const start = b.startTime || (b.timeSlot ? b.timeSlot.split(' - ')[0].trim() : '14:00');
      const end = b.endTime || addMinutesToTimeStr(start, 120);
      const safeChild = escapeHtml(b.childName || (lang === 'nl' ? 'het feestvarken' : (lang === 'en' ? 'the birthday child' : 'mon enfant')));
      const win = window.open('', '_blank', 'width=760,height=820');
      if (!win) {
        const legal = getLegalConfig();
        downloadPdfDocument(`Invitation-${b.id}.pdf`, {
          title: `INVITATION ANNIVERSAIRE - ${b.childName || 'Laser Magic'}`,
          subtitle: `${legal.displayName} · ${legal.parkingAddress}`,
          lines: [
            `Tu es invité(e) à l'anniversaire de ${b.childName || 'ton ami(e)'} !`,
            `Date : ${b.date}`,
            `Heure d'arrivée : ${start} (Fin de la fête et retour des parents : ${end})`,
            `Lieu : ${legal.venueAccessAddress}`,
            'Tenue : Chaussures plates ou baskets obligatoires !',
            '',
            'IMPORTANT : Pas de nourriture, de boissons ni de gourdes, merci !'
          ],
          footer: `${legal.displayName} · ${legal.phone} · ${legal.website}`
        });
        showToast(lang === 'nl' ? 'Uitnodiging PDF gedownload!' : (lang === 'en' ? 'Invitation PDF downloaded!' : 'Invitation PDF téléchargée !'));
        return;
      }
      win.document.write(`
        <!DOCTYPE html>
        <html lang="${lang}">
        <head>
          <meta charset="UTF-8">
          <title>Invitation Anniversaire - ${safeChild}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Plus Jakarta Sans", sans-serif; background: #F4F7FB; color: #0F172A; padding: 32px; text-align: center; }
            .card { max-width: 580px; margin: 0 auto; background: #FFFFFF; border: 2px solid #23457C; border-radius: 20px; padding: 32px; box-shadow: 0 12px 32px rgba(15,23,42,0.08); }
            .no-food-banner { margin-top: 22px; padding: 12px 16px; background: #FEF2F2; border: 1.5px solid #EF4444; border-radius: 12px; color: #B91C1C; font-weight: 700; font-size: 14px; display: flex; align-items: center; justify-content: center; gap: 10px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div style="font-size:12px; font-weight:800; color:#23457C; letter-spacing:0.06em;">INVITATION OFFICIELLE · LASER MAGIC VILVOORDE</div>
            <h1 style="font-size:26px; margin:12px 0 6px 0; color:#0F172A;">Tu es invité(e) à l'anniversaire de ${safeChild} !</h1>
            <p style="color:#475569; font-size:15px;">Viens faire le plein d'adrénaline dans nos 2 arènes Laser Game (Jungle &amp; Prison) et au Luna Park !</p>
            <div style="background:#F8FAFC; border:1px solid #E2E8F0; border-radius:14px; padding:16px; margin:18px 0; text-align:left; font-size:14.5px; line-height:1.65; color:#0F172A;">
              <div><strong>Date :</strong> ${escapeHtml(b.date)}</div>
              <div><strong>Heure d'arrivée :</strong> ${escapeHtml(start)} (Fin de la fête et retour des parents à <strong>${escapeHtml(end)}</strong>)</div>
              <div><strong>Adresse :</strong> ${escapeHtml('Laser Magic · Leuvensesteenweg 331 (Accès parking Schaarbeeklei 26), 1800 Vilvoorde')}</div>
              <div><strong>Tenue :</strong> Chaussures plates ou baskets obligatoires !</div>
            </div>
            <!-- Pictogramme vectoriel obligatoire Section 2 page 8 -->
            <div class="no-food-banner">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#EF4444" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"/>
                <path d="M9 7v10M12 7v4a2 2 0 0 1-2 2M15 7h2v10"/>
                <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" stroke="#EF4444" stroke-width="2.5"/>
              </svg>
              <span>Pas de nourriture, de boissons ni de gourdes, merci !</span>
            </div>
          </div>
          <script>window.print();</script>
        </body>
        </html>
      `);
      win.document.close();
    };
  }

  // Confirm attendance button
  const confirmBtn = document.getElementById('btn-portal-confirm-attendance');
  if (confirmBtn) {
    confirmBtn.onclick = async () => {
      store.confirmByClient(b.id);
      await syncPortalUpdateRemote(b.id, { confirmAttendance: true });
      const msg = lang === 'nl'
        ? "Reservatie succesvol bevestigd!"
        : (lang === 'en' ? "Attendance successfully confirmed!" : "Réservation confirmée avec succès !");
      showToast(msg);
    };
  }

  // Roster form
  const rosterForm = document.getElementById('portal-roster-form');
  if (rosterForm) {
    rosterForm.onsubmit = async (e) => {
      e.preventDefault();
      const redInputs = rosterForm.querySelectorAll('input[data-team="red"]');
      const blueInputs = rosterForm.querySelectorAll('input[data-team="blue"]');

      const red = Array.from(redInputs).map(inp => inp.value.trim()).filter(Boolean);
      const blue = Array.from(blueInputs).map(inp => inp.value.trim()).filter(Boolean);

      store.updateBooking(b.id, {
        teams: { red, blue }
      });
      await syncPortalUpdateRemote(b.id, { teams: { red, blue } });
      const msg = lang === 'nl'
        ? "Teamsamenstelling opgeslagen!"
        : (lang === 'en' ? "Team rosters saved!" : "Équipes enregistrées !");
      showToast(msg);
    };
  }

  // Dietary form
  const dietaryForm = document.getElementById('portal-dietary-form');
  if (dietaryForm) {
    dietaryForm.onsubmit = async (e) => {
      e.preventDefault();
      const notesVal = document.getElementById('portal-notes-input').value;
      store.updateBooking(b.id, {
        specialNotes: notesVal
      });
      await syncPortalUpdateRemote(b.id, { specialNotes: notesVal });
      const msg = lang === 'nl'
        ? "Dieetwensen en opmerkingen bijgewerkt!"
        : (lang === 'en' ? "Dietary notes updated!" : "Remarques alimentaires enregistrées !");
      showToast(msg);
    };
  }

  // Download ICS
  const icsBtn = document.getElementById('btn-download-portal-ics');
  if (icsBtn) {
    icsBtn.onclick = () => {
      downloadIcs(b, lang);
    };
  }

  // Section 5.4: B2B Purchase Order (PO) submission in portal
  const poForm = document.getElementById('portal-po-form');
  if (poForm) {
    poForm.onsubmit = async (e) => {
      e.preventDefault();
      const poVal = (document.getElementById('portal-po-input')?.value || '').trim();
      store.submitPoNumber(b.id, poVal, 'client_portal');
      await syncPortalUpdateRemote(b.id, { poNumber: poVal });
      showToast(poVal ? `Bon de commande ${poVal} enregistré !` : 'Référence PO effacée.');
      renderPortal();
    };
  }

  // Section 4.1: Electronic "Bon pour accord" quote approval
  const quoteAcceptForm = document.getElementById('portal-quote-accept-form');
  if (quoteAcceptForm) {
    quoteAcceptForm.onsubmit = async (e) => {
      e.preventDefault();
      const signerName = (document.getElementById('portal-quote-signer-name')?.value || '').trim();
      const signerRole = (document.getElementById('portal-quote-signer-role')?.value || '').trim();
      const errEl = document.getElementById('portal-quote-error');
      if (!signerName || !signerRole) {
        if (errEl) {
          errEl.textContent = 'Veuillez saisir votre nom complet et votre fonction pour valider le Bon pour accord.';
          errEl.style.display = 'block';
        }
        return;
      }
      if (errEl) errEl.style.display = 'none';
      const localRes = store.acceptQuoteOption(b.id, { signerName, signerRole });
      if (!localRes?.ok) return;
      await syncPortalUpdateRemote(b.id, { acceptQuoteOption: true, signerName, signerRole });
      showToast('Bon pour accord signé électroniquement ! Dossier confirmé.');
      renderPortal();
    };
  }

  document.querySelectorAll('[data-pick-quote-opt]').forEach(btn => {
    btn.onclick = async () => {
      const idx = Number(btn.dataset.pickQuoteOpt || 0);
      store.selectComparativeQuoteOption(b.id, idx);
      await syncPortalUpdateRemote(b.id, { selectedQuoteOptionIndex: idx });
      showToast('Option de devis sélectionnée et recalculée.');
      renderPortal();
    };
  });

  // Wallet Pass / Digital Pocket Ticket PDF
  const walletBtn = document.getElementById('btn-download-wallet-pass');
  if (walletBtn) {
    walletBtn.onclick = () => {
      const legal = getLegalConfig();
      downloadPdfDocument(`Wallet-Pass-${b.id}.pdf`, {
        title: `PASS LASER MAGIC · TICKET N° ${String(b.orderNumber || 42).padStart(3, '0')}`,
        subtitle: `${legal.displayName} · Dossier #${b.id}`,
        lines: [
          `Client / Groupe : ${b.companyName || b.customerName}`,
          `Date & Heure : ${b.date} · ${b.timeSlot}`,
          `Formule : ${getPackageTitle(b.packageId, lang) || b.packageName}`,
          `Participants : ${b.players} joueurs · Arène ${String(b.arena || 'jungle').toUpperCase()}`,
          `Table assignée : Table N° ${b.tableNumber || 1}`,
          `Statut règlement : Solde ${formatMoney(b.balanceDue || 0)}`,
          `Code vérification : ${b.id}`
        ],
        footer: `${legal.venueAccessAddress} · Arrivez 15 min avant la session.`
      });
      showToast('Billet Wallet Pass (PDF) téléchargé.');
    };
  }

  // HR Nominative Invite Batch (Normal / Surprise)
  const hrInviteForm = document.getElementById('portal-hr-invite-form');
  if (hrInviteForm) {
    hrInviteForm.onsubmit = async (e) => {
      e.preventDefault();
      const rawEmails = document.getElementById('portal-hr-emails')?.value || '';
      const mode = document.getElementById('portal-hr-invite-mode')?.value === 'surprise' ? 'surprise' : 'normal';
      const res = store.sendHrGuestInvites(b.id, rawEmails, { mode });
      if (res) {
        await syncPortalUpdateRemote(b.id, { hrInvites: res.invites, inviteMode: mode });
        showToast(`${res.invites.length} invitation(s) préparée(s) (mode ${mode}).`);
        renderPortal();
      }
    };
  }

  // Guest RSVP Submit
  const guestRsvpForm = document.getElementById('portal-guest-rsvp-form');
  if (guestRsvpForm) {
    guestRsvpForm.onsubmit = async (e) => {
      e.preventDefault();
      const rsvpToken = new URLSearchParams(window.location.search).get('rsvp') || '';
      const payload = {
        rsvpToken,
        name: document.getElementById('rsvp-guest-name')?.value?.trim(),
        status: document.getElementById('rsvp-guest-status')?.value || 'going',
        dietary: document.getElementById('rsvp-guest-diet')?.value || 'standard',
        allergies: document.getElementById('rsvp-guest-allergies')?.value?.trim() || '',
        dob: document.getElementById('rsvp-guest-dob')?.value || '',
        marketingOptIn: Boolean(document.getElementById('rsvp-guest-optin')?.checked)
      };
      store.submitGuestRsvp(b.id, payload);
      await syncPortalUpdateRemote(b.id, { guestRsvp: payload });
      showToast('Merci ! Votre RSVP & préférence alimentaire ont été transmis à l\'équipe.');
      renderPortal();
    };
  }

  // L+1 Review Stars & Submit
  document.querySelectorAll('[data-review-star]').forEach(starBtn => {
    starBtn.onclick = () => {
      const val = Number(starBtn.dataset.reviewStar || 5);
      const hid = document.getElementById('portal-review-rating');
      if (hid) hid.value = String(val);
      document.querySelectorAll('[data-review-star]').forEach(sb => {
        const sVal = Number(sb.dataset.reviewStar || 0);
        sb.classList.toggle('btn-primary', sVal <= val);
        sb.classList.toggle('btn-secondary', sVal > val);
      });
    };
  });

  const reviewForm = document.getElementById('portal-review-form');
  if (reviewForm) {
    reviewForm.onsubmit = async (e) => {
      e.preventDefault();
      const rating = Number(document.getElementById('portal-review-rating')?.value || 5);
      const comment = document.getElementById('portal-review-comment')?.value?.trim() || '';
      const rev = store.submitEventReview(b.id, { rating, comment });
      await syncPortalUpdateRemote(b.id, { eventReview: rev });
      showToast('Merci pour votre évaluation !');
      renderPortal();
    };
  }

  initCookieConsentBanner(getLang() || 'fr');
}

function showToast(message) {
  const toast = document.getElementById('portal-toast');
  if (toast) {
    toast.textContent = message;
    toast.style.display = 'block';
    setTimeout(() => {
      toast.style.display = 'none';
    }, 3500);
  }
}

function downloadIcs(b, lang = 'fr') {
  const dateFormatted = b.date.replace(/-/g, '');
  const startHour = (b.startTime || "14:00").replace(':', '') + '00';
  const endHour = (b.endTime || "16:00").replace(':', '') + '00';
  const pkgName = getPackageTitle(b.packageId, lang) || b.packageName;

  const desc = lang === 'nl'
    ? `Lasergame sessie bij Laser Magic Vilvoorde. Tafel Nr. ${b.tableNumber}. Voorschot: ${formatMoney(b.depositPaid)} - Saldo ter plaatse: ${formatMoney(b.balanceDue)}.`
    : (lang === 'en'
      ? `Laser Game session at Laser Magic Vilvoorde. Table No. ${b.tableNumber}. Deposit: ${formatMoney(b.depositPaid)} - Balance on arrival: ${formatMoney(b.balanceDue)}.`
      : `Session Laser Game chez Laser Magic Vilvoorde. Table N°${b.tableNumber}. Acompte: ${formatMoney(b.depositPaid)} - Solde sur place: ${formatMoney(b.balanceDue)}.`);

  const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Laser Magic//Booking Confirmation//${lang.toUpperCase()}
BEGIN:VEVENT
SUMMARY:Laser Magic - ${pkgName} (${b.players} pers.)
DESCRIPTION:${desc}
LOCATION:Schaarbeeklei 26, 1800 Vilvoorde, Belgique
DTSTART:${dateFormatted}T${startHour}
DTEND:${dateFormatted}T${endHour}
END:VEVENT
END:VCALENDAR`;

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const link = document.createElement('a');
  link.href = window.URL.createObjectURL(blob);
  link.setAttribute('download', `LaserMagic-${b.id}.ics`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
