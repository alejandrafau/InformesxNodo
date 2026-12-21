#!/usr/bin/env python3
"""Genera el informe PDF de analítica de uno o varios nodos (organizaciones).

Por cada nodo:
  1. Genera los gráficos con la CLI del proyecto (node src/index.mjs).
  2. Copia templates/template_informe.docx, reemplaza {nodo} en la portada
     y agrega los gráficos en páginas interiores.
  3. Convierte el .docx a PDF con LibreOffice.

Los gráficos de api-series se omiten si el nodo no tiene datos de ese servicio.

data/nodos.json define el nombre completo de cada nodo para la portada
("titulos") y los datasets que se cuentan en otro nodo ("reasignar"); las
reasignaciones se aplican sobre una copia del CSV en la carpeta de salida.

Uso:
  python3 scripts/informe_nodo.py agroindustria
  python3 scripts/informe_nodo.py cultura salud
  python3 scripts/informe_nodo.py --all
  python3 scripts/informe_nodo.py --all --reusar-graficos --pdf-dir pdf_v2
"""
import argparse
import csv
import json
import shutil
import struct
import subprocess
import sys
import zipfile
from collections import defaultdict
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "data_SEP26.csv"
DEFAULT_NODOS = ROOT / "data" / "nodos.json"
DEFAULT_TEMPLATE = ROOT / "templates" / "template_informe.docx"
DEFAULT_OUT = ROOT / "build" / "informes"
# Un párrafo por bloque separado por línea en blanco; va al final del informe
DEFAULT_OBSERVACIONES = ROOT / "templates" / "observaciones.txt"

SERVICIO_LABELS = {"portal": "Portal", "api-series": "API de Series de Tiempo"}

# Ancho útil de la página A4 del template (11909 - 2*1440 twips) en EMU
CONTENT_WIDTH_EMU = (11909 - 2 * 1440) * 635


# Gráficos por servicio: comando de la CLI → (display, args extra)
CHARTS = {
    "dist-organic": ("joint", []),
    "dist-non-organic": ("joint", []),
    "bar-organic": ("joint", []),
    "line-organic": ("grid", ["--yscale", "cap"]),
}


def servicios_por_nodo(data_path):
    servicios = defaultdict(set)
    with open(data_path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            servicios[row["organization_name"]].add(row["servicio"])
    return servicios


def aplicar_reasignaciones(data_path, reasignar, out_path):
    """Copia el CSV cambiando organization_name de los datasets reasignados."""
    with open(data_path, newline="", encoding="utf-8") as fin, \
            open(out_path, "w", newline="", encoding="utf-8") as fout:
        reader = csv.DictReader(fin)
        writer = csv.DictWriter(fout, fieldnames=reader.fieldnames, quoting=csv.QUOTE_ALL)
        writer.writeheader()
        for row in reader:
            if row["dataset_id"] in reasignar:
                row["organization_name"] = reasignar[row["dataset_id"]]["nodo"]
            writer.writerow(row)
    return out_path


def png_path(graficos_dir, nodo, servicio, cmd):
    display, extra = CHARTS[cmd]
    suffix = "_cap" if "--yscale" in extra else ""
    return graficos_dir / servicio / f"{cmd}_{nodo}_{display}{suffix}.png"


def graficos_existentes(nodo, graficos_dir):
    """Como generar_graficos, pero toma los PNG ya generados."""
    pngs = {}
    for servicio in ("portal", "api-series"):
        for cmd in CHARTS:
            path = png_path(graficos_dir, nodo, servicio, cmd)
            if path.exists():
                pngs[(servicio, cmd)] = path
    if not pngs:
        raise FileNotFoundError(f"no hay gráficos generados en {graficos_dir}")
    return pngs


def generar_graficos(nodo, servicios, data_path, graficos_dir):
    """Devuelve {(servicio, clave): ruta_png}."""
    pngs = {}
    for servicio in ("portal", "api-series"):
        if servicio not in servicios:
            continue
        out_dir = graficos_dir / servicio
        for cmd, (display, extra) in CHARTS.items():
            res = subprocess.run(
                ["node", "src/index.mjs", cmd, "--org", nodo, "--servicio", servicio,
                 "--display", display, "--data", str(data_path), "--output", str(out_dir), *extra],
                cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
            )
            if res.returncode != 0:
                error = (res.stderr.strip().splitlines() or ["error desconocido"])[0]
                print(f"  ⚠ {cmd} {servicio} omitido: {error}")
                continue
            pngs[(servicio, cmd)] = png_path(graficos_dir, nodo, servicio, cmd)
    return pngs


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    return struct.unpack(">II", head[16:24])


def heading_xml(text, page_break=False):
    brk = '<w:pageBreakBefore w:val="1"/>' if page_break else ""
    return (
        f'<w:p><w:pPr><w:pStyle w:val="Heading1"/>{brk}<w:spacing w:after="240"/></w:pPr>'
        f'<w:r><w:rPr><w:color w:val="232D4F"/><w:sz w:val="34"/><w:szCs w:val="34"/></w:rPr>'
        f'<w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'
    )


def subheading_xml(text):
    return (
        '<w:p><w:pPr><w:pStyle w:val="Heading2"/><w:spacing w:before="120" w:after="60"/></w:pPr>'
        '<w:r><w:rPr><w:rFonts w:ascii="Montserrat SemiBold" w:hAnsi="Montserrat SemiBold"/>'
        '<w:color w:val="3E5A7E"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>'
        f'<w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'
    )


def paragraph_xml(text):
    return (
        '<w:p><w:pPr><w:spacing w:after="200" w:line="300" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr>'
        '<w:r><w:rPr><w:rFonts w:ascii="Montserrat" w:hAnsi="Montserrat"/><w:color w:val="141414"/>'
        f'<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'
    )


def image_xml(rel_id, n, png, max_height_in):
    w_px, h_px = png_size(png)
    cx = CONTENT_WIDTH_EMU
    cy = round(cx * h_px / w_px)
    max_cy = int(max_height_in * 914400)
    if cy > max_cy:
        cx, cy = round(cx * max_cy / cy), max_cy
    return (
        '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr><w:r><w:drawing>'
        f'<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/>'
        f'<wp:docPr id="{1000 + n}" name="grafico{n}"/>'
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{1000 + n}" name="grafico{n}.png"/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip r:embed="{rel_id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
        f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>'
        '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
    )


def paginas(pngs):
    """Estructura del informe: [(titulo, [(subtitulo|None, png, alto_max_in)])].

    Orden: dist portal, dist series, bar portal+series, line portal, line series.
    """
    tiene_series = any(s == "api-series" for s, _ in pngs)
    out = []
    for servicio in ("portal", "api-series"):
        if servicio == "api-series" and not tiene_series:
            continue
        dists = [(None, pngs[(servicio, c)], 4.1)
                 for c in ("dist-organic", "dist-non-organic") if (servicio, c) in pngs]
        if dists:
            out.append((f"Distribución de las consultas · {SERVICIO_LABELS[servicio]}", dists))
    bars = [(SERVICIO_LABELS[s], pngs[(s, "bar-organic")], 3.7)
            for s in ("portal", "api-series") if (s, "bar-organic") in pngs]
    if bars:
        out.append(("Datasets más consultados", bars))
    for servicio in ("portal", "api-series"):
        if (servicio, "line-organic") in pngs:
            out.append((f"Variación mensual de las consultas orgánicas · {SERVICIO_LABELS[servicio]}", [
                (None, pngs[(servicio, "line-organic")], 8.2),
            ]))
    return out


def armar_docx(nombre, pngs, template, docx_path, observaciones=()):
    with zipfile.ZipFile(template) as zin:
        files = {name: zin.read(name) for name in zin.namelist()}

    doc = files["word/document.xml"].decode("utf-8")
    rels = files["word/_rels/document.xml.rels"].decode("utf-8")
    if "{nodo}" not in doc:
        sys.exit("El template no contiene el placeholder {nodo}")
    doc = doc.replace("{nodo}", escape(nombre))

    # Se descartan los párrafos vacíos que siguen a la portada (quedan sólo
    # los de la portada) y se insertan las páginas de gráficos antes de sectPr.
    cover_end = doc.index("</w:p>", doc.index(escape(nombre))) + len("</w:p>")
    cover_end = doc.index("</w:p>", cover_end) + len("</w:p>")
    sect_start = doc.index("<w:sectPr>")

    body, n = [], 0
    for titulo, items in paginas(pngs):
        body.append(heading_xml(titulo, page_break=True))
        for subtitulo, png, max_h in items:
            n += 1
            rel_id = f"rIdGrafico{n}"
            media = f"media/grafico{n}.png"
            files[f"word/{media}"] = png.read_bytes()
            rels = rels.replace(
                "</Relationships>",
                f'<Relationship Id="{rel_id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
                f'relationships/image" Target="{media}"/></Relationships>',
            )
            if subtitulo:
                body.append(subheading_xml(subtitulo))
            body.append(image_xml(rel_id, n, png, max_h))
    if observaciones:
        body.append(heading_xml("Observaciones", page_break=True))
        body.extend(paragraph_xml(t) for t in observaciones)

    doc = doc[:cover_end] + "".join(body) + doc[sect_start:]
    files["word/document.xml"] = doc.encode("utf-8")
    files["word/_rels/document.xml.rels"] = rels.encode("utf-8")

    with zipfile.ZipFile(docx_path, "w", zipfile.ZIP_DEFLATED) as zout:
        # [Content_Types].xml debe ir primero
        for name in sorted(files, key=lambda x: x != "[Content_Types].xml"):
            zout.writestr(name, files[name])


def convertir_pdf(docx_path, out_dir):
    soffice = shutil.which("libreoffice") or shutil.which("soffice")
    if not soffice:
        sys.exit("No se encontró LibreOffice para convertir a PDF")
    subprocess.run(
        [soffice, "--headless", "--convert-to", "pdf", "--outdir", str(out_dir), str(docx_path)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    return out_dir / (docx_path.stem + ".pdf")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("nodos", nargs="*", help="organization_name de los nodos")
    p.add_argument("--all", action="store_true", help="todos los nodos del CSV")
    p.add_argument("--data", type=Path, default=DEFAULT_DATA)
    p.add_argument("--template", type=Path, default=DEFAULT_TEMPLATE)
    p.add_argument("--nodos-config", type=Path, default=DEFAULT_NODOS)
    p.add_argument("--out", type=Path, default=DEFAULT_OUT)
    p.add_argument("--pdf-dir", default="pdf", help="subcarpeta de --out para los PDF (default: pdf)")
    p.add_argument("--reusar-graficos", action="store_true",
                   help="rearmar el informe con los PNG ya generados, sin volver a graficar")
    p.add_argument("--observaciones", type=Path, default=DEFAULT_OBSERVACIONES,
                   help="texto de la sección final (vacío o inexistente = sin sección)")
    args = p.parse_args()

    config = json.loads(args.nodos_config.read_text(encoding="utf-8")) if args.nodos_config.exists() else {}
    titulos = config.get("titulos", {})
    data_path = args.data
    if config.get("reasignar"):
        args.out.mkdir(parents=True, exist_ok=True)
        data_path = aplicar_reasignaciones(args.data, config["reasignar"], args.out / "data_nodos.csv")

    servicios = servicios_por_nodo(data_path)
    nodos = sorted(n for n in servicios if n) if args.all else args.nodos
    if not nodos:
        p.error("indicar al menos un nodo o --all")
    desconocidos = [n for n in nodos if n not in servicios]
    if desconocidos:
        p.error(f"nodos sin datos en {args.data.name}: {', '.join(desconocidos)}")

    observaciones = []
    if args.observaciones.exists():
        texto = args.observaciones.read_text(encoding="utf-8")
        observaciones = [" ".join(b.split()) for b in texto.split("\n\n") if b.strip()]

    pdf_dir = args.out / args.pdf_dir
    pdf_dir.mkdir(parents=True, exist_ok=True)
    fallidos = []
    for nodo in nodos:
        nodo_dir = args.out / nodo
        print(f"▶ {nodo} ({', '.join(sorted(servicios[nodo]))})")
        try:
            if args.reusar_graficos:
                pngs = graficos_existentes(nodo, nodo_dir / "graficos")
            else:
                pngs = generar_graficos(nodo, servicios[nodo], data_path, nodo_dir / "graficos")
            if nodo not in titulos:
                print(f"  ⚠ sin nombre completo en {args.nodos_config.name}; se usa el alias")
            docx_path = nodo_dir / f"informe_{nodo}.docx"
            armar_docx(titulos.get(nodo, nodo), pngs, args.template, docx_path, observaciones)
            pdf = convertir_pdf(docx_path, pdf_dir)
            print(f"  ✓ {pdf.relative_to(ROOT)}")
        except Exception as err:  # un nodo con error no frena al resto
            fallidos.append(nodo)
            print(f"  ✗ {nodo}: {err}")
    if fallidos:
        print(f"\nNodos con error: {', '.join(fallidos)}")


if __name__ == "__main__":
    main()
