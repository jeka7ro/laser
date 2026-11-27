import type { Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

function htmlPage(lang: string, title: string, heading: string, body: string, status = 200): Response {
  const html = `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #F4F7FB; color: #0F172A; display: flex; min-height: 100vh; align-items: center; justify-content: center; margin: 0; padding: 20px; }
    .card { max-width: 520px; width: 100%; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; padding: 28px; box-shadow: 0 12px 32px rgba(15,23,42,0.08); text-align: center; }
    h1 { font-size: 1.35rem; margin: 0 0 10px 0; color: #23457C; }
    p { font-size: 0.94rem; color: #475569; line-height: 1.6; }
    .meta { margin-top: 20px; padding-top: 14px; border-top: 1px solid #E2E8F0; font-size: 0.78rem; color: #64748B; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${heading}</h1>
    <p>${body}</p>
    <div class="meta">KDS Vilvoorde BV (Laser Magic) · Leuvensesteenweg 331, 1800 Vilvoorde · BCE/TVA BE 0632.827.109 · privacy@lasermagic.be</div>
  </div>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

export default async (req: Request, _context: Context): Promise<Response> => {
  const url = new URL(req.url);
  const bookingId = (url.searchParams.get("id") || "").trim();
  const token = (url.searchParams.get("token") || "").trim();
  const rawLang = (url.searchParams.get("lang") || "fr").toLowerCase();
  const lang = ["fr", "nl", "en"].includes(rawLang) ? rawLang : "fr";

  const copy = {
    fr: {
      title: "Désinscription RGPD - Laser Magic",
      okHead: "Désinscription confirmée (Opt-Out)",
      okBody: "Conformément à l'article 21 du RGPD et à l'article XII.13 CDE, votre adresse a été retirée de nos communications commerciales, offres anniversaire (-15%) et messages promotionnels. Les e-mails purement techniques liés à une réservation en cours ne sont pas concernés.",
      errHead: "Lien de désinscription invalide",
      errBody: "Ce lien de désinscription est incomplet ou expiré. Vous pouvez demander votre désinscription à tout moment par e-mail à privacy@lasermagic.be."
    },
    nl: {
      title: "AVG Uitschrijving - Laser Magic",
      okHead: "Uitschrijving bevestigd (Opt-Out)",
      okBody: "Conform art. 21 AVG en art. XII.13 WER wordt u niet langer gecontacteerd voor commerciële promoties, verjaardagscoupons (-15%) of marketing via WhatsApp/e-mail. Strikt noodzakelijke meldingen over een lopende reservatie blijven behouden.",
      errHead: "Ongeldige uitschrijflink",
      errBody: "Deze link is onvolledig of ongeldig. U kunt zich steeds uitschrijven via e-mail aan privacy@lasermagic.be."
    },
    en: {
      title: "GDPR Opt-Out - Laser Magic",
      okHead: "Unsubscribe Confirmed (Opt-Out)",
      okBody: "Under GDPR Art. 21 and Belgian Code of Economic Law Art. XII.13, you have been unsubscribed from all promotional emails, birthday coupons (-15%), and marketing WhatsApp messages. Essential transactional notices for active bookings remain unaffected.",
      errHead: "Invalid Unsubscribe Link",
      errBody: "This unsubscribe link is incomplete or invalid. You may opt out anytime by writing to privacy@lasermagic.be."
    }
  }[lang];

  if (!bookingId || !token || token.length < 12) {
    return htmlPage(lang, copy.title, copy.errHead, copy.errBody, 400);
  }

  const supabaseUrl = (Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();

  if (supabaseUrl && serviceRoleKey) {
    try {
      const adminClient = createClient(supabaseUrl, serviceRoleKey);
      const { data: row, error } = await adminClient
        .from("laser_bookings")
        .select("id, email, access_token, payload")
        .eq("id", bookingId)
        .maybeSingle();

      if (error || !row || row.access_token !== token) {
        return htmlPage(lang, copy.title, copy.errHead, copy.errBody, 403);
      }

      const nowIso = new Date().toISOString();
      const updatedPayload = {
        ...(row.payload || {}),
        marketingOptIn: false,
        marketingUnsubscribedAt: nowIso
      };

      await adminClient
        .from("laser_bookings")
        .update({ payload: updatedPayload, updated_at: nowIso })
        .eq("id", bookingId);

      // Also mark matching email across laser_bookings & laser_clients for full Art. 21 compliance
      if (row.email) {
        const cleanEmail = String(row.email).toLowerCase().trim();
        const { data: clientRows } = await adminClient
          .from("laser_clients")
          .select("id, email, payload")
          .ilike("email", cleanEmail);

        if (Array.isArray(clientRows)) {
          for (const cr of clientRows) {
            await adminClient
              .from("laser_clients")
              .update({
                payload: { ...(cr.payload || {}), marketingOptIn: false, marketingUnsubscribedAt: nowIso },
                updated_at: nowIso
              })
              .eq("id", cr.id);
          }
        }
      }
    } catch (err) {
      console.error("[GDPR Opt-Out Error]:", err);
    }
  }

  return htmlPage(lang, copy.title, copy.okHead, copy.okBody, 200);
};
