import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pc from "picocolors";
import { statuslineText, type StatuslineLang } from "./statuslineText.js";

/**
 * `ctxmedic statusline` (#84, ADR-050): one short line for an agent's status bar, under 100 ms. It runs on every
 * status refresh, so it scans nothing: it reads the last checkup from `history.json` and today's spend from the
 * session-log parse cache, both in `~/.ctxmedic`. It imports no workspace package (core, zod and the tokenizer
 * would cost more than the budget); the few lines it needs from them are repeated here.
 */

/** Claude Code pipes the session as JSON on stdin: workspace, transcript and the session's own cost. */
interface AgentInput {
  workspace?: { current_dir?: string; project_dir?: string };
  cwd?: string;
  transcript_path?: string;
  cost?: { total_cost_usd?: number };
}

interface VisitLike {
  at?: string;
  root?: string;
  healthScore?: number;
  counts?: { resuscitation?: number; therapy?: number; preventive?: number };
}

const readJson = (file: string): any => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

/**
 * shortcut: stdin is read whenever it is not a terminal; a harness that leaves a pipe open without writing would
 * block. Claude Code closes it; add a flag if another harness does not.
 */
function agentInput(): AgentInput {
  if (process.stdin.isTTY) return {};
  try {
    const text = fs.readFileSync(0, "utf8").trim();
    return text.startsWith("{") ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

/** Sum of today's session costs in the parse cache, as of the last scan; the live session is replaced by `liveUsd`. */
function todayUsd(cache: any, now: Date, liveFile?: string, liveUsd?: number): number | undefined {
  if (!cache?.files && liveUsd === undefined) return undefined;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  let usd = 0;
  for (const [file, entry] of Object.entries<any>(cache?.files ?? {})) {
    if (file === liveFile || !(entry?.stats?.end >= midnight)) continue;
    for (const m of Object.values<any>(entry.stats.models ?? {})) usd += Number(m?.costUsd) || 0;
  }
  return usd + (liveUsd ?? 0);
}

export function statusline(opts: { home?: string; cwd?: string; input?: AgentInput; now?: Date; lang?: StatuslineLang } = {}): string {
  const text = statuslineText[opts.lang ?? "en"];
  const input = opts.input ?? {};
  // Same state folder as core's stateDir(): CTXMEDIC_HOME or the home directory.
  const state = path.join(opts.home ?? (process.env.CTXMEDIC_HOME || os.homedir()), ".ctxmedic");
  const root = path.resolve(input.workspace?.project_dir ?? input.workspace?.current_dir ?? input.cwd ?? opts.cwd ?? process.cwd());
  const raw = readJson(path.join(state, "history.json"));
  const history: VisitLike[] = Array.isArray(raw) ? raw : [];
  const visits = history.filter((v) => v?.root === root && typeof v.healthScore === "number");
  const last = visits.at(-1);
  const prev = visits.at(-2);
  const parts: string[] = [];
  if (!last) parts.push(pc.dim(text.noCheckup));
  else {
    const s = last.healthScore!;
    const color = s >= 90 ? pc.green : s >= 70 ? pc.yellow : pc.red;
    const delta = prev ? s - prev.healthScore! : 0;
    parts.push(`🩺 ${color(String(s))}${delta ? pc.dim(delta > 0 ? ` ↑${delta}` : ` ↓${-delta}`) : ""}`);
    const urgent = last.counts?.resuscitation ?? 0;
    if (urgent) parts.push(pc.red(text.urgent(urgent)));
  }
  const live = input.cost?.total_cost_usd;
  const usd = todayUsd(readJson(path.join(state, "cache.json")), opts.now ?? new Date(), input.transcript_path, typeof live === "number" ? live : undefined);
  if (usd !== undefined) parts.push(text.today(`$${usd.toFixed(2)}`));
  return parts.join(pc.dim(" · "));
}

export function runStatusline(): void {
  const lang = process.argv.includes("--lang") ? (process.argv[process.argv.indexOf("--lang") + 1] as StatuslineLang) : undefined;
  process.stdout.write(`${statusline({ input: agentInput(), lang: lang && lang in statuslineText ? lang : "en" })}\n`);
}
