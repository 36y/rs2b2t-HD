// Repeatable fixed-camera real-scene captures against a local rs2b0t/engine setup.
// Requires Playwright and a local engine serving the patched bot client.
// Usage: node scripts/rs2b0t-visual.mjs [outDir] [stopFilter]
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';

const OUT = process.argv[2] || 'artifacts/visual';
const FILTER = process.argv[3] || 'all';
const BASE = process.env.RS2B0T_BASE || 'http://127.0.0.1:8890';
const CHROME = process.env.CHROME_PATH || '';
const TEST_PASS = process.env.RS2B0T_TEST_PASS || 'test';
const STOPS = [
  { name: 'lumbridge', x: 3220, z: 3220, yaw: 0, pitch: 160, dist: 800 },
  { name: 'varrock', x: 3210, z: 3424, yaw: 0, pitch: 160, dist: 800 },
  { name: 'falador', x: 3000, z: 3370, yaw: 256, pitch: 160, dist: 800 },
  { name: 'draynor', x: 3100, z: 3250, yaw: 0, pitch: 160, dist: 800 },
  { name: 'edgeville', x: 3110, z: 3510, yaw: 128, pitch: 160, dist: 800 },
  { name: 'lumbridge-wide', x: 3222, z: 3218, yaw: 32, pitch: 112, dist: 1300 },
  { name: 'river', x: 3236, z: 3220, yaw: 0, pitch: 124, dist: 1200 },
  { name: 'al-kharid', x: 3290, z: 3170, yaw: 0, pitch: 160, dist: 800 },
];
const launch = CHROME && existsSync(CHROME)
  ? { executablePath: CHROME, headless: !process.env.HEADED }
  : { headless: !process.env.HEADED };
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  ...launch,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => { errors.push(String(e)); console.log('PAGEERROR', String(e)); });
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' || t.includes('[rs2b2t-hd]')) console.log('CONSOLE', t); });
  await page.goto(`${BASE}/bot.html`);
  await page.waitForFunction(() => window.rs2b0t?.client?.constructor?.loopCycle > 10, null, { timeout: 120000 });
  const user = 'vis' + Date.now().toString(36).slice(-5) + Math.floor(Math.random() * 100);
  await page.evaluate(([u, p]) => { const c = window.rs2b0t.client; c.loginUser = u; c.loginPass = p; void c.login(u, p, false); }, [user, TEST_PASS]);
  await page.waitForFunction(() => { const c = window.rs2b0t?.client; return c?.ingame && c?.sceneState === 2; }, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const box = await page.evaluate(() => document.getElementById('canvas').getBoundingClientRect().toJSON());
  await page.mouse.click(box.x + 265 * box.width / 765, box.y + 287 * box.height / 503);
  await page.waitForTimeout(700);
  const clip = { x: box.x, y: box.y, width: 520 * box.width / 765, height: 342 * box.height / 503 };
  for (const stop of STOPS) {
    if (FILTER !== 'all' && FILTER !== stop.name) continue;
    const cmd = `tele 0,${stop.x >> 6},${stop.z >> 6},${stop.x & 63},${stop.z & 63}`;
    await page.evaluate((c) => {
      const g = window.rs2b0t; const cl = g.client;
      cl.cinemaCam = false;
      cl.out.p1Enc(g.protocol.clientCheat); cl.out.p1(c.length + 1); cl.out.pjstr(c);
    }, cmd);
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      const s = await page.evaluate(() => { const c = window.rs2b0t.client; const t = window.rs2b0t.reader?.worldTile?.(); return { state: c.sceneState, tile: t }; });
      if (s.tile && Math.abs(s.tile.x - stop.x) <= 3 && Math.abs(s.tile.z - stop.z) <= 3 && s.state === 2) break;
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(1500);
    await page.evaluate(({ yaw, pitch, dist }) => {
      const c = window.rs2b0t.client;
      const p = c.localPlayer;
      const ty = c.getAvH(p.x, p.z, c.minusedlevel) - 50;
      c.cinemaCam = true;
      c.camFollow(pitch, yaw, p.x, ty, p.z, dist);
    }, stop);
    await page.waitForTimeout(1200);
    const stats = await page.evaluate(() => window.__hdClient?.stats ?? null);
    await page.screenshot({ path: `${OUT}/${stop.name}.png`, clip });
    console.log(stop.name, stats ? {
      draws: stats.drawCalls, tris: stats.triangles, staticMeshes: stats.staticMeshes,
      dyn: stats.dynamicMeshes, gpuMB: +(stats.gpuBytes / 1048576).toFixed(1), env: stats.environment,
    } : null);
  }
  console.log(`screenshots: ${OUT} (page errors: ${errors.length})`);
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
