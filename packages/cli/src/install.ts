import fs from "node:fs";
import path from "node:path";
import type { FixOp, HarnessProfile } from "@ctxmedic/core";

export const SKILL_NAME = "ctxmedic";
export const BLOCK_START = "<!-- ctxmedic:start -->";
export const BLOCK_END = "<!-- ctxmedic:end -->";
const BLOCK = new RegExp(`\\n*${BLOCK_START}[\\s\\S]*?${BLOCK_END}\\n?`);

export interface InstallTexts {
  skill: string;
  block: string;
}

/** One file `install` writes for a harness, and what it does there. */
export interface InstallTarget {
  harness: string;
  /** Path relative to the root, as the harness profile names it. */
  file: string;
  kind: "skill" | "block";
}

/**
 * Where `ctxmedic install` writes for each harness (#79, ADR-054): a skill where the harness has project skills,
 * otherwise a delimited block in its main instruction file. Harnesses that share a file (AGENTS.md, or a symlink
 * to one) get one target.
 */
export function installTargets(root: string, list: HarnessProfile[]): InstallTarget[] {
  const seen = new Set<string>();
  const out: InstallTarget[] = [];
  for (const h of list) {
    const skill = h.files.skill?.project?.[0];
    const file = skill ? skill.replaceAll("*", SKILL_NAME) : h.files.instructions?.project?.[0];
    if (!file) continue;
    const real = realOrSelf(path.join(root, file));
    if (seen.has(real)) continue;
    seen.add(real);
    out.push({ harness: h.id, file, kind: skill ? "skill" : "block" });
  }
  return out;
}

/** Harnesses this project already uses: one of their project instruction files exists. `install all` picks these. */
export const inUse = (root: string, list: HarnessProfile[]) =>
  list.filter((h) => h.files.instructions?.project?.some((f) => fs.existsSync(path.join(root, f))));

const realOrSelf = (p: string) => (fs.existsSync(p) ? fs.realpathSync(p) : p);
const read = (p: string) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined);
const withoutBlock = (text: string) => text.replace(BLOCK, "\n\n").replace(/\n{2,}$/, "\n");

/**
 * The op that installs (or uninstalls) one target, or undefined when nothing would change. Writes go to the
 * real file behind a symlink, so a shared file stays shared.
 */
export function targetOp(root: string, t: InstallTarget, texts: InstallTexts, mode: "install" | "uninstall"): FixOp | undefined {
  const p = realOrSelf(path.join(root, t.file));
  const now = read(p);
  if (t.kind === "skill") {
    if (mode === "install") return now === texts.skill ? undefined : { kind: "write", path: p, content: texts.skill };
    return now === undefined ? undefined : { kind: "remove", path: p };
  }
  const rest = now === undefined ? "" : withoutBlock(now);
  if (mode === "uninstall") {
    if (now === undefined || rest === now) return undefined;
    // A file that held only the block was created by install: remove it rather than leave it empty.
    return rest.trim() ? { kind: "write", path: p, content: rest } : { kind: "remove", path: p };
  }
  const content = `${rest.trim() ? `${rest.trimEnd()}\n\n` : ""}${BLOCK_START}\n${texts.block.trim()}\n${BLOCK_END}\n`;
  return content === now ? undefined : { kind: "write", path: p, content };
}
