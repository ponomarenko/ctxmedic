import path from "node:path";
import { countTokens } from "@ctxmedic/core";
import { ContextWindow, type Copy } from "./window.js";

/** Skill loads of one session (ADR-043); aggregates only, the body text is never kept. */
export interface SkillUse {
  /** Bare name, without a `plugin:` prefix. */
  name: string;
  /** Bodies injected into the context. */
  loads: number;
  /** Loads beyond the first within one compaction epoch. */
  repeats: number;
  /** Largest body seen. */
  bodyTokens: number;
  /** bodyTokens × repeats. */
  wastedTokens: number;
  /** Token-steps the repeated copies stay in context. */
  carriedTokens: number;
  /** Cost of each invocation's window: from the call to the step before the next user prompt. */
  windowsUsd: number[];
}

/** Skills kept per session, to keep the parse cache small. */
export const MAX_SKILLS_PER_SESSION = 30;

export const skillName = (raw: string): string =>
  /(^|[/\\])SKILL\.md$/.test(raw) ? path.basename(path.dirname(raw)) : (raw.split(":").pop() ?? raw).replace(/^\//, "");

interface Call {
  name: string;
  step: number;
  /** A read of the SKILL.md file, not the harness loading the skill. */
  viaRead: boolean;
  load?: { copy: Copy; step: number };
}

export class SkillTracker {
  private calls = new Map<string, Call>();
  private prompts: number[] = [];
  private context = new ContextWindow();
  /** Skills whose SKILL.md was edited in the session: their file reads are authoring, not use. */
  private edited = new Set<string>();

  /** An invocation made at step index `step`: a Skill tool call or slash command, or a SKILL.md read (`viaRead`). */
  call(id: string, raw: string, step: number, viaRead = false) {
    this.calls.set(id, { name: skillName(raw), step, viaRead });
  }

  /** The body for invocation `id` arrived. Only a body counts as a load; the text is measured, then dropped. */
  body(id: string, text: string, step: number) {
    const c = this.calls.get(id);
    if (!c || c.load) return;
    c.load = { copy: this.context.copy(countTokens(text), step), step: c.step };
  }

  /** A SKILL.md was edited: someone is writing that skill, so its reads in this session are not loads. */
  changed(file: string) {
    this.edited.add(skillName(file));
  }

  /** A real user prompt at step index `step`: windows opened before it end here. */
  prompt(step: number) {
    this.prompts.push(step);
  }

  compacted(step: number) {
    this.context.compacted(step);
  }

  finish(stepCostsUsd: number[]): SkillUse[] {
    const total = stepCostsUsd.length;
    const windowCost = (from: number) => {
      const to = this.prompts.find((p) => p > from) ?? total;
      return stepCostsUsd.slice(from, to).reduce((n, c) => n + c, 0);
    };
    const skills = new Map<string, { loads: number; bodyTokens: number; epochs: Set<number>; repeats: Copy[]; windows: number[] }>();
    for (const c of this.calls.values()) {
      if (c.viaRead && this.edited.has(c.name)) continue; // authoring the skill, not using it
      const s = skills.get(c.name) ?? { loads: 0, bodyTokens: 0, epochs: new Set<number>(), repeats: [], windows: [] };
      skills.set(c.name, s); // a call without a body ("already loaded") still names the skill, with no window
      if (!c.load) continue;
      const { copy } = c.load;
      if (s.epochs.has(copy.epoch)) s.repeats.push(copy);
      s.epochs.add(copy.epoch);
      s.loads++;
      s.bodyTokens = Math.max(s.bodyTokens, copy.tokens);
      s.windows.push(c.load.step);
    }
    return [...skills]
      .map(([name, s]) => ({
        name,
        loads: s.loads,
        repeats: s.repeats.length,
        bodyTokens: s.bodyTokens,
        wastedTokens: s.repeats.reduce((n, c) => n + c.tokens, 0),
        carriedTokens: this.context.carried(s.repeats, total),
        windowsUsd: s.windows.map(windowCost),
      }))
      .sort((a, b) => b.loads - a.loads)
      .slice(0, MAX_SKILLS_PER_SESSION);
  }
}
