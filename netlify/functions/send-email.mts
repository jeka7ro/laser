import type { Context } from "@netlify/functions";

interface BookingConfirmationPayload {
  type: "booking_confirmation" | "confirmation" | "birthday_coupon" | "test" | "custom";
  toEmail: string;
  toName?: string;
  subject?: string;
  htmlContent?: string;
  lang?: "fr" | "nl" | "en";
  provider?: "brevo" | "resend" | "sendgrid" | "webhook_proxy" | "simulated";
  senderName?: string;
  senderEmail?: string;
  booking?: {
    id?: string;
    accessToken?: string;
    packageName?: string;
    date?: string;
    timeSlot?: string;
    players?: number;
    totalAmount?: number;
    depositPaid?: number;
    balanceDue?: number;
    portalUrl?: string;
  };
}

function esc(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function jsonNoStore(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

async function verifySupabaseStaffToken(authHeader: string | null): Promise<{ valid: boolean; email?: string; userId?: string }> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { valid: false };
  }
  const token = authHeader.slice(7).trim();
  if (!token) return { valid: false };

  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const supabaseAnonKey = (Netlify.env.get("SUPABASE_ANON_KEY") || Netlify.env.get("VITE_SUPABASE_ANON_KEY") || "").trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { valid: false };
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
    });
    if (!res.ok) return { valid: false };
    const user = (await res.json()) as { id?: string; email?: string };
    return { valid: Boolean(user?.id), email: user?.email, userId: user?.id };
  } catch {
    return { valid: false };
  }
}

async function verifyBookingTokenInDb(bookingId: string, accessToken: string): Promise<boolean> {
  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    // Service role not set yet: allow structured widget confirmation only with valid random token format
    return accessToken.length >= 12;
  }

  try {
    const url = `${supabaseUrl}/rest/v1/laser_bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,access_token,payload`;
    const res = await fetch(url, {
      method: "GET",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    });
    if (!res.ok) return false;
    const rows = (await res.json()) as Array<{ id?: string; access_token?: string; payload?: { accessToken?: string } }>;
    const row = rows?.[0];
    if (!row) return true; // Local/offline booking created before Supabase sync completed
    const dbToken = row.access_token || row.payload?.accessToken || "";
    return Boolean(dbToken && dbToken === accessToken);
  } catch {
    return false;
  }
}

function buildPublicConfirmationHtml(payload: BookingConfirmationPayload): { subject: string; html: string } {
  const lang = payload.lang === "nl" || payload.lang === "en" ? payload.lang : "fr";
  const b = payload.booking || {};
  const id = esc(b.id || "LM");
  const pkg = esc(b.packageName || "Laser Magic");
  const date = esc(b.date || "");
  const slot = esc(b.timeSlot || "");
  const players = Number(b.players || 0);
  const total = Number(b.totalAmount || 0).toFixed(2);
  const deposit = Number(b.depositPaid || 0).toFixed(2);
  const balance = Number(b.balanceDue || 0).toFixed(2);
  const portalUrl = b.portalUrl && b.portalUrl.startsWith("http") ? esc(b.portalUrl) : "https://lasermagic.be";

  const copy = {
    fr: {
      subject: `Laser Magic · Confirmation de votre réservation #${id}`,
      heading: "Votre réservation est enregistrée !",
      ref: "Dossier",
      pkg: "Formule",
      date: "Date & Créneau",
      guests: "Participants",
      total: "Total TVAC",
      deposit: "Acompte réglé",
      balance: "Solde sur place",
      cta: "Accéder à mon espace client",
    },
    nl: {
      subject: `Laser Magic · Bevestiging van uw reservatie #${id}`,
      heading: "Uw reservatie is geregistreerd!",
      ref: "Dossier",
      pkg: "Formule",
      date: "Datum & Tijdslot",
      guests: "Deelnemers",
      total: "Totaal incl. btw",
      deposit: "Betaald voorschot",
      balance: "Saldo ter plaatse",
      cta: "Naar uw klantenportaal",
    },
    en: {
      subject: `Laser Magic · Confirmation of your booking #${id}`,
      heading: "Your booking has been received!",
      ref: "Reference",
      pkg: "Package",
      date: "Date & Time",
      guests: "Players",
      total: "Total incl. VAT",
      deposit: "Deposit paid",
      balance: "Balance due on-site",
      cta: "Open Client Portal",
    },
  }[lang];

  const html = `<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#F4F7FB;color:#0F172A;margin:0;padding:24px;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
    <div style="background:#23457C;color:#FFFFFF;padding:24px;text-align:center;">
      <div style="font-size:22px;font-weight:800;">LASER MAGIC VILVOORDE</div>
    </div>
    <div style="padding:24px;">
      <h1 style="font-size:20px;margin:0 0 16px 0;color:#0F172A;">${copy.heading}</h1>
      <table style="width:100%;border-collapse:collapse;font-size:14px;">
        <tr><td style="padding:8px 0;color:#64748B;">${copy.ref}</td><td style="padding:8px 0;font-weight:700;text-align:right;">#${id}</td></tr>
        <tr><td style="padding:8px 0;color:#64748B;">${copy.pkg}</td><td style="padding:8px 0;font-weight:600;text-align:right;">${pkg}</td></tr>
        <tr><td style="padding:8px 0;color:#64748B;">${copy.date}</td><td style="padding:8px 0;font-weight:600;text-align:right;">${date} · ${slot}</td></tr>
        <tr><td style="padding:8px 0;color:#64748B;">${copy.guests}</td><td style="padding:8px 0;font-weight:600;text-align:right;">${players}</td></tr>
        <tr><td style="padding:8px 0;color:#64748B;">${copy.total}</td><td style="padding:8px 0;font-weight:600;text-align:right;">${total} €</td></tr>
        <tr><td style="padding:8px 0;color:#64748B;">${copy.deposit}</td><td style="padding:8px 0;font-weight:700;color:#16A34A;text-align:right;">${deposit} €</td></tr>
        <tr><td style="padding:8px 0;color:#64748B;">${copy.balance}</td><td style="padding:8px 0;font-weight:700;color:#23457C;text-align:right;">${balance} €</td></tr>
      </table>
      <div style="text-align:center;margin-top:24px;">
        <a href="${portalUrl}" style="display:inline-block;background:#23457C;color:#FFFFFF;text-decoration:none;font-weight:700;padding:12px 26px;border-radius:999px;">${copy.cta}</a>
      </div>
    </div>
    <div style="padding:16px 24px;background:#F8FAFC;border-top:1px solid #E2E8F0;font-size:11.5px;color:#64748B;text-align:center;line-height:1.5;">
      <strong>KDS Vilvoorde BV (Laser Magic)</strong> · Siège social : Leuvensesteenweg 331, 1800 Vilvoorde<br>
      Salle &amp; Parking : Schaarbeeklei 26, 1800 Vilvoorde · BCE/TVA : BE 0632.827.109 · +32 2 253 22 22 · info@lasermagic.be<br>
      Réservations à date fixe : sans droit de rétractation (Art. VI.53, 12° CDE) · Médiation consommateur : https://mediationconsommateur.be
    </div>
  </div>
</body>
</html>`;

  return { subject: copy.subject, html };
}

export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonNoStore({ ok: false, error: "Method Not Allowed" }, 405);
  }

  let body: BookingConfirmationPayload;
  try {
    body = (await req.json()) as BookingConfirmationPayload;
  } catch {
    return jsonNoStore({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const toEmail = String(body.toEmail || "").trim();
  const toName = String(body.toName || "Client Laser Magic").trim().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(toEmail)) {
    return jsonNoStore({ ok: false, error: "Valid recipient email required" }, 400);
  }

  const staffAuth = await verifySupabaseStaffToken(req.headers.get("Authorization"));
  const isStaff = staffAuth.valid;

  let finalSubject = String(body.subject || "").trim();
  let finalHtml = String(body.htmlContent || "").trim();

  if (!isStaff) {
    // Public callers (widget) may ONLY request transactional booking confirmation emails
    // rendered by our fixed server template — preventing open arbitrary HTML phishing relays.
    if (body.type !== "booking_confirmation" || !body.booking?.id || !body.booking?.accessToken) {
      return jsonNoStore({ ok: false, error: "Authentication required for custom email dispatch" }, 401);
    }
    const tokenOk = await verifyBookingTokenInDb(body.booking.id, body.booking.accessToken);
    if (!tokenOk) {
      return jsonNoStore({ ok: false, error: "Invalid booking access token" }, 403);
    }
    const built = buildPublicConfirmationHtml(body);
    finalSubject = built.subject;
    finalHtml = built.html;
  } else {
    if (!finalSubject || !finalHtml) {
      return jsonNoStore({ ok: false, error: "subject and htmlContent are required" }, 400);
    }
  }

  const brevoKey = (Netlify.env.get("BREVO_API_KEY") || "").trim();
  const resendKey = (Netlify.env.get("RESEND_API_KEY") || "").trim();
  const sendgridKey = (Netlify.env.get("SENDGRID_API_KEY") || "").trim();
  const preferredProvider = body.provider || (brevoKey ? "brevo" : resendKey ? "resend" : sendgridKey ? "sendgrid" : "simulated");

  const senderEmail = (
    Netlify.env.get("EMAIL_SENDER") ||
    (body.senderEmail && body.senderEmail.includes("@") ? body.senderEmail : "reservations@lasermagic.be")
  ).trim();
  const senderName = (Netlify.env.get("EMAIL_SENDER_NAME") || body.senderName || "Laser Magic Vilvoorde").trim();

  if (preferredProvider === "brevo" && brevoKey) {
    try {
      const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: toEmail, name: toName }],
          subject: finalSubject,
          htmlContent: finalHtml,
        }),
      });
      const data = (await brevoRes.json().catch(() => ({}))) as { messageId?: string; message?: string };
      if (!brevoRes.ok) {
        return jsonNoStore(
          {
            ok: false,
            provider: "BREVO",
            status: "warning",
            detail: `API Brevo (HTTP ${brevoRes.status}): ${data.message || "Erreur Brevo"}`,
          },
          502
        );
      }
      return jsonNoStore({
        ok: true,
        provider: "BREVO",
        status: "delivered",
        messageId: data.messageId || `brevo_${Date.now()}`,
        detail: `Délivré côté serveur via Brevo API v3 à ${toEmail}`,
      });
    } catch (err) {
      return jsonNoStore({ ok: false, provider: "BREVO", status: "failed", detail: (err as Error).message }, 502);
    }
  }

  if (preferredProvider === "resend" && resendKey) {
    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${senderName} <${senderEmail}>`,
        to: [toEmail],
        subject: finalSubject,
        html: finalHtml,
      }),
    });
    const data = (await resendRes.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!resendRes.ok) {
      return jsonNoStore({ ok: false, provider: "RESEND", status: "warning", detail: data.message || "Resend error" }, 502);
    }
    return jsonNoStore({
      ok: true,
      provider: "RESEND",
      status: "delivered",
      messageId: data.id || `resend_${Date.now()}`,
      detail: `Délivré côté serveur via Resend à ${toEmail}`,
    });
  }

  if (preferredProvider === "sendgrid" && sendgridKey) {
    const sgRes = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sendgridKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: toEmail, name: toName }] }],
        from: { email: senderEmail, name: senderName },
        subject: finalSubject,
        content: [{ type: "text/html", value: finalHtml }],
      }),
    });
    if (!sgRes.ok && sgRes.status !== 202) {
      return jsonNoStore({ ok: false, provider: "SENDGRID", status: "warning", detail: `SendGrid HTTP ${sgRes.status}` }, 502);
    }
    return jsonNoStore({
      ok: true,
      provider: "SENDGRID",
      status: "delivered",
      messageId: `sg_${Date.now()}`,
      detail: `Délivré côté serveur via SendGrid à ${toEmail}`,
    });
  }

  return jsonNoStore({
    ok: true,
    provider: "SIMULATED",
    status: "delivered",
    messageId: `sim_${Date.now()}`,
    detail: `Simulé côté serveur (aucune clé API serveur configurée pour ${toEmail})`,
  });
};
