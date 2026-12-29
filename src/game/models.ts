import * as THREE from 'three';
import { FRUITS } from './fruits';
import { MapId, MAPS } from './maps';
import { VoxelTexturePack } from './textures';
import { FruitId } from './types';

export interface FighterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  head: THREE.Group;
  torso: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  cape: THREE.Mesh;
  auraRing: THREE.Mesh;
  auraOrbs: THREE.Group;
  shieldDome: THREE.Mesh;
  iceCage: THREE.Mesh;
  contactShadow: THREE.Mesh;
  fruitMats: {
    trim: THREE.MeshStandardMaterial;
    aura: THREE.MeshStandardMaterial;
    orb: THREE.MeshStandardMaterial;
  };
  applyFruitTheme: (fruitId: FruitId) => void;
}

const SLOT_COAT_COLORS = [0x1e293b, 0x0f172a, 0x163322, 0x3b2a14];
const SLOT_PANTS_COLORS = [0x334155, 0x1e3a5f, 0x1f4d36, 0x5c4020];
const SLOT_SHIELD_COLORS = [0x38bdf8, 0xf43f5e, 0x4ade80, 0xfacc15];

export function buildVoxelFighter(
  slot: number,
  fruitId: FruitId,
  textures: VoxelTexturePack
): FighterRig {
  const safeSlot = ((slot % 4) + 4) % 4;
  const fruit = FRUITS[fruitId];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const skinMat = new THREE.MeshStandardMaterial({
    color: safeSlot % 2 === 0 ? 0xf4c79d : 0xeab98c,
    roughness: 0.72,
    metalness: 0.0,
  });

  const baseCoatColor = SLOT_COAT_COLORS[safeSlot];
  const torsoMat = new THREE.MeshStandardMaterial({
    color: baseCoatColor,
    roughness: 0.65,
    metalness: 0.08,
  });

  const pantsMat = new THREE.MeshStandardMaterial({
    color: SLOT_PANTS_COLORS[safeSlot],
    roughness: 0.78,
    metalness: 0.02,
  });

  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.45,
    metalness: 0.25,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: fruit.hexPrimary,
    roughness: 0.35,
    metalness: 0.45,
    emissive: fruit.hexSecondary,
    emissiveIntensity: 0.22,
  });

  const metalBuckleMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.22,
    metalness: 0.88,
  });

  const auraMat = new THREE.MeshStandardMaterial({
    color: fruit.hexPrimary,
    emissive: fruit.hexPrimary,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.55,
    roughness: 0.2,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const orbMat = new THREE.MeshStandardMaterial({
    color: fruit.hexAccent,
    emissive: fruit.hexPrimary,
    emissiveIntensity: 1.1,
    roughness: 0.2,
    metalness: 0.3,
  });

  // Legs (grounded at y = 0)
  const legGeo = new THREE.BoxGeometry(0.46, 0.95, 0.46);
  const bootGeo = new THREE.BoxGeometry(0.5, 0.24, 0.54);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.27, 0.95, 0);
  const llMesh = new THREE.Mesh(legGeo, pantsMat);
  llMesh.position.y = -0.475;
  llMesh.castShadow = true;
  const lbMesh = new THREE.Mesh(bootGeo, bootMat);
  lbMesh.position.set(0, -0.83, 0.04);
  lbMesh.castShadow = true;
  leftLeg.add(llMesh, lbMesh);
  bodyPivot.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.27, 0.95, 0);
  const rlMesh = new THREE.Mesh(legGeo, pantsMat);
  rlMesh.position.y = -0.475;
  rlMesh.castShadow = true;
  const rbMesh = new THREE.Mesh(bootGeo, bootMat);
  rbMesh.position.set(0, -0.83, 0.04);
  rbMesh.castShadow = true;
  rightLeg.add(rlMesh, rbMesh);
  bodyPivot.add(rightLeg);

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.06, 1.15, 0.58), torsoMat);
  torso.position.y = 1.525;
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  // Belt + gold buckle + elemental sash
  const belt = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.18, 0.64), trimMat);
  belt.position.y = 1.08;
  bodyPivot.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.08), metalBuckleMat);
  buckle.position.set(0, 1.08, 0.34);
  bodyPivot.add(buckle);

  const sash = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.92, 0.62), trimMat);
  sash.position.set(0, 1.58, 0);
  sash.rotation.z = safeSlot % 2 === 0 ? 0.36 : -0.36;
  bodyPivot.add(sash);

  // Shoulder pauldrons
  const pauldronGeo = new THREE.BoxGeometry(0.56, 0.28, 0.68);
  const leftPauldron = new THREE.Mesh(pauldronGeo, trimMat);
  leftPauldron.position.set(-0.74, 2.0, 0);
  leftPauldron.castShadow = true;
  const rightPauldron = new THREE.Mesh(pauldronGeo, trimMat);
  rightPauldron.position.set(0.74, 2.0, 0);
  rightPauldron.castShadow = true;
  bodyPivot.add(leftPauldron, rightPauldron);

  // Cape
  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.18, 0.1), trimMat);
  cape.position.set(0, 1.46, -0.36);
  cape.rotation.x = 0.14;
  cape.castShadow = true;
  bodyPivot.add(cape);

  // Arms (articulated shoulder pivot)
  const armGeo = new THREE.BoxGeometry(0.42, 0.95, 0.42);
  const fistGeo = new THREE.BoxGeometry(0.46, 0.28, 0.46);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.76, 1.92, 0);
  const laMesh = new THREE.Mesh(armGeo, torsoMat);
  laMesh.position.y = -0.38;
  laMesh.castShadow = true;
  const lfMesh = new THREE.Mesh(fistGeo, skinMat);
  lfMesh.position.y = -0.84;
  const lGauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.48), metalBuckleMat);
  lGauntlet.position.y = -0.66;
  leftArm.add(laMesh, lfMesh, lGauntlet);
  bodyPivot.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.76, 1.92, 0);
  const raMesh = new THREE.Mesh(armGeo, torsoMat);
  raMesh.position.y = -0.38;
  raMesh.castShadow = true;
  const rfMesh = new THREE.Mesh(fistGeo, skinMat);
  rfMesh.position.y = -0.84;
  const rGauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.48), trimMat);
  rGauntlet.position.y = -0.66;
  rightArm.add(raMesh, rfMesh, rGauntlet);
  bodyPivot.add(rightArm);

  // Head with crisp pixel face
  const head = new THREE.Group();
  head.position.set(0, 2.12, 0);

  const faceMat = new THREE.MeshStandardMaterial({
    map: safeSlot % 2 === 0 ? textures.p1Face : textures.p2Face,
    roughness: 0.65,
    metalness: 0.0,
  });
  const headMats = [skinMat, skinMat, skinMat, skinMat, faceMat, skinMat];
  const headCube = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.86, 0.86), headMats);
  headCube.position.y = 0.43;
  headCube.castShadow = true;
  head.add(headCube);

  // Blocky spiky hair / pirate crown
  const hairMat = new THREE.MeshStandardMaterial({
    color: safeSlot === 0 ? 0x1e1b24 : safeSlot === 1 ? 0x3b2f2f : safeSlot === 2 ? 0x1f3a29 : 0x5c3c10,
    roughness: 0.82,
    metalness: 0.02,
  });
  const hairCap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.92), hairMat);
  hairCap.position.y = 0.82;
  hairCap.castShadow = true;
  head.add(hairCap);

  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.52, 0.2), hairMat);
  hairBack.position.set(0, 0.54, -0.4);
  head.add(hairBack);

  const spike1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.28), hairMat);
  spike1.position.set(-0.22, 0.98, 0.08);
  spike1.rotation.z = 0.26;
  const spike2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.3), hairMat);
  spike2.position.set(0.18, 1.0, -0.05);
  spike2.rotation.z = -0.22;
  head.add(spike1, spike2);

  // Flowing headband tail
  const bandTail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.45), trimMat);
  bandTail.position.set(0.24, 0.65, -0.58);
  bandTail.rotation.x = -0.35;
  head.add(bandTail);

  bodyPivot.add(head);

  // Elemental floating orbs behind shoulders (Blox Fruits vibe!)
  const auraOrbs = new THREE.Group();
  auraOrbs.position.set(0, 1.9, -0.15);
  const orbGeo = new THREE.BoxGeometry(0.26, 0.26, 0.26);
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const orb = new THREE.Mesh(orbGeo, orbMat);
    orb.position.set(Math.cos(angle) * 1.15, Math.sin(angle) * 0.45, Math.sin(angle) * 0.4 - 0.35);
    orb.rotation.set(0.5, 0.7, 0.2);
    auraOrbs.add(orb);
  }
  bodyPivot.add(auraOrbs);

  // Ground aura ring
  const auraRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.28, 24), auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.04;
  root.add(auraRing);

  // Guard / shield dome
  const shieldDome = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 3.1, 1.9),
    new THREE.MeshStandardMaterial({
      color: SLOT_SHIELD_COLORS[safeSlot],
      transparent: true,
      opacity: 0.26,
      roughness: 0.15,
      metalness: 0.4,
      depthWrite: false,
    })
  );
  shieldDome.position.y = 1.6;
  shieldDome.visible = false;
  bodyPivot.add(shieldDome);

  // Freeze voxel block overlay
  const iceCage = new THREE.Mesh(
    new THREE.BoxGeometry(1.85, 3.1, 1.85),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0284c7,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.48,
      roughness: 0.1,
      metalness: 0.15,
      depthWrite: false,
    })
  );
  iceCage.position.y = 1.58;
  iceCage.visible = false;
  bodyPivot.add(iceCage);

  // Contact shadow disc
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 2.3),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  const applyFruitTheme = (nextFruitId: FruitId) => {
    const f = FRUITS[nextFruitId];
    trimMat.color.setHex(f.hexPrimary);
    trimMat.emissive.setHex(f.hexSecondary);
    auraMat.color.setHex(f.hexPrimary);
    auraMat.emissive.setHex(f.hexPrimary);
    orbMat.color.setHex(f.hexAccent);
    orbMat.emissive.setHex(f.hexPrimary);
  };

  return {
    root,
    bodyPivot,
    head,
    torso,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    cape,
    auraRing,
    auraOrbs,
    shieldDome,
    iceCage,
    contactShadow,
    fruitMats: { trim: trimMat, aura: auraMat, orb: orbMat },
    applyFruitTheme,
  };
}

export function buildPalmTree(textures: VoxelTexturePack, scale = 1): THREE.Group {
  const tree = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.bark,
    roughness: 0.88,
    metalness: 0.0,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    map: textures.leaves,
    roughness: 0.72,
    metalness: 0.0,
  });
  const coconutMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a1e,
    roughness: 0.8,
  });

  // Curved voxel trunk
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.05, 0.85), barkMat);
    seg.position.set(i * 0.14, 0.5 + i * 0.98, 0);
    seg.rotation.z = -0.06 * i;
    seg.castShadow = true;
    seg.receiveShadow = true;
    tree.add(seg);
  }

  // Crown canopy
  const topX = 5 * 0.14;
  const topY = 6.2;
  const crownCenter = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.5), leafMat);
  crownCenter.position.set(topX, topY, 0);
  crownCenter.castShadow = true;
  tree.add(crownCenter);

  // 4 voxel frond arms
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dz] of dirs) {
    const frond1 = new THREE.Mesh(new THREE.BoxGeometry(dx !== 0 ? 2.1 : 1.0, 0.55, dz !== 0 ? 2.1 : 1.0), leafMat);
    frond1.position.set(topX + dx * 1.4, topY + 0.15, dz * 1.4);
    frond1.castShadow = true;
    tree.add(frond1);

    const frond2 = new THREE.Mesh(new THREE.BoxGeometry(dx !== 0 ? 1.5 : 0.9, 0.45, dz !== 0 ? 1.5 : 0.9), leafMat);
    frond2.position.set(topX + dx * 2.7, topY - 0.5, dz * 2.7);
    frond2.castShadow = true;
    tree.add(frond2);
  }

  // Coconuts
  for (let i = 0; i < 2; i++) {
    const coco = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), coconutMat);
    coco.position.set(topX + (i === 0 ? -0.45 : 0.48), topY - 0.55, 0.45);
    tree.add(coco);
  }

  tree.scale.setScalar(scale);
  return tree;
}

export function buildTreasureChest(): THREE.Group {
  const chest = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7c4319,
    roughness: 0.72,
    metalness: 0.05,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.25,
    metalness: 0.9,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.85, 1.05), woodMat);
  base.position.y = 0.425;
  base.castShadow = true;
  chest.add(base);

  const lid = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.42, 1.12), woodMat);
  lid.position.y = 1.06;
  lid.castShadow = true;
  chest.add(lid);

  const bandL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.32, 1.16), goldMat);
  bandL.position.set(-0.48, 0.68, 0);
  const bandR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.32, 1.16), goldMat);
  bandR.position.set(0.48, 0.68, 0);
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.16), goldMat);
  lock.position.set(0, 0.82, 0.56);
  chest.add(bandL, bandR, lock);

  return chest;
}

export function buildCloudCluster(): THREE.Group {
  const cloud = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.0,
  });
  const blocks: Array<[number, number, number, number, number, number]> = [
    [0, 0, 0, 6.5, 1.8, 3.8],
    [-2.5, 0.9, 0.3, 3.8, 1.4, 2.8],
    [2.1, 0.8, -0.4, 4.2, 1.6, 3.0],
    [0.2, 1.5, 0.1, 2.8, 1.2, 2.2],
  ];
  for (const [x, y, z, w, h, d] of blocks) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    cloud.add(m);
  }
  return cloud;
}

export interface ArenaRefs {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  clouds: THREE.Group[];
  floatingIslands: Array<{ group: THREE.Group; baseY: number; phase: number }>;
  obstacleMeshes: THREE.Mesh[];
  radius: number;
  floorY: number;
  mapId: MapId;
}

function buildOakTree(textures: VoxelTexturePack, scale = 1): THREE.Group {
  const tree = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.bark,
    roughness: 0.9,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    map: textures.leaves,
    color: 0x4ade80,
    roughness: 0.78,
  });
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.2, 1.1), barkMat);
  trunk.position.y = 2.1;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);

  const canopy1 = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.0, 4.4), leafMat);
  canopy1.position.y = 4.6;
  canopy1.castShadow = true;
  canopy1.receiveShadow = true;
  const canopy2 = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.6, 3.0), leafMat);
  canopy2.position.y = 6.2;
  canopy2.castShadow = true;
  tree.add(canopy1, canopy2);

  tree.scale.setScalar(scale);
  return tree;
}

function buildTempleArch(
  textures: VoxelTexturePack,
  stoneBrickMat: THREE.MeshStandardMaterial,
  goldTrimMat: THREE.MeshStandardMaterial,
  lanternMat: THREE.MeshStandardMaterial,
  scale = 1
): THREE.Group {
  const g = new THREE.Group();
  const pillarXs = [-16, -8, 8, 16];
  for (const px of pillarXs) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 2.4), stoneBrickMat);
    base.position.set(px, 0.45, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.7, 5.4, 1.7), stoneBrickMat);
    col.position.set(px, 3.55, 0);
    col.castShadow = true;
    col.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.7, 2.3), stoneBrickMat);
    cap.position.set(px, 6.45, 0);
    cap.castShadow = true;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 1.9), goldTrimMat);
    trim.position.set(px, 5.95, 0);
    g.add(base, col, cap, trim);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(18.0, 1.15, 1.85), stoneBrickMat);
  beam.position.set(0, 6.95, 0);
  beam.castShadow = true;
  g.add(beam);

  for (const lx of [-16, 16]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.95), lanternMat);
    lamp.position.set(lx, 7.25, 0);
    g.add(lamp);
  }
  void textures;
  g.scale.setScalar(scale);
  return g;
}

function buildFlowerPatch(scale = 1): THREE.Group {
  const patch = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const colors = [0x4ade80, 0x22c55e, 0xfacc15, 0xf43f5e, 0x38bdf8, 0xfb923c];
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2;
    const r = (i % 3 === 0 ? 0.6 : 1.7) * scale;
    const mat = new THREE.MeshStandardMaterial({
      color: colors[i % colors.length],
      roughness: 0.85,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(Math.cos(ang) * r, 0.22 * scale, Math.sin(ang) * r);
    const s = (0.7 + (i % 3) * 0.22) * scale;
    m.scale.set(s, s * 1.1, s);
    patch.add(m);
  }
  return patch;
}

export function disposeArenaGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) m.dispose();
      } else {
        mesh.material.dispose();
      }
    }
  });
}

export function buildVoxelArena(
  scene: THREE.Scene,
  textures: VoxelTexturePack,
  mapId: MapId = 'oasis'
): ArenaRefs {
  const map = MAPS[mapId] || MAPS.oasis;
  const group = new THREE.Group();
  const obstacleMeshes: THREE.Mesh[] = [];
  const floorY = 0;

  const fullW = map.halfX * 2;
  const fullD = map.halfZ * 2;
  const arenaRadius = Math.hypot(map.halfX, map.halfZ);

  // Sunlit turquoise ocean stretching well past the bigger island
  const waterGeo = new THREE.PlaneGeometry(420, 420, 24, 24);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    map: textures.water,
    color: 0x38bdf8,
    roughness: 0.28,
    metalness: 0.15,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = -2.8;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Shared PBR voxel materials
  const sandMat = new THREE.MeshStandardMaterial({
    map: textures.sand,
    roughness: 0.88,
    metalness: 0.0,
  });
  const grassSideMat = new THREE.MeshStandardMaterial({
    map: textures.grassSide,
    roughness: 0.85,
  });
  const grassTopMat = new THREE.MeshStandardMaterial({
    map: textures.grassTop,
    roughness: 0.85,
  });
  const grassMaterials = [
    grassSideMat,
    grassSideMat,
    grassTopMat,
    sandMat,
    grassSideMat,
    grassSideMat,
  ];
  const stoneBrickMat = new THREE.MeshStandardMaterial({
    map: textures.stoneBrick,
    roughness: 0.82,
    metalness: 0.06,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.stoneBrick,
    color: 0x94a3b8,
    roughness: 0.9,
    metalness: 0.04,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.wood,
    roughness: 0.82,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.wood,
    color: 0xd99b52,
    roughness: 0.78,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.25,
    metalness: 0.85,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });

  // Sandy island foundation scaled dynamically to the selected map
  const sandBase = new THREE.Mesh(
    new THREE.BoxGeometry(fullW + 16, 3.4, fullD + 16),
    sandMat
  );
  sandBase.position.y = -2.25;
  sandBase.receiveShadow = true;
  group.add(sandBase);

  // Grassy upper perimeter terrace
  const grassPlatform = new THREE.Mesh(
    new THREE.BoxGeometry(fullW + 10, 1.0, fullD + 10),
    grassMaterials
  );
  grassPlatform.position.y = -0.58;
  grassPlatform.receiveShadow = true;
  group.add(grassPlatform);

  // Main playable combat floor (top surface at y = 0)
  const floorMat =
    map.floorTheme === 'grass'
      ? grassTopMat
      : map.floorTheme === 'sand_stone'
      ? new THREE.MeshStandardMaterial({
          map: textures.arenaTile,
          color: 0xe6d4b3,
          roughness: 0.84,
          metalness: 0.02,
        })
      : map.floorTheme === 'ruin'
      ? new THREE.MeshStandardMaterial({
          map: textures.arenaTile,
          color: 0xa1a8b8,
          roughness: 0.85,
          metalness: 0.05,
        })
      : new THREE.MeshStandardMaterial({
          map: textures.arenaTile,
          roughness: 0.78,
          metalness: 0.05,
        });

  const arenaFloor = new THREE.Mesh(
    new THREE.BoxGeometry(fullW + 2, 0.36, fullD + 2),
    floorMat
  );
  arenaFloor.position.y = -0.18;
  arenaFloor.receiveShadow = true;
  group.add(arenaFloor);

  // Clean center line + compass ring
  const ringMat = new THREE.MeshStandardMaterial({
    map: textures.arenaRingTile,
    roughness: 0.65,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const centerLine = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, fullD), ringMat);
  centerLine.position.y = 0.02;
  centerLine.receiveShadow = true;
  group.add(centerLine);

  const centerRing = new THREE.Mesh(
    new THREE.RingGeometry(6.5, 7.4, 36),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(map.accentColor).getHex(),
      roughness: 0.45,
      metalness: 0.2,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.025;
  group.add(centerRing);

  // Low perimeter border bollards marking the playable arena edge clearly
  const bollardGeo = new THREE.BoxGeometry(1.15, 0.9, 1.15);
  const stepX = Math.max(10, Math.round(fullW / 6));
  for (let x = -map.halfX; x <= map.halfX; x += stepX) {
    const bFront = new THREE.Mesh(bollardGeo, stoneBrickMat);
    bFront.position.set(x, 0.35, map.halfZ + 1.2);
    bFront.castShadow = true;
    bFront.receiveShadow = true;
    const bBack = new THREE.Mesh(bollardGeo, stoneBrickMat);
    bBack.position.set(x, 0.35, -map.halfZ - 1.2);
    bBack.castShadow = true;
    bBack.receiveShadow = true;
    group.add(bFront, bBack);
  }

  // Real collidable map geometry (mountains, hiding walls, pillars, crates, rocks, lantern posts)
  for (const col of map.colliders) {
    const w = col.halfW * 2;
    const d = col.halfD * 2;
    const h = col.height;

    if (col.kind === 'lantern') {
      const post = new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.8, d), stoneBrickMat);
      post.position.set(col.x, col.baseY + (h - 0.8) / 2, col.z);
      post.castShadow = true;
      post.receiveShadow = true;
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(w * 1.18, 0.95, d * 1.18), lanternMat);
      lamp.position.set(col.x, col.baseY + h - 0.45, col.z);
      group.add(post, lamp);
      obstacleMeshes.push(post, lamp);
      continue;
    }

    const mat =
      col.kind === 'mountain_grass'
        ? grassMaterials
        : col.kind === 'mountain_rock' || col.kind === 'rock'
        ? rockMat
        : col.kind === 'crate'
        ? crateMat
        : stoneBrickMat;

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(col.x, col.baseY + h / 2, col.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    obstacleMeshes.push(mesh);

    // Subtle stone cap trim on pillars & walls for stronger readability
    if (col.kind === 'pillar' || col.kind === 'stone_wall') {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.25, 0.22, d + 0.25),
        goldTrimMat
      );
      cap.position.set(col.x, col.baseY + h - 0.14, col.z);
      group.add(cap);
    }
  }

  // Scenic voxel decorations
  for (const dec of map.decorations) {
    if (dec.kind === 'palm') {
      const palm = buildPalmTree(textures, dec.scale);
      palm.position.set(dec.x, dec.y, dec.z);
      palm.rotation.y = dec.rotY ?? 0;
      group.add(palm);
    } else if (dec.kind === 'oak') {
      const oak = buildOakTree(textures, dec.scale);
      oak.position.set(dec.x, dec.y, dec.z);
      group.add(oak);
    } else if (dec.kind === 'chest') {
      const chest = buildTreasureChest();
      chest.position.set(dec.x, dec.y, dec.z);
      chest.scale.setScalar(dec.scale);
      group.add(chest);
    } else if (dec.kind === 'arch') {
      const arch = buildTempleArch(textures, stoneBrickMat, goldTrimMat, lanternMat, dec.scale);
      arch.position.set(dec.x, dec.y, dec.z);
      group.add(arch);
    } else if (dec.kind === 'flower_patch') {
      const fp = buildFlowerPatch(dec.scale);
      fp.position.set(dec.x, dec.y, dec.z);
      group.add(fp);
    } else if (dec.kind === 'dock') {
      const dock = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.45, 4.2), woodMat);
      dock.position.set(dec.x, dec.y, dec.z);
      dock.receiveShadow = true;
      group.add(dock);
      for (const px of [-3.4, 2.2]) {
        for (const pz of [-1.6, 1.6]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.4, 0.6), woodMat);
          post.position.set(dec.x + px, dec.y - 0.85, dec.z + pz);
          group.add(post);
        }
      }
    }
  }

  // Instanced perimeter grass tufts & flowers
  const tuftGeo = new THREE.BoxGeometry(0.48, 0.48, 0.48);
  const tuftMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.0 });
  const tuftCount = 44;
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();
  const flowerColors = [0x4ade80, 0x22c55e, 0xfacc15, 0xf43f5e, 0x38bdf8];
  for (let i = 0; i < tuftCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const xEdge = side * (map.halfX + 2.6 + (i % 3) * 0.6);
    const zSpan = -map.halfZ + ((i * 5.3) % fullD);
    const s = 0.78 + (i % 5) * 0.14;
    dummy.position.set(
      i < 26 ? -map.halfX + ((i * 3.9) % fullW) : xEdge,
      0.16,
      i < 26 ? side * (map.halfZ + 2.8) : zSpan
    );
    dummy.scale.set(s, s * (i % 4 === 0 ? 1.45 : 0.9), s);
    dummy.rotation.y = i * 0.7;
    dummy.updateMatrix();
    tufts.setMatrixAt(i, dummy.matrix);
    colorTmp.setHex(flowerColors[i % flowerColors.length]);
    tufts.setColorAt(i, colorTmp);
  }
  tufts.instanceMatrix.needsUpdate = true;
  if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
  tufts.computeBoundingSphere();
  group.add(tufts);

  // Floating background voxel sky islands pushed out beyond the larger arena
  const floatingIslands: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  const islandSpecs: Array<[number, number, number, number]> = [
    [-(map.halfX + 22), 9.5, -(map.halfZ + 18), 1.15],
    [map.halfX + 23, 11.5, -(map.halfZ + 20), 1.25],
    [4, 15.5, -(map.halfZ + 32), 1.35],
    [-(map.halfX + 18), 3.5, map.halfZ + 16, 0.95],
  ];
  islandSpecs.forEach(([x, y, z, scale], idx) => {
    const ig = new THREE.Group();
    const rock = new THREE.Mesh(
      new THREE.BoxGeometry(10 * scale, 4.5 * scale, 8 * scale),
      stoneBrickMat
    );
    rock.position.y = -2.2 * scale;
    const taper = new THREE.Mesh(
      new THREE.BoxGeometry(5.5 * scale, 3.5 * scale, 4.5 * scale),
      stoneBrickMat
    );
    taper.position.y = -5.5 * scale;
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(11 * scale, 1.4 * scale, 9 * scale),
      grassMaterials
    );
    top.position.y = 0.6 * scale;
    ig.add(rock, taper, top);

    const miniPalm = buildPalmTree(textures, 0.65 * scale);
    miniPalm.position.set(1.5 * scale, 1.2 * scale, 0);
    ig.add(miniPalm);

    ig.position.set(x, y, z);
    group.add(ig);
    floatingIslands.push({ group: ig, baseY: y, phase: idx * 1.6 });
  });

  // Drifting voxel clouds
  const clouds: THREE.Group[] = [];
  const cloudPos: Array<[number, number, number, number]> = [
    [-34, 23, -34, 1.2],
    [16, 26, -42, 1.45],
    [44, 22, -24, 1.05],
    [-12, 29, -56, 1.5],
    [-52, 24, -36, 1.1],
  ];
  for (const [x, y, z, s] of cloudPos) {
    const c = buildCloudCluster();
    c.position.set(x, y, z);
    c.scale.setScalar(s);
    group.add(c);
    clouds.push(c);
  }

  scene.add(group);
  scene.background = new THREE.Color(map.skyColor);
  scene.fog = new THREE.Fog(map.fogColor, 68, 175);

  return {
    group,
    waterMesh,
    clouds,
    floatingIslands,
    obstacleMeshes,
    radius: arenaRadius,
    floorY,
    mapId: map.id,
  };
}
