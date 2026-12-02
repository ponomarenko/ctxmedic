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
  loaded: boolean;
}

export class SkillTracker {
  private calls = new Map<string, Call>();
  private prompts: number[] = [];
  private context = new ContextWindow();
  private skills = new Map<string, { loads: number; bodyTokens: number; epochs: Set<number>; repeats: Copy[]; windows: number[] }>();

  /** An invocation made at step index `step` (Skill tool call, slash command or SKILL.md read). */
  call(id: string, raw: string, step: number) {
    this.calls.set(id, { name: skillName(raw), step, loaded: false });
  }

  /** The body for invocation `id` arrived. Only a body counts as a load; the text is measured, then dropped. */
  body(id: string, text: string, step: number) {
    const c = this.calls.get(id);
    if (!c || c.loaded) return;
    c.loaded = true;
    const tokens = countTokens(text);
    const s = this.skills.get(c.name) ?? { loads: 0, bodyTokens: 0, epochs: new Set<number>(), repeats: [], windows: [] };
    const copy = this.context.copy(tokens, step);
    if (s.epochs.has(copy.epoch)) s.repeats.push(copy);
    s.epochs.add(copy.epoch);
    s.loads++;
    s.bodyTokens = Math.max(s.bodyTokens, tokens);
    s.windows.push(c.step);
    this.skills.set(c.name, s);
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
    // Calls that never loaded a body still name the skill (an "already loaded" call), with no window.
    for (const c of this.calls.values())
      if (!this.skills.has(c.name)) this.skills.set(c.name, { loads: 0, bodyTokens: 0, epochs: new Set(), repeats: [], windows: [] });
    return [...this.skills]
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
