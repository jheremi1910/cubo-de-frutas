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
const REGEN_INTERVAL = 0.5;
const HP_REGEN_AMOUNT = 100;
const ENERGY_REGEN_AMOUNT = 100;
const BLOCK_ENERGY_DRAIN_PER_SEC = 200;
const BLOCK_MIN_ENERGY = 20;
const MELEE_DAMAGE = 850;
const MELEE_ENERGY_GAIN = 160;
const BURN_TICK_DAMAGE = 260;
const MIN_DAMAGE = 150;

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
  kind: 'ring' | 'beam' | 'pillar';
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
    aim?: { x: number; y: number; z: number }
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
  private particles: ParticleEntity[] = [];
  private transients: TransientEffect[] = [];
  private floatingTexts: FloatingWorldText[] = [];
  private nextLocalEntityId = 1;
  private nextTextId = 1;

  private keys = new Set<string>();
  private heldSkillKeys = new Map<string, AbilitySlot>();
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
  private shakeIntensity = 0;

  private isSoftwareGl = false;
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

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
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
    sun.shadow.mapSize.set(1024, 1024);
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
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDraggingCamera || e.pointerType !== 'mouse') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.rotateCamera(-dx * 0.007, dy * 0.006);
  };

  private handlePointerUp = (): void => {
    this.isDraggingCamera = false;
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
    if (e.code === 'KeyZ' || e.code === 'Digit1') this.heldSkillKeys.set(e.code, 'Z');
    if (e.code === 'KeyX' || e.code === 'Digit2') this.heldSkillKeys.set(e.code, 'X');
    if (e.code === 'KeyC' || e.code === 'Digit3') this.heldSkillKeys.set(e.code, 'C');
    if (e.code === 'KeyV' || e.code === 'KeyT' || e.code === 'Digit4') this.heldSkillKeys.set(e.code, 'V');
    if (e.code === 'KeyB' || e.code === 'Digit5') this.heldSkillKeys.set(e.code, 'B');
    if (e.code === 'KeyR') this.triggerAction('flash_step');
    if (e.code === 'KeyE') this.triggerAction('haki');
    if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomCamera(-2.2);
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomCamera(2.2);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    const heldSlot = this.heldSkillKeys.get(e.code);
    if (heldSlot) {
      this.heldSkillKeys.delete(e.code);
      if (this.phase === 'playing') {
        this.triggerAction('skill', heldSlot);
      }
    }
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.heldSkillKeys.clear();
  };

  private releaseAllHeldSkills(): void {
    if (this.heldSkillKeys.size > 0) {
      const slots = new Set(this.heldSkillKeys.values());
      this.heldSkillKeys.clear();
      if (this.phase === 'playing') {
        for (const slot of slots) {
          this.triggerAction('skill', slot);
        }
      }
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

  public triggerAction(action: CombatAction, slot?: AbilitySlot): void {
    if (this.phase !== 'playing') return;
    const aim = this.computeCenterAim();
    if (this.config.mode === 'online') {
      this.callbacks.onSendAction?.(action, slot, { x: aim.x, y: aim.y, z: aim.z });
      return;
    }
    const local = this.getLocalFighter();
    if (local) {
      this.executeLocalAction(local, action, slot, aim);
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
    for (const pt of this.particles) {
      this.scene.remove(pt.mesh);
      (pt.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];
    for (const tr of this.transients) {
      this.scene.remove(tr.mesh);
      (tr.mesh as THREE.Mesh).geometry?.dispose();
      ((tr.mesh as THREE.Mesh).material as THREE.Material)?.dispose();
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
    for (let i = 0; i < count; i++) {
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

  // --- Offline Practice Mode Simulation (mirrors server.ts fruit rules!) ---

  private executeLocalAction(
    f: FighterEntity,
    action: CombatAction,
    slot?: AbilitySlot,
    manualAim?: { x: number; y: number; z: number }
  ): void {
    if (!f.alive) return;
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
      f.meleeCooldown = 0.42;
      f.attackAnimTimer = 0.24;
      soundEngine.meleeSwing();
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
      if (f.fruitId === 'llama' && f.heatStacks >= 3) {
        f.heatStacks = 0;
        bonusMult *= 1.3;
        bonusTag = 'IGNICIÓN';
      }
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
        const count = isLlamaBurst ? 5 : ab.effect === 'volley' ? 3 : 1;
        const baseYaw = Math.atan2(horizX, horizZ);
        const horizScale = Math.max(0.01, Math.hypot(dirX, dirZ));
        for (let i = 0; i < count; i++) {
          const offset = !isLlamaBurst && count === 3 ? (i - 1) * 0.19 : 0;
          const ang = baseYaw + offset;
          const spd = isLlamaBurst ? 26 : count === 3 ? 26 : 23;
          const pvx = Math.sin(ang) * horizScale * spd;
          const pvy = dirY * spd;
          const pvz = Math.cos(ang) * horizScale * spd;
          const mesh = new THREE.Mesh(
            this.projBoxGeo,
            new THREE.MeshStandardMaterial({
              color: def.hexAccent,
              emissive: def.hexPrimary,
              emissiveIntensity: 1.15,
              roughness: 0.2,
            })
          );
          mesh.scale.setScalar(Math.max(0.65, ab.radius * 0.62));
          mesh.position.copy(startPos);
          mesh.visible = !isLlamaBurst || i === 0;
          this.scene.add(mesh);
          const pid = this.nextLocalEntityId++;
          this.projectiles.set(pid, {
            id: pid,
            mesh,
            ownerId: f.id,
            fruitId: f.fruitId,
            ability: !isLlamaBurst && count === 3 ? { ...ab, damage: Math.round(ab.damage * 0.44) } : ab,
            pos: startPos.clone(),
            targetPos: startPos.clone(),
            vel: new THREE.Vector3(pvx, pvy, pvz),
            life: Math.max(isLlamaBurst ? 0.95 : 0.85, ab.range / spd),
            radius: f.giantTimer > 0 && f.fruitId === 'buda' ? ab.radius * 1.25 : ab.radius,
            damageMult: bonusMult,
            hitDone: false,
            delay: isLlamaBurst ? i * 0.085 : 0,
            explodeRadius: isLlamaBurst ? 2.2 : undefined,
            burnTickDamage: isLlamaBurst ? 100 : undefined,
          });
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
        const bp = new THREE.Vector3(f.pos.x + horizX * 3.8, 0, f.pos.z + horizZ * 3.8);
        const radius = bonusTag ? ab.radius * 1.2 : ab.radius;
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
        const radius = f.fruitId === 'buda' && f.giantTimer > 0 ? ab.radius * 1.15 : ab.radius;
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
            this.applyLocalDamage(f, t, ab.damage, (t.pos.x - f.pos.x) / len, (t.pos.z - f.pos.z) / len, ab.knockback, ab.statusEffect === 'shield' ? 'none' : ab.statusEffect, ab.statusDuration, true, m, tag);
          }
        }
      } else if (ab.effect === 'lava_pool') {
        const px = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 2.5, this.activeMap.halfX - 2.5);
        const pz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 2.5, this.activeMap.halfZ - 2.5);
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(ab.radius, ab.radius * 1.04, 0.16, 20),
          new THREE.MeshStandardMaterial({
            color: def.hexPrimary,
            emissive: def.hexSecondary,
            emissiveIntensity: 0.9,
            transparent: true,
            opacity: 0.85,
          })
        );
        mesh.position.set(px, 0.09, pz);
        this.scene.add(mesh);
        const hid = this.nextLocalEntityId++;
        this.pools.set(hid, {
          id: hid,
          mesh,
          ownerId: f.id,
          fruitId: f.fruitId,
          pos: new THREE.Vector3(px, 0.09, pz),
          radius: ab.radius,
          life: 4.5,
          tickTimer: 0.08,
          damagePerTick: Math.round(ab.damage * 0.28),
        });
      } else if (ab.effect === 'giant_buff') {
        f.giantTimer = ab.statusDuration ?? 6.0;
        this.spawnRingEffect(f.pos, ab.radius, def.hexPrimary, 0.55);
        this.spawnFloatingText(f.pos.clone().add(new THREE.Vector3(0, 3.2, 0)), '¡TITÁN!', '#fbbf24', '+Defensa / Alcance', 1.15);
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
        if (f.fruitId === 'relampago') f.kineticCharge = Math.min(100, f.kineticCharge + 40);
        this.spawnParticles(f.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), def.hexPrimary, 10, 7, 0.7);
      } else if (ab.effect === 'flight_dash') {
        const inp = f.isLocal ? this.computeCameraRelativeMove() : { moveX: horizX, moveZ: horizZ };
        const fdx = Math.hypot(inp.moveX, inp.moveZ) > 0.1 ? inp.moveX : horizX;
        const fdz = Math.hypot(inp.moveX, inp.moveZ) > 0.1 ? inp.moveZ : horizZ;
        const flen = Math.max(0.01, Math.hypot(fdx, fdz));
        const nx = fdx / flen;
        const nz = fdz / flen;
        f.vel.x = nx * 30;
        f.vel.z = nz * 30;
        f.vel.y = f.fruitId === 'buda' ? 8.5 : 3.2;
        f.onGround = false;
        f.dashTimer = 0.28;
        f.facing = Math.atan2(nx, nz);
        if (f.fruitId === 'llama') f.slowTimer = 0;
        if (ab.statusEffect === 'shield') f.shieldTimer = Math.max(f.shieldTimer, ab.statusDuration ?? 1.4);
        this.spawnRingEffect(f.pos, ab.radius, def.hexPrimary, 0.4);
        if (ab.damage > 0) {
          for (const t of this.fighters.values()) {
            if (t.id === f.id || !t.alive) continue;
            if (Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z) <= ab.radius + 1.8) {
              this.applyLocalDamage(f, t, ab.damage, nx, nz, ab.knockback, ab.statusEffect === 'shield' ? 'burn' : ab.statusEffect, ab.statusDuration ?? 1.6, false);
            }
          }
        }
      } else if (ab.effect === 'ultimate_barrage') {
        const ux = THREE.MathUtils.clamp(f.pos.x + horizX * targetGroundDist, -this.activeMap.halfX + 2, this.activeMap.halfX - 2);
        const uz = THREE.MathUtils.clamp(f.pos.z + horizZ * targetGroundDist, -this.activeMap.halfZ + 2, this.activeMap.halfZ - 2);
        const upos = new THREE.Vector3(ux, 0, uz);
        this.spawnPillarEffect(upos, ab.radius * 0.72, 24, def.hexPrimary, 0.5);
        this.spawnRingEffect(upos, ab.radius, def.hexAccent, 0.55);
        this.spawnParticles(upos.clone().add(new THREE.Vector3(0, 2.2, 0)), def.hexPrimary, 20, 12, 0.95);
        this.shake(0.5);
        if (f.fruitId === 'magma') {
          const mesh = new THREE.Mesh(
            new THREE.CylinderGeometry(5.5, 5.7, 0.16, 20),
            new THREE.MeshStandardMaterial({
              color: def.hexPrimary,
              emissive: def.hexSecondary,
              emissiveIntensity: 0.95,
              transparent: true,
              opacity: 0.86,
            })
          );
          mesh.position.set(ux, 0.09, uz);
          this.scene.add(mesh);
          const hid = this.nextLocalEntityId++;
          this.pools.set(hid, {
            id: hid,
            mesh,
            ownerId: f.id,
            fruitId: f.fruitId,
            pos: new THREE.Vector3(ux, 0.09, uz),
            radius: 5.5,
            life: 5.0,
            tickTimer: 0.15,
            damagePerTick: 500,
          });
        }
        for (const t of this.fighters.values()) {
          if (t.id === f.id || !t.alive) continue;
          const d = Math.hypot(t.pos.x - ux, t.pos.z - uz);
          if (d <= ab.radius + 1.1) {
            let m = bonusMult;
            let tag = bonusTag ?? 'DEFINITIVA';
            if (f.fruitId === 'llama' && (t.burnTimer > 0 || t.hp < t.maxHp * 0.4)) {
              m *= 1.25;
              tag = 'SOL +25%';
            }
            if (f.fruitId === 'luz' && !f.onGround) {
              m *= 1.25;
              tag = 'SOLAR +25%';
            }
            const len = Math.max(0.01, d);
            this.applyLocalDamage(f, t, ab.damage, (t.pos.x - ux) / len, (t.pos.z - uz) / len, ab.knockback, ab.statusEffect, ab.statusDuration, true, m, tag);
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
    burnTickDamage?: number
  ): void {
    if (this.phase !== 'playing' || !defender.alive) return;

    // Haki de Visión: dodges non-ultimate incoming attacks while active
    const bypassesHaki = rawDamage >= 4000;
    if (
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
      return;
    }

    attacker.comboCount += 1;
    attacker.comboResetTimer = 3.5;
    attacker.maxCombo = Math.max(attacker.maxCombo, attacker.comboCount);
    const drMult = getComboDrMultiplier(attacker.comboCount);
    const elem = getElementalMultiplier(attacker.fruitId, defender.fruitId);

    let defFactor = defender.defenseMult;
    if (defender.fruitId === 'buda' && defender.hp < defender.maxHp * 0.5) defFactor *= 0.88;
    if (defender.giantTimer > 0) defFactor *= 0.78;
    if (defender.shieldTimer > 0) defFactor *= 0.65;

    const blocked = defender.isBlocking && defender.freezeTimer <= 0;
    let pierceTag: string | undefined;
    if (blocked) {
      if (attacker.fruitId === 'relampago' && attacker.kineticCharge >= 100) {
        defFactor *= 0.7;
        attacker.kineticCharge = 0;
        pierceTag = 'ROMPE-ESCUDO';
      } else {
        defFactor *= 0.4;
      }
      soundEngine.block();
    } else {
      soundEngine.hit(heavy);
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
    if (defender.isLocal && !defender.isDummy && defender.hp > 0 && total > 0) {
      this.releaseAllHeldSkills();
    }

    if (!defender.isDummy) {
      const kbScale = (blocked ? 0.35 : 1.0) * (defender.fruitId === 'buda' ? 0.6 : 1.0) * (defender.giantTimer > 0 ? 0.65 : 1.0);
      defender.vel.x += kbX * kbForce * kbScale;
      defender.vel.z += kbZ * kbForce * kbScale;
      if (heavy && !blocked) {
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
        defender.freezeTimer = Math.max(defender.freezeTimer, statusDuration);
      }
      if (attacker.fruitId === 'llama') attacker.heatStacks = Math.min(3, attacker.heatStacks + 1);
      if (attacker.fruitId === 'hielo') {
        defender.frostStacks += 1;
        defender.frostStackTimer = 4.0;
        if (defender.frostStacks >= 2) {
          defender.frostStacks = 0;
          defender.freezeTimer = Math.max(defender.freezeTimer, 1.4);
          this.spawnFloatingText(defender.pos.clone().add(new THREE.Vector3(0, 3.4, 0)), '¡CONGELADO!', '#38bdf8');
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
            if (f.isLocal && f.hp > 0) {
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
              } else if (f.cooldowns.B <= 0 && f.energy >= def.abilities.B.energyCost && dist > 11) {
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

      if (f.freezeTimer <= 0) {
        const len = Math.hypot(moveX, moveZ);
        if (len > 0.05) {
          f.facing = Math.atan2(moveX, moveZ);
          if (f.fruitId === 'relampago') f.kineticCharge = Math.min(100, f.kineticCharge + dt * 22);
        }
        const spdMod = (f.slowTimer > 0 ? 0.62 : 1.0) * (f.isBlocking ? 0.48 : 1.0);
        if (f.dashTimer <= 0) {
          f.vel.x = THREE.MathUtils.damp(f.vel.x, moveX * f.moveSpeed * spdMod, f.onGround ? 12 : 6, dt);
          f.vel.z = THREE.MathUtils.damp(f.vel.z, moveZ * f.moveSpeed * spdMod, f.onGround ? 12 : 6, dt);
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
      if (f.isBot && blockedHoriz && f.onGround) {
        f.vel.y = JUMP_VEL;
        f.onGround = false;
      }

      f.vel.y -= GRAVITY * dt;
      f.pos.y += f.vel.y * dt;
      if (f.pos.y <= colRes.floorY) {
        f.pos.y = colRes.floorY;
        f.vel.y = 0;
        f.onGround = true;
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
        f.jumpsRemaining > 0 &&
        f.energy >= JUMP_ENERGY_COST &&
        f.vel.y <= 0 &&
        f.jumpCooldown <= 0;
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
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 5;
      let directHitId: string | null = null;
      if (owner && p.ability) {
        for (const opp of this.fighters.values()) {
          if (opp.id === p.ownerId || !opp.alive) continue;
          if (Math.hypot(opp.pos.x - p.pos.x, opp.pos.z - p.pos.z) <= p.radius + 0.95 && Math.abs(opp.pos.y + 1.4 - p.pos.y) < 2.5) {
            const spd = Math.max(0.1, Math.hypot(p.vel.x, p.vel.z));
            this.activeDamageLabel = `${p.ability.slot} · ${p.ability.name}`;
            this.applyLocalDamage(
              owner,
              opp,
              p.ability.damage,
              p.vel.x / spd,
              p.vel.z / spd,
              p.ability.knockback,
              p.ability.statusEffect,
              p.ability.statusDuration,
              p.ability.slot === 'C',
              p.damageMult,
              undefined,
              p.burnTickDamage
            );
            this.activeDamageLabel = '';
            directHitId = opp.id;
            p.hitDone = true;
            break;
          }
        }
      }
      const hitWall = isPointInsideMapCollider(this.activeMap, p.pos.x, p.pos.y, p.pos.z, Math.max(0.2, p.radius * 0.4));
      if (p.hitDone || hitWall || p.life <= 0 || (p.pos.y <= 0.12 && p.vel.y < 0)) {
        if (p.explodeRadius) {
          this.spawnRingEffect(new THREE.Vector3(p.pos.x, Math.max(0.15, p.pos.y - 0.3), p.pos.z), p.explodeRadius, FRUITS[p.fruitId].hexAccent, 0.3);
          this.spawnParticles(p.pos, FRUITS[p.fruitId].hexPrimary, 9, 6.5, 0.55);
          if (owner && p.ability) {
            for (const opp of this.fighters.values()) {
              if (opp.id === p.ownerId || opp.id === directHitId || !opp.alive) continue;
              const d = Math.hypot(opp.pos.x - p.pos.x, opp.pos.z - p.pos.z);
              if (d <= p.explodeRadius + 0.8 && Math.abs(opp.pos.y + 1.4 - p.pos.y) < 2.8) {
                const len = Math.max(0.01, d);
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
                  false,
                  p.damageMult,
                  undefined,
                  p.burnTickDamage
                );
                this.activeDamageLabel = '';
              }
            }
          }
        } else {
          this.spawnParticles(p.pos, FRUITS[p.fruitId].hexPrimary, 5, 5, 0.5);
        }
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.projectiles.delete(id);
      }
    }

    // Update pools in practice mode
    for (const [id, h] of this.pools) {
      h.life -= dt;
      h.tickTimer -= dt;
      (h.mesh.material as THREE.MeshStandardMaterial).opacity = Math.min(0.85, h.life * 0.6);
      if (h.tickTimer <= 0) {
        h.tickTimer = 0.55;
        const owner = this.fighters.get(h.ownerId);
        if (owner) {
          this.activeDamageLabel = 'Charco de Lava';
          for (const opp of this.fighters.values()) {
            if (opp.id === h.ownerId || !opp.alive) continue;
            const d = Math.hypot(opp.pos.x - h.pos.x, opp.pos.z - h.pos.z);
            if (d <= h.radius && opp.pos.y < 1.2) {
              const len = Math.max(0.01, d);
              this.applyLocalDamage(owner, opp, h.damagePerTick, (opp.pos.x - h.pos.x) / len, (opp.pos.z - h.pos.z) / len, 3.2, 'burn', 2.0, false);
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

      const targetScale = f.giantTimer > 0 ? 1.48 : 1.0;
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
      f.rig.auraRing.rotation.z += dt * (f.hakiActive ? 2.4 : 0.8);
      f.rig.auraRing.scale.setScalar(f.hakiActive ? 1.42 : 1.0);
      f.rig.shieldDome.visible = f.isBlocking || f.shieldTimer > 0 || f.hakiActive;
      f.rig.iceCage.visible = f.freezeTimer > 0;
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
      const t = tr.life / tr.maxLife;
      if (tr.kind === 'ring') tr.mesh.scale.setScalar(0.25 + t * 1.15);
      else if (tr.kind === 'pillar') tr.mesh.scale.set(1 - t * 0.55, 1, 1 - t * 0.55);
      const mat = (tr.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
      if (mat && 'opacity' in mat) mat.opacity = Math.max(0, 1 - t);
      if (tr.life >= tr.maxLife) {
        this.scene.remove(tr.mesh);
        (tr.mesh as THREE.Mesh).geometry?.dispose();
        mat?.dispose();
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

      let conditionChargeLabel: string | null = null;
      if (f.fruitId === 'llama' && f.heatStacks > 0) conditionChargeLabel = `Calor ${f.heatStacks}/3`;
      else if (f.fruitId === 'relampago' && f.kineticCharge >= 15) conditionChargeLabel = `Voltaje ${Math.round(f.kineticCharge)}%`;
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
            : f.giantTimer > 0
            ? 'Titán'
            : f.shieldTimer > 0
            ? 'Escudo'
            : f.burnTimer > 0
            ? 'Quemadura'
            : f.slowTimer > 0
            ? 'Lento'
            : null,
        conditionChargeLabel,
        isBlocking: f.isBlocking,
        isGiant: f.giantTimer > 0,
        isFrozen: f.freezeTimer > 0,
        isBurning: f.burnTimer > 0,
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
          this.callbacks.onSendInput?.({
            moveX: inp.moveX,
            moveZ: inp.moveZ,
            aimYaw: this.camYaw + Math.PI,
            aimX: aim.x,
            aimY: aim.y,
            aimZ: aim.z,
            block: inp.block,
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
