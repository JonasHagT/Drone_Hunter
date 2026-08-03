import * as THREE from "three";

const COLORS = [0xf1c40f, 0xe74c3c, 0x2ecc71, 0x3498db, 0x9b59b6, 0xffffff, 0xe67e22];

/**
 * Two ground confetti cannons at the finish line.
 * Blast height targets ~50% of course max height.
 */
export class ConfettiCannons {
  constructor(scene, finish, maxHeight = 28) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.particles = [];
    this.active = false;
    this.blastHeight = maxHeight * 0.5;
    this._audioCtx = null;

    const pad = finish.padCenter;
    this.muzzles = [
      new THREE.Vector3(pad.x - 5.5, 1.2, pad.z),
      new THREE.Vector3(pad.x + 5.5, 1.2, pad.z),
    ];

    // Visible cannon tubes
    for (const m of this.muzzles) {
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.7, 2.4, 10),
        new THREE.MeshLambertMaterial({ color: 0x2c3e50, flatShading: true }),
      );
      tube.position.copy(m);
      tube.position.y = 2.2;
      // Angle outward and up toward ~50% height
      const outward = Math.sign(m.x - pad.x) || 1;
      tube.rotation.z = -outward * 0.55;
      tube.rotation.x = -0.35;
      this.root.add(tube);

      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.12, 8, 16),
        new THREE.MeshLambertMaterial({ color: 0xf1c40f, flatShading: true }),
      );
      rim.position.copy(m);
      rim.position.y = 3.1;
      rim.position.x += outward * 0.55;
      rim.rotation.x = Math.PI / 2;
      rim.rotation.z = -outward * 0.55;
      this.root.add(rim);
    }
  }

  _ensureAudio() {
    if (this._audioCtx) return this._audioCtx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    this._audioCtx = new Ctx();
    return this._audioCtx;
  }

  /** Big cannon pop + celebratory sparkle */
  _playBoom() {
    const ctx = this._ensureAudio();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume();

    const now = ctx.currentTime;

    // Low boom
    const boom = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boom.type = "sine";
    boom.frequency.setValueAtTime(90, now);
    boom.frequency.exponentialRampToValueAtTime(35, now + 0.45);
    boomGain.gain.setValueAtTime(0.0001, now);
    boomGain.gain.exponentialRampToValueAtTime(0.55, now + 0.02);
    boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    boom.connect(boomGain);
    boomGain.connect(ctx.destination);
    boom.start(now);
    boom.stop(now + 0.6);

    // Noise burst (cannon air)
    const bufferSize = ctx.sampleRate * 0.35;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 2.2);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 900;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.4, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);

    // Twin celebratory chirps
    for (let i = 0; i < 2; i++) {
      const t = now + 0.08 + i * 0.12;
      const chirp = ctx.createOscillator();
      const g = ctx.createGain();
      chirp.type = "triangle";
      chirp.frequency.setValueAtTime(520 + i * 180, t);
      chirp.frequency.exponentialRampToValueAtTime(880 + i * 220, t + 0.18);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      chirp.connect(g);
      g.connect(ctx.destination);
      chirp.start(t);
      chirp.stop(t + 0.25);
    }
  }

  fire() {
    this.clearParticles();
    this.active = true;
    this._playBoom();

    const peak = this.blastHeight;
    for (let c = 0; c < this.muzzles.length; c++) {
      const muzzle = this.muzzles[c];
      const outward = Math.sign(muzzle.x - (this.muzzles[0].x + this.muzzles[1].x) / 2) || (c === 0 ? -1 : 1);
      const count = 140;
      for (let i = 0; i < count; i++) {
        const color = COLORS[i % COLORS.length];
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.22, 0.12, 0.05),
          new THREE.MeshBasicMaterial({ color }),
        );
        mesh.position.copy(muzzle);
        this.root.add(mesh);

        // Launch toward ~50% max height with spread
        const upSpeed = 18 + Math.random() * 14;
        const side = outward * (6 + Math.random() * 10);
        const forward = (Math.random() - 0.5) * 8;
        const vel = new THREE.Vector3(side, upSpeed, forward);
        // Bias so apex sits near peak height
        const scale = (peak * (0.85 + Math.random() * 0.35)) / Math.max(8, upSpeed);
        vel.y *= scale * 1.15;

        this.particles.push({
          mesh,
          vel,
          life: 2.8 + Math.random() * 1.4,
          spin: new THREE.Vector3(
            (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 14,
          ),
        });
      }
    }
  }

  clearParticles() {
    for (const p of this.particles) {
      this.root.remove(p.mesh);
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    }
    this.particles = [];
  }

  update(dt) {
    if (!this.active) return;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 22 * dt;
      p.vel.x *= Math.pow(0.985, dt * 60);
      p.vel.z *= Math.pow(0.985, dt * 60);
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;

      if (p.life <= 0 || p.mesh.position.y < 0.5) {
        this.root.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }
    if (!this.particles.length) this.active = false;
  }
}
