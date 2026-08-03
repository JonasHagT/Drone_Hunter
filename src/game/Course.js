import * as THREE from "three";
import { BLOCK, VoxelWorld } from "./voxel.js";

/**
 * Structured Minecraft-style AI challenge course.
 * Progresses: straight → turns → cave → movers → fans → finish.
 */
export class Course {
  constructor(scene) {
    this.scene = scene;
    this.voxels = new VoxelWorld(scene);
    this.fx = new THREE.Group();
    scene.add(this.fx);

    this.gates = [];
    this.fans = [];
    this.movers = [];
    this.waypoints = []; // AI path
    this.waypointsAlpha = []; // risky shortcuts
    this.start = { position: new THREE.Vector3(0.5, 3.5, 2), yaw: Math.PI };
    this.finish = {
      min: new THREE.Vector3(-3, 1, 408),
      max: new THREE.Vector3(4, 6, 420),
      padCenter: new THREE.Vector3(0.5, 2.2, 412),
    };
    // Soft race corridor — keeps player/camera on the playable lane
    this.bounds = {
      minX: -12,
      maxX: 13,
      minY: 1.8,
      maxY: 28,
      minZ: -2,
      maxZ: 430,
      laneX: 0.5,
    };
    this.bestLandmark = null;
    this._time = 0;

    this._build();
  }

  /** Clamp + soft push so drones stay inside the course corridor */
  contain(pos, vel, strength = 18) {
    const b = this.bounds;
    const push = new THREE.Vector3();

    if (pos.x < b.minX) {
      pos.x = b.minX;
      if (vel.x < 0) vel.x *= -0.3;
      push.x += strength;
    } else if (pos.x > b.maxX) {
      pos.x = b.maxX;
      if (vel.x > 0) vel.x *= -0.3;
      push.x -= strength;
    } else if (pos.x < b.minX + 2.5) {
      push.x += (b.minX + 2.5 - pos.x) * 4;
    } else if (pos.x > b.maxX - 2.5) {
      push.x -= (pos.x - (b.maxX - 2.5)) * 4;
    }

    if (pos.y < b.minY) {
      pos.y = b.minY;
      if (vel.y < 0) vel.y *= -0.25;
    } else if (pos.y > b.maxY) {
      pos.y = b.maxY;
      if (vel.y > 0) vel.y *= -0.25;
      push.y -= strength * 0.6;
    }

    if (pos.z < b.minZ) {
      pos.z = b.minZ;
      if (vel.z < 0) vel.z *= -0.3;
      push.z += strength;
    } else if (pos.z > b.maxZ) {
      pos.z = b.maxZ;
      if (vel.z > 0) vel.z *= -0.2;
    }

    return push;
  }

  /** Point ahead on the course for camera framing */
  lookAheadPoint(pos, dist = 18) {
    const z = THREE.MathUtils.clamp(pos.z + dist, this.bounds.minZ, this.bounds.maxZ);
    return new THREE.Vector3(this.bounds.laneX, THREE.MathUtils.clamp(pos.y, 4, 12), z);
  }

  _gate(x, y, z, scale = 1) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const frame = new THREE.Mesh(
      new THREE.TorusGeometry(2.2 * scale, 0.28, 8, 16),
      new THREE.MeshLambertMaterial({
        color: BLOCK.wool_gold,
        emissive: BLOCK.wool_gold,
        emissiveIntensity: 0.35,
        flatShading: true,
      }),
    );
    frame.rotation.y = Math.PI / 2;
    group.add(frame);
    const light = new THREE.PointLight(0xf1c40f, 0.9, 16);
    group.add(light);
    this.fx.add(group);
    this.gates.push({
      object: group,
      position: group.position.clone(),
      radius: 2.4 * scale,
      collected: false,
    });
  }

  _fan(x, y, z, dir, { timed = false, period = 3, duty = 0.55, strength = 38 } = {}) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 2.4, 1.2),
      new THREE.MeshLambertMaterial({ color: BLOCK.iron, flatShading: true }),
    );
    group.add(housing);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.25, 0.15),
      new THREE.MeshLambertMaterial({
        color: BLOCK.wool_blue,
        emissive: 0x2244aa,
        emissiveIntensity: 0.4,
        flatShading: true,
      }),
    );
    blade.position.z = 0.7;
    group.add(blade);

    // orient housing to push direction
    const d = dir.clone().normalize();
    group.lookAt(group.position.clone().add(d));

    this.fx.add(group);
    this.fans.push({
      object: group,
      blade,
      origin: new THREE.Vector3(x, y, z),
      dir: d,
      strength,
      timed,
      period,
      duty,
      active: true,
      radius: 9,
    });
  }

  _mover(x, y, z, axis = "x", amp = 5, speed = 1.4) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(3, 3, 1.2),
      new THREE.MeshLambertMaterial({ color: BLOCK.cobble, flatShading: true }),
    );
    mesh.position.set(x, y, z);
    this.fx.add(mesh);
    this.movers.push({
      mesh,
      origin: new THREE.Vector3(x, y, z),
      axis,
      amp,
      speed,
      phase: Math.random() * Math.PI * 2,
      half: new THREE.Vector3(1.5, 1.5, 0.6),
    });
  }

  _build() {
    const v = this.voxels;

    // === Terrain base strip (2× course length) ===
    for (let z = -8; z <= 430; z++) {
      for (let x = -28; x <= 28; x++) {
        const hill =
          Math.sin(x * 0.15) * 1.2 +
          Math.sin(z * 0.07) * 2.2 +
          (Math.abs(x) > 14 ? (Math.abs(x) - 14) * 0.35 : 0);
        const h = Math.max(0, Math.floor(hill));
        for (let y = 0; y <= h; y++) {
          const hex = y === h ? BLOCK.grass : y > h - 2 ? BLOCK.dirt : BLOCK.stone;
          v.setBlock(x, y, z, hex, { solid: false });
        }
        if (Math.abs(x) > 20) {
          const mh = 6 + Math.floor(Math.sin(z * 0.2 + x) * 4 + Math.abs(x) * 0.2);
          for (let y = h + 1; y <= mh; y++) {
            v.setBlock(x, y, z, BLOCK.stone, { solid: y >= mh - 1 });
          }
        }
      }
    }

    // === START ZONE (protected) ===
    v.fillBox(-5, 1, -4, 6, 1, 8, BLOCK.plank);
    v.fillBox(-5, 2, -4, 6, 5, -4, BLOCK.wood);
    v.fillBox(-5, 2, -4, -5, 5, 8, BLOCK.wood);
    v.fillBox(6, 2, -4, 6, 5, 8, BLOCK.wood);
    v.fillBox(-1, 2, 0, 2, 2, 3, BLOCK.iron);
    v.setBlock(0, 2, 1, BLOCK.glowstone, { emissive: BLOCK.glowstone, solid: true });
    v.setBlock(1, 2, 2, BLOCK.glowstone, { emissive: BLOCK.glowstone, solid: true });
    v.fillBox(-2, 6, -3, 3, 7, -3, BLOCK.wool_green);

    this.start.position.set(0.5, 4.2, 1.5);
    this.start.yaw = Math.PI;

    for (const [tx, tz] of [
      [-10, 6],
      [12, 4],
      [-14, 18],
      [15, 22],
      [-11, 200],
      [12, 280],
      [-10, 360],
    ]) {
      v.tree(tx, 2, tz);
    }

    // Long course with sharp hairpins (≈2× original length)
    const path = [
      // 1 warm-up straight
      [0.5, 5, 14],
      [0.5, 5, 28],
      // 2 first sharp right hairpin
      [4, 5.5, 38],
      [10, 6, 46],
      [10, 6.5, 54],
      [4, 6, 58],
      // 3 snap left
      [-2, 6.5, 64],
      [-10, 7, 72],
      [-10, 7, 82],
      [-2, 6.5, 88],
      // 4 bridge approach
      [0.5, 5.5, 96],
      [0.5, 5, 108],
      // 5 S-curve
      [9, 6, 118],
      [-9, 7, 130],
      [9, 6.5, 142],
      [0.5, 6, 150],
      // 6 cave
      [0.5, 5, 160],
      [0.5, 4.6, 172],
      [0.5, 4.6, 186],
      [0.5, 5, 198],
      // 7 sharp zigzag canyon
      [10, 7, 210],
      [-10, 7.5, 222],
      [10, 7, 234],
      [-10, 7.5, 246],
      [0.5, 7, 256],
      // 8 movers gauntlet
      [6, 8, 268],
      [-6, 8, 280],
      [6, 8, 292],
      [0.5, 7.5, 302],
      // 9 fan alley
      [0.5, 9, 314],
      [0.5, 9.5, 326],
      [0.5, 8, 338],
      // 10 final hairpins
      [10, 7, 350],
      [-10, 7, 362],
      [10, 6.5, 374],
      [-8, 6, 386],
      [0.5, 5.5, 396],
      // 11 finish
      [0.5, 4.5, 406],
      [0.5, 3.8, 412],
    ];

    this.waypoints = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.waypointsAlpha = path.map(([x, y, z], i) => {
      const cut = x * (i % 2 === 0 ? 0.82 : 0.95);
      return new THREE.Vector3(cut, Math.max(3.8, y - 0.4), z);
    });

    // Rings / gates — must collect ALL to win
    const ringPath = [
      [0.5, 5, 24],
      [10, 6, 48],
      [-10, 7, 76],
      [0.5, 5.2, 102],
      [9, 6, 120],
      [-9, 7, 132],
      [9, 6.5, 144],
      [0.5, 4.8, 174],
      [0.5, 5, 194],
      [10, 7, 212],
      [-10, 7.5, 224],
      [10, 7, 236],
      [-10, 7.5, 248],
      [6, 8, 270],
      [-6, 8, 282],
      [0.5, 9, 318],
      [0.5, 8.5, 334],
      [10, 7, 352],
      [-10, 7, 364],
      [10, 6.5, 376],
      [0.5, 5, 398],
      [0.5, 4.2, 408],
    ];
    for (const [x, y, z] of ringPath) this._gate(x, y, z);

    // River + bridge
    for (let z = 100; z <= 106; z++) {
      for (let x = -12; x <= 12; x++) {
        v.setBlock(x, 1, z, BLOCK.water, { transparent: true, opacity: 0.75, solid: false });
        v.setBlock(x, 0, z, BLOCK.dirt);
      }
    }
    v.fillBox(-2, 2, 100, 3, 2, 106, BLOCK.plank);
    v.fillBox(-2, 3, 100, -2, 4, 106, BLOCK.wood);
    v.fillBox(3, 3, 100, 3, 4, 106, BLOCK.wood);

    // Cave tunnel
    for (let z = 158; z <= 198; z++) {
      for (let y = 2; y <= 7; y++) {
        v.setBlock(-3, y, z, BLOCK.cobble);
        v.setBlock(4, y, z, BLOCK.cobble);
      }
      v.fillBox(-3, 7, z, 4, 7, z, BLOCK.stone);
      v.fillBox(-2, 1, z, 3, 1, z, BLOCK.cobble);
    }
    v.fillBox(-4, 2, 157, 5, 7, 157, BLOCK.wood);
    v.setBlock(0, 8, 157, BLOCK.wool_red);
    v.setBlock(1, 8, 157, BLOCK.wool_red);

    // Wooden arches at sharp turns
    for (const z of [58, 88, 150, 256, 396]) {
      v.fillBox(-3, 2, z, -3, 8, z, BLOCK.wood);
      v.fillBox(4, 2, z, 4, 8, z, BLOCK.wood);
      v.fillBox(-3, 8, z, 4, 8, z, BLOCK.plank);
    }

    // Moving stone walls
    this._mover(0.5, 5.5, 268, "x", 7, 1.5);
    this._mover(0.5, 6.5, 280, "x", 8, 1.2);
    this._mover(0.5, 6, 292, "y", 3.8, 1.7);
    this._mover(0.5, 7, 246, "x", 6.5, 1.4);

    // Industrial fans
    this._fan(0.5, 4, 312, new THREE.Vector3(0, 1, 0), { strength: 42 });
    this._fan(-8, 6, 320, new THREE.Vector3(1, 0, 0), { timed: true, period: 2.4, strength: 48 });
    this._fan(9, 6, 328, new THREE.Vector3(-1, 0, 0), { timed: true, period: 3.2, duty: 0.4, strength: 50 });
    this._fan(0.5, 10, 334, new THREE.Vector3(0, -1, 0), { strength: 36 });
    this._fan(0.5, 5, 340, new THREE.Vector3(0, 0, 1), { timed: true, period: 2.8, strength: 44 });
    this._fan(0.5, 5, 318, new THREE.Vector3(0, 0, -1), { timed: true, period: 3.5, duty: 0.5, strength: 40 });

    // Lava hazards before final stretch
    for (let z = 388; z <= 394; z++) {
      for (let x = -8; x <= -3; x++) {
        v.setBlock(x, 1, z, BLOCK.lava, { emissive: BLOCK.lava, emissiveIntensity: 0.8, solid: false });
      }
      for (let x = 4; x <= 9; x++) {
        v.setBlock(x, 1, z, BLOCK.lava, { emissive: BLOCK.lava, emissiveIntensity: 0.8, solid: false });
      }
    }
    v.fillBox(-2, 1, 388, 3, 1, 400, BLOCK.stone);

    // Suspended bridge to finish
    v.fillBox(-2, 2, 400, 3, 2, 408, BLOCK.plank);
    for (let z = 400; z <= 408; z++) {
      v.setBlock(-2, 3, z, BLOCK.wood);
      v.setBlock(3, 3, z, BLOCK.wood);
    }

    // FINISH platform + beacon
    v.fillBox(-4, 1, 408, 5, 1, 418, BLOCK.iron);
    v.fillBox(-2, 2, 410, 3, 2, 415, BLOCK.wool_gold);
    v.fillBox(0, 2, 412, 1, 10, 413, BLOCK.wool_green);
    v.setBlock(0, 11, 412, BLOCK.glowstone, { emissive: BLOCK.glowstone });
    v.setBlock(1, 11, 413, BLOCK.glowstone, { emissive: BLOCK.glowstone });
    v.fillBox(-3, 8, 408, 4, 9, 408, BLOCK.wool_red);
    v.fillBox(-3, 9, 408, 4, 10, 408, BLOCK.wool_gold);
  }

  resetGates() {
    for (const g of this.gates) {
      g.collected = false;
      g.object.visible = true;
    }
  }

  update(dt) {
    this._time += dt;
    for (const f of this.fans) {
      if (f.timed) {
        const phase = (this._time % f.period) / f.period;
        f.active = phase < f.duty;
      } else {
        f.active = true;
      }
      if (f.active) {
        f.blade.rotation.z += dt * 18;
        f.blade.material.emissiveIntensity = 0.7;
      } else {
        f.blade.material.emissiveIntensity = 0.1;
      }
    }
    for (const m of this.movers) {
      const t = this._time * m.speed + m.phase;
      const o = m.origin;
      if (m.axis === "x") m.mesh.position.set(o.x + Math.sin(t) * m.amp, o.y, o.z);
      else if (m.axis === "y") m.mesh.position.set(o.x, o.y + Math.sin(t) * m.amp, o.z);
      else m.mesh.position.set(o.x, o.y, o.z + Math.sin(t) * m.amp);
    }
  }

  /** Sum of fan wind at position */
  getWindAt(pos) {
    const wind = new THREE.Vector3();
    for (const f of this.fans) {
      if (!f.active) continue;
      const d = pos.distanceTo(f.origin);
      if (d > f.radius) continue;
      const falloff = 1 - d / f.radius;
      wind.addScaledVector(f.dir, f.strength * falloff * falloff);
    }
    return wind;
  }

  checkGates(pos, { collect = true } = {}) {
    let n = 0;
    for (const g of this.gates) {
      if (g.collected) continue;
      if (pos.distanceTo(g.position) < g.radius) {
        if (collect) {
          g.collected = true;
          g.object.visible = false;
        }
        n++;
      }
    }
    return n;
  }

  gatesLeft() {
    return this.gates.filter((g) => !g.collected).length;
  }

  gatesDone() {
    return this.gates.filter((g) => g.collected).length;
  }

  inFinishZone(pos) {
    const f = this.finish;
    return (
      pos.x >= f.min.x &&
      pos.x <= f.max.x &&
      pos.y >= f.min.y &&
      pos.y <= f.max.y &&
      pos.z >= f.min.z &&
      pos.z <= f.max.z
    );
  }

  landedOnPad(pos, speed) {
    return this.inFinishZone(pos) && pos.y < 4.2 && speed < 8;
  }

  /** Win only when every ring is collected and you land on the finish pad */
  canComplete(pos, speed) {
    return this.gatesLeft() === 0 && this.landedOnPad(pos, speed);
  }

  hitMover(pos, radius = 1.1) {
    for (const m of this.movers) {
      const p = m.mesh.position;
      const dx = Math.abs(pos.x - p.x);
      const dy = Math.abs(pos.y - p.y);
      const dz = Math.abs(pos.z - p.z);
      if (dx < m.half.x + radius && dy < m.half.y + radius && dz < m.half.z + radius) return true;
    }
    return false;
  }

  collide(pos, radius = 0.7) {
    return this.voxels.resolveSphere(pos, radius);
  }
}
