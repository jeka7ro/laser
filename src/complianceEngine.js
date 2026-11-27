// Legal Audit Trail, Digital Safety e-Waiver, GDPR Art. 15 Export, Retention Sweep & APD/GBA ePrivacy Cookie Banner
import { escapeHtml } from './i18n.js';

export const CGV_DOCUMENT_VERSION = 'CGV-BE-2026.1';
const EPRIVACY_STORAGE_KEY = 'laser_magic_eprivacy_consent';

/**
 * Generates an immutable SHA-256 or deterministic digest hex string for consent evidence
 */
export async function computeConsentDigest(payloadStr = '') {
  const input = String(payloadStr || '');
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = new TextEncoder().encode(input);
      const hash = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {}
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildConsentAuditEntry(action, meta = {}) {
  return {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestampUtc: meta.timestampUtc || new Date().toISOString(),
    action: String(action || 'consent_event'),
    actor: String(meta.actor || 'client_or_staff'),
    documentVersion: String(meta.documentVersion || CGV_DOCUMENT_VERSION),
    digest: String(meta.digest || ''),
    detail: String(meta.detail || '')
  };
}

export function buildSafetyWaiverData({ signerName, signerRole = 'Parent / Organisateur', rulesAccepted = true, signatureDataUrl = '', minorsCount = 0 } = {}) {
  const cleanName = String(signerName || '').trim().slice(0, 120);
  if (!cleanName || !rulesAccepted) {
    return { valid: false, error: 'Nom du signataire et acceptation du règlement requis.' };
  }
  return {
    valid: true,
    waiver: {
      signedBy: cleanName,
      signerRole: String(signerRole || 'Parent / Organisateur').trim().slice(0, 80),
      rulesAccepted: true,
      minorsCount: Math.max(0, Number(minorsCount || 0)),
      signatureDataUrl: String(signatureDataUrl || '').slice(0, 120000),
      documentVersion: 'CHARTE-SECURITE-BE-2026.1',
      signedAt: new Date().toISOString()
    }
  };
}

/**
 * GDPR Art. 15 Portable Data Subject Export (JSON summary with fiscal ledger preserved)
 */
export function buildGdprSubjectExportPayload(booking) {
  if (!booking) return null;
  return {
    exportedAt: new Date().toISOString(),
    gdprBasis: 'Regulation (EU) 2016/679 Art. 15 (Right of Access & Portability)',
    controller: {
      legalName: 'KDS Vilvoorde BV (Laser Magic)',
      vat: 'BE0632827109',
      address: 'Leuvensesteenweg 331, 1800 Vilvoorde, Belgium'
    },
    subject: {
      bookingId: booking.id,
      customerName: booking.customerName || '',
      email: booking.email || '',
      phone: booking.phone || '',
      companyName: booking.companyName || '',
      vatNumber: booking.vatNumber || '',
      childFirstName: booking.childName || '',
      childAge: booking.childAge || null,
      dietaryNotes: booking.specialNotes || '',
      teams: booking.teams || null
    },
    consents: {
      legalConsent: booking.legalConsent || null,
      marketingOptIn: Boolean(booking.marketingOptIn),
      parentalAuthConfirmed: Boolean(booking.parentalAuthConfirmed),
      safetyWaiver: booking.safetyWaiver ? { signedBy: booking.safetyWaiver.signedBy, signedAt: booking.safetyWaiver.signedAt, version: booking.safetyWaiver.documentVersion } : null,
      auditTrail: Array.isArray(booking.legalAuditLog) ? booking.legalAuditLog : []
    },
    accountingRetention: {
      note: 'Belgian CTVA Art. 60 mandates 7-10 year fiscal ledger retention.',
      invoiceNumber: booking.invoiceNumber || null,
      creditNoteNumber: booking.creditNoteNumber || null,
      totalTvacEur: Number(booking.totalAmount || 0),
      depositPaidEur: Number(booking.depositPaid || 0)
    }
  };
}

export function downloadGdprSubjectExportJson(booking) {
  const payload = buildGdprSubjectExportPayload(booking);
  if (!payload || typeof document === 'undefined') return null;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `RGPD_Art15_${String(booking.id || 'dossier').replace(/[^A-Za-z0-9_-]/g, '')}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 100);
  return payload;
}

/**
 * Automatic GDPR Retention Policy Sweep:
 * Purges minor names & Art. 9 allergy/dietary PII >= retentionDays after completed event,
 * while strictly keeping Belgian fiscal invoices & deposit totals intact.
 */
export function runGdprRetentionSweep(bookings = [], anonymizeFn, { retentionDays = 30, referenceDateStr = new Date().toISOString().slice(0, 10) } = {}) {
  const refTime = new Date(`${referenceDateStr}T12:00:00Z`).getTime();
  const maxAgeMs = Math.max(1, Number(retentionDays || 30)) * 86400000;
  const purgedIds = [];

  (Array.isArray(bookings) ? bookings : []).forEach(b => {
    if (!b || !b.date || b.gdprSensitivePurgedAt || b.gdprAnonymized) return;
    if (b.status === 'option' || b.status === 'pending') return;
    const evTime = new Date(`${b.date}T12:00:00Z`).getTime();
    if (!isNaN(evTime) && (refTime - evTime) >= maxAgeMs) {
      if (typeof anonymizeFn === 'function') {
        anonymizeFn(b.id, { reason: `retention_policy_j+${retentionDays}` });
      }
      purgedIds.push(b.id);
    }
  });

  return { purgedCount: purgedIds.length, purgedIds, retentionDays };
}

export function getCookieConsentState() {
  try {
    const raw = localStorage.getItem(EPRIVACY_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return null;
}

export function saveCookieConsentState({ analytics = false, marketing = false } = {}) {
  const next = {
    necessary: true,
    analytics: Boolean(analytics),
    marketing: Boolean(marketing),
    decidedAt: new Date().toISOString(),
    authorityStandard: 'APD/GBA Belgium ePrivacy'
  };
  try { localStorage.setItem(EPRIVACY_STORAGE_KEY, JSON.stringify(next)); } catch {}
  return next;
}

/**
 * Renders symmetrical Accept / Reject ePrivacy cookie notice per Belgian APD/GBA guidance (no dark patterns)
 */
export function initCookieConsentBanner(lang = 'fr') {
  if (typeof document === 'undefined') return null;
  if (getCookieConsentState()) return getCookieConsentState();
  if (document.getElementById('lm-eprivacy-banner')) return null;

  const l = ['fr', 'nl', 'en'].includes(lang) ? lang : 'fr';
  const copy = {
    fr: {
      title: 'Préférences ePrivacy & Cookies (Belgique APD/GBA)',
      desc: 'Les cookies techniques essentiels assurent votre réservation. Les cookies de mesure analytique ne sont activés qu’avec votre accord.',
      reject: 'Tout refuser',
      accept: 'Tout accepter'
    },
    nl: {
      title: 'ePrivacy & Cookievoorkeuren (GBA België)',
      desc: 'Essentiële cookies zorgen voor de werking van uw reservatie. Analytische cookies worden pas geactiveerd na uw toestemming.',
      reject: 'Alles weigeren',
      accept: 'Alles aanvaarden'
    },
    en: {
      title: 'ePrivacy & Cookie Preferences (Belgium APD/GBA)',
      desc: 'Essential cookies are required for your booking session. Analytics cookies only run with your explicit consent.',
      reject: 'Reject non-essential',
      accept: 'Accept all'
    }
  }[l];

  const bar = document.createElement('aside');
  bar.id = 'lm-eprivacy-banner';
  bar.setAttribute('aria-label', copy.title);
  bar.style.cssText = 'position:fixed; bottom:16px; left:16px; right:16px; max-width:620px; margin:0 auto; z-index:9990; background:var(--ui-surface, #1C1C1E); color:var(--ui-label, #F5F5F7); border:1px solid var(--ui-separator, rgba(255,255,255,0.16)); border-radius:16px; padding:14px 16px; box-shadow:0 12px 32px rgba(0,0,0,0.35); display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; font-family:var(--font-system, system-ui, sans-serif);';
  bar.innerHTML = `
    <div style="flex:1; min-width:240px;">
      <div style="font-size:12.5px; font-weight:700;">${escapeHtml(copy.title)}</div>
      <div style="font-size:11.5px; opacity:0.85; margin-top:3px; line-height:1.4;">${escapeHtml(copy.desc)}</div>
    </div>
    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
      <button type="button" id="lm-cookie-reject" style="min-height:42px; height:42px; padding:0 16px; border-radius:999px; border:1px solid var(--ui-separator-strong, rgba(255,255,255,0.22)); background:transparent; color:inherit; font-size:12.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;">${escapeHtml(copy.reject)}</button>
      <button type="button" id="lm-cookie-accept" style="min-height:42px; height:42px; padding:0 16px; border-radius:999px; border:1px solid var(--ui-separator-strong, rgba(255,255,255,0.22)); background:var(--tenant-accent, #23457C); color:var(--tenant-accent-fg, #FFFFFF); font-size:12.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;">${escapeHtml(copy.accept)}</button>
    </div>
  `;
  document.body.appendChild(bar);

  document.getElementById('lm-cookie-reject')?.addEventListener('click', () => {
    saveCookieConsentState({ analytics: false, marketing: false });
    bar.remove();
  });
  document.getElementById('lm-cookie-accept')?.addEventListener('click', () => {
    saveCookieConsentState({ analytics: true, marketing: true });
    bar.remove();
  });
  return bar;
}
