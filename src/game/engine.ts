import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { soundEngine } from './audio';
import { FRUIT_ORDER, FRUITS, getComboDrMultiplier, getElementalMultiplier } from './fruits';
import {
  isPointInsideMapCollider,
  MapDefinition,
  MapId,
  MAPS,
  resolveFighterMapCollision,
} from './maps';
import { ArenaRefs, buildVoxelArena, buildVoxelFighter, disposeArenaGroup, FighterRig } from './models';
import { createVoxelTextures, VoxelTexturePack } from './textures';
import {
  AbilitySlot,
  CombatAction,
  CpuDifficulty,
  DummyDamageReport,
  DummyFruitStats,
  FighterHudState,
  FloatingDamageText,
  FruitAbility,
  FruitId,
  GameMode,
  HudSnapshot,
  MatchEndResult,
  NetVfxEvent,
  NetWorldSnapshot,
  PlayerInputState,
  ScreenPhase,
} from './types';

// Pre-allocated math helpers (zero GC inside hot loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _aimOrigin = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _aimPoint = new THREE.Vector3();
const _aimBox = new THREE.Box3();
const _aimHit = new THREE.Vector3();
const _centerNdc = new THREE.Vector2(0, 0);

const MATCH_DURATION_SEC = 150;
const GRAVITY = 28;
const JUMP_VEL = 16.0; // ~4.57m per jump with GRAVITY = 28
const MAX_AIR_JUMPS = 6;
const JUMP_ENERGY_COST = 200;
const JUMP_COOLDOWN_MAX = 0.6;
const DASH_ENERGY_COST = 200;
const DASH_COOLDOWN = 0.2;
const FLASH_STEP_DIST = 10;
const FLASH_STEP_COOLDOWN = 12.0;
const FLASH_STEP_ENERGY_COST = 200;
const HAKI_MAX_DODGES = 12;
const HAKI_RECHARGE_SEC = 4.5;
const LIGHTNING_MAX_ORBS = 4;
const LIGHTNING_ORB_RECHARGE_SEC = 5.0;
const CHARGE_FULL_MS = 1400;
const REGEN_INTERVAL = 0.5;
const HP_REGEN_AMOUNT = 100;
const ENERGY_REGEN_AMOUNT = 100;
const BLOCK_ENERGY_DRAIN_PER_SEC = 200;
const BLOCK_MIN_ENERGY = 20;
const MELEE_DAMAGE = 850;
const MELEE_ENERGY_GAIN = 160;
const BURN_TICK_DAMAGE = 260;
const MIN_DAMAGE = 150;

type MovementMode = 'none' | 'ice_skate' | 'magma_floor' | 'magma_mount' | 'light_flight' | 'fire_flight' | 'sand_tornado_flight' | 'sand_flight_base';

const SPAWN_POINTS: Array<[number, number, number]> = [
  [-12, -7.5, Math.PI * 0.25],
  [12, -7.5, -Math.PI * 0.25],
  [-12, 7.5, Math.PI * 0.75],
  [12, 7.5, -Math.PI * 0.75],
];

interface FighterEntity {
  id: string;
  slot: number;
  name: string;
  fruitId: FruitId;
  isBot: boolean;
  isDummy?: boolean;
  isLocal: boolean;
  alive: boolean;
  rig: FighterRig;
  hakiXray: THREE.Group;
  sandLegSwirl: THREE.Group;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3; // used for smooth online interpolation
  vel: THREE.Vector3;
  facing: number;
  targetFacing: number;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  attackMult: number;
  defenseMult: number;
  moveSpeed: number;
  onGround: boolean;
  isBlocking: boolean;
  cooldowns: Record<AbilitySlot, number>;
  dashCooldown: number;
  dashTimer: number;
  flashStepCooldown: number;
  hakiActive: boolean;
  hakiDodges: number;
  hakiRechargeTimer: number;
  jumpsRemaining: number;
  maxJumps: number;
  jumpCooldown: number;
  jumpReady: boolean;
  regenTickTimer: number;
  meleeCooldown: number;
  attackAnimTimer: number;
  hitFlashTimer: number;
  comboCount: number;
  maxCombo: number;
  comboResetTimer: number;
  damageDealt: number;
  kills: number;
  burnTimer: number;
  burnTickTimer: number;
  burnTickDamage?: number;
  burnSourceId: string | null;
  slowTimer: number;
  freezeTimer: number;
  rootTimer: number;
  flightTimer: number;
  flightTrailTimer: number;
  flightMode: MovementMode;
  skateTimer: number;
  magmaFloorTimer: number;
  trailTickTimer: number;
  wetTimer: number;
  lightningOrbs: number;
  lightningOrbRechargeTimer: number;
  lightningOrbHitAccum: number;
  awakened: boolean;
  shieldTimer: number;
  giantTimer: number;
  heatStacks: number;
  frostStacks: number;
  frostStackTimer: number;
  kineticCharge: number;
  walkCycle: number;
  aiDecisionTimer: number;
  aiMoveVec: THREE.Vector2;
  aiWantsBlock: boolean;
}

interface ProjectileEntity {
  id: number;
  mesh: THREE.Mesh;
  ownerId: string;
  fruitId: FruitId;
  ability?: FruitAbility;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  radius: number;
  damageMult: number;
  hitDone: boolean;
  delay?: number;
  explodeRadius?: number;
  burnTickDamage?: number;
  spawnPoolRadius?: number;
  stunDuration?: number;
  isIceDragon?: boolean;
  isMagmaFist?: boolean;
  isLightCharged?: boolean;
  isSandBlade?: boolean;
  isSandCoffin?: boolean;
  isDeepSandOrb?: boolean;
  breaksGuard?: boolean;
  breaksHaki?: boolean;
  launchUp?: boolean;
  castId?: number;
}

interface PoolEntity {
  id: number;
  mesh: THREE.Mesh;
  ownerId: string;
  fruitId: FruitId;
  pos: THREE.Vector3;
  radius: number;
  life: number;
  tickTimer: number;
  damagePerTick: number;
}

interface PullOrbEntity {
  id: number;
  mesh: THREE.Mesh;
  ownerId: string;
  fruitId: FruitId;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  life: number;
  maxLife: number;
  damage: number;
  stunDuration: number;
  label: string;
}

interface ActiveBeamEntity {
  ownerId: string;
  fruitId: FruitId;
  life: number;
  tickTimer: number;
  range: number;
  radius: number;
  damagePerTick: number;
  knockback: number;
  label: string;
}

interface MultiDashEntity {
  ownerId: string;
  fruitId: FruitId;
  dirX: number;
  dirZ: number;
  remainingHits: number;
  stepTimer: number;
  damage: number;
  radius: number;
  knockback: number;
  label: string;
}

interface SandCoffinEntity {
  mesh: THREE.Group;
  ownerId: string;
  targetId: string;
  baseY: number;
  life: number;
  maxLife: number;
  damage: number;
  knockback: number;
  label: string;
}

interface SandTornadoEntity {
  mesh: THREE.Group;
  ownerId: string;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  life: number;
  tickTimer: number;
  damagePerTick: number;
  label: string;
}

interface ParticleEntity {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale0: number;
}

interface TransientEffect {
  mesh: THREE.Object3D;
  life: number;
  maxLife: number;
  kind: 'ring' | 'beam' | 'pillar' | 'sphere' | 'grow_burst';
  startScale?: number;
  followId?: string;
}

interface PendingBlast {
  ownerId: string;
  fruitId: FruitId;
  x: number;
  y: number;
  z: number;
  radius: number;
  damage: number;
  knockback: number;
  statusEffect?: FruitAbility['statusEffect'];
  statusDuration?: number;
  bonusMult: number;
  bonusTag?: string;
  delay: number;
  poolLife: number;
  poolDamagePerTick: number;
  label: string;
  spawnPool?: boolean;
  cutDash?: boolean;
  rootDuration?: number;
  freezeDuration?: number;
  telegraph?: boolean;
  colorHex?: number;
  isDeepSand?: boolean;
}

interface FloatingWorldText {
  id: number;
  text: string;
  subText?: string;
  worldPos: THREE.Vector3;
  color: string;
  scale: number;
  age: number;
  maxAge: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onMatchEnd: (result: MatchEndResult) => void;
  onSendInput?: (input: PlayerInputState) => void;
  onSendAction?: (
    action: CombatAction,
    slot?: AbilitySlot,
    aim?: { x: number; y: number; z: number },
    chargeRatio?: number
  ) => void;
  onInterruptHeldSkills?: () => void;
}

export interface EngineConfig {
  mode: GameMode;
  localPlayerId: string;
  playerName: string;
  selectedFruit: FruitId;
  masteryLevel: number;
  balancedMode: boolean;
  cpuDifficulty: CpuDifficulty;
  cameraShake: boolean;
  botCount: number; // 1..3 for practice mode
  mapId?: MapId;
}

export class ArenaGameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: VoxelTexturePack;
  private arena: ArenaRefs;
  private activeMap: MapDefinition;

  private fighters = new Map<string, FighterEntity>();
  private projectiles = new Map<number, ProjectileEntity>();
  private pools = new Map<number, PoolEntity>();
  private pullOrbs: PullOrbEntity[] = [];
  private sandCoffins: SandCoffinEntity[] = [];
  private sandTornadoes: SandTornadoEntity[] = [];
  private coffinCastHits = new Set<number>();
  private activeBeams: ActiveBeamEntity[] = [];
  private multiDashes: MultiDashEntity[] = [];
  private pendingBlasts: PendingBlast[] = [];
  private particles: ParticleEntity[] = [];
  private transients: TransientEffect[] = [];
  private floatingTexts: FloatingWorldText[] = [];
  private nextLocalEntityId = 1;
  private nextTextId = 1;

  private keys = new Set<string>();
  private heldSkillKeys = new Map<string, { slot: AbilitySlot; startedAt: number }>();
  private externalSkillHold: { slot: AbilitySlot; startedAt: number } | null = null;
  private touchJoystick = new THREE.Vector2(0, 0);
  private touchBlockHeld = false;

  // Third-person movable/zoomable follow camera state
  private camYaw = 0; // radians around player (0 = looking from +Z toward -Z)
  private camPitch = 0.24; // radians above horizon (-0.22..1.18 for up/down manual aim)
  private camDist = 16.5; // zoom range: 8..34
  private raycaster = new THREE.Raycaster();
  private isDraggingCamera = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerMoved = false;
  private pointerButton = -1;
  private shakeIntensity = 0;

  private isSoftwareGl = false;
  private isMobileDevice = false;
  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private hudEmitAccum = 0;
  private netInputAccum = 0;

  private phase: ScreenPhase = 'menu';
  private config: EngineConfig;
  private isDevPractice = false;
  private dummyReportMap = new Map<
    FruitId,
    { total: number; hits: number; lastHit: number; maxHit: number; firstAt: number; lastAt: number }
  >();
  private dummyLastHitDamage = 0;
  private dummyLastHitLabel = '';
  private dummyLastHitFruit: FruitId | null = null;
  private activeDamageLabel = '';
  private timerSec = MATCH_DURATION_SEC;
  private matchElapsed = 0;
  private announcement: string | null = null;
  private announcementTimer = 0;

  private cubeParticleGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
  private projBoxGeo = new THREE.BoxGeometry(1.1, 1.1, 1.1);
  private hakiFillMat = new THREE.MeshBasicMaterial({
    color: 0xfb7185,
    transparent: true,
    opacity: 0.42,
    depthTest: false,
    depthWrite: false,
  });
  private hakiEdgeMat = new THREE.LineBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.92,
    depthTest: false,
    depthWrite: false,
  });
  private hakiHeadGeo = new THREE.BoxGeometry(0.84, 0.84, 0.84);
  private hakiHeadEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.84, 0.84, 0.84));
  private hakiBodyGeo = new THREE.BoxGeometry(0.92, 1.18, 0.56);
  private hakiBodyEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.92, 1.18, 0.56));
  private hakiLimbGeo = new THREE.BoxGeometry(0.38, 1.05, 0.38);
  private hakiLimbEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.38, 1.05, 0.38));

  constructor(container: HTMLElement, initialConfig: EngineConfig, callbacks: EngineCallbacks) {
    this.container = container;
    this.config = { ...initialConfig };
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.isMobileDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 900);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobileDevice,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, this.isMobileDevice ? 1.5 : 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x88d4f7);
    this.scene.fog = new THREE.Fog(0x88d4f7, 48, 132);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.2, 260);

    // Outdoor sunlit 3-point rig
    const hemi = new THREE.HemisphereLight(0xdbf2ff, 0x7c9a5e, 0.92);
    hemi.position.set(0, 40, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4d6, 2.0);
    sun.position.set(24, 38, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.isMobileDevice ? 512 : 1024, this.isMobileDevice ? 512 : 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 100;
    const d = 32;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.65);
    rimLight.position.set(-22, 18, -26);
    this.scene.add(rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createVoxelTextures(maxAniso);
    const startMapId: MapId = initialConfig.mapId && MAPS[initialConfig.mapId] ? initialConfig.mapId : 'oasis';
    this.activeMap = MAPS[startMapId];
    this.arena = buildVoxelArena(this.scene, this.textures, startMapId);

    this.setupMenuShowcase();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      this.isDraggingCamera = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.pointerMoved = false;
      this.pointerButton = e.button;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDraggingCamera || e.pointerType !== 'mouse') return;
    if (Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) > 8) {
      this.pointerMoved = true;
    }
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.rotateCamera(-dx * 0.007, dy * 0.006);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (
      e.pointerType === 'mouse' &&
      this.pointerButton === 0 &&
      !this.pointerMoved &&
      this.phase === 'playing'
    ) {
      this.triggerAction('melee');
    }
    this.isDraggingCamera = false;
    this.pointerButton = -1;
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomCamera(e.deltaY * 0.015);
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, this.isMobileDevice ? 1.5 : 2)
    );
    this.renderer.setSize(width, height);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    this.keys.add(e.code);

    if (this.phase !== 'playing') return;

    if (e.code === 'Space') this.triggerAction('jump');
    if (e.code === 'KeyQ' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.triggerAction('dash');
    }
    if (e.code === 'KeyJ') this.triggerAction('melee');
    const hold = (slot: AbilitySlot) => {
      if (!this.heldSkillKeys.has(e.code)) {
        this.heldSkillKeys.set(e.code, { slot, startedAt: performance.now() });
      }
    };
    if (e.code === 'KeyZ' || e.code === 'Digit1') hold('Z');
    if (e.code === 'KeyX' || e.code === 'Digit2') hold('X');
    if (e.code === 'KeyC' || e.code === 'Digit3') hold('C');
    if (e.code === 'KeyV' || e.code === 'KeyT' || e.code === 'Digit4') hold('V');
    if (e.code === 'KeyF' || e.code === 'KeyB' || e.code === 'Digit5') hold('B');
    if (e.code === 'KeyG') this.triggerAction('toggle_awakening');
    if (e.code === 'KeyR') this.triggerAction('flash_step');
    if (e.code === 'KeyE') this.triggerAction('haki');
    if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomCamera(-2.2);
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomCamera(2.2);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    const held = this.heldSkillKeys.get(e.code);
    if (held) {
      this.heldSkillKeys.delete(e.code);
      if (this.phase === 'playing') {
        const chargeRatio = THREE.MathUtils.clamp((performance.now() - held.startedAt) / CHARGE_FULL_MS, 0, 1);
        this.triggerAction('skill', held.slot, chargeRatio);
      }
    }
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.heldSkillKeys.clear();
    this.externalSkillHold = null;
  };

  public beginSkillHold(slot: AbilitySlot): void {
    if (this.phase !== 'playing') return;
    this.externalSkillHold = { slot, startedAt: performance.now() };
  }

  public endSkillHold(slot: AbilitySlot): void {
    const held = this.externalSkillHold;
    if (held && held.slot === slot) {
      this.externalSkillHold = null;
      const chargeRatio = THREE.MathUtils.clamp((performance.now() - held.startedAt) / CHARGE_FULL_MS, 0, 1);
      this.triggerAction('skill', slot, chargeRatio);
    } else {
      this.triggerAction('skill', slot, 0);
    }
  }

  private isLocalHoldingReadySkill(f: FighterEntity): boolean {
    if (!f.isLocal || !f.alive) return false;
    const def = FRUITS[f.fruitId];
    const isSlotReady = (slot: AbilitySlot): boolean => {
      const ab = def.abilities[slot];
      if (f.cooldowns[slot] > 0 || f.energy < ab.energyCost) return false;
      if (f.fruitId === 'relampago' && ab.effect === 'blink' && f.lightningOrbs < 1) return false;
      return true;
    };
    if (this.externalSkillHold && isSlotReady(this.externalSkillHold.slot)) return true;
    for (const entry of this.heldSkillKeys.values()) {
      if (isSlotReady(entry.slot)) return true;
    }
    return false;
  }

  private getActiveChargeInfo(f: FighterEntity): { ratio: number; label: string | null } {
    if (!f.isLocal) return { ratio: 0, label: null };
    let active: { slot: AbilitySlot; startedAt: number } | null = this.externalSkillHold;
    if (!active) {
      for (const entry of this.heldSkillKeys.values()) {
        active = entry;
        break;
      }
    }
    if (!active) return { ratio: 0, label: null };
    const isLuzZ = f.fruitId === 'luz' && active.slot === 'Z';
    const isRayoV = f.fruitId === 'relampago' && active.slot === 'V';
    if (!isLuzZ && !isRayoV) return { ratio: 0, label: null };
    const ratio = THREE.MathUtils.clamp((performance.now() - active.startedAt) / CHARGE_FULL_MS, 0, 1);
    const label = isLuzZ ? 'Cargando Esfera de Luz' : 'Cargando Esfera Voltaica';
    return { ratio, label };
  }

  private releaseAllHeldSkills(): void {
    const local = this.getLocalFighter();
    if (local && local.flightTimer > 0 && local.flightMode === 'magma_mount') {
      return;
    }
    if (this.heldSkillKeys.size > 0) {
      const entries = Array.from(this.heldSkillKeys.values());
      this.heldSkillKeys.clear();
      const seen = new Set<AbilitySlot>();
      if (this.phase === 'playing') {
        for (const entry of entries) {
          if (seen.has(entry.slot)) continue;
          seen.add(entry.slot);
          const chargeRatio = THREE.MathUtils.clamp((performance.now() - entry.startedAt) / CHARGE_FULL_MS, 0, 1);
          this.triggerAction('skill', entry.slot, chargeRatio);
        }
      }
    }
    if (this.externalSkillHold) {
      this.externalSkillHold = null;
    }
    if (this.phase === 'playing') {
      this.callbacks.onInterruptHeldSkills?.();
    }
  }

  // --- Public Camera & Touch Controls API ---

  public setJoystickInput(x: number, y: number): void {
    this.touchJoystick.set(x, y);
  }

  public setTouchBlock(holding: boolean): void {
    this.touchBlockHeld = holding;
  }

  public rotateCamera(deltaYaw: number, deltaPitch: number): void {
    this.camYaw += deltaYaw;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + deltaPitch, -0.22, 1.18);
  }

  public zoomCamera(deltaDist: number): void {
    this.camDist = THREE.MathUtils.clamp(this.camDist + deltaDist, 8.0, 34.0);
  }

  public resetCamera(): void {
    const local = this.getLocalFighter();
    if (local) {
      this.camYaw = local.facing + Math.PI;
    } else {
      this.camYaw = 0;
    }
    this.camPitch = 0.24;
    this.camDist = 16.5;
  }

  /**
   * Exact manual raycast under the fixed centered crosshair (NDC 0, 0).
   * Zero auto-aim or magnetism: returns the exact enemy body hit, floor hit,
   * or far point along the camera center ray.
   */
  private computeCenterAim(): { x: number; y: number; z: number; onTarget: boolean } {
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(_centerNdc, this.camera);
    const ray = this.raycaster.ray;
    const local = this.getLocalFighter();

    let bestDist = Infinity;
    let onTarget = false;

    for (const opp of this.fighters.values()) {
      if ((local && opp.id === local.id) || !opp.alive) continue;
      const halfW = opp.giantTimer > 0 ? 1.75 : 1.05;
      const height = opp.giantTimer > 0 ? 5.1 : 3.2;
      _aimBox.min.set(opp.pos.x - halfW, opp.pos.y, opp.pos.z - halfW);
      _aimBox.max.set(opp.pos.x + halfW, opp.pos.y + height, opp.pos.z + halfW);

      const hit = ray.intersectBox(_aimBox, _aimHit);
      if (!hit) continue;
      const dCam = hit.distanceTo(ray.origin);
      if (dCam >= bestDist) continue;
      // Ensure the hit lies ahead of the player rather than behind the camera-player line
      if (local) {
        const fwdDot =
          (hit.x - local.pos.x) * ray.direction.x +
          (hit.y - (local.pos.y + 1.5)) * ray.direction.y +
          (hit.z - local.pos.z) * ray.direction.z;
        if (fwdDot < 0.2) continue;
      }
      bestDist = dCam;
      _aimPoint.copy(hit);
      onTarget = true;
    }

    if (!onTarget) {
      // Test exact intersection against collidable map walls/mountains/crates
      if (this.arena.obstacleMeshes.length > 0) {
        const obsHits = this.raycaster.intersectObjects(this.arena.obstacleMeshes, false);
        for (const oh of obsHits) {
          if (local) {
            const fwdDot =
              (oh.point.x - local.pos.x) * ray.direction.x +
              (oh.point.y - (local.pos.y + 1.5)) * ray.direction.y +
              (oh.point.z - local.pos.z) * ray.direction.z;
            if (fwdDot < 0.2) continue;
          }
          _aimPoint.copy(oh.point);
          return { x: _aimPoint.x, y: _aimPoint.y, z: _aimPoint.z, onTarget: false };
        }
      }

      if (ray.direction.y < -0.001) {
        const tGround = -ray.origin.y / ray.direction.y;
        if (tGround > 0 && tGround < 110) {
          _aimHit.copy(ray.origin).addScaledVector(ray.direction, tGround);
          const fwdDot = local
            ? (_aimHit.x - local.pos.x) * ray.direction.x +
              (_aimHit.y - (local.pos.y + 1.5)) * ray.direction.y +
              (_aimHit.z - local.pos.z) * ray.direction.z
            : 1;
          if (fwdDot > 0.2) {
            _aimPoint.copy(_aimHit);
            return { x: _aimPoint.x, y: _aimPoint.y, z: _aimPoint.z, onTarget: false };
          }
        }
      }
      _aimPoint.copy(ray.origin).addScaledVector(ray.direction, 65);
    }

    return { x: _aimPoint.x, y: _aimPoint.y, z: _aimPoint.z, onTarget };
  }

  public triggerAction(action: CombatAction, slot?: AbilitySlot, chargeRatio = 0): void {
    if (this.phase !== 'playing') return;
    const aim = this.computeCenterAim();
    if (this.config.mode === 'online') {
      this.callbacks.onSendAction?.(action, slot, { x: aim.x, y: aim.y, z: aim.z }, chargeRatio);
      return;
    }
    const local = this.getLocalFighter();
    if (local) {
      this.executeLocalAction(local, action, slot, aim, chargeRatio);
    }
  }

  public setMap(mapId: MapId): void {
    const nextMap = MAPS[mapId] || MAPS.oasis;
    if (this.arena.mapId === nextMap.id) return;
    this.scene.remove(this.arena.group);
    disposeArenaGroup(this.arena.group);
    this.activeMap = nextMap;
    this.arena = buildVoxelArena(this.scene, this.textures, nextMap.id);
    if (this.phase === 'menu') {
      this.setupMenuShowcase();
    }
  }

  public updateConfig(partial: Partial<EngineConfig>): void {
    this.config = { ...this.config, ...partial };
    if (partial.mapId) {
      this.setMap(partial.mapId);
    }
    if (this.phase === 'menu') {
      const local = this.fighters.get('local_0');
      if (local) {
        local.name = this.config.playerName;
        if (local.fruitId !== this.config.selectedFruit) {
          local.fruitId = this.config.selectedFruit;
          local.rig.applyFruitTheme(this.config.selectedFruit);
        }
      }
    } else if (
      this.isDevPractice &&
      this.config.mode === 'practice' &&
      (this.phase === 'playing' || this.phase === 'paused')
    ) {
      const local = this.fighters.get(this.config.localPlayerId);
      if (local && local.fruitId !== this.config.selectedFruit) {
        const def = FRUITS[this.config.selectedFruit];
        local.fruitId = this.config.selectedFruit;
        local.moveSpeed = def.baseMoveSpeed;
        local.defenseMult = 1 - def.damageMitigation;
        local.cooldowns = { Z: 0, X: 0, C: 0, V: 0, B: 0 };
        local.heatStacks = 0;
        local.frostStacks = 0;
        local.kineticCharge = 0;
        local.flightTimer = 0;
        local.flightMode = 'none';
        local.skateTimer = 0;
        local.magmaFloorTimer = 0;
        local.lightningOrbs = LIGHTNING_MAX_ORBS;
        local.lightningOrbRechargeTimer = LIGHTNING_ORB_RECHARGE_SEC;
        local.lightningOrbHitAccum = 0;
        local.wetTimer = 0;
        local.awakened = this.config.selectedFruit === 'arena';
        local.rig.applyFruitTheme(this.config.selectedFruit);
        this.emitHud();
      }
    }
  }

  public resetDummyStats(): void {
    this.dummyReportMap.clear();
    this.dummyLastHitDamage = 0;
    this.dummyLastHitLabel = '';
    this.dummyLastHitFruit = null;
    this.emitHud();
  }

  private recordDummyHit(fruitId: FruitId, amount: number, label: string): void {
    if (amount <= 0) return;
    const now = this.matchElapsed;
    const existing = this.dummyReportMap.get(fruitId);
    if (existing) {
      existing.total += amount;
      existing.hits += 1;
      existing.lastHit = amount;
      existing.maxHit = Math.max(existing.maxHit, amount);
      existing.lastAt = now;
    } else {
      this.dummyReportMap.set(fruitId, {
        total: amount,
        hits: 1,
        lastHit: amount,
        maxHit: amount,
        firstAt: now,
        lastAt: now,
      });
    }
    this.dummyLastHitDamage = amount;
    this.dummyLastHitLabel = label || 'Ataque';
    this.dummyLastHitFruit = fruitId;
  }

  public setPhase(phase: ScreenPhase): void {
    this.phase = phase;
    if (phase === 'menu') {
      this.isDevPractice = false;
      this.clearDynamicEntities();
      this.setupMenuShowcase();
    }
    this.emitHud();
  }

  private clearAllFighters(): void {
    for (const f of this.fighters.values()) {
      this.scene.remove(f.rig.root);
    }
    this.fighters.clear();
  }

  private clearDynamicEntities(): void {
    for (const p of this.projectiles.values()) {
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.projectiles.clear();
    for (const h of this.pools.values()) {
      this.scene.remove(h.mesh);
      h.mesh.geometry.dispose();
      (h.mesh.material as THREE.Material).dispose();
    }
    this.pools.clear();
    for (const orb of this.pullOrbs) {
      this.scene.remove(orb.mesh);
      orb.mesh.geometry.dispose();
      (orb.mesh.material as THREE.Material).dispose();
    }
    this.pullOrbs = [];
    for (const c of this.sandCoffins) {
      this.disposeTransientMesh(c.mesh);
    }
    this.sandCoffins = [];
    for (const t of this.sandTornadoes) {
      this.disposeTransientMesh(t.mesh);
    }
    this.sandTornadoes = [];
    this.coffinCastHits.clear();
    this.activeBeams = [];
    this.multiDashes = [];
    this.pendingBlasts = [];
    this.externalSkillHold = null;
    for (const pt of this.particles) {
      this.scene.remove(pt.mesh);
      (pt.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];
    for (const tr of this.transients) {
      this.disposeTransientMesh(tr.mesh);
    }
    this.transients = [];
    this.floatingTexts = [];
  }

  private createFighterEntity(
    id: string,
    slot: number,
    name: string,
    fruitId: FruitId,
    isBot: boolean,
    isLocal: boolean,
    masteryLevel = 1
  ): FighterEntity {
    const def = FRUITS[fruitId];
    const rig = buildVoxelFighter(slot, fruitId, this.textures);
    const hakiXray = this.buildHakiXrayGroup();
    hakiXray.visible = false;
    rig.bodyPivot.add(hakiXray);
    const sandLegSwirl = this.buildSandLegSwirlGroup();
    sandLegSwirl.visible = false;
    rig.bodyPivot.add(sandLegSwirl);
    const sp = this.activeMap.spawns[slot % this.activeMap.spawns.length] || [-14, 0, 10];
    const sx = sp[0];
    const sy = sp[1];
    const sz = sp[2];
    const facing = Math.atan2(-sx, -sz);
    rig.root.position.set(sx, sy, sz);
    rig.bodyPivot.rotation.y = facing;
    this.scene.add(rig.root);

    const bonus = this.config.balancedMode
      ? 0
      : Math.min(0.15, (Math.max(1, masteryLevel) - 1) * 0.016);
    const maxHp = Math.round(def.maxHp * (1 + bonus * 0.5));

    return {
      id,
      slot,
      name,
      fruitId,
      isBot,
      isLocal,
      alive: true,
      rig,
      hakiXray,
      sandLegSwirl,
      pos: new THREE.Vector3(sx, 0, sz),
      targetPos: new THREE.Vector3(sx, 0, sz),
      vel: new THREE.Vector3(),
      facing,
      targetFacing: facing,
      hp: maxHp,
      maxHp,
      energy: def.maxEnergy,
      maxEnergy: def.maxEnergy,
      attackMult: 1 + bonus,
      defenseMult: 1 - def.damageMitigation,
      moveSpeed: def.baseMoveSpeed,
      onGround: true,
      isBlocking: false,
      cooldowns: { Z: 0, X: 0, C: 0, V: 0, B: 0 },
      dashCooldown: 0,
      dashTimer: 0,
      flashStepCooldown: 0,
      hakiActive: false,
      hakiDodges: HAKI_MAX_DODGES,
      hakiRechargeTimer: HAKI_RECHARGE_SEC,
      jumpsRemaining: MAX_AIR_JUMPS,
      maxJumps: MAX_AIR_JUMPS,
      jumpCooldown: 0,
      jumpReady: true,
      regenTickTimer: REGEN_INTERVAL,
      meleeCooldown: 0,
      attackAnimTimer: 0,
      hitFlashTimer: 0,
      comboCount: 0,
      maxCombo: 0,
      comboResetTimer: 0,
      damageDealt: 0,
      kills: 0,
      burnTimer: 0,
      burnTickTimer: 0,
      burnSourceId: null,
      slowTimer: 0,
      freezeTimer: 0,
      rootTimer: 0,
      flightTimer: 0,
      flightTrailTimer: 0,
      flightMode: 'none',
      skateTimer: 0,
      magmaFloorTimer: 0,
      trailTickTimer: 0,
      wetTimer: 0,
      lightningOrbs: LIGHTNING_MAX_ORBS,
      lightningOrbRechargeTimer: LIGHTNING_ORB_RECHARGE_SEC,
      lightningOrbHitAccum: 0,
      awakened: fruitId === 'arena',
      shieldTimer: 0,
      giantTimer: 0,
      heatStacks: 0,
      frostStacks: 0,
      frostStackTimer: 0,
      kineticCharge: 0,
      walkCycle: 0,
      aiDecisionTimer: 0.25,
      aiMoveVec: new THREE.Vector2(),
      aiWantsBlock: false,
    };
  }

  private setupMenuShowcase(): void {
    this.clearAllFighters();
    const previewFruits: FruitId[] = [
      this.config.selectedFruit,
      FRUIT_ORDER[(FRUIT_ORDER.indexOf(this.config.selectedFruit) + 1) % FRUIT_ORDER.length],
      'luz',
      'buda',
    ];
    for (let i = 0; i < 4; i++) {
      const f = this.createFighterEntity(
        `local_${i}`,
        i,
        i === 0 ? this.config.playerName : `Pirata ${i + 1}`,
        previewFruits[i],
        i > 0,
        i === 0
      );
      f.pos.set(-9 + i * 6, 0, i % 2 === 0 ? -1.5 : 1.5);
      f.facing = i < 2 ? 0.35 : -0.35;
      f.rig.root.position.copy(f.pos);
      f.rig.bodyPivot.rotation.y = f.facing;
      this.fighters.set(f.id, f);
    }
  }

  public startPracticeMatch(devMode = false): void {
    this.config.mode = 'practice';
    this.isDevPractice = devMode;
    this.clearDynamicEntities();
    this.clearAllFighters();
    this.phase = 'playing';
    this.timerSec = devMode ? 0 : MATCH_DURATION_SEC;
    this.matchElapsed = 0;
    this.keys.clear();

    const local = this.createFighterEntity(
      this.config.localPlayerId,
      0,
      this.config.playerName,
      this.config.selectedFruit,
      false,
      true,
      this.config.masteryLevel
    );
    this.fighters.set(local.id, local);

    if (devMode) {
      this.dummyReportMap.clear();
      this.dummyLastHitDamage = 0;
      this.dummyLastHitLabel = '';
      this.dummyLastHitFruit = null;

      // Place static immortal training dummy straight ahead of player on clear ground
      const dummyPos = resolveFighterMapCollision(this.activeMap, 0, 0, 0, 0.72);
      const dummy = this.createFighterEntity(
        'dev_dummy',
        1,
        'Maniquí',
        'buda', // neutral element so all fruits deal fair 1.0x elemental damage
        true,
        false,
        1
      );
      dummy.isDummy = true;
      dummy.defenseMult = 1.0; // unmitigated baseline for exact fruit comparison
      dummy.pos.set(dummyPos.x, dummyPos.floorY, dummyPos.z);
      dummy.targetPos.copy(dummy.pos);
      dummy.facing = Math.atan2(local.pos.x - dummy.pos.x, local.pos.z - dummy.pos.z);
      dummy.targetFacing = dummy.facing;
      dummy.rig.root.position.copy(dummy.pos);
      dummy.rig.bodyPivot.rotation.y = dummy.facing;
      this.fighters.set(dummy.id, dummy);
    } else {
      const botTotal = Math.max(1, Math.min(3, this.config.botCount));
      const otherFruits = FRUIT_ORDER.filter((f) => f !== this.config.selectedFruit);
      for (let i = 0; i < botTotal; i++) {
        const bf = otherFruits[i % otherFruits.length];
        const bot = this.createFighterEntity(
          `bot_${i + 1}`,
          i + 1,
          `CPU ${i + 1}`,
          bf,
          true,
          false,
          1
        );
        this.fighters.set(bot.id, bot);
      }
    }

    this.camYaw = 0;
    this.camPitch = 0.24;
    this.camDist = 17.5;
    this.showAnnouncement(devMode ? 'PRÁCTICA DEV · MANIQUÍ INMORTAL' : '¡A LUCHAR!', 1.35);
    soundEngine.uiClick();
    this.emitHud();
  }

  public startOnlineMatchView(): void {
    this.config.mode = 'online';
    this.clearDynamicEntities();
    this.clearAllFighters();
    this.phase = 'playing';
    this.keys.clear();
    this.camYaw = 0;
    this.camPitch = 0.24;
    this.camDist = 17.5;
    this.showAnnouncement('¡SALA INICIADA!', 1.25);
    this.emitHud();
  }

  public applyServerSnapshot(snap: NetWorldSnapshot): void {
    if (this.config.mode !== 'online') return;
    this.timerSec = snap.timerSec;

    // Sync fighters idempotently
    const seenIds = new Set<string>();
    let localTookDamage = false;
    for (const sf of snap.fighters) {
      seenIds.add(sf.id);
      let entity = this.fighters.get(sf.id);
      const isNew = !entity;
      if (!entity) {
        entity = this.createFighterEntity(
          sf.id,
          sf.slot,
          sf.name,
          sf.fruitId,
          sf.isBot,
          sf.id === this.config.localPlayerId
        );
        entity.pos.set(sf.x, sf.y, sf.z);
        this.fighters.set(sf.id, entity);
      }
      if (!isNew && entity.isLocal && entity.alive && sf.alive) {
        if (sf.hp < entity.hp || sf.hitFlash > entity.hitFlashTimer + 0.03) {
          localTookDamage = true;
        }
      }
      if (entity.fruitId !== sf.fruitId) {
        entity.fruitId = sf.fruitId;
        entity.rig.applyFruitTheme(sf.fruitId);
      }
      entity.name = sf.name;
      entity.alive = sf.alive;
      entity.targetPos.set(sf.x, sf.y, sf.z);
      entity.targetFacing = sf.facing;
      entity.vel.set(sf.vx, sf.vy, sf.vz);
      entity.hp = sf.hp;
      entity.maxHp = sf.maxHp;
      entity.energy = sf.energy;
      entity.maxEnergy = sf.maxEnergy;
      entity.isBlocking = sf.isBlocking;
      entity.cooldowns = { ...sf.cooldowns };
      entity.dashCooldown = sf.dashCooldown;
      entity.flashStepCooldown = sf.flashStepCooldown;
      entity.hakiActive = sf.hakiActive;
      entity.hakiDodges = sf.hakiDodges;
      entity.jumpsRemaining = sf.jumpsRemaining;
      entity.maxJumps = sf.maxJumps;
      entity.jumpCooldown = sf.jumpCooldown;
      entity.jumpReady = sf.jumpReady;
      entity.comboCount = sf.comboCount;
      entity.maxCombo = sf.maxCombo;
      entity.damageDealt = sf.damageDealt;
      entity.kills = sf.kills;
      entity.burnTimer = sf.burnTimer;
      entity.slowTimer = sf.slowTimer;
      entity.freezeTimer = sf.freezeTimer;
      entity.rootTimer = sf.rootTimer ?? 0;
      entity.flightTimer = sf.flightTimer ?? 0;
      if (sf.flightMode) entity.flightMode = sf.flightMode;
      entity.skateTimer = sf.skateTimer ?? 0;
      entity.magmaFloorTimer = sf.magmaFloorTimer ?? 0;
      entity.wetTimer = sf.wetTimer ?? 0;
      if (sf.lightningOrbs !== undefined) entity.lightningOrbs = sf.lightningOrbs;
      if (sf.awakened !== undefined) entity.awakened = sf.awakened;
      entity.shieldTimer = sf.shieldTimer;
      entity.giantTimer = sf.giantTimer;
      entity.heatStacks = sf.heatStacks;
      entity.frostStacks = sf.frostStacks;
      entity.kineticCharge = sf.kineticCharge;
      entity.attackAnimTimer = sf.attackAnim;
      entity.hitFlashTimer = sf.hitFlash;
      entity.rig.root.visible = sf.alive;
    }
    if (localTookDamage) {
      this.releaseAllHeldSkills();
    }

    for (const [id, ent] of this.fighters) {
      if (!seenIds.has(id)) {
        this.scene.remove(ent.rig.root);
        this.fighters.delete(id);
      }
    }

    // Sync projectiles
    const seenProj = new Set<number>();
    for (const sp of snap.projectiles) {
      seenProj.add(sp.id);
      let pe = this.projectiles.get(sp.id);
      if (!pe) {
        const def = FRUITS[sp.fruitId];
        const mesh = new THREE.Mesh(
          this.projBoxGeo,
          new THREE.MeshStandardMaterial({
            color: def.hexAccent,
            emissive: def.hexPrimary,
            emissiveIntensity: 1.15,
            roughness: 0.2,
          })
        );
        mesh.scale.setScalar(Math.max(0.65, sp.radius * 0.62));
        mesh.position.set(sp.x, sp.y, sp.z);
        this.scene.add(mesh);
        pe = {
          id: sp.id,
          mesh,
          ownerId: sp.ownerId,
          fruitId: sp.fruitId,
          pos: new THREE.Vector3(sp.x, sp.y, sp.z),
          targetPos: new THREE.Vector3(sp.x, sp.y, sp.z),
          vel: new THREE.Vector3(),
          life: 1,
          radius: sp.radius,
          damageMult: 1,
          hitDone: false,
        };
        this.projectiles.set(sp.id, pe);
      }
      pe.targetPos.set(sp.x, sp.y, sp.z);
    }
    for (const [id, pe] of this.projectiles) {
      if (!seenProj.has(id)) {
        this.scene.remove(pe.mesh);
        (pe.mesh.material as THREE.Material).dispose();
        this.projectiles.delete(id);
      }
    }

    // Sync lava pools
    const seenPools = new Set<number>();
    for (const sp of snap.pools) {
      seenPools.add(sp.id);
      let pool = this.pools.get(sp.id);
      if (!pool) {
        const def = FRUITS[sp.fruitId];
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(sp.radius, sp.radius * 1.04, 0.16, 20),
          new THREE.MeshStandardMaterial({
            color: def.hexPrimary,
            emissive: def.hexSecondary,
            emissiveIntensity: 0.9,
            transparent: true,
            opacity: 0.85,
          })
        );
        mesh.position.set(sp.x, 0.09, sp.z);
        this.scene.add(mesh);
        pool = {
          id: sp.id,
          mesh,
          ownerId: sp.ownerId,
          fruitId: sp.fruitId,
          pos: new THREE.Vector3(sp.x, 0.09, sp.z),
          radius: sp.radius,
          life: sp.life,
          tickTimer: 0,
          damagePerTick: 0,
        };
        this.pools.set(sp.id, pool);
      }
      pool.life = sp.life;
      (pool.mesh.material as THREE.MeshStandardMaterial).opacity = Math.min(0.85, sp.life * 0.6);
    }
    for (const [id, pool] of this.pools) {
      if (!seenPools.has(id)) {
        this.scene.remove(pool.mesh);
        pool.mesh.geometry.dispose();
        (pool.mesh.material as THREE.Material).dispose();
        this.pools.delete(id);
      }
    }

    // Play server VFX events
    for (const ev of snap.events) {
      this.handleNetEvent(ev);
    }
  }

  private handleNetEvent(ev: NetVfxEvent): void {
    const pos = _v1.set(ev.x, ev.y, ev.z);
    if (ev.type === 'particles') {
      this.spawnParticles(pos, ev.colorHex ?? 0xffffff, ev.count ?? 6, ev.heavy ? 9 : 6, ev.heavy ? 0.8 : 0.55);
    } else if (ev.type === 'ring') {
      this.spawnRingEffect(pos, ev.radius ?? 4, ev.colorHex ?? 0xffffff, 0.45);
      this.shake(0.28);
    } else if (ev.type === 'pillar') {
      this.spawnPillarEffect(pos, ev.radius ?? 2.2, ev.height ?? 10, ev.colorHex ?? 0xf97316, 0.4);
      this.shake(0.32);
    } else if (ev.type === 'beam' && ev.endX !== undefined && ev.endY !== undefined && ev.endZ !== undefined) {
      this.spawnBeamEffect(pos, _v2.set(ev.endX, ev.endY, ev.endZ), ev.colorHex ?? 0xfde047, ev.radius ?? 0.72);
    } else if (ev.type === 'fire_sphere') {
      this.spawnFireSphereEffect(pos, ev.radius ?? 1.5, ev.colorHex ?? 0xf97316, ev.duration ?? 1.15);
      this.shake(0.32);
    } else if (ev.type === 'grow_fireball') {
      this.spawnGrowingFireballEffect(pos, ev.startRadius ?? 0.5, ev.radius ?? 2.5, ev.duration ?? 0.9);
      this.shake(0.28);
    } else if (ev.type === 'damage_text' && ev.text) {
      this.spawnFloatingText(pos, ev.text, ev.colorCss ?? '#ffffff', ev.subText, ev.heavy ? 1.2 : 1.0);
    } else if (ev.type === 'announcement' && ev.text) {
      this.showAnnouncement(ev.text, 1.8);
    } else if (ev.type === 'sfx') {
      if (ev.sfxName === 'hit') soundEngine.hit(Boolean(ev.heavy));
      else if (ev.sfxName === 'block') soundEngine.block();
      else if (ev.sfxName === 'jump') soundEngine.jump();
      else if (ev.sfxName === 'dash') soundEngine.dash();
      else if (ev.sfxName === 'melee') soundEngine.meleeSwing();
      else if (ev.sfxName === 'cast' && ev.fruitId) soundEngine.castSkill(ev.fruitId);
      else if (ev.sfxName === 'victory') soundEngine.victory();
    }
  }

  private getLocalFighter(): FighterEntity | null {
    for (const f of this.fighters.values()) {
      if (f.isLocal) return f;
    }
    return null;
  }

  private getNearestEnemy(f: FighterEntity): FighterEntity | null {
    let best: FighterEntity | null = null;
    let bestDist = Infinity;
    for (const other of this.fighters.values()) {
      if (other.id === f.id || !other.alive) continue;
      const d = Math.hypot(other.pos.x - f.pos.x, other.pos.z - f.pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  private computeCameraRelativeMove(): { moveX: number; moveZ: number; block: boolean } {
    let inputX = this.touchJoystick.x;
    let inputZ = this.touchJoystick.y;

    if (this.keys.has('KeyA')) inputX -= 1;
    if (this.keys.has('KeyD')) inputX += 1;
    if (this.keys.has('KeyW')) inputZ -= 1;
    if (this.keys.has('KeyS')) inputZ += 1;

    // Arrow keys also rotate camera smoothly if pressed, keeping movement purely WASD / Joystick!
    const len = Math.hypot(inputX, inputZ);
    if (len > 1) {
      inputX /= len;
      inputZ /= len;
    }

    // Forward direction projected on XZ from camera yaw
    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    // Forward = (-sinY, -cosY), Right = (cosY, -sinY)
    const moveX = inputX * cosY + inputZ * sinY;
    const moveZ = -inputX * sinY + inputZ * cosY;

    const block = false;
    return { moveX, moveZ, block };
  }

  private showAnnouncement(text: string, duration = 1.4): void {
    this.announcement = text;
    this.announcementTimer = duration;
  }

  private shake(amount: number): void {
    if (!this.config.cameraShake) return;
    this.shakeIntensity = Math.min(0.65, Math.max(this.shakeIntensity, amount));
  }

  private spawnParticles(origin: THREE.Vector3, colorHex: number, count: number, speed = 8, scale = 1): void {
    const maxParticles = this.isMobileDevice ? 85 : 160;
    const budget = maxParticles - this.particles.length;
    if (budget <= 0) return;
    const scaledCount = this.isMobileDevice ? Math.max(1, Math.ceil(count * 0.65)) : count;
    const emitCount = Math.min(scaledCount, budget);
    for (let i = 0; i < emitCount; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.65,
        roughness: 0.4,
      });
      const mesh = new THREE.Mesh(this.cubeParticleGeo, mat);
      mesh.position.copy(origin);
      mesh.scale.setScalar(scale * (0.6 + Math.random() * 0.6));
      this.scene.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 2.2 + Math.random() * speed * 0.6, Math.sin(angle) * spd),
        life: 0,
        maxLife: 0.34 + Math.random() * 0.28,
        scale0: mesh.scale.x,
      });
    }
  }

  private spawnRingEffect(pos: THREE.Vector3, radius: number, colorHex: number, life = 0.42): void {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.25, radius, 28),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.14, pos.z);
    mesh.scale.setScalar(0.25);
    this.scene.add(mesh);
    this.transients.push({ mesh, life: 0, maxLife: life, kind: 'ring' });
  }

  private spawnPillarEffect(pos: THREE.Vector3, radius: number, height: number, colorHex: number, life = 0.42): void {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 1.1, height, radius * 1.1),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 1.0,
        transparent: true,
        opacity: 0.8,
        roughness: 0.25,
        depthWrite: false,
      })
    );
    mesh.position.set(pos.x, height / 2, pos.z);
    this.scene.add(mesh);
    this.transients.push({ mesh, life: 0, maxLife: life, kind: 'pillar' });
  }

  private spawnBeamEffect(start: THREE.Vector3, end: THREE.Vector3, colorHex: number, thickness = 0.65): void {
    const diff = _v1.subVectors(end, start);
    const len = Math.max(0.5, diff.length());
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(thickness, thickness, len),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: colorHex,
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    this.transients.push({ mesh, life: 0, maxLife: 0.24, kind: 'beam' });
  }

  private disposeTransientMesh(obj: THREE.Object3D): void {
    this.scene.remove(obj);
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else (m.material as THREE.Material)?.dispose();
      }
    });
  }

  private spawnFireSphereEffect(
    pos: THREE.Vector3,
    radius = 1.5,
    colorHex = 0xf97316,
    life = 1.15,
    followId?: string
  ): void {
    const group = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 20, 16),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 1.25,
        transparent: true,
        opacity: 0.56,
        roughness: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const inner = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.66, 16, 12),
      new THREE.MeshStandardMaterial({
        color: 0xfde047,
        emissive: 0xfbbf24,
        emissiveIntensity: 1.45,
        transparent: true,
        opacity: 0.42,
        roughness: 0.2,
        depthWrite: false,
      })
    );
    group.add(outer);
    group.add(inner);
    group.position.copy(pos);
    group.scale.setScalar(0.25);
    this.scene.add(group);
    this.transients.push({ mesh: group, life: 0, maxLife: life, kind: 'sphere', followId });
  }

  private spawnGrowingFireballEffect(
    pos: THREE.Vector3,
    startRadius = 0.5,
    endRadius = 2.5,
    life = 0.9
  ): void {
    const group = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.SphereGeometry(endRadius, 22, 18),
      new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0xf97316,
        emissiveIntensity: 1.35,
        transparent: true,
        opacity: 0.78,
        roughness: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const inner = new THREE.Mesh(
      new THREE.SphereGeometry(endRadius * 0.62, 16, 12),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xfde047,
        emissiveIntensity: 1.65,
        transparent: true,
        opacity: 0.85,
        roughness: 0.15,
        depthWrite: false,
      })
    );
    group.add(outer);
    group.add(inner);
    const startScale = Math.max(0.05, startRadius / Math.max(0.1, endRadius));
    group.position.copy(pos);
    group.scale.setScalar(startScale);
    this.scene.add(group);
    this.transients.push({ mesh: group, life: 0, maxLife: life, kind: 'grow_burst', startScale });
  }

  private spawnFloatingText(
    worldPos: THREE.Vector3,
    text: string,
    color: string,
    subText?: string,
    scale = 1
  ): void {
    this.floatingTexts.push({
      id: this.nextTextId++,
      text,
      subText,
      worldPos: worldPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.3, 0)),
      color,
      scale,
      age: 0,
      maxAge: 0.95,
    });
    if (this.floatingTexts.length > 26) this.floatingTexts.shift();
  }

  private spawnPool(
    ownerId: string,
    fruitId: FruitId,
    x: number,
    z: number,
    radius: number,
    life: number,
    damagePerTick: number
  ): void {
    const px = THREE.MathUtils.clamp(x, -this.activeMap.halfX + 2.0, this.activeMap.halfX - 2.0);
    const pz = THREE.MathUtils.clamp(z, -this.activeMap.halfZ + 2.0, this.activeMap.halfZ - 2.0);
    const isIce = fruitId === 'hielo';
    const def = FRUITS[fruitId];
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 1.04, isIce ? 0.1 : 0.16, 20),
      new THREE.MeshStandardMaterial({
        color: isIce ? 0x7dd3fc : def.hexPrimary,
        emissive: isIce ? 0x38bdf8 : def.hexSecondary,
        emissiveIntensity: isIce ? 0.65 : 0.92,
        transparent: true,
        opacity: isIce ? 0.6 : 0.85,
      })
    );
    mesh.position.set(px, isIce ? 0.06 : 0.09, pz);
    this.scene.add(mesh);
    const hid = this.nextLocalEntityId++;
    this.pools.set(hid, {
      id: hid,
      mesh,
      ownerId,
      fruitId,
      pos: new THREE.Vector3(px, isIce ? 0.06 : 0.09, pz),
      radius,
      life,
      tickTimer: isIce ? 0.08 : 0.15,
      damagePerTick,
    });
  }

  // --- Offline Practice Mode Simulation (mirrors server.ts fruit rules!) ---

  private executeLocalAction(
    f: FighterEntity,
    action: CombatAction,
    slot?: AbilitySlot,
    manualAim?: { x: number; y: number; z: number },
    chargeRatio = 0
  ): void {
    if (!f.alive) return;
    if (action === 'toggle_awakening') {
      if (f.fruitId !== 'magma' && f.fruitId !== 'luz' && f.fruitId !== 'arena') return;
      f.awakened = !f.awakened;
      const label =
        f.fruitId === 'magma'
          ? f.awakened
            ? 'DESPERTADO'
            : 'BASE'
          : f.fruitId === 'arena'
          ? f.awakened
            ? 'DESPERTADO'
            : 'BASE'
          : f.awakened
          ? 'MEJORADO'
          : 'BASE';
      const sub =
        f.fruitId === 'magma'
          ? f.awakened
            ? 'Montura aérea en F'
            : 'Piso de magma en F'
          : f.fruitId === 'arena'
          ? f.awakened
            ? 'Tornado Flight en F'
            : 'Sand Flight base'
          : f.awakened
          ? 'Vuelo ágil en F'
          : 'Vuelo giro limitado';
      this.spawnRingEffect(f.pos.clone().setY(f.pos.y + 0.18), 3.0, FRUITS[f.fruitId].hexPrimary, 0.45);
      this.spawnFloatingText(
        f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
        label,
        f.fruitId === 'magma' ? '#fb923c' : f.fruitId === 'arena' ? '#fde68a' : '#fde047',
        sub,
        1.0
      );
      soundEngine.uiClick();
      return;
    }
    if (action === 'haki') {
      if (f.hakiActive) {
        f.hakiActive = false;
      } else if (f.hakiDodges > 0) {
        f.hakiActive = true;
        soundEngine.dash();
        this.spawnRingEffect(f.pos.clone().setY(f.pos.y + 0.2), 2.8, 0x38bdf8);
        this.spawnFloatingText(
          f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
          `Haki ${f.hakiDodges}/${HAKI_MAX_DODGES}`,
          '#38bdf8',
          'VISIÓN ACTIVA',
          0.95
        );
      }
      return;
    }
    if (f.freezeTimer > 0) return;
    if (action === 'flash_step') {
      if (f.rootTimer > 0) return;
      if (f.flashStepCooldown > 0 || f.energy < FLASH_STEP_ENERGY_COST) return;
      f.energy -= FLASH_STEP_ENERGY_COST;
      f.flashStepCooldown = FLASH_STEP_COOLDOWN;

      let dx = Math.sin(f.facing);
      let dz = Math.cos(f.facing);
      if (manualAim) {
        const adx = manualAim.x - f.pos.x;
        const adz = manualAim.z - f.pos.z;
        const alen = Math.hypot(adx, adz);
        if (alen > 0.25) {
          dx = adx / alen;
          dz = adz / alen;
          f.facing = Math.atan2(dx, dz);
        }
      }

      this.spawnParticles(f.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xe2e8f0, 10, 8, 0.65);

      const radius = f.giantTimer > 0 ? 1.15 : 0.72;
      let nx = f.pos.x;
      let ny = f.pos.y;
      let nz = f.pos.z;
      for (let s = 1; s <= FLASH_STEP_DIST; s++) {
        const res = resolveFighterMapCollision(
          this.activeMap,
          f.pos.x + dx * s,
          ny,
          f.pos.z + dz * s,
          radius
        );
        nx = res.x;
        nz = res.z;
        if (res.floorY > ny) ny = res.floorY;
      }
      f.pos.set(nx, Math.max(f.pos.y, ny), nz);
      f.vel.x = dx * 8;
      f.vel.z = dz * 8;
      soundEngine.dash();
      this.spawnParticles(f.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x38bdf8, 10, 8, 0.65);
      return;
    }
    if (action === 'jump') {
      if (f.rootTimer > 0) return;
      if (f.flightTimer > 0) {
        f.vel.y = Math.max(f.vel.y, 10.5);
        f.onGround = false;
        return;
      }
      if (
        f.jumpsRemaining <= 0 ||
        f.energy < JUMP_ENERGY_COST ||
        f.vel.y > 0 ||
        f.jumpCooldown > 0
      ) {
        return;
      }
      f.energy -= JUMP_ENERGY_COST;
      f.jumpsRemaining -= 1;
      f.vel.y = JUMP_VEL;
      f.jumpCooldown = JUMP_COOLDOWN_MAX;
      f.onGround = false;
      soundEngine.jump();
      this.spawnParticles(f.pos, 0xe2e8f0, 6, 3.5, 0.55);
      return;
    }
    if (action === 'dash') {
      if (f.rootTimer > 0) return;
      if (f.dashCooldown > 0 || f.energy < DASH_ENERGY_COST) return;
      f.energy -= DASH_ENERGY_COST;
      f.dashCooldown = DASH_COOLDOWN;
      f.dashTimer = 0.16;
      f.vel.x = Math.sin(f.facing) * 27;
      f.vel.z = Math.cos(f.facing) * 27;
      if (f.fruitId === 'relampago') f.kineticCharge = Math.min(100, f.kineticCharge + 35);
      soundEngine.dash();
      this.spawnParticles(f.pos, FRUITS[f.fruitId].hexPrimary, 6, 5, 0.65);
      return;
    }
    if (action === 'melee') {
      if (f.meleeCooldown > 0) return;
      const def = FRUITS[f.fruitId];
      f.attackAnimTimer = 0.24;
      soundEngine.meleeSwing();

      const botTarget = f.isBot ? this.getNearestEnemy(f) : null;
      let aimX = Math.sin(f.facing);
      let aimZ = Math.cos(f.facing);
      if (botTarget) {
        const len = Math.max(0.01, Math.hypot(botTarget.pos.x - f.pos.x, botTarget.pos.z - f.pos.z));
        aimX = (botTarget.pos.x - f.pos.x) / len;
        aimZ = (botTarget.pos.z - f.pos.z) / len;
        f.facing = Math.atan2(aimX, aimZ);
      } else if (manualAim) {
        const len = Math.hypot(manualAim.x - f.pos.x, manualAim.z - f.pos.z);
        if (len > 0.2) {
          aimX = (manualAim.x - f.pos.x) / len;
          aimZ = (manualAim.z - f.pos.z) / len;
          f.facing = Math.atan2(aimX, aimZ);
        }
      }

      if (f.fruitId === 'luz') {
        // M1: fast photon lance projectile
        f.meleeCooldown = 0.38;
        const startPos = new THREE.Vector3(f.pos.x + aimX * 1.2, f.pos.y + 1.5, f.pos.z + aimZ * 1.2);
        const dirY = manualAim
          ? THREE.MathUtils.clamp(
              (manualAim.y - (f.pos.y + 1.5)) /
                Math.max(1, Math.hypot(manualAim.x - f.pos.x, manualAim.y - (f.pos.y + 1.5), manualAim.z - f.pos.z)),
              -0.45,
              0.45
            )
          : 0;
        const spd = 34;
        const mesh = new THREE.Mesh(
          this.projBoxGeo,
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: def.hexPrimary,
            emissiveIntensity: 1.6,
            roughness: 0.15,
          })
        );
        mesh.scale.set(0.32, 0.32, 1.35);
        mesh.position.copy(startPos);
        mesh.lookAt(startPos.x + aimX * 4, startPos.y + dirY * 4, startPos.z + aimZ * 4);
        this.scene.add(mesh);
        const pid = this.nextLocalEntityId++;
        const lanceAb: FruitAbility = {
          slot: 'Z',
          name: 'Lanza de Luz',
          description: '',
          conditionText: '',
          damage: 900,
          energyCost: 0,
          cooldown: 0,
          range: 13,
          radius: 0.75,
          knockback: 4.5,
          effect: 'projectile',
          statusEffect: 'none',
        };
        this.projectiles.set(pid, {
          id: pid,
          mesh,
          ownerId: f.id,
          fruitId: 'luz',
          ability: lanceAb,
          pos: startPos.clone(),
          targetPos: startPos.clone(),
          vel: new THREE.Vector3(aimX * spd, dirY * spd, aimZ * spd),
          life: 13 / spd,
          radius: 0.75,
          damageMult: f.onGround ? 1.0 : 1.2,
          hitDone: false,
        });
        f.energy = Math.min(f.maxEnergy, f.energy + 80);
        return;
      }

      if (f.fruitId === 'relampago') {
        // M1: short lightning discharge with mini-stun + orb charge every 2 hits
        f.meleeCooldown = 0.38;
        const startPos = new THREE.Vector3(f.pos.x + aimX * 1.1, f.pos.y + 1.5, f.pos.z + aimZ * 1.1);
        const range = 6.5;
        let endPos = new THREE.Vector3(startPos.x + aimX * range, startPos.y, startPos.z + aimZ * range);
        let hitAny = false;
        this.activeDamageLabel = 'M1 · Descarga';
        for (const opp of this.fighters.values()) {
          if (opp.id === f.id || !opp.alive) continue;
          const dx = opp.pos.x - f.pos.x;
          const dz = opp.pos.z - f.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= range && Math.abs(opp.pos.y - f.pos.y) < 3.2) {
            const dot = (dx / Math.max(0.01, dist)) * aimX + (dz / Math.max(0.01, dist)) * aimZ;
            if (dist < 2.2 || dot > 0.35) {
              endPos = opp.pos.clone().add(new THREE.Vector3(0, 1.45, 0));
              const landed = this.applyLocalDamage(
                f,
                opp,
                900,
                dx / Math.max(0.01, dist),
                dz / Math.max(0.01, dist),
                3.5,
                'none',
                undefined,
                false
              );
              if (landed) {
                opp.rootTimer = Math.max(opp.rootTimer, 0.28);
                hitAny = true;
              }
              f.energy = Math.min(f.maxEnergy, f.energy + MELEE_ENERGY_GAIN);
            }
          }
        }
        this.activeDamageLabel = '';
        this.spawnBeamEffect(startPos, endPos, def.hexPrimary, 0.38);
        if (hitAny && f.lightningOrbs < LIGHTNING_MAX_ORBS) {
          f.lightningOrbHitAccum += 1;
          if (f.lightningOrbHitAccum >= 2) {
            f.lightningOrbHitAccum = 0;
            f.lightningOrbs = Math.min(LIGHTNING_MAX_ORBS, f.lightningOrbs + 1);
            this.spawnFloatingText(
              f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
              `ORBE ${f.lightningOrbs}/${LIGHTNING_MAX_ORBS}`,
              '#fde047',
              '+1 CARGA',
              0.85
            );
          }
        }
        return;
      }

      if (f.fruitId === 'hielo') {
        f.meleeCooldown = 0.36;
        const startPos = new THREE.Vector3(f.pos.x + aimX * 0.9, f.pos.y + 1.45, f.pos.z + aimZ * 0.9);
        const endPos = new THREE.Vector3(startPos.x + aimX * 4.2, startPos.y, startPos.z + aimZ * 4.2);
        this.spawnBeamEffect(startPos, endPos, 0x7dd3fc, 0.32);
        this.activeDamageLabel = 'M1 · Tridente Helado';
        for (const opp of this.fighters.values()) {
          if (opp.id === f.id || !opp.alive) continue;
          const dist = Math.hypot(opp.pos.x - f.pos.x, opp.pos.z - f.pos.z);
          if (dist <= 4.4 && Math.abs(opp.pos.y - f.pos.y) < 3.0) {
            const len = Math.max(0.01, dist);
            this.applyLocalDamage(
              f,
              opp,
              920,
              (opp.pos.x - f.pos.x) / len,
              (opp.pos.z - f.pos.z) / len,
              5.2,
              'slow',
              1.8,
              false
            );
            f.energy = Math.min(f.maxEnergy, f.energy + MELEE_ENERGY_GAIN);
          }
        }
        this.activeDamageLabel = '';
        return;
      }

      if (f.fruitId === 'magma') {
        f.meleeCooldown = 0.5;
        const poolX = f.pos.x + aimX * 2.8;
        const poolZ = f.pos.z + aimZ * 2.8;
        this.spawnPool(f.id, 'magma', poolX, poolZ, 2.0, 2.8, 160);
        this.spawnRingEffect(new THREE.Vector3(poolX, 0.14, poolZ), 2.1, def.hexPrimary, 0.32);
        this.activeDamageLabel = 'M1 · Golpe Magmático';
        for (const opp of this.fighters.values()) {
          if (opp.id === f.id || !opp.alive) continue;
          const dist = Math.hypot(opp.pos.x - f.pos.x, opp.pos.z - f.pos.z);
          if (dist <= 3.9 && Math.abs(opp.pos.y - f.pos.y) < 3.0) {
            const len = Math.max(0.01, dist);
            this.applyLocalDamage(
              f,
              opp,
              980,
              (opp.pos.x - f.pos.x) / len,
              (opp.pos.z - f.pos.z) / len,
              6.5,
              'burn',
              2.0,
              false
            );
            f.energy = Math.min(f.maxEnergy, f.energy + MELEE_ENERGY_GAIN);
          }
        }
        this.activeDamageLabel = '';
        return;
      }

      if (f.fruitId === 'buda') {
        f.meleeCooldown = 0.44;
        const range = f.giantTimer > 0 ? 7.2 : 4.5;
        const dmg = f.giantTimer > 0 ? 1220 : 980;
        this.spawnRingEffect(f.pos.clone().setY(f.pos.y + 0.18), f.giantTimer > 0 ? 4.4 : 2.5, def.hexPrimary, 0.25);
        this.activeDamageLabel = f.giantTimer > 0 ? 'M1 · Espada Titán' : 'M1 · Golpe Buda';
        for (const opp of this.fighters.values()) {
          if (opp.id === f.id || !opp.alive) continue;
          const dist = Math.hypot(opp.pos.x - f.pos.x, opp.pos.z - f.pos.z);
          if (dist <= range && Math.abs(opp.pos.y - f.pos.y) < (f.giantTimer > 0 ? 4.5 : 3.2)) {
            const len = Math.max(0.01, dist);
            this.applyLocalDamage(
              f,
              opp,
              dmg,
              (opp.pos.x - f.pos.x) / len,
              (opp.pos.z - f.pos.z) / len,
              f.giantTimer > 0 ? 8.2 : 5.8,
              undefined,
              undefined,
              f.giantTimer > 0
            );
            f.energy = Math.min(f.maxEnergy, f.energy + MELEE_ENERGY_GAIN);
          }
        }
        this.activeDamageLabel = '';
        return;
      }

      if (f.fruitId === 'arena') {
        f.meleeCooldown = 0.4;
        const startPos = new THREE.Vector3(f.pos.x + aimX * 0.9, f.pos.y + 1.45, f.pos.z + aimZ * 0.9);
        const endPos = new THREE.Vector3(startPos.x + aimX * 4.6, startPos.y, startPos.z + aimZ * 4.6);
        this.spawnBeamEffect(startPos, endPos, 0xd9b36c, 0.36);
        this.spawnParticles(endPos, 0xfde68a, 5, 5, 0.45);
        this.activeDamageLabel = 'M1 · Corte de Arena';
        for (const opp of this.fighters.values()) {
          if (opp.id === f.id || !opp.alive) continue;
          const dist = Math.hypot(opp.pos.x - f.pos.x, opp.pos.z - f.pos.z);
          if (dist <= 4.8 && Math.abs(opp.pos.y - f.pos.y) < 3.2) {
            const len = Math.max(0.01, dist);
            this.applyLocalDamage(
              f,
              opp,
              930,
              (opp.pos.x - f.pos.x) / len,
              (opp.pos.z - f.pos.z) / len,
              5.6,
              'none',
              undefined,
              false
            );
            f.energy = Math.min(f.maxEnergy, f.energy + MELEE_ENERGY_GAIN);
          }
        }
        this.activeDamageLabel = '';
        return;
      }

      // Default (Llama)
      f.meleeCooldown = 0.42;
      const range = f.giantTimer > 0 ? 4.7 : 3.3;
      this.activeDamageLabel = 'Golpe';
      for (const opp of this.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        const dist = Math.hypot(opp.pos.x - f.pos.x, opp.pos.z - f.pos.z);
        if (dist <= range && Math.abs(opp.pos.y - f.pos.y) < 3.0) {
          const len = Math.max(0.01, dist);
          this.applyLocalDamage(
            f,
            opp,
            MELEE_DAMAGE,
            (opp.pos.x - f.pos.x) / len,
            (opp.pos.z - f.pos.z) / len,
            5.8,
            undefined,
            undefined,
            false
          );
          f.energy = Math.min(f.maxEnergy, f.energy + MELEE_ENERGY_GAIN);
        }
      }
      this.activeDamageLabel = '';
      return;
    }
    if (action === 'skill' && slot) {
      const def = FRUITS[f.fruitId];
      const ab = def.abilities[slot];
      if (f.cooldowns[slot] > 0 || f.energy < ab.energyCost) return;
      if (f.fruitId === 'relampago' && ab.effect === 'blink') {
        if (f.lightningOrbs < 1) {
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 3.1, 0)),
            'SIN ORBES',
            '#facc15',
            'Espera o golpea M1',
            0.9
          );
          return;
        }
        f.lightningOrbs -= 1;
      }
      const cr = THREE.MathUtils.clamp(chargeRatio, 0, 1);
      f.energy -= ab.energyCost;
      f.cooldowns[slot] = ab.cooldown;
      f.attackAnimTimer = 0.34;
      this.activeDamageLabel = `${slot} · ${ab.name}`;
      soundEngine.castSkill(f.fruitId);

      // Pure manual crosshair aim for players; bots still target opponents
      const botTarget = f.isBot ? this.getNearestEnemy(f) : null;
      _aimOrigin.set(f.pos.x, f.pos.y + 1.55, f.pos.z);
      let targetGroundDist = ab.range * 0.65;
      let dirX = Math.sin(f.facing);
      let dirY = 0;
      let dirZ = Math.cos(f.facing);

      if (botTarget) {
        _aimDir.set(
          botTarget.pos.x - _aimOrigin.x,
          botTarget.pos.y + 1.4 - _aimOrigin.y,
          botTarget.pos.z - _aimOrigin.z
        );
        const d3 = _aimDir.length();
        if (d3 > 0.1) {
          _aimDir.divideScalar(d3);
          dirX = _aimDir.x;
          dirY = _aimDir.y;
          dirZ = _aimDir.z;
        }
        targetGroundDist = Math.min(ab.range, Math.hypot(botTarget.pos.x - f.pos.x, botTarget.pos.z - f.pos.z));
      } else if (manualAim) {
        const dx = manualAim.x - _aimOrigin.x;
        const dy = manualAim.y - _aimOrigin.y;
        const dz = manualAim.z - _aimOrigin.z;
        const d3 = Math.hypot(dx, dy, dz);
        if (d3 > 0.1) {
          dirX = dx / d3;
          dirY = dy / d3;
          dirZ = dz / d3;
        }
        const hd = Math.hypot(manualAim.x - f.pos.x, manualAim.z - f.pos.z);
        targetGroundDist = Math.min(ab.range, Math.max(2.0, hd));
      }

      const hLen = Math.hypot(dirX, dirZ);
      const horizX = hLen > 0.001 ? dirX / hLen : Math.sin(this.camYaw + Math.PI);
      const horizZ = hLen > 0.001 ? dirZ / hLen : Math.cos(this.camYaw + Math.PI);
      f.facing = Math.atan2(horizX, horizZ);

      let bonusMult = 1.0;
      let bonusTag: string | undefined;
      if (f.fruitId === 'luz' && !f.onGround) {
        bonusMult *= 1.2;
        bonusTag = 'AÉREO +20%';
      }
      if (f.fruitId === 'relampago' && slot === 'X') {
        f.kineticCharge = Math.min(100, f.kineticCharge + 35);
      }

      const startPos = new THREE.Vector3(f.pos.x + horizX * 1.4, f.pos.y + 1.55, f.pos.z + horizZ * 1.4);

      if (ab.effect === 'projectile' || ab.effect === 'volley') {
        const isLlamaBurst = f.fruitId === 'llama' && slot === 'Z' && ab.effect === 'projectile';
        const isIceSpears = f.fruitId === 'hielo' && slot === 'Z';
        const isMagmaRocks = f.fruitId === 'magma' && slot === 'Z';
        const isIceDragon = f.fruitId === 'hielo' && slot === 'C';
        const isMagmaFist = f.fruitId === 'magma' && slot === 'C';
        const isLightCharged = f.fruitId === 'luz' && slot === 'Z';

        if (isMagmaFist) {
          f.shieldTimer = Math.max(f.shieldTimer, ab.statusDuration ?? 1.8);
          this.spawnFloatingText(f.pos.clone().add(new THREE.Vector3(0, 3.1, 0)), 'ESCUDO', '#fb923c');
        }
        if (isLightCharged && cr > 0.25) {
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 3.1, 0)),
            `CARGA ${Math.round(cr * 100)}%`,
            '#fde047',
            undefined,
            0.9
          );
        }

        const count = isLlamaBurst ? 5 : ab.effect === 'volley' ? 3 : 1;
        const baseYaw = Math.atan2(horizX, horizZ);
        const horizScale = Math.max(0.01, Math.hypot(dirX, dirZ));
        for (let i = 0; i < count; i++) {
          const offset = isMagmaRocks ? (i - 1) * 0.22 : 0;
          const ang = baseYaw + offset;
          const spd = isLlamaBurst
            ? 26
            : isIceSpears
            ? 30
            : isMagmaRocks
            ? 22
            : isLightCharged
            ? 26 + cr * 12
            : isIceDragon
            ? 24
            : isMagmaFist
            ? 20
            : count === 3
            ? 26
            : 23;
          const pvx = Math.sin(ang) * horizScale * spd;
          const pvy = dirY * spd;
          const pvz = Math.cos(ang) * horizScale * spd;
          const mesh = new THREE.Mesh(
            this.projBoxGeo,
            new THREE.MeshStandardMaterial({
              color: isLightCharged ? 0xffffff : def.hexAccent,
              emissive: def.hexPrimary,
              emissiveIntensity: isLightCharged ? 1.3 + cr * 0.7 : 1.15,
              roughness: 0.2,
            })
          );
          if (isIceSpears) {
            mesh.scale.set(0.36, 0.36, 1.45);
            mesh.lookAt(startPos.x + pvx, startPos.y + pvy, startPos.z + pvz);
          } else if (isIceDragon) {
            mesh.scale.set(1.25, 1.1, 2.1);
            mesh.lookAt(startPos.x + pvx, startPos.y + pvy, startPos.z + pvz);
          } else if (isMagmaFist) {
            mesh.scale.setScalar(1.85);
          } else if (isLightCharged) {
            mesh.scale.setScalar(0.65 + cr * 0.9);
          } else {
            mesh.scale.setScalar(Math.max(0.65, ab.radius * 0.62));
          }
          mesh.position.copy(startPos);
          const delay = isLlamaBurst ? i * 0.085 : isIceSpears ? i * 0.1 : isMagmaRocks ? i * 0.11 : 0;
          mesh.visible = delay === 0;
          this.scene.add(mesh);
          const pid = this.nextLocalEntityId++;
          const dmgMult = isLightCharged ? bonusMult * (0.85 + cr * 0.6) : bonusMult;
          this.projectiles.set(pid, {
            id: pid,
            mesh,
            ownerId: f.id,
            fruitId: f.fruitId,
            ability: isMagmaFist ? { ...ab, statusEffect: 'burn', statusDuration: 3.0 } : ab,
            pos: startPos.clone(),
            targetPos: startPos.clone(),
            vel: new THREE.Vector3(pvx, pvy, pvz),
            life: Math.max(isLlamaBurst ? 0.95 : 0.9, ab.range / spd),
            radius: f.giantTimer > 0 && f.fruitId === 'buda' ? ab.radius * 1.25 : ab.radius,
            damageMult: dmgMult,
            hitDone: false,
            delay,
            explodeRadius: isLlamaBurst
              ? 2.2
              : isMagmaRocks
              ? 2.2
              : isIceDragon
              ? 4.5
              : isMagmaFist
              ? 5.2
              : isLightCharged && cr > 0.35
              ? 2.4 + cr * 1.6
              : undefined,
            burnTickDamage: isLlamaBurst ? 100 : undefined,
            spawnPoolRadius: isMagmaRocks ? 2.6 : isMagmaFist ? 3.4 : undefined,
            stunDuration: isIceSpears ? 0.45 : undefined,
            isIceDragon,
            isMagmaFist,
            isLightCharged,
          });
        }
      } else if (ab.effect === 'sand_blade') {
        const spd = 38;
        const mesh = new THREE.Mesh(
          this.projBoxGeo,
          new THREE.MeshStandardMaterial({
            color: 0xfde68a,
            emissive: 0xd97706,
            emissiveIntensity: 1.25,
            roughness: 0.3,
          })
        );
        mesh.scale.set(2.8, 0.42, 1.45);
        mesh.position.copy(startPos);
        mesh.lookAt(startPos.x + dirX * 5, startPos.y + dirY * 5, startPos.z + dirZ * 5);
        this.scene.add(mesh);
        this.spawnRingEffect(f.pos.clone().setY(f.pos.y + 0.25), 2.4, 0xfde68a, 0.32);
        this.spawnParticles(startPos, 0xd9b36c, 9, 7, 0.55);
        const pid = this.nextLocalEntityId++;
        this.projectiles.set(pid, {
          id: pid,
          mesh,
          ownerId: f.id,
          fruitId: f.fruitId,
          ability: ab,
          pos: startPos.clone(),
          targetPos: startPos.clone(),
          vel: new THREE.Vector3(dirX * spd, dirY * spd, dirZ * spd),
          life: Math.max(0.9, ab.range / spd),
          radius: ab.radius,
          damageMult: bonusMult,
          hitDone: false,
          stunDuration: 0.75,
          isSandBlade: true,
          breaksGuard: true,
          breaksHaki: true,
          launchUp: true,
        });
      } else if (ab.effect === 'sand_coffin') {
        const castId = this.nextLocalEntityId++;
        const baseYaw = Math.atan2(horizX, horizZ);
        const horizScale = Math.max(0.01, Math.hypot(dirX, dirZ));
        const spd = 29;
        for (const offset of [-0.08, 0.08]) {
          const ang = baseYaw + offset;
          const pvx = Math.sin(ang) * horizScale * spd;
          const pvy = dirY * spd;
          const pvz = Math.cos(ang) * horizScale * spd;
          const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.68, 12, 10),
            new THREE.MeshStandardMaterial({
              color: 0xd9b36c,
              emissive: 0x92400e,
              emissiveIntensity: 0.85,
              roughness: 0.65,
            })
          );
          mesh.position.copy(startPos);
          this.scene.add(mesh);
          const pid = this.nextLocalEntityId++;
          this.projectiles.set(pid, {
            id: pid,
            mesh,
            ownerId: f.id,
            fruitId: f.fruitId,
            ability: ab,
            pos: startPos.clone(),
            targetPos: startPos.clone(),
            vel: new THREE.Vector3(pvx, pvy, pvz),
            life: Math.max(0.85, ab.range / spd),
            radius: ab.radius,
            damageMult: bonusMult,
            hitDone: false,
            isSandCoffin: true,
            castId,
          });
        }
        this.spawnParticles(startPos, 0xd9b36c, 8, 6, 0.5);
      } else if (ab.effect === 'sand_tornado') {
        const group = this.buildSandTornadoGroup();
        const tPos = new THREE.Vector3(f.pos.x + horizX * 2.2, Math.max(0, f.pos.y - 0.1), f.pos.z + horizZ * 2.2);
        group.position.copy(tPos);
        this.scene.add(group);
        this.sandTornadoes.push({
          mesh: group,
          ownerId: f.id,
          pos: tPos,
          vel: new THREE.Vector3(horizX * 11, 0, horizZ * 11),
          radius: ab.radius,
          life: 3.2,
          tickTimer: 0.05,
          damagePerTick: ab.damage,
          label: `${slot} · ${ab.name}`,
        });
        this.spawnRingEffect(tPos.clone().setY(tPos.y + 0.2), ab.radius * 0.85, 0xfde68a, 0.4);
        this.spawnParticles(tPos.clone().add(new THREE.Vector3(0, 2.0, 0)), 0xd9b36c, 12, 8, 0.7);
        this.shake(0.28);
      } else if (ab.effect === 'deep_sand') {
        const spd = 24;
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(1.05, 14, 12),
          new THREE.MeshStandardMaterial({
            color: 0x78350f,
            emissive: 0xa855f7,
            emissiveIntensity: 1.65,
            roughness: 0.45,
          })
        );
        mesh.position.copy(startPos);
        this.scene.add(mesh);
        this.spawnRingEffect(f.pos.clone().setY(f.pos.y + 0.2), 2.8, 0xa855f7, 0.42);
        this.spawnParticles(startPos, 0xc084fc, 10, 7, 0.65);
        const pid = this.nextLocalEntityId++;
        this.projectiles.set(pid, {
          id: pid,
          mesh,
          ownerId: f.id,
          fruitId: f.fruitId,
          ability: ab,
          pos: startPos.clone(),
          targetPos: startPos.clone(),
          vel: new THREE.Vector3(dirX * spd, dirY * spd, dirZ * spd),
          life: Math.max(0.85, ab.range / spd),
          radius: 1.4,
          damageMult: bonusMult,
          hitDone: false,
          isDeepSandOrb: true,
        });
      } else if (ab.effect === 'ice_wave') {
        const steps = 4;
        const hitSet = new Set<string>();
        this.shake(0.32);
        for (let i = 1; i <= steps; i++) {
          const dist = i * 3.2;
          const wx = f.pos.x + horizX * dist;
          const wz = f.pos.z + horizZ * dist;
          const wp = new THREE.Vector3(wx, 0, wz);
          this.spawnPillarEffect(wp, 1.5 + i * 0.28, 3.0 + i * 0.75, 0x38bdf8, 0.58);
          this.spawnRingEffect(wp, ab.radius + i * 0.25, 0xe0f2fe, 0.45);
          this.spawnParticles(wp.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x7dd3fc, 5, 6, 0.65);
          for (const t of this.fighters.values()) {
            if (t.id === f.id || !t.alive || hitSet.has(t.id)) continue;
            if (Math.hypot(t.pos.x - wx, t.pos.z - wz) <= ab.radius + 1.1 && Math.abs(t.pos.y - f.pos.y) < 4.0) {
              hitSet.add(t.id);
              this.applyLocalDamage(f, t, ab.damage, horizX, horizZ, ab.knockback, 'freeze', ab.statusDuration ?? 1.5, true, bonusMult, bonusTag);
            }
          }
        }
      } else if (ab.effect === 'pull_orb') {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.95, 16, 12),
          new THREE.MeshStandardMaterial({
            color: 0xfef08a,
            emissive: 0xeab308,
            emissiveIntensity: 1.5,
            transparent: true,
            opacity: 0.9,
          })
        );
        mesh.position.copy(startPos);
        this.scene.add(mesh);
        this.pullOrbs.push({
          id: this.nextLocalEntityId++,
          mesh,
          ownerId: f.id,
          fruitId: f.fruitId,
          pos: startPos.clone(),
          vel: new THREE.Vector3(dirX * 13, dirY * 8, dirZ * 13),
          radius: ab.radius,
          life: 1.1,
          maxLife: 1.1,
          damage: ab.damage,
          stunDuration: ab.statusDuration ?? 0.75,
          label: `${slot} · ${ab.name}`,
        });
      } else if (ab.effect === 'charge_beam') {
        this.activeBeams.push({
          ownerId: f.id,
          fruitId: f.fruitId,
          life: 1.25,
          tickTimer: 0,
          range: ab.range,
          radius: ab.radius,
          damagePerTick: ab.damage,
          knockback: ab.knockback,
          label: `${slot} · ${ab.name}`,
        });
      } else if (ab.effect === 'multi_dash_finisher') {
        this.multiDashes.push({
          ownerId: f.id,
          fruitId: f.fruitId,
          dirX: horizX,
          dirZ: horizZ,
          remainingHits: 3,
          stepTimer: 0,
          damage: ab.damage,
          radius: ab.radius,
          knockback: ab.knockback,
          label: `${slot} · ${ab.name}`,
        });
      } else if (ab.effect === 'telegraph_strike') {
        const tx = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
        const tz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
        this.spawnRingEffect(new THREE.Vector3(tx, 0.16, tz), ab.radius, 0xfef08a, 0.58);
        this.spawnPillarEffect(new THREE.Vector3(tx, 0, tz), 0.35, 22, 0xfde047, 0.55);
        this.pendingBlasts.push({
          ownerId: f.id,
          fruitId: f.fruitId,
          x: tx,
          y: 0.2,
          z: tz,
          radius: ab.radius,
          damage: ab.damage,
          knockback: ab.knockback,
          statusEffect: 'none',
          bonusMult,
          bonusTag: 'JUICIO',
          delay: 0.55,
          poolLife: 0,
          poolDamagePerTick: 0,
          label: `${slot} · ${ab.name}`,
          spawnPool: false,
          rootDuration: ab.statusDuration ?? 0.8,
          telegraph: true,
          colorHex: def.hexPrimary,
        });
      } else if (ab.effect === 'charge_sphere') {
        const sx = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
        const sz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
        const finalRadius = 5.0 + cr * 5.5;
        const dmgMult = bonusMult * (0.85 + cr * 0.5);
        const center = new THREE.Vector3(sx, 1.8, sz);
        this.spawnGrowingFireballEffect(center, 0.8, finalRadius * 0.72, 0.65);
        this.spawnRingEffect(new THREE.Vector3(sx, 0.18, sz), finalRadius, 0xfef08a, 0.6);
        this.spawnParticles(center, 0xeab308, 22, 12, 0.9);
        this.shake(0.45);
        if (cr > 0.2) {
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 3.3, 0)),
            `VOLTAJE ${Math.round(cr * 100)}%`,
            '#fde047',
            `${finalRadius.toFixed(1)}m`,
            1.0
          );
        }
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          const d = Math.hypot(t.pos.x - sx, t.pos.z - sz);
          if (d <= finalRadius + 1.0) {
            const len = Math.max(0.01, d);
            const landed = this.applyLocalDamage(
              f,
              t,
              ab.damage,
              (t.pos.x - sx) / len,
              (t.pos.z - sz) / len,
              ab.knockback,
              'none',
              undefined,
              true,
              dmgMult,
              t.isBlocking ? 'SOBRECARGA' : 'ESFERA VOLTAICA'
            );
            if (landed) {
              t.rootTimer = Math.max(t.rootTimer, ab.statusDuration ?? 0.9);
            }
          }
        }
      } else if (ab.effect === 'meteor_rain') {
        const cx = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 3, this.activeMap.halfX - 3);
        const cz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 3, this.activeMap.halfZ - 3);
        const isMagma = f.fruitId === 'magma';
        const count = isMagma ? 5 : 4;
        this.spawnRingEffect(new THREE.Vector3(cx, 0.14, cz), ab.radius, def.hexAccent, 0.7);
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
          const r = i === 0 ? 0 : (0.4 + Math.random() * 0.55) * ab.radius;
          const mx = THREE.MathUtils.clamp(cx + Math.cos(ang) * r, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
          const mz = THREE.MathUtils.clamp(cz + Math.sin(ang) * r, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
          this.spawnRingEffect(new THREE.Vector3(mx, 0.16, mz), isMagma ? 2.8 : 2.5, def.hexPrimary, 0.45 + i * 0.15);
          this.pendingBlasts.push({
            ownerId: f.id,
            fruitId: f.fruitId,
            x: mx,
            y: 0.2,
            z: mz,
            radius: isMagma ? 3.2 : 2.9,
            damage: ab.damage,
            knockback: ab.knockback,
            statusEffect: isMagma ? 'burn' : 'slow',
            statusDuration: isMagma ? 3.5 : 1.3,
            bonusMult,
            bonusTag: isMagma ? 'METEORO' : 'TORMENTA',
            delay: isMagma ? 0.35 + i * 0.22 : 0.2 + i * 0.18,
            poolLife: isMagma ? 4.0 : 0,
            poolDamagePerTick: isMagma ? 280 : 0,
            label: `${slot} · ${ab.name}`,
            spawnPool: isMagma,
            rootDuration: isMagma ? 0 : 0.45,
            telegraph: true,
            colorHex: def.hexPrimary,
          });
        }
      } else if (ab.effect === 'fire_sphere') {
        const sphereCenter = new THREE.Vector3(f.pos.x, f.pos.y + 1.35, f.pos.z);
        this.spawnFireSphereEffect(sphereCenter, ab.radius, def.hexPrimary, 1.15, f.id);
        this.spawnRingEffect(f.pos, ab.radius, def.hexAccent, 0.65);
        this.spawnParticles(sphereCenter, def.hexPrimary, 14, 7.5, 0.72);
        this.shake(0.32);
        const hitRadius = ab.radius + 0.9;
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          const dist = Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z);
          if (dist <= hitRadius && Math.abs(t.pos.y - f.pos.y) < 3.0) {
            const landed = this.applyLocalDamage(
              f,
              t,
              ab.damage,
              0,
              0,
              0,
              ab.statusEffect,
              ab.statusDuration,
              true,
              bonusMult,
              bonusTag
            );
            if (landed) {
              t.rootTimer = Math.max(t.rootTimer, 1.5);
              t.vel.x = 0;
              t.vel.z = 0;
              this.spawnFloatingText(
                t.pos.clone().add(new THREE.Vector3(0, 3.4, 0)),
                '¡INMOVILIZADO!',
                '#f97316',
                '1.5s',
                0.95
              );
            }
          }
        }
      } else if (ab.effect === 'beam') {
        const isLlamaBeam = f.fruitId === 'llama' && slot === 'X';
        const beamThickness = isLlamaBeam ? 2.0 : 0.72;
        const endPos = new THREE.Vector3(
          startPos.x + dirX * ab.range,
          Math.max(0.15, startPos.y + dirY * ab.range),
          startPos.z + dirZ * ab.range
        );
        this.spawnBeamEffect(startPos, endPos, def.hexPrimary, beamThickness);
        if (isLlamaBeam) this.shake(0.32);
        const segX = endPos.x - startPos.x;
        const segY = endPos.y - startPos.y;
        const segZ = endPos.z - startPos.z;
        const segLenSq = Math.max(0.01, segX * segX + segY * segY + segZ * segZ);
        const hitRadius = isLlamaBeam ? ab.radius + 0.9 : ab.radius + 1.25;
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          const ty = t.pos.y + (t.giantTimer > 0 ? 2.2 : 1.45);
          const u = Math.max(
            0,
            Math.min(
              1,
              ((t.pos.x - startPos.x) * segX +
                (ty - startPos.y) * segY +
                (t.pos.z - startPos.z) * segZ) /
                segLenSq
            )
          );
          const cx = startPos.x + segX * u;
          const cy = startPos.y + segY * u;
          const cz = startPos.z + segZ * u;
          if (Math.hypot(t.pos.x - cx, ty - cy, t.pos.z - cz) <= hitRadius) {
            let m = bonusMult;
            let tag = bonusTag;
            if (isLlamaBeam && t.burnTimer > 0) {
              m *= 1.25;
              tag = 'COMBO ÍGNEO';
            }
            if (f.fruitId === 'luz' && Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z) > 11 && !tag) {
              m *= 1.2;
              tag = 'DISTANCIA +20%';
            }
            this.applyLocalDamage(f, t, ab.damage, horizX, horizZ, ab.knockback, ab.statusEffect, ab.statusDuration, slot === 'C' || isLlamaBeam, m, tag);
          }
        }
      } else if (ab.effect === 'pillar' || ab.effect === 'sky_bolt') {
        const strikePos = new THREE.Vector3(f.pos.x + horizX * targetGroundDist, 0, f.pos.z + horizZ * targetGroundDist);
        this.spawnPillarEffect(strikePos, ab.radius * (ab.effect === 'sky_bolt' ? 0.5 : 0.78), ab.effect === 'sky_bolt' ? 22 : 11, def.hexPrimary, 0.42);
        this.spawnRingEffect(strikePos, ab.radius, def.hexAccent, 0.45);
        this.shake(0.34);
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          if (Math.hypot(t.pos.x - strikePos.x, t.pos.z - strikePos.z) <= ab.radius + 1.0) {
            let m = bonusMult;
            let tag = bonusTag;
            if (f.fruitId === 'llama' && slot === 'X' && t.burnTimer > 0) {
              m *= 1.25;
              tag = 'COMBO ÍGNEO';
            }
            if (f.fruitId === 'relampago' && slot === 'C' && t.isBlocking) {
              m *= 1.2;
              tag = 'SOBRECARGA';
            }
            this.applyLocalDamage(f, t, ab.damage, horizX, horizZ, ab.knockback, ab.statusEffect, ab.statusDuration, true, m, tag);
          }
        }
      } else if (ab.effect === 'dash_burst') {
        f.vel.x = horizX * 28;
        f.vel.z = horizZ * 28;
        f.dashTimer = 0.22;
        if (f.fruitId === 'magma') {
          this.spawnPool(f.id, 'magma', f.pos.x, f.pos.z, 2.4, 4.0, 220);
          this.spawnPool(f.id, 'magma', f.pos.x + horizX * 3.0, f.pos.z + horizZ * 3.0, 2.6, 4.0, 220);
          this.spawnPool(f.id, 'magma', f.pos.x + horizX * 6.0, f.pos.z + horizZ * 6.0, 2.8, 4.0, 220);
        }
        const bp = new THREE.Vector3(f.pos.x + horizX * 3.8, 0, f.pos.z + horizZ * 3.8);
        const radius = f.fruitId === 'buda' && f.giantTimer > 0 ? ab.radius * 1.2 : bonusTag ? ab.radius * 1.2 : ab.radius;
        this.spawnRingEffect(bp, radius, def.hexPrimary, 0.45);
        this.spawnParticles(bp.clone().add(new THREE.Vector3(0, 1.3, 0)), def.hexAccent, 14, 9, 0.8);
        this.shake(0.32);
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          const dMin = Math.min(Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z), Math.hypot(t.pos.x - bp.x, t.pos.z - bp.z));
          if (dMin <= radius + 1.0) {
            this.applyLocalDamage(f, t, ab.damage, horizX, horizZ, ab.knockback, ab.statusEffect, ab.statusDuration, true, bonusMult, bonusTag);
          }
        }
      } else if (ab.effect === 'freeze_ring' || ab.effect === 'aoe_slam') {
        const radius = f.fruitId === 'buda' && f.giantTimer > 0 ? ab.radius * 1.2 : ab.radius;
        this.spawnRingEffect(f.pos, radius, def.hexPrimary, 0.48);
        this.spawnPillarEffect(f.pos, radius * 0.42, 5.2, def.hexAccent, 0.34);
        this.shake(0.35);
        if (ab.statusEffect === 'shield') {
          f.shieldTimer = ab.statusDuration ?? 2.5;
          this.spawnFloatingText(f.pos.clone().add(new THREE.Vector3(0, 3, 0)), 'ESCUDO', '#fbbf24');
        }
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          const dist = Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z);
          if (dist <= radius + 1.0) {
            let m = bonusMult;
            let tag = bonusTag;
            if (f.fruitId === 'hielo' && slot === 'C' && (t.slowTimer > 0 || t.freezeTimer > 0)) {
              m *= 1.25;
              tag = 'CRISTAL +25%';
            }
            const len = Math.max(0.01, dist);
            const landed = this.applyLocalDamage(
              f,
              t,
              ab.damage,
              (t.pos.x - f.pos.x) / len,
              (t.pos.z - f.pos.z) / len,
              ab.knockback,
              ab.statusEffect === 'shield' ? 'none' : ab.statusEffect,
              ab.statusDuration,
              true,
              m,
              tag
            );
            if (landed && f.fruitId === 'buda' && slot === 'X') {
              t.rootTimer = Math.max(t.rootTimer, 0.65);
            }
          }
        }
      } else if (ab.effect === 'lava_pool') {
        const px = f.pos.x + horizX * targetGroundDist;
        const pz = f.pos.z + horizZ * targetGroundDist;
        this.spawnPool(f.id, f.fruitId, px, pz, ab.radius, 4.5, Math.round(ab.damage * 0.28));
      } else if (ab.effect === 'giant_buff') {
        f.giantTimer = ab.statusDuration ?? 8.0;
        this.spawnRingEffect(f.pos, ab.radius, def.hexPrimary, 0.55);
        this.spawnFloatingText(f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)), '¡TITÁN!', '#fbbf24', '-30% Daño / M1 7.2m', 1.15);
        this.shake(0.36);
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          const dist = Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z);
          if (dist <= ab.radius + 1.0) {
            const len = Math.max(0.01, dist);
            this.applyLocalDamage(f, t, ab.damage, (t.pos.x - f.pos.x) / len, (t.pos.z - f.pos.z) / len, ab.knockback, 'none', undefined, true);
          }
        }
      } else if (ab.effect === 'blink') {
        const inp = f.isLocal ? this.computeCameraRelativeMove() : { moveX: horizX, moveZ: horizZ };
        const bdx = Math.hypot(inp.moveX, inp.moveZ) > 0.1 ? inp.moveX : horizX;
        const bdz = Math.hypot(inp.moveX, inp.moveZ) > 0.1 ? inp.moveZ : horizZ;
        const blen = Math.max(0.01, Math.hypot(bdx, bdz));
        const blinkTarget = resolveFighterMapCollision(
          this.activeMap,
          f.pos.x + (bdx / blen) * ab.range,
          f.pos.y,
          f.pos.z + (bdz / blen) * ab.range,
          0.72
        );
        this.spawnBeamEffect(
          f.pos.clone().add(new THREE.Vector3(0, 1.4, 0)),
          new THREE.Vector3(blinkTarget.x, Math.max(f.pos.y, blinkTarget.floorY) + 1.4, blinkTarget.z),
          def.hexAccent,
          0.7
        );
        f.pos.x = blinkTarget.x;
        f.pos.z = blinkTarget.z;
        if (f.pos.y < blinkTarget.floorY) f.pos.y = blinkTarget.floorY;
        f.facing = Math.atan2(bdx, bdz);
        if (f.fruitId === 'relampago') {
          f.kineticCharge = Math.min(100, f.kineticCharge + 40);
          this.spawnRingEffect(f.pos.clone().setY(f.pos.y + 0.18), ab.radius, def.hexPrimary, 0.4);
          for (const t of this.fighters.values()) {
            if (t.id === f.id || !t.alive) continue;
            const d = Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z);
            if (d <= ab.radius + 0.8) {
              const len = Math.max(0.01, d);
              const landed = this.applyLocalDamage(
                f,
                t,
                ab.damage,
                (t.pos.x - f.pos.x) / len,
                (t.pos.z - f.pos.z) / len,
                ab.knockback,
                'none',
                undefined,
                false
              );
              if (landed) {
                t.rootTimer = Math.max(t.rootTimer, 1.0);
                this.spawnFloatingText(t.pos.clone().add(new THREE.Vector3(0, 3.2, 0)), '¡ATURDIDO!', '#fde047', '1.0s', 0.9);
              }
            }
          }
        }
        this.spawnParticles(f.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), def.hexPrimary, 10, 7, 0.7);
      } else if (ab.effect === 'flight_dash') {
        if (f.fruitId === 'llama') {
          f.flightTimer = 4.0;
          f.flightMode = 'fire_flight';
          f.flightTrailTimer = 0;
          f.slowTimer = 0;
          f.onGround = false;
          f.vel.y = Math.max(f.vel.y, 8.5);
          this.spawnRingEffect(f.pos, ab.radius, def.hexPrimary, 0.45);
          this.spawnParticles(f.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), def.hexAccent, 12, 7.5, 0.65);
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
            '¡VUELO!',
            '#f97316',
            '4s · VEL. ×2',
            1.05
          );
          soundEngine.dash();
        } else if (f.fruitId === 'hielo') {
          f.skateTimer = 4.0;
          f.flightMode = 'ice_skate';
          f.trailTickTimer = 0;
          f.slowTimer = 0;
          this.spawnRingEffect(f.pos, ab.radius, 0x7dd3fc, 0.45);
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 3.1, 0)),
            '¡PATINAJE!',
            '#38bdf8',
            '4s · Estela glacial',
            1.0
          );
          soundEngine.dash();
        } else if (f.fruitId === 'magma') {
          if (f.awakened) {
            f.flightTimer = 3.2;
            f.flightMode = 'magma_mount';
            f.shieldTimer = Math.max(f.shieldTimer, 3.2);
            f.trailTickTimer = 0;
            f.onGround = false;
            f.vel.y = Math.max(f.vel.y, 7.5);
            this.spawnRingEffect(f.pos, ab.radius * 1.2, def.hexPrimary, 0.5);
            this.spawnFloatingText(
              f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
              '¡MONTURA!',
              '#ea580c',
              'Hiper-armadura',
              1.05
            );
          } else {
            f.magmaFloorTimer = 3.5;
            f.flightMode = 'magma_floor';
            f.shieldTimer = Math.max(f.shieldTimer, 1.8);
            f.trailTickTimer = 0;
            this.spawnPool(f.id, 'magma', f.pos.x, f.pos.z, 2.8, 3.5, 220);
            this.spawnFloatingText(
              f.pos.clone().add(new THREE.Vector3(0, 3.1, 0)),
              '¡PISO MAGMA!',
              '#fb923c',
              '3.5s · Lava al andar',
              1.0
            );
          }
          soundEngine.dash();
        } else if (f.fruitId === 'luz') {
          f.flightTimer = 4.0;
          f.flightMode = 'light_flight';
          f.flightTrailTimer = 0;
          f.onGround = false;
          f.vel.y = Math.max(f.vel.y, 9.0);
          this.spawnRingEffect(f.pos, ab.radius, def.hexPrimary, 0.45);
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
            f.awakened ? '¡VUELO ÁGIL!' : '¡VUELO LUZ!',
            '#fde047',
            f.awakened ? '4s · Mejorado' : '4s · Giro limitado',
            1.05
          );
          soundEngine.dash();
        } else if (f.fruitId === 'arena') {
          f.flightTimer = 4.2;
          f.flightMode = f.awakened ? 'sand_tornado_flight' : 'sand_flight_base';
          f.flightTrailTimer = 0;
          f.onGround = false;
          f.vel.y = Math.max(f.vel.y, 8.2);
          this.spawnRingEffect(f.pos, ab.radius, 0xfde68a, 0.45);
          this.spawnParticles(f.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 0xd9b36c, 12, 7.5, 0.65);
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
            f.awakened ? '¡TORNADO FLIGHT!' : '¡SAND FLIGHT!',
            '#fde68a',
            f.awakened ? '4.2s · Despertado' : '4.2s · Base',
            1.05
          );
          soundEngine.dash();
        } else if (f.fruitId === 'buda') {
          const inp = f.isLocal ? this.computeCameraRelativeMove() : { moveX: horizX, moveZ: horizZ };
          const fdx = Math.hypot(inp.moveX, inp.moveZ) > 0.1 ? inp.moveX : horizX;
          const fdz = Math.hypot(inp.moveX, inp.moveZ) > 0.1 ? inp.moveZ : horizZ;
          const flen = Math.max(0.01, Math.hypot(fdx, fdz));
          const nx = fdx / flen;
          const nz = fdz / flen;
          f.vel.x = nx * 28;
          f.vel.z = nz * 28;
          f.vel.y = 20.5; // boosted jump
          f.onGround = false;
          f.dashTimer = 0.28;
          f.facing = Math.atan2(nx, nz);
          this.spawnRingEffect(f.pos, ab.radius, def.hexPrimary, 0.42);
          let grabbed: FighterEntity | null = null;
          let bestDist = 5.4;
          for (const t of this.fighters.values()) {
            if (t.id === f.id || !t.alive) continue;
            const d = Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z);
            if (d < bestDist) {
              bestDist = d;
              grabbed = t;
            }
          }
          if (grabbed) {
            if (!grabbed.isDummy) {
              const pullPos = resolveFighterMapCollision(
                this.activeMap,
                f.pos.x + nx * 3.0,
                grabbed.pos.y,
                f.pos.z + nz * 3.0,
                0.72
              );
              grabbed.pos.x = pullPos.x;
              grabbed.pos.z = pullPos.z;
            }
            const landed = this.applyLocalDamage(f, grabbed, ab.damage, nx, nz, ab.knockback, 'slow', 1.4, true);
            if (landed) {
              grabbed.rootTimer = Math.max(grabbed.rootTimer, 0.6);
              this.spawnFloatingText(grabbed.pos.clone().add(new THREE.Vector3(0, 3.2, 0)), '¡AZOTE!', '#fbbf24', undefined, 1.0);
            }
          }
        }
      } else if (ab.effect === 'ultimate_barrage') {
        if (f.fruitId === 'llama') {
          let ux = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
          let uz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
          let baseY = 0;

          if (botTarget) {
            ux = THREE.MathUtils.clamp(botTarget.pos.x, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
            uz = THREE.MathUtils.clamp(botTarget.pos.z, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
            baseY = botTarget.pos.y;
          } else {
            let bestEnemy: FighterEntity | null = null;
            let bestDist = 5.5;
            for (const t of this.fighters.values()) {
              if (t.id === f.id || !t.alive) continue;
              if (Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z) > ab.range + 2) continue;
              const dAim = Math.hypot(t.pos.x - ux, t.pos.z - uz);
              if (dAim < bestDist) {
                bestDist = dAim;
                bestEnemy = t;
              }
            }
            if (bestEnemy) {
              ux = bestEnemy.pos.x;
              uz = bestEnemy.pos.z;
              baseY = bestEnemy.pos.y;
            }
          }

          const orbY = baseY + 4.0;
          this.spawnGrowingFireballEffect(new THREE.Vector3(ux, orbY, uz), 0.5, ab.radius, 0.9);
          this.pendingBlasts.push({
            ownerId: f.id,
            fruitId: 'llama',
            x: ux,
            y: orbY,
            z: uz,
            radius: ab.radius,
            damage: ab.damage,
            knockback: ab.knockback,
            statusEffect: 'burn',
            statusDuration: ab.statusDuration ?? 4.8,
            bonusMult,
            bonusTag: bonusTag ?? 'SOL DESTRUCTOR',
            delay: 0.55,
            poolLife: 4.5,
            poolDamagePerTick: 320,
            label: `${slot} · ${ab.name}`,
            spawnPool: true,
          });
        } else if (f.fruitId === 'luz') {
          const ux = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 3, this.activeMap.halfX - 3);
          const uz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 3, this.activeMap.halfZ - 3);
          this.spawnRingEffect(new THREE.Vector3(ux, 0.16, uz), ab.radius, 0xfde047, 1.15);
          this.shake(0.32);
          for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2;
            const r = i === 0 ? 0 : (0.35 + Math.random() * 0.55) * ab.radius;
            const bx = THREE.MathUtils.clamp(ux + Math.cos(ang) * r, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
            const bz = THREE.MathUtils.clamp(uz + Math.sin(ang) * r, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
            this.pendingBlasts.push({
              ownerId: f.id,
              fruitId: 'luz',
              x: bx,
              y: 0.2,
              z: bz,
              radius: 3.1,
              damage: ab.damage,
              knockback: ab.knockback,
              statusEffect: 'slow',
              statusDuration: ab.statusDuration ?? 2.4,
              bonusMult: !f.onGround ? bonusMult * 1.25 : bonusMult,
              bonusTag: !f.onGround ? 'SOLAR +25%' : 'LLUVIA LUZ',
              delay: 0.28 + i * 0.14,
              poolLife: 0,
              poolDamagePerTick: 0,
              label: `${slot} · ${ab.name}`,
              spawnPool: false,
              telegraph: true,
              colorHex: 0xfde047,
            });
          }
        } else {
          // Hielo V: wide AoE freeze + cuts dashes
          const ux = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
          const uz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
          const upos = new THREE.Vector3(ux, 0, uz);
          this.spawnPillarEffect(upos, ab.radius * 0.72, 24, def.hexPrimary, 0.5);
          this.spawnRingEffect(upos, ab.radius, def.hexAccent, 0.55);
          this.spawnParticles(upos.clone().add(new THREE.Vector3(0, 2.2, 0)), def.hexPrimary, 20, 12, 0.95);
          this.shake(0.5);
          for (const t of this.fighters.values()) {
            if (t.id === f.id || !t.alive) continue;
            const d = Math.hypot(t.pos.x - ux, t.pos.z - uz);
            if (d <= ab.radius + 1.1) {
              const len = Math.max(0.01, d);
              const landed = this.applyLocalDamage(
                f,
                t,
                ab.damage,
                (t.pos.x - ux) / len,
                (t.pos.z - uz) / len,
                ab.knockback,
                ab.statusEffect,
                ab.statusDuration,
                true,
                bonusMult,
                bonusTag ?? 'DEFINITIVA'
              );
              if (landed && f.fruitId === 'hielo') {
                t.dashTimer = 0;
                t.dashCooldown = Math.max(t.dashCooldown, 2.5);
                t.flashStepCooldown = Math.max(t.flashStepCooldown, 2.5);
                this.spawnFloatingText(
                  t.pos.clone().add(new THREE.Vector3(0, 3.6, 0)),
                  '¡DASH CORTADO!',
                  '#38bdf8',
                  '2.5s',
                  0.95
                );
              }
            }
          }
        }
      }
    }
    this.activeDamageLabel = '';
  }

  private applyLocalDamage(
    attacker: FighterEntity,
    defender: FighterEntity,
    rawDamage: number,
    kbX: number,
    kbZ: number,
    kbForce: number,
    statusEffect?: FruitAbility['statusEffect'],
    statusDuration?: number,
    heavy = false,
    extraMult = 1.0,
    extraTag?: string,
    burnTickDamage?: number,
    opts?: { breakGuard?: boolean; breakHaki?: boolean; launchUp?: boolean }
  ): boolean {
    if (this.phase !== 'playing' || !defender.alive) return false;

    // Haki de Visión: dodges non-ultimate incoming attacks while active
    const bypassesHaki = rawDamage >= 4000;
    let hakiBrokenTag: string | undefined;
    if (!defender.isDummy && defender.hakiActive && opts?.breakHaki) {
      defender.hakiActive = false;
      defender.hakiDodges = Math.max(0, defender.hakiDodges - 1);
      if (defender.hakiDodges <= 0) defender.hakiRechargeTimer = HAKI_RECHARGE_SEC;
      hakiBrokenTag = 'ROMPE-INSTINTO';
      this.spawnParticles(defender.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), 0xfde68a, 9, 8, 0.6);
      this.spawnFloatingText(
        defender.pos.clone().add(new THREE.Vector3(0, 3.45, 0)),
        '¡ROMPE-INSTINTO!',
        '#fde047',
        `Haki ${defender.hakiDodges}/${HAKI_MAX_DODGES}`,
        1.05
      );
    } else if (
      !defender.isDummy &&
      defender.hakiActive &&
      defender.hakiDodges > 0 &&
      defender.freezeTimer <= 0 &&
      !bypassesHaki
    ) {
      defender.hakiDodges -= 1;
      if (defender.hakiDodges <= 0) {
        defender.hakiActive = false;
        defender.hakiRechargeTimer = HAKI_RECHARGE_SEC;
      }
      soundEngine.dash();
      this.spawnParticles(defender.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 0x38bdf8, 7, 7, 0.55);
      this.spawnFloatingText(
        defender.pos.clone().add(new THREE.Vector3(0, 3.0, 0)),
        '¡ESQUIVADO!',
        '#38bdf8',
        `Haki ${defender.hakiDodges}/${HAKI_MAX_DODGES}`,
        1.0
      );
      return false;
    }

    attacker.comboCount += 1;
    attacker.comboResetTimer = 3.5;
    attacker.maxCombo = Math.max(attacker.maxCombo, attacker.comboCount);
    const drMult = getComboDrMultiplier(attacker.comboCount);
    const elem = getElementalMultiplier(attacker.fruitId, defender.fruitId);

    let defFactor = defender.defenseMult;
    if (defender.fruitId === 'buda' && defender.hp < defender.maxHp * 0.5) defFactor *= 0.88;
    if (defender.giantTimer > 0) defFactor *= 0.7;
    if (defender.shieldTimer > 0) defFactor *= 0.65;

    let blocked = defender.isBlocking && defender.freezeTimer <= 0;
    let pierceTag: string | undefined = hakiBrokenTag;
    if (blocked) {
      if (opts?.breakGuard) {
        blocked = false;
        pierceTag = 'ROMPE-GUARDIA';
        soundEngine.hit(true);
      } else if (attacker.fruitId === 'relampago' && attacker.kineticCharge >= 100) {
        defFactor *= 0.7;
        attacker.kineticCharge = 0;
        pierceTag = 'ROMPE-ESCUDO';
        soundEngine.block();
      } else {
        defFactor *= 0.4;
        soundEngine.block();
      }
    } else {
      soundEngine.hit(heavy);
    }

    if (defender.fruitId === 'arena' && defender.wetTimer > 0) {
      defFactor *= 1.25;
      if (!pierceTag) pierceTag = 'AGUA +25%';
    }

    const total = Math.max(MIN_DAMAGE, Math.round(rawDamage * attacker.attackMult * elem.multiplier * drMult * defFactor * extraMult));
    if (defender.isDummy) {
      defender.hp = defender.maxHp;
      this.recordDummyHit(attacker.fruitId, total, this.activeDamageLabel || 'Ataque');
    } else {
      defender.hp = Math.max(0, defender.hp - total);
    }
    attacker.damageDealt += total;
    defender.hitFlashTimer = 0.14;
    const hasMagmaArmor = defender.flightTimer > 0 && defender.flightMode === 'magma_mount';
    if (defender.isLocal && !defender.isDummy && defender.hp > 0 && total > 0 && !hasMagmaArmor) {
      this.releaseAllHeldSkills();
    }
    if (
      !defender.isDummy &&
      heavy &&
      !blocked &&
      defender.flightTimer > 0 &&
      defender.flightMode === 'light_flight'
    ) {
      defender.flightTimer = 0;
      defender.flightMode = 'none';
      this.spawnFloatingText(
        defender.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
        '¡VUELO ROTO!',
        '#fde047',
        undefined,
        0.9
      );
    }

    if (!defender.isDummy) {
      const kbScale = (blocked ? 0.35 : 1.0) * (defender.fruitId === 'buda' ? 0.6 : 1.0) * (defender.giantTimer > 0 ? 0.65 : 1.0);
      defender.vel.x += kbX * kbForce * kbScale;
      defender.vel.z += kbZ * kbForce * kbScale;
      if (opts?.launchUp) {
        defender.vel.y = Math.max(defender.vel.y, 12.5);
        defender.onGround = false;
        this.shake(0.32);
      } else if (heavy && !blocked) {
        defender.vel.y = Math.max(defender.vel.y, 4.8);
        defender.onGround = false;
        this.shake(0.3);
      }
    } else if (heavy && !blocked) {
      this.shake(0.2);
    }

    if (!blocked) {
      if (statusEffect === 'burn' && statusDuration) {
        const wasBurning = defender.burnTimer > 0;
        defender.burnTimer = Math.max(defender.burnTimer, statusDuration);
        defender.burnSourceId = attacker.id;
        defender.burnTickDamage = burnTickDamage ?? BURN_TICK_DAMAGE;
        if (!wasBurning) {
          defender.burnTickTimer = defender.burnTickDamage === 100 ? 0.95 : 0.65;
        }
      } else if (statusEffect === 'slow' && statusDuration) {
        defender.slowTimer = Math.max(defender.slowTimer, statusDuration);
      } else if (statusEffect === 'freeze' && statusDuration) {
        if (defender.fruitId === 'llama') {
          this.spawnFloatingText(defender.pos.clone().add(new THREE.Vector3(0, 3.4, 0)), 'INMUNE', '#fb923c', 'SIN CONGELACIÓN', 0.85);
        } else {
          defender.freezeTimer = Math.max(defender.freezeTimer, statusDuration);
        }
      }
      if (attacker.fruitId === 'hielo') {
        if (defender.fruitId === 'arena') {
          defender.wetTimer = Math.max(defender.wetTimer, 3.0);
        }
        if (defender.fruitId === 'llama') {
          defender.frostStacks = 0;
          this.spawnFloatingText(defender.pos.clone().add(new THREE.Vector3(0, 3.4, 0)), 'INMUNE', '#fb923c', 'SIN CONGELACIÓN', 0.85);
        } else {
          defender.frostStacks += 1;
          defender.frostStackTimer = 4.0;
          if (defender.frostStacks >= 2) {
            defender.frostStacks = 0;
            defender.freezeTimer = Math.max(defender.freezeTimer, 1.4);
            this.spawnFloatingText(defender.pos.clone().add(new THREE.Vector3(0, 3.4, 0)), '¡CONGELADO!', '#38bdf8');
          }
        }
      }
    }

    if (!defender.isDummy && defender.fruitId === 'magma' && defender.hp > 0 && defender.hp <= defender.maxHp * 0.35 && defender.shieldTimer <= 0) {
      defender.shieldTimer = 2.2;
    }

    this.spawnParticles(defender.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), blocked ? 0xbae6fd : FRUITS[attacker.fruitId].hexPrimary, heavy ? 10 : 5, 7, heavy ? 0.72 : 0.5);
    this.spawnFloatingText(
      defender.pos.clone().add(new THREE.Vector3(0, 2.8, 0)),
      `-${total}`,
      blocked ? '#7dd3fc' : extraTag || elem.label === 'EFECTIVO' ? '#fde047' : '#ffffff',
      pierceTag || extraTag || (blocked ? 'BLOQUEO' : elem.label || (attacker.comboCount >= 3 ? `DR ${Math.round(drMult * 100)}%` : undefined)),
      heavy ? 1.2 : 1.0
    );

    if (!defender.isDummy && defender.hp <= 0) {
      defender.alive = false;
      defender.rig.root.visible = false;
      attacker.kills += 1;
      this.spawnParticles(defender.pos.clone().add(new THREE.Vector3(0, 1.6, 0)), 0xfacc15, 18, 9, 0.8);
      this.showAnnouncement(`${defender.name} eliminado`, 1.4);
      this.checkPracticeVictory();
    }
    return !blocked;
  }

  private checkPracticeVictory(): void {
    if (this.isDevPractice) return;
    const alive = Array.from(this.fighters.values()).filter((f) => f.alive);
    if (alive.length <= 1) {
      this.finishPracticeMatch(alive[0] || null);
    }
  }

  private finishPracticeMatch(winner: FighterEntity | null): void {
    if (this.phase !== 'playing') return;
    this.phase = 'victory';
    soundEngine.victory();

    const standings = Array.from(this.fighters.values())
      .sort((a, b) => (a.alive !== b.alive ? (a.alive ? -1 : 1) : b.kills - a.kills || b.damageDealt - a.damageDealt))
      .map((f) => ({
        id: f.id,
        name: f.name,
        fruitId: f.fruitId,
        isBot: f.isBot,
        hp: Math.round(f.hp),
        damageDealt: Math.round(f.damageDealt),
        kills: f.kills,
        maxCombo: f.maxCombo,
      }));

    this.emitHud();
    this.callbacks.onMatchEnd({
      winnerId: winner ? winner.id : 'draw',
      winnerName: winner ? winner.name : 'Empate',
      standings,
      durationSec: this.matchElapsed,
    });
  }

  private updatePracticeSimulation(dt: number): void {
    this.matchElapsed += dt;
    if (this.isDevPractice) {
      this.timerSec = this.matchElapsed;
    } else {
      this.timerSec -= dt;
      if (this.timerSec <= 0) {
        this.timerSec = 0;
        const alive = Array.from(this.fighters.values()).filter((f) => f.alive);
        alive.sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp || b.damageDealt - a.damageDealt);
        this.finishPracticeMatch(alive[0] || null);
        return;
      }
    }

    for (const f of this.fighters.values()) {
      if (!f.alive) continue;
      f.cooldowns.Z = Math.max(0, f.cooldowns.Z - dt);
      f.cooldowns.X = Math.max(0, f.cooldowns.X - dt);
      f.cooldowns.C = Math.max(0, f.cooldowns.C - dt);
      f.cooldowns.V = Math.max(0, f.cooldowns.V - dt);
      f.cooldowns.B = Math.max(0, f.cooldowns.B - dt);
      f.dashCooldown = Math.max(0, f.dashCooldown - dt);
      f.dashTimer = Math.max(0, f.dashTimer - dt);
      f.flashStepCooldown = Math.max(0, f.flashStepCooldown - dt);
      if (!f.hakiActive && f.hakiDodges < HAKI_MAX_DODGES) {
        f.hakiRechargeTimer -= dt;
        if (f.hakiRechargeTimer <= 0) {
          f.hakiDodges += 1;
          f.hakiRechargeTimer = HAKI_RECHARGE_SEC;
        }
      }
      f.meleeCooldown = Math.max(0, f.meleeCooldown - dt);
      f.attackAnimTimer = Math.max(0, f.attackAnimTimer - dt);
      f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
      f.slowTimer = Math.max(0, f.slowTimer - dt);
      f.freezeTimer = Math.max(0, f.freezeTimer - dt);
      if (f.fruitId === 'llama') {
        f.freezeTimer = 0;
        f.frostStacks = 0;
      }
      f.rootTimer = Math.max(0, f.rootTimer - dt);
      f.flightTimer = Math.max(0, f.flightTimer - dt);
      f.skateTimer = Math.max(0, f.skateTimer - dt);
      f.magmaFloorTimer = Math.max(0, f.magmaFloorTimer - dt);
      f.wetTimer = Math.max(0, f.wetTimer - dt);
      if (
        f.fruitId === 'arena' &&
        (Math.abs(f.pos.x) >= this.activeMap.halfX - 1.2 ||
          Math.abs(f.pos.z) >= this.activeMap.halfZ - 1.2 ||
          f.pos.y < -0.1)
      ) {
        f.wetTimer = Math.max(f.wetTimer, 1.0);
      }
      if (f.flightTimer <= 0 && f.skateTimer <= 0 && f.magmaFloorTimer <= 0) {
        f.flightMode = 'none';
      }
      if (f.fruitId === 'relampago' && f.lightningOrbs < LIGHTNING_MAX_ORBS) {
        f.lightningOrbRechargeTimer -= dt;
        if (f.lightningOrbRechargeTimer <= 0) {
          f.lightningOrbs += 1;
          f.lightningOrbRechargeTimer = LIGHTNING_ORB_RECHARGE_SEC;
        }
      }
      f.shieldTimer = Math.max(0, f.shieldTimer - dt);
      f.giantTimer = Math.max(0, f.giantTimer - dt);
      if (f.frostStackTimer > 0) {
        f.frostStackTimer -= dt;
        if (f.frostStackTimer <= 0) f.frostStacks = 0;
      }
      if (f.comboResetTimer > 0) {
        f.comboResetTimer -= dt;
        if (f.comboResetTimer <= 0) f.comboCount = 0;
      }

      if (f.burnTimer > 0) {
        f.burnTimer -= dt;
        f.burnTickTimer -= dt;
        if (f.burnTickTimer <= 0) {
          const burnDmg = f.burnTickDamage ?? BURN_TICK_DAMAGE;
          f.burnTickTimer = burnDmg === 100 ? 0.95 : 0.65;
          const src = f.burnSourceId ? this.fighters.get(f.burnSourceId) : undefined;
          if (f.isDummy) {
            if (src) {
              src.damageDealt += burnDmg;
              this.recordDummyHit(src.fruitId, burnDmg, 'Quemadura');
            }
            f.hp = f.maxHp;
          } else {
            f.hp = Math.max(0, f.hp - burnDmg);
            f.hitFlashTimer = Math.max(f.hitFlashTimer, 0.08);
            if (src) src.damageDealt += burnDmg;
            const hasMagmaArmor = f.flightTimer > 0 && f.flightMode === 'magma_mount';
            if (f.isLocal && f.hp > 0 && !hasMagmaArmor) {
              this.releaseAllHeldSkills();
            }
          }
          this.spawnFloatingText(
            f.pos.clone().add(new THREE.Vector3(0, 2.5, 0)),
            `-${burnDmg}`,
            '#fb923c',
            'QUEMADURA',
            0.8
          );
          if (!f.isDummy && f.hp <= 0) {
            f.alive = false;
            f.rig.root.visible = false;
            if (src) src.kills += 1;
            this.checkPracticeVictory();
          }
        }
      }

      if (f.isDummy) {
        f.vel.set(0, 0, 0);
        f.isBlocking = false;
        f.hp = f.maxHp;
        f.energy = f.maxEnergy;
        f.onGround = true;
        continue;
      }

      let moveX = 0;
      let moveZ = 0;
      if (f.isLocal) {
        const inp = this.computeCameraRelativeMove();
        moveX = inp.moveX;
        moveZ = inp.moveZ;
        f.isBlocking = inp.block && f.freezeTimer <= 0 && f.energy >= BLOCK_MIN_ENERGY;
      } else {
        const opp = this.getNearestEnemy(f);
        if (opp) {
          const dx = opp.pos.x - f.pos.x;
          const dz = opp.pos.z - f.pos.z;
          const dist = Math.hypot(dx, dz);
          f.aiDecisionTimer -= dt;
          if (f.aiDecisionTimer <= 0) {
            const diff = this.config.cpuDifficulty;
            f.aiDecisionTimer = diff === 'dificil' ? 0.18 : diff === 'normal' ? 0.3 : 0.48;
            f.aiWantsBlock = false;
            const ideal = f.fruitId === 'buda' ? 3.5 : f.fruitId === 'luz' ? 12 : 7.5;
            let mx = dist > ideal + 2 ? dx / Math.max(0.1, dist) : dist < ideal - 2 ? -dx / Math.max(0.1, dist) : 0;
            let mz = dist > ideal + 2 ? dz / Math.max(0.1, dist) : dist < ideal - 2 ? -dz / Math.max(0.1, dist) : 0;
            const s = Math.sin(this.elapsed * 1.2 + f.slot) * 0.55;
            mx += (-dz / Math.max(0.1, dist)) * s;
            mz += (dx / Math.max(0.1, dist)) * s;
            f.aiMoveVec.set(mx, mz);

            if (dist < 3.6 && Math.random() < 0.7) {
              this.executeLocalAction(f, 'melee');
            } else if (Math.random() < (diff === 'dificil' ? 0.72 : diff === 'normal' ? 0.45 : 0.25)) {
              const def = FRUITS[f.fruitId];
              if (f.cooldowns.V <= 0 && f.energy >= def.abilities.V.energyCost && dist < 20) {
                this.executeLocalAction(f, 'skill', 'V');
              } else if (f.cooldowns.C <= 0 && f.energy >= def.abilities.C.energyCost && dist < 17) {
                this.executeLocalAction(f, 'skill', 'C');
              } else if (f.cooldowns.X <= 0 && f.energy >= def.abilities.X.energyCost && dist < 15) {
                this.executeLocalAction(f, 'skill', 'X');
              } else if (f.cooldowns.Z <= 0 && f.energy >= def.abilities.Z.energyCost && dist < 24) {
                this.executeLocalAction(f, 'skill', 'Z');
              } else if (
                f.cooldowns.B <= 0 &&
                f.energy >= def.abilities.B.energyCost &&
                dist > 11 &&
                (f.fruitId !== 'relampago' || f.lightningOrbs > 0)
              ) {
                this.executeLocalAction(f, 'skill', 'B');
              }
            }
          }
          moveX = f.aiMoveVec.x;
          moveZ = f.aiMoveVec.y;
          f.isBlocking = f.aiWantsBlock && f.energy >= BLOCK_MIN_ENERGY;
        }
      }

      if (f.isBlocking) {
        f.energy = Math.max(0, f.energy - dt * BLOCK_ENERGY_DRAIN_PER_SEC);
      }

      f.regenTickTimer -= dt;
      if (f.regenTickTimer <= 0) {
        f.regenTickTimer += REGEN_INTERVAL;
        if (f.hp < f.maxHp) {
          f.hp = Math.min(f.maxHp, f.hp + HP_REGEN_AMOUNT);
        }
        if (!f.isBlocking && f.energy < f.maxEnergy) {
          f.energy = Math.min(f.maxEnergy, f.energy + ENERGY_REGEN_AMOUNT);
        }
      }

      const isRooted = f.rootTimer > 0;
      const isFlying = f.flightTimer > 0;
      const isSkating = f.skateTimer > 0;
      const isMagmaFloor = f.magmaFloorTimer > 0;
      const isAirHold = f.isLocal && !f.onGround && this.isLocalHoldingReadySkill(f);
      if (isAirHold) {
        f.vel.x = 0;
        f.vel.z = 0;
        f.facing = this.camYaw + Math.PI;
      } else if (f.freezeTimer <= 0 && !isRooted) {
        const len = Math.hypot(moveX, moveZ);
        if (len > 0.05) {
          f.facing = Math.atan2(moveX, moveZ);
          if (f.fruitId === 'relampago') f.kineticCharge = Math.min(100, f.kineticCharge + dt * 22);
        }
        const flySpeedMult =
          f.flightMode === 'light_flight'
            ? 2.1
            : f.flightMode === 'sand_tornado_flight'
            ? 1.75
            : f.flightMode === 'magma_mount'
            ? 1.45
            : f.flightMode === 'sand_flight_base'
            ? 1.3
            : 2.0;
        const spdMod =
          (f.slowTimer > 0 ? 0.62 : 1.0) *
          (f.fruitId === 'arena' && f.wetTimer > 0 ? 0.8 : 1.0) *
          (f.isBlocking ? 0.48 : 1.0) *
          (isFlying ? flySpeedMult : isSkating ? 1.55 : isMagmaFloor ? 1.2 : 1.0);
        const turnDamp =
          isFlying && f.flightMode === 'light_flight'
            ? f.awakened
              ? 14
              : 3.2
            : isFlying && f.flightMode === 'sand_tornado_flight'
            ? 10
            : isFlying && f.flightMode === 'sand_flight_base'
            ? 4.5
            : isSkating
            ? 6.5
            : f.onGround
            ? 12
            : 8;
        if (f.dashTimer <= 0) {
          f.vel.x = THREE.MathUtils.damp(f.vel.x, moveX * f.moveSpeed * spdMod, turnDamp, dt);
          f.vel.z = THREE.MathUtils.damp(f.vel.z, moveZ * f.moveSpeed * spdMod, turnDamp, dt);
        }
      } else if (isRooted) {
        f.vel.x = 0;
        f.vel.z = 0;
      }

      if (isSkating) {
        f.trailTickTimer -= dt;
        if (f.trailTickTimer <= 0) {
          f.trailTickTimer = 0.28;
          this.spawnPool(f.id, 'hielo', f.pos.x, f.pos.z, 2.2, 2.4, 0);
        }
      } else if (isMagmaFloor) {
        f.trailTickTimer -= dt;
        if (f.trailTickTimer <= 0) {
          f.trailTickTimer = 0.36;
          this.spawnPool(f.id, 'magma', f.pos.x, f.pos.z, 2.3, 3.2, 200);
        }
      }

      const prevX = f.pos.x + f.vel.x * dt;
      const prevZ = f.pos.z + f.vel.z * dt;
      const colRes = resolveFighterMapCollision(
        this.activeMap,
        prevX,
        f.pos.y,
        prevZ,
        f.giantTimer > 0 ? 1.15 : 0.72
      );
      const blockedHoriz = Math.hypot(colRes.x - prevX, colRes.z - prevZ) > 0.08;
      f.pos.x = colRes.x;
      f.pos.z = colRes.z;
      if (f.isBot && blockedHoriz && f.onGround && !isRooted) {
        f.vel.y = JUMP_VEL;
        f.onGround = false;
      }

      if (isAirHold) {
        f.vel.y = 0;
        f.onGround = false;
      } else if (isFlying) {
        let targetVy = 0;
        if (f.isLocal) {
          const up = this.keys.has('Space') ? 1 : 0;
          const down = this.keys.has('ControlLeft') || this.keys.has('ControlRight') ? 1 : 0;
          targetVy = (up - down) * 11;
        }
        f.vel.y = THREE.MathUtils.damp(f.vel.y, targetVy, 8, dt);
        f.pos.y += f.vel.y * dt;
        if (f.pos.y > 22) {
          f.pos.y = 22;
          f.vel.y = Math.min(0, f.vel.y);
        }
        f.onGround = false;
        f.flightTrailTimer -= dt;
        if (f.flightTrailTimer <= 0) {
          f.flightTrailTimer = 0.07;
          this.spawnParticles(f.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), FRUITS[f.fruitId].hexPrimary, 2, 2.5, 0.48);
        }
      } else {
        f.vel.y -= GRAVITY * dt;
        f.pos.y += f.vel.y * dt;
      }

      if (f.pos.y <= colRes.floorY) {
        f.pos.y = colRes.floorY;
        f.vel.y = 0;
        f.onGround = !isFlying;
        f.jumpsRemaining = f.maxJumps;
        f.jumpCooldown = 0;
      } else {
        if (f.pos.y > colRes.floorY + 0.08) {
          f.onGround = false;
        }
        if (f.vel.y > 0) {
          f.jumpCooldown = Math.max(0.01, f.jumpCooldown - dt);
        } else {
          f.jumpCooldown = 0;
        }
      }
      f.jumpReady =
        !isRooted &&
        (isFlying ||
          (f.jumpsRemaining > 0 &&
            f.energy >= JUMP_ENERGY_COST &&
            f.vel.y <= 0 &&
            f.jumpCooldown <= 0));
    }

    // Update projectiles in practice mode
    for (const [id, p] of this.projectiles) {
      const owner = this.fighters.get(p.ownerId);
      if (p.delay && p.delay > 0) {
        p.delay -= dt;
        if (p.delay <= 0) {
          if (owner && owner.alive) {
            const spd = Math.max(0.1, Math.hypot(p.vel.x, p.vel.z));
            p.pos.set(owner.pos.x + (p.vel.x / spd) * 1.4, owner.pos.y + 1.55, owner.pos.z + (p.vel.z / spd) * 1.4);
            p.mesh.position.copy(p.pos);
            soundEngine.castSkill(p.fruitId);
          }
          p.mesh.visible = true;
        }
        continue;
      }

      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.isSandBlade) {
        p.mesh.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
        if (Math.random() < 0.6) {
          this.spawnParticles(p.pos, 0xfde68a, 1, 3, 0.35);
        }
      } else if (p.isDeepSandOrb) {
        p.mesh.rotation.y += dt * 6;
        const pulse = 1.0 + Math.sin(this.elapsed * 22) * 0.16;
        p.mesh.scale.setScalar(pulse);
        if (Math.random() < 0.65) {
          this.spawnParticles(p.pos, Math.random() < 0.6 ? 0xa855f7 : 0xc084fc, 1, 4, 0.4);
        }
      } else {
        p.mesh.rotation.x += dt * 7;
        p.mesh.rotation.y += dt * 5;
      }
      let directHitId: string | null = null;
      if (owner && p.ability) {
        for (const opp of this.fighters.values()) {
          if (opp.id === p.ownerId || !opp.alive) continue;
          if (Math.hypot(opp.pos.x - p.pos.x, opp.pos.z - p.pos.z) <= p.radius + 0.95 && Math.abs(opp.pos.y + 1.4 - p.pos.y) < 2.5) {
            if (p.isSandCoffin) {
              const castKey = p.castId ?? p.id;
              const alreadyTrapped = this.sandCoffins.some((c) => c.targetId === opp.id);
              if (!this.coffinCastHits.has(castKey) && !alreadyTrapped) {
                this.coffinCastHits.add(castKey);
                const sphereGroup = this.buildSandCoffinGroup();
                sphereGroup.position.set(opp.pos.x, opp.pos.y + 1.5, opp.pos.z);
                this.scene.add(sphereGroup);
                this.sandCoffins.push({
                  mesh: sphereGroup,
                  ownerId: owner.id,
                  targetId: opp.id,
                  baseY: opp.pos.y,
                  life: 3.0,
                  maxLife: 3.0,
                  damage: p.ability.damage,
                  knockback: p.ability.knockback,
                  label: `${p.ability.slot} · ${p.ability.name}`,
                });
                if (!owner.isDummy) {
                  owner.rootTimer = Math.max(owner.rootTimer, 0.65);
                  this.spawnFloatingText(
                    owner.pos.clone().add(new THREE.Vector3(0, 3.2, 0)),
                    'SELF-LAG 0.65s',
                    '#fde68a',
                    'Balance Sand Coffin',
                    0.85
                  );
                }
                this.spawnFloatingText(
                  opp.pos.clone().add(new THREE.Vector3(0, 3.4, 0)),
                  '¡ATRAPADO!',
                  '#d9b36c',
                  'Sand Coffin 3s',
                  1.05
                );
              }
              directHitId = opp.id;
              p.hitDone = true;
              break;
            }
            if (p.isDeepSandOrb) {
              directHitId = opp.id;
              p.hitDone = true;
              break;
            }
            const spd = Math.max(0.1, Math.hypot(p.vel.x, p.vel.z));
            let m = p.damageMult;
            let tag: string | undefined;
            if (p.isIceDragon && (opp.slowTimer > 0 || opp.freezeTimer > 0)) {
              m *= 1.25;
              tag = 'CRISTAL +25%';
            } else if (p.isLightCharged && Math.hypot(opp.pos.x - owner.pos.x, opp.pos.z - owner.pos.z) > 11) {
              m *= 1.2;
              tag = 'DISTANCIA +20%';
            }
            this.activeDamageLabel = `${p.ability.slot} · ${p.ability.name}`;
            const landed = this.applyLocalDamage(
              owner,
              opp,
              p.ability.damage,
              p.vel.x / spd,
              p.vel.z / spd,
              p.ability.knockback,
              p.ability.statusEffect,
              p.ability.statusDuration,
              p.ability.slot === 'C' || Boolean(p.isLightCharged || p.isSandBlade),
              m,
              tag,
              p.burnTickDamage,
              p.isSandBlade
                ? { breakGuard: p.breaksGuard, breakHaki: p.breaksHaki, launchUp: p.launchUp }
                : undefined
            );
            if (p.isSandBlade) {
              p.breaksGuard = false;
              p.breaksHaki = false;
            }
            if (landed && p.stunDuration) {
              opp.rootTimer = Math.max(opp.rootTimer, p.stunDuration);
            }
            this.activeDamageLabel = '';
            directHitId = opp.id;
            p.hitDone = true;
            break;
          }
        }
      }
      const hitWall = isPointInsideMapCollider(this.activeMap, p.pos.x, p.pos.y, p.pos.z, Math.max(0.2, p.radius * 0.4));
      if (p.hitDone || hitWall || p.life <= 0 || (p.pos.y <= 0.12 && p.vel.y < 0)) {
        if (p.isDeepSandOrb && p.ability) {
          this.pendingBlasts.push({
            ownerId: p.ownerId,
            fruitId: p.fruitId,
            x: p.pos.x,
            y: Math.max(0.5, p.pos.y),
            z: p.pos.z,
            radius: p.ability.radius,
            damage: p.ability.damage,
            knockback: p.ability.knockback,
            statusEffect: 'slow',
            statusDuration: 2.5,
            bonusMult: p.damageMult,
            bonusTag: 'DEEP SAND',
            delay: 0.01,
            poolLife: 0,
            poolDamagePerTick: 0,
            label: `${p.ability.slot} · ${p.ability.name}`,
            spawnPool: false,
            telegraph: true,
            colorHex: 0xa855f7,
            isDeepSand: true,
          });
        } else if (!p.isSandCoffin) {
          if (p.spawnPoolRadius) {
            this.spawnPool(p.ownerId, p.fruitId, p.pos.x, p.pos.z, p.spawnPoolRadius, p.isMagmaFist ? 4.4 : 3.8, p.isMagmaFist ? 320 : 210);
          }
          if (p.explodeRadius) {
            this.spawnRingEffect(new THREE.Vector3(p.pos.x, Math.max(0.15, p.pos.y - 0.3), p.pos.z), p.explodeRadius, FRUITS[p.fruitId].hexAccent, 0.35);
            this.spawnParticles(p.pos, FRUITS[p.fruitId].hexPrimary, 10, 7.5, 0.6);
            if (owner && p.ability) {
              for (const opp of this.fighters.values()) {
                if (opp.id === p.ownerId || opp.id === directHitId || !opp.alive) continue;
                const d = Math.hypot(opp.pos.x - p.pos.x, opp.pos.z - p.pos.z);
                if (d <= p.explodeRadius + 0.8 && Math.abs(opp.pos.y + 1.4 - p.pos.y) < 2.8) {
                  const len = Math.max(0.01, d);
                  const m =
                    p.isIceDragon && (opp.slowTimer > 0 || opp.freezeTimer > 0)
                      ? p.damageMult * 1.25
                      : p.damageMult;
                  const tag =
                    p.isIceDragon && (opp.slowTimer > 0 || opp.freezeTimer > 0)
                      ? 'CRISTAL +25%'
                      : undefined;
                  this.activeDamageLabel = `${p.ability.slot} · ${p.ability.name}`;
                  this.applyLocalDamage(
                    owner,
                    opp,
                    p.ability.damage,
                    (opp.pos.x - p.pos.x) / len,
                    (opp.pos.z - p.pos.z) / len,
                    p.ability.knockback,
                    p.ability.statusEffect,
                    p.ability.statusDuration,
                    Boolean(p.isIceDragon || p.isMagmaFist),
                    m,
                    tag,
                    p.burnTickDamage
                  );
                  this.activeDamageLabel = '';
                }
              }
            }
          } else {
            this.spawnParticles(p.pos, FRUITS[p.fruitId].hexPrimary, 5, 5, 0.5);
          }
        }
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.projectiles.delete(id);
      }
    }

    // Update Sand Coffins (Arena X)
    for (let i = this.sandCoffins.length - 1; i >= 0; i--) {
      const c = this.sandCoffins[i];
      c.life -= dt;
      const target = this.fighters.get(c.targetId);
      const owner = this.fighters.get(c.ownerId);
      if (!target || !target.alive) {
        this.disposeTransientMesh(c.mesh);
        this.sandCoffins.splice(i, 1);
        continue;
      }
      const prog = 1 - Math.max(0, c.life / c.maxLife);
      const liftY = c.baseY + Math.sin(Math.min(1, prog * 1.15) * Math.PI * 0.5) * 4.0;
      if (!target.isDummy) {
        target.pos.y = liftY;
        target.vel.set(0, 0, 0);
        target.rootTimer = Math.max(target.rootTimer, 0.2);
        target.onGround = false;
      }
      c.mesh.position.set(target.pos.x, target.pos.y + 1.5, target.pos.z);
      c.mesh.rotation.y += dt * 4.2;
      c.mesh.rotation.x += dt * 1.6;
      if (Math.random() < 0.35) {
        this.spawnParticles(c.mesh.position, 0xd9b36c, 1, 3.5, 0.35);
      }
      if (c.life <= 0) {
        const expPos = c.mesh.position.clone();
        this.spawnRingEffect(expPos.clone().setY(Math.max(0.2, expPos.y - 1.0)), 4.6, 0xfde68a, 0.45);
        this.spawnParticles(expPos, 0xd9b36c, 18, 10, 0.78);
        this.shake(0.38);
        if (owner) {
          this.activeDamageLabel = c.label;
          for (const opp of this.fighters.values()) {
            if (opp.id === c.ownerId || !opp.alive) continue;
            const d = Math.hypot(opp.pos.x - expPos.x, opp.pos.z - expPos.z);
            if (d <= 4.8 && Math.abs(opp.pos.y + 1.4 - expPos.y) < 4.5) {
              const len = Math.max(0.01, d);
              this.applyLocalDamage(
                owner,
                opp,
                c.damage,
                (opp.pos.x - expPos.x) / len,
                (opp.pos.z - expPos.z) / len,
                c.knockback,
                'slow',
                1.8,
                true
              );
            }
          }
          this.activeDamageLabel = '';
        }
        this.disposeTransientMesh(c.mesh);
        this.sandCoffins.splice(i, 1);
      }
    }

    // Update Sandstorms (Arena C - advancing conical tornado, usable mid-air)
    for (let i = this.sandTornadoes.length - 1; i >= 0; i--) {
      const t = this.sandTornadoes[i];
      t.life -= dt;
      t.tickTimer -= dt;
      t.pos.addScaledVector(t.vel, dt);
      t.mesh.position.copy(t.pos);
      t.mesh.rotation.y += dt * 7.5;
      if (Math.random() < 0.5) {
        this.spawnParticles(t.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.5, 1.5 + Math.random() * 4.5, (Math.random() - 0.5) * 2.5)), 0xfde68a, 1, 4, 0.42);
      }
      if (t.tickTimer <= 0) {
        t.tickTimer = 0.42;
        const owner = this.fighters.get(t.ownerId);
        if (owner) {
          this.activeDamageLabel = t.label;
          for (const opp of this.fighters.values()) {
            if (opp.id === t.ownerId || !opp.alive) continue;
            const d = Math.hypot(opp.pos.x - t.pos.x, opp.pos.z - t.pos.z);
            if (d <= t.radius && Math.abs(opp.pos.y - t.pos.y) < 7.5) {
              const len = Math.max(0.01, d);
              const landed = this.applyLocalDamage(
                owner,
                opp,
                t.damagePerTick,
                (opp.pos.x - t.pos.x) / len,
                (opp.pos.z - t.pos.z) / len,
                3.5,
                'slow',
                1.0,
                false
              );
              if (landed && !opp.isDummy) {
                opp.rootTimer = Math.max(opp.rootTimer, 0.45);
                opp.vel.y = Math.max(opp.vel.y, 4.2);
                opp.onGround = false;
              }
            }
          }
          this.activeDamageLabel = '';
        }
      }
      const hitWall = isPointInsideMapCollider(this.activeMap, t.pos.x, t.pos.y + 1.5, t.pos.z, 1.0);
      if (t.life <= 0 || hitWall) {
        this.spawnParticles(t.pos.clone().add(new THREE.Vector3(0, 2.5, 0)), 0xd9b36c, 12, 8, 0.65);
        this.disposeTransientMesh(t.mesh);
        this.sandTornadoes.splice(i, 1);
      }
    }

    // Update pulling lightning orbs (Rayo Z)
    for (let i = this.pullOrbs.length - 1; i >= 0; i--) {
      const orb = this.pullOrbs[i];
      orb.life -= dt;
      orb.pos.addScaledVector(orb.vel, dt);
      orb.vel.multiplyScalar(Math.max(0, 1 - dt * 2.2));
      orb.pos.y = Math.max(1.2, orb.pos.y);
      orb.mesh.position.copy(orb.pos);
      const pulse = 1.0 + Math.sin(this.elapsed * 18) * 0.14;
      orb.mesh.scale.setScalar(pulse);
      for (const t of this.fighters.values()) {
        if (t.id === orb.ownerId || !t.alive || t.isDummy) continue;
        const dx = orb.pos.x - t.pos.x;
        const dz = orb.pos.z - t.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.6 && d <= orb.radius + 1.5) {
          t.vel.x += (dx / d) * 26 * dt;
          t.vel.z += (dz / d) * 26 * dt;
        }
      }
      if (orb.life <= 0) {
        this.pullOrbs.splice(i, 1);
        this.scene.remove(orb.mesh);
        orb.mesh.geometry.dispose();
        (orb.mesh.material as THREE.Material).dispose();
        this.spawnRingEffect(new THREE.Vector3(orb.pos.x, 0.18, orb.pos.z), orb.radius, 0xfef08a, 0.45);
        this.spawnParticles(orb.pos, 0xeab308, 16, 10, 0.72);
        this.shake(0.32);
        const owner = this.fighters.get(orb.ownerId);
        if (owner) {
          this.activeDamageLabel = orb.label;
          for (const t of this.fighters.values()) {
            if (t.id === orb.ownerId || !t.alive) continue;
            const d = Math.hypot(t.pos.x - orb.pos.x, t.pos.z - orb.pos.z);
            if (d <= orb.radius + 0.8) {
              const len = Math.max(0.01, d);
              const landed = this.applyLocalDamage(
                owner,
                t,
                orb.damage,
                (t.pos.x - orb.pos.x) / len,
                (t.pos.z - orb.pos.z) / len,
                8,
                'slow',
                orb.stunDuration,
                true
              );
              if (landed) t.rootTimer = Math.max(t.rootTimer, orb.stunDuration);
            }
          }
          this.activeDamageLabel = '';
        }
      }
    }

    // Update continuous light beams (Luz X)
    for (let i = this.activeBeams.length - 1; i >= 0; i--) {
      const bm = this.activeBeams[i];
      const owner = this.fighters.get(bm.ownerId);
      bm.life -= dt;
      bm.tickTimer -= dt;
      if (!owner || !owner.alive || owner.freezeTimer > 0 || bm.life <= 0) {
        this.activeBeams.splice(i, 1);
        continue;
      }
      if (bm.tickTimer <= 0) {
        bm.tickTimer = 0.22;
        const startPos = new THREE.Vector3(owner.pos.x, owner.pos.y + 1.55, owner.pos.z);
        let dirX = Math.sin(owner.facing);
        let dirY = 0;
        let dirZ = Math.cos(owner.facing);
        if (owner.isLocal) {
          const aim = this.computeCenterAim();
          const dx = aim.x - startPos.x;
          const dy = aim.y - startPos.y;
          const dz = aim.z - startPos.z;
          const d3 = Math.max(0.1, Math.hypot(dx, dy, dz));
          dirX = dx / d3;
          dirY = dy / d3;
          dirZ = dz / d3;
          owner.facing = Math.atan2(dirX, dirZ);
        } else {
          const opp = this.getNearestEnemy(owner);
          if (opp) {
            const dx = opp.pos.x - startPos.x;
            const dy = opp.pos.y + 1.4 - startPos.y;
            const dz = opp.pos.z - startPos.z;
            const d3 = Math.max(0.1, Math.hypot(dx, dy, dz));
            dirX = dx / d3;
            dirY = dy / d3;
            dirZ = dz / d3;
          }
        }
        const endPos = new THREE.Vector3(
          startPos.x + dirX * bm.range,
          Math.max(0.2, startPos.y + dirY * bm.range),
          startPos.z + dirZ * bm.range
        );
        this.spawnBeamEffect(startPos, endPos, 0xfde047, 0.72);
        const segX = endPos.x - startPos.x;
        const segY = endPos.y - startPos.y;
        const segZ = endPos.z - startPos.z;
        const segLenSq = Math.max(0.01, segX * segX + segY * segY + segZ * segZ);
        this.activeDamageLabel = bm.label;
        for (const t of this.fighters.values()) {
          if (t.id === owner.id || !t.alive) continue;
          const ty = t.pos.y + (t.giantTimer > 0 ? 2.2 : 1.45);
          const u = Math.max(
            0,
            Math.min(
              1,
              ((t.pos.x - startPos.x) * segX +
                (ty - startPos.y) * segY +
                (t.pos.z - startPos.z) * segZ) /
                segLenSq
            )
          );
          const cx = startPos.x + segX * u;
          const cy = startPos.y + segY * u;
          const cz = startPos.z + segZ * u;
          if (Math.hypot(t.pos.x - cx, ty - cy, t.pos.z - cz) <= bm.radius + 1.2) {
            const dist = Math.hypot(t.pos.x - owner.pos.x, t.pos.z - owner.pos.z);
            const bonus = !owner.onGround || dist > 11 ? 1.2 : 1.0;
            this.applyLocalDamage(owner, t, bm.damagePerTick, dirX, dirZ, bm.knockback, 'none', undefined, false, bonus);
          }
        }
        this.activeDamageLabel = '';
      }
    }

    // Update multi-hit dash finishers (Luz C)
    for (let i = this.multiDashes.length - 1; i >= 0; i--) {
      const md = this.multiDashes[i];
      const owner = this.fighters.get(md.ownerId);
      if (!owner || !owner.alive || owner.freezeTimer > 0) {
        this.multiDashes.splice(i, 1);
        continue;
      }
      md.stepTimer -= dt;
      if (md.stepTimer <= 0) {
        md.stepTimer = 0.16;
        const isFinal = md.remainingHits <= 1;
        owner.vel.x = md.dirX * (isFinal ? 18 : 34);
        owner.vel.z = md.dirZ * (isFinal ? 18 : 34);
        owner.dashTimer = 0.14;
        const r = isFinal ? md.radius * 1.45 : md.radius;
        this.spawnRingEffect(owner.pos.clone().setY(owner.pos.y + 0.2), r, isFinal ? 0xffffff : 0xfde047, 0.32);
        this.spawnParticles(owner.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), 0xfde047, isFinal ? 16 : 7, isFinal ? 10 : 6, isFinal ? 0.8 : 0.5);
        this.activeDamageLabel = md.label;
        for (const t of this.fighters.values()) {
          if (t.id === owner.id || !t.alive) continue;
          if (Math.hypot(t.pos.x - owner.pos.x, t.pos.z - owner.pos.z) <= r + 1.0) {
            this.applyLocalDamage(
              owner,
              t,
              isFinal ? Math.round(md.damage * 1.45) : md.damage,
              md.dirX,
              md.dirZ,
              isFinal ? md.knockback : 5,
              isFinal ? 'slow' : 'none',
              isFinal ? 1.8 : undefined,
              isFinal,
              !owner.onGround ? 1.2 : 1.0,
              isFinal ? 'REMATE LUZ' : undefined
            );
          }
        }
        this.activeDamageLabel = '';
        md.remainingHits -= 1;
        if (md.remainingHits <= 0) {
          this.multiDashes.splice(i, 1);
        }
      }
    }

    // Update delayed blasts (Fire V, Magma V meteors, Rayo X/C, Luz V)
    for (let i = this.pendingBlasts.length - 1; i >= 0; i--) {
      const b = this.pendingBlasts[i];
      b.delay -= dt;
      if (b.delay <= 0) {
        this.pendingBlasts.splice(i, 1);
        const owner = this.fighters.get(b.ownerId);
        const def = FRUITS[b.fruitId];
        const blastPos = new THREE.Vector3(b.x, b.y, b.z);
        const color = b.colorHex ?? def.hexPrimary;
        if (b.telegraph) {
          this.spawnPillarEffect(new THREE.Vector3(b.x, 0, b.z), b.radius * 0.55, 22, color, 0.38);
        }
        if (b.isDeepSand) {
          this.spawnRingEffect(new THREE.Vector3(b.x, 0.25, b.z), b.radius * 1.2, 0xc084fc, 0.6);
          this.spawnRingEffect(new THREE.Vector3(b.x, 1.4, b.z), b.radius * 0.88, 0xd9b36c, 0.52);
          this.spawnParticles(blastPos, 0xa855f7, 18, 12, 0.95);
          this.spawnParticles(blastPos, 0x92400e, 14, 10, 0.88);
          this.shake(0.55);
        } else {
          this.spawnRingEffect(new THREE.Vector3(b.x, 0.14, b.z), b.radius * 1.15, def.hexAccent, 0.5);
          this.spawnParticles(blastPos, color, 16, 10, 0.85);
          this.shake(0.38);
        }

        if (b.spawnPool !== false && b.poolLife > 0) {
          this.spawnPool(b.ownerId, b.fruitId, b.x, b.z, b.radius, b.poolLife, b.poolDamagePerTick);
        }

        if (owner) {
          this.activeDamageLabel = b.label;
          for (const t of this.fighters.values()) {
            if (t.id === b.ownerId || !t.alive) continue;
            const d = Math.hypot(t.pos.x - b.x, t.pos.z - b.z);
            if (d <= b.radius + 1.2 && Math.abs(t.pos.y + 1.4 - b.y) < b.radius + 4.5) {
              const len = Math.max(0.01, d);
              let m = b.bonusMult;
              let tag = b.bonusTag;
              if (b.fruitId === 'relampago' && b.bonusTag === 'JUICIO' && t.isBlocking) {
                m *= 1.2;
                tag = 'SOBRECARGA';
              }
              const landed = this.applyLocalDamage(
                owner,
                t,
                b.damage,
                (t.pos.x - b.x) / len,
                (t.pos.z - b.z) / len,
                b.knockback,
                b.statusEffect,
                b.statusDuration,
                true,
                m,
                tag
              );
              if (landed && b.rootDuration && b.rootDuration > 0) {
                t.rootTimer = Math.max(t.rootTimer, b.rootDuration);
              }
            }
          }
          this.activeDamageLabel = '';
        }
      }
    }

    // Update pools in practice mode
    for (const [id, h] of this.pools) {
      h.life -= dt;
      h.tickTimer -= dt;
      (h.mesh.material as THREE.MeshStandardMaterial).opacity = Math.min(
        h.fruitId === 'hielo' ? 0.62 : 0.85,
        h.life * 0.6
      );
      if (h.tickTimer <= 0) {
        h.tickTimer = h.fruitId === 'hielo' ? 0.35 : 0.55;
        const owner = this.fighters.get(h.ownerId);
        if (owner) {
          this.activeDamageLabel =
            h.fruitId === 'hielo'
              ? 'Estela Helada'
              : h.fruitId === 'llama'
              ? 'Fuego en el Suelo'
              : 'Charco de Lava';
          for (const opp of this.fighters.values()) {
            if (opp.id === h.ownerId || !opp.alive) continue;
            const d = Math.hypot(opp.pos.x - h.pos.x, opp.pos.z - h.pos.z);
            if (d <= h.radius && opp.pos.y < 1.2) {
              if (h.fruitId === 'hielo') {
                opp.slowTimer = Math.max(opp.slowTimer, 1.2);
                if (opp.fruitId === 'arena') {
                  opp.wetTimer = Math.max(opp.wetTimer, 2.0);
                }
              } else {
                const len = Math.max(0.01, d);
                this.applyLocalDamage(owner, opp, h.damagePerTick, (opp.pos.x - h.pos.x) / len, (opp.pos.z - h.pos.z) / len, 3.2, 'burn', 2.0, false);
              }
            }
          }
          this.activeDamageLabel = '';
        }
      }
      if (h.life <= 0) {
        this.scene.remove(h.mesh);
        h.mesh.geometry.dispose();
        (h.mesh.material as THREE.Material).dispose();
        this.pools.delete(id);
      }
    }
  }

  private buildHakiXrayGroup(): THREE.Group {
    const g = new THREE.Group();
    const addPart = (
      geo: THREE.BoxGeometry,
      edgeGeo: THREE.EdgesGeometry,
      x: number,
      y: number,
      z: number
    ) => {
      const m = new THREE.Mesh(geo, this.hakiFillMat);
      m.position.set(x, y, z);
      m.renderOrder = 998;
      g.add(m);
      const l = new THREE.LineSegments(edgeGeo, this.hakiEdgeMat);
      l.position.set(x, y, z);
      l.renderOrder = 999;
      g.add(l);
    };
    addPart(this.hakiHeadGeo, this.hakiHeadEdges, 0, 2.52, 0);
    addPart(this.hakiBodyGeo, this.hakiBodyEdges, 0, 1.56, 0);
    addPart(this.hakiLimbGeo, this.hakiLimbEdges, -0.68, 1.56, 0);
    addPart(this.hakiLimbGeo, this.hakiLimbEdges, 0.68, 1.56, 0);
    addPart(this.hakiLimbGeo, this.hakiLimbEdges, -0.24, 0.52, 0);
    addPart(this.hakiLimbGeo, this.hakiLimbEdges, 0.24, 0.52, 0);
    return g;
  }

  private buildSandLegSwirlGroup(): THREE.Group {
    const g = new THREE.Group();
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.82,
      roughness: 0.6,
    });
    const radii = [0.55, 0.78, 1.0];
    const heights = [0.18, 0.55, 0.92];
    for (let i = 0; i < radii.length; i++) {
      const torus = new THREE.Mesh(new THREE.TorusGeometry(radii[i], 0.09, 6, 14), ringMat);
      torus.rotation.x = Math.PI * 0.5 + (i % 2 === 0 ? 0.14 : -0.14);
      torus.position.y = heights[i];
      g.add(torus);
    }
    const speckMat = new THREE.MeshStandardMaterial({ color: 0xd9b36c, roughness: 0.8 });
    const speckGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const m = new THREE.Mesh(speckGeo, speckMat);
      m.position.set(Math.cos(a) * 0.85, 0.25 + (i % 3) * 0.32, Math.sin(a) * 0.85);
      g.add(m);
    }
    return g;
  }

  private buildSandCoffinGroup(): THREE.Group {
    const g = new THREE.Group();
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.75, 14, 12),
      new THREE.MeshStandardMaterial({
        color: 0xd9b36c,
        emissive: 0x92400e,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.78,
        roughness: 0.85,
      })
    );
    g.add(sphere);
    const chunkMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.75 });
    const chunkGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const m = new THREE.Mesh(chunkGeo, chunkMat);
      m.position.set(Math.cos(a) * 2.15, (i % 2 === 0 ? 0.65 : -0.65), Math.sin(a) * 2.15);
      g.add(m);
    }
    return g;
  }

  private buildSandTornadoGroup(): THREE.Group {
    const g = new THREE.Group();
    const ringCount = 5;
    for (let i = 0; i < ringCount; i++) {
      const r = 0.9 + i * 0.68;
      const y = 0.6 + i * 1.45;
      const mat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0xd9b36c : 0xfde68a,
        emissive: 0x92400e,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.78 - i * 0.06,
        roughness: 0.8,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.24 + i * 0.04, 6, 14), mat);
      ring.rotation.x = Math.PI * 0.5 + (i % 2 === 0 ? 0.12 : -0.12);
      ring.position.y = y;
      g.add(ring);
    }
    return g;
  }

  private animateRigsAndProjectiles(dt: number): void {
    const localFighter = this.getLocalFighter();
    const localHakiVision = this.phase === 'playing' && Boolean(localFighter?.hakiActive);
    for (const f of this.fighters.values()) {
      if (this.config.mode === 'online' && this.phase === 'playing') {
        f.pos.x = THREE.MathUtils.damp(f.pos.x, f.targetPos.x, 16, dt);
        f.pos.y = THREE.MathUtils.damp(f.pos.y, f.targetPos.y, 16, dt);
        f.pos.z = THREE.MathUtils.damp(f.pos.z, f.targetPos.z, 16, dt);
        let df = f.targetFacing - f.facing;
        while (df > Math.PI) df -= Math.PI * 2;
        while (df < -Math.PI) df += Math.PI * 2;
        f.facing += df * Math.min(1, dt * 16);
      }

      f.rig.root.position.set(f.pos.x, 0, f.pos.z);
      f.rig.bodyPivot.position.y = f.pos.y;
      f.rig.bodyPivot.rotation.y = f.facing;

      const targetScale = f.giantTimer > 0 ? 1.62 : 1.0;
      const sc = THREE.MathUtils.damp(f.rig.bodyPivot.scale.x, targetScale, 8, dt);
      f.rig.bodyPivot.scale.setScalar(sc);

      const hSpeed = Math.hypot(f.vel.x, f.vel.z);
      if (this.phase === 'playing' && hSpeed > 0.6 && f.pos.y < 0.2) {
        f.walkCycle += dt * hSpeed * 1.15;
        const swing = Math.sin(f.walkCycle) * 0.62;
        f.rig.leftLeg.rotation.x = swing;
        f.rig.rightLeg.rotation.x = -swing;
        f.rig.leftArm.rotation.x = -swing * 0.8;
        f.rig.rightArm.rotation.x = f.attackAnimTimer > 0 ? -1.75 : swing * 0.8;
      } else {
        const idle = Math.sin(this.elapsed * 2.8 + f.slot * 1.3) * 0.08;
        f.rig.leftLeg.rotation.x = THREE.MathUtils.damp(f.rig.leftLeg.rotation.x, 0, 10, dt);
        f.rig.rightLeg.rotation.x = THREE.MathUtils.damp(f.rig.rightLeg.rotation.x, 0, 10, dt);
        f.rig.leftArm.rotation.x = THREE.MathUtils.damp(f.rig.leftArm.rotation.x, f.isBlocking ? -1.1 : idle, 12, dt);
        f.rig.rightArm.rotation.x = THREE.MathUtils.damp(f.rig.rightArm.rotation.x, f.attackAnimTimer > 0 ? -1.9 : f.isBlocking ? -1.1 : -idle, 14, dt);
      }

      f.rig.auraOrbs.rotation.y += dt * 1.9;
      f.rig.auraOrbs.position.y = 1.9 + Math.sin(this.elapsed * 3.1 + f.slot) * 0.14;
      f.rig.auraRing.rotation.z += dt * (f.hakiActive ? 2.4 : f.flightTimer > 0 || f.skateTimer > 0 ? 2.8 : 0.8);
      f.rig.auraRing.scale.setScalar(
        f.hakiActive ? 1.42 : f.flightMode === 'magma_mount' ? 1.65 : f.skateTimer > 0 || f.magmaFloorTimer > 0 ? 1.32 : f.flightTimer > 0 ? 1.25 : 1.0
      );
      f.rig.shieldDome.visible = f.isBlocking || f.shieldTimer > 0 || f.hakiActive;
      f.rig.iceCage.visible = f.freezeTimer > 0;
      const showSandSwirl =
        f.alive &&
        f.flightTimer > 0 &&
        (f.flightMode === 'sand_tornado_flight' || f.flightMode === 'sand_flight_base');
      f.sandLegSwirl.visible = showSandSwirl;
      if (showSandSwirl) {
        f.sandLegSwirl.rotation.y += dt * (f.flightMode === 'sand_tornado_flight' ? 14 : 7);
        f.sandLegSwirl.scale.setScalar(f.flightMode === 'sand_tornado_flight' ? 1.15 : 0.88);
      }
      f.hakiXray.visible = localHakiVision && !f.isLocal && f.alive;
      f.rig.contactShadow.scale.setScalar(Math.max(0.45, 1.0 - f.pos.y * 0.06) * sc);
      f.rig.fruitMats.trim.emissiveIntensity = f.hitFlashTimer > 0 ? 1.8 : 0.22;
    }

    if (this.config.mode === 'online') {
      for (const p of this.projectiles.values()) {
        p.pos.lerp(p.targetPos, Math.min(1, dt * 18));
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.x += dt * 7;
        p.mesh.rotation.y += dt * 5;
      }
    }
  }

  private updateParticlesAndTransients(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      pt.vel.y -= 18 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      if (pt.mesh.position.y < 0.15) {
        pt.mesh.position.y = 0.15;
        pt.vel.y *= -0.3;
      }
      const ratio = 1 - pt.life / pt.maxLife;
      pt.mesh.scale.setScalar(Math.max(0.01, pt.scale0 * ratio));
      if (pt.life >= pt.maxLife) {
        this.scene.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.transients.length - 1; i >= 0; i--) {
      const tr = this.transients[i];
      tr.life += dt;
      const t = Math.min(1, tr.life / tr.maxLife);
      let opacity = Math.max(0, 1 - t);
      if (tr.kind === 'ring') {
        tr.mesh.scale.setScalar(0.25 + t * 1.15);
      } else if (tr.kind === 'pillar') {
        tr.mesh.scale.set(1 - t * 0.55, 1, 1 - t * 0.55);
      } else if (tr.kind === 'sphere') {
        if (tr.followId) {
          const owner = this.fighters.get(tr.followId);
          if (owner && owner.alive) {
            tr.mesh.position.set(owner.pos.x, owner.pos.y + 1.35, owner.pos.z);
          }
        }
        const popIn = t < 0.14 ? 0.25 + (t / 0.14) * 0.75 : 1.0 + Math.sin(t * Math.PI * 6) * 0.05;
        tr.mesh.scale.setScalar(popIn);
        opacity = t < 0.72 ? 0.62 : Math.max(0, 0.62 * (1 - (t - 0.72) / 0.28));
      } else if (tr.kind === 'grow_burst') {
        const s0 = tr.startScale ?? 0.2;
        if (t < 0.62) {
          const gt = t / 0.62;
          tr.mesh.scale.setScalar(s0 + (1.0 - s0) * (gt * gt));
          opacity = 0.85;
        } else {
          const bt = (t - 0.62) / 0.38;
          tr.mesh.scale.setScalar(1.0 + bt * 0.24);
          opacity = Math.max(0, 0.85 * (1 - bt));
        }
      }

      if (tr.kind === 'sphere' || tr.kind === 'grow_burst') {
        tr.mesh.traverse((child) => {
          const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (mat && 'opacity' in mat) mat.opacity = opacity;
        });
      } else {
        const mat = (tr.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        if (mat && 'opacity' in mat) mat.opacity = opacity;
      }

      if (tr.life >= tr.maxLife) {
        this.disposeTransientMesh(tr.mesh);
        this.transients.splice(i, 1);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      ft.worldPos.y += dt * 1.9;
      if (ft.age >= ft.maxAge) this.floatingTexts.splice(i, 1);
    }
  }

  private updateCameraAndEnvironment(dt: number): void {
    this.textures.water.offset.x += dt * 0.045;
    this.textures.water.offset.y += dt * 0.028;

    for (const c of this.arena.clouds) {
      c.position.x += dt * 0.9;
      if (c.position.x > 60) c.position.x = -60;
    }
    for (const isl of this.arena.floatingIslands) {
      isl.group.position.y = isl.baseY + Math.sin(this.elapsed * 0.8 + isl.phase) * 0.7;
    }

    if (this.phase === 'playing') {
      if (this.keys.has('ArrowLeft')) this.camYaw += dt * 2.1;
      if (this.keys.has('ArrowRight')) this.camYaw -= dt * 2.1;
      if (this.keys.has('ArrowUp')) this.camPitch = THREE.MathUtils.clamp(this.camPitch + dt * 1.1, -0.22, 1.18);
      if (this.keys.has('ArrowDown')) this.camPitch = THREE.MathUtils.clamp(this.camPitch - dt * 1.1, -0.22, 1.18);
    }

    if (this.phase === 'menu' || this.phase === 'lobby') {
      const angle = Math.sin(this.elapsed * 0.18) * 0.46;
      const distX = Math.max(42, this.activeMap.halfX + 12);
      const distZ = Math.max(38, this.activeMap.halfZ + 14);
      _camPos.set(Math.sin(angle) * distX, 17.5, Math.cos(angle) * distZ);
      _camTarget.set(0, 2.0, -1);
    } else {
      const local = this.getLocalFighter();
      const focus = local && local.alive
        ? local
        : Array.from(this.fighters.values()).find((f) => f.alive) || local;

      if (focus) {
        // Subtle right-shoulder offset so the player's own head doesn't block the centered crosshair
        _camRight.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
        _camTarget
          .set(focus.pos.x, focus.pos.y + 2.35, focus.pos.z)
          .addScaledVector(_camRight, 0.9);
        const horizDist = Math.cos(this.camPitch) * this.camDist;
        const vertDist = Math.sin(this.camPitch) * this.camDist;
        _camPos.set(
          _camTarget.x + Math.sin(this.camYaw) * horizDist,
          Math.max(1.25, _camTarget.y + vertDist),
          _camTarget.z + Math.cos(this.camYaw) * horizDist
        );
      } else {
        _camPos.set(0, 14, 24);
        _camTarget.set(0, 1.5, 0);
      }
    }

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camPos.x, 8, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camPos.y, 8, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camPos.z, 8, dt);

    if (this.shakeIntensity > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.7;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.2);
    }

    this.camera.lookAt(_camTarget);
  }

  private emitHud(): void {
    const fightersOut: FighterHudState[] = [];
    let aliveCount = 0;
    const localEnt = this.getLocalFighter();

    for (const f of this.fighters.values()) {
      if (f.alive) aliveCount += 1;

      _proj.set(f.pos.x, f.pos.y + (f.giantTimer > 0 ? 4.8 : 3.55), f.pos.z).project(this.camera);
      const onScreen = _proj.z < 1 && _proj.x > -1.05 && _proj.x < 1.05 && _proj.y > -1.05 && _proj.y < 1.05;
      const distanceM = localEnt
        ? Math.round(Math.hypot(f.pos.x - localEnt.pos.x, f.pos.y - localEnt.pos.y, f.pos.z - localEnt.pos.z))
        : undefined;

      const charge = this.getActiveChargeInfo(f);
      let conditionChargeLabel: string | null = null;
      if (f.fruitId === 'arena' && f.wetTimer > 0) conditionChargeLabel = 'Penalización Agua +25%';
      else if (f.flightMode === 'sand_tornado_flight' && f.flightTimer > 0) conditionChargeLabel = `Tornado Flight ${f.flightTimer.toFixed(1)}s`;
      else if (f.flightMode === 'sand_flight_base' && f.flightTimer > 0) conditionChargeLabel = `Sand Flight ${f.flightTimer.toFixed(1)}s`;
      else if (f.flightMode === 'magma_mount' && f.flightTimer > 0) conditionChargeLabel = `Montura ${f.flightTimer.toFixed(1)}s`;
      else if (f.flightMode === 'magma_floor' && f.magmaFloorTimer > 0) conditionChargeLabel = `Piso Magma ${f.magmaFloorTimer.toFixed(1)}s`;
      else if (f.skateTimer > 0) conditionChargeLabel = `Patinaje ${f.skateTimer.toFixed(1)}s`;
      else if (f.flightMode === 'light_flight' && f.flightTimer > 0) conditionChargeLabel = `Vuelo Luz ${f.flightTimer.toFixed(1)}s`;
      else if (f.fruitId === 'llama' && f.flightTimer > 0) conditionChargeLabel = `Vuelo ${f.flightTimer.toFixed(1)}s`;
      else if (f.fruitId === 'relampago') conditionChargeLabel = `Orbes ${f.lightningOrbs}/${LIGHTNING_MAX_ORBS}${f.kineticCharge >= 15 ? ` · ${Math.round(f.kineticCharge)}%` : ''}`;
      else if (f.fruitId === 'luz' && !f.onGround) conditionChargeLabel = 'Bono Aéreo +20%';
      else if (f.fruitId === 'buda' && f.hp < f.maxHp * 0.5) conditionChargeLabel = 'Defensa +12%';

      fightersOut.push({
        id: f.id,
        slot: f.slot,
        name: f.name,
        fruitId: f.fruitId,
        isBot: f.isBot,
        isDummy: f.isDummy,
        isLocal: f.isLocal,
        alive: f.alive,
        hp: Math.round(f.hp),
        maxHp: f.maxHp,
        energy: Math.round(f.energy),
        maxEnergy: f.maxEnergy,
        cooldowns: { ...f.cooldowns },
        dashCooldown: f.dashCooldown,
        flashStepCooldown: f.flashStepCooldown,
        hakiActive: f.hakiActive,
        hakiDodges: f.hakiDodges,
        hakiMaxDodges: HAKI_MAX_DODGES,
        jumpsRemaining: f.jumpsRemaining,
        maxJumps: f.maxJumps,
        jumpCooldown: f.jumpCooldown,
        jumpReady: f.jumpReady,
        comboCount: f.comboCount,
        comboDrPct: Math.round(getComboDrMultiplier(Math.max(1, f.comboCount)) * 100),
        damageDealt: Math.round(f.damageDealt),
        kills: f.kills,
        activeStatus:
          f.freezeTimer > 0
            ? 'Congelado'
            : f.rootTimer > 0
            ? 'Inmovilizado'
            : f.flightMode === 'magma_mount' && f.flightTimer > 0
            ? 'Montura Magma'
            : f.skateTimer > 0
            ? 'Patinaje'
            : f.magmaFloorTimer > 0
            ? 'Piso Magma'
            : f.flightTimer > 0
            ? 'Vuelo'
            : f.isLocal && !f.onGround && this.isLocalHoldingReadySkill(f)
            ? 'Levitando'
            : f.giantTimer > 0
            ? 'Titán'
            : f.shieldTimer > 0
            ? 'Escudo'
            : f.burnTimer > 0
            ? 'Quemadura'
            : f.slowTimer > 0
            ? 'Lento'
            : f.fruitId === 'arena' && f.wetTimer > 0
            ? 'Empapado'
            : null,
        conditionChargeLabel,
        isBlocking: f.isBlocking,
        isGiant: f.giantTimer > 0,
        isFrozen: f.freezeTimer > 0,
        isBurning: f.burnTimer > 0,
        isWet: f.fruitId === 'arena' && f.wetTimer > 0,
        lightningOrbs: f.fruitId === 'relampago' ? f.lightningOrbs : undefined,
        lightningMaxOrbs: f.fruitId === 'relampago' ? LIGHTNING_MAX_ORBS : undefined,
        awakened: f.awakened,
        chargeRatio: charge.ratio,
        chargingLabel: charge.label,
        movementMode: f.flightMode,
        screenX: (_proj.x * 0.5 + 0.5) * 100,
        screenY: (-_proj.y * 0.5 + 0.5) * 100,
        onScreen,
        distanceM,
      });
    }

    fightersOut.sort((a, b) => a.slot - b.slot);

    const floatingScreen: FloatingDamageText[] = [];
    for (const ft of this.floatingTexts) {
      _proj.copy(ft.worldPos).project(this.camera);
      if (_proj.z > 1) continue;
      floatingScreen.push({
        id: ft.id,
        text: ft.text,
        subText: ft.subText,
        x: (_proj.x * 0.5 + 0.5) * 100,
        y: (-_proj.y * 0.5 + 0.5) * 100,
        color: ft.color,
        scale: ft.scale,
        opacity: Math.max(0, 1 - ft.age / ft.maxAge),
      });
    }

    let dummyReport: DummyDamageReport | null = null;
    if (this.isDevPractice) {
      const entries: DummyFruitStats[] = Array.from(this.dummyReportMap.entries())
        .map(([fruitId, s]) => {
          const span = Math.max(1.0, s.lastAt - s.firstAt);
          return {
            fruitId,
            total: Math.round(s.total),
            hits: s.hits,
            lastHit: Math.round(s.lastHit),
            maxHit: Math.round(s.maxHit),
            dps: Math.round(s.total / span),
          };
        })
        .sort((a, b) => b.total - a.total);
      dummyReport = {
        lastHitDamage: Math.round(this.dummyLastHitDamage),
        lastHitLabel: this.dummyLastHitLabel,
        lastHitFruit: this.dummyLastHitFruit,
        entries,
      };
    }

    const aim = this.phase === 'playing' ? this.computeCenterAim() : null;
    this.callbacks.onHudUpdate({
      localFighter: fightersOut.find((f) => f.isLocal) || null,
      fighters: fightersOut,
      timerSec: Math.max(0, Math.ceil(this.timerSec)),
      floatingTexts: floatingScreen,
      announcement: this.announcement,
      cameraDistance: Number(this.camDist.toFixed(1)),
      aliveCount,
      crosshairOnTarget: Boolean(aim?.onTarget),
      dummyReport,
    });
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    if (this.announcementTimer > 0) {
      this.announcementTimer -= dt;
      if (this.announcementTimer <= 0) this.announcement = null;
    }

    if (this.phase === 'playing') {
      if (this.config.mode === 'practice') {
        this.updatePracticeSimulation(dt);
      } else {
        this.netInputAccum += dt;
        if (this.netInputAccum >= 0.05) {
          this.netInputAccum = 0;
          const inp = this.computeCameraRelativeMove();
          const aim = this.computeCenterAim();
          const local = this.getLocalFighter();
          this.callbacks.onSendInput?.({
            moveX: inp.moveX,
            moveY:
              (this.keys.has('Space') ? 1 : 0) -
              (this.keys.has('ControlLeft') || this.keys.has('ControlRight') ? 1 : 0),
            moveZ: inp.moveZ,
            aimYaw: this.camYaw + Math.PI,
            aimX: aim.x,
            aimY: aim.y,
            aimZ: aim.z,
            block: inp.block,
            holdSkill: local ? this.isLocalHoldingReadySkill(local) : false,
          });
        }
      }
    }

    this.animateRigsAndProjectiles(dt);
    this.updateParticlesAndTransients(dt);
    this.updateCameraAndEnvironment(dt);

    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);

    this.clearDynamicEntities();
    this.cubeParticleGeo.dispose();
    this.projBoxGeo.dispose();
    this.textures.disposeAll();
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
