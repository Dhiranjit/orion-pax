import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { CoreState, CoreTelemetry } from '../types/hud';
import { CYBERTRON_GLYPH_COUNT } from './cybertronGlyphs';
import {
  createBrushedAlloyMaps,
  createCoreReadoutTexture,
  createCybertronGlyphAtlasTexture,
  createCybertronStudioEnv,
  createDottedTelemetryRingTexture,
  createEngravedGlyphMaps,
  createHoloGlyphRingTexture,
  createInnerLightTicksTexture,
  createLensFlareTexture,
  createProtractorRingMaps,
  createScaleSurfaceMaps,
  type BrushedAlloyMaps,
  type CoreReadoutHandle,
  type EngravedGlyphMaps,
  type ProtractorMaps,
  type ScaleSurfaceMaps,
} from './metalTextures';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// Semantic gimbal orientations:
// - Startup: Left 3/4 (~-48°) reveal -> overdrive ignition -> mechanical lock to Front View
// - Default / Listening / Speaking: Front view with subtle ±14° anticlockwise orbit
// - Side-Profile Cutaway: ±72° (alternating L/R) for periodic idle calibration & /transform
// - Thinking / Tasks: Left 3/4 (~-40°) high-drive pulse angle (leaves right side clear for HUD cards)
const REST_YAW = 0;
const REST_PITCH = 0;
const STARTUP_YAW = -0.84; // ~-48.1° left 3/4 coaxial reveal on boot
const STARTUP_PITCH = 0.14; // ~+8.0° pitch matching thinking depth
const STARTUP_IGNITE_AT = 0.42; // brief reveal before overdrive ignition surge
const STARTUP_PULSE_2_AT = 1.22; // second overdrive heartbeat mid-hold
const STARTUP_LOCK_START = 2.02; // hold overdrive surge (~1.6s), then sweep to Front View
const STARTUP_DURATION = 3.25;
const IDLE_ORBIT_YAW = 0.24; // ~13.8° horizontal tilt (matches ~15° max with parallax)
const IDLE_ORBIT_PITCH = 0.19; // ~10.9° vertical tilt (subtle default orbit)
const SIDE_SCAN_YAW = 1.26; // ~72.2° coaxial side-profile cutaway
const SIDE_SCAN_DURATION = 7.6; // 2.0s ease-in, 3.4s hold, 2.2s ease-out
const SIDE_SCAN_INTERVAL_MIN = 44; // seconds between periodic idle side-profile scans
const SIDE_SCAN_INTERVAL_SPAN = 12;
const THINK_YAW = -0.7; // ~-40.1° left 3/4 high-drive angle
const THINK_PITCH = 0.14; // ~+8.0° pitch for dramatic 3D depth
const FRONT_DWELL_SEC = 1.2; // brief front-view settle on start / reset before orbiting

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

class Spring {
  value: number;
  target: number;
  velocity = 0;
  stiffness: number;
  damping: number;

  constructor(initial: number, stiffness = 135, damping = 15) {
    this.value = initial;
    this.target = initial;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  update(dt: number): void {
    const force = (this.target - this.value) * this.stiffness;
    this.velocity += force * dt;
    this.velocity *= Math.exp(-this.damping * dt);
    this.value += this.velocity * dt;
  }
}

interface ScaleWave {
  originAngle: number;
  age: number;
  duration: number;
  speed: number;
  amplitude: number;
  cascade: boolean;
}

interface ScaleMeta {
  angle: number;
  radius: number;
  tier: number; // 0 = front shoulder, 1 = curved outer crest, 2 = rear barrel wrap
  zBase: number;
  baseTiltX: number;
  shinglePitch: number;
  seed: number;
}

interface SparkItem {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
}

interface HoloGlyphSlot {
  glyph: number;
  scrambleLeft: number;
  scrambleTimer: number;
  nextChange: number;
  flash: number;
}

export interface ProjectedAnchors {
  brX: number;
  brY: number;
}

export interface CybertronSceneCallbacks {
  onServoTick?: () => void;
  onPulse?: () => void;
  onTransform?: () => void;
  onTransformComplete?: () => void;
  onTelemetry?: (telemetry: CoreTelemetry) => void;
}

// ---------- Sleek Sculpted 3D Cybertronian Geometry Builders ----------

function createAnnularRingGeo(
  innerR: number,
  outerR: number,
  depth: number,
  bevelSize: number,
  segments = 96,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, TAU, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, TAU, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
    curveSegments: segments,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

function createArcSegmentGeo(
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
  depth: number,
  bevelSize: number,
  segments = 40,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, startAngle, endAngle, false);
  shape.absarc(0, 0, innerR, endAngle, startAngle, true);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
    curveSegments: segments,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Builds a fine, razor-tapered Predacon dragon-skin Cybertronian scale designed to
 * shingle tightly into a single sleek, living mechanical armor collar.
 * Local +X: sharp swept dragon-scale spearpoint tip overlapping the next scale
 * Local -X: tapered recessed root tucked cleanly beneath the preceding scale
 * Local +Y: angular outer dorsal ridge
 */
function createCybertronScaleGeo(
  length = 0.36,
  height = 0.185,
  thickness = 0.022,
): THREE.ExtrudeGeometry {
  const hl = length * 0.5;
  const hh = height * 0.5;

  const shape = new THREE.Shape();
  // Sleek swept Predacon dragon-scale chevron blade silhouette
  shape.moveTo(-hl, -hh * 0.52);
  shape.lineTo(-hl * 0.28, -hh);
  shape.lineTo(hl * 0.42, -hh * 0.72);
  shape.lineTo(hl, -hh * 0.08);
  shape.lineTo(hl * 0.58, hh * 0.62);
  shape.lineTo(-hl * 0.08, hh);
  shape.lineTo(-hl * 0.72, hh * 0.64);
  shape.lineTo(-hl, hh * 0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.007,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -thickness * 0.5);

  // Normalize UVs into [0, 1] across scale bounds so etched micro-inscriptions align dead-center
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const spanX = Math.max(0.001, bb.max.x - bb.min.x);
  const spanY = Math.max(0.001, bb.max.y - bb.min.y);
  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  for (let i = 0; i < posAttr.count; i++) {
    const u = (posAttr.getX(i) - bb.min.x) / spanX;
    const v = (posAttr.getY(i) - bb.min.y) / spanY;
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;

  return geo;
}

/**
 * Builds a slender angled dark-alloy refractive micro-bridge framing the radiant
 * crimson light core so the light has architectural Cybertronian substance without occlusion.
 */
function createRefractiveBridgeGeo(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.036, -0.34);
  shape.lineTo(0.036, -0.34);
  shape.lineTo(0.022, 0.34);
  shape.lineTo(-0.022, 0.34);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.0275);
  return geo;
}

// ---------- Main Three.js Cybertronian AI Interface Engine ----------

export class CybertronSceneEngine {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envMap: THREE.Texture;

  private brushedMaps: BrushedAlloyMaps;
  private scaleMaps: ScaleSurfaceMaps;
  private glyphMaps: EngravedGlyphMaps;
  private holoGlyphTex: THREE.CanvasTexture;
  private glyphAtlasTex: THREE.CanvasTexture;
  private protractorMaps: ProtractorMaps;
  private rearDottedTex: THREE.CanvasTexture;
  private frontDottedTex: THREE.CanvasTexture;
  private innerTicksTex: THREE.CanvasTexture;
  private readoutHandle: CoreReadoutHandle;
  private flareTexture: THREE.CanvasTexture;

  private width = 1200;
  private height = 800;
  private reducedMotion = false;
  private time = 0;
  private state: CoreState = 'idle';
  private audioLevel = 0;
  private smoothAudio = 0;
  private nextAutoPulse = 3.2;
  private telemetryTimer = 0;

  // Startup sequence (Left 3/4 reveal -> overdrive ignition -> lock to Front View)
  private startupActive = false;
  private startupTimer = 0;
  private startupIgnited = false;
  private startupPulsed2 = false;
  private startupLocking = false;

  // Transform choreography
  private transformActive = false;
  private transformTimer = 0;
  private transformPhase = 0;

  // Periodic idle side-profile diagnostic cutaway (±72°, alternating R/L)
  private sideScanActive = false;
  private sideScanTimer = 0;
  private sideScanBlend = 0;
  private sideScanDir = 1;
  private sideScanPulsed = false;
  private nextSideScan = SIDE_SCAN_INTERVAL_MIN;
  private thinkBeat = 0;

  // Pointer, orbital sweep & drag state
  private pointerNormX = 0;
  private pointerNormY = 0;
  private isDragging = false;
  private dragYawOffset = 0;
  private dragPitchOffset = 0;
  private orbitPhase = 0;
  private orbitAmp = 0;
  private frontDwellTimer = FRONT_DWELL_SEC;
  private userSpread = 1.0;

  // Spring physics (weighty, deliberate Cybertronian mechanical inertia)
  private yawSpring = new Spring(REST_YAW, 92, 13);
  private pitchSpring = new Spring(REST_PITCH, 92, 13);
  private rollSpring = new Spring(0, 46, 9.5);
  private spreadSpring = new Spring(1.0, 72, 11.5);
  private scaleOpenSpring = new Spring(0, 72, 10.5);
  private scaleFlareSpring = new Spring(0, 68, 10.0);
  private apertureSpring = new Spring(0.24, 82, 11.5);
  private energySpring = new Spring(1.0, 48, 8.8);
  private recoilSpring = new Spring(0, 85, 11.5);
  private ringDrift = new Float64Array(10);
  private ringSteps: Spring[] = Array.from({ length: 10 }, () => new Spring(0, 42, 9.5));

  // Scene hierarchy & dynamic handles
  private pitchGroup = new THREE.Group();
  private yawGroup = new THREE.Group();
  private layerGroups: THREE.Group[] = [];
  private layerBaseZ = [-5.0, -3.7, -2.35, 0.64, 0.0, 1.35, 2.55, 3.75, 4.95];

  private glyphRingGroup!: THREE.Group;
  private glyphRingMat!: THREE.MeshStandardMaterial;
  private scaleMat!: THREE.MeshStandardMaterial;
  private underScaleShaderMat!: THREE.ShaderMaterial;
  private energonBarrelMat!: THREE.MeshBasicMaterial;
  private energonShaderMat!: THREE.ShaderMaterial;
  private innerTicksMesh!: THREE.Mesh;
  private holoFieldShaderMat!: THREE.ShaderMaterial;
  private holoTextShaderMat!: THREE.ShaderMaterial;
  private holoTextGroup!: THREE.Group;
  private holoReticleMesh!: THREE.Mesh;
  private holoGlyphShaderMat!: THREE.ShaderMaterial;
  private holoLiveGlyphShaderMat!: THREE.ShaderMaterial;
  private holoGlyphSlots: HoloGlyphSlot[] = [];
  private holoGlyphIdxAttr!: THREE.InstancedBufferAttribute;
  private holoGlyphFlashAttr!: THREE.InstancedBufferAttribute;
  private nextGlyphWave = 1.6;
  private laserOuterMat!: THREE.ShaderMaterial;
  private laserCoreMat!: THREE.MeshBasicMaterial;
  private corePointLight!: THREE.PointLight;
  private vernierGroup!: THREE.Group;
  private rearFlareSprite!: THREE.Sprite;
  private frontFlareSprite!: THREE.Sprite;
  private shockwaveRing!: THREE.Mesh;
  private shockwaveLife = 1;
  private shockwaveActive = false;

  // Overlapping Cybertronian Scales InstancedMesh (102 imbricated scales in 2 staggered crowns)
  private scalesMesh!: THREE.InstancedMesh;
  private scaleMetas: ScaleMeta[] = [];
  private scaleWaves: ScaleWave[] = [];

  // Subtle inner micro-aperture petals around the ORION chamber
  private innerPetalsMesh!: THREE.InstancedMesh;
  private readonly innerPetalCount = 24;

  // Pooled 3D sparks + subtle void motes
  private sparksMesh!: THREE.InstancedMesh;
  private sparkPool: SparkItem[] = [];
  private dustPoints!: THREE.Points;

  // Scratch objects (zero per-frame allocations)
  private readonly scratchObj = new THREE.Object3D();
  private readonly scratchVecBR = new THREE.Vector3();
  private readonly anchorLocalBR = new THREE.Vector3(3.15, -2.45, 0.2);
  private readonly anchorSideBR = new THREE.Vector3(3.45, -2.55, 0);

  private callbacks: CybertronSceneCallbacks;

  constructor(canvas: HTMLCanvasElement, callbacks: CybertronSceneCallbacks = {}) {
    this.callbacks = callbacks;
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    this.scratchObj.rotation.order = 'ZYX';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setClearColor(0x030305, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030305);

    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 100);
    this.camera.position.set(0, 0, 21.0);
    this.camera.lookAt(0, 0, 0);

    // High-contrast obsidian studio IBL for crisp metallic bevel glints
    this.envMap = createCybertronStudioEnv(this.renderer);
    this.scene.environment = this.envMap;

    // Procedural PBR & holographic Cybertronian textures
    this.brushedMaps = createBrushedAlloyMaps();
    this.scaleMaps = createScaleSurfaceMaps();
    this.glyphMaps = createEngravedGlyphMaps(0.798);
    this.holoGlyphTex = createHoloGlyphRingTexture(0.79);
    this.glyphAtlasTex = createCybertronGlyphAtlasTexture();
    this.protractorMaps = createProtractorRingMaps(0.772);
    this.rearDottedTex = createDottedTelemetryRingTexture('rear');
    this.frontDottedTex = createDottedTelemetryRingTexture('front');
    this.innerTicksTex = createInnerLightTicksTexture();
    this.readoutHandle = createCoreReadoutTexture();
    this.flareTexture = createLensFlareTexture();

    // Selective tight bloom: rich crimson & silver glow without washing out dark void or scales
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1200, 800), 0.36, 0.3, 0.86);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.setupLighting();
    this.buildAssembly();
    this.buildSparksAndDust();

    // Begin with Left 3/4 wake-up -> overdrive ignition -> lock to Front View
    if (!this.reducedMotion) {
      this.startupActive = true;
      this.yawSpring.value = STARTUP_YAW;
      this.yawSpring.target = STARTUP_YAW;
      this.pitchSpring.value = STARTUP_PITCH;
      this.pitchSpring.target = STARTUP_PITCH;
      this.spreadSpring.value = 1.28;
      this.spreadSpring.target = 1.28;
      this.energySpring.value = 0.72;
      this.energySpring.target = 1.05;
      this.apertureSpring.value = 0.14;
      this.apertureSpring.target = 0.34;
      this.pitchGroup.rotation.x = STARTUP_PITCH;
      this.yawGroup.rotation.y = STARTUP_YAW;
    }
  }

  private setupLighting(): void {
    // Crisp cool-silver key light catching beveled dark-alloy scale edges
    const keyLight = new THREE.DirectionalLight(0xeef5ff, 2.2);
    keyLight.position.set(-7, 9, 10);
    this.scene.add(keyLight);

    // Steel-blue rim separation on rear & side chamfers
    const rimLight = new THREE.DirectionalLight(0x88b8f5, 1.65);
    rimLight.position.set(10, 4, -6);
    this.scene.add(rimLight);

    // Soft cool fill so dark obsidian metal never crushes completely to flat black
    const fillLight = new THREE.DirectionalLight(0x3a4d6d, 0.7);
    fillLight.position.set(-6, -8, 5);
    this.scene.add(fillLight);

    // Dynamic internal crimson energon light bathing the surrounding Cybertronian scales
    this.corePointLight = new THREE.PointLight(0xff1e32, 4.2, 13, 1.55);
    this.corePointLight.position.set(0, 0, 0.55);
    this.yawGroup.add(this.corePointLight);
  }

  private buildAssembly(): void {
    this.pitchGroup.add(this.yawGroup);
    this.scene.add(this.pitchGroup);

    // Refined Cybertronian Obsidian-Alloy & Hard-Light Materials
    const darkObsidianAlloy = new THREE.MeshStandardMaterial({
      color: 0x1b202b,
      metalness: 0.94,
      roughness: 0.28,
      roughnessMap: this.brushedMaps.roughnessMap,
      bumpMap: this.brushedMaps.bumpMap,
      bumpScale: 0.018,
      envMapIntensity: 1.65,
    });

    const smokedChrome = new THREE.MeshStandardMaterial({
      color: 0x627086,
      metalness: 0.96,
      roughness: 0.2,
      roughnessMap: this.brushedMaps.roughnessMap,
      bumpMap: this.brushedMaps.bumpMap,
      bumpScale: 0.012,
      envMapIntensity: 1.9,
    });

    const brightSilverLightMat = new THREE.MeshStandardMaterial({
      color: 0xe6eefc,
      emissive: new THREE.Color(0xc8dcf8),
      emissiveIntensity: 1.05,
      metalness: 0.55,
      roughness: 0.16,
    });

    const crimsonLightMat = new THREE.MeshStandardMaterial({
      color: 0x35040a,
      emissive: new THREE.Color(0xff1a2e),
      emissiveIntensity: 1.55,
      metalness: 0.25,
      roughness: 0.2,
    });

    // Dedicated Predacon dragon-skin scale material: dark forged obsidian-graphite titanium
    // with crisp metallic bevel highlights and razor-thin crimson energon keel veins
    this.scaleMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e29,
      metalness: 0.94,
      roughness: 0.24,
      roughnessMap: this.scaleMaps.roughnessMap,
      bumpMap: this.scaleMaps.bumpMap,
      bumpScale: 0.025,
      emissive: new THREE.Color(0xff1a30),
      emissiveMap: this.scaleMaps.emissiveMap,
      emissiveIntensity: 0.52,
      envMapIntensity: 1.75,
    });

    // Create 9 coaxial layer root groups
    for (let i = 0; i < this.layerBaseZ.length; i++) {
      const g = new THREE.Group();
      g.position.z = this.layerBaseZ[i];
      this.yawGroup.add(g);
      this.layerGroups.push(g);
    }

    // ---- Volumetric Coaxial Crimson Axial Beam (pierces all 9 rings) ----
    this.buildLaserBeam();

    // ---- L1 (z = -5.0): Rear Sleek Focal Ring & Crimson Axial Flare ----
    {
      const g = this.layerGroups[0];
      const thinRim = new THREE.Mesh(
        createAnnularRingGeo(1.02, 1.09, 0.055, 0.01, 72),
        smokedChrome,
      );
      g.add(thinRim);

      const innerLight = new THREE.Mesh(
        new THREE.TorusGeometry(1.02, 0.014, 10, 72),
        crimsonLightMat,
      );
      g.add(innerLight);

      const flareMat = new THREE.SpriteMaterial({
        map: this.flareTexture,
        color: 0xff2b40,
        transparent: true,
        opacity: 0.56,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.rearFlareSprite = new THREE.Sprite(flareMat);
      this.rearFlareSprite.scale.set(2.1, 1.15, 1);
      g.add(this.rearFlareSprite);
    }

    // ---- L2 (z = -3.7): Rear Ethereal Dotted Telemetry Ring (Upper-Right Halo) ----
    {
      const g = this.layerGroups[1];
      const holoDisc = new THREE.Mesh(
        new THREE.RingGeometry(2.65, 3.62, 96),
        new THREE.MeshBasicMaterial({
          map: this.rearDottedTex,
          transparent: true,
          opacity: 0.68,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      g.add(holoDisc);

      // Subtle razor-thin chrome filament ring for physical anchor
      const wire = new THREE.Mesh(
        new THREE.TorusGeometry(3.42, 0.011, 8, 96),
        smokedChrome,
      );
      g.add(wire);
    }

    // ---- L3 (z = -2.35): Rear Smoked-Glass Calibrated Protractor Ring (130..250..180) ----
    {
      const g = this.layerGroups[2];

      // Translucent smoked obsidian calibrated dial face (faithful to reference image!)
      const dialGeo = new THREE.RingGeometry(2.64, 3.42, 96);
      const dialMat = new THREE.MeshStandardMaterial({
        map: this.protractorMaps.map,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: this.protractorMaps.emissiveMap,
        emissiveIntensity: 0.78,
        metalness: 0.65,
        roughness: 0.25,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const dialMesh = new THREE.Mesh(dialGeo, dialMat);
      g.add(dialMesh);

      // Ultra-slim dark titanium physical outer & inner framing trims (substance without bulk)
      const outerTrim = new THREE.Mesh(
        createAnnularRingGeo(3.41, 3.465, 0.06, 0.012, 96),
        darkObsidianAlloy,
      );
      g.add(outerTrim);

      const innerTrim = new THREE.Mesh(
        new THREE.TorusGeometry(2.65, 0.013, 10, 96),
        smokedChrome,
      );
      g.add(innerTrim);

      // Sleek minimal metallic vernier indicator gliding smoothly along the protractor track
      this.vernierGroup = new THREE.Group();
      const pointer = new THREE.Mesh(
        createArcSegmentGeo(3.42, 3.52, -0.09, 0.09, 0.08, 0.01, 12),
        smokedChrome,
      );
      this.vernierGroup.add(pointer);

      const indicatorLed = new THREE.Mesh(
        new THREE.BoxGeometry(0.035, 0.14, 0.04),
        crimsonLightMat,
      );
      indicatorLed.position.set(3.52, 0, 0.02);
      this.vernierGroup.add(indicatorLed);
      g.add(this.vernierGroup);
    }

    // ---- L4 (z = +0.64): Front Floating Holographic Cybertronian Inscriptions Halo ----
    // Projects crisply in mid-air IN FRONT of the dark machined Prime Core alloy ring!
    {
      const g = this.layerGroups[3];
      this.holoGlyphShaderMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: this.holoGlyphTex },
          uTime: { value: 0 },
          uEnergy: { value: 1.0 },
          uAudio: { value: 0.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec2 vPos;
          void main() {
            vUv = uv;
            vPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          uniform float uTime;
          uniform float uEnergy;
          uniform float uAudio;
          varying vec2 vUv;
          varying vec2 vPos;
          void main() {
            vec4 tex = texture2D(uMap, vUv);
            if (tex.a < 0.01) discard;

            float angle = atan(vPos.y, vPos.x);
            float r = length(vPos);

            // Fine holographic radial scanlines + sweeping luminance wave around the ring
            float scan = 0.82 + 0.18 * sin(r * 130.0 - uTime * 7.0);
            float sweep = 0.78 + 0.34 * (0.5 + 0.5 * sin(angle * 2.0 - uTime * 1.9));
            float flicker = 0.94 + 0.06 * sin(uTime * 23.0);

            vec3 col = tex.rgb * scan * sweep * flicker * (0.95 + uAudio * 0.45) * min(1.5, uEnergy);
            float alpha = clamp(tex.a * scan * (0.86 + uAudio * 0.2), 0.0, 1.0);
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const holoRing = new THREE.Mesh(new THREE.RingGeometry(2.54, 3.22, 96), this.holoGlyphShaderMat);
      g.add(holoRing);

      // 56 GPU-instanced live-mutating Cybertronian holographic glyphs (20% smaller, Transformers cipher style!)
      const totalSlots = 64;
      const liveIndices: number[] = [];
      for (let i = 0; i < totalSlots; i++) {
        if (i % 8 !== 0) liveIndices.push(i);
      }
      const glyphCount = liveIndices.length;

      const glyphQuadGeo = new THREE.PlaneGeometry(0.35, 0.41);
      const glyphIdxArray = new Float32Array(glyphCount);
      const glyphFlashArray = new Float32Array(glyphCount);
      const glyphAngleArray = new Float32Array(glyphCount);

      this.holoGlyphSlots = [];
      for (let i = 0; i < glyphCount; i++) {
        const slot = liveIndices[i];
        const angle = (slot / totalSlots) * TAU;
        const initialGlyph = (slot * 5 + 3) % CYBERTRON_GLYPH_COUNT;
        this.holoGlyphSlots.push({
          glyph: initialGlyph,
          scrambleLeft: 0,
          scrambleTimer: 0,
          nextChange: 0.4 + Math.random() * 4.2,
          flash: 0,
        });
        glyphIdxArray[i] = initialGlyph;
        glyphFlashArray[i] = 0;
        glyphAngleArray[i] = angle;
      }

      this.holoGlyphIdxAttr = new THREE.InstancedBufferAttribute(glyphIdxArray, 1);
      this.holoGlyphFlashAttr = new THREE.InstancedBufferAttribute(glyphFlashArray, 1);
      glyphQuadGeo.setAttribute('aGlyphIndex', this.holoGlyphIdxAttr);
      glyphQuadGeo.setAttribute('aFlash', this.holoGlyphFlashAttr);
      glyphQuadGeo.setAttribute('aAngle', new THREE.InstancedBufferAttribute(glyphAngleArray, 1));

      this.holoLiveGlyphShaderMat = new THREE.ShaderMaterial({
        uniforms: {
          uAtlas: { value: this.glyphAtlasTex },
          uTime: { value: 0 },
          uEnergy: { value: 1.0 },
          uAudio: { value: 0.0 },
        },
        vertexShader: `
          attribute float aGlyphIndex;
          attribute float aFlash;
          attribute float aAngle;
          varying vec2 vUv;
          varying float vGlyphIndex;
          varying float vFlash;
          varying float vAngle;
          void main() {
            vUv = uv;
            vGlyphIndex = aGlyphIndex;
            vFlash = aFlash;
            vAngle = aAngle;
            vec3 pos = position;
            // Subtle forward holographic pop when a glyph flips/mutates
            pos.z += aFlash * 0.05;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D uAtlas;
          uniform float uTime;
          uniform float uEnergy;
          uniform float uAudio;
          varying vec2 vUv;
          varying float vGlyphIndex;
          varying float vFlash;
          varying float vAngle;
          void main() {
            float idx = floor(vGlyphIndex + 0.5);
            float colIdx = mod(idx, 5.0);
            float rowIdx = floor(idx / 5.0);

            // Micro holographic glitch shear right as the letter snaps/decodes
            float glitch = vFlash * 0.065 * sin(vUv.y * 28.0 + uTime * 58.0);
            vec2 cellUv = mix(vec2(0.03), vec2(0.97), clamp(vec2(vUv.x + glitch, vUv.y), 0.0, 1.0));
            vec2 atlasUv = vec2((colIdx + cellUv.x) / 5.0, (4.0 - rowIdx + cellUv.y) / 5.0);

            vec4 tex = texture2D(uAtlas, atlasUv);
            if (tex.a < 0.01) discard;

            float scan = 0.8 + 0.2 * sin(vUv.y * 42.0 - uTime * 11.0);
            float sweep = 0.78 + 0.32 * (0.5 + 0.5 * sin(vAngle * 2.0 - uTime * 1.9));
            float flicker = 0.94 + 0.06 * sin(uTime * 25.0 + vAngle * 5.0);

            vec3 col = tex.rgb * scan * sweep * flicker * (0.95 + uAudio * 0.42) * min(1.45, uEnergy);
            // Crisp hot-rose-white decode flash while mutating
            col += vec3(1.15, 0.52, 0.58) * vFlash * tex.a * 0.85;

            float alpha = clamp(tex.a * scan * (0.86 + vFlash * 0.28), 0.0, 1.0);
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const liveGlyphsMesh = new THREE.InstancedMesh(
        glyphQuadGeo,
        this.holoLiveGlyphShaderMat,
        glyphCount,
      );
      const glyphRadius = 2.86;
      for (let i = 0; i < glyphCount; i++) {
        const angle = glyphAngleArray[i];
        this.scratchObj.position.set(Math.cos(angle) * glyphRadius, Math.sin(angle) * glyphRadius, 0.01);
        this.scratchObj.rotation.set(0, 0, angle - Math.PI * 0.5);
        this.scratchObj.scale.set(1, 1, 1);
        this.scratchObj.updateMatrix();
        liveGlyphsMesh.setMatrixAt(i, this.scratchObj.matrix);
      }
      liveGlyphsMesh.instanceMatrix.needsUpdate = true;
      g.add(liveGlyphsMesh);
    }

    // ---- L5 (z = 0.0): THE CYBERTRONIAN PRIME CORE ----
    this.buildPrimeCore(
      this.layerGroups[4],
      darkObsidianAlloy,
      smokedChrome,
      crimsonLightMat,
    );

    // ---- L6 (z = +1.35): Front Sculpted Luminous White-Silver Crescent Blades ----
    {
      const g = this.layerGroups[5];

      // Subtle gossamer dotted inner guide ring
      const guide = new THREE.Mesh(
        new THREE.RingGeometry(2.55, 3.24, 96),
        new THREE.MeshBasicMaterial({
          map: this.frontDottedTex,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      guide.position.z = -0.05;
      g.add(guide);

      // Iconic glowing white-silver split crescent arcs backed by razor-thin dark alloy
      const arcDefs = [
        { start: 0.28, end: 1.58 },
        { start: 2.38, end: 3.74 },
        { start: 4.38, end: 5.58 },
      ];

      for (const def of arcDefs) {
        // Dark beveled Cybertronian alloy spine backing the light blade (substance!)
        const backing = new THREE.Mesh(
          createArcSegmentGeo(2.96, 3.1, def.start, def.end, 0.075, 0.012, 36),
          darkObsidianAlloy,
        );
        backing.position.z = -0.025;
        g.add(backing);

        // Radiant bright white-silver glowing arc crest
        const blade = new THREE.Mesh(
          createArcSegmentGeo(2.98, 3.06, def.start + 0.03, def.end - 0.03, 0.036, 0.008, 36),
          brightSilverLightMat,
        );
        blade.position.z = 0.03;
        g.add(blade);
      }

      // Slim dark-chrome full orbit hairline connecting the crescent arcs
      const rail = new THREE.Mesh(new THREE.TorusGeometry(2.94, 0.011, 8, 96), smokedChrome);
      g.add(rail);
    }

    // ---- L7 (z = +2.55): Front Translucent Dotted Orbit & Thin Silver Ring ----
    {
      const g = this.layerGroups[6];
      const dottedDisc = new THREE.Mesh(
        new THREE.RingGeometry(2.1, 2.74, 96),
        new THREE.MeshBasicMaterial({
          map: this.frontDottedTex,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      g.add(dottedDisc);

      const slimWire = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.013, 8, 96), smokedChrome);
      g.add(slimWire);

      // Two crisp glowing silver-white thin arc accents
      for (const baseA of [0.8, 3.95]) {
        const accent = new THREE.Mesh(
          createArcSegmentGeo(2.58, 2.63, baseA, baseA + 0.58, 0.024, 0.005, 24),
          brightSilverLightMat,
        );
        accent.position.z = 0.02;
        g.add(accent);
      }

      // 4 subtle crimson pinpoint optical telemetry dots
      const dotGeo = new THREE.SphereGeometry(0.026, 8, 8);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.45;
        const dot = new THREE.Mesh(dotGeo, crimsonLightMat);
        dot.position.set(Math.cos(a) * 2.61, Math.sin(a) * 2.61, 0.02);
        g.add(dot);
      }
    }

    // ---- L8 (z = +3.75): Front Sleek Gyroscopic Calibration Halo ----
    {
      const g = this.layerGroups[7];
      const halo = new THREE.Mesh(new THREE.TorusGeometry(2.08, 0.013, 10, 84), smokedChrome);
      g.add(halo);

      // Subtle dashed inner holographic circle
      const innerHolo = new THREE.Mesh(
        new THREE.RingGeometry(1.78, 2.12, 84),
        new THREE.MeshBasicMaterial({
          map: this.rearDottedTex,
          transparent: true,
          opacity: 0.36,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      g.add(innerHolo);

      // Twin razor-sleek dark-alloy stabilizer slivers with faint crimson hairline
      for (const baseA of [0, Math.PI]) {
        const sliver = new THREE.Mesh(
          createArcSegmentGeo(2.05, 2.16, baseA - 0.28, baseA + 0.28, 0.05, 0.01, 18),
          darkObsidianAlloy,
        );
        g.add(sliver);

        const edge = new THREE.Mesh(
          createArcSegmentGeo(2.14, 2.17, baseA - 0.18, baseA + 0.18, 0.02, 0.004, 14),
          crimsonLightMat,
        );
        edge.position.z = 0.025;
        g.add(edge);
      }
    }

    // ---- L9 (z = +4.95): Foreground Glowing Crimson Laser Halo Ring ----
    {
      const g = this.layerGroups[8];
      // Iconic slim glowing crimson ring (matching bottom-left of reference image!)
      const crimsonHalo = new THREE.Mesh(
        new THREE.TorusGeometry(1.06, 0.024, 14, 72),
        crimsonLightMat,
      );
      g.add(crimsonHalo);

      // Razor-thin dark obsidian micro-bezel giving the crimson halo physical substance
      const microBezel = new THREE.Mesh(
        createAnnularRingGeo(1.09, 1.15, 0.036, 0.007, 72),
        darkObsidianAlloy,
      );
      g.add(microBezel);

      const frontFlareMat = new THREE.SpriteMaterial({
        map: this.flareTexture,
        color: 0xff2438,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.frontFlareSprite = new THREE.Sprite(frontFlareMat);
      this.frontFlareSprite.scale.set(1.1, 0.68, 1);
      g.add(this.frontFlareSprite);
    }

    // Expanding 3D Energon Shockwave ring
    const swGeo = new THREE.TorusGeometry(2.55, 0.032, 10, 84);
    const swMat = new THREE.MeshBasicMaterial({
      color: 0xff3b4d,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shockwaveRing = new THREE.Mesh(swGeo, swMat);
    this.yawGroup.add(this.shockwaveRing);
  }

  private buildLaserBeam(): void {
    const beamLength = 13.6;

    // Razor-sharp crimson-white laser filament
    const coreGeo = new THREE.CylinderGeometry(0.0085, 0.0085, beamLength, 12, 1, true);
    coreGeo.rotateX(Math.PI * 0.5);
    this.laserCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 0.85, 0.9),
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, this.laserCoreMat);
    coreMesh.position.z = -0.15;
    this.yawGroup.add(coreMesh);

    // Outer volumetric Fresnel + end-faded crimson plasma beam
    const outerGeo = new THREE.CylinderGeometry(0.068, 0.068, beamLength, 20, 1, true);
    outerGeo.rotateX(Math.PI * 0.5);
    this.laserOuterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float endFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
          float viewDot = abs(dot(normalize(vNormal), normalize(vViewPos)));
          float coreProfile = pow(viewDot, 2.1);
          float surge = 0.86 + 0.14 * sin(vUv.y * 26.0 - uTime * 8.5);
          vec3 col = mix(vec3(0.85, 0.03, 0.08), vec3(1.5, 0.2, 0.28), pow(viewDot, 4.0));
          float alpha = endFade * coreProfile * surge * 0.52 * uIntensity;
          gl_FragColor = vec4(col * uIntensity, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outerMesh = new THREE.Mesh(outerGeo, this.laserOuterMat);
    outerMesh.position.z = -0.15;
    this.yawGroup.add(outerMesh);
  }

  private buildPrimeCore(
    g: THREE.Group,
    darkObsidianAlloy: THREE.MeshStandardMaterial,
    smokedChrome: THREE.MeshStandardMaterial,
    crimsonLightMat: THREE.MeshStandardMaterial,
  ): void {
    // 1. Open Hollow Holographic Projection Chamber (r = 0..1.58)
    // Sheer volumetric emitter field so rear rings & axial beam shine cleanly through the core!
    this.holoFieldShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 1.0 },
        uAudio: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vPos;
        varying vec2 vUv;
        void main() {
          vPos = position.xy;
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uEnergy;
        uniform float uAudio;
        varying vec2 vPos;
        varying vec2 vUv;
        void main() {
          float r = length(vPos) / 1.56;
          if (r > 1.0) discard;
          float angle = atan(vPos.y, vPos.x);

          // 4 subtle holographic projector beams converging inward from cardinal rim emitters
          float beamPattern = pow(max(0.0, cos(angle * 4.0)), 14.0);
          float beamFalloff = smoothstep(0.18, 0.98, r) * smoothstep(1.0, 0.88, r);
          float beams = beamPattern * beamFalloff * 0.42;

          // Ultra-fine concentric interference rings & slow upward holographic scanline
          float rings = smoothstep(0.92, 1.0, sin(r * 28.0 - uTime * 2.2)) * 0.12 * smoothstep(0.15, 0.9, r);
          float scan = (0.5 + 0.5 * sin(vUv.y * 190.0 - uTime * 6.5)) * 0.055;
          float rimSheen = smoothstep(0.76, 0.99, r) * 0.16;

          vec3 iceHolo = vec3(0.55, 0.78, 1.0);
          vec3 crimsonBeam = vec3(1.0, 0.16, 0.26);
          vec3 col = iceHolo * (rings + scan + rimSheen) + crimsonBeam * beams;

          float alpha = clamp((beams + rings + scan + rimSheen) * (0.72 + uAudio * 0.45) * uEnergy, 0.0, 0.42);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const holoFieldMesh = new THREE.Mesh(new THREE.CircleGeometry(1.56, 72), this.holoFieldShaderMat);
    holoFieldMesh.position.z = 0.04;
    g.add(holoFieldMesh);

    // Floating segmented holographic octagonal reticle frame anchored inside the open bezel
    this.holoReticleMesh = new THREE.Mesh(
      new THREE.CircleGeometry(1.58, 72),
      new THREE.MeshBasicMaterial({
        map: this.readoutHandle.frameTexture,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.holoReticleMesh.position.z = 0.14;
    g.add(this.holoReticleMesh);

    // Multi-plane 3D floating ORION hologram projecting forward in mid-air with real depth parallax!
    this.holoTextGroup = new THREE.Group();
    this.holoTextGroup.position.z = 0.34;
    g.add(this.holoTextGroup);

    const holoPlaneGeo = new THREE.PlaneGeometry(2.86, 2.86);

    // Rear crimson depth-echo layer (gives physical 3D parallax separation when tilting/orbiting)
    const rearEchoMesh = new THREE.Mesh(
      holoPlaneGeo,
      new THREE.MeshBasicMaterial({
        map: this.readoutHandle.textTexture,
        color: 0xff2c42,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    rearEchoMesh.position.z = -0.15;
    rearEchoMesh.scale.set(1.018, 1.018, 1);
    this.holoTextGroup.add(rearEchoMesh);

    // Primary volumetric scanline + chromatic-aberration ORION hologram shader
    this.holoTextShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.readoutHandle.textTexture },
        uTime: { value: 0 },
        uEnergy: { value: 1.0 },
        uAudio: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uTime;
        uniform float uEnergy;
        uniform float uAudio;
        varying vec2 vUv;
        void main() {
          // Subtle holographic micro-glitch horizontal jitter during voice peaks / energy surges
          float glitchBand = step(0.96, sin(vUv.y * 42.0 + uTime * 19.0));
          float jitter = (glitchBand * (uAudio * 0.008 + max(0.0, uEnergy - 1.2) * 0.006)) * sin(uTime * 60.0);
          vec2 uv = vec2(vUv.x + jitter, vUv.y);

          // Delicate holographic chromatic aberration fringe (crimson right, ice-cyan left)
          float chroma = 0.0032 + uAudio * 0.0022;
          vec4 base = texture2D(uMap, uv);
          float rSample = texture2D(uMap, uv + vec2(chroma, 0.0)).a;
          float bSample = texture2D(uMap, uv - vec2(chroma, 0.0)).a;

          // Fine drifting horizontal hologram scanlines + subtle vertical refresh sweep
          float scanlines = 0.78 + 0.22 * sin(vUv.y * 235.0 - uTime * 8.5);
          float sweepY = fract(uTime * 0.22);
          float sweepBand = exp(-pow((vUv.y - sweepY) / 0.06, 2.0)) * 0.28;
          float flicker = 0.94 + 0.06 * sin(uTime * 27.0) * sin(uTime * 11.3);

          vec3 col = base.rgb * (0.86 + sweepBand);
          col.r += rSample * 0.26;
          col.g += base.a * 0.08;
          col.b += bSample * 0.28;
          col *= scanlines * flicker * (0.94 + uAudio * 0.24);

          float alpha = clamp(max(base.a, max(rSample, bSample) * 0.55) * scanlines * (0.88 + sweepBand * 0.4), 0.0, 1.0);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const holoPrimaryMesh = new THREE.Mesh(holoPlaneGeo, this.holoTextShaderMat);
    this.holoTextGroup.add(holoPrimaryMesh);

    // Whisper-faint front ice-cyan projection air-layer (+0.07 forward for airy holographic volume)
    const frontEchoMesh = new THREE.Mesh(
      holoPlaneGeo,
      new THREE.MeshBasicMaterial({
        map: this.readoutHandle.textTexture,
        color: 0x8cc6ff,
        transparent: true,
        opacity: 0.13,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    frontEchoMesh.position.z = 0.07;
    frontEchoMesh.scale.set(0.992, 0.992, 1);
    this.holoTextGroup.add(frontEchoMesh);

    // Slim physical dark-chrome chamfer frame hugging the open holographic aperture
    const centerBezel = new THREE.Mesh(
      createAnnularRingGeo(1.55, 1.63, 0.11, 0.018, 72),
      darkObsidianAlloy,
    );
    centerBezel.position.z = 0.09;
    g.add(centerBezel);

    // 24 subtle sleek dark-titanium inner micro-aperture petals around the optical chamber
    const petalGeo = new THREE.BoxGeometry(0.14, 0.055, 0.025);
    this.innerPetalsMesh = new THREE.InstancedMesh(petalGeo, smokedChrome, this.innerPetalCount);
    g.add(this.innerPetalsMesh);

    // 2. RADIANT CRIMSON ENERGON LIGHT CORE (r = 1.62..2.54) — luminous light WITH depth & substance!
    const plasmaGeo = new THREE.RingGeometry(1.62, 2.55, 96);
    this.energonShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 1.0 },
        uAudio: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uEnergy;
        uniform float uAudio;
        varying vec2 vPos;
        void main() {
          float r = length(vPos);
          float angle = atan(vPos.y, vPos.x);

          // Inner white-hot crimson core halo + rich luminous outer energy ring
          float innerGlow = exp(-pow((r - 1.78) / 0.16, 2.0));
          float midBand = smoothstep(1.62, 1.78, r) * smoothstep(2.55, 2.38, r);
          float outerRim = exp(-pow((r - 2.42) / 0.09, 2.0));

          float flow1 = sin(angle * 6.0 + uTime * 2.0 + r * 5.0);
          float flow2 = cos(angle * 12.0 - uTime * 3.2 - r * 7.5);
          float rays = 0.5 + 0.5 * sin(angle * 36.0 + uTime * 0.6);
          float turbulence = 0.5 + 0.5 * (flow1 * 0.5 + flow2 * 0.35 + rays * 0.15);

          vec3 deepCrimson = vec3(0.45, 0.015, 0.04);
          vec3 vividRed = vec3(1.18, 0.05, 0.1);
          vec3 hotCore = vec3(1.55, 0.28, 0.34);

          vec3 col = mix(deepCrimson, vividRed, turbulence * 0.78 + 0.22);
          col += hotCore * (innerGlow * 0.42 + outerRim * 0.22);
          col *= (0.88 + uAudio * 0.42) * uEnergy;

          float alpha = clamp(midBand * (0.62 + turbulence * 0.24) + innerGlow * 0.35, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const plasmaMesh = new THREE.Mesh(plasmaGeo, this.energonShaderMat);
    plasmaMesh.position.z = 0.06;
    g.add(plasmaMesh);

    // Smoked translucent dark glass-crystal backing disc behind the crimson light so the
    // light feels physically seated inside a Cybertronian optical core rather than floating flat
    const coreGlassSubstrate = new THREE.Mesh(
      new THREE.RingGeometry(1.62, 2.56, 84),
      new THREE.MeshStandardMaterial({
        color: 0x0b0508,
        metalness: 0.72,
        roughness: 0.22,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
      }),
    );
    coreGlassSubstrate.position.z = -0.02;
    g.add(coreGlassSubstrate);

    // Fine luminous radial graduation ticks hugging the inner crimson light halo
    this.innerTicksMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.64, 2.04, 96),
      new THREE.MeshBasicMaterial({
        map: this.innerTicksTex,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.innerTicksMesh.position.z = 0.14;
    g.add(this.innerTicksMesh);

    // 8 delicate dark-obsidian refractive micro-strakes & 4 slim arc collars giving
    // crisp dark metallic substance framing the glowing crimson plasma
    const bridgeGeo = createRefractiveBridgeGeo();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      const strake = new THREE.Mesh(bridgeGeo, darkObsidianAlloy);
      strake.position.set(Math.cos(a) * 2.22, Math.sin(a) * 2.22, 0.11);
      strake.rotation.z = a + Math.PI * 0.5;
      g.add(strake);
    }
    for (let q = 0; q < 4; q++) {
      const a0 = q * (Math.PI / 2) + 0.24;
      const a1 = a0 + Math.PI / 2 - 0.48;
      const arcCollar = new THREE.Mesh(
        createArcSegmentGeo(2.04, 2.11, a0, a1, 0.055, 0.009, 28),
        darkObsidianAlloy,
      );
      arcCollar.position.z = 0.11;
      g.add(arcCollar);
    }

    // 3. CLEAN MACHINED OBSIDIAN-TITANIUM ALLOY RING SURROUNDING THE LIGHTS (r = 2.52..3.16)
    this.glyphRingGroup = new THREE.Group();
    g.add(this.glyphRingGroup);

    // Sleek sculpted dark obsidian-titanium chassis ring (gives crisp 3D beveled edge substance)
    const inscribedChassis = new THREE.Mesh(
      createAnnularRingGeo(2.51, 3.17, 0.16, 0.022, 96),
      darkObsidianAlloy,
    );
    inscribedChassis.position.z = -0.01;
    this.glyphRingGroup.add(inscribedChassis);

    // Clean machined dark-alloy ring face with subtle recessed CNC grooves & 8 sector seams
    const glyphFaceGeo = new THREE.RingGeometry(2.52, 3.16, 96);
    this.glyphRingMat = new THREE.MeshStandardMaterial({
      map: this.glyphMaps.map,
      bumpMap: this.glyphMaps.bumpMap,
      bumpScale: 0.028,
      emissive: new THREE.Color(0xff1e32),
      emissiveMap: this.glyphMaps.emissiveMap,
      emissiveIntensity: 0.65,
      metalness: 0.92,
      roughness: 0.24,
      side: THREE.DoubleSide,
    });
    const glyphFront = new THREE.Mesh(glyphFaceGeo, this.glyphRingMat);
    glyphFront.position.z = 0.095;
    this.glyphRingGroup.add(glyphFront);

    const glyphBack = new THREE.Mesh(glyphFaceGeo, this.glyphRingMat);
    glyphBack.position.z = -0.115;
    this.glyphRingGroup.add(glyphBack);

    // Thin crimson light filaments tucked cleanly into the inner & outer bezels of the inscribed ring
    const innerFilament = new THREE.Mesh(
      new THREE.TorusGeometry(2.52, 0.018, 10, 96),
      crimsonLightMat,
    );
    innerFilament.position.z = 0.075;
    this.glyphRingGroup.add(innerFilament);

    const outerFilament = new THREE.Mesh(
      new THREE.TorusGeometry(3.16, 0.014, 10, 96),
      crimsonLightMat,
    );
    outerFilament.position.z = 0.065;
    this.glyphRingGroup.add(outerFilament);

    // 4. SUB-SCALE ENERGON MATRIX BED (glows vividly between overlapping scales as they shift!)
    this.underScaleShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 1.0 },
        uOpen: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uEnergy;
        uniform float uOpen;
        varying vec2 vPos;
        void main() {
          float r = length(vPos);
          float angle = atan(vPos.y, vPos.x);
          // Tucked strictly inside the scale rim envelope (3.14..3.31) and completely sealed off
          // when uOpen is near 0 so no holographic disc halo leaks while scales are closed!
          float band = smoothstep(3.14, 3.19, r) * smoothstep(3.31, 3.24, r);
          float reveal = smoothstep(0.05, 0.42, uOpen);
          if (reveal < 0.005) discard;
          float pulse = 0.55 + 0.45 * sin(angle * 22.0 - uTime * 3.8);
          float grid = smoothstep(0.65, 0.95, abs(sin(angle * 88.0)));
          vec3 col = mix(vec3(0.65, 0.02, 0.06), vec3(1.5, 0.16, 0.22), pulse * 0.6 + grid * 0.4);
          gl_FragColor = vec4(col * reveal * uEnergy, band * reveal * 0.92);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const underScaleBed = new THREE.Mesh(
      new THREE.RingGeometry(3.14, 3.31, 96),
      this.underScaleShaderMat,
    );
    underScaleBed.position.z = -0.02;
    g.add(underScaleBed);

    // Cylindrical crimson energon core barrel tucked inside the 3D wrapped edge scales;
    // stays dark (opacity 0) when scales are closed and ignites as they open/ripple!
    const barrelGeo = new THREE.CylinderGeometry(3.19, 3.19, 0.32, 96, 1, true);
    barrelGeo.rotateX(Math.PI * 0.5);
    this.energonBarrelMat = new THREE.MeshBasicMaterial({
      color: 0xcc1426,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const energonBarrel = new THREE.Mesh(barrelGeo, this.energonBarrelMat);
    energonBarrel.position.z = -0.04;
    g.add(energonBarrel);

    // 5. VOLUMETRIC 3D PREDACON DRAGON-SKIN MANTLE (272 fine scales in 3 curved edge-wrapping tiers!)
    // Instead of sprawling flat outward, the 3 staggered tiers wrap smoothly around the cylindrical
    // Z-depth curvature of the outer rim (front shoulder -> curved dorsal crest -> rear barrel),
    // giving sculpted 3D mechanical dragon-skin volume from every oblique orbit angle!
    this.scaleMetas = [];
    const tiers = [
      { count: 88, radius: 3.24, zBase: 0.105, baseTiltX: -0.22, shinglePitch: -0.25, phase: 0.0 },
      { count: 96, radius: 3.31, zBase: -0.025, baseTiltX: -0.78, shinglePitch: -0.26, phase: 0.5 },
      { count: 88, radius: 3.27, zBase: -0.175, baseTiltX: -1.24, shinglePitch: -0.24, phase: 0.25 },
    ];

    for (let t = 0; t < tiers.length; t++) {
      const cfg = tiers[t];
      for (let i = 0; i < cfg.count; i++) {
        this.scaleMetas.push({
          angle: ((i + cfg.phase) / cfg.count) * TAU,
          radius: cfg.radius,
          tier: t,
          zBase: cfg.zBase,
          baseTiltX: cfg.baseTiltX,
          shinglePitch: cfg.shinglePitch,
          seed: ((i * 29 + t * 37 + 11) % 97) / 97,
        });
      }
    }

    const scaleGeo = createCybertronScaleGeo(0.34, 0.195, 0.024);
    this.scalesMesh = new THREE.InstancedMesh(scaleGeo, this.scaleMat, this.scaleMetas.length);
    g.add(this.scalesMesh);
  }

  private buildSparksAndDust(): void {
    // 84 pooled fine 3D crimson-white energon sparks
    const sparkGeo = new THREE.BoxGeometry(0.022, 0.22, 0.022);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.8, 0.55, 0.48),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparksMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, 84);
    this.yawGroup.add(this.sparksMesh);

    for (let i = 0; i < 84; i++) {
      this.sparkPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 1,
        maxLife: 0.6,
        scale: 0,
      });
      this.scratchObj.scale.set(0, 0, 0);
      this.scratchObj.updateMatrix();
      this.sparksMesh.setMatrixAt(i, this.scratchObj.matrix);
    }

    // Subtle crisp void starlight particles matching the reference image's sparse stars
    const dustCount = 96;
    const positions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 26;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 16;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 14 - 3;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xdce6f8,
      size: 0.058,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.scene.add(this.dustPoints);
  }

  // ---------- Public API & Interactive Controls ----------

  setCallbacks(callbacks: CybertronSceneCallbacks): void {
    this.callbacks = callbacks;
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    const safeDpr = Math.min(2, Math.max(1, dpr));
    this.camera.aspect = this.width / this.height;
    this.camera.position.z = this.width < 760 ? 26.25 : 21.0;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(safeDpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(safeDpr);
    this.composer.setSize(this.width, this.height);
    this.bloomPass.setSize(this.width, this.height);
  }

  private cancelStartup(): void {
    if (!this.startupActive) return;
    this.startupActive = false;
    this.startupIgnited = false;
    this.startupPulsed2 = false;
    this.startupLocking = false;
    this.rollSpring.target = 0;
    if (this.state === 'idle') {
      this.spreadSpring.target = this.userSpread;
      this.scaleOpenSpring.target = 0;
      this.scaleFlareSpring.target = 0;
      this.apertureSpring.target = 0.24;
      this.energySpring.target = 1.0;
    }
  }

  private cancelSideScan(): void {
    this.sideScanActive = false;
    this.sideScanTimer = 0;
    this.sideScanBlend = 0;
    this.sideScanPulsed = false;
    this.nextSideScan = SIDE_SCAN_INTERVAL_MIN + Math.random() * SIDE_SCAN_INTERVAL_SPAN;
  }

  setState(next: CoreState): void {
    if (next === 'transform') {
      this.triggerTransform();
      return;
    }
    if (this.state === next && !this.transformActive) return;
    this.cancelStartup();
    this.cancelSideScan();
    this.transformActive = false;
    this.state = next;

    if (next === 'thinking') {
      this.thinkBeat = 0;
      this.nextAutoPulse = 0.65;
      this.spreadSpring.target = this.userSpread * 1.24;
      this.scaleOpenSpring.target = 0.44;
      this.scaleFlareSpring.target = 0.52;
      this.apertureSpring.target = 0.78;
      this.energySpring.target = 1.56;
      // High-drive entry kick matching tap pulse energy
      this.recoilSpring.velocity += 3.8;
      this.scaleOpenSpring.velocity += 2.8;
      this.scaleFlareSpring.velocity += 3.2;
      this.apertureSpring.velocity += 2.6;
      this.energySpring.velocity += 3.2;
      this.ratchetRings([1, 2, 3, 4, 5, 6], 26 * DEG);
      this.spawnScaleWave(Math.random() * TAU, 1.45, true);
      this.triggerGlyphCipherWave(Math.floor(Math.random() * this.holoGlyphSlots.length), 16);
      this.spawnShockwave();
      this.emitSparks(20, 3.42, 0.16);
    } else if (next === 'listening') {
      this.spreadSpring.target = this.userSpread;
      this.scaleOpenSpring.target = 0.14;
      this.scaleFlareSpring.target = 0.18;
      this.apertureSpring.target = 0.78;
      this.energySpring.target = 1.28;
      this.ratchetRings([5, 6], 14 * DEG);
    } else if (next === 'speaking') {
      this.spreadSpring.target = this.userSpread;
      this.scaleOpenSpring.target = 0.18;
      this.scaleFlareSpring.target = 0.22;
      this.apertureSpring.target = 0.56;
      this.energySpring.target = 1.4;
    } else {
      this.spreadSpring.target = this.userSpread;
      this.scaleOpenSpring.target = 0;
      this.scaleFlareSpring.target = 0;
      this.apertureSpring.target = 0.24;
      this.energySpring.target = 1.0;
    }
  }

  setAudioLevel(level: number): void {
    this.audioLevel = Math.max(0, Math.min(1, level));
  }

  setPointer(normX: number, normY: number): void {
    this.pointerNormX = Math.max(-1, Math.min(1, normX));
    this.pointerNormY = Math.max(-1, Math.min(1, normY));
  }

  startDrag(): void {
    this.cancelStartup();
    this.cancelSideScan();
    this.isDragging = true;
  }

  dragBy(dx: number, dy: number): void {
    if (!this.isDragging) return;
    this.dragYawOffset = Math.max(-1.35, Math.min(1.35, this.dragYawOffset + dx * 0.0048));
    this.dragPitchOffset = Math.max(-0.95, Math.min(0.95, this.dragPitchOffset + dy * 0.0048));
  }

  endDrag(): void {
    this.isDragging = false;
  }

  adjustSpread(delta: number): void {
    this.userSpread = Math.max(0.55, Math.min(1.75, this.userSpread + delta));
    if (!this.transformActive) {
      this.spreadSpring.target = this.userSpread;
    }
  }

  resetView(): void {
    this.cancelStartup();
    this.cancelSideScan();
    this.dragYawOffset = 0;
    this.dragPitchOffset = 0;
    this.orbitPhase = 0;
    this.orbitAmp = 0;
    this.frontDwellTimer = FRONT_DWELL_SEC;
    this.userSpread = 1.0;
    this.spreadSpring.target = 1.0;
    this.rollSpring.target = 0;
  }

  /**
   * Sends twin counter-travelling overlapping-scale cascade waves around the Cybertronian rim.
   */
  triggerRipple(): void {
    this.cancelStartup();
    this.cancelSideScan();
    const startAngle = Math.random() * TAU;
    this.spawnScaleWave(startAngle, 1.35, true);
    this.spawnScaleWave(startAngle + Math.PI, 1.05, false);
    this.triggerGlyphCipherWave(Math.floor(Math.random() * this.holoGlyphSlots.length), 12);
    this.ratchetRings([2, 3, 5, 6], 18 * DEG);
    this.emitSparks(14, 3.38, 0.16);
    this.callbacks.onServoTick?.();
  }

  triggerPulse(): void {
    this.cancelStartup();
    this.cancelSideScan();
    this.recoilSpring.velocity += 4.2;
    this.scaleOpenSpring.velocity += 3.2;
    this.scaleFlareSpring.velocity += 3.6;
    this.apertureSpring.velocity += 3.1;
    this.energySpring.velocity += 3.5;
    this.ratchetRings([1, 2, 3, 4, 5, 6], 26 * DEG);
    this.spawnScaleWave(Math.random() * TAU, 1.45, true);
    this.triggerGlyphCipherWave(Math.floor(Math.random() * this.holoGlyphSlots.length), 16);
    this.spawnShockwave();
    this.emitSparks(22, 3.42, 0.16);
    this.callbacks.onPulse?.();
  }

  triggerTransform(): void {
    this.cancelStartup();
    this.cancelSideScan();
    this.state = 'transform';
    this.transformActive = true;
    this.transformTimer = 0;
    this.transformPhase = 1;

    // Phase 1: Overlapping Cybertronian Scale Bloom & Coaxial Telescoping
    this.spreadSpring.target = Math.max(1.52, this.userSpread * 1.44);
    this.scaleOpenSpring.target = 0.82;
    this.scaleFlareSpring.target = 0.92;
    this.apertureSpring.target = 0.96;
    this.energySpring.target = 1.78;
    this.rollSpring.target = 0.24;

    this.ratchetRings([0, 1, 2, 3, 4, 5, 6, 7, 8], 40 * DEG);
    this.spawnScaleWave(0, 1.65, true);
    this.spawnScaleWave(Math.PI, 1.65, true);
    this.triggerGlyphCipherWave(0, this.holoGlyphSlots.length);
    this.spawnShockwave();
    this.emitSparks(38, 3.48, 0.16);
    this.callbacks.onTransform?.();
  }

  private triggerGlyphCipherWave(startSlot: number, span: number): void {
    const n = this.holoGlyphSlots.length;
    if (n === 0) return;
    const count = Math.min(n, span);
    for (let k = 0; k < count; k++) {
      const slot = this.holoGlyphSlots[(startSlot + k) % n];
      slot.scrambleLeft = Math.max(slot.scrambleLeft, 3 + Math.floor(Math.random() * 3));
      slot.scrambleTimer = k * 0.032;
    }
  }

  private ratchetRings(indices: number[], baseStep: number): void {
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      const dir = idx % 2 === 0 ? 1 : -1;
      this.ringSteps[idx].target += dir * baseStep * (0.82 + (i % 3) * 0.22);
    }
  }

  private spawnScaleWave(originAngle: number, amplitude: number, cascade: boolean): void {
    if (this.scaleWaves.length >= 6) this.scaleWaves.shift();
    this.scaleWaves.push({
      originAngle,
      age: 0,
      duration: cascade ? 2.35 : 1.75,
      speed: cascade ? 2.5 : 2.1,
      amplitude,
      cascade,
    });
  }

  private spawnShockwave(): void {
    if (this.reducedMotion) return;
    this.shockwaveActive = true;
    this.shockwaveLife = 0;
  }

  private emitSparks(count: number, radius: number, zCenter: number): void {
    if (this.reducedMotion) return;
    let spawned = 0;
    for (const sp of this.sparkPool) {
      if (sp.active) continue;
      const a = Math.random() * TAU;
      const r = radius + (Math.random() - 0.5) * 0.35;
      const speed = 2.6 + Math.random() * 4.8;
      const tx = -Math.sin(a);
      const ty = Math.cos(a);
      const rx = Math.cos(a);
      const ry = Math.sin(a);

      sp.active = true;
      sp.pos.set(rx * r, ry * r, zCenter + (Math.random() - 0.5) * 0.35);
      sp.vel.set(
        (tx * 0.68 + rx * 0.5) * speed,
        (ty * 0.68 + ry * 0.5) * speed,
        (Math.random() - 0.5) * 3.4,
      );
      sp.life = 0;
      sp.maxLife = 0.34 + Math.random() * 0.42;
      sp.scale = 0.65 + Math.random() * 0.8;
      spawned++;
      if (spawned >= count) break;
    }
  }

  // ---------- Frame Update & Render ----------

  update(rawDt: number): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.time += dt;
    this.smoothAudio += (this.audioLevel - this.smoothAudio) * Math.min(1, dt * 14);

    if (!this.isDragging) {
      const decay = Math.exp(-3.4 * dt);
      this.dragYawOffset *= decay;
      this.dragPitchOffset *= decay;
    }

    // Startup sequence: Left 3/4 reveal -> overdrive ignition -> mechanical lock to Front View
    if (this.startupActive) {
      this.startupTimer += dt;
      if (!this.startupIgnited && this.startupTimer >= STARTUP_IGNITE_AT) {
        this.startupIgnited = true;
        this.spreadSpring.target = this.userSpread * 1.38;
        this.scaleOpenSpring.target = 0.56;
        this.scaleFlareSpring.target = 0.64;
        this.apertureSpring.target = 0.86;
        this.energySpring.target = 1.72;
        this.rollSpring.target = -0.14;
        this.recoilSpring.velocity += 4.2;
        this.scaleOpenSpring.velocity += 3.0;
        this.scaleFlareSpring.velocity += 3.4;
        this.apertureSpring.velocity += 2.8;
        this.energySpring.velocity += 3.4;
        this.ratchetRings([0, 1, 2, 3, 4, 5, 6, 7], 30 * DEG);
        this.spawnScaleWave(0, 1.55, true);
        this.spawnScaleWave(Math.PI, 1.35, true);
        this.triggerGlyphCipherWave(0, this.holoGlyphSlots.length);
        this.spawnShockwave();
        this.emitSparks(32, 3.46, 0.16);
      } else if (!this.startupPulsed2 && this.startupTimer >= STARTUP_PULSE_2_AT) {
        this.startupPulsed2 = true;
        this.rollSpring.target = 0.1;
        this.recoilSpring.velocity += 3.2;
        this.scaleOpenSpring.velocity += 2.4;
        this.scaleFlareSpring.velocity += 2.8;
        this.apertureSpring.velocity += 2.0;
        this.energySpring.velocity += 2.6;
        this.ratchetRings([1, 2, 3, 4, 5, 6], -28 * DEG);
        this.spawnScaleWave(Math.PI * 0.5, 1.48, true);
        this.triggerGlyphCipherWave(Math.floor(this.holoGlyphSlots.length * 0.5), 24);
        this.spawnShockwave();
        this.emitSparks(26, 3.44, 0.16);
      } else if (!this.startupLocking && this.startupTimer >= STARTUP_LOCK_START) {
        this.startupLocking = true;
        this.spreadSpring.target = this.userSpread;
        this.scaleOpenSpring.target = 0;
        this.scaleFlareSpring.target = 0;
        this.apertureSpring.target = 0.24;
        this.energySpring.target = 1.0;
        this.rollSpring.target = 0;
        this.recoilSpring.velocity -= 2.8;
        this.ratchetRings([2, 3, 5, 6], -18 * DEG);
        this.spawnScaleWave(Math.PI * 1.5, 1.0, false);
        this.emitSparks(16, 3.42, 0.16);
      } else if (this.startupTimer >= STARTUP_DURATION) {
        this.startupActive = false;
        this.startupIgnited = false;
        this.startupPulsed2 = false;
        this.startupLocking = false;
        this.orbitPhase = 0;
        this.orbitAmp = 0;
        this.frontDwellTimer = 0.9;
        this.nextAutoPulse = 3.2;
      }
    } else if (this.transformActive) {
      this.transformTimer += dt;
      if (this.transformTimer > 1.1 && this.transformPhase === 1) {
        this.transformPhase = 2;
        this.rollSpring.target = -0.22;
        this.scaleOpenSpring.target = 0.58;
        this.ratchetRings([1, 2, 3, 4, 5, 6], -52 * DEG);
        this.spawnScaleWave(Math.PI * 0.5, 1.55, true);
        this.emitSparks(32, 3.42, 0.22);
      } else if (this.transformTimer > 2.25 && this.transformPhase === 2) {
        this.transformPhase = 3;
        // Phase 3: Silky mechanical re-shingling lock straight back into front view
        this.spreadSpring.target = this.userSpread;
        this.scaleOpenSpring.target = 0;
        this.scaleFlareSpring.target = 0;
        this.apertureSpring.target = 0.24;
        this.energySpring.target = 1.1;
        this.rollSpring.target = 0;
        this.recoilSpring.velocity -= 4.5;
        this.spawnScaleWave(Math.PI * 1.5, 1.15, false);
        this.spawnShockwave();
        this.emitSparks(34, 3.48, 0.16);
      } else if (this.transformTimer > 3.3) {
        this.transformActive = false;
        this.transformPhase = 0;
        this.orbitPhase = 0;
        this.orbitAmp = 0;
        this.frontDwellTimer = FRONT_DWELL_SEC;
        this.state = 'idle';
        this.energySpring.target = 1.0;
        this.callbacks.onTransformComplete?.();
      }
    } else if (this.state === 'idle') {
      // Autonomous Cybertronian living-scale ripples & subtle holographic shifts
      this.nextAutoPulse -= dt;
      if (this.nextAutoPulse <= 0) {
        this.nextAutoPulse = 3.0 + Math.random() * 2.4;
        const pick = Math.floor(Math.random() * 3);
        if (pick === 0) {
          this.spawnScaleWave(Math.random() * TAU, 0.95, false);
          this.ratchetRings([2, 3, 5], 16 * DEG);
          this.emitSparks(6, 3.38, 0.16);
        } else if (pick === 1) {
          this.spawnScaleWave(Math.random() * TAU, 1.12, true);
          this.scaleOpenSpring.velocity += 1.9;
          this.ratchetRings([4, 6], -18 * DEG);
          this.emitSparks(8, 3.44, 0.14);
        } else {
          this.ratchetRings([1, 2, 7], 20 * DEG);
          this.apertureSpring.velocity += 1.4;
        }
        this.callbacks.onServoTick?.();
      }

      // Rare periodic side-profile self-diagnostic cutaway (±72°, alternating right / left)
      if (!this.reducedMotion && !this.isDragging) {
        if (!this.sideScanActive) {
          this.nextSideScan -= dt;
          if (this.nextSideScan <= 0) {
            this.sideScanActive = true;
            this.sideScanTimer = 0;
            this.sideScanBlend = 0;
            this.sideScanPulsed = false;
          }
        } else {
          this.sideScanTimer += dt;
          if (!this.sideScanPulsed && this.sideScanTimer >= 1.9) {
            this.sideScanPulsed = true;
            this.spawnScaleWave(Math.random() * TAU, 1.15, true);
            this.ratchetRings([1, 2, 3, 5, 6, 7], 18 * DEG);
            this.triggerGlyphCipherWave(Math.floor(Math.random() * this.holoGlyphSlots.length), 14);
            this.emitSparks(12, 3.4, 0.16);
            this.callbacks.onServoTick?.();
          }
          if (this.sideScanTimer >= SIDE_SCAN_DURATION) {
            this.sideScanDir *= -1;
            this.cancelSideScan();
          }
        }
      }
    } else if (this.state === 'thinking') {
      // Rhythmic high-drive pulse beats (tap-pulse intensity while executing tasks / reasoning)
      this.nextAutoPulse -= dt;
      if (this.nextAutoPulse <= 0) {
        this.nextAutoPulse = 0.72;
        this.thinkBeat++;
        this.recoilSpring.velocity += 2.8;
        this.scaleOpenSpring.velocity += 2.1;
        this.scaleFlareSpring.velocity += 2.4;
        this.apertureSpring.velocity += 1.8;
        this.energySpring.velocity += 2.4;
        this.spawnScaleWave(this.time * 2.4, 1.38, true);
        this.ratchetRings([1, 2, 3, 4, 5, 6], 24 * DEG);
        this.triggerGlyphCipherWave(Math.floor(Math.random() * this.holoGlyphSlots.length), 14);
        this.emitSparks(14, 3.42, 0.16);
        if (this.thinkBeat % 2 === 0) {
          this.spawnShockwave();
        }
      }
    }

    // Semantic gimbal orientation:
    // 1) Transform: sweeps through +72° -> -72° side-profile cutaway -> locks back to front
    // 2) Thinking: locks to Left 3/4 (~-40°) high-drive angle with tight active micro-orbit
    // 3) Idle / Listening / Speaking: subtle ±14° anticlockwise orbit (+ periodic ±72° cutaway in idle)
    const parallax = this.reducedMotion ? 0.02 : 0.055;
    let orbitYaw = 0;
    let orbitPitch = 0;

    if (!this.reducedMotion) {
      if (this.startupActive) {
        const lockT = smoothstep(STARTUP_LOCK_START, STARTUP_DURATION - 0.15, this.startupTimer);
        orbitYaw = STARTUP_YAW * (1 - lockT);
        orbitPitch = STARTUP_PITCH * (1 - lockT);
      } else if (this.transformActive) {
        if (this.transformPhase === 1) {
          const t = smoothstep(0, 0.95, this.transformTimer);
          orbitYaw = SIDE_SCAN_YAW * t;
          orbitPitch = 0;
        } else if (this.transformPhase === 2) {
          const t = smoothstep(1.1, 2.05, this.transformTimer);
          orbitYaw = SIDE_SCAN_YAW * (1 - 2 * t);
          orbitPitch = 0;
        } else {
          const t = smoothstep(2.25, 3.15, this.transformTimer);
          orbitYaw = -SIDE_SCAN_YAW * (1 - t);
          orbitPitch = 0;
        }
      } else if (this.state === 'thinking') {
        if (!this.isDragging) {
          this.orbitPhase = (this.orbitPhase + dt * 1.15) % TAU;
        }
        orbitYaw = THINK_YAW + Math.cos(this.orbitPhase) * 0.075;
        orbitPitch = THINK_PITCH - Math.sin(this.orbitPhase) * 0.055;
      } else {
        if (this.frontDwellTimer > 0) {
          this.frontDwellTimer = Math.max(0, this.frontDwellTimer - dt);
        }

        const targetAmp =
          this.frontDwellTimer > 0
            ? 0
            : this.state === 'speaking' || this.state === 'listening'
              ? 0.35
              : 1.0;
        const orbitSpeed =
          this.state === 'speaking' || this.state === 'listening' ? 0.48 : 0.42;

        this.orbitAmp += (targetAmp - this.orbitAmp) * Math.min(1, dt * 1.6);
        if (!this.isDragging && this.frontDwellTimer <= 0) {
          this.orbitPhase = (this.orbitPhase + dt * orbitSpeed) % TAU;
        }

        // Anticlockwise on screen: +yaw -> right, -pitch -> up, -yaw -> left, +pitch -> down
        const baseYaw = Math.cos(this.orbitPhase) * IDLE_ORBIT_YAW * this.orbitAmp;
        const basePitch = -Math.sin(this.orbitPhase) * IDLE_ORBIT_PITCH * this.orbitAmp;

        if (this.sideScanActive) {
          const inBlend = smoothstep(0, 2.0, this.sideScanTimer);
          const outBlend = 1 - smoothstep(SIDE_SCAN_DURATION - 2.2, SIDE_SCAN_DURATION, this.sideScanTimer);
          const blend = Math.min(inBlend, outBlend);
          this.sideScanBlend = blend;
          const microDrift = Math.sin(this.sideScanTimer * 0.9) * 0.028;
          orbitYaw = baseYaw * (1 - blend) + (this.sideScanDir * SIDE_SCAN_YAW + microDrift) * blend;
          orbitPitch = basePitch * (1 - blend);
        } else {
          this.sideScanBlend = 0;
          orbitYaw = baseYaw;
          orbitPitch = basePitch;
        }
      }
    }

    this.yawSpring.target = REST_YAW + orbitYaw + this.pointerNormX * parallax + this.dragYawOffset;
    this.pitchSpring.target = REST_PITCH + orbitPitch + this.pointerNormY * parallax + this.dragPitchOffset;

    // Audio-reactive & state-driven axial spread modulation
    if (this.state === 'listening' || this.state === 'speaking') {
      const a = this.smoothAudio;
      this.energySpring.target = 1.15 + a * 0.88;
      this.apertureSpring.target = (this.state === 'listening' ? 0.54 : 0.36) + a * 0.45;
      this.scaleOpenSpring.target = 0.1 + a * 0.34;
      this.scaleFlareSpring.target = 0.14 + a * 0.48;
      if (!this.transformActive) {
        this.spreadSpring.target = this.userSpread * (1 + a * 0.12);
      }
    } else if (!this.transformActive && !this.startupActive && this.state === 'idle') {
      this.spreadSpring.target = this.userSpread * (1 + this.sideScanBlend * 0.16);
    }

    // Advance springs
    this.yawSpring.update(dt);
    this.pitchSpring.update(dt);
    this.rollSpring.update(dt);
    this.spreadSpring.update(dt);
    this.scaleOpenSpring.update(dt);
    this.scaleFlareSpring.update(dt);
    this.apertureSpring.update(dt);
    this.energySpring.update(dt);
    this.recoilSpring.update(dt);
    for (let i = 0; i < this.ringSteps.length; i++) this.ringSteps[i].update(dt);

    // Apply 3D gimbal orientation
    this.pitchGroup.rotation.x = this.pitchSpring.value;
    this.yawGroup.rotation.y = this.yawSpring.value;
    this.yawGroup.rotation.z = this.rollSpring.value;

    // Continuous counter-rotation per coaxial layer
    const motionScale = this.reducedMotion ? 0.18 : 1.0;
    const stateSpeed =
      this.startupActive
        ? this.startupIgnited && !this.startupLocking
          ? 2.15
          : 1.35
        : this.state === 'thinking'
          ? 1.75
          : this.state === 'transform'
            ? 1.45
            : this.state === 'speaking'
              ? 1.22 + this.smoothAudio * 0.85
              : this.state === 'listening'
                ? 1.1 + this.smoothAudio * 0.45
                : 1.0;

    const speeds = [0.2, -0.11, 0.085, -0.14, -0.065, 0.21, -0.17, 0.13, -0.24, 0.36];
    for (let i = 0; i < speeds.length; i++) {
      this.ringDrift[i] += speeds[i] * stateSpeed * motionScale * dt;
    }

    const spread = this.spreadSpring.value;
    const recoilZ = this.recoilSpring.value * 0.04;

    for (let i = 0; i < this.layerGroups.length; i++) {
      const g = this.layerGroups[i];
      g.position.z = this.layerBaseZ[i] * spread + recoilZ;
      if (i !== 4) {
        g.rotation.z = this.ringDrift[i] + this.ringSteps[i].value;
      }
    }

    // Subtle gyroscopic inertia lag on front calibration halo L8
    this.layerGroups[7].rotation.x = this.pitchSpring.velocity * -0.038;
    this.layerGroups[7].rotation.y = this.yawSpring.velocity * -0.038;

    // Inscribed Cybertronian glyph ring slowly counter-rotates around the light core
    const glyphRot = this.ringDrift[4] + this.ringSteps[4].value * 0.65;
    this.glyphRingGroup.rotation.z = glyphRot;
    this.innerTicksMesh.rotation.z = -glyphRot * 1.45;
    this.vernierGroup.rotation.z = Math.sin(this.time * 0.6) * 0.7 + 0.45;

    // Subtle inner micro-aperture petals breathing around the ORION chamber
    const aperture = Math.max(0, Math.min(1, this.apertureSpring.value));
    for (let i = 0; i < this.innerPetalCount; i++) {
      const a = (i / this.innerPetalCount) * TAU + glyphRot * 0.5;
      const r = 1.66 + aperture * 0.06;
      this.scratchObj.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.145);
      this.scratchObj.rotation.set(0.18 + aperture * 0.35, -0.18, a - Math.PI * 0.5);
      this.scratchObj.scale.set(1, 1, 1);
      this.scratchObj.updateMatrix();
      this.innerPetalsMesh.setMatrixAt(i, this.scratchObj.matrix);
    }
    this.innerPetalsMesh.instanceMatrix.needsUpdate = true;

    // Update the 272 3D-Wrapped Predacon Dragon-Skin Scales!
    const scaleOpen = Math.max(0, this.scaleOpenSpring.value);
    const scaleFlare = Math.max(0, this.scaleFlareSpring.value);
    this.updateOverlappingScales(dt, glyphRot, scaleOpen, scaleFlare);

    // Peak active ripple wave energy (0 when scales rest closed, >0 during ripples/transform)
    let waveGlow = 0;
    for (const w of this.scaleWaves) {
      const env = Math.sin((w.age / w.duration) * Math.PI) * w.amplitude;
      if (env > waveGlow) waveGlow = env;
    }
    const scaleReveal = Math.min(1.2, scaleOpen + scaleFlare * 0.45 + waveGlow * 0.42);

    // Update Shaders, Floating Hologram Projection, Inscription Glow & Dynamic Energon Lighting
    const energy = this.energySpring.value;
    this.energonShaderMat.uniforms.uTime.value = this.time;
    this.energonShaderMat.uniforms.uEnergy.value = energy;
    this.energonShaderMat.uniforms.uAudio.value = this.smoothAudio;
    this.underScaleShaderMat.uniforms.uTime.value = this.time;
    this.underScaleShaderMat.uniforms.uEnergy.value = energy;
    this.underScaleShaderMat.uniforms.uOpen.value = scaleReveal;
    this.energonBarrelMat.opacity = Math.min(0.65, Math.max(0, (scaleReveal - 0.06) * 0.72));
    this.holoFieldShaderMat.uniforms.uTime.value = this.time;
    this.holoFieldShaderMat.uniforms.uEnergy.value = energy;
    this.holoFieldShaderMat.uniforms.uAudio.value = this.smoothAudio;
    this.holoTextShaderMat.uniforms.uTime.value = this.time;
    this.holoTextShaderMat.uniforms.uEnergy.value = energy;
    this.holoTextShaderMat.uniforms.uAudio.value = this.smoothAudio;
    this.holoGlyphShaderMat.uniforms.uTime.value = this.time;
    this.holoGlyphShaderMat.uniforms.uEnergy.value = energy;
    this.holoGlyphShaderMat.uniforms.uAudio.value = this.smoothAudio;
    this.holoLiveGlyphShaderMat.uniforms.uTime.value = this.time;
    this.holoLiveGlyphShaderMat.uniforms.uEnergy.value = energy;
    this.holoLiveGlyphShaderMat.uniforms.uAudio.value = this.smoothAudio;
    this.updateLiveHoloGlyphs(dt);
    this.laserOuterMat.uniforms.uTime.value = this.time;
    this.laserOuterMat.uniforms.uIntensity.value = energy;

    // Volumetric mid-air hover & projection depth shift for the floating ORION hologram
    const holoHover = this.reducedMotion ? 0 : Math.sin(this.time * 1.85) * 0.038;
    this.holoTextGroup.position.z = 0.34 + holoHover + this.smoothAudio * 0.16 + scaleOpen * 0.22;
    this.holoTextGroup.rotation.y = -this.yawSpring.velocity * 0.032;
    this.holoTextGroup.rotation.x = -this.pitchSpring.velocity * 0.032;
    this.holoReticleMesh.rotation.z = Math.sin(this.time * 0.35) * 0.06;

    // Subtle shimmer pulse on machined alloy pinlights; scale veins stay dark/sealed at rest and ignite on motion
    const seamPulse = Math.sin(this.time * 2.5) * 0.15 + this.smoothAudio * 0.45 + (energy - 1) * 0.4;
    this.glyphRingMat.emissiveIntensity = 0.58 + seamPulse;
    this.scaleMat.emissiveIntensity = 0.12 + scaleReveal * 0.78 + this.smoothAudio * 0.45;
    this.corePointLight.intensity = 4.2 * energy + this.smoothAudio * 3.8;

    // Subtle axial flare shimmer
    const fPulse = 0.92 + 0.08 * Math.sin(this.time * 7.8);
    this.rearFlareSprite.scale.set(2.1 * fPulse * energy, 1.15 * fPulse, 1);
    this.frontFlareSprite.scale.set(1.1 * fPulse * energy, 0.68 * fPulse, 1);

    // Update 3D Shockwave
    if (this.shockwaveActive) {
      this.shockwaveLife += dt / 1.15;
      if (this.shockwaveLife >= 1) {
        this.shockwaveActive = false;
        (this.shockwaveRing.material as THREE.MeshBasicMaterial).opacity = 0;
      } else {
        const eased = 1 - Math.pow(1 - this.shockwaveLife, 3);
        const s = 0.75 + eased * 1.8;
        this.shockwaveRing.scale.set(s, s, 1);
        (this.shockwaveRing.material as THREE.MeshBasicMaterial).opacity = (1 - this.shockwaveLife) * 0.82;
      }
    }

    // Update 3D Sparks & gentle starlight drift
    this.updateSparks(dt);
    this.dustPoints.rotation.y = this.time * 0.012;

    // Update telemetry ~10Hz
    this.telemetryTimer += dt;
    if (this.telemetryTimer >= 0.095) {
      this.telemetryTimer = 0;
      this.callbacks.onTelemetry?.(this.getTelemetry());
    }
  }

  /**
   * Drives Transformers-style living Cybertronian inscription mutations:
   * individual holographic letters autonomously scramble through 2-5 alien symbols
   * with a decode flash, plus periodic cascading sector cipher waves that accelerate
   * when Orion thinks, speaks, listens, or transforms.
   */
  private updateLiveHoloGlyphs(dt: number): void {
    const n = this.holoGlyphSlots.length;
    if (n === 0) return;

    const activityRate = this.reducedMotion
      ? 0.2
      : this.startupActive
        ? this.startupIgnited
          ? 3.8
          : 1.8
        : this.state === 'thinking' || this.state === 'transform'
          ? 3.6
          : this.state === 'speaking' || this.state === 'listening'
            ? 1.7 + this.smoothAudio * 2.8
            : 1.0;

    // Periodic cascading sector cipher wave across 7-11 consecutive Cybertronian symbols
    this.nextGlyphWave -= dt * activityRate;
    if (this.nextGlyphWave <= 0) {
      this.nextGlyphWave = 1.8 + Math.random() * 2.0;
      const sectorStart = Math.floor(Math.random() * 8) * 7;
      this.triggerGlyphCipherWave(sectorStart, 7 + Math.floor(Math.random() * 5));
    }

    const idxArr = this.holoGlyphIdxAttr.array as Float32Array;
    const flashArr = this.holoGlyphFlashAttr.array as Float32Array;
    let idxDirty = false;
    let flashDirty = false;

    for (let i = 0; i < n; i++) {
      const slot = this.holoGlyphSlots[i];

      if (slot.scrambleLeft > 0) {
        slot.scrambleTimer -= dt;
        if (slot.scrambleTimer <= 0) {
          // Pick a distinct new Cybertronian glyph
          let nextGlyph = Math.floor(Math.random() * CYBERTRON_GLYPH_COUNT);
          if (nextGlyph === slot.glyph) {
            nextGlyph = (nextGlyph + 1) % CYBERTRON_GLYPH_COUNT;
          }
          slot.glyph = nextGlyph;
          idxArr[i] = nextGlyph;
          idxDirty = true;

          slot.flash = 1.0;
          slot.scrambleLeft--;
          slot.scrambleTimer = 0.045 + Math.random() * 0.04;
        }
      } else {
        slot.nextChange -= dt * activityRate;
        if (slot.nextChange <= 0) {
          slot.scrambleLeft = 2 + Math.floor(Math.random() * 4);
          slot.scrambleTimer = 0;
          slot.nextChange = 1.4 + Math.random() * 4.6;
        }
      }

      if (slot.flash > 0.005) {
        slot.flash *= Math.exp(-5.8 * dt);
        flashArr[i] = slot.flash;
        flashDirty = true;
      } else if (flashArr[i] !== 0) {
        slot.flash = 0;
        flashArr[i] = 0;
        flashDirty = true;
      }
    }

    if (idxDirty) this.holoGlyphIdxAttr.needsUpdate = true;
    if (flashDirty) this.holoGlyphFlashAttr.needsUpdate = true;
  }

  /**
   * Animates the 272 fine, tightly shingled Predacon dragon-skin scales wrapped across 3 curved
   * edge-depth tiers (front shoulder -> dorsal crest -> rear barrel).
   * Using ZYX Euler order:
   *  - Z aligns each razor-tapered scale tangentially around the disc rim
   *  - Y applies tight dragon-skin shingle overlap pitch
   *  - X curves each tier over the cylindrical edge and bristles outward during living waves!
   */
  private updateOverlappingScales(
    dt: number,
    baseRot: number,
    scaleOpen: number,
    scaleFlare: number,
  ): void {
    for (let i = this.scaleWaves.length - 1; i >= 0; i--) {
      this.scaleWaves[i].age += dt;
      if (this.scaleWaves[i].age >= this.scaleWaves[i].duration) {
        this.scaleWaves.splice(i, 1);
      }
    }

    const audio = this.smoothAudio;
    const ambientWaveA = this.time * (this.state === 'thinking' ? 3.2 : 0.92);
    const ambientWaveB = -this.time * (this.state === 'thinking' ? 2.1 : 0.54);
    const ambientAmp = this.reducedMotion
      ? 0.05
      : this.state === 'thinking'
        ? 0.48
        : this.state === 'speaking' || this.state === 'listening'
          ? 0.24 + audio * 0.68
          : 0.22;

    for (let i = 0; i < this.scaleMetas.length; i++) {
      const m = this.scaleMetas[i];
      // Subtle counter-glide between curved edge tiers as the armor expands
      const tierSlide = (m.tier - 1) * scaleOpen * 0.09;
      const a = m.angle + baseRot * 0.8 + tierSlide;

      // Living Predacon dragon-skin waves cascading diagonally across all 3 curved rim tiers
      const tierPhase = m.tier * 0.16;
      const dAmbA = Math.atan2(
        Math.sin(a - ambientWaveA + tierPhase),
        Math.cos(a - ambientWaveA + tierPhase),
      );
      const dAmbB = Math.atan2(
        Math.sin(a - ambientWaveB - tierPhase),
        Math.cos(a - ambientWaveB - tierPhase),
      );
      const microBreath = this.reducedMotion
        ? 0
        : Math.sin(this.time * 2.6 + i * 0.37 + m.tier * 1.1) * 0.04;
      let act =
        (Math.exp(-(dAmbA * dAmbA) / 0.18) + Math.exp(-(dAmbB * dAmbB) / 0.24) * 0.55) *
          ambientAmp +
        Math.max(0, microBreath);
      let cascadeAmt = 0;

      // Triggered serpentine ripple / transformation waves rippling diagonally across edge depth
      for (const w of this.scaleWaves) {
        const waveFront = w.originAngle + w.age * w.speed;
        const dAng = Math.atan2(
          Math.sin(a - waveFront + tierPhase),
          Math.cos(a - waveFront + tierPhase),
        );
        const envelope = Math.sin((w.age / w.duration) * Math.PI);
        const ridge = Math.exp(-(dAng * dAng) / 0.16) * w.amplitude * envelope;
        act += ridge;
        if (w.cascade) cascadeAmt += ridge;
      }

      act = Math.min(1.45, act);

      // Scales expand slightly along the curved edge normal & bristle outward like living armor
      const radialLift = scaleOpen * (0.18 + m.tier * 0.04) + act * 0.105;
      const r = m.radius + radialLift;
      const z =
        m.zBase +
        (m.tier === 0 ? 1 : m.tier === 1 ? 0.35 : -0.65) * (act * 0.08 + scaleFlare * 0.07);

      // Bristle outward from each tier's curved rim tangent angle
      const featherLift =
        m.baseTiltX +
        scaleOpen * 0.44 +
        act * 0.54 +
        cascadeAmt * 0.26 * (0.85 + m.seed * 0.3);
      const dynamicShingle =
        m.shinglePitch * (1 + scaleFlare * 0.45 + act * 0.52) + cascadeAmt * 0.18;
      const twistZ = a - Math.PI * 0.5 + cascadeAmt * 0.11;

      this.scratchObj.position.set(Math.cos(a) * r, Math.sin(a) * r, z);
      this.scratchObj.rotation.set(featherLift, dynamicShingle, twistZ);

      const scaleBoost = 1 + act * 0.055;
      this.scratchObj.scale.set(1, scaleBoost, 1);
      this.scratchObj.updateMatrix();
      this.scalesMesh.setMatrixAt(i, this.scratchObj.matrix);
    }

    this.scalesMesh.instanceMatrix.needsUpdate = true;
  }

  private updateSparks(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < this.sparkPool.length; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) continue;
      anyChanged = true;
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.active = false;
        this.scratchObj.scale.set(0, 0, 0);
        this.scratchObj.updateMatrix();
        this.sparksMesh.setMatrixAt(i, this.scratchObj.matrix);
        continue;
      }
      const drag = Math.exp(-3.4 * dt);
      sp.vel.multiplyScalar(drag);
      sp.pos.addScaledVector(sp.vel, dt);

      const remain = 1 - sp.life / sp.maxLife;
      this.scratchObj.position.copy(sp.pos);
      this.scratchObj.rotation.set(0, 0, Math.atan2(sp.vel.y, sp.vel.x) - Math.PI * 0.5);
      this.scratchObj.scale.set(
        sp.scale * remain,
        sp.scale * (0.5 + remain * 1.4),
        sp.scale * remain,
      );
      this.scratchObj.updateMatrix();
      this.sparksMesh.setMatrixAt(i, this.scratchObj.matrix);
    }
    if (anyChanged) {
      this.sparksMesh.instanceMatrix.needsUpdate = true;
    }
  }

  render(): void {
    this.composer.render();
  }

  getProjectedAnchors(): ProjectedAnchors {
    this.yawGroup.updateWorldMatrix(true, false);

    this.scratchVecBR.copy(this.anchorLocalBR).applyMatrix4(this.yawGroup.matrixWorld);
    // Keep callout outside the coaxial ring stack at steep ±72° side-profile angles
    const sideFactor = Math.abs(Math.sin(this.yawSpring.value));
    if (sideFactor > 0.05) {
      this.scratchVecBR.lerp(this.anchorSideBR, sideFactor * sideFactor);
    }
    this.scratchVecBR.project(this.camera);

    return {
      brX: (this.scratchVecBR.x * 0.5 + 0.5) * this.width,
      brY: (-this.scratchVecBR.y * 0.5 + 0.5) * this.height,
    };
  }

  getTelemetry(): CoreTelemetry {
    const tiltDeg = (this.pitchSpring.value - REST_PITCH) / DEG;
    const azimuthDeg = 180.0 + (this.yawSpring.value - REST_YAW) / DEG;
    const resonanceHz =
      this.state === 'thinking'
        ? 148.6
        : this.state === 'transform'
          ? 184.2
          : this.state === 'speaking'
            ? 128.4 + this.smoothAudio * 36
            : this.state === 'listening'
              ? 122.0 + this.smoothAudio * 24
              : 120.4 + Math.sin(this.time * 1.4) * 0.4;

    const statusLabel =
      this.startupActive
        ? this.startupLocking
          ? 'LOCKING_VECTOR'
          : this.startupIgnited
            ? 'OVERDRIVE_IGNITION'
            : 'INITIALIZING_CORE'
        : this.state === 'thinking'
          ? 'SYNTHESIZING_MATRIX'
          : this.state === 'listening'
            ? 'AUDIO_RECEPTOR_LIVE'
            : this.state === 'speaking'
              ? 'VOCAL_SYNTHESIS_OUT'
              : this.state === 'transform'
                ? 'SCALES_RECONFIGURING'
                : this.sideScanActive && this.sideScanBlend > 0.45
                  ? 'CALIBRATING_AXIS'
                  : 'WAITING_FOR_PROMPT';

    return {
      state: this.state,
      statusLabel,
      tiltDeg,
      azimuthDeg,
      resonanceHz,
      axialSpread: this.spreadSpring.value,
      audioLevel: this.smoothAudio,
    };
  }

  dispose(): void {
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
    this.envMap.dispose();
    this.brushedMaps.dispose();
    this.scaleMaps.dispose();
    this.glyphMaps.dispose();
    this.holoGlyphTex.dispose();
    this.glyphAtlasTex.dispose();
    this.protractorMaps.dispose();
    this.rearDottedTex.dispose();
    this.frontDottedTex.dispose();
    this.innerTicksTex.dispose();
    this.readoutHandle.dispose();
    this.flareTexture.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
