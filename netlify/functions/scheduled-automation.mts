import type { Config, Context } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

// Runs hourly via Netlify Scheduled Functions:
// 1. Auto-expires 7-day B2B quote options past optionExpiresAt -> option_expired
// 2. Sends transactional J-7 / J-3 / J-1 confirmation portal reminders (once per milestone)
export const config: Config = {
  schedule: "0 * * * *"
};

function esc(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildReminderEmail(row: any, daysBefore: 7 | 3 | 1, appBaseUrl: string): { subject: string; html: string } {
  const p = row.payload || {};
  const lang = row.lang === "nl" || row.lang === "en" ? row.lang : "fr";
  const token = row.access_token || p.accessToken || "";
  const portalUrl = `${appBaseUrl.replace(/\/$/, "")}/confirm.html?id=${encodeURIComponent(row.id)}${token ? `&token=${encodeURIComponent(token)}` : ""}&lang=${encodeURIComponent(lang)}`;
  const name = esc(row.customer_name || p.customerName || "");
  const date = esc(row.date || "");
  const timeSlot = esc(row.time_slot || "");
  const players = Number(row.players || p.players || 10);

  const footer = `<div style="margin-top:20px; padding-top:12px; border-top:1px solid #e2e8f0; font-size:11px; color:#64748b;">
    KDS Vilvoorde BV (Laser Magic) · BCE/KBO BE 0632.827.109 · Leuvensesteenweg 331 (Parking Schaarbeeklei 26), 1800 Vilvoorde · +32 2 253 22 22 · info@lasermagic.be
  </div>`;

  if (lang === "nl") {
    const label = daysBefore === 1 ? "Morgen (J-1)" : `Binnenkort (J-${daysBefore})`;
    return {
      subject: `${label} · Bevestig uw deelnemersaantal #${row.id} – Laser Magic Vilvoorde`,
      html: `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
        <h2>Hallo ${name},</h2>
        <p>Herinnering voor uw reservatie <strong>#${esc(row.id)}</strong> op <strong>${date}</strong> (${timeSlot}).</p>
        <p>Huidig aantal geregistreerde spelers: <strong>${players}</strong>. Gelieve uw definitieve deelnemersaantal en eventuele allergieën door te geven via uw klantenportaal:</p>
        <p><a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Mijn reservatie beheren</a></p>
        ${footer}
      </div>`
    };
  }

  if (lang === "en") {
    const label = daysBefore === 1 ? "Tomorrow (D-1)" : `Reminder (D-${daysBefore})`;
    return {
      subject: `${label} · Confirm your headcount #${row.id} – Laser Magic Vilvoorde`,
      html: `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
        <h2>Hello ${name},</h2>
        <p>Quick reminder for your booking <strong>#${esc(row.id)}</strong> on <strong>${date}</strong> (${timeSlot}).</p>
        <p>Current player count: <strong>${players}</strong>. Please confirm your final headcount and dietary notes on your portal:</p>
        <p><a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Open Client Portal</a></p>
        ${footer}
      </div>`
    };
  }

  const labelFr = daysBefore === 1 ? "C'est demain (J-1)" : `Rappel (J-${daysBefore})`;
  return {
    subject: `${labelFr} · Confirmez vos participants #${row.id} – Laser Magic Vilvoorde`,
    html: `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
      <h2>Bonjour ${name},</h2>
      <p>Petit rappel pour votre session <strong>#${esc(row.id)}</strong> prévue le <strong>${date}</strong> (${timeSlot}).</p>
      <p>Nombre actuel de participants : <strong>${players}</strong>. Merci de vérifier et valider votre effectif ainsi que les éventuelles allergies dans votre espace client :</p>
      <p><a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Ouvrir mon espace client</a></p>
      ${footer}
    </div>`
  };
}

async function sendEmailViaConfiguredGateway(toEmail: string, toName: string, subject: string, html: string): Promise<boolean> {
  const brevoKey = (Netlify.env.get("BREVO_API_KEY") || "").trim();
  const resendKey = (Netlify.env.get("RESEND_API_KEY") || "").trim();
  const senderEmail = (Netlify.env.get("EMAIL_SENDER") || "reservations@lasermagic.be").trim();
  const senderName = (Netlify.env.get("EMAIL_SENDER_NAME") || "Laser Magic Vilvoorde").trim();

  if (brevoKey) {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevoKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail, name: toName || toEmail }],
        subject,
        htmlContent: html
      })
    });
    return res.ok;
  }

  if (resendKey) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${senderName} <${senderEmail}>`,
        to: [toEmail],
        subject,
        html
      })
    });
    return res.ok;
  }

  return false;
}

export default async (_req: Request, _context: Context): Promise<Response> => {
  const supabaseUrl = (Netlify.env.get("SUPABASE_URL") || Netlify.env.get("VITE_SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ ok: true, skipped: "Supabase Service Role not configured" });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const appBaseUrl = (Netlify.env.get("APP_BASE_URL") || "https://lasermagic.be").trim();
  const now = new Date();
  const nowIso = now.toISOString();
  let expiredCount = 0;
  let quoteFollowupsSent = 0;
  let remindersSent = 0;
  let b2bFreezeCount = 0;
  let poRemindersSent = 0;
  let dunningEscalated = 0;

  // 1. Auto-expire 7-day B2B quote options & send +5d follow-up if event > 15 days away (Section 4.1)
  const { data: openOptions } = await adminClient
    .from("laser_bookings")
    .select("*")
    .eq("status", "option");

  for (const opt of openOptions || []) {
    const p = opt.payload || {};
    const expStr = p.optionExpiresAt;
    if (expStr && new Date(expStr).getTime() < now.getTime()) {
      const updatedPayload = { ...p, optionExpiredAt: nowIso };
      await adminClient
        .from("laser_bookings")
        .update({ status: "option_expired", payload: updatedPayload, updated_at: nowIso })
        .eq("id", opt.id);
      await adminClient.from("laser_compliance_audit_logs").insert({
        event_type: "b2b_option_auto_expired",
        actor_email: "cron:scheduled-automation",
        booking_id: opt.id,
        details: { optionExpiresAt: expStr, expiredAt: nowIso }
      });
      expiredCount += 1;
      continue;
    }

    const createdMs = opt.created_at ? new Date(opt.created_at).getTime() : 0;
    const eventMs = opt.date ? new Date(`${opt.date}T00:00:00Z`).getTime() : 0;
    const optionAgeDays = createdMs ? (now.getTime() - createdMs) / (1000 * 3600 * 24) : 0;
    const daysBeforeEvent = eventMs ? (eventMs - now.getTime()) / (1000 * 3600 * 24) : 0;

    if (optionAgeDays >= 5 && daysBeforeEvent > 15 && !p.quoteRelance5dSentAt && opt.email) {
      const tok = opt.access_token || p.accessToken || "";
      const portalUrl = `${appBaseUrl.replace(/\/$/, "")}/confirm.html?id=${encodeURIComponent(opt.id)}${tok ? `&token=${encodeURIComponent(tok)}` : ""}`;
      const sent = await sendEmailViaConfiguredGateway(
        opt.email,
        opt.customer_name || "",
        `Votre option Laser Magic #${opt.id} expire dans 48h`,
        `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
          <h2>Bonjour ${esc(opt.customer_name || "")},</h2>
          <p>Votre devis avec blocage de créneau pour le <strong>${esc(opt.date || "")}</strong> arrive à échéance dans 48 heures.</p>
          <p>Signez électroniquement votre « Bon pour accord » en 1 clic pour confirmer définitivement votre événement :</p>
          <p><a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Valider le devis (Bon pour accord)</a></p>
        </div>`
      );
      if (sent) {
        await adminClient
          .from("laser_bookings")
          .update({ payload: { ...p, quoteRelance5dSentAt: nowIso }, updated_at: nowIso })
          .eq("id", opt.id);
        await adminClient.from("laser_compliance_audit_logs").insert({
          event_type: "b2b_quote_followup_5d",
          actor_email: "cron:scheduled-automation",
          booking_id: opt.id,
          details: { sentAt: nowIso, daysBeforeEvent: Math.round(daysBeforeEvent) }
        });
        quoteFollowupsSent += 1;
      }
    }
  }

  // 2. Transactional J-18 (B2B), J-15 Freeze/PO/Invoice, and J-7 / J-3 / J-1 reminders
  const todayMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const minDateStr = todayMidnight.toISOString().slice(0, 10);
  const maxDate = new Date(todayMidnight.getTime() + 18 * 24 * 3600 * 1000);
  const maxDateStr = maxDate.toISOString().slice(0, 10);

  const { data: upcoming } = await adminClient
    .from("laser_bookings")
    .select("*")
    .in("status", ["confirmed", "pending"])
    .gte("date", minDateStr)
    .lte("date", maxDateStr);

  for (const row of upcoming || []) {
    const p = row.payload || {};
    if (p.gdprAnonymized || p.isCreditNote || !row.email) continue;
    const eventMidnight = new Date(`${row.date}T00:00:00Z`);
    const diffDays = Math.round((eventMidnight.getTime() - todayMidnight.getTime()) / (1000 * 3600 * 24));
    const isB2b = Boolean(p.isCorporate || p.category === "teambuilding" || p.universe === "teambuilding");
    const sentMap = { ...(p.autoRemindersSent || {}) };
    const updatedPayload = { ...p };
    let changed = false;

    // 2a. B2B J-18 automatic confirmation & PO encoding link (Section 5.2 & 5.4)
    if (isB2b && diffDays === 18 && !sentMap.j18) {
      const tok = row.access_token || p.accessToken || "";
      const portalUrl = `${appBaseUrl.replace(/\/$/, "")}/confirm.html?id=${encodeURIComponent(row.id)}${tok ? `&token=${encodeURIComponent(tok)}` : ""}`;
      const ok18 = await sendEmailViaConfiguredGateway(
        row.email,
        row.customer_name || "",
        `J-18 · Confirmez votre nombre de participants & N° PO #${row.id} – Laser Magic`,
        `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
          <h2>Bonjour ${esc(row.customer_name || "")},</h2>
          <p>Votre événement d'entreprise du <strong>${esc(row.date)}</strong> approche (J-18). Le gel contractuel interviendra dans 3 jours (à J-15).</p>
          <p>Merci d'ajuster votre effectif final et d'encoder votre numéro de bon de commande (PO) via le lien sécurisé :</p>
          <p><a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Confirmer participants &amp; N° PO</a></p>
        </div>`
      );
      if (ok18) {
        sentMap.j18 = nowIso;
        changed = true;
        remindersSent += 1;
      }
    }

    // 2b. B2B J-15 headcount freeze & repeated PO encoding reminder (Section 5.2 & 5.4)
    if (isB2b && diffDays <= 15 && diffDays >= 1) {
      if (!updatedPayload.j15FrozenAt) {
        updatedPayload.lockedPlayersAtJ7 = Number(row.players || p.players || 10);
        updatedPayload.j15FrozenAt = nowIso;
        changed = true;
        b2bFreezeCount += 1;
      }
      const needsPo = Boolean(p.invoiceRequested || p.isCorporate) && !String(p.poNumber || "").trim();
      const lastPoMs = sentMap.poLastRemindedAt ? new Date(sentMap.poLastRemindedAt).getTime() : 0;
      const hoursSincePoReminder = (now.getTime() - lastPoMs) / 3600000;
      if (needsPo && (!lastPoMs || hoursSincePoReminder >= 72)) {
        const tok = row.access_token || p.accessToken || "";
        const portalUrl = `${appBaseUrl.replace(/\/$/, "")}/confirm.html?id=${encodeURIComponent(row.id)}${tok ? `&token=${encodeURIComponent(tok)}` : ""}`;
        const okPo = await sendEmailViaConfiguredGateway(
          row.email,
          row.customer_name || "",
          `Rappel N° PO manquant pour facturation #${row.id} – Laser Magic`,
          `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
            <h2>Bonjour ${esc(row.customer_name || "")},</h2>
            <p>Votre dossier <strong>#${esc(row.id)}</strong> du <strong>${esc(row.date)}</strong> attend toujours votre référence de bon de commande (PO) pour l'émission Peppol / PDF.</p>
            <p><a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Encoder mon N° de PO</a></p>
          </div>`
        );
        if (okPo) {
          sentMap.poLastRemindedAt = nowIso;
          changed = true;
          poRemindersSent += 1;
        }
      }
    }

    if (changed) {
      updatedPayload.autoRemindersSent = sentMap;
      await adminClient
        .from("laser_bookings")
        .update({ payload: updatedPayload, updated_at: nowIso })
        .eq("id", row.id);
    }

    if (diffDays !== 7 && diffDays !== 3 && diffDays !== 1) continue;

    const key = `j${diffDays}`;
    if (sentMap[key]) continue;

    const { subject, html } = buildReminderEmail(row, diffDays as 7 | 3 | 1, appBaseUrl);
    const delivered = await sendEmailViaConfiguredGateway(row.email, row.customer_name || "", subject, html);
    if (delivered) {
      sentMap[key] = nowIso;
      await adminClient
        .from("laser_bookings")
        .update({ payload: { ...updatedPayload, autoRemindersSent: sentMap }, updated_at: nowIso })
        .eq("id", row.id);
      await adminClient.from("laser_compliance_audit_logs").insert({
        event_type: `transactional_reminder_${key}`,
        actor_email: "cron:scheduled-automation",
        booking_id: row.id,
        details: { email: row.email, sentAt: nowIso }
      });
      remindersSent += 1;
    }
  }

  // 3. Automated 5-stage overdue unpaid dunning check (J+7, J+14, J+21, J+30, J+45 — Section 5.3 & 5.9)
  const dunningThresholdStr = new Date(todayMidnight.getTime() - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const { data: overdueRows } = await adminClient
    .from("laser_bookings")
    .select("*")
    .in("status", ["confirmed", "completed"])
    .lte("date", dunningThresholdStr);

  const stageThresholds = [7, 14, 21, 30, 45];
  for (const row of overdueRows || []) {
    const p = row.payload || {};
    const balance = Number(row.balance_due ?? p.balanceDue ?? 0);
    if (p.gdprAnonymized || p.isCreditNote || balance <= 0 || !row.email) continue;
    const curStage = Math.max(0, Number(p.dunningStage || 0));
    if (curStage >= 5) continue;
    const eventMidnight = new Date(`${row.date}T00:00:00Z`);
    const daysOverdue = Math.round((todayMidnight.getTime() - eventMidnight.getTime()) / (1000 * 3600 * 24));
    if (daysOverdue < stageThresholds[curStage]) continue;

    const nextStage = curStage + 1;
    const tok = row.access_token || p.accessToken || "";
    const portalUrl = `${appBaseUrl.replace(/\/$/, "")}/confirm.html?id=${encodeURIComponent(row.id)}${tok ? `&token=${encodeURIComponent(tok)}` : ""}`;
    const sentDun = await sendEmailViaConfiguredGateway(
      row.email,
      row.customer_name || "",
      `Rappel de paiement (${nextStage}/5) · Dossier #${row.id} – Laser Magic`,
      `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
        <h2>Bonjour ${esc(row.customer_name || "")},</h2>
        <p>Sauf erreur de notre part, un solde de <strong>${balance.toFixed(2)} €</strong> reste ouvert pour votre événement du <strong>${esc(row.date)}</strong> (#${esc(row.id)}).</p>
        <p>Palier de relance : <strong>${nextStage} / 5 (J+${stageThresholds[curStage]})</strong>. Merci d'effectuer le règlement via virement structuré ou de consulter votre dossier :</p>
        <p><a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Consulter mon dossier</a></p>
      </div>`
    );
    if (sentDun) {
      await adminClient
        .from("laser_bookings")
        .update({ payload: { ...p, dunningStage: nextStage, lastDunningAt: nowIso }, updated_at: nowIso })
        .eq("id", row.id);
      await adminClient.from("laser_compliance_audit_logs").insert({
        event_type: `dunning_stage_${nextStage}`,
        actor_email: "cron:scheduled-automation",
        booking_id: row.id,
        details: { daysOverdue, balanceDue: balance, sentAt: nowIso }
      });
      dunningEscalated += 1;
    }
  }

  // 4. Abandoned cart 1-time Opt-In recovery (only marketingOptIn === true, >2h inactive)
  let abandonedCartsRecovered = 0;
  const { data: cartsRow } = await adminClient
    .from("laser_app_settings")
    .select("value")
    .eq("key", "abandoned_carts")
    .maybeSingle();
  const cartList = Array.isArray(cartsRow?.value) ? cartsRow.value : [];
  let cartUpdated = false;
  for (const cart of cartList) {
    if (!cart || cart.marketingOptIn !== true || cart.recoveredAt || !cart.email) continue;
    const ageMs = cart.updatedAt ? (now.getTime() - new Date(cart.updatedAt).getTime()) : 0;
    if (ageMs < 2 * 3600000) continue;
    const widgetUrl = `${appBaseUrl.replace(/\/$/, "")}/widget.html?lang=${encodeURIComponent(cart.lang || "fr")}&universe=${encodeURIComponent(cart.universe || "birthday")}`;
    const okCart = await sendEmailViaConfiguredGateway(
      cart.email,
      cart.customerName || "",
      "Votre créneau Laser Magic vous attend encore à Vilvoorde",
      `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
        <h2>Bonjour ${esc(cart.customerName || "")},</h2>
        <p>Vous avez commencé une réservation pour le <strong>${esc(cart.date || "prochainement")}</strong> (${Number(cart.playersCount || 10)} joueurs).</p>
        <p>Finalisez votre créneau en ligne en moins de 2 minutes :</p>
        <p><a href="${widgetUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:700;">Reprendre ma réservation</a></p>
      </div>`
    );
    if (okCart) {
      cart.recoveredAt = nowIso;
      cartUpdated = true;
      abandonedCartsRecovered += 1;
    }
  }
  if (cartUpdated) {
    await adminClient.from("laser_app_settings").upsert({ key: "abandoned_carts", value: cartList });
  }

  // 5. L+1 Post-Event Satisfaction & Unconditional Google Review Invite (PDF p. 17)
  let l1ReviewInvitesSent = 0;
  const yesterdayStr = new Date(todayMidnight.getTime() - 24 * 3600 * 1000).toISOString().slice(0, 10);
  const { data: yesterdayBookings } = await adminClient
    .from("laser_bookings")
    .select("*")
    .in("status", ["confirmed", "completed"])
    .eq("date", yesterdayStr);

  for (const yb of yesterdayBookings || []) {
    const p = yb.payload || {};
    if (p.gdprAnonymized || p.isCreditNote || p.jPlus1ReviewSentAt || !yb.email) continue;
    const tok = yb.access_token || p.accessToken || "";
    const portalUrl = `${appBaseUrl.replace(/\/$/, "")}/confirm.html?id=${encodeURIComponent(yb.id)}${tok ? `&token=${encodeURIComponent(tok)}` : ""}`;
    const googleUrl = "https://www.google.com/search?q=Laser+Magic+Vilvoorde+avis";
    const sentRev = await sendEmailViaConfiguredGateway(
      yb.email,
      yb.customer_name || "",
      `Merci pour votre visite hier chez Laser Magic ! (${yb.id})`,
      `<div style="font-family:sans-serif; max-width:600px; margin:0 auto; padding:20px; color:#0f172a;">
        <h2>Merci ${esc(yb.customer_name || "")} !</h2>
        <p>Toute l'équipe de Laser Magic Vilvoorde espère que votre événement du <strong>${esc(yb.date)}</strong> vous a plu.</p>
        <p>Partagez votre note (1 à 5 étoiles) sur votre portail ou directement sur Google :</p>
        <p>
          <a href="${portalUrl}" style="display:inline-block; background:#23457C; color:#ffffff; padding:12px 18px; border-radius:8px; text-decoration:none; font-weight:700; margin-right:8px;">Donner ma note (1-5 ★)</a>
          <a href="${googleUrl}" style="display:inline-block; background:#FFFFFF; color:#23457C; border:1px solid #23457C; padding:11px 18px; border-radius:8px; text-decoration:none; font-weight:700;">Avis Google Maps</a>
        </p>
      </div>`
    );
    if (sentRev) {
      await adminClient
        .from("laser_bookings")
        .update({ payload: { ...p, jPlus1ReviewSentAt: nowIso }, updated_at: nowIso })
        .eq("id", yb.id);
      l1ReviewInvitesSent += 1;
    }
  }

  // 6. Automatic GDPR J+30 Sensitive Minor & Allergy Data Retention Purge (Accounting Ledger Preserved 7-10 yrs CTVA Art. 60)
  let gdprSensitivePurgedCount = 0;
  const retentionCutoffStr = new Date(todayMidnight.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const { data: oldCompleted } = await adminClient
    .from("laser_bookings")
    .select("*")
    .in("status", ["confirmed", "completed"])
    .lt("date", retentionCutoffStr);

  for (const ob of oldCompleted || []) {
    const p = ob.payload || {};
    if (p.gdprAnonymized || p.gdprSensitivePurgedAt) continue;
    const cleanedTeams = p.teams ? { red: [], blue: [] } : p.teams;
    const nextPayload = {
      ...p,
      childName: "",
      childBirthDate: "",
      specialNotes: "",
      dietaryRegimes: { vegetarianCount: 0, halalPercent: 0, allergies: "" },
      teams: cleanedTeams,
      gdprSensitivePurgedAt: nowIso
    };
    await adminClient
      .from("laser_bookings")
      .update({ payload: nextPayload, updated_at: nowIso })
      .eq("id", ob.id);
    await adminClient.from("laser_compliance_audit_logs").insert({
      event_type: "gdpr_retention_purge_j30",
      actor_email: "cron:scheduled-automation",
      booking_id: ob.id,
      details: { eventDate: ob.date, purgedAt: nowIso }
    });
    gdprSensitivePurgedCount += 1;
  }

  return Response.json({ ok: true, expiredCount, quoteFollowupsSent, remindersSent, b2bFreezeCount, poRemindersSent, dunningEscalated, abandonedCartsRecovered, l1ReviewInvitesSent, gdprSensitivePurgedCount, runAt: nowIso });
};
