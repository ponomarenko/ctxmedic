import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { parseFrontmatter } from "../parse.js";
import type { Finding } from "../schema.js";
import { docsUrl, type Rule } from "./types.js";

const ID = "INFO_SKILL_STRUCTURE";

const Options = z.object({
  /** Numbered steps from which a skill counts as a procedure, when two of them run a command (two shell blocks also count). */
  minSteps: z.number().int().positive().default(3),
});

const FENCE = /^ {0,3}(```|~~~)([^\n]*)\n[\s\S]*?^ {0,3}\1[^\S\n]*$/gm;
const SHELL = /^(bash|sh|shell|zsh|console|terminal|powershell|pwsh|cmd)\b/i;
const STEP = /^ {0,3}(\d+[.)]\s+\S|#{1,6}\s*step\s+\d+).*$/gim;
const VERIFY =
  /\b(verify|verifies|check(s|ed)?|confirm|expect(ed)?|should (see|print|return|show|output|pass|succeed)|exit (code|status)|succeeds|passes|assert)\b/i;
const RECOVERY_HEADING = /^#{1,6}\s+.*\b(errors?|fail(s|ure|ures)?|troubleshoot\w*|recover\w*|pitfalls|gotchas|problems|went wrong|goes wrong)\b.*$/gim;
// A line that says what to do when a step fails counts as recovery even without its own section.
const RECOVERY_LINE = /^\s*([-*]\s+|\|\s*)?(\*\*)?(if|when)\b[^\n]*\b(fails?|errors?|goes wrong|is missing|times? out)\b[^\n]*$/gim;
const RETRY = /\b(retry|try again|re-?run)\b/i;

interface Section {
  body: string;
}

/** The text under each heading that matches, up to the next heading of the same or a higher level. */
function sections(text: string, heading: RegExp): Section[] {
  const out: Section[] = [];
  for (const m of text.matchAll(heading)) {
    const level = m[0].match(/^#+/)![0].length;
    const rest = text.slice(m.index! + m[0].length);
    const next = rest.search(new RegExp(`^#{1,${level}}\\s`, "m"));
    out.push({ body: next < 0 ? rest : rest.slice(0, next) });
  }
  return out;
}

/**
 * Structure of procedure skills (ADR-042): numbered steps, a way to check each result, and what to do when a
 * step fails. Skills that are references or style guides are not procedures and get no structure findings.
 * A `.mcp.json` next to any skill is reported: it preloads tool definitions into every session.
 */
export const skillStructure: Rule<z.infer<typeof Options>> = {
  id: ID,
  meta: {
    description: "Give procedure skills numbered steps, result checks and error recovery",
    type: "suggestion",
    docs: docsUrl(ID),
    fixable: false,
    options: Options,
  },
  check: ({ files }, { minSteps }) => {
    const out: Finding[] = [];
    const seen = new Set<string>();
    const report = (rel: string, severity: Finding["severity"], problem: string, message: string) =>
      out.push({ ruleId: ID, severity, message: `${rel}: ${message}`, files: [rel], data: { problem } });
    for (const f of files) {
      if (f.role !== "skill" || !f.text || f.broken) continue;
      const real = f.realpath ?? f.path;
      if (seen.has(real)) continue; // a symlinked skill is one skill
      seen.add(real);

      if (fs.existsSync(path.join(path.dirname(real), ".mcp.json")))
        report(f.rel, "warning", "mcp-config", "ships a .mcp.json that loads its tool definitions into every session; call the tools from a script instead");

      const { body } = parseFrontmatter(f.text);
      const fences = [...body.matchAll(FENCE)];
      const shellBlocks = fences.filter((m) => SHELL.test(m[2]!.trim())).length;
      const prose = body.replace(FENCE, "");
      const stepLines = prose.match(STEP) ?? [];
      const steps = stepLines.length;
      // Numbered tips are not a runbook: steps must run commands (inline code) or be "Step N" headings.
      const commandSteps = stepLines.filter((l) => /`|^\s*#/.test(l)).length;
      if (!(steps >= minSteps && commandSteps >= 2) && shellBlocks < 2) continue; // not a procedure

      if (steps === 0) report(f.rel, "info", "unnumbered", `${shellBlocks} shell blocks but no numbered steps`);
      // shortcut: checks the whole skill, not each step; upgrade to per-step if fixtures show misses.
      if (!VERIFY.test(prose)) report(f.rel, "info", "no-verification", "no step says how to check its result");
      // Recovery text: sections under an error heading, plus "If X fails, ..." lines anywhere.
      const recovery = [...sections(prose, RECOVERY_HEADING).map((s) => s.body), ...(prose.match(RECOVERY_LINE) ?? [])];
      if (!recovery.length) report(f.rel, "info", "no-recovery", "no section or line says what to do when a step fails");
      // Retry-only: no command (inline code) and no table of failures anywhere in the recovery text.
      else if (recovery.every((t) => RETRY.test(t) && !/[`|]/.test(t)))
        report(f.rel, "info", "retry-only", "error recovery only says to retry; name each failure and its fix");
    }
    return out;
  },
};
