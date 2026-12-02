import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { statusline } from "../src/statusline.js";
import { fixture, now } from "./statuslineFixture.js";

describe("statusline (#84)", () => {
  it("shows the project's last score, its change, urgent findings and today's spend", () => {
    const home = fixture();
    // picocolors picks colors at import time (CI forces them), so compare the text without them.
    const line = (o: Parameters<typeof statusline>[0]) => stripVTControlCharacters(statusline(o));
    expect(line({ home, cwd: "/p", now })).toBe("🩺 82 ↑12 · 2 urgent · today $2.00");
    // Claude Code's stdin: the workspace picks the project, the live session's own cost replaces its cached one.
    const input = { workspace: { current_dir: "/p" }, transcript_path: "/logs/live.jsonl", cost: { total_cost_usd: 3 } };
    expect(line({ home, cwd: "/elsewhere", input, now })).toBe("🩺 82 ↑12 · 2 urgent · today $4.50");
    expect(line({ home, cwd: "/new", now })).toBe("🩺 no checkup yet: ctxmedic checkup · today $2.00");
    expect(line({ home: fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-sl-")), cwd: "/p", now })).toBe("🩺 no checkup yet: ctxmedic checkup");
  });
});
