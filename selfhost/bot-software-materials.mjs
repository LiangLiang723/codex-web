import { DYE_RAMP_RANGE, DYE_RAMP_SIZE, dyeRamp } from "../upstream/open-bot-avatar/src/dom/fluffy/dye.ts";
import { createMaterialTextures } from "./bot-material-texture.mjs";

const surfaces = new WeakMap();
const clamp = (value) => Math.max(0, Math.min(1, value));
const rgb = (color) => [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16));
const highlightAt = (x, y) => Math.exp(-(x * x + y * y));

function noise(x, y) {
  const seed = Math.imul(x + 1, 0x85ebca6b) ^ Math.imul(y + 1, 0x27d4eb2d);
  return (Math.imul(seed ^ (seed >>> 16), 0x7feb352d) >>> 0) / 0x100000000;
}

function surfaceFor(shape, density) {
  const { minX, minY, maxX, maxY } = shape.bounds;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const radius = Math.max(maxX - minX, maxY - minY) / 2 + 2;
  const size = Math.ceil(2 * radius * density);
  const sizes = surfaces.get(shape) ?? new Map();
  if (sizes.has(size)) return sizes.get(size);
  const step = 2 * radius / size;
  const depth = new Float32Array(size * size);
  // 同一体积的色板共用高度场。相邻样本的高度差给出原版造型表面的法线。
  for (let y = 0; y < size; y++) {
    const py = cy - radius + (y + 0.5) * step;
    for (let x = 0; x < size; x++) {
      const px = cx - radius + (x + 0.5) * step;
      let height = 0;
      for (const part of shape.parts) height = Math.max(height, part.height(px, py));
      depth[y * size + x] = height;
    }
  }
  const result = { cx, cy, radius, size, step, depth };
  sizes.set(size, result);
  surfaces.set(shape, sizes);
  return result;
}

function eyeShade(eyes, x, y) {
  for (const { mark } of eyes) {
    const u = (x - mark.x) / mark.width;
    const v = (y - mark.y) / mark.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    const arc = mark.radius / mark.height;
    const tip = Math.max(arc - v, v - (1 - arc), 0) / arc;
    const distance = Math.hypot((u - 0.5) * 2, tip);
    if (distance > 1) continue;
    const highlight = highlightAt((u - 0.34) / 0.22, (v - 0.30) / 0.13);
    return 7 + 16 * (1 - distance) + 150 * highlight;
  }
  return null;
}

function softwareRender(kind) {
  const glass = kind === "glass";
  return (shape, _view, look, density) => {
    const { cx, cy, radius, size, step, depth } = surfaceFor(shape, density);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const pixels = context.createImageData(size, size);
    const data = pixels.data;
    const tint = rgb(look.color);
    const ramp = glass ? null : dyeRamp(tint);
    for (let y = 1; y < size - 1; y++) {
      const py = cy - radius + (y + 0.5) * step;
      const v = (py - cy) / radius;
      for (let x = 1; x < size - 1; x++) {
        const index = y * size + x;
        const height = depth[index];
        if (height <= 0) continue;
        const offset = index * 4;
        const px = cx - radius + (x + 0.5) * step;
        const u = (px - cx) / radius;
        const dx = depth[index - 1] - depth[index + 1];
        const dy = depth[index - size] - depth[index + size];
        const normal = Math.hypot(dx, dy, 2 * step);
        const nz = 2 * step / normal;
        const diffuse = clamp((-0.38 * dx - 0.58 * dy + 1.42 * step) / normal);
        const eye = look.eyes.length ? eyeShade(look.eyes, px, py) : null;
        if (eye !== null) {
          data[offset] = data[offset + 1] = eye;
          data[offset + 2] = eye + 4;
          data[offset + 3] = 255;
        } else if (glass) {
          const rim = (1 - nz) ** 3;
          const box = highlightAt((u + 0.34 + dx / normal * 0.22) / 0.37, (v + 0.46) / 0.14);
          const bounce = highlightAt((u - 0.30) / 0.49, (v - 0.52) / 0.24);
          const light = 0.26 + 0.38 * diffuse + 0.33 * bounce;
          const reflection = 190 * box + 90 * rim + 27 * bounce;
          data[offset] = tint[0] * light + reflection;
          data[offset + 1] = tint[1] * light + reflection;
          data[offset + 2] = tint[2] * light + reflection + 8 * rim;
          data[offset + 3] = 135 + 113 * clamp(0.7 * rim + box + 0.35 * bounce);
        } else {
          const fiber = noise(x + Math.floor(y / 3), Math.floor(y / 3));
          const grain = noise(x, y);
          const exposure = 0.61 + 0.5 * diffuse - 0.14 * v + 0.63 * fiber + 0.27 * grain;
          const color = Math.floor(clamp(exposure / DYE_RAMP_RANGE) * (DYE_RAMP_SIZE - 1)) * 4;
          data[offset] = ramp[color];
          data[offset + 1] = ramp[color + 1];
          data[offset + 2] = ramp[color + 2];
          data[offset + 3] = 255;
        }
      }
    }
    context.putImageData(pixels, 0, 0);
    return { canvas, x: 0, y: 0, size, cx, cy, radius };
  };
}

const materials = new Map(["glass", "fluffy"].map((kind) => [kind, createMaterialTextures(softwareRender(kind))]));

export function getSoftwareTextures(kind, path, color, size, bodyOnly) {
  return materials.get(kind).getTextures(path, color, size, bodyOnly);
}
