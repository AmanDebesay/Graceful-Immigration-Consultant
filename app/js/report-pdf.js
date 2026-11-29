// Branded PDF reports (Goals & KPIs, Activity Log, meeting agendas): navy header with the logo, KPI tiles,
// bar charts, progress bars and tables, page numbers and a confidentiality line on every page.
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const AUTOTABLE = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js';
const loaded = {};
const script = (src) => loaded[src] || (loaded[src] = new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = src;
  s.onload = ok; s.onerror = () => { delete loaded[src]; no(new Error('Could not load the PDF maker. Check your connection and try again.')); };
  document.head.appendChild(s);
}));
let logoP = null;
const logo = () => (logoP = logoP || fetch('../public/img/logo-emblem.png').then((r) => r.blob()).then((b) => new Promise((ok) => {
  const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(null); fr.readAsDataURL(b);
})).catch(() => null));

const NAVY = [11, 42, 92], GOLD = [214, 162, 58], INK = [28, 35, 51], MUTED = [102, 112, 133], CREAM = [251, 246, 236], LINE = [228, 218, 198];
// The built-in PDF fonts only have Western characters: swap the rest so nothing prints as garbage.
const clean = (v) => String(v ?? '').replace(/[→⟶]/g, '->').replace(/[←]/g, '<-').replace(/[✓✔]/g, 'Yes').replace(/[•]/g, '·').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF–—·…€]/g, '');
export const hexRgb = (h) => { const m = String(h).replace('#', ''); return [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) || 0); };

/**
 * pdfReport({ title, subtitle, file, landscape, by, blocks })
 * blocks: { type: 'heading', text, sub } | { type: 'text', text } | { type: 'kpis', items: [[label, value, sub]] }
 *         | { type: 'table', head: [...], body: [[...]], widths?: {col: mm}, fontSize? } | { type: 'bars', title, items: [[label, value, shown]] , color }
 *         | { type: 'progress', items: [{ label, pct, expected, value, status, color }] } | { type: 'pagebreak' }
 */
export async function pdfReport({ title, subtitle = '', file, landscape = false, by = '', blocks = [] }) {
  await script(JSPDF); await script(AUTOTABLE);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 14;
  const img = await logo();
  let y = 0;

  // Header band
  doc.setFillColor(...NAVY); doc.rect(0, 0, W, 34, 'F');
  doc.setFillColor(...GOLD); doc.rect(0, 34, W, 1.2, 'F');
  if (img) try { doc.addImage(img, 'PNG', M, 6, 22, 22); } catch { /* logo optional */ }
  const tx = img ? M + 27 : M;
  doc.setTextColor(...GOLD); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
  doc.text('GRACEFUL IMMIGRATION CONSULTANT INC.', tx, 11.5);
  doc.setTextColor(255, 255, 255); doc.setFontSize(17); doc.text(clean(title), tx, 20);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(220, 228, 240);
  if (subtitle) doc.text(clean(subtitle), tx, 26.5);
  doc.setFontSize(8); doc.setTextColor(200, 210, 225);
  doc.text(clean(`Prepared ${new Date().toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}${by ? ' by ' + by : ''}`), W - M, 11.5, { align: 'right' });
  y = 44;

  const need = (h) => { if (y + h > H - 16) { doc.addPage(); y = 18; } };
  for (const b of blocks) {
    if (b.type === 'pagebreak') { doc.addPage(); y = 18; continue; }
    if (b.type === 'heading') {
      need(14);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.setTextColor(...NAVY); doc.text(clean(b.text), M, y);
      doc.setFillColor(...GOLD); doc.rect(M, y + 1.8, 18, 0.9, 'F');
      if (b.sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.text(clean(b.sub), W - M, y, { align: 'right' }); }
      y += 8; continue;
    }
    if (b.type === 'text') {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...INK);
      const lines = doc.splitTextToSize(clean(b.text), W - 2 * M);
      need(lines.length * 4.6 + 2); doc.text(lines, M, y); y += lines.length * 4.6 + 3; continue;
    }
    if (b.type === 'kpis') {
      const n = Math.min(b.items.length, landscape ? 6 : 4), gap = 4, w = (W - 2 * M - gap * (n - 1)) / n, h = 20;
      b.items.forEach((k, i) => {
        if (i % n === 0) { need(h + 4); if (i) y += h + gap; }
        const x = M + (i % n) * (w + gap);
        doc.setFillColor(...CREAM); doc.setDrawColor(...LINE); doc.roundedRect(x, y, w, h, 2.5, 2.5, 'FD');
        doc.setFillColor(...GOLD); doc.rect(x, y + 3, 1.2, h - 6, 'F');
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(...MUTED); doc.text(clean(k[0]).toUpperCase(), x + 4.5, y + 6.5);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...NAVY); doc.text(clean(k[1]), x + 4.5, y + 13.5);
        if (k[2]) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.3); doc.setTextColor(...MUTED); doc.text(clean(k[2]), x + 4.5, y + 17.6); }
      });
      y += h + 7; continue;
    }
    if (b.type === 'bars') {
      const items = b.items.filter((x) => x), max = Math.max(1, ...items.map((x) => Number(x[1]) || 0)), h = 44;
      need(h + 14);
      if (b.title) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK); doc.text(clean(b.title), M, y); y += 4; }
      const bw = (W - 2 * M) / Math.max(items.length, 1);
      doc.setDrawColor(...LINE); doc.line(M, y + h, W - M, y + h);
      items.forEach(([label, v, shown], i) => {
        const bh = Math.max(0.6, ((Number(v) || 0) / max) * (h - 6)), x = M + i * bw + bw * 0.15;
        doc.setFillColor(...(b.color ? hexRgb(b.color) : GOLD)); doc.rect(x, y + h - bh, bw * 0.7, bh, 'F');
        doc.setFontSize(items.length > 16 ? 5.5 : 6.8); doc.setTextColor(...MUTED); doc.setFont('helvetica', 'normal');
        doc.text(clean(label), x + bw * 0.35, y + h + 3.6, { align: 'center' });
        if (v && shown !== '') { doc.setTextColor(...NAVY); doc.text(clean(shown ?? String(v)), x + bw * 0.35, y + h - bh - 1.2, { align: 'center' }); }
      });
      y += h + 10; continue;
    }
    if (b.type === 'progress') {
      for (const it of b.items) {
        need(13);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK);
        doc.text(doc.splitTextToSize(clean(it.label), W - 2 * M - 70)[0], M, y);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.3); doc.setTextColor(...MUTED);
        doc.text(clean(`${it.value || ''}${it.status ? '   ' + it.status : ''}`), W - M, y, { align: 'right' });
        const bw = W - 2 * M, p = Math.max(0, Math.min(1, it.pct || 0));
        doc.setFillColor(236, 228, 211); doc.roundedRect(M, y + 2, bw, 3.2, 1.6, 1.6, 'F');
        if (p > 0) { doc.setFillColor(...(it.color ? hexRgb(it.color) : NAVY)); doc.roundedRect(M, y + 2, Math.max(3.2, bw * p), 3.2, 1.6, 1.6, 'F'); }
        if (it.expected != null) { doc.setFillColor(...INK); doc.rect(M + bw * Math.min(1, it.expected) - 0.3, y + 1, 0.6, 5.2, 'F'); }
        y += 11;
      }
      y += 2; continue;
    }
    if (b.type === 'table') {
      need(16);
      doc.autoTable({
        startY: y, head: [b.head.map(clean)], body: b.body.map((r) => r.map(clean)), margin: { left: M, right: M, top: 16, bottom: 16 },
        styles: { font: 'helvetica', fontSize: b.fontSize || 8.4, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: 0.1, overflow: 'linebreak' },
        headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [251, 248, 241] },
        columnStyles: Object.fromEntries(Object.entries(b.widths || {}).map(([k, w]) => [k, { cellWidth: w }])),
        didParseCell: b.rowStyle ? (d) => { if (d.section === 'body') Object.assign(d.cell.styles, b.rowStyle(d.row.index) || {}); } : undefined,
      });
      y = doc.lastAutoTable.finalY + 8; continue;
    }
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...LINE); doc.line(M, H - 11, W - M, H - 11);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
    doc.text('Confidential: internal staff report. Graceful Immigration Consultant Inc., Lethbridge, Alberta.', M, H - 7);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 7, { align: 'right' });
  }
  doc.save(file);
}
