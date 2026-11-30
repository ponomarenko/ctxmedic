import { z } from "zod";
import { Finding, FinOpsReport, PatientVitals, PluginInfo, RuleId, UnlockedRule } from "@ctxmedic/core";

// Supported interface languages. To add one: add its code here and a `Messages` catalog in i18n.ts (ADR-015).
export const Lang = z.enum(["en"]);
export type Lang = z.infer<typeof Lang>;

export const Triage = z.enum(["resuscitation", "therapy", "preventive"]);
export type Triage = z.infer<typeof Triage>;

export const PrescriptionRx = z.object({
  id: z.string().regex(/^RX-\d{2,}$/),
  action: z.string(),
  command: z.string().optional(),
  autoFix: z.boolean(),
  healthGain: z.number().nonnegative(),
  monthlySavingsUsd: z.number().nonnegative().optional(),
});
export type PrescriptionRx = z.infer<typeof PrescriptionRx>;

export const ClinicalDiagnosis = z.object({
  code: RuleId,
  triage: Triage,
  diagnosis: z.string(),
  summary: z.string(),
  vitals: z.array(z.object({ label: z.string(), value: z.string() })),
  prognosis: z.string(),
  rx: PrescriptionRx,
  files: z.array(z.string()),
  finding: Finding,
});
export type ClinicalDiagnosis = z.infer<typeof ClinicalDiagnosis>;

const Counts = z.object({ resuscitation: z.number(), therapy: z.number(), preventive: z.number() });

export const Anamnesis = z.object({
  priority: z.enum(["economy", "balanced", "quality"]).default("balanced"),
  primaryHarness: z.string().optional(),
  monthlyBudgetUsd: z.number().nonnegative().optional(),
});
export type Anamnesis = z.infer<typeof Anamnesis>;

/** Scan flags that change the score; visits are compared only when these match (ADR-017). */
export const ScanSettings = z.object({
  global: z.boolean(),
  finops: z.boolean(),
  days: z.number(),
  /** `configHash` of ctxmedic.config.json; "" without one, and in history written before v0.3. */
  config: z.string().default(""),
});
export type ScanSettings = z.infer<typeof ScanSettings>;
export const DEFAULT_SCAN: ScanSettings = { global: true, finops: true, days: 30, config: "" };

export const Visit = z.object({
  at: z.string(),
  root: z.string(),
  /** Missing in history written by v0.1.0: those runs are assumed to use the defaults. */
  scan: ScanSettings.default(DEFAULT_SCAN),
  healthScore: z.number(),
  counts: Counts,
  monthlySpendUsd: z.number().optional(),
  potentialMonthlySavingsUsd: z.number(),
});
export type Visit = z.infer<typeof Visit>;

export const ClinicalReport = z.object({
  tool: z.literal("ctxmedic"),
  version: z.string(),
  lang: Lang,
  generatedAt: z.string(),
  patient: PatientVitals,
  healthScore: z.number().min(0).max(100),
  previous: Visit.nullable(),
  opinion: z.string(),
  counts: Counts,
  diagnoses: z.array(ClinicalDiagnosis),
  finops: FinOpsReport.nullable(),
  potentialMonthlySavingsUsd: z.number(),
  /** Plugins listed in the config and whether this run loaded them (ADR-027). */
  plugins: z.array(PluginInfo).default([]),
  /** Locked (security) rules the user unlocked for this run; project settings may hide their findings (ADR-035). */
  unlocked: z.array(UnlockedRule).default([]),
});
export type ClinicalReport = z.infer<typeof ClinicalReport>;

/** A line in a configuration file the consult prompt showed, 1-based. */
export const LineRef = z.object({ file: z.string(), line: z.number().int().positive() });
export type LineRef = z.infer<typeof LineRef>;

/**
 * What `consult --ai` returns besides its prose review (#69, ADR-036): checked against the files that were sent, so
 * every reference points at a real line. Suggestions only; nothing is written.
 */
export const ConsultAdvice = z.object({
  contradictions: z.array(z.object({ a: LineRef, b: LineRef, problem: z.string() })).default([]),
  rewrites: z
    .array(
      LineRef.extend({
        original: z.string(),
        rewrite: z.string(),
        reason: z.string().default(""),
        /** Tokens the rewrite saves on every request that loads the file. */
        tokensSaved: z.number().int().positive(),
      }),
    )
    .default([]),
});
export type ConsultAdvice = z.infer<typeof ConsultAdvice>;
