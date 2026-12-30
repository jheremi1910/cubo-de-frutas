import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { FRUIT_ORDER, FRUITS, getComboDrMultiplier, getElementalMultiplier } from './src/game/fruits.ts';
import {
  isPointInsideMapCollider,
  isValidMapId,
  MAPS,
  resolveFighterMapCollision,
} from './src/game/maps.ts';
import type { MapDefinition, MapId } from './src/game/maps.ts';
import type {
  AbilitySlot,
  CpuDifficulty,
  FruitAbility,
  FruitId,
  MatchEndResult,
  NetFighterSnapshot,
  NetPoolSnapshot,
  NetProjectileSnapshot,
  NetVfxEvent,
  RoomMemberInfo,
  RoomStatePayload,
} from './src/game/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GRAVITY = 28;
const JUMP_VEL = 16.0; // ~4.57m per jump with GRAVITY = 28
const MAX_AIR_JUMPS = 6;
const JUMP_ENERGY_COST = 200;
const JUMP_COOLDOWN_MAX = 0.6; // resets immediately once upward motion ends (vy <= 0)
const DASH_ENERGY_COST = 200;
const DASH_COOLDOWN = 0.2;
const FLASH_STEP_DIST = 10;
const FLASH_STEP_COOLDOWN = 12.0;
const FLASH_STEP_ENERGY_COST = 200;
const HAKI_MAX_DODGES = 12;
const HAKI_RECHARGE_SEC = 4.5;
const LIGHTNING_MAX_ORBS = 4;
const LIGHTNING_ORB_RECHARGE_SEC = 4.0;
const REGEN_INTERVAL = 0.5;
const HP_REGEN_AMOUNT = 100;
const ENERGY_REGEN_AMOUNT = 100;
const BLOCK_ENERGY_DRAIN_PER_SEC = 200;
const BLOCK_MIN_ENERGY = 20;
const MELEE_DAMAGE = 850;
const MELEE_ENERGY_GAIN = 160;
const BURN_TICK_DAMAGE = 260;
const MIN_DAMAGE = 150;
const MATCH_DURATION_SEC = 150;
const MAX_PLAYERS = 4;
const TICK_MS = 50; // 20 Hz authoritative server tick

type ServerMovementMode =
  | 'none'
  | 'ice_skate'
  | 'magma_floor'
  | 'magma_mount'
  | 'light_flight'
  | 'fire_flight'
  | 'sand_tornado_flight'
  | 'sand_flight_base';

interface ServerFighter {
  id: string;
  slot: number;
  name: string;
  fruitId: FruitId;
  isBot: boolean;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  facing: number;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  attackMult: number;
  defenseMult: number;
  moveSpeed: number;
  onGround: boolean;
  isBlocking: boolean;
  inputMoveX: number;
  inputMoveY: number;
  inputHoldSkill: boolean;
  inputMoveZ: number;
  inputAimYaw: number;
  inputAimX?: number;
  inputAimY?: number;
  inputAimZ?: number;
  cooldowns: Record<AbilitySlot, number>;
  dashCooldown: number;
  dashTimer: number;
  flashStepCooldown: number;
  hakiActive: boolean;
  hakiDodges: number;
  hakiRechargeTimer: number;
  jumpsRemaining: number;
  jumpCooldown: number;
  regenTickTimer: number;
  meleeCooldown: number;
  attackAnim: number;
  hitFlash: number;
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
  flightMode: ServerMovementMode;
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
  heatStacks: number;      // Llama passive (0..3)
  frostStacks: number;     // Hielo passive (0..2)
  frostStackTimer: number;
  kineticCharge: number;   // Relámpago passive (0..100)
  aiDecisionTimer: number;
  aiMoveX: number;
  aiMoveZ: number;
  aiBlock: boolean;
  lastHitBy: string | null;
}

interface ServerProjectile {
  id: number;
  ownerId: string;
  fruitId: FruitId;
  ability: FruitAbility;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  radius: number;
  damageMult: number;
  delay?: number;
  explodeRadius?: number;
  burnTickDamage?: number;
  spawnPoolRadius?: number;
  stunDuration?: number;
  breaksGuard?: boolean;
  breaksHaki?: boolean;
  launchUp?: boolean;
  isDeepSandOrb?: boolean;
  isSandCoffin?: boolean;
  castId?: number;
}

interface ServerPool {
  id: number;
  ownerId: string;
  fruitId: FruitId;
  x: number;
  z: number;
  radius: number;
  life: number;
  tickTimer: number;
  damagePerTick: number;
}

interface ServerPendingBlast {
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
  rootDuration?: number;
  colorHex?: number;
  telegraph?: boolean;
}

interface ServerSandCoffin {
  ownerId: string;
  targetId: string;
  baseY: number;
  life: number;
  maxLife: number;
  damage: number;
  knockback: number;
}

interface ServerSandTornado {
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  life: number;
  tickTimer: number;
  damagePerTick: number;
}

interface ServerRoom {
  code: string;
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  balancedMode: boolean;
  cpuDifficulty: CpuDifficulty;
  mapId: MapId;
  members: RoomMemberInfo[];
  sockets: Map<string, WebSocket>;
  fighters: Map<string, ServerFighter>;
  projectiles: ServerProjectile[];
  pools: ServerPool[];
  pendingBlasts: ServerPendingBlast[];
  sandCoffins: ServerSandCoffin[];
  sandTornadoes: ServerSandTornado[];
  coffinCastHits: Set<number>;
  pendingEvents: NetVfxEvent[];
  timerSec: number;
  matchElapsed: number;
  seq: number;
  nextEntityId: number;
  lastTickMs: number;
  createdAt: number;
}

const rooms = new Map<string, ServerRoom>();
const clientMeta = new WeakMap<WebSocket, { playerId: string; roomCode: string | null }>();

const SPAWN_POINTS: Array<[number, number, number]> = [
  [-12, -7.5, Math.PI * 0.25],
  [12, -7.5, -Math.PI * 0.25],
  [-12, 7.5, Math.PI * 0.75],
  [12, 7.5, -Math.PI * 0.75],
];

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Math.floor(100 + Math.random() * 899)}`;
}

function sendJson(ws: WebSocket | undefined, payload: Record<string, unknown>): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: ServerRoom, payload: Record<string, unknown>): void {
  const raw = JSON.stringify(payload);
  for (const ws of room.sockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

function toRoomPayload(room: ServerRoom): RoomStatePayload {
  return {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    balancedMode: room.balancedMode,
    cpuDifficulty: room.cpuDifficulty,
    maxPlayers: MAX_PLAYERS,
    mapId: room.mapId,
    members: room.members.map((m) => ({ ...m })),
  };
}

function nextFreeSlot(room: ServerRoom): number {
  const used = new Set(room.members.map((m) => m.slot));
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (!used.has(i)) return i;
  }
  return 0;
}

function sanitizeFruit(raw: unknown): FruitId {
  if (typeof raw === 'string' && FRUIT_ORDER.includes(raw as FruitId)) {
    return raw as FruitId;
  }
  return 'llama';
}

function sanitizeName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 16);
  return trimmed || fallback;
}

function getRoomMap(room: ServerRoom): MapDefinition {
  return MAPS[room.mapId] || MAPS.oasis;
}

function createServerFighter(
  member: RoomMemberInfo,
  balancedMode: boolean,
  map: MapDefinition
): ServerFighter {
  const def = FRUITS[member.fruitId];
  const sp = map.spawns[member.slot % map.spawns.length] || [-14, 0, 10];
  const sx = sp[0];
  const sy = sp[1];
  const sz = sp[2];
  const facing = Math.atan2(-sx, -sz);
  const bonus = balancedMode ? 0 : Math.min(0.15, (Math.max(1, member.masteryLevel) - 1) * 0.016);
  const maxHp = Math.round(def.maxHp * (1 + bonus * 0.5));

  return {
    id: member.id,
    slot: member.slot,
    name: member.name,
    fruitId: member.fruitId,
    isBot: member.isBot,
    alive: true,
    x: sx,
    y: sy,
    z: sz,
    vx: 0,
    vy: 0,
    vz: 0,
    facing,
    hp: maxHp,
    maxHp,
    energy: def.maxEnergy,
    maxEnergy: def.maxEnergy,
    attackMult: 1 + bonus,
    defenseMult: 1 - def.damageMitigation,
    moveSpeed: def.baseMoveSpeed,
    onGround: true,
    isBlocking: false,
    inputMoveX: 0,
    inputMoveY: 0,
    inputHoldSkill: false,
    inputMoveZ: 0,
    inputAimYaw: facing,
    cooldowns: { Z: 0, X: 0, C: 0, V: 0, B: 0 },
    dashCooldown: 0,
    dashTimer: 0,
    flashStepCooldown: 0,
    hakiActive: false,
    hakiDodges: HAKI_MAX_DODGES,
    hakiRechargeTimer: HAKI_RECHARGE_SEC,
    jumpsRemaining: MAX_AIR_JUMPS,
    jumpCooldown: 0,
    regenTickTimer: REGEN_INTERVAL,
    meleeCooldown: 0,
    attackAnim: 0,
    hitFlash: 0,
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
    awakened: member.fruitId === 'arena',
    shieldTimer: 0,
    giantTimer: 0,
    heatStacks: 0,
    frostStacks: 0,
    frostStackTimer: 0,
    kineticCharge: 0,
    aiDecisionTimer: 0.2,
    aiMoveX: 0,
    aiMoveZ: 0,
    aiBlock: false,
    lastHitBy: null,
  };
}

function clampPos(f: ServerFighter, map: MapDefinition): number {
  const res = resolveFighterMapCollision(map, f.x, f.y, f.z, f.giantTimer > 0 ? 1.15 : 0.72);
  f.x = res.x;
  f.z = res.z;
  return res.floorY;
}

function findNearestEnemy(room: ServerRoom, f: ServerFighter): ServerFighter | null {
  let best: ServerFighter | null = null;
  let bestDist = Infinity;
  for (const other of room.fighters.values()) {
    if (other.id === f.id || !other.alive) continue;
    const d = Math.hypot(other.x - f.x, other.z - f.z);
    if (d < bestDist) {
      bestDist = d;
      best = other;
    }
  }
  return best;
}

function applyDamageServer(
  room: ServerRoom,
  attacker: ServerFighter,
  defender: ServerFighter,
  rawDamage: number,
  kbX: number,
  kbZ: number,
  kbForce: number,
  statusEffect: FruitAbility['statusEffect'] | undefined,
  statusDuration: number | undefined,
  heavy: boolean,
  extraMult = 1.0,
  extraTag?: string,
  burnTickDamage?: number,
  opts?: { breakGuard?: boolean; breakHaki?: boolean; launchUp?: boolean }
): boolean {
  if (room.status !== 'playing' || !defender.alive) return false;

  // Haki de Visión: dodges non-ultimate incoming attacks while active
  const bypassesHaki = rawDamage >= 4000;
  let hakiBrokenTag: string | undefined;
  if (defender.hakiActive && opts?.breakHaki) {
    defender.hakiActive = false;
    defender.hakiDodges = Math.max(0, defender.hakiDodges - 1);
    if (defender.hakiDodges <= 0) defender.hakiRechargeTimer = HAKI_RECHARGE_SEC;
    hakiBrokenTag = 'ROMPE-INSTINTO';
    room.pendingEvents.push({
      type: 'damage_text',
      x: defender.x,
      y: defender.y + 3.4,
      z: defender.z,
      text: '¡ROMPE-INSTINTO!',
      subText: `Haki ${defender.hakiDodges}/${HAKI_MAX_DODGES}`,
      colorCss: '#fde047',
    });
  } else if (defender.hakiActive && defender.hakiDodges > 0 && defender.freezeTimer <= 0 && !bypassesHaki) {
    defender.hakiDodges -= 1;
    if (defender.hakiDodges <= 0) {
      defender.hakiActive = false;
      defender.hakiRechargeTimer = HAKI_RECHARGE_SEC;
    }
    room.pendingEvents.push({
      type: 'damage_text',
      x: defender.x,
      y: defender.y + 3.0,
      z: defender.z,
      text: '¡ESQUIVADO!',
      subText: `Haki ${defender.hakiDodges}/${HAKI_MAX_DODGES}`,
      colorCss: '#38bdf8',
    });
    room.pendingEvents.push({
      type: 'particles',
      x: defender.x,
      y: defender.y + 1.4,
      z: defender.z,
      colorHex: 0x38bdf8,
      count: 7,
    });
    room.pendingEvents.push({
      type: 'sfx',
      x: defender.x,
      y: defender.y,
      z: defender.z,
      sfxName: 'dash',
    });
    return false;
  }

  attacker.comboCount += 1;
  attacker.comboResetTimer = 3.5;
  if (attacker.comboCount > attacker.maxCombo) attacker.maxCombo = attacker.comboCount;
  const drMult = getComboDrMultiplier(attacker.comboCount);

  const elem = getElementalMultiplier(attacker.fruitId, defender.fruitId);

  // Passive defense conditions
  let defFactor = defender.defenseMult;
  if (defender.fruitId === 'buda' && defender.hp < defender.maxHp * 0.5) {
    defFactor *= 0.88; // Inquebrantable under 50% HP
  }
  if (defender.giantTimer > 0) defFactor *= 0.7;
  if (defender.shieldTimer > 0) defFactor *= 0.65;

  let blocked = defender.isBlocking && defender.freezeTimer <= 0;
  let pierceTag: string | undefined = hakiBrokenTag;
  if (blocked) {
    if (opts?.breakGuard) {
      blocked = false;
      pierceTag = 'ROMPE-GUARDIA';
    } else if (attacker.fruitId === 'relampago' && attacker.kineticCharge >= 100) {
      defFactor *= 0.7;
      attacker.kineticCharge = 0;
      pierceTag = 'ROMPE-ESCUDO';
    } else {
      defFactor *= 0.4;
    }
  }

  if (defender.fruitId === 'arena' && defender.wetTimer > 0) {
    defFactor *= 1.25;
    if (!pierceTag) pierceTag = 'AGUA +25%';
  }

  const total = Math.max(
    MIN_DAMAGE,
    Math.round(rawDamage * attacker.attackMult * elem.multiplier * drMult * defFactor * extraMult)
  );

  defender.hp = Math.max(0, defender.hp - total);
  defender.lastHitBy = attacker.id;
  attacker.damageDealt += total;
  defender.hitFlash = 0.14;

  // Knockback (Buda passive reduces knockback 40%)
  const kbScale =
    (blocked ? 0.35 : 1.0) *
    (defender.fruitId === 'buda' ? 0.6 : 1.0) *
    (defender.giantTimer > 0 ? 0.65 : 1.0);
  defender.vx += kbX * kbForce * kbScale;
  defender.vz += kbZ * kbForce * kbScale;
  if (opts?.launchUp) {
    defender.vy = Math.max(defender.vy, 12.5);
    defender.onGround = false;
  } else if (heavy && !blocked) {
    defender.vy = Math.max(defender.vy, 4.8);
    defender.onGround = false;
  }

  // Status effects & fruit passive conditions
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
        room.pendingEvents.push({
          type: 'damage_text',
          x: defender.x,
          y: defender.y + 3.4,
          z: defender.z,
          text: 'INMUNE',
          subText: 'SIN CONGELACIÓN',
          colorCss: '#fb923c',
        });
      } else {
        defender.freezeTimer = Math.max(defender.freezeTimer, statusDuration);
      }
    }

    // Hielo passive: 2 frost stacks freeze target (Llama is immune); Arena gets wet penalty
    if (attacker.fruitId === 'hielo') {
      if (defender.fruitId === 'arena') {
        defender.wetTimer = Math.max(defender.wetTimer, 3.0);
      }
      if (defender.fruitId === 'llama') {
        defender.frostStacks = 0;
        room.pendingEvents.push({
          type: 'damage_text',
          x: defender.x,
          y: defender.y + 3.4,
          z: defender.z,
          text: 'INMUNE',
          subText: 'SIN CONGELACIÓN',
          colorCss: '#fb923c',
        });
      } else {
        defender.frostStacks += 1;
        defender.frostStackTimer = 4.0;
        if (defender.frostStacks >= 2) {
          defender.frostStacks = 0;
          defender.freezeTimer = Math.max(defender.freezeTimer, 1.4);
          room.pendingEvents.push({
            type: 'damage_text',
            x: defender.x,
            y: defender.y + 3.4,
            z: defender.z,
            text: '¡CONGELADO!',
            colorCss: '#38bdf8',
          });
        }
      }
    }
  }

  // Magma passive: gain brief volcanic shield if HP drops below 35%
  if (defender.fruitId === 'magma' && defender.hp > 0 && defender.hp <= defender.maxHp * 0.35 && defender.shieldTimer <= 0) {
    defender.shieldTimer = 2.2;
  }

  const sub =
    pierceTag ||
    extraTag ||
    (blocked
      ? 'BLOQUEO'
      : elem.label || (attacker.comboCount >= 3 ? `DR ${Math.round(drMult * 100)}%` : undefined));
  const colorCss = blocked
    ? '#7dd3fc'
    : extraTag
    ? '#fde047'
    : elem.label === 'EFECTIVO'
    ? '#fde047'
    : elem.label === 'RESISTIDO'
    ? '#cbd5e1'
    : '#ffffff';

  room.pendingEvents.push({
    type: 'damage_text',
    x: defender.x,
    y: defender.y + 2.8,
    z: defender.z,
    text: `-${total}`,
    subText: sub,
    colorCss,
    heavy,
  });
  room.pendingEvents.push({
    type: 'particles',
    x: defender.x,
    y: defender.y + 1.5,
    z: defender.z,
    colorHex: blocked ? 0xbae6fd : FRUITS[attacker.fruitId].hexPrimary,
    count: heavy ? 10 : 5,
  });
  room.pendingEvents.push({
    type: 'sfx',
    x: defender.x,
    y: defender.y,
    z: defender.z,
    sfxName: blocked ? 'block' : 'hit',
    heavy,
  });

  if (defender.hp <= 0) {
    defender.alive = false;
    attacker.kills += 1;
    room.pendingEvents.push({
      type: 'particles',
      x: defender.x,
      y: defender.y + 1.6,
      z: defender.z,
      colorHex: 0xfacc15,
      count: 18,
    });
    room.pendingEvents.push({
      type: 'announcement',
      x: 0,
      y: 0,
      z: 0,
      text: `${defender.name} eliminado`,
    });
    checkRoomVictory(room);
  }
  return !blocked;
}

function handleActionServer(
  room: ServerRoom,
  f: ServerFighter,
  action: 'jump' | 'dash' | 'melee' | 'skill' | 'flash_step' | 'haki' | 'toggle_awakening',
  slot?: AbilitySlot,
  manualAim?: { x: number; y: number; z: number },
  chargeRatio = 0
): void {
  if (room.status !== 'playing' || !f.alive) return;

  if (action === 'toggle_awakening') {
    if (f.fruitId !== 'magma' && f.fruitId !== 'luz' && f.fruitId !== 'arena') return;
    f.awakened = !f.awakened;
    const label =
      f.fruitId === 'magma' || f.fruitId === 'arena'
        ? f.awakened
          ? 'DESPERTADO'
          : 'BASE'
        : f.awakened
        ? 'MEJORADO'
        : 'BASE';
    room.pendingEvents.push({
      type: 'ring',
      x: f.x,
      y: f.y + 0.2,
      z: f.z,
      radius: 3.0,
      colorHex: FRUITS[f.fruitId].hexPrimary,
    });
    room.pendingEvents.push({
      type: 'damage_text',
      x: f.x,
      y: f.y + 3.2,
      z: f.z,
      text: label,
      colorCss: f.fruitId === 'arena' ? '#fde68a' : f.fruitId === 'magma' ? '#fb923c' : '#fde047',
    });
    return;
  }

  if (action === 'haki') {
    if (f.hakiActive) {
      f.hakiActive = false;
    } else if (f.hakiDodges > 0) {
      f.hakiActive = true;
      room.pendingEvents.push({
        type: 'ring',
        x: f.x,
        y: f.y + 0.2,
        z: f.z,
        radius: 2.8,
        colorHex: 0x38bdf8,
      });
      room.pendingEvents.push({
        type: 'damage_text',
        x: f.x,
        y: f.y + 3.2,
        z: f.z,
        text: `Haki ${f.hakiDodges}/${HAKI_MAX_DODGES}`,
        colorCss: '#38bdf8',
      });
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
      const adx = manualAim.x - f.x;
      const adz = manualAim.z - f.z;
      const alen = Math.hypot(adx, adz);
      if (alen > 0.25) {
        dx = adx / alen;
        dz = adz / alen;
        f.facing = Math.atan2(dx, dz);
      }
    }

    room.pendingEvents.push({
      type: 'particles',
      x: f.x,
      y: f.y + 1.2,
      z: f.z,
      colorHex: 0xe2e8f0,
      count: 10,
    });

    const roomMap = getRoomMap(room);
    const radius = f.giantTimer > 0 ? 1.15 : 0.72;
    let nx = f.x;
    let ny = f.y;
    let nz = f.z;
    for (let s = 1; s <= FLASH_STEP_DIST; s++) {
      const res = resolveFighterMapCollision(roomMap, f.x + dx * s, ny, f.z + dz * s, radius);
      nx = res.x;
      nz = res.z;
      if (res.floorY > ny) ny = res.floorY;
    }
    f.x = nx;
    f.y = Math.max(f.y, ny);
    f.z = nz;
    f.vx = dx * 8;
    f.vz = dz * 8;
    room.pendingEvents.push({ type: 'sfx', x: f.x, y: f.y, z: f.z, sfxName: 'dash' });
    room.pendingEvents.push({
      type: 'particles',
      x: f.x,
      y: f.y + 1.2,
      z: f.z,
      colorHex: 0x38bdf8,
      count: 10,
    });
    return;
  }

  if (action === 'jump') {
    if (f.rootTimer > 0) return;
    if (f.flightTimer > 0) {
      f.vy = Math.max(f.vy, 10.5);
      f.onGround = false;
      return;
    }
    if (
      f.jumpsRemaining <= 0 ||
      f.energy < JUMP_ENERGY_COST ||
      f.vy > 0 ||
      f.jumpCooldown > 0
    ) {
      return;
    }
    f.energy -= JUMP_ENERGY_COST;
    f.jumpsRemaining -= 1;
    f.vy = JUMP_VEL;
    f.jumpCooldown = JUMP_COOLDOWN_MAX;
    f.onGround = false;
    room.pendingEvents.push({ type: 'sfx', x: f.x, y: f.y, z: f.z, sfxName: 'jump' });
    room.pendingEvents.push({
      type: 'particles',
      x: f.x,
      y: Math.max(0.2, f.y + 0.1),
      z: f.z,
      colorHex: 0xe2e8f0,
      count: 6,
    });
    return;
  }

  if (action === 'dash') {
    if (f.rootTimer > 0) return;
    if (f.dashCooldown > 0 || f.energy < DASH_ENERGY_COST) return;
    f.energy -= DASH_ENERGY_COST;
    f.dashCooldown = DASH_COOLDOWN;
    f.dashTimer = 0.16;
    const fx = Math.sin(f.facing);
    const fz = Math.cos(f.facing);
    f.vx = fx * 27;
    f.vz = fz * 27;
    if (f.fruitId === 'relampago') {
      f.kineticCharge = Math.min(100, f.kineticCharge + 35);
    }
    room.pendingEvents.push({ type: 'sfx', x: f.x, y: f.y, z: f.z, sfxName: 'dash' });
    room.pendingEvents.push({
      type: 'particles',
      x: f.x,
      y: f.y + 1,
      z: f.z,
      colorHex: FRUITS[f.fruitId].hexPrimary,
      count: 6,
    });
    return;
  }

  if (action === 'melee') {
    if (f.meleeCooldown > 0) return;
    const isGiantBuda = f.fruitId === 'buda' && f.giantTimer > 0;
    const range = isGiantBuda ? 7.2 : f.fruitId === 'arena' ? 4.8 : f.fruitId === 'relampago' ? 6.5 : 3.8;
    const dmg = isGiantBuda ? 1220 : f.fruitId === 'buda' || f.fruitId === 'magma' ? 980 : f.fruitId === 'arena' ? 930 : MELEE_DAMAGE;
    f.meleeCooldown = f.fruitId === 'magma' ? 0.5 : 0.4;
    f.attackAnim = 0.24;
    room.pendingEvents.push({ type: 'sfx', x: f.x, y: f.y, z: f.z, sfxName: 'melee' });
    let hitAny = false;
    for (const opp of room.fighters.values()) {
      if (opp.id === f.id || !opp.alive) continue;
      const dist = Math.hypot(opp.x - f.x, opp.z - f.z);
      if (dist <= range && Math.abs(opp.y - f.y) < (isGiantBuda ? 4.5 : 3.2)) {
        const len = Math.max(0.01, dist);
        const landed = applyDamageServer(
          room,
          f,
          opp,
          dmg,
          (opp.x - f.x) / len,
          (opp.z - f.z) / len,
          isGiantBuda ? 8.2 : 5.8,
          f.fruitId === 'hielo' ? 'slow' : f.fruitId === 'magma' ? 'burn' : undefined,
          f.fruitId === 'hielo' ? 1.8 : f.fruitId === 'magma' ? 2.0 : undefined,
          isGiantBuda
        );
        if (landed && f.fruitId === 'relampago') {
          opp.rootTimer = Math.max(opp.rootTimer, 0.28);
          hitAny = true;
        }
        f.energy = Math.min(f.maxEnergy, f.energy + MELEE_ENERGY_GAIN);
      }
    }
    if (hitAny && f.fruitId === 'relampago' && f.lightningOrbs < LIGHTNING_MAX_ORBS) {
      f.lightningOrbHitAccum += 1;
      if (f.lightningOrbHitAccum >= 2) {
        f.lightningOrbHitAccum = 0;
        f.lightningOrbs = Math.min(LIGHTNING_MAX_ORBS, f.lightningOrbs + 1);
      }
    }
    return;
  }

  if (action === 'skill' && slot) {
    const def = FRUITS[f.fruitId];
    const ab = def.abilities[slot];
    if (f.cooldowns[slot] > 0 || f.energy < ab.energyCost) return;
    if (f.fruitId === 'relampago' && ab.effect === 'blink') {
      if (f.lightningOrbs < 1) return;
      f.lightningOrbs -= 1;
    }
    const cr = Math.max(0, Math.min(1, chargeRatio));

    f.energy -= ab.energyCost;
    f.cooldowns[slot] = ab.cooldown;
    f.attackAnim = 0.34;
    room.pendingEvents.push({
      type: 'sfx',
      x: f.x,
      y: f.y,
      z: f.z,
      sfxName: 'cast',
      fruitId: f.fruitId,
    });

    // Pure manual crosshair aim for players; bots still target opponents
    const botTarget = f.isBot ? findNearestEnemy(room, f) : null;
    const originY = f.y + 1.55;
    let dirX3 = Math.sin(f.inputAimYaw);
    let dirY3 = 0;
    let dirZ3 = Math.cos(f.inputAimYaw);
    let targetGroundDist = ab.range * 0.65;

    const aimPt =
      !f.isBot && manualAim
        ? manualAim
        : !f.isBot &&
          f.inputAimX !== undefined &&
          f.inputAimY !== undefined &&
          f.inputAimZ !== undefined
        ? { x: f.inputAimX, y: f.inputAimY, z: f.inputAimZ }
        : null;

    if (botTarget) {
      const dx = botTarget.x - f.x;
      const dy = botTarget.y + 1.4 - originY;
      const dz = botTarget.z - f.z;
      const d3 = Math.hypot(dx, dy, dz);
      if (d3 > 0.1) {
        dirX3 = dx / d3;
        dirY3 = dy / d3;
        dirZ3 = dz / d3;
      }
      targetGroundDist = Math.min(ab.range, Math.hypot(dx, dz));
    } else if (aimPt) {
      const dx = aimPt.x - f.x;
      const dy = aimPt.y - originY;
      const dz = aimPt.z - f.z;
      const d3 = Math.hypot(dx, dy, dz);
      if (d3 > 0.1) {
        dirX3 = dx / d3;
        dirY3 = dy / d3;
        dirZ3 = dz / d3;
      }
      targetGroundDist = Math.min(ab.range, Math.max(2.0, Math.hypot(dx, dz)));
    }

    const hLen = Math.hypot(dirX3, dirZ3);
    const dirX = hLen > 0.001 ? dirX3 / hLen : Math.sin(f.inputAimYaw);
    const dirZ = hLen > 0.001 ? dirZ3 / hLen : Math.cos(f.inputAimYaw);
    f.facing = Math.atan2(dirX, dirZ);

    let baseBonusMult = 1.0;
    let bonusTag: string | undefined;
    // Luz passive: airborne bonus (+20%)
    if (f.fruitId === 'luz' && !f.onGround) {
      baseBonusMult *= 1.2;
      bonusTag = 'AÉREO +20%';
    }
    // Relámpago X recharges kinetic
    if (f.fruitId === 'relampago' && slot === 'X') {
      f.kineticCharge = Math.min(100, f.kineticCharge + 35);
    }

    const sx = f.x + dirX * 1.4;
    const sz = f.z + dirZ * 1.4;

    if (ab.effect === 'projectile') {
      if (f.fruitId === 'llama' && slot === 'Z') {
        // 5 rapid sequential projectiles with small explosion (500 dmg + 2s burn of 100)
        const spd = 26;
        for (let i = 0; i < 5; i++) {
          room.projectiles.push({
            id: room.nextEntityId++,
            ownerId: f.id,
            fruitId: f.fruitId,
            ability: ab,
            x: sx,
            y: originY,
            z: sz,
            vx: dirX3 * spd,
            vy: dirY3 * spd,
            vz: dirZ3 * spd,
            life: Math.max(0.95, ab.range / spd),
            radius: ab.radius,
            damageMult: baseBonusMult,
            delay: i * 0.085,
            explodeRadius: 2.2,
            burnTickDamage: 100,
          });
        }
      } else {
        room.projectiles.push({
          id: room.nextEntityId++,
          ownerId: f.id,
          fruitId: f.fruitId,
          ability: ab,
          x: sx,
          y: originY,
          z: sz,
          vx: dirX3 * 23,
          vy: dirY3 * 23,
          vz: dirZ3 * 23,
          life: Math.max(0.85, ab.range / 23),
          radius: f.giantTimer > 0 && f.fruitId === 'buda' ? ab.radius * 1.25 : ab.radius,
          damageMult: baseBonusMult,
        });
      }
    } else if (ab.effect === 'volley') {
      const baseYaw = Math.atan2(dirX, dirZ);
      const horizScale = Math.max(0.01, Math.hypot(dirX3, dirZ3));
      for (let i = -1; i <= 1; i++) {
        const ang = baseYaw + i * 0.19;
        const pvx = Math.sin(ang) * horizScale * 26;
        const pvy = dirY3 * 26;
        const pvz = Math.cos(ang) * horizScale * 26;
        room.projectiles.push({
          id: room.nextEntityId++,
          ownerId: f.id,
          fruitId: f.fruitId,
          ability: { ...ab, damage: Math.round(ab.damage * 0.44) },
          x: sx,
          y: originY,
          z: sz,
          vx: pvx,
          vy: pvy,
          vz: pvz,
          life: 1.05,
          radius: ab.radius,
          damageMult: baseBonusMult,
        });
      }
    } else if (ab.effect === 'fire_sphere') {
      room.pendingEvents.push({
        type: 'fire_sphere',
        x: f.x,
        y: f.y + 1.35,
        z: f.z,
        radius: ab.radius,
        duration: 1.15,
        colorHex: def.hexPrimary,
      });
      room.pendingEvents.push({
        type: 'ring',
        x: f.x,
        y: 0.14,
        z: f.z,
        radius: ab.radius,
        colorHex: def.hexAccent,
      });
      room.pendingEvents.push({
        type: 'particles',
        x: f.x,
        y: f.y + 1.35,
        z: f.z,
        colorHex: def.hexPrimary,
        count: 14,
      });
      const hitRadius = ab.radius + 0.9;
      for (const opp of room.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        const dist = Math.hypot(opp.x - f.x, opp.z - f.z);
        if (dist <= hitRadius && Math.abs(opp.y - f.y) < 3.0) {
          const landed = applyDamageServer(
            room,
            f,
            opp,
            ab.damage,
            0,
            0,
            0,
            ab.statusEffect,
            ab.statusDuration,
            true,
            baseBonusMult,
            bonusTag
          );
          if (landed) {
            opp.rootTimer = Math.max(opp.rootTimer, 1.5);
            opp.vx = 0;
            opp.vz = 0;
            room.pendingEvents.push({
              type: 'damage_text',
              x: opp.x,
              y: opp.y + 3.4,
              z: opp.z,
              text: '¡INMOVILIZADO!',
              subText: '1.5s',
              colorCss: '#f97316',
            });
          }
        }
      }
    } else if (ab.effect === 'beam') {
      const isLlamaBeam = f.fruitId === 'llama' && slot === 'X';
      const beamThickness = isLlamaBeam ? 2.0 : 0.72;
      const endX = sx + dirX3 * ab.range;
      const endY = Math.max(0.15, originY + dirY3 * ab.range);
      const endZ = sz + dirZ3 * ab.range;
      room.pendingEvents.push({
        type: 'beam',
        x: sx,
        y: originY,
        z: sz,
        endX,
        endY,
        endZ,
        radius: beamThickness,
        colorHex: def.hexPrimary,
      });
      const segX = endX - sx;
      const segY = endY - originY;
      const segZ = endZ - sz;
      const segLenSq = Math.max(0.01, segX * segX + segY * segY + segZ * segZ);
      const hitRadius = isLlamaBeam ? ab.radius + 0.9 : ab.radius + 1.25;
      for (const opp of room.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        const oppY = opp.y + (opp.giantTimer > 0 ? 2.2 : 1.45);
        const t = Math.max(
          0,
          Math.min(
            1,
            ((opp.x - sx) * segX + (oppY - originY) * segY + (opp.z - sz) * segZ) / segLenSq
          )
        );
        const cx = sx + segX * t;
        const cy = originY + segY * t;
        const cz = sz + segZ * t;
        if (Math.hypot(opp.x - cx, oppY - cy, opp.z - cz) <= hitRadius) {
          let m = baseBonusMult;
          let tag = bonusTag;
          if (isLlamaBeam && opp.burnTimer > 0) {
            m *= 1.25;
            tag = 'COMBO ÍGNEO';
          }
          const distFromCaster = Math.hypot(opp.x - f.x, opp.z - f.z);
          if (f.fruitId === 'luz' && distFromCaster > 11 && !tag) {
            m *= 1.2;
            tag = 'DISTANCIA +20%';
          }
          applyDamageServer(
            room,
            f,
            opp,
            ab.damage,
            dirX,
            dirZ,
            ab.knockback,
            ab.statusEffect,
            ab.statusDuration,
            slot === 'C' || isLlamaBeam,
            m,
            tag
          );
        }
      }
    } else if (ab.effect === 'pillar' || ab.effect === 'sky_bolt') {
      const px = f.x + dirX * targetGroundDist;
      const pz = f.z + dirZ * targetGroundDist;
      room.pendingEvents.push({
        type: 'pillar',
        x: px,
        y: 0,
        z: pz,
        radius: ab.radius * (ab.effect === 'sky_bolt' ? 0.5 : 0.78),
        height: ab.effect === 'sky_bolt' ? 22 : 11,
        colorHex: ab.effect === 'sky_bolt' ? def.hexAccent : def.hexPrimary,
      });
      room.pendingEvents.push({
        type: 'ring',
        x: px,
        y: 0.14,
        z: pz,
        radius: ab.radius,
        colorHex: def.hexPrimary,
      });
      for (const opp of room.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        if (Math.hypot(opp.x - px, opp.z - pz) <= ab.radius + 1.0) {
          let m = baseBonusMult;
          let tag = bonusTag;
          if (f.fruitId === 'llama' && slot === 'X' && opp.burnTimer > 0) {
            m *= 1.25;
            tag = 'COMBO ÍGNEO';
          }
          if (f.fruitId === 'relampago' && slot === 'C' && opp.isBlocking) {
            m *= 1.2;
            tag = 'SOBRECARGA';
          }
          applyDamageServer(
            room,
            f,
            opp,
            ab.damage,
            dirX,
            dirZ,
            ab.knockback,
            ab.statusEffect,
            ab.statusDuration,
            true,
            m,
            tag
          );
        }
      }
    } else if (ab.effect === 'dash_burst') {
      f.vx = dirX * 28;
      f.vz = dirZ * 28;
      f.dashTimer = 0.22;
      const bx = f.x + dirX * 3.8;
      const bz = f.z + dirZ * 3.8;
      const radius = bonusTag ? ab.radius * 1.2 : ab.radius;
      room.pendingEvents.push({
        type: 'ring',
        x: bx,
        y: 0.14,
        z: bz,
        radius,
        colorHex: def.hexPrimary,
      });
      room.pendingEvents.push({
        type: 'particles',
        x: bx,
        y: 1.3,
        z: bz,
        colorHex: def.hexAccent,
        count: 14,
      });
      for (const opp of room.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        const d1 = Math.hypot(opp.x - f.x, opp.z - f.z);
        const d2 = Math.hypot(opp.x - bx, opp.z - bz);
        if (Math.min(d1, d2) <= radius + 1.0) {
          applyDamageServer(
            room,
            f,
            opp,
            ab.damage,
            dirX,
            dirZ,
            ab.knockback,
            ab.statusEffect,
            ab.statusDuration,
            true,
            baseBonusMult,
            bonusTag
          );
        }
      }
    } else if (ab.effect === 'freeze_ring' || ab.effect === 'aoe_slam') {
      const radius = f.fruitId === 'buda' && f.giantTimer > 0 ? ab.radius * 1.15 : ab.radius;
      room.pendingEvents.push({
        type: 'ring',
        x: f.x,
        y: 0.14,
        z: f.z,
        radius,
        colorHex: def.hexPrimary,
      });
      room.pendingEvents.push({
        type: 'pillar',
        x: f.x,
        y: 0,
        z: f.z,
        radius: radius * 0.4,
        height: 5.2,
        colorHex: def.hexAccent,
      });
      if (ab.statusEffect === 'shield') {
        f.shieldTimer = ab.statusDuration ?? 2.5;
        room.pendingEvents.push({
          type: 'damage_text',
          x: f.x,
          y: f.y + 3.0,
          z: f.z,
          text: 'ESCUDO',
          colorCss: '#fbbf24',
        });
      }
      for (const opp of room.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        const dist = Math.hypot(opp.x - f.x, opp.z - f.z);
        if (dist <= radius + 1.0) {
          let m = baseBonusMult;
          let tag = bonusTag;
          if (f.fruitId === 'hielo' && slot === 'C' && (opp.slowTimer > 0 || opp.freezeTimer > 0)) {
            m *= 1.25;
            tag = 'CRISTAL +25%';
          }
          const len = Math.max(0.01, dist);
          applyDamageServer(
            room,
            f,
            opp,
            ab.damage,
            (opp.x - f.x) / len,
            (opp.z - f.z) / len,
            ab.knockback,
            ab.statusEffect === 'shield' ? 'none' : ab.statusEffect,
            ab.statusDuration,
            true,
            m,
            tag
          );
        }
      }
    } else if (ab.effect === 'lava_pool') {
      const rm = getRoomMap(room);
      const px = Math.max(-rm.halfX + 2.5, Math.min(rm.halfX - 2.5, f.x + dirX * targetGroundDist));
      const pz = Math.max(-rm.halfZ + 2.5, Math.min(rm.halfZ - 2.5, f.z + dirZ * targetGroundDist));
      room.pools.push({
        id: room.nextEntityId++,
        ownerId: f.id,
        fruitId: f.fruitId,
        x: px,
        z: pz,
        radius: ab.radius,
        life: 4.5,
        tickTimer: 0.08,
        damagePerTick: Math.round(ab.damage * 0.28),
      });
    } else if (ab.effect === 'giant_buff') {
      f.giantTimer = ab.statusDuration ?? 6.0;
      room.pendingEvents.push({
        type: 'ring',
        x: f.x,
        y: 0.14,
        z: f.z,
        radius: ab.radius,
        colorHex: def.hexPrimary,
      });
      room.pendingEvents.push({
        type: 'damage_text',
        x: f.x,
        y: f.y + 3.4,
        z: f.z,
        text: '¡TITÁN!',
        subText: '+Defensa / Alcance',
        colorCss: '#fbbf24',
        heavy: true,
      });
      for (const opp of room.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        const dist = Math.hypot(opp.x - f.x, opp.z - f.z);
        if (dist <= ab.radius + 1.0) {
          const len = Math.max(0.01, dist);
          applyDamageServer(
            room,
            f,
            opp,
            ab.damage,
            (opp.x - f.x) / len,
            (opp.z - f.z) / len,
            ab.knockback,
            'none',
            undefined,
            true
          );
        }
      }
    } else if (ab.effect === 'blink') {
      const bdirX = Math.hypot(f.inputMoveX, f.inputMoveZ) > 0.1 ? f.inputMoveX : dirX;
      const bdirZ = Math.hypot(f.inputMoveX, f.inputMoveZ) > 0.1 ? f.inputMoveZ : dirZ;
      const blen = Math.max(0.01, Math.hypot(bdirX, bdirZ));
      const rmBlink = getRoomMap(room);
      const targetBlink = resolveFighterMapCollision(
        rmBlink,
        f.x + (bdirX / blen) * ab.range,
        f.y,
        f.z + (bdirZ / blen) * ab.range,
        0.72
      );
      room.pendingEvents.push({
        type: 'beam',
        x: f.x,
        y: f.y + 1.4,
        z: f.z,
        endX: targetBlink.x,
        endY: Math.max(f.y, targetBlink.floorY) + 1.4,
        endZ: targetBlink.z,
        colorHex: def.hexAccent,
      });
      f.x = targetBlink.x;
      f.z = targetBlink.z;
      if (f.y < targetBlink.floorY) f.y = targetBlink.floorY;
      f.facing = Math.atan2(bdirX, bdirZ);
      if (f.fruitId === 'relampago') {
        f.kineticCharge = Math.min(100, f.kineticCharge + 40);
      }
      room.pendingEvents.push({
        type: 'particles',
        x: f.x,
        y: f.y + 1.3,
        z: f.z,
        colorHex: def.hexPrimary,
        count: 10,
      });
    } else if (ab.effect === 'flight_dash') {
      if (f.fruitId === 'llama') {
        f.flightTimer = 4.0;
        f.flightTrailTimer = 0;
        f.slowTimer = 0;
        f.onGround = false;
        f.vy = Math.max(f.vy, 8.5);
        room.pendingEvents.push({
          type: 'ring',
          x: f.x,
          y: 0.14,
          z: f.z,
          radius: ab.radius,
          colorHex: def.hexPrimary,
        });
        room.pendingEvents.push({
          type: 'particles',
          x: f.x,
          y: f.y + 1.0,
          z: f.z,
          colorHex: def.hexAccent,
          count: 12,
        });
        room.pendingEvents.push({
          type: 'damage_text',
          x: f.x,
          y: f.y + 3.2,
          z: f.z,
          text: '¡VUELO!',
          subText: '4s · VEL. ×2',
          colorCss: '#f97316',
        });
        room.pendingEvents.push({ type: 'sfx', x: f.x, y: f.y, z: f.z, sfxName: 'dash' });
      } else if (f.fruitId === 'hielo') {
        f.skateTimer = 4.0;
        f.flightMode = 'ice_skate';
        f.slowTimer = 0;
        f.trailTickTimer = 0;
        room.pendingEvents.push({ type: 'ring', x: f.x, y: 0.14, z: f.z, radius: ab.radius, colorHex: 0x7dd3fc });
        room.pendingEvents.push({ type: 'damage_text', x: f.x, y: f.y + 3.1, z: f.z, text: '¡PATINAJE!', colorCss: '#38bdf8' });
      } else if (f.fruitId === 'magma') {
        if (f.awakened) {
          f.flightTimer = 3.2;
          f.flightMode = 'magma_mount';
          f.shieldTimer = Math.max(f.shieldTimer, 3.2);
          f.onGround = false;
          f.vy = Math.max(f.vy, 7.5);
          room.pendingEvents.push({ type: 'damage_text', x: f.x, y: f.y + 3.2, z: f.z, text: '¡MONTURA!', colorCss: '#ea580c' });
        } else {
          f.magmaFloorTimer = 3.5;
          f.flightMode = 'magma_floor';
          f.shieldTimer = Math.max(f.shieldTimer, 1.8);
          f.trailTickTimer = 0;
          room.pools.push({ id: room.nextEntityId++, ownerId: f.id, fruitId: 'magma', x: f.x, z: f.z, radius: 2.8, life: 3.5, tickTimer: 0.1, damagePerTick: 220 });
          room.pendingEvents.push({ type: 'damage_text', x: f.x, y: f.y + 3.1, z: f.z, text: '¡PISO MAGMA!', colorCss: '#fb923c' });
        }
      } else if (f.fruitId === 'luz') {
        f.flightTimer = 4.0;
        f.flightMode = 'light_flight';
        f.onGround = false;
        f.vy = Math.max(f.vy, 9.0);
        room.pendingEvents.push({ type: 'ring', x: f.x, y: 0.14, z: f.z, radius: ab.radius, colorHex: def.hexPrimary });
        room.pendingEvents.push({ type: 'damage_text', x: f.x, y: f.y + 3.2, z: f.z, text: f.awakened ? '¡VUELO ÁGIL!' : '¡VUELO LUZ!', colorCss: '#fde047' });
      } else if (f.fruitId === 'arena') {
        f.flightTimer = 4.2;
        f.flightMode = f.awakened ? 'sand_tornado_flight' : 'sand_flight_base';
        f.onGround = false;
        f.vy = Math.max(f.vy, 8.2);
        room.pendingEvents.push({ type: 'ring', x: f.x, y: 0.14, z: f.z, radius: ab.radius, colorHex: 0xfde68a });
        room.pendingEvents.push({ type: 'damage_text', x: f.x, y: f.y + 3.2, z: f.z, text: f.awakened ? '¡TORNADO FLIGHT!' : '¡SAND FLIGHT!', colorCss: '#fde68a' });
      } else {
        const fdirX = Math.hypot(f.inputMoveX, f.inputMoveZ) > 0.1 ? f.inputMoveX : dirX;
        const fdirZ = Math.hypot(f.inputMoveX, f.inputMoveZ) > 0.1 ? f.inputMoveZ : dirZ;
        const flen = Math.max(0.01, Math.hypot(fdirX, fdirZ));
        const nx = fdirX / flen;
        const nz = fdirZ / flen;
        f.vx = nx * 30;
        f.vz = nz * 30;
        f.vy = f.fruitId === 'buda' ? 20.5 : 3.2;
        f.onGround = false;
        f.dashTimer = 0.28;
        f.facing = Math.atan2(nx, nz);
        if (ab.statusEffect === 'shield') {
          f.shieldTimer = Math.max(f.shieldTimer, ab.statusDuration ?? 1.4);
        }
        room.pendingEvents.push({
          type: 'ring',
          x: f.x,
          y: 0.14,
          z: f.z,
          radius: ab.radius,
          colorHex: def.hexPrimary,
        });
        if (ab.damage > 0) {
          for (const opp of room.fighters.values()) {
            if (opp.id === f.id || !opp.alive) continue;
            const dist = Math.hypot(opp.x - f.x, opp.z - f.z);
            if (dist <= ab.radius + 1.8) {
              const landed = applyDamageServer(
                room,
                f,
                opp,
                ab.damage,
                nx,
                nz,
                ab.knockback,
                ab.statusEffect === 'shield' ? 'burn' : ab.statusEffect,
                ab.statusDuration ?? 1.6,
                f.fruitId === 'buda'
              );
              if (landed && f.fruitId === 'buda') {
                opp.rootTimer = Math.max(opp.rootTimer, 0.6);
              }
            }
          }
        }
      }
    } else if (ab.effect === 'sand_blade') {
      const spd = 38;
      room.projectiles.push({
        id: room.nextEntityId++,
        ownerId: f.id,
        fruitId: f.fruitId,
        ability: ab,
        x: sx,
        y: originY,
        z: sz,
        vx: dirX3 * spd,
        vy: dirY3 * spd,
        vz: dirZ3 * spd,
        life: Math.max(0.9, ab.range / spd),
        radius: ab.radius,
        damageMult: baseBonusMult,
        stunDuration: 0.75,
        breaksGuard: true,
        breaksHaki: true,
        launchUp: true,
      });
    } else if (ab.effect === 'sand_coffin') {
      const castId = room.nextEntityId++;
      const baseYaw = Math.atan2(dirX, dirZ);
      const horizScale = Math.max(0.01, Math.hypot(dirX3, dirZ3));
      const spd = 29;
      for (const offset of [-0.08, 0.08]) {
        const ang = baseYaw + offset;
        room.projectiles.push({
          id: room.nextEntityId++,
          ownerId: f.id,
          fruitId: f.fruitId,
          ability: ab,
          x: sx,
          y: originY,
          z: sz,
          vx: Math.sin(ang) * horizScale * spd,
          vy: dirY3 * spd,
          vz: Math.cos(ang) * horizScale * spd,
          life: Math.max(0.85, ab.range / spd),
          radius: ab.radius,
          damageMult: baseBonusMult,
          isSandCoffin: true,
          castId,
        });
      }
    } else if (ab.effect === 'sand_tornado') {
      room.sandTornadoes.push({
        ownerId: f.id,
        x: f.x + dirX * 2.2,
        y: Math.max(0, f.y - 0.1),
        z: f.z + dirZ * 2.2,
        vx: dirX * 11,
        vz: dirZ * 11,
        radius: ab.radius,
        life: 3.2,
        tickTimer: 0.05,
        damagePerTick: ab.damage,
      });
      room.pendingEvents.push({ type: 'ring', x: f.x + dirX * 2.2, y: Math.max(0.18, f.y), z: f.z + dirZ * 2.2, radius: ab.radius * 0.85, colorHex: 0xfde68a });
    } else if (ab.effect === 'deep_sand') {
      const spd = 24;
      room.projectiles.push({
        id: room.nextEntityId++,
        ownerId: f.id,
        fruitId: f.fruitId,
        ability: ab,
        x: sx,
        y: originY,
        z: sz,
        vx: dirX3 * spd,
        vy: dirY3 * spd,
        vz: dirZ3 * spd,
        life: Math.max(0.85, ab.range / spd),
        radius: 1.4,
        damageMult: baseBonusMult,
        isDeepSandOrb: true,
      });
    } else if (ab.effect === 'ice_wave') {
      const hitSet = new Set<string>();
      for (let i = 1; i <= 4; i++) {
        const wx = f.x + dirX * (i * 3.2);
        const wz = f.z + dirZ * (i * 3.2);
        room.pendingEvents.push({ type: 'pillar', x: wx, y: 0, z: wz, radius: 1.5 + i * 0.28, height: 3.0 + i * 0.75, colorHex: 0x38bdf8 });
        room.pendingEvents.push({ type: 'ring', x: wx, y: 0.14, z: wz, radius: ab.radius + i * 0.25, colorHex: 0xe0f2fe });
        for (const opp of room.fighters.values()) {
          if (opp.id === f.id || !opp.alive || hitSet.has(opp.id)) continue;
          if (Math.hypot(opp.x - wx, opp.z - wz) <= ab.radius + 1.1 && Math.abs(opp.y - f.y) < 4.0) {
            hitSet.add(opp.id);
            applyDamageServer(room, f, opp, ab.damage, dirX, dirZ, ab.knockback, 'freeze', ab.statusDuration ?? 1.5, true, baseBonusMult, bonusTag);
          }
        }
      }
    } else if (ab.effect === 'pull_orb' || ab.effect === 'charge_sphere') {
      const rmOrb = getRoomMap(room);
      const px = Math.max(-rmOrb.halfX + 2, Math.min(rmOrb.halfX - 2, f.x + dirX * targetGroundDist));
      const pz = Math.max(-rmOrb.halfZ + 2, Math.min(rmOrb.halfZ - 2, f.z + dirZ * targetGroundDist));
      const scale = ab.effect === 'charge_sphere' ? 0.75 + cr * 0.65 : 1.0;
      room.pendingBlasts.push({
        ownerId: f.id,
        fruitId: f.fruitId,
        x: px,
        y: 1.2,
        z: pz,
        radius: ab.radius * scale,
        damage: Math.round(ab.damage * (ab.effect === 'charge_sphere' ? 0.8 + cr * 0.55 : 1.0)),
        knockback: ab.knockback,
        statusEffect: ab.statusEffect,
        statusDuration: ab.statusDuration,
        bonusMult: baseBonusMult,
        bonusTag: ab.effect === 'charge_sphere' ? 'ESFERA VOLTAICA' : bonusTag,
        delay: 0.45,
        poolLife: 0,
        poolDamagePerTick: 0,
        rootDuration: ab.effect === 'pull_orb' ? 0.75 : 0.9,
        colorHex: def.hexPrimary,
        telegraph: true,
      });
      room.pendingEvents.push({ type: 'ring', x: px, y: 0.14, z: pz, radius: ab.radius * scale, colorHex: 0xfde047 });
    } else if (ab.effect === 'charge_beam' || ab.effect === 'multi_dash_finisher') {
      const isDash = ab.effect === 'multi_dash_finisher';
      const endX = f.x + dirX * ab.range;
      const endZ = f.z + dirZ * ab.range;
      room.pendingEvents.push({ type: 'beam', x: sx, y: originY, z: sz, endX, endY: originY, endZ, radius: isDash ? 1.1 : ab.radius, colorHex: def.hexPrimary });
      if (isDash) {
        const rmD = getRoomMap(room);
        const dest = resolveFighterMapCollision(rmD, endX, f.y, endZ, 0.72);
        f.x = dest.x;
        f.z = dest.z;
      }
      for (const opp of room.fighters.values()) {
        if (opp.id === f.id || !opp.alive) continue;
        const dSeg = Math.hypot(opp.x - (f.x + endX) * 0.5, opp.z - (f.z + endZ) * 0.5);
        if (dSeg <= ab.range * 0.6 + ab.radius) {
          applyDamageServer(room, f, opp, isDash ? Math.round(ab.damage * 2.2) : ab.damage * 2, dirX, dirZ, ab.knockback, ab.statusEffect, ab.statusDuration, true, baseBonusMult, bonusTag);
        }
      }
    } else if (ab.effect === 'telegraph_strike' || ab.effect === 'meteor_rain') {
      const rmT = getRoomMap(room);
      const count = ab.effect === 'meteor_rain' ? 4 : 1;
      for (let i = 0; i < count; i++) {
        const ox = count === 1 ? 0 : (Math.random() - 0.5) * 8;
        const oz = count === 1 ? 0 : (Math.random() - 0.5) * 8;
        const px = Math.max(-rmT.halfX + 2, Math.min(rmT.halfX - 2, f.x + dirX * targetGroundDist + ox));
        const pz = Math.max(-rmT.halfZ + 2, Math.min(rmT.halfZ - 2, f.z + dirZ * targetGroundDist + oz));
        room.pendingEvents.push({ type: 'ring', x: px, y: 0.14, z: pz, radius: ab.radius * 0.9, colorHex: def.hexAccent });
        room.pendingBlasts.push({
          ownerId: f.id,
          fruitId: f.fruitId,
          x: px,
          y: 0.8,
          z: pz,
          radius: ab.radius,
          damage: ab.damage,
          knockback: ab.knockback,
          statusEffect: ab.statusEffect,
          statusDuration: ab.statusDuration,
          bonusMult: baseBonusMult,
          bonusTag: ab.effect === 'telegraph_strike' ? 'JUICIO' : 'METEORO',
          delay: 0.45 + i * 0.18,
          poolLife: ab.effect === 'meteor_rain' ? 4.0 : 0,
          poolDamagePerTick: ab.effect === 'meteor_rain' ? 280 : 0,
          colorHex: def.hexPrimary,
          telegraph: true,
        });
      }
    } else if (ab.effect === 'ultimate_barrage') {
      const rmUlt = getRoomMap(room);
      if (f.fruitId === 'llama') {
        let ux = Math.max(-rmUlt.halfX + 2, Math.min(rmUlt.halfX - 2, f.x + dirX * targetGroundDist));
        let uz = Math.max(-rmUlt.halfZ + 2, Math.min(rmUlt.halfZ - 2, f.z + dirZ * targetGroundDist));
        let baseY = 0;

        if (botTarget) {
          ux = Math.max(-rmUlt.halfX + 2, Math.min(rmUlt.halfX - 2, botTarget.x));
          uz = Math.max(-rmUlt.halfZ + 2, Math.min(rmUlt.halfZ - 2, botTarget.z));
          baseY = botTarget.y;
        } else {
          let bestEnemy: ServerFighter | null = null;
          let bestDist = 5.5;
          for (const opp of room.fighters.values()) {
            if (opp.id === f.id || !opp.alive) continue;
            if (Math.hypot(opp.x - f.x, opp.z - f.z) > ab.range + 2) continue;
            const dAim = Math.hypot(opp.x - ux, opp.z - uz);
            if (dAim < bestDist) {
              bestDist = dAim;
              bestEnemy = opp;
            }
          }
          if (bestEnemy) {
            ux = bestEnemy.x;
            uz = bestEnemy.z;
            baseY = bestEnemy.y;
          }
        }

        const orbY = baseY + 4.0;
        room.pendingEvents.push({
          type: 'grow_fireball',
          x: ux,
          y: orbY,
          z: uz,
          startRadius: 0.5,
          radius: ab.radius,
          duration: 0.9,
          colorHex: def.hexPrimary,
        });
        room.pendingBlasts.push({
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
          bonusMult: baseBonusMult,
          bonusTag: bonusTag ?? 'SOL DESTRUCTOR',
          delay: 0.55,
          poolLife: 4.5,
          poolDamagePerTick: 320,
        });
      } else {
        const ux = Math.max(-rmUlt.halfX + 2, Math.min(rmUlt.halfX - 2, f.x + dirX * targetGroundDist));
        const uz = Math.max(-rmUlt.halfZ + 2, Math.min(rmUlt.halfZ - 2, f.z + dirZ * targetGroundDist));
        room.pendingEvents.push({
          type: 'pillar',
          x: ux,
          y: 0,
          z: uz,
          radius: ab.radius * 0.72,
          height: 24,
          colorHex: def.hexPrimary,
        });
        room.pendingEvents.push({
          type: 'ring',
          x: ux,
          y: 0.14,
          z: uz,
          radius: ab.radius,
          colorHex: def.hexAccent,
        });
        room.pendingEvents.push({
          type: 'particles',
          x: ux,
          y: 2.2,
          z: uz,
          colorHex: def.hexPrimary,
          count: 20,
          heavy: true,
        });
        if (f.fruitId === 'magma') {
          room.pools.push({
            id: room.nextEntityId++,
            ownerId: f.id,
            fruitId: f.fruitId,
            x: ux,
            z: uz,
            radius: 5.5,
            life: 5.0,
            tickTimer: 0.15,
            damagePerTick: 500,
          });
        }
        for (const opp of room.fighters.values()) {
          if (opp.id === f.id || !opp.alive) continue;
          const d = Math.hypot(opp.x - ux, opp.z - uz);
          if (d <= ab.radius + 1.1) {
            let m = baseBonusMult;
            let tag = bonusTag ?? 'DEFINITIVA';
            if (f.fruitId === 'luz' && !f.onGround) {
              m *= 1.25;
              tag = 'SOLAR +25%';
            }
            const len = Math.max(0.01, d);
            applyDamageServer(
              room,
              f,
              opp,
              ab.damage,
              (opp.x - ux) / len,
              (opp.z - uz) / len,
              ab.knockback,
              ab.statusEffect,
              ab.statusDuration,
              true,
              m,
              tag
            );
          }
        }
      }
    }
  }
}

function updateBotAi(room: ServerRoom, f: ServerFighter, dt: number): void {
  const opp = findNearestEnemy(room, f);
  if (!opp) {
    f.aiMoveX = 0;
    f.aiMoveZ = 0;
    f.aiBlock = false;
    return;
  }

  const dx = opp.x - f.x;
  const dz = opp.z - f.z;
  const dist = Math.hypot(dx, dz);
  const diff = room.cpuDifficulty;

  f.aiDecisionTimer -= dt;
  if (f.aiDecisionTimer <= 0) {
    f.aiDecisionTimer = diff === 'dificil' ? 0.18 : diff === 'normal' ? 0.3 : 0.5;
    f.aiBlock = false;

    for (const p of room.projectiles) {
      if (p.ownerId !== f.id && Math.hypot(p.x - f.x, p.z - f.z) < 8) {
        if (Math.random() < (diff === 'dificil' ? 0.68 : diff === 'normal' ? 0.38 : 0.14)) {
          if (f.dashCooldown <= 0 && Math.random() < 0.5) {
            handleActionServer(room, f, 'dash');
          } else {
            f.aiBlock = true;
          }
        }
      }
    }

    const ideal = f.fruitId === 'buda' ? 3.5 : f.fruitId === 'luz' ? 12 : 7.5;
    let mx = 0;
    let mz = 0;
    if (dist > ideal + 2) {
      mx = dx / Math.max(0.1, dist);
      mz = dz / Math.max(0.1, dist);
    } else if (dist < ideal - 2) {
      mx = -dx / Math.max(0.1, dist);
      mz = -dz / Math.max(0.1, dist);
    }
    const strafe = Math.sin(room.matchElapsed * 1.3 + f.slot) * 0.55;
    mx += (-dz / Math.max(0.1, dist)) * strafe;
    mz += (dx / Math.max(0.1, dist)) * strafe;
    f.aiMoveX = mx;
    f.aiMoveZ = mz;
    f.inputAimYaw = Math.atan2(dx, dz);

    const skillChance = diff === 'dificil' ? 0.78 : diff === 'normal' ? 0.48 : 0.25;
    if (dist < 3.6 && Math.random() < 0.7) {
      handleActionServer(room, f, 'melee');
    } else if (Math.random() < skillChance) {
      const def = FRUITS[f.fruitId];
      if (f.cooldowns.V <= 0 && f.energy >= def.abilities.V.energyCost && dist < 20) {
        handleActionServer(room, f, 'skill', 'V');
      } else if (f.cooldowns.C <= 0 && f.energy >= def.abilities.C.energyCost && dist < 17) {
        handleActionServer(room, f, 'skill', 'C');
      } else if (f.cooldowns.X <= 0 && f.energy >= def.abilities.X.energyCost && dist < 16) {
        handleActionServer(room, f, 'skill', 'X');
      } else if (f.cooldowns.Z <= 0 && f.energy >= def.abilities.Z.energyCost && dist < 24) {
        handleActionServer(room, f, 'skill', 'Z');
      } else if (f.cooldowns.B <= 0 && f.energy >= def.abilities.B.energyCost && dist > 11) {
        handleActionServer(room, f, 'skill', 'B');
      }
    }
  }

  f.inputMoveX = f.aiMoveX;
  f.inputMoveZ = f.aiMoveZ;
  f.isBlocking = f.aiBlock && f.energy >= 2;
}

function checkRoomVictory(room: ServerRoom): void {
  if (room.status !== 'playing') return;
  const all = Array.from(room.fighters.values());
  const alive = all.filter((f) => f.alive);

  if (all.length >= 2 && alive.length <= 1) {
    finishRoomMatch(room, alive[0] || null);
  } else if (all.length === 1 && alive.length === 0) {
    finishRoomMatch(room, null);
  }
}

function finishRoomMatch(room: ServerRoom, winner: ServerFighter | null): void {
  room.status = 'finished';
  const standings = Array.from(room.fighters.values())
    .sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (b.kills !== a.kills) return b.kills - a.kills;
      return b.damageDealt - a.damageDealt;
    })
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

  const result: MatchEndResult = {
    winnerId: winner ? winner.id : standings[0]?.id ?? 'draw',
    winnerName: winner ? winner.name : standings[0]?.name ?? 'Empate',
    standings,
    durationSec: room.matchElapsed,
  };

  broadcastRoom(room, { type: 'match_end', result });
  broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
}

function tickRoom(room: ServerRoom, dt: number): void {
  if (room.status !== 'playing') return;
  room.matchElapsed += dt;
  room.timerSec -= dt;

  if (room.timerSec <= 0) {
    room.timerSec = 0;
    const alive = Array.from(room.fighters.values()).filter((f) => f.alive);
    alive.sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp || b.damageDealt - a.damageDealt);
    finishRoomMatch(room, alive[0] || null);
    return;
  }

  for (const f of room.fighters.values()) {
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
    f.attackAnim = Math.max(0, f.attackAnim - dt);
    f.hitFlash = Math.max(0, f.hitFlash - dt);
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
    const rmEdge = getRoomMap(room);
    if (
      f.fruitId === 'arena' &&
      (Math.abs(f.x) >= rmEdge.halfX - 1.2 || Math.abs(f.z) >= rmEdge.halfZ - 1.2 || f.y < -0.1)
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
        const dmg = f.burnTickDamage ?? BURN_TICK_DAMAGE;
        f.burnTickTimer = dmg === 100 ? 0.95 : 0.65;
        f.hp = Math.max(0, f.hp - dmg);
        f.hitFlash = Math.max(f.hitFlash, 0.08);
        const src = f.burnSourceId ? room.fighters.get(f.burnSourceId) : undefined;
        if (src) src.damageDealt += dmg;
        room.pendingEvents.push({
          type: 'damage_text',
          x: f.x,
          y: f.y + 2.6,
          z: f.z,
          text: `-${dmg}`,
          subText: 'QUEMADURA',
          colorCss: '#fb923c',
        });
        if (f.hp <= 0) {
          f.alive = false;
          if (src) src.kills += 1;
          checkRoomVictory(room);
        }
      }
    }

    if (f.isBot) {
      updateBotAi(room, f, dt);
    }

    // Block energy drain or base HP/Energy regen tick (+100 each every 0.5s)
    if (f.isBlocking && f.energy > 0) {
      f.energy = Math.max(0, f.energy - dt * BLOCK_ENERGY_DRAIN_PER_SEC);
      if (f.energy <= 0) f.isBlocking = false;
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
    const isAirHold = !f.isBot && !f.onGround && f.inputHoldSkill;
    if (isAirHold) {
      f.vx = 0;
      f.vz = 0;
      f.facing = f.inputAimYaw;
    } else if (f.freezeTimer <= 0 && !isRooted) {
      let mx = f.inputMoveX;
      let mz = f.inputMoveZ;
      const len = Math.hypot(mx, mz);
      if (len > 0.05) {
        if (len > 1) {
          mx /= len;
          mz /= len;
        }
        f.facing = Math.atan2(mx, mz);
        if (f.fruitId === 'relampago') {
          f.kineticCharge = Math.min(100, f.kineticCharge + dt * 22);
        }
      }
      const flyMult =
        f.flightMode === 'light_flight'
          ? 2.1
          : f.flightMode === 'sand_tornado_flight'
          ? 1.75
          : f.flightMode === 'magma_mount'
          ? 1.45
          : f.flightMode === 'sand_flight_base'
          ? 1.3
          : 2.0;
      const speedMod =
        (f.slowTimer > 0 ? 0.62 : 1.0) *
        (f.fruitId === 'arena' && f.wetTimer > 0 ? 0.8 : 1.0) *
        (f.isBlocking ? 0.48 : 1.0) *
        (isFlying ? flyMult : f.skateTimer > 0 ? 1.55 : f.magmaFloorTimer > 0 ? 1.2 : 1.0);
      const tvx = mx * f.moveSpeed * speedMod;
      const tvz = mz * f.moveSpeed * speedMod;
      if (f.dashTimer <= 0) {
        const k = 1 - Math.exp(-(f.onGround ? 12 : 8) * dt);
        f.vx += (tvx - f.vx) * k;
        f.vz += (tvz - f.vz) * k;
      }
    } else if (isRooted) {
      f.vx = 0;
      f.vz = 0;
    }
    if (f.skateTimer > 0) {
      f.trailTickTimer -= dt;
      if (f.trailTickTimer <= 0) {
        f.trailTickTimer = 0.28;
        room.pools.push({ id: room.nextEntityId++, ownerId: f.id, fruitId: 'hielo', x: f.x, z: f.z, radius: 2.2, life: 2.4, tickTimer: 0.1, damagePerTick: 0 });
      }
    } else if (f.magmaFloorTimer > 0) {
      f.trailTickTimer -= dt;
      if (f.trailTickTimer <= 0) {
        f.trailTickTimer = 0.36;
        room.pools.push({ id: room.nextEntityId++, ownerId: f.id, fruitId: 'magma', x: f.x, z: f.z, radius: 2.3, life: 3.2, tickTimer: 0.1, damagePerTick: 200 });
      }
    }

    const roomMap = getRoomMap(room);
    f.x += f.vx * dt;
    f.z += f.vz * dt;
    const colRes = resolveFighterMapCollision(
      roomMap,
      f.x,
      f.y,
      f.z,
      f.giantTimer > 0 ? 1.15 : 0.72
    );
    const blockedHoriz = Math.hypot(colRes.x - f.x, colRes.z - f.z) > 0.08;
    f.x = colRes.x;
    f.z = colRes.z;
    if (f.isBot && blockedHoriz && f.onGround && !isRooted) {
      f.vy = JUMP_VEL;
      f.onGround = false;
    }

    if (isAirHold) {
      f.vy = 0;
      f.onGround = false;
    } else if (isFlying) {
      const targetVy = Math.max(-1, Math.min(1, f.inputMoveY)) * 11;
      const ky = 1 - Math.exp(-8 * dt);
      f.vy += (targetVy - f.vy) * ky;
      f.y += f.vy * dt;
      if (f.y > 22) {
        f.y = 22;
        f.vy = Math.min(0, f.vy);
      }
      f.onGround = false;
      f.flightTrailTimer -= dt;
      if (f.flightTrailTimer <= 0) {
        f.flightTrailTimer = 0.08;
        room.pendingEvents.push({
          type: 'particles',
          x: f.x,
          y: f.y + 0.3,
          z: f.z,
          colorHex: FRUITS[f.fruitId].hexPrimary,
          count: 2,
        });
      }
    } else {
      f.vy -= GRAVITY * dt;
      f.y += f.vy * dt;
    }
    const floorY = colRes.floorY;
    if (f.y <= floorY) {
      f.y = floorY;
      f.vy = 0;
      f.onGround = !isFlying;
      f.jumpsRemaining = MAX_AIR_JUMPS;
      f.jumpCooldown = 0;
    } else {
      if (f.y > floorY + 0.08) {
        f.onGround = false;
      }
      // Jump cooldown ticks while rising and resets immediately once upward motion ends
      if (f.vy > 0) {
        f.jumpCooldown = Math.max(0.01, f.jumpCooldown - dt);
      } else {
        f.jumpCooldown = 0;
      }
    }
  }

  // Pairwise fighter separation
  const fighterArr = Array.from(room.fighters.values()).filter((f) => f.alive);
  for (let i = 0; i < fighterArr.length; i++) {
    for (let j = i + 1; j < fighterArr.length; j++) {
      const a = fighterArr[i];
      const b = fighterArr[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const minD = (a.giantTimer > 0 ? 1.6 : 1.05) + (b.giantTimer > 0 ? 1.6 : 1.05);
      const d = Math.hypot(dx, dz);
      if (d < minD && Math.abs(a.y - b.y) < 2.2) {
        const push = (minD - d) * 0.5;
        const nx = d > 0.001 ? dx / d : 1;
        const nz = d > 0.001 ? dz / d : 0;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
      }
    }
  }

  // Update projectiles
  for (let i = room.projectiles.length - 1; i >= 0; i--) {
    const p = room.projectiles[i];
    const owner = room.fighters.get(p.ownerId);
    if (p.delay && p.delay > 0) {
      p.delay -= dt;
      if (p.delay <= 0 && owner && owner.alive) {
        const spd = Math.max(0.1, Math.hypot(p.vx, p.vz));
        p.x = owner.x + (p.vx / spd) * 1.4;
        p.y = owner.y + 1.55;
        p.z = owner.z + (p.vz / spd) * 1.4;
        room.pendingEvents.push({
          type: 'sfx',
          x: p.x,
          y: p.y,
          z: p.z,
          sfxName: 'cast',
          fruitId: p.fruitId,
        });
      }
      continue;
    }

    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;

    let hit = false;
    let directHitId: string | null = null;
    if (owner) {
      for (const opp of room.fighters.values()) {
        if (opp.id === p.ownerId || !opp.alive) continue;
        if (Math.hypot(opp.x - p.x, opp.z - p.z) <= p.radius + 0.95 && Math.abs(opp.y + 1.4 - p.y) < 2.5) {
          if (p.isSandCoffin) {
            const castKey = p.castId ?? p.id;
            const already = room.sandCoffins.some((c) => c.targetId === opp.id);
            if (!room.coffinCastHits.has(castKey) && !already) {
              room.coffinCastHits.add(castKey);
              room.sandCoffins.push({
                ownerId: owner.id,
                targetId: opp.id,
                baseY: opp.y,
                life: 3.0,
                maxLife: 3.0,
                damage: p.ability.damage,
                knockback: p.ability.knockback,
              });
              owner.rootTimer = Math.max(owner.rootTimer, 0.65);
              room.pendingEvents.push({ type: 'damage_text', x: owner.x, y: owner.y + 3.2, z: owner.z, text: 'SELF-LAG 0.65s', colorCss: '#fde68a' });
              room.pendingEvents.push({ type: 'damage_text', x: opp.x, y: opp.y + 3.4, z: opp.z, text: '¡ATRAPADO!', subText: 'Sand Coffin 3s', colorCss: '#d9b36c' });
            }
            directHitId = opp.id;
            hit = true;
            break;
          }
          if (p.isDeepSandOrb) {
            directHitId = opp.id;
            hit = true;
            break;
          }
          const spd = Math.max(0.1, Math.hypot(p.vx, p.vz));
          const landed = applyDamageServer(
            room,
            owner,
            opp,
            p.ability.damage,
            p.vx / spd,
            p.vz / spd,
            p.ability.knockback,
            p.ability.statusEffect,
            p.ability.statusDuration,
            p.ability.slot === 'C' || Boolean(p.breaksHaki),
            p.damageMult,
            undefined,
            p.burnTickDamage,
            p.breaksGuard || p.breaksHaki || p.launchUp
              ? { breakGuard: p.breaksGuard, breakHaki: p.breaksHaki, launchUp: p.launchUp }
              : undefined
          );
          if (landed && p.stunDuration) {
            opp.rootTimer = Math.max(opp.rootTimer, p.stunDuration);
          }
          p.breaksGuard = false;
          p.breaksHaki = false;
          directHitId = opp.id;
          hit = true;
          break;
        }
      }
    }

    const hitWall = isPointInsideMapCollider(getRoomMap(room), p.x, p.y, p.z, Math.max(0.2, p.radius * 0.4));
    if (hit || hitWall || p.life <= 0 || (p.y <= 0.12 && p.vy < 0)) {
      if (p.isDeepSandOrb) {
        room.pendingBlasts.push({
          ownerId: p.ownerId,
          fruitId: p.fruitId,
          x: p.x,
          y: Math.max(0.5, p.y),
          z: p.z,
          radius: p.ability.radius,
          damage: p.ability.damage,
          knockback: p.ability.knockback,
          statusEffect: 'slow',
          statusDuration: 2.5,
          bonusMult: p.damageMult,
          bonusTag: 'DEEP SAND',
          delay: 0.02,
          poolLife: 0,
          poolDamagePerTick: 0,
          colorHex: 0xa855f7,
          telegraph: true,
        });
      } else if (!p.isSandCoffin && p.explodeRadius) {
        room.pendingEvents.push({
          type: 'ring',
          x: p.x,
          y: Math.max(0.15, p.y - 0.3),
          z: p.z,
          radius: p.explodeRadius,
          colorHex: FRUITS[p.fruitId].hexAccent,
        });
        room.pendingEvents.push({
          type: 'particles',
          x: p.x,
          y: p.y,
          z: p.z,
          colorHex: FRUITS[p.fruitId].hexPrimary,
          count: 9,
          heavy: false,
        });
        if (owner) {
          for (const opp of room.fighters.values()) {
            if (opp.id === p.ownerId || opp.id === directHitId || !opp.alive) continue;
            const d = Math.hypot(opp.x - p.x, opp.z - p.z);
            if (d <= p.explodeRadius + 0.8 && Math.abs(opp.y + 1.4 - p.y) < 2.8) {
              const len = Math.max(0.01, d);
              applyDamageServer(
                room,
                owner,
                opp,
                p.ability.damage,
                (opp.x - p.x) / len,
                (opp.z - p.z) / len,
                p.ability.knockback,
                p.ability.statusEffect,
                p.ability.statusDuration,
                false,
                p.damageMult,
                undefined,
                p.burnTickDamage
              );
            }
          }
        }
      } else if (!p.isSandCoffin) {
        room.pendingEvents.push({
          type: 'particles',
          x: p.x,
          y: p.y,
          z: p.z,
          colorHex: FRUITS[p.fruitId].hexPrimary,
          count: 5,
        });
      }
      room.projectiles.splice(i, 1);
    }
  }

  // Update Sand Coffins (Arena X)
  for (let i = room.sandCoffins.length - 1; i >= 0; i--) {
    const c = room.sandCoffins[i];
    c.life -= dt;
    const target = room.fighters.get(c.targetId);
    const owner = room.fighters.get(c.ownerId);
    if (!target || !target.alive) {
      room.sandCoffins.splice(i, 1);
      continue;
    }
    const prog = 1 - Math.max(0, c.life / c.maxLife);
    target.y = c.baseY + Math.sin(Math.min(1, prog * 1.15) * Math.PI * 0.5) * 4.0;
    target.vx = 0;
    target.vy = 0;
    target.vz = 0;
    target.rootTimer = Math.max(target.rootTimer, 0.2);
    target.onGround = false;
    if (c.life <= 0) {
      room.pendingEvents.push({ type: 'ring', x: target.x, y: Math.max(0.2, target.y), z: target.z, radius: 4.6, colorHex: 0xfde68a });
      room.pendingEvents.push({ type: 'particles', x: target.x, y: target.y + 1.2, z: target.z, colorHex: 0xd9b36c, count: 16, heavy: true });
      if (owner) {
        for (const opp of room.fighters.values()) {
          if (opp.id === c.ownerId || !opp.alive) continue;
          const d = Math.hypot(opp.x - target.x, opp.z - target.z);
          if (d <= 4.8 && Math.abs(opp.y - target.y) < 4.5) {
            const len = Math.max(0.01, d);
            applyDamageServer(room, owner, opp, c.damage, (opp.x - target.x) / len, (opp.z - target.z) / len, c.knockback, 'slow', 1.8, true);
          }
        }
      }
      room.sandCoffins.splice(i, 1);
    }
  }

  // Update Sandstorms (Arena C)
  for (let i = room.sandTornadoes.length - 1; i >= 0; i--) {
    const t = room.sandTornadoes[i];
    t.life -= dt;
    t.tickTimer -= dt;
    t.x += t.vx * dt;
    t.z += t.vz * dt;
    if (t.tickTimer <= 0) {
      t.tickTimer = 0.42;
      room.pendingEvents.push({ type: 'ring', x: t.x, y: Math.max(0.16, t.y + 0.5), z: t.z, radius: t.radius * 0.72, colorHex: 0xd9b36c });
      const owner = room.fighters.get(t.ownerId);
      if (owner) {
        for (const opp of room.fighters.values()) {
          if (opp.id === t.ownerId || !opp.alive) continue;
          const d = Math.hypot(opp.x - t.x, opp.z - t.z);
          if (d <= t.radius && Math.abs(opp.y - t.y) < 7.5) {
            const len = Math.max(0.01, d);
            const landed = applyDamageServer(room, owner, opp, t.damagePerTick, (opp.x - t.x) / len, (opp.z - t.z) / len, 3.5, 'slow', 1.0, false);
            if (landed) {
              opp.rootTimer = Math.max(opp.rootTimer, 0.45);
              opp.vy = Math.max(opp.vy, 4.2);
              opp.onGround = false;
            }
          }
        }
      }
    }
    if (t.life <= 0 || isPointInsideMapCollider(getRoomMap(room), t.x, t.y + 1.5, t.z, 1.0)) {
      room.sandTornadoes.splice(i, 1);
    }
  }

  // Update delayed blasts (Fire V explosion -> burn + ground fire pool)
  for (let i = room.pendingBlasts.length - 1; i >= 0; i--) {
    const b = room.pendingBlasts[i];
    b.delay -= dt;
    if (b.delay <= 0) {
      room.pendingBlasts.splice(i, 1);
      const owner = room.fighters.get(b.ownerId);
      const def = FRUITS[b.fruitId];
      const blastColor = b.colorHex ?? def.hexPrimary;
      if (b.telegraph) {
        room.pendingEvents.push({ type: 'pillar', x: b.x, y: 0, z: b.z, radius: b.radius * 0.55, height: 22, colorHex: blastColor });
      }
      room.pendingEvents.push({
        type: 'ring',
        x: b.x,
        y: 0.14,
        z: b.z,
        radius: b.radius * 1.15,
        colorHex: b.colorHex ? 0xc084fc : def.hexAccent,
      });
      room.pendingEvents.push({
        type: 'particles',
        x: b.x,
        y: b.y,
        z: b.z,
        colorHex: blastColor,
        count: 20,
        heavy: true,
      });
      if (b.poolLife > 0) {
        room.pools.push({
          id: room.nextEntityId++,
          ownerId: b.ownerId,
          fruitId: b.fruitId,
          x: b.x,
          z: b.z,
          radius: b.radius,
          life: b.poolLife,
          tickTimer: 0.25,
          damagePerTick: b.poolDamagePerTick,
        });
      }
      if (owner) {
        for (const opp of room.fighters.values()) {
          if (opp.id === b.ownerId || !opp.alive) continue;
          const d = Math.hypot(opp.x - b.x, opp.z - b.z);
          if (d <= b.radius + 1.2 && Math.abs(opp.y + 1.4 - b.y) < b.radius + 3.6) {
            const len = Math.max(0.01, d);
            applyDamageServer(
              room,
              owner,
              opp,
              b.damage,
              (opp.x - b.x) / len,
              (opp.z - b.z) / len,
              b.knockback,
              b.statusEffect,
              b.statusDuration,
              true,
              b.bonusMult,
              b.bonusTag
            );
          }
        }
      }
    }
  }

  // Update lava pools
  for (let i = room.pools.length - 1; i >= 0; i--) {
    const h = room.pools[i];
    h.life -= dt;
    h.tickTimer -= dt;
    if (h.tickTimer <= 0) {
      h.tickTimer = 0.55;
      const owner = room.fighters.get(h.ownerId);
      if (owner) {
        for (const opp of room.fighters.values()) {
          if (opp.id === h.ownerId || !opp.alive) continue;
          const dist = Math.hypot(opp.x - h.x, opp.z - h.z);
          if (dist <= h.radius && opp.y < 1.2) {
            if (h.fruitId === 'hielo') {
              opp.slowTimer = Math.max(opp.slowTimer, 1.2);
              if (opp.fruitId === 'arena') {
                opp.wetTimer = Math.max(opp.wetTimer, 2.0);
              }
            } else {
              const len = Math.max(0.01, dist);
              applyDamageServer(
                room,
                owner,
                opp,
                h.damagePerTick,
                (opp.x - h.x) / len,
                (opp.z - h.z) / len,
                3.2,
                'burn',
                2.0,
                false
              );
            }
          }
        }
      }
    }
    if (h.life <= 0) {
      room.pools.splice(i, 1);
    }
  }

  // Broadcast snapshot
  room.seq += 1;
  const fightersSnap: NetFighterSnapshot[] = Array.from(room.fighters.values()).map((f) => ({
    id: f.id,
    slot: f.slot,
    name: f.name,
    fruitId: f.fruitId,
    isBot: f.isBot,
    alive: f.alive,
    x: Number(f.x.toFixed(2)),
    y: Number(f.y.toFixed(2)),
    z: Number(f.z.toFixed(2)),
    vx: Number(f.vx.toFixed(2)),
    vy: Number(f.vy.toFixed(2)),
    vz: Number(f.vz.toFixed(2)),
    facing: Number(f.facing.toFixed(2)),
    hp: Math.round(f.hp),
    maxHp: f.maxHp,
    energy: Math.round(f.energy),
    maxEnergy: f.maxEnergy,
    isBlocking: f.isBlocking,
    cooldowns: {
      Z: Number(f.cooldowns.Z.toFixed(2)),
      X: Number(f.cooldowns.X.toFixed(2)),
      C: Number(f.cooldowns.C.toFixed(2)),
      V: Number(f.cooldowns.V.toFixed(2)),
      B: Number(f.cooldowns.B.toFixed(2)),
    },
    dashCooldown: Number(f.dashCooldown.toFixed(2)),
    flashStepCooldown: Number(f.flashStepCooldown.toFixed(2)),
    hakiActive: f.hakiActive,
    hakiDodges: f.hakiDodges,
    hakiMaxDodges: HAKI_MAX_DODGES,
    jumpsRemaining: f.jumpsRemaining,
    maxJumps: MAX_AIR_JUMPS,
    jumpCooldown: Number(f.jumpCooldown.toFixed(2)),
    jumpReady:
      f.jumpsRemaining > 0 &&
      f.energy >= JUMP_ENERGY_COST &&
      f.vy <= 0 &&
      f.jumpCooldown <= 0,
    comboCount: f.comboCount,
    maxCombo: f.maxCombo,
    damageDealt: Math.round(f.damageDealt),
    kills: f.kills,
    burnTimer: Number(f.burnTimer.toFixed(2)),
    slowTimer: Number(f.slowTimer.toFixed(2)),
    freezeTimer: Number(f.freezeTimer.toFixed(2)),
    rootTimer: Number(f.rootTimer.toFixed(2)),
    flightTimer: Number(f.flightTimer.toFixed(2)),
    flightMode: f.flightMode,
    skateTimer: Number(f.skateTimer.toFixed(2)),
    magmaFloorTimer: Number(f.magmaFloorTimer.toFixed(2)),
    wetTimer: Number(f.wetTimer.toFixed(2)),
    lightningOrbs: f.fruitId === 'relampago' ? f.lightningOrbs : undefined,
    awakened: f.awakened,
    shieldTimer: Number(f.shieldTimer.toFixed(2)),
    giantTimer: Number(f.giantTimer.toFixed(2)),
    heatStacks: f.heatStacks,
    frostStacks: f.frostStacks,
    kineticCharge: Math.round(f.kineticCharge),
    attackAnim: Number(f.attackAnim.toFixed(2)),
    hitFlash: Number(f.hitFlash.toFixed(2)),
  }));

  const projSnap: NetProjectileSnapshot[] = room.projectiles
    .filter((p) => !(p.delay && p.delay > 0))
    .map((p) => ({
      id: p.id,
      ownerId: p.ownerId,
      fruitId: p.fruitId,
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      z: Number(p.z.toFixed(2)),
      radius: p.radius,
    }));

  const poolSnap: NetPoolSnapshot[] = room.pools.map((h) => ({
    id: h.id,
    ownerId: h.ownerId,
    fruitId: h.fruitId,
    x: Number(h.x.toFixed(2)),
    z: Number(h.z.toFixed(2)),
    radius: h.radius,
    life: Number(h.life.toFixed(2)),
  }));

  const events = room.pendingEvents;
  room.pendingEvents = [];

  broadcastRoom(room, {
    type: 'snapshot',
    snapshot: {
      seq: room.seq,
      timerSec: Math.max(0, Math.ceil(room.timerSec)),
      fighters: fightersSnap,
      projectiles: projSnap,
      pools: poolSnap,
      events,
    },
  });
}

function removePlayerFromRoom(ws: WebSocket): void {
  const meta = clientMeta.get(ws);
  if (!meta || !meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  room.sockets.delete(meta.playerId);
  room.members = room.members.filter((m) => m.id !== meta.playerId);
  const f = room.fighters.get(meta.playerId);
  if (f) {
    f.alive = false;
    room.fighters.delete(meta.playerId);
  }

  const remainingHumans = room.members.filter((m) => !m.isBot);
  if (remainingHumans.length === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === meta.playerId) {
    room.hostId = remainingHumans[0].id;
    remainingHumans[0].isHost = true;
  }

  if (room.status === 'playing') {
    checkRoomVictory(room);
  }
  broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
}

function startRoomMatch(room: ServerRoom): void {
  room.status = 'playing';
  room.timerSec = MATCH_DURATION_SEC;
  room.matchElapsed = 0;
  room.projectiles = [];
  room.pools = [];
  room.pendingBlasts = [];
  room.sandCoffins = [];
  room.sandTornadoes = [];
  room.coffinCastHits.clear();
  room.pendingEvents = [
    { type: 'announcement', x: 0, y: 0, z: 0, text: '¡A LUCHAR!' },
  ];
  room.fighters.clear();
  const roomMap = getRoomMap(room);
  for (const m of room.members) {
    room.fighters.set(m.id, createServerFighter(m, room.balancedMode, roomMap));
  }
  room.lastTickMs = Date.now();
  broadcastRoom(room, { type: 'match_start', room: toRoomPayload(room) });
}

async function bootstrap(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const publicRooms = Array.from(rooms.values()).map((r) => ({
      code: r.code,
      status: r.status,
      players: r.members.length,
      maxPlayers: MAX_PLAYERS,
      balancedMode: r.balancedMode,
    }));
    res.json({ rooms: publicRooms });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const playerId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    clientMeta.set(ws, { playerId, roomCode: null });
    sendJson(ws, { type: 'welcome', playerId });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data)) as Record<string, unknown>;
        const meta = clientMeta.get(ws);
        if (!meta) return;

        if (msg.type === 'create_room') {
          removePlayerFromRoom(ws);
          const code = generateRoomCode();
          const member: RoomMemberInfo = {
            id: meta.playerId,
            slot: 0,
            name: sanitizeName(msg.name, 'Anfitrión'),
            fruitId: sanitizeFruit(msg.fruitId),
            ready: true,
            isHost: true,
            isBot: false,
            masteryLevel: Math.max(1, Math.min(10, Number(msg.masteryLevel) || 1)),
          };
          const room: ServerRoom = {
            code,
            status: 'lobby',
            hostId: meta.playerId,
            balancedMode: Boolean(msg.balancedMode ?? true),
            cpuDifficulty:
              msg.cpuDifficulty === 'facil' || msg.cpuDifficulty === 'dificil'
                ? msg.cpuDifficulty
                : 'normal',
            mapId: isValidMapId(msg.mapId) ? msg.mapId : 'oasis',
            members: [member],
            sockets: new Map([[meta.playerId, ws]]),
            fighters: new Map(),
            projectiles: [],
            pools: [],
            pendingBlasts: [],
            sandCoffins: [],
            sandTornadoes: [],
            coffinCastHits: new Set(),
            pendingEvents: [],
            timerSec: MATCH_DURATION_SEC,
            matchElapsed: 0,
            seq: 0,
            nextEntityId: 1,
            lastTickMs: Date.now(),
            createdAt: Date.now(),
          };
          rooms.set(code, room);
          meta.roomCode = code;
          broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
        } else if (msg.type === 'join_room') {
          const code = String(msg.code || '').trim().toUpperCase();
          const room = rooms.get(code);
          if (!room) {
            sendJson(ws, { type: 'error', message: `No se encontró la sala "${code}".` });
            return;
          }
          if (room.status === 'playing') {
            sendJson(ws, { type: 'error', message: 'La partida ya está en curso.' });
            return;
          }
          if (room.members.length >= MAX_PLAYERS) {
            sendJson(ws, { type: 'error', message: 'La sala está llena (máximo 4 jugadores).' });
            return;
          }
          if (meta.roomCode !== code) {
            removePlayerFromRoom(ws);
          }
          if (!room.members.some((m) => m.id === meta.playerId)) {
            room.members.push({
              id: meta.playerId,
              slot: nextFreeSlot(room),
              name: sanitizeName(msg.name, `Pirata ${room.members.length + 1}`),
              fruitId: sanitizeFruit(msg.fruitId),
              ready: true,
              isHost: false,
              isBot: false,
              masteryLevel: Math.max(1, Math.min(10, Number(msg.masteryLevel) || 1)),
            });
          }
          room.sockets.set(meta.playerId, ws);
          meta.roomCode = code;
          broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
        } else if (msg.type === 'leave_room') {
          removePlayerFromRoom(ws);
          sendJson(ws, { type: 'left_room' });
        } else if (msg.type === 'update_member') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room) return;
          const member = room.members.find((m) => m.id === meta.playerId);
          if (!member) return;
          if (msg.fruitId) member.fruitId = sanitizeFruit(msg.fruitId);
          if (msg.name) member.name = sanitizeName(msg.name, member.name);
          if (typeof msg.ready === 'boolean') member.ready = msg.ready;
          if (msg.masteryLevel) {
            member.masteryLevel = Math.max(1, Math.min(10, Number(msg.masteryLevel) || 1));
          }
          broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
        } else if (msg.type === 'update_room_settings') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.hostId !== meta.playerId) return;
          if (typeof msg.balancedMode === 'boolean') room.balancedMode = msg.balancedMode;
          if (
            msg.cpuDifficulty === 'facil' ||
            msg.cpuDifficulty === 'normal' ||
            msg.cpuDifficulty === 'dificil'
          ) {
            room.cpuDifficulty = msg.cpuDifficulty;
          }
          if (isValidMapId(msg.mapId)) {
            room.mapId = msg.mapId;
          }
          broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
        } else if (msg.type === 'add_bot') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.hostId !== meta.playerId || room.members.length >= MAX_PLAYERS) return;
          const slot = nextFreeSlot(room);
          const botFruit = FRUIT_ORDER[(slot + 1) % FRUIT_ORDER.length];
          room.members.push({
            id: `bot_${Date.now().toString(36)}_${slot}`,
            slot,
            name: `Bot ${slot + 1}`,
            fruitId: botFruit,
            ready: true,
            isHost: false,
            isBot: true,
            masteryLevel: 1,
          });
          broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
        } else if (msg.type === 'remove_bot') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.hostId !== meta.playerId) return;
          const botId = String(msg.botId || '');
          room.members = room.members.filter((m) => !(m.isBot && m.id === botId));
          broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
        } else if (msg.type === 'start_match') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.hostId !== meta.playerId) return;
          if (room.members.length < 2) {
            sendJson(ws, { type: 'error', message: 'Necesitas al menos 2 jugadores (o añade un Bot).' });
            return;
          }
          startRoomMatch(room);
        } else if (msg.type === 'return_lobby') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room) return;
          if (room.hostId !== meta.playerId && room.status !== 'finished') return;
          room.status = 'lobby';
          room.projectiles = [];
          room.pools = [];
          room.pendingBlasts = [];
          room.sandCoffins = [];
          room.sandTornadoes = [];
          room.coffinCastHits.clear();
          broadcastRoom(room, { type: 'room_state', room: toRoomPayload(room) });
        } else if (msg.type === 'input') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.status !== 'playing') return;
          const f = room.fighters.get(meta.playerId);
          if (!f || !f.alive) return;
          f.inputMoveX = Number(msg.moveX) || 0;
          f.inputMoveY = Number(msg.moveY) || 0;
          f.inputHoldSkill = Boolean(msg.holdSkill);
          f.inputMoveZ = Number(msg.moveZ) || 0;
          f.inputAimYaw = Number(msg.aimYaw) || f.facing;
          if (typeof msg.aimX === 'number' && Number.isFinite(msg.aimX)) f.inputAimX = msg.aimX;
          if (typeof msg.aimY === 'number' && Number.isFinite(msg.aimY)) f.inputAimY = msg.aimY;
          if (typeof msg.aimZ === 'number' && Number.isFinite(msg.aimZ)) f.inputAimZ = msg.aimZ;
          f.isBlocking = Boolean(msg.block) && f.energy >= BLOCK_MIN_ENERGY;
        } else if (msg.type === 'action') {
          if (!meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.status !== 'playing') return;
          const f = room.fighters.get(meta.playerId);
          if (!f || !f.alive) return;
          const action = String(msg.action || '') as 'jump' | 'dash' | 'melee' | 'skill' | 'flash_step' | 'haki' | 'toggle_awakening';
          const slot =
            msg.slot === 'Z' ||
            msg.slot === 'X' ||
            msg.slot === 'C' ||
            msg.slot === 'V' ||
            msg.slot === 'B'
              ? (msg.slot as AbilitySlot)
              : undefined;
          const manualAim =
            typeof msg.aimX === 'number' &&
            Number.isFinite(msg.aimX) &&
            typeof msg.aimY === 'number' &&
            Number.isFinite(msg.aimY) &&
            typeof msg.aimZ === 'number' &&
            Number.isFinite(msg.aimZ)
              ? { x: msg.aimX, y: msg.aimY, z: msg.aimZ }
              : undefined;
          const chargeRatio = typeof msg.chargeRatio === 'number' && Number.isFinite(msg.chargeRatio) ? msg.chargeRatio : 0;
          handleActionServer(room, f, action, slot, manualAim, chargeRatio);
        }
      } catch {
        // ignore bad payloads
      }
    });

    ws.on('close', () => {
      removePlayerFromRoom(ws);
    });
  });

  // Authoritative simulation loop (20 Hz)
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.status === 'playing') {
        const dt = Math.min(0.08, Math.max(0.01, (now - room.lastTickMs) / 1000));
        room.lastTickMs = now;
        tickRoom(room, dt);
      } else {
        room.lastTickMs = now;
      }
    }
  }, TICK_MS);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CuboFrutas Arena server listening on http://localhost:${PORT}`);
  });
}

bootstrap();
