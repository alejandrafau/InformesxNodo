import * as d3 from "d3";
import {
  loadData,
  filterRows,
  filterOrganic,
  filterNonOrganic,
  datasetSummary,
} from "../data.mjs";
import { createSvg, saveChart } from "../render.mjs";
import { PONCHO_COLORS, DIMENSIONS, FONT_FAMILY, CHART_DESCRIPTIONS } from "../theme.mjs";
import { drawTitle } from "./_common.mjs";

const TOP_N = 10;
const LABEL_MAX_CHARS = 40;

async function renderBarTopDatasets(opts, { organic, label }) {
  const {
    servicio = "portal",
    organizations = null,
    datasets = null,
    startMonth = null,
    endMonth = null,
    outputPath,
    csvPath,
  } = opts;

  const rows = await loadData(csvPath);
  const filtered = filterRows(rows, { servicio, organizations, datasets, startMonth, endMonth });
  const scoped = organic ? filterOrganic(filtered) : filterNonOrganic(filtered);

  if (scoped.length === 0) throw new Error("No hay datos para los filtros especificados.");

  const summary = datasetSummary(scoped);
  const top = [...summary.entries()]
    .map(([datasetId, { title, totalHits }]) => ({
      datasetId,
      title: title?.trim() || datasetId,
      totalHits,
    }))
    .sort((a, b) => b.totalHits - a.totalHits)
    .slice(0, TOP_N);

  if (top.length === 0) throw new Error("No hay datasets para graficar.");

  const { width, height } = DIMENSIONS.single;
  const margin = { top: 96, right: 130, bottom: 60, left: 290 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const { svg, serialize } = createSvg(width, height);

  const kind = organic ? "bar-organic" : "bar-non-organic";
  const subtitle = buildSubtitle({ servicio, organizations, kind });

  drawTitle(svg, {
    width,
    title: `Top ${TOP_N} datasets por consultas ${label}`,
    subtitle,
    source: "Fuente: datos.gob.ar · Elaboración propia",
  });

  const plot = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

  const y = d3
    .scaleBand()
    .domain(top.map((d) => d.datasetId))
    .range([0, innerH])
    .padding(0.35);

  const x = d3
    .scaleLinear()
    .domain([0, d3.max(top, (d) => d.totalHits)])
    .range([0, innerW])
    .nice();

  // Vertical grid lines
  plot
    .selectAll("line.x-grid")
    .data(x.ticks(5))
    .enter()
    .append("line")
    .attr("class", "x-grid")
    .attr("x1", (d) => x(d))
    .attr("x2", (d) => x(d))
    .attr("y1", 0)
    .attr("y2", innerH)
    .attr("stroke", PONCHO_COLORS.gridLine)
    .attr("stroke-opacity", 0.5)
    .attr("stroke-width", 1);

  // Bars
  plot
    .selectAll("rect.bar")
    .data(top)
    .enter()
    .append("rect")
    .attr("class", "bar")
    .attr("x", 0)
    .attr("y", (d) => y(d.datasetId))
    .attr("width", (d) => x(d.totalHits))
    .attr("height", y.bandwidth())
    .attr("fill", (_, i) => PONCHO_COLORS.series[i % PONCHO_COLORS.series.length])
    .attr("rx", 3);

  // Value labels to the right of each bar
  const fmt = d3.format(",.0f");
  const fmtShort = d3.format(".3~s");
  plot
    .selectAll("text.bar-label")
    .data(top)
    .enter()
    .append("text")
    .attr("class", "bar-label")
    .attr("x", (d) => x(d.totalHits) + 8)
    .attr("y", (d) => y(d.datasetId) + y.bandwidth() / 2 + 4)
    .attr("font-family", FONT_FAMILY.body)
    .attr("font-size", 12)
    .attr("font-weight", 600)
    .attr("fill", PONCHO_COLORS.textMuted)
    .text((d) => (d.totalHits >= 10000 ? fmtShort(d.totalHits) : fmt(d.totalHits)));

  // Y axis — dataset titles on the left
  const yAxis = d3
    .axisLeft(y)
    .tickFormat((id) => {
      const entry = top.find((d) => d.datasetId === id);
      const t = entry?.title || id;
      return t.length > LABEL_MAX_CHARS ? t.slice(0, LABEL_MAX_CHARS - 1).trimEnd() + "…" : t;
    })
    .tickSizeOuter(0)
    .tickSizeInner(0);

  const yAxisG = plot.append("g").call(yAxis);
  yAxisG.selectAll("path").attr("stroke", "none");
  yAxisG
    .selectAll("text")
    .attr("fill", PONCHO_COLORS.text)
    .attr("font-family", FONT_FAMILY.body)
    .attr("font-size", 12)
    .attr("dx", -8)
    .attr("text-anchor", "end");

  // X axis
  const xAxis = d3
    .axisBottom(x)
    .ticks(5)
    .tickFormat(fmtShort)
    .tickSizeOuter(0)
    .tickSizeInner(4);

  const xAxisG = plot
    .append("g")
    .attr("transform", `translate(0,${innerH})`)
    .call(xAxis);
  xAxisG.selectAll("path").attr("stroke", "none");
  xAxisG.selectAll("line").attr("stroke", PONCHO_COLORS.textMuted);
  xAxisG
    .selectAll("text")
    .attr("fill", PONCHO_COLORS.textMuted)
    .attr("font-family", FONT_FAMILY.body)
    .attr("font-size", 11);

  const finalPath =
    outputPath ??
    defaultOutputPath({ kind, organizations, datasets });
  return saveChart(serialize(), finalPath);
}

function buildSubtitle({ servicio, organizations, kind }) {
  const parts = [CHART_DESCRIPTIONS[kind], `servicio: ${servicio}`];
  if (organizations) parts.push(`org: ${[].concat(organizations).join(", ")}`);
  return parts.join(" · ");
}

function defaultOutputPath({ kind, organizations, datasets }) {
  const tag = [].concat(datasets || organizations || ["all"]).join("_");
  return `output/${kind}_${tag}.svg`;
}

export function barTopDatasetsOrganic(options) {
  return renderBarTopDatasets(options, { organic: true, label: "orgánicas" });
}

export function barTopDatasetsNonOrganic(options) {
  return renderBarTopDatasets(options, { organic: false, label: "no orgánicas" });
}
