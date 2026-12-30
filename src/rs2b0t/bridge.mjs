// Thin rs2b0t/rs2b2t/NG adapter. Keeps the software renderer as the picking
// source and classic fallback, replacing only the presented game-area pixels.
import { HdRenderer, API_VERSION } from '../index.mjs';
import { clientCamera, VIEWPORT_WIDTH, VIEWPORT_HEIGHT } from './camera.mjs';
import { buildTextureAtlas } from './textures.mjs';
import {
  buildStaticScene, buildDynamicMeshes, createDynamicCache,
} from './collector.mjs';

const adapters = new WeakMap();
const STORAGE_KEY = 'rs2b2t-hd';
const QUALITY = {
  quality: 'high',
  shadows: true,
  fog: true,
  materials: false,
  water: true,
  bloom: true,
  shadowResolution: 2048,
  shadowDistance: 24,
  shadowKernel: 2,
  renderScale: 1,
  maxDrawDistance: 45,
  fpsLimit: 0,
  fogDensity: 0.008,
  exposure: 1.15,
  ambientStrength: 0.82,
  sunDirection: [-0.35, 0.86, 0.35],
};

function injectStyle() {
  if (document.getElementById('rs2b2t-hd-style')) return;
  const style = document.createElement('style');
  style.id = 'rs2b2t-hd-style';
  style.textContent = `
#rs2b2t-hd-toggle {
  position: fixed; left: 10px; bottom: 10px; z-index: 99999;
  font: 12px/1.2 ui-monospace, Menlo, Consolas, monospace;
  padding: 6px 10px; border-radius: 4px; border: 1px solid #3a4a52;
  background: #12191c; color: #d7e5ea; cursor: pointer; opacity: .86;
}
#rs2b2t-hd-toggle[data-state="on"] { border-color: #3f7d55; color: #b8efc4; }
#rs2b2t-hd-toggle[data-state="off"] { color: #c9d2d6; }
#rs2b2t-hd-toggle[data-state="failed"] { border-color: #8a4b4b; color: #ffc2c2; }`;
  document.head.appendChild(style);
}

function createAdapter(client) {
  let stored = null;
  try { stored = localStorage.getItem(STORAGE_KEY); } catch {}
  const search = new URLSearchParams(location.search);
  const enabled = search.has('hd') ? search.get('hd') !== '0' : stored !== '0';

  const state = {
    client,
    enabled,
    failed: false,
    lastError: null,
    renderer: null,
    canvas: null,
    atlas: null,
    atlasSource: null,
    paletteSource: null,
    staticDirty: true,
    lastWorld: null,
    lastRevision: -1,
    lastLevel: -1,
    dynamicCache: createDynamicCache(),
    pixels: new Uint8Array(VIEWPORT_WIDTH * VIEWPORT_HEIGHT * 4),
    stats: {
      api: API_VERSION, enabled, failed: false, status: 'idle',
      drawCalls: 0, shadowDrawCalls: 0, triangles: 0, visibleMeshes: 0,
      cpuMs: 0, frameMs: 0, gpuBytes: 0, meshCount: 0,
      staticMs: 0, dynamicMs: 0, staticMeshes: 0, dynamicMeshes: 0,
      frame: 0, lastError: null,
    },
    ui: null,
    lastUiUpdate: 0,
  };

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, state.enabled ? '1' : '0'); } catch {}
  }
  function destroyRenderer() {
    if (state.renderer) {
      const gl = state.renderer.gl;
      try { state.renderer.destroy(); } catch {}
      try { gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.(); } catch {}
      state.renderer = null;
    }
    state.canvas = null;
    state.staticDirty = true;
    state.lastWorld = null;
    state.lastRevision = -1;
    state.lastLevel = -1;
    state.stats.gpuBytes = 0; state.stats.meshCount = 0; state.stats.drawCalls = 0;
    state.stats.shadowDrawCalls = 0; state.stats.visibleMeshes = 0; state.stats.triangles = 0;
  }
  function setStatusText() {
    if (!state.ui) return;
    const s = state.stats;
    if (state.failed) {
      state.ui.dataset.state = 'failed';
      state.ui.textContent = 'HD: classic fallback';
      state.ui.title = state.lastError ?? 'HD renderer unavailable';
    } else if (state.enabled) {
      state.ui.dataset.state = 'on';
      state.ui.textContent = 'HD: on (F8)';
      state.ui.title = `${s.drawCalls} draws · ${Math.round(s.triangles)} tris · ` +
        `${s.cpuMs.toFixed(1)} ms CPU / ${s.frameMs.toFixed(1)} ms frame · ` +
        `${(s.gpuBytes / 1048576).toFixed(1)} MiB tracked`;
    } else {
      state.ui.dataset.state = 'off';
      state.ui.textContent = 'HD: off (F8)';
      state.ui.title = 'Classic software rendering';
    }
  }
  function mountUi() {
    if (state.ui || typeof document === 'undefined') return;
    injectStyle();
    const button = document.createElement('button');
    button.id = 'rs2b2t-hd-toggle';
    button.type = 'button';
    button.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    document.body.appendChild(button);
    state.ui = button;
    const onKey = (e) => {
      if (e.code === 'F8') { e.preventDefault(); toggle(); }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pagehide', () => {
      window.removeEventListener('keydown', onKey, true);
      destroyRenderer();
    });
    setStatusText();
  }
  function ensureRenderer() {
    if (state.renderer) return;
    const canvas = document.createElement('canvas');
    canvas.width = VIEWPORT_WIDTH;
    canvas.height = VIEWPORT_HEIGHT;
    const renderer = new HdRenderer(canvas, QUALITY);
    renderer.resize(VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
    state.canvas = canvas;
    state.renderer = renderer;
    state.staticDirty = true;
  }
  function enable() {
    state.enabled = true;
    state.failed = false;
    state.lastError = null;
    state.staticDirty = true;
    persist();
    if (state.renderer && state.renderer.status === 'error') destroyRenderer();
    setStatusText();
  }
  function disable() {
    state.enabled = false;
    persist();
    destroyRenderer();
    state.stats.status = 'disabled';
    setStatusText();
  }
  function toggle() {
    if (state.failed) { enable(); return; }
    if (state.enabled) disable(); else enable();
  }

  function afterWorldRender(world, areaGame, maxLevel, pix3d) {
    mountUi();
    if (!state.enabled || state.failed || !world || !areaGame || !pix3d) return;
    try {
      ensureRenderer();
      if (state.renderer.status === 'lost' || state.renderer.gl.isContextLost()) {
        state.stats.status = 'lost';
        setStatusText();
        return;
      }
      if (state.renderer.status !== 'ready') return;
      if (state.atlasSource !== pix3d.textures || state.paletteSource !== pix3d.texPal) {
        state.atlas = buildTextureAtlas(pix3d);
        state.atlasSource = pix3d.textures;
        state.paletteSource = pix3d.texPal;
        state.staticDirty = true;
      }
      const revision = world.revision ?? 0;
      if (state.staticDirty || state.lastWorld !== world || state.lastRevision !== revision || state.lastLevel !== maxLevel) {
        const t0 = performance.now();
        const scene = buildStaticScene(world, pix3d, maxLevel, revision, state.atlas);
        state.renderer.setScene(scene);
        state.stats.staticMs = performance.now() - t0;
        state.stats.staticMeshes = scene.meshes.length;
        state.lastWorld = world;
        state.lastRevision = revision;
        state.lastLevel = maxLevel;
        state.staticDirty = false;
      }
      const t1 = performance.now();
      const dynamic = buildDynamicMeshes(world, pix3d, state.atlas, state.dynamicCache);
      state.renderer.setDynamic(dynamic);
      state.stats.dynamicMs = performance.now() - t1;
      const camera = clientCamera(state.client, pix3d, VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
      const frameStart = performance.now();
      const stats = state.renderer.render(camera, performance.now() / 1000);
      const gl = state.renderer.gl;
      gl.readPixels(0, 0, VIEWPORT_WIDTH, VIEWPORT_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, state.pixels);
      const dst = areaGame.data;
      const src = state.pixels;
      for (let y = 0; y < VIEWPORT_HEIGHT; y++) {
        const sy = VIEWPORT_HEIGHT - 1 - y;
        let s = sy * VIEWPORT_WIDTH * 4;
        let d = y * VIEWPORT_WIDTH;
        for (let x = 0; x < VIEWPORT_WIDTH; x++) {
          dst[d++] = (src[s] << 16) | (src[s + 1] << 8) | src[s + 2];
          s += 4;
        }
      }
      const st = state.stats;
      st.enabled = true; st.failed = false; st.status = state.renderer.status;
      st.drawCalls = stats.drawCalls; st.shadowDrawCalls = stats.shadowDrawCalls;
      st.triangles = stats.triangles; st.visibleMeshes = stats.visibleMeshes;
      st.cpuMs = stats.cpuMs; st.gpuBytes = stats.gpuBytes; st.meshCount = stats.meshCount;
      st.frameMs = performance.now() - frameStart;
      st.dynamicMeshes = dynamic.length;
      st.frame++;
      st.lastError = null;
      const now = performance.now();
      if (now - state.lastUiUpdate > 500) {
        state.lastUiUpdate = now;
        setStatusText();
      }
    } catch (error) {
      if (state.renderer?.gl?.isContextLost()) {
        state.stats.status = 'lost';
        setStatusText();
        return;
      }
      state.failed = true;
      state.lastError = String(error?.message ?? error);
      state.stats.failed = true;
      state.stats.status = 'error';
      state.stats.lastError = state.lastError;
      console.warn('[rs2b2t-hd] falling back to classic renderer:', error);
      destroyRenderer();
      setStatusText();
    }
  }

  const api = {
    get enabled() { return state.enabled; },
    get failed() { return state.failed; },
    get stats() { return { ...state.stats }; },
    get renderer() { return state.renderer; },
    enable, disable, toggle,
    setEnabled(on) { if (on) enable(); else disable(); },
    afterWorldRender,
  };
  state.ui = null;
  if (typeof window !== 'undefined') {
    window.__rs2b2tHd = api;
    window.__hdClient = api;
  }
  return api;
}

export function attachHdAdapter(client) {
  if (!client) return null;
  let adapter = adapters.get(client);
  if (!adapter) {
    adapter = createAdapter(client);
    adapters.set(client, adapter);
  }
  return adapter;
}

export function getHdAdapter(client) {
  return adapters.get(client) ?? null;
}
