import { frameLookup } from "./bot-baked-animation.mjs";

export function createBakedAssets(document) {
  const path = document.querySelector('meta[name="codex-bot-baked"]')?.content;
  if (!/^assets\/codex-bot-baked-[a-f0-9]{16}\/manifest\.json$/u.test(path ?? "")) return null;
  const win = document.defaultView;
  const manifestUrl = new URL("/" + path, win.location.href);
  const images = new Map(), palettes = new Map(), geometries = new Map();
  const comparisons = new WeakMap();
  let manifest, poses, comparisonCanvas;

  function remember(cache, key, limit, load) {
    const existing = cache.get(key);
    cache.delete(key);
    const value = existing ?? load().catch((error) => {
      if (cache.get(key) === value) cache.delete(key);
      throw error;
    });
    cache.set(key, value);
    if (cache.size > limit) cache.delete(cache.keys().next().value);
    return value;
  }
  async function read(url) {
    const response = await win.fetch(url);
    if (!response.ok) throw new Error(`Bot asset HTTP ${response.status}`);
    return response.json();
  }
  function info() {
    manifest ??= read(manifestUrl).catch((error) => { manifest = undefined; throw error; });
    return manifest;
  }
  function decoded(url) {
    return remember(images, url, 80, async () => {
      const image = new win.Image();
      image.src = url;
      await image.decode();
      return image;
    });
  }
  function matchesPixels(canvas, image) {
    let results = comparisons.get(canvas);
    if (!results) comparisons.set(canvas, results = new WeakMap());
    if (!results.has(image)) {
      let equal = false;
      if (canvas.width === image.naturalWidth && canvas.height === image.naturalHeight) {
        // GPU 驱动和浏览器可能产生不同的像素。首次比较后，三种模式都能保留本机原版的装饰和轮廓。
        comparisonCanvas ??= document.createElement("canvas");
        comparisonCanvas.width = canvas.width;
        comparisonCanvas.height = canvas.height;
        const ctx = comparisonCanvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        const actual = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        const saved = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const saved32 = new Uint32Array(saved.buffer);
        equal = new Uint32Array(actual.buffer).every((pixel, index) => pixel === saved32[index]);
      }
      results.set(image, equal);
    }
    return results.get(image);
  }
  async function material(kind, shape, color) {
    const config = await info();
    const key = color.slice(1);
    if (!config.materials.includes(kind) || !config.shapes.includes(shape) || !config.colors.includes(key)) return null;
    const base = new URL(`${kind}/${key}/`, manifestUrl);
    const [palette, body, eye, surface] = await Promise.all([
      remember(palettes, base.href, 24, () => read(new URL("palette.json", base))),
      decoded(new URL(shape + ".png", base).href),
      decoded(new URL("eye.png", base).href),
      decoded(new URL("surface.png", base).href),
    ]);
    return {
      body: body.src, eye: eye.src, surface: surface.src, stroke: palette.stroke,
      icon: shape === "sphere" ? new URL("icon.svg", base).href : null,
      matches: (original, useSurface) => (useSurface || matchesPixels(original.outline, body)) &&
        matchesPixels(original.eye, eye) && matchesPixels(original.surface, surface),
    };
  }
  async function frames(shape, size) {
    const config = await info();
    if (!win.DecompressionStream || !config.shapes.includes(shape) || !config.frameSizes.includes(size)) return null;
    poses ??= read(new URL("frames/poses.json", manifestUrl)).catch((error) => { poses = undefined; throw error; });
    const url = new URL(`frames/${shape}/${size}.frames`, manifestUrl);
    return remember(geometries, url.href, 12, async () => {
      const [keys, response] = await Promise.all([poses, win.fetch(url)]);
      if (!response.ok) throw new Error(`Bot frame HTTP ${response.status}`);
      const decoded = response.body.pipeThrough(new win.DecompressionStream("gzip"));
      const models = await new win.Response(decoded).json();
      return frameLookup(shape, keys, models);
    });
  }
  return { info, material, frames };
}
