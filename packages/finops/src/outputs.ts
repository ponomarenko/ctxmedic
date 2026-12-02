import { countTokens, redactSecrets } from "@ctxmedic/core";
import { normalizeCommand } from "./commands.js";
import { ContextWindow, type Copy } from "./window.js";

/**
 * Shell output too large for what the agent needs from it: test runners, installs, builds and linters printing
 * progress and passing checks (FIN_LARGE_OUTPUT, #72, ADR-040). Like the other trackers, only aggregates leave the
 * parser: per command family, the sizes of the largest results and the largest command (normalized, secrets redacted).
 */
export const OUTPUT_FAMILIES = ["test", "install", "build", "lint", "other"] as const;
export type OutputFamily = (typeof OUTPUT_FAMILIES)[number];

/** One large result: its size and the steps it stays in context (ADR-039). */
export interface OutputSize {
  tokens: number;
  steps: number;
}

export interface LargeOutputs {
  family: OutputFamily;
  /** The largest results of the family, largest first; the detector applies its own threshold to them. */
  outputs: OutputSize[];
  /** The command behind the largest result. */
  command: string;
}

/** The size the parser records results from; a detector threshold below it sees nothing smaller. */
export const LARGE_OUTPUT_FLOOR = 1_000;
/** Results kept per family and session, to keep the parse cache small. */
export const MAX_OUTPUTS_PER_FAMILY = 20;
const MAX_COMMAND_CHARS = 200;

const TEST = /^(test|tests|e2e|spec|jest|vitest|mocha|pytest|rspec|phpunit|playwright|cypress|karma|ava|ctest|nextest)(:|$)/;
const INSTALL_VERBS = new Set(["install", "i", "add", "ci", "sync", "update", "upgrade", "fetch", "get", "restore"]);
const INSTALLERS = new Set(["npm", "pnpm", "yarn", "bun", "pip", "pip3", "poetry", "uv", "cargo", "go", "bundle", "composer", "apt", "apt-get", "brew", "dotnet", "gem", "mvn"]);
const LINT = /^(lint|eslint|prettier|ruff|flake8|pylint|mypy|pyright|golangci-lint|clippy|vet|rubocop|stylelint|biome|typecheck|check|tsc|oxlint|shellcheck)(:|$)/;
const BUILD = /^(build|compile|webpack|rollup|esbuild|tsup|make|cmake|ninja|gradle|gradlew|bazel|turbo)(:|$)/;

/**
 * The family of a normalized command, from its words: the first family whose word appears wins, in the order
 * install, test, lint, build. `tsc` alone builds; `tsc --noEmit` checks types.
 */
export function outputFamily(command: string): OutputFamily {
  const words = command.split(/[\s;&|()]+/).map((w) => w.replace(/^\.\//, "").replace(/^["']|["']$/g, "")).filter(Boolean);
  for (let i = 0; i < words.length; i++) if (INSTALLERS.has(words[i]!) && INSTALL_VERBS.has(words[i + 1] ?? "")) return "install";
  if (words.some((w) => TEST.test(w))) return "test";
  if (words.includes("tsc")) return words.includes("--noEmit") ? "lint" : "build";
  if (words.some((w) => LINT.test(w))) return "lint";
  return words.some((w) => BUILD.test(w)) ? "build" : "other";
}

export class OutputTracker {
  private pending = new Map<string, string>();
  private families = new Map<OutputFamily, { copies: Copy[]; max: number; command: string }>();
  private context = new ContextWindow();

  call(id: string, command: string) {
    const norm = normalizeCommand(command);
    if (norm) this.pending.set(id, norm);
  }

  /** A command's output; failed runs count too, their output is in context all the same. */
  result(id: string, text: string, step: number) {
    const cmd = this.pending.get(id);
    if (cmd === undefined) return;
    this.pending.delete(id);
    if (text.length < LARGE_OUTPUT_FLOOR * 2) return; // cheap guard before counting: no token is shorter than 2 chars here
    const tokens = countTokens(text);
    if (tokens < LARGE_OUTPUT_FLOOR) return;
    const family = outputFamily(cmd);
    const f = this.families.get(family) ?? { copies: [], max: 0, command: "" };
    f.copies.push(this.context.copy(tokens, step));
    if (tokens > f.max) (f.max = tokens), (f.command = cmd);
    this.families.set(family, f);
  }

  compacted(step: number) {
    this.context.compacted(step);
  }

  finish(totalSteps: number): LargeOutputs[] {
    return [...this.families].map(([family, f]) => {
      const safe = redactSecrets(f.command);
      return {
        family,
        outputs: f.copies
          .map((c) => ({ tokens: c.tokens, steps: this.context.stays(c, totalSteps) }))
          .sort((a, b) => b.tokens - a.tokens)
          .slice(0, MAX_OUTPUTS_PER_FAMILY),
        command: safe.length > MAX_COMMAND_CHARS ? `${safe.slice(0, MAX_COMMAND_CHARS - 1)}…` : safe,
      };
    });
  }
}
