import type { Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

// Simple per-instance failed PIN attempt tracker (defense in depth against brute force)
const failedPinAttempts = new Map<string, { count: number; lockedUntil: number }>();

const PACKAGE_MIN_PLAYERS: Record<string, number> = {
  sweet: 8,
  fun: 8,
  vip: 8,
  hero: 8,
  free_1: 4,
  free_2: 4,
  free_3: 4,
  fun_party_laser: 15,
  school_fritday: 15,
  tb_afterwork: 10,
  tb_laser_only: 10,
  tb_pizza: 10,
  tb_bbq: 15,
  tb_vip: 15
};

function computeServerModificationState(row: any) {
  const p = row?.payload || {};
  const isBuffetOrCorp = Boolean(
    p.isCorporate || p.isBuffet || p.category === "teambuilding" || p.universe === "teambuilding"
  );
  const lockDaysBefore = isBuffetOrCorp ? 15 : 7;
  const pkgId = String(row?.package_id || p.packageId || "").trim();
  const formulaMin = Number(p.minPlayers || PACKAGE_MIN_PLAYERS[pkgId] || 8);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const eventDateStr = String(row?.date || p.date || "").slice(0, 10);
  const eventDate = eventDateStr ? new Date(`${eventDateStr}T00:00:00Z`) : new Date(today);
  const diffDays = Math.round((eventDate.getTime() - today.getTime()) / (1000 * 3600 * 24));

  let stage: "weekly_open" | "last_week" | "day_j" = "weekly_open";
  if (diffDays > lockDaysBefore) stage = "weekly_open";
  else if (diffDays >= 1) stage = "last_week";
  else stage = "day_j";

  const currentPlayers = Number(row?.players || p.players || 10);
  const baselineAtLock = Number(p.lockedPlayersAtJ7 || p.baselineAtLock || p.initialPlayers || currentPlayers);
  const retainedLastWeek = Number(p.retainedPlayersLastWeek || p.retainedLastWeek || currentPlayers || baselineAtLock);

  let minAllowed = formulaMin;
  let maxAllowed = Number(p.maxPlayers || 60);
  let billableFloor = formulaMin;

  if (stage === "last_week") {
    const maxDrop = isBuffetOrCorp ? Math.floor(baselineAtLock * 0.2) : 3;
    billableFloor = Math.max(formulaMin, baselineAtLock - maxDrop);
    maxAllowed = baselineAtLock;
  } else if (stage === "day_j") {
    const maxDropDayJ = isBuffetOrCorp ? 0 : 2;
    billableFloor = Math.max(formulaMin, retainedLastWeek - maxDropDayJ);
    maxAllowed = retainedLastWeek;
  }

  return {
    stage,
    diffDays,
    lockDaysBefore,
    isBuffetOrCorp,
    formulaMin,
    baselineAtLock,
    retainedLastWeek,
    minAllowed,
    maxAllowed,
    billableFloor
  };
}

function hydrateBookingForPortal(row: any) {
  const p = row?.payload || {};
  return {
    ...p,
    id: row.id,
    orderNumber: row.order_number ?? p.orderNumber,
    orderCode: row.order_code ?? p.orderCode,
    status: row.status,
    date: row.date ?? p.date,
    timeSlot: row.time_slot ?? p.timeSlot,
    customerName: row.customer_name ?? p.customerName,
    email: row.email ?? p.email,
    phone: row.phone ?? p.phone,
    players: row.players ?? p.players,
    tableNumber: row.table_number ?? p.tableNumber ?? 1,
    packageId: row.package_id ?? p.packageId,
    packageName: row.package_name ?? p.packageName,
    totalAmount: Number(row.total_amount ?? p.totalAmount ?? 0),
    depositPaid: Number(row.deposit_paid ?? p.depositPaid ?? 0),
    balanceDue: Number(row.balance_due ?? p.balanceDue ?? 0),
    paymentMethod: row.payment_method ?? p.paymentMethod,
    paymentStatus: row.payment_status ?? p.paymentStatus,
    barTabTotal: Number(row.bar_tab_total ?? p.barTabTotal ?? 0),
    lang: row.lang ?? p.lang ?? "fr",
    accessToken: row.access_token ?? p.accessToken
  };
}

async function logComplianceAudit(adminClient: any, eventType: string, bookingId: string | null, details: Record<string, unknown>) {
  try {
    await adminClient.from("laser_compliance_audit_logs").insert({
      event_type: eventType,
      actor_email: "public_portal",
      booking_id: bookingId,
      details
    });
  } catch {
    // Non-blocking audit log best-effort
  }
}

export default async (req: Request, _context: Context): Promise<Response> => {
  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResp({ ok: false, fallbackLocal: true, error: "Supabase Service Role not configured" }, 503);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const url = new URL(req.url);

  if (req.method === "GET") {
    const action = url.searchParams.get("action") || "get_portal";

    if (action === "availability") {
      const dateStr = (url.searchParams.get("date") || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return jsonResp({ ok: false, error: "Invalid date format (YYYY-MM-DD expected)" }, 400);
      }

      const [{ data: rows, error: rErr }, { data: settingsRow }] = await Promise.all([
        adminClient
          .from("laser_bookings")
          .select("status, time_slot, package_id, payload")
          .eq("date", dateStr)
          .not("status", "in", "(cancelled,option_expired)"),
        adminClient
          .from("laser_app_settings")
          .select("value")
          .eq("key", "agenda_config")
          .maybeSingle()
      ]);

      if (rErr) {
        return jsonResp({ ok: false, error: "Failed to read slot availability" }, 500);
      }

      const byTime: Record<string, { occupiedCount: number; hasTeamBuilding: boolean; birthdayCount: number }> = {};
      (rows || []).forEach((r: any) => {
        const p = r.payload || {};
        if (p.isCreditNote || p.gdprAnonymized) return;
        const startTime = String(p.startTime || (r.time_slot ? String(r.time_slot).split(" - ")[0] : "14:00")).trim();
        if (!byTime[startTime]) {
          byTime[startTime] = { occupiedCount: 0, hasTeamBuilding: false, birthdayCount: 0 };
        }
        byTime[startTime].occupiedCount += 1;
        const isTb = Boolean(p.category === "teambuilding" || p.universe === "teambuilding" || p.agendaCategory === "teambuilding" || p.isCorporate);
        if (isTb) byTime[startTime].hasTeamBuilding = true;
        const isBday = Boolean(p.category === "birthday" || p.universe === "birthday" || p.agendaCategory === "birthday");
        if (isBday) byTime[startTime].birthdayCount += 1;
      });

      // Expose ONLY aggregate slot occupancy & non-PII agenda overrides
      return jsonResp({
        ok: true,
        date: dateStr,
        byTime,
        agendaConfig: settingsRow?.value || null
      });
    }

    if (action === "table_info") {
      const tableNum = parseInt(url.searchParams.get("table") || "0", 10);
      const explicitBookingId = (url.searchParams.get("booking") || "").trim();
      const explicitToken = (url.searchParams.get("token") || "").trim();

      let active: any = null;
      let verifiedBookingAccess = false;

      if (explicitBookingId) {
        if (!explicitToken || explicitToken.length < 12) {
          return jsonResp({ ok: false, error: "Missing booking token" }, 401);
        }
        const { data: explicitRow } = await adminClient
          .from("laser_bookings")
          .select("id, order_code, table_number, players, status, bar_tab_total, lang, access_token, customer_name, payload")
          .eq("id", explicitBookingId)
          .maybeSingle();

        const rowTok = explicitRow?.access_token || explicitRow?.payload?.accessToken || "";
        if (!explicitRow || rowTok !== explicitToken || explicitRow.payload?.gdprAnonymized) {
          return jsonResp({ ok: false, error: "Invalid booking access token" }, 403);
        }
        active = explicitRow;
        verifiedBookingAccess = true;
      } else {
        if (!tableNum || tableNum < 1 || tableNum > 50) {
          return jsonResp({ ok: false, error: "Invalid table number" }, 400);
        }
        const todayStr = new Date().toISOString().slice(0, 10);
        const { data: rows } = await adminClient
          .from("laser_bookings")
          .select("id, package_id, status, bar_tab_total, lang, phone, payload")
          .eq("table_number", tableNum)
          .eq("date", todayStr)
          .not("status", "in", "(cancelled,option_expired)")
          .limit(5);

        active = (rows || []).find((r: any) => !r.payload?.gdprAnonymized && !r.payload?.isCreditNote) || null;
      }

      const p = active?.payload || {};
      const isChildrenEvent = Boolean(
        active && (p.category === "birthday" || p.universe === "birthday" || p.category === "school" || p.universe === "school" || p.childName)
      );
      const cleanPhone = String(active?.phone || p.phone || "").replace(/[^0-9]/g, "");

      // Privacy-by-design (GDPR Art. 5(1)(c) & Art. 32): NEVER return childName, customerName, phone, or email on unauthenticated table QR!
      return jsonResp({
        ok: true,
        tableNumber: active?.table_number || tableNum || 1,
        hasActiveBooking: Boolean(active),
        verifiedBookingAccess,
        isChildrenEvent,
        requiresOrganizerPin: Boolean(active && cleanPhone.length >= 4),
        barTabTotal: Number(active?.bar_tab_total || 0),
        lang: active?.lang || "fr",
        ...(verifiedBookingAccess && active
          ? {
              bookingSummary: {
                id: active.id,
                orderCode: active.order_code || active.id,
                players: active.players || 10,
                customerName: active.customer_name || p.customerName || "",
                childName: p.childName || "",
                barTabOrders: Array.isArray(p.barTabOrders) ? p.barTabOrders : []
              }
            }
          : {})
      });
    }

    if (action === "get_portal") {
      const id = (url.searchParams.get("id") || "").trim();
      const token = (url.searchParams.get("token") || "").trim();
      if (!id || !token || token.length < 12) {
        return jsonResp({ ok: false, error: "Missing id or token" }, 401);
      }

      const { data: row, error } = await adminClient
        .from("laser_bookings")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      const dbToken = row?.access_token || row?.payload?.accessToken || "";
      if (error || !row || dbToken !== token) {
        return jsonResp({ ok: false, error: "Invalid portal access token" }, 403);
      }

      return jsonResp({ ok: true, booking: hydrateBookingForPortal(row) });
    }

    return jsonResp({ ok: false, error: "Unsupported action" }, 400);
  }

  if (req.method === "POST") {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return jsonResp({ ok: false, error: "Invalid JSON" }, 400);
    }

    const action = body.action || "";

    if (action === "validate_voucher") {
      const code = String(body.code || "").trim().toUpperCase();
      if (!code || code.length < 4) {
        return jsonResp({ ok: true, valid: false, error: "Code invalide" });
      }
      const { data: voucher, error } = await adminClient
        .from("laser_gift_vouchers")
        .select("code, remaining_balance, status, expires_at")
        .eq("code", code)
        .maybeSingle();

      if (error || !voucher) {
        return jsonResp({ ok: true, valid: false, error: "Bon introuvable" });
      }
      if (voucher.status !== "active") {
        return jsonResp({ ok: true, valid: false, error: "Bon déjà utilisé ou désactivé" });
      }
      if (voucher.expires_at && new Date(voucher.expires_at) < new Date()) {
        return jsonResp({ ok: true, valid: false, error: "Bon expiré" });
      }
      const bal = Number(voucher.remaining_balance || 0);
      if (bal <= 0) {
        return jsonResp({ ok: true, valid: false, error: "Solde du bon épuisé (0,00 €)" });
      }
      return jsonResp({ ok: true, valid: true, code: voucher.code, remainingBalance: bal, expiresAt: voucher.expires_at });
    }

    if (action === "redeem_voucher") {
      const code = String(body.code || "").trim().toUpperCase();
      const bookingId = String(body.bookingId || "").trim();
      const amount = Math.round((Number(body.amount || 0) + Number.EPSILON) * 100) / 100;
      if (!code || !bookingId || amount <= 0) {
        return jsonResp({ ok: false, error: "Invalid voucher redemption payload" }, 400);
      }

      const { data: voucher } = await adminClient
        .from("laser_gift_vouchers")
        .select("*")
        .eq("code", code)
        .maybeSingle();

      if (!voucher || voucher.status !== "active" || Number(voucher.remaining_balance || 0) <= 0) {
        return jsonResp({ ok: false, error: "Voucher unavailable" }, 409);
      }

      const remaining = Number(voucher.remaining_balance || 0);
      const deducted = Math.min(remaining, amount);
      const nextRemaining = Math.max(0, Math.round((remaining - deducted) * 100) / 100);
      const nextStatus = nextRemaining === 0 ? "exhausted" : "active";
      const history = Array.isArray(voucher.usage_history) ? voucher.usage_history : [];
      history.push({ bookingId, amount: deducted, date: new Date().toISOString() });

      await adminClient
        .from("laser_gift_vouchers")
        .update({
          remaining_balance: nextRemaining,
          status: nextStatus,
          usage_history: history,
          updated_at: new Date().toISOString()
        })
        .eq("code", code);

      return jsonResp({ ok: true, deducted, remainingBalance: nextRemaining, status: nextStatus });
    }

    if (action === "purchase_voucher") {
      const v = body.voucher || {};
      const code = String(v.code || "").trim().toUpperCase();
      const amount = Math.round((Number(v.initialAmount || body.amount || 0) + Number.EPSILON) * 100) / 100;
      if (!code || code.length < 6 || amount < 12) {
        return jsonResp({ ok: false, error: "Invalid voucher payload" }, 400);
      }
      const expiresAt = v.expiresAt || new Date(Date.now() + 365 * 86400000).toISOString();
      await adminClient.from("laser_gift_vouchers").upsert({
        code,
        initial_amount: amount,
        remaining_balance: amount,
        status: "active",
        expires_at: expiresAt,
        metadata: {
          theme: v.theme || "anniversaire",
          recipientName: String(v.recipientName || "").slice(0, 120),
          buyerName: String(v.buyerName || "").slice(0, 120),
          buyerEmail: String(v.buyerEmail || "").slice(0, 160),
          nonExtendable: true
        }
      });
      return jsonResp({ ok: true, code, expiresAt });
    }

    if (action === "update_portal") {
      const id = String(body.id || "").trim();
      const token = String(body.token || "").trim();
      if (!id || !token || token.length < 12) {
        return jsonResp({ ok: false, error: "Unauthorized" }, 401);
      }

      const { data: row, error } = await adminClient
        .from("laser_bookings")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      const dbToken = row?.access_token || row?.payload?.accessToken || "";
      if (error || !row || dbToken !== token) {
        return jsonResp({ ok: false, error: "Invalid portal token" }, 403);
      }

      const p = row.payload || {};
      const updatedPayload: Record<string, any> = { ...p };
      let nextPlayers = Number(row.players || p.players || 10);
      let nextTotal = Number(row.total_amount ?? p.totalAmount ?? 0);
      let nextBalance = Number(row.balance_due ?? p.balanceDue ?? 0);
      let nextStatus = row.status;

      // Authoritative server-side enforcement of Belgian Section 2 (J-7 / J-15 / Day J) & AR n°1 Fiscal Lock
      if (typeof body.players === "number" || typeof body.playingParents === "number") {
        if (Boolean(p.invoiceNumber || p.fiscalLocked)) {
          return jsonResp({
            ok: false,
            error: "Facture déjà émise (AR n°1 Art. 5) — ajustement possible uniquement via Note de crédit."
          }, 409);
        }
        const modState = computeServerModificationState(row);
        const requestedPlayers = typeof body.players === "number"
          ? Math.max(modState.formulaMin, Math.round(body.players))
          : nextPlayers;

        if (modState.stage !== "weekly_open" && requestedPlayers > modState.maxAllowed) {
          return jsonResp({
            ok: false,
            error: "Cannot exceed locked participant baseline during final week / Day J. Contact reception."
          }, 409);
        }

        const billablePlayers = Math.max(modState.billableFloor, requestedPlayers);
        const nextParents = typeof body.playingParents === "number"
          ? Math.max(0, Math.round(body.playingParents))
          : Number(p.playingParents || 0);

        const unitPrice = Number(p.unitPrice || 26);
        const packageSubtotal = billablePlayers * unitPrice;
        const parentRate = 12;

        const existingAddons = (Array.isArray(p.addons) ? p.addons : []).filter((a: any) => a && a.id !== "playing_parents");
        const updatedAddons = existingAddons.map((a: any) => {
          if (a.id === "arcade") return a;
          return {
            ...a,
            qty: billablePlayers,
            total: Math.round(billablePlayers * Number(a.unitPrice || 0) * 100) / 100
          };
        });
        if (nextParents > 0) {
          updatedAddons.push({
            id: "playing_parents",
            name: "Option Parents Joueurs",
            qty: nextParents,
            unitPrice: parentRate,
            total: nextParents * parentRate
          });
        }

        const addonsTotal = updatedAddons.reduce((sum: number, a: any) => sum + Number(a.total || 0), 0);
        const barTabTotal = Number(row.bar_tab_total ?? p.barTabTotal ?? 0);
        const voucherDeduction = Number(p.voucherDeduction || 0);
        nextTotal = Math.max(0, packageSubtotal + addonsTotal + barTabTotal - voucherDeduction);
        const depositPaid = Number(row.deposit_paid ?? p.depositPaid ?? 0);
        nextBalance = Math.max(0, nextTotal - depositPaid);
        nextPlayers = requestedPlayers;

        Object.assign(updatedPayload, {
          players: requestedPlayers,
          billablePlayers,
          playingParents: nextParents,
          addons: updatedAddons,
          subtotal: packageSubtotal,
          addonsTotal,
          totalAmount: nextTotal,
          balanceDue: nextBalance,
          lastClientModAt: new Date().toISOString(),
          lastClientModStage: modState.stage
        });
      }

      if (body.teams && typeof body.teams === "object") {
        const cleanArr = (arr: unknown) => (Array.isArray(arr) ? arr.slice(0, 100).map((s) => String(s || "").slice(0, 60)) : []);
        updatedPayload.teams = {
          red: cleanArr(body.teams.red),
          blue: cleanArr(body.teams.blue)
        };
      }
      if (typeof body.specialNotes === "string") {
        updatedPayload.specialNotes = body.specialNotes.slice(0, 1000);
      }
      if (typeof body.poNumber === "string") {
        const cleanPo = body.poNumber.trim().slice(0, 80);
        updatedPayload.poNumber = cleanPo;
        updatedPayload.poSubmittedAt = new Date().toISOString();
      }
      if (typeof body.selectedQuoteOptionIndex === "number" && Array.isArray(p.quoteOptions) && p.quoteOptions[body.selectedQuoteOptionIndex]) {
        const idx = Math.max(0, Math.min(p.quoteOptions.length - 1, Math.floor(body.selectedQuoteOptionIndex)));
        const opt = p.quoteOptions[idx];
        const pax = Number(updatedPayload.billablePlayers || nextPlayers || 10);
        const unitP = Number(opt.unitPrice || p.unitPrice || 35);
        const sub = Math.round((pax * unitP + Number.EPSILON) * 100) / 100;
        const addTot = Number(p.addonsTotal || 0);
        nextTotal = Math.max(0, sub + addTot + Number(row.bar_tab_total || 0) - Number(p.voucherDeduction || 0));
        nextBalance = Math.max(0, nextTotal - Number(row.deposit_paid || 0));
        Object.assign(updatedPayload, {
          selectedQuoteOptionIndex: idx,
          packageId: opt.id,
          packageName: opt.label,
          unitPrice: unitP,
          subtotal: sub,
          totalAmount: nextTotal,
          balanceDue: nextBalance
        });
      }
      if (body.acceptQuoteOption && (row.status === "option" || row.status === "quote" || p.status === "option")) {
        const signerName = String(body.signerName || p.customerName || "").trim().slice(0, 120);
        const signerRole = String(body.signerRole || "").trim().slice(0, 100);
        if (!signerName || !signerRole) {
          return jsonResp({ ok: false, error: "Name and role are required for electronic quote acceptance." }, 400);
        }
        updatedPayload.quoteAcceptedAt = new Date().toISOString();
        updatedPayload.quoteAcceptedBy = signerName;
        updatedPayload.quoteAcceptedRole = signerRole;
        updatedPayload.clientConfirmedAt = updatedPayload.clientConfirmedAt || updatedPayload.quoteAcceptedAt;
        updatedPayload.optionExpiresAt = null;
        nextStatus = "confirmed";
      }
      if (body.confirmAttendance) {
        updatedPayload.clientConfirmedAt = new Date().toISOString();
        nextStatus = "confirmed";
      }
      if (Array.isArray(body.hrInvites)) {
        updatedPayload.guestInvites = body.hrInvites.slice(0, 150);
        updatedPayload.inviteMode = body.inviteMode === "surprise" ? "surprise" : "normal";
      }
      if (body.guestRsvp && typeof body.guestRsvp === "object") {
        const g = body.guestRsvp;
        const invites = Array.isArray(updatedPayload.guestInvites) ? [...updatedPayload.guestInvites] : [];
        const tok = String(g.rsvpToken || "").trim();
        const idx = tok ? invites.findIndex((x: any) => x.rsvpToken === tok) : -1;
        const entry = {
          email: idx !== -1 ? invites[idx].email : `guest-${invites.length + 1}@event.local`,
          rsvpToken: tok || `g_${Date.now()}`,
          name: String(g.name || "").slice(0, 100),
          status: g.status === "declined" ? "declined" : "going",
          dietary: String(g.dietary || "standard").slice(0, 40),
          allergies: String(g.allergies || "").slice(0, 140),
          dob: g.marketingOptIn && g.dob ? String(g.dob).slice(0, 10) : "",
          marketingOptIn: Boolean(g.marketingOptIn),
          respondedAt: new Date().toISOString()
        };
        if (idx !== -1) invites[idx] = { ...invites[idx], ...entry };
        else invites.push(entry);
        updatedPayload.guestInvites = invites;
      }
      if (body.eventReview && typeof body.eventReview === "object") {
        const stars = Math.min(5, Math.max(1, Math.round(Number(body.eventReview.rating || 5))));
        updatedPayload.clientReview = {
          rating: stars,
          comment: String(body.eventReview.comment || "").slice(0, 500),
          feedbackType: stars <= 4 ? "internal_followup" : "public_eligible",
          submittedAt: new Date().toISOString()
        };
      }
      if (body.safetyWaiver && typeof body.safetyWaiver === "object" && body.safetyWaiver.rulesAccepted) {
        const w = body.safetyWaiver;
        updatedPayload.safetyWaiver = {
          signedBy: String(w.signedBy || "").slice(0, 120),
          signerRole: String(w.signerRole || "Responsable").slice(0, 80),
          rulesAccepted: true,
          minorsCount: Math.max(0, Number(w.minorsCount || nextPlayers || 0)),
          signatureDataUrl: String(w.signatureDataUrl || "").slice(0, 120000),
          documentVersion: String(w.documentVersion || "CHARTE-SECURITE-BE-2026.1"),
          signedAt: w.signedAt || new Date().toISOString()
        };
        const curAudit = Array.isArray(updatedPayload.legalAuditLog) ? [...updatedPayload.legalAuditLog] : [];
        curAudit.unshift({
          id: `aud_${Date.now()}`,
          timestampUtc: new Date().toISOString(),
          action: "safety_waiver_signed",
          actor: updatedPayload.safetyWaiver.signedBy,
          documentVersion: updatedPayload.safetyWaiver.documentVersion,
          detail: "Charte sécurité signée sur portail"
        });
        updatedPayload.legalAuditLog = curAudit;
      }

      const nowIso = new Date().toISOString();
      const { data: savedRow, error: upErr } = await adminClient
        .from("laser_bookings")
        .update({
          status: nextStatus,
          players: nextPlayers,
          total_amount: nextTotal,
          balance_due: nextBalance,
          payload: updatedPayload,
          updated_at: nowIso
        })
        .eq("id", id)
        .select("*")
        .single();

      if (upErr) {
        return jsonResp({ ok: false, error: "Database update failed" }, 500);
      }

      await logComplianceAudit(adminClient, body.confirmAttendance ? "portal_attendance_confirmed" : "portal_booking_updated", id, {
        players: nextPlayers,
        billablePlayers: updatedPayload.billablePlayers,
        stage: updatedPayload.lastClientModStage || null
      });

      return jsonResp({ ok: true, booking: hydrateBookingForPortal(savedRow || { ...row, status: nextStatus, players: nextPlayers, total_amount: nextTotal, balance_due: nextBalance, payload: updatedPayload }) });
    }

    if (action === "table_order_submit") {
      const tableNum = parseInt(String(body.tableNumber || "0"), 10);
      const pinCode = String(body.pinCode || "").trim();
      const payToTab = Boolean(body.payToTab);
      const explicitBookingId = String(body.bookingId || "").trim();
      const explicitToken = String(body.token || "").trim();
      const items = Array.isArray(body.items) ? body.items : [];
      if (!tableNum || tableNum < 1 || tableNum > 50 || items.length === 0) {
        return jsonResp({ ok: false, error: "Invalid table or empty order" }, 400);
      }

      const clientKey = `${req.headers.get("x-nf-client-connection-ip") || "ip"}_t${tableNum}`;
      const attempt = failedPinAttempts.get(clientKey);
      if (attempt && attempt.lockedUntil > Date.now()) {
        return jsonResp({ ok: false, error: "Too many failed PIN attempts. Wait 60 seconds." }, 429);
      }

      let row: any = null;
      if (explicitBookingId && explicitToken) {
        const { data: explicitRow } = await adminClient
          .from("laser_bookings")
          .select("*")
          .eq("id", explicitBookingId)
          .maybeSingle();
        const dbTok = explicitRow?.access_token || explicitRow?.payload?.accessToken || "";
        if (explicitRow && dbTok === explicitToken && !explicitRow.payload?.gdprAnonymized) {
          row = explicitRow;
        }
      }

      if (!row) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const { data: rows } = await adminClient
          .from("laser_bookings")
          .select("*")
          .eq("table_number", tableNum)
          .eq("date", todayStr)
          .not("status", "in", "(cancelled,option_expired)")
          .limit(5);
        row = (rows || []).find((r: any) => !r.payload?.gdprAnonymized && !r.payload?.isCreditNote) || null;
      }

      const cleanPhone = String(row?.phone || row?.payload?.phone || "").replace(/[^0-9]/g, "");
      if (row && payToTab && cleanPhone.length >= 4) {
        const expectedLast4 = cleanPhone.slice(-4);
        if (expectedLast4 && pinCode !== expectedLast4) {
          const nextCount = (attempt?.count || 0) + 1;
          failedPinAttempts.set(clientKey, {
            count: nextCount,
            lockedUntil: nextCount >= 5 ? Date.now() + 60000 : 0
          });
          return jsonResp({ ok: false, error: "Invalid security code" }, 403);
        }
        failedPinAttempts.delete(clientKey);
      }

      // Enforce Belgian Alcohol Law on kids' party tables
      const isChildrenEvent = Boolean(
        row && (row.payload?.category === "birthday" || row.payload?.universe === "birthday" || row.payload?.category === "school" || row.payload?.universe === "school" || row.payload?.childName)
      );
      if (isChildrenEvent && items.some((i: any) => i.category === "drinks_alcohol")) {
        return jsonResp({ ok: false, error: "Alcohol orders blocked on minors birthday/school tables (Belgian Law 24/01/1977)." }, 403);
      }

      if (row) {
        const subtotal = Math.round((items.reduce((s: number, it: any) => s + Number(it.subtotal || (Number(it.qty || 1) * Number(it.price || 0)) || 0), 0) + Number.EPSILON) * 100) / 100;
        const existingOrders = Array.isArray(row.payload?.barTabOrders) ? row.payload.barTabOrders : [];
        const newOrder = {
          orderId: `ORD-T${tableNum}-${Math.floor(100 + Math.random() * 900)}`,
          createdAt: new Date().toISOString(),
          items,
          subtotal,
          tableNumber: tableNum,
          paymentStatus: payToTab ? "tab_pending" : "paid",
          status: "sent",
          notes: String(body.notes || "").slice(0, 300),
          orderSource: "mobile_table_qr"
        };
        const updatedOrders = [...existingOrders, newOrder];
        const nextBarTotal = Number(row.bar_tab_total || 0) + subtotal;
        const nextTotal = Number(row.total_amount || 0) + subtotal;
        const nextBalance = Math.max(0, nextTotal - Number(row.deposit_paid || 0));

        await adminClient
          .from("laser_bookings")
          .update({
            bar_tab_total: nextBarTotal,
            total_amount: nextTotal,
            balance_due: nextBalance,
            payload: { ...(row.payload || {}), barTabOrders: updatedOrders, barTabTotal: nextBarTotal },
            updated_at: new Date().toISOString()
          })
          .eq("id", row.id);

        return jsonResp({ ok: true, order: newOrder, barTabTotal: nextBarTotal });
      }

      return jsonResp({ ok: true, walkInAccepted: true });
    }

    if (action === "save_abandoned_cart") {
      const draft = body.draft || {};
      const email = String(draft.email || "").trim().toLowerCase();
      if (draft.marketingOptIn !== true || !email || !email.includes("@")) {
        return jsonResp({ ok: false, error: "Opt-In marketing requis" }, 403);
      }
      const { data: cur } = await adminClient
        .from("laser_app_settings")
        .select("value")
        .eq("key", "abandoned_carts")
        .maybeSingle();
      const list = Array.isArray(cur?.value) ? cur.value.filter((d: any) => d.email !== email) : [];
      list.unshift({
        email,
        customerName: String(draft.customerName || "").slice(0, 100),
        universe: String(draft.universe || "birthday").slice(0, 30),
        date: String(draft.date || "").slice(0, 15),
        timeSlot: String(draft.timeSlot || "").slice(0, 30),
        playersCount: Number(draft.playersCount || 10),
        lang: draft.lang === "nl" || draft.lang === "en" ? draft.lang : "fr",
        marketingOptIn: true,
        updatedAt: new Date().toISOString(),
        recoveredAt: null
      });
      await adminClient.from("laser_app_settings").upsert({
        key: "abandoned_carts",
        value: list.slice(0, 200)
      });
      return jsonResp({ ok: true, stored: true });
    }

    if (action === "clear_abandoned_cart") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!email) return jsonResp({ ok: true });
      const { data: cur } = await adminClient
        .from("laser_app_settings")
        .select("value")
        .eq("key", "abandoned_carts")
        .maybeSingle();
      const filtered = Array.isArray(cur?.value) ? cur.value.filter((d: any) => d.email !== email) : [];
      await adminClient.from("laser_app_settings").upsert({
        key: "abandoned_carts",
        value: filtered
      });
      return jsonResp({ ok: true, cleared: true });
    }

    return jsonResp({ ok: false, error: "Unsupported POST action" }, 400);
  }

  return jsonResp({ ok: false, error: "Method Not Allowed" }, 405);
};
