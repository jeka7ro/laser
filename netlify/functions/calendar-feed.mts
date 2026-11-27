import type { Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

function icsEscape(val: unknown): string {
  return String(val ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function toIcsDateTime(dateStr: string, timeStr: string): string {
  const cleanDate = String(dateStr || "").replace(/[^0-9]/g, "").slice(0, 8);
  const cleanTime = String(timeStr || "14:00").replace(/[^0-9]/g, "").padEnd(4, "0").slice(0, 4);
  if (cleanDate.length !== 8) return "";
  return `${cleanDate}T${cleanTime}00`;
}

// Read-only Outlook / Apple Calendar iCalendar (.ics) feed for confirmed bookings & 7-day B2B options
export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "GET") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const expectedToken = (Netlify.env.get("CALENDAR_FEED_TOKEN") || "").trim();
  const url = new URL(req.url);
  const token = (url.searchParams.get("token") || "").trim();

  if (!expectedToken) {
    return new Response("Calendar feed token not configured", { status: 503 });
  }
  if (!token || token !== expectedToken) {
    return new Response("Unauthorized calendar token", { status: 401 });
  }

  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response("Supabase configuration missing", { status: 503 });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const { data: rows, error } = await adminClient
    .from("laser_bookings")
    .select("id, order_code, status, date, time_slot, customer_name, players, table_number, package_name, payload")
    .in("status", ["confirmed", "pending", "option"])
    .order("date", { ascending: true })
    .limit(500);

  if (error) {
    return new Response("Failed to load bookings", { status: 500 });
  }

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Laser Magic Vilvoorde//Planning Outlook Feed//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Laser Magic Vilvoorde (Confirmes + Options 7j)",
    "X-WR-TIMEZONE:Europe/Brussels"
  ];

  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

  for (const r of rows || []) {
    const p = r.payload || {};
    if (p.gdprAnonymized || p.isCreditNote || !r.date) continue;

    const parts = String(r.time_slot || "14:00 - 16:00").split(" - ");
    const dtStart = toIcsDateTime(r.date, p.startTime || parts[0] || "14:00");
    const dtEnd = toIcsDateTime(r.date, p.endTime || parts[1] || "16:00");
    if (!dtStart || !dtEnd) continue;

    const statusTag = r.status === "option" ? "[OPTION 7J]" : (r.status === "pending" ? "[EN ATTENTE]" : "[CONFIRMÉ]");
    const labelName = p.companyName || r.customer_name || p.customerName || "Client";
    const summary = `${statusTag} ${labelName} · ${r.package_name || "Laser"} (${r.players || 10} pax)`;
    const desc = [
      `Dossier: ${r.id} (${r.order_code || ""})`,
      `Table N°${r.table_number || 1} · Arène ${String(p.arena || "jungle").toUpperCase()}`,
      p.poNumber ? `PO: ${p.poNumber}` : "",
      p.specialNotes ? `Notes/Allergies: ${p.specialNotes}` : ""
    ].filter(Boolean).join("\n");

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${icsEscape(r.id)}@lasermagic.be`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;TZID=Europe/Brussels:${dtStart}`);
    lines.push(`DTEND;TZID=Europe/Brussels:${dtEnd}`);
    lines.push(`SUMMARY:${icsEscape(summary)}`);
    lines.push(`DESCRIPTION:${icsEscape(desc)}`);
    lines.push("LOCATION:Leuvensesteenweg 331 (Parking Schaarbeeklei 26), 1800 Vilvoorde");
    lines.push(`STATUS:${r.status === "option" ? "TENTATIVE" : "CONFIRMED"}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");

  return new Response(lines.join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="lasermagic-planning.ics"',
      "Cache-Control": "private, max-age=300"
    }
  });
};
