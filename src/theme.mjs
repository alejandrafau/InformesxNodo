export const PONCHO_COLORS = {
  series: [
    "#039BE5", "#2E7D33", "#C62828", "#F79D00", "#6A1B99",
    "#EC407A", "#B9CE39", "#50B7B2", "#9284BE", "#EF6C00",
    "#C2185B", "#3B8681", "#E7BA61", "#306D69", "#FFCE1C",
    "#8D2D04", "#4FBB73", "#68C3EF", "#3A3796", "#6EA015",
  ],
  primary: "#232D4F",
  secondary: "#3E5A7E",
  text: "#141414",
  textMuted: "#555555",
  gridLine: "#DEE2E6",
  background: "#FFFFFF",
  backgroundAlt: "#F2F2F2",
  zeroLine: "#C62828",
  link: "#0767A7",
};

export const CHART_DESCRIPTIONS = {
  "line-organic":     "Aumentos o disminuciones en las consultas de origen orgánico",
  "line-non-organic": "Aumentos o disminuciones en las consultas de rastreadores",
  "area-organic":     "Cantidad de consultas hechas mediante navegación en internet, aplicaciones de autor, preguntas a Agentes de IA entre otros",
  "area-non-organic": "Cantidad de consultas hechas por rastreadores",
  "dist-organic":     "Evolución de la distribución de las consultas de origen orgánico",
  "dist-non-organic": "Evolución de la distribución de las consultas de rastreadores",
  "bar-organic":      "Datasets con mayor volumen de consultas orgánicas en el período",
  "bar-non-organic":  "Datasets con mayor volumen de consultas de rastreadores en el período",
};

export const CATEGORIA_LABELS = {
  "":                   "Navegadores",
  "navegador":          "Navegadores",
  "no_identificado":    "No identificados",
  "apps_autor":         "Apps de autor",
  "utilidades":         "Utilidades",
  "otros_rastreadores": "Otros rastreadores",
  "rastreadores_IA":    "Rastreadores IA",
  "agentes_IA":         "Agentes IA",
  "empresas_iniciativas_locales": "Empresas e iniciativas locales",
  "iniciativas_internacionales":  "Iniciativas internacionales",
};

// "" es el formato viejo (navegador + no identificado juntos); los gráficos sólo muestran las presentes
export const CATEGORIAS_ORGANICAS = [
  "", "navegador", "no_identificado", "apps_autor", "utilidades", "agentes_IA",
  "empresas_iniciativas_locales", "iniciativas_internacionales",
];
export const CATEGORIAS_NO_ORGANICAS = ["otros_rastreadores", "rastreadores_IA"];

export const CATEGORIA_COLORS_ORG = {
  "":           "#039BE5",
  "navegador":       "#039BE5",
  "no_identificado": "#9284BE",
  "apps_autor": "#2E7D33",
  "utilidades": "#F79D00",
  "agentes_IA": "#EC407A",
  "empresas_iniciativas_locales": "#50B7B2",
  "iniciativas_internacionales":  "#3A3796",
};

export const CATEGORIA_COLORS_NO_ORG = {
  "otros_rastreadores": "#6A1B99",
  "rastreadores_IA":    "#C62828",
};

export const MESES_ES = [
  "Ene", "Feb", "Mar", "Abr", "May", "Jun",
  "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
];

export const DIMENSIONS = {
  single: { width: 960, height: 600 },
  gridCell: { width: 440, height: 300 },
  margin: { top: 96, right: 40, bottom: 80, left: 70 },
  marginGrid: { top: 36, right: 16, bottom: 50, left: 56 },
  titleSize: 30,
  titleBaselineY: 50,
  subtitleY: 76,
};

export const FONT_FAMILY = {
  title: "Lora, serif",
  body: "Montserrat, sans-serif",
};

export const FONTS_CSS_DEFS = `
  <defs>
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Lora:wght@700&amp;family=Montserrat:wght@400;600&amp;display=swap');
      text { font-family: Montserrat, sans-serif; }
      .chart-title { font-family: Lora, serif; font-weight: 700; }
    </style>
  </defs>
`;

export function isOrganic(categoria) {
  return !CATEGORIAS_NO_ORGANICAS.includes(categoria);
}

export function formatMonthLabel(dateStr, includeYear = false) {
  const d = new Date(dateStr + (dateStr.length === 10 ? "T00:00:00Z" : ""));
  const m = MESES_ES[d.getUTCMonth()];
  if (!includeYear) return m;
  const yy = String(d.getUTCFullYear()).slice(2);
  return `${m} ${yy}`;
}
