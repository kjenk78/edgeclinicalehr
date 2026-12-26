// Builds the faxed PDF: optional cover page, then the selected records in fax-friendly type.
// pdf-lib 1.17.1 (MIT) is vendored so the server keeps running without an npm install.
import { createRequire } from "node:module";
const { PDFDocument, StandardFonts, rgb } = createRequire(import.meta.url)("./vendor/pdf-lib.min.cjs");

const W = 612, H = 792, M = 50, TOP = H - 74, BOTTOM = 62, INK = rgb(0, 0, 0);
export const MAX_PAGES = 100;
export const NOTICE = "CONFIDENTIAL: This fax may contain protected health information that is confidential under federal and state law, including HIPAA. It is intended only for the recipient named above. If you received it in error, do not read, copy or share it. Call the sender right away and destroy all pages.";
export const PART2 = "42 CFR part 2 prohibits unauthorized use or disclosure of these records.";
const MAP = { "\u2264": "<=", "\u2265": ">=", "\u2260": "not equal to", "\u2248": "~", "\u2192": "->", "\u2190": "<-", "\u2191": "(up)", "\u2193": "(down)", "\u2212": "-", "\u2011": "-", "\u2010": "-", "\u03bc": "\u00b5", "\u03b1": "alpha", "\u03b2": "beta", "\u0394": "delta", "\u2610": "[ ]", "\u2611": "[x]", "\u2612": "[x]", "\u2713": "[x]", "\u2714": "[x]", "\u2717": "[x]", "\u25cf": "\u2022", "\u25e6": "\u2022", "\u25aa": "\u2022", "\u00a0": " ", "\u2009": " ", "\u202f": " ", "\u200b": "", "\ufeff": "", "\u2044": "/", "\u2153": "1/3", "\u2154": "2/3", "\u22ef": "..." };
const WIN = new Set([..."\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178"]);
const inFont = c => { const n = c.codePointAt(0); return n >= 32 && n < 127 || n > 160 && n < 256 || WIN.has(c); };
// A character the fax font can't show becomes a visible [?], never a silent gap.
export function faxText(value) {
  let out = "";
  for (const c of String(value ?? "").normalize("NFC")) {
    if (inFont(c)) out += c; else if (Object.hasOwn(MAP, c)) out += MAP[c]; else if (/\s/.test(c)) out += " ";
    else { const plain = c.normalize("NFD").replace(/\p{M}/gu, ""); out += plain && [...plain].every(inFont) ? plain : "[?]"; }
  }
  return out;
}

class Writer {
  constructor(doc, fonts) { this.doc = doc; this.f = fonts; this.page = null; this.y = 0; }
  add() { if (this.doc.getPageCount() >= MAX_PAGES) throw Object.assign(new Error("This fax is over " + MAX_PAGES + " pages. Send it in smaller parts."), { code: "too_long" }); this.page = this.doc.addPage([W, H]); this.y = TOP; }
  need(h) { if (!this.page || this.y - h < BOTTOM) this.add(); }
  wrap(text, font, size, width) {
    const lines = [];
    for (const raw of String(text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
      let line = "";
      for (let word of faxText(raw).split(/ +/)) {
        if (!word) continue;
        const next = line ? line + " " + word : word;
        if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
        if (line) lines.push(line);
        while (font.widthOfTextAtSize(word, size) > width) { let n = word.length; while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--; lines.push(word.slice(0, n)); word = word.slice(n); }
        line = word;
      }
      lines.push(line);
    }
    return lines;
  }
  text(text, { bold = false, size = 11, x = M, width = W - M - x, gap = 4, lead = 1.32, keep = 0 } = {}) {
    const font = bold ? this.f.bold : this.f.body, lines = this.wrap(text, font, size, width), h = size * lead;
    this.need(h + keep);
    for (const l of lines) { this.need(h); this.y -= h; if (l) this.page.drawText(l, { x, y: this.y + size * 0.25, size, font, color: INK }); }
    this.y -= gap;
  }
  rule(gap = 8) { this.need(gap); this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 1, color: INK }); this.y -= gap; }
  table(head, rows) {
    const n = Math.max(head.length, ...rows.map(r => r.length), 1), size = n > 5 ? 8.5 : 9.5, h = size * 1.3, pad = 4, all = [head, ...rows];
    const weight = Array.from({ length: n }, (_, i) => Math.min(34, Math.max(7, ...all.map(r => String(r[i] ?? "").length)))), sum = weight.reduce((a, b) => a + b, 0), cols = weight.map(w => (W - 2 * M) * w / sum);
    const draw = (cells, bold) => {
      const font = bold ? this.f.bold : this.f.body, parts = cols.map((w, i) => this.wrap(cells[i], font, size, w - 2 * pad));
      let from = 0; const tall = Math.max(...parts.map(p => p.length));
      while (from < tall) { // a long row continues on the next page
        this.need(h + 2 * pad); const room = Math.max(1, Math.floor((this.y - BOTTOM - 2 * pad) / h)), take = Math.min(room, tall - from), height = take * h + 2 * pad; let x = M;
        parts.forEach((p, i) => { this.page.drawRectangle({ x, y: this.y - height, width: cols[i], height, borderWidth: 0.7, borderColor: INK }); p.slice(from, from + take).forEach((l, k) => l && this.page.drawText(l, { x: x + pad, y: this.y - pad - (k + 1) * h + size * 0.3, size, font, color: INK })); x += cols[i]; });
        this.y -= height; from += take;
      }
    };
    if (head.length) { this.need(h * 4); draw(head, true); } for (const r of rows) draw(r, false); this.y -= 8;
  }
}

function pngSize(b) { return b.length > 24 ? b.readUInt32BE(16) * b.readUInt32BE(20) : Infinity; }
async function image(doc, type, bytes) {
  if (type === "image/png" && pngSize(bytes) > 8_000_000) throw Object.assign(new Error("An image is too large to fax."), { code: "bad_file" });
  try { return type === "image/png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes); } catch { throw Object.assign(new Error("A document image couldn't be read."), { code: "bad_file" }); }
}

export async function buildFaxPdf({ cover, sections, header, part2 = false }) {
  const doc = await PDFDocument.create(), fonts = { body: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) }, w = new Writer(doc, fonts);
  doc.setTitle("Fax"); doc.setProducer("EdgeClinical EHR"); doc.setCreator("EdgeClinical EHR");
  const bare = new Set();
  for (const s of sections) {
    if (s.file) {
      if (s.file.type === "application/pdf") {
        let src; try { src = await PDFDocument.load(s.file.bytes); } catch { throw Object.assign(new Error("\"" + s.label + "\" is protected or damaged and can't be faxed. Print or rescan it."), { code: "bad_file" }); }
        for (const page of src.getPages()) {
          if (page.getRotation().angle % 360 === 0 && page.node.Contents()) {
            const e = await doc.embedPage(page), k = Math.min((W - 40) / e.width, (H - 118) / e.height, 1.3); w.add(); w.page.drawPage(e, { x: (W - e.width * k) / 2, y: 52 + (H - 118 - e.height * k) / 2, xScale: k, yScale: k });
          } else { if (doc.getPageCount() >= MAX_PAGES) w.add(); const [copy] = await doc.copyPages(src, [src.getPages().indexOf(page)]); bare.add(doc.getPageCount()); doc.addPage(copy); }
        }
        w.page = null;
      } else { const e = await image(doc, s.file.type, s.file.bytes), k = Math.min((W - 60) / e.width, (H - 150) / e.height); w.add(); w.text(s.label, { bold: true }); w.page.drawImage(e, { x: (W - e.width * k) / 2, y: 58 + (H - 150 - e.height * k) / 2, width: e.width * k, height: e.height * k }); w.page = null; }
      continue;
    }
    w.add();
    for (const b of s.blocks) {
      if (b.t === "h1") w.text(b.text, { bold: true, size: 16, gap: 6 });
      else if (b.t === "h2") { w.need(60); w.y -= 6; w.text(b.text, { bold: true, size: 13, gap: 2 }); w.rule(); }
      else if (b.t === "h3") w.text(b.text, { bold: true, size: 11.5, gap: 2, keep: 30 });
      else if (b.t === "li") { const x = M + 12 + 14 * (b.depth || 0); w.need(16); const page = w.page, y = w.y; w.text(b.text, { x: x + 10, width: W - M - x - 10, gap: 2 }); page.drawText("\u2022", { x, y: y - 11.7, size: 11, font: fonts.body, color: INK }); }
      else if (b.t === "kv") { for (const [k, v] of b.rows) { const label = w.wrap(k, fonts.bold, 10, 128); w.need(Math.max(1, label.length) * 14); const page = w.page, y = w.y; w.text(v || "-", { x: M + 136, size: 10.5, gap: 1 }); label.forEach((l, i) => page.drawText(l, { x: M, y: y - 11.4 - i * 13, size: 10, font: fonts.bold, color: INK })); if (w.page === page) w.y = Math.min(w.y, y - label.length * 13 - 1); } w.y -= 6; }
      else if (b.t === "table") w.table(b.head || [], b.rows || []);
      else if (b.t === "img") { const e = await image(doc, "image/png", b.bytes), k = Math.min(230 / e.width, 300 / e.height, 1); w.need(e.height * k + 8); w.y -= e.height * k; w.page.drawImage(e, { x: M, y: w.y, width: e.width * k, height: e.height * k }); w.y -= 8; }
      else w.text(b.text);
    }
    w.page = null;
  }
  const records = doc.getPageCount(), total = records + (cover ? 1 : 0);
  if (total > MAX_PAGES) throw Object.assign(new Error("This fax is over " + MAX_PAGES + " pages. Send it in smaller parts."), { code: "too_long" });
  doc.getPages().forEach((page, i) => {
    if (bare.has(i)) return; // rotated source pages are kept exactly as scanned
    const right = "Page " + (i + 1 + (cover ? 1 : 0)) + " of " + total; let left = faxText(header.clinic + "  |  " + header.patient);
    while (left.length > 8 && fonts.bold.widthOfTextAtSize(left, 9) > W - 2 * M - 80) left = left.slice(0, -1);
    page.drawText(left, { x: M, y: H - 44, size: 9, font: fonts.bold, color: INK }); page.drawText(right, { x: W - M - fonts.bold.widthOfTextAtSize(right, 9), y: H - 44, size: 9, font: fonts.bold, color: INK });
    page.drawLine({ start: { x: M, y: H - 52 }, end: { x: W - M, y: H - 52 }, thickness: 0.8, color: INK });
    page.drawText("Confidential health information." + (part2 ? " " + PART2 : ""), { x: M, y: 38, size: 8.5, font: fonts.body, color: INK });
  });
  if (cover) {
    const page = doc.insertPage(0, [W, H]); w.page = page; w.y = H - 50;
    w.text("FAX", { bold: true, size: 30, gap: 2 }); w.text(cover.clinic, { bold: true, size: 18, gap: 2 }); for (const x of [cover.address, cover.phone && "Phone: " + cover.phone]) if (x) w.text(x, { gap: 0 }); w.y -= 10; w.rule(14);
    const row = (k, v) => { if (!v) return; const y = w.y; w.text(v, { x: M + 100, size: 12, gap: 5 }); page.drawText(k, { x: M, y: y - 12.8, size: 12, font: fonts.bold, color: INK }); };
    row("To", [cover.to, cover.organization].filter(Boolean).join(", ")); row("Fax", cover.fax); row("From", cover.from); row("Date", cover.date); row("Pages", total + " including this cover page"); row("Purpose", cover.purpose); w.y -= 6; w.rule(12);
    w.text("Records included", { bold: true, size: 13 }); for (const r of cover.records) w.text("\u2022 " + r, { x: M + 10, size: 12, gap: 2 });
    if (cover.message) { w.y -= 8; w.text("Message", { bold: true, size: 13 }); w.text(cover.message, { size: 12 }); }
    const note = (cover.phone ? NOTICE.replace("right away", "right away at " + cover.phone) : NOTICE) + (part2 ? " " + PART2 : ""), lines = w.wrap(note, fonts.bold, 11, W - 2 * M - 20), height = lines.length * 14.5 + 20, base = 74;
    if (w.page !== page || w.y < base + height + 10) throw Object.assign(new Error("The cover page message is too long. Shorten it."), { code: "cover_long" });
    page.drawRectangle({ x: M, y: base, width: W - 2 * M, height, borderWidth: 1.5, borderColor: INK }); lines.forEach((l, i) => page.drawText(l, { x: M + 10, y: base + height - 10 - (i + 1) * 14.5 + 4, size: 11, font: fonts.bold, color: INK }));
    page.drawText(faxText("This number only sends faxes. " + (cover.phone ? "To reply, call " + cover.phone + "." : "")), { x: M, y: 50, size: 10, font: fonts.body, color: INK });
  }
  return { bytes: Buffer.from(await doc.save()), pages: total, recordPages: records };
}
