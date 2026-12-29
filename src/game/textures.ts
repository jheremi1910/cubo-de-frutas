import * as THREE from 'three';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function finalizeVoxelTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

export interface VoxelTexturePack {
  grassTop: THREE.CanvasTexture;
  grassSide: THREE.CanvasTexture;
  sand: THREE.CanvasTexture;
  stoneBrick: THREE.CanvasTexture;
  arenaTile: THREE.CanvasTexture;
  arenaRingTile: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  leaves: THREE.CanvasTexture;
  water: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  p1Face: THREE.CanvasTexture;
  p2Face: THREE.CanvasTexture;
  disposeAll: () => void;
}

function createPixelGrid(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, r: () => number) => void,
  seed: number
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, seededRand(seed));
  return c;
}

function makeCharacterFace(
  skin: string,
  eyeColor: string,
  bandColor: string,
  smirk: boolean
): HTMLCanvasElement {
  return createPixelGrid(
    16,
    (ctx) => {
      // Base skin
      ctx.fillStyle = skin;
      ctx.fillRect(0, 0, 16, 16);

      // Subtle cheek/pixel noise
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, 13, 16, 3);
      ctx.fillRect(1, 10, 2, 1);
      ctx.fillRect(13, 10, 2, 1);

      // Headband across forehead
      ctx.fillStyle = bandColor;
      ctx.fillRect(0, 2, 16, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(6, 2, 4, 3);

      // Eyes
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(3, 7, 4, 3);
      ctx.fillRect(9, 7, 4, 3);

      ctx.fillStyle = eyeColor;
      ctx.fillRect(5, 7, 2, 3);
      ctx.fillRect(11, 7, 2, 3);

      // Eye shine
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(5, 7, 1, 1);
      ctx.fillRect(11, 7, 1, 1);

      // Determined brows
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(3, 6, 4, 1);
      ctx.fillRect(9, 6, 4, 1);

      // Mouth
      ctx.fillStyle = '#331c14';
      if (smirk) {
        ctx.fillRect(6, 12, 4, 1);
        ctx.fillRect(10, 11, 2, 1);
      } else {
        ctx.fillRect(5, 12, 6, 1);
        ctx.fillRect(5, 11, 1, 1);
      }
    },
    smirk ? 401 : 402
  );
}

export function createVoxelTextures(maxAnisotropy = 4): VoxelTexturePack {
  const allTextures: THREE.CanvasTexture[] = [];
  const reg = (t: THREE.CanvasTexture) => {
    allTextures.push(t);
    return t;
  };

  // Grass top
  const grassCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const palette = ['#56a847', '#4b9c3d', '#62b552', '#448f38', '#68bd57'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = palette[Math.floor(r() * palette.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    101
  );

  // Grass side with dirt
  const grassSideCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const dirt = ['#8b5a2b', '#7c4f24', '#976433', '#6e451e'];
      const grass = ['#56a847', '#469139', '#67bc56'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = dirt[Math.floor(r() * dirt.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
      for (let x = 0; x < 16; x++) {
        const overhang = 3 + Math.floor(r() * 3);
        for (let y = 0; y < overhang; y++) {
          ctx.fillStyle = grass[Math.floor(r() * grass.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    102
  );

  // Sand
  const sandCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const palette = ['#ebd49a', '#e3c885', '#f1deaf', '#d7ba74'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = palette[Math.floor(r() * palette.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    103
  );

  // Temple stone brick
  const stoneBrickCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(0, 0, 16, 16);
      const shades = ['#9aa7b8', '#8996a8', '#a3b0c0', '#7e8b9d'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = shades[Math.floor(r() * shades.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Mortar lines
      ctx.fillStyle = '#64748b';
      ctx.fillRect(0, 7, 16, 1);
      ctx.fillRect(0, 15, 16, 1);
      ctx.fillRect(7, 0, 1, 8);
      ctx.fillRect(15, 8, 1, 8);
      ctx.fillRect(3, 8, 1, 8);
      // Top bevel highlight
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(0, 0, 16, 1);
      ctx.fillRect(0, 8, 16, 1);
    },
    104
  );

  // Arena sandstone/stone tile
  const arenaTileCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const shades = ['#d6c5a3', '#cbb894', '#e0d1b2', '#c3af89'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = shades[Math.floor(r() * shades.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Border inlay
      ctx.strokeStyle = '#a8926d';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, 15, 15);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(1, 1, 14, 1);
    },
    105
  );

  // Arena ring trim tile
  const arenaRingCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const shades = ['#e7d8ba', '#dcc9a4', '#f0e4ca'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = shades[Math.floor(r() * shades.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(0, 6, 16, 4);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, 7, 16, 2);
    },
    106
  );

  // Wood plank
  const woodCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const shades = ['#9c6639', '#8a582e', '#ab7243', '#7d4e27'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = shades[Math.floor(r() * shades.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
      ctx.fillStyle = '#5c381a';
      ctx.fillRect(0, 4, 16, 1);
      ctx.fillRect(0, 10, 16, 1);
      ctx.fillRect(0, 15, 16, 1);
    },
    107
  );

  // Palm bark
  const barkCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const shades = ['#8c6239', '#77512e', '#9c6e42'];
      for (let y = 0; y < 16; y++) {
        const stripe = y % 4 === 0 ? '#5f3f22' : shades[Math.floor(r() * shades.length)];
        ctx.fillStyle = stripe;
        ctx.fillRect(0, y, 16, 1);
        for (let x = 0; x < 16; x++) {
          if (r() < 0.25 && y % 4 !== 0) {
            ctx.fillStyle = shades[Math.floor(r() * shades.length)];
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    },
    108
  );

  // Palm leaves
  const leavesCanvas = createPixelGrid(
    16,
    (ctx, r) => {
      const palette = ['#2d9e48', '#25873d', '#38b554', '#1f7032'];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = palette[Math.floor(r() * palette.length)];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    },
    109
  );

  // Ocean water voxel
  const waterCanvas = createPixelGrid(
    32,
    (ctx, r) => {
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(0, 0, 32, 32);
      const shades = ['#0284c7', '#0ea5e9', '#38bdf8', '#22d3ee'];
      for (let y = 0; y < 32; y += 2) {
        for (let x = 0; x < 32; x += 2) {
          ctx.fillStyle = shades[Math.floor(r() * shades.length)];
          ctx.fillRect(x, y, 2, 2);
        }
      }
      // Crisp foam pixels
      ctx.fillStyle = 'rgba(224,242,254,0.45)';
      ctx.fillRect(4, 6, 6, 2);
      ctx.fillRect(18, 16, 8, 2);
      ctx.fillRect(8, 26, 5, 2);
    },
    110
  );

  // Contact shadow soft radial
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
  grad.addColorStop(0.6, 'rgba(15, 23, 42, 0.25)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 64, 64);
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  reg(contactShadow);

  const p1FaceCanvas = makeCharacterFace('#f4c79d', '#0f172a', '#ef4444', true);
  const p2FaceCanvas = makeCharacterFace('#eab98c', '#0f172a', '#3b82f6', false);

  return {
    grassTop: reg(finalizeVoxelTexture(grassCanvas, 8, 8, maxAnisotropy)),
    grassSide: reg(finalizeVoxelTexture(grassSideCanvas, 8, 1, maxAnisotropy)),
    sand: reg(finalizeVoxelTexture(sandCanvas, 10, 10, maxAnisotropy)),
    stoneBrick: reg(finalizeVoxelTexture(stoneBrickCanvas, 2, 2, maxAnisotropy)),
    arenaTile: reg(finalizeVoxelTexture(arenaTileCanvas, 12, 12, maxAnisotropy)),
    arenaRingTile: reg(finalizeVoxelTexture(arenaRingCanvas, 4, 1, maxAnisotropy)),
    wood: reg(finalizeVoxelTexture(woodCanvas, 2, 1, maxAnisotropy)),
    bark: reg(finalizeVoxelTexture(barkCanvas, 1, 3, maxAnisotropy)),
    leaves: reg(finalizeVoxelTexture(leavesCanvas, 2, 2, maxAnisotropy)),
    water: reg(finalizeVoxelTexture(waterCanvas, 26, 26, maxAnisotropy)),
    contactShadow,
    p1Face: reg(finalizeVoxelTexture(p1FaceCanvas, 1, 1, maxAnisotropy)),
    p2Face: reg(finalizeVoxelTexture(p2FaceCanvas, 1, 1, maxAnisotropy)),
    disposeAll: () => {
      for (const t of allTextures) {
        t.dispose();
      }
    },
  };
}
