import { z } from "zod";
import { docsUrl, type RuleMeta } from "./types.js";

// Meta and options of the session-log detectors. The logic lives in `packages/finops`, which depends on core;
// the contract lives here so `loadConfig` validates every rule's options in one place (ADR-020).

export const MCP_SCHEMA_TOKENS = 1_500; // per server, when the logs do not record its tool definitions (ADR-018)
export const SNOWBALL_STEPS = 35;
export const SNOWBALL_HEAVY_STEPS = 10;
export const CACHE_HIT_MIN = 0.4;
export const CACHE_HIT_TARGET = 0.7;
export const CACHE_MIN_TOKENS = 1_000_000;
export const OVERKILL_MAX_STEPS = 2;
export const OVERKILL_MIN_SESSIONS = 3;
export const REPEATED_READ_MIN = 1;
export const REPEATED_COMMAND_MIN = 3;
export const REPEATED_COMMAND_MAX_FINDINGS = 5;
export const REPEATED_FETCH_MIN = 1;
export const COMPACTION_REREAD_MIN = 1;
export const LARGE_OUTPUT_MIN = 5_000;
export const LARGE_OUTPUT_KEEP = 1_000;
export const LARGE_READ_MIN = 5_000;
export const LARGE_READ_KEEP = 1_000;
export const LARGE_IMAGE_MIN = 1_000;
export const LARGE_IMAGE_KEEP = 400;
export const REPEATED_SKILL_MIN = 2;
export const COSTLY_SKILL_RATIO = 3;
export const COSTLY_SKILL_MIN_CALLS = 3;
export const COSTLY_SKILL_MIN_SKILLS = 3;

const posInt = (d: number) => z.number().int().positive().default(d);
const ratio = (d: number) => z.number().min(0).max(1).default(d);

export const FinOptions = {
  FIN_UNUSED_MCP: z.object({ schemaTokens: posInt(MCP_SCHEMA_TOKENS) }),
  FIN_MODEL_OVERKILL: z.object({ maxSteps: posInt(OVERKILL_MAX_STEPS), minSessions: posInt(OVERKILL_MIN_SESSIONS) }),
  FIN_CONTEXT_SNOWBALL: z.object({ steps: posInt(SNOWBALL_STEPS), heavySteps: posInt(SNOWBALL_HEAVY_STEPS) }),
  FIN_CACHE_MISS: z
    .object({ minHitRatio: ratio(CACHE_HIT_MIN), targetHitRatio: ratio(CACHE_HIT_TARGET), minTokens: posInt(CACHE_MIN_TOKENS) })
    .refine((o) => o.targetHitRatio >= o.minHitRatio, { message: "targetHitRatio must be at least minHitRatio" }),
  FIN_REPEATED_READ: z.object({ minRepeats: posInt(REPEATED_READ_MIN) }),
  FIN_REPEATED_COMMAND: z.object({ minRuns: z.number().int().min(2).default(REPEATED_COMMAND_MIN), maxFindings: posInt(REPEATED_COMMAND_MAX_FINDINGS) }),
  FIN_REPEATED_FETCH: z.object({ minRepeats: posInt(REPEATED_FETCH_MIN) }),
  FIN_COMPACTION_REREAD: z.object({ minRereads: posInt(COMPACTION_REREAD_MIN) }),
  FIN_LARGE_OUTPUT: z
    .object({ minTokens: z.number().int().min(1_000).default(LARGE_OUTPUT_MIN), keepTokens: z.number().int().min(0).default(LARGE_OUTPUT_KEEP) })
    .refine((o) => o.keepTokens < o.minTokens, { message: "keepTokens must be below minTokens" }),
  FIN_LARGE_READ: z
    .object({ minTokens: z.number().int().min(1_000).default(LARGE_READ_MIN), keepTokens: z.number().int().min(0).default(LARGE_READ_KEEP) })
    .refine((o) => o.keepTokens < o.minTokens, { message: "keepTokens must be below minTokens" }),
  FIN_LARGE_IMAGE: z
    .object({ minTokens: z.number().int().min(400).default(LARGE_IMAGE_MIN), keepTokens: z.number().int().min(0).default(LARGE_IMAGE_KEEP) })
    .refine((o) => o.keepTokens < o.minTokens, { message: "keepTokens must be below minTokens" }),
  FIN_REPEATED_SKILL: z.object({ minLoads: z.number().int().min(2).default(REPEATED_SKILL_MIN) }),
  FIN_UNUSED_SKILL: z.object({}),
  FIN_COSTLY_SKILL: z.object({
    ratio: z.number().gt(1).default(COSTLY_SKILL_RATIO),
    minCalls: z.number().int().min(2).default(COSTLY_SKILL_MIN_CALLS),
    minSkills: z.number().int().min(2).default(COSTLY_SKILL_MIN_SKILLS),
  }),
};
export type FinId = keyof typeof FinOptions;
export type FinOptionsOf<K extends FinId> = z.infer<(typeof FinOptions)[K]>;

const meta = <K extends FinId>(id: K, description: string): RuleMeta<FinOptionsOf<K>> => ({
  description,
  type: "suggestion",
  docs: docsUrl(id),
  fixable: false,
  options: FinOptions[id] as unknown as z.ZodType<FinOptionsOf<K>>,
});

export const finopsMeta = {
  FIN_UNUSED_MCP: meta("FIN_UNUSED_MCP", "Remove MCP servers that are never called"),
  FIN_MODEL_OVERKILL: meta("FIN_MODEL_OVERKILL", "Route one-shot tasks to a cheaper model"),
  FIN_CONTEXT_SNOWBALL: meta("FIN_CONTEXT_SNOWBALL", "Compact or clear long sessions"),
  FIN_CACHE_MISS: meta("FIN_CACHE_MISS", "Keep the prompt cache warm"),
  FIN_REPEATED_READ: meta("FIN_REPEATED_READ", "Do not read the same unchanged file twice in one session"),
  FIN_REPEATED_COMMAND: meta("FIN_REPEATED_COMMAND", "Do not re-run a command when nothing changed since its last run"),
  FIN_REPEATED_FETCH: meta("FIN_REPEATED_FETCH", "Do not fetch the same URL twice in one session"),
  FIN_COMPACTION_REREAD: meta("FIN_COMPACTION_REREAD", "Keep what compaction loses: files read again after it"),
  FIN_LARGE_OUTPUT: meta("FIN_LARGE_OUTPUT", "Trim long command output before it enters context"),
  FIN_LARGE_READ: meta("FIN_LARGE_READ", "Read the lines you need, not whole large files"),
  FIN_LARGE_IMAGE: meta("FIN_LARGE_IMAGE", "Downscale or crop screenshots before sending them"),
  FIN_REPEATED_SKILL: meta("FIN_REPEATED_SKILL", "Do not load the same skill twice in one session"),
  FIN_UNUSED_SKILL: meta("FIN_UNUSED_SKILL", "Remove skills that are never used"),
  FIN_COSTLY_SKILL: meta("FIN_COSTLY_SKILL", "Rewrite skills that cost far more per use than the others"),
} satisfies { [K in FinId]: RuleMeta<FinOptionsOf<K>> };
