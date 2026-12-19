import { PDFDocument, StandardFonts } from 'pdf-lib';
import { salaryTotals, type SalaryDetails } from './salary-details.mjs';
import { offerLogoBase64 } from './offer-logo.mjs';
const amount = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function buildSalaryPdf(details: SalaryDetails, month: string) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(offerLogoBase64);
  let page = pdf.addPage([842, 595]), y = 495;
  const clean = (s: string) => Array.from(s, c => { try { regular.encodeText(c); return c; } catch { return '?'; } }).join('');
  const line = (s: string, x: number, yy: number, strong = false, width = 365) => {
    const font = strong ? bold : regular; let size = 10;
    const value = clean(s); while (font.widthOfTextAtSize(value, size) > width && size > 5) size -= .5;
    page.drawText(value, { x, y: yy, size, font });
  };
  const rule = (yy: number) => page.drawLine({ start: { x: 30, y: yy }, end: { x: 812, y: yy }, thickness: .5 });
  const header = () => {
    page.drawImage(logo, { x: 30, y: 535, width: 120, height: 120 * logo.height / logo.width });
    line('INTERIOR HOME EXPERT', 315, 557, true);
    line(`Payslip for ${new Date(`${month}T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }).toUpperCase()}`, 315, 535, true);
    rule(520); y = 495;
  };
  const room = () => { if (y < 65) { page = pdf.addPage([842, 595]); header(); } };
  header();
  const fields = [{ label: 'Employee ID', value: details.employee_code || '—' }, { label: 'Name', value: details.employee_name }, { label: 'Payment mode', value: details.payment_method.toUpperCase() }, ...details.fields.filter(f => f.value.trim())];
  for (let i = 0; i < fields.length; i += 2) {
    room();
    [fields[i], fields[i + 1]].forEach((f, j) => { if (!f) return; const x = 36 + j * 391; line(f.label, x, y, true, 125); line(f.value, x + 135, y, false, 245); });
    y -= 25; rule(y + 10);
  }
  y -= 25; room(); line('Earnings', 36, y, true); line('Amount in Rs.', 300, y, true, 100); line('Deductions', 427, y, true); line('Amount in Rs.', 691, y, true, 115); y -= 22; rule(y + 12);
  for (let i = 0; i < Math.max(details.earnings.length, details.deductions.length); i++) {
    room();
    [details.earnings[i], details.deductions[i]].forEach((r, j) => { if (!r) return; line(r.label, 36 + j * 391, y, false, 255); line(amount(r.amount), 300 + j * 391, y, false, 115); }); y -= 23;
  }
  room(); rule(y + 8); const totals = salaryTotals(details);
  line('GROSS EARNINGS', 36, y - 12, true); line(amount(totals.gross), 300, y - 12, true, 115);
  line('GROSS DEDUCTIONS', 427, y - 12, true); line(amount(totals.deductions), 691, y - 12, true, 115);
  y -= 45; room(); rule(y + 13); line('NET PAY', 427, y, true); line(amount(totals.net), 691, y, true, 115); rule(y - 10);
  return pdf.save();
}
