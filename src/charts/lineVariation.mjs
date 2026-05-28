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
const MAX_GRID_CELLS = 10;

/**
 * Calcula variación porcentual mes a mes para cada dataset.
 * Devuelve [{ datasetId, points: [{ fecha, value }] }] (value puede ser null).
 *
 * Los meses sin registro se tratan como 0 hits para anclar la línea en 0%
 * antes de la primera aparición del dataset (en vez de "flotar" en +X%).
 * Solo el primer mes del rango es null (no hay variación posible).
 */
function computeVariation(rows, allMonths) {
  const grouped = groupByDatasetMonth(rows);
  const series = [];
  for (const [datasetId, byMonth] of grouped) {
    const points = [];
    let prev = null;
    let avgHits = 0;
    let monthsWithData = 0;
    for (const month of allMonths) {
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
    series.push({
      datasetId,
      points,
      avgHits: monthsWithData > 0 ? avgHits / monthsWithData : 0,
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
  } = opts;

  const rows = await loadData();
  const filtered = filterRows(rows, { servicio, organizations, datasets, startMonth, endMonth });
  const scoped = organic ? filterOrganic(filtered) : filterNonOrganic(filtered);
  if (scoped.length === 0) {
    throw new Error("No hay datos para los filtros especificados.");
  }

  const months = uniqueMonths(scoped);
  const series = computeVariation(scoped, months);
  if (series.length === 0) throw new Error("No hay series para graficar.");

  const includeYear = shouldIncludeYear(months);
  const kind = organic ? "line-organic" : "line-non-organic";
  const subtitle = buildSubtitle({ servicio, organizations, kind });
  const titleMap = buildTitleMap(scoped);

  let svgString;
  if (display === "grid" && series.length > 1) {
    svgString = renderGrid({ series, months, includeYear, subtitle, label, titleMap });
  } else {
    svgString = renderJoint({ series, months, includeYear, subtitle, label, titleMap });
  }

  const finalPath = outputPath ?? defaultOutputPath({ kind: organic ? "line-organic" : "line-non-organic", organizations, datasets, display });
  return saveChart(svgString, finalPath);
}

function renderJoint({ series, months, includeYear, subtitle, label, titleMap }) {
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
  const [yMin, yMax] = d3.extent(yValues);
  const pad = Math.max(Math.abs(yMin ?? 0), Math.abs(yMax ?? 0)) * 0.1 || 1;
  const y = d3
    .scaleLinear()
    .domain([Math.min(0, (yMin ?? 0) - pad), Math.max(0, (yMax ?? 0) + pad)])
    .range([innerH, 0])
    .nice();

  drawYGrid(plot, y, innerW);
  drawZeroLine(plot, y, innerW);

  const line = d3
    .line()
    .defined((p) => p.value != null)
    .x((p) => x(p.fecha))
    .y((p) => y(p.value))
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

  const xAxisG = plot.append("g").attr("transform", `translate(0,${innerH})`);
  drawXAxis(xAxisG, x, months, includeYear);

  const yAxisG = plot.append("g");
  drawYAxis(yAxisG, y, { format: "signed-percent" });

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

function renderGrid({ series, months, includeYear, subtitle, label, titleMap }) {
  const cells = series.slice(0, MAX_GRID_CELLS);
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
    const [yMin, yMax] = d3.extent(yValues);
    const pad = Math.max(Math.abs(yMin ?? 0), Math.abs(yMax ?? 0)) * 0.1 || 1;
    const y = d3
      .scaleLinear()
      .domain([Math.min(0, (yMin ?? 0) - pad), Math.max(0, (yMax ?? 0) + pad)])
      .range([innerH, 0])
      .nice();

    drawYGrid(plot, y, innerW, { ticks: 3 });
    drawZeroLine(plot, y, innerW);

    const color = PONCHO_COLORS.series[i % PONCHO_COLORS.series.length];
    const line = d3
      .line()
      .defined((p) => p.value != null)
      .x((p) => x(p.fecha))
      .y((p) => y(p.value))
      .curve(d3.curveMonotoneX);
    plot
      .append("path")
      .datum(s.points)
      .attr("fill", "none")
      .attr("stroke", color)
      .attr("stroke-width", 1.8)
      .attr("d", line);

    drawXAxis(plot.append("g").attr("transform", `translate(0,${innerH})`), x, months, includeYear, { fontSize: 9 });
    drawYAxis(plot.append("g"), y, { format: "signed-percent", fontSize: 9, ticks: 3 });
  });

  return serialize();
}

function buildSubtitle({ servicio, organizations, kind }) {
  const parts = [CHART_DESCRIPTIONS[kind], `servicio: ${servicio}`];
  if (organizations) parts.push(`org: ${[].concat(organizations).join(", ")}`);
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
