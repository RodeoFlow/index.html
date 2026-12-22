// scripts/scrape-granos.js
// Lee las cotizaciones de granos del Ministerio de Agricultura (MAGyP) y guarda
// precios-granos.json en la raíz del repo. La app usa estos valores como referencia
// para el costo de la ración (maíz, sorgo, cebada forrajera, soja).
// Corre solo vía GitHub Actions (.github/workflows/scrape-granos.yml), o a mano: node scripts/scrape-granos.js
// Si la página cambia o no responde, NO pisa el archivo anterior y termina con error.

const fs = require('fs');
const path = require('path');
const URL_MAG = 'https://www.magyp.gob.ar/mercadosagropecuarios/precios.php';
const OUT_PATH = path.join(__dirname, '..', 'precios-granos.json');


const num = s => { const n = parseFloat(String(s).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };

function clave(alt) {
  const n = alt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/cervec/.test(n)) return 'cebada_cervecera';
  if (/forraj/.test(n)) return 'cebada_forrajera';
  for (const k of ['trigo', 'maiz', 'girasol', 'soja', 'sorgo']) if (n.includes(k)) return k;
  return null;
}

function parsear(html) {
  // El nombre de cada grano está en el alt de su ícono: se lo convierte en una marca de texto [[nombre]]
  const marcado = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<img[^>]*\balt=["']([^"']+)["'][^>]*>/gi, ' [[$1]] ');
  const texto = marcado.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const ini = texto.search(/Cotizaciones de granos/i);
  if (ini < 0) throw new Error('No se encontró el encabezado "Cotizaciones de granos"');
  const t = texto.slice(ini);
  const fecha = (t.match(/Cotizaciones de granos a:?\s*(\d{2}\/\d{2}\/\d{4})/i) || [])[1] || null;
  const marcas = [...t.matchAll(/\[\[([^\]]+)\]\]/g)].map(m => ({ k: clave(m[1]), i: m.index })).filter(x => x.k);
  const granos = {};
  marcas.forEach((g, n) => {
    const seg = t.slice(g.i, n + 1 < marcas.length ? marcas[n + 1].i : g.i + 400);
    const fob = (seg.match(/FOB:?\s*([\d.,]+)\s*USD/i) || [])[1];
    const pes = (seg.match(/(\d{1,3}(?:\.\d{3})+|\d{4,})\s*\$\s*\/\s*t/i) || [])[1];
    if (!granos[g.k]) granos[g.k] = { fob_usd_t: fob ? num(fob) : null, pesos_t: pes ? num(pes) : null };
  });
  return { fecha, granos };
}

async function main() {
  const r = await fetch(URL_MAG, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RodeoFlow/1.0; +https://rodeoflow.com.ar)', 'Accept': 'text/html' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const html = await r.text();
  let res;
  try { res = parsear(html); } catch (e) { console.error('HTML (muestra):', html.slice(Math.max(0, html.search(/Cotizaciones/i)), Math.max(0, html.search(/Cotizaciones/i)) + 2500)); throw e; }
  const { fecha, granos } = res;
  const ok = k => granos[k] && granos[k].pesos_t > 50000 && granos[k].pesos_t < 5000000;
  if (!ok('maiz') || !ok('soja')) { const i = html.search(/FOB/i); console.error('HTML alrededor de FOB:', html.slice(Math.max(0, i - 600), i + 1800)); }
  if (!ok('maiz') || !ok('soja')) throw new Error('Datos inválidos o incompletos: ' + JSON.stringify(granos));
  const salida = { fecha_mercado: fecha, fecha_scrape: new Date().toISOString(), fuente: 'MAGyP - Cotizaciones de granos (' + URL_MAG + ')', granos };
  let previo = null; try { previo = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8')); } catch (e) {}
  if (previo && JSON.stringify(previo.granos) === JSON.stringify(granos) && previo.fecha_mercado === fecha) { console.log('Sin cambios.'); return; }
  fs.writeFileSync(OUT_PATH, JSON.stringify(salida, null, 2) + '\n');
  console.log('OK', fecha, JSON.stringify(granos));
}

if (require.main === module) main().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
module.exports = { parsear };
