import { z } from "zod";

export const Severity = z.enum(["critical", "warning", "info"]);
export type Severity = z.infer<typeof Severity>;

/** Rules that ship with ctxmedic. */
export const BuiltinRuleId = z.enum([
  "ERR_BROKEN_LINK",
  "WARN_CONTEXT_BLOAT",
  "WARN_DUPLICATE_RULES",
  "ERR_INVALID_SKILL",
  "CRIT_SECRET_LEAK",
  "INFO_UNSUPPORTED_SYNTAX",
  "INFO_UNUSED_DISABLE",
  "WARN_LOCKED_SETTING",
  "WARN_STALE_REFERENCE",
  "WARN_REPEATED_INSTRUCTION",
  "INFO_NO_EFFECT_INSTRUCTION",
  "WARN_SKILL_BUDGET",
  "INFO_SKILL_STRUCTURE",
  "WARN_TOOLCHAIN_OVERLAP",
  "INFO_OFF_STACK_INSTRUCTION",
  "INFO_PATH_SCOPED_INSTRUCTION",
  "FIN_BLOAT_IGNORE",
  "FIN_UNUSED_MCP",
  "FIN_MODEL_OVERKILL",
  "FIN_CONTEXT_SNOWBALL",
  "FIN_CACHE_MISS",
  "FIN_REPEATED_READ",
  "FIN_REPEATED_COMMAND",
  "FIN_REPEATED_FETCH",
  "FIN_COMPACTION_REREAD",
  "FIN_LARGE_OUTPUT",
  "FIN_LARGE_READ",
  "FIN_LARGE_IMAGE",
  "FIN_REPEATED_SKILL",
  "FIN_UNUSED_SKILL",
  "FIN_COSTLY_SKILL",
]);
export type BuiltinRuleId = z.infer<typeof BuiltinRuleId>;

/** Rules from elsewhere (plugins) carry a namespace: `plugin/RULE_NAME` (ADR-026). */
export const EXTERNAL_RULE_ID = /^[a-z][a-z0-9-]*\/[A-Z][A-Z0-9_]*$/;
export const ExternalRuleId = z
  .string()
  .regex(EXTERNAL_RULE_ID, "external rule ids look like plugin/RULE_NAME")
  .transform((s) => s as `${string}/${string}`);
export const RuleId = z.union([BuiltinRuleId, ExternalRuleId]);
export type RuleId = BuiltinRuleId | `${string}/${string}`;

export const FixOp = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("write"), path: z.string(), content: z.string() }),
  z.object({ kind: z.literal("symlink"), path: z.string(), target: z.string() }),
  /** Deletes a file (`ctxmedic uninstall`); its folder goes too when that leaves it empty. */
  z.object({ kind: z.literal("remove"), path: z.string() }),
]);
export type FixOp = z.infer<typeof FixOp>;

export const FixPlan = z.object({ title: z.string(), ops: z.array(FixOp).min(1) });
export type FixPlan = z.infer<typeof FixPlan>;

/** What a fix left at a path, so `restore` can tell whether the user changed it since (ADR-016). */
export const FixAfter = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("write"), sha256: z.string() }),
  z.object({ kind: z.literal("symlink"), target: z.string() }),
  z.object({ kind: z.literal("absent") }),
]);
export type FixAfter = z.infer<typeof FixAfter>;

/** `.ctxmedic/backups/<id>/manifest.json` (ADR-006). `after` is missing in backups made by v0.1.0. */
export const BackupManifest = z.object({
  title: z.string(),
  createdAt: z.string(),
  entries: z.array(
    z.object({
      path: z.string(),
      existed: z.boolean(),
      /** Copy of the original, relative to the backup folder. */
      backup: z.string().optional(),
      /** Original symlink target. */
      symlink: z.string().optional(),
      after: FixAfter.optional(),
    }),
  ),
});
export type BackupManifest = z.infer<typeof BackupManifest>;

export const Finding = z.object({
  ruleId: RuleId,
  severity: Severity,
  message: z.string(),
  files: z.array(z.string()).default([]),
  /** 1-based line in `files[0]`, when the finding points at one line (line-level disable comments use it). */
  line: z.number().int().positive().optional(),
  /** Raw lab values used by the clinical layer (token counts, ratios, $). */
  data: z.record(z.string(), z.unknown()).default({}),
  monthlySavingsUsd: z.number().nonnegative().optional(),
  fix: FixPlan.optional(),
});
export type Finding = z.infer<typeof Finding>;

export const FileRole = z.enum(["instructions", "rules", "skill", "mcp", "ignore"]);
export type FileRole = z.infer<typeof FileRole>;

export const PathSet = z.object({
  project: z.array(z.string()).default([]),
  /** Paths starting with `~/` resolve from CTXMEDIC_HOME or the home dir. */
  global: z.array(z.string()).default([]),
});

export const HarnessProfile = z.object({
  id: z.string(),
  name: z.string(),
  contextLimit: z.number().int().positive(),
  files: z.object({
    instructions: PathSet,
    // prefault, not default: zod 4 returns a default as is, without the inner array defaults.
    rules: PathSet.prefault({}),
    skill: PathSet.prefault({}),
    mcp: PathSet.prefault({}),
  }),
  /** Directives this harness understands: "@import", "alwaysApply", "globs", "applyTo", "trigger". */
  syntax: z.array(z.string()).default([]),
  ignoreFile: z.string().optional(),
  logs: z.array(z.string()).default([]),
  /**
   * Where this harness keeps instructions for one folder, so they load only when the agent works there (#65).
   * `{dir}` is the folder (`packages/ui`), `{name}` a file-safe form of it (`packages-ui`). Absent when the
   * harness has no folder-scoped instructions, or none we can vouch for.
   */
  scopedRules: z.object({ file: z.string(), frontmatter: z.string().optional() }).optional(),
});
export type HarnessProfile = z.infer<typeof HarnessProfile>;

export const ScannedFile = z.object({
  path: z.string(),
  rel: z.string(),
  scope: z.enum(["project", "global"]),
  role: FileRole,
  harnesses: z.array(z.string()),
  isSymlink: z.boolean(),
  linkTarget: z.string().optional(),
  broken: z.boolean(),
  loop: z.boolean().default(false),
  realpath: z.string().optional(),
  text: z.string().optional(),
  tokens: z.number().int().nonnegative(),
});
export type ScannedFile = z.infer<typeof ScannedFile>;

/** What a part of an instruction file is, for the token budget (ADR-030). */
export const SectionType = z.enum(["rules", "examples", "tables", "prose", "headings", "decoration", "metadata"]);
export type SectionType = z.infer<typeof SectionType>;

/** Consecutive lines of one section type. */
export const TokenBlock = z.object({
  type: SectionType,
  /** 1-based first and last line, inclusive. */
  start: z.number().int().positive(),
  end: z.number().int().positive(),
  tokens: z.number().int().nonnegative(),
  /** Decoration, and examples longer than the budget's limit: candidates to delete or move out. */
  trimmable: z.boolean(),
});
export type TokenBlock = z.infer<typeof TokenBlock>;

/** Where the tokens of one instruction, rule or skill file go. `byType` sums to `tokens`. */
export const FileBudget = z.object({
  rel: z.string(),
  tokens: z.number().int().nonnegative(),
  byType: z.record(SectionType, z.number().int().nonnegative()),
  /** Tokens in trimmable blocks plus inline decoration (emoji, ornaments) inside other lines. */
  trimmableTokens: z.number().int().nonnegative(),
  /** Trimmable blocks only, largest first; inline decoration has no block of its own. */
  trimmable: z.array(TokenBlock),
});
export type FileBudget = z.infer<typeof FileBudget>;

/** A locked (security) rule the user unlocked for this run, and how (ADR-035). */
export const UnlockedRule = z.object({
  rule: RuleId,
  via: z.enum(["--unlock", "CTXMEDIC_UNLOCK"]),
});
export type UnlockedRule = z.infer<typeof UnlockedRule>;

export const PatientVitals = z.object({
  root: z.string(),
  scannedAt: z.string(),
  filesScanned: z.number().int(),
  harnesses: z.array(z.string()),
  startupTokens: z.record(z.string(), z.number()),
  /** Token budget by section type for each instruction, rule and skill file, largest file first. */
  tokenBudget: z.array(FileBudget).default([]),
});
export type PatientVitals = z.infer<typeof PatientVitals>;

/**
 * What the programmatic `examine()` returns (#87): vitals and findings of the config scan, no session logs. File
 * contents are left out: findings point at files by path and mask secrets.
 */
export const ExaminationResult = z.object({
  patient: PatientVitals,
  findings: z.array(Finding),
});
export type ExaminationResult = z.infer<typeof ExaminationResult>;

export const ModelUsage = z.object({
  model: z.string(),
  steps: z.number().int(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  costUsd: z.number(),
  /** True when the model is not in the price table and was priced with the fallback rate. */
  estimated: z.boolean(),
});
export type ModelUsage = z.infer<typeof ModelUsage>;

export const FinOpsReport = z.object({
  periodDays: z.number().int().positive(),
  sessions: z.number().int(),
  steps: z.number().int(),
  costUsd: z.number(),
  monthlyRunRateUsd: z.number(),
  cacheHitRatio: z.number().min(0).max(1).nullable(),
  byHarness: z.record(z.string(), z.object({ sessions: z.number(), costUsd: z.number() })),
  byModel: z.array(ModelUsage),
  mcpCalls: z.record(z.string(), z.number()),
  findings: z.array(Finding),
  potentialMonthlySavingsUsd: z.number(),
  pricingAsOf: z.string(),
});
export type FinOpsReport = z.infer<typeof FinOpsReport>;

/** The config graph the UI draws: harnesses, the files they load, symlink targets and duplicates. */
export const GraphNode = z.object({
  id: z.string(),
  kind: z.union([FileRole, z.enum(["harness", "target"])]),
  label: z.string(),
  tokens: z.number().int().nonnegative().optional(),
  broken: z.boolean().optional(),
  /** Absent on harness nodes, which belong to neither scope. */
  scope: z.enum(["project", "global"]).optional(),
});
export type GraphNode = z.infer<typeof GraphNode>;

export const ConfigGraph = z.object({
  nodes: z.array(GraphNode),
  edges: z.array(z.object({ source: z.string(), target: z.string(), kind: z.enum(["loads", "symlink", "duplicate"]) })),
});
export type ConfigGraph = z.infer<typeof ConfigGraph>;

/** A plugin listed in `ctxmedic.config.json`, and whether this run loaded it (ADR-027). */
export const PluginInfo = z.object({
  name: z.string(),
  version: z.string().optional(),
  loaded: z.boolean(),
  rules: z.array(RuleId),
});
export type PluginInfo = z.infer<typeof PluginInfo>;

/**
 * What this build can do beyond reading files (#82, ADR-051): each capability, what turns it on, and the source
 * files that enforce its limits. `ctxmedic capabilities` prints it; a test checks every path exists and that no
 * bundled module but the ones listed under "network" can open a connection. Texts live in the message catalogs.
 */
export const CapabilityId = z.enum(["network-ai", "network-ui", "plugins", "write-project", "write-state", "run-programs", "read-home", "read-logs", "secrets"]);
export type CapabilityId = z.infer<typeof CapabilityId>;

export const Capability = z.object({
  id: CapabilityId,
  kind: z.enum(["network", "write", "execute", "read", "protect"]),
  /** Off unless a flag or setting turns it on. */
  optIn: z.boolean(),
  /** Flags, environment variables or config keys that control it. */
  settings: z.array(z.string()),
  /** Repo paths of the code that enforces its limits. */
  enforcedBy: z.array(z.string()),
});
export type Capability = z.infer<typeof Capability>;

export const Capabilities = z.object({
  telemetry: z.literal(false),
  capabilities: z.array(Capability),
});
export type Capabilities = z.infer<typeof Capabilities>;
