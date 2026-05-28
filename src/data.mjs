import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import { isOrganic } from "./theme.mjs";

let _cache = null;

export async function loadData(csvPath = "data/drizzle-data.csv") {
  if (_cache) return _cache;
  const raw = await readFile(csvPath, "utf8");
  const rows = parse(raw, {
    columns: true,
    skip_empty_lines: true,
    cast: (value, ctx) => {
      if (ctx.column === "hits") return Number(value) || 0;
      return value;
    },
  });
  for (const r of rows) {
    // Normaliza fecha "YYYY-MM-DD HH:mm:ss.SSS" → "YYYY-MM-DD"
    r.fecha = r.fecha.slice(0, 10);
  }
  _cache = rows;
  return rows;
}

/**
 * Aplica filtros estándar: servicio, organizaciones, datasets, intervalo temporal.
 * `organizations` y `datasets` se combinan por UNIÓN.
 */
export function filterRows(rows, opts) {
  const {
    servicio = "portal",
    organizations = null,
    datasets = null,
    startMonth = null,
    endMonth = null,
  } = opts || {};

  const orgs = toArray(organizations);
  const dss = toArray(datasets);

  const startKey = startMonth ? `${startMonth}-01` : null;
  const endKey = endMonth ? `${endMonth}-31` : null;

  return rows.filter((r) => {
    if (r.servicio !== servicio) return false;
    if (startKey && r.fecha < startKey) return false;
    if (endKey && r.fecha > endKey) return false;
    // Selección de datasets: UNIÓN de orgs y datasets
    if (orgs.length || dss.length) {
      const matchOrg = orgs.length && orgs.includes(r.organization_name);
      const matchDs = dss.length && dss.includes(r.dataset_id);
      if (!matchOrg && !matchDs) return false;
    }
    return true;
  });
}

export function filterOrganic(rows) {
  return rows.filter((r) => isOrganic(r.categoria));
}

export function filterNonOrganic(rows) {
  return rows.filter((r) => !isOrganic(r.categoria));
}

/**
 * Devuelve los meses únicos ordenados ascendentemente (formato "YYYY-MM-01").
 */
export function uniqueMonths(rows) {
  const set = new Set();
  for (const r of rows) set.add(r.fecha);
  return [...set].sort();
}

/**
 * Devuelve Map<dataset_id, title>. Si un dataset_id aparece con varios títulos,
 * gana el último visto (en general es estable dentro del CSV).
 */
export function buildTitleMap(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.dataset_id)) m.set(r.dataset_id, r.title);
  }
  return m;
}

/**
 * Devuelve { datasetId: { title, totalHits } }
 */
export function datasetSummary(rows) {
  const m = new Map();
  for (const r of rows) {
    let entry = m.get(r.dataset_id);
    if (!entry) {
      entry = { title: r.title, totalHits: 0 };
      m.set(r.dataset_id, entry);
    }
    entry.totalHits += r.hits;
  }
  return m;
}

/**
 * Agrupa filas por (dataset_id, fecha) sumando hits.
 * Devuelve Map<dataset_id, Map<fecha, hits>>
 */
export function groupByDatasetMonth(rows) {
  const out = new Map();
  for (const r of rows) {
    let byMonth = out.get(r.dataset_id);
    if (!byMonth) {
      byMonth = new Map();
      out.set(r.dataset_id, byMonth);
    }
    byMonth.set(r.fecha, (byMonth.get(r.fecha) || 0) + r.hits);
  }
  return out;
}

/**
 * Agrupa por (dataset_id, fecha, categoria).
 * Devuelve Map<dataset_id, Map<fecha, Map<categoria, hits>>>
 */
export function groupByDatasetMonthCategoria(rows) {
  const out = new Map();
  for (const r of rows) {
    let byMonth = out.get(r.dataset_id);
    if (!byMonth) {
      byMonth = new Map();
      out.set(r.dataset_id, byMonth);
    }
    let byCat = byMonth.get(r.fecha);
    if (!byCat) {
      byCat = new Map();
      byMonth.set(r.fecha, byCat);
    }
    byCat.set(r.categoria, (byCat.get(r.categoria) || 0) + r.hits);
  }
  return out;
}

function toArray(v) {
  if (v == null) return [];
  if (Array.isArray(v)) return v;
  return [v];
}
