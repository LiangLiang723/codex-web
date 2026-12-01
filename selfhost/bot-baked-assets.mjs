import { tintFilter } from "./bot-svg-paint.mjs";

export function createBakedAssets(document) {
  const path = document.querySelector('meta[name="codex-bot-baked"]')?.content;
  if (!/^assets\/codex-bot-baked-[a-f0-9]{16}\/manifest\.json$/u.test(path ?? "")) return null;

  const win = document.defaultView;
  const manifestUrl = new URL(`/${path}`, win.location.href);
  const checkedImages = new Map();
  const palettes = new Map();
  const icons = new Map();
  let manifest;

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

  async function read(url, type = "json") {
    const response = await win.fetch(url);
    if (!response.ok) throw new Error(`Bot asset HTTP ${response.status}`);
    return response[type]();
  }

  function info() {
    manifest ??= read(manifestUrl).catch((error) => {
      manifest = undefined;
      throw error;
    });
    return manifest;
  }

  function decoded(url) {
    return remember(checkedImages, url, 80, async () => {
      const image = new win.Image();
      image.src = url;
      await image.decode();
      return url;
    });
  }

  function textureBase(config, material, color) {
    const key = color.slice(1);
    const tint = config.colors.includes(key) ? null : color;
    return { base: new URL(`${material}/${tint ? "ffffff" : key}/`, manifestUrl), tint };
  }

  async function iconUrl(base, tint) {
    const url = new URL("icon.svg", base).href;
    if (!tint) return url;
    return remember(icons, url, 8, () => read(url, "text")).then((markup) => {
      const svg = new win.DOMParser().parseFromString(markup, "image/svg+xml");
      svg.querySelector("defs").append(tintFilter(svg, "bot-tint", tint));
      svg.getElementById("body").firstElementChild.setAttribute("filter", "url(#bot-tint)");
      return `data:image/svg+xml,${encodeURIComponent(svg.documentElement.outerHTML)}`;
    });
  }

  async function material(kind, shape, color) {
    const config = await info();
    if (!config.materials.includes(kind)) return null;
    const { base, tint } = textureBase(config, kind, color);
    const [palette, body, eye, surface, icon] = await Promise.all([
      remember(palettes, base.href, 24, () => read(new URL("palette.json", base))),
      decoded(new URL(`${shape}.webp`, base).href),
      decoded(new URL("eye.webp", base).href),
      decoded(new URL("surface.webp", base).href),
      shape === "sphere" ? iconUrl(base, tint).catch(() => null) : null,
    ]);
    return { body, eye, surface, tint, icon, stroke: tint ?? palette.stroke };
  }

  async function animation({ material, color }, shape, state) {
    const config = await info();
    const { motions, size, framesPerSecond } = config.animations;
    if (!Object.hasOwn(motions, state)) return null;
    const motion = motions[state];
    const palette = config.materials.includes(material) ? textureBase(config, material, color) : null;
    const [sheet, texture] = await Promise.all([
      decoded(new URL(`animations/${shape}/${motion.file}.webp`, manifestUrl).href),
      palette && decoded(new URL("surface.webp", palette.base).href),
    ]);
    return { ...motion, size, framesPerSecond, sheet, texture, tint: palette?.tint };
  }

  return { material, animation };
}
