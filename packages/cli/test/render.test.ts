import { describe, expect, it } from "vitest";
import { ClinicalDiagnosis } from "@ctxmedic/clinical";
import { card } from "../src/render.js";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

describe("card", () => {
  it("moves the health and savings note to its own line instead of running past the card width", () => {
    const columns = process.stdout.columns;
    Object.defineProperty(process.stdout, "columns", { value: 100, configurable: true });
    try {
      // The action fills the line almost to the width, as in the duplicate-rules card on a 100-column terminal.
      const action = "Merge into .ai/INSTRUCTIONS.md (hub) and symlink every tool's file to it (spokes).";
      const d = ClinicalDiagnosis.parse({
        code: "WARN_DUPLICATE_RULES",
        triage: "therapy",
        diagnosis: "Instruction Duplication Syndrome",
        summary: "AGENTS.md and CLAUDE.md are 100% identical",
        vitals: [],
        prognosis: "The copies drift apart.",
        rx: { id: "RX-02", action, autoFix: true, healthGain: 8, monthlySavingsUsd: 12.5 },
        files: [],
        finding: { ruleId: "WARN_DUPLICATE_RULES", severity: "warning", message: "m" },
      });
      const lines = plain(card(d, "en")).split("\n");
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(100);
      const rx = lines.findIndex((l) => l.includes("Merge into"));
      expect(lines[rx]).not.toContain("health");
      expect(lines[rx + 1]).toMatch(/^│ {12}\(\+8 health, \$12\.50\/mo\)$/);
    } finally {
      Object.defineProperty(process.stdout, "columns", { value: columns, configurable: true });
    }
  });
});
