# Sylvan Club – WoltLab Suite style

Package `com.ghostnode.style.sylvanclub` 1.0.0 for **WoltLab Suite Core 6.x** (≥ 6.0.0, < 7.0.0 Alpha 1): a dark night style with neon blue as primary accent and violet as secondary accent, plus a small "Powered by GhostNode" line in the footer (template listener `pageFooterCopyright` / `copyright`, links to https://ghostnode-labs.dev with `rel="noopener"`).

Own implementation; the WoltLab style/package format was studied from the public docs (docs.woltlab.com). System font stacks only – no fonts are bundled or loaded.

## Install

1. Build: `sh apps/woltlab-style/build.sh` → `com.ghostnode.style.sylvanclub.tar`.
2. ACP → Configuration → Packages → *Upload package*. The style appears under *Styles*; set it as default there.

## Colours

| Role | Value |
|---|---|
| Page / copyright bar | `#0b0d1a` |
| Header, sidebar, footer | `#12152a` |
| Content, boxes | `#171b34` |
| Navigation, dropdowns | `#1a1e38` |
| Text / muted text | `#e6e9ff` / `#a3abd6` |
| Primary accent (links, focus, primary button) | `#3ad8ff` neon blue |
| Secondary accent (link hover, table headlines, rules) | `#c4a0ff` / `#a66bff` violet |
| Danger / errors | `#ff6b7a` red |

All text pairs are checked to be ≥ 4.5:1. Glow effects are decoration only and are switched off under `prefers-reduced-motion` / `prefers-reduced-transparency`; `prefers-contrast: more` uses thicker plain borders and underlined links.

## Tests

`php apps/woltlab-style/tests/style_test.php` – XML well-formed, package data, contrast of every text/background pair, no external URLs (except ghostnode-labs.dev), no fonts. `node apps/woltlab-style/tools/preview.js` regenerates the preview images (needs Playwright).

## Licence

AGPL-3.0-only.
