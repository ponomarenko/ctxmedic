import { ContextWindow, type Copy } from "./window.js";

/**
 * Images sent at a resolution the task rarely needs (FIN_LARGE_IMAGE, #73, ADR-047): screenshots and pasted images
 * in Claude Code and Codex logs. Like FIN_LARGE_OUTPUT, only sizes leave the parser: dimensions, tokens and the
 * steps the image stays in context. Image data is never kept.
 */
export interface LargeImage {
  width: number;
  height: number;
  tokens: number;
  /** Steps the image stays in context: until the next compaction or the end of the session. */
  steps: number;
}

/** The size the parser records images from; a detector threshold below it sees nothing smaller. */
export const LARGE_IMAGE_FLOOR = 400;
export const MAX_IMAGES_PER_SESSION = 20;
/** Base64 characters decoded to find the size: headers, EXIF and its thumbnail come before a JPEG's frame. */
const HEADER_CHARS = 200_000;

/** Width and height from a PNG, JPEG, GIF or WebP header, or undefined. */
export function imageDimensions(base64: string): { width: number; height: number } | undefined {
  const head = base64.slice(0, HEADER_CHARS);
  const b = Buffer.from(head.slice(0, head.length - (head.length % 4)), "base64");
  if (b.length < 30) return;
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.toString("latin1", 0, 3) === "GIF") return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") {
    const kind = b.toString("latin1", 12, 16);
    if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return;
  // JPEG: walk the segments to the first start-of-frame marker.
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return;
    const marker = b[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return;
}

/**
 * Anthropic: images over 1568 px on the long edge or about 1.15 megapixels are scaled down first, then cost
 * width × height / 750 tokens.
 * shortcut: the published formula for current models; update the limits if a model family changes them.
 */
export function claudeImageTokens(width: number, height: number): number {
  const scale = Math.min(1, 1568 / Math.max(width, height), Math.sqrt(1_150_000 / (width * height)));
  return Math.ceil((width * scale * (height * scale)) / 750);
}

/**
 * OpenAI: `low` detail costs 85 tokens. Otherwise the image is fit into 2048 × 2048, scaled so its short side is at
 * most 768, and costs 85 + 170 per 512-px tile.
 * shortcut: the tile formula of GPT-4o and GPT-5; patch-based mini models count differently, add them when needed.
 */
export function openaiImageTokens(width: number, height: number, detail?: string): number {
  if (detail === "low") return 85;
  let s = Math.min(1, 2048 / Math.max(width, height));
  s *= Math.min(1, 768 / Math.min(width * s, height * s));
  return 85 + 170 * Math.ceil((width * s) / 512) * Math.ceil((height * s) / 512);
}

export class ImageTracker {
  private images: { width: number; height: number; copy: Copy }[] = [];
  private context = new ContextWindow();

  /** An image sent to the model at `step`, as base64; `tokens` prices it for the session's provider. */
  add(base64: string, step: number, tokens: (w: number, h: number) => number) {
    const size = imageDimensions(base64);
    if (!size || !size.width || !size.height) return;
    const t = tokens(size.width, size.height);
    if (t >= LARGE_IMAGE_FLOOR) this.images.push({ ...size, copy: this.context.copy(t, step) });
  }

  compacted(step: number) {
    this.context.compacted(step);
  }

  finish(totalSteps: number): LargeImage[] {
    return this.images
      .map(({ width, height, copy }) => ({ width, height, tokens: copy.tokens, steps: this.context.stays(copy, totalSteps) }))
      .sort((a, b) => b.tokens * (b.steps + 1) - a.tokens * (a.steps + 1))
      .slice(0, MAX_IMAGES_PER_SESSION);
  }
}

/** Base64 data of a `data:image/...;base64,` URL, or undefined. */
export const dataUrlBase64 = (url: unknown): string | undefined => {
  if (typeof url !== "string" || !url.startsWith("data:image/")) return;
  const i = url.indexOf(";base64,");
  return i < 0 ? undefined : url.slice(i + 8);
};
