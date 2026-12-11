import * as THREE from 'three';
import { CYBERTRON_GLYPH_COUNT, drawCybertronGlyph } from './cybertronGlyphs';

const TAU = Math.PI * 2;

export interface BrushedAlloyMaps {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface ScaleSurfaceMaps {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface EngravedGlyphMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface ProtractorMaps {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface CoreReadoutHandle {
  frameTexture: THREE.CanvasTexture;
  textTexture: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates a refined dark-obsidian studio IBL environment map via PMREM.
 * Clean high-contrast silver key strips + deep crimson energon bounce give
 * Cybertronian alloy edges and overlapping scales jewel-like specular substance
 * without washing the dark obsidian tones into flat gray.
 */
export function createCybertronStudioEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x020204);

  const addPanel = (
    w: number,
    h: number,
    colorHex: number,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0],
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // Razor-crisp overhead & upper-left cool-silver key strips
  addPanel(14, 1.5, 0xf2f7ff, 4.4, [-5, 11, 7]);
  addPanel(12, 1.1, 0xdbe7ff, 3.6, [7, 9, -4]);

  // Lateral precision rim strips for dark scale edge separation
  addPanel(2.4, 13, 0x9bc0f5, 2.8, [-13, 2, 5]);
  addPanel(2.2, 11, 0xd2e2fa, 3.0, [13, 4, 4]);

  // Thin crisp front glint bar
  addPanel(9, 0.55, 0xffffff, 4.6, [0, 5, 14]);

  // Deep crimson energon plasma bounce from the core axis & underside
  addPanel(14, 3.4, 0xff1c30, 2.8, [0, -10, 5]);
  addPanel(7, 6, 0xe01226, 2.2, [-8, -6, 6]);
  addPanel(7, 5, 0xc80e20, 1.8, [8, -7, -4]);

  const rt = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });

  return rt.texture;
}

/**
 * Generates ultra-fine brushed obsidian-titanium micro-grain maps
 * (sleek Cybertronian nanotech alloy finish — zero chunky industrial rivets).
 */
export function createBrushedAlloyMaps(): BrushedAlloyMaps {
  const size = 512;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#3c3c3c';
  rCtx.fillRect(0, 0, size, size);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Fine anisotropic satin alloy grain
  for (let i = 0; i < 2000; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const len = 40 + rand() * 160;
    const bright = rand() > 0.5;
    bCtx.strokeStyle = bright ? 'rgba(182,182,182,0.12)' : 'rgba(72,72,72,0.12)';
    bCtx.lineWidth = 0.5 + rand() * 0.9;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + len, y);
    bCtx.stroke();

    rCtx.strokeStyle = bright ? 'rgba(32,32,32,0.18)' : 'rgba(92,92,92,0.16)';
    rCtx.lineWidth = 0.6 + rand() * 1.0;
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + len, y);
    rCtx.stroke();
  }

  // Subtle etched angular Cybertronian micro-circuit hairlines
  bCtx.strokeStyle = 'rgba(34, 34, 34, 0.55)';
  bCtx.lineWidth = 1.1;
  rCtx.strokeStyle = 'rgba(130, 130, 130, 0.45)';
  rCtx.lineWidth = 1.4;

  for (let row = 64; row < size; row += 128) {
    const path = (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.moveTo(0, row);
      ctx.lineTo(130, row);
      ctx.lineTo(156, row + 26);
      ctx.lineTo(310, row + 26);
      ctx.lineTo(336, row);
      ctx.lineTo(size, row);
      ctx.stroke();
    };
    path(bCtx);
    path(rCtx);
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(0.85, 0.85);
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(0.85, 0.85);
  roughnessMap.anisotropy = 8;

  return {
    bumpMap,
    roughnessMap,
    dispose: () => {
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates surface detail maps specifically for the overlapping Cybertronian scales:
 * fine brushed dark titanium grain + carved central spine ridge + glowing crimson
 * inscribed micro-accent trace tucked along the scale's leading edge.
 */
export function createScaleSurfaceMaps(): ScaleSurfaceMaps {
  const size = 256;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#363636';
  rCtx.fillRect(0, 0, size, size);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Subtle brushed metal micro-grain
  let seed = 8813;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 18 + rand() * 75;
    bCtx.strokeStyle = rand() > 0.5 ? 'rgba(180,180,180,0.14)' : 'rgba(65,65,65,0.14)';
    bCtx.lineWidth = 0.8;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + len, y);
    bCtx.stroke();
  }

  // Predacon forged-dragon-scale raised central ridge & fine diagonal armor striations
  // Bright center ridge catches metallic specular highlights along each scale spine
  const ridgeGrad = bCtx.createLinearGradient(0, 48, 0, 208);
  ridgeGrad.addColorStop(0, 'rgba(35, 35, 35, 0.55)');
  ridgeGrad.addColorStop(0.5, 'rgba(235, 235, 235, 0.65)');
  ridgeGrad.addColorStop(1, 'rgba(35, 35, 35, 0.55)');
  bCtx.fillStyle = ridgeGrad;
  bCtx.fillRect(18, 48, 220, 160);

  // Sharp recessed central keel groove & swept chevron feather lines
  bCtx.strokeStyle = '#141414';
  bCtx.lineWidth = 3.2;
  bCtx.beginPath();
  bCtx.moveTo(16, 128);
  bCtx.lineTo(242, 128);
  bCtx.stroke();

  bCtx.lineWidth = 2.0;
  for (const xOff of [58, 114, 170]) {
    bCtx.beginPath();
    bCtx.moveTo(xOff, 128);
    bCtx.lineTo(xOff - 32, 74);
    bCtx.moveTo(xOff, 128);
    bCtx.lineTo(xOff - 32, 182);
    bCtx.stroke();
  }

  // Razor-thin glowing crimson energon capillary running along the scale's inner keel
  eCtx.strokeStyle = '#ff1c32';
  eCtx.lineWidth = 2.2;
  eCtx.shadowColor = '#ff1428';
  eCtx.shadowBlur = 5;
  eCtx.beginPath();
  eCtx.moveTo(22, 128);
  eCtx.lineTo(192, 128);
  eCtx.stroke();

  // Subtle crimson root-edge trim peeking near the scale overlap seam
  eCtx.strokeStyle = 'rgba(255, 28, 48, 0.65)';
  eCtx.lineWidth = 2.0;
  eCtx.shadowBlur = 3;
  eCtx.beginPath();
  eCtx.moveTo(24, 194);
  eCtx.lineTo(160, 194);
  eCtx.stroke();

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 8;

  return {
    bumpMap,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      bumpMap.dispose();
      roughnessMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Generates high-resolution 2048x2048 clean machined dark obsidian-titanium ring maps
 * for the physical Prime Core alloy housing surrounding the crimson light chamber.
 * Features concentric CNC micro-grooves and 8 precision recessed armor sector seams
 * (with no inscriptions painted onto the metal, letting the front hologram shine above it).
 */
export function createEngravedGlyphMaps(innerRatio: number): EngravedGlyphMaps {
  const size = 2048;
  const cx = size / 2;
  const cy = size / 2;
  const outerPx = size * 0.494;
  const innerPx = outerPx * innerRatio;
  const midPx = (outerPx + innerPx) * 0.5;
  const bandWidth = outerPx - innerPx;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const cCtx = colCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d')!;

  // Deep obsidian-titanium base alloy with subtle radial machining sheen
  cCtx.fillStyle = '#0f1219';
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#8e8e8e';
  bCtx.fillRect(0, 0, size, size);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Subtle machined concentric groove & chamfered tracks
  const channelGuides = [
    { r: innerPx + 8, col: '#5a657b', glow: '#d81e30', lw: 3.2 },
    { r: innerPx + 26, col: '#202633', glow: '', lw: 2.2 },
    { r: midPx, col: '#181d28', glow: '', lw: 2.6 },
    { r: outerPx - 26, col: '#242b3a', glow: '', lw: 2.2 },
    { r: outerPx - 8, col: '#69768f', glow: '#d81e30', lw: 3.2 },
  ];

  for (const g of channelGuides) {
    cCtx.strokeStyle = g.col;
    cCtx.lineWidth = g.lw;
    cCtx.beginPath();
    cCtx.arc(cx, cy, g.r, 0, TAU);
    cCtx.stroke();

    bCtx.strokeStyle = '#1d1d1d';
    bCtx.lineWidth = g.lw + 3;
    bCtx.beginPath();
    bCtx.arc(cx, cy, g.r, 0, TAU);
    bCtx.stroke();

    if (g.glow) {
      eCtx.strokeStyle = g.glow;
      eCtx.lineWidth = g.lw * 0.75;
      eCtx.beginPath();
      eCtx.arc(cx, cy, g.r, 0, TAU);
      eCtx.stroke();
    }
  }

  // 8 sleek Cybertronian armor sector seam dividers + recessed geometric corner notches
  for (let s = 0; s < 8; s++) {
    const a = (s / 8) * TAU;
    const x0 = cx + Math.cos(a) * (innerPx + 10);
    const y0 = cy + Math.sin(a) * (innerPx + 10);
    const x1 = cx + Math.cos(a) * (outerPx - 10);
    const y1 = cy + Math.sin(a) * (outerPx - 10);

    bCtx.strokeStyle = '#0a0a0a';
    bCtx.lineWidth = 7;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.lineTo(x1, y1);
    bCtx.stroke();

    cCtx.strokeStyle = '#4c576b';
    cCtx.lineWidth = 2.8;
    cCtx.beginPath();
    cCtx.moveTo(x0, y0);
    cCtx.lineTo(x1, y1);
    cCtx.stroke();

    // Subtle crimson micro-seam pinlight along outer third of each sector divider
    const px0 = cx + Math.cos(a) * (midPx + bandWidth * 0.14);
    const py0 = cy + Math.sin(a) * (midPx + bandWidth * 0.14);
    const px1 = cx + Math.cos(a) * (outerPx - 20);
    const py1 = cy + Math.sin(a) * (outerPx - 20);
    eCtx.strokeStyle = '#ff283c';
    eCtx.lineWidth = 2.4;
    eCtx.beginPath();
    eCtx.moveTo(px0, py0);
    eCtx.lineTo(px1, py1);
    eCtx.stroke();
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 8;

  return {
    map,
    bumpMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Generates a transparent holographic containment frame (dashed inner/outer arcs,
 * 8 sector baselines & divider nodes) for the live mutating front Cybertronian inscriptions.
 */
export function createHoloGlyphRingTexture(innerRatio: number): THREE.CanvasTexture {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const outerPx = size * 0.492;
  const innerPx = outerPx * innerRatio;
  const midPx = (outerPx + innerPx) * 0.5;
  const bandW = outerPx - innerPx;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Gossamer crimson holographic containment arcs
  ctx.strokeStyle = 'rgba(255, 42, 62, 0.4)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([10, 7]);
  ctx.beginPath();
  ctx.arc(cx, cy, innerPx + 5, 0, TAU);
  ctx.stroke();

  ctx.setLineDash([4, 8]);
  ctx.beginPath();
  ctx.arc(cx, cy, outerPx - 5, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  // Continuous thin holographic baseline traces linking each of the 8 script sectors
  for (let s = 0; s < 8; s++) {
    const aStart = (s / 8) * TAU + 0.055;
    const aEnd = ((s + 1) / 8) * TAU - 0.055;
    ctx.strokeStyle = 'rgba(255, 46, 66, 0.34)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, midPx + bandW * 0.28, aStart, aEnd);
    ctx.stroke();

    // Small holographic sector divider dot
    const sa = (s / 8) * TAU;
    ctx.fillStyle = 'rgba(255, 92, 108, 0.8)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(sa) * midPx, cy + Math.sin(sa) * midPx, 2.6, 0, TAU);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates a high-DPI 1024x1024 5x5 sprite atlas containing all 24 calligraphic
 * Cybertronian glyphs for GPU-instanced, live-mutating Transformers-style projections.
 */
export function createCybertronGlyphAtlasTexture(): THREE.CanvasTexture {
  const size = 1024;
  const grid = 5;
  const cell = size / grid;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  const halfW = cell * 0.31;
  const halfH = cell * 0.36;

  for (let i = 0; i < CYBERTRON_GLYPH_COUNT; i++) {
    const col = i % grid;
    const row = Math.floor(i / grid);
    const gx = (col + 0.5) * cell;
    const gy = (row + 0.5) * cell;

    ctx.save();
    ctx.translate(gx, gy);
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    // Crisp crimson holographic outer stroke
    ctx.strokeStyle = 'rgba(255, 32, 54, 0.94)';
    ctx.lineWidth = 5.4;
    ctx.shadowColor = '#ff162a';
    ctx.shadowBlur = 10;
    drawCybertronGlyph(ctx, i, halfW, halfH);

    // Hot-rose luminous inner core filament for razor clarity at smaller sizes
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 194, 204, 0.78)';
    ctx.lineWidth = 1.9;
    drawCybertronGlyph(ctx, i, halfW, halfH);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates high-DPI 2048x2048 translucent smoked-glass calibrated rear disc maps:
 * delicate dark glass tint, razor-sharp silver-white geometric graduation ticks,
 * inner dashed arc, and radiant crimson focal arc hotspots (zero Arabic numerals).
 */
export function createProtractorRingMaps(innerRatio: number): ProtractorMaps {
  const size = 2048;
  const cx = size / 2;
  const cy = size / 2;
  const outerPx = size * 0.494;
  const innerPx = outerPx * innerRatio;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const cCtx = colCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d')!;

  cCtx.clearRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Subtle smoked obsidian translucent glass band so the ring has substance without looking blocky
  cCtx.save();
  cCtx.beginPath();
  cCtx.arc(cx, cy, outerPx, 0, TAU, false);
  cCtx.arc(cx, cy, innerPx, 0, TAU, true);
  cCtx.closePath();
  const glassGrad = cCtx.createRadialGradient(cx, cy, innerPx, cx, cy, outerPx);
  glassGrad.addColorStop(0, 'rgba(18, 22, 30, 0.22)');
  glassGrad.addColorStop(0.55, 'rgba(12, 15, 22, 0.42)');
  glassGrad.addColorStop(1, 'rgba(28, 34, 46, 0.56)');
  cCtx.fillStyle = glassGrad;
  cCtx.fill();
  cCtx.restore();

  // Crisp metallic outer & inner hairlines + dashed mid calibration track
  const drawCircle = (ctx: CanvasRenderingContext2D, r: number, stroke: string, lw: number, dash?: number[]) => {
    ctx.save();
    if (dash) ctx.setLineDash(dash);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
    ctx.restore();
  };

  drawCircle(cCtx, outerPx - 3, 'rgba(220, 232, 250, 0.85)', 3.5);
  drawCircle(eCtx, outerPx - 3, 'rgba(170, 192, 226, 0.65)', 2.5);
  drawCircle(cCtx, outerPx - 28, 'rgba(170, 184, 210, 0.35)', 1.6);
  drawCircle(cCtx, innerPx + (outerPx - innerPx) * 0.32, 'rgba(185, 200, 226, 0.36)', 1.8, [6, 12]);
  drawCircle(cCtx, innerPx + 4, 'rgba(180, 194, 220, 0.45)', 2.0);

  // Radiant crimson focal energy arcs glowing along the calibration ring edge (like reference!)
  for (const [startDeg, endDeg] of [
    [-26, 14],
    [138, 166],
  ]) {
    const sA = (startDeg * Math.PI) / 180;
    const eA = (endDeg * Math.PI) / 180;

    cCtx.strokeStyle = '#ff283c';
    cCtx.lineWidth = 7;
    cCtx.beginPath();
    cCtx.arc(cx, cy, outerPx - 6, sA, eA);
    cCtx.stroke();

    eCtx.save();
    eCtx.strokeStyle = '#ff2035';
    eCtx.lineWidth = 9;
    eCtx.shadowColor = '#ff182a';
    eCtx.shadowBlur = 24;
    eCtx.beginPath();
    eCtx.arc(cx, cy, outerPx - 6, sA, eA);
    eCtx.stroke();
    eCtx.strokeStyle = '#ffd8dc';
    eCtx.lineWidth = 2.8;
    eCtx.stroke();
    eCtx.restore();
  }

  // Precision 2° / 10° / 30° geometric graduations (pure Cybertronian tick marks, no written angles)
  for (let deg = 0; deg < 360; deg += 2) {
    const a = (deg * Math.PI) / 180;
    const isMajor = deg % 30 === 0;
    const isMid = deg % 10 === 0;
    const isCardinal = deg % 90 === 0;

    const rOut = outerPx - 6;
    const rIn = isMajor ? outerPx - 58 : isMid ? outerPx - 36 : outerPx - 20;

    const x0 = cx + Math.cos(a) * rIn;
    const y0 = cy + Math.sin(a) * rIn;
    const x1 = cx + Math.cos(a) * rOut;
    const y1 = cy + Math.sin(a) * rOut;

    cCtx.strokeStyle = isCardinal
      ? '#ff3d50'
      : isMajor
        ? 'rgba(242, 247, 255, 0.96)'
        : isMid
          ? 'rgba(195, 208, 232, 0.72)'
          : 'rgba(145, 160, 185, 0.42)';
    cCtx.lineWidth = isMajor ? 4.2 : isMid ? 2.4 : 1.5;
    cCtx.beginPath();
    cCtx.moveTo(x0, y0);
    cCtx.lineTo(x1, y1);
    cCtx.stroke();

    if (isCardinal) {
      eCtx.strokeStyle = '#ff263b';
      eCtx.lineWidth = 4.5;
      eCtx.beginPath();
      eCtx.moveTo(x0, y0);
      eCtx.lineTo(x1, y1);
      eCtx.stroke();
    } else if (isMajor) {
      eCtx.strokeStyle = 'rgba(205, 222, 248, 0.85)';
      eCtx.lineWidth = 2.6;
      eCtx.beginPath();
      eCtx.moveTo(x0, y0);
      eCtx.lineTo(x1, y1);
      eCtx.stroke();
    }

    // Subtle geometric diamond calibration pips at 30° major marks instead of written angles
    if (isMajor) {
      const pipR = outerPx - 78;
      const px = cx + Math.cos(a) * pipR;
      const py = cy + Math.sin(a) * pipR;
      const drawPip = (ctx: CanvasRenderingContext2D, fill: string, r: number) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(r * 1.4, 0);
        ctx.lineTo(0, r * 0.75);
        ctx.lineTo(-r * 1.4, 0);
        ctx.lineTo(0, -r * 0.75);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawPip(cCtx, isCardinal ? '#ff3d50' : 'rgba(218, 232, 252, 0.72)', isCardinal ? 6.5 : 4.2);
      if (isCardinal) {
        drawPip(eCtx, '#ff263b', 6.5);
      }
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 8;

  return {
    map,
    emissiveMap,
    dispose: () => {
      map.dispose();
      emissiveMap.dispose();
    },
  };
}

/**
 * Generates crisp gossamer holographic dotted/dashed orbital telemetry rings
 * matching the delicate translucent rings on both front-left and rear-right
 * of Gemini_Generated_Image (1).png.
 */
export function createDottedTelemetryRingTexture(variant: 'front' | 'rear'): THREE.CanvasTexture {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const outerR = size * 0.475;
  const midR = size * 0.445;
  const innerR = size * 0.415;

  // Fine dotted outer circumference
  const dotCount = variant === 'rear' ? 144 : 120;
  for (let i = 0; i < dotCount; i++) {
    const a = (i / dotCount) * TAU;
    const isMajor = i % 12 === 0;
    const x = cx + Math.cos(a) * outerR;
    const y = cy + Math.sin(a) * outerR;
    ctx.fillStyle = isMajor ? 'rgba(235, 243, 255, 0.92)' : 'rgba(182, 198, 224, 0.56)';
    ctx.beginPath();
    ctx.arc(x, y, isMajor ? 3.2 : 1.7, 0, TAU);
    ctx.fill();
  }

  // Thin crisp hairline circle
  ctx.strokeStyle = variant === 'rear' ? 'rgba(195, 210, 236, 0.42)' : 'rgba(218, 230, 250, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, midR, 0, TAU);
  ctx.stroke();

  // Short fine radial telemetry ticks
  const tickCount = variant === 'rear' ? 72 : 48;
  for (let i = 0; i < tickCount; i++) {
    const a = (i / tickCount) * TAU;
    const len = i % 6 === 0 ? 18 : 8;
    ctx.strokeStyle = i % 6 === 0 ? 'rgba(235, 243, 255, 0.65)' : 'rgba(165, 180, 206, 0.34)';
    ctx.lineWidth = i % 6 === 0 ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (midR - len), cy + Math.sin(a) * (midR - len));
    ctx.lineTo(cx + Math.cos(a) * midR, cy + Math.sin(a) * midR);
    ctx.stroke();
  }

  // Subtle dashed inner halo + luminous silver accent arcs
  ctx.save();
  ctx.setLineDash([8, 14]);
  ctx.strokeStyle = 'rgba(185, 200, 226, 0.28)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, TAU);
  ctx.stroke();
  ctx.restore();

  if (variant === 'front') {
    for (const [sA, eA] of [
      [0.4, 1.15],
      [3.55, 4.35],
    ]) {
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4.5;
      ctx.shadowColor = 'rgba(220, 235, 255, 0.9)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(cx, cy, midR, sA, eA);
      ctx.stroke();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates crisp radial crimson & white-hot graduation ticks nested right
 * inside the core's bright energon light ring (matching the reference core center).
 */
export function createInnerLightTicksTexture(): THREE.CanvasTexture {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const rOuter = size * 0.48;
  const rInner = size * 0.39;

  // Fine radial ticks around the light core
  const count = 96;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    const isMajor = i % 8 === 0;
    const r0 = isMajor ? rInner - 8 : rInner + 6;
    const r1 = rOuter;

    ctx.strokeStyle = isMajor ? 'rgba(255, 224, 230, 0.92)' : 'rgba(255, 68, 84, 0.65)';
    ctx.lineWidth = isMajor ? 3.2 : 1.7;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Crisp glowing white-crimson inner ring outline
  ctx.strokeStyle = 'rgba(255, 210, 216, 0.8)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, TAU);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates high-DPI transparent holographic textures for the open Prime Core aperture:
 * - frameTexture: segmented luminous silver-white octagonal holo-reticle & cardinal emitters
 * - textTexture: floating transparent ORION hologram typography & live sub-telemetry
 */
export function createCoreReadoutTexture(): CoreReadoutHandle {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;

  // 1. Static transparent segmented holographic reticle ring (no opaque disc background!)
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = size;
  frameCanvas.height = size;
  const fCtx = frameCanvas.getContext('2d')!;
  fCtx.clearRect(0, 0, size, size);

  const frameR = size * 0.44;
  const drawSegmentedOctagon = (radius: number, stroke: string, width: number, blur: number) => {
    fCtx.save();
    fCtx.strokeStyle = stroke;
    fCtx.lineWidth = width;
    fCtx.lineCap = 'butt';
    if (blur > 0) {
      fCtx.shadowColor = 'rgba(185, 220, 255, 0.72)';
      fCtx.shadowBlur = blur;
    }
    for (let q = 0; q < 4; q++) {
      const base = q * (Math.PI / 2) + 0.14;
      const span = Math.PI / 2 - 0.28;
      fCtx.beginPath();
      fCtx.arc(cx, cy, radius, base, base + span);
      fCtx.stroke();
    }
    fCtx.restore();
  };

  drawSegmentedOctagon(frameR, 'rgba(205, 224, 252, 0.78)', 5.5, 6);
  drawSegmentedOctagon(frameR - 18, 'rgba(160, 195, 240, 0.26)', 1.8, 0);

  // Subtle dashed holographic calibration orbit
  fCtx.save();
  fCtx.strokeStyle = 'rgba(165, 200, 245, 0.18)';
  fCtx.lineWidth = 1.6;
  fCtx.setLineDash([8, 16]);
  fCtx.beginPath();
  fCtx.arc(cx, cy, frameR - 54, 0, TAU);
  fCtx.stroke();
  fCtx.restore();

  // Cardinal crimson holographic projector emitters + faint inward focus ticks
  fCtx.save();
  fCtx.strokeStyle = 'rgba(255, 42, 62, 0.85)';
  fCtx.lineWidth = 4;
  fCtx.shadowColor = '#ff2035';
  fCtx.shadowBlur = 10;
  for (let q = 0; q < 4; q++) {
    const a = q * (Math.PI / 2);
    fCtx.beginPath();
    fCtx.arc(cx, cy, frameR, a - 0.06, a + 0.06);
    fCtx.stroke();

    // Small inward emitter guide needle
    fCtx.lineWidth = 2;
    fCtx.beginPath();
    fCtx.moveTo(cx + Math.cos(a) * (frameR - 6), cy + Math.sin(a) * (frameR - 6));
    fCtx.lineTo(cx + Math.cos(a) * (frameR - 42), cy + Math.sin(a) * (frameR - 42));
    fCtx.stroke();
    fCtx.lineWidth = 4;
  }
  fCtx.restore();

  const frameTexture = new THREE.CanvasTexture(frameCanvas);
  frameTexture.colorSpace = THREE.SRGBColorSpace;
  frameTexture.anisotropy = 8;

  // 2. Clean transparent floating ORION hologram text layer (ORION only, dead-center)
  const textCanvas = document.createElement('canvas');
  textCanvas.width = size;
  textCanvas.height = size;
  const ctx = textCanvas.getContext('2d')!;

  const textTexture = new THREE.CanvasTexture(textCanvas);
  textTexture.colorSpace = THREE.SRGBColorSpace;
  textTexture.anisotropy = 8;

  let disposed = false;

  const drawOrion = () => {
    if (disposed) return;
    ctx.clearRect(0, 0, size, size);

    // Crisp luminous holographic ORION typography centered in the open core
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 124px "Orbitron", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(232, 242, 255, 0.94)';
    ctx.shadowColor = 'rgba(175, 215, 255, 0.45)';
    ctx.shadowBlur = 12;
    ctx.fillText('ORION', cx, cy);
    ctx.restore();

    textTexture.needsUpdate = true;
  };

  drawOrion();
  if (typeof document !== 'undefined' && document.fonts) {
    document.fonts.ready.then(drawOrion);
  }

  return {
    frameTexture,
    textTexture,
    dispose: () => {
      disposed = true;
      frameTexture.dispose();
      textTexture.dispose();
    },
  };
}

/**
 * Generates an additive radial + anamorphic crimson lens flare sprite texture.
 */
export function createLensFlareTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const rad = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.48);
  rad.addColorStop(0, 'rgba(255, 248, 250, 1)');
  rad.addColorStop(0.14, 'rgba(255, 80, 98, 0.88)');
  rad.addColorStop(0.4, 'rgba(255, 18, 36, 0.36)');
  rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  const streak = ctx.createLinearGradient(0, cy, size, cy);
  streak.addColorStop(0, 'rgba(255, 24, 42, 0)');
  streak.addColorStop(0.32, 'rgba(255, 76, 94, 0.42)');
  streak.addColorStop(0.5, 'rgba(255, 245, 248, 0.94)');
  streak.addColorStop(0.68, 'rgba(255, 76, 94, 0.42)');
  streak.addColorStop(1, 'rgba(255, 24, 42, 0)');
  ctx.fillStyle = streak;
  ctx.fillRect(0, cy - 3.5, size, 7);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
