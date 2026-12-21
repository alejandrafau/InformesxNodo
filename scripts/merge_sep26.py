"""
Concatena data/data_AGO26.csv (mensual, ene-2025 a jul-2026) con el export
diario data/queries_2026-08-01_2026-09-30 (2).csv, agregando todo por mes
y llevando el archivo nuevo al esquema del viejo.

Uso:
    python3 scripts/merge_sep26.py
Salida:
    data/data_SEP26.csv
"""
import csv
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
OLD = DATA / "data_AGO26.csv"
NEW = DATA / "queries_2026-08-01_2026-09-30 (2).csv"
OUT = DATA / "data_SEP26.csv"

COLUMNS = ["fecha", "servicio", "dataset_id", "title", "organization_name", "agent", "categoria", "hits"]

# Categorías del export nuevo → esquema del viejo
CATEGORIA_MAP = {
    "otro_bot": "otros_rastreadores",       # en el viejo "otro bot" era otros_rastreadores
    "posible_spoof": "otros_rastreadores",  # UAs falsos tipo "msie"/"windows 98" → bots
}

# En el viejo navegador y no identificado comparten categoría ""; se separan por agente
OLD_EMPTY_BY_AGENT = {
    "navegador": "navegador",
    "no identificado": "no_identificado",
}

# Organizaciones que no se pueden inferir por coincidencia de títulos
ORG_MAP_MANUAL = {
    "ente-nacional-de-comunicaciones": "enacom",
    "indec": "indec",
    # Sus títulos existen en el viejo bajo habitat y desarrollo-social; se fija habitat
    "subsecretaria-de-integracion-socio-urbana": "habitat",
    "": "",
}

# Meses recientes usados para desempatar títulos repetidos en el viejo
RECENT = {"2026-05-01", "2026-06-01", "2026-07-01"}


def month_key(fecha):
    return fecha[:7] + "-01"


def load_old():
    rows = list(csv.DictReader(open(OLD, encoding="utf-8")))
    ids_by_title = defaultdict(set)
    info = {}  # dataset_id → (title, org)
    recent_hits = Counter()
    for r in rows:
        r["fecha"] = month_key(r["fecha"])
        if r["categoria"] == "":
            r["categoria"] = OLD_EMPTY_BY_AGENT.get(r["agent"], "")
        info[r["dataset_id"]] = (r["title"], r["organization_name"])
        if r["servicio"] == "portal" and r["title"]:
            ids_by_title[r["title"]].add(r["dataset_id"])
        if r["fecha"] in RECENT:
            recent_hits[r["dataset_id"]] += int(r["hits"])
    return rows, ids_by_title, info, recent_hits


def pick(candidates, org_short, info, recent_hits):
    """Entre varios ids viejos con el mismo título, prioriza la misma org y luego el más usado últimamente."""
    same_org = [c for c in candidates if info[c][1] == org_short]
    pool = same_org or list(candidates)
    return max(pool, key=lambda c: (recent_hits[c], c))


def main():
    old_rows, ids_by_title, info, recent_hits = load_old()
    new_rows = list(csv.DictReader(open(NEW, encoding="utf-8")))

    # 1) Mapa de organización larga → corta, por mayoría de títulos con match único
    votes = defaultdict(Counter)
    for r in new_rows:
        if r["servicio"] != "portal":
            continue
        cands = ids_by_title.get(r["dataset_title"], set())
        if len(cands) == 1:
            votes[r["organization_name"]][info[next(iter(cands))][1]] += 1
    org_map = {o: c.most_common(1)[0][0] for o, c in votes.items()}
    org_map.update(ORG_MAP_MANUAL)

    # 2) Mapa de dataset_id nuevo → viejo
    id_map = {}
    unmatched = set()
    for r in new_rows:
        nid = r["dataset_id"]
        if nid in id_map or r["servicio"] != "portal":
            continue
        org_short = org_map.get(r["organization_name"], r["organization_name"])
        cands = ids_by_title.get(r["dataset_title"], set())
        if cands:
            oid = pick(cands, org_short, info, recent_hits)
            id_map[nid] = (oid, info[oid][0], info[oid][1])
        else:
            new_id = f"{org_short}_{nid}" if org_short else nid
            id_map[nid] = (new_id, r["dataset_title"], org_short)
            unmatched.add(org_short)

    unknown_orgs = {r["organization_name"] for r in new_rows
                    if r["servicio"] == "portal" and r["organization_name"] not in org_map}

    # 3) Agregar todo por mes
    agg = Counter()
    for r in old_rows:
        key = (r["fecha"], r["servicio"], r["dataset_id"], r["title"],
               r["organization_name"], r["agent"], r["categoria"])
        agg[key] += int(r["hits"])

    api_missing = set()
    cat_counts = Counter()
    for r in new_rows:
        if r["servicio"] == "portal":
            dsid, title, org = id_map[r["dataset_id"]]
        else:
            dsid = r["dataset_id"]
            title, org = info.get(dsid, ("", ""))
            if dsid not in info:
                api_missing.add(dsid)
        cat = CATEGORIA_MAP.get(r["categoria"], r["categoria"])
        cat_counts[(r["categoria"], cat)] += 1
        key = (month_key(r["fecha"]), r["servicio"], dsid, title, org, r["agent"], cat)
        agg[key] += int(r["hits"])

    with open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, quoting=csv.QUOTE_ALL)
        w.writerow(COLUMNS)
        for key in sorted(agg):
            w.writerow([*key, agg[key]])

    # Reporte
    portal_new = {k for k in id_map}
    matched = sum(1 for k, v in id_map.items() if not v[0].endswith(k))
    print(f"Filas viejas: {len(old_rows):,} · filas nuevas (diarias): {len(new_rows):,}")
    print(f"Filas de salida (mensuales): {len(agg):,} → {OUT}")
    print(f"Datasets portal nuevos: {len(portal_new)} · empatados con id viejo: {matched} · sin match: {len(portal_new) - matched}")
    print(f"  orgs de los sin match: {sorted(unmatched)}")
    if unknown_orgs:
        print(f"  ⚠ orgs sin traducción (quedan con nombre largo): {sorted(unknown_orgs)}")
    if api_missing:
        print(f"  ⚠ api-series sin título/org en el viejo: {len(api_missing)}")
    print("Categorías (original → final, filas):")
    for (src, dst), n in sorted(cat_counts.items(), key=lambda x: -x[1]):
        print(f"  {src!r:32} → {dst!r:22} {n:,}")
    meses = Counter(k[0] for k in agg)
    print("Meses:", ", ".join(f"{m[:7]}" for m in sorted(meses)))


if __name__ == "__main__":
    main()
