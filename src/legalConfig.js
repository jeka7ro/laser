// Laser Magic — Unified Belgian Legal Identity, Trilingual Legal Documents (CDE / RGPD),
// Horeca Allergens (EU Reg. 1169/2011), Belgian Alcohol Law (<16 / <18), and Accessible <dialog> UI.
// Languages supported: FR · NL · EN

import { escapeHtml } from './i18n.js';

const TENANT_CONFIG_STORAGE_KEY = 'laser_tenant_config_v1';

export const DEFAULT_BELGIAN_COMPANY_LEGAL = {
  brandName: 'Laser Magic',
  displayName: 'Laser Magic Vilvoorde',
  brandPrimaryHex: '#23457C',
  brandSecondaryHex: '',
  legalName: 'KDS Vilvoorde BV',
  legalForm: 'BV / SRL',
  bceNumber: '0632.827.109',
  bceDigits: '0632827109',
  vatNumber: 'BE0632827109',
  vatFormatted: 'BE 0632.827.109',
  rpmCourt: 'RPM/RPR Brussel (Nederlandstalige afdeling)',
  registeredStreet: 'Leuvensesteenweg 331',
  registeredPostalCode: '1800',
  registeredCity: 'Vilvoorde',
  registeredCountry: 'Belgique',
  registeredCountryCode: 'BE',
  registeredAddress: 'Leuvensesteenweg 331, 1800 Vilvoorde, Belgique',
  venueAccessAddress: 'Leuvensesteenweg 331 / Schaarbeeklei 26, 1800 Vilvoorde, Belgique',
  parkingAddress: 'Schaarbeeklei 26, 1800 Vilvoorde (Parking gratuit)',
  phone: '+32 2 253 22 22',
  managerPhone: '+32 478 23 42 75',
  email: 'info@lasermagic.be',
  reservationsEmail: 'reservations@lasermagic.be',
  privacyEmail: 'privacy@lasermagic.be',
  website: 'https://lasermagic.be',
  peppolSchemeEnterprise: '0208',
  peppolParticipantId: '0208:0632827109',
  peppolSchemeVat: '9925',
  peppolVatId: '9925:BE0632827109',
  posSystemName: 'POSGARD (SCE/GKS certifié Horeca Belgique)',
  mediator: {
    nameFr: 'Service de Médiation pour le Consommateur',
    nameNl: 'Consumentenombudsdienst',
    nameEn: 'Consumer Mediation Service (Belgium)',
    address: 'North Gate II, Boulevard du Roi Albert II 8 bte 1, 1000 Bruxelles',
    email: 'contact@mediationconsommateur.be',
    url: 'https://mediationconsommateur.be'
  },
  dpaAuthority: {
    nameFr: 'Autorité de protection des données (APD)',
    nameNl: 'Gegevensbeschermingsautoriteit (GBA)',
    nameEn: 'Belgian Data Protection Authority (APD / GBA)',
    address: 'Rue de la Presse 35 / Drukpersstraat 35, 1000 Bruxelles',
    email: 'contact@apd-gba.be',
    url: 'https://www.autoriteprotectiondonnees.be'
  }
};

export const BELGIAN_COMPANY_LEGAL = {
  ...DEFAULT_BELGIAN_COMPANY_LEGAL,
  mediator: { ...DEFAULT_BELGIAN_COMPANY_LEGAL.mediator },
  dpaAuthority: { ...DEFAULT_BELGIAN_COMPANY_LEGAL.dpaAuthority }
};

export function applyTenantTheme(primaryHex = BELGIAN_COMPANY_LEGAL.brandPrimaryHex, secondaryHex = BELGIAN_COMPANY_LEGAL.brandSecondaryHex) {
  const hex = /^#[0-9a-fA-F]{6}$/.test(String(primaryHex || '')) ? String(primaryHex) : '#23457C';
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toLinear = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  const fg = luminance > 0.42 ? '#111113' : '#FFFFFF';
  const validSecondary = /^#[0-9a-fA-F]{6}$/.test(String(secondaryHex || '')) ? String(secondaryHex) : null;

  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.style.setProperty('--tenant-accent', hex);
    root.style.setProperty('--tenant-accent-fg', fg);
    if (validSecondary) {
      root.style.setProperty('--tenant-secondary', validSecondary);
    } else {
      root.style.removeProperty('--tenant-secondary');
    }
  }
  return { accent: hex, foreground: fg, luminance, secondary: validSecondary };
}

export function getLegalConfig() {
  return BELGIAN_COMPANY_LEGAL;
}

export function configureTenantLegal(overrides = {}, persist = true) {
  if (!overrides || typeof overrides !== 'object') return BELGIAN_COMPANY_LEGAL;
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined && v !== null) {
      if ((k === 'mediator' || k === 'dpaAuthority') && typeof v === 'object') {
        BELGIAN_COMPANY_LEGAL[k] = { ...DEFAULT_BELGIAN_COMPANY_LEGAL[k], ...v };
      } else {
        BELGIAN_COMPANY_LEGAL[k] = v;
      }
    }
  }
  applyTenantTheme(BELGIAN_COMPANY_LEGAL.brandPrimaryHex, BELGIAN_COMPANY_LEGAL.brandSecondaryHex);
  if (persist && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(TENANT_CONFIG_STORAGE_KEY, JSON.stringify(BELGIAN_COMPANY_LEGAL));
    } catch { }
  }
  return BELGIAN_COMPANY_LEGAL;
}

export function resetTenantLegal(persist = true) {
  configureTenantLegal({
    ...DEFAULT_BELGIAN_COMPANY_LEGAL,
    mediator: { ...DEFAULT_BELGIAN_COMPANY_LEGAL.mediator },
    dpaAuthority: { ...DEFAULT_BELGIAN_COMPANY_LEGAL.dpaAuthority }
  }, false);
  if (persist && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(TENANT_CONFIG_STORAGE_KEY);
    } catch { }
  }
  return BELGIAN_COMPANY_LEGAL;
}

try {
  if (typeof localStorage !== 'undefined') {
    const savedTenant = localStorage.getItem(TENANT_CONFIG_STORAGE_KEY);
    if (savedTenant) {
      configureTenantLegal(JSON.parse(savedTenant), false);
    }
  }
} catch { }

// EU Regulation 1169/2011 (INCO) & Belgian AFSCA/FAVV — 14 Mandatory Food Allergens
export const HORECA_ALLERGENS_LIST = [
  { id: 'gluten', fr: 'Céréales contenant du gluten', nl: 'Glutenbevattende granen', en: 'Cereals containing gluten' },
  { id: 'crustaceans', fr: 'Crustacés', nl: 'Schaaldieren', en: 'Crustaceans' },
  { id: 'eggs', fr: 'Œufs', nl: 'Eieren', en: 'Eggs' },
  { id: 'fish', fr: 'Poissons', nl: 'Vis', en: 'Fish' },
  { id: 'peanuts', fr: 'Arachides', nl: 'Aardnoten (pinda)', en: 'Peanuts' },
  { id: 'soy', fr: 'Soja', nl: 'Soja', en: 'Soybeans' },
  { id: 'milk', fr: 'Lait (y compris lactose)', nl: 'Melk (inclusief lactose)', en: 'Milk (including lactose)' },
  { id: 'nuts', fr: 'Fruits à coque', nl: 'Noten', en: 'Tree nuts' },
  { id: 'celery', fr: 'Céleri', nl: 'Selderij', en: 'Celery' },
  { id: 'mustard', fr: 'Moutarde', nl: 'Mosterd', en: 'Mustard' },
  { id: 'sesame', fr: 'Graines de sésame', nl: 'Sesamzaad', en: 'Sesame seeds' },
  { id: 'sulphites', fr: 'Anhydride sulfureux et sulfites (>10 mg/kg)', nl: 'Zwaveldioxide en sulfieten', en: 'Sulphur dioxide and sulphites' },
  { id: 'lupin', fr: 'Lupin', nl: 'Lupine', en: 'Lupin' },
  { id: 'molluscs', fr: 'Mollusques', nl: 'Weekdieren', en: 'Molluscs' }
];

export const PRODUCT_ALLERGEN_PROFILES = {
  food_pizza: {
    allergens: ['gluten', 'milk', 'soy'],
    traces: ['eggs', 'mustard', 'celery'],
    noteFr: 'Gluten (blé), Lait (mozzarella). Traces possibles : œufs, moutarde, soja.',
    noteNl: 'Gluten (tarwe), Melk (mozzarella). Mogelijke sporen: eieren, mosterd, soja.',
    noteEn: 'Gluten (wheat), Milk (mozzarella). May contain traces of eggs, mustard, soy.'
  },
  food_snacks: {
    allergens: ['gluten', 'soy', 'milk', 'celery'],
    traces: ['eggs', 'mustard', 'peanuts', 'nuts'],
    noteFr: 'Frites/fricadelles/tenders/nachos/tapas : Gluten, Soja, Lait, Céleri. Friture partagée.',
    noteNl: 'Frietjes/frikandel/tenders/nachos/tapas: Gluten, Soja, Melk, Selderij. Gedeelde frituur.',
    noteEn: 'Fries/frikandel/tenders/nachos/tapas: Gluten, Soy, Milk, Celery. Shared fryer oil.'
  },
  food_sweets: {
    allergens: ['gluten', 'eggs', 'milk', 'soy', 'nuts'],
    traces: ['peanuts', 'sesame', 'sulphites'],
    noteFr: 'Gâteaux/Donuts/Crêpes/Glaces : Gluten, Œufs, Lait, Soja, Fruits à coque (noisettes/amandes).',
    noteNl: 'Taart/Donuts/Pannenkoeken/IJs: Gluten, Eieren, Melk, Soja, Noten.',
    noteEn: 'Cakes/Donuts/Crepes/Ice Cream: Gluten, Eggs, Milk, Soy, Tree nuts.'
  },
  drinks_alcohol: {
    allergens: ['gluten', 'sulphites'],
    traces: [],
    noteFr: 'Bières (gluten/orge) · Vins & Cava (sulfites). Vente interdite < 16 ans (bière/vin) et < 18 ans (alcools forts).',
    noteNl: 'Bieren (gluten/gerst) · Wijn & Cava (sulfieten). Verkoop verboden < 16 jaar (bier/wijn) en < 18 jaar (sterke drank).',
    noteEn: 'Beers (gluten/barley) · Wines & Cava (sulphites). Sale prohibited under 16 (beer/wine) and under 18 (spirits).'
  }
};

export function getAllergenSummaryForCategory(category, lang = 'fr') {
  const entry = PRODUCT_ALLERGEN_PROFILES[category];
  if (!entry) return '';
  if (lang === 'nl') return entry.noteNl;
  if (lang === 'en') return entry.noteEn;
  return entry.noteFr;
}

export function normalizeLegalLang(lang) {
  const l = String(lang || 'fr').toLowerCase().slice(0, 2);
  return ['fr', 'nl', 'en'].includes(l) ? l : 'fr';
}

export function getLegalEntityLine(lang = 'fr') {
  const l = normalizeLegalLang(lang);
  const c = BELGIAN_COMPANY_LEGAL;
  if (l === 'nl') {
    return `${c.legalName} (${c.brandName}) · Maatschappelijke zetel: ${c.registeredAddress} · KBO/BTW: ${c.vatFormatted} · ${c.rpmCourt} · Tel: ${c.phone} · ${c.email}`;
  }
  if (l === 'en') {
    return `${c.legalName} (${c.brandName}) · Registered Office: ${c.registeredAddress} · BCE/VAT: ${c.vatFormatted} · Tel: ${c.phone} · ${c.email}`;
  }
  return `${c.legalName} (${c.brandName}) · Siège social : ${c.registeredAddress} · BCE/TVA : ${c.vatFormatted} · ${c.rpmCourt} · Tél : ${c.phone} · ${c.email}`;
}

export function getLegalFooterHtml(lang = 'fr', options = {}) {
  const l = normalizeLegalLang(lang);
  const c = BELGIAN_COMPANY_LEGAL;
  const compact = Boolean(options.compact);

  const labels = {
    fr: {
      cgv: 'Conditions Générales (CGV)',
      privacy: 'Confidentialité & RGPD',
      withdrawal: 'Droit de rétractation',
      allergens: 'Allergènes (UE 1169/2011) & Alcool',
      mediator: 'Service de Médiation Consommateur',
      venueLabel: 'Salle & Parking',
      seatLabel: 'Siège social'
    },
    nl: {
      cgv: 'Algemene Voorwaarden',
      privacy: 'Privacybeleid & AVG (GDPR)',
      withdrawal: 'Herroepingsrecht',
      allergens: 'Allergenen (EU 1169/2011) & Alcohol',
      mediator: 'Consumentenombudsdienst',
      venueLabel: 'Zaal & Parking',
      seatLabel: 'Maatschappelijke zetel'
    },
    en: {
      cgv: 'Terms & Conditions',
      privacy: 'Privacy Policy (GDPR)',
      withdrawal: 'Right of Withdrawal',
      allergens: 'Allergens (EU 1169/2011) & Alcohol',
      mediator: 'Consumer Mediation Service',
      venueLabel: 'Venue & Parking',
      seatLabel: 'Registered Office'
    }
  }[l];

  const docLinkStyle = 'background:none; border:none; padding:0; color:var(--laser-cyan, #0284C7); font:inherit; font-weight:700; text-decoration:underline; cursor:pointer;';

  return `
    <div class="lm-legal-footer" style="font-size:${compact ? '0.73rem' : '0.76rem'}; color:var(--text-muted, #64748B); line-height:1.55;">
      <div>
        <strong style="color:var(--text-primary, inherit);">${escapeHtml(c.legalName)}</strong> (${escapeHtml(c.brandName)}) ·
        ${labels.seatLabel} : ${escapeHtml(c.registeredAddress)} ·
        ${labels.venueLabel} : ${escapeHtml(c.parkingAddress)}
      </div>
      <div>
        BCE / KBO : <strong>${escapeHtml(c.bceNumber)}</strong> · TVA / BTW : <strong>${escapeHtml(c.vatFormatted)}</strong> ·
        ${escapeHtml(c.rpmCourt)} · ${escapeHtml(c.phone)} ·
        <a href="mailto:${escapeHtml(c.email)}" style="color:inherit; text-decoration:underline;">${escapeHtml(c.email)}</a>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:6px 12px; margin-top:6px; align-items:center;">
        <button type="button" data-legal-doc="cgv" style="${docLinkStyle}">${labels.cgv}</button>
        <span aria-hidden="true">·</span>
        <button type="button" data-legal-doc="privacy" style="${docLinkStyle}">${labels.privacy}</button>
        <span aria-hidden="true">·</span>
        <button type="button" data-legal-doc="withdrawal" style="${docLinkStyle}">${labels.withdrawal}</button>
        <span aria-hidden="true">·</span>
        <button type="button" data-legal-doc="allergens" style="${docLinkStyle}">${labels.allergens}</button>
        <span aria-hidden="true">·</span>
        <a href="${escapeHtml(c.mediator.url)}" target="_blank" rel="noopener noreferrer" style="color:inherit; text-decoration:underline;">${labels.mediator}</a>
      </div>
    </div>
  `;
}

export function getEmailLegalFooterHtml(lang = 'fr', opts = {}) {
  const l = normalizeLegalLang(lang);
  const c = BELGIAN_COMPANY_LEGAL;
  const isMarketing = Boolean(opts.isMarketing);
  const unsubscribeUrl = opts.unsubscribeUrl || '';
  const entityLine = escapeHtml(getLegalEntityLine(l));

  const copy = {
    fr: {
      venue: `Salle & Parking gratuit : ${c.parkingAddress}`,
      withdrawal: 'Réservations à date fixe : exclusion légale du droit de rétractation (Art. VI.53, 12° CDE). Bons cadeaux en ligne : rétractation sous 14 jours.',
      mediator: `Médiation consommateur : ${c.mediator.nameFr} (${c.mediator.address} · ${c.mediator.url})`,
      rgpd: 'Vos données sont traitées par KDS Vilvoorde BV conformément au RGPD (droits d\'accès, rectification, effacement et opposition via privacy@lasermagic.be).',
      unsub: 'Vous ne souhaitez plus recevoir nos offres promotionnelles ou rappels anniversaire ? Cliquez ici pour vous désinscrire instantanément :'
    },
    nl: {
      venue: `Zaal & Gratis parking: ${c.parkingAddress}`,
      withdrawal: 'Reservaties op vaste datum: wettelijke uitzondering op herroepingsrecht (Art. VI.53, 12° WER). Online cadeaubonnen: 14 dagen herroepingsrecht.',
      mediator: `Consumentengeschillen: ${c.mediator.nameNl} (${c.mediator.address} · ${c.mediator.url})`,
      rgpd: 'Uw gegevens worden verwerkt door KDS Vilvoorde BV conform de AVG/GDPR (rechten op inzage, correctie, wissing of bezwaar via privacy@lasermagic.be).',
      unsub: 'Wilt u geen promotionele aanbiedingen of verjaardagscoupons meer ontvangen? Schrijf u hier onmiddellijk uit:'
    },
    en: {
      venue: `Venue & Free parking: ${c.parkingAddress}`,
      withdrawal: 'Fixed-date bookings: statutory withdrawal exclusion (Art. VI.53, 12° Belgian CDE). Online gift vouchers: 14-day withdrawal right.',
      mediator: `Consumer mediation: ${c.mediator.nameEn} (${c.mediator.address} · ${c.mediator.url})`,
      rgpd: 'Your personal data is processed by KDS Vilvoorde BV in compliance with GDPR (access, rectification, erasure or objection via privacy@lasermagic.be).',
      unsub: 'No longer wish to receive promotional offers or birthday coupons? Unsubscribe immediately here:'
    }
  }[l];

  const unsubBlock = (isMarketing && unsubscribeUrl)
    ? `<div style="margin-top:10px; padding-top:8px; border-top:1px dashed #CBD5E1;">
         ${escapeHtml(copy.unsub)}
         <a href="${escapeHtml(unsubscribeUrl)}" style="color:#0284C7; font-weight:700; text-decoration:underline;">
           ${l === 'nl' ? 'Uitschrijven (Opt-Out)' : (l === 'en' ? 'Unsubscribe (Opt-Out)' : 'Me désinscrire (Opt-Out)')}
         </a>
       </div>`
    : (isMarketing
      ? `<div style="margin-top:10px; padding-top:8px; border-top:1px dashed #CBD5E1;">
           ${escapeHtml(copy.unsub)}
           <a href="mailto:${escapeHtml(c.privacyEmail)}?subject=Unsubscribe%20Marketing%20Laser%20Magic" style="color:#0284C7; font-weight:700; text-decoration:underline;">
             ${l === 'nl' ? 'Uitschrijven via e-mail' : (l === 'en' ? 'Unsubscribe by email' : 'Me désinscrire par e-mail')}
           </a>
         </div>`
      : '');

  return `
    <div style="font-size:11.5px; color:#64748B; line-height:1.5; text-align:center;">
      <div style="font-weight:700; color:#334155;">${entityLine}</div>
      <div>${escapeHtml(copy.venue)}</div>
      <div style="margin-top:4px;">${escapeHtml(copy.withdrawal)}</div>
      <div style="margin-top:2px;">${escapeHtml(copy.mediator)}</div>
      <div style="margin-top:2px;">${escapeHtml(copy.rgpd)}</div>
      ${unsubBlock}
    </div>
  `;
}

export function getLegalDocumentHtml(docType = 'cgv', lang = 'fr') {
  const l = normalizeLegalLang(lang);
  const c = BELGIAN_COMPANY_LEGAL;

  if (docType === 'privacy') {
    if (l === 'nl') {
      return `
        <h2>Privacyverklaring &amp; AVG / GDPR-beleid</h2>
        <p><strong>Laatste bijwerking:</strong> 26 november 2026 · Conform Verordening (EU) 2016/679 (AVG/GDPR) en de Belgische Wet van 30 juli 2018.</p>
        <h3>1. Verwerkingsverantwoordelijke (Art. 13 AVG)</h3>
        <p><strong>${c.legalName}</strong> (handelsnaam <strong>${c.brandName}</strong>), maatschappelijke zetel gevestigd te ${c.registeredAddress}, KBO/BTW <strong>${c.vatFormatted}</strong> (${c.rpmCourt}). Contactpersoon privacy: <a href="mailto:${c.privacyEmail}">${c.privacyEmail}</a> · Tel: ${c.phone}.</p>
        <h3>2. Welke gegevens verwerken wij en waarom?</h3>
        <ul>
          <li><strong>Reservatie &amp; uitvoering overeenkomst (Art. 6.1.b AVG):</strong> naam organisator, e-mailadres, gsm-nummer, tafel-/arenagegevens, gekozen formule, en voor bedrijven naam, KBO/BTW-nummer, facturatieadres en PO-nummer.</li>
          <li><strong>Gegevens van minderjarigen (Art. 7 Belgische Wet 30/07/2018):</strong> voor kinderfeestjes wordt de voornaam en leeftijd van de jarige (en eventueel voornamen van spelers voor teamlijsten) verzameld <strong>uitsluitend met uitdrukkelijke toestemming en onder toezicht van de ouder/voogd</strong> (digitale meerderjarigheid in België: 13 jaar).</li>
          <li><strong>Gevoelige gegevens — Allergieën &amp; Dieetwensen / Halal (Art. 9.2.a AVG):</strong> enkel verwerkt na uw uitdrukkelijke toestemming bij reservatie, strikt beperkt tot voedselveiligheid en keukenbereiding. Ze worden niet gebruikt voor marketing en worden na het evenement gewist/geanonimiseerd.</li>
          <li><strong>Wettelijke boekhoud- &amp; fiscale plichten (Art. 6.1.c AVG):</strong> facturen, creditnota's (Peppol UBL/PDF) en betaalbewijzen.</li>
          <li><strong>Commerciële boodschappen &amp; verjaardagscoupons (Art. 6.1.a AVG &amp; Art. XII.13 WER):</strong> verjaardagsherinnering (-15%), beoordelingsverzoeken of WhatsApp-updates worden <strong>enkel verstuurd indien u hiervoor een niet-vooraf aangevinkte toestemming (opt-in) hebt gegeven</strong>. Uitschrijven kan op elk moment via de link in elke e-mail of per e-mail.</li>
        </ul>
        <h3>3. Bewaartermijnen</h3>
        <ul>
          <li>Facturen, creditnota's en betaalrecords: <strong>7 tot 10 jaar</strong> (Art. 60 W.BTW &amp; Art. III.86 WER).</li>
          <li>Allergie-informatie en teamlijsten van deelnemers: uiterlijk <strong>30 dagen na afloop van het evenement</strong> geanonimiseerd/verwijderd.</li>
          <li>Marketingcontacten: maximaal <strong>3 jaar</strong> na laatste activiteit, of onmiddellijk bij intrekking van toestemming (Opt-Out).</li>
        </ul>
        <h3>4. Ontvangers &amp; Beveiliging</h3>
        <p>Gegevens worden opgeslagen op beveiligde EU-infrastructuur (Supabase met Row-Level Security, Netlify Functions en Europese e-mailprovider Brevo/Resend). Wij verkopen geen klantgegevens. Externe bedrijfsopzoekingen (KBO/VIES) dienen louter ter factuurcontrole. Fonts en logo worden lokaal gehost zonder Google Fonts-tracking.</p>
        <h3>5. Uw rechten (Art. 15–22 AVG)</h3>
        <p>U heeft recht op inzage, rectificatie, gegevenswissing („recht om vergeten te worden”), overdraagbaarheid, beperking en bezwaar. Neem contact op via <a href="mailto:${c.privacyEmail}">${c.privacyEmail}</a>. Klachten kunnen gericht worden aan de <strong>${c.dpaAuthority.nameNl}</strong> (${c.dpaAuthority.address} · <a href="${c.dpaAuthority.url}" target="_blank" rel="noopener noreferrer">${c.dpaAuthority.url}</a>).</p>
      `;
    }
    if (l === 'en') {
      return `
        <h2>Privacy Policy &amp; GDPR Notice</h2>
        <p><strong>Last updated:</strong> November 26, 2026 · Compliant with EU Regulation 2016/679 (GDPR) and the Belgian Data Protection Act of 30 July 2018.</p>
        <h3>1. Data Controller (Art. 13 GDPR)</h3>
        <p><strong>${c.legalName}</strong> (trading as <strong>${c.brandName}</strong>), Registered Office: ${c.registeredAddress}, Enterprise/VAT: <strong>${c.vatFormatted}</strong> (${c.rpmCourt}). Privacy contact: <a href="mailto:${c.privacyEmail}">${c.privacyEmail}</a> · Tel: ${c.phone}.</p>
        <h3>2. Categories of Data, Legal Bases &amp; Minors</h3>
        <ul>
          <li><strong>Contract performance (Art. 6(1)(b) GDPR):</strong> organizer name, email, mobile phone, event details, and B2B billing details (company name, VAT/KBO, billing address, PO reference).</li>
          <li><strong>Minors' data (Art. 7 Belgian Act of 30 July 2018):</strong> child first name, age/DOB and team first names are collected strictly for party organization with explicit authorization from a parent or legal guardian (digital consent age in Belgium: 13 years).</li>
          <li><strong>Special category data — Allergies &amp; Halal dietary needs (Art. 9(2)(a) GDPR):</strong> processed solely upon your explicit opt-in consent to safeguard catering preparation. Never shared for marketing and anonymized after the event.</li>
          <li><strong>Statutory accounting &amp; VAT retention (Art. 6(1)(c) GDPR):</strong> invoices, credit notes (Peppol/PDF) and payment logs.</li>
          <li><strong>Direct marketing &amp; birthday coupons (Art. 6(1)(a) GDPR &amp; Art. XII.13 CDE):</strong> promotional emails or WhatsApp messages require a separate, un-prechecked opt-in consent and always include a one-click Opt-Out link.</li>
        </ul>
        <h3>3. Retention Periods</h3>
        <ul>
          <li>Invoices, credit notes &amp; payment logs: <strong>7 to 10 years</strong> under Belgian VAT &amp; commercial law.</li>
          <li>Allergy notes &amp; minor team rosters: purged/anonymized within <strong>30 days after the event</strong>.</li>
          <li>Marketing preferences: max <strong>3 years</strong> or immediately deleted upon Opt-Out.</li>
        </ul>
        <h3>4. Your Rights &amp; Complaints</h3>
        <p>You may request access, portability, rectification, or erasure/anonymization (subject to mandatory 7–10y tax ledger retention) via <a href="mailto:${c.privacyEmail}">${c.privacyEmail}</a>. Supervisory authority: <strong>${c.dpaAuthority.nameEn}</strong> (${c.dpaAuthority.address} · <a href="${c.dpaAuthority.url}" target="_blank" rel="noopener noreferrer">${c.dpaAuthority.url}</a>).</p>
      `;
    }
    return `
      <h2>Politique de Confidentialité &amp; Notice RGPD (Belgique)</h2>
      <p><strong>Dernière mise à jour :</strong> 26 novembre 2026 · Conforme au Règlement (UE) 2016/679 (RGPD) et à la loi belge du 30 juillet 2018.</p>
      <h3>1. Responsable du traitement (Art. 13 RGPD)</h3>
      <p><strong>${c.legalName}</strong> (enseigne <strong>${c.brandName}</strong>), siège social sis ${c.registeredAddress}, n° d'entreprise BCE et TVA : <strong>${c.vatFormatted}</strong> (${c.rpmCourt}). Contact RGPD / DPO : <a href="mailto:${c.privacyEmail}">${c.privacyEmail}</a> · Tél : ${c.phone}.</p>
      <h3>2. Données collectées, finalités et bases légales</h3>
      <ul>
        <li><strong>Exécution du contrat de réservation (Art. 6.1.b RGPD) :</strong> identité de l'organisateur, adresse e-mail, téléphone portable, créneau, table, et pour les entreprises/écoles : dénomination, n° BCE/TVA, adresse de facturation et numéro de PO.</li>
        <li><strong>Données des mineurs (Art. 7 Loi belge du 30 juillet 2018) :</strong> le prénom, l'âge (ou date de naissance facultative) de l'enfant fêté et les prénoms de la feuille d'équipe sont collectés <strong>exclusivement avec l'autorisation du parent ou représentant légal</strong> pour l'accueil et les scores (seuil de majorité numérique en Belgique : 13 ans).</li>
        <li><strong>Données sensibles — Allergies alimentaires &amp; régimes Halal (Art. 9.2.a RGPD) :</strong> collectées uniquement avec votre <strong>consentement explicite</strong> afin de sécuriser la préparation culinaire et l'information allergènes. Elles ne sont jamais utilisées à des fins publicitaires et sont supprimées/anonymisées après l'événement.</li>
        <li><strong>Obligations fiscales et comptables (Art. 6.1.c RGPD) :</strong> factures, notes de crédit (Peppol UBL 3.0 / PDF) et preuves d'encaissement.</li>
        <li><strong>Prospection commerciale &amp; relances (Art. 6.1.a RGPD &amp; Art. XII.13 CDE) :</strong> le coupon anniversaire (-15%), les rappels saisonniers, la relance panier abandonné ou les messages WhatsApp commerciaux reposent exclusivement sur votre <strong>consentement préalable non pré-coché (Opt-In)</strong>. Un lien de désinscription instantanée figure dans chaque message commercial.</li>
      </ul>
      <h3>3. Durées de conservation</h3>
      <ul>
        <li>Factures, notes de crédit et pièces comptables : <strong>7 ans (Art. 60 CTVA) jusqu'à 10 ans (Art. III.86 CDE)</strong>.</li>
        <li>Notes médicales/allergies et listes de prénoms d'enfants : anonymisées/purgées au plus tard <strong>30 jours après l'événement</strong>.</li>
        <li>Contacts marketing : maximum <strong>3 ans</strong> après la dernière interaction, ou suppression immédiate sur simple retrait (Opt-Out).</li>
      </ul>
      <h3>4. Destinataires, sécurité et transfert de données</h3>
      <p>Vos données sont hébergées sur infrastructure sécurisée (Supabase avec politiques RLS, Netlify Functions, prestataire e-mail Brevo/Resend). Aucune donnée n'est revendue à des tiers. Les polices de caractères et le logo du site sont hébergés localement afin d'éviter toute fuite d'adresse IP vers des régies externes.</p>
      <h3>5. Vos droits (Art. 15 à 22 RGPD)</h3>
      <p>Vous disposez à tout moment d'un droit d'accès, de rectification, de portabilité, d'opposition et d'effacement/anonymisation (sous réserve de la conservation légale obligatoire des pièces comptables) en écrivant à <a href="mailto:${c.privacyEmail}">${c.privacyEmail}</a>. Autorité de contrôle compétente : <strong>${c.dpaAuthority.nameFr}</strong> (${c.dpaAuthority.address} · <a href="${c.dpaAuthority.url}" target="_blank" rel="noopener noreferrer">${c.dpaAuthority.url}</a>).</p>
    `;
  }

  if (docType === 'withdrawal') {
    if (l === 'nl') {
      return `
        <h2>Herroepingsrecht &amp; Consumentenbescherming (Boek VI WER)</h2>
        <h3>1. Reservaties van vrijetijdsactiviteiten op een vaste datum — Wettelijke uitzondering (Art. VI.53, 12° WER)</h3>
        <p>Overeenkomstig <strong>artikel VI.53, 12° van het Wetboek van economisch recht</strong> beschikt de consument <strong>niet over een herroepingsrecht van 14 dagen</strong> voor vrijetijdsactiviteiten (lasergame, verjaardagsfeestjes, teambuildings of groepsformules) wanneer in de overeenkomst een bepaalde datum of periode van uitvoering is voorzien.</p>
        <h3>2. Online aangekochte cadeaubonnen — 14 dagen herroepingsrecht (Art. VI.47 WER)</h3>
        <p>Indien u online een <strong>Laser Magic-cadeaubon</strong> aankoopt (zonder vaste activiteitsdatum en zolang deze niet werd ingewisseld), beschikt u als consument over een wettelijke termijn van <strong>14 kalenderdagen</strong> vanaf de ontvangst van de bon om de aankoop zonder opgave van redenen te herroepen via e-mail aan <a href="mailto:${c.email}">${c.email}</a>, met volledige terugbetaling binnen 14 dagen.</p>
        <h3>3. Consumentengeschillen</h3>
        <p>Klachten? Mail eerst naar <a href="mailto:${c.email}">${c.email}</a>. Bij gebrek aan minnelijke schikking kunt u terecht bij de <strong>${c.mediator.nameNl}</strong> (${c.mediator.address} · <a href="${c.mediator.url}" target="_blank" rel="noopener noreferrer">${c.mediator.url}</a>).</p>
      `;
    }
    if (l === 'en') {
      return `
        <h2>Right of Withdrawal &amp; Consumer Protection (Belgian CDE)</h2>
        <h3>1. Fixed-date leisure bookings — Statutory Exclusion (Art. VI.53, 12° CDE)</h3>
        <p>Pursuant to <strong>Article VI.53, 12° of the Belgian Code of Economic Law (CDE)</strong>, the 14-day right of withdrawal <strong>does not apply</strong> to leisure services or event bookings scheduled for a specific date or period of performance.</p>
        <h3>2. Online Gift Vouchers — 14-day Statutory Withdrawal Right (Art. VI.47 CDE)</h3>
        <p>For unredeemed <strong>Laser Magic Gift Vouchers</strong> purchased online, EU/Belgian consumers have a mandatory <strong>14 calendar day</strong> right of withdrawal from receipt without giving any reason. To exercise this right, email <a href="mailto:${c.email}">${c.email}</a>; we refund the full amount via the original payment method within 14 days.</p>
        <h3>3. Consumer Mediation</h3>
        <p>Contact <a href="mailto:${c.email}">${c.email}</a> first. External mediation: <strong>${c.mediator.nameEn}</strong> (${c.mediator.address} · <a href="${c.mediator.url}" target="_blank" rel="noopener noreferrer">${c.mediator.url}</a>).</p>
      `;
    }
    return `
      <h2>Droit de Rétractation &amp; Médiation Consommateur (Code de droit économique)</h2>
      <h3>1. Réservations de loisirs à date fixe — Exclusion légale (Art. VI.53, 12° CDE)</h3>
      <p>Conformément à l'<strong>article VI.53, 12° du Code de droit économique belge (CDE)</strong>, le consommateur <strong>ne dispose pas du droit de rétractation de 14 jours</strong> pour la fourniture d'activités de loisirs (sessions de Laser Game, formules anniversaires, sorties groupes ou événements) lorsque le contrat prévoit une date ou une période d'exécution déterminée.</p>
      <h3>2. Achat en ligne de Bons Cadeaux — Droit de rétractation de 14 jours (Art. VI.47 CDE)</h3>
      <p>Lors de l'achat en ligne d'un <strong>Bon Cadeau Laser Magic</strong> non encore utilisé pour une réservation à date fixe, vous bénéficiez en tant que consommateur d'un délai légal de <strong>14 jours calendrier</strong> à compter de la réception du bon pour exercer votre droit de rétractation, sans motif ni frais, par simple e-mail à <a href="mailto:${c.email}">${c.email}</a>. Le remboursement intégral intervient dans les 14 jours via le même moyen de paiement.</p>
      <h3>3. Règlement extrajudiciaire des litiges</h3>
      <p>En cas de réclamation, contactez d'abord notre service client à <a href="mailto:${c.email}">${c.email}</a>. À défaut d'accord amiable, vous pouvez saisir gratuitement le <strong>${c.mediator.nameFr}</strong> (${c.mediator.address} · <a href="${c.mediator.url}" target="_blank" rel="noopener noreferrer">${c.mediator.url}</a>).</p>
    `;
  }

  if (docType === 'allergens') {
    const rows = HORECA_ALLERGENS_LIST.map((a, idx) =>
      `<tr><td style="width:36px; text-align:center;">${idx + 1}</td><td><strong>${escapeHtml(a[l] || a.fr)}</strong></td></tr>`
    ).join('');

    if (l === 'nl') {
      return `
        <h2>Allergeneninformatie (Verordening EU 1169/2011) &amp; Alcoholbeleid</h2>
        <p><strong>Voedselveiligheid (FAVV):</strong> Onze keukens en bars gebruiken onderstaande 14 wettelijke allergenen. Ondanks strenge hygiënemaatregelen zijn kruisbesmettingen in gedeelde ovens of frituren mogelijk. Raadpleeg vóór bestelling steeds ons personeel ter plaatse of vermeld allergieën in het formulier.</p>
        <p><strong>Belangrijk voor snacks &amp; menu's:</strong> Pizza's bevatten gluten &amp; melk; friet/snacks worden in gedeelde frituur bereid (gluten, soja, selderij); gebak/donuts bevatten gluten, eieren, melk, soja en mogelijks noten.</p>
        <p><strong>Wettelijk alcoholbeleid (Wet van 24/01/1977 Art. 6 §6):</strong> Het is ten strengste verboden om <strong>bier of wijn te verkopen aan jongeren onder 16 jaar</strong> en <strong>sterke drank aan minderjarigen onder 18 jaar</strong>. Bij kinderfeestjes wordt geen alcohol via de tafel-QR besteld zonder identiteitscontrole van een volwassene aan de bar.</p>
        <h3>De 14 verplichte allergenen (EU 1169/2011)</h3>
        <table><tbody>${rows}</tbody></table>
      `;
    }
    if (l === 'en') {
      return `
        <h2>Food Allergen Information (EU Reg. 1169/2011) &amp; Alcohol Policy</h2>
        <p><strong>Food Safety:</strong> Dishes and snacks served on-site may contain or come into contact with the 14 regulated allergens below due to shared fryers and preparation areas. Always inform our staff of any allergy prior to consumption.</p>
        <p><strong>Alcohol Age Law (Belgium, Act of 24 Jan 1977 Art. 6 §6):</strong> Strictly prohibited to sell <strong>beer/wine to under-16s</strong> and <strong>spirits to under-18s</strong>. Proof of age may be requested at table service or bar counter.</p>
        <h3>The 14 Mandatory EU Allergens</h3>
        <table><tbody>${rows}</tbody></table>
      `;
    }
    return `
      <h2>Information Allergènes (Règl. UE 1169/2011) &amp; Vente d'Alcool</h2>
      <p><strong>Sécurité alimentaire (AFSCA) :</strong> Nos formules anniversaires, pizzas, snacks (frites, fricadelles, tenders), gâteaux/donuts et boissons peuvent contenir les allergènes suivants ou en contenir des traces en raison d'équipements partagés (friteuse, four). Signalez toute allergie avant validation et informez notre équipe à l'accueil.</p>
      <ul>
        <li><strong>Pizzas :</strong> Gluten (blé), Lait (lactose) · Traces : soja, œufs, moutarde.</li>
        <li><strong>Snacks friture / assiettes :</strong> Gluten, Soja, Céleri, Lait · Traces : arachides, moutarde, œufs.</li>
        <li><strong>Gâteaux / Mini Donuts / Crêpes / Glaces :</strong> Gluten, Œufs, Lait, Soja, Fruits à coque.</li>
      </ul>
      <p><strong>Législation belge sur l'alcool (Loi du 24/01/1977 Art. 6 §6) :</strong> Il est strictement interdit de vendre ou servir de la <strong>bière ou du vin aux jeunes de moins de 16 ans</strong> et des <strong>alcools distillés/spiritueux aux moins de 18 ans</strong>. Toute commande d'alcool est soumise à vérification d'identité au comptoir et bloquée sur les tables d'anniversaires d'enfants.</p>
      <h3>Liste des 14 allergènes réglementaires (UE 1169/2011)</h3>
      <table><tbody>${rows}</tbody></table>
    `;
  }

  // Default: 'cgv'
  if (l === 'nl') {
    return `
      <h2>Algemene Verkoop- en Reservatievoorwaarden (AV)</h2>
      <p><strong>Versie van 26 november 2026</strong> · Van toepassing op alle boekingen bij <strong>${c.brandName}</strong>.</p>
      <h3>1. Identiteit van de onderneming (Art. III.74 &amp; XII.6 WER)</h3>
      <p><strong>${c.legalName}</strong> (${c.legalForm}), maatschappelijke zetel: ${c.registeredAddress} · Uitbating &amp; gratis parking: ${c.parkingAddress} · KBO &amp; BTW: <strong>${c.vatFormatted}</strong> (${c.rpmCourt}) · Tel: ${c.phone} · E-mail: <a href="mailto:${c.email}">${c.email}</a>.</p>
      <h3>2. Totstandkoming, Prijzen, Btw &amp; Betaling</h3>
      <ul>
        <li>Alle getoonde tarieven voor particulieren zijn inclusief Belgische btw (TVAC: Spelactiviteiten 6%, Voeding ter plaatse 12%, Dranken/Extra's 21%).</li>
        <li>De elektronische bestelling wordt pas bindend na het uitdrukkelijk aanvinken van deze voorwaarden en de klik op de knop <strong>« Bevestigen en betalen (met betaalverplichting) »</strong> (Art. VI.46 §2 WER).</li>
        <li><strong>Particulieren (B2C):</strong> vast voorschot van 20 € (of 100%) via Bancontact / Payconiq / Kaart. Het saldo wordt ter plaatse geregistreerd op de gecertificeerde horecakassa <strong>${c.posSystemName}</strong> (btw-ticket op aanvraag).</li>
        <li><strong>Bedrijven &amp; Scholen (B2B):</strong> facturatie zonder online kaartbetaling. Verplichte elektronische facturatie via het <strong>Peppol-netwerk (UBL BIS 3.0)</strong> voor Belgische btw-plichtige entiteiten (of PDF per e-mail indien vrijgesteld). Betaaltermijn vóór het evenement / conform factuurdatum; laattijdige betaling geeft van rechtswege recht op verwijlintresten en forfaitaire schadevergoeding conform de Wet van 02/08/2002.</li>
      </ul>
      <h3>3. Wijziging van het aantal deelnemers</h3>
      <ul>
        <li>Verjaardagsfeestjes &amp; privégroepen: vrij aanpasbaar tot <strong>D-7</strong> via de wekelijkse persoonlijke link. De laatste week is een marge van maximum <strong>3 deelnemers minder</strong> toegestaan, plus <strong>2 kinderen tolerantie</strong> op de dag zelf (steeds met behoud van het formuleminimum, bv. 8 kinderen).</li>
        <li>Teambuilding &amp; buffets: definitief aantal door te geven ten laatste op <strong>D-15</strong> (maximale daling van 20% binnen het formuleminimum).</li>
      </ul>
      <h3>4. Annulatie, Overmacht &amp; Wederkerigheidsclausule (Art. VI.83 WER)</h3>
      <ul>
        <li><strong>Eenvoudige spellen / partijen:</strong> schriftelijke annulatie per e-mail minstens <strong>72 uur vooraf</strong>. Bij annulatie minder dan 72 uur vooraf of niet-opdagen (no-show) wordt 100% gefactureerd (behoudens bewezen overmacht).</li>
        <li><strong>Teambuilding / Maaltijdformules:</strong> annulatie schriftelijk minstens 7 dagen vooraf (&ge;60 pers.: 14 dagen vooraf); nadien is minimum 70% tot 100% verschuldigd conform de contractuele schaal (behoudens bewezen overmacht).</li>
        <li><strong>Wederkerigheid ten voordele van de consument:</strong> Indien ${c.legalName} zelf het gereserveerde evenement eenzijdig annuleert (buiten geval van overmacht), ontvangt de consument naast de integrale terugbetaling een gelijkwaardige schadeloosstelling (conform Art. VI.83, 17° WER).</li>
      </ul>
      <h3>5. Herroepingsrecht (Art. VI.53, 12° WER)</h3>
      <p>Voor vrijetijdsboekingen op vaste datum geldt <strong>geen herroepingsrecht van 14 dagen</strong>. Voor online aangekochte cadeaubonnen geldt wél een herroepingsrecht van 14 dagen zolang de bon niet werd gebruikt.</p>
      <h3>6. Huisregels &amp; Veiligheid</h3>
      <ul>
        <li>Gelieve 15 minuten vóór aanvang aanwezig te zijn. Platte schoenen of sportschoenen zijn verplicht. Minimumleeftijd lasergame: 7 jaar.</li>
        <li>Minderjarigen blijven onder de verantwoordelijkheid van hun begeleidende ouders.</li>
        <li>Eigen dranken, voeding en drinkbussen (incl. taarten en snoep) zijn verboden op de hele site en parking.</li>
        <li>Springkasteel (april–oktober): enkel toegankelijk met geel polsbandje (+2 €/deelnemer of +5 € niet-speler). Mini-golf: elke bezoeker op het parcours betaalt toegang.</li>
      </ul>
      <h3>7. Toepasselijk recht &amp; Consumentenombudsdienst</h3>
      <p>Het Belgisch recht is van toepassing. U kunt elk geschil vooraf voorleggen aan <a href="mailto:${c.email}">${c.email}</a> of aan de <strong>${c.mediator.nameNl}</strong> (${c.mediator.url}). Bevoegde rechtbank volgens Art. 624 Ger.W. (arrondissement Brussel / Leuven).</p>
    `;
  }

  if (l === 'en') {
    return `
      <h2>General Terms &amp; Conditions of Sale and Booking</h2>
      <p><strong>Version: November 26, 2026</strong> · Applicable to all bookings with <strong>${c.brandName}</strong>.</p>
      <h3>1. Merchant Identity (Belgian CDE Art. III.74 &amp; XII.6)</h3>
      <p><strong>${c.legalName}</strong>, Registered Office: ${c.registeredAddress} · Venue &amp; Free Parking: ${c.parkingAddress} · Enterprise &amp; VAT No.: <strong>${c.vatFormatted}</strong> (${c.rpmCourt}) · Phone: ${c.phone} · Email: <a href="mailto:${c.email}">${c.email}</a>.</p>
      <h3>2. Formation of Contract, Split VAT &amp; Payment</h3>
      <ul>
        <li>Consumer prices are shown in EUR inclusive of Belgian VAT (Games 6%, On-site catering 12%, Drinks &amp; Add-ons 21%).</li>
        <li>Bookings become legally binding upon un-prechecked acceptance of these Terms and clicking <strong>"Confirm &amp; pay (order with obligation to pay)"</strong> (Art. VI.46 §2 CDE).</li>
        <li><strong>Consumers (B2C):</strong> €20 fixed deposit (or 100%) via Bancontact / Payconiq / Card. On-site balances and bar tabs are settled through our certified Horeca cash register <strong>${c.posSystemName}</strong>.</li>
        <li><strong>Companies &amp; Schools (B2B):</strong> invoiced by bank transfer (no card fees). Electronic invoicing via <strong>Peppol BIS Billing 3.0</strong> is applied to Belgian VAT-registered B2B entities. Late B2B payments carry statutory interest and collection fees under the Belgian Act of 2 August 2002.</li>
      </ul>
      <h3>3. Participant Adjustments</h3>
      <p>Birthday parties: free updates via weekly personal link up to <strong>D-7</strong> (final week allows max 3 fewer children + 2 day-of tolerance, subject to package minimum of 8). Corporate/Buffet events lock at <strong>D-15</strong> (max 20% decrease above package minimum).</p>
      <h3>4. Cancellation, Force Majeure &amp; Consumer Reciprocity (Art. VI.83 CDE)</h3>
      <ul>
        <li>Standard games: cancel in writing by email at least <strong>72 hours prior</strong>; under 72h or no-show is billed at 100%, except in proven Force Majeure.</li>
        <li>Corporate/catering groups: cancel at least 7 days prior (14 days if &ge;60 guests); later cancellations incur 70%–100% per selected schedule, except Force Majeure.</li>
        <li><strong>Consumer Reciprocity Clause:</strong> If ${c.legalName} cancels your confirmed booking (excluding Force Majeure), you are entitled to a full refund plus equivalent compensation.</li>
      </ul>
      <h3>5. Right of Withdrawal (Art. VI.53, 12° CDE)</h3>
      <p>No 14-day withdrawal right applies to leisure reservations booked for a specific date. Unused online <strong>Gift Vouchers</strong> carry a mandatory 14-day B2C withdrawal right.</p>
      <h3>6. Venue Rules, Safety &amp; Disputes</h3>
      <p>Arrive 15 minutes early. Athletic/flat closed shoes required. Minimum age 7. Parents retain supervision of minors. Strictly no outside food, drinks or water bottles (including birthday cakes). Belgian law governs these terms. Mediation: <a href="${c.mediator.url}" target="_blank" rel="noopener noreferrer">${c.mediator.nameEn}</a>.</p>
    `;
  }

  return `
    <h2>Conditions Générales de Vente et de Réservation (CGV)</h2>
    <p><strong>Version du 26 novembre 2026</strong> · Applicables à toute réservation et commande auprès de <strong>${c.brandName}</strong>.</p>
    <h3>1. Identité légale du prestataire (Art. III.74 &amp; XII.6 CDE)</h3>
    <p><strong>${c.legalName}</strong> (${c.legalForm}) · Siège social : ${c.registeredAddress} · Siège d'exploitation &amp; Parking gratuit : ${c.parkingAddress} · N° d'entreprise BCE/KBO et TVA : <strong>${c.vatFormatted}</strong> (${c.rpmCourt}) · Tél : ${c.phone} · E-mail : <a href="mailto:${c.email}">${c.email}</a>.</p>
    <h3>2. Commande, Prix, Ventilation TVA &amp; Paiement</h3>
    <ul>
      <li>Les prix particuliers sont indiqués en euros toutes taxes comprises (TVAC), selon les taux belges applicables (Jeux &amp; loisirs 6%, Restauration sur place 12%, Boissons &amp; prestations annexes 21%).</li>
      <li>Le contrat à distance est conclu après acceptation explicite (case non pré-cochée) des présentes CGV et validation via le bouton mentionnant sans ambiguïté l'obligation de paiement (<strong>Art. VI.46 §2 CDE</strong>).</li>
      <li><strong>Particuliers (B2C) :</strong> acompte fixe de 20 € par réservation (ou totalité 100%) réglé en ligne (Bancontact / Payconiq / Carte). Le solde le jour J et les consommations au bar sont encaissés et enregistrés fiscalement au comptoir via la caisse Horeca certifiée <strong>${c.posSystemName}</strong> (ticket TVA sur place).</li>
      <li><strong>Entreprises &amp; Écoles (B2B) :</strong> règlement par facture (virement avec communication structurée BNP Paribas Fortis ; aucun paiement en ligne par carte). Conformément à l'obligation légale belge en vigueur depuis le 1er janvier 2026, les factures B2B belges sont émises au format structuré <strong>Peppol BIS Billing 3.0 (UBL)</strong> (et PDF par e-mail pour les non-assujettis). En cas de retard de paiement B2B, intérêts légaux et indemnité forfaitaire de plein droit conformément à la loi du 2 août 2002.</li>
    </ul>
    <h3>3. Modification du nombre de participants</h3>
    <ul>
      <li><strong>Anniversaires &amp; groupes privés :</strong> modification libre jusqu'à <strong>J-7</strong> via le lien personnel hebdomadaire (inutile d'écrire par e-mail/téléphone). En dernière semaine (J-7 à la veille) : tolérance de <strong>3 enfants en moins</strong> maximum, puis <strong>2 enfants le jour J</strong>, dans le respect du minimum facturé de la formule (ex. 8 enfants).</li>
      <li><strong>Entreprises / Team building / Buffets :</strong> confirmation définitive exigée à <strong>J-15</strong> (baisse max. de 20 % autorisée dans le respect du minimum formule). Les accompagnateurs scolaires sont gratuits.</li>
    </ul>
    <h3>4. Annulation, Force Majeure &amp; Réciprocité Consommateur (Art. VI.83 CDE)</h3>
    <ul>
      <li><strong>Parties simples &amp; jeux :</strong> annulation écrite par e-mail au moins <strong>72 heures avant</strong> l'événement. En deçà de 72 h ou en cas d'absence (no-show) sans cas de force majeure dûment justifié, 100 % du montant réservé est dû.</li>
      <li><strong>Événements (Team building, formules repas, groupes) :</strong> annulation écrite au moins 7 jours avant (14 jours pour &ge;60 pers.) ; à défaut ou en cas d'absence, minimum 70 % à 100 % facturé selon le barème en vigueur (hors force majeure).</li>
      <li><strong>Clause de réciprocité (protection des consommateurs) :</strong> Si ${c.legalName} devait annuler elle-même un événement confirmé (en dehors d'un cas de force majeure), le client consommateur sera intégralement remboursé et percevra une indemnité équivalente (conformément à l'exigence de réciprocité prévue par le Code de droit économique).</li>
    </ul>
    <h3>5. Absence de rétractation (Art. VI.53, 12° CDE) &amp; Exception Bons Cadeaux</h3>
    <p>Conformément à l'article VI.53, 12° CDE, le droit de rétractation de 14 jours <strong>ne s'applique pas</strong> aux réservations d'activités de loisirs à date fixe. En revanche, tout achat en ligne de <strong>Bon Cadeau Laser Magic</strong> non encore utilisé ouvre au consommateur un droit légal de rétractation de <strong>14 jours calendrier</strong> dès réception (Art. VI.47 CDE).</p>
    <h3>6. Règlement intérieur &amp; Sécurité (Affiché avant validation)</h3>
    <ul>
      <li><strong>Ponctualité &amp; Tenue :</strong> arrivée 15 minutes avant l'heure prévue pour le briefing. Chaussures plates ou baskets obligatoires. Âge minimum : 7 ans.</li>
      <li><strong>Responsabilité parentale :</strong> les parents / accompagnateurs restent responsables des enfants présents entre les sessions et dans l'espace salle/parking.</li>
      <li><strong>Nourriture &amp; boissons extérieures interdites :</strong> aucune nourriture, boisson ni gourde extérieure (y compris gâteaux ou pique-nique sur le parking) n'est autorisée.</li>
      <li><strong>Château gonflable (avril–octobre) &amp; Mini-golf :</strong> bracelet jaune requis pour le château gonflable (+2 €/participant ou +5 € visiteur). Tout accompagnant pénétrant sur le parcours de mini-golf s'acquitte de l'entrée.</li>
      <li><strong>Vente d'alcool :</strong> strictement interdite aux moins de 16 ans (bières/vins) et aux moins de 18 ans (alcools forts).</li>
    </ul>
    <h3>7. Droit applicable &amp; Médiation</h3>
    <p>Tout litige est soumis au droit belge. Réclamations préalables : <a href="mailto:${c.email}">${c.email}</a>. Recours amiable : <strong>${c.mediator.nameFr}</strong> (${c.mediator.address} · <a href="${c.mediator.url}" target="_blank" rel="noopener noreferrer">${c.mediator.url}</a>). Compétence territoriale : tribunaux de l'arrondissement judiciaire compétent conformément à l'article 624 du Code judiciaire.</p>
  `;
}

// Accessible Top-Layer <dialog> Modal Helper (Strict Light-Dismiss + Overscroll-Behavior Containment)
let legalStylesInjected = false;

function injectLegalDialogStyles() {
  if (legalStylesInjected || typeof document === 'undefined') return;
  legalStylesInjected = true;
  const style = document.createElement('style');
  style.id = 'lm-legal-dialog-styles';
  style.textContent = `
    dialog.lm-legal-dialog:modal {
      width: min(760px, calc(100vw - 24px));
      max-height: min(86vh, 820px);
      border: 1px solid rgba(148, 163, 184, 0.35);
      border-radius: 18px;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
      overscroll-behavior: contain;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      margin: auto;
    }
    dialog.lm-legal-dialog:not([open]) { display: none; }
    dialog.lm-legal-dialog::backdrop {
      background: rgba(15, 23, 42, 0.62);
      backdrop-filter: blur(4px);
      overflow: hidden;
      overscroll-behavior: contain;
    }
    .lm-legal-dialog-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 16px 20px;
      border-bottom: 1px solid #e2e8f0;
      background: #f8fafc;
      flex-shrink: 0;
    }
    .lm-legal-dialog-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .lm-legal-tab-btn {
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #334155;
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
    }
    .lm-legal-tab-btn.active {
      background: #23457C;
      border-color: #23457C;
      color: #ffffff;
    }
    .lm-legal-dialog-body {
      padding: 20px 24px 26px;
      overflow-y: auto;
      overscroll-behavior: contain;
      font-size: 0.88rem;
      line-height: 1.6;
      color: #1e293b;
    }
    .lm-legal-dialog-body h2 {
      font-size: 1.2rem;
      color: #0f172a;
      margin: 0 0 10px 0;
    }
    .lm-legal-dialog-body h3 {
      font-size: 0.96rem;
      color: #23457C;
      margin: 16px 0 6px 0;
    }
    .lm-legal-dialog-body ul {
      padding-left: 20px;
      margin: 6px 0 10px 0;
    }
    .lm-legal-dialog-body li { margin-bottom: 5px; }
    .lm-legal-dialog-body table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
      font-size: 0.84rem;
    }
    .lm-legal-dialog-body td {
      border: 1px solid #cbd5e1;
      padding: 6px 10px;
    }
    .lm-legal-close-btn {
      width: 36px;
      height: 36px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .lm-legal-dialog-foot {
      padding: 12px 20px;
      border-top: 1px solid #e2e8f0;
      background: #f8fafc;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 0.78rem;
      color: #475569;
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(style);
}

export function ensureLegalDialogMounted() {
  if (typeof document === 'undefined') return null;
  injectLegalDialogStyles();
  let dialog = document.getElementById('lm-legal-dialog');
  if (dialog) return dialog;

  dialog = document.createElement('dialog');
  dialog.id = 'lm-legal-dialog';
  dialog.className = 'lm-legal-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'lm-legal-dialog-title');

  dialog.innerHTML = `
    <div class="lm-legal-dialog-head">
      <div>
        <div id="lm-legal-dialog-title" style="font-weight:800; font-size:0.95rem; color:#0f172a; margin-bottom:6px;">Informations Légales · Laser Magic (${escapeHtml(BELGIAN_COMPANY_LEGAL.legalName)})</div>
        <div class="lm-legal-dialog-tabs" id="lm-legal-tabs">
          <button type="button" class="lm-legal-tab-btn" data-doc="cgv">CGV</button>
          <button type="button" class="lm-legal-tab-btn" data-doc="privacy">RGPD / Privacy</button>
          <button type="button" class="lm-legal-tab-btn" data-doc="withdrawal">Rétractation</button>
          <button type="button" class="lm-legal-tab-btn" data-doc="allergens">Allergènes &amp; Alcool</button>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <button type="button" id="lm-legal-print-btn" class="lm-legal-tab-btn" title="Imprimer">Imprimer</button>
        <button type="button" id="lm-legal-close-btn" class="lm-legal-close-btn" aria-label="Fermer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    </div>
    <div class="lm-legal-dialog-body" id="lm-legal-dialog-body"></div>
    <div class="lm-legal-dialog-foot">
      <span>${escapeHtml(BELGIAN_COMPANY_LEGAL.legalName)} · TVA ${escapeHtml(BELGIAN_COMPANY_LEGAL.vatFormatted)} · ${escapeHtml(BELGIAN_COMPANY_LEGAL.registeredAddress)}</span>
      <button type="button" id="lm-legal-close-foot" class="lm-legal-tab-btn active">Fermer</button>
    </div>
  `;

  document.body.appendChild(dialog);

  // Safari fallback for closedby="any"
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside = (
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width
      );
      if (!inside) dialog.close();
    });
  }

  const closeFn = () => dialog.close();
  dialog.querySelector('#lm-legal-close-btn')?.addEventListener('click', closeFn);
  dialog.querySelector('#lm-legal-close-foot')?.addEventListener('click', closeFn);
  dialog.querySelector('#lm-legal-print-btn')?.addEventListener('click', () => {
    const bodyHtml = dialog.querySelector('#lm-legal-dialog-body')?.innerHTML || '';
    const win = window.open('', '_blank', 'width=820,height=900');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escapeHtml(BELGIAN_COMPANY_LEGAL.brandName)} - Legal</title><style>body{font-family:sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#0f172a;line-height:1.55;}table{width:100%;border-collapse:collapse;}td{border:1px solid #cbd5e1;padding:6px 10px;}</style></head><body>${bodyHtml}<script>window.print();</script></body></html>`);
    win.document.close();
  });

  dialog.querySelectorAll('.lm-legal-tab-btn[data-doc]').forEach(btn => {
    btn.addEventListener('click', () => {
      const lang = dialog.dataset.lang || 'fr';
      renderLegalDialogContent(dialog, btn.dataset.doc, lang);
    });
  });

  return dialog;
}

function renderLegalDialogContent(dialog, docType, lang) {
  const l = normalizeLegalLang(lang);
  dialog.dataset.lang = l;
  dialog.dataset.doc = docType;

  const tabTitles = {
    fr: { cgv: 'CGV', privacy: 'Confidentialité & RGPD', withdrawal: 'Rétractation', allergens: 'Allergènes & Alcool', close: 'Fermer', print: 'Imprimer' },
    nl: { cgv: 'Algemene Voorwaarden', privacy: 'Privacy & AVG', withdrawal: 'Herroepingsrecht', allergens: 'Allergenen & Alcohol', close: 'Sluiten', print: 'Afdrukken' },
    en: { cgv: 'Terms (T&C)', privacy: 'Privacy (GDPR)', withdrawal: 'Withdrawal', allergens: 'Allergens & Alcohol', close: 'Close', print: 'Print' }
  }[l];

  dialog.querySelectorAll('.lm-legal-tab-btn[data-doc]').forEach(btn => {
    const key = btn.dataset.doc;
    btn.textContent = tabTitles[key] || key;
    btn.classList.toggle('active', key === docType);
  });

  const printBtn = dialog.querySelector('#lm-legal-print-btn');
  const footClose = dialog.querySelector('#lm-legal-close-foot');
  if (printBtn) printBtn.textContent = tabTitles.print;
  if (footClose) footClose.textContent = tabTitles.close;

  const bodyEl = dialog.querySelector('#lm-legal-dialog-body');
  if (bodyEl) {
    bodyEl.innerHTML = getLegalDocumentHtml(docType, l);
    bodyEl.scrollTop = 0;
  }
}

export function openLegalModal(docType = 'cgv', lang = 'fr') {
  const dialog = ensureLegalDialogMounted();
  if (!dialog) return;
  renderLegalDialogContent(dialog, docType, lang);
  if (!dialog.open) {
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }
}

export function bindLegalModalTriggers(rootEl, getLangFn = () => 'fr') {
  if (!rootEl) return;
  rootEl.querySelectorAll('[data-legal-doc]').forEach(el => {
    if (el.dataset.legalBound === '1') return;
    el.dataset.legalBound = '1';
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const docType = el.dataset.legalDoc || 'cgv';
      const lang = typeof getLangFn === 'function' ? getLangFn() : getLangFn;
      openLegalModal(docType, lang || 'fr');
    });
  });
}
