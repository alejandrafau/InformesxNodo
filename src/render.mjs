import { JSDOM } from "jsdom";
import * as d3 from "d3";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { FONTS_CSS_DEFS, PONCHO_COLORS } from "./theme.mjs";

const FONTS_DIR = resolve("fonts");

/**
 * Crea un SVG vacío usando jsdom + d3. Devuelve { svg, document, serialize }.
 */
export function createSvg(width, height) {
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>");
  const document = dom.window.document;
  const body = d3.select(document.body);
  const svg = body
    .append("svg")
    .attr("xmlns", "http://www.w3.org/2000/svg")
    .attr("width", width)
    .attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`)
    .style("background", PONCHO_COLORS.background);

  // Defs con fonts y fondo
  svg.append("g").attr("class", "defs-host").html(FONTS_CSS_DEFS);
  svg
    .append("rect")
    .attr("width", width)
    .attr("height", height)
    .attr("fill", PONCHO_COLORS.background);

  return {
    svg,
    document,
    serialize: () => body.html(),
  };
}

/**
 * Guarda SVG y PNG en outputPath. outputPath puede ser ".svg" o sin extensión.
 */
export async function saveChart(svgString, outputPath) {
  const svgPath = outputPath.endsWith(".svg") ? outputPath : `${outputPath}.svg`;
  const pngPath = svgPath.replace(/\.svg$/, ".png");

  await mkdir(dirname(svgPath), { recursive: true });
  await writeFile(svgPath, svgString, "utf8");

  // NOTA: usar `fontDirs` en lugar de `fontBuffers` — en resvg-js 2.6.2
  // pasar `fontBuffers` desactiva silenciosamente `fitTo`.
  const resvg = new Resvg(svgString, {
    background: "#FFFFFF",
    fitTo: { mode: "zoom", value: 2 }, // PNG a 2x para mayor nitidez
    font: {
      fontDirs: [FONTS_DIR],
      loadSystemFonts: true,
      defaultFontFamily: "Montserrat",
      sansSerifFamily: "Montserrat",
      serifFamily: "Lora",
    },
    textRendering: 2, // geometricPrecision
    shapeRendering: 2,
    imageRendering: 0,
  });
  const pngData = resvg.render().asPng();
  await writeFile(pngPath, pngData);

  return { svgPath, pngPath };
}
