import { extractFeatures, type ClassifyInput, type Features } from './features.js';
import { scoreCategories, scoreComplexity, buildTags, MIN_SCORE, type CategoryId, type Complexity } from './taxonomy.js';

/** Bump when rules change so catalog consumers can tell classifications apart. */
export const CLASSIFIER_VERSION = '1.2.0';

export interface Classification {
  primary_category: CategoryId;
  secondary_categories: CategoryId[];
  category_scores: Partial<Record<CategoryId, number>>; // qualifying categories only (score ≥ MIN_SCORE)
  complexity: Complexity;
  complexity_score: number;
  complexity_breakdown: { structural: number; integration: number; logic: number; architecture: number };
  tags: string[];
  architecture: string[];
  classifier_version: string;
}

export interface ClassifyResult {
  features: Features;
  classification: Classification;
  /** all raw category scores (incl. non-qualifying) — used for analysis reports, not written to the catalog */
  rawCategoryScores: Partial<Record<CategoryId, number>>;
}

/** Pure, deterministic: same workflow + name/description → identical output. No I/O, no network. */
export function classifyWorkflow(input: ClassifyInput & { synthetic?: boolean }): ClassifyResult {
  const features = extractFeatures(input);
  const cat = scoreCategories(features);
  const cx = scoreComplexity(features);
  return {
    features,
    rawCategoryScores: cat.scores,
    classification: {
      primary_category: cat.primary,
      secondary_categories: cat.secondary,
      category_scores: Object.fromEntries(Object.entries(cat.scores).filter(([, s]) => (s ?? 0) >= MIN_SCORE)),
      complexity: cx.level,
      complexity_score: cx.score,
      complexity_breakdown: cx.breakdown,
      tags: buildTags(features, { synthetic: input.synthetic }),
      architecture: features.architecture,
      classifier_version: CLASSIFIER_VERSION,
    },
  };
}

export { extractFeatures } from './features.js';
export * from './taxonomy.js';
