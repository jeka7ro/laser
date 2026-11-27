import type { Context } from "@netlify/functions";

interface WhatsAppPayload {
  type?: string;
  provider?: "meta_cloud" | "twilio" | "webhook_proxy" | "whatsapp_web";
  toPhone: string;
  recipientName?: string;
  message: string;
  lang?: "fr" | "nl" | "en";
  marketingOptIn?: boolean;
  booking?: {
    id?: string;
    accessToken?: string;
    marketingOptIn?: boolean;
  } | null;
}

function jsonNoStore(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

async function verifySupabaseStaffToken(authHeader: string | null): Promise<{ valid: boolean; email?: string }> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return { valid: false };
  const token = authHeader.slice(7).trim();
  if (!token) return { valid: false };

  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const supabaseAnonKey = (Netlify.env.get("SUPABASE_ANON_KEY") || Netlify.env.get("VITE_SUPABASE_ANON_KEY") || "").trim();
  if (!supabaseUrl || !supabaseAnonKey) return { valid: false };

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, apikey: supabaseAnonKey }
    });
    if (!res.ok) return { valid: false };
    const user = (await res.json()) as { id?: string; email?: string };
    return { valid: Boolean(user?.id), email: user?.email };
  } catch {
    return { valid: false };
  }
}

async function verifyBookingTokenInDb(bookingId: string, accessToken: string): Promise<boolean> {
  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return accessToken.length >= 12;
  }

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/laser_bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,access_token,payload`,
      {
        method: "GET",
        headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` }
      }
    );
    if (!res.ok) return false;
    const rows = (await res.json()) as Array<{ access_token?: string; payload?: { accessToken?: string } }>;
    const row = rows?.[0];
    if (!row) return true;
    const dbTok = row.access_token || row.payload?.accessToken || "";
    return Boolean(dbTok && dbTok === accessToken);
  } catch {
    return false;
  }
}

export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonNoStore({ ok: false, error: "Method Not Allowed" }, 405);
  }

  let body: WhatsAppPayload;
  try {
    body = (await req.json()) as WhatsAppPayload;
  } catch {
    return jsonNoStore({ ok: false, error: "Invalid JSON" }, 400);
  }

  const toPhone = String(body.toPhone || "").replace(/[^0-9]/g, "");
  const message = String(body.message || "").trim();
  if (!toPhone || toPhone.length < 8 || !message) {
    return jsonNoStore({ ok: false, error: "Valid recipient phone and message required" }, 400);
  }

  // Dual auth guard matching send-email.mts
  const staff = await verifySupabaseStaffToken(req.headers.get("authorization"));
  let authorized = staff.valid;
  if (!authorized && body.booking?.id && body.booking?.accessToken) {
    authorized = await verifyBookingTokenInDb(String(body.booking.id), String(body.booking.accessToken));
  }
  const demoAllowed = (Netlify.env.get("VITE_DEMO_MODE") || "") === "true";
  if (!authorized && !demoAllowed) {
    return jsonNoStore({ ok: false, error: "Unauthorized WhatsApp dispatch" }, 401);
  }

  // Belgian Code of Economic Law Art. XII.13 + GDPR Art. 6(1)(a) promotional opt-in enforcement
  const msgType = String(body.type || "booking_recap");
  const isPromo = ["birthday_coupon", "marketing", "seasonal", "promo"].includes(msgType);
  const optedIn = Boolean(body.marketingOptIn ?? body.booking?.marketingOptIn);
  if (isPromo && !optedIn) {
    return jsonNoStore({
      ok: false,
      blockedByCompliance: true,
      status: "blocked_no_consent",
      error: "Marketing WhatsApp message blocked without explicit GDPR opt-in."
    }, 403);
  }

  const provider = body.provider || "meta_cloud";
  const metaToken = (Netlify.env.get("WHATSAPP_META_ACCESS_TOKEN") || "").trim();
  const metaPhoneId = (Netlify.env.get("WHATSAPP_META_PHONE_NUMBER_ID") || "").trim();
  const twilioSid = (Netlify.env.get("TWILIO_ACCOUNT_SID") || "").trim();
  const twilioAuth = (Netlify.env.get("TWILIO_AUTH_TOKEN") || "").trim();
  const twilioFrom = (Netlify.env.get("TWILIO_FROM_NUMBER") || "whatsapp:+3222532222").trim();

  if (provider === "meta_cloud" && metaToken && metaPhoneId) {
    try {
      const res = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(metaPhoneId)}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${metaToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: toPhone,
          type: "text",
          text: { preview_url: true, body: message }
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return jsonNoStore({ ok: false, provider: "meta_cloud", error: data?.error?.message || `HTTP ${res.status}` }, 502);
      }
      return jsonNoStore({
        ok: true,
        provider: "META_CLOUD",
        status: "delivered",
        messageId: data?.messages?.[0]?.id || `wa_meta_${Date.now()}`,
        detail: `Délivré côté serveur via Meta Cloud API à +${toPhone}`
      });
    } catch (err: any) {
      return jsonNoStore({ ok: false, provider: "meta_cloud", error: err?.message || "Meta network error" }, 502);
    }
  }

  if (provider === "twilio" && twilioSid && twilioAuth) {
    try {
      const form = new URLSearchParams();
      form.append("To", `whatsapp:+${toPhone}`);
      form.append("From", twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`);
      form.append("Body", message);
      const authBasic = btoa(`${twilioSid}:${twilioAuth}`);
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${authBasic}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: form.toString()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return jsonNoStore({ ok: false, provider: "twilio", error: data?.message || `HTTP ${res.status}` }, 502);
      }
      return jsonNoStore({
        ok: true,
        provider: "TWILIO_WA",
        status: "delivered",
        messageId: data?.sid || `wa_tw_${Date.now()}`,
        detail: `Délivré côté serveur via Twilio WhatsApp à +${toPhone}`
      });
    } catch (err: any) {
      return jsonNoStore({ ok: false, provider: "twilio", error: err?.message || "Twilio network error" }, 502);
    }
  }

  return jsonNoStore({
    ok: true,
    live: false,
    provider: `${provider.toUpperCase()} (PRE-PROD)`,
    status: "simulated_no_provider_key",
    messageId: `wa_preprod_${Date.now()}`,
    detail: `Mode pré-production : configurez WHATSAPP_META_ACCESS_TOKEN / TWILIO_AUTH_TOKEN dans Netlify Env pour envoyer en direct à +${toPhone}.`
  });
};
