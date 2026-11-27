// Pure JS Zero-Dependency OOXML Multi-Sheet XLSX & PDF 1.4 Generator
// Immune to popup blockers (direct Blob downloads) & spreadsheet formula injection.

const UTF8_ENCODER = new TextEncoder();

// --- CRC32 & Minimal ZIP (STORE method 0) ---
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatUint8Arrays(chunks) {
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function buildZipBytes(files = []) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = UTF8_ENCODER.encode(file.name);
    const dataBytes = file.data instanceof Uint8Array ? file.data : UTF8_ENCODER.encode(String(file.data || ''));
    const sum = crc32(dataBytes);

    const localHdr = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHdr.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE (uncompressed)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHdr.set(nameBytes, 30);

    localParts.push(localHdr, dataBytes);

    const centralHdr = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHdr.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHdr.set(nameBytes, 46);

    centralParts.push(centralHdr);
    offset += localHdr.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return concatUint8Arrays([...localParts, ...centralParts, eocd]);
}

// --- OOXML Spreadsheet (.xlsx) Builder ---
function xmlEsc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetText(val) {
  const s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s.trim())) {
    return `'${s}`;
  }
  return s;
}

function excelColName(indexZeroBased) {
  let n = indexZeroBased + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function sanitizeSheetTabName(rawName, idx, usedNames) {
  let clean = String(rawName || `Feuille ${idx + 1}`)
    .replace(/[:\\/?*\[\]]/g, ' ')
    .trim()
    .slice(0, 31) || `Sheet${idx + 1}`;
  while (usedNames.has(clean.toLowerCase())) {
    const suffix = `_${idx + 1}`;
    clean = clean.slice(0, 31 - suffix.length) + suffix;
  }
  usedNames.add(clean.toLowerCase());
  return clean;
}

function buildWorksheetXml(sheet) {
  const headers = Array.isArray(sheet.headers) ? sheet.headers : [];
  const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
  const colWidths = headers.map((h, ci) => {
    let maxLen = String(h || '').length + 4;
    for (const r of rows) {
      const len = String((r && r[ci]) ?? '').length + 2;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(48, Math.max(11, maxLen));
  });

  const colsXml = colWidths.length
    ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';

  const allRows = [];
  if (headers.length > 0) {
    allRows.push(
      `<row r="1" ht="22" customHeight="1">${headers.map((h, ci) => {
        const ref = `${excelColName(ci)}1`;
        return `<c r="${ref}" s="1" t="inlineStr"><is><t>${xmlEsc(sanitizeSheetText(h))}</t></is></c>`;
      }).join('')}</row>`
    );
  }

  rows.forEach((row, rIdx) => {
    const rowNum = rIdx + (headers.length > 0 ? 2 : 1);
    const cells = (Array.isArray(row) ? row : []).map((cellVal, ci) => {
      const ref = `${excelColName(ci)}${rowNum}`;
      if (typeof cellVal === 'number' && Number.isFinite(cellVal)) {
        return `<c r="${ref}" s="2" t="n"><v>${cellVal}</v></c>`;
      }
      return `<c r="${ref}" s="0" t="inlineStr"><is><t>${xmlEsc(sanitizeSheetText(cellVal))}</t></is></c>`;
    }).join('');
    allRows.push(`<row r="${rowNum}">${cells}</row>`);
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${allRows.join('')}</sheetData>
</worksheet>`;
}

export function buildMultiSheetXlsxBytes(sheets = []) {
  const safeSheets = (Array.isArray(sheets) && sheets.length > 0)
    ? sheets
    : [{ name: 'Export', headers: ['Message'], rows: [['Aucune donnée']] }];
  const usedNames = new Set();
  const normalizedSheets = safeSheets.map((s, idx) => ({
    ...s,
    safeName: sanitizeSheetTabName(s.name, idx, usedNames)
  }));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${normalizedSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${normalizedSheets.map((s, i) => `<sheet name="${xmlEsc(s.safeName)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${normalizedSheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF23457C"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`;

  const zipFiles = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/styles.xml', data: stylesXml },
    ...normalizedSheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(s)
    }))
  ];

  return buildZipBytes(zipFiles);
}

export function triggerBinaryDownload(bytes, filename, mimeType) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  const blob = new Blob([bytes], { type: mimeType });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(link.href);
    link.remove();
  }, 500);
  return true;
}

export function downloadMultiSheetXlsx(filename, sheets) {
  const bytes = buildMultiSheetXlsxBytes(sheets);
  return triggerBinaryDownload(
    bytes,
    filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}

// --- Direct PDF 1.4 Binary Document Builder (No Pop-up Blocker!) ---
function encodeWinAnsiPdfText(str) {
  const out = [];
  for (const ch of String(str ?? '')) {
    const code = ch.charCodeAt(0);
    if (code === 0x20ac) {
      out.push('\\200'); // € in WinAnsiEncoding
    } else if (code === 0x2019 || code === 0x2018) {
      out.push("'");
    } else if (code === 0x2013 || code === 0x2014 || code === 0x00b7) {
      out.push('-');
    } else if (code === 0x00ab || code === 0x00bb) {
      out.push('"');
    } else if (ch === '(' || ch === ')' || ch === '\\') {
      out.push('\\' + ch);
    } else if (code >= 32 && code <= 126) {
      out.push(ch);
    } else if (code >= 160 && code <= 255) {
      out.push('\\' + code.toString(8).padStart(3, '0'));
    } else {
      out.push(' ');
    }
  }
  return out.join('');
}

function wrapPdfLines(rawLines, maxChars = 88) {
  const wrapped = [];
  for (const raw of rawLines || []) {
    const text = String(raw ?? '');
    if (!text) {
      wrapped.push('');
      continue;
    }
    const words = text.split(/\s+/);
    let line = '';
    for (const w of words) {
      if ((line ? `${line} ${w}` : w).length <= maxChars) {
        line = line ? `${line} ${w}` : w;
      } else {
        if (line) wrapped.push(line);
        line = w;
      }
    }
    if (line) wrapped.push(line);
  }
  return wrapped;
}

export function buildPdfDocumentBytes({ title = 'Laser Magic', subtitle = '', lines = [], footer = '' } = {}) {
  const wrappedBody = wrapPdfLines(lines, 88);
  const linesPerPage = 44;
  const pagesContent = [];
  for (let i = 0; i < Math.max(1, wrappedBody.length); i += linesPerPage) {
    pagesContent.push(wrappedBody.slice(i, i + linesPerPage));
  }

  // Object numbering:
  // 1: Catalog, 2: Pages, 3: Font Helvetica, 4: Font Helvetica-Bold
  // 5.. : Page & Content pairs per page
  const objects = [];
  const pageObjNums = [];
  let nextObj = 5;

  const fontRegularNum = 3;
  const fontBoldNum = 4;

  pagesContent.forEach((pageLines, pageIdx) => {
    const pageNum = nextObj++;
    const contentNum = nextObj++;
    pageObjNums.push(pageNum);

    const streamOps = [];
    // Brand Indigo header bar on first page
    streamOps.push('0.137 0.271 0.486 rg');
    streamOps.push('42 755 511 46 re f');
    streamOps.push('BT');
    streamOps.push('/F2 14 Tf');
    streamOps.push('1 1 1 rg');
    streamOps.push(`54 780 Td (${encodeWinAnsiPdfText(title)}) Tj`);
    if (subtitle) {
      streamOps.push('/F1 9 Tf');
      streamOps.push('0 -14 Td (' + encodeWinAnsiPdfText(subtitle) + ') Tj');
    }
    streamOps.push('ET');

    // Body text
    streamOps.push('BT');
    streamOps.push('0.059 0.090 0.165 rg');
    streamOps.push('/F1 10 Tf');
    let y = 730;
    pageLines.forEach((ln) => {
      const isSection = ln.startsWith('==') || ln.startsWith('TOTAL') || ln.startsWith('IMPORTANT');
      streamOps.push(isSection ? '/F2 10.5 Tf' : '/F1 9.5 Tf');
      streamOps.push(`1 0 0 1 44 ${y} Tm (${encodeWinAnsiPdfText(ln)}) Tj`);
      y -= 14.5;
    });
    if (footer) {
      streamOps.push('/F1 8 Tf');
      streamOps.push('0.39 0.45 0.55 rg');
      streamOps.push(`1 0 0 1 44 36 Tm (${encodeWinAnsiPdfText(`${footer} · Page ${pageIdx + 1}/${pagesContent.length}`)}) Tj`);
    }
    streamOps.push('ET');

    const streamStr = streamOps.join('\n');
    const streamByteLen = UTF8_ENCODER.encode(streamStr).length;

    objects.push({
      id: pageNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularNum} 0 R /F2 ${fontBoldNum} 0 R >> >> /Contents ${contentNum} 0 R >>`
    });
    objects.push({
      id: contentNum,
      body: `<< /Length ${streamByteLen} >>\nstream\n${streamStr}\nendstream`
    });
  });

  const allObjects = [
    { id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { id: 2, body: `<< /Type /Pages /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>` },
    { id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' },
    { id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>' },
    ...objects
  ].sort((a, b) => a.id - b.id);

  const chunks = [UTF8_ENCODER.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
  let bytePos = chunks[0].length;
  const offsets = [0];

  for (const obj of allObjects) {
    offsets.push(bytePos);
    const objBytes = UTF8_ENCODER.encode(`${obj.id} 0 obj\n${obj.body}\nendobj\n`);
    chunks.push(objBytes);
    bytePos += objBytes.length;
  }

  const xrefPos = bytePos;
  let xrefStr = `xref\n0 ${allObjects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xrefStr += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xrefStr += `trailer\n<< /Size ${allObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(UTF8_ENCODER.encode(xrefStr));

  return concatUint8Arrays(chunks);
}

export function downloadPdfDocument(filename, opts) {
  const bytes = buildPdfDocumentBytes(opts);
  return triggerBinaryDownload(
    bytes,
    filename.endsWith('.pdf') ? filename : `${filename}.pdf`,
    'application/pdf'
  );
}
