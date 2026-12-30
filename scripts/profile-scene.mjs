// Hardware-oriented frame profiler for a local rs2b0t engine + patched client.
// Requires Playwright (`npm install --no-save playwright` + browser) and a running local engine.
// Usage: node scripts/profile-scene.mjs  (env: RS2B0T_BASE, CHROME_PATH, RS2B0T_TEST_PASS, HD_QUALITY, PROFILE_SAMPLES, HD_ANGLE)
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const BASE = process.env.RS2B0T_BASE || 'http://127.0.0.1:8890';
const CHROME = process.env.CHROME_PATH || '';
const PASS = process.env.RS2B0T_TEST_PASS || 'test';
const QUALITY = process.env.HD_QUALITY || 'ultra';
const SAMPLES = Math.max(1, Number(process.env.PROFILE_SAMPLES || 8));
const angle = process.env.HD_ANGLE || (process.platform === 'win32' ? 'd3d11' : 'default');
const args = ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--no-sandbox'];
if (angle !== 'default') args.push('--use-gl=angle', `--use-angle=${angle}`);
const launch = CHROME && existsSync(CHROME)
  ? { executablePath: CHROME, headless: !process.env.HEADED, args }
  : { headless: !process.env.HEADED, args };

const browser = await chromium.launch(launch);
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log('PAGEERROR', String(e)); });
  await page.goto(`${BASE}/bot.html`);
  await page.waitForFunction(() => window.rs2b0t?.client?.constructor?.loopCycle > 10, null, { timeout: 120000 });
  const user = 'prof' + Date.now().toString(36).slice(-5);
  await page.evaluate(([u, p]) => {
    const c = window.rs2b0t.client;
    c.loginUser = u;
    c.loginPass = p;
    void c.login(u, p, false);
  }, [user, PASS]);
  await page.waitForFunction(() => {
    const c = window.rs2b0t?.client;
    return c?.ingame && c?.sceneState === 2;
  }, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.evaluate((cmd) => {
    const g = window.rs2b0t;
    g.client.out.p1Enc(g.protocol.clientCheat);
    g.client.out.p1(cmd.length + 1);
    g.client.out.pjstr(cmd);
  }, 'tele 0,50,53,10,32');
  await page.waitForTimeout(3000);
  await page.evaluate((q) => window.__hdClient?.configure({ quality: q }), QUALITY);
  await page.waitForTimeout(1200);

  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    await page.waitForTimeout(500);
    samples.push(await page.evaluate(() => {
      const s = window.__hdClient?.stats;
      if (!s) return null;
      return {
        fps: s.fps, cpuFrameMs: s.cpuFrameMs, rendererSubmitMs: s.frameMs, gpuMs: s.gpuMs,
        classicMs: s.classicMs, dynamicMs: s.dynamicMs, staticMs: s.staticMs, uiMs: s.uiMs,
        drawCalls: s.drawCalls, shadowDrawCalls: s.shadowDrawCalls, triangles: s.triangles,
        dynamicBuilt: s.dynamicBuilt, width: s.width, height: s.height, rasterSkipped: s.rasterSkipped,
        staticChunkMs: s.staticChunkMs, staticSplatMs: s.staticSplatMs, heapMB: s.heapMB,
        gpuName: s.gpuName, hardwareAccelerated: s.hardwareAccelerated, gpuTimer: s.gpuTimer,
        failed: s.failed, status: s.status,
      };
    }));
  }
  const valid = samples.filter(Boolean);
  if (!valid.length) throw new Error('HD diagnostics were unavailable');
  const keys = ['fps', 'cpuFrameMs', 'rendererSubmitMs', 'gpuMs', 'classicMs', 'dynamicMs', 'staticMs', 'uiMs'];
  const averages = Object.fromEntries(keys.map((k) => [k, +(valid.reduce((sum, s) => sum + (s[k] || 0), 0) / valid.length).toFixed(3)]));
  console.log(JSON.stringify({
    quality: QUALITY,
    gpu: valid[0].gpuName,
    hardwareAccelerated: valid[0].hardwareAccelerated,
    gpuTimer: valid[0].gpuTimer,
    resolution: `${valid[0].width}x${valid[0].height}`,
    averages,
    last: valid[valid.length - 1],
    pageErrors: errors,
  }, null, 2));
  if (errors.length || valid.some((s) => s.failed)) process.exitCode = 1;
} finally {
  await browser.close();
}
