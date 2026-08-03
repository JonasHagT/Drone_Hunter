import * as THREE from "three";

/** Procedural carbon-fiber weave texture (black / charcoal). */
export function createCarbonFiberTexture(size = 128) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0a0a0c";
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const weave = ((x / 4 + y / 4) % 2 === 0);
      ctx.fillStyle = weave ? "#121214" : "#070708";
      ctx.fillRect(x, y, 4, 4);
      ctx.fillStyle = weave ? "rgba(40,40,44,0.35)" : "rgba(18,18,20,0.25)";
      ctx.fillRect(x + 1, y + 1, 1, 3);
      ctx.fillRect(x + 1, y + 1, 3, 1);
    }
  }

  // subtle diagonal sheen
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(0.45, "rgba(90,90,98,0.08)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  return tex;
}

export function createCarbonFiberMaterial() {
  const map = createCarbonFiberTexture();
  return new THREE.MeshStandardMaterial({
    color: 0x1a1a1e,
    map,
    metalness: 0.82,
    roughness: 0.28,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
}
