import { svgNamespace, texturePattern, tintFilter } from "./bot-svg-paint.mjs";

let nextSprite = 0;

function drawSprite(node, frames, color) {
  const document = node.ownerDocument;
  const id = `codex-bot-sprite-${++nextSprite}`;
  function append(parent, tag, attributes) {
    const result = parent.appendChild(document.createElementNS(svgNamespace, tag));
    for (const [name, value] of Object.entries(attributes)) result.setAttribute(name, value);
    return result;
  }
  const defs = append(node, "defs", {});
  const tile = { width: frames.size, height: frames.size };
  const atlas = { href: frames.sheet, width: frames.size * frames.columns,
    height: frames.size * Math.ceil(frames.count / frames.columns) };
  const images = [];
  function layer(name, fill, filter) {
    const maskId = `${id}-${name}`;
    const mask = append(defs, "mask", { ...tile, x: 0, y: 0, maskUnits: "userSpaceOnUse", "mask-type": "luminance", id: maskId });
    images.push(append(mask, "image", filter ? { ...atlas, filter } : atlas));
    append(node, "rect", { ...tile, fill, mask: `url(#${maskId})` });
  }
  let body = color;
  if (frames.texture) {
    const pattern = texturePattern(document, `${id}-texture`, frames.texture);
    if (frames.tint) {
      const filter = defs.appendChild(tintFilter(document, `${id}-tint`, frames.tint));
      pattern.firstElementChild.setAttribute("filter", `url(#${filter.id})`);
    }
    defs.append(pattern);
    body = `url(#${pattern.id})`;
    const negative = append(defs, "filter", { id: `${id}-eyes-tones`, "color-interpolation-filters": "sRGB" });
    append(negative, "feColorMatrix", { type: "matrix", values: "-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0" });
    layer("eyes", "#181818", `url(#${negative.id})`);
  }
  layer("body", body);
  return images;
}

export function withBakedAnimation(native, host, options, appearance, assets, stateDurations) {
  const document = host.ownerDocument;
  const win = document.defaultView;
  let state = options.state ?? "idle";
  let preference;
  let revision = 0;
  let sprite;
  let observer;
  let timer;
  let unsubscribe;
  let destroyed = false;

  function clearSprite() {
    win.clearInterval(timer);
    observer?.disconnect();
    document.removeEventListener("visibilitychange", sync);
    if (sprite) {
      sprite.node.remove();
      sprite = undefined;
      native.setRasterPlayback(false);
    }
  }

  function tick() {
    if (!sprite?.visible || document.hidden) return;
    const now = win.performance.now();
    const { frames, node } = sprite;
    sprite.elapsed += now - sprite.last;
    sprite.last = now;
    if (frames.next && sprite.elapsed >= frames.transitionAt) {
      state = frames.next;
      native.setState(state);
      update();
      return;
    }
    const index = Math.min(frames.count - 1,
      Math.floor((sprite.elapsed % frames.duration) * frames.framesPerSecond / 1000));
    if (node.dataset.botFrame === String(index)) return;
    const x = (index % frames.columns) * frames.size;
    const y = Math.floor(index / frames.columns) * frames.size;
    for (const image of sprite.images) {
      image.setAttribute("x", -x);
      image.setAttribute("y", -y);
    }
    node.dataset.botFrame = String(index);
  }

  function sync() {
    win.clearInterval(timer);
    if (!sprite?.visible || document.hidden) return;
    sprite.last = win.performance.now();
    tick();
    if (sprite) timer = win.setInterval(tick, 1000 / sprite.frames.framesPerSecond);
  }

  function show(frames) {
    const node = document.createElementNS(svgNamespace, "svg");
    node.setAttribute("width", options.size ?? 320);
    node.setAttribute("height", options.size ?? 320);
    node.setAttribute("viewBox", `0 0 ${frames.size} ${frames.size}`);
    node.setAttribute("overflow", "hidden");
    node.dataset.botRenderer = "baked-animation";
    node.dataset.botState = state;
    node.dataset.botMaterial = preference.material;
    node.dataset.botColor = preference.color;
    const images = drawSprite(node, frames, preference.color);
    host.append(node);
    native.setRasterPlayback(true);
    sprite = { node, frames, images, visible: !win.IntersectionObserver, elapsed: 0, last: 0 };
    if (win.IntersectionObserver) {
      observer = new win.IntersectionObserver(([entry]) => {
        if (!sprite || sprite.node !== node) return;
        sprite.visible = entry.isIntersecting;
        sync();
      });
      observer.observe(node);
    }
    document.addEventListener("visibilitychange", sync);
    sync();
  }

  function update() {
    const request = ++revision;
    clearSprite();
    const baked = preference?.renderer === "baked-animation";
    native.setFollow(!!options.follow && !baked);
    if (!baked || !Object.hasOwn(stateDurations, state)) return;
    const motion = state;
    void assets.animation(preference, options.shape, motion).then((frames) => {
      if (!frames || request !== revision || destroyed) return;
      // 单次动作可能已在读取精灵图期间结束。较慢的响应不能把它拉回旧动作。
      if (native.state !== motion) {
        state = native.state;
        update();
        return;
      }
      show(frames);
    }).catch(() => {});
  }

  void native.ready.then(() => {
    if (destroyed) return;
    unsubscribe = appearance.subscribePreference((next) => {
      if (preference?.renderer === next.renderer && preference.color === next.color &&
          preference.material === next.material) return;
      preference = next;
      update();
    });
  });

  return Object.create(native, {
    state: { get: () => sprite ? state : native.state },
    el: { get: () => sprite?.node ?? native.el },
    setState: { value: (next) => {
      native.setState(next);
      if (state === next) return;
      state = next;
      if (preference) update();
    } },
    poke: { value: (kind) => {
      if (!sprite) return native.poke(kind);
      sprite.node.animate([{ transform: "translateY(0)" }, { transform: "translateY(-8%)" }, { transform: "translateY(0)" }], 360);
    } },
    destroy: { value: () => {
      destroyed = true;
      revision++;
      unsubscribe?.();
      clearSprite();
      native.destroy();
    } },
  });
}
