import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { offerLogoBase64 } from './offer-logo.mjs';

// Shared browser/Node renderer: email attachments and downloads contain identical saved terms.
export const offerPdfFilename = (name) => `Offer-Letter-${name.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 80) || 'Candidate'}.pdf`;
export async function buildOfferPdf(body) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(offerLogoBase64);
  // Document stationery palette, independent of application theme.
  const ink = rgb(.12, .16, .18), muted = rgb(.4, .44, .47), rule = rgb(.82, .85, .86), accent = rgb(.06, .35, .32);
  let page, y = 0;
  const text = (value) => [...value.replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')].map((c) => {
    try { font.encodeText(c); return c; } catch { return '?'; }
  }).join('');
  const newPage = () => {
    page = pdf.addPage([595.28, 841.89]);
    const ratio = logo.width / logo.height;
    page.drawImage(logo, { x: 44, y: 755, width: 145, height: 145 / ratio });
    page.drawText('INTERIOR HOME EXPERT', { x: 265, y: 786, size: 13, font: bold, color: accent });
    page.drawText('1st Floor, Pratibha Tower, Moti Vihar,', { x: 265, y: 769, size: 9, font, color: muted });
    page.drawText('Sector-41, Haryana 122003', { x: 265, y: 755, size: 9, font, color: muted });
    page.drawText('www.interiorhomeexpert.com', { x: 265, y: 741, size: 9, font, color: muted });
    page.drawLine({ start: { x: 44, y: 723 }, end: { x: 551, y: 723 }, thickness: 1, color: rule });
    y = 697;
  };
  const space = (height) => { if (y - height < 58) newPage(); };
  const wrap = (line, f, size, width = 507) => {
    const lines = []; let current = '';
    for (const word of text(line).split(/\s+/)) {
      if (f.widthOfTextAtSize(`${current} ${word}`.trim(), size) > width && current) { lines.push(current); current = ''; }
      for (const char of word) {
        if (f.widthOfTextAtSize(current + char, size) > width) { lines.push(current); current = ''; }
        current += char;
      }
      current += ' ';
    }
    lines.push(current.trim()); return lines;
  };
  const paragraph = (value, heading = false) => {
    const f = heading ? bold : font, size = heading ? 10.5 : 10;
    const lines = wrap(value, f, size);
    space(heading ? 44 : Math.min(lines.length * 15, 60));
    for (const line of lines) { space(15); page.drawText(line, { x: 44, y, size, font: f, color: ink }); y -= 15; }
  };
  newPage();
  page.drawText('OFFER OF EMPLOYMENT', { x: 44, y, size: 17, font: bold, color: accent }); y -= 30;
  for (const block of body.trim().split(/\n\s*\n/)) {
    const lines = block.split('\n'), first = lines[0] ?? '';
    if (first.startsWith('Address:') && block.includes('www.interiorhomeexpert.com')) continue;
    if (first === 'INTERIOR HOME EXPERT') { paragraph(`Date: ${lines.slice(1).join(' ')}`); y -= 8; continue; }
    if (/^\s*Component\s+Annual \(INR\)/.test(first)) {
      space(lines.length * 23 + 12);
      for (let i = 0; i < lines.length; i++) {
        const row = lines[i] ?? '';
        const match = row.trim().match(/^(.*?)\s{2,}([\d,.-]+)$/);
        const label = i === 0 ? 'Component' : match?.[1] ?? row.trim();
        const amount = i === 0 ? 'Annual (INR)' : match?.[2] ?? '';
        const f = i === 0 || label === 'Total CTC' ? bold : font;
        const wrapped = wrap(label, f, 9, 355);
        const height = Math.max(23, wrapped.length * 13 + 8);
        space(height);
        wrapped.forEach((line, n) => page.drawText(line, { x: 50, y: y - n * 13, size: 9, font: f, color: ink }));
        page.drawText(amount, { x: 545 - f.widthOfTextAtSize(amount, 9), y, size: 9, font: f, color: ink });
        y -= height;
        page.drawLine({ start: { x: 44, y: y + 9 }, end: { x: 551, y: y + 9 }, thickness: .5, color: rule });
      }
    } else if (/^\d+\.\s/.test(first) || first === 'Acknowledgement & Acceptance') {
      paragraph(first, true); for (const line of lines.slice(1)) paragraph(line);
    } else { for (const line of lines) paragraph(line, first.startsWith('Dear ')); }
    y -= 10;
  }
  const pages = pdf.getPages();
  pages.forEach((p, index) => {
    p.drawLine({ start: { x: 44, y: 42 }, end: { x: 551, y: 42 }, thickness: .5, color: rule });
    p.drawText('Interior Home Expert | Confidential', { x: 44, y: 28, size: 8, font, color: muted });
    p.drawText(`${index + 1} / ${pages.length}`, { x: 522, y: 28, size: 8, font, color: muted });
  });
  return pdf.save();
}