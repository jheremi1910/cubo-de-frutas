import type { MapId } from './maps';

export type FruitId = 'llama' | 'hielo' | 'luz' | 'relampago' | 'buda' | 'magma' | 'arena';

export type AbilitySlot = 'Z' | 'X' | 'C' | 'V' | 'B';

export const ABILITY_SLOTS: AbilitySlot[] = ['Z', 'X', 'C', 'V', 'B'];

export type CombatAction =
  | 'jump'
  | 'dash'
  | 'melee'
  | 'skill'
  | 'flash_step'
  | 'haki'
  | 'toggle_awakening';

export type GameMode = 'online' | 'practice';

export type CpuDifficulty = 'facil' | 'normal' | 'dificil';

export type ScreenPhase = 'menu' | 'lobby' | 'playing' | 'paused' | 'victory';

export interface FruitAbility {
  slot: AbilitySlot;
  name: string;
  description: string;
  conditionText: string;
  damage: number;
  energyCost: number;
  cooldown: number;
  range: number;
  radius: number;
  knockback: number;
  effect:
    | 'projectile'
    | 'pillar'
    | 'dash_burst'
    | 'beam'
    | 'aoe_slam'
    | 'lava_pool'
    | 'giant_buff'
    | 'sky_bolt'
    | 'freeze_ring'
    | 'volley'
    | 'blink'
    | 'flight_dash'
    | 'ultimate_barrage'
    | 'fire_sphere'
    | 'ice_wave'
    | 'pull_orb'
    | 'charge_beam'
    | 'multi_dash_finisher'
    | 'telegraph_strike'
    | 'charge_sphere'
    | 'meteor_rain'
    | 'sand_blade'
    | 'sand_coffin'
    | 'sand_tornado'
    | 'deep_sand';
  statusEffect?: 'burn' | 'slow' | 'freeze' | 'shield' | 'giant' | 'none';
  statusDuration?: number;
}

export interface FruitStats {
  attack: number;
  defense: number;
  speed: number;
  control: number;
}

export interface FruitDefinition {
  id: FruitId;
  name: string;
  element: string;
  archetype: string;
  rarity: 'Común' | 'Rara' | 'Legendaria';
  unlockCost: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  hexPrimary: number;
  hexSecondary: number;
  hexAccent: number;
  strongAgainst: FruitId | null;
  weakAgainst: FruitId | null;
  stats: FruitStats;
  baseMoveSpeed: number;
  maxHp: number;
  maxEnergy: number;
  damageMitigation: number;
  summary: string;
  passiveName: string;
  passiveCondition: string;
  abilities: Record<AbilitySlot, FruitAbility>;
}

export interface MatchRecord {
  id: string;
  date: string;
  mode: GameMode;
  roomCode?: string;
  playerCount: number;
  winnerId: string;
  winnerName: string;
  myFruit: FruitId;
  enemySummary: string;
  myDamage: number;
  myKills: number;
  durationSec: number;
  balancedMode: boolean;
  beliEarned: number;
}

export interface FruitMastery {
  xp: number;
  level: number; // 1..10
  wins: number;
  matches: number;
}

export interface GameSettings {
  soundEnabled: boolean;
  balancedMode: boolean;
  cpuDifficulty: CpuDifficulty;
  cameraShake: boolean;
  touchControlsMode: 'auto' | 'always' | 'off';
  botCount: number; // 1..3 for practice mode
  selectedMap: MapId;
}

export interface SaveSlotData {
  slotIndex: number;
  playerName: string;
  level: number;
  xp: number;
  beli: number;
  bounty: number;
  wins: number;
  losses: number;
  winStreak: number;
  bestStreak: number;
  selectedFruit: FruitId;
  unlockedFruits: FruitId[];
  mastery: Record<FruitId, FruitMastery>;
  history: MatchRecord[];
  settings: GameSettings;
  updatedAt: string;
}

export interface FighterHudState {
  id: string;
  slot: number; // 0..3
  name: string;
  fruitId: FruitId;
  isBot: boolean;
  isDummy?: boolean;
  isLocal: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  cooldowns: Record<AbilitySlot, number>;
  dashCooldown: number;
  flashStepCooldown: number;
  hakiActive: boolean;
  hakiDodges: number;
  hakiMaxDodges: number;
  jumpsRemaining: number;
  maxJumps: number;
  jumpCooldown: number;
  jumpReady: boolean;
  comboCount: number;
  comboDrPct: number;
  damageDealt: number;
  kills: number;
  activeStatus: string | null;
  conditionChargeLabel: string | null; // e.g., "Calor 2/3", "Voltaje 85%"
  isBlocking: boolean;
  isGiant: boolean;
  isFrozen: boolean;
  isBurning: boolean;
  isWet?: boolean;
  lightningOrbs?: number;
  lightningMaxOrbs?: number;
  awakened?: boolean;
  chargeRatio?: number;
  chargingLabel?: string | null;
  movementMode?:
    | 'none'
    | 'ice_skate'
    | 'magma_floor'
    | 'magma_mount'
    | 'light_flight'
    | 'fire_flight'
    | 'sand_tornado_flight'
    | 'sand_flight_base';
  screenX?: number;
  screenY?: number;
  onScreen?: boolean;
  distanceM?: number;
}

export interface FloatingDamageText {
  id: number;
  text: string;
  subText?: string;
  x: number;
  y: number;
  color: string;
  scale: number;
  opacity: number;
}

export interface DummyFruitStats {
  fruitId: FruitId;
  total: number;
  hits: number;
  lastHit: number;
  maxHit: number;
  dps: number;
}

export interface DummyDamageReport {
  lastHitDamage: number;
  lastHitLabel: string;
  lastHitFruit: FruitId | null;
  entries: DummyFruitStats[];
}

export interface HudSnapshot {
  localFighter: FighterHudState | null;
  fighters: FighterHudState[];
  timerSec: number;
  floatingTexts: FloatingDamageText[];
  announcement: string | null;
  cameraDistance: number;
  aliveCount: number;
  crosshairOnTarget: boolean;
  dummyReport?: DummyDamageReport | null;
}

export interface MatchEndResult {
  winnerId: string;
  winnerName: string;
  standings: Array<{
    id: string;
    name: string;
    fruitId: FruitId;
    isBot: boolean;
    hp: number;
    damageDealt: number;
    kills: number;
    maxCombo: number;
  }>;
  durationSec: number;
}

// --- Real-time Online Multiplayer Protocol Types (up to 4 players) ---

export interface RoomMemberInfo {
  id: string;
  slot: number; // 0..3
  name: string;
  fruitId: FruitId;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  masteryLevel: number;
}

export interface RoomStatePayload {
  code: string;
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  balancedMode: boolean;
  cpuDifficulty: CpuDifficulty;
  maxPlayers: number;
  mapId: MapId;
  members: RoomMemberInfo[];
}

export interface NetFighterSnapshot {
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
  isBlocking: boolean;
  cooldowns: Record<AbilitySlot, number>;
  dashCooldown: number;
  flashStepCooldown: number;
  hakiActive: boolean;
  hakiDodges: number;
  hakiMaxDodges: number;
  jumpsRemaining: number;
  maxJumps: number;
  jumpCooldown: number;
  jumpReady: boolean;
  comboCount: number;
  maxCombo: number;
  damageDealt: number;
  kills: number;
  burnTimer: number;
  slowTimer: number;
  freezeTimer: number;
  rootTimer?: number;
  flightTimer?: number;
  flightMode?: FighterHudState['movementMode'];
  skateTimer?: number;
  magmaFloorTimer?: number;
  wetTimer?: number;
  lightningOrbs?: number;
  awakened?: boolean;
  shieldTimer: number;
  giantTimer: number;
  heatStacks: number;
  frostStacks: number;
  kineticCharge: number;
  attackAnim: number;
  hitFlash: number;
}

export interface NetProjectileSnapshot {
  id: number;
  ownerId: string;
  fruitId: FruitId;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface NetPoolSnapshot {
  id: number;
  ownerId: string;
  fruitId: FruitId;
  x: number;
  z: number;
  radius: number;
  life: number;
}

export interface NetVfxEvent {
  type:
    | 'particles'
    | 'ring'
    | 'pillar'
    | 'beam'
    | 'fire_sphere'
    | 'grow_fireball'
    | 'damage_text'
    | 'sfx'
    | 'announcement';
  x: number;
  y: number;
  z: number;
  endX?: number;
  endY?: number;
  endZ?: number;
  radius?: number;
  startRadius?: number;
  height?: number;
  duration?: number;
  colorHex?: number;
  colorCss?: string;
  count?: number;
  text?: string;
  subText?: string;
  heavy?: boolean;
  fruitId?: FruitId;
  sfxName?: 'hit' | 'block' | 'jump' | 'dash' | 'melee' | 'cast' | 'victory';
}

export interface NetWorldSnapshot {
  seq: number;
  timerSec: number;
  fighters: NetFighterSnapshot[];
  projectiles: NetProjectileSnapshot[];
  pools: NetPoolSnapshot[];
  events: NetVfxEvent[];
}

export interface AimPoint {
  x: number;
  y: number;
  z: number;
}

export interface PlayerInputState {
  moveX: number; // world-space normalized X after camera rotation
  moveY?: number; // vertical input for flight (+1 ascend, -1 descend)
  moveZ: number; // world-space normalized Z after camera rotation
  aimYaw: number;
  aimX?: number;
  aimY?: number;
  aimZ?: number;
  block: boolean;
  holdSkill?: boolean;
}
