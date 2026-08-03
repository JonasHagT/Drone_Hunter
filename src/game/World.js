import * as THREE from "three";
import { createCarbonFiberMaterial } from "./carbonFiber.js";

const RING_MAT = () =>
  new THREE.MeshStandardMaterial({
    color: 0xff6b2c,
    emissive: 0xff6b2c,
    emissiveIntensity: 0.55,
    metalness: 0.3,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });

const TOWER_MAT = new THREE.MeshStandardMaterial({
  color: 0x243840,
  metalness: 0.4,
  roughness: 0.55,
});

const CRATE_MAT = new THREE.MeshStandardMaterial({
  color: 0x3a4f3f,
  metalness: 0.15,
  roughness: 0.7,
});

const BEACON_MAT = new THREE.MeshStandardMaterial({
  color: 0x2ee6a6,
  emissive: 0x2ee6a6,
  emissiveIntensity: 0.8,
  metalness: 0.2,
  roughness: 0.3,
});

export class World {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.propsRoot = new THREE.Group();
    this.fxRoot = new THREE.Group();
    this.root.add(this.propsRoot);
    this.root.add(this.fxRoot);
    scene.add(this.root);

    this.props = [];
    this.ringsLeft = 0;
    this.ground = null;
    this._time = 0;
    this._buildEnvironment();
  }

  _buildEnvironment() {
    const groundGeo = new THREE.PlaneGeometry(700, 700, 100, 100);
    const pos = groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const dunes =
        Math.sin(x * 0.028) * Math.cos(y * 0.022) * 2.8 +
        Math.sin(x * 0.008 + y * 0.01) * 5.5;
      const path = Math.exp(-((x * x) / 900) - Math.pow((y + 120) / 220, 2)) * -3.5;
      pos.setZ(i, dunes + path);
    }
    groundGeo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x152822,
      metalness: 0.08,
      roughness: 0.94,
      flatShading: true,
    });
    this.ground = new THREE.Mesh(groundGeo, groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.ground.name = "terrain";
    this.root.add(this.ground);

    // Dirt runway strip toward the course
    const runway = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 220),
      new THREE.MeshStandardMaterial({ color: 0x2a3330, roughness: 0.95, metalness: 0.05 }),
    );
    runway.rotation.x = -Math.PI / 2;
    runway.position.set(0, 0.35, -40);
    runway.receiveShadow = true;
    this.root.add(runway);

    const markings = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 200),
      new THREE.MeshBasicMaterial({ color: 0xc9a66b }),
    );
    markings.rotation.x = -Math.PI / 2;
    markings.position.set(0, 0.4, -40);
    this.root.add(markings);

    // Ruined hangars / industrial scraps for realism
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const hangar = new THREE.Group();
      const shell = new THREE.Mesh(
        new THREE.BoxGeometry(14, 7, 18),
        new THREE.MeshStandardMaterial({ color: 0x1c2a30, metalness: 0.35, roughness: 0.7 }),
      );
      shell.position.y = 3.5;
      shell.castShadow = true;
      hangar.add(shell);
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(16, 0.6, 20),
        new THREE.MeshStandardMaterial({ color: 0x31464c, metalness: 0.5, roughness: 0.45 }),
      );
      roof.position.y = 7.2;
      hangar.add(roof);
      hangar.position.set(side * (38 + (i % 4) * 8), 0, -30 - i * 28);
      hangar.rotation.y = side * 0.08;
      this.root.add(hangar);
    }

    // Atmospheric dust
    const dustGeo = new THREE.BufferGeometry();
    const dustCount = 900;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 280;
      dustPos[i * 3 + 1] = 2 + Math.random() * 55;
      dustPos[i * 3 + 2] = -Math.random() * 380;
    }
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    this.dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0x8eb8c4,
        size: 0.35,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.fxRoot.add(this.dust);

    for (let i = 0; i < 14; i++) {
      const ridge = new THREE.Mesh(
        new THREE.ConeGeometry(18 + Math.random() * 22, 22 + Math.random() * 40, 5),
        new THREE.MeshStandardMaterial({ color: 0x0b171c, roughness: 1 }),
      );
      const a = (i / 14) * Math.PI * 2;
      ridge.position.set(Math.cos(a) * 200, 0, Math.sin(a) * 200 - 80);
      ridge.position.y = ridge.geometry.parameters.height * 0.35;
      this.root.add(ridge);
    }
  }

  clearProps() {
    while (this.propsRoot.children.length) {
      const child = this.propsRoot.children[0];
      this.propsRoot.remove(child);
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }
    this.props = [];
    this.ringsLeft = 0;
  }

  loadProps(list) {
    this.clearProps();
    for (const p of list) this.addProp(p, false);
    this._recountRings();
  }

  serialize() {
    return this.props.map(({ type, x, y, z, scale, collected }) => ({
      type,
      x,
      y,
      z,
      scale,
      collected: !!collected,
    }));
  }

  addProp(data, recount = true) {
    const { type, x, y, z, scale = 1 } = data;
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.scale.setScalar(scale);
    group.userData = { type, x, y, z, scale, heatMats: [] };

    if (type === "ring") {
      const tor = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.22, 12, 36), RING_MAT());
      tor.rotation.y = Math.PI / 2;
      group.add(tor);
      const glow = new THREE.PointLight(0xff6b2c, 1.2, 20);
      group.add(glow);
      if (data.collected) group.visible = false;
    } else if (type === "tower") {
      const h = 18;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, h, 3.2), TOWER_MAT);
      mesh.position.y = h / 2;
      mesh.castShadow = true;
      group.add(mesh);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1, 4.2), BEACON_MAT);
      cap.position.y = h + 0.4;
      group.add(cap);
    } else if (type === "crate") {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4), CRATE_MAT);
      mesh.position.y = 1.2;
      mesh.castShadow = true;
      group.add(mesh);
    } else if (type === "beacon") {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 10, 10), TOWER_MAT);
      pole.position.y = 5;
      group.add(pole);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 16), BEACON_MAT);
      orb.position.y = 11;
      group.add(orb);
      const light = new THREE.PointLight(0x2ee6a6, 2.5, 40);
      light.position.y = 11;
      group.add(light);
    } else if (type === "mover") {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x5a2a20,
        emissive: 0xff6b2c,
        emissiveIntensity: 0.25,
        metalness: 0.45,
        roughness: 0.4,
      });
      group.userData.heatMats.push(mat);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(14, 2.2, 1.4), mat);
      bar.castShadow = true;
      group.add(bar);
      const tipMat = new THREE.MeshStandardMaterial({
        color: 0xff4d6d,
        emissive: 0xff4d6d,
        emissiveIntensity: 0.6,
      });
      const tipL = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.6, 1.8), tipMat);
      tipL.position.x = -7;
      const tipR = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.6, 1.8), tipMat);
      tipR.position.x = 7;
      group.add(tipL, tipR);
      group.userData.axis = Math.abs(x) > Math.abs(z + 100) ? "z" : "x";
      group.userData.amp = 16 + scale * 6;
      group.userData.speed = 1.4 + scale * 0.8;
      group.userData.phase = Math.random() * Math.PI * 2;
      group.userData.origin = new THREE.Vector3(x, y, z);
    } else if (type === "ghost") {
      const bodyMat = createCarbonFiberMaterial();
      const trimMat = new THREE.MeshStandardMaterial({
        color: 0x0c0c0e,
        metalness: 0.9,
        roughness: 0.22,
        emissive: 0xff2a20,
        emissiveIntensity: 0,
      });
      group.userData.heatMats.push(bodyMat, trimMat);
      group.userData.irTrim = trimMat;

      const body = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.38, 1.55), bodyMat);
      body.castShadow = true;
      group.add(body);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), trimMat);
      dome.scale.set(1.15, 0.6, 1);
      dome.position.y = 0.28;
      group.add(dome);

      // carbon plates for a more angular hunter silhouette
      const plate = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.55), bodyMat);
      plate.position.set(0, 0.02, -0.55);
      group.add(plate);

      for (const [ax, az] of [
        [0.92, 0.92],
        [0.92, -0.92],
        [-0.92, 0.92],
        [-0.92, -0.92],
      ]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 1.05), bodyMat);
        arm.position.set(ax * 0.32, 0.04, az * 0.32);
        arm.lookAt(ax, 0.04, az);
        group.add(arm);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), trimMat);
        hub.position.set(ax, 0.12, az);
        group.add(hub);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.1), trimMat);
        blade.position.set(ax, 0.18, az);
        group.add(blade);
        group.userData.rotors = group.userData.rotors || [];
        group.userData.rotors.push(blade);
      }
      group.userData.vel = new THREE.Vector3();
      group.userData.home = new THREE.Vector3(x, y, z);
      group.userData.aggro = 85;
      group.userData.lock = null;
    }

    this.propsRoot.add(group);
    const entry = {
      type,
      x,
      y,
      z,
      scale,
      collected: !!data.collected,
      object: group,
      hitRadius:
        type === "ring"
          ? 2.8 * scale
          : type === "ghost"
            ? 2.2 * scale
            : type === "mover"
              ? 7 * scale
              : type === "tower"
                ? 3.2 * scale
                : type === "crate"
                  ? 2 * scale
                  : 2.5 * scale,
    };
    this.props.push(entry);
    if (recount) this._recountRings();
    return entry;
  }

  removeNearest(point, maxDist = 8) {
    let best = null;
    let bestDist = maxDist;
    for (const p of this.props) {
      const d = point.distanceTo(p.object.position);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    if (!best) return false;
    this.propsRoot.remove(best.object);
    this.props = this.props.filter((p) => p !== best);
    this._recountRings();
    return true;
  }

  _recountRings() {
    this.ringsLeft = this.props.filter((p) => p.type === "ring" && !p.collected).length;
  }

  /**
   * Heat-seeking: ghosts chase the hottest signature (player engines or flares).
   * @returns {{ scored: number, hits: Array<{type:string, damage:number}> }}
   */
  update(dt, drone, flying, heatSources = []) {
    this._time += dt;
    let scored = 0;
    const hits = [];
    const dronePos = drone.group.position;
    const playerCap = (drone.params?.maxSpeed || 72) * 1.15;

    if (this.dust) {
      this.dust.rotation.y += dt * 0.02;
      const arr = this.dust.geometry.attributes.position.array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] += Math.sin(this._time + i) * dt * 0.4;
        if (arr[i + 1] > 60) arr[i + 1] = 2;
      }
      this.dust.geometry.attributes.position.needsUpdate = true;
    }

    for (const p of this.props) {
      if (p.type === "ring" && !p.collected) {
        p.object.rotation.y += dt * 1.6;
        const dist = dronePos.distanceTo(p.object.position);
        if (flying && dist < p.hitRadius) {
          p.collected = true;
          p.object.visible = false;
          scored += 150;
        }
      }

      if (p.type === "beacon") {
        p.object.children.forEach((c) => {
          if (c.isMesh && c.geometry?.type === "SphereGeometry") {
            c.position.y = 11 + Math.sin(this._time * 3) * 0.35;
          }
        });
      }

      if (p.type === "mover") {
        const ud = p.object.userData;
        const t = this._time * ud.speed + ud.phase;
        const o = ud.origin;
        if (ud.axis === "x") {
          p.object.position.set(o.x + Math.sin(t) * ud.amp, o.y, o.z);
        } else {
          p.object.position.set(o.x, o.y, o.z + Math.sin(t) * ud.amp);
        }
        p.object.rotation.y = Math.sin(t) * 0.15;

        if (flying) {
          // Oriented bounding approx — treat as wide slab
          const local = dronePos.clone().sub(p.object.position);
          const halfW = 7 * p.scale;
          const halfH = 1.4 * p.scale;
          const halfD = 1.1 * p.scale;
          if (Math.abs(local.x) < halfW && Math.abs(local.y) < halfH + 0.8 && Math.abs(local.z) < halfD + 0.8) {
            hits.push({ type: "mover", damage: 28 });
          }
        }
      }

      if (p.type === "ghost") {
        const ud = p.object.userData;
        for (const r of ud.rotors || []) r.rotation.y += dt * 36;

        if (flying) {
          const target = this._bestHeatTarget(p.object.position, heatSources, ud.aggro);
          if (target) {
            ud.lock = target;
            const to = target.position.clone().sub(p.object.position);
            const dist = to.length();
            if (dist > 0.05) {
              to.normalize();
              // Match user drone top speed — heat seekers close the gap hard
              const chaseSpeed = playerCap * (target.type === "flare" ? 1.05 : 1);
              ud.vel.lerp(to.multiplyScalar(chaseSpeed), 1 - Math.exp(-dt * 4.5));
            }
          } else {
            ud.lock = null;
            const home = ud.home.clone().sub(p.object.position);
            ud.vel.lerp(home.multiplyScalar(0.4), 1 - Math.exp(-dt * 1.1));
          }

          // slight weave so they don't look robotic
          ud.vel.x += Math.sin(this._time * 4 + p.x) * dt * 6;
          ud.vel.y += Math.cos(this._time * 3 + p.z) * dt * 4;

          const spd = ud.vel.length();
          if (spd > playerCap) ud.vel.multiplyScalar(playerCap / spd);

          p.object.position.addScaledVector(ud.vel, dt);
          p.object.position.y = THREE.MathUtils.clamp(p.object.position.y, 3, 48);
          const look = ud.lock?.position || dronePos;
          p.object.lookAt(look);

          if (dronePos.distanceTo(p.object.position) < p.hitRadius) {
            hits.push({ type: "ghost", damage: 18 });
          }
        } else {
          p.object.position.y = p.y + Math.sin(this._time * 2 + p.x) * 0.6;
          p.object.rotation.y += dt * 0.6;
        }
      }

      if (flying && (p.type === "tower" || p.type === "crate")) {
        const dist = dronePos.distanceTo(
          new THREE.Vector3(p.object.position.x, dronePos.y, p.object.position.z),
        );
        const height =
          p.type === "tower" ? 18 * p.scale : 2.4 * p.scale;
        if (dist < p.hitRadius && dronePos.y < height + 1.5 && dronePos.y > 0) {
          hits.push({ type: p.type, damage: p.type === "tower" ? 20 : 12 });
        }
      }
    }

    if (scored) this._recountRings();
    return { scored, hits };
  }

  getTerrainIntersection(raycaster) {
    const hits = raycaster.intersectObject(this.ground, false);
    return hits[0] || null;
  }

  /** Pick hottest signature by heat / distance² within aggro. */
  _bestHeatTarget(from, sources, aggro) {
    let best = null;
    let bestScore = 0;
    for (const s of sources) {
      if (!s?.position || s.heat <= 0) continue;
      const dist = from.distanceTo(s.position);
      if (dist > aggro) continue;
      const score = s.heat / (dist * dist + 4);
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  /** Gusty wind vector for harder flight */
  getWind(time, pos) {
    return new THREE.Vector3(
      Math.sin(time * 0.7 + pos.z * 0.02) * 10,
      Math.sin(time * 1.3) * 3.5,
      Math.cos(time * 0.55 + pos.x * 0.015) * 8,
    );
  }
}
