/** Browser-safe: a plain landscape PDF report of headed tables. The built-in font prints Latin text only, so other
 * characters (Hindi, emoji) are left out of the PDF; the Excel file keeps them. */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export interface PdfColumn { label: string; width: number; right?: boolean }
export interface PdfTable { title: string; columns: PdfColumn[]; rows: string[][]; empty?: string }
export interface PdfReport { title: string; lines: string[]; tables: PdfTable[] }

const PAGE: [number, number] = [842, 595];
const LEFT = 32, RIGHT = 810, TOP = 560, BOTTOM = 40, ROW = 15;
const INK = rgb(0.12, 0.12, 0.16), MUTED = rgb(0.42, 0.42, 0.48), RULE = rgb(0.82, 0.82, 0.86);

/** The characters of a text the font can print; a text with none left says so instead of printing blank. */
export function printable(font: PDFFont, text: string): string {
  let out = "";
  for (const char of text.replaceAll(/\s+/g, " ")) {
    try { font.encodeText(char); out += char; } catch { /* a character the built-in font has no shape for */ }
  }
  const clean = out.replaceAll(/\s+/g, " ").trim();
  return clean || (text.trim() ? "(not printable in PDF)" : "");
}

/** The text cut to a width, ending in "..." when it did not fit. */
export function fitText(font: PDFFont, text: string, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let cut = text;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > width) cut = cut.slice(0, -1);
  return `${cut}...`;
}

export async function buildReportPdf(report: PdfReport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = pdf.addPage(PAGE), y = TOP;
  const text = (value: string, x: number, size: number, font: PDFFont, width: number, right = false, color = INK) => {
    const shown = fitText(font, printable(font, value), size, width);
    page.drawText(shown, { x: right ? x + width - font.widthOfTextAtSize(shown, size) : x, y, size, font, color });
  };
  const rule = () => page.drawLine({ start: { x: LEFT, y: y - 4 }, end: { x: RIGHT, y: y - 4 }, thickness: 0.5, color: RULE });
  const room = (needed: number) => { if (y - needed < BOTTOM) { page = pdf.addPage(PAGE); y = TOP; } };

  text(report.title, LEFT, 18, bold, RIGHT - LEFT); y -= 20;
  for (const line of report.lines) { text(line, LEFT, 10, regular, RIGHT - LEFT, false, MUTED); y -= 14; }
  for (const table of report.tables) {
    const total = table.columns.reduce((sum, column) => sum + column.width, 0), scale = (RIGHT - LEFT) / total;
    const header = () => {
      let x = LEFT;
      for (const column of table.columns) { const width = column.width * scale; text(column.label, x, 9, bold, width - 6, column.right ?? false); x += width; }
      rule(); y -= ROW + 2;
    };
    y -= 14; room(ROW * 4);
    text(table.title, LEFT, 12, bold, RIGHT - LEFT); y -= 18;
    header();
    if (!table.rows.length) { text(table.empty ?? "Nothing to show for these days.", LEFT, 9, regular, RIGHT - LEFT, false, MUTED); y -= ROW; }
    for (const row of table.rows) {
      if (y - ROW < BOTTOM) { page = pdf.addPage(PAGE); y = TOP; header(); }
      let x = LEFT;
      table.columns.forEach((column, i) => { const width = column.width * scale; text(row[i] ?? "", x, 9, regular, width - 6, column.right ?? false); x += width; });
      y -= ROW;
    }
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => p.drawText(`Page ${i + 1} of ${pages.length}`, { x: RIGHT - 60, y: 22, size: 8, font: regular, color: MUTED }));
  return pdf.save();
}
