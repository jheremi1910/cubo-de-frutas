import { FRUIT_ORDER, FRUITS } from './fruits';
import { isValidMapId } from './maps';
import {
  FruitId,
  FruitMastery,
  GameMode,
  MatchEndResult,
  MatchRecord,
  SaveSlotData,
} from './types';

const STORAGE_KEY_PREFIX = 'cubofrutas_arena_v2_slot_';
const ACTIVE_SLOT_KEY = 'cubofrutas_arena_v2_active_slot';

export const SAVE_SLOT_COUNT = 3;

function createEmptyMastery(): Record<FruitId, FruitMastery> {
  return FRUIT_ORDER.reduce((acc, id) => {
    acc[id] = { xp: 0, level: 1, wins: 0, matches: 0 };
    return acc;
  }, {} as Record<FruitId, FruitMastery>);
}

export function createDefaultSlot(slotIndex: number): SaveSlotData {
  return {
    slotIndex,
    playerName: `Pirata ${slotIndex + 1}`,
    level: 1,
    xp: 0,
    beli: 300,
    bounty: 1000,
    wins: 0,
    losses: 0,
    winStreak: 0,
    bestStreak: 0,
    selectedFruit: 'llama',
    unlockedFruits: [...FRUIT_ORDER],
    mastery: createEmptyMastery(),
    history: [],
    settings: {
      soundEnabled: true,
      balancedMode: true,
      cpuDifficulty: 'normal',
      cameraShake: true,
      touchControlsMode: 'auto',
      botCount: 2,
      selectedMap: 'oasis',
    },
    updatedAt: new Date().toISOString(),
  };
}

export function getActiveSlotIndex(): number {
  try {
    const raw = localStorage.getItem(ACTIVE_SLOT_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < SAVE_SLOT_COUNT) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

export function setActiveSlotIndex(index: number): void {
  const safe = Math.max(0, Math.min(SAVE_SLOT_COUNT - 1, Math.floor(index)));
  try {
    localStorage.setItem(ACTIVE_SLOT_KEY, String(safe));
  } catch {
    // ignore
  }
}

export function loadSlot(slotIndex: number): SaveSlotData {
  const defaults = createDefaultSlot(slotIndex);
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${slotIndex}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SaveSlotData>;

    const mergedMastery = createEmptyMastery();
    if (parsed.mastery) {
      for (const id of FRUIT_ORDER) {
        if (parsed.mastery[id]) {
          mergedMastery[id] = {
            xp: Number(parsed.mastery[id].xp) || 0,
            level: Math.max(1, Math.min(10, Number(parsed.mastery[id].level) || 1)),
            wins: Number(parsed.mastery[id].wins) || 0,
            matches: Number(parsed.mastery[id].matches) || 0,
          };
        }
      }
    }

    return {
      ...defaults,
      ...parsed,
      slotIndex,
      unlockedFruits: [...FRUIT_ORDER],
      selectedFruit:
        parsed.selectedFruit && FRUIT_ORDER.includes(parsed.selectedFruit)
          ? parsed.selectedFruit
          : defaults.selectedFruit,
      mastery: mergedMastery,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 15) : [],
      settings: {
        ...defaults.settings,
        ...(parsed.settings || {}),
        botCount: Math.max(1, Math.min(3, Number(parsed.settings?.botCount ?? defaults.settings.botCount))),
        selectedMap: isValidMapId(parsed.settings?.selectedMap) ? parsed.settings.selectedMap : 'oasis',
      },
    };
  } catch {
    return defaults;
  }
}

export function saveSlot(data: SaveSlotData): SaveSlotData {
  const stamped: SaveSlotData = {
    ...data,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(`${STORAGE_KEY_PREFIX}${stamped.slotIndex}`, JSON.stringify(stamped));
  } catch {
    // ignore
  }
  return stamped;
}

export function resetSlot(slotIndex: number): SaveSlotData {
  return saveSlot(createDefaultSlot(slotIndex));
}

export function loadAllSlotSummaries(): SaveSlotData[] {
  return [0, 1, 2].map((i) => loadSlot(i));
}

export function xpForNextLevel(level: number): number {
  return 100 + (level - 1) * 55;
}

export function masteryXpForNext(level: number): number {
  return 70 + level * 25;
}

export function trainFruitMastery(
  current: SaveSlotData,
  fruitId: FruitId,
  cost = 120
): { ok: boolean; updated: SaveSlotData; message: string } {
  if (current.beli < cost) {
    return {
      ok: false,
      updated: current,
      message: `Necesitas ${cost - current.beli} Beli más para entrenar.`,
    };
  }
  const m = current.mastery[fruitId] || { xp: 0, level: 1, wins: 0, matches: 0 };
  if (m.level >= 10) {
    return { ok: false, updated: current, message: `${FRUITS[fruitId].name} ya está en Maestría Máx.` };
  }
  let xp = m.xp + 75;
  let level = m.level;
  while (level < 10 && xp >= masteryXpForNext(level)) {
    xp -= masteryXpForNext(level);
    level += 1;
  }
  const updated = saveSlot({
    ...current,
    beli: current.beli - cost,
    mastery: {
      ...current.mastery,
      [fruitId]: { ...m, xp, level },
    },
  });
  return {
    ok: true,
    updated,
    message: `Maestría de ${FRUITS[fruitId].name}: Nv.${level} (+75 XP).`,
  };
}

export function applyMatchOutcome(
  current: SaveSlotData,
  mode: GameMode,
  localPlayerId: string,
  roomCode: string | undefined,
  result: MatchEndResult
): { updated: SaveSlotData; beliEarned: number; xpEarned: number; bountyDelta: number } {
  const me = result.standings.find((s) => s.id === localPlayerId) || result.standings[0];
  const won = result.winnerId === localPlayerId;
  const isDraw = result.winnerId === 'draw';

  let beliEarned = won ? (mode === 'online' ? 200 : 150) : isDraw ? 95 : 85;
  beliEarned += (me?.kills ?? 0) * 35;
  if (mode === 'practice' && won) {
    if (current.settings.cpuDifficulty === 'normal') beliEarned += 35;
    if (current.settings.cpuDifficulty === 'dificil') beliEarned += 75;
  }

  const xpEarned = (won ? 95 : isDraw ? 55 : 42) + (me?.kills ?? 0) * 18;
  const bountyDelta = won ? 450 : isDraw ? 40 : -120;

  let newXp = current.xp + xpEarned;
  let newLevel = current.level;
  while (newLevel < 50 && newXp >= xpForNextLevel(newLevel)) {
    newXp -= xpForNextLevel(newLevel);
    newLevel += 1;
  }

  const myFruit = me?.fruitId ?? current.selectedFruit;
  const prevMastery = current.mastery[myFruit] || { xp: 0, level: 1, wins: 0, matches: 0 };
  let mxp = prevMastery.xp + (won ? 58 : 30) + (me?.kills ?? 0) * 12;
  let mlvl = prevMastery.level;
  while (mlvl < 10 && mxp >= masteryXpForNext(mlvl)) {
    mxp -= masteryXpForNext(mlvl);
    mlvl += 1;
  }

  const newStreak = won ? current.winStreak + 1 : isDraw ? current.winStreak : 0;
  const enemies = result.standings.filter((s) => s.id !== localPlayerId);
  const enemySummary = enemies.map((e) => FRUITS[e.fruitId].name).join(', ') || 'CPU';

  const record: MatchRecord = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: new Date().toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }),
    mode,
    roomCode,
    playerCount: result.standings.length,
    winnerId: result.winnerId,
    winnerName: result.winnerName,
    myFruit,
    enemySummary,
    myDamage: Math.round(me?.damageDealt ?? 0),
    myKills: me?.kills ?? 0,
    durationSec: Math.round(result.durationSec),
    balancedMode: current.settings.balancedMode,
    beliEarned,
  };

  const updated = saveSlot({
    ...current,
    level: newLevel,
    xp: newXp,
    beli: current.beli + beliEarned,
    bounty: Math.max(500, current.bounty + bountyDelta),
    wins: current.wins + (won ? 1 : 0),
    losses: current.losses + (!won && !isDraw ? 1 : 0),
    winStreak: newStreak,
    bestStreak: Math.max(current.bestStreak, newStreak),
    mastery: {
      ...current.mastery,
      [myFruit]: {
        xp: mxp,
        level: mlvl,
        wins: prevMastery.wins + (won ? 1 : 0),
        matches: prevMastery.matches + 1,
      },
    },
    history: [record, ...current.history].slice(0, 15),
  });

  return { updated, beliEarned, xpEarned, bountyDelta };
}

export function exportSlotJson(data: SaveSlotData): string {
  return JSON.stringify(data, null, 2);
}

export function importSlotJson(slotIndex: number, jsonText: string): SaveSlotData | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<SaveSlotData>;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const base = createDefaultSlot(slotIndex);
    return saveSlot({
      ...base,
      ...parsed,
      slotIndex,
      unlockedFruits: [...FRUIT_ORDER],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 15) : [],
      settings: {
        ...base.settings,
        ...(parsed.settings || {}),
      },
    });
  } catch {
    return null;
  }
}
