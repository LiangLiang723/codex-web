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

export function faviconSVG(favicon, paint, color) {
  const lenses = paint ? favicon.eyes.map((d) => `<path fill="${paint.eye}" d="${d}"/>`).join("") : "";
  return `<svg xmlns="${svgNamespace}" viewBox="10 10 44 44"><defs>${paint?.iconDefs() ?? ""}</defs><path fill="${paint?.body ?? color}" fill-rule="evenodd" d="${favicon.body}"/>${lenses}</svg>`;
}
