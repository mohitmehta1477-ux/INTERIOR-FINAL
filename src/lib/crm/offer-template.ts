// Offer letter template based on the Interior Home Expert standard letter.
export type OfferTemplateInput = {
  candidateName: string;
  designation: string;
  location: string;
  letterDate: string; // yyyy-mm-dd
  joiningDate: string; // yyyy-mm-dd
  acceptBy: string; // yyyy-mm-dd
  annualCtc: number;
  probationMonths: number;
  probationNoticeDays: number;
  noticeAfterConfirmation: string;
};

// Share of CTC per component (special allowance takes the remainder).
export const CTC_SPLIT = [
  ["Basic Salary", 0.5],
  ["House Rent Allowance (HRA)", 0.25],
  ["Leave Travel Allowance", 0.02],
  ["Telephone Allowance", 0.01],
  ["Medical Allowance", 0.02],
] as const;

export function ctcBreakup(ctc: number): Array<[string, number]> {
  const rows: Array<[string, number]> = CTC_SPLIT.map(([label, share]) => [
    label,
    Math.round(ctc * share),
  ]);
  const used = rows.reduce((s, [, v]) => s + v, 0);
  rows.push(["Special Allowance incl. Employer Contribution", ctc - used]);
  return rows;
}

const inrPlain = (n: number) => n.toLocaleString("en-IN");
const dmy = (iso: string) => {
  if (!iso) return "__________";
  const [y, m, d] = iso.split("-");
  return `${Number(d)}-${Number(m)}-${y}`;
};

export function buildOfferLetter(i: OfferTemplateInput): string {
  const name = i.candidateName || "[Candidate name]";
  const role = i.designation || "[Designation]";
  const table = ctcBreakup(i.annualCtc)
    .map(([l, v]) => `  ${l.padEnd(48)} ${inrPlain(v)}`)
    .concat([`  ${"Total CTC".padEnd(48)} ${inrPlain(i.annualCtc)}`])
    .join("\n");
  return `INTERIOR HOME EXPERT
${dmy(i.letterDate)}

Dear ${name},

We are pleased to extend to you an offer for the position of ${role} at Interior Home Expert. We are confident that you will contribute meaningfully to our continued growth and success.

The terms and conditions governing your employment are outlined below:

1. Position and Reporting
You will be appointed as ${role}. Your responsibilities will be communicated to you in detail at the time of joining and may be modified based on business requirements.

2. Place of Posting
Your initial posting will be at ${i.location || "[Location]"}. However, you may be transferred to any other location, department, affiliate, or group entity within India or abroad, at the sole discretion of the Company.

3. Date of Joining
Your joining date is on ${dmy(i.joiningDate)}. Please confirm your acceptance of this offer by signing and returning a copy of this letter by ${dmy(i.acceptBy)}.

4. Compensation
Your total annual CTC will be INR ${inrPlain(i.annualCtc)} per annum. The breakup is as follows:

  ${"Component".padEnd(48)} Annual (INR)
${table}

Note: All payments will be subject to applicable taxes and statutory deductions as per Indian law.

5. Probation Period
You will be on probation for a period of ${i.probationMonths} months from your date of joining. During this period, your performance and conduct will be evaluated. Notice period during Probation period is ${i.probationNoticeDays} days.
Upon successful completion of the probation period, your employment may be confirmed in writing. The notice period applicable thereafter will be ${i.noticeAfterConfirmation}. The Company reserves the right to extend the probation period based on the performance of the employee.

6. Leave Entitlement
You will be entitled to leave as per the Company's leave policy. Leave accrual and usage will be governed by the internal policy in force from time to time.

7. Background Verification
This offer is contingent upon satisfactory completion of reference and background checks. If any discrepancies or falsification of information are discovered, the Company reserves the right to rescind or terminate your employment without notice.

8. Company Policies and Conduct
You will be governed by all rules, regulations, policies, and procedures of the Company, as applicable from time to time. You are expected to maintain the highest standards of integrity, confidentiality, and professional behavior at all times.

9. Confidentiality and Non-Disclosure
You shall not, during or after your employment, disclose or use any confidential or proprietary information of the Company, except as required to perform your duties. A separate NDA may be executed at the time of joining.

We look forward to having you on board as part of the Interior Home Expert. Please indicate your acceptance of the above terms and confirm your joining date by signing and returning a copy of this letter.

For any clarifications, please feel free to contact us.

Interior Home Expert

Acknowledgement & Acceptance
I, ${name}, have read, understood, and hereby accept the terms and conditions of employment as stated in this Offer Letter.

Signature: ______________________
Date: __________________________

Address: 1st Floor, Pratibha Tower, Moti Vihar, Sector-41, Haryana 122003
Website: www.interiorhomeexpert.com`;
}
