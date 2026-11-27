// Laser Magic - Notifications & Communications Engine (WhatsApp & Email)
// Localized for Belgium: French (FR), Dutch (NL), English (EN)

import { getPackageTitle, formatMoney, escapeHtml } from './i18n.js';
import { store, getCommConfig, recordCommLog } from './store.js';
import { getAccessToken } from './supabaseClient.js';
import { BELGIAN_COMPANY_LEGAL, getEmailLegalFooterHtml } from './legalConfig.js';

export function formatBelgianPhoneForWhatsApp(phone) {
  if (!phone) return '';
  let clean = phone.replace(/[^0-9+]/g, '');
  if (clean.startsWith('00')) clean = clean.substring(2);
  if (clean.startsWith('+')) clean = clean.substring(1);
  if (clean.startsWith('0')) clean = '32' + clean.substring(1);
  if (!clean.startsWith('32') && clean.length === 9) clean = '32' + clean;
  return clean;
}

export function getClientPortalUrl(bookingOrId, origin = window.location.origin, lang = null, explicitToken = null) {
  const isObj = bookingOrId && typeof bookingOrId === 'object';
  const bookingId = isObj ? bookingOrId.id : bookingOrId;
  const resolved = isObj ? bookingOrId : store.getById(bookingId);
  const token = explicitToken || resolved?.accessToken || '';
  const langQuery = lang ? `&lang=${encodeURIComponent(lang)}` : '';
  const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : '';
  return `${origin}/confirm.html?id=${encodeURIComponent(bookingId || '')}${tokenQuery}${langQuery}`;
}

export function generateWhatsAppMessage(booking, lang = null, origin = window.location.origin) {
  const effectiveLang = booking.lang || lang || 'fr';
  const confirmUrl = getClientPortalUrl(booking, origin, effectiveLang);
  const pkgName = getPackageTitle(booking.packageId, effectiveLang) || booking.packageName;

  if (effectiveLang === 'nl') {
    const child = booking.childName ? `${booking.childName} (${booking.childAge || 10} jaar)` : '';
    return `Hallo ${booking.customerName},

Bedankt voor uw reservatie bij Laser Magic Vilvoorde!

*Reservatiedetails (#${booking.id})*:
- Formule: ${pkgName}
- Datum: ${booking.date}
- Tijdslot: ${booking.timeSlot}
- Deelnemers: ${booking.players} personen
${child ? `- Jarige: ${child}\n` : ''}- Voorschot voldaan: ${formatMoney(booking.depositPaid || 0)}
- Resterend saldo ter plaatse: ${formatMoney(booking.balanceDue || 0)}

*Belangrijk*: Bevestig uw aanwezigheid en geef eventuele allergieën of teamnamen door via uw persoonlijke klantenpagina:
${confirmUrl}

Adres: Schaarbeeklei 26, 1800 Vilvoorde (15 min van Brussel).
Gelieve 15 minuten voor aanvang aanwezig te zijn met gesloten schoenen.

Tot binnenkort!
Het Laser Magic Team
Tel: +32 2 253 22 22`;
  }

  if (effectiveLang === 'en') {
    const child = booking.childName ? `${booking.childName} (${booking.childAge || 10} yrs)` : '';
    return `Hello ${booking.customerName},

Thank you for your booking with Laser Magic Vilvoorde!

*Booking Summary (#${booking.id})*:
- Package: ${pkgName}
- Date: ${booking.date}
- Time: ${booking.timeSlot}
- Players: ${booking.players} guests
${child ? `- Birthday child: ${child}\n` : ''}- Deposit paid: ${formatMoney(booking.depositPaid || 0)}
- Remaining balance on site: ${formatMoney(booking.balanceDue || 0)}

*Action required*: Please confirm your attendance and register dietary notes or team rosters on your client portal:
${confirmUrl}

Address: Schaarbeeklei 26, 1800 Vilvoorde (15 min from Brussels).
Please arrive 15 minutes before your time slot. Closed athletic shoes required.

See you soon!
The Laser Magic Team
Tel: +32 2 253 22 22`;
  }

  // Default FR
  const child = booking.childName ? `${booking.childName} (${booking.childAge || 10} ans)` : '';
  return `Bonjour ${booking.customerName},

Merci pour votre réservation chez Laser Magic Vilvoorde !

*Détails de votre événement (#${booking.id})* :
- Formule : ${pkgName}
- Date : ${booking.date}
- Créneau : ${booking.timeSlot}
- Participants : ${booking.players} joueurs
${child ? `- Fêté(e) : ${child}\n` : ''}- Acompte sécurisé réglé : ${formatMoney(booking.depositPaid || 0)}
- Solde restant à régler sur place : ${formatMoney(booking.balanceDue || 0)}

*Action requise* : Merci de confirmer définitivement votre présence et d'indiquer les allergies éventuelles sur votre espace client :
${confirmUrl}

Adresse : Schaarbeeklei 26, 1800 Vilvoorde (15 min de Bruxelles).
Merci de vous présenter 15 minutes avant l'heure. Baskets / chaussures fermées obligatoires.

À très bientôt pour une session laser inoubliable !
L'équipe Laser Magic
Tél: +32 2 253 22 22`;
}

export function getWhatsAppUrl(booking, lang = null, origin = window.location.origin) {
  const effectiveLang = booking.lang || lang || 'fr';
  const phone = formatBelgianPhoneForWhatsApp(booking.phone);
  const text = encodeURIComponent(generateWhatsAppMessage(booking, effectiveLang, origin));
  return `https://api.whatsapp.com/send?phone=${phone}&text=${text}`;
}

export function generateConfirmationEmailHtml(booking, lang = null, origin = window.location.origin) {
  const effectiveLang = booking.lang || lang || 'fr';
  const confirmUrl = getClientPortalUrl(booking, origin, effectiveLang);
  const pkgName = getPackageTitle(booking.packageId, effectiveLang) || booking.packageName;

  const child = booking.childName
    ? (effectiveLang === 'nl' ? `${booking.childName} (${booking.childAge || 10} jaar)`
      : effectiveLang === 'en' ? `${booking.childName} (${booking.childAge || 10} yrs)`
        : `${booking.childName} (${booking.childAge || 10} ans)`)
    : null;

  const arenaMap = {
    fr: { jungle: 'Arène Jungle', prison: 'Arène Prison', combined: 'Mode Fusion (2 Arènes)' },
    nl: { jungle: 'Jungle Arena', prison: 'Prison Arena', combined: 'Gekoppelde Modus (2 Arena\'s)' },
    en: { jungle: 'Jungle Arena', prison: 'Prison Arena', combined: 'Fusion Mode (2 Arenas)' }
  };
  const arenaName = (arenaMap[effectiveLang] && arenaMap[effectiveLang][booking.arena]) || arenaMap.fr[booking.arena] || 'Jungle Arena';

  const paymentMethodNames = {
    fr: {
      bancontact: 'Bancontact (App / Carte)',
      payconiq: 'Payconiq by Bancontact',
      stripe: 'Carte Bancaire (En ligne)',
      onsite: 'Règlement sur place le jour J'
    },
    nl: {
      bancontact: 'Bancontact (App / Kaart)',
      payconiq: 'Payconiq by Bancontact',
      stripe: 'Kredietkaart (Online)',
      onsite: 'Ter plaatse betalen op de dag zelf'
    },
    en: {
      bancontact: 'Bancontact (App / Card)',
      payconiq: 'Payconiq by Bancontact',
      stripe: 'Credit Card (Online)',
      onsite: 'Pay on arrival on event day'
    }
  };
  const payMethodText = (paymentMethodNames[effectiveLang] && paymentMethodNames[effectiveLang][booking.paymentMethod])
    || paymentMethodNames.fr[booking.paymentMethod] || 'Règlement sur place';

  const t = {
    fr: {
      subject: `Confirmation de votre réservation Laser Magic #${booking.id}`,
      heading: `Votre réservation est enregistrée !`,
      subheading: `Préparez-vous à une fête laser sensationnelle à Vilvoorde`,
      btnConfirm: `Confirmer ma présence & les équipes`,
      btnHelper: `Accédez à votre espace client pour valider vos présences et composer les équipes.`,
      refLabel: `Numéro de dossier`,
      pkgLabel: `Formule`,
      dateLabel: `Date`,
      timeLabel: `Créneau horaire`,
      arenaLabel: `Arène réservée`,
      guestsLabel: `Nombre de participants`,
      guestsSuffix: `joueurs`,
      celebrantLabel: `Enfant fêté`,
      financeTitle: `Règlement & Acompte`,
      totalLabel: `Montant total de la formule`,
      depositLabel: `Acompte déjà réglé en ligne`,
      balanceLabel: `Solde à régler le jour J sur place`,
      payMethodLabel: `Mode de paiement`,
      addressTitle: `Accès & Recommandations`,
      addressText: `${BELGIAN_COMPANY_LEGAL.legalName} (${BELGIAN_COMPANY_LEGAL.brandName}) · Siège social : ${BELGIAN_COMPANY_LEGAL.registeredAddress} · Parking & Accès : ${BELGIAN_COMPANY_LEGAL.parkingAddress}`,
      recomText: `Arrivez 15 minutes en avance pour le briefing de sécurité. Chaussures plates fermées indispensables pour tous les enfants. Aucune nourriture ni boisson extérieure.`,
      footerRights: getEmailLegalFooterHtml('fr', { isMarketing: false }),
      invoiceTitle: `Coordonnées de facturation (B2B)`,
      invoiceCompanyLabel: `Société`,
      invoiceVatLabel: `N° TVA / Entreprise`,
      invoiceAddressLabel: `Adresse de facturation`,
      invoicePoLabel: `Réf. Bon de commande (PO)`
    },
    nl: {
      subject: `Bevestiging van uw reservatie Laser Magic #${booking.id}`,
      heading: `Uw reservatie is geregistreerd!`,
      subheading: `Maak u klaar voor een sensationeel laserfeest in Vilvoorde`,
      btnConfirm: `Bevestig aanwezigheid & teams`,
      btnHelper: `Ga naar uw klantenportaal om de aanwezigheid te bevestigen en de teams samen te stellen.`,
      refLabel: `Dossiernummer`,
      pkgLabel: `Formule`,
      dateLabel: `Datum`,
      timeLabel: `Tijdslot`,
      arenaLabel: `Gereserveerde arena`,
      guestsLabel: `Aantal deelnemers`,
      guestsSuffix: `deelnemers`,
      celebrantLabel: `Jarige`,
      financeTitle: `Betaling & Voorschot`,
      totalLabel: `Totaalbedrag formule`,
      depositLabel: `Reeds voldaan voorschot`,
      balanceLabel: `Te betalen saldo ter plaatse`,
      payMethodLabel: `Betaalmethode`,
      addressTitle: `Toegang & Aanbevelingen`,
      addressText: `${BELGIAN_COMPANY_LEGAL.legalName} (${BELGIAN_COMPANY_LEGAL.brandName}) · Maatschappelijke zetel: ${BELGIAN_COMPANY_LEGAL.registeredAddress} · Parking: ${BELGIAN_COMPANY_LEGAL.parkingAddress}`,
      recomText: `Gelieve 15 minuten vooraf aanwezig te zijn voor de veiligheidsbriefing. Gesloten schoenen verplicht voor alle kinderen. Geen eigen eten of drinken.`,
      footerRights: getEmailLegalFooterHtml('nl', { isMarketing: false }),
      invoiceTitle: `Facturatiegegevens (B2B)`,
      invoiceCompanyLabel: `Bedrijf`,
      invoiceVatLabel: `Btw-nummer`,
      invoiceAddressLabel: `Facturatieadres`,
      invoicePoLabel: `Bestelbon ref.`
    },
    en: {
      subject: `Confirmation of your Laser Magic booking #${booking.id}`,
      heading: `Your booking has been received!`,
      subheading: `Get ready for an epic laser game party in Vilvoorde`,
      btnConfirm: `Confirm attendance & team rosters`,
      btnHelper: `Access your client portal to confirm attendance and set up team rosters.`,
      refLabel: `Booking Reference`,
      pkgLabel: `Package`,
      dateLabel: `Date`,
      timeLabel: `Time Slot`,
      arenaLabel: `Reserved Arena`,
      guestsLabel: `Players count`,
      guestsSuffix: `guests`,
      celebrantLabel: `Birthday child`,
      financeTitle: `Payment & Deposit`,
      totalLabel: `Total package amount`,
      depositLabel: `Deposit paid online`,
      balanceLabel: `Balance due on site`,
      payMethodLabel: `Payment method`,
      addressTitle: `Venue & Guidelines`,
      addressText: `${BELGIAN_COMPANY_LEGAL.legalName} (${BELGIAN_COMPANY_LEGAL.brandName}) · Registered Office: ${BELGIAN_COMPANY_LEGAL.registeredAddress} · Parking: ${BELGIAN_COMPANY_LEGAL.parkingAddress}`,
      recomText: `Please arrive 15 minutes early for the briefing. Closed athletic shoes are mandatory for all players. No outside food or drinks.`,
      footerRights: getEmailLegalFooterHtml('en', { isMarketing: false }),
      invoiceTitle: `Invoice details (B2B)`,
      invoiceCompanyLabel: `Company`,
      invoiceVatLabel: `VAT number`,
      invoiceAddressLabel: `Billing address`,
      invoicePoLabel: `PO Reference`
    }
  }[effectiveLang] || {};

  return `
<!DOCTYPE html>
<html lang="${effectiveLang}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 0; padding: 0; background-color: #F4F7FB; color: #0F172A; }
    .email-container { max-width: 620px; margin: 24px auto; background-color: #FFFFFF; border-radius: 16px; border: 1px solid #E2E8F0; overflow: hidden; box-shadow: 0 8px 24px rgba(15,23,42,0.06); }
    .email-header { background: linear-gradient(135deg, #23457C 0%, #1E3A8A 100%); padding: 28px; text-align: center; }
    .logo-text { font-size: 24px; font-weight: 800; color: #FFFFFF; letter-spacing: -0.02em; margin: 0; }
    .email-body { padding: 28px; }
    h1 { font-size: 21px; font-weight: 700; color: #0F172A; margin-top: 0; margin-bottom: 8px; }
    p.lead { font-size: 14.5px; color: #475569; margin-bottom: 22px; line-height: 1.5; }
    .card { background-color: #F8FAFC; border-radius: 12px; padding: 18px; margin-bottom: 18px; border: 1px solid #E2E8F0; }
    .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #E2E8F0; font-size: 13.5px; gap: 12px; }
    .row:last-child { border-bottom: none; }
    .row-label { color: #64748B; }
    .row-val { color: #0F172A; font-weight: 600; text-align: right; }
    .cta-wrap { text-align: center; margin: 28px 0 22px 0; }
    .btn-cta { display: inline-block; background-color: #23457C; color: #FFFFFF; font-weight: 700; font-size: 14.5px; text-decoration: none; padding: 13px 28px; border-radius: 9999px; }
    .highlight-price { color: #16A34A; font-weight: 700; }
    .footer { padding: 20px 28px; background-color: #F8FAFC; border-top: 1px solid #E2E8F0; text-align: center; font-size: 12px; color: #64748B; }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="email-header">
      <div class="logo-text">LASER MAGIC</div>
      <div style="font-size: 11.5px; color: #BFDBFE; font-weight: 600; text-transform: uppercase; margin-top: 4px; letter-spacing: 0.1em;">Vilvoorde · Bruxelles</div>
    </div>
    
    <div class="email-body">
      <h1>${t.heading}</h1>
      <p class="lead">${t.subheading}</p>

      <div class="card">
        <div class="row">
          <span class="row-label">${t.refLabel}</span>
          <span class="row-val" style="color:#23457C;">#${escapeHtml(booking.id)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.pkgLabel}</span>
          <span class="row-val">${escapeHtml(pkgName)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.dateLabel}</span>
          <span class="row-val">${escapeHtml(booking.date)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.timeLabel}</span>
          <span class="row-val">${escapeHtml(booking.timeSlot)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.arenaLabel}</span>
          <span class="row-val">${escapeHtml(arenaName)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.guestsLabel}</span>
          <span class="row-val">${booking.players} ${t.guestsSuffix}</span>
        </div>
        ${child ? `
        <div class="row">
          <span class="row-label">${t.celebrantLabel}</span>
          <span class="row-val" style="color:#DB2777;">${escapeHtml(child)}</span>
        </div>` : ''}
      </div>

      <div class="card">
        <div style="font-weight:700; color:#0F172A; font-size:14.5px; margin-bottom:10px;">${t.financeTitle}</div>
        <div class="row">
          <span class="row-label">${t.totalLabel}</span>
          <span class="row-val">${formatMoney(booking.totalAmount)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.depositLabel}</span>
          <span class="row-val highlight-price">${formatMoney(booking.depositPaid || 0)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.balanceLabel}</span>
          <span class="row-val" style="color:#23457C; font-weight:700;">${formatMoney(booking.balanceDue || 0)}</span>
        </div>
        <div class="row">
          <span class="row-label">${t.payMethodLabel}</span>
          <span class="row-val">${escapeHtml(payMethodText)}</span>
        </div>
      </div>

      ${(booking.invoiceRequested || booking.companyName) ? `
      <div class="card" style="border:1px solid #C5D4EB; background:#F4F7FB;">
        <div style="font-weight:700; color:#23457C; font-size:14.5px; margin-bottom:10px;">${t.invoiceTitle}</div>
        <div class="row">
          <span class="row-label">${t.invoiceCompanyLabel}</span>
          <span class="row-val">${escapeHtml(booking.companyName || '-')}</span>
        </div>
        ${booking.vatNumber ? `
        <div class="row">
          <span class="row-label">${t.invoiceVatLabel}</span>
          <span class="row-val" style="color:#23457C;">${escapeHtml(booking.vatNumber)}</span>
        </div>` : ''}
        ${booking.billingAddress ? `
        <div class="row">
          <span class="row-label">${t.invoiceAddressLabel}</span>
          <span class="row-val">${escapeHtml(booking.billingAddress)}</span>
        </div>` : ''}
        ${booking.poNumber ? `
        <div class="row">
          <span class="row-label">${t.invoicePoLabel}</span>
          <span class="row-val" style="color:#DB2777;">${escapeHtml(booking.poNumber)}</span>
        </div>` : ''}
      </div>` : ''}

      <div class="cta-wrap">
        <a href="${confirmUrl}" class="btn-cta" target="_blank">${t.btnConfirm}</a>
        <div style="font-size:12px; color:#64748B; margin-top:10px;">${t.btnHelper}</div>
      </div>

      <div class="card" style="font-size: 13px; color: #475569; line-height: 1.5;">
        <strong style="color: #0F172A; display: block; margin-bottom: 6px;">${t.addressTitle}</strong>
        ${t.addressText}<br>
        ${t.recomText}
      </div>
    </div>

    <div class="footer">
      ${t.footerRights}
    </div>
  </div>
</body>
</html>
  `;
}

export function generateBirthdayCouponEmailHtml(booking, lang = null, customDiscount = 15, origin = (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3300')) {
  const effectiveLang = booking.lang || lang || 'fr';
  const rawChildName = booking.childName || (effectiveLang === 'nl' ? 'uw kind' : (effectiveLang === 'en' ? 'your child' : 'votre enfant'));
  const childName = escapeHtml(rawChildName);
  const customerName = escapeHtml(booking.customerName || 'Client');
  const nextAge = (booking.childAge || 10) + 1;
  const couponCode = `ANNIV-${(booking.childName || 'LASER').toUpperCase().replace(/[^A-Z]/g, '') || 'VIP'}-${customDiscount}`;
  const bookingUrl = `${origin}/widget.html?coupon=${couponCode}&category=birthday`;

  const unsubUrl = booking?.id && booking?.accessToken
    ? `${origin}/.netlify/functions/gdpr-optout?id=${encodeURIComponent(booking.id)}&token=${encodeURIComponent(booking.accessToken)}&lang=${encodeURIComponent(effectiveLang)}`
    : '';

  const copy = {
    fr: {
      badge: `CLUB PRIVILÈGE ANNIVERSAIRE`,
      title: `${childName} fête bientôt ses ${nextAge} ans !`,
      intro: `Bonjour ${customerName},<br><br>Il y a un an, toute l'équipe de Laser Magic avait le plaisir d'accueillir ${childName} et ses amis pour un anniversaire mémorable dans nos arènes immersives.`,
      highlight: `Son prochain anniversaire approche ! Pour célébrer ses ${nextAge} ans comme il se doit et vous remercier de votre fidélité, voici votre code privilège personnel offrant :`,
      discountLabel: `-${customDiscount}% SUR TOUTES LES FORMULES ANNIVERSAIRE`,
      codeIntro: `Votre code promotionnel exclusif :`,
      validity: `Valable 60 jours sur les formules Fun, Sweet & VIP · Arènes fluo Jungle & Prison`,
      cta: `Réserver son anniversaire avec -${customDiscount}%`,
      tip: `Nos créneaux du mercredi et du samedi après-midi se remplissent très rapidement. Nous vous conseillons de bloquer votre arène 3 à 4 semaines à l'avance pour avoir le choix des horaires.`,
      footer: getEmailLegalFooterHtml('fr', { isMarketing: true, unsubscribeUrl: unsubUrl })
    },
    nl: {
      badge: `VIP VERJAARDAGSCLUB`,
      title: `${childName} viert binnenkort ${nextAge} jaar!`,
      intro: `Hallo ${customerName},<br><br>Een jaar geleden mochten we ${childName} en alle vriendjes verwelkomen bij Laser Magic voor een onvergetelijk verjaardagsfeest in onze laser arena's.`,
      highlight: `De volgende verjaardag komt er alweer aan! Om dit te vieren en u te bedanken voor uw trouw, schenken we u graag een exclusieve kortingscode :`,
      discountLabel: `-${customDiscount}% OP ALLE VERJAARDAGSFORMULES`,
      codeIntro: `Uw exclusieve promocode :`,
      validity: `60 dagen geldig op de formules Fun, Sweet & VIP · Jungle & Prison arena's`,
      cta: `Reserveer het verjaardagsfeest met -${customDiscount}%`,
      tip: `Onze tijdsloten op woensdag en zaterdag zijn snel volgeboekt. We raden u aan om minstens 3 tot 4 weken vooraf te reserveren.`,
      footer: getEmailLegalFooterHtml('nl', { isMarketing: true, unsubscribeUrl: unsubUrl })
    },
    en: {
      badge: `VIP BIRTHDAY CLUB`,
      title: `${childName} will soon be ${nextAge}!`,
      intro: `Hello ${customerName},<br><br>One year ago, our team had the pleasure of hosting ${childName} and friends for an unforgettable laser game birthday party.`,
      highlight: `Their next birthday is right around the corner! To celebrate in style and reward your loyalty, here is your exclusive anniversary coupon:`,
      discountLabel: `-${customDiscount}% OFF ALL BIRTHDAY PACKAGES`,
      codeIntro: `Your exclusive promo coupon:`,
      validity: `Valid for 60 days on Fun, Sweet & VIP packages · Jungle & Prison Arenas`,
      cta: `Book birthday party with -${customDiscount}%`,
      tip: `Weekend and Wednesday afternoon slots fill up fast. We recommend securing your preferred time slot 3 to 4 weeks in advance.`,
      footer: getEmailLegalFooterHtml('en', { isMarketing: true, unsubscribeUrl: unsubUrl })
    }
  }[effectiveLang] || {};

  return `
<!DOCTYPE html>
<html lang="${effectiveLang}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 0; padding: 0; background-color: #F4F7FB; color: #0F172A; }
    .email-container { max-width: 620px; margin: 24px auto; background-color: #FFFFFF; border-radius: 16px; border: 1px solid #E2E8F0; overflow: hidden; box-shadow: 0 8px 24px rgba(15,23,42,0.06); }
    .email-header { background: linear-gradient(135deg, #23457C 0%, #7C3AED 100%); padding: 28px; text-align: center; }
    .club-badge { display: inline-block; background: rgba(255,255,255,0.18); border: 1px solid rgba(255,255,255,0.35); color: #FFFFFF; font-size: 11px; font-weight: 800; letter-spacing: 0.1em; padding: 4px 12px; border-radius: 9999px; margin-bottom: 8px; text-transform: uppercase; }
    .logo-text { font-size: 24px; font-weight: 800; color: #FFFFFF; letter-spacing: -0.02em; margin: 0; }
    .email-body { padding: 28px; }
    h1 { font-size: 22px; font-weight: 800; color: #0F172A; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 14px; color: #475569; line-height: 1.6; margin-bottom: 16px; }
    .voucher-card { background: #F8FAFC; border: 2px dashed #23457C; border-radius: 14px; padding: 20px; text-align: center; margin: 22px 0; }
    .voucher-highlight { font-size: 15px; font-weight: 800; color: #16A34A; letter-spacing: 0.03em; margin-bottom: 10px; }
    .coupon-code-box { display: inline-block; background: #FFFFFF; border: 1.5px solid #23457C; border-radius: 8px; padding: 10px 22px; font-family: 'Courier New', monospace; font-size: 21px; font-weight: 800; color: #23457C; letter-spacing: 2px; }
    .voucher-validity { font-size: 12px; color: #64748B; margin-top: 10px; }
    .cta-wrap { text-align: center; margin: 24px 0 18px 0; }
    .btn-cta { display: inline-block; background: #23457C; color: #FFFFFF; font-weight: 700; font-size: 14.5px; text-decoration: none; padding: 13px 28px; border-radius: 9999px; }
    .tip-box { background: #EFF6FF; border-left: 3px solid #23457C; border-radius: 6px; padding: 12px 16px; font-size: 13px; color: #334155; margin-top: 20px; line-height: 1.5; }
    .footer { padding: 20px 28px; background-color: #F8FAFC; border-top: 1px solid #E2E8F0; text-align: center; font-size: 12px; color: #64748B; }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="email-header">
      <div class="club-badge">${copy.badge}</div>
      <div class="logo-text">LASER MAGIC</div>
    </div>
    <div class="email-body">
      <h1>${copy.title}</h1>
      <p>${copy.intro}</p>
      <p>${copy.highlight}</p>
      <div class="voucher-card">
        <div class="voucher-highlight">${copy.discountLabel}</div>
        <div style="font-size:12px; color:#475569; margin-bottom:8px; text-transform:uppercase;">${copy.codeIntro}</div>
        <div class="coupon-code-box">${escapeHtml(couponCode)}</div>
        <div class="voucher-validity">${copy.validity}</div>
      </div>
      <div class="cta-wrap">
        <a href="${bookingUrl}" class="btn-cta" target="_blank">${copy.cta}</a>
      </div>
      <div class="tip-box">${copy.tip}</div>
    </div>
    <div class="footer">${copy.footer}</div>
  </div>
</body>
</html>
  `;
}

/**
 * Real-world dispatch engine for E-mails (Resend, SendGrid, Webhook Gateway, Demo)
 */
export async function sendEmailNotification({
  booking,
  type = 'confirmation',
  customSubject = null,
  customHtml = null,
  toEmail = null,
  toName = null
}) {
  const commConfig = getCommConfig();
  const emailCfg = commConfig.email || {};
  const recipient = toEmail || (booking ? booking.email : '');
  const recipientName = toName || (booking ? booking.customerName : 'Client');
  const lang = (booking && booking.lang) || 'fr';

  // Belgian RGPD Art. 21 & CDE Art. XII.13 guard for promotional / birthday marketing emails
  const isMarketingType = type === 'birthday_coupon' || type === 'marketing';
  if (isMarketingType && booking && (booking.marketingUnsubscribedAt || booking.marketingOptIn !== true)) {
    const blockedDetail = booking.marketingUnsubscribedAt
      ? `Envoi bloqué (RGPD Art. 21) : client désinscrit le ${new Date(booking.marketingUnsubscribedAt).toLocaleDateString('fr-BE')}.`
      : `Envoi bloqué (CDE Art. XII.13) : aucun consentement marketing Opt-In enregistré pour ce client.`;
    return {
      success: false,
      blockedByCompliance: true,
      messageId: null,
      provider: 'gdpr_guard',
      status: 'blocked_no_consent',
      detail: blockedDetail,
      error: blockedDetail
    };
  }

  let html = customHtml;
  if (!html) {
    if (type === 'birthday_coupon' && booking) {
      html = generateBirthdayCouponEmailHtml(booking, lang);
    } else if (booking) {
      html = generateConfirmationEmailHtml(booking, lang);
    } else {
      html = `<div style="font-family:sans-serif; padding:24px; background:#FFFFFF; color:#0F172A; border:1px solid #E2E8F0; border-radius:12px;"><h2 style="color:#23457C; margin-top:0;">Laser Magic - Test de Connexion E-mail</h2><p>Ce message valide le bon fonctionnement de votre passerelle e-mail.</p></div>`;
    }
  }

  const subjects = {
    fr: type === 'birthday_coupon'
      ? `Laser Magic · Offre Privilège Anniversaire pour ${booking?.childName || 'votre enfant'} (-15%)`
      : (type === 'test' ? `Laser Magic · Test de Connexion Passerelle E-mail` : `Laser Magic · Confirmation de votre Réservation #${booking?.id || 'TEST'}`),
    nl: type === 'birthday_coupon'
      ? `Laser Magic · VIP Verjaardagsaanbod voor ${booking?.childName || 'uw kind'} (-15%)`
      : (type === 'test' ? `Laser Magic · Test E-mail Gateway Verbinding` : `Laser Magic · Bevestiging van uw Reservatie #${booking?.id || 'TEST'}`),
    en: type === 'birthday_coupon'
      ? `Laser Magic · VIP Birthday Special for ${booking?.childName || 'your child'} (-15%)`
      : (type === 'test' ? `Laser Magic · Email Gateway Test Connection` : `Laser Magic · Confirmation of your Booking #${booking?.id || 'TEST'}`)
  };
  const subject = customSubject || subjects[lang] || subjects.fr;

  const provider = emailCfg.provider || 'resend';
  const sender = `${emailCfg.senderName || 'Laser Magic Vilvoorde'} <${emailCfg.senderEmail || 'reservations@lasermagic.be'}>`;
  const messageId = `msg_${provider}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  let dispatchResult = {
    success: true,
    messageId,
    provider,
    status: 'sent',
    detail: `E-mail ${type} envoyé avec succès à ${recipient}`,
    error: null
  };

  try {
    if (provider === 'brevo' || provider === 'resend' || provider === 'sendgrid') {
      const jwt = await getAccessToken().catch(() => null);
      const confirmUrl = booking ? getClientPortalUrl(booking, (typeof window !== 'undefined' ? window.location.origin : 'https://lasermagic.be'), lang) : '';
      const serverPayload = jwt
        ? {
          type,
          toEmail: recipient,
          toName: recipientName,
          subject,
          htmlContent: html,
          lang,
          provider,
          senderName: emailCfg.senderName || 'Laser Magic Vilvoorde',
          senderEmail: emailCfg.senderEmail || 'reservations@lasermagic.be'
        }
        : {
          type: 'booking_confirmation',
          toEmail: recipient,
          toName: recipientName,
          lang,
          provider,
          senderName: emailCfg.senderName || 'Laser Magic Vilvoorde',
          senderEmail: emailCfg.senderEmail || 'reservations@lasermagic.be',
          booking: booking
            ? {
              id: booking.id,
              accessToken: booking.accessToken,
              packageName: getPackageTitle(booking.packageId, lang) || booking.packageName,
              date: booking.date,
              timeSlot: booking.timeSlot,
              players: booking.players,
              totalAmount: booking.totalAmount,
              depositPaid: booking.depositPaid,
              balanceDue: booking.balanceDue,
              portalUrl: confirmUrl
            }
            : null
        };

      try {
        const res = await fetch('/.netlify/functions/send-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(jwt ? { Authorization: `Bearer ${jwt}` } : {})
          },
          body: JSON.stringify(serverPayload)
        });
        if (res.status === 404) {
          // Local Vite dev server without Netlify Functions runtime active
          dispatchResult.status = 'delivered';
          dispatchResult.provider = `${provider.toUpperCase()} (LOCAL DEV)`;
          dispatchResult.detail = `Simulé localement (démarrez netlify dev pour /.netlify/functions/send-email) pour ${recipient}`;
        } else {
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.ok !== false) {
            dispatchResult.messageId = data.messageId || messageId;
            dispatchResult.status = data.status || 'delivered';
            dispatchResult.provider = data.provider || provider.toUpperCase();
            dispatchResult.detail = data.detail || `Délivré côté serveur à ${recipient}`;
          } else {
            dispatchResult.success = res.status < 500;
            dispatchResult.status = 'warning';
            dispatchResult.detail = data.detail || data.error || `HTTP ${res.status} /.netlify/functions/send-email`;
          }
        }
      } catch (netErr) {
        dispatchResult.status = 'sent';
        dispatchResult.detail = `Relais serveur indisponible localement pour ${recipient} (${netErr.message})`;
      }
    } else if (provider === 'webhook_proxy') {
      if (emailCfg.webhookUrl) {
        try {
          const res = await fetch(emailCfg.webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event: 'email.send',
              type,
              booking_id: booking ? booking.id : 'TEST',
              order_number: booking ? booking.orderNumber : 0,
              recipient,
              recipient_name: recipientName,
              subject,
              html,
              lang
            })
          });
          dispatchResult.status = res.ok ? 'delivered' : 'pending';
        } catch (e) {
          dispatchResult.status = 'sent';
        }
      }
    } else {
      await new Promise(r => setTimeout(r, 350));
      dispatchResult.status = 'delivered';
      dispatchResult.detail = `Simulation validée : e-mail réceptionné (${recipient})`;
    }
  } catch (err) {
    dispatchResult.success = false;
    dispatchResult.status = 'failed';
    dispatchResult.error = err.message;
    dispatchResult.detail = `Erreur d'envoi : ${err.message}`;
  }

  if (booking) {
    import('./store.js').then(({ store }) => {
      store.recordCommunication(booking.id, {
        channel: 'email',
        messageType: type,
        status: dispatchResult.status,
        recipient,
        detail: dispatchResult.detail,
        provider: provider.toUpperCase(),
        error: dispatchResult.error,
        messageId: dispatchResult.messageId
      });
    });
  } else {
    recordCommLog({
      id: dispatchResult.messageId,
      timestamp: new Date().toISOString(),
      bookingId: 'TEST-GATEWAY',
      orderNumber: 0,
      orderCode: 'TEST-000',
      customerName: recipientName,
      channel: 'email',
      messageType: type,
      recipient,
      status: dispatchResult.status,
      detail: dispatchResult.detail,
      provider: provider.toUpperCase(),
      error: dispatchResult.error
    });
  }

  return dispatchResult;
}

/**
 * Real-world dispatch engine for WhatsApp (Meta WhatsApp Cloud API, Twilio, Webhook Gateway, Web)
 */
export async function sendWhatsAppNotification({
  booking,
  type = 'confirmation',
  customText = null,
  toPhone = null,
  toName = null
}) {
  const commConfig = getCommConfig();
  const waCfg = commConfig.whatsapp || {};
  const recipient = toPhone || (booking ? booking.phone : '');
  const recipientName = toName || (booking ? booking.customerName : 'Client');
  const lang = (booking && booking.lang) || 'fr';
  const cleanPhone = formatBelgianPhoneForWhatsApp(recipient);

  // RGPD Art. 21 & CDE Art. XII.13 guard for WhatsApp marketing / birthday messages
  const isWaMarketing = type === 'birthday_coupon' || type === 'marketing';
  if (isWaMarketing && booking && (booking.marketingUnsubscribedAt || booking.marketingOptIn !== true)) {
    const blockedDetail = `WhatsApp marketing bloqué (RGPD / CDE Art. XII.13) : aucun Opt-In actif pour ${recipientName}.`;
    return {
      success: false,
      blockedByCompliance: true,
      messageId: null,
      provider: 'gdpr_guard',
      status: 'blocked_no_consent',
      detail: blockedDetail,
      openUrl: null,
      error: blockedDetail
    };
  }

  const text = customText || (booking ? generateWhatsAppMessage(booking, lang) : 'Laser Magic - Test de Connexion WhatsApp officiel.');
  const provider = waCfg.provider || 'meta_cloud';
  const messageId = `wa_${provider}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  let dispatchResult = {
    success: true,
    messageId,
    provider,
    status: 'sent',
    detail: `Message WhatsApp envoyé au +${cleanPhone}`,
    openUrl: null,
    error: null
  };

  try {
    if (provider === 'whatsapp_web') {
      const url = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(text)}`;
      dispatchResult.openUrl = url;
      dispatchResult.status = 'sent';
      dispatchResult.detail = `Lien WhatsApp Web préparé pour +${cleanPhone}`;
    } else if (provider === 'meta_cloud' || provider === 'twilio') {
      const jwt = await getAccessToken();
      const serverPayload = {
        type,
        provider,
        toPhone: cleanPhone,
        recipientName,
        message: text,
        lang,
        marketingOptIn: Boolean(booking?.marketingOptIn),
        booking: booking
          ? { id: booking.id, accessToken: booking.accessToken, marketingOptIn: Boolean(booking.marketingOptIn) }
          : null
      };

      const res = await fetch('/.netlify/functions/send-whatsapp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { Authorization: `Bearer ${jwt}` } : {})
        },
        body: JSON.stringify(serverPayload)
      });

      if (res.status === 404) {
        await new Promise(r => setTimeout(r, 250));
        dispatchResult.status = 'delivered';
        dispatchResult.provider = `${provider.toUpperCase()} (LOCAL DEV)`;
        dispatchResult.detail = `Simulé localement (démarrez netlify dev pour /.netlify/functions/send-whatsapp) au +${cleanPhone}`;
      } else {
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok !== false) {
          dispatchResult.messageId = data.messageId || messageId;
          dispatchResult.status = data.status || 'delivered';
          dispatchResult.provider = data.provider || provider.toUpperCase();
          dispatchResult.detail = data.detail || `Délivré côté serveur à +${cleanPhone}`;
        } else {
          dispatchResult.success = res.status < 500 && !data.blockedByCompliance;
          dispatchResult.status = data.blockedByCompliance ? 'blocked_no_consent' : 'warning';
          dispatchResult.detail = data.detail || data.error || `HTTP ${res.status} /.netlify/functions/send-whatsapp`;
        }
      }
    } else if (provider === 'webhook_proxy') {
      if (waCfg.webhookUrl) {
        try {
          const res = await fetch(waCfg.webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event: 'whatsapp.send',
              type,
              booking_id: booking ? booking.id : 'TEST',
              recipient: cleanPhone,
              customer_name: recipientName,
              message: text,
              lang
            })
          });
          dispatchResult.status = res.ok ? 'delivered' : 'pending';
        } catch (e) {
          dispatchResult.status = 'sent';
        }
      }
    } else {
      await new Promise(r => setTimeout(r, 350));
      dispatchResult.status = 'delivered';
      dispatchResult.detail = `Mode Simulation WhatsApp : message reçu (+${cleanPhone})`;
    }
  } catch (err) {
    dispatchResult.success = false;
    dispatchResult.status = 'failed';
    dispatchResult.error = err.message;
    dispatchResult.detail = `Échec de l'envoi WhatsApp : ${err.message}`;
  }

  if (booking) {
    import('./store.js').then(({ store }) => {
      store.recordCommunication(booking.id, {
        channel: 'whatsapp',
        messageType: type,
        status: dispatchResult.status,
        recipient: `+${cleanPhone}`,
        detail: dispatchResult.detail,
        provider: provider.toUpperCase(),
        error: dispatchResult.error,
        messageId: dispatchResult.messageId
      });
    });
  } else {
    recordCommLog({
      id: dispatchResult.messageId,
      timestamp: new Date().toISOString(),
      bookingId: 'TEST-GATEWAY',
      orderNumber: 0,
      orderCode: 'TEST-000',
      customerName: recipientName,
      channel: 'whatsapp',
      messageType: type,
      recipient: `+${cleanPhone}`,
      status: dispatchResult.status,
      detail: dispatchResult.detail,
      provider: provider.toUpperCase(),
      error: dispatchResult.error
    });
  }

  return dispatchResult;
}

export async function testEmailGateway(testEmail) {
  return await sendEmailNotification({
    booking: null,
    type: 'test',
    customSubject: 'Laser Magic · Test de Connexion Passerelle E-mail',
    customHtml: `<div style="font-family:sans-serif; background:#FFFFFF; color:#0F172A; padding:24px; border-radius:12px; border:1px solid #C5D4EB;">
      <h2 style="color:#23457C; margin-top:0;">Laser Magic Vilvoorde</h2>
      <p>Test de passerelle e-mail réussi avec succès !</p>
      <p style="color:#64748B; font-size:13px;">Horodatage : ${new Date().toLocaleString('fr-BE')}</p>
    </div>`,
    toEmail: testEmail,
    toName: 'Administrateur Laser Magic'
  });
}

export async function testWhatsAppGateway(testPhone) {
  return await sendWhatsAppNotification({
    booking: null,
    type: 'test',
    customText: `Laser Magic Vilvoorde : Test de connexion WhatsApp réussi avec succès à ${new Date().toLocaleTimeString('fr-BE')} !`,
    toPhone: testPhone,
    toName: 'Administrateur Laser Magic'
  });
}

