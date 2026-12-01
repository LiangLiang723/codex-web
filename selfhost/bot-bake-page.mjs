import { createBakeBot, favicon, materialOutline } from "/anatomy.mjs";
import { getSoftwareTextures } from "/materials.mjs";
import { faviconSVG, texturePattern } from "/paint.mjs";

function webp(canvas) {
  if (!canvas) throw new Error("Missing baked texture");
  const result = canvas.toDataURL("image/webp", 0.9);
  if (!result.startsWith("data:image/webp;base64,")) throw new Error("WebP encoding failed");
  return result;
}

function svgPaint(material, color, textures) {
  const nodes = ["body", "eye", "surface"].map((key) => texturePattern(document, key, textures[key]));
  return {
    nodes,
    paint: {
      mode: material, color, body: "url(#body)", eye: "url(#eye)", surface: "url(#surface)",
      stroke: textures.stroke, iconDefs: () => nodes.slice(0, 2).map((node) => node.outerHTML).join(""),
    },
  };
}

function textures({ material, shape, color, resolution, bodyOnly }) {
  const pixels = getSoftwareTextures(material, materialOutline(shape), color, resolution, bodyOnly);
  const result = { body: webp(pixels?.outline) };
  if (bodyOnly) return result;
  result.eye = webp(pixels.eye);
  result.surface = webp(pixels.surface);
  const { surface } = pixels;
  const [red, green, blue] = surface.getContext("2d")
    .getImageData(surface.width / 2, surface.height / 2, 1, 1).data;
  result.stroke = `rgb(${red} ${green} ${blue})`;
  if (shape === "sphere") result.icon = faviconSVG(favicon, svgPaint(material, color, result).paint, color);
  return result;
}

function drawMask(context, node) {
  if (node.localName === "defs") return;
  context.save();
  const transforms = node.transform?.baseVal;
  for (let i = 0; i < (transforms?.numberOfItems ?? 0); i++) {
    const { a, b, c, d, e, f } = transforms.getItem(i).matrix;
    context.transform(a, b, c, d, e, f);
  }
  const opacity = node.getAttribute("opacity");
  if (opacity !== null) context.globalAlpha *= Number(opacity);
  const pathData = node.getAttribute("d");
  const circle = node.localName === "circle";
  if (pathData || circle) {
    const path = pathData ? new Path2D(pathData) : new Path2D();
    if (circle) path.arc(Number(node.getAttribute("cx")), Number(node.getAttribute("cy")),
      Number(node.getAttribute("r")), 0, 2 * Math.PI);
    const clip = node.getAttribute("clip-path");
    if (clip) {
      const outline = document.getElementById(clip.slice(5, -1))?.firstElementChild?.getAttribute("d");
      if (outline) context.clip(new Path2D(outline));
    }
    const fill = node.getAttribute("fill");
    if (fill && fill !== "none") {
      // 白色记录身体和装饰，黑色记录受 Anatomy 当帧轮廓约束的眼睛。
      context.fillStyle = fill === "#000000" ? "#000" : "#fff";
      context.fill(path, node.getAttribute("fill-rule") === "evenodd" ? "evenodd" : "nonzero");
    }
    if (node.hasAttribute("stroke-width")) {
      context.strokeStyle = "#fff";
      context.lineWidth = Number(node.getAttribute("stroke-width"));
      context.lineCap = node.getAttribute("stroke-linecap") ?? "butt";
      context.lineJoin = node.getAttribute("stroke-linejoin") ?? "miter";
      const dashes = node.getAttribute("stroke-dasharray");
      if (dashes) context.setLineDash(dashes.split(/\s+/u).map(Number));
      context.stroke(path);
    }
  } else {
    for (const child of node.children) drawMask(context, child);
  }
  context.restore();
}

async function animation(shape, state, { size, framesPerSecond, count, columns }) {
  const sheet = document.createElement("canvas");
  sheet.width = size * columns;
  sheet.height = size * Math.ceil(count / columns);
  const context = sheet.getContext("2d");
  const player = createBakeBot(document.body, {
    state, shape, size, frozenAt: 0, firstPhase: 0, seed: "baked-animation",
    theme: { inkPaint: "#ffffff", spotPaint: "#000000", cutout: false },
  });
  try {
    await player.ready;
    const svg = player.el;
    if (!svg) throw new Error("Anatomy did not create the animation player");
    for (let index = 0; index < count; index++) {
      if (index) player.step(60 / framesPerSecond);
      context.save();
      context.translate((index % columns) * size, Math.floor(index / columns) * size);
      context.beginPath();
      context.rect(0, 0, size, size);
      context.clip();
      drawMask(context, svg);
      context.restore();
    }
    return webp(sheet);
  } finally {
    player.destroy();
  }
}

globalThis.botBaker = {
  textures: ({ colors, ...options }) => colors.map((color) => textures({ color: `#${color}`, ...options })),
  async animations({ shape, size, framesPerSecond, motions }) {
    const sheets = [];
    for (const [state, layout] of Object.entries(motions)) {
      sheets.push(await animation(shape, state, { size, framesPerSecond, ...layout }));
    }
    return sheets;
  },
};
