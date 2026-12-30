// Thin rs2b0t/rs2b2t/NG adapter. Renders the HD scene on a native-resolution
// WebGL canvas positioned over the world viewport, keeping the classic software
// frame as the picking source, fallback and interface layer.
import { HdRenderer, API_VERSION, QUALITY_PRESETS } from '../index.mjs';
import { clientCamera, VIEWPORT_WIDTH, VIEWPORT_HEIGHT } from './camera.mjs';
import { buildTextureAtlas } from './textures.mjs';
import {
  buildStaticScene, buildDynamicMeshes, createDynamicCache, createStaticCache,
} from './collector.mjs';
import { loadMaterialLibrary } from '../material-library.mjs';
import { resolveEnvironment, buildEnvironmentConfig } from '../environment-library.mjs';
import { lightsNear } from '../light-library.mjs';

const adapters = new WeakMap();
const STORAGE_KEY = 'rs2b2t-hd';
const SETTINGS_KEY = 'rs2b2t-hd-settings';
const WORLD_X = 4 / 765, WORLD_Y = 4 / 503;
const WORLD_W = 512 / 765, WORLD_H = 334 / 503;
const MAX_PIXELS = 16_777_216;
const UI_SENTINEL = 0x01000000;

const QUALITY_CONFIGS = {
  low: {
    quality: 'low', shadows: false, fog: true, materials: true, water: true,
    bloom: false, ssao: false, shadowResolution: 512, shadowDistance: 16,
    shadowKernel: 0, shadowCascades: 1, renderScale: 1,
    maxDrawDistance: 34, fpsLimit: 30, fogDensity: 0.006,
    exposure: 0.9, ambientStrength: 0.62, sunDirection: [-0.35, 0.86, 0.35],
  },
  medium: {
    quality: 'medium', shadows: true, fog: true, materials: true, water: true,
    bloom: false, ssao: false, shadowResolution: 1024, shadowDistance: 20,
    shadowKernel: 1, shadowCascades: 1, renderScale: 1,
    maxDrawDistance: 40, fpsLimit: 60, fogDensity: 0.006,
    exposure: 0.9, ambientStrength: 0.62, sunDirection: [-0.35, 0.86, 0.35],
  },
  high: {
    quality: 'high', shadows: true, fog: true, materials: true, water: true,
    bloom: true, ssao: true, shadowResolution: 2048, shadowDistance: 24,
    shadowKernel: 1, shadowCascades: 2, renderScale: 1,
    maxDrawDistance: 45, fpsLimit: 60, fogDensity: 0.006,
    exposure: 0.9, ambientStrength: 0.62, sunDirection: [-0.35, 0.86, 0.35],
  },
  ultra: {
    quality: 'ultra', shadows: true, fog: true, materials: true, water: true,
    bloom: true, ssao: true, shadowResolution: 2048, shadowDistance: 32,
    shadowKernel: 2, shadowCascades: 3, renderScale: 1,
    maxDrawDistance: 55, fpsLimit: 60, fogDensity: 0.006,
    exposure: 0.9, ambientStrength: 0.62, sunDirection: [-0.35, 0.86, 0.35],
  },
  multiclient: {
    quality: 'medium', shadows: true, fog: true, materials: true, water: true,
    bloom: false, ssao: false, shadowResolution: 1024, shadowDistance: 18,
    shadowKernel: 1, shadowCascades: 1, renderScale: 1,
    maxDrawDistance: 36, fpsLimit: 30, fogDensity: 0.006,
    exposure: 0.9, ambientStrength: 0.62, sunDirection: [-0.35, 0.86, 0.35],
  },
};
const DEFAULT_SCALE = { low: 0.65, medium: 0.85, high: 1, ultra: 1, multiclient: 0.75 };
const QUALITY_ALIASES = { multclient: 'multiclient', multi: 'multiclient' };
const QUALITY_LEVELS = Object.freeze(['low', 'medium', 'high', 'ultra', 'multiclient']);
const REFINEMENT_BY_QUALITY = Object.freeze({ low: false, medium: false, high: false, ultra: false, multiclient: false });

const ENVIRONMENTS = {
  temperate: {
    sunColor: [1.0, 0.93, 0.82], fogColor: [0.24, 0.37, 0.53],
    ambientSkyColor: [0.55, 0.72, 0.92], ambientGroundColor: [0.42, 0.38, 0.30],
    exposure: 0.92, fogDensity: 0.010,
  },
  desert: {
    sunColor: [1.0, 0.91, 0.76], fogColor: [0.52, 0.44, 0.31],
    ambientSkyColor: [0.72, 0.70, 0.62], ambientGroundColor: [0.52, 0.42, 0.28],
    exposure: 0.9, fogDensity: 0.007,
  },
  swamp: {
    sunColor: [0.94, 0.93, 0.80], fogColor: [0.24, 0.33, 0.25],
    ambientSkyColor: [0.46, 0.60, 0.52], ambientGroundColor: [0.30, 0.34, 0.22],
    exposure: 0.9, fogDensity: 0.012,
  },
  north: {
    sunColor: [0.98, 0.94, 0.87], fogColor: [0.27, 0.39, 0.55],
    ambientSkyColor: [0.52, 0.68, 0.90], ambientGroundColor: [0.38, 0.38, 0.35],
    exposure: 0.92, fogDensity: 0.010,
  },
};

function normalizeQuality(value) {
  if (typeof value !== 'string') return null;
  const q = QUALITY_ALIASES[value] ?? value;
  return QUALITY_LEVELS.includes(q) ? q : null;
}

function playerPosition(client) {
  const p = client?.localPlayer;
  if (!p) return { x: 0, z: 0, plane: 0 };
  return {
    x: (p.x >> 7) + (client.mapBuildBaseX | 0),
    z: (p.z >> 7) + (client.mapBuildBaseZ | 0),
    plane: client.minusedlevel | 0,
  };
}

function injectStyle() {
  if (document.getElementById('rs2b2t-hd-style')) return;
  const style = document.createElement('style');
  style.id = 'rs2b2t-hd-style';
  style.textContent = `
#game-stage > #canvas { z-index: 1; }
#game-stage > #overlay { z-index: 4 !important; }
#game-stage > #renderer-off { z-index: 6 !important; }
#game-stage > canvas#rs2b2t-hd-world {
  position: absolute; display: none; pointer-events: none;
  left: ${(WORLD_X * 100).toFixed(6)}%; top: ${(WORLD_Y * 100).toFixed(6)}%;
  width: ${(WORLD_W * 100).toFixed(6)}%; height: ${(WORLD_H * 100).toFixed(6)}%;
  max-width: none; max-height: none;
  z-index: 2; image-rendering: auto;
}
#game-stage > canvas#rs2b2t-hd-ui {
  position: absolute; display: none; pointer-events: none;
  left: 0; top: 0; width: 100%; height: 100%;
  max-width: none; max-height: none;
  z-index: 3; image-rendering: pixelated;
}
#rs2b2t-hd-toggle {
  position: fixed; left: 10px; bottom: 10px; z-index: 99999;
  font: 12px/1.2 ui-monospace, Menlo, Consolas, monospace;
  padding: 6px 10px; border-radius: 4px; border: 1px solid #3a4a52;
  background: #12191c; color: #d7e5ea; cursor: pointer; opacity: .86;
}
#rs2b2t-hd-toggle[data-state="on"] { border-color: #3f7d55; color: #b8efc4; }
#rs2b2t-hd-toggle[data-state="off"] { color: #c9d2d6; }
#rs2b2t-hd-toggle[data-state="failed"] { border-color: #8a4b4b; color: #ffc2c2; }
#rs2b2t-hd-settings-toggle {
  position: fixed; left: 112px; bottom: 10px; z-index: 99999;
  font: 12px/1.2 ui-monospace, Menlo, Consolas, monospace;
  padding: 6px 9px; border-radius: 4px; border: 1px solid #3a4a52;
  background: #12191c; color: #d7e5ea; cursor: pointer; opacity: .86;
}
#rs2b2t-hd-panel {
  position: fixed; left: 10px; bottom: 44px; z-index: 99999; width: 250px;
  display: none; padding: 10px; border-radius: 6px; border: 1px solid #3a4a52;
  background: rgba(12,18,21,.96); color: #d7e5ea;
  font: 12px/1.45 ui-monospace, Menlo, Consolas, monospace;
  box-shadow: 0 8px 24px rgba(0,0,0,.45);
}
#rs2b2t-hd-panel.open { display: block; }
#rs2b2t-hd-panel .hd-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 5px 0; }
#rs2b2t-hd-panel select, #rs2b2t-hd-panel input[type="number"] {
  width: 108px; background: #162126; color: #d7e5ea; border: 1px solid #3a4a52; border-radius: 3px; font: inherit;
}
#rs2b2t-hd-panel input[type="range"] { width: 116px; }
#rs2b2t-hd-panel .hd-note { margin-top: 7px; color: #9fb3ba; font-size: 11px; white-space: pre-line; }
#rs2b2t-hd-panel button { font: inherit; background: #1b2a30; color: #d7e5ea; border: 1px solid #3a4a52; border-radius: 3px; padding: 4px 7px; cursor: pointer; }
`;
  document.head.appendChild(style);
}

function loadSettings() {
  const defaults = { quality: 'high', resolutionScale: 1, modelRefinement: null, adaptiveResolution: false, antiAlias: 'off', overrides: {} };
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch {}
  const search = new URLSearchParams(location.search);
  const q = normalizeQuality(search.get('hdQuality')) ?? normalizeQuality(raw?.quality) ?? defaults.quality;
  let scale = defaults.resolutionScale;
  if (raw && Number.isFinite(raw.resolutionScale)) scale = raw.resolutionScale;
  if (search.has('hdScale')) {
    const n = Number(search.get('hdScale'));
    if (Number.isFinite(n)) scale = n;
  }
  scale = Math.max(0.25, Math.min(2, scale));
  const overrides = raw && typeof raw.overrides === 'object' && raw.overrides ? raw.overrides : {};
  const modelRefinement = typeof raw?.modelRefinement === 'boolean' ? raw.modelRefinement : defaults.modelRefinement;
  const adaptiveResolution = raw?.adaptiveResolution === true;
  const antiAlias = raw?.antiAlias === 'fxaa' ? 'fxaa' : 'off';
  return { quality: q, resolutionScale: scale, modelRefinement, adaptiveResolution, antiAlias, overrides };
}

function createAdapter(client) {
  let stored = null;
  try { stored = localStorage.getItem(STORAGE_KEY); } catch {}
  const search = new URLSearchParams(location.search);
  const enabled = search.has('hd') ? search.get('hd') !== '0' : stored !== '0';
  const settings = loadSettings();

  const state = {
    client,
    enabled,
    failed: false,
    lastError: null,
    renderer: null,
    worldCanvas: null,
    uiCanvas: null,
    uiCtx: null,
    uiScratch: null,
    uiScratchCtx: null,
    uiImage: null,
    uiBase: null,
    uiHasContent: false,
    uiRgba: null,
    lastHdRender: 0,
    atlas: null,
    atlasSource: null,
    paletteSource: null,
    staticDirty: true,
    lastWorld: null,
    lastRevision: -1,
    lastLevel: -1,
    dynamicCache: createDynamicCache(),
    staticCache: createStaticCache(),
    buildRevision: 0,
    lastDynamic: null,
    classicStart: 0,
    frameStart: 0,
    rasterSkipped: false,
    settings,
    library: null,
    assetStatus: 'loading',
    assetLayers: 0,
    visible: true,
    paused: false,
    sizeDirty: true,
    resizeObserver: null,
    clientRect: { width: 0, height: 0, dpr: 1 },
    lastUiTemp: null,
    stats: {
      api: API_VERSION, enabled, failed: false, status: 'idle',
      drawCalls: 0, shadowDrawCalls: 0, triangles: 0, visibleMeshes: 0,
      cpuMs: 0, frameMs: 0, gpuBytes: 0, meshCount: 0,
      staticMs: 0, dynamicMs: 0, staticMeshes: 0, dynamicMeshes: 0,
      frame: 0, lastError: null, environment: 'temperate', environmentArea: null, pointLights: 0,
      quality: settings.quality, resolutionScale: settings.resolutionScale,
      width: 0, height: 0, pixelRatio: 1, assetStatus: 'loading', assetLayers: 0,
      uiMs: 0, classicMs: 0, rasterSkipped: false, gpuMs: 0, gpuName: '',
      hardwareAccelerated: false, gpuTimer: false, heapMB: 0, dynamicBuilt: 0, dynamicCacheEntries: 0, cpuFrameMs: 0,
    },
    ui: null,
    lastUiUpdate: 0,
    environment: null,
    environmentProfile: null,
    environmentArea: null,
    environmentKey: '',
    locTypeClass: null,
    locNameCache: new Map(),
    lightKey: '',
    objectLights: [],
    adaptiveScale: 1,
    frameIntervalEma: 16,
    adaptiveFrames: 0,
    lastAdaptiveChange: 0,
  };

  if (!state.library) {
    loadMaterialLibrary().then((lib) => {
      state.library = lib;
      state.assetStatus = 'ready';
      state.assetLayers = lib.layers;
      state.stats.assetStatus = 'ready';
      state.stats.assetLayers = lib.layers;
      if (state.renderer && state.renderer.status !== 'error') {
        try {
          state.renderer.setMaterialLibrary(lib);
          state.renderer.setTheme(state.environment ?? 'temperate');
        } catch (error) {
          console.warn('[rs2b2t-hd] material library apply failed:', error);
        }
      }
    }).catch((error) => {
      state.assetStatus = 'error';
      state.stats.assetStatus = 'error';
      console.warn('[rs2b2t-hd] material library unavailable, using procedural fallback:', error);
    });
  }

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, state.enabled ? '1' : '0'); } catch {}
  }
  function persistSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch {}
  }
  function buildRendererOptions() {
    const q = state.settings.quality;
    const theme = state.environment ?? 'temperate';
    const base = ENVIRONMENTS[theme] ?? ENVIRONMENTS.temperate;
    const env = state.environmentProfile
      ? buildEnvironmentConfig(state.environmentProfile, base, theme)
      : base;
    return {
      ...QUALITY_CONFIGS[q],
      ...env,
      antiAlias: state.settings.antiAlias,
      ...state.settings.overrides,
    };
  }
  function applyRendererConfig() {
    if (!state.renderer || state.renderer.status === 'error') return;
    const opts = buildRendererOptions();
    state.renderer.configure(opts);
    state.renderer.setTheme(state.environment ?? 'temperate');
  }
  function removeCanvases() {
    state.worldCanvas?.remove();
    state.uiCanvas?.remove();
    state.worldCanvas = null; state.uiCanvas = null;
    state.uiCtx = null; state.uiScratch = null; state.uiScratchCtx = null;
    state.uiImage = null; state.uiBase = null; state.uiRgba = null; state.uiHasContent = false;
    if (state.resizeObserver) { state.resizeObserver.disconnect(); state.resizeObserver = null; }
  }
  function destroyRenderer() {
    if (state.renderer) {
      const gl = state.renderer.gl;
      try { state.renderer.destroy(); } catch {}
      try { gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.(); } catch {}
      state.renderer = null;
    }
    removeCanvases();
    state.staticDirty = true;
    state.lastWorld = null;
    state.lastRevision = -1;
    state.lastLevel = -1;
    state.lastHdRender = 0;
    state.stats.gpuBytes = 0; state.stats.meshCount = 0; state.stats.drawCalls = 0;
    state.stats.shadowDrawCalls = 0; state.stats.visibleMeshes = 0; state.stats.triangles = 0;
    state.stats.width = 0; state.stats.height = 0;
    state.lastDynamic = null;
    state.rasterSkipped = false;
  }
  function setCanvasVisibility(show) {
    state.visible = show;
    const display = show ? 'block' : 'none';
    if (state.worldCanvas) state.worldCanvas.style.display = display;
    if (state.uiCanvas) state.uiCanvas.style.display = display;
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
      state.ui.title = `${s.quality} | ${s.width}x${s.height} native | ${s.assetStatus === 'ready' ? `${s.assetLayers} materials` : s.assetStatus} | ` +
        `${s.drawCalls} draws | ${Math.round(s.triangles)} tris | ` +
        `${s.cpuMs.toFixed(1)} ms CPU / ${s.gpuMs.toFixed(1)} ms GPU / ${s.frameMs.toFixed(1)} ms frame | ` +
        `classic ${s.classicMs.toFixed(1)} ms | ` +
        `${s.gpuName} [${s.hardwareAccelerated ? 'HW' : 'SW'}]`;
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

    const gear = document.createElement('button');
    gear.id = 'rs2b2t-hd-settings-toggle';
    gear.type = 'button';
    gear.textContent = 'HD settings';
    document.body.appendChild(gear);
    state.settingsButton = gear;

    const panel = document.createElement('div');
    panel.id = 'rs2b2t-hd-panel';
    panel.innerHTML = `
      <div class="hd-row"><label><input type="checkbox" data-hd="enabled"> HD rendering (F8)</label></div>
      <div class="hd-row"><span>Quality</span><select data-hd="quality">
        <option value="low">Low</option><option value="medium">Medium</option>
        <option value="high">High</option><option value="ultra">Ultra</option>
        <option value="multiclient">Multi-client</option></select></div>
      <div class="hd-row"><span>Resolution</span><input type="range" data-hd="scale" min="0.25" max="2" step="0.05"><span data-hd="scaleValue"></span></div>
      <div class="hd-row"><span>Anti-alias</span><select data-hd="aa"><option value="off">Off (sharp)</option><option value="fxaa">FXAA</option></select></div>
      <div class="hd-row"><label><input type="checkbox" data-hd="adaptive"> Adaptive resolution</label></div>
      <div class="hd-row"><label><input type="checkbox" data-hd="refine"> Enhanced model geometry</label></div>
      <div class="hd-row"><label><input type="checkbox" data-hd="showStats"> Show diagnostics</label></div>
      <div class="hd-note" data-hd="stats"></div>`;
    document.body.appendChild(panel);
    state.panel = panel;
    const q = (name) => panel.querySelector(`[data-hd="${name}"]`);
    const stop = (e) => e.stopPropagation();
    for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'wheel']) {
      panel.addEventListener(type, stop, true);
    }
    gear.addEventListener('click', (e) => {
      e.stopPropagation();
      panel.classList.toggle('open');
      if (panel.classList.contains('open')) syncPanel();
    });
    q('enabled').addEventListener('change', (e) => { e.stopPropagation(); setEnabled(e.target.checked); syncPanel(); });
    q('quality').addEventListener('change', (e) => { e.stopPropagation(); configure({ quality: e.target.value, modelRefinement: null }); syncPanel(); });
    q('scale').addEventListener('input', (e) => { e.stopPropagation(); configure({ resolutionScale: Number(e.target.value) }); syncPanel(); });
    q('aa').addEventListener('change', (e) => { e.stopPropagation(); configure({ antiAlias: e.target.value }); syncPanel(); });
    q('adaptive').addEventListener('change', (e) => { e.stopPropagation(); configure({ adaptiveResolution: e.target.checked }); syncPanel(); });
    q('refine').addEventListener('change', (e) => { e.stopPropagation(); configure({ modelRefinement: e.target.checked }); syncPanel(); });
    q('showStats').addEventListener('change', (e) => { state.showDiagnostics = e.target.checked; syncPanel(); });
    state.panelFields = { enabled: q('enabled'), quality: q('quality'), scale: q('scale'), scaleValue: q('scaleValue'), aa: q('aa'), adaptive: q('adaptive'), refine: q('refine'), showStats: q('showStats'), stats: q('stats') };
    state.showDiagnostics = false;
    syncPanel();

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
  function syncPanel() {
    const f = state.panelFields;
    if (!f) return;
    const s = state.stats;
    f.enabled.checked = state.enabled && !state.failed;
    f.quality.value = state.settings.quality;
    f.scale.value = String(state.settings.resolutionScale ?? 1);
    f.scaleValue.textContent = `${Math.round((state.settings.resolutionScale ?? 1) * 100)}%`;
    f.aa.value = state.settings.antiAlias ?? 'off';
    f.adaptive.checked = !!state.settings.adaptiveResolution;
    f.refine.checked = state.settings.modelRefinement ?? REFINEMENT_BY_QUALITY[state.settings.quality] ?? false;
    f.showStats.checked = !!state.showDiagnostics;
    const resLine = `${s.width}x${s.height} internal @ ${Number(s.pixelRatio ?? 1).toFixed(2)}x`;
    f.stats.textContent = state.showDiagnostics
      ? `${resLine} | ${s.quality}\n${s.environment}${s.environmentArea ? ' / ' + s.environmentArea : ''} | lights ${s.pointLights ?? 0}\n`
        + `FPS ${s.fps ?? 0} | CPU frame ${Number(s.cpuFrameMs ?? 0).toFixed(2)} ms | submit ${Number(s.frameMs ?? 0).toFixed(2)} ms | GPU ${Number(s.gpuMs ?? 0).toFixed(2)} ms\n`
        + `draws ${s.drawCalls} (shadow ${s.shadowDrawCalls}) | ${Math.round(s.triangles)} tris | classic ${Number(s.classicMs ?? 0).toFixed(2)} ms${s.rasterSkipped ? ' (raster skipped)' : ''}\n`
        + `dyn ${Number(s.dynamicMs ?? 0).toFixed(2)} ms (${s.dynamicBuilt ?? 0} built, ${s.dynamicCacheEntries ?? 0} cached) / static ${Number(s.staticMs ?? 0).toFixed(2)} ms / ui ${Number(s.uiMs ?? 0).toFixed(2)} ms\n`
        + `heap ${Number(s.heapMB ?? 0).toFixed(1)} MiB | ${(s.gpuBytes / 1048576).toFixed(1)} MiB GPU | ${s.assetLayers} layers\n`
        + `GPU: ${s.gpuName || 'unknown'} [${s.hardwareAccelerated ? 'hardware' : 'software'}; timer ${s.gpuTimer ? 'on' : 'off'}]`
      : (state.enabled ? `HD active | ${resLine}` : 'Classic renderer active.');
  }
  function ensureCanvases() {
    if (state.worldCanvas && state.uiCanvas) return;
    const stage = document.getElementById('game-stage') ?? document.getElementById('canvas')?.parentElement;
    if (!stage) throw new Error('Game stage element not found');
    const world = document.createElement('canvas');
    world.id = 'rs2b2t-hd-world';
    world.width = 1; world.height = 1;
    const ui = document.createElement('canvas');
    ui.id = 'rs2b2t-hd-ui';
    ui.width = 1; ui.height = 1;
    stage.appendChild(world);
    stage.appendChild(ui);
    state.worldCanvas = world;
    state.uiCanvas = ui;
    state.uiCtx = ui.getContext('2d', { alpha: true });
    state.uiScratch = document.createElement('canvas');
    state.uiScratch.width = VIEWPORT_WIDTH;
    state.uiScratch.height = VIEWPORT_HEIGHT;
    state.uiScratchCtx = state.uiScratch.getContext('2d');
    state.uiImage = state.uiScratchCtx.createImageData(VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
    state.uiRgba = state.uiImage.data;
    state.uiBase = new Int32Array(VIEWPORT_WIDTH * VIEWPORT_HEIGHT);
    state.lastUiTemp = null;
    if (typeof ResizeObserver === 'function') {
      state.resizeObserver = new ResizeObserver(() => { state.sizeDirty = true; });
      state.resizeObserver.observe(stage);
    }
    window.addEventListener('resize', markSizeDirty);
    setCanvasVisibility(state.visible);
  }
  function markSizeDirty() { state.sizeDirty = true; }
  function syncCanvasSize() {
    if (!state.worldCanvas || !state.renderer) return;
    const rect = state.worldCanvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const cssW = Math.max(1, rect.width || (state.worldCanvas.clientWidth || 512));
    const cssH = Math.max(1, rect.height || (state.worldCanvas.clientHeight || 334));
    const prev = state.clientRect;
    if (!state.sizeDirty && Math.abs(prev.width - cssW) < 0.01 && Math.abs(prev.height - cssH) < 0.01 && prev.dpr === dpr) return;
    state.sizeDirty = false;
    state.clientRect = { width: cssW, height: cssH, dpr };
    const adaptive = state.settings.adaptiveResolution ? Math.max(0.6, Math.min(1, state.adaptiveScale)) : 1;
    let width = Math.max(1, Math.round(cssW * dpr * state.settings.resolutionScale * adaptive));
    let height = Math.max(1, Math.round(cssH * dpr * state.settings.resolutionScale * adaptive));
    const pixels = width * height;
    if (pixels > MAX_PIXELS) {
      const k = Math.sqrt(MAX_PIXELS / pixels);
      width = Math.max(1, Math.floor(width * k));
      height = Math.max(1, Math.floor(height * k));
    }
    const uiW = 765;
    const uiH = 503;
    if (state.uiCanvas.width !== uiW) state.uiCanvas.width = uiW;
    if (state.uiCanvas.height !== uiH) state.uiCanvas.height = uiH;
    state.renderer.resize(width, height);
    state.stats.width = state.renderer.stats.width;
    state.stats.height = state.renderer.stats.height;
    state.stats.pixelRatio = dpr;
    state.stats.resolutionScale = state.settings.resolutionScale;
    state.stats.adaptiveScale = adaptive;
    state.stats.quality = state.settings.quality;
    state.lastUiTemp = null;
  }
  function ensureRenderer() {
    if (state.renderer) return;
    ensureCanvases();
    const renderer = new HdRenderer(state.worldCanvas, buildRendererOptions());
    renderer.setTheme(state.environment ?? 'temperate');
    state.renderer = renderer;
    if (state.library) {
      renderer.setMaterialLibrary(state.library);
      state.assetLayers = state.library.layers;
    }
    state.sizeDirty = true;
    state.staticDirty = true;
    syncCanvasSize();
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
  function configure(options = {}) {
    if (typeof options !== 'object' || !options) throw new TypeError('configure expects an object');
    const prevRefine = state.settings.modelRefinement ?? REFINEMENT_BY_QUALITY[state.settings.quality] ?? false;
    const { quality, resolutionScale, modelRefinement, adaptiveResolution, antiAlias, ...overrides } = options;
    if (modelRefinement !== undefined && modelRefinement !== null && typeof modelRefinement !== 'boolean') {
      throw new TypeError('modelRefinement must be a boolean or null');
    }
    if (modelRefinement !== undefined) state.settings.modelRefinement = modelRefinement;
    if (adaptiveResolution !== undefined) state.settings.adaptiveResolution = !!adaptiveResolution;
    if (antiAlias !== undefined) {
      if (antiAlias !== 'off' && antiAlias !== 'fxaa') throw new RangeError('antiAlias must be off or fxaa');
      state.settings.antiAlias = antiAlias;
    }
    if (quality !== undefined) {
      const q = normalizeQuality(quality);
      if (!q) throw new RangeError(`quality must be one of: ${QUALITY_LEVELS.join(', ')}`);
      state.settings.quality = q;
      if (resolutionScale === undefined && state.settings.resolutionScale === undefined) {
        state.settings.resolutionScale = DEFAULT_SCALE[q];
      }
    }
    if (resolutionScale !== undefined) {
      if (typeof resolutionScale !== 'number' || !Number.isFinite(resolutionScale) || resolutionScale < 0.25 || resolutionScale > 2) {
        throw new RangeError('resolutionScale must be between 0.25 and 2');
      }
      state.settings.resolutionScale = resolutionScale;
    }
    if (Object.keys(overrides).length) {
      state.settings.overrides = { ...state.settings.overrides, ...overrides };
    }
    persistSettings();
    applyRendererConfig();
    state.sizeDirty = true;
    const nextRefine = state.settings.modelRefinement ?? REFINEMENT_BY_QUALITY[state.settings.quality] ?? false;
    if (nextRefine !== prevRefine) state.staticDirty = true;
    if (state.renderer && state.renderer.status === 'ready') syncCanvasSize();
    state.stats.quality = state.settings.quality;
    state.stats.resolutionScale = state.settings.resolutionScale;
    setStatusText();
    syncPanel();
    return getConfig();
  }
  function getConfig() {
    const r = state.renderer;
    return {
      enabled: state.enabled,
      quality: state.settings.quality,
      resolutionScale: state.settings.resolutionScale,
      modelRefinement: state.settings.modelRefinement,
      adaptiveResolution: state.settings.adaptiveResolution,
      antiAlias: state.settings.antiAlias,
      effectiveModelRefinement: state.settings.modelRefinement ?? REFINEMENT_BY_QUALITY[state.settings.quality] ?? false,
      renderer: r ? { ...r.config } : buildRendererOptions(),
      resolution: { width: state.stats.width, height: state.stats.height, pixelRatio: state.stats.pixelRatio },
      assetLibrary: { status: state.assetStatus, layers: state.assetLayers },
      environment: { theme: state.environment, area: state.environmentArea },
    };
  }

  function resolveLocName(id) {
    if (!state.locTypeClass) return null;
    let name = state.locNameCache.get(id);
    if (name === undefined) {
      try { name = state.locTypeClass.list(id)?.name ?? null; } catch { name = null; }
      state.locNameCache.set(id, name);
    }
    return name;
  }

  function beforeWorldRender(world) {
    state.classicStart = performance.now();
    state.frameStart = state.classicStart;
    const skip = !!(state.enabled && !state.failed && state.renderer?.status === 'ready' && !state.paused && state.visible);
    state.rasterSkipped = skip;
    if (world?.constructor) world.constructor.hdSkipRaster = skip;
  }

  function afterWorldRender(world, areaGame, maxLevel, pix3d, locTypeClass) {
    if (state.classicStart) {
      state.stats.classicMs = performance.now() - state.classicStart;
      state.classicStart = 0;
    }
    state.stats.rasterSkipped = state.rasterSkipped;
    if (state.rasterSkipped && areaGame?.data) areaGame.data.fill(UI_SENTINEL);
    if (locTypeClass && state.locTypeClass !== locTypeClass) {
      state.locTypeClass = locTypeClass;
      state.locNameCache = new Map();
      state.staticCache = createStaticCache();
      state.staticDirty = true;
    }
    mountUi();
    if (!state.enabled || state.failed || !world || !areaGame || !pix3d) return;
    try {
      ensureRenderer();
      if (state.renderer.status === 'lost' || state.renderer.gl.isContextLost()) {
        state.stats.status = 'lost';
        setCanvasVisibility(false);
        setStatusText();
        return;
      }
      if (state.renderer.status !== 'ready') return;
      setCanvasVisibility(true);
      if (state.atlasSource !== pix3d.textures || state.paletteSource !== pix3d.texPal) {
        state.atlas = buildTextureAtlas(pix3d);
        state.atlasSource = pix3d.textures;
        state.paletteSource = pix3d.texPal;
        state.staticDirty = true;
      }
      const pos = playerPosition(state.client);
      const env = resolveEnvironment(pos.x, pos.z, pos.plane);
      const envKey = `${env.theme}|${env.area ?? ''}`;
      if (envKey !== state.environmentKey) {
        state.environmentKey = envKey;
        state.environment = env.theme;
        state.environmentProfile = env.profile;
        state.environmentArea = env.area;
        state.stats.environment = env.theme;
        state.stats.environmentArea = env.area;
        try { applyRendererConfig(); } catch {}
      }
      const lightKey = `${pos.x}|${pos.z}|${pos.plane}`;
      if (lightKey !== state.lightKey) {
        state.lightKey = lightKey;
        const lights = lightsNear(pos.x, pos.z, pos.plane, { extra: state.objectLights });
        state.renderer.setPointLights(lights);
        state.stats.pointLights = lights.length;
      }
      const revision = world.revision ?? 0;
      if (state.staticDirty || state.lastWorld !== world || state.lastRevision !== revision || state.lastLevel !== maxLevel) {
        const t0 = performance.now();
        const meshRevision = ++state.buildRevision;
        const refineStatic = state.settings.modelRefinement ?? REFINEMENT_BY_QUALITY[state.settings.quality] ?? false;
        const scene = buildStaticScene(world, pix3d, maxLevel, meshRevision, state.atlas, {
          locName: state.locTypeClass ? resolveLocName : null, refineStatic, cache: state.staticCache,
        });
        state.objectLights = scene.lights ?? [];
        state.stats.objectLights = state.objectLights.length;
        state.lightKey = '';
        state.renderer.setScene(scene);
        state.stats.staticMs = performance.now() - t0;
      state.stats.staticChunkMs = scene.profile?.chunkMs ?? 0;
      state.stats.staticSplatMs = scene.profile?.splatMs ?? 0;
        state.stats.staticMeshes = scene.meshes.length;
        state.lastWorld = world;
        state.lastRevision = revision;
        state.lastLevel = maxLevel;
        state.staticDirty = false;
      }
      const t1 = performance.now();
      const refineModels = state.settings.modelRefinement ?? REFINEMENT_BY_QUALITY[state.settings.quality] ?? false;
      if (state.stats.modelRefinement !== refineModels) state.stats.modelRefinement = refineModels;
      const buildsBefore = state.dynamicCache.rebuilds;
      const dynamic = buildDynamicMeshes(world, pix3d, state.atlas, state.dynamicCache, { refineGeometry: refineModels });
      if (dynamic !== state.lastDynamic) {
        state.renderer.setDynamic(dynamic);
        state.lastDynamic = dynamic;
      }
      state.stats.dynamicMs = performance.now() - t1;
      state.stats.dynamicBuilt = state.dynamicCache.rebuilds - buildsBefore;
      state.stats.dynamicCacheEntries = state.dynamicCache.entries.size;
      // Keep a clean classic frame so UI overlays drawn into areaGame can be isolated.
      if (areaGame.data.length === state.uiBase?.length) state.uiBase.set(areaGame.data);
      if (state.sizeDirty) syncCanvasSize();
      if (state.paused) {
        state.stats.paused = true;
        return;
      }
      state.stats.paused = false;

      const fpsLimit = state.renderer.config.fpsLimit | 0;
      const now = performance.now();
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (hidden || (fpsLimit > 0 && state.lastHdRender && now - state.lastHdRender < 1000 / fpsLimit - 2)) {
        return;
      }
      state.lastHdRender = now;
      const camera = clientCamera(state.client, pix3d, VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
      const frameStart = performance.now();
      const stats = state.renderer.render(camera, now / 1000);
      const st = state.stats;
      st.enabled = true; st.failed = false; st.status = state.renderer.status;
      st.drawCalls = stats.drawCalls; st.shadowDrawCalls = stats.shadowDrawCalls;
      st.triangles = stats.triangles; st.visibleMeshes = stats.visibleMeshes;
      st.cpuMs = stats.cpuMs; st.gpuBytes = stats.gpuBytes; st.meshCount = stats.meshCount;
      st.gpuMs = stats.gpuMs ?? 0; st.gpuName = stats.gpuName ?? '';
      st.hardwareAccelerated = !!stats.hardwareAccelerated; st.gpuTimer = !!stats.timerQuery;
      st.frameMs = performance.now() - frameStart;
      st.dynamicMeshes = dynamic.length;
      st.width = stats.width; st.height = stats.height;
      st.assetStatus = state.assetStatus; st.assetLayers = state.assetLayers;
      st.frame++;
      st.lastError = null;
      if (st.lastFrameAt) {
        const dt = frameStart - st.lastFrameAt;
        if (dt > 0 && dt < 250) {
          state.frameIntervalEma = state.frameIntervalEma * 0.85 + dt * 0.15;
          st.fps = Math.round(1000 / Math.max(1, state.frameIntervalEma));
          state.adaptiveFrames++;
          const t = performance.now();
          if (state.settings.adaptiveResolution && state.adaptiveFrames >= 45 && t - state.lastAdaptiveChange > 1200) {
            const target = state.frameIntervalEma > 24 ? Math.max(0.62, state.adaptiveScale * 0.88)
              : state.frameIntervalEma < 16 ? Math.min(1, state.adaptiveScale * 1.06) : state.adaptiveScale;
            if (Math.abs(target - state.adaptiveScale) > 0.02) {
              state.adaptiveScale = target;
              state.sizeDirty = true;
              state.lastAdaptiveChange = t;
              state.adaptiveFrames = 0;
            }
          }
        }
      }
      st.lastFrameAt = frameStart;
      if (now - state.lastUiUpdate > 500) {
        state.lastUiUpdate = now;
        try { if (performance.memory) st.heapMB = performance.memory.usedJSHeapSize / 1048576; } catch {}
        setStatusText();
        if (state.panel?.classList.contains('open')) syncPanel();
      }
    } catch (error) {
      if (state.renderer?.gl?.isContextLost()) {
        state.stats.status = 'lost';
        setCanvasVisibility(false);
        setStatusText();
        return;
      }
      state.failed = true;
      state.lastError = String(error?.message ?? error);
      state.stats.failed = true;
      state.stats.status = 'error';
      state.stats.lastError = state.lastError;
      console.warn('[rs2b2t-hd] falling back to classic renderer:', error);
      if (areaGame?.data) areaGame.data.fill(0);
      destroyRenderer();
      setStatusText();
    }
  }

  function afterGameOverlays(areaGame) {
    if (!state.enabled || state.failed || !state.renderer || state.renderer.status !== 'ready') return;
    if (!state.visible || !areaGame || !state.uiCtx || !state.uiBase) return;
    const t0 = performance.now();
    const src = areaGame.data;
    const base = state.uiBase;
    const rgba = state.uiRgba;
    rgba.fill(0);
    let changed = false;
    for (let i = 0, p = 0; i < src.length; i++, p += 4) {
      const c = src[i];
      if (c === base[i]) continue;
      changed = true;
      rgba[p] = (c >> 16) & 255;
      rgba[p + 1] = (c >> 8) & 255;
      rgba[p + 2] = c & 255;
      rgba[p + 3] = 255;
    }
    if (changed) {
      state.uiScratchCtx.putImageData(state.uiImage, 0, 0);
      const ctx = state.uiCtx;
      ctx.clearRect(0, 0, state.uiCanvas.width, state.uiCanvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(state.uiScratch, 0, 0, VIEWPORT_WIDTH, VIEWPORT_HEIGHT, 4, 4, VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
      state.uiHasContent = true;
    } else if (state.uiHasContent) {
      state.uiCtx.clearRect(0, 0, state.uiCanvas.width, state.uiCanvas.height);
      state.uiHasContent = false;
    }
    state.stats.uiMs = performance.now() - t0;
  }

  function afterClientFrame(ingame, sceneState) {
    if (state.frameStart) {
      state.stats.cpuFrameMs = performance.now() - state.frameStart;
      state.frameStart = 0;
    }
    if (!state.enabled || state.failed) return;
    const active = !!ingame && sceneState === 2 && state.renderer?.status === 'ready';
    if (state.worldCanvas) {
      const next = active ? 'block' : 'none';
      if (state.worldCanvas.style.display !== next) state.worldCanvas.style.display = next;
      if (state.uiCanvas && state.uiCanvas.style.display !== next) state.uiCanvas.style.display = next;
      if (!active && state.uiHasContent && state.uiCtx && state.uiCanvas) {
        state.uiCtx.clearRect(0, 0, state.uiCanvas.width, state.uiCanvas.height);
        state.uiHasContent = false;
      }
    }
  }

  const api = {
    get enabled() { return state.enabled; },
    get failed() { return state.failed; },
    get stats() { return { ...state.stats, width: state.renderer?.stats?.width ?? state.stats.width, height: state.renderer?.stats?.height ?? state.stats.height }; },
    get renderer() { return state.renderer; },
    enable, disable, toggle,
    setEnabled(on) { if (on) enable(); else disable(); },
    configure, getConfig,
    setQuality(q) { return configure({ quality: q }); },
    setResolutionScale(scale) { return configure({ resolutionScale: scale }); },
    setPaused(paused) { state.paused = !!paused; state.stats.paused = state.paused; return state.paused; },
    whenAssetsReady() { return state.assetStatus === 'ready' ? Promise.resolve(state.assetLayers) : loadMaterialLibrary().then((l) => l.layers); },
    beforeWorldRender, afterWorldRender, afterGameOverlays, afterClientFrame,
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


