// Shared option lists for the public enquiry form and the server validator.

export const PROPERTY_TYPES = ["Residential", "Commercial"] as const;

export const BHK_OPTIONS = [
  "1 BHK",
  "2 BHK",
  "3 BHK",
  "4 BHK",
  "Villa",
  "Individual House",
] as const;

export const REQUIREMENTS = [
  "Interior Designing Only",
  "Site Supervision",
  "Consultation Call",
  "Construction",
  "Renovation",
  "Construction Drawings",
] as const;

export const BUDGET_RANGES: { label: string; value: number }[] = [
  { label: "10-15 Lakh", value: 1_000_000 },
  { label: "15-25 Lakh", value: 1_500_000 },
  { label: "25-40 Lakh", value: 2_500_000 },
  { label: "40-60 Lakh", value: 4_000_000 },
  { label: "60 Lakh+", value: 6_000_000 },
];

export const HEARD_FROM_OPTIONS = [
  "Website",
  "Referral",
  "Google",
  "Instagram",
  "Facebook",
  "WhatsApp",
  "Walk-in",
  "Other",
] as const;

/** Maps the selected service onto the CRM project type. */
export const REQUIREMENT_TO_PROJECT_TYPE: Record<string, string> = {
  "Interior Designing Only": "full_home",
  "Site Supervision": "other",
  "Consultation Call": "other",
  Construction: "other",
  Renovation: "renovation",
  "Construction Drawings": "other",
};


export const budgetValueOf = (label: string): number | null =>
  BUDGET_RANGES.find((b) => b.label === label)?.value ?? null;
