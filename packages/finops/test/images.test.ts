import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, claudeImageTokens, imageDimensions, largeImage, openaiImageTokens, parseClaude, parseCodex } from "@ctxmedic/finops";

const now = new Date("2026-11-20T12:00:00Z");
let step = 0;
const ts = () => new Date(now.getTime() - 3_600_000 + step * 1000).toISOString();
// Pixel data stand-in with a marker that must never reach the parse cache.
const PIXELS = Buffer.from("IMAGE-MARKER".repeat(50));

const png = (w: number, h: number) => {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head);
  head.writeUInt32BE(13, 8), head.write("IHDR", 12, "latin1"), head.writeUInt32BE(w, 16), head.writeUInt32BE(h, 20);
  return Buffer.concat([head, PIXELS]).toString("base64");
};
const jpeg = (w: number, h: number) => {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = Buffer.alloc(19);
  sof.writeUInt16BE(0xffc0, 0), sof.writeUInt16BE(17, 2), (sof[4] = 8), sof.writeUInt16BE(h, 5), sof.writeUInt16BE(w, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, PIXELS]).toString("base64");
};

const write = (dir: string, name: string, lines: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};
const image = (data: string, media = "image/png") => ({ type: "image", source: { type: "base64", media_type: media, data } });
const usage = { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0 };
/** Claude Code: a screenshot tool call, its result an image block. */
const screenshot = (data: string, media?: string) => {
  const id = `t${step}`;
  return [
    { type: "assistant", timestamp: ts(), message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "tool_use", id, name: "mcp__browser__screenshot", input: {} }], usage } },
    { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: [image(data, media)] }] } },
  ];
};
const idle = (n: number) =>
  Array.from({ length: n }, () => ({ type: "assistant", timestamp: ts(), message: { id: `m${step++}`, model: "claude-sonnet-5-5", content: [{ type: "text", text: "ok" }], usage } }));

describe("FIN_LARGE_IMAGE", () => {
  it("reads dimensions from PNG, JPEG, GIF and WebP headers", () => {
    expect(imageDimensions(png(1568, 735))).toEqual({ width: 1568, height: 735 });
    expect(imageDimensions(jpeg(1512, 807))).toEqual({ width: 1512, height: 807 });
    const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.from([0x20, 0x03, 0x58, 0x02]), PIXELS]).toString("base64");
    expect(imageDimensions(gif)).toEqual({ width: 800, height: 600 });
    const webp = Buffer.alloc(40);
    webp.write("RIFF", 0, "latin1"), webp.write("WEBP", 8, "latin1"), webp.write("VP8X", 12, "latin1"), webp.writeUIntLE(1279, 24, 3), webp.writeUIntLE(719, 27, 3);
    expect(imageDimensions(webp.toString("base64"))).toEqual({ width: 1280, height: 720 });
    expect(imageDimensions(Buffer.from("not an image at all, just text").toString("base64"))).toBeUndefined();
  });

  it("token formulas: Anthropic scales to 1568 px and ~1.15 MP; OpenAI counts 512-px tiles", () => {
    expect(claudeImageTokens(800, 600)).toBe(640);
    expect(claudeImageTokens(1568, 735)).toBe(1534);
    expect(claudeImageTokens(3136, 1470)).toBe(1534); // scaled down first, never above the cap
    expect(openaiImageTokens(1024, 1024)).toBe(85 + 170 * 4); // 768 × 768 → 2 × 2 tiles
    expect(openaiImageTokens(2048, 4096)).toBe(85 + 170 * 6); // 1024 × 2048 → 768 × 1536 → 2 × 3 tiles
    expect(openaiImageTokens(4000, 3000, "low")).toBe(85);
  });

  it("Claude Code: reports the full-screen screenshot, not the small one, until compaction", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-img-"));
    const f = write(dir, "s.jsonl", [
      ...screenshot(png(560, 409)),
      ...screenshot(jpeg(1568, 735), "image/jpeg"),
      { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "text", text: "look" }, image(png(1512, 807))] } }, // pasted
      ...idle(4),
      { type: "system", subtype: "compact_boundary", timestamp: ts() },
      ...idle(10),
    ]);
    const s = await parseClaude(f);
    expect(s.images.map(({ width, height, steps }) => [width, height, steps])).toEqual([
      [1568, 735, 4],
      [1512, 807, 4],
    ]);
    expect(JSON.stringify(s)).not.toContain(PIXELS.toString("base64").slice(0, 40));

    const [finding] = largeImage.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minTokens: 1_000, keepTokens: 400 });
    expect(finding).toMatchObject({ ruleId: "FIN_LARGE_IMAGE", data: { images: 2, sessions: 1, largestSize: "1568×735", largestTokens: 1534 } });
    expect(finding!.monthlySavingsUsd).toBeGreaterThan(0);
    expect(largeImage.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minTokens: 2_000, keepTokens: 400 })).toEqual([]);
  });

  it("Codex: a large screenshot in tool output is reported; a low-detail one is not", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-img-"));
    const shot = (id: string, data: string, detail?: string) => ({
      timestamp: ts(),
      type: "response_item",
      payload: { type: "function_call_output", call_id: id, output: [{ type: "input_image", image_url: `data:image/png;base64,${data}`, ...(detail ? { detail } : {}) }] },
    });
    const tokens = (n: number) => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: n }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
    const f = write(dir, "rollout-c.jsonl", [
      { type: "turn_context", payload: { model: "gpt-5" } },
      shot("a", png(2560, 1440)), tokens(1),
      shot("b", png(2560, 1440), "low"), tokens(2),
      tokens(3),
    ]);
    const s = await parseCodex(f);
    expect(s.images.map(({ width, tokens: t, steps }) => [width, t, steps])).toEqual([[2560, 85 + 170 * 6, 3]]);
    const [finding] = largeImage.check({ sessions: [s], days: 30, files: [], root: "/r" }, { minTokens: 1_000, keepTokens: 400 });
    expect(finding?.data).toMatchObject({ images: 1, largestSize: "2560×1440" });
  });

  it("runs in analyze and keeps image data out of the parse cache on disk", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    write(path.join(home, ".claude/projects/p"), "s.jsonl", [...screenshot(png(1568, 735)), ...idle(3)]);
    const r = await analyze({ root: "/r", files: [], days: 30, now });
    expect(r.findings.find((x) => x.ruleId === "FIN_LARGE_IMAGE")?.data).toMatchObject({ images: 1, largestSize: "1568×735" });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"images":[{"width":1568,"height":735');
    expect(cache).not.toContain(PIXELS.toString("base64").slice(0, 40));
  });
});
