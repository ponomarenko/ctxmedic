import { z } from "zod";
import { segment } from "../instructions.js";
import type { Finding } from "../schema.js";
import { redactSecrets } from "../secrets.js";
import { countTokens } from "../tokens.js";
import { docsUrl, type Rule } from "./types.js";

const ID = "INFO_NO_EFFECT_INSTRUCTION";

/**
 * Phrase templates (ADR-029). A template matches a whole instruction, never part of one, so "Write tests with
 * Vitest" is not caught by "write {adj} tests". Syntax, word by word: `word`, `(a|b)` one of, `[a|b]` optional
 * one of, `{adj}` one or more vague adjectives ("clean", "clean and maintainable"). A hyphen joins the words of
 * one alternative (`common-sense`). Matching ignores case, punctuation, "please" and "always".
 */
export const NO_EFFECT_PHRASES = [
  "write {adj} code",
  "write {adj} tests",
  "(write|produce|generate) [the] code [that|which] (is|stays) {adj}",
  "(keep|make) [the|your|all] code {adj}",
  "[the|your|all] code (is|stays|remains) {adj}",
  "[the|your|all] code (should|must|has-to) (be|stay|remain) {adj}",
  "(follow|use|apply) [the|good|industry|coding|software] best practices",
  "(follow|use|apply) [the] (good|industry|coding|software) (standards|practices|principles)",
  "(follow|use|apply) [the] (good|industry) coding (standards|practices|principles|conventions)",
  "(avoid|prevent) (bugs|mistakes|errors)",
  "(do-not|never) (make|write|introduce|create) [any] (bugs|mistakes|errors)",
  "be (careful|thorough|smart|professional|diligent|meticulous)",
  "use [your] (common-sense|judgment|judgement)",
  "use [your] (best|good) (judgment|judgement)",
  "do your best",
  "do a (good|great) job",
];

export const NO_EFFECT_ADJECTIVES = [
  "clean", "good", "great", "nice", "readable", "maintainable", "high-quality", "quality", "efficient", "elegant",
  "robust", "simple", "proper", "well-structured", "well-written", "well-organized", "beautiful", "idiomatic",
  "solid", "best", "production-ready", "production-grade", "scalable", "bug-free", "error-free", "optimal",
  "performant", "modern", "professional", "understandable", "perfect", "excellent", "reliable", "secure",
  "consistent", "testable", "correct",
];

/** Words before or after the core phrase that do not change it ("Make sure to …", "… at all times"). */
const PREFIXES = [
  "you should", "you must", "you will", "make sure to", "make sure you", "make sure that", "make sure", "be sure to",
  "ensure that", "ensure", "remember to", "try to", "strive to", "aim to", "it is important to", "important", "note",
].map((p) => p.split(" "));
const SUFFIXES = ["at all times", "whenever possible", "where possible", "when possible", "if possible", "as much as possible", "in all cases", "everywhere"].map((p) => p.split(" "));
const IGNORED = new Set(["please", "always"]);
// Vague lines are short; longer ones carry specifics, and the cap bounds the matcher's work.
const MAX_WORDS = 24;

const Options = z.object({
  /** More templates, in the syntax of the built-in ones; added to them. */
  phrases: z.array(z.string().min(1)).default([]),
});

type Slot = { kind: "adj" } | { kind: "words"; alts: string[][]; optional: boolean };

function parseTemplate(t: string): Slot[] {
  return t
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .map((tok): Slot => {
      if (tok === "{adj}") return { kind: "adj" };
      const optional = tok.startsWith("[") && tok.endsWith("]");
      const group = optional || (tok.startsWith("(") && tok.endsWith(")"));
      const body = group ? tok.slice(1, -1) : tok;
      return { kind: "words", optional, alts: body.split("|").map((a) => a.split("-").filter(Boolean)) };
    });
}

/** Lowercase words, contractions spelled out, Markdown and punctuation gone. */
export function instructionWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/n't\b/g, " not")
    .replace(/[^a-z0-9']+/g, " ")
    .split(" ")
    .filter((w) => w && !IGNORED.has(w));
}

const startsWith = (words: string[], at: number, seq: string[]) => seq.every((w, k) => words[at + k] === w);

/** Positions after a run of adjectives starting at `at` ("clean", "clean and maintainable", "clean, simple"). */
function adjRuns(words: string[], at: number, adjectives: string[][]): number[] {
  const ends: number[] = [];
  const seen = new Set<number>();
  let frontier = [at];
  while (frontier.length) {
    const next: number[] = [];
    for (const i of frontier)
      for (const a of adjectives)
        if (startsWith(words, i, a)) {
          const j = i + a.length;
          if (seen.has(j)) continue;
          seen.add(j);
          ends.push(j);
          next.push(j);
          if (words[j] === "and" || words[j] === "or") next.push(j + 1);
        }
    frontier = next;
  }
  return ends;
}

/** True when `slots` cover words[at..] exactly. Each (slot, position) pair is tried once. */
function matches(words: string[], slots: Slot[], adjectives: string[][]): boolean {
  const seen = new Set<string>();
  const go = (at: number, s: number): boolean => {
    if (s === slots.length) return at === words.length;
    const key = `${at}:${s}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const slot = slots[s]!;
    if (slot.kind === "adj") return adjRuns(words, at, adjectives).some((j) => go(j, s + 1));
    return slot.alts.some((alt) => startsWith(words, at, alt) && go(at + alt.length, s + 1)) || (slot.optional && go(at, s + 1));
  };
  return go(0, 0);
}

/** Drops leading fillers ("you should", "make sure to") and trailing ones ("at all times"). */
function core(words: string[]): string[] {
  let start = 0;
  let end = words.length;
  for (let again = true; again; ) {
    again = false;
    for (const p of PREFIXES)
      if (start + p.length < end && startsWith(words, start, p)) {
        start += p.length;
        again = true;
        break;
      }
  }
  for (const s of SUFFIXES) if (end - s.length > start && s.every((w, k) => words[end - s.length + k] === w)) end -= s.length;
  return words.slice(start, end);
}

/** The template a whole instruction matches, or undefined. */
export function noEffectPhrase(text: string, templates: string[] = NO_EFFECT_PHRASES): string | undefined {
  const words = instructionWords(text);
  if (!words.length || words.length > MAX_WORDS) return undefined;
  const c = core(words);
  const adjectives = NO_EFFECT_ADJECTIVES.map((a) => a.split("-"));
  return templates.find((t) => matches(c, parseTemplate(t), adjectives));
}

const PREVIEW = 80;
const preview = (text: string) => {
  const safe = redactSecrets(text);
  return safe.length > PREVIEW ? `${safe.slice(0, PREVIEW - 1)}…` : safe;
};

export const noEffectInstruction: Rule<z.infer<typeof Options>> = {
  id: ID,
  meta: {
    description: "Replace instructions the agent cannot act on with concrete, checkable ones",
    type: "suggestion",
    docs: docsUrl(ID),
    fixable: false,
    options: Options,
  },
  check: ({ files }, { phrases }) => {
    const templates = [...NO_EFFECT_PHRASES, ...phrases];
    const out: Finding[] = [];
    for (const f of files) {
      if (!f.text || f.broken || !["instructions", "rules", "skill"].includes(f.role)) continue;
      for (const item of segment(f.text).items) {
        const phrase = noEffectPhrase(item.text, templates);
        if (!phrase) continue;
        out.push({
          ruleId: ID,
          severity: "info",
          message: `${f.rel}:${item.start}: "${preview(item.text)}" gives the agent nothing to act on`,
          files: [f.rel],
          line: item.start,
          data: { instruction: preview(item.text), phrase, tokens: countTokens(item.text) },
        });
      }
    }
    return out;
  },
};
