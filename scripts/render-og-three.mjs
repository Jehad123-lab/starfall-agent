// Renders the link-preview banner with Three.js on WebGL2 (real extruded
// translucent PBR glass iridescent logo refracting STAR / FALL,
// no AI generation, no shadow) and embeds the
// PNG into scripts/generate-og.mjs so Vercel builds stay browser-free.
//
// Usage: node scripts/render-og-three.mjs
// Needs: devDependency `three` + a Chromium binary (CHROME_PATH env, or a
// Playwright headless-shell / system Chrome found automatically).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const outPng = join(root, 'public', 'og.png');

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const pw = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(pw)) {
    for (const dir of readdirSync(pw).sort().reverse()) {
      const shell = join(pw, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (existsSync(shell)) return shell;
      const chrome = join(pw, dir, 'chrome-linux', 'chrome');
      if (existsSync(chrome)) return chrome;
    }
  }
  for (const p of ['/opt/meta-chromium/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (existsSync(p)) return p;
  }
  throw new Error('No Chromium found. Set CHROME_PATH to a Chrome/Chromium binary.');
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const server = createServer((req, res) => {
  const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!path.startsWith(root) || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/scripts/og-banner-three.html`;
const chrome = findChrome();
const baseArgs = [
  '--headless', '--no-sandbox', '--disable-dev-shm-usage',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--hide-scrollbars', '--force-device-scale-factor=1',
  '--window-size=1200,630', '--virtual-time-budget=12000',
];

// Three.js r163+ is WebGL2-only (WebGL1 support was removed), and the page
// also stamps data-webgl2 from renderer.capabilities for manual checks.
mkdirSync(join(root, 'public'), { recursive: true });
// Async spawn: the static server above lives in this process, so a
// blocking spawnSync would starve it and the page would never load.
const shot = await new Promise((resolve) => {
  const child = spawn(chrome, [...baseArgs, `--screenshot=${outPng}`, url], { timeout: 90000 });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status) => resolve({ status, stderr }));
  child.on('error', (err) => resolve({ status: 1, stderr: String(err) }));
});
server.close();
if (shot.status !== 0 || !existsSync(outPng)) {
  throw new Error(`Screenshot failed: ${shot.stderr?.slice(0, 500)}`);
}

const png = readFileSync(outPng);
const md5 = createHash('md5').update(png).digest('hex');
const b64 = png.toString('base64');
const wrapped = b64.match(/.{1,100}/g).map((s) => `  "${s}"`).join(' +\n');
const generate = `// Generates the 1200x630 link-preview banner (public/og.png) at build time
// so the repo stays text-only, same pattern as generate-icons.mjs.
// Design: solid plain Shade-DS Surface 1 background, STAR / FALL in two
// lines of big all-caps (tight letter/line spacing, trimmed, center-center)
// behind a real 3D extruded logo rendered with Three.js on WebGL2 — PBR
// glass iridescent material with visible text refraction, vibrant blurry
// glowing Gemini colors, no
// shadow, no AI generation. Source: scripts/og-banner-three.html;
// re-render with \`node scripts/render-og-three.mjs\` (embeds the raster
// here so Vercel builds never need a browser). WhatsApp/Facebook/X
// scrapers need PNG (no SVG), hence the embedded raster.
// Render md5: ${md5}
import { writeFileSync } from 'node:fs';

const OG_PNG_BASE64 =
${wrapped};

writeFileSync(new URL('../public/og.png', import.meta.url), Buffer.from(OG_PNG_BASE64, 'base64'));
`;
writeFileSync(join(root, 'scripts', 'generate-og.mjs'), generate);
console.log(`og.png rendered via Three.js WebGL2: ${png.length} bytes, md5 ${md5}`);
console.log(`Cache-bust version for og:image: ?v=${md5.slice(0, 8)}`);
