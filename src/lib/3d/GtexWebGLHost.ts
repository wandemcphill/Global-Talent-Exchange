import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type QualityTier = 'desktop-high' | 'laptop-balanced' | 'mobile-low' | 'software-safe';

export interface QualityBudget {
  tier: QualityTier;
  isSoftwareGl: boolean;
  pixelRatio: number;
  antialias: boolean;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  crowdDensityScale: number;
  maxAnisotropy: number;
}

let cachedSoftwareGl: boolean | null = null;

/**
 * Detects software WebGL renderers (SwiftShader, llvmpipe, WARP) purely from the GPU renderer string.
 * Used strictly for rendering cost pacing — never alters scene content, layout, or gameplay logic.
 */
export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  if (typeof document === 'undefined') {
    cachedSoftwareGl = true;
    return true;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    cachedSoftwareGl = true;
  }
  return cachedSoftwareGl;
}

export function resolveQualityBudget(viewportWidth: number): QualityBudget {
  const isSoftwareGl = detectSoftwareWebGL();
  if (isSoftwareGl) {
    return {
      tier: 'software-safe',
      isSoftwareGl: true,
      pixelRatio: 1,
      antialias: false,
      shadowsEnabled: false,
      shadowMapSize: 512,
      crowdDensityScale: 1.0, // Keep scene geometry identical across GPU and software WebGL
      maxAnisotropy: 1,
    };
  }
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (viewportWidth < 640) {
    return {
      tier: 'mobile-low',
      isSoftwareGl: false,
      pixelRatio: Math.min(dpr, 1.5),
      antialias: true,
      shadowsEnabled: true,
      shadowMapSize: 1024,
      crowdDensityScale: 1.0,
      maxAnisotropy: 4,
    };
  }
  return {
    tier: viewportWidth >= 1280 ? 'desktop-high' : 'laptop-balanced',
    isSoftwareGl: false,
    pixelRatio: Math.min(dpr, 2),
    antialias: true,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    crowdDensityScale: 1.0,
    maxAnisotropy: 8,
  };
}

export interface GtexWebGLHostHandle {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  budget: QualityBudget;
  dispose: () => void;
  startLoop: (onFrame: (dt: number, elapsed: number) => void) => void;
  stopLoop: () => void;
  resize: (width: number, height: number, camera: THREE.PerspectiveCamera) => void;
}

/**
 * Recursively disposes geometries, materials, and textures attached to any Object3D tree.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.bumpMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        mat.dispose();
      }
    }
  });
}

/**
 * Shared Three.js WebGL host enforcing GTEX color pipeline, RoomEnvironment studio reflections,
 * software-WebGL fenceSync pacing, context-loss resilience, and hard GPU disposal.
 */
export function createGtexWebGLHost(
  container: HTMLElement,
  onContextLost?: () => void,
  onContextRestored?: () => void,
): GtexWebGLHostHandle {
  const width = Math.max(container.clientWidth || 800, 1);
  const height = Math.max(container.clientHeight || 450, 1);
  const budget = resolveQualityBudget(width);

  const renderer = new THREE.WebGLRenderer({
    antialias: budget.antialias,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setPixelRatio(budget.pixelRatio);
  renderer.setSize(width, height, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  renderer.shadowMap.enabled = budget.shadowsEnabled;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#08111E');

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  pmrem.dispose();

  const handleLost = (e: Event) => {
    e.preventDefault();
    stopLoop();
    onContextLost?.();
  };
  const handleRestored = () => {
    onContextRestored?.();
  };
  renderer.domElement.addEventListener('webglcontextlost', handleLost, false);
  renderer.domElement.addEventListener('webglcontextrestored', handleRestored, false);

  let running = false;
  let rafId = 0;
  let timerId = 0;
  let lastNow = 0;
  let elapsed = 0;

  function scheduleAfterSoftwareDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (!running) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          timerId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          timerId = window.setTimeout(cb, 80);
        }
      };
      timerId = window.setTimeout(poll, 5);
    } else {
      timerId = window.setTimeout(cb, 90);
    }
  }

  function stopLoop() {
    running = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (timerId) {
      clearTimeout(timerId);
      timerId = 0;
    }
  }

  function startLoop(onFrame: (dt: number, totalElapsed: number) => void) {
    stopLoop();
    running = true;
    lastNow = performance.now();

    const tick = () => {
      if (!running) return;
      const now = performance.now();
      const rawDt = Math.max(0.001, (now - lastNow) / 1000);
      const dt = Math.min(rawDt, 0.05);
      lastNow = now;
      elapsed += dt;

      onFrame(dt, elapsed);

      if (!running) return;
      if (budget.isSoftwareGl) {
        scheduleAfterSoftwareDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (budget.isSoftwareGl) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = requestAnimationFrame(tick);
    }
  }

  function resize(w: number, h: number, camera: THREE.PerspectiveCamera) {
    const safeW = Math.max(w, 1);
    const safeH = Math.max(h, 1);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();
    renderer.setSize(safeW, safeH, false);
  }

  function dispose() {
    stopLoop();
    renderer.domElement.removeEventListener('webglcontextlost', handleLost);
    renderer.domElement.removeEventListener('webglcontextrestored', handleRestored);
    disposeObject3D(scene);
    envTarget.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  }

  return {
    renderer,
    scene,
    budget,
    dispose,
    startLoop,
    stopLoop,
    resize,
  };
}
