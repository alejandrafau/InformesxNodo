import * as d3 from "d3";
import {
  loadData,
  filterRows,
  filterOrganic,
  filterNonOrganic,
  groupByDatasetMonth,
  uniqueMonths,
  buildTitleMap,
} from "../data.mjs";
import { createSvg, saveChart } from "../render.mjs";
import {
  PONCHO_COLORS,
  DIMENSIONS,
  FONT_FAMILY,
  CHART_DESCRIPTIONS,
} from "../theme.mjs";
import {
  drawTitle,
  drawXAxis,
  drawYAxis,
  drawYGrid,
  drawZeroLine,
  drawLegend,
  shouldIncludeYear,
  gridLayout,
  truncate,
} from "./_common.mjs";

const MAX_JOINT_SERIES = 20;
const MAX_GRID_CELLS = 6;
const SYMLOG_TICKS = [-100, -50, 0, 50, 100, 500, 1000, 5000, 10000, 50000, 100000, 500000];
const SYMLOG_TICKS_COMPACT = [-100, 0, 100, 1000, 10000, 100000];

/**
 * Escala Y para variación porcentual según el modo:
 *   "linear" → lineal (picos aplastan el resto)
 *   "symlog" → logarítmica simétrica: admite negativos y 0, comprime los picos
 *   "cap"    → lineal recortada en +cap%; los puntos recortados se marcan con ▲
 * Devuelve { y, tickValues, clamp }.
 */
function buildYScale(values, innerH, { mode = "linear", cap = 1000, compact = false } = {}) {
  const [yMin = 0, yMax = 0] = d3.extent(values);
  if (mode === "symlog") {
    const lo = Math.min(0, yMin);
    const hi = Math.max(0, yMax) * 1.15 || 1;
    const y = d3.scaleSymlog().constant(10).domain([lo, hi]).range([innerH, 0]);
    const candidates = compact ? SYMLOG_TICKS_COMPACT : SYMLOG_TICKS;
    const tickValues = candidates.filter((t) => t >= lo && t <= hi);
    return { y, tickValues, clamp: (v) => v };
  }
  const top = mode === "cap" ? Math.min(yMax, cap) : yMax;
  const pad = Math.max(Math.abs(yMin), Math.abs(top)) * 0.1 || 1;
  // En modo cap se deja aire arriba para el ▲ y su etiqueta
  const headroom = mode === "cap" && yMax > cap ? cap * 0.2 : 0;
  const y = d3
    .scaleLinear()
    .domain([Math.min(0, yMin - pad), Math.max(0, top + pad + headroom)])
    .range([innerH, 0])
    .nice();
  const clamp = mode === "cap" ? (v) => (v == null ? v : Math.min(v, cap)) : (v) => v;
  return { y, tickValues: null, clamp };
}

/**
 * Marca con ▲ y el valor real los puntos que superan el tope (modo "cap").
 * En joint, si varias series se recortan el mismo mes se rotula sólo la mayor.
 */
function drawCapMarkers(plot, x, y, seriesList, cap, { fontSize = 10 } = {}) {
  const yTop = y(cap);
  const labelByMonth = new Map();
  for (const { points, color } of seriesList) {
    for (const p of points) {
      if (p.value == null || p.value <= cap) continue;
      plot
        .append("path")
        .attr("d", d3.symbol(d3.symbolTriangle, 36)())
        .attr("transform", `translate(${x(p.fecha)},${yTop - 6})`)
        .attr("fill", color);
      if (!labelByMonth.has(p.fecha) || labelByMonth.get(p.fecha) < p.value) {
        labelByMonth.set(p.fecha, p.value);
      }
    }
  }
  // Meses cercanos alternan altura para que las etiquetas no se pisen
  let prevIdx = -Infinity;
  let raised = false;
  const domain = x.domain();
  const labels = [...labelByMonth].sort((a, b) => domain.indexOf(a[0]) - domain.indexOf(b[0]));
  for (const [fecha, value] of labels) {
    const idx = domain.indexOf(fecha);
    raised = idx - prevIdx <= 2 ? !raised : false;
    prevIdx = idx;
    plot
      .append("text")
      .attr("x", x(fecha))
      .attr("y", yTop - 14 - (raised ? fontSize + 3 : 0))
      .attr("text-anchor", "middle")
      .attr("font-family", FONT_FAMILY.body)
      .attr("font-weight", 600)
      .attr("font-size", fontSize)
      .attr("fill", PONCHO_COLORS.text)
      .text(`+${Math.round(value).toLocaleString("es-AR")}%`);
  }
}

function yScaleNote(mode, cap) {
  if (mode === "symlog") return "escala logarítmica";
  if (mode === "cap") return `eje recortado en +${cap.toLocaleString("es-AR")}%`;
  return null;
}

function prevMonthStr(monthStr) {
  const [year, month] = monthStr.split("-").map(Number);
  if (month === 1) return `${year - 1}-12`;
  return `${year}-${String(month - 1).padStart(2, "0")}`;
}

/**
 * Calcula variación porcentual mes a mes para cada dataset.
 * Devuelve [{ datasetId, points: [{ fecha, value }] }] (value puede ser null).
 *
 * prevMonthHits: Map<datasetId, hits> con los hits del mes anterior al rango,
 * usados para que el primer mes del rango tenga variación en vez de null.
 */
function computeVariation(rows, allMonths, prevMonthHits = new Map()) {
  const grouped = groupByDatasetMonth(rows);
  const series = [];
  for (const [datasetId, byMonth] of grouped) {
    const points = [];
    let prev = prevMonthHits.has(datasetId) ? prevMonthHits.get(datasetId) : null;
    let avgHits = 0;
    let monthsWithData = 0;
    // Meses anteriores a la primera aparición del dataset no tienen variación
    // (si no, su alta se vería como un salto desde 0)
    const firstMonth = allMonths.find((m) => (byMonth.get(m) ?? 0) > 0);
    for (const month of allMonths) {
      if (prev == null && month < firstMonth) {
        points.push({ fecha: month, value: null, hits: 0 });
        continue;
      }
      const hits = byMonth.get(month) ?? 0;
      avgHits += hits;
      if (hits > 0) monthsWithData += 1;
      if (prev == null) {
        points.push({ fecha: month, value: null, hits });
      } else {
        const denom = prev === 0 ? 1 : prev;
        const v = ((hits - prev) / denom) * 100;
        points.push({ fecha: month, value: v, hits });
      }
      prev = hits;
    }
    const maxVariation = Math.max(
      0,
      ...points.filter((p) => p.value != null).map((p) => Math.abs(p.value))
    );
    series.push({
      datasetId,
      points,
      avgHits: monthsWithData > 0 ? avgHits / monthsWithData : 0,
      maxVariation,
    });
  }
  series.sort((a, b) => b.avgHits - a.avgHits);
  return series;
}

async function renderLineVariation(opts, { organic, label }) {
  const {
    servicio = "portal",
    organizations = null,
    datasets = null,
    startMonth = null,
    endMonth = null,
    display = "joint",
    outputPath,
    csvPath,
    yScale: yScaleMode = "linear",
    cap = 1000,
  } = opts;

  const rows = await loadData(csvPath);
  const filtered = filterRows(rows, { servicio, organizations, datasets, startMonth, endMonth });
  const scoped = organic ? filterOrganic(filtered) : filterNonOrganic(filtered);
  if (scoped.length === 0) {
    throw new Error("No hay datos para los filtros especificados.");
  }

  // Load the month before startMonth so the first displayed month has a valid variation
  const prevMonthHits = new Map();
  if (startMonth) {
    const pm = prevMonthStr(startMonth);
    const prevFiltered = filterRows(rows, { servicio, organizations, datasets, startMonth: pm, endMonth: pm });
    const prevScoped = organic ? filterOrganic(prevFiltered) : filterNonOrganic(prevFiltered);
    const prevGrouped = groupByDatasetMonth(prevScoped);
    const prevKey = `${pm}-01`;
    for (const [dsId, byMonth] of prevGrouped) {
      prevMonthHits.set(dsId, byMonth.get(prevKey) ?? 0);
    }
  }

  const months = uniqueMonths(filtered);
  const series = computeVariation(scoped, months, prevMonthHits);
  if (series.length === 0) throw new Error("No hay series para graficar.");

  const includeYear = shouldIncludeYear(months);
  const kind = organic ? "line-organic" : "line-non-organic";
  const subtitle = buildSubtitle({ servicio, organizations, kind, note: yScaleNote(yScaleMode, cap) });
  const scaleOpts = { mode: yScaleMode, cap };
  const titleMap = buildTitleMap(scoped);

  let svgString;
  if (display === "grid" && series.length > 1) {
    svgString = renderGrid({ series, months, includeYear, subtitle, label, titleMap, scaleOpts });
  } else {
    svgString = renderJoint({ series, months, includeYear, subtitle, label, titleMap, scaleOpts });
  }

  const finalPath = outputPath ?? defaultOutputPath({ kind: organic ? "line-organic" : "line-non-organic", organizations, datasets, display });
  return saveChart(svgString, finalPath);
}

function renderJoint({ series, months, includeYear, subtitle, label, titleMap, scaleOpts }) {
  const { width, height } = DIMENSIONS.single;
  const margin = { ...DIMENSIONS.margin };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom - 30; // sitio leyenda

  const topSeries = series.slice(0, MAX_JOINT_SERIES);

  const { svg, serialize } = createSvg(width, height);

  drawTitle(svg, {
    width,
    title: `Variación porcentual mes a mes — Consultas ${label}`,
    subtitle,
    source: "Fuente: datos.gob.ar · Elaboración propia",
  });

  const plot = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

  const x = d3.scalePoint().domain(months).range([0, innerW]).padding(0.5);

  const yValues = topSeries.flatMap((s) => s.points.map((p) => p.value).filter((v) => v != null));
  const { y, tickValues, clamp } = buildYScale(yValues, innerH, scaleOpts);

  drawYGrid(plot, y, innerW, { tickValues });
  drawZeroLine(plot, y, innerW);

  const line = d3
    .line()
    .defined((p) => p.value != null)
    .x((p) => x(p.fecha))
    .y((p) => y(clamp(p.value)))
    .curve(d3.curveMonotoneX);

  topSeries.forEach((s, i) => {
    const color = PONCHO_COLORS.series[i % PONCHO_COLORS.series.length];
    plot
      .append("path")
      .datum(s.points)
      .attr("fill", "none")
      .attr("stroke", color)
      .attr("stroke-width", topSeries.length > 6 ? 1.4 : 2)
      .attr("d", line);
  });

  if (scaleOpts.mode === "cap") {
    drawCapMarkers(
      plot, x, y,
      topSeries.map((s, i) => ({ points: s.points, color: PONCHO_COLORS.series[i % PONCHO_COLORS.series.length] })),
      scaleOpts.cap
    );
  }

  const xAxisG = plot.append("g").attr("transform", `translate(0,${innerH})`);
  drawXAxis(xAxisG, x, months, includeYear);

  const yAxisG = plot.append("g");
  drawYAxis(yAxisG, y, { format: "signed-percent", tickValues });

  // Leyenda
  const legendItems = topSeries.map((s, i) => ({
    label: truncate(titleMap.get(s.datasetId) ?? s.datasetId, 60),
    color: PONCHO_COLORS.series[i % PONCHO_COLORS.series.length],
  }));
  drawLegend(svg, legendItems, {
    x: margin.left,
    y: margin.top + innerH + 50,
    maxWidth: innerW,
  });

  return serialize();
}

function renderGrid({ series, months, includeYear, subtitle, label, titleMap, scaleOpts }) {
  const cells = [...series]
    .filter((s) => { const t = titleMap.get(s.datasetId); return t && t.trim() !== ""; })
    .sort((a, b) => b.maxVariation - a.maxVariation)
    .slice(0, MAX_GRID_CELLS);
  const { rows, cols } = gridLayout(cells.length, 2);
  const cell = DIMENSIONS.gridCell;
  const headerH = 100;
  const footerH = 24;
  const width = cell.width * cols + 60;
  const height = headerH + rows * cell.height + footerH;

  const { svg, serialize } = createSvg(width, height);
  drawTitle(svg, {
    width,
    title: `Variación porcentual mes a mes — Consultas ${label}`,
    subtitle,
    source: "Fuente: datos.gob.ar · Elaboración propia",
  });

  const margin = { ...DIMENSIONS.marginGrid };
  cells.forEach((s, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const ox = 30 + col * cell.width;
    const oy = headerH + row * cell.height;
    const innerW = cell.width - margin.left - margin.right;
    const innerH = cell.height - margin.top - margin.bottom;

    const g = svg.append("g").attr("transform", `translate(${ox},${oy})`);
    g.append("text")
      .attr("x", margin.left)
      .attr("y", 16)
      .attr("font-family", FONT_FAMILY.body)
      .attr("font-weight", 600)
      .attr("font-size", 12)
      .attr("fill", PONCHO_COLORS.primary)
      .text(truncate(titleMap.get(s.datasetId) ?? s.datasetId, 55));

    const plot = g.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
    const x = d3.scalePoint().domain(months).range([0, innerW]).padding(0.5);
    const yValues = s.points.map((p) => p.value).filter((v) => v != null);
    const { y, tickValues, clamp } = buildYScale(yValues, innerH, { ...scaleOpts, compact: true });

    drawYGrid(plot, y, innerW, { ticks: 3, tickValues });
    drawZeroLine(plot, y, innerW);

    const color = PONCHO_COLORS.series[i % PONCHO_COLORS.series.length];
    const line = d3
      .line()
      .defined((p) => p.value != null)
      .x((p) => x(p.fecha))
      .y((p) => y(clamp(p.value)))
      .curve(d3.curveMonotoneX);
    plot
      .append("path")
      .datum(s.points)
      .attr("fill", "none")
      .attr("stroke", color)
      .attr("stroke-width", 1.8)
      .attr("d", line);

    if (scaleOpts.mode === "cap") {
      drawCapMarkers(plot, x, y, [{ points: s.points, color }], scaleOpts.cap, { fontSize: 9 });
    }

    drawXAxis(plot.append("g").attr("transform", `translate(0,${innerH})`), x, months, includeYear, { fontSize: 9 });
    drawYAxis(plot.append("g"), y, { format: "signed-percent", fontSize: 9, ticks: 3, tickValues });
  });

  return serialize();
}

function buildSubtitle({ servicio, organizations, kind, note }) {
  const parts = [CHART_DESCRIPTIONS[kind], `servicio: ${servicio}`];
  if (organizations) parts.push(`org: ${[].concat(organizations).join(", ")}`);
  if (note) parts.push(note);
  return parts.join(" · ");
}

function defaultOutputPath({ kind, organizations, datasets, display }) {
  const tag = [].concat(datasets || organizations || ["all"]).join("_");
  return `output/${kind}_${tag}_${display}.svg`;
}

export function lineVariationOrganic(options) {
  return renderLineVariation(options, { organic: true, label: "orgánicas" });
}

export function lineVariationNonOrganic(options) {
  return renderLineVariation(options, { organic: false, label: "no orgánicas" });
}
