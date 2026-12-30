// Turns what's on a report into a real Excel file, right in the browser. Nothing is sent anywhere.
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const T = new TextEncoder(), out = [], dir = []; let at = 0;
  const head = (sig, n, c, z, extra) => { const b = new DataView(new ArrayBuffer(sig === 0x04034b50 ? 30 : 46)); let i = 0; const s = (v) => { b.setUint16(i, v, true); i += 2; }, l = (v) => { b.setUint32(i, v, true); i += 4; }; l(sig); if (extra != null) s(20); s(20); s(0x800); s(0); s(0); s(0x5c21); l(c); l(z); l(z); s(n); s(0); if (extra != null) { s(0); s(0); s(0); l(0); l(extra); } return new Uint8Array(b.buffer); };
  for (const [name, text] of files) { const n = T.encode(name), d = T.encode(text), c = crc(d), h = head(0x04034b50, n.length, c, d.length); out.push(h, n, d); dir.push(head(0x02014b50, n.length, c, d.length, at), n); at += h.length + n.length + d.length; }
  const size = dir.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...out, ...dir, new Uint8Array(e.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const col = (i) => i > 25 ? col((i / 26 | 0) - 1) + col(i % 26) : String.fromCharCode(65 + i);
// "1,234.50" and "-20.00" become numbers Excel can add up. A plain "26-1337" or "21172" stays as it is typed.
const num = (t) => /^-?\$?[\d,]*\.\d{2}$/.test(t) ? Number(t.replace(/[$,]/g, "")) : null;
// What's on the paper, row by row: [bold?, indent, ...cells]
export function readPaper(paper) {
  const rows = [], txt = (n) => (n.querySelector?.("input,select") ? n.querySelector("input,select").value : n.textContent).trim();
  const walk = (n) => { if (n.hidden) return;
    if (n.classList.contains("rl")) return rows.push([/\b(h|grand|sub)\b/.test(n.className), Number(n.style.getPropertyValue("--lv") || 0), txt(n.querySelector("span")), ...[...n.querySelectorAll("b")].map(txt)]);
    if (n.tagName === "TR") return rows.push([n.closest("thead,tfoot") != null || n.classList.contains("grand"), n.style.getPropertyValue("--lv") | 0, ...[...n.children].flatMap((c) => [txt(c), ...Array(Math.max(0, (c.colSpan || 1) - 1)).fill("")])]);
    if (!n.children.length || ["P", "H3", "B", "LI"].includes(n.tagName)) { const t = txt(n); if (t) rows.push([/^(B|H\d)$/.test(n.tagName), 0, t]); return; }
    for (const k of n.children) walk(k); };
  for (const k of paper.children) walk(k); return rows;
}
export function workbook(name, rows) {
  const w = []; const data = rows.map((r, i) => { const [bold, lv, ...cs] = r; return `<row r="${i + 1}">${cs.map((t, j) => { const v = num(t); if (cs.length > 1) w[j] = Math.min(60, Math.max(w[j] ?? 10, t.length + (j ? 2 : 2 + lv * 2))); const a = `${col(j)}${i + 1}`; if (!t) return ""; return v != null ? `<c r="${a}" s="${bold ? 3 : 2}"><v>${v}</v></c>` : `<c r="${a}" s="${j ? (bold ? 1 : 0) : (bold ? 4 : 5) + Math.min(lv, 5) * 2}" t="inlineStr"><is><t xml:space="preserve">${esc(t)}</t></is></c>`; }).join("")}</row>`; }).join("");
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", P = "http://schemas.openxmlformats.org/package/2006";
  const ind = Array.from({ length: 6 }, (_, l) => [1, 0].map((f) => `<xf numFmtId="0" fontId="${f}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" indent="${l}"/></xf>`).join("")).join("");
  return zip([
    ["[Content_Types].xml", `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="${esc(name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="16"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right"/></xf><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>${ind}</cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", `${X}<worksheet xmlns="${M}"><cols>${(w.length ? w : [40]).map((x, i) => `<col min="${i + 1}" max="${i + 1}" width="${x ?? 12}" customWidth="1"/>`).join("")}</cols><sheetData>${data}</sheetData></worksheet>`]]);
}
export function save(name, paper) { const a = document.createElement("a"); a.href = URL.createObjectURL(workbook(name, readPaper(paper))); a.download = `${name.replace(/[^\w .-]/g, "")}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
