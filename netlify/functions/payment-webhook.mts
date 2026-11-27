import type { Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyStripeSignature(rawBody: string, sigHeader: string, secret: string): Promise<boolean> {
  if (!sigHeader || !secret) return false;
  const parts = sigHeader.split(",").map((s) => s.trim());
  let timestamp = "";
  const v1Sigs: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split("=");
    if (k === "t" && v) timestamp = v;
    else if (k === "v1" && v) v1Sigs.push(v.toLowerCase());
  }

  const tsNum = Number(timestamp);
  if (!timestamp || !Number.isFinite(tsNum) || v1Sigs.length === 0) return false;
  // Replay protection: allow at most 5 minutes clock skew
  if (Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${rawBody}`));
  const expectedHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return v1Sigs.some((sig) => timingSafeHexEqual(expectedHex, sig));
}

async function markBookingPaymentSettled(
  adminClient: any,
  {
    bookingId,
    paidAmountEur,
    provider,
    externalRef
  }: { bookingId: string; paidAmountEur: number; provider: "stripe" | "mollie"; externalRef: string }
) {
  if (!bookingId) return { updated: false, reason: "missing_booking_id" };

  const { data: row, error } = await adminClient
    .from("laser_bookings")
    .select("*")
    .eq("id", bookingId)
    .maybeSingle();

  if (error || !row) {
    return { updated: false, reason: "booking_not_found" };
  }

  const p = row.payload || {};
  // Idempotent guard: do not double-credit if the exact external payment reference already settled this booking
  const settledRefs: string[] = Array.isArray(p.pspSettledRefs) ? p.pspSettledRefs : [];
  if (externalRef && settledRefs.includes(externalRef)) {
    return { updated: true, duplicate: true, bookingId };
  }

  const prevDeposit = Number(row.deposit_paid ?? p.depositPaid ?? 0);
  const totalAmount = Number(row.total_amount ?? p.totalAmount ?? 0);
  const nextDeposit = Math.round((prevDeposit + paidAmountEur + Number.EPSILON) * 100) / 100;
  const nextBalance = Math.max(0, Math.round((totalAmount - nextDeposit + Number.EPSILON) * 100) / 100);
  const nextPaymentStatus = totalAmount > 0 && nextDeposit >= totalAmount ? "fully_paid" : "deposit_paid";
  const nowIso = new Date().toISOString();

  const updatedPayload = {
    ...p,
    depositPaid: nextDeposit,
    balanceDue: nextBalance,
    paymentStatus: nextPaymentStatus,
    pspMode: provider,
    pspSettledRefs: externalRef ? [...settledRefs, externalRef] : settledRefs,
    pspVerifiedAt: nowIso
  };

  await adminClient
    .from("laser_bookings")
    .update({
      status: row.status === "option" || row.status === "pending" ? "confirmed" : row.status,
      deposit_paid: nextDeposit,
      balance_due: nextBalance,
      payment_status: nextPaymentStatus,
      payload: updatedPayload,
      updated_at: nowIso
    })
    .eq("id", bookingId);

  try {
    await adminClient.from("laser_compliance_audit_logs").insert({
      event_type: "psp_payment_confirmed",
      actor_email: `webhook:${provider}`,
      booking_id: bookingId,
      details: {
        provider,
        externalRef,
        paidAmountEur,
        nextDeposit,
        nextBalance,
        nextPaymentStatus
      }
    });
  } catch {
    // Non-blocking audit log best-effort
  }

  return { updated: true, bookingId, nextDeposit, nextBalance, nextPaymentStatus };
}

export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method Not Allowed" }, 405);
  }

  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResp({ ok: false, error: "Supabase Service Role not configured" }, 503);
  }
  const adminClient = createClient(supabaseUrl, serviceRoleKey);

  const rawBody = await req.text();
  const stripeSig = req.headers.get("stripe-signature") || "";

  // 1. Stripe Webhook Verification (HMAC-SHA256)
  if (stripeSig) {
    const webhookSecret = (Netlify.env.get("STRIPE_WEBHOOK_SECRET") || "").trim();
    if (!webhookSecret) {
      return jsonResp({ ok: false, error: "STRIPE_WEBHOOK_SECRET not configured" }, 503);
    }
    const validSig = await verifyStripeSignature(rawBody, stripeSig, webhookSecret);
    if (!validSig) {
      return jsonResp({ ok: false, error: "Invalid Stripe webhook signature" }, 401);
    }

    let event: any;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return jsonResp({ ok: false, error: "Invalid Stripe event JSON" }, 400);
    }

    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data?.object || {};
      if (session.payment_status === "paid") {
        const bookingId = String(session.metadata?.bookingId || session.client_reference_id || "").trim();
        const paidAmountEur = Math.round(((Number(session.amount_total || 0) / 100) + Number.EPSILON) * 100) / 100;
        const result = await markBookingPaymentSettled(adminClient, {
          bookingId,
          paidAmountEur,
          provider: "stripe",
          externalRef: String(session.id || event.id || "")
        });
        return jsonResp({ ok: true, received: true, provider: "stripe", ...result });
      }
    }

    return jsonResp({ ok: true, received: true, ignoredEvent: event.type });
  }

  // 2. Mollie Webhook Verification (never trust POST body — fetch authoritative status from Mollie API)
  const mollieSecret = (Netlify.env.get("MOLLIE_API_KEY") || "").trim();
  if (mollieSecret) {
    let paymentId = "";
    const ct = req.headers.get("content-type") || "";
    if (ct.includes("application/x-www-form-urlencoded")) {
      paymentId = String(new URLSearchParams(rawBody).get("id") || "").trim();
    } else {
      try {
        paymentId = String(JSON.parse(rawBody)?.id || "").trim();
      } catch {
        paymentId = "";
      }
    }

    if (!paymentId || !/^tr_[A-Za-z0-9]+$/.test(paymentId)) {
      return jsonResp({ ok: false, error: "Invalid Mollie payment ID" }, 400);
    }

    const mollieRes = await fetch(`https://api.mollie.com/v2/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${mollieSecret}` }
    });
    if (!mollieRes.ok) {
      return jsonResp({ ok: false, error: "Failed to verify payment with Mollie API" }, 502);
    }
    const payment = (await mollieRes.json()) as any;
    if (payment.status === "paid") {
      const bookingId = String(payment.metadata?.bookingId || "").trim();
      const paidAmountEur = Math.round((Number(payment.amount?.value || 0) + Number.EPSILON) * 100) / 100;
      const result = await markBookingPaymentSettled(adminClient, {
        bookingId,
        paidAmountEur,
        provider: "mollie",
        externalRef: paymentId
      });
      return jsonResp({ ok: true, received: true, provider: "mollie", ...result });
    }
    return jsonResp({ ok: true, received: true, provider: "mollie", status: payment.status });
  }

  return jsonResp({ ok: false, error: "No PSP webhook signature or provider key configured" }, 400);
};
