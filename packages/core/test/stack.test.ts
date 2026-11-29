import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { detectStack, examine, stackMentions } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

const project = (files: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-stack-"));
  for (const [p, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), c);
  }
  return root;
};
const offStack = async (root: string) =>
  (await examine(root, harnesses, { global: false })).findings.filter((f) => f.ruleId === "INFO_OFF_STACK_INSTRUCTION").map((f) => [f.line, f.data.technologies]);
const pkg = (deps: Record<string, string>) => JSON.stringify({ name: "x", dependencies: deps });

beforeAll(() => {
  process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
});

describe("detectStack", () => {
  it("reads every manifest kind, down into workspaces, and skips node_modules", () => {
    const s = detectStack(
      project({
        "package.json": JSON.stringify({ devDependencies: { vitest: "1" } }),
        "apps/web/package.json": pkg({ react: "18" }),
        "services/api/pyproject.toml": '[project]\ndependencies = ["Django>=5.0", "psycopg[binary]"]\n[tool.poetry.dependencies]\nflask = "*"\n',
        "tools/requirements-dev.txt": "# dev\npytest==8.0\n-e .\n",
        "cli/go.mod": "module x\n\nrequire (\n\tgithub.com/spf13/cobra v1.8.0\n)\nrequire golang.org/x/sync v0.7.0\n",
        "engine/Cargo.toml": '[dependencies]\ntokio = "1"\n',
        "site/Gemfile": 'source "https://rubygems.org"\ngem "rails", "~> 7.1"\n',
        "node_modules/vue/package.json": pkg({ vue: "3" }),
      }),
    );
    expect([...s.ecosystems].sort()).toEqual(["go", "node", "python", "ruby", "rust"]);
    for (const p of ["npm:vitest", "npm:react", "pypi:django", "pypi:psycopg", "pypi:flask", "pypi:pytest", "go:github.com/spf13/cobra", "go:golang.org/x/sync", "cargo:tokio", "gem:rails"])
      expect(s.packages, p).toContain(p);
    expect(s.packages).not.toContain("npm:vue");
  });
});

describe("stackMentions", () => {
  it("matches names case-sensitively as whole tokens", () => {
    expect(stackMentions("Use the Django ORM, never raw SQL.")).toEqual(["Django"]);
    expect(stackMentions("Components live in `src/` and use React hooks with Tailwind.")).toEqual(["React", "Tailwind CSS"]);
    expect(stackMentions("Pages use Next.js app router")).toEqual(["Next.js"]);
    for (const t of ["Components react to state changes", "Go to the settings page", "Express the intent in the name", "Remove rust from the cargo hold", "Said in jest"])
      expect(stackMentions(t), t).toEqual([]);
  });
});

describe("INFO_OFF_STACK_INSTRUCTION", () => {
  const md = [
    "# Rules", // 1
    "- Use the Django ORM for every query", // 2: Django in a Node project
    "- Write React components as functions", // 3: React is used
    "- Prefer Vitest over Jest", // 4: Jest is absent, Vitest is used: relevant
    "- Run pytest before pushing", // 5: Python is absent
    "- Keep handlers small", // 6: no technology
  ].join("\n");

  it("reports a Django rule in a Node project and leaves the React rule alone", async () => {
    const root = project({ "package.json": JSON.stringify({ dependencies: { react: "18" }, devDependencies: { vitest: "1" } }), "CLAUDE.md": md });
    expect(await offStack(root)).toEqual([
      [2, "Django"],
      [5, "Python"],
    ]);
  });

  it("counts a technology any workspace uses, and honors allow", async () => {
    const mono = project({ "package.json": pkg({ react: "18", vitest: "1" }), "backend/pyproject.toml": '[project]\ndependencies = ["django"]\n', "CLAUDE.md": md });
    expect(await offStack(mono)).toEqual([]);
    const allowed = project({ "package.json": pkg({ react: "18", vitest: "1" }), "CLAUDE.md": md, "ctxmedic.config.json": JSON.stringify({ rules: { INFO_OFF_STACK_INSTRUCTION: ["on", { allow: ["django"] }] } }) });
    expect(await offStack(allowed)).toEqual([[5, "Python"]]);
  });

  it("stays silent without a manifest, and when an ecosystem lists no packages to check", async () => {
    expect(await offStack(project({ "CLAUDE.md": md }))).toEqual([]);
    // setup.py proves Python but lists nothing: Django cannot be ruled out.
    const py = project({ "setup.py": "from setuptools import setup\nsetup()\n", "CLAUDE.md": "- Use the Django ORM\n- Use React hooks\n" });
    expect(await offStack(py)).toEqual([[2, "React"]]);
  });
});
