---
description: "A full-screen screenshot costs about 1,500 tokens and stays in context. How cropping and downscaling reduce the cost."
---

# Screenshot token cost in AI coding sessions (`FIN_LARGE_IMAGE`)

Downscale or crop screenshots before sending them.

| Property | Value |
|---|---|
| Diagnosis | Hyperopia |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

A full-screen screenshot costs about 1,500 tokens. A crop of the part that matters, or the same screen at 800 × 600, costs a fraction of that. Images stay in context like any other content: written to the prompt cache once, then read back on every later step until compaction.

## What it checks

ctxmedic reads your local session logs and finds the images sent to the model:

- in Claude Code: screenshots returned by tools, and images pasted into a prompt;
- in Codex: images in tool output and in user messages.

It reads each image's width and height from its PNG, JPEG, GIF or WebP header and prices it with the provider's formula:

- **Anthropic:** an image over 1568 px on the long edge, or over about 1.15 megapixels, is scaled down first. It then costs width × height / 750 tokens.
- **OpenAI:** `low` detail costs 85 tokens. Otherwise the image is fit into 2048 × 2048, its short side is scaled to at most 768 px, and it costs 85 + 170 per 512-px tile.

An image of `minTokens` or more (default 1,000) is reported. The saving is the part above `keepTokens` (default 400, about a 640 × 480 image). It is priced as one cache write at the session's cache-write rate, plus a cache read for every step the image stays in context.

## Privacy

Only sizes are kept in the parse cache: per session, the width, height, tokens and steps in context of the 20 costliest images of 400 tokens or more. Image data never is.

## Known limits

- Some images need their detail: small text, a dense diagram. The savings are an upper bound.
- The token formulas are the published ones for current models. OpenAI's patch-based mini models count differently and are priced with the tile formula.
- Images given only as a URL or a file reference (no data in the log) are not seen.

## Example

```
FIN_LARGE_IMAGE  23 image(s) of 1,000+ tokens in 6 session(s) put 35,120 tokens into context (largest 1568×735, 1,534 tokens)
```

How to fix it:
- crop to the element or region you need;
- take screenshots in a smaller window, or downscale them before sending;
- read the page as text when the layout does not matter.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minTokens` | integer ≥ 400 | `1000` | Smallest image that is reported, in tokens. |
| `keepTokens` | integer ≥ 0, below `minTokens` | `400` | What a smaller image would cost; the saving is the part above it. |

```json
{ "rules": { "FIN_LARGE_IMAGE": ["on", { "minTokens": 1400 }] } }
```

## How to disable

```json
{ "rules": { "FIN_LARGE_IMAGE": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
