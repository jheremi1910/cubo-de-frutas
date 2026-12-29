export type MapId = 'pradera' | 'montanas' | 'ruinas' | 'oasis';

export const MAP_ORDER: MapId[] = ['oasis', 'pradera', 'montanas', 'ruinas'];

export interface MapBoxCollider {
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  baseY: number;
  height: number; // topY = baseY + height
  kind: 'stone_wall' | 'pillar' | 'mountain_rock' | 'mountain_grass' | 'crate' | 'rock' | 'lantern';
  walkable: boolean;
}

export interface MapPropDecor {
  x: number;
  y: number;
  z: number;
  scale: number;
  kind: 'palm' | 'oak' | 'chest' | 'lantern_post' | 'dock' | 'flower_patch' | 'arch';
  rotY?: number;
}

export interface MapDefinition {
  id: MapId;
  name: string;
  shortTag: string;
  description: string;
  halfX: number;
  halfZ: number;
  accentColor: string;
  skyColor: number;
  fogColor: number;
  floorTheme: 'stone' | 'grass' | 'sand_stone' | 'ruin';
  colliders: MapBoxCollider[];
  decorations: MapPropDecor[];
  spawns: Array<[number, number, number]>;
}

function buildSteppedMountain(
  idPrefix: string,
  cx: number,
  cz: number,
  scale = 1
): MapBoxCollider[] {
  const s = scale;
  return [
    {
      id: `${idPrefix}_tier1`,
      x: cx,
      z: cz,
      halfW: 6.2 * s,
      halfD: 5.4 * s,
      baseY: 0,
      height: 1.9,
      kind: 'mountain_rock',
      walkable: true,
    },
    {
      id: `${idPrefix}_tier2`,
      x: cx - 0.6 * s,
      z: cz - 0.5 * s,
      halfW: 4.1 * s,
      halfD: 3.6 * s,
      baseY: 1.9,
      height: 2.0,
      kind: 'mountain_rock',
      walkable: true,
    },
    {
      id: `${idPrefix}_tier3`,
      x: cx - 0.9 * s,
      z: cz - 0.7 * s,
      halfW: 2.4 * s,
      halfD: 2.1 * s,
      baseY: 3.9,
      height: 2.0,
      kind: 'mountain_grass',
      walkable: true,
    },
  ];
}

export const MAPS: Record<MapId, MapDefinition> = {
  oasis: {
    id: 'oasis',
    name: 'Isla Decorada',
    shortTag: 'Decoraciones',
    description: 'Isla amplia con palmeras, cajas, faroles, rocas y un arco central decorativo.',
    halfX: 35,
    halfZ: 26,
    accentColor: '#38bdf8',
    skyColor: 0x88d4f7,
    fogColor: 0x88d4f7,
    floorTheme: 'stone',
    spawns: [
      [-18, 0, 10],
      [18, 0, -10],
      [-18, 0, -10],
      [18, 0, 10],
    ],
    colliders: [
      // Small scenic crate stacks & mossy rocks giving tasteful light cover
      { id: 'c1', x: -11, z: -2, halfW: 1.25, halfD: 1.25, baseY: 0, height: 1.5, kind: 'crate', walkable: true },
      { id: 'c2', x: -9.0, z: -3.2, halfW: 1.0, halfD: 1.0, baseY: 0, height: 2.3, kind: 'crate', walkable: true },
      { id: 'c3', x: 11, z: 2.5, halfW: 1.25, halfD: 1.25, baseY: 0, height: 1.5, kind: 'crate', walkable: true },
      { id: 'c4', x: 13.0, z: 1.4, halfW: 1.0, halfD: 1.0, baseY: 0, height: 2.3, kind: 'crate', walkable: true },
      { id: 'r1', x: -24, z: 14, halfW: 2.4, halfD: 2.0, baseY: 0, height: 2.4, kind: 'rock', walkable: true },
      { id: 'r2', x: 24, z: -15, halfW: 2.5, halfD: 2.0, baseY: 0, height: 2.6, kind: 'rock', walkable: true },
      { id: 'r3', x: 25, z: 14, halfW: 1.9, halfD: 1.7, baseY: 0, height: 1.6, kind: 'rock', walkable: true },
      { id: 'r4', x: -25, z: -14, halfW: 2.0, halfD: 1.8, baseY: 0, height: 1.8, kind: 'rock', walkable: true },
      // Outer glowing lantern posts
      { id: 'l1', x: -15, z: 16, halfW: 0.55, halfD: 0.55, baseY: 0, height: 3.6, kind: 'lantern', walkable: false },
      { id: 'l2', x: 15, z: 16, halfW: 0.55, halfD: 0.55, baseY: 0, height: 3.6, kind: 'lantern', walkable: false },
      { id: 'l3', x: -15, z: -16, halfW: 0.55, halfD: 0.55, baseY: 0, height: 3.6, kind: 'lantern', walkable: false },
      { id: 'l4', x: 15, z: -16, halfW: 0.55, halfD: 0.55, baseY: 0, height: 3.6, kind: 'lantern', walkable: false },
    ],
    decorations: [
      { x: 0, y: 0, z: -27.5, scale: 1.25, kind: 'arch' },
      { x: 0, y: 0, z: -29.0, scale: 1.0, kind: 'chest' },
      { x: -37.5, y: 0, z: -26.5, scale: 1.15, kind: 'palm', rotY: 0.5 },
      { x: 37.5, y: 0, z: -26.0, scale: 1.18, kind: 'palm', rotY: -2.4 },
      { x: -31, y: 0, z: -28.0, scale: 0.96, kind: 'palm', rotY: 1.2 },
      { x: 31, y: 0, z: -28.0, scale: 1.0, kind: 'palm', rotY: -1.3 },
      { x: -38, y: 0, z: 16, scale: 1.0, kind: 'palm', rotY: 0.9 },
      { x: 38, y: 0, z: 15, scale: 1.04, kind: 'palm', rotY: -0.7 },
      { x: -20, y: 0, z: 27.2, scale: 0.92, kind: 'oak' },
      { x: 20, y: 0, z: 27.2, scale: 0.94, kind: 'oak' },
      { x: -41.5, y: -1.2, z: -4, scale: 1.0, kind: 'dock' },
      { x: -8, y: 0, z: 20, scale: 1.0, kind: 'flower_patch' },
      { x: 9, y: 0, z: -20, scale: 1.0, kind: 'flower_patch' },
      { x: -29, y: 0, z: 0, scale: 1.0, kind: 'flower_patch' },
      { x: 29, y: 0, z: 0, scale: 1.0, kind: 'flower_patch' },
    ],
  },

  pradera: {
    id: 'pradera',
    name: 'Pradera Amplia',
    shortTag: 'Amplio y plano',
    description: 'Campo abierto y plano sin obstáculos para duelos puros de puntería y combos.',
    halfX: 38,
    halfZ: 28,
    accentColor: '#4ade80',
    skyColor: 0x99dcff,
    fogColor: 0x99dcff,
    floorTheme: 'grass',
    spawns: [
      [-20, 0, 12],
      [20, 0, -12],
      [-20, 0, -12],
      [20, 0, 12],
    ],
    colliders: [],
    decorations: [
      { x: -40.5, y: 0, z: -29, scale: 1.15, kind: 'oak' },
      { x: 40.5, y: 0, z: -29, scale: 1.2, kind: 'oak' },
      { x: -41, y: 0, z: 27, scale: 1.05, kind: 'oak' },
      { x: 41, y: 0, z: 27, scale: 1.05, kind: 'oak' },
      { x: -24, y: 0, z: -30.5, scale: 0.9, kind: 'flower_patch' },
      { x: 24, y: 0, z: -30.5, scale: 0.9, kind: 'flower_patch' },
      { x: -26, y: 0, z: 30.2, scale: 0.9, kind: 'flower_patch' },
      { x: 26, y: 0, z: 30.2, scale: 0.9, kind: 'flower_patch' },
    ],
  },

  montanas: {
    id: 'montanas',
    name: 'Picos de Roca',
    shortTag: 'Con montañas',
    description: 'Montañas escalonadas donde puedes saltar, tomar la altura y cubrirte tras la roca.',
    halfX: 34,
    halfZ: 26,
    accentColor: '#f59e0b',
    skyColor: 0x7cc7f2,
    fogColor: 0x8ccff4,
    floorTheme: 'sand_stone',
    spawns: [
      [-14, 0, 18],
      [14, 0, -18],
      [-24, 0, -4],
      [24, 0, 4],
    ],
    colliders: [
      ...buildSteppedMountain('m_nw', -20, -14, 1.0),
      ...buildSteppedMountain('m_se', 20, 14, 1.0),
      ...buildSteppedMountain('m_ne', 20, -15, 0.78),
      ...buildSteppedMountain('m_sw', -20, 15, 0.78),
      // Mid stepping stones for jumping & flank play
      { id: 'ms1', x: -7, z: 0, halfW: 2.2, halfD: 2.2, baseY: 0, height: 1.6, kind: 'rock', walkable: true },
      { id: 'ms2', x: 7, z: 0, halfW: 2.2, halfD: 2.2, baseY: 0, height: 1.6, kind: 'rock', walkable: true },
      { id: 'ms3', x: 0, z: 8, halfW: 2.6, halfD: 1.9, baseY: 0, height: 2.1, kind: 'mountain_rock', walkable: true },
      { id: 'ms4', x: 0, z: -8, halfW: 2.6, halfD: 1.9, baseY: 0, height: 2.1, kind: 'mountain_rock', walkable: true },
    ],
    decorations: [
      { x: -37, y: 0, z: -26, scale: 1.0, kind: 'oak' },
      { x: 37, y: 0, z: 26, scale: 1.0, kind: 'oak' },
      { x: -36, y: 0, z: 24, scale: 0.9, kind: 'oak' },
      { x: 36, y: 0, z: -24, scale: 0.92, kind: 'oak' },
      { x: 0, y: 0, z: -27.5, scale: 1.05, kind: 'chest' },
    ],
  },

  ruinas: {
    id: 'ruinas',
    name: 'Ruinas Ocultas',
    shortTag: 'Escondites',
    description: 'Muros rotos, columnas y pequeños refugios para esconderte, esquivar y emboscar.',
    halfX: 34,
    halfZ: 25,
    accentColor: '#a78bfa',
    skyColor: 0x7ebde6,
    fogColor: 0x8cc6eb,
    floorTheme: 'ruin',
    spawns: [
      [-26, 0, 16],
      [26, 0, -16],
      [-26, 0, -16],
      [26, 0, 16],
    ],
    colliders: [
      // Four L-shaped hiding nooks (openings to duck behind cover & peek with crosshair)
      // NW nook
      { id: 'nw_a', x: -16, z: -12, halfW: 4.5, halfD: 0.9, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },
      { id: 'nw_b', x: -20, z: -8.5, halfW: 0.9, halfD: 3.5, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },
      // NE nook
      { id: 'ne_a', x: 16, z: -12, halfW: 4.5, halfD: 0.9, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },
      { id: 'ne_b', x: 20, z: -8.5, halfW: 0.9, halfD: 3.5, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },
      // SW nook
      { id: 'sw_a', x: -16, z: 12, halfW: 4.5, halfD: 0.9, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },
      { id: 'sw_b', x: -20, z: 8.5, halfW: 0.9, halfD: 3.5, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },
      // SE nook
      { id: 'se_a', x: 16, z: 12, halfW: 4.5, halfD: 0.9, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },
      { id: 'se_b', x: 20, z: 8.5, halfW: 0.9, halfD: 3.5, baseY: 0, height: 3.4, kind: 'stone_wall', walkable: true },

      // Inner courtyard pillars
      { id: 'p1', x: -7.5, z: -5.5, halfW: 1.3, halfD: 1.3, baseY: 0, height: 5.2, kind: 'pillar', walkable: false },
      { id: 'p2', x: 7.5, z: -5.5, halfW: 1.3, halfD: 1.3, baseY: 0, height: 5.2, kind: 'pillar', walkable: false },
      { id: 'p3', x: -7.5, z: 5.5, halfW: 1.3, halfD: 1.3, baseY: 0, height: 5.2, kind: 'pillar', walkable: false },
      { id: 'p4', x: 7.5, z: 5.5, halfW: 1.3, halfD: 1.3, baseY: 0, height: 5.2, kind: 'pillar', walkable: false },

      // Low crouching walls / crate barricades in the side lanes
      { id: 'cw1', x: 0, z: -15.5, halfW: 4.0, halfD: 0.9, baseY: 0, height: 2.2, kind: 'stone_wall', walkable: true },
      { id: 'cw2', x: 0, z: 15.5, halfW: 4.0, halfD: 0.9, baseY: 0, height: 2.2, kind: 'stone_wall', walkable: true },
      { id: 'cw3', x: -26, z: 0, halfW: 1.3, halfD: 2.6, baseY: 0, height: 2.4, kind: 'crate', walkable: true },
      { id: 'cw4', x: 26, z: 0, halfW: 1.3, halfD: 2.6, baseY: 0, height: 2.4, kind: 'crate', walkable: true },
    ],
    decorations: [
      { x: 0, y: 0, z: -26.5, scale: 1.2, kind: 'arch' },
      { x: -37, y: 0, z: -24, scale: 0.95, kind: 'oak' },
      { x: 37, y: 0, z: -24, scale: 0.95, kind: 'oak' },
      { x: -37, y: 0, z: 24, scale: 0.9, kind: 'palm', rotY: 0.6 },
      { x: 37, y: 0, z: 24, scale: 0.9, kind: 'palm', rotY: -0.6 },
      { x: -16, y: 0, z: -20, scale: 0.9, kind: 'flower_patch' },
      { x: 16, y: 0, z: 20, scale: 0.9, kind: 'flower_patch' },
    ],
  },
};

export function isValidMapId(value: unknown): value is MapId {
  return value === 'pradera' || value === 'montanas' || value === 'ruinas' || value === 'oasis';
}

export function getMapFloorHeight(map: MapDefinition, x: number, z: number, currentY: number, radius = 0.65): number {
  let maxFloor = 0;
  for (let i = 0; i < map.colliders.length; i++) {
    const c = map.colliders[i];
    if (!c.walkable) continue;
    const topY = c.baseY + c.height;
    // Allow landing/stepping onto ledges slightly above current height
    if (topY > currentY + 0.75) continue;
    if (
      Math.abs(x - c.x) <= c.halfW + radius * 0.5 &&
      Math.abs(z - c.z) <= c.halfD + radius * 0.5
    ) {
      if (topY > maxFloor) maxFloor = topY;
    }
  }
  return maxFloor;
}

export function resolveFighterMapCollision(
  map: MapDefinition,
  x: number,
  y: number,
  z: number,
  radius = 0.72
): { x: number; z: number; floorY: number } {
  let nx = Math.max(-map.halfX, Math.min(map.halfX, x));
  let nz = Math.max(-map.halfZ, Math.min(map.halfZ, z));

  // Two quick passes handle corner contacts smoothly
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < map.colliders.length; i++) {
      const c = map.colliders[i];
      const topY = c.baseY + c.height;
      // If fighter is standing on top of or jumping cleanly above this block, no side push
      if (c.walkable && y >= topY - 0.65) continue;
      if (y + 2.6 <= c.baseY) continue;

      const minX = c.x - c.halfW - radius;
      const maxX = c.x + c.halfW + radius;
      const minZ = c.z - c.halfD - radius;
      const maxZ = c.z + c.halfD + radius;

      if (nx > minX && nx < maxX && nz > minZ && nz < maxZ) {
        const pushLeft = Math.abs(nx - minX);
        const pushRight = Math.abs(maxX - nx);
        const pushBack = Math.abs(nz - minZ);
        const pushFront = Math.abs(maxZ - nz);
        const m = Math.min(pushLeft, pushRight, pushBack, pushFront);
        if (m === pushLeft) nx = minX;
        else if (m === pushRight) nx = maxX;
        else if (m === pushBack) nz = minZ;
        else nz = maxZ;
      }
    }
  }

  nx = Math.max(-map.halfX, Math.min(map.halfX, nx));
  nz = Math.max(-map.halfZ, Math.min(map.halfZ, nz));
  const floorY = getMapFloorHeight(map, nx, nz, y, radius);
  return { x: nx, z: nz, floorY };
}

export function isPointInsideMapCollider(
  map: MapDefinition,
  x: number,
  y: number,
  z: number,
  radius = 0.25
): boolean {
  for (let i = 0; i < map.colliders.length; i++) {
    const c = map.colliders[i];
    if (
      y >= c.baseY - radius &&
      y <= c.baseY + c.height + radius &&
      Math.abs(x - c.x) <= c.halfW + radius &&
      Math.abs(z - c.z) <= c.halfD + radius
    ) {
      return true;
    }
  }
  return false;
}
