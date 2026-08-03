import * as THREE from "three";

/** Player race drone — energy, wind response, workshop stats */
export class Drone {
  constructor(params = {}) {
    this.params = {
      maxSpeed: 55,
      thrust: 42,
      agility: 1.6,
      drag: 0.93,
      lift: 1.1,
      ...params,
    };
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0.1;
    this.roll = 0;
    this.energy = 100;
    this.integrity = 100;
    this.invuln = 0;
    this.hitFlash = 0;
    this.collisions = 0;
    this.locked = true; // start zone lock

    this.group = new THREE.Group();
    this.mesh = this._buildMesh();
    this.group.add(this.mesh);
    this.rotors = this.mesh.userData.rotors;
    this.bodyMat = this.mesh.userData.bodyMat;
  }

  _buildMesh() {
    const root = new THREE.Group();
    const bodyMat = new THREE.MeshLambertMaterial({
      color: 0x2ecc71,
      flatShading: true,
    });
    const dark = new THREE.MeshLambertMaterial({ color: 0x1a1a1a, flatShading: true });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.35, 1.35), bodyMat);
    body.castShadow = true;
    root.add(body);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.7), dark);
    canopy.position.set(0, 0.28, 0.1);
    root.add(canopy);
    const rotors = [];
    for (const [ax, az] of [
      [0.8, 0.8],
      [0.8, -0.8],
      [-0.8, 0.8],
      [-0.8, -0.8],
    ]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.9), dark);
      arm.position.set(ax * 0.35, 0.05, az * 0.35);
      arm.lookAt(ax, 0.05, az);
      root.add(arm);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.04, 0.12),
        new THREE.MeshLambertMaterial({ color: 0xf1c40f, flatShading: true }),
      );
      blade.position.set(ax, 0.18, az);
      root.add(blade);
      rotors.push(blade);
    }
    root.userData = { rotors, bodyMat };
    return root;
  }

  setParams(params) {
    this.params = { ...this.params, ...params };
  }

  reset(start) {
    this.velocity.set(0, 0, 0);
    this.yaw = start.yaw ?? Math.PI;
    this.pitch = 0.1;
    this.roll = 0;
    this.energy = 100;
    this.integrity = 100;
    this.invuln = 0;
    this.hitFlash = 0;
    this.collisions = 0;
    this.locked = true;
    this.group.position.copy(start.position);
    this.group.rotation.set(0, this.yaw, 0);
  }

  takeHit(amount = 14) {
    if (this.invuln > 0) return false;
    this.integrity = Math.max(0, this.integrity - amount);
    this.energy = Math.max(0, this.energy - amount * 0.12);
    this.collisions++;
    this.invuln = 0.7;
    this.hitFlash = 0.3;
    this.velocity.multiplyScalar(0.4);
    return true;
  }

  update(dt, input, wind, { canFly = true } = {}) {
    if (this.invuln > 0) this.invuln -= dt;
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      this.bodyMat.emissive = new THREE.Color(0xff3333);
      this.bodyMat.emissiveIntensity = this.hitFlash * 1.5;
    } else {
      this.bodyMat.emissive = new THREE.Color(0x000000);
      this.bodyMat.emissiveIntensity = 0;
    }

    const axis = canFly && !this.locked ? input.axis() : { x: 0, y: 0, z: 0 };

    // A/D turns the drone (no mouse look)
    if (!this.locked && canFly) {
      const turnSpeed = 2.1 * this.params.agility;
      this.yaw -= axis.x * turnSpeed * dt;
      this.pitch = THREE.MathUtils.damp(this.pitch, 0, 8, dt);
    }

    const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const up = new THREE.Vector3(0, 1, 0);

    const thrust = this.params.thrust * (0.55 + this.energy / 200);
    const accel = new THREE.Vector3();
    if (!this.locked) {
      accel.addScaledVector(forward, -axis.z * thrust);
      accel.addScaledVector(up, axis.y * thrust * this.params.lift);
      if (axis.y === 0) {
        accel.y += (5 - this.group.position.y) * 0.05;
        accel.y -= this.velocity.y * 0.2;
      }
      accel.add(wind);
      // Gentle energy use — full race should last ~2–3 minutes of flying
      const effort = Math.abs(axis.x) + Math.abs(axis.y) + Math.abs(axis.z);
      if (effort > 0.05) {
        this.energy = Math.max(0, this.energy - dt * (0.35 + effort * 0.55 + this.velocity.length() * 0.012));
      } else {
        // slow regen while gliding / hovering
        this.energy = Math.min(100, this.energy + dt * 2.2);
      }
    } else {
      // gentle hover on pad
      this.group.position.y += Math.sin(performance.now() * 0.003) * 0.002;
    }

    this.velocity.addScaledVector(accel, dt);
    this.velocity.multiplyScalar(Math.pow(this.params.drag, dt * 60));
    const speed = this.velocity.length();
    // Keep a usable cruise speed even at low energy (don't strand in the sky)
    const energyFactor = 0.72 + (this.energy / 100) * 0.28;
    const cap = this.params.maxSpeed * energyFactor;
    if (speed > cap && cap > 0) this.velocity.multiplyScalar(cap / speed);

    if (!this.locked) {
      this.group.position.addScaledVector(this.velocity, dt);
    }

    if (this.group.position.y < 1.8) {
      this.group.position.y = 1.8;
      if (this.velocity.y < 0) {
        this.velocity.y *= -0.15;
        if (!this.locked) this.takeHit(6);
      }
    }

    const targetRoll = axis.x * 0.4;
    this.roll = THREE.MathUtils.damp(this.roll, targetRoll, 10, dt);
    this.group.rotation.order = "YXZ";
    this.group.rotation.y = this.yaw;
    this.group.rotation.x = 0;
    this.group.rotation.z = this.roll;

    const spin = 20 + speed * 0.9;
    for (const rotor of this.rotors) rotor.rotation.y += spin * dt;

    return speed;
  }
}
