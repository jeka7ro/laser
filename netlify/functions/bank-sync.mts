import type { Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

// Section 5.7: Strictly Read-Only BNP Paribas Fortis / Ponto PSD2 account statement fetch (NO payment initiation)
export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method Not Allowed" }, 405);
  }

  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const anonKey = (Netlify.env.get("SUPABASE_ANON_KEY") || Netlify.env.get("VITE_SUPABASE_ANON_KEY") || "").trim();

  if (supabaseUrl && anonKey) {
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!jwt) return jsonResp({ ok: false, error: "Missing Admin Bearer JWT" }, 401);

    const supabase = createClient(supabaseUrl, anonKey);
    const { data, error } = await supabase.auth.getUser(jwt);
    if (error || !data?.user) {
      return jsonResp({ ok: false, error: "Invalid Admin Session" }, 401);
    }
    const metaRole = String(data.user.app_metadata?.role || "").toLowerCase();
    const isAllowed = metaRole === "admin" || Boolean(data.user.email?.toLowerCase().endsWith("@lasermagic.be"));
    if (!isAllowed) {
      return jsonResp({ ok: false, error: "Forbidden" }, 403);
    }
  }

  const pontoToken = (Netlify.env.get("PONTO_ACCESS_TOKEN") || "").trim();
  const pontoAccountId = (Netlify.env.get("PONTO_ACCOUNT_ID") || "").trim();

  if (!pontoToken || !pontoAccountId) {
    return jsonResp({
      ok: true,
      configured: false,
      readOnlyMode: true,
      transactions: [],
      message: "PONTO_ACCESS_TOKEN / PONTO_ACCOUNT_ID non configurés — importez un extrait CSV/JSON en mode préproduction."
    });
  }

  const apiBase = (Netlify.env.get("PONTO_API_BASE") || "https://api.myponto.com").replace(/\/$/, "");
  const endpoint = `${apiBase}/accounts/${encodeURIComponent(pontoAccountId)}/transactions?limit=50`;

  const res = await fetch(endpoint, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${pontoToken}`,
      Accept: "application/vnd.api+json"
    }
  });

  if (!res.ok) {
    return jsonResp({ ok: false, error: `Ponto API error HTTP ${res.status}` }, 502);
  }

  const payload: any = await res.json().catch(() => ({}));
  const transactions = (Array.isArray(payload?.data) ? payload.data : [])
    .map((item: any) => {
      const a = item?.attributes || {};
      return {
        id: String(item?.id || ""),
        date: String(a.executionDate || a.valueDate || "").slice(0, 10),
        amount: Number(a.amount || 0),
        currency: String(a.currency || "EUR"),
        counterparty: String(a.counterpartName || ""),
        remittanceInfo: String(a.remittanceInformation || a.description || "")
      };
    })
    .filter((tx: any) => tx.amount > 0);

  return jsonResp({
    ok: true,
    configured: true,
    readOnlyMode: true,
    transactions
  });
};
