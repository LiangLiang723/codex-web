import { faviconSVG, svgNamespace as ns, texturePattern, tintFilter } from "./bot-svg-paint.mjs";

const colorProperty = "--codex-bot-color";
const pendingPaint = { pending: true };

export function installBotAppearance(document, materials, favicon, bakedAssets) {
  const root = document.documentElement;
  const icon = document.querySelector("link[data-codex-bot-favicon]");
  const win = document.defaultView;
  const subscribers = new Set();
  const preferenceSubscribers = new Set();
  const imports = new Map();
  const patterns = document.createElementNS(ns, "svg");
  patterns.setAttribute("width", "0");
  patterns.setAttribute("height", "0");
  patterns.setAttribute("aria-hidden", "true");
  patterns.style.position = "absolute";
  patterns.style.pointerEvents = "none";
  const defs = patterns.appendChild(document.createElementNS(ns, "defs"));
  let patternCount = 0;
  let byTexture = new WeakMap();
  let byUrl = new Map();
  let paints = new Map();
  let preference;
  let palette;
  let revision = 0;
  let unsubscribeReady;
  let currentTint;

  function pattern(texture, tint) {
    const cache = typeof texture === "string" ? byUrl : byTexture;
    let node = cache.get(texture);
    if (node) return node;
    node = texturePattern(document, `codex-bot-paint-${++patternCount}`,
      typeof texture === "string" ? texture : texture.toDataURL());
    if (!patterns.isConnected) document.body.append(patterns);
    if (tint) {
      currentTint ??= defs.appendChild(tintFilter(document, `${node.id}-tint`, tint));
      node.firstElementChild.setAttribute("filter", `url(#${currentTint.id})`);
    }
    defs.append(node);
    cache.set(texture, node);
    return node;
  }

  function makePaint(textures, renderer, color, material, renderFrame) {
    const body = pattern(textures.body, textures.tint);
    const eye = pattern(textures.eye);
    return {
      mode: material, color, renderer,
      body: `url(#${body.id})`, eye: `url(#${eye.id})`, surface: `url(#${pattern(textures.surface, textures.tint).id})`,
      stroke: textures.stroke, icon: textures.icon,
      iconDefs: () => body.outerHTML + eye.outerHTML,
      renderFrame,
    };
  }

  function paintFor(outline, useSurface) {
    if (!palette) return null;
    const key = useSurface ? "surface" : outline;
    if (paints.has(key)) return paints.get(key);
    let paint = null;
    const { getTextures, renderFrame } = palette;
    const { material, color } = preference;
    try {
      const textures = getTextures(outline, color);
      if (textures) {
        const stroke = textures.surface.getContext("2d")
          .getImageData(textures.surface.width / 2, textures.surface.height / 2, 1, 1).data;
        paint = makePaint({
          body: useSurface ? textures.surface : textures.outline,
          eye: textures.eye, surface: textures.surface,
          stroke: `rgb(${stroke[0]} ${stroke[1]} ${stroke[2]})`,
        }, "live", color, material, (area, eyes, view, morphing, density) =>
          renderFrame(outline, color, area, eyes, view, useSurface || morphing, density));
      }
    } catch {
      // 材质模块或 WebGL2 纹理不可用时，所有入口继续显示当前纯色。
    }
    paints.set(key, paint);
    return paint;
  }

  function bakedPaint(shape) {
    if (!paints.has(shape)) {
      const { color, material } = preference;
      const request = revision;
      const loaded = bakedAssets.material(material, shape, color)
        .then((textures) => request === revision && textures
          ? makePaint(textures, "baked-material", color, material)
          : null)
        .catch(() => null);
      paints.set(shape, loaded);
    }
    return paints.get(shape);
  }

  function renderPreference(shape, outline, thumbnail, receive, waiting = true) {
    if (preference.renderer === "live" || preference.material === "flat") {
      receive(paintFor(outline, thumbnail));
      return () => {};
    }
    if (waiting) receive(pendingPaint);
    let active = true;
    const request = revision;
    void bakedPaint(shape).then((paint) => {
      if (active && request === revision) receive(paint);
    });
    return () => { active = false; };
  }

  let cancelIcon;
  function updateFavicon() {
    if (!icon) return;
    cancelIcon?.();
    cancelIcon = renderPreference("sphere", null, false, (paint) => {
      const { theme, customColor } = preference;
      icon.href = paint?.icon ?? (!paint && !customColor ? `/codex-bot-${theme}.svg?v=4` :
        `data:image/svg+xml,${encodeURIComponent(faviconSVG(favicon, paint, customColor))}`);
    }, false);
  }

  function notify() {
    for (const update of subscribers) update();
    updateFavicon();
  }

  function applyPalette(next) {
    palette = next;
    defs.replaceChildren();
    currentTint = undefined;
    paints = new Map();
    byTexture = new WeakMap();
    byUrl = new Map();
    notify();
  }

  function refresh() {
    const custom = root.style.getPropertyValue(colorProperty);
    const customColor = /^#[0-9a-f]{6}$/iu.test(custom) ? custom.toLowerCase() : null;
    const theme = root.getAttribute("data-zcode-browser-theme-surface") ??
      (root.classList.contains("dark") ? "dark" : "light");
    const color = customColor ?? (theme === "dark" ? "#ffffff" : "#161616");
    const material = Object.hasOwn(materials, root.dataset.codexBotMaterial) ? root.dataset.codexBotMaterial : "flat";
    const renderer = !bakedAssets || root.dataset.codexBotRenderer === "live" ? "live" :
      root.dataset.codexBotRenderer === "baked-animation" ? "baked-animation" : "baked-material";
    if (preference?.theme === theme && preference.customColor === customColor &&
        preference.material === material && preference.renderer === renderer) return;

    const samePaint = preference?.material === material && preference?.color === color &&
      (preference.renderer === "live") === (renderer === "live");
    preference = { theme, material, color, customColor, renderer };
    for (const update of preferenceSubscribers) update(preference);
    if (samePaint) {
      updateFavicon();
      return;
    }
    const request = ++revision;
    unsubscribeReady?.();
    unsubscribeReady = undefined;
    applyPalette(null);

    if (renderer !== "live" || material === "flat") return;
    const path = materials[material];
    if (!imports.has(path)) {
      imports.set(path, import(new URL(path, win.location.origin + "/").href).catch(() => null));
    }
    void imports.get(path).then((loaded) => {
      // 慢请求返回时只应用当前选择。
      if (request !== revision || !loaded) return;
      if (loaded.subscribeReady) {
        // 标签图标也会触发纹理绘制，必须与桌宠一起等到玻璃就绪。
        unsubscribeReady = loaded.subscribeReady((ready) => {
          const next = ready ? loaded : null;
          if (request === revision && next !== palette) applyPalette(next);
        });
      } else {
        applyPalette(loaded);
      }
    });
  }

  new win.MutationObserver(refresh).observe(root, {
    attributes: true,
    attributeFilter: ["class", "style", "data-codex-bot-material", "data-codex-bot-renderer", "data-zcode-browser-theme-surface"],
  });
  refresh();
  return {
    subscribe(shape, outline, thumbnail, receive) {
      let cancel;
      const update = () => {
        cancel?.();
        cancel = renderPreference(shape, outline, thumbnail, receive);
      };
      subscribers.add(update);
      update();
      return () => { cancel(); subscribers.delete(update); };
    },
    subscribePreference(receive) {
      preferenceSubscribers.add(receive);
      receive(preference);
      return () => preferenceSubscribers.delete(receive);
    },
  };
}
