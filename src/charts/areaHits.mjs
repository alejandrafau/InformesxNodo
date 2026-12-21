import * as d3 from "d3";
import {
  loadData,
  filterRows,
  filterOrganic,
  filterNonOrganic,
  groupByDatasetMonthCategoria,
  uniqueMonths,
  buildTitleMap,
} from "../data.mjs";
import { createSvg, saveChart } from "../render.mjs";
import {
  PONCHO_COLORS,
  DIMENSIONS,
  FONT_FAMILY,
  CATEGORIAS_ORGANICAS,
  CATEGORIAS_NO_ORGANICAS,
  CATEGORIA_LABELS,
  CATEGORIA_COLORS_ORG,
  CATEGORIA_COLORS_NO_ORG,
  CHART_DESCRIPTIONS,
} from "../theme.mjs";
import {
  drawTitle,
  drawXAxis,
  drawYAxis,
  drawYGrid,
  drawLegend,
  shouldIncludeYear,
  gridLayout,
  truncate,
} from "./_common.mjs";

const MAX_GRID_CELLS = 10;

/**
 * Construye, para cada dataset, una serie [{ fecha, [cat]: hits, ... }]
 * agregando por categoría dentro de cada mes.
 */
function buildStacked(rows, allMonths, categorias) {
  const grouped = groupByDatasetMonthCategoria(rows);
  const series = [];
  for (const [datasetId, byMonth] of grouped) {
    const rowsArr = [];
    let totalHits = 0;
    for (const month of allMonths) {
      const byCat = byMonth.get(month);
      const point = { fecha: month };
      for (const c of categorias) {
        const v = byCat?.get(c) ?? 0;
        point[c] = v;
        totalHits += v;
      }
      rowsArr.push(point);
    }
    series.push({ datasetId, data: rowsArr, totalHits });
  }
  series.sort((a, b) => b.totalHits - a.totalHits);
  return series;
}

async function renderAreaHits(opts, { organic, label }) {
  const {
    servicio = "portal",
    organizations = null,
    datasets = null,
    startMonth = null,
    endMonth = null,
    display = "joint",
    outputPath,
    csvPath,
  } = opts;

  const rows = await loadData(csvPath);
  const filtered = filterRows(rows, { servicio, organizations, datasets, startMonth, endMonth });
  const scoped = organic ? filterOrganic(filtered) : filterNonOrganic(filtered);
  if (scoped.length === 0) throw new Error("No hay datos para los filtros especificados.");

  const months = uniqueMonths(filtered);
  const presentes = new Set(scoped.map((r) => r.categoria));
  const categorias = (organic ? CATEGORIAS_ORGANICAS : CATEGORIAS_NO_ORGANICAS).filter((c) => presentes.has(c));
  const colorsMap = organic ? CATEGORIA_COLORS_ORG : CATEGORIA_COLORS_NO_ORG;
  const series = buildStacked(scoped, months, categorias);
  const includeYear = shouldIncludeYear(months);
  const kind = organic ? "area-organic" : "area-non-organic";
  const subtitle = buildSubtitle({ servicio, organizations, kind });
  const titleMap = buildTitleMap(scoped);

  let svgString;
  if (display === "grid" && series.length > 1) {
    svgString = renderGrid({
      series,
      months,
      categorias,
      colorsMap,
      includeYear,
      subtitle,
      label,
      titleMap,
    });
  } else {
    svgString = renderJoint({
      series,
      months,
      categorias,
      colorsMap,
      includeYear,
      subtitle,
      label,
      titleMap,
    });
  }

  const finalPath = outputPath ?? defaultOutputPath({ kind: organic ? "area-organic" : "area-non-organic", organizations, datasets, display });
  return saveChart(svgString, finalPath);
}

/**
 * Joint mode: agrega todos los datasets seleccionados en una sola serie por mes.
 */
function renderJoint({ series, months, categorias, colorsMap, includeYear, subtitle, label, titleMap }) {
  const { width, height } = DIMENSIONS.single;
  const margin = { ...DIMENSIONS.margin };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom - 30;

  // Agregamos por mes/categoria a través de todos los datasets
  const aggregated = months.map((m) => {
    const point = { fecha: m };
    for (const c of categorias) {
      point[c] = series.reduce((acc, s) => {
        const row = s.data.find((d) => d.fecha === m);
        return acc + (row?.[c] ?? 0);
      }, 0);
    }
    return point;
  });

  const stack = d3.stack().keys(categorias);
  const layers = stack(aggregated);

  const { svg, serialize } = createSvg(width, height);
  drawTitle(svg, {
    width,
    title: `Hits por origen — Consultas ${label}`,
    subtitle,
    source: "Fuente: datos.gob.ar · Elaboración propia",
  });

  const plot = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

  const x = d3.scalePoint().domain(months).range([0, innerW]).padding(0.5);
  const yMax = d3.max(layers, (layer) => d3.max(layer, (d) => d[1])) || 1;
  const y = d3.scaleLinear().domain([0, yMax]).range([innerH, 0]).nice();

  drawYGrid(plot, y, innerW);

  const area = d3
    .area()
    .x((d) => x(d.data.fecha))
    .y0((d) => y(d[0]))
    .y1((d) => y(d[1]))
    .curve(d3.curveMonotoneX);

  layers.forEach((layer) => {
    plot
      .append("path")
      .datum(layer)
      .attr("fill", colorsMap[layer.key])
      .attr("fill-opacity", 0.85)
      .attr("stroke", colorsMap[layer.key])
      .attr("stroke-width", 0.5)
      .attr("d", area);
  });

  drawXAxis(plot.append("g").attr("transform", `translate(0,${innerH})`), x, months, includeYear);
  drawYAxis(plot.append("g"), y, { format: "comma" });

  const legendItems = categorias.map((c) => ({
    label: CATEGORIA_LABELS[c] ?? c,
    color: colorsMap[c],
  }));
  drawLegend(svg, legendItems, {
    x: margin.left,
    y: margin.top + innerH + 50,
    maxWidth: innerW,
  });

  return serialize();
}

function renderGrid({ series, months, categorias, colorsMap, includeYear, subtitle, label, titleMap }) {
  const cells = series.slice(0, MAX_GRID_CELLS);
  const { rows, cols } = gridLayout(cells.length, 2);
  const cell = DIMENSIONS.gridCell;
  const headerH = 110;
  const footerH = 50;
  const width = cell.width * cols + 60;
  const height = headerH + rows * cell.height + footerH;

  const { svg, serialize } = createSvg(width, height);
  drawTitle(svg, {
    width,
    title: `Hits por origen — Consultas ${label}`,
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

    const stack = d3.stack().keys(categorias);
    const layers = stack(s.data);
    const plot = g.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
    const x = d3.scalePoint().domain(months).range([0, innerW]).padding(0.5);
    const yMax = d3.max(layers, (layer) => d3.max(layer, (d) => d[1])) || 1;
    const y = d3.scaleLinear().domain([0, yMax]).range([innerH, 0]).nice();

    drawYGrid(plot, y, innerW, { ticks: 3 });

    const area = d3
      .area()
      .x((d) => x(d.data.fecha))
      .y0((d) => y(d[0]))
      .y1((d) => y(d[1]))
      .curve(d3.curveMonotoneX);

    layers.forEach((layer) => {
      plot
        .append("path")
        .datum(layer)
        .attr("fill", colorsMap[layer.key])
        .attr("fill-opacity", 0.85)
        .attr("d", area);
    });

    drawXAxis(plot.append("g").attr("transform", `translate(0,${innerH})`), x, months, includeYear, { fontSize: 9 });
    drawYAxis(plot.append("g"), y, { format: "comma", fontSize: 9, ticks: 3 });
  });

  // Leyenda global
  const legendItems = categorias.map((c) => ({
    label: CATEGORIA_LABELS[c] ?? c,
    color: colorsMap[c],
  }));
  drawLegend(svg, legendItems, {
    x: 30,
    y: headerH + rows * cell.height + 20,
    maxWidth: width - 60,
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

export function areaHitsOrganic(options) {
  return renderAreaHits(options, { organic: true, label: "orgánicas" });
}

export function areaHitsNonOrganic(options) {
  return renderAreaHits(options, { organic: false, label: "no orgánicas" });
}
