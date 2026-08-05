import * as THREE from "three";
import { Drone } from "./Drone.js";
import { Course } from "./Course.js";
import { AICompetitor } from "./AICompetitor.js";
import { Input } from "./Input.js";
import { ConfettiCannons } from "./ConfettiCannons.js";
import { ClaudeBrain, defaultBrain } from "./ClaudeBrain.js";

/**
 * Race states: menu | briefing | countdown | racing | finished
 */
export class Game {
  constructor(canvas, state) {
    this.canvas = canvas;
    this.state = state;
    if (!this.state.brain) this.state.brain = defaultBrain();
    this.phase = "menu";
    this.clock = new THREE.Clock();
    this._time = 0;
    this.countdown = 3;
    this.raceTime = 0;
    this.gateBonus = 0;
    this.result = null;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);
    this.scene.fog = new THREE.Fog(0xc9e7f2, 80, 260);

    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 500);
    this._setupLights();

    this.course = new Course(this.scene);
    this.confetti = new ConfettiCannons(
      this.scene,
      this.course.finish,
      this.course.bounds.maxY,
    );
    this.drone = new Drone(state.drone);
    this.scene.add(this.drone.group);
    this.drone.reset(this.course.start);

    this.alpha = new AICompetitor(this.course, "alpha", state.drone);
    this.bravo = new AICompetitor(this.course, "bravo", state.drone);
    this.scene.add(this.alpha.group);
    this.scene.add(this.bravo.group);

    this.brain = new ClaudeBrain(this.state.brain);
    this.input = new Input();
    this.input.bindCanvas(canvas);
    this.input.setEnabled(false);

    this._camPos = new THREE.Vector3(0, 10, -8);
    this._lookAt = new THREE.Vector3();

    window.addEventListener("resize", () => this.resize());
    this._raf = requestAnimationFrame(() => this._loop());
  }

  _setupLights() {
    this.scene.add(new THREE.HemisphereLight(0xfff4d6, 0x5a8f4a, 0.85));
    const sun = new THREE.DirectionalLight(0xfff1c9, 1.15);
    sun.position.set(40, 80, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -60;
    sun.shadow.camera.right = 60;
    sun.shadow.camera.top = 60;
    sun.shadow.camera.bottom = -60;
    this.scene.add(sun);
  }

  applyDroneParams(params) {
    this.state.drone = { ...this.state.drone, ...params };
    this.drone.setParams(this.state.drone);
    this.alpha.setParams(this.state.drone);
    this.bravo.setParams(this.state.drone);
  }

  applyBrainConfig(brain) {
    this.state.brain = { ...defaultBrain(), ...this.state.brain, ...brain };
    this.brain.setConfig(this.state.brain);
  }

  _brainActive() {
    return !!(this.state.brain?.enabled && this.state.brain?.apiKey?.trim());
  }

  _brainTarget() {
    return this.state.brain?.target || "you";
  }

  _controlledCraft() {
    const target = this._brainTarget();
    if (target === "alpha") return this.alpha;
    if (target === "bravo") return this.bravo;
    return this.drone;
  }

  _r1(n) {
    return Math.round(n * 10) / 10;
  }

  /** Body-relative offset: f=forward, r=right, u=up, d=distance */
  _bodyRel(from, yaw, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const f = dx * fx + dz * fz;
    const r = dx * rx + dz * rz;
    const d = Math.hypot(dx, dy, dz);
    return {
      f: this._r1(f),
      r: this._r1(r),
      u: this._r1(dy),
      d: this._r1(d),
    };
  }

  _probeClearance(pos, dir, max = 10, radius = 0.9) {
    const step = 0.8;
    let d = step;
    const tmp = new THREE.Vector3();
    while (d <= max) {
      tmp.copy(pos).addScaledVector(dir, d);
      if (this.course.collide(tmp, radius) || this.course.hitMover(tmp)) {
        return this._r1(Math.max(0, d - step));
      }
      d += step;
    }
    return max;
  }

  /**
   * Downscale the live WebGL canvas to a small JPEG for sparse vision.
   * Returns { data, mediaType } or null.
   */
  _captureVisionFrame() {
    try {
      const src = this.renderer.domElement;
      if (!src || !src.width) return null;
      if (!this._visionCanvas) {
        this._visionCanvas = document.createElement("canvas");
        this._visionCtx = this._visionCanvas.getContext("2d", { alpha: false });
      }
      // ~320×180 keeps tokens/cost low while still readable for rings/walls
      const w = 320;
      const h = Math.max(120, Math.round((src.height / src.width) * w));
      this._visionCanvas.width = w;
      this._visionCanvas.height = h;
      this._visionCtx.drawImage(src, 0, 0, w, h);
      const dataUrl = this._visionCanvas.toDataURL("image/jpeg", 0.55);
      const comma = dataUrl.indexOf(",");
      if (comma < 0) return null;
      return { data: dataUrl.slice(comma + 1), mediaType: "image/jpeg" };
    } catch {
      return null;
    }
  }

  _brainSnapshot() {
    const craft = this._controlledCraft();
    const pos = craft.group.position;
    const vel = craft.velocity;
    const yaw = craft.yaw ?? 0;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const right = left.clone().multiplyScalar(-1);
    const finish = this.course.finish.padCenter;
    const wind = this.course.getWindAt(pos);

    // All remaining rings in course order — primary navigation signal
    const rings = [];
    this.course.gates.forEach((g, i) => {
      if (g.collected) return;
      rings.push({
        i,
        x: this._r1(g.position.x),
        y: this._r1(g.position.y),
        z: this._r1(g.position.z),
        to: this._bodyRel(pos, yaw, g.position),
      });
    });

    // Look-ahead waypoints (next few on the racing line)
    const wps = this.course.waypoints || [];
    let wpStart = 0;
    while (wpStart < wps.length - 1 && pos.z > wps[wpStart].z + 2) wpStart++;
    const path = [];
    for (let k = 0; k < 4 && wpStart + k < wps.length; k++) {
      const wp = wps[wpStart + k];
      path.push({
        x: this._r1(wp.x),
        y: this._r1(wp.y),
        z: this._r1(wp.z),
        to: this._bodyRel(pos, yaw, wp),
      });
    }

    // Nearby movers / fans only — keep payload small
    const hazards = { movers: [], fans: [] };
    for (const m of this.course.movers) {
      const mp = m.mesh.position;
      const dist = pos.distanceTo(mp);
      if (dist > 22) continue;
      hazards.movers.push({
        x: this._r1(mp.x),
        y: this._r1(mp.y),
        z: this._r1(mp.z),
        axis: m.axis,
        to: this._bodyRel(pos, yaw, mp),
      });
    }
    for (const f of this.course.fans) {
      const fp = f.object.position;
      const dist = pos.distanceTo(fp);
      if (dist > 24) continue;
      hazards.fans.push({
        x: this._r1(fp.x),
        y: this._r1(fp.y),
        z: this._r1(fp.z),
        active: !!f.active,
        dir: {
          x: this._r1(f.dir.x),
          y: this._r1(f.dir.y),
          z: this._r1(f.dir.z),
        },
        str: Math.round(f.strength),
        to: this._bodyRel(pos, yaw, fp),
      });
    }

    const speed = vel.length();
    const cf = this._probeClearance(pos, fwd, 12);
    const stuck =
      speed < 2.2 && cf < 2.5
        ? "likely_stuck"
        : speed < 4 && cf < 4
          ? "slow_near_wall"
          : "ok";

    return {
      target: this._brainTarget(),
      time: this._r1(this.raceTime),
      pos: { x: this._r1(pos.x), y: this._r1(pos.y), z: this._r1(pos.z) },
      vel: { x: this._r1(vel.x), y: this._r1(vel.y), z: this._r1(vel.z) },
      speed: this._r1(speed),
      yaw: this._r1(yaw),
      energy: craft.energy != null ? Math.round(craft.energy) : null,
      integrity: craft.integrity != null ? Math.round(craft.integrity) : null,
      collisions: craft.collisions || 0,
      ringsDone: this.course.gatesDone(),
      ringsLeft: rings.length,
      rings,
      path,
      finish: {
        x: this._r1(finish.x),
        y: this._r1(finish.y),
        z: this._r1(finish.z),
        to: this._bodyRel(pos, yaw, finish),
        ready: rings.length === 0,
      },
      wind: { x: this._r1(wind.x), y: this._r1(wind.y), z: this._r1(wind.z) },
      clearance: {
        f: cf,
        l: this._probeClearance(pos, left, 8),
        r: this._probeClearance(pos, right, 8),
        u: this._probeClearance(pos, new THREE.Vector3(0, 1, 0), 6),
        d: this._probeClearance(pos, new THREE.Vector3(0, -1, 0), 6),
      },
      hazards,
      status: stuck,
      lastIntent: this.brain.intent,
    };
  }

  _syncBrainControls() {
    const active = this._brainActive() && (this.phase === "racing" || this.phase === "countdown");
    const target = this._brainTarget();

    this.alpha.setExternalSteer(null);
    this.bravo.setExternalSteer(null);

    if (!active || this.phase !== "racing") {
      this.input.clearOverride();
      return;
    }

    if (target === "you") {
      this.input.setOverride(this.brain.axis());
    } else if (target === "alpha") {
      this.input.clearOverride();
      this.alpha.setExternalSteer(this.brain.steerHint(this.alpha.yaw));
    } else if (target === "bravo") {
      this.input.clearOverride();
      this.bravo.setExternalSteer(this.brain.steerHint(this.bravo.yaw));
    }
  }

  setPhase(phase) {
    this.phase = phase;
    if (phase === "menu") {
      this.input.setEnabled(false);
      this.drone.locked = true;
    }
    if (phase === "briefing") {
      this.input.setEnabled(false);
      this._resetRace();
    }
    if (phase === "countdown") {
      this.countdown = 3.2;
      this.input.setEnabled(true);
      this.drone.locked = true;
      this._snapChaseCamera();
    }
    if (phase === "racing") {
      this.drone.locked = false;
      this.input.setEnabled(true);
      this.raceTime = 0;
      this._snapChaseCamera();
    }
    if (phase === "finished") {
      this.input.setEnabled(false);
      this.drone.locked = true;
    }
  }

  startMission() {
    this.setPhase("countdown");
  }

  _resetRace() {
    this.course.resetGates();
    this.drone.setParams(this.state.drone);
    this.drone.reset(this.course.start);
    this.alpha.setParams(this.state.drone);
    this.bravo.setParams(this.state.drone);
    this.alpha.reset();
    this.bravo.reset();
    this.brain.setConfig(this.state.brain);
    this.brain.reset();
    this.input.clearOverride();
    this.raceTime = 0;
    this.gateBonus = 0;
    this.result = null;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _score() {
    const timePenalty = this.raceTime * 4;
    const collisionPenalty = this.drone.collisions * 35;
    const energyBonus = this.drone.energy * 2.5;
    const gates = this.course.gatesDone() * 120;
    const finishBonus = 400;
    const raw = finishBonus + gates + energyBonus - timePenalty - collisionPenalty;
    return Math.max(0, Math.round(raw));
  }

  _finish() {
    const score = this._score();
    const best = this.state.bestScore || 0;
    const isBest = score > best;
    if (isBest) this.state.bestScore = score;
    this.result = {
      score,
      best: this.state.bestScore,
      isBest,
      time: this.raceTime,
      collisions: this.drone.collisions,
      energy: Math.round(this.drone.energy),
      gates: this.course.gatesDone(),
      gatesTotal: this.course.gates.length,
      alphaTime: this.alpha.finished ? this.alpha.time : null,
      bravoTime: this.bravo.finished ? this.bravo.time : null,
      alphaCrashed: this.alpha.crashed,
      place: this._place(),
    };
    this.confetti.fire();
    this.setPhase("finished");
    // Let the cannons play before covering the scene with results
    clearTimeout(this._resultTimer);
    this._resultTimer = setTimeout(() => {
      if (this.onResult) this.onResult(this.result);
    }, 2400);
  }

  _place() {
    const finished = [{ id: "you", t: this.raceTime }];
    if (this.alpha.finished) finished.push({ id: "alpha", t: this.alpha.time });
    if (this.bravo.finished) finished.push({ id: "bravo", t: this.bravo.time });
    finished.sort((a, b) => a.t - b.t);
    const idx = finished.findIndex((f) => f.id === "you");
    return idx < 0 ? finished.length + 1 : idx + 1;
  }

  _chaseCameraPose() {
    const pos = this.drone.group.position;
    // Sit behind the drone facing its yaw; keep a high enough eye height
    const back = new THREE.Vector3(Math.sin(this.drone.yaw), 0, Math.cos(this.drone.yaw));
    const desired = pos.clone().addScaledVector(back, 11).add(new THREE.Vector3(0, 5.5, 0));
    const b = this.course.bounds;
    desired.x = THREE.MathUtils.clamp(desired.x, b.minX - 2, b.maxX + 2);
    desired.y = THREE.MathUtils.clamp(desired.y, 5, b.maxY + 2);
    desired.z = THREE.MathUtils.clamp(desired.z, b.minZ - 4, b.maxZ + 4);

    // Look ahead along facing — same altitude band so we never stare at the dirt
    const forward = new THREE.Vector3(-Math.sin(this.drone.yaw), 0, -Math.cos(this.drone.yaw));
    const look = pos
      .clone()
      .addScaledVector(forward, 18)
      .add(new THREE.Vector3(0, 2.2, 0));
    return { desired, look };
  }

  _snapChaseCamera() {
    const { desired, look } = this._chaseCameraPose();
    this._camPos.copy(desired);
    this._lookAt.copy(look);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._lookAt);
  }

  _updateCamera(dt) {
    if (this.phase === "menu" || this.phase === "briefing") {
      const t = this._time * 0.15;
      this.camera.position.set(Math.sin(t) * 18, 12, -6 + Math.cos(t) * 10);
      this.camera.lookAt(0.5, 4, 8);
      return;
    }

    const { desired, look } = this._chaseCameraPose();
    if (this._camPos.distanceTo(desired) > 24) {
      this._camPos.copy(desired);
      this._lookAt.copy(look);
    } else {
      this._camPos.lerp(desired, 1 - Math.exp(-dt * 9));
      this._lookAt.lerp(look, 1 - Math.exp(-dt * 9));
    }
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._lookAt);
  }

  _loop() {
    this._raf = requestAnimationFrame(() => this._loop());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this._time += dt;

    this.course.update(dt);
    this.confetti.update(dt);
    const racing = this.phase === "racing";
    const wind = racing ? this.course.getWindAt(this.drone.group.position) : new THREE.Vector3();

    if (this.phase === "countdown") {
      this.countdown -= dt;
      this.drone.update(dt, this.input, new THREE.Vector3(), { canFly: false });
      this.alpha.update(dt, false);
      this.bravo.update(dt, false);
      if (this.countdown <= 0) this.setPhase("racing");
    } else if (this.phase === "racing") {
      this.raceTime += dt;
      if (this._brainActive()) {
        this.brain.update(
          dt,
          () => this._brainSnapshot(),
          () => this._captureVisionFrame(),
        );
      }
      this._syncBrainControls();

      const speed = this.drone.update(dt, this.input, wind, { canFly: true });

      // Keep player inside the voxel course corridor
      const lanePush = this.course.contain(this.drone.group.position, this.drone.velocity);
      this.drone.velocity.addScaledVector(lanePush, dt);

      if (this.course.collide(this.drone.group.position, 0.7)) {
        this.drone.takeHit(12);
      }
      if (this.course.hitMover(this.drone.group.position)) {
        this.drone.takeHit(18);
      }

      const g = this.course.checkGates(this.drone.group.position);
      if (g) this.gateBonus += g * 120;

      this.alpha.update(dt, true);
      this.course.contain(this.alpha.group.position, this.alpha.velocity, 14);
      this.bravo.update(dt, true);
      this.course.contain(this.bravo.group.position, this.bravo.velocity, 14);

      this.drone.integrity = Math.max(this.drone.integrity, 0);

      if (this.course.canComplete(this.drone.group.position, speed)) {
        this._finish();
      }
    } else if (this.phase === "menu" || this.phase === "briefing" || this.phase === "finished") {
      this.input.clearOverride();
      this.drone.update(dt, this.input, new THREE.Vector3(), { canFly: false });
      for (const r of this.drone.rotors) r.rotation.y += dt * 12;
      this.alpha.update(dt, false);
      this.bravo.update(dt, false);
    }

    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);

    if (this.onHud) {
      this.onHud({
        phase: this.phase,
        countdown: Math.ceil(Math.max(0, this.countdown)),
        time: this.raceTime,
        speed: this.drone.velocity.length(),
        alt: this.drone.group.position.y,
        energy: this.drone.energy,
        integrity: this.drone.integrity,
        collisions: this.drone.collisions,
        gates: this.course.gatesDone(),
        gatesTotal: this.course.gates.length,
        gatesLeft: this.course.gatesLeft(),
        onPadBlocked: this.course.landedOnPad(this.drone.group.position, this.drone.velocity.length())
          && this.course.gatesLeft() > 0,
        best: this.state.bestScore || 0,
        wind: wind.length(),
        brain: {
          enabled: !!this.state.brain?.enabled,
          target: this._brainTarget(),
          status: this.brain.status,
          vision: this.brain.visionStatus,
          reason: this.brain.lastReason || this.brain.intent?.reason || "",
          error: this.brain.lastError || "",
        },
        alpha: {
          finished: this.alpha.finished,
          crashed: this.alpha.crashed,
          time: this.alpha.time,
        },
        bravo: {
          finished: this.bravo.finished,
          crashed: this.bravo.crashed,
          time: this.bravo.time,
        },
        result: this.result,
      });
    }
  }
}
