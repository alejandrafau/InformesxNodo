import { lineVariationOrganic, lineVariationNonOrganic } from "./charts/lineVariation.mjs";
import { areaHitsOrganic, areaHitsNonOrganic } from "./charts/areaHits.mjs";
import { areaDistributionOrganic, areaDistributionNonOrganic } from "./charts/areaDistribution.mjs";
import { barTopDatasetsOrganic, barTopDatasetsNonOrganic } from "./charts/barTopDatasets.mjs";

const COMMANDS = {
  "line-organic": lineVariationOrganic,
  "line-non-organic": lineVariationNonOrganic,
  "area-organic": areaHitsOrganic,
  "area-non-organic": areaHitsNonOrganic,
  "dist-organic": areaDistributionOrganic,
  "dist-non-organic": areaDistributionNonOrganic,
  "bar-organic": barTopDatasetsOrganic,
  "bar-non-organic": barTopDatasetsNonOrganic,
};

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function buildOptions(args) {
  const opts = {
    servicio: args.servicio ?? "portal",
    display: args.display ?? "joint",
    startMonth: args.start ?? null,
    endMonth: args.end ?? null,
    outputDir: args.output ?? "output",
  };
  if (args.org) opts.organizations = String(args.org).split(",").map((s) => s.trim());
  if (args.dataset) opts.datasets = String(args.dataset).split(",").map((s) => s.trim());
  if (args.data) opts.csvPath = args.data;
  if (args.yscale) opts.yScale = args.yscale;
  if (args.cap) opts.cap = Number(args.cap);
  return opts;
}

function outputPathFor(kind, opts) {
  const tag = (opts.datasets ?? opts.organizations ?? ["all"]).join("_");
  const scaleTag = opts.yScale && opts.yScale !== "linear" && kind.startsWith("line-") ? `_${opts.yScale}` : "";
  return `${opts.outputDir}/${kind}_${tag}_${opts.display}${scaleTag}.svg`;
}

async function runOne(cmd, opts) {
  const fn = COMMANDS[cmd];
  if (!fn) throw new Error(`Comando desconocido: ${cmd}`);
  const outputPath = outputPathFor(cmd, opts);
  console.log(`▶ ${cmd} → ${outputPath}`);
  const t0 = Date.now();
  const res = await fn({ ...opts, outputPath });
  const ms = Date.now() - t0;
  console.log(`  ✓ ${res.svgPath}`);
  console.log(`  ✓ ${res.pngPath} (${ms} ms)`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (!cmd) {
    printUsage();
    process.exit(1);
  }
  const opts = buildOptions(args);

  if (cmd === "all") {
    for (const k of Object.keys(COMMANDS)) {
      try {
        await runOne(k, opts);
      } catch (err) {
        console.error(`  ✗ ${k}: ${err.message}`);
      }
    }
    return;
  }

  if (!COMMANDS[cmd]) {
    console.error(`Comando desconocido: ${cmd}`);
    printUsage();
    process.exit(1);
  }
  await runOne(cmd, opts);
}

function printUsage() {
  console.log(`Uso: node src/index.mjs <comando> [opciones]

Comandos:
  line-organic         Variación porcentual de consultas orgánicas
  line-non-organic     Variación porcentual de consultas NO orgánicas
  area-organic         Hits orgánicos por origen (stacked area)
  area-non-organic     Hits NO orgánicos por origen (stacked area)
  dist-organic         Distribución porcentual orgánica (100%)
  dist-non-organic     Distribución porcentual NO orgánica (100%)
  bar-organic          Top 10 datasets por hits orgánicos (barras horizontales)
  bar-non-organic      Top 10 datasets por hits NO orgánicos (barras horizontales)
  all                  Ejecutar todos los comandos con los mismos filtros

Opciones:
  --org <name1,name2>          Filtrar por organizaciones (coma-separadas)
  --dataset <id1,id2>          Filtrar por dataset_id (coma-separadas)
  --servicio <portal|api-series>   Servicio (default: portal)
  --display <joint|grid>       Modo de visualización (default: joint)
  --start <YYYY-MM>            Mes inicio
  --end <YYYY-MM>              Mes fin
  --output <path>              Carpeta de salida (default: output)
  --yscale <linear|symlog|cap> Escala Y de los gráficos de variación (default: linear)
  --cap <n>                    Tope en % para --yscale cap (default: 1000)

Cada comando genera un .svg y un .png en la carpeta de salida.
`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
