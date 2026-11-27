// Laser Magic (KDS Vilvoorde BV) — Belgian VAT Invoice, Credit Note (AR n°1 Art. 5),
// Mandatory B2B Peppol BIS Billing 3.0 (UBL 2.1 XML), Free Invoices & Accounting Export Engine

import { BELGIAN_COMPANY_LEGAL, getLegalConfig, normalizeLegalLang } from './legalConfig.js';
import { formatMoney, escapeHtml, sanitizeCsvCell } from './i18n.js';
import { downloadPdfDocument, downloadMultiSheetXlsx } from './officeExport.js';

function round2(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

function xmlEscape(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function extractBelgianEnterpriseDigits(vatOrBce) {
  const clean = String(vatOrBce || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.startsWith('BE') && /^[0-9]{9,10}$/.test(clean.slice(2))) {
    return clean.slice(2).padStart(10, '0');
  }
  if (/^[0-9]{9,10}$/.test(clean)) {
    return clean.padStart(10, '0');
  }
  return '';
}

export function buildCustomerPeppolEndpoint(vatNumber, enterpriseNumber = '') {
  const cleanVat = String(vatNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const beDigits = extractBelgianEnterpriseDigits(enterpriseNumber || cleanVat);
  if (beDigits) {
    return { schemeID: '0208', id: beDigits, countryCode: 'BE', vatId: cleanVat || `BE${beDigits}` };
  }
  if (cleanVat.startsWith('NL')) return { schemeID: '9944', id: cleanVat, countryCode: 'NL', vatId: cleanVat };
  if (cleanVat.startsWith('FR')) return { schemeID: '9957', id: cleanVat, countryCode: 'FR', vatId: cleanVat };
  if (cleanVat.startsWith('LU')) return { schemeID: '9938', id: cleanVat, countryCode: 'LU', vatId: cleanVat };
  if (cleanVat.startsWith('DE')) return { schemeID: '9930', id: cleanVat, countryCode: 'DE', vatId: cleanVat };
  const country = /^[A-Z]{2}/.test(cleanVat) ? cleanVat.slice(0, 2) : 'BE';
  return { schemeID: '9925', id: cleanVat || 'B2B-UNKNOWN', countryCode: country, vatId: cleanVat };
}

/**
 * Computes line-by-line HTVA / VAT / TVAC totals grouped strictly by Belgian VAT rate (0, 6, 12, 21)
 */
export function computeBelgianDocumentTaxSummary(lines = [], voucherDeductionTvac = 0) {
  const buckets = new Map();
  [21, 12, 6, 0].forEach(r => buckets.set(r, { rate: r, ht: 0, vat: 0, tvac: 0 }));

  const normalizedLines = lines.map((line, index) => {
    const qty = Number(line.qty ?? 1) || 1;
    const rate = Number(line.vatRate ?? 21);
    const unitTvac = Number(line.unitPriceTvac ?? line.unitPrice ?? 0);
    const totalTvac = round2(line.totalTvac ?? (qty * unitTvac));
    const totalHt = round2(totalTvac / (1 + rate / 100));
    const totalVat = round2(totalTvac - totalHt);
    const unitHt = qty !== 0 ? round2(unitTvac / (1 + rate / 100)) : 0;

    if (!buckets.has(rate)) {
      buckets.set(rate, { rate, ht: 0, vat: 0, tvac: 0 });
    }
    const b = buckets.get(rate);
    b.ht = round2(b.ht + totalHt);
    b.vat = round2(b.vat + totalVat);
    b.tvac = round2(b.tvac + totalTvac);

    return {
      lineNumber: index + 1,
      description: String(line.description || line.name || 'Prestation Laser Magic'),
      qty,
      unitCode: line.unitCode || 'EA',
      vatRate: rate,
      unitPriceTvac: round2(unitTvac),
      unitPriceHt: unitHt,
      lineTotalHt: totalHt,
      lineTotalVat: totalVat,
      lineTotalTvac: totalTvac
    };
  });

  // Note: Belgian Multi-Purpose Voucher (MPV / BON-...) deduction reduces payable amount
  // when redeemed without distorting item VAT unless treated as a direct price discount.
  // If treated as VAT-adjusted discount proportional to lines, adjust proportionally so HTVA + TVA === Payable:
  let voucherApplied = round2(Math.max(0, Number(voucherDeductionTvac || 0)));
  const rawGrandTvac = round2(Array.from(buckets.values()).reduce((s, b) => s + b.tvac, 0));

  if (voucherApplied > 0 && rawGrandTvac > 0) {
    const cappedVoucher = Math.min(voucherApplied, Math.abs(rawGrandTvac));
    const discountRatio = cappedVoucher / Math.abs(rawGrandTvac);
    const sign = rawGrandTvac < 0 ? -1 : 1;

    Array.from(buckets.values()).forEach(b => {
      if (Math.abs(b.tvac) > 0) {
        const shareTvac = round2(Math.abs(b.tvac) * discountRatio) * sign;
        b.tvac = round2(b.tvac - shareTvac);
        b.ht = round2(b.tvac / (1 + b.rate / 100));
        b.vat = round2(b.tvac - b.ht);
      }
    });

    normalizedLines.push({
      lineNumber: normalizedLines.length + 1,
      description: `Remise / Déduction Bon Cadeau (prorata TVA)`,
      qty: 1,
      unitCode: 'EA',
      vatRate: 21,
      unitPriceTvac: round2(-cappedVoucher * sign),
      unitPriceHt: round2((-cappedVoucher * sign) / 1.21),
      lineTotalHt: round2(-cappedVoucher * sign),
      lineTotalVat: 0,
      lineTotalTvac: round2(-cappedVoucher * sign),
      isVoucherDiscountLine: true
    });
  }

  const activeBuckets = Array.from(buckets.values()).filter(b => Math.abs(b.tvac) > 0 || b.rate === 0 && lines.some(l => Number(l.vatRate) === 0));
  const totalHt = round2(Array.from(buckets.values()).reduce((s, b) => s + b.ht, 0));
  const totalVat = round2(Array.from(buckets.values()).reduce((s, b) => s + b.vat, 0));
  const totalTvac = round2(Array.from(buckets.values()).reduce((s, b) => s + b.tvac, 0));

  return {
    lines: normalizedLines,
    buckets: activeBuckets.sort((a, b) => b.rate - a.rate),
    totalHt,
    totalVat,
    totalTvac
  };
}

/**
 * Splits a Laser Magic package booking into legal VAT lines (6% Games, 12% Food, 21% Drinks) + addons
 */
export function buildFiscalDocumentFromBooking(booking, {
  docType = 'invoice', // 'invoice' | 'credit_note' | 'quote'
  docNumber = '',
  relatedInvoiceNumber = '',
  vatSplit = null,
  customLines = null
} = {}) {
  const isCredit = docType === 'credit_note';
  const sign = isCredit ? -1 : 1;

  const billablePlayers = Number(booking.billablePlayers || booking.players || 8);
  const unitPrice = Number(booking.unitPrice || 26);
  const pkgSubtotal = round2(booking.subtotal || (billablePlayers * unitPrice));
  const pkgName = booking.packageName || 'Formule Laser Magic';

  let rawLines = [];
  if (Array.isArray(customLines) && customLines.length > 0) {
    rawLines = customLines.map(l => ({
      description: l.description,
      qty: Number(l.qty || 1),
      unitPriceTvac: round2(Number(l.unitPriceTvac || l.unitPrice || 0) * sign),
      totalTvac: round2(Number(l.qty || 1) * Number(l.unitPriceTvac || l.unitPrice || 0) * sign),
      vatRate: Number(l.vatRate ?? 21)
    }));
  } else {
    // Package split using vatSplit if present, else standard split derived from vatBreakdown or 6% default
    const split = vatSplit || booking.vatSplit || null;
    if (split && (split.games6 || split.food12 || split.drinks21)) {
      const unitSum = Number(split.games6 || 0) + Number(split.food12 || 0) + Number(split.drinks21 || 0);
      const scale = unitSum > 0 ? (unitPrice / unitSum) : 1;
      if (split.games6 > 0) {
        const u6 = round2(split.games6 * scale * sign);
        rawLines.push({
          description: `${pkgName} — Part Jeux & Activités Laser`,
          qty: billablePlayers,
          unitPriceTvac: u6,
          totalTvac: round2(billablePlayers * u6),
          vatRate: 6
        });
      }
      if (split.food12 > 0) {
        const u12 = round2(split.food12 * scale * sign);
        rawLines.push({
          description: `${pkgName} — Part Restauration sur place`,
          qty: billablePlayers,
          unitPriceTvac: u12,
          totalTvac: round2(billablePlayers * u12),
          vatRate: 12
        });
      }
      if (split.drinks21 > 0) {
        const u21 = round2(split.drinks21 * scale * sign);
        rawLines.push({
          description: `${pkgName} — Part Boissons & Encadrement`,
          qty: billablePlayers,
          unitPriceTvac: u21,
          totalTvac: round2(billablePlayers * u21),
          vatRate: 21
        });
      }
    } else if (booking.vatBreakdown && booking.vatBreakdown.totalTvac > 0) {
      // Derive proportions from saved vatBreakdown if package was composite
      const vb = booking.vatBreakdown;
      if (vb.rate6?.tvac > 0) {
        rawLines.push({
          description: `${pkgName} — Activités & Jeux (TVA 6%)`,
          qty: 1,
          unitPriceTvac: round2(vb.rate6.tvac * sign),
          totalTvac: round2(vb.rate6.tvac * sign),
          vatRate: 6
        });
      }
      if (vb.rate12?.tvac > 0) {
        rawLines.push({
          description: `${pkgName} — Restauration sur place (TVA 12%)`,
          qty: 1,
          unitPriceTvac: round2(vb.rate12.tvac * sign),
          totalTvac: round2(vb.rate12.tvac * sign),
          vatRate: 12
        });
      }
      if (vb.rate21?.tvac > 0) {
        rawLines.push({
          description: `${pkgName} — Boissons & Extras (TVA 21%)`,
          qty: 1,
          unitPriceTvac: round2(vb.rate21.tvac * sign),
          totalTvac: round2(vb.rate21.tvac * sign),
          vatRate: 21
        });
      }
    } else {
      rawLines.push({
        description: `${pkgName} (${billablePlayers} participants)`,
        qty: billablePlayers,
        unitPriceTvac: round2(unitPrice * sign),
        totalTvac: round2(pkgSubtotal * sign),
        vatRate: 6
      });
    }

    // Add-ons (only if we didn't already consume full breakdown from vatBreakdown with addons merged)
    const usedBreakdownTotals = !split && booking.vatBreakdown && booking.vatBreakdown.totalTvac > 0;
    if (!usedBreakdownTotals && Array.isArray(booking.addons)) {
      booking.addons.forEach(a => {
        const qty = Number(a.qty || 1);
        const total = round2(Number(a.total ?? (qty * Number(a.unitPrice || 0))) * sign);
        const u = qty > 0 ? round2(total / qty) : total;
        rawLines.push({
          description: `Option : ${a.name}`,
          qty,
          unitPriceTvac: u,
          totalTvac: total,
          vatRate: Number(a.vatRate ?? (a.id === 'cake' ? 12 : (['extra_laser', 'extra_minigolf', 'castle', 'playing_parents', 'quiz_karaoke'].includes(a.id) ? 6 : 21)))
        });
      });
    }

    // Bar Tab Items (POS / Table QR)
    if (Array.isArray(booking.barTabOrders)) {
      booking.barTabOrders.forEach(order => {
        (order.items || []).forEach(it => {
          const qty = Number(it.qty || 1);
          const tot = round2(Number(it.total ?? it.subtotal ?? (qty * Number(it.unitPrice || it.price || 0))) * sign);
          const rate = String(it.category || '').startsWith('food') ? 12 : 21;
          rawLines.push({
            description: `Bar / Table : ${it.name}`,
            qty,
            unitPriceTvac: qty > 0 ? round2(tot / qty) : tot,
            totalTvac: tot,
            vatRate: rate
          });
        });
      });
    }
  }

  const voucherDeduction = Number(booking.voucherDeduction || 0);
  const taxSummary = computeBelgianDocumentTaxSummary(rawLines, isCredit ? 0 : voucherDeduction);

  const issueDateIso = (
    (isCredit ? booking.creditNoteIssuedAt : booking.invoiceIssuedAt) ||
    new Date().toISOString()
  ).slice(0, 10);

  const serviceDateIso = (booking.date || issueDateIso).slice(0, 10);
  // Due date = before event date (or +15 days max for invoices issued close to event)
  const dueDateObj = new Date(`${issueDateIso}T12:00:00`);
  dueDateObj.setDate(dueDateObj.getDate() + 14);
  const dueDateIso = dueDateObj.toISOString().slice(0, 10);

  const depositPaid = isCredit ? 0 : round2(Number(booking.depositPaid || 0));
  const payableAmount = isCredit
    ? taxSummary.totalTvac
    : round2(Math.max(0, taxSummary.totalTvac - depositPaid));

  const customerAddr = typeof booking.billingAddress === 'object' && booking.billingAddress
    ? (booking.billingAddress.formatted || [booking.billingAddress.street, booking.billingAddress.postalCode, booking.billingAddress.city].filter(Boolean).join(', '))
    : (booking.billingAddress && booking.billingAddress !== '[object Object]' ? booking.billingAddress : '');

  return {
    docType, // 'invoice' | 'credit_note' | 'quote'
    docNumber: docNumber || (isCredit ? (booking.creditNoteNumber || '') : (booking.invoiceNumber || '')),
    relatedInvoiceNumber: relatedInvoiceNumber || (isCredit ? (booking.invoiceNumber || '') : ''),
    bookingId: booking.id || '',
    issueDate: issueDateIso,
    serviceDate: serviceDateIso,
    dueDate: dueDateIso,
    structuredComm: booking.structuredComm || '',
    poNumber: booking.poNumber || '',
    budgetLimitedNoExtras: Boolean(booking.budgetLimitedNoExtras),
    vatVerificationProof: booking.vatVerificationProof || null,
    depositPaid,
    payableAmount,
    isCorporate: Boolean(booking.isCorporate || booking.vatNumber),
    customer: {
      name: booking.companyName || booking.customerName || 'Client Laser Magic',
      contactName: booking.customerName || '',
      email: booking.email || '',
      vatNumber: booking.vatNumber || '',
      enterpriseNumber: booking.enterpriseNumber || extractBelgianEnterpriseDigits(booking.vatNumber),
      address: customerAddr || 'Belgique',
      street: booking.billingAddress?.street || (customerAddr.split(',')[0] || customerAddr || 'Adresse à préciser'),
      postalCode: booking.billingAddress?.postalCode || '',
      city: booking.billingAddress?.city || '',
      countryCode: extractBelgianEnterpriseDigits(booking.vatNumber) ? 'BE' : (String(booking.vatNumber || '').slice(0, 2).toUpperCase() || 'BE')
    },
    lines: taxSummary.lines,
    vatBuckets: taxSummary.buckets,
    totalHt: taxSummary.totalHt,
    totalVat: taxSummary.totalVat,
    totalTvac: taxSummary.totalTvac
  };
}

/**
 * Generates compliant Peppol BIS Billing 3.0 UBL 2.1 XML (Invoice 380 or CreditNote 381)
 * Belgian mandatory B2B format since 01/01/2026 (schemeID="0208" BCE/KBO).
 */
export function generatePeppolUblXml(docData) {
  const isCredit = docData.docType === 'credit_note';
  const rootTag = isCredit ? 'CreditNote' : 'Invoice';
  const rootNs = isCredit
    ? 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'
    : 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';
  const qtyTag = isCredit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity';
  const lineTag = isCredit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine';

  const sup = BELGIAN_COMPANY_LEGAL;
  const cust = docData.customer || {};
  const custEndpoint = buildCustomerPeppolEndpoint(cust.vatNumber, cust.enterpriseNumber);

  // Ensure positive absolute line values for CreditNote per EN 16931 convention
  const factor = isCredit ? -1 : 1;
  const abs = (n) => Math.abs(round2(n * (isCredit && Number(n) < 0 ? 1 : factor))).toFixed(2);
  const posNum = (n) => Math.abs(round2(n)).toFixed(2);

  // Clean UBL totals: re-sum net positive lines excluding any negative unless invoice line
  const xmlLines = docData.lines.filter(l => !l.isVoucherDiscountLine).map((l, idx) => {
    const rate = Number(l.vatRate ?? 21);
    const taxCatId = rate === 0 ? 'Z' : 'S';
    const qtyVal = Math.abs(Number(l.qty || 1));
    const lineExt = posNum(l.lineTotalHt);
    const unitHt = posNum(l.unitPriceHt);

    return `  <${lineTag}>
    <cbc:ID>${idx + 1}</cbc:ID>
    <${qtyTag} unitCode="${xmlEscape(l.unitCode || 'EA')}">${qtyVal}</${qtyTag}>
    <cbc:LineExtensionAmount currencyID="EUR">${lineExt}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${xmlEscape(l.description)}</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${taxCatId}</cbc:ID>
        <cbc:Percent>${rate.toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="EUR">${unitHt}</cbc:PriceAmount>
    </cac:Price>
  </${lineTag}>`;
  }).join('\n');

  const linesHtSum = round2(docData.lines.filter(l => !l.isVoucherDiscountLine).reduce((s, l) => s + Math.abs(l.lineTotalHt), 0));
  const docTotalVat = Math.abs(round2(docData.totalVat));
  const docTotalTvac = round2(linesHtSum + docTotalVat);
  const payable = isCredit ? docTotalTvac : Math.max(0, round2(docTotalTvac - (docData.depositPaid || 0)));

  const taxSubtotalsXml = docData.vatBuckets.map(b => {
    const catId = b.rate === 0 ? 'Z' : 'S';
    return `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">${posNum(b.ht)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">${posNum(b.vat)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${catId}</cbc:ID>
        <cbc:Percent>${Number(b.rate).toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`;
  }).join('\n');

  const billingRefXml = (isCredit && docData.relatedInvoiceNumber)
    ? `  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${xmlEscape(docData.relatedInvoiceNumber)}</cbc:ID>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>\n`
    : '';

  const orderRefXml = docData.poNumber
    ? `  <cac:OrderReference>
    <cbc:ID>${xmlEscape(docData.poNumber)}</cbc:ID>
  </cac:OrderReference>\n`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<${rootTag} xmlns="${rootNs}"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:ProfileID>
  <cbc:ID>${xmlEscape(docData.docNumber || `LM-${docData.bookingId}`)}</cbc:ID>
  <cbc:IssueDate>${xmlEscape(docData.issueDate)}</cbc:IssueDate>
${!isCredit ? `  <cbc:DueDate>${xmlEscape(docData.dueDate)}</cbc:DueDate>\n` : ''}  <cbc:${isCredit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'}>${isCredit ? '381' : '380'}</cbc:${isCredit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'}>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>${xmlEscape(docData.poNumber || docData.bookingId || 'LASERMAGIC')}</cbc:BuyerReference>
  <cac:InvoicePeriod>
    <cbc:StartDate>${xmlEscape(docData.serviceDate)}</cbc:StartDate>
    <cbc:EndDate>${xmlEscape(docData.serviceDate)}</cbc:EndDate>
  </cac:InvoicePeriod>
${orderRefXml}${billingRefXml}  <cac:AccountingSupplierParty>
    <cac:Party>
      <cbc:EndpointID schemeID="${sup.peppolSchemeEnterprise}">${sup.bceDigits}</cbc:EndpointID>
      <cac:PartyIdentification>
        <cbc:ID schemeID="${sup.peppolSchemeEnterprise}">${sup.bceDigits}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyName>
        <cbc:Name>${xmlEscape(sup.legalName)}</cbc:Name>
      </cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${xmlEscape(sup.registeredStreet)}</cbc:StreetName>
        <cbc:CityName>${xmlEscape(sup.registeredCity)}</cbc:CityName>
        <cbc:PostalZone>${xmlEscape(sup.registeredPostalCode)}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${sup.registeredCountryCode}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${sup.vatNumber}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEscape(sup.legalName)}</cbc:RegistrationName>
        <cbc:CompanyID schemeID="${sup.peppolSchemeEnterprise}">${sup.bceDigits}</cbc:CompanyID>
      </cac:PartyLegalEntity>
      <cac:Contact>
        <cbc:Telephone>${xmlEscape(sup.phone)}</cbc:Telephone>
        <cbc:ElectronicMail>${xmlEscape(sup.email)}</cbc:ElectronicMail>
      </cac:Contact>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cbc:EndpointID schemeID="${xmlEscape(custEndpoint.schemeID)}">${xmlEscape(custEndpoint.id)}</cbc:EndpointID>
      <cac:PartyName>
        <cbc:Name>${xmlEscape(cust.name || 'Client B2B')}</cbc:Name>
      </cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${xmlEscape(cust.street || cust.address || 'Adresse non renseignée')}</cbc:StreetName>
        <cbc:CityName>${xmlEscape(cust.city || 'Bruxelles')}</cbc:CityName>
        <cbc:PostalZone>${xmlEscape(cust.postalCode || '1000')}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${xmlEscape(custEndpoint.countryCode || 'BE')}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
${cust.vatNumber ? `      <cac:PartyTaxScheme>
        <cbc:CompanyID>${xmlEscape(cust.vatNumber.replace(/[^A-Z0-9]/gi, '').toUpperCase())}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>\n` : ''}      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEscape(cust.name || 'Client B2B')}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
${!isCredit && docData.structuredComm ? `  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>
    <cbc:PaymentID>${xmlEscape(docData.structuredComm)}</cbc:PaymentID>
  </cac:PaymentMeans>\n` : ''}  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">${docTotalVat.toFixed(2)}</cbc:TaxAmount>
${taxSubtotalsXml}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">${linesHtSum.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">${linesHtSum.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">${docTotalTvac.toFixed(2)}</cbc:TaxInclusiveAmount>
${!isCredit && docData.depositPaid > 0 ? `    <cbc:PrepaidAmount currencyID="EUR">${posNum(docData.depositPaid)}</cbc:PrepaidAmount>\n` : ''}    <cbc:PayableAmount currencyID="EUR">${payable.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${xmlLines}
</${rootTag}>
`;
}

export function downloadPeppolUblXml(docData) {
  const xml = generatePeppolUblXml(docData);
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeNum = String(docData.docNumber || docData.bookingId || 'document').replace(/[^A-Za-z0-9_-]/g, '_');
  a.href = url;
  a.download = `Peppol_BIS_3_${safeNum}.xml`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return xml;
}

/**
 * Generates an AR n°1 Art. 5 Belgium-compliant printable HTML Invoice or Credit Note
 */
export function buildBelgianFiscalDocumentHtml(docData, lang = 'fr') {
  const l = normalizeLegalLang(lang);
  const isCredit = docData.docType === 'credit_note';
  const sup = BELGIAN_COMPANY_LEGAL;
  const cust = docData.customer || {};

  const labels = {
    fr: {
      docTitle: isCredit ? 'NOTE DE CRÉDIT LÉGALE' : 'FACTURE OFFICIELLE',
      docNum: isCredit ? 'Note de crédit N°' : 'Facture N°',
      relInv: 'Annule et crédite la facture N°',
      issueDate: 'Date d\'émission',
      serviceDate: 'Date de prestation',
      dueDate: 'Échéance de paiement',
      poRef: 'N° Bon de commande (PO)',
      supplier: 'Prestataire (Fournisseur)',
      customer: 'Client / Facturé à',
      desc: 'Nature des prestations / Articles',
      qty: 'Qté',
      vatRate: 'TVA',
      puHt: 'P.U. HTVA',
      totHt: 'Total HTVA',
      totTvac: 'Total TVAC',
      vatSummary: 'Ventilation Légale de la TVA (Belgique)',
      vatBase: 'Base imposable HTVA',
      vatAmt: 'Montant TVA',
      depositDed: 'Acompte déjà réglé',
      payable: isCredit ? 'Montant crédité TVAC' : 'Solde net à payer TVAC',
      structComm: 'Communication structurée',
      legalNotice: isCredit
        ? 'Note de crédit établie conformément à l\'Art. 5 de l\'AR n°1 TVA belge. Archivage légal 7–10 ans (Art. 60 CTVA / Art. III.86 CDE).'
        : 'Conditions légales B2B : facture payable avant l\'événement / à l\'échéance indiquée. Conformément à la loi belge du 2 août 2002 concernant la lutte contre le retard de paiement, tout retard entraîne de plein droit des intérêts moratoires légaux et une indemnité forfaitaire de 40 € minimum. Format structuré Peppol BIS Billing 3.0 (ID 0208:0632827109). Conservation obligatoire 7–10 ans.'
    },
    nl: {
      docTitle: isCredit ? 'WETTELIJKE CREDITNOTA' : 'OFFICIËLE FACTUUR',
      docNum: isCredit ? 'Creditnota Nr.' : 'Factuur Nr.',
      relInv: 'Annuleert en crediteert factuur Nr.',
      issueDate: 'Factuurdatum',
      serviceDate: 'Prestatiedatum',
      dueDate: 'Vervaldatum',
      poRef: 'Bestelbon (PO)',
      supplier: 'Leverancier',
      customer: 'Klant',
      desc: 'Omschrijving van de prestaties',
      qty: 'Aantal',
      vatRate: 'Btw',
      puHt: 'Eenh. excl. btw',
      totHt: 'Totaal excl. btw',
      totTvac: 'Totaal incl. btw',
      vatSummary: 'Wettelijke Btw-uitsplitsing (België)',
      vatBase: 'Maatstaf van heffing (excl. btw)',
      vatAmt: 'Btw-bedrag',
      depositDed: 'Reeds betaald voorschot',
      payable: isCredit ? 'Gecrediteerd bedrag incl. btw' : 'Te betalen saldo incl. btw',
      structComm: 'Gestructureerde mededeling',
      legalNotice: isCredit
        ? 'Creditnota opgesteld conform Art. 5 KB nr. 1 btw. Wettelijke bewaarplicht 7–10 jaar (Art. 60 W.BTW / Art. III.86 WER).'
        : 'Wettelijke B2B-voorwaarden: te betalen vóór vervaldatum. Bij laattijdige betaling zijn van rechtswege verwijlintresten en een forfaitaire vergoeding van min. 40 € verschuldigd (Wet 02/08/2002). Peppol BIS Billing 3.0 (ID 0208:0632827109).'
    },
    en: {
      docTitle: isCredit ? 'OFFICIAL CREDIT NOTE' : 'OFFICIAL TAX INVOICE',
      docNum: isCredit ? 'Credit Note No.' : 'Invoice No.',
      relInv: 'Cancels & credits Invoice No.',
      issueDate: 'Issue date',
      serviceDate: 'Supply date',
      dueDate: 'Due date',
      poRef: 'Purchase Order (PO)',
      supplier: 'Supplier',
      customer: 'Customer',
      desc: 'Description of goods & services',
      qty: 'Qty',
      vatRate: 'VAT',
      puHt: 'Unit Excl. VAT',
      totHt: 'Total Excl. VAT',
      totTvac: 'Total Incl. VAT',
      vatSummary: 'Belgian Statutory VAT Breakdown',
      vatBase: 'Taxable Base (Excl. VAT)',
      vatAmt: 'VAT Amount',
      depositDed: 'Deposit already paid',
      payable: isCredit ? 'Credited Amount Incl. VAT' : 'Net Payable Incl. VAT',
      structComm: 'Structured reference',
      legalNotice: isCredit
        ? 'Credit note issued under Art. 5 Belgian Royal Decree No. 1 VAT. Statutory archive 7–10 years.'
        : 'B2B Late Payment Terms (Belgian Act of 2 Aug 2002): statutory interest + minimum €40 fixed collection fee apply automatically after due date. Peppol BIS Billing 3.0 compliant (ID 0208:0632827109).'
    }
  }[l];

  const rowsHtml = docData.lines.map(line => `
    <tr>
      <td>${escapeHtml(line.description)}</td>
      <td style="text-align:center;">${line.qty}</td>
      <td style="text-align:center;">${line.vatRate}%</td>
      <td style="text-align:right; font-variant-numeric:tabular-nums;">${formatMoney(line.unitPriceHt)}</td>
      <td style="text-align:right; font-variant-numeric:tabular-nums;">${formatMoney(line.lineTotalHt)}</td>
      <td style="text-align:right; font-weight:700; font-variant-numeric:tabular-nums;">${formatMoney(line.lineTotalTvac)}</td>
    </tr>
  `).join('');

  const vatRowsHtml = docData.vatBuckets.map(b => `
    <tr>
      <td><strong>${b.rate} %</strong></td>
      <td style="text-align:right; font-variant-numeric:tabular-nums;">${formatMoney(b.ht)}</td>
      <td style="text-align:right; font-variant-numeric:tabular-nums;">${formatMoney(b.vat)}</td>
      <td style="text-align:right; font-weight:700; font-variant-numeric:tabular-nums;">${formatMoney(b.tvac)}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="${l}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(labels.docTitle)} ${escapeHtml(docData.docNumber)} - ${escapeHtml(sup.legalName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; max-width: 820px; margin: 24px auto; padding: 0 24px; line-height: 1.48; font-size: 13px; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid ${isCredit ? '#B91C1C' : '#23457C'}; padding-bottom: 16px; margin-bottom: 20px; }
    .badge { display: inline-block; padding: 5px 12px; border-radius: 6px; font-weight: 800; font-size: 12px; background: ${isCredit ? '#FEE2E2' : '#23457C'}; color: ${isCredit ? '#991B1B' : '#FFFFFF'}; letter-spacing: 0.04em; }
    .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
    .box { background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 12px 14px; }
    .box-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748B; font-weight: 700; margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin: 14px 0; }
    th, td { border: 1px solid #CBD5E1; padding: 8px 10px; text-align: left; }
    th { background: #F1F5F9; font-weight: 700; font-size: 11.5px; color: #334155; }
    .totals { width: 360px; margin-left: auto; margin-top: 10px; border: 1.5px solid #23457C; border-radius: 8px; overflow: hidden; }
    .totals-row { display: flex; justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid #E2E8F0; }
    .totals-row.final { background: ${isCredit ? '#991B1B' : '#23457C'}; color: #FFFFFF; font-weight: 800; font-size: 14.5px; border-bottom: none; }
    .legal-foot { margin-top: 22px; padding-top: 12px; border-top: 1px solid #CBD5E1; font-size: 11px; color: #475569; line-height: 1.5; }
    @media print { body { margin: 0; padding: 16px; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <h1 style="margin:0; font-size:21px; color:#0F172A;">${escapeHtml(sup.brandName.toUpperCase())} · ${escapeHtml(sup.legalName)}</h1>
      <div style="margin-top:4px; color:#475569;">
        Siège social : ${escapeHtml(sup.registeredAddress)}<br>
        Exploitation : ${escapeHtml(sup.parkingAddress)}<br>
        BCE / KBO : <strong>${escapeHtml(sup.bceNumber)}</strong> · TVA / BTW : <strong>${escapeHtml(sup.vatFormatted)}</strong><br>
        ${escapeHtml(sup.rpmCourt)} · Peppol ID : <strong>${escapeHtml(sup.peppolParticipantId)}</strong>
      </div>
    </div>
    <div style="text-align:right;">
      <span class="badge">${escapeHtml(labels.docTitle)}</span>
      <div style="font-size:17px; font-weight:800; margin-top:6px; color:#0F172A;">${escapeHtml(labels.docNum)} ${escapeHtml(docData.docNumber)}</div>
      <div style="font-size:12px; color:#475569; margin-top:4px;">
        ${escapeHtml(labels.issueDate)} : <strong>${escapeHtml(docData.issueDate)}</strong><br>
        ${escapeHtml(labels.serviceDate)} : <strong>${escapeHtml(docData.serviceDate)}</strong><br>
        ${!isCredit ? `${escapeHtml(labels.dueDate)} : <strong>${escapeHtml(docData.dueDate)}</strong><br>` : ''}
        ${isCredit && docData.relatedInvoiceNumber ? `<span style="color:#B91C1C; font-weight:700;">${escapeHtml(labels.relInv)} ${escapeHtml(docData.relatedInvoiceNumber)}</span><br>` : ''}
        ${docData.poNumber ? `${escapeHtml(labels.poRef)} : <strong>${escapeHtml(docData.poNumber)}</strong>` : ''}
      </div>
    </div>
  </div>

  <div class="parties">
    <div class="box">
      <div class="box-label">${escapeHtml(labels.supplier)}</div>
      <strong>${escapeHtml(sup.legalName)}</strong><br>
      ${escapeHtml(sup.registeredAddress)}<br>
      TVA : ${escapeHtml(sup.vatFormatted)} · ${escapeHtml(sup.email)} · ${escapeHtml(sup.phone)}
    </div>
    <div class="box">
      <div class="box-label">${escapeHtml(labels.customer)}</div>
      <strong>${escapeHtml(cust.name)}</strong><br>
      ${cust.contactName && cust.contactName !== cust.name ? `${escapeHtml(cust.contactName)}<br>` : ''}
      ${escapeHtml(cust.address || 'Belgique')}<br>
      ${cust.vatNumber ? `TVA / BCE : <strong>${escapeHtml(cust.vatNumber)}</strong>` : 'Client Particulier'}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>${escapeHtml(labels.desc)}</th>
        <th style="text-align:center;">${escapeHtml(labels.qty)}</th>
        <th style="text-align:center;">${escapeHtml(labels.vatRate)}</th>
        <th style="text-align:right;">${escapeHtml(labels.puHt)}</th>
        <th style="text-align:right;">${escapeHtml(labels.totHt)}</th>
        <th style="text-align:right;">${escapeHtml(labels.totTvac)}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <h3 style="font-size:13px; margin:16px 0 6px 0;">${escapeHtml(labels.vatSummary)}</h3>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(labels.vatRate)}</th>
        <th style="text-align:right;">${escapeHtml(labels.vatBase)}</th>
        <th style="text-align:right;">${escapeHtml(labels.vatAmt)}</th>
        <th style="text-align:right;">${escapeHtml(labels.totTvac)}</th>
      </tr>
    </thead>
    <tbody>${vatRowsHtml}</tbody>
  </table>

  <div class="totals">
    <div class="totals-row"><span>Total HTVA</span><strong style="font-variant-numeric:tabular-nums;">${formatMoney(docData.totalHt)}</strong></div>
    <div class="totals-row"><span>Total TVA</span><strong style="font-variant-numeric:tabular-nums;">${formatMoney(docData.totalVat)}</strong></div>
    <div class="totals-row"><span>Total TVAC</span><strong style="font-variant-numeric:tabular-nums;">${formatMoney(docData.totalTvac)}</strong></div>
    ${!isCredit && docData.depositPaid > 0 ? `<div class="totals-row" style="color:#15803D;"><span>${escapeHtml(labels.depositDed)}</span><strong>-${formatMoney(docData.depositPaid)}</strong></div>` : ''}
    <div class="totals-row final"><span>${escapeHtml(labels.payable)}</span><span>${formatMoney(docData.payableAmount)}</span></div>
  </div>

  ${!isCredit && docData.structuredComm ? `
    <div style="margin-top:14px; padding:10px 14px; background:#EFF6FF; border:1px solid #BFDBFE; border-radius:8px; font-size:12.5px;">
      <strong>${escapeHtml(labels.structComm)} (BNP Paribas Fortis) :</strong>
      <span style="font-family:monospace; font-size:14px; font-weight:800; color:#1E40AF;">${escapeHtml(docData.structuredComm)}</span>
    </div>
  ` : ''}

  ${docData.budgetLimitedNoExtras ? `
    <div style="margin-top:10px; padding:8px 12px; background:#FEF2F2; border:1px solid #FECACA; border-radius:8px; color:#991B1B; font-weight:700; font-size:12px;">
      CLAUSE SPÉCIALE : Option « Budget limité — aucun supplément autorisé sur place » activée par le client.
    </div>
  ` : ''}

  <div class="legal-foot">
    ${escapeHtml(labels.legalNotice)}
  </div>
  <script>window.print();</script>
</body>
</html>`;
}

export function downloadBelgianFiscalPdf(docData, lang = 'fr') {
  const legal = getLegalConfig();
  const isCredit = docData.docType === 'credit_note';
  const sign = isCredit ? -1 : 1;
  const title = isCredit
    ? `NOTE DE CREDIT ${docData.docNumber}`
    : (docData.isB2B ? `FACTURE B2B ${docData.docNumber}` : `FACTURE / JUSTIFICATIF ${docData.docNumber}`);

  const lines = [
    `Emetteur : ${legal.legalName} (${legal.brandName})`,
    `Siège social : ${legal.registeredAddress} | Accès/Parking : ${legal.parkingAddress}`,
    `BCE / KBO : ${legal.bceNumber} | TVA : ${legal.vatFormatted} | ${legal.rpmCourt} | Peppol : ${legal.peppolParticipantId}`,
    `Date d'émission : ${docData.issueDate} | Date de prestation : ${docData.serviceDate}`,
    isCredit && docData.relatedInvoiceNumber ? `Annule et remplace Facture : ${docData.relatedInvoiceNumber}` : '',
    '',
    '== CLIENT / DESTINATAIRE ==',
    `Nom / Société : ${docData.customerName}${docData.customerCompany ? ` (${docData.customerCompany})` : ''}`,
    `TVA Cliente : ${docData.customerVat || 'Particulier B2C'}`,
    `Adresse : ${docData.customerAddress || 'Belgique'}`,
    docData.poNumber ? `Référence PO : ${docData.poNumber}` : '',
    '',
    '== LIGNES DE PRESTATION (AR n°1 Art. 5) =='
  ].filter((x, i, a) => x !== '' || (a[i - 1] !== ''));

  (docData.lines || []).forEach(l => {
    lines.push(`- ${l.label} (x${l.qty}, TVA ${l.vatRate}%) : HT ${formatMoney(sign * l.lineHt)} | TVAC ${formatMoney(sign * l.lineTvac)}`);
  });

  if (docData.voucherDeductionTvac > 0 && !isCredit) {
    lines.push(`- Déduction Bon Cadeau (${docData.voucherCode || 'VOUCHER'}) : -${formatMoney(docData.voucherDeductionTvac)}`);
  }

  lines.push('', '== VENTILATION TVA BELGE ==');
  (docData.vatBuckets || docData.vatBreakdownList || []).forEach(v => {
    if (v.tvac > 0) {
      lines.push(`TVA ${v.rate}% : Base HTVA ${formatMoney(sign * v.ht)} | Montant TVA ${formatMoney(sign * v.vat)} | TVAC ${formatMoney(sign * v.tvac)}`);
    }
  });

  lines.push(
    '',
    `TOTAL HTVA : ${formatMoney(sign * docData.totalHt)}`,
    `TOTAL TVA  : ${formatMoney(sign * docData.totalVat)}`,
    `TOTAL TVAC : ${formatMoney(sign * docData.totalTvac)}`
  );
  if (!isCredit && docData.depositPaid > 0) {
    lines.push(`Acompte déjà perçu : -${formatMoney(docData.depositPaid)}`);
  }
  lines.push(`NET À PAYER : ${formatMoney(sign * docData.payableAmount)}`);
  if (!isCredit && docData.structuredComm) {
    lines.push(`Communication structurée : ${docData.structuredComm}`);
  }
  if (docData.vatVerificationProof?.consultationNumber) {
    lines.push(`Preuve contrôle VIES/BCE : ${docData.vatVerificationProof.consultationNumber} (${String(docData.vatVerificationProof.checkedAt || '').slice(0, 16)})`);
  }
  lines.push(
    '',
    `Mentions légales : ${docData.isB2B ? 'Loi du 02/08/2002 (retard de paiement B2B : 10% indemnité + intérêts).' : 'Exigible au comptant (réception POSGARD) selon CGV belges CDE Art. VI.'}`
  );

  return downloadPdfDocument(`${isCredit ? 'NoteCredit' : 'Facture'}-${docData.docNumber || docData.bookingId}.pdf`, {
    title,
    subtitle: `${legal.legalName} · TVA ${legal.vatFormatted} · Peppol ${legal.peppolParticipantId}`,
    lines,
    footer: `${legal.legalName} · ${legal.registeredAddress} · ${legal.email}`
  });
}

export function buildAccountingWorkbookSheets(bookings = []) {
  const list = Array.isArray(bookings) ? bookings : [];
  const docs = list.filter(b => b.invoiceNumber || b.creditNoteNumber || (b.depositPaid || 0) > 0);

  const journalRows = [];
  const vatRows = [];
  let sumHt = 0; let sumVat = 0; let sumTvac = 0;
  let sumBase6 = 0; let sumVat6 = 0;
  let sumBase12 = 0; let sumVat12 = 0;
  let sumBase21 = 0; let sumVat21 = 0;

  docs.forEach(b => {
    const isInv = Boolean(b.invoiceNumber);
    const invNum = b.invoiceNumber || `RECU-${b.id}`;
    const doc = buildFiscalDocumentFromBooking(b, {
      docType: 'invoice',
      docNumber: invNum,
      customLines: b.customInvoiceLines || null
    });
    const ht = Number(doc.totalHt || 0);
    const vat = Number(doc.totalVat || 0);
    const tvac = Number(doc.totalTvac || 0);
    const signFactor = b.creditNoteNumber ? 0 : 1;

    journalRows.push([
      isInv ? 'FACTURE' : 'ENCAISSEMENT_ACOMPTE',
      (b.invoiceIssuedAt || b.createdAt || '').slice(0, 10),
      invNum,
      b.id,
      b.companyName || b.customerName || '',
      b.vatNumber || '',
      b.structuredComm || '',
      ht,
      vat,
      tvac,
      Number(b.depositPaid || 0),
      Number(b.balanceDue || 0),
      b.paymentStatus || 'unpaid',
      b.peppolStatus || 'n/a'
    ]);

    const bucketsList = doc.vatBuckets || doc.vatBreakdownList || [];
    const r6 = bucketsList.find(v => v.rate === 6) || { ht: 0, vat: 0 };
    const r12 = bucketsList.find(v => v.rate === 12) || { ht: 0, vat: 0 };
    const r21 = bucketsList.find(v => v.rate === 21) || { ht: 0, vat: 0 };

    vatRows.push([invNum, b.date || '', r6.ht, r6.vat, r12.ht, r12.vat, r21.ht, r21.vat, ht, vat, tvac]);

    sumHt += ht * signFactor;
    sumVat += vat * signFactor;
    sumTvac += tvac * signFactor;
    sumBase6 += r6.ht * signFactor; sumVat6 += r6.vat * signFactor;
    sumBase12 += r12.ht * signFactor; sumVat12 += r12.vat * signFactor;
    sumBase21 += r21.ht * signFactor; sumVat21 += r21.vat * signFactor;

    if (b.creditNoteNumber) {
      journalRows.push([
        'NOTE_CREDIT',
        (b.creditNoteIssuedAt || '').slice(0, 10),
        b.creditNoteNumber,
        `${b.id} (Annule ${invNum})`,
        b.companyName || b.customerName || '',
        b.vatNumber || '',
        '',
        -ht,
        -vat,
        -tvac,
        0,
        0,
        'cancelled',
        b.peppolStatus || 'pending'
      ]);
      vatRows.push([b.creditNoteNumber, (b.creditNoteIssuedAt || '').slice(0, 10), -r6.ht, -r6.vat, -r12.ht, -r12.vat, -r21.ht, -r21.vat, -ht, -vat, -tvac]);
    }
  });

  if (vatRows.length > 0) {
    vatRows.push([
      'TOTAL NET',
      '',
      round2(sumBase6),
      round2(sumVat6),
      round2(sumBase12),
      round2(sumVat12),
      round2(sumBase21),
      round2(sumVat21),
      round2(sumHt),
      round2(sumVat),
      round2(sumTvac)
    ]);
  }

  const barRows = [];
  list.forEach(b => {
    const orders = Array.isArray(b.barTabOrders) ? b.barTabOrders : [];
    orders.forEach(ord => {
      (ord.items || []).forEach(it => {
        const isFood = it.category === 'food_snacks' || it.category === 'desserts';
        barRows.push([
          (ord.createdAt || b.date || '').slice(0, 10),
          ord.orderId || '',
          b.id,
          ord.tableNumber || b.tableNumber || 1,
          it.name || it.id || '',
          Number(it.qty || 1),
          isFood ? '12%' : '21%',
          Number(it.subtotal || 0),
          b.posgardPaid ? 'Encaissé POSGARD' : (ord.paymentStatus === 'paid' ? 'Payé Mobile' : 'Ardoise en cours')
        ]);
      });
    });
  });

  return [
    {
      name: 'Journal Ventes & Avoirs',
      headers: ['Type', 'Date Emission', 'N° Fiscal', 'Dossier', 'Client / Société', 'TVA Cliente', 'Comm. Structurée', 'Base HTVA (€)', 'TVA (€)', 'Total TVAC (€)', 'Acompte (€)', 'Solde dû (€)', 'Statut Paiement', 'Peppol'],
      rows: journalRows
    },
    {
      name: 'Ventilation TVA Belge',
      headers: ['N° Fiscal', 'Date', 'Base 6% (€)', 'TVA 6% (€)', 'Base 12% (€)', 'TVA 12% (€)', 'Base 21% (€)', 'TVA 21% (€)', 'Total HT (€)', 'Total TVA (€)', 'Total TVAC (€)'],
      rows: vatRows
    },
    {
      name: 'Bar & POSGARD',
      headers: ['Date', 'N° Commande Bar', 'Dossier', 'Table', 'Article', 'Qté', 'Taux TVA', 'TVAC (€)', 'Statut POSGARD'],
      rows: barRows.length ? barRows : [['-', '-', '-', '-', 'Aucune commande bar enregistrée', 0, '-', 0, '-']]
    }
  ];
}

export function exportAccountingWorkbookXlsx(bookings = [], dateSlug = new Date().toISOString().slice(0, 10)) {
  const sheets = buildAccountingWorkbookSheets(bookings);
  downloadMultiSheetXlsx(`journal_comptable_tva_be_${dateSlug}.xlsx`, sheets);
  return sheets;
}

export function openBelgianFiscalDocumentWindow(docData, lang = 'fr') {
  const win = typeof window !== 'undefined' ? window.open('', '_blank', 'width=880,height=920') : null;
  if (!win) {
    // Popup-blocker resilience (Webflow iframe / Safari iOS): download real .pdf directly!
    downloadBelgianFiscalPdf(docData, lang);
    return 'downloaded_pdf';
  }
  win.document.write(buildBelgianFiscalDocumentHtml(docData, lang));
  win.document.close();
  return true;
}

/**
 * Generates Belgian PCMN Accounting Export Rows & CSV for WinBooks / Bob50 / Exact Online
 */
export function buildBelgianAccountingSoftwareRows(bookings = [], format = 'winbooks') {
  const cleanFmt = ['winbooks', 'bob50', 'exact'].includes(format) ? format : 'winbooks';
  const docs = (Array.isArray(bookings) ? bookings : []).filter(b => b.invoiceNumber || b.creditNoteNumber);
  const rows = [];

  docs.forEach(b => {
    const isNc = Boolean(b.creditNoteNumber && b.isCreditNote);
    const docNum = isNc ? b.creditNoteNumber : (b.invoiceNumber || b.id);
    const doc = buildFiscalDocumentFromBooking(b, {
      docType: isNc ? 'credit_note' : 'invoice',
      docNumber: docNum,
      customLines: b.customInvoiceLines || null
    });
    const sign = isNc ? -1 : 1;
    const journal = isNc ? 'NDC' : 'VEN';
    const docDate = (b.invoiceIssuedAt || b.createdAt || b.date || new Date().toISOString()).slice(0, 10);
    const clientRef = b.vatNumber || b.id;
    const clientName = b.companyName || b.customerName || 'Client';

    // Counterparty 400000 debit/credit total TVAC
    rows.push({
      format: cleanFmt,
      journal,
      docNumber: docNum,
      docDate,
      account: '400000',
      thirdParty: clientRef,
      label: `${clientName} (${docNum})`,
      vatCode: '',
      amountEur: round2(sign * doc.totalTvac)
    });

    const pcmnByRate = { 6: '700100', 12: '700200', 21: '700300', 0: '700000' };
    (doc.vatBuckets || doc.vatBreakdownList || []).forEach(bucket => {
      if (bucket.ht > 0) {
        rows.push({
          format: cleanFmt,
          journal,
          docNumber: docNum,
          docDate,
          account: pcmnByRate[bucket.rate] || '700300',
          thirdParty: clientRef,
          label: `Ventes TVA ${bucket.rate}% (${docNum})`,
          vatCode: `BE${bucket.rate}`,
          amountEur: round2(-1 * sign * bucket.ht)
        });
      }
      if (bucket.vat > 0) {
        rows.push({
          format: cleanFmt,
          journal,
          docNumber: docNum,
          docDate,
          account: '451000',
          thirdParty: clientRef,
          label: `TVA ${bucket.rate}% sur ${docNum}`,
          vatCode: `TVA${bucket.rate}`,
          amountEur: round2(-1 * sign * bucket.vat)
        });
      }
    });
  });

  return rows;
}

export function exportBelgianAccountingSoftwareCsv(bookings = [], format = 'winbooks') {
  const rows = buildBelgianAccountingSoftwareRows(bookings, format);
  const headers = ['Format', 'Journal', 'Piece', 'Date', 'Compte_PCMN', 'Tiers_TVA', 'Libelle', 'Code_TVA', 'Montant_EUR'];
  const csvLines = [headers.join(';')];
  rows.forEach(r => {
    csvLines.push([
      sanitizeCsvCell(r.format.toUpperCase()),
      sanitizeCsvCell(r.journal),
      sanitizeCsvCell(r.docNumber),
      sanitizeCsvCell(r.docDate),
      sanitizeCsvCell(r.account),
      sanitizeCsvCell(r.thirdParty),
      sanitizeCsvCell(r.label),
      sanitizeCsvCell(r.vatCode),
      String(r.amountEur.toFixed(2))
    ].join(';'));
  });
  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  if (typeof document !== 'undefined') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `LaserMagic_Comptabilite_${format.toUpperCase()}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); }, 100);
  }
  return rows;
}

/**
 * Operational Daily POSGARD Z-Report Reconciliation (Stripe/Bancontact Online vs Table QR Bar vs POSGARD Cash Desk)
 */
export function buildDailyPosgardZReport(bookings = [], dateStr = new Date().toISOString().slice(0, 10)) {
  const dayList = (Array.isArray(bookings) ? bookings : []).filter(b =>
    b && b.date === dateStr && b.status !== 'cancelled' && b.status !== 'option_expired'
  );
  let bookedTotalTvac = 0;
  let onlineDepositsPaid = 0;
  let barQrTotal = 0;
  let barQrPaidOnline = 0;
  let barQrPendingPosgard = 0;
  let vouchersRedeemed = 0;
  let posgardCollected = 0;
  let posgardRemainingDue = 0;

  dayList.forEach(b => {
    bookedTotalTvac += Number(b.totalAmount || 0);
    onlineDepositsPaid += Number(b.depositPaid || 0);
    vouchersRedeemed += Number(b.voucherDiscount || 0);
    const barOrders = Array.isArray(b.barTabOrders) ? b.barTabOrders : [];
    barOrders.forEach(ord => {
      const sub = Number(ord.subtotal || 0);
      barQrTotal += sub;
      if (ord.paymentStatus === 'paid') barQrPaidOnline += sub;
      else barQrPendingPosgard += sub;
    });
    if (b.posgardPaid || b.operationalStage === 'posgard_settled' || b.paymentStatus === 'fully_paid') {
      posgardCollected += Math.max(0, Number(b.totalAmount || 0) - Number(b.depositPaid || 0));
    } else {
      posgardRemainingDue += Number(b.balanceDue || 0);
    }
  });

  return {
    date: dateStr,
    groupsCount: dayList.length,
    totalPlayers: dayList.reduce((s, b) => s + Number(b.players || 0), 0),
    bookedTotalTvac: round2(bookedTotalTvac),
    onlineDepositsPaid: round2(onlineDepositsPaid),
    vouchersRedeemed: round2(vouchersRedeemed),
    barQrTotal: round2(barQrTotal),
    barQrPaidOnline: round2(barQrPaidOnline),
    barQrPendingPosgard: round2(barQrPendingPosgard),
    posgardCollected: round2(posgardCollected),
    posgardRemainingDue: round2(posgardRemainingDue + barQrPendingPosgard),
    groups: dayList.map(b => ({
      id: b.id,
      name: b.companyName || b.childName || b.customerName,
      time: b.startTime || b.timeSlot || '',
      table: b.tableNumber || 1,
      stage: b.operationalStage || b.status,
      totalTvac: round2(b.totalAmount || 0),
      depositPaid: round2(b.depositPaid || 0),
      barPending: round2((Array.isArray(b.barTabOrders) ? b.barTabOrders : []).filter(o => o.paymentStatus !== 'paid').reduce((s, o) => s + Number(o.subtotal || 0), 0)),
      balanceDue: round2(b.balanceDue || 0)
    }))
  };
}
