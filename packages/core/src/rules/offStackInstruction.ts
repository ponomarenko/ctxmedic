import { z } from "zod";
import { segment } from "../instructions.js";
import type { Finding } from "../schema.js";
import { redactSecrets } from "../secrets.js";
import { detectStack, type Stack } from "../stack.js";
import { countTokens } from "../tokens.js";
import { docsUrl, type Rule } from "./types.js";

const ID = "INFO_OFF_STACK_INSTRUCTION";

/**
 * Technologies an instruction can be about (ADR-033). `names` are matched case-sensitively as whole tokens, so
 * "React" counts and "react to" does not; ambiguous words ("Go", "Express", "Spring") and English
 * lowercase forms ("rust", "cargo", "jest", "flask") are left out on purpose.
 * `present` lists what proves the technology is in the stack: `eco:<ecosystem>` or a package `ecosystem:name`.
 */
export const STACK_TECHNOLOGIES: { label: string; names: string[]; present: string[] }[] = [
  // Ecosystems
  { label: "Python", names: ["Python", "python", "pytest", "pip", "Poetry", "mypy", "Ruff", "ruff"], present: ["eco:python"] },
  { label: "Go", names: ["Golang", "golang", "gofmt", "go.mod", "goroutine", "goroutines"], present: ["eco:go"] },
  { label: "Rust", names: ["Rust", "Cargo", "clippy", "rustfmt"], present: ["eco:rust"] },
  { label: "Ruby", names: ["Ruby", "RuboCop", "rubocop", "Bundler"], present: ["eco:ruby"] },
  { label: "PHP", names: ["PHP", "php", "PHPUnit", "phpunit"], present: ["eco:php"] },
  { label: "Java/Kotlin", names: ["Java", "Kotlin", "kotlin", "Gradle", "gradle", "Maven", "JUnit"], present: ["eco:jvm"] },
  { label: "Node.js", names: ["npm", "pnpm", "Node.js", "nodejs", "NodeJS", "TypeScript", "typescript"], present: ["eco:node"] },
  // Frameworks and libraries
  { label: "Django", names: ["Django", "django"], present: ["pypi:django"] },
  { label: "Flask", names: ["Flask"], present: ["pypi:flask"] },
  { label: "FastAPI", names: ["FastAPI", "fastapi"], present: ["pypi:fastapi"] },
  { label: "SQLAlchemy", names: ["SQLAlchemy", "sqlalchemy"], present: ["pypi:sqlalchemy"] },
  { label: "React", names: ["React", "ReactDOM", "react-dom"], present: ["npm:react", "npm:react-native", "npm:next", "npm:preact"] },
  { label: "Vue", names: ["Vue", "Vue.js", "vue"], present: ["npm:vue", "npm:nuxt"] },
  { label: "Nuxt", names: ["Nuxt", "nuxt"], present: ["npm:nuxt"] },
  { label: "Angular", names: ["Angular"], present: ["npm:@angular/core"] },
  { label: "Svelte", names: ["Svelte", "SvelteKit", "svelte"], present: ["npm:svelte", "npm:@sveltejs/kit"] },
  { label: "Next.js", names: ["Next.js", "NextJS", "nextjs"], present: ["npm:next"] },
  { label: "Express", names: ["Express.js", "ExpressJS", "expressjs"], present: ["npm:express"] },
  { label: "NestJS", names: ["NestJS", "nestjs", "Nest.js"], present: ["npm:@nestjs/core"] },
  { label: "Tailwind CSS", names: ["Tailwind", "TailwindCSS", "tailwindcss"], present: ["npm:tailwindcss"] },
  { label: "Jest", names: ["Jest"], present: ["npm:jest"] },
  { label: "Vitest", names: ["Vitest", "vitest"], present: ["npm:vitest"] },
  { label: "Mocha", names: ["Mocha"], present: ["npm:mocha"] },
  { label: "Prisma", names: ["Prisma", "prisma"], present: ["npm:prisma", "npm:@prisma/client"] },
  { label: "Rails", names: ["Rails", "RoR"], present: ["gem:rails"] },
  { label: "RSpec", names: ["RSpec", "rspec"], present: ["gem:rspec", "gem:rspec-rails"] },
  { label: "Laravel", names: ["Laravel", "laravel"], present: ["composer:laravel/framework"] },
  { label: "Actix", names: ["Actix", "actix-web"], present: ["cargo:actix-web"] },
  { label: "Axum", names: ["Axum", "axum"], present: ["cargo:axum"] },
  { label: "Tokio", names: ["Tokio", "tokio"], present: ["cargo:tokio"] },
];

const ECO_OF_PREFIX: Record<string, string> = { npm: "node", pypi: "python", go: "go", cargo: "rust", gem: "ruby", composer: "php", maven: "jvm" };

const Options = z.object({
  /** Technologies never reported, by label (case-insensitive), e.g. "Python" for a repo that only documents it. */
  allow: z.array(z.string()).default([]),
});

/** Strips leading and trailing dots and dashes without a regex (a `[.-]+$` pattern backtracks on long runs). */
function trimDots(t: string): string {
  let a = 0;
  let b = t.length;
  while (a < b && (t[a] === "." || t[a] === "-")) a++;
  while (b > a && (t[b - 1] === "." || t[b - 1] === "-")) b--;
  return t.slice(a, b);
}

/** Tokens with their case, punctuation trimmed but dots and dashes inside kept ("Next.js", "react-dom"). */
const tokensOf = (text: string) =>
  text
    .split(/[\s,;:!?()[\]{}"'`*<>|=/\\]+/)
    .map(trimDots)
    .filter(Boolean);

/** Technologies an instruction names. */
export function stackMentions(text: string): string[] {
  const tokens = new Set(tokensOf(text));
  return STACK_TECHNOLOGIES.filter((t) => t.names.some((n) => tokens.has(n))).map((t) => t.label);
}

/** "present", "absent", or "unknown" when the ecosystem is there but its manifest lists no packages to check. */
function status(stack: Stack, present: string[]): "present" | "absent" | "unknown" {
  if (present.some((p) => (p.startsWith("eco:") ? stack.ecosystems.has(p.slice(4) as never) : stack.packages.has(p)))) return "present";
  for (const p of present) {
    if (p.startsWith("eco:")) continue;
    const prefix = p.split(":")[0]!;
    const eco = ECO_OF_PREFIX[prefix];
    const listed = [...stack.packages].some((x) => x.startsWith(`${prefix}:`));
    if (eco && stack.ecosystems.has(eco as never) && !listed) return "unknown";
  }
  return "absent";
}

const PREVIEW = 80;
const preview = (text: string) => {
  const safe = redactSecrets(text);
  return safe.length > PREVIEW ? `${safe.slice(0, PREVIEW - 1)}…` : safe;
};

export const offStackInstruction: Rule<z.infer<typeof Options>> = {
  id: ID,
  meta: {
    description: "Drop instructions about languages and frameworks the project does not use",
    type: "suggestion",
    docs: docsUrl(ID),
    fixable: false,
    options: Options,
  },
  check: ({ root, files }, { allow }) => {
    // Global files serve many projects; only project files must match this project's stack.
    const docs = files.filter((f) => f.scope === "project" && f.text && !f.broken && ["instructions", "rules", "skill"].includes(f.role));
    if (!docs.length) return [];
    const stack = detectStack(root);
    if (!stack.manifests.length) return []; // no manifest: the stack is unknown, not empty
    const allowed = new Set(allow.map((a) => a.toLowerCase()));
    const byLabel = new Map(STACK_TECHNOLOGIES.map((t) => [t.label, t]));
    const out: Finding[] = [];
    for (const f of docs)
      for (const item of segment(f.text!).items) {
        const named = stackMentions(item.text);
        if (!named.length) continue;
        const states = named.map((label) => [label, status(stack, byLabel.get(label)!.present)] as const);
        // One technology the project does use makes the line relevant ("Prefer Vitest over Jest").
        if (states.some(([, s]) => s !== "absent")) continue;
        const absent = states.map(([label]) => label).filter((label) => !allowed.has(label.toLowerCase()));
        if (!absent.length) continue;
        out.push({
          ruleId: ID,
          severity: "info",
          message: `${f.rel}:${item.start}: "${preview(item.text)}" is about ${absent.join(", ")}, which this project does not use`,
          files: [f.rel],
          line: item.start,
          data: { technologies: absent.join(", "), instruction: preview(item.text), tokens: countTokens(item.text), manifests: stack.manifests.slice(0, 5).join(", ") },
        });
      }
    return out;
  },
};
