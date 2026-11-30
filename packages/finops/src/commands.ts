import { countTokens, redactSecrets } from "@ctxmedic/core";

/**
 * The same shell command run again with nothing changed in between (FIN_REPEATED_COMMAND, #71, ADR-038). Like
 * ReadTracker (ADR-037), only aggregates leave the parser: the normalized command (secrets redacted, shortened)
 * and token counts; command output is never kept.
 */
export interface CommandRuns {
  command: string;
  runs: number;
  /** The longest run of the command with no change to the workspace in between. */
  streak: number;
  /** Runs inside such streaks after the first: output the agent already had. */
  repeats: number;
  wastedTokens: number;
  /** Repeated output tokens times the steps left in the session. */
  carriedTokens: number;
}

export const MAX_COMMANDS_PER_SESSION = 20;
const MAX_COMMAND_CHARS = 200;

/** Trailing stages that only trim what is shown: `cmd | tail -n 50` and `cmd` run the same thing. */
const VIEW = new Set(["tail", "head", "less", "more", "cat"]);

/**
 * One form per command: spacing collapsed, `2>&1` dropped, trailing `| tail`/`| head`/`| less` stages removed.
 * shortcut: pipes are split on `|` without shell quoting; a `|` inside quotes ends the command early.
 */
export function normalizeCommand(command: string): string {
  let stages = command.trim().split("|").map((s) => s.replace(/\s+/g, " ").replace(/ ?2>&1/g, "").trim());
  while (stages.length > 1 && VIEW.has(stages.at(-1)!.split(" ")[0] ?? "")) stages = stages.slice(0, -1);
  return stages.join(" | ");
}

// Commands that change files or the checkout: after one, running a command again can give new output.
const CHANGERS = /(^|[\s;&|])(sed\s+-i|perl\s+-[a-z]*i|mv|cp|rm|touch|mkdir|tee|patch|apply_patch|truncate|ln)\b|--write\b|--fix\b|(^|[\s;&|])git\s+(checkout|switch|restore|reset|commit|merge|rebase|pull|stash|apply|cherry-pick|revert|am)\b|(^|[\s;&|])(npm|pnpm|yarn|bun|pip|poetry|uv|cargo|go)\s+(install|add|remove|i|update|upgrade|get|sync)\b|[^2]>{1,2}\s*[^&\s]/;

/** Whether a shell command can change files, so that the next run of another command is new information. */
export const changesWorkspace = (command: string) => CHANGERS.test(command);

export class CommandTracker {
  private stats = new Map<string, { runs: number; streak: number; current: number; repeats: { tokens: number; step: number }[] }>();
  private pending = new Map<string, string>();
  /** Commands run since the workspace last changed. */
  private fresh = new Set<string>();

  call(id: string, command: string) {
    const norm = normalizeCommand(command);
    if (!norm) return;
    this.pending.set(id, norm);
    if (changesWorkspace(command)) this.changed(); // its own run still counts, the others start over
  }

  /** A command's output. Failed runs count: a failing test run repeated without a change is still a repeat. */
  result(id: string, text: string, step: number) {
    const cmd = this.pending.get(id);
    if (cmd === undefined) return;
    this.pending.delete(id);
    const s = this.stats.get(cmd) ?? { runs: 0, streak: 0, current: 0, repeats: [] };
    s.runs++;
    if (this.fresh.has(cmd)) {
      s.current++;
      s.repeats.push({ tokens: countTokens(text), step });
    } else s.current = 1;
    s.streak = Math.max(s.streak, s.current);
    this.fresh.add(cmd);
    this.stats.set(cmd, s);
  }

  /** Files changed (edit tool, patch, or a changing shell command): every command may now give new output. */
  changed() {
    this.fresh.clear();
  }

  finish(totalSteps: number): CommandRuns[] {
    return [...this.stats]
      .filter(([, s]) => s.repeats.length)
      .map(([cmd, s]) => {
        const safe = redactSecrets(cmd);
        return {
          command: safe.length > MAX_COMMAND_CHARS ? `${safe.slice(0, MAX_COMMAND_CHARS - 1)}…` : safe,
          runs: s.runs,
          streak: s.streak,
          repeats: s.repeats.length,
          wastedTokens: s.repeats.reduce((n, r) => n + r.tokens, 0),
          carriedTokens: s.repeats.reduce((n, r) => n + r.tokens * Math.max(0, totalSteps - r.step), 0),
        };
      })
      .sort((a, b) => b.wastedTokens - a.wastedTokens || b.repeats - a.repeats || a.command.localeCompare(b.command))
      .slice(0, MAX_COMMANDS_PER_SESSION);
  }
}
