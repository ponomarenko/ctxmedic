import path from "node:path";
import { countTokens, redactSecrets, toPosix } from "@ctxmedic/core";
import { ContextWindow, type Copy } from "./window.js";

/**
 * Repeated reads of unchanged files in one session (FIN_REPEATED_READ, #70, ADR-037). Only aggregates per file
 * leave the parser: the path (secrets redacted) and token counts. Tool inputs and outputs are never kept.
 */
export interface FileReads {
  path: string;
  reads: number;
  /** Reads of the same range with no change to the file since the previous one. */
  repeats: number;
  /** Tokens the repeats put into context again. */
  wastedTokens: number;
  /** Repeated tokens times the steps they stay in context: until the next compaction or the end of the session. */
  carriedTokens: number;
}

/**
 * Files read again after compaction although they had been read before it (FIN_COMPACTION_REREAD, #77, ADR-039):
 * the summary dropped their content, so the agent paid for them a second time. Aggregates only, like FileReads.
 */
export interface LostReads {
  path: string;
  /** First reads after a compaction of a file read before it, with no change to the file in between. */
  rereads: number;
  tokens: number;
  /** Re-read tokens times the steps they stay in context: until the next compaction or the end of the session. */
  carriedTokens: number;
}

/**
 * Large first reads of a file (FIN_LARGE_READ, #76, ADR-045): written to the prompt cache once, then read back on
 * every later step until compaction. Sizes only, like FIN_LARGE_OUTPUT: the detector applies its threshold.
 */
export interface LargeRead {
  path: string;
  tokens: number;
  /** Steps the copy stays in context: until the next compaction or the end of the session. */
  steps: number;
}

/** The size the parser records reads from; a detector threshold below it sees nothing smaller. */
export const LARGE_READ_FLOOR = 1_000;

/** Per session, the files with the most waste first; more are dropped to keep the parse cache small. */
export const MAX_FILES_PER_SESSION = 20;

interface Pending {
  path: string;
  range: string;
}

export class ReadTracker {
  private files = new Map<string, { reads: number; repeats: Copy[]; rereads: Copy[] }>();
  private large: { path: string; copy: Copy }[] = [];
  /** `path#range` keys read since the file last changed. */
  private fresh = new Set<string>();
  private pending = new Map<string, Pending>();
  /** Files read since the last compaction. */
  private window = new Set<string>();
  /** Files read before a compaction, unchanged since, and not read again after it yet. */
  private lost = new Set<string>();
  private context = new ContextWindow();

  /** A read tool call; its size is known when the result arrives. */
  readCall(id: string, file: string, range = "") {
    this.pending.set(id, { path: file, range });
  }

  /** A tool result. `step` is the session's step count when it arrived. Errors count as nothing. */
  result(id: string, text: string, step: number, isError = false) {
    const call = this.pending.get(id);
    if (!call) return;
    this.pending.delete(id);
    if (isError) return;
    const key = `${call.path}#${call.range}`;
    const f = this.files.get(call.path) ?? { reads: 0, repeats: [], rereads: [] };
    f.reads++;
    if (this.fresh.has(key)) f.repeats.push(this.context.copy(countTokens(text), step));
    else if (this.lost.delete(call.path)) f.rereads.push(this.context.copy(countTokens(text), step));
    // A repeat or re-read is FIN_REPEATED_READ's or FIN_COMPACTION_REREAD's; a large new read is FIN_LARGE_READ's.
    else if (text.length >= LARGE_READ_FLOOR * 2) {
      const tokens = countTokens(text);
      if (tokens >= LARGE_READ_FLOOR) this.large.push({ path: call.path, copy: this.context.copy(tokens, step) });
    }
    this.fresh.add(key);
    this.window.add(call.path);
    this.files.set(call.path, f);
  }

  /** The file changed (edit, write, patch): the next read of it is new information. */
  changed(file: string) {
    for (const key of [...this.fresh]) if (key.startsWith(`${file}#`)) this.fresh.delete(key);
    this.lost.delete(file);
  }

  /**
   * Compaction replaced the context with a summary: earlier reads left it. A later read of the same file is not a
   * repeat (FIN_REPEATED_READ) but the content the summary lost (FIN_COMPACTION_REREAD).
   */
  compacted(step: number) {
    this.fresh.clear();
    for (const f of this.window) this.lost.add(f);
    this.window.clear();
    this.context.compacted(step);
  }

  finish(totalSteps: number): { reads: FileReads[]; rereads: LostReads[]; largeReads: LargeRead[] } {
    const files = [...this.files];
    const top = <T extends { path: string }>(rows: T[], tokens: (r: T) => number) =>
      rows.sort((a, b) => tokens(b) - tokens(a) || a.path.localeCompare(b.path)).slice(0, MAX_FILES_PER_SESSION);
    return {
      reads: top(
        files
          .filter(([, f]) => f.repeats.length)
          .map(([p, f]) => ({
            path: redactSecrets(p),
            reads: f.reads,
            repeats: f.repeats.length,
            wastedTokens: f.repeats.reduce((n, r) => n + r.tokens, 0),
            carriedTokens: this.context.carried(f.repeats, totalSteps),
          })),
        (r) => r.wastedTokens,
      ),
      rereads: top(
        files
          .filter(([, f]) => f.rereads.length)
          .map(([p, f]) => ({
            path: redactSecrets(p),
            rereads: f.rereads.length,
            tokens: f.rereads.reduce((n, r) => n + r.tokens, 0),
            carriedTokens: this.context.carried(f.rereads, totalSteps),
          })),
        (r) => r.tokens,
      ),
      largeReads: this.large
        .map(({ path: p, copy }) => ({ path: redactSecrets(p), tokens: copy.tokens, steps: this.context.stays(copy, totalSteps) }))
        .sort((a, b) => b.tokens * (b.steps + 1) - a.tokens * (a.steps + 1) || a.path.localeCompare(b.path))
        .slice(0, MAX_FILES_PER_SESSION),
    };
  }
}

/** Text of a tool result in either log shape: a string, `[{type: "text", text}]`, or Codex's `{"output": ...}` JSON. */
export function resultText(content: unknown): string {
  if (typeof content === "string") {
    if (content.startsWith("{")) {
      try {
        const o = JSON.parse(content);
        if (typeof o?.output === "string") return o.output;
      } catch {
        /* plain text that starts with a brace */
      }
    }
    return content;
  }
  if (Array.isArray(content)) return content.map((c) => (typeof c === "string" ? c : typeof c?.text === "string" ? c.text : "")).join("\n");
  return "";
}

const READERS = new Set(["cat", "nl", "head", "tail", "sed", "bat"]);

/** One spelling per file: on Windows a joined path has `\\` where a logged absolute one may have `/`. */
const located = (file: string, cwd?: string) => toPosix(cwd && !path.isAbsolute(file) ? path.join(cwd, file) : file);

/**
 * The file and range a shell command reads, for agents that read through the shell (Codex). Handles `cat f`,
 * `nl -ba f`, `head -n 50 f`, `sed -n '1,200p' f` and `nl -ba f | sed -n '1,200p'`; anything else is not a read.
 * shortcut: whitespace splitting, no shell quoting rules; paths with spaces are missed, a full parser if that matters.
 */
export function shellRead(command: string, cwd?: string): Pending | undefined {
  if (/[;&<>`$]/.test(command)) return undefined; // chains, redirects and substitutions are not plain reads
  const unquote = (t: string) => t.replace(/^['"]/, "").replace(/['"]$/, "");
  const stages = command.split("|").map((s) => s.trim().split(/\s+/).filter(Boolean).map(unquote));
  if (stages.length > 2) return undefined;
  const [first = [], second] = stages;
  const [tool, ...args] = first;
  if (!tool || !READERS.has(tool)) return undefined;
  if (second && !["sed", "head", "tail"].includes(second[0] ?? "")) return undefined;
  let file: string | undefined;
  if (tool === "sed") {
    // sed -n 'A,Bp' FILE
    if (args[0] !== "-n" || args.length !== 3) return undefined;
    file = args[2];
  } else {
    // One operand: numbers right after a flag are the flag's value (`head -n 50 f`).
    const operands = args.filter((a, i) => !a.startsWith("-") && !(/^\d+$/.test(a) && args[i - 1]?.startsWith("-")));
    if (operands.length !== 1) return undefined;
    file = operands[0];
  }
  if (!file) return undefined;
  const range = [tool, ...args.filter((a) => a !== file), ...(second ?? [])].join(" ");
  return { path: located(file, cwd), range };
}

/** Files an `apply_patch` body touches (`*** Update File: x`, `*** Add File: x`, `*** Delete File: x`). */
export function patchedFiles(patch: string, cwd?: string): string[] {
  const out: string[] = [];
  for (const line of patch.split("\n")) {
    const m = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/.exec(line.trim());
    if (m) out.push(located(m[1]!, cwd));
  }
  return out;
}
