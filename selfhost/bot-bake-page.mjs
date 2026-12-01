import { favicon, materialOutline, materials } from "/anatomy.mjs";
import { faviconSVG, texturePattern } from "/paint.mjs";

const palettes = new Map();
async function loadMaterial(kind) {
  const api = await import("/" + materials[kind]);
  if (api.subscribeReady) {
    let unsubscribe;
    await new Promise((resolve) => {
      unsubscribe = api.subscribeReady((ready) => { if (ready) resolve(); });
    });
    unsubscribe();
  }
  return api;
}

async function textures({ material, shape, colors, resolution, bodyOnly }) {
  // 打包和浏览器直接使用同一份着色器产物，保留原版反射、染色与眼珠高光。
  if (!palettes.has(material)) palettes.set(material, loadMaterial(material));
  const api = await palettes.get(material);
  const path = materialOutline(shape);
  return colors.map((value) => {
    const color = "#" + value;
    const pixels = api.getTextures(path, color, resolution, bodyOnly);
    if (!pixels?.outline) throw new Error(`Original ${material} renderer did not produce ${shape} ${color}`);
    const result = { body: pixels.outline.toDataURL("image/png") };
    if (bodyOnly) return result;
    result.eye = pixels.eye.toDataURL("image/png");
    result.surface = pixels.surface.toDataURL("image/png");
    const sample = pixels.surface.getContext("2d").getImageData(pixels.surface.width / 2, pixels.surface.height / 2, 1, 1).data;
    result.stroke = `rgb(${sample[0]} ${sample[1]} ${sample[2]})`;
    const body = texturePattern(document, "body", result.body);
    const eye = texturePattern(document, "eye", result.eye);
    result.icon = faviconSVG(favicon, {
      body: "url(#body)", eye: "url(#eye)", iconDefs: () => body.outerHTML + eye.outerHTML,
    }, color);
    return result;
  });
}
globalThis.botBaker = { textures };
