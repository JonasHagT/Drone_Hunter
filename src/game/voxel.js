import * as THREE from "three";

/** Minecraft-inspired block palette */
export const BLOCK = {
  grass: 0x5d9b3e,
  dirt: 0x8b5a2b,
  stone: 0x8a8a8a,
  cobble: 0x6e6e6e,
  wood: 0x9c7b4a,
  plank: 0xc4a26a,
  leaf: 0x3f8f3a,
  water: 0x3d85c6,
  sand: 0xdbd3a0,
  lava: 0xe65c00,
  wool_red: 0xc0392b,
  wool_gold: 0xf1c40f,
  wool_green: 0x27ae60,
  wool_blue: 0x2980b9,
  iron: 0xb8b8b8,
  obsidian: 0x1a1028,
  glowstone: 0xf7d774,
};

const _geo = new THREE.BoxGeometry(1, 1, 1);
const _matCache = new Map();

export function blockMaterial(hex, opts = {}) {
  const key = `${hex}-${opts.emissive || 0}-${opts.transparent || 0}`;
  if (_matCache.has(key)) return _matCache.get(key);
  const mat = new THREE.MeshLambertMaterial({
    color: hex,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : undefined,
    emissiveIntensity: opts.emissiveIntensity ?? (opts.emissive ? 0.55 : 0),
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    flatShading: true,
  });
  _matCache.set(key, mat);
  return mat;
}

/** Fast block placer using InstancedMesh batches */
export class VoxelWorld {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.batches = new Map(); // colorKey -> { mesh, count, max, colliders: [] }
    this.colliders = []; // { min, max } AABB in world space
    this.dynamic = [];
  }

  _batch(hex, opts = {}) {
    const key = `${hex}-${opts.emissive || 0}`;
    if (!this.batches.has(key)) {
      const max = 22000;
      const mesh = new THREE.InstancedMesh(_geo, blockMaterial(hex, opts), max);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.root.add(mesh);
      this.batches.set(key, { mesh, max, solid: opts.solid !== false });
    }
    return this.batches.get(key);
  }

  setBlock(x, y, z, hex, opts = {}) {
    const batch = this._batch(hex, opts);
    if (batch.mesh.count >= batch.max) return;
    const i = batch.mesh.count++;
    const m = new THREE.Matrix4().makeTranslation(x + 0.5, y + 0.5, z + 0.5);
    batch.mesh.setMatrixAt(i, m);
    batch.mesh.instanceMatrix.needsUpdate = true;
    if (batch.solid) {
      this.colliders.push({
        min: new THREE.Vector3(x, y, z),
        max: new THREE.Vector3(x + 1, y + 1, z + 1),
      });
    }
  }

  fillBox(x0, y0, z0, x1, y1, z1, hex, opts = {}) {
    const ax = Math.min(x0, x1);
    const bx = Math.max(x0, x1);
    const ay = Math.min(y0, y1);
    const by = Math.max(y0, y1);
    const az = Math.min(z0, z1);
    const bz = Math.max(z0, z1);
    for (let x = ax; x <= bx; x++) {
      for (let y = ay; y <= by; y++) {
        for (let z = az; z <= bz; z++) {
          this.setBlock(x, y, z, hex, opts);
        }
      }
    }
  }

  /** Hollow box walls only */
  boxWalls(x0, y0, z0, x1, y1, z1, hex) {
    this.fillBox(x0, y0, z0, x1, y0, z1, hex);
    this.fillBox(x0, y1, z0, x1, y1, z1, hex);
    this.fillBox(x0, y0, z0, x0, y1, z1, hex);
    this.fillBox(x1, y0, z0, x1, y1, z1, hex);
    this.fillBox(x0, y0, z0, x1, y1, z0, hex);
    this.fillBox(x0, y0, z1, x1, y1, z1, hex);
  }

  tree(cx, baseY, cz) {
    const h = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < h; i++) this.setBlock(cx, baseY + i, cz, BLOCK.wood);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dy = 0; dy <= 2; dy++) {
          if (Math.abs(dx) + Math.abs(dz) + dy > 4) continue;
          this.setBlock(cx + dx, baseY + h - 1 + dy, cz + dz, BLOCK.leaf, { solid: false });
        }
      }
    }
  }

  /** Sphere-vs-AABB collision for drone */
  collideSphere(pos, radius) {
    const hits = [];
    for (const c of this.colliders) {
      const cx = Math.max(c.min.x, Math.min(pos.x, c.max.x));
      const cy = Math.max(c.min.y, Math.min(pos.y, c.max.y));
      const cz = Math.max(c.min.z, Math.min(pos.z, c.max.z));
      const dx = pos.x - cx;
      const dy = pos.y - cy;
      const dz = pos.z - cz;
      if (dx * dx + dy * dy + dz * dz < radius * radius) hits.push(c);
    }
    return hits;
  }

  resolveSphere(pos, radius) {
    const hits = this.collideSphere(pos, radius);
    if (!hits.length) return false;
    for (const c of hits) {
      const cx = (c.min.x + c.max.x) * 0.5;
      const cy = (c.min.y + c.max.y) * 0.5;
      const cz = (c.min.z + c.max.z) * 0.5;
      const dx = pos.x - cx;
      const dy = pos.y - cy;
      const dz = pos.z - cz;
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      const az = Math.abs(dz);
      if (ax > ay && ax > az) pos.x += Math.sign(dx || 1) * 0.35;
      else if (ay > az) pos.y += Math.sign(dy || 1) * 0.35;
      else pos.z += Math.sign(dz || 1) * 0.35;
    }
    return true;
  }
}
