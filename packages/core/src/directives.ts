/** Inline `ctxmedic-disable` comments (ADR-020). Kept apart from config.ts so rules can read them without an import cycle. */

// `ctxmedic-disable`, `ctxmedic-disable-line` or `ctxmedic-disable-next-line`; the lookahead keeps the plain
// form from matching the line forms.
const DIRECTIVE = /<!--\s*ctxmedic-disable(-next-line|-line)?(?!\w|-(?!->))([\s\S]*?)-->/g;

export interface Directive {
  kind: "file" | "line" | "next-line";
  /** Rule ids; empty means every rule. */
  ids: Set<string>;
  /** 1-based line of the comment. */
  line: number;
  /** The line a line-level directive covers. */
  target?: number;
}

const lineAt = (text: string, i: number) => text.slice(0, i).split("\n").length;

/** Every disable comment in a file, with the lines it covers. */
export function directivesIn(text: string): Directive[] {
  return [...text.matchAll(DIRECTIVE)].map((m) => {
    const kind = m[1] === "-next-line" ? "next-line" : m[1] === "-line" ? "line" : "file";
    const line = lineAt(text, m.index!);
    const ids = new Set(m[2]!.split("--")[0]!.split(/[\s,]+/).filter(Boolean));
    const target = kind === "line" ? line : kind === "next-line" ? lineAt(text, m.index! + m[0].length) + 1 : undefined;
    return { kind, ids, line, target };
  });
}
