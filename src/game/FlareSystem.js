import * as THREE from "three";

/** Anti-aircraft flare pods — hot decoys that spoof heat-seeking ghosts. */
export class FlareSystem {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);
    this.flares = [];
  }

  clear() {
    for (const f of this.flares) this.root.remove(f.mesh);
    this.flares = [];
  }

  /**
   * Drop a burst of 5–10 burning flares behind the drone.
   * @returns {number} flares spawned
   */
  deploy(origin, velocity, yaw = 0) {
    const count = 5 + Math.floor(Math.random() * 6);
    const back = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 10),
        new THREE.MeshStandardMaterial({
          color: 0xfff0c8,
          emissive: 0xff6a1a,
          emissiveIntensity: 2.4,
          metalness: 0.1,
          roughness: 0.4,
        }),
      );
      mesh.add(core);
      const glow = new THREE.PointLight(0xff6a1a, 2.2, 18);
      mesh.add(glow);

      const spark = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 8, 8),
        new THREE.MeshBasicMaterial({
          color: 0xff8a3a,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        }),
      );
      mesh.add(spark);

      mesh.position.copy(origin).addScaledVector(back, 1.2 + Math.random() * 1.5);
      mesh.position.y -= 0.4;
      mesh.position.x += (Math.random() - 0.5) * 1.4;
      mesh.position.z += (Math.random() - 0.5) * 1.4;

      const vel = velocity.clone().multiplyScalar(0.35);
      vel.addScaledVector(back, 6 + Math.random() * 8);
      vel.x += (Math.random() - 0.5) * 10;
      vel.y += 2 + Math.random() * 6;
      vel.z += (Math.random() - 0.5) * 10;

      this.root.add(mesh);
      this.flares.push({
        mesh,
        core,
        spark,
        glow,
        vel,
        life: 5.5 + Math.random() * 2.5,
        heat: 120 + Math.random() * 40,
      });
    }
    return count;
  }

  update(dt) {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      f.vel.y -= 9.5 * dt;
      f.vel.multiplyScalar(Math.pow(0.96, dt * 60));
      f.mesh.position.addScaledVector(f.vel, dt);

      const burn = Math.max(0, Math.min(1, f.life / 2.2));
      f.heat = (90 + burn * 70) * (f.life > 0 ? 1 : 0);
      f.glow.intensity = 1.2 + burn * 2.4;
      f.spark.material.opacity = 0.15 + burn * 0.4;
      f.spark.scale.setScalar(1 + (1 - burn) * 1.8);
      f.core.material.emissiveIntensity = 1.2 + burn * 2;

      if (f.life <= 0 || f.mesh.position.y < 0.4) {
        this.root.remove(f.mesh);
        this.flares.splice(i, 1);
      }
    }
  }

  /** Hot contacts for heat-seeking AI / IR overlays */
  getHeatSources() {
    return this.flares
      .filter((f) => f.heat > 1)
      .map((f) => ({
        position: f.mesh.position,
        heat: f.heat,
        type: "flare",
      }));
  }
}
