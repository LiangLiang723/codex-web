export const svgNamespace = "http://www.w3.org/2000/svg";

export function texturePattern(document, id, source) {
  const pattern = document.createElementNS(svgNamespace, "pattern");
  pattern.id = id;
  pattern.setAttribute("width", "1");
  pattern.setAttribute("height", "1");
  pattern.setAttribute("patternContentUnits", "objectBoundingBox");
  const image = pattern.appendChild(document.createElementNS(svgNamespace, "image"));
  image.setAttribute("href", source);
  image.setAttribute("width", "1");
  image.setAttribute("height", "1");
  image.setAttribute("preserveAspectRatio", "none");
  return pattern;
}

export function tintFilter(document, id, color) {
  const filter = document.createElementNS(svgNamespace, "filter");
  filter.id = id;
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const transfer = filter.appendChild(document.createElementNS(svgNamespace, "feComponentTransfer"));
  for (const [index, channel] of [..."RGB"].entries()) {
    const value = Number.parseInt(color.slice(1 + 2 * index, 3 + 2 * index), 16) / 255;
    const tone = transfer.appendChild(document.createElementNS(svgNamespace, `feFunc${channel}`));
    tone.setAttribute("type", "table");
    tone.setAttribute("tableValues", `0 ${0.24 * value} ${0.58 * value} ${value} 1`);
  }
  return filter;
}

export function faviconSVG(favicon, paint, color) {
  const lenses = paint ? favicon.eyes.map((d) => `<path fill="${paint.eye}" d="${d}"/>`).join("") : "";
  return `<svg xmlns="${svgNamespace}" viewBox="10 10 44 44"><defs>${paint?.iconDefs() ?? ""}</defs><path fill="${paint?.body ?? color}" fill-rule="evenodd" d="${favicon.body}"/>${lenses}</svg>`;
}
