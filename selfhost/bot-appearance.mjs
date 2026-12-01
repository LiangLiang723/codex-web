import { faviconSVG, svgNamespace as ns, texturePattern } from "./bot-svg-paint.mjs";

export function installBotAppearance(document, materials, favicon, bakedAssets) {
  const root = document.documentElement;
  const icon = document.querySelector("link[data-codex-bot-favicon]");
  const win = document.defaultView;
  const subscribers = new Set(), imports = new Map();
  const patterns = document.createElementNS(ns, "svg");
  patterns.setAttribute("width", "0");
  patterns.setAttribute("height", "0");
  patterns.setAttribute("aria-hidden", "true");
  patterns.style.cssText = "position:absolute;pointer-events:none";
  const defs = patterns.appendChild(document.createElementNS(ns, "defs"));
  const originalPaints = new Map(), bakedPaints = new Map();
  let byTexture = new WeakMap(), byUrl = new Map(), patternCount = 0;
  let preference, native, unsubscribeReady, assetRevision = 0, materialRevision = 0, resolution, loadingResolution;

  function pattern(texture) {
    const cache = typeof texture === "string" ? byUrl : byTexture;
    let node = cache.get(texture);
    if (!node) {
      node = texturePattern(document, `codex-bot-paint-${++patternCount}`,
        typeof texture === "string" ? texture : texture.toDataURL());
      if (!patterns.isConnected) document.body.append(patterns);
      defs.append(node);
      cache.set(texture, node);
    }
    return node;
  }
  function makePaint(textures) {
    const body = pattern(textures.body), eye = pattern(textures.eye);
    return {
      mode: preference.material, color: preference.color,
      body: `url(#${body.id})`, eye: `url(#${eye.id})`, surface: `url(#${pattern(textures.surface).id})`,
      stroke: textures.stroke, icon: textures.icon,
      iconDefs: () => body.outerHTML + eye.outerHTML,
    };
  }
  function originalSource(shape, outline, useSurface) {
    const key = useSurface ? "surface" : shape;
    if (!originalPaints.has(key)) {
      let entry = null;
      try {
        const textures = native.getTextures(outline, preference.color, resolution);
        if (textures) entry = { textures };
      } catch {
        // GPU 丢失时仍保留同一帧的 SVG 和已有静态材质。
      }
      originalPaints.set(key, entry);
    }
    return originalPaints.get(key);
  }
  function originalPaint(source, useSurface) {
    if (!source.paint) {
      const { surface, outline, eye } = source.textures;
      const rgb = surface.getContext("2d").getImageData(surface.width / 2, surface.height / 2, 1, 1).data;
      source.paint = makePaint({ body: useSurface ? surface : outline, eye, surface,
        stroke: `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})` });
    }
    return source.paint;
  }
  function bakedPaint(shape, useSurface) {
    if (!bakedAssets) return;
    const key = useSurface ? "surface" : shape;
    if (!bakedPaints.has(key)) {
      const revision = assetRevision;
      bakedPaints.set(key, undefined);
      void bakedAssets.material(preference.material, useSurface ? "sphere" : shape, preference.color)
        .catch(() => null).then((textures) => {
          if (revision !== assetRevision) return;
          bakedPaints.set(key, textures && {
            paint: makePaint({ ...textures, body: useSurface ? textures.surface : textures.body }),
            matches: textures.matches,
          });
          notify(key);
        });
    }
    return bakedPaints.get(key);
  }
  function paintFor(shape, outline, useSurface) {
    const { renderer, color, material } = preference;
    if (material === "flat") return null;
    const source = native && originalSource(shape, outline, useSurface);
    const saved = renderer === "live" && source ? undefined : bakedPaint(shape, useSurface);
    let paint;
    if (saved && (!source || saved.matches(source.textures, useSurface))) paint = saved.paint;
    else if (source) paint = originalPaint(source, useSurface);
    if (!paint) return saved === undefined && bakedAssets && !native ? { pending: true } : null;
    const api = source && native;
    // 静态纹理只负责装饰。三个选项均把当前视线、形变、眼窝和密度交给原版体积着色器。
    return { ...paint, renderFrame: api && ((area, eyes, view, morphing, density) =>
      api.renderFrame(outline, color, area, eyes, view, useSurface || morphing, density)) };
  }
  function updateFavicon() {
    if (!icon) return;
    const { customColor, theme } = preference;
    const paint = paintFor("sphere", null, false);
    icon.href = paint?.icon ?? ((!paint || paint.pending) && !customColor ? `/codex-bot-${theme}.svg?v=4` :
      `data:image/svg+xml,${encodeURIComponent(faviconSVG(favicon, paint?.pending ? null : paint, customColor))}`);
  }
  function notify(key) {
    for (const subscriber of subscribers) {
      if (!key || key === subscriber.key) subscriber.update();
    }
    if (!key || key === "sphere") updateFavicon();
  }
  function startMaterial(material) {
    const revision = ++materialRevision;
    unsubscribeReady?.();
    unsubscribeReady = native = undefined;
    if (material === "flat") return;
    if (bakedAssets && !loadingResolution) loadingResolution = bakedAssets.info().then((info) => {
      resolution = info.resolution;
      originalPaints.clear();
      notify();
    }).catch(() => { loadingResolution = undefined; });
    const path = materials[material];
    if (!imports.has(path)) imports.set(path, import(new URL(path, win.location.origin + "/").href).catch(() => null));
    void imports.get(path).then((api) => {
      if (revision !== materialRevision || !api) return;
      const setReady = (ready) => {
        if (revision !== materialRevision || native === (ready ? api : undefined)) return;
        native = ready ? api : undefined;
        originalPaints.clear();
        notify();
      };
      if (api.subscribeReady) unsubscribeReady = api.subscribeReady(setReady);
      else setReady(true);
    });
  }
  function refresh() {
    const custom = root.style.getPropertyValue("--codex-bot-color");
    const customColor = /^#[0-9a-f]{6}$/iu.test(custom) ? custom.toLowerCase() : null;
    const theme = root.getAttribute("data-zcode-browser-theme-surface") ?? (root.classList.contains("dark") ? "dark" : "light");
    const color = customColor ?? (theme === "dark" ? "#ffffff" : "#161616");
    const material = Object.hasOwn(materials, root.dataset.codexBotMaterial) ? root.dataset.codexBotMaterial : "flat";
    const renderer = !bakedAssets || root.dataset.codexBotRenderer === "live" ? "live" :
      root.dataset.codexBotRenderer === "baked-animation" ? "baked-animation" : "baked-material";
    const previous = preference;
    if (previous?.theme === theme && previous.customColor === customColor && previous.material === material &&
        previous.renderer === renderer) return;
    preference = { theme, material, color, customColor, renderer };
    if (previous?.material !== material || previous.color !== color) {
      assetRevision++;
      defs.replaceChildren();
      originalPaints.clear();
      bakedPaints.clear();
      byTexture = new WeakMap();
      byUrl = new Map();
    }
    if (previous?.material !== material) startMaterial(material);
    notify();
  }
  new win.MutationObserver(refresh).observe(root, {
    attributes: true,
    attributeFilter: ["class", "style", "data-codex-bot-material", "data-codex-bot-renderer", "data-zcode-browser-theme-surface"],
  });
  refresh();
  return {
    subscribe(shape, outline, useSurface, size, receive) {
      let active = true, requested = false, frames;
      function update() {
        const { renderer } = preference;
        receive(paintFor(shape, outline, useSurface), renderer, frames);
        if (renderer !== "baked-animation" || requested) return;
        requested = true;
        void bakedAssets.frames(shape, size).then((lookup) => {
          frames = lookup;
          if (lookup && active && preference.renderer === "baked-animation") update();
        }).catch(() => {});
      }
      const subscriber = { key: useSurface ? "surface" : shape, update };
      subscribers.add(subscriber);
      update();
      return () => { active = false; subscribers.delete(subscriber); };
    },
  };
}
