export const MATERIALS = [
  "paper",
  "cardboard",
  "plastic_film",
  "rigid_plastic",
  "metal",
  "glass",
  "food",
  "textile",
  "electronics",
  "hazardous",
  "composite",
  "other",
] as const;
export type Material = (typeof MATERIALS)[number];

export const CONDITIONS = [
  "clean",
  "food_residue",
  "greasy",
  "liquid_inside",
  "cap_on",
  "lid_attached",
  "bagged",
  "wet",
  "crushed",
  "broken",
  "mixed_materials",
] as const;
export type Condition = (typeof CONDITIONS)[number];

/** Gemini convention: [ymin, xmin, ymax, xmax], each normalized 0-1000. */
export type Box = [number, number, number, number];

export interface DetectedItem {
  id: string;
  label: string;
  material: Material;
  conditions: Condition[];
  box: Box;
  note?: string;
}

export type RuleVerdict = "accepted" | "not_accepted" | "conditional";

export interface Rule {
  id: string;
  item: string;
  verdict: RuleVerdict;
  bin: string;
  condition?: string;
  /** Verbatim text from the city's guide. */
  quote: string;
  /** 1-based page in the source PDF, when the source is a PDF. */
  page?: number;
  /** Source page for this rule, when it differs from the city's main source. */
  source?: string;
  /** True when the quote was found word-for-word in the source text. */
  verified: boolean;
}

export interface Bin {
  id: string;
  name: string;
  color: string;
}

export interface CityRules {
  id: string;
  name: string;
  authority: string;
  sourceUrl: string;
  sourceKind: "pdf" | "html";
  fetchedAt: string;
  bins: Bin[];
  rules: Rule[];
}

export type Status = "ok" | "fix" | "contaminant" | "unclear";

export interface Verdict {
  itemId: string;
  status: Status;
  /** Short imperative instruction, e.g. "Remove the cap, rinse, recycle". */
  action: string;
  /** Where the item should go, e.g. "Blue bin" or "Trash". */
  destination: string;
  reason: string;
  ruleIds: string[];
}

/** A bundled sample photo with results computed ahead of time (no API calls). */
export interface Sample {
  id: string;
  title: string;
  /** Path under /public. */
  image: string;
  credit: string;
  license: string;
  sourceUrl: string;
  model: string;
  items: DetectedItem[];
  /** Precomputed verdicts by city id. */
  verdicts: Record<string, Verdict[]>;
}

/** Ground truth for one test photo (eval/labels/<image>.json). */
export type ExpectedStatus = "ok" | "fix" | "contaminant";

export interface EvalItem {
  label: string;
  box: Box;
  /** What should happen to this item, per city id. */
  expected: Record<string, ExpectedStatus>;
}

export interface EvalLabel {
  image: string;
  /** Only reviewed labels are scored. */
  reviewed: boolean;
  labeledBy?: string;
  notes?: string;
  items: EvalItem[];
}
