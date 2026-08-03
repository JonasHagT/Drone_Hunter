import * as THREE from "three";

/**
 * Four equippable sensors mounted on the drone.
 * beam  — forward spotlight
 * ir    — heat silhouettes on ghosts/movers
 * radar — returns contacts for HUD blips
 * sonar — proximity range + nearest obstacle warning
 */
export class Sensors {
  constructor(droneGroup) {
    this.enabled = { beam: false, ir: false, radar: false, sonar: false };
    this.root = new THREE.Group();
    droneGroup.add(this.root);

    this.spot = new THREE.SpotLight(0xffe2b8, 0, 55, Math.PI / 7, 0.45, 1.1);
    this.spot.position.set(0, 0.15, -0.4);
    this.spot.target.position.set(0, -0.2, -20);
    this.root.add(this.spot);
    this.root.add(this.spot.target);

    this.beamMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.15, 8, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe2b8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.beamMesh.rotation.x = Math.PI / 2;
    this.beamMesh.position.set(0, 0.1, -4.2);
    this.root.add(this.beamMesh);

    this.sonarPulse = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0x2ee6a6,
        transparent: true,
        opacity: 0,
        wireframe: true,
        depthWrite: false,
      }),
    );
    this.root.add(this.sonarPulse);

    this._sonarPhase = 0;
    this.contacts = [];
    this.nearestObstacle = null;
    this.sonarAlert = false;
  }

  setEnabled(sensors = {}) {
    this.enabled = {
      beam: !!sensors.beam,
      ir: !!sensors.ir,
      radar: !!sensors.radar,
      sonar: !!sensors.sonar,
    };
    this.spot.intensity = this.enabled.beam ? 6.5 : 0;
    this.beamMesh.material.opacity = this.enabled.beam ? 0.12 : 0;
  }

  update(dt, world, dronePos, flareSources = []) {
    this.contacts = [];
    this.nearestObstacle = null;
    this.sonarAlert = false;

    if (this.enabled.sonar) {
      this._sonarPhase += dt * 2.2;
      const pulse = 0.5 + (this._sonarPhase % 1) * 14;
      this.sonarPulse.scale.setScalar(pulse);
      this.sonarPulse.material.opacity = Math.max(0, 0.28 - (this._sonarPhase % 1) * 0.28);
    } else {
      this.sonarPulse.material.opacity = 0;
    }

    let nearestDist = Infinity;
    for (const p of world.props) {
      if (p.collected) continue;
      const pos = p.object.position;
      const dist = dronePos.distanceTo(pos);
      const kind =
        p.type === "ghost"
          ? "ghost"
          : p.type === "mover"
            ? "mover"
            : p.type === "ring"
              ? "ring"
              : p.type === "tower" || p.type === "crate" || p.type === "beacon"
                ? "solid"
                : null;
      if (!kind) continue;

      if (this.enabled.radar && dist < 90) {
        this.contacts.push({ type: kind, dist, x: pos.x - dronePos.x, z: pos.z - dronePos.z });
      }

      if (kind === "ghost" || kind === "mover" || kind === "solid") {
        if (dist < nearestDist) {
          nearestDist = dist;
          this.nearestObstacle = { type: kind, dist };
        }
      }

      // IR heat vision — carbon ghosts stay black; IR lights warm trim / motors
      if (p.type === "ghost" || p.type === "mover") {
        const heat = p.object.userData.heatMats || [];
        for (const mat of heat) {
          if (p.type === "ghost") {
            if (mat === p.object.userData.irTrim) {
              mat.emissive = new THREE.Color(this.enabled.ir ? 0xff2a20 : 0x000000);
              mat.emissiveIntensity = this.enabled.ir ? 1.1 : 0;
            } else {
              mat.emissiveIntensity = this.enabled.ir ? 0.15 : 0;
            }
          } else if (this.enabled.ir) {
            mat.emissiveIntensity = 0.85;
          } else {
            mat.emissiveIntensity = 0.2;
          }
        }
      }
    }

    for (const flare of flareSources) {
      if (!this.enabled.radar || !flare?.position) continue;
      const dist = dronePos.distanceTo(flare.position);
      if (dist < 90) {
        this.contacts.push({
          type: "flare",
          dist,
          x: flare.position.x - dronePos.x,
          z: flare.position.z - dronePos.z,
        });
      }
    }

    if (this.enabled.sonar && this.nearestObstacle) {
      this.sonarAlert = this.nearestObstacle.dist < 14;
    }

    return {
      contacts: this.contacts,
      nearest: this.nearestObstacle,
      sonarAlert: this.sonarAlert,
      enabled: { ...this.enabled },
    };
  }
}
