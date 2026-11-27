import type { Context } from "@netlify/functions";

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method Not Allowed" }, 405);
  }

  const reqUrl = new URL(req.url);
  const webhookUrl = `${reqUrl.origin}/.netlify/functions/payment-webhook`;

  let body: {
    bookingId?: string;
    paymentMethod?: string;
    amountEur?: number;
    customerEmail?: string;
    description?: string;
    successUrl?: string;
    cancelUrl?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResp({ ok: false, error: "Invalid JSON" }, 400);
  }

  const amountEur = Math.round((Number(body.amountEur || 0) + Number.EPSILON) * 100) / 100;
  if (amountEur <= 0 || amountEur > 50000) {
    return jsonResp({ ok: false, error: "Invalid payment amount" }, 400);
  }

  const stripeSecret = (Netlify.env.get("STRIPE_SECRET_KEY") || "").trim();
  const mollieSecret = (Netlify.env.get("MOLLIE_API_KEY") || "").trim();

  // Real Stripe Checkout Session (Bancontact + Card PSD2/SCA)
  if (stripeSecret) {
    try {
      const form = new URLSearchParams();
      form.append("mode", "payment");
      form.append("payment_method_types[0]", "bancontact");
      form.append("payment_method_types[1]", "card");
      form.append("line_items[0][price_data][currency]", "eur");
      form.append("line_items[0][price_data][unit_amount]", String(Math.round(amountEur * 100)));
      form.append("line_items[0][price_data][product_data][name]", body.description || `Réservation Laser Magic ${body.bookingId || ""}`);
      form.append("line_items[0][quantity]", "1");
      if (body.bookingId) {
        form.append("client_reference_id", body.bookingId);
        form.append("metadata[bookingId]", body.bookingId);
      }
      if (body.customerEmail) form.append("customer_email", body.customerEmail);
      form.append("success_url", body.successUrl || "https://lasermagic.be/confirm.html?paid=1");
      form.append("cancel_url", body.cancelUrl || "https://lasermagic.be/widget.html?cancelled=1");

      const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${stripeSecret}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: form.toString()
      });
      const data = await res.json();
      if (!res.ok) {
        return jsonResp({ ok: false, provider: "stripe", error: data?.error?.message || "Stripe error" }, 502);
      }
      return jsonResp({ ok: true, live: true, provider: "stripe", checkoutUrl: data.url, sessionId: data.id });
    } catch (err: any) {
      return jsonResp({ ok: false, provider: "stripe", error: err?.message || "Network error" }, 502);
    }
  }

  // Real Mollie Payment (Bancontact + Payconiq + Card)
  if (mollieSecret) {
    try {
      const res = await fetch("https://api.mollie.com/v2/payments", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${mollieSecret}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          amount: { currency: "EUR", value: amountEur.toFixed(2) },
          description: body.description || `Laser Magic ${body.bookingId || ""}`,
          redirectUrl: body.successUrl || "https://lasermagic.be/confirm.html?paid=1",
          webhookUrl,
          method: body.paymentMethod === "payconiq" ? ["payconiq", "bancontact"] : ["bancontact", "creditcard"],
          metadata: { bookingId: body.bookingId || "" }
        })
      });
      const data = await res.json();
      if (!res.ok) {
        return jsonResp({ ok: false, provider: "mollie", error: data?.detail || "Mollie error" }, 502);
      }
      return jsonResp({ ok: true, live: true, provider: "mollie", checkoutUrl: data?._links?.checkout?.href, sessionId: data.id });
    } catch (err: any) {
      return jsonResp({ ok: false, provider: "mollie", error: err?.message || "Network error" }, 502);
    }
  }

  // No live PSP key configured yet: return explicit pre-production status (never claim real bank settlement!)
  return jsonResp({
    ok: true,
    live: false,
    provider: "pending_psp_configuration",
    amountEur,
    message: "Mode pré-production : configurez STRIPE_SECRET_KEY ou MOLLIE_API_KEY dans Netlify Env pour activer l'encaissement Bancontact / Payconiq / Carte en direct."
  });
};
