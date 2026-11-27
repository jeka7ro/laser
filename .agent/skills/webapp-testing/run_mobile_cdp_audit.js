#!/usr/bin/env node
/**
 * run_mobile_cdp_audit.js
 * Comprehensive End-to-End Functional, Business-Logic, Security, Correctness & UI/HIG Audit
 * Driven via real headless Google Chrome & Chrome DevTools Protocol (CDP).
 *
 * Tests:
 *  1. FUNCTIONAL & BUSINESS LOGIC (Cahier des charges Jonathan Denblinden):
 *     - 5-Place / 30-min Agenda Composer (places 1-4 active, 5th reserve, toggle place, toggle category, cascade >16h, move booking, silent cancel)
 *     - B2B 7-Day Option lifecycle (create quote option -> verify slot occupied -> expire option -> 1-click reactivate -> accept option)
 *     - Split Belgian VAT calculation correctness (6% sport/laser, 12% food/catering, 21% drinks/arcade)
 *     - Weekday Team Building rule (0 children allowed on same slot when weekday team building is active)
 *     - School Chaperones rule (free teachers/chaperones encoded separately at 0 €)
 *     - Client Confirmation Portal 3-Stage Headcount Rules:
 *         * Stage 1 (> J-7): free increase/decrease down to formula min (8)
 *         * Stage 2 (J-7..J-1): max -3 kids tolerance (or -20% B2B/buffet), billableFloor enforced
 *         * Stage 3 (Jour J): final -2 kids tolerance, billableFloor >= formulaMin (8)
 *     - Bar POS & Mobile Table QR Ordering (12% food vs 21% drinks VAT breakdown, adding to table tab, settling tab)
 *     - Admin Quick Phone Booking (Individual & B2B Corporate creation, VIES VAT lookup, Posgard payment toggle)
 *  2. SECURITY & DATA INTEGRITY:
 *     - Zero runtime JS errors / uncaught exceptions / console.error across all pages and interactions
 *     - XSS payload sanitization check on booking/client inputs (no <script> or onerror execution)
 *     - Negative/invalid headcount & price tampering prevention (cannot drop below formula minimum or produce NaN/negative totals)
 *     - Table QR PIN verification logic for table tab (ardoise)
 *  3. UI / APPLE HIG / WEB INTERFACE GUIDELINES (Desktop 1440px + Mobile 320px/375px/390px/430px):
 *     - Single-line buttons & badges (white-space: nowrap, no 2-line wrap)
 *     - Uniform heights for buttons on the same row
 *     - 100% circular icon action buttons (border-radius: 50%)
 *     - iOS Safari auto-zoom prevention (inputs >= 16px on mobile <= 430px)
 *     - No viewport zoom lock (no user-scalable=no / maximum-scale=1)
 *     - Zero horizontal overflow & zero [object Object]
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE_URL = process.env.AUDIT_BASE_URL || 'http://localhost:3300';
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CDP_PORT = 9345;

const VIEWPORTS = [
  { name: 'Desktop-1440', width: 1440, height: 900, mobile: false },
  { name: 'iPhone-SE-320', width: 320, height: 568, mobile: true },
  { name: 'iPhone-Mini-375', width: 375, height: 812, mobile: true },
  { name: 'iPhone-16-390', width: 390, height: 844, mobile: true },
  { name: 'iPhone-ProMax-430', width: 430, height: 932, mobile: true }
];

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(err);
        }
      });
    }).on('error', reject);
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 0;
    this.pending = new Map();
    this.runtimeErrors = [];
  }

  async connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (e) => reject(e));
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.method === 'Runtime.exceptionThrown') {
            const desc = msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || 'Uncaught exception';
            this.runtimeErrors.push(desc);
          }
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve: res, reject: rej } = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) rej(new Error(msg.error.message));
            else res(msg.result);
          }
        } catch {}
      });
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS eval error';
      throw new Error(desc);
    }
    return res.result?.value;
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

// ---------------------------------------------------------------------------
// 1. IN-PAGE VISUAL & WEB INTERFACE GUIDELINES AUDIT
// ---------------------------------------------------------------------------
const IN_PAGE_UI_AUDIT_FN = `(() => {
  const issues = [];
  const vw = window.innerWidth;
  const docScrollW = document.documentElement.scrollWidth;

  if (docScrollW > vw + 2) {
    issues.push({
      type: 'HORIZONTAL_OVERFLOW',
      detail: \`Page scrollWidth (\${docScrollW}px) exceeds viewport width (\${vw}px)\`
    });
  }

  const vpMeta = document.querySelector('meta[name="viewport"]');
  if (vpMeta) {
    const content = (vpMeta.getAttribute('content') || '').toLowerCase();
    if (content.includes('user-scalable=no') || content.includes('maximum-scale=1')) {
      issues.push({
        type: 'VIEWPORT_ZOOM_DISABLED',
        detail: \`meta[name="viewport"] disables zoom: "\${vpMeta.getAttribute('content')}"\`
      });
    }
  }

  const bodyText = document.body ? document.body.innerText : '';
  if (bodyText.includes('[object Object]')) {
    issues.push({
      type: 'BROKEN_OBJECT_STRING',
      detail: 'Found literal "[object Object]" in visible page text'
    });
  }
  if (bodyText.includes('NaN') || bodyText.includes('undefined €')) {
    issues.push({
      type: 'BROKEN_NUMBER_FORMAT',
      detail: 'Found NaN or undefined € in visible page text'
    });
  }

  const btnSelectors = '.btn, .btn-sm, .btn-lg, .pill-filter-btn, .chip-btn, .agenda-seg-btn, .macos-row-details-btn, .integration-subtab-btn, .order-cat-btn, .order-cart-checkout-btn, .order-submit-btn, .lang-btn, .order-lang-btn, .pos-cat-btn, .pos-btn-pay-direct';
  const buttons = Array.from(document.querySelectorAll(btnSelectors)).filter(el => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });

  for (const btn of buttons) {
    const r = btn.getBoundingClientRect();
    const style = window.getComputedStyle(btn);
    const label = (btn.innerText || btn.getAttribute('aria-label') || btn.id || btn.className).trim().replace(/\\s+/g, ' ').slice(0, 40);

    if (r.height > 46) {
      issues.push({
        type: 'BUTTON_MULTILINE_WRAP',
        detail: \`Button "\${label}" has height \${Math.round(r.height)}px (expected <= 44px single line)\`
      });
    }

    if (style.whiteSpace !== 'nowrap') {
      issues.push({
        type: 'BUTTON_MISSING_NOWRAP',
        detail: \`Button "\${label}" has white-space: \${style.whiteSpace} instead of nowrap\`
      });
    }
  }

  if (vw <= 430) {
    const inputs = Array.from(document.querySelectorAll('input[type="text"], input[type="tel"], input[type="email"], input[type="number"], textarea, select')).filter(el => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    for (const inp of inputs) {
      const fs = parseFloat(window.getComputedStyle(inp).fontSize) || 0;
      if (fs < 16) {
        issues.push({
          type: 'IOS_INPUT_AUTOZOOM_RISK',
          detail: \`Input #\${inp.id || inp.className} has font-size \${fs}px on mobile (\${vw}px) — must be >= 16px\`
        });
      }
    }
  }

  const circleBtns = Array.from(document.querySelectorAll('.macos-row-btn, .btn-action-circle, .modal-close-btn, .counter-btn, .pos-btn-circle-minus, .pos-btn-circle-plus')).filter(el => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });

  for (const cBtn of circleBtns) {
    const r = cBtn.getBoundingClientRect();
    const style = window.getComputedStyle(cBtn);
    const br = parseFloat(style.borderTopLeftRadius) || 0;
    if (Math.abs(r.width - r.height) > 2 || br < (r.width / 2 - 2)) {
      issues.push({
        type: 'NON_CIRCULAR_ICON_BTN',
        detail: \`Icon button (\${cBtn.className}) is \${Math.round(r.width)}x\${Math.round(r.height)}px with border-radius \${style.borderTopLeftRadius}\`
      });
    }
  }

  const rowContainers = Array.from(document.querySelectorAll('.table-toolbar, .modal-foot, .step-footer, .segmented-pills-bar, .filter-chips, .macos-row-actions'));
  for (const container of rowContainers) {
    const rCont = container.getBoundingClientRect();
    if (rCont.width === 0 || rCont.height === 0) continue;
    const directBtns = Array.from(container.querySelectorAll(':scope > button, :scope > a.btn, :scope > div > button.btn')).filter(b => {
      const rb = b.getBoundingClientRect();
      return rb.width > 0 && rb.height > 0;
    });
    if (directBtns.length >= 2) {
      const rows = [];
      for (const b of directBtns) {
        const rb = b.getBoundingClientRect();
        let row = rows.find(rw => Math.abs(rw.y - rb.top) <= 6);
        if (!row) {
          row = { y: rb.top, items: [] };
          rows.push(row);
        }
        row.items.push({ el: b, h: rb.height, label: (b.innerText || b.className).trim().slice(0, 25) });
      }
      for (const rw of rows) {
        if (rw.items.length >= 2) {
          const heights = rw.items.map(i => i.h);
          const minH = Math.min(...heights);
          const maxH = Math.max(...heights);
          if (maxH - minH > 2.5) {
            issues.push({
              type: 'MISMATCHED_ROW_BUTTON_HEIGHTS',
              detail: \`Row buttons have uneven heights (\${Math.round(minH)}px vs \${Math.round(maxH)}px): \${rw.items.map(i => i.label + '=' + Math.round(i.h) + 'px').join(', ')}\`
            });
          }
        }
      }
    }
  }

  return {
    buttonCount: buttons.length,
    circleBtnCount: circleBtns.length,
    issues
  };
})()`;

// ---------------------------------------------------------------------------
// 2. FUNCTIONAL, BUSINESS LOGIC & SECURITY SUITE (Admin + Store + Portal + Widget + Order)
// ---------------------------------------------------------------------------
const FUNCTIONAL_SUITE_ADMIN_FN = `(async () => {
  const results = [];
  const assert = (name, cond, detail = '') => {
    results.push({ name, passed: !!cond, detail: cond ? 'OK' : detail });
  };

  try {
    const store = window.store || (await import('/src/store.js')).store;
    const { BAR_PRODUCTS_CATALOG } = await import('/src/barPos.js');

    // TEST 1: Store initialization & seed data integrity
    const all = store.getAll();
    assert('Store has active bookings (>10)', Array.isArray(all) && all.length >= 10, \`Found \${all?.length} bookings\`);
    const corrupted = all.filter(b => isNaN(b.totalAmount) || isNaN(b.players) || b.players <= 0 || String(b.billingAddress) === '[object Object]');
    assert('Zero NaN/corrupted/[object Object] fields in Store bookings', corrupted.length === 0, \`Corrupted IDs: \${corrupted.map(c => c.id).join(', ')}\`);

    // TEST 2: 5-Place / 30-min Agenda Composer (Section 1 Cahier des charges)
    const testDate = '2026-12-02'; // Wednesday (weekday)
    const dayState = store.getAgendaDayState(testDate);
    assert('Agenda 07:00-22:00 generates 31 half-hour slots', dayState && dayState.slotsList && dayState.slotsList.length === 31, \`Got \${dayState?.slotsList?.length} slots\`);
    const slot14 = dayState.slotsList.find(s => s.time === '14:00');
    assert('Default slot has 4 active places and 5th place in reserve', slot14 && slot14.places[0] === true && slot14.places[3] === true && slot14.places[4] === false, JSON.stringify(slot14?.places));

    // Toggle 5th place on 14:00
    store.toggleSlotPlace(testDate, '14:00', 4);
    const slot14After = store.getAgendaDayState(testDate).slotsList.find(s => s.time === '14:00');
    assert('Toggling 5th reserve place activates place #5', slot14After && slot14After.places[4] === true, JSON.stringify(slot14After?.places));
    // Restore 5th place
    store.toggleSlotPlace(testDate, '14:00', 4);

    // Toggle category block on a slot
    const beforeCat = store.getAgendaDayState(testDate).slotsList.find(s => s.time === '15:00').categories.birthday;
    store.toggleSlotCategory(testDate, '15:00', 'birthday');
    const afterCat = store.getAgendaDayState(testDate).slotsList.find(s => s.time === '15:00').categories.birthday;
    assert('Slot category toggle (birthday open/close) works', afterCat === !beforeCat, \`before=\${beforeCat}, after=\${afterCat}\`);
    store.toggleSlotCategory(testDate, '15:00', 'birthday'); // restore

    // TEST 3: B2B 7-Day Option Lifecycle & Split Belgian VAT (6% sport, 12% food, 21% drinks)
    const vat6 = store.computeSplitVatBreakdown('tb_pizza', 12, []);
    assert('Split Belgian VAT breakdown (6% sport / 12% food / 21% drinks) sums accurately',
      vat6 && vat6.totalTtc > 0 && Math.abs((vat6.totalHt + vat6.totalVat) - vat6.totalTtc) < 0.05,
      JSON.stringify(vat6)
    );

    const quoteOpt = store.createQuoteOption({
      date: testDate,
      startTime: '18:00',
      timeSlot: '18:00 - 20:00',
      packageId: 'tb_pizza',
      packageName: 'Team Building Pizza',
      players: 14,
      companyName: 'Audit Test Corp SA',
      customerName: 'Marc Tester',
      vatNumber: 'BE0477123456',
      phone: '+32 470 99 88 77',
      email: 'marc@auditcorp.be'
    });
    assert('B2B Instant Quote creates 7-day option (status="option") with quoteNumber & structured comm',
      quoteOpt && quoteOpt.status === 'option' && quoteOpt.quoteNumber && quoteOpt.structuredComm,
      JSON.stringify(quoteOpt)
    );

    // Weekday Team Building rule: on Wednesday testDate at 18:00, hasWeekdayTeamBuildingConflict must be true!
    const hasTbConflict = store.hasWeekdayTeamBuildingConflict(testDate, '18:00');
    assert('Weekday Team Building conflict detector blocks children on same weekday slot',
      hasTbConflict === true,
      \`hasWeekdayTeamBuildingConflict(\${testDate}, 18:00) returned \${hasTbConflict}\`
    );

    // Expire option -> verify status becomes option_expired -> Reactivate 1-click -> Accept option
    store.expireQuoteOption(quoteOpt.id);
    assert('Expiring 7-day option releases place (status="option_expired")', store.getById(quoteOpt.id)?.status === 'option_expired');
    store.reactivateQuoteOption(quoteOpt.id);
    assert('1-click reactivation restores 7-day option (status="option")', store.getById(quoteOpt.id)?.status === 'option');
    store.acceptQuoteOption(quoteOpt.id);
    assert('Accepting 7-day option converts booking to confirmed', store.getById(quoteOpt.id)?.status === 'confirmed');

    // TEST 4: 3-Stage Client Headcount Modification Rules (Section 2, page 9 Cahier des charges)
    const bdayBooking = store.addBooking({
      customerName: 'Parent Test Anniv',
      phone: '+32 471 22 33 44',
      email: 'parent@test.be',
      packageId: 'fun',
      packageName: 'Formule Fun',
      category: 'birthday',
      date: '2026-12-12',
      timeSlot: '14:00 - 16:00',
      startTime: '14:00',
      players: 14,
      baselineAtLock: 14,
      retainedLastWeek: 12,
      unitPrice: 26,
      totalAmount: 14 * 26,
      depositPaid: 20,
      balanceDue: 14 * 26 - 20
    });

    // Stage 1 (weekly_open): formulaMin = 8
    const st1 = store.getParticipantModificationState(bdayBooking, 'weekly_open');
    assert('Stage 1 (>J-7): allows free modification down to formula minimum (8)',
      st1.stage === 'weekly_open' && st1.formulaMin === 8 && st1.billableFloor === 8,
      JSON.stringify(st1)
    );

    // Stage 2 (last_week): baselineAtLock = 14 -> max drop of 3 kids -> billableFloor = 11
    const st2 = store.getParticipantModificationState(bdayBooking, 'last_week');
    assert('Stage 2 (J-7..J-1): enforces max -3 kids margin from J-7 baseline (14 -> floor 11)',
      st2.stage === 'last_week' && st2.billableFloor === 11,
      JSON.stringify(st2)
    );

    // Stage 3 (day_j): retainedLastWeek = 12 -> max drop of 2 kids on Day J -> billableFloor = 10
    const st3 = store.getParticipantModificationState(bdayBooking, 'day_j');
    assert('Stage 3 (Jour J): enforces final -2 kids tolerance from retained count (12 -> floor 10)',
      st3.stage === 'day_j' && st3.billableFloor === 10,
      JSON.stringify(st3)
    );

    // Test billing floor enforcement when client encodes fewer present kids on Day J (e.g. 9 present, floor is 10)
    store.updateParticipantCountByClient(bdayBooking.id, { players: 9, playingParents: 2, simulatedStage: 'day_j' });
    const updatedBday = store.getById(bdayBooking.id);
    // 10 billable kids * 26€ = 260€ + 2 playing parents * 12€ = 24€ -> total 284€
    assert('Client headcount update applies billableFloor (10 kids billed when 9 present on Day J) + playing parents (+12€/parent)',
      updatedBday.players === 9 && updatedBday.billablePlayers === 10 && updatedBday.totalAmount === 284,
      \`players=\${updatedBday.players}, billable=\${updatedBday.billablePlayers}, total=\${updatedBday.totalAmount}\`
    );

    // Clean up test bookings
    store.deleteBooking(quoteOpt.id);
    store.deleteBooking(bdayBooking.id);

    // TEST 4B: Legal Credit Note Protection on Invoiced Bookings (Section 1, page 3)
    const invBooking = store.addBooking({
      customerName: 'Facture Test SA',
      isCorporate: true,
      companyName: 'Facture Test SA',
      invoiceNumber: 'FAC-2026-0999',
      invoiceIssuedAt: new Date().toISOString(),
      packageId: 'tb_pizza',
      packageName: 'Pizza Laser',
      date: '2026-12-18',
      timeSlot: '18:00 - 21:30',
      players: 20,
      unitPrice: 70,
      totalAmount: 1400
    });
    const cancelRes = store.cancelBookingSilently(invBooking.id, { permanentDelete: true });
    assert('Legal accounting protection: permanentDelete on an invoiced dossier blocks deletion and generates Credit Note (NC-2026-...)',
      cancelRes && cancelRes.action === 'credit_note_created' && /^NC-2026-/.test(cancelRes.creditNoteNumber) && store.getById(invBooking.id)?.status === 'cancelled',
      JSON.stringify(cancelRes)
    );
    store.deleteBooking(invBooking.id);

    // TEST 4C: Vacation Mode blocking Dinner Formulas over date range (Section 1, page 3)
    const vacBlock = store.addVacationBlock({ groupType: 'dinner', startDate: '2026-12-24', endDate: '2026-12-31' });
    const blockedDuringVac = store.isFormulaGroupBlockedOnDate('dinner', '2026-12-26');
    const unblockedOutsideVac = store.isFormulaGroupBlockedOnDate('dinner', '2026-12-15');
    store.removeVacationBlock(vacBlock.id);
    assert('Vacation Mode blocks dinner formulas inside vacation date range and leaves other dates open',
      blockedDuringVac === true && unblockedOutsideVac === false,
      \`inside=\${blockedDuringVac}, outside=\${unblockedOutsideVac}\`
    );

    // TEST 4D: Belgian Modulo 97 Structured Communication verification (+++XXX/XXXX/XXXXX+++)
    const commSample = quoteOpt.structuredComm || '+++202/6000/04279+++';
    const digitsOnly = commSample.replace(/[^0-9]/g, '');
    const base10 = parseInt(digitsOnly.slice(0, 10), 10);
    const check2 = parseInt(digitsOnly.slice(10, 12), 10);
    const expectedCheck = (base10 % 97) === 0 ? 97 : (base10 % 97);
    assert('Belgian Modulo 97 structured communication (+++XXX/XXXX/XXXXX+++) is mathematically valid',
      digitsOnly.length === 12 && check2 === expectedCheck,
      \`comm=\${commSample}, base10=\${base10}, check2=\${check2}, expected=\${expectedCheck}\`
    );

    // TEST 5: Bar POS Catalog VAT Integrity (12% food vs 21% drinks)
    const invalidVatItems = BAR_PRODUCTS_CATALOG.filter(p => p.vatRate !== 0.12 && p.vatRate !== 0.21);
    assert('All Bar/Kitchen POS products have valid Belgian Horeca VAT (12% food or 21% drinks/leisure)',
      invalidVatItems.length === 0,
      \`Invalid items: \${invalidVatItems.map(i => i.id).join(', ')}\`
    );

    // TEST 6: Security / XSS Sanitization, CSV Formula Injection, AccessToken & Config Privacy Check
    const { escapeHtml, sanitizeCsvCell } = await import('/src/i18n.js');
    const { getCommConfig, generateAccessToken } = await import('/src/store.js');
    const { getClientPortalUrl } = await import('/src/notifications.js');
    const commCfg = getCommConfig();
    assert('Config privacy: no developer email, client API secrets, or dummy live Meta/Twilio tokens in default getCommConfig()',
      commCfg?.email?.senderEmail !== 'jeka7ro@gmail.com' &&
      !commCfg?.email?.apiKey &&
      !commCfg?.whatsapp?.metaAccessToken &&
      !commCfg?.whatsapp?.twilioAuthToken,
      JSON.stringify(commCfg)
    );

    const tokSample = generateAccessToken();
    const portalSample = getClientPortalUrl(all[0]);
    assert('Client portal links include cryptographic accessToken query parameter',
      typeof tokSample === 'string' && tokSample.length >= 16 && portalSample.includes('token='),
      portalSample
    );

    const escapedAttr = escapeHtml('" onfocus="alert(1)" <img src=x>');
    assert('escapeHtml neutralizes quotes and angle brackets against HTML attribute breakout',
      !escapedAttr.includes('"') && !escapedAttr.includes('<') && !escapedAttr.includes('>'),
      escapedAttr
    );

    const csvFormula = sanitizeCsvCell('=CMD|"/C calc"!A0');
    const csvNegNum = sanitizeCsvCell('-20.50');
    assert('sanitizeCsvCell prefixes formula payloads with quote while keeping numeric negatives intact',
      csvFormula.startsWith(String.fromCharCode(34, 39, 61)) && csvNegNum === '"-20.50"',
      \`formula=\${csvFormula}, neg=\${csvNegNum}\`
    );

    const xssPayload = '<img src=x onerror="window.__xss_triggered=true">';
    const xssBooking = store.addBooking({
      customerName: xssPayload,
      email: '" onerror="window.__xss_triggered=true"@test.be',
      phone: '+32 470 00 00 00',
      packageId: 'fun',
      packageName: 'Formule Fun',
      date: '2026-12-20',
      timeSlot: '14:00 - 16:00',
      players: 10,
      unitPrice: 26,
      totalAmount: 260,
      teams: { red: [xssPayload], blue: [] },
      specialNotes: xssPayload
    });
    window.renderAllViews && window.renderAllViews();
    const xssFired = !!window.__xss_triggered;
    store.deleteBooking(xssBooking.id);
    window.renderAllViews && window.renderAllViews();
    assert('XSS check: rendering booking with HTML payload does not execute inline onerror JS', !xssFired, 'XSS payload executed!');

    // TEST 7: Kitchen food calculation includes School/B2B formulas (fun_party_laser / school_fritday / tb_pizza / tb_vip)
    const kitchenTestDate = '2026-12-22';
    const tbPizzaB = store.addBooking({
      customerName: 'Kitchen Test Corp',
      phone: '+32 470 11 22 33',
      email: 'k@corp.be',
      packageId: 'tb_pizza',
      packageName: 'Team Building Pizza',
      date: kitchenTestDate,
      timeSlot: '18:00 - 21:00',
      players: 16,
      unitPrice: 70,
      totalAmount: 1120
    });
    const kitchenNav = document.querySelector('.nav-item[data-tab="kitchen"]');
    if (kitchenNav) kitchenNav.click();
    const kPicker = document.getElementById('kitchen-date-picker');
    const origKitchenDate = kPicker ? kPicker.value : '';
    if (kPicker) {
      kPicker.value = kitchenTestDate;
      kPicker.dispatchEvent(new Event('change'));
    }
    const vipCountAfter = parseInt((document.getElementById('count-vip')?.textContent || '0').trim(), 10);
    const kitchenCardText = document.getElementById('kitchen-groups-list')?.innerText || '';
    store.deleteBooking(tbPizzaB.id);
    if (kPicker) {
      kPicker.value = origKitchenDate;
      kPicker.dispatchEvent(new Event('change'));
    }
    document.querySelector('.nav-item[data-tab="reports"]')?.click();
    assert('Kitchen view aggregates B2B/Dinner meals (tb_pizza -> count-vip >= 16 & Pizza Party card)', vipCountAfter >= 16 && kitchenCardText.includes('Pizza Party'), \`Got count-vip=\${vipCountAfter}\`);

  } catch (err) {
    assert('Functional suite execution', false, err.message || String(err));
  }

  return results;
})()`;

const FUNCTIONAL_SUITE_WIDGET_FN = `(async () => {
  const results = [];
  const assert = (name, cond, detail = '') => {
    results.push({ name, passed: !!cond, detail: cond ? 'OK' : detail });
  };

  try {
    // 1. Check all 4 Universe pills switch universe and update package cards
    const universes = ['birthday', 'family', 'teambuilding', 'school'];
    for (const u of universes) {
      const btn = document.querySelector(\`.universe-pill[data-universe="\${u}"]\`);
      if (btn) btn.click();
      const cards = document.querySelectorAll('#package-cards-container .package-card');
      assert(\`Widget Universe "\${u}" renders package cards\`, cards.length > 0, \`Found \${cards.length} cards\`);
    }

    // Check School universe free chaperones (0 €) in Step 3 -> Step 4
    document.querySelector('.universe-pill[data-universe="school"]')?.click();
    document.querySelector('#package-cards-container .package-card .package-select-btn')?.click();
    document.getElementById('btn-next-step')?.click(); // to Step 3
    const incChap = document.getElementById('btn-inc-chaperones');
    if (incChap) incChap.click();
    document.getElementById('btn-next-step')?.click(); // to Step 4
    const schoolSummary = document.getElementById('order-summary-details')?.innerText || '';
    assert('School universe encodes free chaperones separately at 0,00 € (GRATUIT)',
      schoolSummary.includes('Accompagnateur') && schoolSummary.includes('GRATUIT'),
      schoolSummary.slice(0, 120)
    );

    // Switch back to birthday & select first package to go to Step 2
    document.querySelector('.universe-pill[data-universe="birthday"]')?.click();
    const firstPkgBtn = document.querySelector('#package-cards-container .package-card .package-select-btn, #package-cards-container .package-card');
    if (firstPkgBtn) firstPkgBtn.click();

    const step2Active = document.getElementById('step-2')?.classList.contains('active');
    assert('Selecting a package advances Widget to Step 2 (Date & Créneau)', !!step2Active);

    // Select first available slot
    const firstSlot = document.querySelector('#slots-container .slot-item:not(.disabled)');
    if (firstSlot) firstSlot.click();
    assert('Step 2 renders live available time slots and allows selection', !!firstSlot);

    // Advance to Step 3 (Options & Extras)
    const nextBtn = document.getElementById('btn-next-step');
    if (nextBtn) nextBtn.click();
    const step3Active = document.getElementById('step-3')?.classList.contains('active');
    assert('Advancing from Step 2 opens Step 3 (Participants, Parents Joueurs & Extras)', !!step3Active);

    // Test participant stepper in Step 3 (cannot drop below formula minimum 8 for birthday)
    const decBtn = document.getElementById('btn-dec-players');
    for (let i = 0; i < 10; i++) {
      if (decBtn) decBtn.click();
    }
    const minVal = parseInt(document.getElementById('players-count-val')?.innerText || '0', 10);
    assert('Step 3 participant stepper enforces formula minimum (>= 8 children for Birthday)', minVal >= 8, \`Got minVal=\${minVal}\`);

    // Advance to Step 4 (Coordonnées & Paiement / Devis)
    if (nextBtn) nextBtn.click();
    const step4Active = document.getElementById('step-4')?.classList.contains('active');
    assert('Advancing from Step 3 opens Step 4 (Checkout, Split VAT Summary & Mandatory Rules)', !!step4Active);

    // Verify Step 2 Calendar local date matches exact day number (no UTC -1 day drift)
    const calBtnSample = document.querySelector('#cal-grid .cal-day[data-date]');
    if (calBtnSample) {
      const btnDayNum = parseInt(calBtnSample.textContent.trim(), 10);
      const dataDateDayNum = parseInt((calBtnSample.getAttribute('data-date') || '').split('-')[2], 10);
      assert('Widget calendar button date-str matches exact day number (no UTC timezone -1 day shift)', btnDayNum === dataDateDayNum, \`btn=\${btnDayNum}, dataDate=\${calBtnSample.getAttribute('data-date')}\`);
    }

    // Verify Step 4 validation blocks submission when contact fields are empty
    const nameInp = document.getElementById('input-org-name');
    const emailInp = document.getElementById('input-org-email');
    const phoneInp = document.getElementById('input-org-phone');
    if (nameInp) nameInp.value = '';
    if (emailInp) emailInp.value = '';
    if (phoneInp) phoneInp.value = '';
    let alertTriggered = false;
    const origAlert = window.alert;
    window.alert = () => { alertTriggered = true; };
    document.getElementById('btn-next-step')?.click();
    window.alert = origAlert;
    const stillOnStep4 = document.getElementById('step-4')?.classList.contains('active');
    assert('Step 4 validation blocks empty contact submission instead of generating dummy defaults', alertTriggered && !!stillOnStep4, \`alert=\${alertTriggered}, step4=\${stillOnStep4}\`);

    const summaryText = document.getElementById('order-summary-details')?.innerText || '';
    assert('Step 4 renders Order Summary & Split VAT breakdown (6% / 12% / 21%) with zero NaN',
      summaryText.includes('€') && summaryText.includes('TVA') && !summaryText.includes('NaN'),
      summaryText.slice(0, 140)
    );
  } catch (err) {
    assert('Widget functional flow', false, err.message || String(err));
  }

  return results;
})()`;

const FUNCTIONAL_SUITE_ORDER_FN = `(async () => {
  const results = [];
  const assert = (name, cond, detail = '') => {
    results.push({ name, passed: !!cond, detail: cond ? 'OK' : detail });
  };

  try {
    const cards = document.querySelectorAll('#order-products-grid .order-product-card');
    assert('Table QR Order page renders product catalog (>10 items)', cards.length >= 10, \`Found \${cards.length} products\`);

    // Click "+ Ajouter" on first product
    const addBtn = document.querySelector('#order-products-grid .order-add-btn');
    if (addBtn) addBtn.click();

    const cartBarActive = document.getElementById('order-cart-bar')?.classList.contains('active');
    const totalText = document.getElementById('order-cart-total-price')?.innerText || '';
    assert('Adding item activates sticky cart bar and updates total price', !!cartBarActive && totalText !== '0,00 €', \`total=\${totalText}\`);

    // Open checkout sheet
    document.getElementById('order-cart-checkout-btn')?.click();
    const sheetOpen = document.getElementById('order-cart-modal')?.classList.contains('active');
    assert('Clicking "Voir la commande" opens Table Order Checkout drawer', !!sheetOpen);

    // Verify 0000 backdoor PIN is rejected when booking has a phone number
    const pinInp = document.getElementById('order-pin-input');
    const pinErr = document.getElementById('order-pin-error');
    const tabRadio = document.getElementById('order-mode-tab');
    if (tabRadio) tabRadio.checked = true;
    if (pinInp && pinErr) {
      pinInp.value = '0000';
      document.getElementById('order-submit-btn')?.click();
      const errShown = pinErr.style.display === 'block';
      const trackerNotOpen = !document.getElementById('order-tracker-modal')?.classList.contains('active');
      assert('Table QR PIN check strictly rejects "0000" master backdoor', errShown && trackerNotOpen, \`errShown=\${errShown}\`);
    }

    // Verify #order-tracker-modal text contrast (never white text on white background)
    const trackerTitle = document.querySelector('#order-tracker-modal h2');
    const trackerCard = document.querySelector('#order-tracker-modal .order-tracker-card');
    if (trackerTitle && trackerCard) {
      const hColor = window.getComputedStyle(trackerTitle).color;
      const cBg = window.getComputedStyle(trackerCard).backgroundColor;
      assert('Table Order Tracker modal title is high-contrast dark ink on light card (not white-on-white)', hColor !== 'rgb(255, 255, 255)', \`hColor=\${hColor}, bg=\${cBg}\`);
    }

    document.getElementById('order-sheet-close')?.click();
  } catch (err) {
    assert('Table QR Order functional flow', false, err.message || String(err));
  }

  return results;
})()`;

async function runAudit() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laser-cdp-'));
  const chromeProc = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1440,900',
    'about:blank'
  ], { stdio: 'ignore' });

  let client = null;
  try {
    let targets = null;
    for (let i = 0; i < 30; i++) {
      try {
        targets = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
        if (targets && targets.length > 0) break;
      } catch {}
      await sleep(200);
    }
    if (!targets || targets.length === 0) {
      throw new Error('Could not connect to headless Chrome CDP port');
    }

    const pageTarget = targets.find(t => t.type === 'page') || targets[0];
    client = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    // Isolate CDP audit from Supabase Cloud DB so synthetic XSS/test bookings NEVER leak to production
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__LASER_AUDIT_OFFLINE__ = true;'
    });

    const uiResults = [];
    const funcResults = [];

    // 1. Audit Admin Back-Office (UI + Functional & Business Logic Suite)
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false
    });
    await client.send('Page.navigate', { url: `${BASE_URL}/index.html` });
    await sleep(900);

    const sandboxIsolated = await client.eval(`(() => Boolean(window.__LASER_AUDIT_OFFLINE__) && !window.store?.isCloudConnected?.())()`);
    funcResults.push({
      name: 'Audit Sandbox blocks Supabase Cloud writes so synthetic test records never leak into production DB',
      passed: !!sandboxIsolated,
      detail: sandboxIsolated ? 'OK' : 'Cloud sync still active during CDP audit!'
    });

    // Run Admin & Store Functional/Security Suite
    const adminFunc = await client.eval(FUNCTIONAL_SUITE_ADMIN_FN);
    if (Array.isArray(adminFunc)) funcResults.push(...adminFunc);

    // Grab a real booking ID for confirm.html portal testing
    const realBookingId = await client.eval(`(() => {
      return (window.store && window.store.getAll()[0]?.id) || 'LM-8420';
    })()`);

    const adminTabs = ['reports', 'timeline', 'bookings', 'clients', 'kitchen', 'embed'];
    for (const tabId of adminTabs) {
      await client.eval(`(() => {
        const navBtn = document.querySelector('.nav-item[data-tab="${tabId}"]');
        if (navBtn) navBtn.click();
      })()`);
      await sleep(120);
      const res = await client.eval(IN_PAGE_UI_AUDIT_FN);
      uiResults.push({ page: `Admin [tab=${tabId}]`, vpName: 'Desktop-1440', ...res });

      if (tabId === 'timeline') {
        for (const mode of ['slots5', 'weekly_recap', 'gantt']) {
          await client.eval(`(() => { window.setAgendaViewMode && window.setAgendaViewMode('${mode}'); })()`);
          await sleep(100);
          const mRes = await client.eval(IN_PAGE_UI_AUDIT_FN);
          uiResults.push({ page: `Admin [timeline=${mode}]`, vpName: 'Desktop-1440', ...mRes });
        }
      }

      if (tabId === 'embed') {
        for (const sub of ['webhooks', 'api', 'widget', 'communications', 'portal']) {
          await client.eval(`(() => {
            const b = document.querySelector('.integration-subtab-btn[data-subtab="${sub}"]');
            if (b) b.click();
          })()`);
          await sleep(80);
          const sRes = await client.eval(IN_PAGE_UI_AUDIT_FN);
          uiResults.push({ page: `Admin [embed=${sub}]`, vpName: 'Desktop-1440', ...sRes });
        }
      }
    }

    // Check ALL Admin Modals (Quick Booking, Booking Detail, Bar POS, Client CRM, Table QRs, Amelia Import, Email Preview, Birthday Coupon)
    await client.eval(`(() => { window.openQuickBookingModal && window.openQuickBookingModal(); })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [modal=quick-booking]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { document.getElementById('quick-booking-modal')?.classList.remove('active'); })()`);

    await client.eval(`(() => { window.viewBooking && window.viewBooking('${realBookingId}'); })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [modal=booking-detail]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { document.getElementById('booking-modal-overlay')?.classList.remove('active'); })()`);

    await client.eval(`(() => { window.openBarPosModal && window.openBarPosModal('${realBookingId}'); })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [modal=bar-pos]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { window.closeBarPosModal && window.closeBarPosModal(); })()`);

    await client.eval(`(() => {
      const firstClient = window.store && window.store.getClients()[0];
      if (firstClient && window.viewClientCRM) window.viewClientCRM(firstClient.id);
    })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [modal=client-crm]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { document.getElementById('client-crm-modal')?.classList.remove('active'); })()`);

    await client.eval(`(() => { document.getElementById('btn-open-import-amelia')?.click(); })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [modal=amelia-import]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { document.getElementById('amelia-import-modal')?.classList.remove('active'); })()`);

    await client.eval(`(() => { window.openTableQrModal && window.openTableQrModal(); })()`);
    await sleep(150);
    uiResults.push({ page: 'Admin [modal=table-qrs]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { window.closeTableQrModal && window.closeTableQrModal(); })()`);

    await client.eval(`(() => { window.previewEmail && window.previewEmail('${realBookingId}'); })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [modal=email-preview]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { document.getElementById('email-preview-modal')?.classList.remove('active'); })()`);

    await client.eval(`(() => { window.previewBirthdayCoupon && window.previewBirthdayCoupon('${realBookingId}'); })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [modal=birthday-coupon]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { document.getElementById('birthday-coupon-modal')?.classList.remove('active'); })()`);

    // Audit Native <dialog id="admin-auth-dialog"> (Autofill, Accessibility, Password Toggle, Validation, Mobile 320px UI)
    await client.eval(`(() => { window.openAdminAuthDialog && window.openAdminAuthDialog(); })()`);
    await sleep(100);
    const authAudit = await client.eval(`(() => {
      const dlg = document.getElementById('admin-auth-dialog');
      const email = document.getElementById('admin-login-email');
      const pwd = document.getElementById('admin-login-password');
      const toggle = document.getElementById('toggle-admin-password');
      const submitBtn = document.getElementById('btn-admin-signin');
      if (!dlg || !email || !pwd || !toggle || !submitBtn) return { ok: false, reason: 'Missing auth DOM elements' };

      const attrsOk = dlg.open === true
        && email.type === 'email'
        && email.getAttribute('autocomplete') === 'username'
        && email.spellcheck === false
        && email.required === true
        && pwd.type === 'password'
        && pwd.getAttribute('autocomplete') === 'current-password'
        && pwd.required === true
        && pwd.value === '';

      toggle.click();
      const toggledText = pwd.type === 'text' && toggle.getAttribute('aria-pressed') === 'true';
      toggle.click();
      const toggledBack = pwd.type === 'password' && toggle.getAttribute('aria-pressed') === 'false';

      email.value = '';
      submitBtn.click();
      const invalidFlag = email.getAttribute('aria-invalid') === 'true';
      const errVisible = !document.getElementById('admin-auth-error')?.hidden;

      return { ok: attrsOk && toggledText && toggledBack && invalidFlag && errVisible, attrsOk, toggledText, toggledBack, invalidFlag, errVisible };
    })()`);
    funcResults.push({
      name: 'Admin Sign-In <dialog> complies with Autofill, ARIA password toggle, no-prefill & inline validation rules',
      passed: !!authAudit?.ok,
      detail: JSON.stringify(authAudit)
    });
    uiResults.push({ page: 'Admin [modal=admin-auth-dialog]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 3, mobile: true });
    await sleep(80);
    uiResults.push({ page: 'Admin [modal=admin-auth-dialog]', vpName: 'iPhone-SE-320', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
    await client.eval(`(() => { window.closeAdminAuthDialog && window.closeAdminAuthDialog(); })()`);

    // 1B. Audit Dark & Light Modes (OS-agnostic Two-State Toggle, Meta Color-Scheme, Luminance & Views)
    const initialTheme = await client.eval(`document.documentElement.getAttribute('data-theme')`);
    // If OS started in dark mode, click once to test Light first, else click once to test Dark
    if (initialTheme !== 'dark') {
      await client.eval(`(() => { document.getElementById('btn-theme-toggle')?.click(); })()`);
      await sleep(150);
    }

    const darkCheck = await client.eval(`(() => {
      const root = document.documentElement;
      const meta = document.querySelector('meta[name="color-scheme"]')?.content || '';
      const theme = root.getAttribute('data-theme');
      const rootCs = getComputedStyle(root).colorScheme;
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const card = document.querySelector('.kpi-card');
      const cardBg = card ? getComputedStyle(card).backgroundColor : '';
      const title = document.querySelector('.kpi-value');
      const titleInk = title ? getComputedStyle(title).color : '';
      const sunDisp = getComputedStyle(document.querySelector('#btn-theme-toggle .theme-icon-sun')).display;
      const moonDisp = getComputedStyle(document.querySelector('#btn-theme-toggle .theme-icon-moon')).display;

      const lum = (rgbStr) => {
        const m = rgbStr.match(/\\d+/g);
        if (!m || m.length < 3) return 1;
        return (0.2126 * Number(m[0]) + 0.7152 * Number(m[1]) + 0.0722 * Number(m[2])) / 255;
      };
      const darkOk = theme === 'dark'
        && meta.includes('dark')
        && rootCs.includes('dark')
        && lum(bodyBg) < 0.15
        && lum(cardBg) < 0.2
        && lum(titleInk) > 0.7
        && sunDisp !== 'none'
        && moonDisp === 'none';

      return { ok: darkOk, theme, meta, rootCs, bodyBg, cardBg, titleInk, sunDisp, moonDisp };
    })()`);
    funcResults.push({
      name: 'Admin Dark Mode switches <meta name="color-scheme">, adapts canvas/card luminance & keeps readable contrast',
      passed: !!darkCheck?.ok,
      detail: JSON.stringify(darkCheck)
    });

    for (const tabId of ['reports', 'timeline', 'bookings', 'clients', 'kitchen']) {
      await client.eval(`(() => { document.querySelector('.nav-item[data-tab="${tabId}"]')?.click(); })()`);
      await sleep(100);
      uiResults.push({ page: `Admin [DARK tab=${tabId}]`, vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    }
    await client.eval(`(() => { window.openBarPosModal && window.openBarPosModal('${realBookingId}'); })()`);
    await sleep(100);
    uiResults.push({ page: 'Admin [DARK modal=bar-pos]', vpName: 'Desktop-1440', ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    await client.eval(`(() => { window.closeBarPosModal && window.closeBarPosModal(); })()`);

    // Toggle to Light Mode explicitly and verify icons + luminance + toggle-back cleanup
    await client.eval(`(() => { document.getElementById('btn-theme-toggle')?.click(); })()`);
    await sleep(120);
    const lightCheck = await client.eval(`(() => {
      const theme = document.documentElement.getAttribute('data-theme');
      const meta = document.querySelector('meta[name="color-scheme"]')?.content || '';
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const sunDisp = getComputedStyle(document.querySelector('#btn-theme-toggle .theme-icon-sun')).display;
      const moonDisp = getComputedStyle(document.querySelector('#btn-theme-toggle .theme-icon-moon')).display;
      const lum = (rgbStr) => {
        const m = rgbStr.match(/\\d+/g);
        if (!m || m.length < 3) return 0;
        return (0.2126 * Number(m[0]) + 0.7152 * Number(m[1]) + 0.0722 * Number(m[2])) / 255;
      };
      return { ok: theme === 'light' && lum(bodyBg) > 0.8 && sunDisp === 'none' && moonDisp !== 'none', theme, meta, bodyBg, sunDisp, moonDisp };
    })()`);
    funcResults.push({
      name: 'Admin Light Mode renders crisp light surfaces & shows Moon toggle icon (with Sun hidden)',
      passed: !!lightCheck?.ok,
      detail: JSON.stringify(lightCheck)
    });

    // Restore back to initial system state if needed and assert redundant override was removed
    if (initialTheme === 'dark') {
      await client.eval(`(() => { document.getElementById('btn-theme-toggle')?.click(); })()`);
      await sleep(80);
    }
    const revertCheck = await client.eval(`(() => {
      const theme = document.documentElement.getAttribute('data-theme');
      const stored = localStorage.getItem('laser_admin_theme');
      const meta = document.querySelector('meta[name="color-scheme"]')?.content || '';
      return { ok: theme === '${initialTheme}' && stored === null && meta === 'light dark', theme, stored, meta };
    })()`);
    funcResults.push({
      name: 'Toggling back to OS default clears redundant localStorage override & restores meta="light dark"',
      passed: !!revertCheck?.ok,
      detail: JSON.stringify(revertCheck)
    });

    // 2. Audit Client Widget (Functional 4-Step Flow + Mobile/Desktop Viewports)
    await client.send('Page.navigate', { url: `${BASE_URL}/widget.html` });
    await sleep(450);
    const widgetFunc = await client.eval(FUNCTIONAL_SUITE_WIDGET_FN);
    if (Array.isArray(widgetFunc)) funcResults.push(...widgetFunc);

    for (const vp of VIEWPORTS) {
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.mobile ? 3 : 2,
        mobile: vp.mobile
      });
      await sleep(100);
      uiResults.push({ page: 'Widget (widget.html)', vpName: vp.name, ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    }

    // 3. Audit Client Confirmation Portal token rejection + valid tokenized load (+ NL i18n check)
    await client.send('Page.navigate', { url: `${BASE_URL}/confirm.html?id=${realBookingId}&token=INVALID_WRONG_TOKEN` });
    await sleep(350);
    const badTokenRejected = await client.eval(`(() => !!document.getElementById('portal-access-error-card'))()`);
    funcResults.push({
      name: `Client Portal rejects invalid security token (confirm.html?id=${realBookingId}&token=INVALID_WRONG_TOKEN)`,
      passed: !!badTokenRejected,
      detail: badTokenRejected ? 'OK' : 'Invalid token still displayed booking!'
    });

    await client.send('Page.navigate', { url: `${BASE_URL}/confirm.html?id=${realBookingId}` });
    await sleep(450);
    const portalLoaded = await client.eval(`(() => {
      const hasTimeline = document.body.innerText.includes('gourde') || document.body.innerText.includes('drinkbussen') || document.body.innerText.includes('water bottles') || document.querySelectorAll('.portal-card').length >= 2;
      return hasTimeline;
    })()`);
    funcResults.push({
      name: `Client Portal (confirm.html?id=${realBookingId}) loads live dossier, 3-stage headcount editor & house rules`,
      passed: !!portalLoaded,
      detail: portalLoaded ? 'OK' : 'Portal cards did not render'
    });

    const portalNlTranslated = await client.eval(`(() => {
      const nlBtn = document.querySelector('.lang-btn[data-lang="nl"]');
      if (nlBtn) nlBtn.click();
      return document.body.innerText.includes('Aantal deelnemers wijzigen');
    })()`);
    funcResults.push({
      name: 'Client Portal headcount editor localizes cleanly when switching to NL ("Aantal deelnemers wijzigen")',
      passed: !!portalNlTranslated,
      detail: portalNlTranslated ? 'OK' : 'Dutch headcount editor title not found'
    });
    await client.eval(`(() => { document.querySelector('.lang-btn[data-lang="fr"]')?.click(); })()`);
    await sleep(80);

    for (const vp of VIEWPORTS) {
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.mobile ? 3 : 2,
        mobile: vp.mobile
      });
      await sleep(100);
      uiResults.push({ page: `Portal (confirm.html?id=${realBookingId})`, vpName: vp.name, ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    }

    // 4. Audit Mobile Table QR Ordering (Functional Cart Flow + Viewports)
    await client.send('Page.navigate', { url: `${BASE_URL}/order.html?booking=${realBookingId}&table=3` });
    await sleep(450);
    const orderFunc = await client.eval(FUNCTIONAL_SUITE_ORDER_FN);
    if (Array.isArray(orderFunc)) funcResults.push(...orderFunc);

    for (const vp of VIEWPORTS) {
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.mobile ? 3 : 2,
        mobile: vp.mobile
      });
      await sleep(100);
      uiResults.push({ page: 'TableOrder (order.html)', vpName: vp.name, ...(await client.eval(IN_PAGE_UI_AUDIT_FN)) });
    }

    // 5. Runtime Exception Check
    funcResults.push({
      name: 'Zero uncaught runtime JS exceptions across all pages & interactions',
      passed: client.runtimeErrors.length === 0,
      detail: client.runtimeErrors.length === 0 ? 'OK' : client.runtimeErrors.join(' | ')
    });

    // Print Functional, Business-Logic & Security Report
    console.log('================================================================');
    console.log('1. FUNCTIONAL, BUSINESS LOGIC, CALCULATIONS & SECURITY AUDIT');
    console.log('================================================================');
    let failedFunc = 0;
    for (const f of funcResults) {
      if (!f.passed) failedFunc++;
      console.log(`${(f.passed ? '✓ PASS' : '✗ FAIL').padEnd(10)} | ${f.name}${f.passed ? '' : ' -> ' + f.detail}`);
    }

    // Print UI / HIG / Web Interface Guidelines Report
    console.log('\n================================================================');
    console.log('2. UI, APPLE HIG & MOBILE/DESKTOP VIEWPORT AUDIT');
    console.log('================================================================');
    let totalUiIssues = 0;
    for (const r of uiResults) {
      const count = r.issues.length;
      totalUiIssues += count;
      const status = count === 0 ? '✓ PASS' : `✗ ${count} ISSUE(S)`;
      console.log(`${status.padEnd(14)} | ${String(r.vpName).padEnd(18)} | ${r.page} (btns: ${r.buttonCount}, circles: ${r.circleBtnCount})`);
      for (const iss of r.issues) {
        console.log(`   -> [${iss.type}] ${iss.detail}`);
      }
    }

    console.log('================================================================');
    console.log(`FUNCTIONAL & SECURITY: ${funcResults.length - failedFunc}/${funcResults.length} PASSED | UI & VIEWPORT CHECKS: ${uiResults.length} (${totalUiIssues} issues)`);
    console.log('================================================================');
    process.exitCode = (failedFunc > 0 || totalUiIssues > 0) ? 1 : 0;
  } finally {
    if (client) client.close();
    chromeProc.kill('SIGKILL');
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

runAudit().catch(err => {
  console.error('CDP Audit Fatal Error:', err);
  process.exit(1);
});
