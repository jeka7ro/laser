// Pure helpers for Read-Only PSD2 Bank Reconciliation (BNP / Ponto) & Mon-Sun Weekly Planning XLSX Sheets

function normalizeCommDigits(str) {
  return String(str || '').replace(/[^0-9]/g, '');
}

/**
 * Extract Belgian structured communications +++xxx/xxxx/xxxxx+++ or 12-digit numeric sequences.
 */
export function extractStructuredComms(text) {
  const s = String(text || '');
  const out = new Set();
  const formatted = s.match(/\+{0,3}\s*\d{3}[/\s-]?\d{4}[/\s-]?\d{5}\s*\+{0,3}/g) || [];
  formatted.forEach(m => {
    const digits = normalizeCommDigits(m);
    if (digits.length === 12) out.add(digits);
  });
  return Array.from(out);
}

/**
 * Strict read-only bank statement matching against active bookings/invoices.
 * - matched: exact 12-digit Modulo 97 structured communication + amount match
 * - needsReview: ambiguous amount/company match pushed to Admin "À vérifier" queue
 * - unmatched: no clear booking link
 */
export function reconcileBankTransactions(transactions = [], bookings = []) {
  const openBookings = (Array.isArray(bookings) ? bookings : []).filter(
    b => b && b.status !== 'cancelled' && !b.isCreditNote && Number(b.balanceDue || 0) > 0
  );

  const matched = [];
  const needsReview = [];
  const unmatched = [];

  (Array.isArray(transactions) ? transactions : []).forEach((tx, idx) => {
    if (!tx || Number(tx.amount || 0) <= 0) return;
    const txId = String(tx.id || `TX-${idx + 1}`);
    const amount = Math.round((Number(tx.amount || 0) + Number.EPSILON) * 100) / 100;
    const text = `${tx.remittanceInfo || ''} ${tx.communication || ''}`;
    const extractedComms = extractStructuredComms(text);
    const counterparty = String(tx.counterparty || tx.creditorName || '').toUpperCase().trim();

    let exactBooking = null;
    for (const d of extractedComms) {
      exactBooking = openBookings.find(b => normalizeCommDigits(b.structuredComm) === d);
      if (exactBooking) break;
    }

    if (exactBooking) {
      const bal = Number(exactBooking.balanceDue || 0);
      const depDue = Number(exactBooking.b2bDepositDue || Math.round(Number(exactBooking.totalAmount || 0) * 0.3 * 100) / 100);
      const exactAmountMatch = Math.abs(bal - amount) <= 0.05 || (depDue > 0 && Math.abs(depDue - amount) <= 0.05);
      if (exactAmountMatch) {
        matched.push({
          txId,
          bookingId: exactBooking.id,
          amount,
          date: tx.date || new Date().toISOString().slice(0, 10),
          structuredComm: exactBooking.structuredComm,
          reason: 'exact_struct_comm'
        });
        return;
      }
      needsReview.push({
        txId,
        amount,
        date: tx.date || '',
        counterparty,
        remittanceInfo: text.trim(),
        suggestedBookingId: exactBooking.id,
        reason: 'struct_comm_amount_diff'
      });
      return;
    }

    // Check fuzzy amount / company name match for Admin "À vérifier" 1-click queue
    const candidate = openBookings.find(b => {
      const bal = Number(b.balanceDue || 0);
      const amtClose = Math.abs(bal - amount) <= 1.0;
      if (!amtClose) return false;
      const tokens = `${b.companyName || ''} ${b.customerName || ''}`
        .toUpperCase()
        .split(/[^A-Z0-9]+/)
        .filter(tok => tok.length >= 4);
      const nameHit = counterparty && tokens.some(tok => counterparty.includes(tok));
      return nameHit || openBookings.filter(x => Math.abs(Number(x.balanceDue || 0) - amount) <= 1.0).length === 1;
    });

    if (candidate) {
      needsReview.push({
        txId,
        amount,
        date: tx.date || '',
        counterparty,
        remittanceInfo: text.trim(),
        suggestedBookingId: candidate.id,
        reason: 'amount_or_counterparty_match'
      });
    } else {
      unmatched.push({
        txId,
        amount,
        date: tx.date || '',
        counterparty,
        remittanceInfo: text.trim()
      });
    }
  });

  return { matched, needsReview, unmatched };
}

/**
 * Build Mon-Sun Weekly Planning OOXML XLSX workbook sheets (Section 7).
 */
export function buildWeeklyPlanningSheets(referenceDateStr, bookings = []) {
  const ref = referenceDateStr ? new Date(`${referenceDateStr}T12:00:00`) : new Date();
  const day = ref.getDay();
  const monOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(ref);
  monday.setDate(ref.getDate() + monOffset);

  const days = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + i);
    days.push(dt.toISOString().slice(0, 10));
  }
  const weekStart = days[0];
  const weekEnd = days[6];

  const weekRows = (Array.isArray(bookings) ? bookings : [])
    .filter(b => b && b.status !== 'cancelled' && b.status !== 'option_expired' && !b.isCreditNote && b.date >= weekStart && b.date <= weekEnd)
    .sort((a, b) => (a.date + (a.timeSlot || '')).localeCompare(b.date + (b.timeSlot || '')));

  const dayNames = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const sheet1Rows = [
    ['Date', 'Jour', 'Créneau', 'Dossier', 'Client / Société', 'Formule', 'Joueurs', 'Table', 'Arène', 'Statut', 'Solde (€)', 'Allergies / Notes']
  ];

  weekRows.forEach(b => {
    const dObj = new Date(`${b.date}T12:00:00`);
    const jLabel = dayNames[dObj.getDay()] || '';
    sheet1Rows.push([
      b.date,
      jLabel,
      b.timeSlot || '-',
      b.id,
      b.companyName || b.customerName || '-',
      b.packageName || b.packageId || '-',
      Number(b.players || 0),
      Number(b.tableNumber || 1),
      String(b.arena || 'jungle').toUpperCase(),
      b.status || 'confirmed',
      Number(b.balanceDue || 0).toFixed(2),
      b.specialNotes || '-'
    ]);
  });

  const pkgCounts = new Map();
  weekRows.forEach(b => {
    const key = b.packageName || b.packageId || 'Standard';
    const cur = pkgCounts.get(key) || { sessions: 0, players: 0 };
    cur.sessions += 1;
    cur.players += Number(b.players || 0);
    pkgCounts.set(key, cur);
  });

  const sheet2Rows = [['Formule / Prestation', 'Sessions semaine', 'Total participants']];
  pkgCounts.forEach((v, k) => {
    sheet2Rows.push([k, v.sessions, v.players]);
  });
  if (sheet2Rows.length === 1) {
    sheet2Rows.push(['Aucune session programmée cette semaine', 0, 0]);
  }

  return [
    { name: 'Planning Semaine', rows: sheet1Rows },
    { name: 'Synthèse Cuisine', rows: sheet2Rows }
  ];
}
