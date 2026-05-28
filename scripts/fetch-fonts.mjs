import { mkdir, writeFile, access, unlink, rm, readdir, rename } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile as execFileCb } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";

const execFile = promisify(execFileCb);
const __dirname = dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = join(__dirname, "..", "fonts");

/**
 * Fuentes estáticas (un weight por archivo) servidas vía Google Webfonts Helper.
 * Endpoint: https://gwfh.mranftl.com/api/fonts/<family>?download=zip&subsets=latin&formats=ttf&variants=<weight>
 */
const FONTS = [
  { family: "lora",        variant: "700", saveAs: "Lora-Bold.ttf" },
  { family: "montserrat",  variant: "regular", saveAs: "Montserrat-Regular.ttf" },
  { family: "montserrat",  variant: "600", saveAs: "Montserrat-SemiBold.ttf" },
];

await mkdir(FONTS_DIR, { recursive: true });

// Limpio cualquier variable-weight previo
for (const old of ["Lora.ttf", "Montserrat.ttf"]) {
  try {
    await unlink(join(FONTS_DIR, old));
    console.log(`✗ eliminé ${old} (variable)`);
  } catch {}
}

for (const font of FONTS) {
  const dest = join(FONTS_DIR, font.saveAs);
  try {
    await access(dest);
    console.log(`✓ ${font.saveAs} ya existe`);
    continue;
  } catch {}

  const url = `https://gwfh.mranftl.com/api/fonts/${font.family}?download=zip&subsets=latin&formats=ttf&variants=${font.variant}`;
  console.log(`↓ ${font.family} ${font.variant} → ${font.saveAs}`);

  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Falló ${url}: ${res.status}`);
  const zipBuf = Buffer.from(await res.arrayBuffer());

  // Extraigo el zip a un tmp dir y muevo el único .ttf al destino
  const tmpZip = join(tmpdir(), `gwfh-${font.family}-${font.variant}-${Date.now()}.zip`);
  const tmpOut = join(tmpdir(), `gwfh-${font.family}-${font.variant}-${Date.now()}-out`);
  await writeFile(tmpZip, zipBuf);
  await mkdir(tmpOut, { recursive: true });
  await execFile("unzip", ["-q", "-o", tmpZip, "-d", tmpOut]);

  const entries = (await readdir(tmpOut)).filter((n) => n.endsWith(".ttf"));
  if (entries.length === 0) throw new Error(`Zip de ${font.family} ${font.variant} no contiene .ttf`);
  await rename(join(tmpOut, entries[0]), dest);

  await unlink(tmpZip).catch(() => {});
  await rm(tmpOut, { recursive: true, force: true }).catch(() => {});
  console.log(`✓ ${font.saveAs}`);
}

console.log("Listo.");
