# Visualizaciones de tráfico — datos.gob.ar

Script Node.js que genera gráficos SVG a partir de datos de tráfico web del portal de datos abiertos de Argentina. Usa D3.js para renderizar SVGs del lado del servidor con jsdom.

---

## Instalación

Requiere **Node.js 18+**.

```bash
npm install
```

### Dependencias

| Paquete | Uso |
|---|---|
| `d3` | Generación de gráficos SVG |
| `jsdom` | DOM virtual para renderizado server-side |
| `csv-parse` | Lectura del CSV de datos |
| `@resvg/resvg-js` | Exportación a PNG (opcional) |

---

## Estructura del CSV de entrada

Archivo: `data/drizzle-data.csv`

| Columna | Tipo | Descripción |
|---|---|---|
| `fecha` | `"YYYY-MM-DD"` | Primer día del mes (ej: `"2025-01-01"`) |
| `servicio` | string | `"portal"` o `"api-series"` |
| `dataset_id` | string | Identificador único del dataset (ej: `"aaip_1"`) |
| `title` | string | Nombre legible del dataset |
| `organization_name` | string | Organización dueña (ej: `"aaip"`, `"cultura"`) |
| `agent` | string | User-agent detectado (ej: `"navegador"`, `"googlebot"`) |
| `categoria` | string o vacío | Categoría del agente (ver tabla abajo) |
| `hits` | entero | Cantidad de consultas en ese mes |

### Categorías de agente

Las filas se clasifican en **tráfico orgánico** y **no orgánico** según la columna `categoria`:

**Orgánico** (tráfico humano y uso legítimo):

| `categoria` | Descripción |
|---|---|
| `""` (vacío) | Navegadores y agentes no identificados |
| `"apps_autor"` | Scripts programáticos (Python, curl, R, etc.) |
| `"utilidades"` | Previews de redes sociales (WhatsApp, Twitterbot, Slackbot) |

**No orgánico** (rastreadores y bots):

| `categoria` | Descripción |
|---|---|
| `"otros_rastreadores"` | Bots de SEO y crawlers (Ahrefsbot, Bingbot, Semrushbot) |
| `"rastreadores_IA"` | Bots de entrenamiento de IA (GPTBot, ClaudeBot, Bytespider) |
| `"agentes_IA"` | Uso directo de IA por humanos (ChatGPT-user, Perplexity-user) |

---

## Uso

```bash
node src/index.mjs <comando> [opciones]
```

### Comandos disponibles

| Comando | Descripción |
|---|---|
| `line-organic` | Variación porcentual mensual — tráfico orgánico |
| `line-non-organic` | Variación porcentual mensual — tráfico no orgánico |
| `area-organic` | Hits acumulados por categoría — tráfico orgánico |
| `area-non-organic` | Hits acumulados por categoría — tráfico no orgánico |
| `dist-organic` | Distribución porcentual (100%) — tráfico orgánico |
| `dist-non-organic` | Distribución porcentual (100%) — tráfico no orgánico |
| `all` | Ejecuta todos los gráficos con los mismos filtros |

### Opciones

| Opción | Valores | Default | Descripción |
|---|---|---|---|
| `--org` | `nombre1,nombre2` | todos | Filtrar por organización/es (separadas por coma) |
| `--dataset` | `id1,id2` | todos | Filtrar por dataset_id (separados por coma) |
| `--servicio` | `portal` \| `api-series` | `portal` | Servicio a graficar. Nunca se mezclan ambos |
| `--display` | `joint` \| `grid` | `joint` | `joint`: todas las series en un gráfico. `grid`: small-multiples |
| `--start` | `YYYY-MM` | primer mes | Mes de inicio del rango |
| `--end` | `YYYY-MM` | último mes | Mes de fin del rango |
| `--output` | ruta | `output/` | Carpeta donde se guardan los SVGs |

### Ejemplos

```bash
# Todos los gráficos con defaults
node src/index.mjs all

# Variación orgánica de una organización, en grilla
node src/index.mjs line-organic --org cultura --display grid

# Área no orgánica de un dataset específico
node src/index.mjs area-non-organic --dataset aaip_1

# Múltiples organizaciones con rango de fechas
node src/index.mjs area-organic --org cultura,ambiente --start 2025-03 --end 2025-12

# Distribución porcentual de varios datasets
node src/index.mjs dist-non-organic --dataset aaip_1,aaip_2

# Rango acotado para pruebas rápidas
node src/index.mjs all --start 2025-01 --end 2025-06
```

Los archivos SVG generados se guardan en la carpeta `output/` y pueden abrirse directamente en cualquier navegador.

---

## Identidad visual

Los gráficos usan la paleta y tipografía del sistema de diseño **Poncho** (argentina.gob.ar): tipografías Lora y Montserrat, colores institucionales, fondo blanco, grillas sutiles. Los SVGs son autocontenidos e incluyen las fuentes embebidas.
