import * as d3 from "d3";
import {
  PONCHO_COLORS,
  MESES_ES,
  FONT_FAMILY,
  DIMENSIONS,
  formatMonthLabel,
} from "../theme.mjs";

/**
 * Decide si los labels del eje X deben incluir año.
 */
export function shouldIncludeYear(months) {
  if (months.length === 0) return false;
  const years = new Set(months.map((m) => m.slice(0, 4)));
  return years.size > 1 || months.length > 12;
}

/**
 * Dibuja título y subtítulo en la parte superior del SVG.
 */
export function drawTitle(svg, { width, title, subtitle, source }) {
  const g = svg.append("g").attr("class", "title-block");
  g.append("text")
    .attr("class", "chart-title")
    .attr("x", 24)
    .attr("y", DIMENSIONS.titleBaselineY)
    .attr("fill", PONCHO_COLORS.primary)
    .attr("font-family", FONT_FAMILY.title)
    .attr("font-weight", 700)
    .attr("font-size", DIMENSIONS.titleSize)
    .attr("letter-spacing", "-0.01em")
    .text(title);
  if (subtitle) {
    g.append("text")
      .attr("x", 24)
      .attr("y", DIMENSIONS.subtitleY)
      .attr("fill", PONCHO_COLORS.textMuted)
      .attr("font-family", FONT_FAMILY.body)
      .attr("font-size", 12)
      .text(subtitle);
  }
  if (source) {
    g.append("text")
      .attr("x", 24)
      .attr("y", svg.attr("height") - 12)
      .attr("fill", PONCHO_COLORS.textMuted)
      .attr("font-family", FONT_FAMILY.body)
      .attr("font-size", 10)
      .text(source);
  }
}

/**
 * Eje X temporal con meses en español. Recibe `xScale` (scalePoint o scaleBand).
 */
export function drawXAxis(group, xScale, months, includeYear, opts = {}) {
  const { fontSize = 11, color = PONCHO_COLORS.textMuted } = opts;
  const axis = d3
    .axisBottom(xScale)
    .tickFormat((d) => formatMonthLabel(d, includeYear))
    .tickSizeOuter(0)
    .tickSizeInner(4);

  // Si hay muchos meses, reducir cantidad de ticks
  if (months.length > 14) {
    const step = Math.ceil(months.length / 12);
    axis.tickValues(months.filter((_, i) => i % step === 0));
  }

  const g = group.call(axis);
  g.selectAll("line").attr("stroke", color);
  g.selectAll("path").attr("stroke", "none");
  g.selectAll("text")
    .attr("fill", color)
    .attr("font-family", FONT_FAMILY.body)
    .attr("font-size", fontSize);
  return g;
}

/**
 * Eje Y numérico. format: "percent", "comma" o función.
 */
export function drawYAxis(group, yScale, opts = {}) {
  const {
    format = "comma",
    fontSize = 11,
    color = PONCHO_COLORS.textMuted,
    ticks = 5,
    tickValues = null,
  } = opts;

  let tickFormat;
  if (typeof format === "function") tickFormat = format;
  else if (format === "percent") tickFormat = (d) => `${d.toFixed(0)}%`;
  else if (format === "signed-percent")
    tickFormat = (d) => `${d > 0 ? "+" : ""}${d.toFixed(0)}%`;
  else tickFormat = d3.format("~s");

  const axis = d3
    .axisLeft(yScale)
    .ticks(ticks)
    .tickFormat(tickFormat)
    .tickSizeOuter(0)
    .tickSizeInner(4);
  if (tickValues) axis.tickValues(tickValues);
  const g = group.call(axis);
  g.selectAll("line").attr("stroke", color);
  g.selectAll("path").attr("stroke", "none");
  g.selectAll("text")
    .attr("fill", color)
    .attr("font-family", FONT_FAMILY.body)
    .attr("font-size", fontSize);
  return g;
}

/**
 * Grilla horizontal sutil.
 */
export function drawYGrid(group, yScale, innerWidth, opts = {}) {
  const { ticks = 5, tickValues = null } = opts;
  group
    .selectAll("line.y-grid")
    .data(tickValues ?? yScale.ticks(ticks))
    .enter()
    .append("line")
    .attr("class", "y-grid")
    .attr("x1", 0)
    .attr("x2", innerWidth)
    .attr("y1", (d) => yScale(d))
    .attr("y2", (d) => yScale(d))
    .attr("stroke", PONCHO_COLORS.gridLine)
    .attr("stroke-opacity", 0.5)
    .attr("stroke-width", 1);
}

/**
 * Línea de referencia y=0.
 */
export function drawZeroLine(group, yScale, innerWidth) {
  if (yScale.domain()[0] >= 0) return;
  group
    .append("line")
    .attr("x1", 0)
    .attr("x2", innerWidth)
    .attr("y1", yScale(0))
    .attr("y2", yScale(0))
    .attr("stroke", PONCHO_COLORS.zeroLine)
    .attr("stroke-opacity", 0.6)
    .attr("stroke-width", 1)
    .attr("stroke-dasharray", "4 4");
}

/**
 * Leyenda horizontal de círculos+texto. items = [{ label, color }]
 */
export function drawLegend(svg, items, { x, y, maxWidth, fontSize = 11 }) {
  const g = svg.append("g").attr("class", "legend").attr("transform", `translate(${x},${y})`);
  let cx = 0;
  let cy = 0;
  const rowH = 18;
  const padding = 18;

  items.forEach((it) => {
    const labelText = it.label;
    // Aproximación de ancho de label
    const itemWidth = 14 + labelText.length * 6.2 + padding;
    if (cx + itemWidth > maxWidth) {
      cx = 0;
      cy += rowH;
    }
    const item = g.append("g").attr("transform", `translate(${cx},${cy})`);
    item
      .append("circle")
      .attr("cx", 5)
      .attr("cy", -3)
      .attr("r", 5)
      .attr("fill", it.color);
    item
      .append("text")
      .attr("x", 14)
      .attr("y", 0)
      .attr("font-family", FONT_FAMILY.body)
      .attr("font-size", fontSize)
      .attr("fill", PONCHO_COLORS.text)
      .text(labelText);
    cx += itemWidth;
  });

  return { height: cy + rowH };
}

/**
 * Helpers de grilla (small multiples).
 */
export function gridLayout(n, cols = 2) {
  const rows = Math.ceil(n / cols);
  return { rows, cols };
}

/**
 * Trunca un texto con ellipsis al máximo de caracteres dado.
 */
export function truncate(str, maxChars) {
  if (!str) return "";
  if (str.length <= maxChars) return str;
  return str.slice(0, Math.max(1, maxChars - 1)).trimEnd() + "…";
}
