// Pure Phase 2 Domain Helpers: Normal/Surprise HR Invites, Guest Dietary Summary, & Seasonal FWB/FL GDPR Audience

function cleanStr(v, max = 160) {
  return String(v ?? '').trim().slice(0, max);
}

/**
 * Summarize RSVP counts and dietary preferences from guest invite records (feeds Kitchen live).
 */
export function summarizeGuestDietaries(rsvps = []) {
  const list = Array.isArray(rsvps) ? rsvps : [];
  let goingCount = 0;
  let declinedCount = 0;
  let pendingCount = 0;
  let halalCount = 0;
  let vegetarianCount = 0;
  let veganCount = 0;
  const allergiesSet = new Set();

  list.forEach(g => {
    if (!g) return;
    const st = String(g.status || 'pending').toLowerCase();
    if (st === 'going' || st === 'confirmed') {
      goingCount += 1;
      const d = String(g.dietary || '').toLowerCase();
      if (d === 'halal') halalCount += 1;
      else if (d === 'vegetarian' || d === 'veggie') vegetarianCount += 1;
      else if (d === 'vegan') veganCount += 1;
      const al = cleanStr(g.allergies, 120);
      if (al) allergiesSet.add(al);
    } else if (st === 'declined') {
      declinedCount += 1;
    } else {
      pendingCount += 1;
    }
  });

  return {
    goingCount,
    declinedCount,
    pendingCount,
    halalCount,
    vegetarianCount,
    veganCount,
    allergies: Array.from(allergiesSet)
  };
}

/**
 * Normal vs Surprise B2B Invite email content.
 * Surprise mode withholds venue identity ("Laser Magic" / "Vilvoorde") until arrival!
 */
export function buildInviteEmailContent({ mode = 'normal', booking = {}, guestEmail = '', rsvpUrl = '' } = {}) {
  const isSurprise = mode === 'surprise';
  const company = cleanStr(booking.companyName || booking.customerName || 'Votre entreprise', 100);
  const dateStr = cleanStr(booking.date || '', 20);
  const slotStr = cleanStr(booking.timeSlot || '', 30);

  if (isSurprise) {
    return {
      subject: `Invitation Mystère Surprise · ${company} (${dateStr})`,
      html: `<div style="font-family:sans-serif; max-width:580px; margin:0 auto; padding:20px; color:#0f172a;">
        <h2>Vous êtes invité à un événement surprise !</h2>
        <p><strong>${company}</strong> organise une activité d'équipe secrète le <strong>${dateStr}</strong> (${slotStr}).</p>
        <p>Le lieu exact reste confidentiel jusqu'au jour J. Confirmez votre présence et indiquez vos éventuelles préférences alimentaires (Halal, Végétarien, Allergies) :</p>
        <p><a href="${rsvpUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Confirmer ma présence (RSVP)</a></p>
      </div>`
    };
  }

  return {
    subject: `Invitation Team Building ${company} chez Laser Magic Vilvoorde (${dateStr})`,
    html: `<div style="font-family:sans-serif; max-width:580px; margin:0 auto; padding:20px; color:#0f172a;">
      <h2>Rejoignez votre équipe chez Laser Magic Vilvoorde !</h2>
      <p><strong>${company}</strong> vous convie à une session le <strong>${dateStr}</strong> (${slotStr}) au <em>Leuvensesteenweg 331 (Parking Schaarbeeklei 26), 1800 Vilvoorde</em>.</p>
      <p>Confirmez votre venue et signalez vos préférences alimentaires (Halal, Végétarien, Allergies) en 30 secondes :</p>
      <p><a href="${rsvpUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Confirmer ma présence (RSVP)</a></p>
    </div>`
  };
}

/**
 * Seasonal FWB vs Vlaanderen campaign templates (Section 6 / Phase 2).
 */
export function getSeasonalCampaignTemplates() {
  return [
    {
      id: 'fwb_rentree',
      region: 'fr',
      title: 'Bonne rentrée (Fédération Wallonie-Bruxelles)',
      timingHint: 'Fin août · Écoles & Anniversaires FR',
      subject: 'Bonne rentrée ! Fêtez la reprise entre amis ou collègues chez Laser Magic',
      preview: 'Offre spéciale rentrée FWB · Prêts pour une mission Laser Game dès 12 € / pers.'
    },
    {
      id: 'vl_rentree',
      region: 'nl',
      title: 'Goede start van het schooljaar (Vlaanderen)',
      timingHint: '1 september · Scholen & Verjaardagen NL',
      subject: 'Een vliegende start bij Laser Magic Vilvoorde!',
      preview: 'Speciale terug-naar-school formule vanaf 12 € per leerling in Vilvoorde.'
    },
    {
      id: 'noel',
      region: 'all',
      title: 'Magie de Noël & Fêtes d’Entreprise',
      timingHint: 'Décembre · Entreprises & Bons Cadeaux',
      subject: 'Organisez votre fête de fin d’année ou offrez un Bon Cadeau Laser Magic',
      preview: 'Formules dînatoires privatisées et bons cadeaux officiels en téléchargement PDF.'
    },
    {
      id: 'nouvel_an',
      region: 'all',
      title: 'Meilleurs Vœux & Kick-Off Q1 Team Building',
      timingHint: 'Janvier · Résolutions & Team Building B2B',
      subject: 'Meilleurs vœux ! Lancez l’année avec votre Kick-Off Team Building à Vilvoorde',
      preview: 'Devis instantané B2B avec facture Peppol BIS 3.0 sous 48h.'
    }
  ];
}

/**
 * Strictly filtered GDPR Marketing Opt-In Audience Builder (NEVER includes opt-outs).
 */
export function buildSeasonalAudience({
  bookings = [],
  customClients = [],
  regionFilter = 'all',
  formulaFilter = 'all'
} = {}) {
  const byEmail = new Map();
  const ingest = (rec) => {
    if (!rec) return;
    if (rec.marketingOptIn !== true || rec.marketingUnsubscribedAt || rec.gdprAnonymizedAt) return;
    const mail = String(rec.email || '').trim().toLowerCase();
    if (!mail || !mail.includes('@')) return;
    const lang = String(rec.lang || 'fr').toLowerCase();
    const univ = String(rec.universe || rec.category || 'birthday').toLowerCase();
    if (regionFilter && regionFilter !== 'all' && lang !== regionFilter) return;
    if (formulaFilter && formulaFilter !== 'all' && univ !== formulaFilter) return;
    if (!byEmail.has(mail)) {
      byEmail.set(mail, {
        email: mail,
        name: cleanStr(rec.customerName || rec.companyName || mail, 100),
        lang,
        universe: univ
      });
    }
  };

  (Array.isArray(bookings) ? bookings : []).forEach(ingest);
  (Array.isArray(customClients) ? customClients : []).forEach(ingest);
  return Array.from(byEmail.values());
}
