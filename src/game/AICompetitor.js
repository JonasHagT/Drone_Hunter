import * as THREE from "three";

/**
 * Autonomous race drones with distinct strategies.
 * Alpha — fast, aggressive, cuts corners, crash-prone
 * Bravo — slower, accurate, avoids collisions, smoother turns
 */
export class AICompetitor {
  constructor(course, profile, params = {}) {
    this.course = course;
    this.profile = profile; // 'alpha' | 'bravo'
    this.params = {
      maxSpeed: 55,
      thrust: 42,
      agility: 1.6,
      drag: 0.93,
      lift: 1.1,
      ...params,
    };
    this.waypoints =
      profile === "alpha" ? course.waypointsAlpha : course.waypoints;
    this.wpIndex = 0;
    this.velocity = new THREE.Vector3();
    this.yaw = Math.PI; // face +Z down the course
    this.finished = false;
    this.crashed = false;
    this.collisions = 0;
    this.time = 0;
    this.invuln = 0;
    this.stuckTimer = 0;
    this.avoidSide = profile === "alpha" ? 1 : -1;
    /** Optional external steer from ClaudeBrain (normalized world dir). */
    this.externalSteer = null;
    this._steer = new THREE.Vector3();
    this._tmp = new THREE.Vector3();

    const color = profile === "alpha" ? 0xe74c3c : 0x3498db;
    this.group = new THREE.Group();
    this.mesh = this._build(color);
    this.group.add(this.mesh);
    const start = course.start.position;
    this.group.position.copy(start);
    this.group.position.x += profile === "alpha" ? -2.2 : 2.2;
    this.group.rotation.y = this.yaw;
  }

  _build(color) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.32, 1.2),
      new THREE.MeshLambertMaterial({ color, flatShading: true }),
    );
    root.add(body);
    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.2, 0.5),
      new THREE.MeshLambertMaterial({
        color: 0xffffff,
        emissive: color,
        emissiveIntensity: 0.4,
        flatShading: true,
      }),
    );
    accent.position.y = 0.2;
    root.add(accent);
    this.rotors = [];
    for (const [ax, az] of [
      [0.7, 0.7],
      [0.7, -0.7],
      [-0.7, 0.7],
      [-0.7, -0.7],
    ]) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.04, 0.1),
        new THREE.MeshLambertMaterial({ color: 0x222222, flatShading: true }),
      );
      blade.position.set(ax, 0.15, az);
      root.add(blade);
      this.rotors.push(blade);
    }
    const tag = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.35, 0.08),
      new THREE.MeshLambertMaterial({ color, flatShading: true }),
    );
    tag.position.set(0, 0.45, 0);
    root.add(tag);
    return root;
  }

  setParams(params = {}) {
    this.params = { ...this.params, ...params };
  }

  reset() {
    const start = this.course.start.position;
    this.group.position.set(
      start.x + (this.profile === "alpha" ? -2.2 : 2.2),
      start.y,
      start.z,
    );
    this.velocity.set(0, 0, 0);
    this.yaw = Math.PI;
    this.group.rotation.y = this.yaw;
    this.wpIndex = 0;
    this.finished = false;
    this.crashed = false;
    this.collisions = 0;
    this.time = 0;
    this.invuln = 0;
    this.stuckTimer = 0;
    this.avoidSide = this.profile === "alpha" ? 1 : -1;
    this.externalSteer = null;
    this.group.visible = true;
  }

  setExternalSteer(dir) {
    if (!dir) {
      this.externalSteer = null;
      return;
    }
    this.externalSteer = new THREE.Vector3(dir.x, dir.y, dir.z);
    if (this.externalSteer.lengthSq() > 0.0001) this.externalSteer.normalize();
    else this.externalSteer = null;
  }

  /** True if a sphere at pos would hit voxels or movers */
  _blocked(pos, radius = 1.05) {
    if (this.course.voxels.collideSphere(pos, radius).length) return true;
    if (this.course.hitMover(pos, radius)) return true;
    return false;
  }

  /** How far we can travel in `dir` before hitting something (0..maxDist) */
  _clearance(dir, maxDist = 10, radius = 1.0) {
    const step = 0.7;
    let d = step;
    while (d <= maxDist) {
      this._tmp.copy(this.group.position).addScaledVector(dir, d);
      if (this._tmp.y < 2.2) this._tmp.y = 2.2;
      if (this._blocked(this._tmp, radius)) return d - step;
      d += step;
    }
    return maxDist;
  }

  /**
   * Pick a steering direction: toward waypoint, but bend around barriers.
   * Probes forward / turn-left / turn-right / climb variants.
   */
  _chooseSteer(goalDir) {
    const bravo = this.profile === "bravo";
    const turn = bravo ? 0.7 : 0.55;
    const probes = [
      { dir: goalDir.clone().normalize(), weight: 1.35 },
      {
        dir: new THREE.Vector3(goalDir.x, goalDir.y + 0.55, goalDir.z).normalize(),
        weight: bravo ? 1.1 : 0.85,
      },
      {
        dir: new THREE.Vector3(goalDir.x + turn, goalDir.y, goalDir.z).normalize(),
        weight: 1,
      },
      {
        dir: new THREE.Vector3(goalDir.x - turn, goalDir.y, goalDir.z).normalize(),
        weight: 1,
      },
      {
        dir: new THREE.Vector3(goalDir.x + turn * 1.4, goalDir.y + 0.35, goalDir.z).normalize(),
        weight: 0.95,
      },
      {
        dir: new THREE.Vector3(goalDir.x - turn * 1.4, goalDir.y + 0.35, goalDir.z).normalize(),
        weight: 0.95,
      },
      // harder turns when boxed in
      {
        dir: new THREE.Vector3(this.avoidSide, 0.2, goalDir.z * 0.3).normalize(),
        weight: 0.75,
      },
      {
        dir: new THREE.Vector3(-this.avoidSide, 0.2, goalDir.z * 0.3).normalize(),
        weight: 0.75,
      },
      { dir: new THREE.Vector3(0, 1, 0.15).normalize(), weight: bravo ? 0.9 : 0.55 },
    ];

    let best = probes[0].dir;
    let bestScore = -Infinity;

    for (const p of probes) {
      if (p.dir.lengthSq() < 0.01) continue;
      p.dir.normalize();
      const clear = this._clearance(p.dir, bravo ? 12 : 8, bravo ? 1.15 : 0.95);
      const align = p.dir.dot(goalDir);
      // prefer open space + still heading toward goal
      const score = clear * 1.6 + align * 4.5 * p.weight + (clear > 3 ? 2 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = p.dir.clone();
      }
    }

    // If almost everything is blocked, force a climb + side dodge
    if (bestScore < 4) {
      this.avoidSide *= -1;
      best.set(this.avoidSide * 0.85, 0.9, 0.35).normalize();
    }
    return best;
  }

  update(dt, racing) {
    for (const r of this.rotors) r.rotation.y += dt * 24;
    if (!racing || this.finished || this.crashed) return;

    this.time += dt;
    if (this.invuln > 0) this.invuln -= dt;

    const bravo = this.profile === "bravo";
    // Same airframe as the player — only path style differs (Alpha risky / Bravo careful)
    const maxSpeed = this.params.maxSpeed;
    const accel = this.params.thrust;
    const turnRate = 1.8 * this.params.agility;
    const drag = this.params.drag;

    // Advance waypoint — also skip if we're past it on Z
    const reach = bravo ? 3.8 : 4.8;
    while (this.wpIndex < this.waypoints.length - 1) {
      const wp = this.waypoints[this.wpIndex];
      const pos = this.group.position;
      if (pos.distanceTo(wp) < reach || pos.z > wp.z + 2.5) {
        this.wpIndex++;
      } else break;
    }

    // Look ahead 1–2 waypoints so they start turning early
    const i0 = Math.min(this.wpIndex, this.waypoints.length - 1);
    const i1 = Math.min(this.wpIndex + 1, this.waypoints.length - 1);
    const wp0 = this.waypoints[i0];
    const wp1 = this.waypoints[i1];
    const blend = bravo ? 0.45 : 0.25;
    const target = wp0.clone().lerp(wp1, blend);
    if (bravo) target.y += 0.5;
    else target.y = Math.max(3.2, target.y - 0.3);

    const goalDir = target.clone().sub(this.group.position);
    if (goalDir.lengthSq() < 0.01) goalDir.set(0, 0, 1);
    else goalDir.normalize();

    // Claude (or other) brain can override local probe steering
    let steer;
    if (this.externalSteer && this.externalSteer.lengthSq() > 0.01) {
      steer = this.externalSteer.clone();
      // Blend a little toward the waypoint so we don't drift forever
      steer.lerp(goalDir, 0.22).normalize();
    } else {
      steer = this._chooseSteer(goalDir);
    }

    // Smooth yaw toward steer heading (visual + helps read turns)
    const desiredYaw = Math.atan2(steer.x, steer.z);
    let dyaw = desiredYaw - this.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.yaw += dyaw * Math.min(1, turnRate * dt);
    this.group.rotation.y = this.yaw;
    this.group.rotation.x = THREE.MathUtils.clamp(-steer.y * 0.35, -0.45, 0.45);
    this.group.rotation.z = THREE.MathUtils.clamp(-steer.x * 0.25, -0.4, 0.4);

    // Stuck detection — if barely moving while not finished, bail out hard
    const spd = this.velocity.length();
    if (spd < 2.5 && this._blocked(this.group.position.clone().addScaledVector(steer, 1.4), 1.1)) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 0.5);
    }

    if (this.stuckTimer > 0.55) {
      this.avoidSide *= -1;
      steer.set(this.avoidSide, 1.1, 0.2).normalize();
      this.velocity.set(this.avoidSide * 8, 14, 6);
      this.stuckTimer = 0;
      // skip waypoint if wedged
      if (this.wpIndex < this.waypoints.length - 1) this.wpIndex++;
    }

    const wind = this.course.getWindAt(this.group.position);
    // Same wind response baseline; Bravo still resists a bit more via steering choice
    const windScale = bravo ? 0.7 : 1.0;

    // Match player-like acceleration toward steer heading
    this.velocity.addScaledVector(steer, accel * dt);
    this.velocity.addScaledVector(wind, windScale * dt);
    this.velocity.multiplyScalar(Math.pow(drag, dt * 60));

    let speed = this.velocity.length();
    let cap = maxSpeed;
    // Bravo brakes earlier near obstacles; Alpha keeps full user top speed
    if (bravo) {
      const fwdClear = this._clearance(steer, 8, 1.15);
      cap = Math.min(maxSpeed, Math.max(maxSpeed * 0.45, 10 + fwdClear * 2.8));
    }
    if (speed > cap) this.velocity.multiplyScalar(cap / speed);

    this.group.position.addScaledVector(this.velocity, dt);
    if (this.group.position.y < 2.4) {
      this.group.position.y = 2.4;
      if (this.velocity.y < 0) this.velocity.y *= -0.4;
    }

    // Soft slide off walls instead of freezing
    if (this.course.collide(this.group.position, 0.7) || this.course.hitMover(this.group.position)) {
      if (this.invuln <= 0) {
        this.collisions++;
        this.invuln = 0.45;
        this.avoidSide *= -1;
        this.velocity.x += this.avoidSide * 12;
        this.velocity.y += bravo ? 10 : 7;
        this.velocity.z *= 0.4;
        if (this.profile === "alpha" && this.collisions > 8) {
          this.crashed = true;
          this.velocity.set(0, 0, 0);
        }
      }
    }

    if (this.course.landedOnPad(this.group.position, this.velocity.length())) {
      this.finished = true;
      this.velocity.set(0, 0, 0);
    }
  }
}
