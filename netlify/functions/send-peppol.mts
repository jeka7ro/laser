import type { Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

async function verifyStaffJwt(authHeader: string | null): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const jwt = authHeader.slice(7).trim();
  const supabaseUrl = (Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const anonKey = (Netlify.env.get("VITE_SUPABASE_ANON_KEY") || "").trim();
  if (!supabaseUrl || !anonKey || !jwt) return false;
  try {
    const client = createClient(supabaseUrl, anonKey);
    const { data, error } = await client.auth.getUser(jwt);
    return Boolean(!error && data?.user);
  } catch {
    return false;
  }
}

export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method Not Allowed" }, 405);
  }

  const isStaff = await verifyStaffJwt(req.headers.get("Authorization"));
  const demoAllowed = (Netlify.env.get("VITE_DEMO_MODE") || "") === "true";
  if (!isStaff && !demoAllowed) {
    return jsonResp({ ok: false, error: "Staff authentication required for Peppol dispatch." }, 401);
  }

  let body: {
    docNumber?: string;
    docType?: string;
    ublXml?: string;
    recipientParticipantId?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResp({ ok: false, error: "Invalid JSON" }, 400);
  }

  const ublXml = String(body.ublXml || "").trim();
  if (!ublXml.includes("urn:fdc:peppol.eu:2017:poacc:billing:3.0")) {
    return jsonResp({ ok: false, error: "Invalid Peppol BIS Billing 3.0 UBL XML payload." }, 400);
  }

  const apUrl = (Netlify.env.get("PEPPOL_ACCESS_POINT_URL") || "").trim();
  const apApiKey = (Netlify.env.get("PEPPOL_API_KEY") || "").trim();

  if (!apUrl || !apApiKey) {
    return jsonResp({
      ok: true,
      dispatched: false,
      mode: "xml_ready_no_access_point",
      docNumber: body.docNumber || "",
      recipientParticipantId: body.recipientParticipantId || "",
      message: "UBL BIS 3.0 XML validé. Configurez PEPPOL_ACCESS_POINT_URL & PEPPOL_API_KEY (Storecove / Billit / Banqup) dans Netlify Env pour la transmission automatique réseau Peppol."
    });
  }

  try {
    const res = await fetch(apUrl, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apApiKey}`,
        "Content-Type": "application/xml"
      },
      body: ublXml
    });
    const text = await res.text().catch(() => "");
    if (!res.ok) {
      return jsonResp({ ok: false, status: res.status, error: text || "Peppol Access Point rejected submission" }, 502);
    }
    return jsonResp({
      ok: true,
      dispatched: true,
      docNumber: body.docNumber || "",
      recipientParticipantId: body.recipientParticipantId || "",
      gatewayResponse: text
    });
  } catch (err: any) {
    return jsonResp({ ok: false, error: err?.message || "Network error calling Peppol AP" }, 502);
  }
};
