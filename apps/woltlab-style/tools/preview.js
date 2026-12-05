// SPDX-License-Identifier: AGPL-3.0-only
// Renders the style preview images (280x200 and 560x400) from a small HTML mock. Run: node tools/preview.js
const { chromium } = require('playwright');
const path = require('path');
const html = `<!doctype html><meta charset=utf-8><style>
body{margin:0;width:280px;height:200px;background:#0b0d1a;font:11px system-ui,sans-serif;color:#e6e9ff;overflow:hidden}
.h{background:#12152a;height:30px;border-bottom:1px solid #3ad8ff;box-shadow:0 1px 10px rgba(58,216,255,.4);display:flex;align-items:center;padding:0 10px;font-weight:700;font-size:13px}
.h i{margin-left:auto;width:60px;height:14px;background:#0e1124;border:1px solid #4a5290;border-radius:3px}
.n{background:#1a1e38;height:20px;display:flex;gap:12px;align-items:center;padding:0 10px;font-size:11px}.n b{color:#3ad8ff}
.m{display:flex;gap:8px;padding:10px}.c{flex:1;background:#171b34;border:1px solid #2c3260;border-radius:4px;padding:8px}
.c h4{margin:0 0 5px;font-size:12px;color:#fff;border-bottom:1px solid #a66bff;padding-bottom:3px}
.c p{margin:0 0 6px;color:#a3abd6}.c a{color:#3ad8ff}.s{width:70px;background:#12152a;border-radius:4px;padding:8px;color:#c4a0ff}
.b{display:inline-block;background:#3ad8ff;color:#04121a;padding:3px 8px;border-radius:3px;font-weight:700;box-shadow:0 0 8px rgba(58,216,255,.5)}
.f{position:absolute;bottom:0;left:0;right:0;background:#0b0d1a;color:#a3abd6;padding:5px 10px;font-size:10px}.f a{color:#3ad8ff}
</style><div class=h>Sylvan Club<i></i></div><div class=n><b>Forum</b><span>Members</span><span>Events</span></div>
<div class=m><div class=c><h4>Welcome</h4><p>Dark night base, neon blue and violet.</p><a href=#>Read more</a> <span class=b>Reply</span></div><div class=s>Sidebar</div></div>
<div class=f>Sylvan Club · <a href=#>Powered by GhostNode</a></div>`;
(async () => {
  const b = await chromium.launch();
  for (const [scale, name] of [[1, 'preview.png'], [2, 'preview@2x.png']]) {
    const p = await b.newPage({ viewport: { width: 280, height: 200 }, deviceScaleFactor: scale });
    await p.setContent(html);
    await p.screenshot({ path: path.join(__dirname, '..', 'com.ghostnode.style.sylvanclub', 'style', name) });
  }
  await b.close();
})();
