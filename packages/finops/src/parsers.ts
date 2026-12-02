import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { countTokens } from "@ctxmedic/core";
import { costOf } from "./pricing.js";
import { CommandTracker, type CommandRuns } from "./commands.js";
import { FetchTracker, type UrlFetches } from "./fetches.js";
import { claudeImageTokens, dataUrlBase64, ImageTracker, openaiImageTokens, type LargeImage } from "./images.js";
import { OutputTracker, type LargeOutputs } from "./outputs.js";
import { patchedFiles, ReadTracker, resultText, shellRead, type FileReads, type LargeRead, type LostReads } from "./reads.js";
import { SkillTracker, type SkillUse } from "./skills.js";

export interface Usage {
  steps: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  costUsd: number;
}

export interface SessionStats {
  file: string;
  harness: "claude-code" | "codex" | "cursor";
  start?: string;
  end?: string;
  steps: number;
  models: Record<string, Usage>;
  mcpCalls: Record<string, number>;
  /** Tokens of tool definitions per MCP server, measured from the log (largest seen in the session). */
  mcpSchemaTokens: Record<string, number>;
  compactions: number;
  maxContext: number;
  /** Steps whose prompt context exceeded SNOWBALL_CONTEXT, and the tokens above the healthy baseline. */
  heavySteps: number;
  heavyExcessTokens: number;
  /** Files read again while unchanged (FIN_REPEATED_READ); aggregates only, no tool inputs or outputs. */
  reads: FileReads[];
  /** Files read again after compaction (FIN_COMPACTION_REREAD); aggregates only. */
  rereads: LostReads[];
  /** Large first reads of files, with the steps they stay in context (FIN_LARGE_READ); sizes only. */
  largeReads: LargeRead[];
  /** Large images sent to the model, with the steps they stay in context (FIN_LARGE_IMAGE); sizes only. */
  images: LargeImage[];
  /** Cache-write tokens at the 1-hour rate (Claude Code); the rest were written at the 5-minute rate. */
  cacheWrite1h?: number;
  /** Shell commands run again with nothing changed in between (FIN_REPEATED_COMMAND); aggregates only. */
  commands: CommandRuns[];
  /** Large shell outputs per command family (FIN_LARGE_OUTPUT); sizes only. */
  outputs: LargeOutputs[];
  /** URLs fetched again in one session (FIN_REPEATED_FETCH); aggregates only, no page content. */
  fetches: UrlFetches[];
  /** Skill loads and cost windows (FIN_*_SKILL, ADR-043); aggregates only. */
  skills: SkillUse[];
  /** Working directory the session ran in, from the log. */
  cwd?: string;
}

export const SNOWBALL_CONTEXT = 100_000;
export const HEALTHY_CONTEXT = 40_000;

const MCP = /^mcp__(.+?)(?:__|$)/;
const SKILL_FILE = /(^|[/\\])SKILL\.md$/;
const SKILL_BODY = /^Base directory for this skill:/;
const SLASH = /<command-name>\/([^<\s]+)<\/command-name>/;

/** Text of a user line's content (string or text blocks). */
const userText = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((c: any) => (c?.type === "text" ? String(c.text ?? "") : "")).join("") : "";

function blank(file: string, harness: SessionStats["harness"]): SessionStats {
  return { file, harness, steps: 0, models: {}, mcpCalls: {}, mcpSchemaTokens: {}, compactions: 0, maxContext: 0, heavySteps: 0, heavyExcessTokens: 0, reads: [], rereads: [], largeReads: [], images: [], commands: [], outputs: [], fetches: [], skills: [] };
}

function addStep(s: SessionStats, model: string, u: { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h?: number }) {
  const m = (s.models[model] ??= { steps: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0 });
  m.steps++;
  m.input += u.input;
  m.output += u.output;
  m.cacheRead += u.cacheRead;
  m.cacheWrite += u.cacheWrite;
  m.costUsd += costOf(model, u);
  s.steps++;
  const ctx = u.input + u.cacheRead + u.cacheWrite;
  s.maxContext = Math.max(s.maxContext, ctx);
  if (ctx > SNOWBALL_CONTEXT) s.heavySteps++, (s.heavyExcessTokens += ctx - HEALTHY_CONTEXT);
}

const mcp = (s: SessionStats, name: unknown): boolean => {
  const m = typeof name === "string" && MCP.exec(name);
  if (m) s.mcpCalls[m[1]!] = (s.mcpCalls[m[1]!] ?? 0) + 1;
  return Boolean(m);
};

const server = (name: unknown) => (typeof name === "string" ? MCP.exec(name)?.[1] : undefined);

/** Records the size of each MCP server's tool definitions; keeps the largest seen (servers can add tools mid-session). */
function schemas(s: SessionStats, defs: Record<string, unknown[]>) {
  for (const [name, d] of Object.entries(defs)) s.mcpSchemaTokens[name] = Math.max(s.mcpSchemaTokens[name] ?? 0, countTokens(JSON.stringify(d)));
}

async function* lines(file: string): AsyncGenerator<any> {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    try {
      yield JSON.parse(line);
    } catch {
      /* malformed line: skip (ADR-011) */
    }
  }
}

const stamp = (s: SessionStats, ts: unknown) => {
  if (typeof ts !== "string") return;
  if (!s.start || ts < s.start) s.start = ts;
  if (!s.end || ts > s.end) s.end = ts;
};

/** Claude Code: ~/.claude/projects/<project>/<session>.jsonl */
export async function parseClaude(file: string): Promise<SessionStats> {
  const s = blank(file, "claude-code");
  const steps = new Map<string, { model: string; usage: any }>();
  const stepIndex = new Map<string, number>();
  /** Read calls of SKILL.md files: their result is the skill body. */
  const skillReads = new Set<string>();
  const reads = new ReadTracker();
  const cmds = new CommandTracker();
  const outs = new OutputTracker();
  const fetches = new FetchTracker();
  const images = new ImageTracker();
  const skills = new SkillTracker();
  let slash: { name: string; step: number } | undefined;
  let slashes = 0;
  for await (const l of lines(file)) {
    stamp(s, l.timestamp);
    if (typeof l.cwd === "string") s.cwd ??= l.cwd;
    if ((l.type === "system" && l.subtype === "compact_boundary") || l.isCompactSummary)
      s.compactions++, reads.compacted(steps.size), outs.compacted(steps.size), fetches.compacted(steps.size), images.compacted(steps.size), skills.compacted(steps.size);
    if (l.type === "user" && !l.isCompactSummary) {
      const content = l.message?.content;
      const text = userText(content);
      if (l.isMeta) {
        // A skill body: tied to its Skill call, or to the slash command just before it.
        if (SKILL_BODY.test(text)) {
          if (typeof l.sourceToolUseID === "string") skills.body(l.sourceToolUseID, text, steps.size);
          else if (slash) {
            const id = `slash-${slashes++}`;
            skills.call(id, slash.name, slash.step), skills.body(id, text, steps.size);
          }
        }
        slash = undefined;
      } else if (!(Array.isArray(content) && content.some((c: any) => c?.type === "tool_result"))) {
        // A real prompt (typed text or a slash command) ends the open skill windows.
        skills.prompt(steps.size);
        const m = SLASH.exec(text);
        slash = m ? { name: m[1]!, step: steps.size } : undefined;
      }
    }
    if (l.type === "user" && Array.isArray(l.message?.content))
      for (const c of l.message.content)
        // Pasted images sit in the prompt, screenshots in tool results.
        for (const b of c?.type === "image" ? [c] : c?.type === "tool_result" && Array.isArray(c.content) ? c.content : [])
          if (b?.type === "image" && b.source?.type === "base64" && typeof b.source.data === "string") images.add(b.source.data, steps.size, claudeImageTokens);
    if (l.type === "user" && Array.isArray(l.message?.content))
      for (const c of l.message.content)
        if (c?.type === "tool_result") {
          const text = resultText(c.content);
          if (c.is_error !== true && skillReads.delete(c.tool_use_id)) skills.body(c.tool_use_id, text, steps.size);
          reads.result(c.tool_use_id, text, steps.size, c.is_error === true);
          cmds.result(c.tool_use_id, text, steps.size);
          outs.result(c.tool_use_id, text, steps.size);
          fetches.result(c.tool_use_id, text, steps.size, c.is_error === true);
        }
    // The request shape lists the tool definitions sent with every request.
    if (l.type === "api-request-shape" && Array.isArray(l.shape?.tools)) {
      const defs: Record<string, unknown[]> = {};
      for (const t of l.shape.tools) {
        const name = server(t?.name);
        if (name) (defs[name] ??= []).push(t);
      }
      schemas(s, defs);
    }
    if (l.type !== "assistant" || !l.message?.usage) continue;
    const msg = l.message;
    if (msg.model === "<synthetic>") continue;
    // One API response is logged as several lines (one per content block) sharing message.id.
    const key = msg.id ?? l.uuid;
    if (!steps.has(key)) stepIndex.set(key, steps.size);
    steps.set(key, { model: msg.model ?? "unknown", usage: msg.usage });
    for (const c of Array.isArray(msg.content) ? msg.content : []) {
      if (c?.type !== "tool_use") continue;
      mcp(s, c.name);
      const input = c.input ?? {};
      const at = stepIndex.get(key)!;
      if (c.name === "Skill" && typeof input.skill === "string") skills.call(c.id, input.skill, at);
      // A SKILL.md read is a skill load (FIN_REPEATED_SKILL), not a file read (FIN_REPEATED_READ).
      else if (c.name === "Read" && typeof input.file_path === "string" && SKILL_FILE.test(input.file_path)) skills.call(c.id, input.file_path, at, true), skillReads.add(c.id);
      else if (c.name === "Read" && typeof input.file_path === "string") reads.readCall(c.id, input.file_path, `${input.offset ?? ""}:${input.limit ?? ""}`);
      else if (["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(c.name)) {
        const edited = input.file_path ?? input.notebook_path;
        reads.changed(edited), cmds.changed();
        if (typeof edited === "string" && SKILL_FILE.test(edited)) skills.changed(edited);
      }
      else if (c.name === "Bash" && typeof input.command === "string") cmds.call(c.id, input.command), outs.call(c.id, input.command);
      else if (c.name === "WebFetch" && typeof input.url === "string") fetches.call(c.id, input.url);
    }
  }
  ({ reads: s.reads, rereads: s.rereads, largeReads: s.largeReads } = reads.finish(steps.size));
  s.commands = cmds.finish(steps.size);
  s.outputs = outs.finish(steps.size);
  s.fetches = fetches.finish(steps.size);
  s.images = images.finish(steps.size);
  const costs: number[] = [];
  for (const { model, usage: u } of steps.values()) {
    const usage = {
      input: u.input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
      cacheWrite1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
    };
    addStep(s, model, usage);
    s.cacheWrite1h = (s.cacheWrite1h ?? 0) + usage.cacheWrite1h;
    costs.push(costOf(model, usage));
  }
  s.skills = skills.finish(costs);
  return s;
}

/** Codex CLI: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl */
export async function parseCodex(file: string): Promise<SessionStats> {
  const s = blank(file, "codex");
  let model = "gpt-5";
  let lastTotal = -1;
  const reads = new ReadTracker();
  const cmds = new CommandTracker();
  const outs = new OutputTracker();
  const fetches = new FetchTracker();
  const images = new ImageTracker();
  const skills = new SkillTracker();
  const costs: number[] = [];
  for await (const l of lines(file)) {
    stamp(s, l.timestamp);
    const p = l.payload ?? {};
    if ((l.type === "session_meta" || l.type === "turn_context") && typeof p.cwd === "string") s.cwd ??= p.cwd;
    // Each user turn starts with a turn_context line: it ends the open skill windows.
    if (l.type === "turn_context") skills.prompt(s.steps);
    if (l.type === "response_item") codexTools(reads, cmds, outs, skills, p, s.steps);
    // Images in tool output (screenshots) and in user messages, as data URLs.
    if (l.type === "response_item" && (p.type === "function_call_output" || (p.type === "message" && p.role === "user")))
      for (const c of Array.isArray(p.output) ? p.output : Array.isArray(p.content) ? p.content : []) {
        const data = c?.type === "input_image" ? dataUrlBase64(c.image_url?.url ?? c.image_url) : undefined;
        if (data) images.add(data, s.steps, (w, h) => openaiImageTokens(w, h, c.detail));
      }
    // Codex logs which page web search opened, not what it returned: fetches are counted, their tokens are not.
    if (l.type === "response_item" && p.type === "web_search_call" && p.action?.type === "open_page" && typeof p.action.url === "string") {
      const id = `web-${s.steps}-${p.id ?? ""}`;
      fetches.call(id, p.action.url), fetches.result(id, "", s.steps, p.status === "failed");
    }
    if (l.type === "turn_context" && typeof p.model === "string") model = p.model;
    else if (l.type === "compacted") s.compactions++, reads.compacted(s.steps), outs.compacted(s.steps), fetches.compacted(s.steps), images.compacted(s.steps), skills.compacted(s.steps);
    else if (l.type === "response_item" && p.type === "additional_tools" && Array.isArray(p.tools))
      // Each MCP server is one `mcp__<server>` namespace holding its tool definitions.
      schemas(s, Object.fromEntries(p.tools.flatMap((ns: any) => (ns?.type === "namespace" && server(ns.name) ? [[server(ns.name)!, ns.tools ?? []]] : []))));
    else if (l.type === "response_item" && /function_call|custom_tool_call|mcp_tool_call/.test(p.type ?? "")) mcp(s, p.namespace) || mcp(s, p.name);
    else if (l.type === "event_msg" && p.type === "token_count" && p.info?.last_token_usage) {
      const total = p.info.total_token_usage?.total_tokens ?? -2;
      if (total === lastTotal) continue; // repeated rate-limit refresh, not a new step
      lastTotal = total;
      const u = p.info.last_token_usage;
      const cached = u.cached_input_tokens ?? 0;
      const write = u.cache_write_input_tokens ?? 0;
      // OpenAI input_tokens include the cached part.
      const usage = { input: Math.max(0, (u.input_tokens ?? 0) - cached - write), output: u.output_tokens ?? 0, cacheRead: cached, cacheWrite: write };
      addStep(s, model, usage);
      costs.push(costOf(model, usage));
    }
  }
  s.skills = skills.finish(costs);
  ({ reads: s.reads, rereads: s.rereads, largeReads: s.largeReads } = reads.finish(s.steps));
  s.commands = cmds.finish(s.steps);
  s.outputs = outs.finish(s.steps);
  s.fetches = fetches.finish(s.steps);
  s.images = images.finish(s.steps);
  return s;
}

/**
 * Codex tool calls: it reads files through the shell (`cat`, `sed -n`, `nl -ba`), runs commands with `shell` or
 * `exec_command`, and changes files with `apply_patch`.
 */
function codexTools(reads: ReadTracker, cmds: CommandTracker, outs: OutputTracker, skills: SkillTracker, p: any, step: number) {
  if (p.type === "function_call_output" || p.type === "custom_tool_call_output") {
    const text = resultText(p.output);
    skills.body(p.call_id, text, step);
    reads.result(p.call_id, text, step);
    outs.result(p.call_id, text, step);
    return cmds.result(p.call_id, text, step);
  }
  const patched = (files: string[]) => {
    for (const f of files) reads.changed(f), SKILL_FILE.test(f) && skills.changed(f);
    cmds.changed();
  };
  if (p.type === "custom_tool_call" && p.name === "apply_patch") return patched(patchedFiles(String(p.input ?? "")));
  if (p.type !== "function_call") return;
  let args: any = {};
  try {
    args = typeof p.arguments === "string" ? JSON.parse(p.arguments) : (p.arguments ?? {});
  } catch {
    return;
  }
  if (p.name === "apply_patch") return patched(patchedFiles(String(args.input ?? ""), args.workdir));
  // `shell` takes argv (["bash", "-lc", "script"]); `exec_command` takes a command line.
  const argv = args.command ?? args.cmd;
  const script = Array.isArray(argv) ? (argv[0] === "bash" || argv[0] === "sh" || argv[0] === "zsh" ? String(argv.at(-1)) : argv.join(" ")) : String(argv ?? "");
  if (!script.trim()) return;
  if (script.trimStart().startsWith("apply_patch")) return patched(patchedFiles(script, args.workdir));
  const read = shellRead(script, args.workdir);
  // A SKILL.md read is a skill load (FIN_REPEATED_SKILL), not a file read (FIN_REPEATED_READ).
  // shortcut: a partial read (sed -n 1,80p) counts as a full load; split by range if fixtures show inflated costs.
  if (read && SKILL_FILE.test(read.path)) skills.call(p.call_id, read.path, step, true);
  else if (read) reads.readCall(p.call_id, read.path, read.range);
  // A file read is FIN_REPEATED_READ's; every other command is tracked here.
  else cmds.call(p.call_id, script), outs.call(p.call_id, script);
}

/** Cursor agent transcripts carry no token usage: steps and tool calls only (best effort). */
export async function parseCursor(file: string): Promise<SessionStats> {
  const s = blank(file, "cursor");
  for await (const l of lines(file)) {
    stamp(s, l.timestamp);
    const role = l.role ?? l.message?.role;
    if (role !== "assistant") continue;
    s.steps++;
    const content = l.content ?? l.message?.content;
    for (const c of Array.isArray(content) ? content : []) if (c?.type === "tool_use" || c?.type === "tool-call") mcp(s, c.name ?? c.toolName);
  }
  if (!s.end) {
    const t = fs.statSync(file).mtime.toISOString();
    s.start ??= t;
    s.end = t;
  }
  return s;
}

export const LOG_SOURCES: { harness: SessionStats["harness"]; glob: string; parse: (f: string) => Promise<SessionStats> }[] = [
  { harness: "claude-code", glob: "~/.claude/projects/**/*.jsonl", parse: parseClaude },
  { harness: "codex", glob: "~/.codex/sessions/**/rollout-*.jsonl", parse: parseCodex },
  { harness: "cursor", glob: "~/.cursor/projects/*/agent-transcripts/*.jsonl", parse: parseCursor },
];

export const sessionName = (f: string) => path.basename(f, ".jsonl");
