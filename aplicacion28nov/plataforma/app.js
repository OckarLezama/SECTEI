/* =====================================================================
   Parcialidades SABER-SECTEI · Plataforma de seguimiento 28 nov 2026
   Lee los archivos que se suben a GitHub (carpeta aplicacion28nov),
   reconoce su tipo por el contenido y calcula todo en el navegador.
   ===================================================================== */
'use strict';
const CFG = { owner:'OckarLezama', repo:'SECTEI', branch:'main', dir:'aplicacion28nov/datos', poll:150000 };

const BLOQUES = [
  { k:'PM',   n:'Pensamiento Matemático',                          kw:/matem/ },
  { k:'CH',   n:'Conciencia Histórica',                            kw:/histor/ },
  { k:'PFH',  n:'Pensamiento Filosófico y Humanidades',            kw:/filos|human/ },
  { k:'LCI',  n:'Lengua, Comunicación e Inglés',                   kw:/lengua|comunic|ingl/ },
  { k:'CNET', n:'Ciencias Naturales, Experimentales y Tecnología', kw:/natural|experim/ },
  { k:'CS',   n:'Ciencias Sociales',                               kw:/social/ },
  { k:'CD',   n:'Cultura Digital',                                 kw:/digital/ },
];
const BQ = Object.fromEntries(BLOQUES.map(b => [b.k, b]));
const REACTIVOS_ESPERADOS = { PM:35, CH:30, PFH:30, LCI:40, CNET:28, CS:35, CD:12 };
const CORTES = [
  { id:1, hora:'10:30', n:'Matutino Pilares y CP', turnos:['matutino','matutino cp'] },
  { id:2, hora:'13:30', n:'Matutino Santa Martha', turnos:['matutino sm'] },
  { id:3, hora:'14:00', n:'Intermedio Pilares',    turnos:['intermedio'] },
  { id:4, hora:'17:00', n:'Intermedio CP',         turnos:['intermedio cp'] },
  { id:5, hora:'20:00', n:'Vespertino Santa Martha', turnos:['vespertino sm'] },
  { id:6, hora:'20:30', n:'Vespertino Pilares',    turnos:['vespertino'] },
];
const ALCALDIAS = { AOB:'Álvaro Obregón', AZC:'Azcapotzalco', BEJ:'Benito Juárez', COY:'Coyoacán', CUH:'Cuauhtémoc', CUM:'Cuajimalpa de Morelos', GAM:'Gustavo A. Madero', IZP:'Iztapalapa', IZT:'Iztacalco', MAC:'La Magdalena Contreras', MIA:'Milpa Alta', MIH:'Miguel Hidalgo', TLH:'Tláhuac', TLP:'Tlalpan', VCA:'Venustiano Carranza', XOC:'Xochimilco' };
const VARS = [
  ['genero','Género'], ['rango_edad','Grupo de edad'], ['tiene_beca_pilares','Beca PILARES'], ['internet','Acceso a internet'],
  ['discapacidad','Discapacidad'], ['lengua_indigena','Habla lengua indígena'], ['comunidad_indigena','Comunidad indígena'], ['turno','Turno'],
];
const REGLAS = { MAXIMO_REACTIVO:'Máximo por reactivo', PRIMER_INTENTO:'Primer intento', ULTIMO_INTENTO:'Último intento', MEJOR_INTENTO:'Intento con más aciertos', INTENTO_N:'Intento específico', ANULAR:'Anulado', UNICO:'Intento único' };
const C = { rojo:'#B66666', arena:'#BDB58D', verde:'#778E88', verdeD:'#4E6A63', rojoD:'#8C4A4A', arenaD:'#857D52' };

/* ---------------- estado ---------------- */
const S = {
  archivos: new Map(),   // nombre -> {sha, tipo, info, error}
  socio: null, socioFuente: '',
  sedes: {},
  intentos: new Map(),   // clave -> intento
  resumen: new Map(),    // f|b -> calificación Moodle
  incid: new Map(),      // f|b -> incidencia
  e1: null,              // folio -> resultado de la primera etapa (base consolidada sin datos personales)
  pob: 'todos',          // filtro global de población: todos | PILARES | PPL
  cq: 'acum', cqTP: false, // consulta rápida: etapa y detalle de Territorios de Paz
  pistaCorte: new Set(), // "corte|bloque" marcados por nombre de archivo
  R: null,               // resultados calculados
  actualizado: null, error: null,
};

/* ---------------- utilidades ---------------- */
const $ = s => document.querySelector(s);
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = new Intl.NumberFormat('es-MX');
const fmt = n => nf.format(Math.round(n || 0));
const pc = (a, b) => b > 0 ? a / b * 100 : null;
const fp = (v, d = 1) => v == null || isNaN(v) ? '—' : v.toFixed(d).replace(/\.0$/, '') + '%';
const f1 = v => v == null || isNaN(v) ? '—' : v.toFixed(1);
const num = v => { if (typeof v === 'number') return v; const s = String(v ?? '').trim(); if (!s || s === '-') return NaN; return parseFloat(s.replace(/\s/g,'').replace(',', '.')); };
const minAc = n => Math.ceil(n * 0.6 - 1e-9);
const hora = d => d ? d.toLocaleTimeString('es-MX', { hour:'2-digit', minute:'2-digit', hour12:false }) : '';
const MESES = { enero:0, febrero:1, marzo:2, abril:3, mayo:4, junio:5, julio:6, agosto:7, septiembre:8, octubre:9, noviembre:10, diciembre:11 };
function fechaMoodle(s) {
  const t = norm(s), m = t.match(/(\d{1,2}) de ([a-z]+) de (\d{4})\D+(\d{1,2}):(\d{2})/);
  if (m && MESES[m[2]] != null) return new Date(+m[3], MESES[m[2]], +m[1], +m[4], +m[5]).getTime();
  const d = Date.parse(s); return isNaN(d) ? null : d;
}
function corteDeTurno(t) { const x = norm(t); const c = CORTES.find(c => c.turnos.includes(x)); return c ? c.id : 0; }
function bloqueDeTexto(t) { const x = norm(t); const b = BLOQUES.find(b => b.kw.test(x)); return b ? b.k : null; }
function colorPct(v) { return v == null ? C.arena : v >= 60 ? C.verde : v >= 40 ? C.arena : C.rojo; }
function avisa(t, ms = 3200) { const a = $('#aviso'); a.textContent = t; a.classList.add('ver'); clearTimeout(avisa.t); avisa.t = setTimeout(() => a.classList.remove('ver'), ms); }
function sedeNombre(cod) { if (!cod) return 'Sin sede'; return S.sedes[cod] || cod; }
function sedeAlc(cod) { const m = String(cod || '').match(/_([A-Z]{3})$/); if (m && ALCALDIAS[m[1]]) return ALCALDIAS[m[1]]; return /RECLUSORIO|PENITENCIAR|REINSERCI|CEVARESO/i.test(cod) ? 'Centros penitenciarios' : 'Sin dato'; }
const metodo = t => `<button class="met" data-tip="${esc(t)}"><svg><use href="#i-info"/></svg></button>`;

/* =====================================================================
   1. LECTURA DE ARCHIVOS
   ===================================================================== */
async function listar() {
  const q = new URLSearchParams(location.search);
  if (q.get('manifest')) {
    const base = new URL(q.get('manifest'), location.href);
    const lista = await (await fetch(base.href + '?t=' + Date.now())).json();
    return lista.map(n => ({ name: n, url: new URL(n, base).href, sha: n }));
  }
  const api = p => `https://api.github.com/repos/${CFG.owner}/${CFG.repo}/contents/${p}?ref=${CFG.branch}&t=${Date.now()}`;
  const pedir = async p => {
    const r = await fetch(api(p), { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!r.ok) {
      const resto = r.headers.get('x-ratelimit-remaining');
      const e = new Error(resto === '0' ? 'límite de consultas de GitHub alcanzado; se reintentará en unos minutos' : 'GitHub respondió ' + r.status);
      throw e;
    }
    return r.json();
  };
  let items = await pedir(CFG.dir), out = [];
  for (const it of items) {
    if (it.type === 'dir') { try { (await pedir(it.path)).forEach(x => x.type === 'file' && out.push(x)); } catch (e) {} }
    else out.push(it);
  }
  return out.filter(x => /\.(xlsx|xls|ods|csv)$/i.test(x.name))
            .map(x => ({ name: x.path.replace(CFG.dir + '/', ''), url: x.download_url + '?v=' + x.sha, sha: x.sha }));
}

function leerLibro(buf, nombre) {
  let wb;
  if (/\.csv$/i.test(nombre)) {
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf);
    wb = XLSX.read(t.replace(/^﻿/, ''), { type: 'string', raw: true });
  } else wb = XLSX.read(buf, { type: 'array', raw: true });
  for (const sn of wb.SheetNames) {
    const filas = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: '' });
    if (filas.length > 1) return { filas, hoja: sn };
  }
  return { filas: [], hoja: '' };
}

function encabezado(filas) {
  for (let i = 0; i < Math.min(filas.length, 15); i++) {
    if (filas[i].filter(x => String(x).trim() !== '').length >= 3) return i;
  }
  return 0;
}

function clasificar(h) {
  if (h.some(x => x.startsWith('cuestionario:'))) return 'resumen';
  if (h.some(x => x.startsWith('calificacion/')) && h.some(x => /^p\.\s*\d+/.test(x))) return 'bloque';
  if (h.includes('resultado_etapa1')) return 'etapa1';
  if ((h.includes('folio') || h.includes('numero de id')) && h.some(x => x.startsWith('presenta'))) return 'socio';
  if (h.includes('regla') || (h.includes('folio') && h.includes('estatus'))) return 'incidencias';
  if (h.includes('codigo') && h.includes('nombre')) return 'sedes';
  return null;
}

function tipoDe(libro) { if (!libro.filas.length) return null; return clasificar(libro.filas[encabezado(libro.filas)].map(norm)); }
function procesarArchivo(nombre, libro) {
  const { filas, hoja } = libro;
  if (!filas.length) return { tipo: 'vacío', info: 'El archivo no tiene datos' };
  const hi = encabezado(filas), h = filas[hi].map(norm), datos = filas.slice(hi + 1);
  const tipo = clasificar(h);
  const col = (...ns) => { for (const n of ns) { const i = h.indexOf(n); if (i >= 0) return i; } return -1; };
  if (!tipo) return { tipo: 'no reconocido', error: 'No se reconocen las columnas. Revisa que sea una exportación de Moodle o una base acordada.' };

  if (tipo === 'socio') {
    const ix = { f: col('folio','numero de id'), t: col('turno'), s: col('sede_asignada','sede'), a: col('alcaldia') };
    const vx = VARS.filter(v => v[0] !== 'turno').map(([k]) => [k, col(k, k === 'tiene_beca_pilares' ? 'tiene_beca' : k, k === 'internet' ? 'acceso_internet' : k)]);
    const px = BLOQUES.map(b => [b.k, col('presenta' + b.k.toLowerCase())]);
    const mapa = new Map();
    for (const r of datos) {
      const f = String(r[ix.f] || '').trim().toUpperCase(); if (!f) continue;
      const turno = String(r[ix.t] || '').trim();
      const p = { f, turno, corte: corteDeTurno(turno), sede: String(r[ix.s] || '').trim(), alc: String(r[ix.a] || '').trim(), v: { turno }, asig: new Set() };
      vx.forEach(([k, i]) => { if (i >= 0) p.v[k] = String(r[i] || '').trim() || 'Sin dato'; });
      px.forEach(([k, i]) => { if (i >= 0 && String(r[i] || '').trim()) p.asig.add(k); });
      mapa.set(f, p);
    }
    S.socio = mapa; S.socioFuente = nombre;
    return { tipo, info: `${fmt(mapa.size)} aspirantes` };
  }

  if (tipo === 'etapa1') {
    const k = ['folio','poblacion','genero','rango_edad','discapacidad','lengua_indigena','comunidad_indigena','afrodescendiente','estudios_previos','resultado_etapa1','bloques_acreditados_etapa1','territorio_paz'].map(x => col(x));
    const m = new Map(); const g = (r, i) => i >= 0 ? (String(r[i] ?? '').trim() || 'Sin dato') : 'Sin dato';
    for (const r of datos) {
      const f = String(r[k[0]] || '').trim().toUpperCase(); if (!f) continue;
      m.set(f, { f, pob: g(r, k[1]) === 'PPL' ? 'PPL' : 'PILARES', genero: g(r, k[2]), edad: g(r, k[3]), disc: g(r, k[4]), lengua: g(r, k[5]), com: g(r, k[6]), afro: g(r, k[7]), esc: g(r, k[8]), res: g(r, k[9]), nb: parseInt(r[k[10]]), tp: k[11] >= 0 ? String(r[k[11]] || '').trim() : '' });
    }
    S.e1 = m;
    return { tipo: 'primera etapa', info: `${fmt(m.size)} personas` };
  }

  if (tipo === 'sedes') {
    const ic = col('codigo'), in_ = col('nombre'); let n = 0;
    datos.forEach(r => { const c = String(r[ic] || '').trim(); if (c) { S.sedes[c] = String(r[in_] || '').trim(); n++; } });
    return { tipo: 'catálogo de sedes', info: `${n} sedes` };
  }

  if (tipo === 'incidencias') {
    const ix = { f: col('folio','nombre de usuario'), b: col('bloque'), e: col('estatus'), r: col('regla'), n: col('intento'), o: col('observacion','observaciones') };
    let n = 0;
    datos.forEach(r => {
      const f = String(r[ix.f] || '').trim().toUpperCase(); if (!f) return;
      const bt = String(r[ix.b] || '').trim(); const b = BQ[bt.toUpperCase()] ? bt.toUpperCase() : bloqueDeTexto(bt); if (!b) return;
      let regla = norm(r[ix.r]).toUpperCase().replace(/ /g, '_');
      const est = norm(r[ix.e]);
      if (!REGLAS[regla]) regla = est.startsWith('no') ? 'PRIMER_INTENTO' : 'MAXIMO_REACTIVO';
      S.incid.set(f + '|' + b, { regla, porValidar: est.includes('validar'), estatus: est.startsWith('no') ? 'No justificada' : est.includes('validar') ? 'Por validar' : 'Validada', intento: parseInt(r[ix.n]) || null, obs: String(r[ix.o] || '').trim(), fuente: nombre });
      n++;
    });
    return { tipo, info: `${n} casos` };
  }

  if (tipo === 'resumen') {
    const iu = [col('nombre de usuario'), col('numero de id'), col('nombre'), col('direccion de correo')].filter(i => i >= 0);
    const cols = h.map((x, i) => x.startsWith('cuestionario:') ? [bloqueDeTexto(x), i] : null).filter(x => x && x[0]);
    let n = 0;
    datos.forEach(r => {
      let f = null;
      for (const i of iu) { let v = String(r[i] || '').trim().toUpperCase(); if (v.includes('@')) v = v.split('@')[0]; if (S.socio?.has(v)) { f = v; break; } }
      if (!f) return;
      cols.forEach(([b, i]) => { const g = num(r[i]); if (!isNaN(g)) { S.resumen.set(f + '|' + b, g); n++; } });
    });
    return { tipo: 'resumen de Moodle', info: `${n} calificaciones para verificar` };
  }

  /* bloque (exportación por cuestionario, intento por fila) */
  const ix = { u: col('nombre de usuario'), n: col('nombre'), e: col('estado'), c: col('comenzado'), d: col('duracion'), g: h.findIndex(x => x.startsWith('calificacion/')) };
  const items = h.map((x, i) => /^p\.\s*\d+/.test(x) ? i : -1).filter(i => i >= 0);
  const filasU = datos.filter(r => String(r[ix.u] || r[ix.n] || '').trim() && !/^promedio/i.test(String(r[0])));
  const folio = r => {
    const a = String(r[ix.u] || '').trim().toUpperCase(), b = String(r[ix.n] || '').trim().toUpperCase();
    return S.socio && !S.socio.has(a) && S.socio.has(b) ? b : (a || b);
  };
  const sg = nombre.replace(/\.[a-z]+$/i, '').match(/(?:^|[^a-z])(pm|ch|pfh|lci|cnet|cs|cd)(?=[^a-z]|$)/i);
  let b = sg ? sg[1].toUpperCase() : bloqueDeTexto(nombre + ' ' + hoja);
  if (!b) {
    const cand = Object.keys(REACTIVOS_ESPERADOS).filter(k => REACTIVOS_ESPERADOS[k] === items.length);
    if (cand.length === 1) b = cand[0];
    else if (cand.length > 1 && S.socio) {
      const votos = Object.fromEntries(cand.map(k => [k, 0]));
      filasU.forEach(r => { const p = S.socio.get(folio(r)); cand.forEach(k => p?.asig.has(k) && votos[k]++); });
      b = cand.sort((x, y) => votos[y] - votos[x])[0];
    }
  }
  if (!b) return { tipo: 'bloque', error: 'No se pudo identificar de qué bloque es. Pon la sigla del bloque en el nombre del archivo (ej. C1_PM.xlsx).' };
  for (const mc of nombre.matchAll(/(?:^|[^a-z0-9])c\s*([1-6])(?=[^0-9]|$)/gi)) S.pistaCorte.add(mc[1] + '|' + b);
  let n = 0, nuevos = 0;
  filasU.forEach(r => {
    const f = folio(r), t0s = String(r[ix.c] || '').trim(), g = num(r[ix.g]);
    const it = new Int8Array(items.length);
    items.forEach((ci, j) => { const v = num(r[ci]); it[j] = isNaN(v) ? -1 : v > 0 ? 1 : 0; });
    const clave = f + '|' + b + '|' + t0s + '|' + (isNaN(g) ? '' : g.toFixed(2));
    if (!S.intentos.has(clave)) nuevos++;
    S.intentos.set(clave, { f, b, t0: fechaMoodle(t0s), t0s, est: String(r[ix.e] || '').trim(), dur: String(r[ix.d] || '').trim(), g, it, fuente: nombre });
    n++;
  });
  return { tipo: 'bloque', bloque: b, info: `${BQ[b].n} · ${fmt(n)} intentos · ${items.length} reactivos` };
}

async function fechaBase() {
  if (new URLSearchParams(location.search).get('manifest')) return new Date();
  try {
    const r = await fetch(`https://api.github.com/repos/${CFG.owner}/${CFG.repo}/commits?path=${CFG.dir}&per_page=1&sha=${CFG.branch}`, { cache: 'no-store' });
    if (!r.ok) return null; const j = await r.json(); return j[0] ? new Date(j[0].commit.committer.date) : null;
  } catch (e) { return null; }
}
const fechaHora = d => d ? d.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + hora(d) + ' h' : 'sin dato';
let cargando = false, siguiente = null;
async function cargar(manual) {
  if (cargando) return; cargando = true;
  $('#b-sync').classList.add('girando');
  try {
    const lista = await listar();
    lista.sort((a, b) => a.name.localeCompare(b.name));
    const cambio = lista.some(x => S.archivos.get(x.name)?.sha !== x.sha) || lista.length !== S.archivos.size;
    if (cambio) {
      // se reprocesa todo para que borrar o reemplazar un archivo en GitHub se refleje igual
      S.intentos.clear(); S.resumen.clear(); S.incid.clear(); S.pistaCorte.clear(); S.sedes = {}; S.e1 = null;
      const nuevos = new Map();
      const bufs = await Promise.all(lista.map(x => fetch(x.url, { cache: 'no-store' }).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).catch(e => ({ err: e }))));
      // se lee todo y se procesa en orden: base de aspirantes y sedes primero (los bloques se identifican contra ellas)
      const prio = { socio: 0, sedes: 1, etapa1: 1, bloque: 2, resumen: 3, incidencias: 4 };
      const libros = lista.map((x, i) => {
        if (bufs[i].err) return { x, error: 'No se pudo descargar (' + bufs[i].err + ')' };
        try { const lb = leerLibro(bufs[i], x.name); return { x, lb, t: tipoDe(lb) }; } catch (e) { return { x, error: 'Error al leer: ' + e.message }; }
      });
      libros.sort((a, b) => (prio[a.t] ?? 9) - (prio[b.t] ?? 9));
      libros.forEach(({ x, lb, error }) => {
        if (error) { nuevos.set(x.name, { sha: x.sha, tipo: '—', error }); return; }
        try { nuevos.set(x.name, { sha: x.sha, ...procesarArchivo(x.name, lb) }); }
        catch (e) { console.error(e); nuevos.set(x.name, { sha: x.sha, tipo: '—', error: 'Error al leer: ' + e.message }); }
      });
      S.archivos = new Map([...nuevos.entries()].sort((a, b) => a[0].localeCompare(b[0])));
      if (DEMO && S.socio) generarDemo();
      S.fechaBase = DEMO ? new Date() : await fechaBase();
      calcular(); pintar();
      if (manual || S.actualizado) avisa('Datos actualizados');
    } else if (manual) avisa('Sin archivos nuevos');
    S.actualizado = new Date(); S.error = null;
  } catch (e) {
    console.error(e); S.error = e.message || String(e);
    if (manual) avisa('No se pudo consultar GitHub: ' + S.error, 5000);
  }
  cargando = false; $('#b-sync').classList.remove('girando');
  pintarEstado();
  clearTimeout(siguiente); siguiente = setTimeout(() => cargar(false), CFG.poll);
}

/* =====================================================================
   2. CÁLCULO
   ===================================================================== */
function pobDe(p) { const e = S.e1 && S.e1.get(p.f); return e ? e.pob : /\b(cp|sm)\b/.test(norm(p.turno)) ? 'PPL' : 'PILARES'; }
const pobOK = p => S.pob === 'todos' || pobDe(p) === S.pob;
function calificar(ints, inc) {
  ints.sort((a, b) => (a.t0 ?? 0) - (b.t0 ?? 0));
  const n = Math.max(...ints.map(x => x.it.length));
  let regla = inc ? inc.regla : ints.length > 1 ? 'MAXIMO_REACTIVO' : 'UNICO';
  let it = new Int8Array(n);
  const tomar = x => { for (let j = 0; j < n; j++) it[j] = x.it[j] ?? -1; };
  if (regla === 'ANULAR') return { regla, anulado: true, n, ac: 0, cal: 0, acr: false, it, ints: ints.length };
  if (regla === 'MAXIMO_REACTIVO') { it.fill(-1); ints.forEach(x => { for (let j = 0; j < n; j++) it[j] = Math.max(it[j], x.it[j] ?? -1); }); }
  else if (regla === 'PRIMER_INTENTO' || regla === 'UNICO') tomar(ints[0]);
  else if (regla === 'ULTIMO_INTENTO') tomar(ints[ints.length - 1]);
  else if (regla === 'INTENTO_N') tomar(ints[Math.min(ints.length, Math.max(1, inc.intento || 1)) - 1]);
  else if (regla === 'MEJOR_INTENTO') tomar(ints.reduce((m, x) => x.it.reduce((s, v) => s + (v === 1), 0) > m.it.reduce((s, v) => s + (v === 1), 0) ? x : m));
  let ac = 0, vacio = true; for (const v of it) { if (v === 1) ac++; if (v !== -1) vacio = false; }
  return { regla, n, ac, cal: ac * 10 / n, acr: ac >= minAc(n), vacio, it, ints: ints.length, revision: ints.length > 1 && (!inc || !!inc.porValidar), inc,
           moodle: Math.max(...ints.map(x => isNaN(x.g) ? -1 : x.g)) };
}

function calcular() {
  const R = { recs: [], extra: [], fuera: new Set(), recibido: new Set(), enProc: new Set(), recT: new Set(), cerr: new Set(), espCB: {}, alertas: [] };
  S.R = R;
  if (!S.socio) return;
  // agrupa intentos
  const G = new Map();
  for (const x of S.intentos.values()) {
    const p = S.socio.get(x.f);
    if (!p) { R.fuera.add(x.f); continue; }
    const k = x.f + '|' + x.b; if (!G.has(k)) G.set(k, []); G.get(k).push(x);
    if (p.corte) R.enProc.add(p.corte + '|' + x.b);
    R.recT.add(norm(p.turno) + '|' + x.b);
  }
  // un corte se da por cerrado cuando los archivos ya traen intentos posteriores a su hora de corte
  const ts = [...S.intentos.values()].map(x => x.t0).filter(Boolean);
  R.horaDatos = ts.length ? new Date(Math.max(...ts)) : null;
  if (R.horaDatos) CORTES.forEach(c => { const [h, m] = c.hora.split(':'); const lim = new Date(R.horaDatos); lim.setHours(+h, +m, 0, 0); if (R.horaDatos >= lim) R.cerr.add(c.id); });
  S.pistaCorte.forEach(k => { const [c, b] = k.split('|'); R.cerr.add(+c); R.enProc.add(k); (CORTES.find(x => x.id === +c)?.turnos || []).forEach(t => R.recT.add(t + '|' + b)); });
  R.enProc.forEach(k => { if (R.cerr.has(+k.split('|')[0])) R.recibido.add(k); });
  // esperados por corte y bloque
  for (const p of S.socio.values()) if (pobOK(p)) for (const b of p.asig) { const k = p.corte + '|' + b; R.espCB[k] = (R.espCB[k] || 0) + 1; }
  // resultados por evaluación asignada
  for (const p of S.socio.values()) {
    if (!pobOK(p)) continue;
    for (const b of BLOQUES.map(x => x.k)) {
      const k = p.f + '|' + b, ints = G.get(k), asig = p.asig.has(b);
      if (!asig) {
        if (ints) { const r = { p, b, est: 'presento', ...calificar(ints, S.incid.get(k)) }; R.extra.push(r); R.alertas.push({ tipo: 'noasig', r }); }
        continue;
      }
      let r;
      const fin = ints ? ints.filter(x => !/en curso/i.test(x.est)) : null;
      if (ints && !fin.length) { r = { p, b, est: 'curso', ints: ints.length }; R.alertas.push({ tipo: 'curso', r }); }
      else if (ints) { r = { p, b, est: 'presento', ...calificar(fin, S.incid.get(k)) }; if (r.anulado) r.est = 'anulado'; }
      else r = { p, b, est: R.cerr.has(p.corte) && R.recT.has(norm(p.turno) + '|' + b) ? 'ausente' : 'pend' };
      r.cerr = R.cerr.has(p.corte);
      R.recs.push(r);
      if (r.est === 'presento' || r.est === 'anulado') {
        if (r.revision) R.alertas.push({ tipo: 'revision', r });
        else if (r.inc) R.alertas.push({ tipo: 'incid', r });
        if (r.vacio && !r.anulado) R.alertas.push({ tipo: 'vacio', r });
        const mg = S.resumen.get(k);
        if (mg != null && r.moodle >= 0 && Math.abs(mg - r.moodle) > 0.06) R.alertas.push({ tipo: 'verif', r, mg });
      }
    }
  }
  R.verificados = [...S.resumen.keys()].length;
  R.T = agregar(R.recs);
}

function agregar(recs) {
  const a = { asig: 0, pres: 0, aus: 0, pend: 0, acr: 0, sum: 0, rev: 0, curso: 0, presC: 0, proc: 0 };
  for (const r of recs) {
    a.asig++;
    if ((r.est === 'presento' || r.est === 'curso') && r.cerr) a.presC++;
    if ((r.est === 'presento' || r.est === 'curso') && !r.cerr) a.proc++;
    if (r.est === 'presento') { a.pres++; a.sum += r.cal; if (r.acr) a.acr++; if (r.revision) a.rev++; }
    else if (r.est === 'ausente') a.aus++;
    else if (r.est === 'curso') a.curso++;
    else if (r.est === 'pend') a.pend++;
  }
  a.venc = a.presC + a.aus;
  a.asis = pc(a.presC, a.venc); a.acrP = pc(a.acr, a.pres); a.prom = a.pres ? a.sum / a.pres : null;
  return a;
}
function agruparPor(recs, fn) { const m = new Map(); for (const r of recs) { const k = fn(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; }

function personas() {
  const m = agruparPor(S.R.recs, r => r.p.f); let alguno = 0, todos = 0, resueltas = 0;
  for (const rs of m.values()) {
    if (rs.some(r => r.est === 'presento')) alguno++;
    if (rs.every(r => r.est !== 'pend')) { resueltas++; if (rs.every(r => r.est === 'presento' && r.acr)) todos++; }
  }
  let total = 0; for (const p of S.socio.values()) if (pobOK(p)) total++;
  return { total, alguno, todos, resueltas };
}

function reactivos(b) {
  const rs = S.R.recs.filter(r => r.b === b && r.est === 'presento');
  if (!rs.length) return null;
  const n = Math.max(...rs.map(r => r.n)), p = new Array(n).fill(0);
  rs.forEach(r => { for (let j = 0; j < n; j++) if (r.it[j] === 1) p[j]++; });
  const ord = [...rs].sort((x, y) => x.ac - y.ac), g = Math.floor(rs.length * 0.27);
  const D = new Array(n).fill(null);
  if (g >= 10) {
    const lo = ord.slice(0, g), hi = ord.slice(-g);
    for (let j = 0; j < n; j++) D[j] = (hi.filter(r => r.it[j] === 1).length - lo.filter(r => r.it[j] === 1).length) / g;
  }
  return { n, N: rs.length, p: p.map(x => x / rs.length), D };
}

/* =====================================================================
   3. PINTADO
   ===================================================================== */
function pintarEstado() {
  document.body.classList.toggle('demo', !!DEMO);
  const e = $('#estado'), t = $('#estado-txt');
  e.classList.toggle('ok', !S.error && !!S.actualizado); e.classList.toggle('err', !!S.error);
  const nA = [...S.archivos.values()].length;
  t.textContent = DEMO ? `Demostración · ${DEMO} cortes simulados` : S.error ? 'Sin conexión · reintentando' : S.actualizado ? `Actualizado ${hora(S.actualizado)} · ${nA} archivos` : 'Conectando…';
  e.dataset.tip = S.error ? `<div class="tt">No se pudo consultar GitHub</div>${esc(S.error)}` :
    `<div class="tt">En vivo</div>La plataforma revisa la carpeta <b>${CFG.dir}</b> del repositorio cada ${Math.round(CFG.poll / 60000 * 10) / 10} min y recalcula todo cuando hay archivos nuevos.`;
}

function contar(raiz) {
  raiz.querySelectorAll('[data-n]').forEach(el => {
    const fin = parseFloat(el.dataset.n); if (isNaN(fin)) return; const d = +el.dataset.d || 0, t0 = performance.now(), dur = 1100;
    const paso = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3), v = fin * e; el.textContent = d ? v.toFixed(d) : fmt(v); if (k < 1) requestAnimationFrame(paso); };
    requestAnimationFrame(paso);
  });
}
let presModo = 'analisis';
const INFORMES = {
  informe: { t: 'Informe de avance', d: 'Una hoja con el estado de la jornada al último corte: asistencia, acreditación, avance por corte y por bloque. Para enviarse después de cada corte.', c: C.arena },
  resultados: { t: 'Presentación de resultados', d: 'Las cifras totales sin interpretar: generales, asistencia por corte, acreditación por bloque, por alcaldía y aspirantes según bloques acreditados.', c: C.verde },
  analisis: { t: 'Presentación de análisis', d: 'Qué muestran los resultados: hallazgos principales, brechas por perfil, diferencias entre sedes, reactivos difíciles y puntos de atención.', c: C.rojo },
};
function textoInforme(modo) {
  if (modo === 'informe') return textoParte();
  const R = S.R, T = R.T, cs = CORTES.filter(c => BLOQUES.some(b => R.recibido.has(c.id + '|' + b.k)));
  return [`*${INFORMES[modo].t} · Parcialidades SABER-SECTEI*`, `_${cs.length === 6 ? 'Jornada concluida' : `Preliminar · ${cs.length} de 6 cortes`} · base actualizada ${fechaHora(S.fechaBase)}_`, '',
    `• Asistencia: *${fp(T.asis)}* (${fmt(T.presC)} de ${fmt(T.venc)} evaluaciones)`, `• Acreditación: *${fp(T.acrP)}* · promedio ${f1(T.prom)}`, '', 'Consulta la presentación completa:', location.href.split('?')[0]].join('\n');
}
function pintarInformes() {
  const v = $('#v-informes'); if (!S.socio) { v.innerHTML = sinBase(); return; }
  const R = S.R, cs = CORTES.filter(c => BLOQUES.some(b => R.recibido.has(c.id + '|' + b.k))), fin = cs.length === 6;
  const estado = !cs.length ? ['Sin datos', ''] : fin ? ['Final', 'v'] : [`Preliminar · ${cs.length} de 6 cortes`, 'a'];
  v.innerHTML = `<div class="sec-cab"><div><div class="sec-t">Informes y presentaciones ${metodo("<div class='tt'>Cómo funcionan</div>Se generan solos con los datos que hay en ese momento. Mientras falten cortes son preliminares; al recibir los 6 cortes pasan a ser finales. Todo se puede ver en pantalla, guardar en PDF o compartir por WhatsApp.")}</div><div class="sec-d">Base actualizada: <b>${fechaHora(S.fechaBase)}</b> · ${cs.length ? `último corte: ${cs[cs.length - 1].hora} h` : 'aún sin cortes'}</div></div></div>
  <div class="infs">${Object.entries(INFORMES).map(([k, x]) => {
    let lam = ''; try { lam = (k === 'informe' ? construirInforme() : construirLaminas(k))[k === 'informe' ? 0 : 1] || ''; } catch (e) { console.error(e); }
    if (!lam) try { lam = construirLaminas(k)[0]; } catch (e) {}
    return `<div class="inf-card" style="--c:${x.c}">
      <div class="mini-lam" data-ver="${k}">${lam.replace('class="lam', 'class="lam on')}</div>
      <div class="inf-cuerpo"><div class="inf-t"><b>${x.t}</b><span class="chip ${estado[1]}">${estado[0]}</span></div><p>${x.d}</p>
      <div class="inf-acc"><button class="ib" data-ver="${k}" data-tip="Ver en pantalla"><svg><use href="#i-slides"/></svg></button><button class="ib" data-pdf="${k}" data-tip="Guardar como PDF"><svg><use href="#i-pdf"/></svg></button><button class="ib" data-wa="${k}" data-tip="Compartir por WhatsApp"><svg><use href="#i-wa"/></svg></button></div></div>
    </div>`; }).join('')}
    <div class="inf-card" style="--c:var(--verde-d)">
      <a class="mini-lam mini-pe" href="primera-etapa.html" target="_blank" rel="noopener"><span class="ceja">Primera etapa · SABER-SECTEI 2026</span><b>Quién llegó, quién acreditó y quién sigue en camino</b></a>
      <div class="inf-cuerpo"><div class="inf-t"><b>Resultados de la primera etapa</b><span class="chip v">Final</span></div><p>Admitidos, sustentantes, acreditados, con derecho a parcialidades y no acreditados, por género, en PILARES y personas privadas de la libertad.</p>
      <div class="inf-acc"><a class="ib" href="primera-etapa.html" target="_blank" rel="noopener" data-tip="Abrir"><svg><use href="#i-slides"/></svg></a><a class="ib" href="primera-etapa.html?pdf=1" target="_blank" rel="noopener" data-tip="Descargar en PDF"><svg><use href="#i-pdf"/></svg></a><button class="ib" data-wa-pe data-tip="Compartir por WhatsApp"><svg><use href="#i-wa"/></svg></button></div></div>
    </div></div>`;
  escalarMinis();
}
function escalarMinis() { requestAnimationFrame(() => document.querySelectorAll('.mini-lam').forEach(el => { const l = el.querySelector('.lam'); if (l) l.style.transform = `scale(${el.clientWidth / 1600})`; })); }
function pintar() {
  pintarCortes(); pintarInformes(); pintarVivo(); pintarConsulta(); pintarBloques(); pintarSedes(); pintarPerfil(); pintarReactivos(); pintarAlertas();
  const nal = S.R ? S.R.alertas.filter(a => a.tipo !== 'vacio' && a.tipo !== 'incid').length : 0;
  contar($('#v-vivo'));
  const bd = $('#badge-al'); bd.textContent = nal > 999 ? '999+' : nal; bd.classList.toggle('ver', nal > 0);
}

const sinBase = () => `<div class="vacio panel"><b>Falta la base sociodemográfica</b>Sube a la carpeta <b>${CFG.dir}</b> el archivo de aspirantes (con folio, turno, sede y bloques a presentar). Sin ella no se puede saber a quién se espera en cada corte.</div>`;

function kpi(l, v, s, c, barra, tip) {
  return `<div class="kpi" style="--c:${c || C.verde}" ${tip ? `data-tip="${esc(tip)}"` : ''}><div class="kpi-l">${l}</div><div class="kpi-v num">${v}</div><div class="kpi-s">${s || '&nbsp;'}</div><div class="kpi-b"><i style="width:${Math.max(0, Math.min(100, barra || 0))}%"></i></div></div>`;
}
function mb(v, c, tip) { return `<div class="mb" style="--c:${c || colorPct(v)}" ${tip ? `data-tip="${esc(tip)}"` : ''}><div class="pista"><i style="width:${v == null ? 0 : Math.min(100, v)}%"></i></div><b>${fp(v)}</b></div>`; }

function pintarCortes() {
  const R = S.R; let ult = -1;
  const html = CORTES.map((c, ix) => {
    const bs = BLOQUES.filter(b => R && R.espCB[c.id + '|' + b.k]);
    const rec = bs.filter(b => R.recibido.has(c.id + '|' + b.k)).length, enp = bs.filter(b => R.enProc.has(c.id + '|' + b.k)).length;
    const a = R && S.socio ? agregar(R.recs.filter(r => r.p.corte === c.id)) : null;
    const cls = !bs.length ? '' : rec === bs.length ? 'completo' : rec || enp ? 'parcial' : '';
    if (rec || enp) ult = ix;
    const pie = !R || !S.socio ? 'Sin base' : rec === bs.length && bs.length ? `Recibido · ${fp(a.asis, 0)} asist.` : rec ? `${rec} de ${bs.length} bloques` : enp ? `En proceso · ${fmt(a.proc)} pres.` : `Pendiente · ${fmt(a.asig)} eval.`;
    return `<div class="corte ${cls}" data-corte="${c.id}" data-tip="<div class='tt'>Corte ${c.id} · ${c.hora} h</div>${esc(c.n)}<br>${rec} de ${bs.length} archivos de bloque recibidos${a && a.venc ? `<br>Asistencia <b>${fp(a.asis)}</b> · Acredita <b>${fp(a.acrP)}</b>` : ''}">
      <div class="c-nodo"></div><div class="c-hora">${c.hora}</div><div class="c-t">${c.n}</div><div class="c-pie">${pie}</div></div>`;
  }).join('');
  const w = ult < 0 ? 0 : (ult + .5) / CORTES.length * 100;
  $('#cortes').innerHTML = `<div class="c-linea"><i style="width:${w}%"></i></div>` + html;
}

function pintarVivo() {
  const v = $('#v-vivo');
  if (!S.socio) { v.innerHTML = sinBase(); return; }
  const R = S.R, T = R.T, P = personas();
  const rev = R.alertas.filter(a => a.tipo === 'revision').length;
  const acu = acumulado();
  let h = `<div class="heroe">
    <div class="h-main" data-tip="<div class='tt'>Cómo se calcula</div>Evaluaciones presentadas entre evaluaciones de cortes ya recibidos. Si la persona inició el intento cuenta como presentada aunque no haya contestado. Los cortes pendientes no cuentan."><div class="ceja">Asistencia</div><div class="h-num"><span data-n="${T.asis ?? ''}" data-d="1">${T.asis == null ? '—' : f1(T.asis)}</span><small>${T.asis == null ? '' : '%'}</small></div><div class="h-sub">${T.venc ? `${fmt(T.presC)} de ${fmt(T.venc)} evaluaciones esperadas en los cortes recibidos` : 'Se calcula al recibir el primer corte'}</div><div class="h-bar" style="--c:#9CC1B2"><i style="width:${T.asis || 0}%"></i></div></div>
    <div class="h-main" data-tip="<div class='tt'>Cómo se calcula</div>Evaluaciones con al menos 60% de aciertos entre las presentadas. Se compara por número de aciertos para evitar errores de redondeo."><div class="ceja">Acreditación</div><div class="h-num"><span data-n="${T.acrP ?? ''}" data-d="1">${T.acrP == null ? '—' : f1(T.acrP)}</span><small>${T.acrP == null ? '' : '%'}</small></div><div class="h-sub">${T.pres ? `${fmt(T.acr)} evaluaciones con calificación de 6.0 o más` : 'Sin resultados aún'}</div><div class="h-bar" style="--c:${T.acrP >= 60 ? '#9CC1B2' : T.acrP >= 40 ? C.arena : C.rojo}"><i style="width:${T.acrP || 0}%"></i></div></div>
    <div class="h-main h-todos" data-tip="<div class='tt'>Cómo se calcula</div>Personas que acreditaron todos los bloques que presentaron, entre las que presentaron al menos uno. Quien tenía pendientes y faltó a alguno no cuenta.${acu ? '<br>El acumulado suma a quienes acreditaron los siete bloques en la primera etapa.' : ''}"><div class="ceja">Acreditaron todos sus bloques</div><div class="h-num"><span data-n="${P.todos}">${fmt(P.todos)}</span></div><div class="h-sub">${P.alguno ? `${fp(pc(P.todos, P.alguno))} de las ${fmt(P.alguno)} personas que presentaron` : 'Sin resultados aún'}${acu ? `<br><b>${fmt(acu.n)}</b> ya tienen los siete bloques con la primera etapa (${fp(acu.p)})` : ''}</div><div class="h-bar" style="--c:#9CC1B2"><i style="width:${pc(P.todos, P.alguno) || 0}%"></i></div></div>
    <div class="h-lado">
      <div class="h-dato"><div class="ceja">Convocados</div><span class="cifra" data-n="${P.total}">${fmt(P.total)}</span><span>${fmt(P.alguno)} ya presentaron</span></div>
      <div class="h-dato"><div class="ceja">Evaluaciones</div><span class="cifra" data-n="${T.pres}">${fmt(T.pres)}</span><span>de ${fmt(T.asig)} programadas</span></div>
      <div class="h-dato"><div class="ceja">Promedio</div><span class="cifra">${T.prom == null ? '—' : f1(T.prom)}</span><span>calificación de 0 a 10</span></div>
      <div class="h-dato"><div class="ceja">En revisión</div><span class="cifra" data-n="${rev}">${fmt(rev)}</span><span>${rev ? 'incidencias por validar' : 'sin casos pendientes'}</span></div>
    </div></div>`;
  h += `<div class="rejilla-2 sec">
    <div class="panel"><div class="sec-cab"><div><div class="sec-t">Curva de avance ${metodo("<div class='tt'>Lectura</div>Línea arena: evaluaciones que se esperan acumuladas al cierre de cada corte. Verde: las que se presentaron. Verde oscuro: las que acreditaron. La distancia entre arena y verde es la inasistencia acumulada.")}</div><div class="sec-d">Evaluaciones acumuladas a lo largo de la jornada</div></div></div>${curvaAvance()}</div>
    <div class="panel"><div class="sec-cab"><div><div class="sec-t">Avance por corte</div><div class="sec-d">Composición de las evaluaciones de cada turno · el número es la asistencia</div></div></div>${barrasCortes()}</div>
  </div>`;
  // matriz corte × bloque
  const bAct = BLOQUES.filter(b => CORTES.some(c => R.espCB[c.id + '|' + b.k]));
  h += `<div class="sec panel"><div class="sec-cab"><div><div class="sec-t">Control de cortes ${metodo("<div class='tt'>Tablero de control</div>Cada celda es un bloque en un turno. Se marca como recibido en cuanto llega el archivo de Moodle con intentos de ese turno. El número grande es cuántos se presentaron y abajo cuántos se esperaban. El relleno verde muestra la asistencia.")}</div><div class="sec-d">Se llena solo conforme se suben los archivos a GitHub</div></div></div>
  <div class="matriz-w"><table class="matriz"><thead><tr><th class="fila"></th>${bAct.map(b => `<th data-tip="${esc(b.n)}">${b.k}</th>`).join('')}</tr></thead><tbody>
  ${CORTES.map(c => `<tr><th class="fila"><b>${c.hora} h</b><span>${c.n}</span></th>${bAct.map(b => {
    const esp = R.espCB[c.id + '|' + b.k] || 0;
    if (!esp) return `<td><div class="celda vacia"></div></td>`;
    const rec = R.recibido.has(c.id + '|' + b.k), enp = !rec && R.enProc.has(c.id + '|' + b.k);
    const a = agregar(R.recs.filter(r => r.p.corte === c.id && r.b === b.k));
    return `<td><div class="celda ${rec ? 'rec' : enp ? 'proc' : 'pend'}" data-cb="${c.id}|${b.k}" data-tip="<div class='tt'>${esc(b.n)} · ${c.hora} h</div>${rec ? `Recibido<br>Presentaron <b>${fmt(a.presC)}</b> de ${fmt(esp)} (${fp(a.asis)})<br>Acredita: <b>${fp(a.acrP)}</b>` : enp ? `En proceso: el turno sigue abierto<br>Han presentado <b>${fmt(a.proc)}</b> de ${fmt(esp)}<br>Acredita hasta ahora: <b>${fp(a.acrP)}</b>` : `Pendiente · se esperan <b>${fmt(esp)}</b>`}">
      <div class="relleno" style="height:${rec ? a.asis || 0 : 0}%"></div>${rec ? '<svg class="ok"><use href="#i-check"/></svg>' : ''}
      <div class="cv">${rec ? fmt(a.presC) : enp ? fmt(a.proc) : '—'}</div><div class="cs">${enp ? 'en proceso · ' : ''}de ${fmt(esp)}</div></div></td>`;
  }).join('')}</tr>`).join('')}
  </tbody></table></div>
  <div class="leyenda"><span><i style="background:var(--verde-bg);box-shadow:inset 0 0 0 1px rgba(119,142,136,.45)"></i>Recibido (relleno = asistencia)</span><span><i style="background:var(--arena-bg)"></i>En proceso (turno abierto)</span><span><i style="background:var(--lienzo)"></i>Pendiente</span><span><i style="border:1px dashed var(--linea)"></i>No se aplica en ese turno</span></div></div>`;
  // fila inferior
  const porB = agruparPor(R.recs, r => r.b);
  h += `<div class="rejilla-2 sec">
   <div class="panel"><div class="sec-cab"><div class="sec-t">Acreditación por bloque</div></div>
    ${BLOQUES.map(b => { const a = agregar(porB.get(b.k) || []); return `<div class="pg" style="grid-template-columns:minmax(7rem,12rem) 1fr"><div class="pg-l">${b.n}<span>${fmt(a.pres)} presentadas</span></div>${mb(a.acrP, null, `<div class='tt'>${esc(b.n)}</div>Acredita <b>${fmt(a.acr)}</b> de ${fmt(a.pres)} · promedio ${f1(a.prom)}`)}</div>`; }).join('')}
   </div>
   <div class="panel"><div class="sec-cab"><div class="sec-t">Archivos recibidos</div><div class="sec-d">${S.archivos.size} en la carpeta</div></div>${fuentesHtml(6)}</div>
  </div>`;
  v.innerHTML = h;
}

function fuentesHtml(lim) {
  const xs = [...S.archivos.entries()];
  if (!xs.length) return `<div class="vacio">Aún no hay archivos en la carpeta.</div>`;
  return `<div class="fuentes">${xs.slice(0, lim || 999).map(([n, x]) => `<div class="fu"><svg><use href="#i-file"/></svg><div><b>${esc(n)}</b><span>${x.error ? `<span class="chip r">${esc(x.error)}</span>` : esc((x.tipo || '') + (x.info ? ' · ' + x.info : ''))}</span></div>${x.error ? '<span class="chip r">Revisar</span>' : '<span class="chip v">Leído</span>'}</div>`).join('')}${lim && xs.length > lim ? `<div class="sec-d">y ${xs.length - lim} más en Alertas → Archivos</div>` : ''}</div>`;
}

function histograma(rs, n) {
  if (!rs.length) return `<div class="vacio" style="padding:1.2rem">Sin resultados aún</div>`;
  const cnt = new Array(n + 1).fill(0); rs.forEach(r => cnt[Math.min(n, r.ac)]++);
  const mx = Math.max(...cnt), W = 100, H = 40, bw = W / (n + 1), um = minAc(n);
  return `<svg viewBox="0 0 ${W} ${H + 6}" preserveAspectRatio="none">${cnt.map((c, i) => `<rect x="${i * bw + bw * .1}" y="${H - c / mx * H}" width="${bw * .8}" height="${Math.max(c ? .6 : 0, c / mx * H)}" rx=".4" stroke="none" fill="${i >= um ? C.verde : C.rojo}" opacity="${i >= um ? .9 : .65}"><title></title></rect>`).join('')}
   <line x1="${um * bw}" x2="${um * bw}" y1="0" y2="${H}" stroke="#2E2B24" stroke-width=".35" stroke-dasharray="1 .8" vector-effect="non-scaling-stroke" style="stroke-width:1.2px"/></svg>`;
}

/* ---------- consulta rápida: las preguntas básicas en una sola tabla ---------- */
const TP_NOM = {"TP-01": "Barrio Norte", "TP-02": "Jalalpa", "TP-03": "Lomas de la Era", "TP-04": "Lomas de Becerra", "TP-05": "Olivar del Conde", "TP-06": "Tlacuitlapa", "TP-07": "San Pedro Xalpa", "TP-08": "Pedregal de Santo Domingo", "TP-09": "Barrio de San Francisco Culhuacán", "TP-10": "CTM Culhuacán", "TP-11": "Colonia Guerrero", "TP-12": "Tepito", "TP-13": "Obrera I, II, III y IV", "TP-14": "San Mateo Tlaltenango", "TP-15": "Chalma de Guadalupe", "TP-16": "Nueva Tenochtitlán", "TP-17": "San Felipe de Jesús", "TP-18": "San Juan de Aragón y Ex Ejido", "TP-19": "UH Torres de Quiroga", "TP-20": "Campamento 2 de Octubre", "TP-21": "Infonavit Iztacalco", "TP-22": "Desarrollo Urbano Quetzalcóatl", "TP-23": "Fracc. Álvaro Obregón", "TP-24": "La Joyita y U.H. Peñón Viejo", "TP-25": "Paraíso y Ampl. Paraíso", "TP-26": "Predio Degollado", "TP-27": "Renovación", "TP-28": "Ejército de Oriente I y II", "TP-29": "U.H. José María Morelos y Pavón y La Joya", "TP-30": "El Tanque", "TP-31": "Tierra Unida", "TP-32": "Tacuba", "TP-33": "Pensil Norte, Sur, Reforma y Cuahutémoc", "TP-34": "San Antonio Tecómitl", "TP-35": "San Andrés Mixquic", "TP-36": "Selene", "TP-37": "San Miguel Topilejo", "TP-38": "Morelos I y II", "TP-39": "Pueblo de San Gregorio Atlapulco", "NI": "No identificado"};
const CQ_ETAPAS = {
  e1: { t: 'Primera etapa', cols: ['Admitidos', 'Presentaron', 'Acreditaron', 'A parcialidades', 'No acreditaron'], pcts: [['Asistencia', 1, 0], ['Acreditó', 2, 1]],
        d: 'Acreditaron: los siete bloques. A parcialidades: acreditaron de tres a seis. No acreditaron: dos o menos. Asistencia sobre admitidos; acreditación sobre quienes presentaron (4 resultados cancelados cuentan como presentados).' },
  parc: { t: 'Parcialidades 28 nov', cols: ['Con derecho', 'Presentaron', 'Acreditaron todo', 'Quedaron con pendientes', 'No se presentaron'], pcts: [['Asistencia', 1, 0], ['Acreditó todo', 2, 1]],
        d: 'Personas con derecho a parcialidades. Acreditaron todo: todos los bloques que presentaron el 28. Quedaron con pendientes: presentaron y no acreditaron al menos uno. Cifras preliminares.' },
  acum: { t: 'Acumulado', cols: ['Presentaron 1ª etapa', 'Tienen los 7 bloques', 'Siguen con pendientes', 'Faltaron a parcialidades', 'No acreditaron 1ª etapa'], pcts: [['Tienen los 7', 1, 0]],
        d: 'Todas las personas que presentaron la primera etapa y cómo están después de parcialidades. Tienen los 7 bloques: los acreditaron en la primera etapa o completaron en parcialidades. Cifras preliminares.' },
};
function estadoParc() {
  const m = new Map();
  for (const [f, rs] of agruparPor(S.R.recs, r => r.p.f)) { const pres = rs.some(r => r.est === 'presento'); m.set(f, { pres, todos: pres && rs.every(r => r.est === 'presento' && r.acr) }); }
  return m;
}
function personaCQ(p) { const v = p.v || {}; return { f: p.f, pob: pobDe(p), genero: v.genero || 'Sin dato', edad: v.rango_edad || 'Sin dato', disc: v.discapacidad || 'Sin dato', lengua: v.lengua_indigena || 'Sin dato', com: v.comunidad_indigena || 'Sin dato', afro: 'Sin dato', esc: 'Sin dato', res: 'Parcialidades', tp: '' }; }
function acumulado() {
  if (!S.e1 || !S.R) return null; const ep = estadoParc(); let n = 0, b = 0;
  for (const e of S.e1.values()) { if (S.pob !== 'todos' && e.pob !== S.pob) continue; if (e.res === 'No se presentó') continue; b++; if (e.res === 'Acreditado' || (e.res === 'Parcialidades' && ep.get(e.f)?.todos)) n++; }
  return b ? { n, b, p: pc(n, b) } : null;
}
function cqFila(e, ep, et) {
  if (et === 'e1') { const pr = e.res !== 'No se presentó'; return [1, pr ? 1 : 0, e.res === 'Acreditado' ? 1 : 0, e.res === 'Parcialidades' ? 1 : 0, e.res === 'No acreditado' ? 1 : 0]; }
  const s = ep.get(e.f) || { pres: false, todos: false };
  if (et === 'parc') return [1, s.pres ? 1 : 0, s.todos ? 1 : 0, s.pres && !s.todos ? 1 : 0, s.pres ? 0 : 1];
  const par = e.res === 'Parcialidades';
  return [1, e.res === 'Acreditado' || (par && s.todos) ? 1 : 0, par && s.pres && !s.todos ? 1 : 0, par && !s.pres ? 1 : 0, e.res === 'No acreditado' ? 1 : 0];
}
const ORD_EDAD = ['18-19','20-24','25-29','30-34','35-39','40-44','45-49','50+'], ORD_ESC = ['Nunca cursó bachillerato','1 a 2 semestres','3 a 4 semestres','5 semestres o más'];
function cqDatos() {
  const et = S.e1 ? S.cq : 'parc', ep = estadoParc();
  let base = S.e1 ? [...S.e1.values()] : [...S.socio.values()].map(personaCQ);
  if (S.pob !== 'todos') base = base.filter(e => e.pob === S.pob);
  if (et === 'parc') base = base.filter(e => e.res === 'Parcialidades');
  if (et === 'acum') base = base.filter(e => e.res !== 'No se presentó');
  const suma = xs => xs.reduce((a, e) => { const v = cqFila(e, ep, et); return a.map((x, i) => x + v[i]); }, [0, 0, 0, 0, 0]);
  const secc = [['Total', null], ['Población', e => e.pob, ['PILARES', 'PPL']], ['Género', e => e.genero, ['Mujer', 'Hombre', 'Persona no binaria']], ['Grupo de edad', e => e.edad, ORD_EDAD],
    ['Discapacidad', e => e.disc, ['Sí', 'No']], ['Habla lengua indígena', e => e.lengua, ['Sí', 'No']], ['Se reconoce de comunidad indígena', e => e.com, ['Sí', 'No']]];
  if (S.e1) secc.push(['Se reconoce afrodescendiente', e => e.afro, ['Sí', 'No']], ['Estudios de bachillerato', e => e.esc, ORD_ESC], ['Vive en un Territorio de Paz', e => e.tp ? 'Sí' : 'No identificado', ['Sí', 'No identificado']]);
  const out = [];
  for (const [t, fn, ord] of secc) {
    if (!fn) { out.push({ tot: true, l: 'Total', v: suma(base) }); continue; }
    const g = agruparPor(base, fn); const ks = [...g.keys()].sort((a, b) => { const ia = ord.indexOf(a), ib = ord.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b); });
    out.push({ sec: t });
    ks.forEach(k => out.push({ l: k === 'Mujer' ? 'Mujeres' : k === 'Hombre' ? 'Hombres' : k === 'Persona no binaria' ? 'Personas no binarias' : k, v: suma(g.get(k)), tp: t.startsWith('Vive') && k === 'Sí' }));
    if (t.startsWith('Vive') && S.cqTP) {
      const gt = agruparPor(base.filter(e => e.tp), e => e.tp);
      [...gt.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([k, xs]) => out.push({ l: TP_NOM[k] || k, s: k, v: suma(xs), sub: true }));
    }
  }
  return { et, filas: out };
}
function pintarConsulta() {
  const v = $('#v-consulta'); if (!v) return;
  if (!S.socio && !S.e1) { v.innerHTML = sinBase(); return; }
  const { et, filas } = cqDatos(), E = CQ_ETAPAS[et];
  const celdaP = (x, i, j) => { const val = pc(x[i], x[j]); return `<td class="cq-p">${mb(val, et === 'acum' || i === 2 ? colorPct(val) : C.verde)}</td>`; };
  const hdr = `<tr><th></th>${E.cols.map(c => `<th class="n">${c}</th>`).join('')}${E.pcts.map(p => `<th class="cq-p">${p[0]}</th>`).join('')}</tr>`;
  const body = filas.map(r => r.sec ? `<tr class="cq-sec"><td colspan="${E.cols.length + E.pcts.length + 1}">${r.sec}</td></tr>` :
    `<tr class="${r.tot ? 'cq-tot' : ''} ${r.sub ? 'cq-sub' : ''} ${r.v[0] < 30 && !r.tot ? 'tenue' : ''}" ${r.v[0] < 30 && !r.tot ? `data-tip="<div class='tt'>Grupo pequeño</div>Menos de 30 personas: uno o dos casos mueven el porcentaje varios puntos."` : ''}>
      <td><b>${esc(r.l)}</b>${r.tp ? `<button class="cq-tp" id="cq-tp">${S.cqTP ? 'ocultar territorios' : 'ver por territorio'}</button>` : ''}</td>${r.v.map(x => `<td class="n">${fmt(x)}</td>`).join('')}${E.pcts.map(p => celdaP(r.v, p[1], p[2])).join('')}</tr>`).join('');
  const pobT = S.pob === 'todos' ? 'PILARES y PPL' : S.pob;
  v.innerHTML = `<div class="panel"><div class="sec-cab cq-cab"><div><div class="sec-t">Consulta rápida ${metodo(`<div class='tt'>${E.t}</div>${E.d}`)}</div><div class="sec-d">${pobT} · ${E.t.toLowerCase()} · los grupos de menos de 30 personas aparecen atenuados</div></div>
    <div class="cq-acc">${S.e1 ? `<div class="seg" id="cq-et">${Object.entries(CQ_ETAPAS).map(([k, x]) => `<button data-e="${k}" class="${k === et ? 'on' : ''}">${x.t}</button>`).join('')}</div>` : ''}
    <button class="ib" id="cq-xls" data-tip="Descargar la tabla en Excel"><svg><use href="#i-down"/></svg></button><button class="ib" id="cq-pdf" data-tip="Imprimir o guardar en PDF"><svg><use href="#i-pdf"/></svg></button></div></div>
    <div class="tabla-w cq-w" style="max-height:none"><table class="tabla cq">${`<thead>${hdr}</thead>`}<tbody>${body}</tbody></table></div>
    ${S.e1 ? '' : '<div class="nota-p">Para ver la primera etapa y el acumulado, sube a la carpeta la base de la primera etapa (etapa1.csv).</div>'}</div>`;
  v.querySelectorAll('#cq-et button').forEach(b => b.onclick = () => { S.cq = b.dataset.e; pintarConsulta(); });
  const tpb = $('#cq-tp'); if (tpb) tpb.onclick = () => { S.cqTP = !S.cqTP; pintarConsulta(); };
  $('#cq-xls').onclick = () => {
    const aoa = [[`Consulta rápida · ${E.t} · ${pobT}`], [], ['', ...E.cols, ...E.pcts.map(p => p[0] + ' (%)')]];
    filas.forEach(r => aoa.push(r.sec ? [r.sec] : [(r.sub ? '   ' : '') + r.l, ...r.v, ...E.pcts.map(p => { const x = pc(r.v[p[1]], r.v[p[2]]); return x == null ? '' : Math.round(x * 10) / 10; })]));
    aoa.push([], [E.d]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Consulta'); XLSX.writeFile(wb, `consulta_${et}_${S.pob}.xlsx`);
  };
  $('#cq-pdf').onclick = () => imprimirFicha('Consulta rápida · ' + E.t, pobT, `<table class="tabla cq" style="width:100%;font-size:9pt">${`<thead>${hdr}</thead>`}<tbody>${body}</tbody></table><p style="font-size:8pt;color:#6E6A5C">${E.d}</p>`);
}

function pintarBloques() {
  const v = $('#v-bloques'); if (!S.socio) { v.innerHTML = sinBase(); return; }
  const porB = agruparPor(S.R.recs, r => r.b);
  v.innerHTML = `<div class="sec-cab"><div><div class="sec-t">Resultados por bloque ${metodo("<div class='tt'>Método</div>Calificación = aciertos × 10 ÷ reactivos del bloque. Acredita con 60% de aciertos o más. La gráfica muestra cuántas personas obtuvieron cada número de aciertos; la línea punteada es el mínimo para acreditar.")}</div><div class="sec-d">Distribución de aciertos: en rojo quienes no alcanzan el 60%, en verde quienes acreditan</div></div></div>
  <div class="bloques">${BLOQUES.map(b => {
    const rs = porB.get(b.k) || [], a = agregar(rs), pres = rs.filter(r => r.est === 'presento');
    const n = pres.length ? Math.max(...pres.map(r => r.n)) : REACTIVOS_ESPERADOS[b.k];
    return `<div class="bq" data-b="${b.k}" style="--c:${colorPct(a.acrP)}"><div class="bq-c"><div><div class="bq-sig">${b.k} · ${n} reactivos · mínimo ${minAc(n)}</div><div class="bq-n">${b.n}</div></div>
      <div class="bq-p"><div class="num" style="color:${colorPct(a.acrP)}">${fp(a.acrP, 0)}</div><span>acredita</span></div></div>
      <div class="bq-m"><div><b>${fmt(a.pres)}</b><span>de ${fmt(a.asig)} presentaron</span></div><div><b>${f1(a.prom)}</b><span>promedio</span></div><div><b>${fp(a.asis, 0)}</b><span>asistencia</span></div></div>
      <div class="histo" data-tip="<div class='tt'>${esc(b.n)}</div>Mínimo para acreditar: <b>${minAc(n)} de ${n}</b> aciertos">${histograma(pres, n)}</div></div>`;
  }).join('')}</div>`;
}

let sedesModo = 'sede', sedesOrden = { k: 'acrP', asc: false }, sedesBusca = '', sedesF = { b: '', c: '', a: '' };
function recsSedes() { return S.R.recs.filter(r => (!sedesF.b || r.b === sedesF.b) && (!sedesF.c || r.p.corte === +sedesF.c) && (!sedesF.a || sedeAlc(r.p.sede) === sedesF.a)); }
function filasSedes() {
  const fn = sedesModo === 'sede' ? r => r.p.sede : r => sedeAlc(r.p.sede);
  return [...agruparPor(recsSedes(), fn).entries()].map(([k, rs]) => ({ k, nom: sedesModo === 'sede' ? sedeNombre(k) : k, alc: sedesModo === 'sede' ? sedeAlc(k) : '', ...agregar(rs) }));
}
function pintarSedes() {
  const v = $('#v-sedes'); if (!S.socio) { v.innerHTML = sinBase(); return; }
  let fs = filasSedes();
  const q = norm(sedesBusca); if (q) fs = fs.filter(f => norm(f.nom + ' ' + f.k + ' ' + f.alc).includes(q));
  const o = sedesOrden; fs.sort((a, b) => { const x = a[o.k] ?? -1, y = b[o.k] ?? -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * (o.asc ? 1 : -1); });
  const th = (k, t, cls = '') => `<th class="${cls} ${o.k === k ? 'ord' + (o.asc ? ' asc' : '') : ''}" data-ord="${k}">${t}</th>`;
  const alcs = [...new Set([...S.socio.values()].map(p => sedeAlc(p.sede)))].sort();
  const sel = (id, val, ops, todos) => `<label class="filtro"><select data-sf="${id}">${[['', todos], ...ops].map(([v, t]) => `<option value="${esc(v)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const A = agregar(recsSedes()), activos = [sedesF.b, sedesF.c, sedesF.a].filter(Boolean).length;
  v.innerHTML = `<div class="sec-cab"><div><div class="sec-t">${sedesModo === 'sede' ? 'Sedes' : 'Alcaldías'} ${metodo("<div class='tt'>Lectura</div>Asistencia y acreditación de las evaluaciones asignadas a cada sede. La alcaldía es la de la sede donde se presenta, no la de residencia. Las filas con menos de 15 evaluaciones presentadas aparecen atenuadas: con pocos casos los porcentajes varían mucho.")}</div><div class="sec-d">${fs.length} ${sedesModo === 'sede' ? 'sedes' : 'alcaldías'} · toca una fila para ver su ficha</div></div>
   <div class="herr"><div class="seg"><button data-sm="sede" class="${sedesModo === 'sede' ? 'on' : ''}">Sede</button><button data-sm="alc" class="${sedesModo === 'alc' ? 'on' : ''}">Alcaldía</button></div>
   <label class="buscar"><svg><use href="#i-search"/></svg><input id="q-sede" placeholder="Buscar sede" value="${esc(sedesBusca)}"></label></div></div>
   <div class="filtros">
     <div class="seg seg-b"><button data-sb="" class="${!sedesF.b ? 'on' : ''}">Todos</button>${BLOQUES.map(b => `<button data-sb="${b.k}" class="${sedesF.b === b.k ? 'on' : ''}" data-tip="${esc(b.n)}">${b.k}</button>`).join('')}</div>
     ${sel('c', sedesF.c, CORTES.map(c => [c.id, `${c.hora} h · ${c.n}`]), 'Todos los turnos')}
     ${sedesModo === 'sede' ? sel('a', sedesF.a, alcs.map(a => [a, a]), 'Todas las alcaldías') : ''}
     ${activos ? `<button class="limpiar" data-sf-limpiar>Quitar filtros</button>` : ''}
     <div class="filtro-res"><b>${fmt(A.pres)}</b> presentadas · asistencia <b>${fp(A.asis)}</b> · acreditación <b>${fp(A.acrP)}</b></div>
   </div>
   <div class="panel"><div class="tabla-w"><table class="tabla"><thead><tr>${th('nom', sedesModo === 'sede' ? 'Sede' : 'Alcaldía')}${sedesModo === 'sede' ? th('alc', 'Alcaldía', 'ocm') : ''}${th('asig', 'Programadas', 'n ocm')}${th('pres', 'Presentaron', 'n')}${th('asis', 'Asistencia')}${th('acrP', 'Acreditación')}${th('prom', 'Promedio', 'n ocm')}</tr></thead><tbody>
   ${fs.map(f => `<tr data-sede="${esc(f.k)}" class="${f.pres < 15 ? 'tenue' : ''}"><td><b>${esc(f.nom)}</b>${sedesModo === 'sede' && f.nom !== f.k ? `<span class="sub">${esc(f.k)}</span>` : ''}</td>${sedesModo === 'sede' ? `<td class="ocm">${esc(f.alc)}</td>` : ''}<td class="n ocm">${fmt(f.asig)}</td><td class="n">${fmt(f.pres)}</td><td>${mb(f.asis, colorPct(f.asis))}</td><td>${mb(f.acrP)}</td><td class="n ocm"><b class="num">${f1(f.prom)}</b></td></tr>`).join('')}
   </tbody></table></div></div>`;
}

function ordenGrupo(a, b) { const na = parseInt(a), nb = parseInt(b); if (!isNaN(na) && !isNaN(nb)) return na - nb; const o = ['Sí', 'No', 'Sin dato']; if (o.includes(a) && o.includes(b)) return o.indexOf(a) - o.indexOf(b); return a.localeCompare(b); }
function perfilDatos() {
  return VARS.map(([k, t]) => {
    const gs = [...agruparPor(S.R.recs, r => r.p.v[k] || 'Sin dato').entries()].map(([g, rs]) => ({ g, ...agregar(rs), personas: new Set(rs.map(r => r.p.f)).size })).sort((a, b) => ordenGrupo(a.g, b.g));
    const ok = gs.filter(x => x.pres >= 30 && x.acrP != null);
    const br = ok.length > 1 ? Math.max(...ok.map(x => x.acrP)) - Math.min(...ok.map(x => x.acrP)) : null;
    const okA = gs.filter(x => x.venc >= 30 && x.asis != null);
    const brA = okA.length > 1 ? Math.max(...okA.map(x => x.asis)) - Math.min(...okA.map(x => x.asis)) : null;
    return { k, t, gs, br, brA, alto: ok.length > 1 ? ok.reduce((m, x) => x.acrP > m.acrP ? x : m) : null, bajo: ok.length > 1 ? ok.reduce((m, x) => x.acrP < m.acrP ? x : m) : null };
  });
}
let perfilM = 'acrP';
function pintarPerfil() {
  const v = $('#v-perfil'); if (!S.socio) { v.innerHTML = sinBase(); return; }
  const T = S.R.T, m = perfilM, gen = m === 'acrP' ? T.acrP : T.asis, nMin = 30, cuenta = g => m === 'acrP' ? g.pres : g.venc;
  const D = perfilDatos().map(d => {
    const gs = d.gs.filter(g => g[m] != null), ok = gs.filter(g => cuenta(g) >= nMin);
    const br = ok.length > 1 ? Math.max(...ok.map(g => g[m])) - Math.min(...ok.map(g => g[m])) : null;
    return { ...d, gs, ok, brm: br };
  }).sort((a, b) => (b.brm ?? -1) - (a.brm ?? -1));
  const vals = D.flatMap(d => d.gs.map(g => g[m])).concat(gen ?? []);
  if (!vals.length) { v.innerHTML = `<div class="vacio panel"><b>Perfil de aspirantes</b>Aparecerá en cuanto se reciba el primer corte.</div>`; return; }
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 4) / 5) * 5), hi = Math.min(100, Math.ceil((Math.max(...vals) + 4) / 5) * 5);
  const X = val => (val - lo) / (hi - lo) * 100, paso = hi - lo > 40 ? 10 : 5;
  const ticks = []; for (let t = lo; t <= hi; t += paso) ticks.push(t);
  const maxP = Math.max(...D.flatMap(d => d.gs.map(g => g.personas)));
  const tam = p => .55 + 1.05 * Math.sqrt(p / maxP);
  const etq = m === 'acrP' ? 'Acreditación' : 'Asistencia';
  v.innerHTML = `<div class="sec-cab"><div><div class="sec-t">Brechas por perfil ${metodo(`<div class='tt'>Método · comparación de proporciones</div>Cada punto es un grupo; su posición es su ${etq.toLowerCase()} y su tamaño, cuántas personas tiene. La línea oscura es el promedio general. La franja une al grupo más alto con el más bajo: entre más larga, mayor la brecha. Solo se mide la brecha entre grupos con 30 o más evaluaciones; los puntos huecos tienen menos. Una diferencia muestra una asociación, no una causa.`)}</div><div class="sec-d">Cada punto es un grupo de aspirantes; verde, por arriba del general; rojo, por debajo. Toca una fila para ver el detalle.</div></div>
    <div class="seg"><button data-pm="acrP" class="${m === 'acrP' ? 'on' : ''}">Acreditación</button><button data-pm="asis" class="${m === 'asis' ? 'on' : ''}">Asistencia</button></div></div>
  <div class="panel bz-p">
    <div class="bz bz-cab"><div class="bz-l"><span class="ceja">Característica</span></div>
      <div class="bz-t">${ticks.map(t => `<span class="bz-tk" style="left:${X(t)}%">${t}%</span>`).join('')}<span class="bz-gl" style="left:${X(gen)}%">General ${fp(gen)}</span></div>
      <div class="bz-v"><span class="ceja">Brecha</span></div></div>
    ${D.map(d => {
      const ord = [...d.gs].sort((a, b) => a[m] - b[m]), mn = d.ok.length ? d.ok.reduce((a, g) => g[m] < a[m] ? g : a) : null, mx = d.ok.length ? d.ok.reduce((a, g) => g[m] > a[m] ? g : a) : null;
      const visible = g => d.gs.length <= 3 || g === mn || g === mx;
      return `<div class="bz" data-pv="${d.k}">
        <div class="bz-l"><b>${d.t}</b><span>${d.gs.length} grupos</span></div>
        <div class="bz-t"><div class="bz-linea"></div>${ticks.map(t => `<i class="bz-gr" style="left:${X(t)}%"></i>`).join('')}
          ${mn && mx ? `<div class="bz-rango" style="left:${X(mn[m])}%;width:${X(mx[m]) - X(mn[m])}%"></div>` : ''}
          <i class="bz-gen" style="left:${X(gen)}%"></i>
          ${ord.map((g, i) => { const c = g[m] >= gen ? C.verde : C.rojo, pq = cuenta(g) < nMin; return `<span class="bz-d ${pq ? 'hueco' : ''}" style="left:${X(g[m])}%;--s:${tam(g.personas)}rem;--c:${c}" data-tip="<div class='tt'>${esc(d.t)}: ${esc(g.g)}</div>${etq} <b>${fp(g[m])}</b> (${g[m] - gen >= 0 ? '+' : ''}${(g[m] - gen).toFixed(1)} pts frente al general)<br>${fmt(g.personas)} personas · ${fmt(cuenta(g))} evaluaciones${pq ? '<br>Grupo pequeño: no entra en la brecha' : ''}"></span>${visible(g) ? `<span class="bz-e ${i % 2 ? 'ab' : 'ar'}" style="left:${X(g[m])}%">${esc(g.g)}</span>` : ''}`; }).join('')}
        </div>
        <div class="bz-v">${d.brm != null ? `<b style="color:${d.brm >= 10 ? C.rojoD : d.brm >= 5 ? C.arenaD : 'var(--tinta-2)'}">${d.brm.toFixed(1)}</b><span>pts</span>` : '<span>—</span>'}</div>
      </div>`; }).join('')}
    <div class="leyenda"><span><i style="background:${C.verde};border-radius:50%"></i>Arriba del general</span><span><i style="background:${C.rojo};border-radius:50%"></i>Abajo del general</span><span><i style="border:2px solid ${C.rojo};border-radius:50%"></i>Grupo con menos de 30 evaluaciones</span><span><i style="background:var(--tinta);width:2px"></i>Promedio general</span><span>Tamaño del punto = número de personas</span></div>
  </div>`;
}
function detallePerfil(k) {
  const d = perfilDatos().find(x => x.k === k); if (!d) return;
  abrirCajon(d.t, 'Detalle por grupo', `<table class="tabla"><thead><tr><th>Grupo</th><th class="n">Personas</th><th>Asistencia</th><th>Acreditación</th><th class="n">Prom.</th></tr></thead><tbody>${d.gs.map(g => `<tr class="${g.pres < 30 ? 'tenue' : ''}"><td><b>${esc(g.g)}</b></td><td class="n">${fmt(g.personas)}</td><td>${mb(g.asis, C.arena)}</td><td>${mb(g.acrP)}</td><td class="n">${f1(g.prom)}</td></tr>`).join('')}</tbody></table>`);
}

let reactB = 'PM';
const colP = p => p < .30 ? C.rojo : p <= .70 ? C.arena : C.verde;
function pintarReactivos() {
  const v = $('#v-reactivos'); if (!S.socio) { v.innerHTML = sinBase(); return; }
  const A = reactivos(reactB);
  const cab = `<div class="sec-cab"><div><div class="sec-t">Análisis de reactivos ${metodo("<div class='tt'>Método · Teoría Clásica de los Tests</div><b>Dificultad (p)</b>: proporción de personas que acertaron el reactivo. Menos de 0.30 difícil, 0.30 a 0.70 medio, más de 0.70 fácil.<br><b>Discriminación (D)</b>: diferencia de aciertos entre el 27% con mejor y el 27% con peor resultado (Ebel). 0.40 o más: excelente; 0.30–0.39: buena; 0.20–0.29: regular; menos de 0.20: revisar el reactivo.")}</div><div class="sec-d">Cada barra es un reactivo: su altura es el porcentaje de personas que lo acertaron. Toca una para ver su detalle.</div></div>
   <div class="seg">${BLOQUES.map(b => `<button data-rb="${b.k}" class="${b.k === reactB ? 'on' : ''}">${b.k}</button>`).join('')}</div></div>`;
  if (!A) { v.innerHTML = cab + `<div class="vacio panel"><b>${BQ[reactB].n}</b>Todavía no hay resultados de este bloque.</div>`; return; }
  const ord = A.p.map((p, j) => ({ j, p, D: A.D[j] })).sort((a, b) => a.p - b.p);
  const nDif = A.p.filter(p => p < .3).length, nFac = A.p.filter(p => p > .7).length, nRev = A.D.filter(d => d != null && d < .2).length;
  const etD = d => d == null ? '—' : d >= .4 ? 'Excelente' : d >= .3 ? 'Buena' : d >= .2 ? 'Regular' : 'Revisar';
  v.innerHTML = cab + `<div class="sec kpis">
    ${kpi('Personas analizadas', fmt(A.N), BQ[reactB].n, C.arena, 100)}
    ${kpi('Reactivos difíciles', nDif, `de ${A.n} con p menor a 0.30`, C.rojo, nDif / A.n * 100)}
    ${kpi('Reactivos fáciles', nFac, `de ${A.n} con p mayor a 0.70`, C.verde, nFac / A.n * 100)}
    ${kpi('Por revisar', A.D[0] == null ? '—' : nRev, A.D[0] == null ? 'Se necesitan 37+ personas' : 'discriminación menor a 0.20', C.arenaD, A.D[0] == null ? 0 : nRev / A.n * 100)}
  </div>
  <div class="panel sec"><div class="tira" style="--n:${A.n}">${A.p.map((p, j) => `<div style="background:${colP(p)};--h:${Math.max(4, p * 100)}%;animation-delay:${j * 12}ms" data-tip="<div class='tt'>Reactivo ${j + 1}</div>Dificultad p = <b>${p.toFixed(2)}</b> (${Math.round(p * 100)}% acierta)<br>Discriminación D = <b>${A.D[j] == null ? '—' : A.D[j].toFixed(2)}</b> · ${etD(A.D[j])}"><span>${A.n <= 40 ? j + 1 : ''}</span></div>`).join('')}</div>
   <div class="escala"><span><i style="background:${C.rojo}"></i>Difícil (p &lt; 0.30)</span><span><i style="background:${C.arena}"></i>Medio</span><span><i style="background:${C.verde}"></i>Fácil (p &gt; 0.70)</span></div></div>
  <div class="panel"><div class="sec-cab"><div class="sec-t">Reactivos más difíciles</div></div><table class="tabla"><thead><tr><th>Reactivo</th><th>Dificultad</th><th class="n">p</th><th class="n">D</th><th>Discriminación</th></tr></thead><tbody>
   ${ord.slice(0, 10).map(x => `<tr><td><b>P. ${x.j + 1}</b></td><td>${mb(x.p * 100, colP(x.p))}</td><td class="n">${x.p.toFixed(2)}</td><td class="n">${x.D == null ? '—' : x.D.toFixed(2)}</td><td><span class="chip ${x.D == null ? '' : x.D < .2 ? 'r' : x.D >= .3 ? 'v' : 'a'}">${etD(x.D)}</span></td></tr>`).join('')}
  </tbody></table></div>`;
}

let alFiltro = 'revision';
const TIPOS_AL = {
  revision: { t: 'Varios intentos · en revisión', c: C.arena, d: 'Se calificaron con el máximo por reactivo. Quedan en revisión hasta que se valide la incidencia.' },
  noasig: { t: 'Bloque no asignado', c: C.rojo, d: 'La persona tiene intentos en un bloque que no le tocaba. No cuentan en los resultados; hay que revisarlos.' },
  curso: { t: 'Intentos en curso', c: C.arena, d: 'Al descargar el archivo, estas personas aún estaban contestando. Cuentan en la asistencia, pero se califican hasta que llegue un archivo más reciente.' },
  verif: { t: 'Diferencia con el resumen', c: C.rojo, d: 'La calificación más alta de Moodle no coincide con la del resumen general.' },
  incid: { t: 'Incidencias resueltas', c: C.verde, d: 'Casos con una regla aplicada desde la base de incidencias.' },
  vacio: { t: 'Presentaron sin contestar', c: C.arenaD, d: 'Iniciaron el intento pero no respondieron ningún reactivo. Cuentan como presentados con 0.' },
  archivos: { t: 'Archivos', c: C.verdeD, d: 'Archivos leídos de la carpeta y cuentas fuera de la base.' },
};
function pintarAlertas() {
  const v = $('#v-alertas'); if (!S.socio) { v.innerHTML = sinBase() + `<div class="panel" style="margin-top:1rem">${fuentesHtml()}</div>`; return; }
  const R = S.R, cnt = t => t === 'archivos' ? [...S.archivos.values()].filter(x => x.error).length : R.alertas.filter(a => a.tipo === t).length;
  let cuerpo;
  if (alFiltro === 'archivos') {
    cuerpo = `<div class="panel">${fuentesHtml()}${R.fuera.size ? `<div class="sec-d" style="margin-top:.8rem">${fmt(R.fuera.size)} cuentas con intentos que no están en la base de aspirantes (cuentas de control o prueba). No se cuentan en los resultados.</div>` : ''}${R.verificados ? `<div class="sec-d">${fmt(R.verificados)} calificaciones del resumen de Moodle usadas para verificar.</div>` : ''}</div>`;
  } else {
    const xs = R.alertas.filter(a => a.tipo === alFiltro);
    cuerpo = `<div class="panel"><div class="sec-d" style="margin-bottom:.6rem">${TIPOS_AL[alFiltro].d}</div>${xs.length ? `<div class="tabla-w"><table class="tabla"><thead><tr><th>Folio</th><th>Bloque</th><th class="ocm">Sede</th><th class="n">Intentos</th><th class="n">Aciertos</th><th>Regla aplicada</th><th>Resultado</th></tr></thead><tbody>
      ${xs.slice(0, 600).map(a => { const r = a.r; return `<tr data-folio="${esc(r.p.f)}"><td><b>${esc(r.p.f)}</b><span class="sub">${esc(r.p.turno)}</span></td><td>${r.b}</td><td class="ocm">${esc(sedeNombre(r.p.sede))}</td><td class="n">${r.ints || '—'}</td><td class="n">${r.anulado || r.est === 'curso' ? '—' : `${r.ac}/${r.n}`}</td><td>${REGLAS[r.regla] || ''}${r.inc ? `<span class="sub">${esc(r.inc.estatus)}</span>` : ''}${a.mg != null ? `<span class="sub">Resumen: ${a.mg} · Moodle: ${r.moodle}</span>` : ''}</td><td>${r.est === 'curso' ? '<span class="chip a">En curso</span>' : r.anulado ? '<span class="chip">Anulado</span>' : r.acr ? '<span class="chip v">Acredita</span>' : '<span class="chip r">No acredita</span>'}</td></tr>`; }).join('')}
      </tbody></table></div>${xs.length > 600 ? `<div class="sec-d">Se muestran 600 de ${fmt(xs.length)}. Descarga el archivo completo con el botón de descarga.</div>` : ''}` : `<div class="vacio">Sin casos.</div>`}</div>`;
  }
  v.innerHTML = `<div class="sec-cab"><div><div class="sec-t">Alertas y control de calidad</div><div class="sec-d">Toca un tipo para ver los casos</div></div></div>
   <div class="al-tipos">${Object.entries(TIPOS_AL).map(([k, x]) => { const n = cnt(k); return `<div class="kpi ${alFiltro === k ? 'sel' : ''}" style="--c:${x.c}" data-al="${k}"><div class="kpi-l">${x.t}</div><div class="kpi-v num">${k === 'archivos' ? S.archivos.size : fmt(n)}</div><div class="kpi-s">${k === 'archivos' ? (n ? n + ' con error' : 'todos leídos') : '&nbsp;'}</div></div>`; }).join('')}</div>${cuerpo}`;
}

/* ---------------- cajón (detalle) ---------------- */
function abrirCajon(t1, t2, html, acciones) {
  $('#cajon-t').innerHTML = `<div class="cajon-t1">${t1}</div><div class="cajon-t2">${t2 || ''}</div>`;
  $('#cajon-c').innerHTML = html; $('#cajon-acc').innerHTML = acciones || '';
  $('#cajon').classList.add('ver'); $('#velo').classList.add('ver'); $('#cajon').setAttribute('aria-hidden', 'false');
}
function cerrarCajon() { $('#cajon').classList.remove('ver'); $('#velo').classList.remove('ver'); $('#cajon').setAttribute('aria-hidden', 'true'); }
function tablaPorBloque(recs) {
  const porB = agruparPor(recs, r => r.b);
  return `<table class="tabla"><thead><tr><th>Bloque</th><th class="n">Programadas</th><th class="n">Presentaron</th><th>Acreditación</th><th class="n">Prom.</th></tr></thead><tbody>${BLOQUES.filter(b => porB.has(b.k)).map(b => { const a = agregar(porB.get(b.k)); return `<tr><td><b>${b.k}</b><span class="sub">${b.n}</span></td><td class="n">${fmt(a.asig)}</td><td class="n">${fmt(a.pres)}${a.pend ? `<span class="sub">${fmt(a.pend)} pend.</span>` : ''}</td><td>${mb(a.acrP)}</td><td class="n">${f1(a.prom)}</td></tr>`; }).join('')}</tbody></table>`;
}
function kpisMini(a) { return `<div class="kpis">${kpi('Programadas', fmt(a.asig), a.pend ? `${fmt(a.pend)} pendientes` : 'todas con corte', C.arena, 100)}${kpi('Asistencia', fp(a.asis), `${fmt(a.pres)} presentaron`, colorPct(a.asis), a.asis)}${kpi('Acreditación', fp(a.acrP), `${fmt(a.acr)} acreditan`, colorPct(a.acrP), a.acrP)}${kpi('Promedio', f1(a.prom), 'de 0 a 10', C.arena, (a.prom || 0) * 10)}</div>`; }
function fichaSede(cod) {
  const rs = recsSedes().filter(r => (sedesModo === 'sede' ? r.p.sede : sedeAlc(r.p.sede)) === cod), a = agregar(rs);
  const nom = sedesModo === 'sede' ? sedeNombre(cod) : cod;
  const porC = agruparPor(rs, r => r.p.corte);
  const html = `${kpisMini(a)}<h4>Por bloque</h4>${tablaPorBloque(rs)}<h4>Por turno</h4><table class="tabla"><thead><tr><th>Turno</th><th class="n">Programadas</th><th>Asistencia</th><th>Acreditación</th></tr></thead><tbody>${[...porC.entries()].sort((x, y) => x[0] - y[0]).map(([c, xs]) => { const b = agregar(xs); const ct = CORTES.find(k => k.id === c); return `<tr><td><b>${ct ? ct.n : 'Sin turno'}</b></td><td class="n">${fmt(b.asig)}</td><td>${mb(b.asis, colorPct(b.asis))}</td><td>${mb(b.acrP)}</td></tr>`; }).join('')}</tbody></table>`;
  abrirCajon(esc(nom), sedesModo === 'sede' ? `${esc(cod)} · ${esc(sedeAlc(cod))}` : 'Alcaldía de la sede', html, `<button class="ib" id="b-ficha" data-tip="Ficha en PDF"><svg><use href="#i-pdf"/></svg></button>`);
  $('#b-ficha').onclick = () => imprimirFicha(nom, sedesModo === 'sede' ? cod + ' · ' + sedeAlc(cod) : '', html);
}
function imprimirFicha(t, s, html) {
  $('#imprimir').innerHTML = `<div style="font-family:Inter,sans-serif;color:#2E2B24"><div style="display:flex;gap:10px;align-items:center;margin-bottom:6px"><div style="width:5px;height:38px;background:linear-gradient(#B66666 33%,#BDB58D 33% 66%,#778E88 66%)"></div><div><div style="font-family:'Source Serif 4',serif;font-size:20pt;font-weight:700">${esc(t)}</div><div style="font-size:9pt;color:#6E6A5C">${esc(s)} · Parcialidades SABER-SECTEI · corte de ${hora(S.actualizado)} h, 28 nov 2026 · Resultados preliminares</div></div></div>${html}</div>`;
  document.body.classList.add('imp-ficha'); setTimeout(() => { window.print(); document.body.classList.remove('imp-ficha'); }, 80);
}

/* ---------- modo demostración (datos simulados en memoria, nunca se publican) ---------- */
const DEMO = (() => { const v = new URLSearchParams(location.search).get('demo'); return v == null ? 0 : Math.min(6, Math.max(1, parseInt(v) || 4)); })();
function generarDemo() {
  let s = 20261128; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const nor = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const dif = { PM: .52, CH: .64, PFH: .66, LCI: .62, CNET: .60, CS: .63, CD: .68 };
  for (const p of S.socio.values()) {
    if (!p.corte || p.corte > DEMO) continue;
    const beca = p.v.tiene_beca_pilares === 'Sí', hab = nor() * .13;
    for (const b of p.asig) {
      if (rnd() < (beca ? .08 : .2)) continue;
      const n = REACTIVOS_ESPERADOS[b], k = rnd() < .02 ? 2 : 1;
      const dj = Array.from({ length: n }, (_, j) => ((j * 37 + b.length * 11) % 17) / 17 * .5 - .25);
      for (let a = 0; a < k; a++) {
        const it = new Int8Array(n), vacio = rnd() < .03;
        for (let j = 0; j < n; j++) it[j] = vacio ? -1 : rnd() < Math.min(.97, Math.max(.03, dif[b] + hab + dj[j])) ? 1 : 0;
        const t0s = `28 de noviembre de 2026  ${String(7 + p.corte * 2).padStart(2, '0')}:${10 + a * 20}`;
        S.intentos.set(p.f + '|' + b + '|' + t0s, { f: p.f, b, t0: fechaMoodle(t0s), t0s, est: 'Finalizado', dur: '1 hora', g: NaN, it, fuente: 'demostración' });
      }
      S.pistaCorte.add(p.corte + '|' + b);
    }
  }
}

/* ---------- gráficas del seguimiento ---------- */
function serieCortes() {
  const R = S.R; let ae = 0, ap = 0, aa = 0;
  return CORTES.map(c => {
    const a = agregar(R.recs.filter(r => r.p.corte === c.id)), rec = BLOQUES.some(b => R.recibido.has(c.id + '|' + b.k));
    ae += a.asig; if (rec) { ap += a.pres; aa += a.acr; }
    return { c, a, rec, ae, ap: rec ? ap : null, aa: rec ? aa : null };
  });
}
function curvaAvance() {
  const D = serieCortes(), W = 640, H = 250, L = 56, Rr = 14, Tp = 16, B = 40, mx = D[D.length - 1].ae || 1;
  const x = i => L + i * (W - L - Rr) / (D.length - 1), y = v => Tp + (1 - v / mx) * (H - Tp - B);
  const ok = D.filter(d => d.ap != null), path = (k) => ok.map((d, i) => `${i ? 'L' : 'M'}${x(D.indexOf(d))},${y(d[k])}`).join('');
  const area = ok.length ? `${path('ap')}L${x(D.indexOf(ok[ok.length - 1]))},${y(0)}L${x(D.indexOf(ok[0]))},${y(0)}Z` : '';
  const ticks = [0, .25, .5, .75, 1].map(t => Math.round(mx * t));
  return `<svg class="graf" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
    ${ticks.map(t => `<line x1="${L}" x2="${W - Rr}" y1="${y(t)}" y2="${y(t)}" class="g-rej"/><text x="${L - 8}" y="${y(t) + 4}" class="g-eje" text-anchor="end">${fmt(t)}</text>`).join('')}
    <path d="${D.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.ae)}`).join('')}" class="g-esp"/>
    ${area ? `<path d="${area}" class="g-area"/><path d="${path('ap')}" class="g-pres"/><path d="${path('aa')}" class="g-acr"/>` : ''}
    ${D.map((d, i) => `<text x="${x(i)}" y="${H - 14}" class="g-eje" text-anchor="middle">${d.c.hora}</text>
      <circle cx="${x(i)}" cy="${y(d.ae)}" r="3.2" class="g-pe"/>${d.ap != null ? `<circle cx="${x(i)}" cy="${y(d.ap)}" r="4.5" class="g-pp"/><circle cx="${x(i)}" cy="${y(d.aa)}" r="3.5" class="g-pa"/>` : ''}
      <rect class="g-hit" x="${x(i) - 22}" y="${Tp}" width="44" height="${H - Tp - B}" data-tip="<div class='tt'>Corte ${d.c.id} · ${d.c.hora} h</div>Esperadas acumuladas <b>${fmt(d.ae)}</b>${d.ap != null ? `<br>Presentadas acumuladas <b>${fmt(d.ap)}</b><br>Acreditadas acumuladas <b>${fmt(d.aa)}</b>` : '<br>Pendiente'}"/>`).join('')}
  </svg>
  <div class="leyenda"><span><i style="background:${C.arena}"></i>Esperadas (acumulado)</span><span><i style="background:${C.verde}"></i>Presentadas</span><span><i style="background:${C.verdeD}"></i>Acreditadas</span></div>`;
}
function barrasCortes() {
  const D = serieCortes();
  return `<div class="av">${D.map(d => { const a = d.a, t = a.asig || 1; return `<div class="av-f" data-corte="${d.c.id}" data-tip="<div class='tt'>${d.c.hora} h · ${esc(d.c.n)}</div>${d.rec ? `Presentaron <b>${fmt(a.pres)}</b> · no se presentaron <b>${fmt(a.aus)}</b><br>Acreditan <b>${fmt(a.acr)}</b> (${fp(a.acrP)})` : `Pendiente · se esperan <b>${fmt(a.asig)}</b>`}">
     <div class="av-l"><b>${d.c.hora}</b><span>${esc(d.c.n)}</span></div>
     <div class="av-b">${d.rec ? `<i style="width:${a.acr / t * 100}%;background:${C.verdeD}"></i><i style="width:${(a.pres - a.acr) / t * 100}%;background:${C.verde}"></i><i style="width:${a.aus / t * 100}%;background:${C.rojo}"></i>` : ''}<i style="width:${a.pend / t * 100}%;background:transparent"></i></div>
     <div class="av-n">${d.rec ? fp(a.asis, 0) : '<span>pend.</span>'}</div></div>`; }).join('')}</div>
   <div class="leyenda"><span><i style="background:${C.verdeD}"></i>Acreditaron</span><span><i style="background:${C.verde}"></i>Presentaron sin acreditar</span><span><i style="background:${C.rojo}"></i>No se presentaron</span><span><i style="background:var(--crema-2);border:1px solid var(--linea)"></i>Pendiente</span></div>`;
}

/* ---------- informe de avance (una lámina, para PDF/WhatsApp) ---------- */
function construirInforme() {
  const R = S.R, T = R.T, cs = CORTES.filter(c => BLOQUES.some(b => R.recibido.has(c.id + '|' + b.k))), ult = cs[cs.length - 1];
  const porB = agruparPor(R.recs, r => r.b), rev = R.alertas.filter(a => a.tipo === 'revision').length, na = R.alertas.filter(a => a.tipo === 'noasig').length;
  const titulo = !cs.length ? 'Informe de avance: aún sin cortes recibidos' : cs.length === 6 ? 'Informe de cierre de la jornada' : `Informe de avance al corte de las ${ult.hora} h`;
  const D = serieCortes();
  const cuerpo = `<div class="inf">
    <div class="inf-k">${[['Asistencia', fp(T.asis), `${fmt(T.presC)} de ${fmt(T.venc)}`], ['Acreditación', fp(T.acrP), `${fmt(T.acr)} evaluaciones`], ['Promedio', f1(T.prom), 'de 0 a 10'], ['Cortes', `${cs.length}/6`, cs.length === 6 ? 'jornada concluida' : 'recibidos']].map(k => `<div><div class="e">${k[0]}</div><div class="v">${k[1]}</div><div class="s">${k[2]}</div></div>`).join('')}</div>
    <div class="inf-c"><h5>Asistencia por corte</h5>${D.map(d => `<div class="l-fila"><span>${d.c.hora} h<small>${esc(d.c.n)}</small></span><div class="mini"><i style="width:${d.rec ? d.a.asis : 0}%;background:${C.verde}"></i></div><b>${d.rec ? fp(d.a.asis, 0) : '—'}</b></div>`).join('')}</div>
    <div class="inf-c"><h5>Acreditación por bloque</h5>${BLOQUES.map(b => { const a = agregar(porB.get(b.k) || []); return `<div class="l-fila"><span>${b.k}<small>${fmt(a.pres)} pres.</small></span><div class="mini"><i style="width:${a.acrP || 0}%;background:${colorPct(a.acrP)}"></i></div><b>${a.pres ? fp(a.acrP, 0) : '—'}</b></div>`; }).join('')}</div>
  </div>
  <div class="inf-pie">${rev || na ? `En revisión: ${fmt(rev)} evaluaciones con varios intentos${na ? ` · ${fmt(na)} intentos en bloques no asignados` : ''}. ` : ''}Cifras preliminares; cambian con cada corte.</div>`;
  const sub = `Corte: <b>${ult ? ult.hora + ' h · ' + esc(ult.n) : 'sin cortes'}</b> · Última actualización de la base: <b>${fechaHora(S.fechaBase)}</b> · Generado: ${fechaHora(new Date())}`;
  return [lamina('l-inf', 'Informe de avance', titulo, sub, cuerpo, 1)];
}

/* =====================================================================
   4. PARTE DE CORTE, PRESENTACIÓN Y DESCARGA
   ===================================================================== */
function ultimoCorte() { const R = S.R; let u = 0; CORTES.forEach(c => { if (BLOQUES.some(b => R.recibido.has(c.id + '|' + b.k))) u = c.id; }); return u; }
function textoParte() {
  const R = S.R, T = R.T, u = ultimoCorte(), cs = CORTES.filter(c => BLOQUES.some(b => R.recibido.has(c.id + '|' + b.k)));
  const porB = agruparPor(R.recs, r => r.b);
  const bl = BLOQUES.map(b => [b, agregar(porB.get(b.k) || [])]).filter(([, a]) => a.pres > 0);
  const rev = R.alertas.filter(a => a.tipo === 'revision').length, na = R.alertas.filter(a => a.tipo === 'noasig').length;
  const L = [`*Parcialidades SABER-SECTEI · 28 nov 2026*`, `_Resultados preliminares · ${hora(new Date())} h_`, ''];
  L.push(cs.length ? `Cortes con información: ${cs.map(c => c.hora).join(', ')} (${cs.length} de 6)` : 'Aún no se recibe ningún corte.');
  if (T.venc) {
    L.push(`• Se presentaron *${fmt(T.presC)}* de ${fmt(T.venc)} evaluaciones esperadas (*${fp(T.asis)}* de asistencia).`);
    L.push(`• Acredita el *${fp(T.acrP)}* de las evaluaciones presentadas; promedio ${f1(T.prom)}.`);
    if (bl.length) L.push('', '*Acreditación por bloque*', ...bl.map(([b, a]) => `${b.k}: ${fp(a.acrP)} (${fmt(a.pres)} presentadas)`));
  }
  if (rev || na) L.push('', `⚠️ En revisión: ${rev ? fmt(rev) + ' casos con varios intentos' : ''}${rev && na ? '; ' : ''}${na ? fmt(na) + ' intentos en bloques no asignados' : ''}.`);
  L.push('', location.href.split('?')[0]);
  return L.join('\n');
}
async function compartir(texto) {
  if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ text: texto }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
}

function descargarPersonas() {
  if (!S.R || !S.socio) return avisa('Aún no hay datos para descargar');
  const ks = BLOQUES.map(b => b.k), cs = CORTES.filter(c => BLOQUES.some(b => S.R.recibido.has(c.id + '|' + b.k)));
  const cab = ['folio', 'genero', 'rango_edad', 'turno', 'sede', 'nombre_sede', 'alcaldia_sede', 'bloques_asignados', 'bloques_presentados', 'bloques_acreditados', 'acreditados', 'no_acreditados', 'no_presentados', 'estatus_preliminar', 'en_revision', ...ks.map(k => 'calif_' + k)];
  const filas = [cab];
  for (const [f, rs] of agruparPor(S.R.recs, r => r.p.f)) {
    const p = rs[0].p, pres = rs.filter(r => r.est === 'presento'), acr = pres.filter(r => r.acr), pend = rs.some(r => r.est === 'pend' || r.est === 'curso');
    const est = pend ? 'Pendiente de resultados' : !pres.length ? 'No se presentó' : acr.length === rs.length ? 'Acreditó todos sus bloques' : acr.length ? 'Acreditó parcialmente' : 'No acreditó ningún bloque';
    const cal = Object.fromEntries(rs.map(r => [r.b, r.est === 'presento' ? r.cal.toFixed(2) : r.est === 'ausente' ? 'NP' : '']));
    filas.push([f, p.v.genero || '', p.v.rango_edad || '', p.turno, p.sede, sedeNombre(p.sede), sedeAlc(p.sede), rs.length, pres.length, acr.length,
      acr.map(r => r.b).join(' '), pres.filter(r => !r.acr).map(r => r.b).join(' '), rs.filter(r => r.est === 'ausente').map(r => r.b).join(' '),
      est, rs.some(r => r.revision) ? 'Sí' : 'No', ...ks.map(k => cal[k] ?? '')]);
  }
  const csv = '﻿' + filas.map(r => r.map(x => /[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `base_por_persona_${cs.length === 6 ? 'final' : 'preliminar'}_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  avisa('Descargando ' + fmt(filas.length - 1) + ' personas');
}
function descargarCSV() {
  if (!S.R || !S.socio) return avisa('Aún no hay datos para descargar');
  const est = r => ({ presento: r.acr ? 'Acreditó' : 'No acreditó', ausente: 'No se presentó', pend: 'Pendiente de corte', anulado: 'Anulado', curso: 'En curso' }[r.est]);
  const filas = [['folio', 'bloque', 'nombre_bloque', 'turno', 'sede', 'nombre_sede', 'alcaldia_sede', 'estatus', 'aciertos', 'reactivos', 'calificacion', 'intentos', 'regla', 'en_revision', 'bloque_asignado']];
  const add = (r, asig) => filas.push([r.p.f, r.b, BQ[r.b].n, r.p.turno, r.p.sede, sedeNombre(r.p.sede), sedeAlc(r.p.sede), est(r), r.est === 'presento' ? r.ac : '', r.n || '', r.est === 'presento' ? r.cal.toFixed(2) : '', r.ints || '', REGLAS[r.regla] || '', r.revision ? 'Sí' : 'No', asig ? 'Sí' : 'No']);
  S.R.recs.forEach(r => add(r, true)); S.R.extra.forEach(r => add(r, false));
  const csv = '﻿' + filas.map(f => f.map(x => /[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `resultados_parcialidades_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`; a.click();
  avisa('Descargando ' + fmt(filas.length - 1) + ' registros');
}

/* ---------- presentación ---------- */
let lamIx = 0, lams = [];
function lamina(cls, ceja, titulo, texto, cuerpo, n) {
  return `<div class="lam ${cls || ''}"><div class="l-in"><div class="l-ceja">${ceja}</div><h2 class="l-t">${titulo}</h2>${texto ? `<p class="l-txt">${texto}</p>` : ''}${cuerpo ? `<div class="l-cuerpo">${cuerpo}</div>` : ''}</div>
    <div class="l-pie"><span>Parcialidades SABER-SECTEI · 28 de noviembre de 2026 · Resultados preliminares</span><span>${n}</span></div></div>`;
}
function lBarras(xs, marca) { return `<div class="l-barras">${xs.map(x => `<div class="l-br"><span>${x.l}<small>${x.s || ''}</small></span><div class="p"><i style="width:${x.v || 0}%;background:${x.c || colorPct(x.v)}"></i>${marca ? '<em></em>' : ''}</div><b>${fp(x.v, 0)}</b></div>`).join('')}</div>`; }
function lDivisoria(parte, titulo, sub, n) {
  return `<div class="lam l-port l-div"><div class="l-in"><div class="l-ceja">${parte}</div><h2 class="l-t">${titulo}</h2><p class="l-txt">${sub}</p></div>
    <div class="l-pie"><span>Parcialidades SABER-SECTEI · 28 de noviembre de 2026 · Resultados preliminares</span><span>${n}</span></div></div>`;
}
function lFilas(xs) { return xs.map(x => `<div class="l-fila"><span>${x.l}<small>${x.s || ''}</small></span><div class="mini"><i style="width:${x.v || 0}%;background:${x.c || colorPct(x.v)}"></i></div><b>${fp(x.v, 0)}</b></div>`).join(''); }
function construirLaminas(modo) {
  modo = modo || 'analisis';
  const R = S.R, T = R.T, P = personas(), cs = CORTES.filter(c => BLOQUES.some(b => R.recibido.has(c.id + '|' + b.k)));
  const porB = agruparPor(R.recs, r => r.b);
  const bl = BLOQUES.map(b => ({ b, a: agregar(porB.get(b.k) || []) })).filter(x => x.a.pres > 0);
  const L = []; let n = 0; const sig = () => ++n;
  const fin = cs.length === 6, hoy = `Con información de ${cs.length} de 6 cortes · base actualizada: ${fechaHora(S.fechaBase)}`;
  const tit = modo === 'resultados' ? (fin ? 'Resultados totales de la jornada' : 'Resultados preliminares de la jornada') : (fin ? 'Análisis final de la jornada' : 'Análisis preliminar de la jornada');
  L.push(lamina('l-port', `SECTEI · Parcialidades SABER-SECTEI 2026`, tit, `Aplicación del sábado 28 de noviembre. ${hoy}.${fin ? '' : ' Las cifras cambiarán al recibir los cortes pendientes.'}`, '', sig()));
  if (!T.pres) { L.push(lamina('', 'Estado', 'Todavía no hay resultados', 'La presentación se completa sola conforme se suben los archivos de cada corte.', '', sig())); return L; }

  /* ---------------- PARTE 1 · RESULTADOS ---------------- */
  if (modo === 'resultados') {
  L.push(lamina('', 'Resultados · cifras generales', 'Cifras generales de la jornada', `${hoy}. Una evaluación es un bloque asignado a una persona; cada aspirante presenta de 1 a 4.`,
    `<div class="l-kpis">${[['Asistencia', fp(T.asis), `${fmt(T.presC)} de ${fmt(T.venc)} evaluaciones esperadas`, colorPct(T.asis), T.asis], ['Acreditación', fp(T.acrP), `${fmt(T.acr)} evaluaciones con 6.0 o más`, colorPct(T.acrP), T.acrP], ['Promedio', f1(T.prom), 'calificación de 0 a 10', C.arena, (T.prom || 0) * 10], ['Aspirantes', fmt(P.alguno), `presentaron de ${fmt(P.total)} convocados`, C.verde, pc(P.alguno, P.total)]].map(k => `<div class="l-kpi" style="--c:${k[3]}"><div class="e">${k[0]}</div><div class="v">${k[1]}</div><div class="s">${k[2]}</div><div class="bar"><i style="width:${Math.min(100, k[4] || 0)}%"></i></div></div>`).join('')}</div>`, sig()));
  const ac = CORTES.map(c => ({ c, a: agregar(R.recs.filter(r => r.p.corte === c.id)) }));
  L.push(lamina('', 'Resultados · asistencia', 'Asistencia por corte', 'Porcentaje de evaluaciones presentadas respecto de las esperadas en cada corte. Los cortes pendientes aún no tienen información.',
    `<div class="l-barras">${ac.map(x => `<div class="l-br"><span>${x.c.hora} h · ${x.c.n}<small>${x.a.venc ? `${fmt(x.a.presC)} de ${fmt(x.a.venc)} evaluaciones` : `Pendiente · se esperan ${fmt(x.a.asig)}`}</small></span><div class="p"><i style="width:${x.a.asis || 0}%;background:${C.verde}"></i></div><b>${x.a.venc ? fp(x.a.asis, 0) : '—'}</b></div>`).join('')}</div>`, sig()));
  L.push(lamina('', 'Resultados · bloques', 'Acreditación por bloque', 'Porcentaje de evaluaciones presentadas que alcanzan al menos el 60% de aciertos del bloque.',
    lBarras(bl.map(x => ({ l: x.b.n, s: `${fmt(x.a.pres)} presentadas · promedio ${f1(x.a.prom)}`, v: x.a.acrP }))), sig()));
  const alc = [...agruparPor(R.recs, r => sedeAlc(r.p.sede)).entries()].map(([k, rs]) => ({ k, ...agregar(rs) })).filter(x => x.pres > 0).sort((a, b) => b.acrP - a.acrP);
  if (alc.length) {
    const mitad = Math.ceil(alc.length / 2), fx = x => ({ l: esc(x.k), s: `${fmt(x.pres)} pres. · asist. ${fp(x.asis, 0)}`, v: x.acrP });
    L.push(lamina('', 'Resultados · territorio', 'Acreditación por alcaldía de la sede', 'Alcaldía donde se ubica la sede de aplicación, ordenadas de mayor a menor acreditación. El detalle por sede está en la plataforma.',
      `<div class="l-dos l-comp"><div class="l-lista">${lFilas(alc.slice(0, mitad).map(fx))}</div>${alc.length > 1 ? `<div class="l-lista">${lFilas(alc.slice(mitad).map(fx))}</div>` : ''}</div>`, sig()));
  }

  // aspirantes según bloques acreditados
  const pm = agruparPor(R.recs.filter(r => r.est !== 'pend'), r => r.p.f), dist = {};
  for (const rs of pm.values()) { if (!rs.some(r => r.est === 'presento')) continue; const k = rs.length, a = rs.filter(r => r.est === 'presento' && r.acr).length; const key = a === k ? 'todos' : a === 0 ? 'ninguno' : 'algunos'; dist[key] = (dist[key] || 0) + 1; }
  const tot = (dist.todos || 0) + (dist.algunos || 0) + (dist.ninguno || 0);
  if (tot) L.push(lamina('', 'Resultados · aspirantes', 'Aspirantes según los bloques que acreditaron', `Personas que presentaron al menos un bloque, de acuerdo con cuántos de sus bloques asignados acreditaron (cada aspirante presenta de 1 a 4).`,
    lBarras([['Acreditaron todos sus bloques', dist.todos, C.verdeD], ['Acreditaron algunos', dist.algunos, C.arena], ['No acreditaron ninguno', dist.ninguno, C.rojo]].map(([l, v, c]) => ({ l, s: `${fmt(v || 0)} personas`, v: pc(v || 0, tot), c }))), sig()));
  return L; }

  /* ---------------- ANÁLISIS ---------------- */
  const H = [];
  const ord = [...bl].sort((x, y) => y.a.acrP - x.a.acrP);
  if (ord.length > 1) { const a = ord[0], z = ord[ord.length - 1]; H.push({ v: `${(a.a.acrP - z.a.acrP).toFixed(0)} pts`, t: `de diferencia entre bloques: <b>${a.b.n}</b> (${fp(a.a.acrP)}) frente a <b>${z.b.n}</b> (${fp(z.a.acrP)}).` }); }
  const acv = CORTES.map(c => ({ c, a: agregar(R.recs.filter(r => r.p.corte === c.id)) })).filter(x => x.a.venc >= 20);
  if (acv.length > 1) { const lo = acv.reduce((m, x) => x.a.asis < m.a.asis ? x : m); H.push({ v: fp(lo.a.asis, 0), t: `de asistencia en <b>${lo.c.n}</b>, el corte con menor asistencia hasta ahora.` }); }
  const D = perfilDatos().filter(d => d.br != null && d.k !== 'turno').sort((a, b) => b.br - a.br);
  if (D.length) { const d = D[0]; H.push({ v: `${d.br.toFixed(0)} pts`, t: `de brecha por <b>${d.t.toLowerCase()}</b>: ${esc(d.alto.g)} ${fp(d.alto.acrP)} frente a ${esc(d.bajo.g)} ${fp(d.bajo.acrP)}. Se observa una asociación, no una causa.` }); }
  const fs = [...agruparPor(R.recs, r => r.p.sede).entries()].map(([k, rs]) => ({ k, ...agregar(rs) })).filter(x => x.pres >= 15 && x.acrP != null).sort((a, b) => b.acrP - a.acrP);
  if (fs.length >= 2) H.push({ v: `${(fs[0].acrP - fs[fs.length - 1].acrP).toFixed(0)} pts`, t: `separan a la sede con mayor acreditación (<b>${esc(sedeNombre(fs[0].k))}</b>) de la de menor (<b>${esc(sedeNombre(fs[fs.length - 1].k))}</b>), entre sedes con 15 o más evaluaciones.` });
  if (P.resueltas) H.push({ v: fp(pc(P.todos, P.resueltas), 0), t: `de las personas con todos sus bloques calificados acreditaría todo lo que presentaba (${fmt(P.todos)} de ${fmt(P.resueltas)}).` });
  L.push(lamina('', 'Análisis · hallazgos', 'Hallazgos principales', '',
    `<div class="l-hall">${H.slice(0, 4).map((h, i) => `<div class="l-h"><div class="l-h-n">0${i + 1}</div><div class="l-h-v">${h.v}</div><div class="l-h-t">${h.t}</div></div>`).join('')}</div>`, sig()));
  const D3 = D.slice(0, 3);
  if (D3.length) {
    const d0 = D3[0];
    L.push(lamina('', 'Análisis · perfil', `La mayor brecha de acreditación se observa por ${d0.t.toLowerCase()}`, `Entre <b>${esc(d0.alto.g)}</b> (${fp(d0.alto.acrP)}) y <b>${esc(d0.bajo.g)}</b> (${fp(d0.bajo.acrP)}) hay ${d0.br.toFixed(1)} puntos. Puede reflejar otras diferencias entre los grupos, como la edad o el bloque que presentan.`,
      `<div class="l-dos l-comp" style="grid-template-columns:repeat(${D3.length},1fr)">${D3.map(d => `<div class="l-lista"><h5>${d.t} <span style="font-size:16px;color:#8C4A4A;font-family:Oswald,sans-serif">· ${d.br.toFixed(1)} pts</span></h5>${lFilas(d.gs.filter(g => g.pres >= 30).map(g => ({ l: esc(g.g), s: fmt(g.pres), v: g.acrP })))}</div>`).join('')}</div>`, sig()));
  }
  if (fs.length >= 6) {
    const fx = x => ({ l: esc(sedeNombre(x.k)), s: `${esc(sedeAlc(x.k))} · ${fmt(x.pres)}`, v: x.acrP });
    L.push(lamina('', 'Análisis · sedes', `Entre sedes hay hasta ${(fs[0].acrP - fs[fs.length - 1].acrP).toFixed(0)} puntos de diferencia`, `Se comparan ${fs.length} sedes con 15 o más evaluaciones. La diferencia puede deberse al perfil de quienes asisten a cada sede y no indica por sí sola la calidad de la sede.`,
      `<div class="l-dos"><div class="l-lista" style="--c:${C.verde}"><h5>Mayor acreditación</h5>${lFilas(fs.slice(0, 6).map(fx))}</div><div class="l-lista" style="--c:${C.rojo}"><h5>Menor acreditación</h5>${lFilas(fs.slice(-6).reverse().map(fx))}</div></div>`, sig()));
  }
  const difs = []; BLOQUES.forEach(b => { const A = reactivos(b.k); if (A && A.N >= 30) A.p.forEach((p, j) => difs.push({ b: b.k, j, p, D: A.D[j] })); });
  if (difs.length) {
    difs.sort((a, b) => a.p - b.p); const top = difs.slice(0, 8);
    const cuenta = Object.entries(top.reduce((m, x) => (m[x.b] = (m[x.b] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1])[0];
    L.push(lamina('', 'Análisis · reactivos', 'Los reactivos con menor porcentaje de acierto', `${cuenta[1] >= 3 ? `${cuenta[1]} de los 8 reactivos más difíciles pertenecen a <b>${BQ[cuenta[0]].n}</b>. ` : ''}Un reactivo con muy pocos aciertos conviene revisarlo antes de la siguiente aplicación.`,
      lBarras(top.map(x => ({ l: `${BQ[x.b].n.split(',')[0]} · P. ${x.j + 1}`, s: x.D == null ? '' : `discriminación ${x.D.toFixed(2)}`, v: x.p * 100, c: colP(x.p) }))), sig()));
  }
  const rev = R.alertas.filter(a => a.tipo === 'revision').length, na = R.alertas.filter(a => a.tipo === 'noasig').length, va = R.alertas.filter(a => a.tipo === 'vacio').length, inc = R.alertas.filter(a => a.tipo === 'incid').length;
  const pend = CORTES.filter(c => !cs.includes(c));
  L.push(lamina('', 'Análisis · atención', 'Puntos de atención', '',
    `<div class="l-hall">${[[fmt(rev), 'evaluaciones con más de un intento, calificadas con el máximo por reactivo y <b>en revisión</b> hasta validar la incidencia.'], [fmt(na), 'intentos en <b>bloques no asignados</b>. No cuentan en los resultados y deben revisarse.'], [fmt(va), 'personas iniciaron el intento <b>sin contestar</b>; cuentan como presentadas con 0.'], [pend.length ? `${pend.length}` : '0', pend.length ? `cortes <b>pendientes</b>: ${pend.map(c => c.hora + ' h').join(', ')}. Las cifras cambiarán al recibirlos.` : `cortes pendientes. ${fmt(inc)} incidencias ya resueltas.`]].map((h, i) => `<div class="l-h"><div class="l-h-n">0${i + 1}</div><div class="l-h-v">${h[0]}</div><div class="l-h-t">${h[1]}</div></div>`).join('')}</div>`, sig()));
  L.push(lamina('', 'Notas metodológicas', 'Cómo leer estos resultados', '',
    `<div class="l-dos"><div class="l-nota"><b>Criterios</b>Acredita quien obtiene 60% de aciertos o más en el bloque (calificación de 6.0); se compara por número de aciertos para evitar errores de redondeo. Si la persona inició el intento se considera presentada. Las cifras son preliminares.</div>
     <div class="l-nota"><b>Métodos</b>Brechas: comparación de proporciones entre grupos con 30 o más evaluaciones. Reactivos: índice de dificultad y de discriminación de la Teoría Clásica de los Tests. Varios intentos: máximo por reactivo, conforme al criterio acordado con el Equipo SECTEI.</div></div>`, sig()));
  return L;
}
function escalar() {
  const e = $('#pres-escena'), W = e.clientWidth, H = e.clientHeight, s = Math.min(W / 1600, H / 900);
  const p = $('#pres-pista'); p.style.width = 1600 * s + 'px'; p.style.height = 900 * s + 'px';
  p.querySelectorAll('.lam').forEach(l => l.style.transform = `scale(${s})`);
}
function verLam(i) {
  lamIx = Math.max(0, Math.min(lams.length - 1, i));
  document.querySelectorAll('#pres-pista .lam').forEach((l, k) => l.classList.toggle('on', k === lamIx));
  $('#pres-puntos').innerHTML = lams.map((_, k) => `<i class="${k === lamIx ? 'on' : ''}" data-l="${k}"></i>`).join('');
  $('#pres-n').textContent = `${lamIx + 1} / ${lams.length}`;
  $('#pres').style.setProperty('--prog', ((lamIx + 1) / lams.length * 100) + '%');
}
function abrirPres(modo) {
  $('#tip').classList.remove('ver');
  if (!S.socio) return avisa('Primero se necesita la base sociodemográfica');
  lams = modo === 'informe' ? construirInforme() : construirLaminas(modo); presModo = modo;
  $('.pres-t').firstChild.textContent = INFORMES[modo].t + ' '; $('#pres-pista').innerHTML = lams.join('');
  $('#pres').classList.add('ver'); $('#pres').setAttribute('aria-hidden', 'false');
  escalar(); verLam(0);
}
function cerrarPres() { $('#pres').classList.remove('ver'); $('#pres').setAttribute('aria-hidden', 'true'); }
function pdfPres() {
  const st = document.createElement('style'); st.id = 'pg'; st.textContent = '@page{size:1600px 900px;margin:0}';
  document.head.appendChild(st);
  $('#imprimir').innerHTML = lams.join(''); document.body.classList.add('imp-lams');
  avisa('En el diálogo elige "Guardar como PDF"', 4000);
  setTimeout(() => { window.print(); document.body.classList.remove('imp-lams'); st.remove(); }, 120);
}

/* =====================================================================
   5. INTERACCIÓN
   ===================================================================== */
function tooltips() {
  const tip = $('#tip'); let actual = null;
  const mostrar = (el, x, y) => {
    const h = el.dataset.tip; if (!h) return; actual = el;
    tip.innerHTML = h; tip.classList.add('ver');
    const r = tip.getBoundingClientRect(), m = 12;
    let L = x + m, Tt = y + m;
    if (L + r.width > innerWidth - 8) L = x - r.width - m;
    if (Tt + r.height > innerHeight - 8) Tt = y - r.height - m;
    tip.style.left = Math.max(8, L) + 'px'; tip.style.top = Math.max(8, Tt) + 'px';
  };
  const ocultar = () => { actual = null; tip.classList.remove('ver'); };
  document.addEventListener('click', () => ocultar());
  document.addEventListener('mousemove', e => { const el = e.target.closest('[data-tip]'); if (el && el.dataset.tip) mostrar(el, e.clientX, e.clientY); else if (actual) ocultar(); });
  document.addEventListener('touchstart', e => {
    const el = e.target.closest('[data-tip]');
    if (el && el.dataset.tip && !el.closest('button.ib') && !el.closest('.tabs')) { const t = e.touches[0]; mostrar(el, t.clientX, t.clientY - 60); clearTimeout(ocultar.t); ocultar.t = setTimeout(ocultar, 3500); }
    else ocultar();
  }, { passive: true });
  addEventListener('scroll', ocultar, { passive: true });
}

function irA(v) {
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.v === v));
  document.querySelectorAll('.vista').forEach(x => x.classList.toggle('on', x.id === 'v-' + v));
  if (v === 'informes') escalarMinis();
  scrollTo({ top: Math.min(scrollY, $('.cabecera').offsetHeight), behavior: 'smooth' });
}
function eventos() {
  $('#tabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return; irA(b.dataset.v);
  });
  document.querySelectorAll('.pobsel').forEach(el => el.addEventListener('click', e => { const b = e.target.closest('button[data-p]'); if (!b || b.dataset.p === S.pob) return; S.pob = b.dataset.p; document.querySelectorAll('.pobsel button').forEach(x => x.classList.toggle('on', x.dataset.p === S.pob)); if (S.socio) calcular(); pintar(); }));
  $('#b-sync').onclick = () => cargar(true);
  $('#b-csv').onclick = descargarCSV; $('#b-per').onclick = descargarPersonas;
  $('#b-parte').onclick = () => S.socio ? compartir(textoParte()) : avisa('Aún no hay datos');
  $('#b-pres').onclick = () => irA('informes');
  $('#p-x').onclick = cerrarPres; $('#p-pdf').onclick = pdfPres; $('#p-wa').onclick = () => compartir(textoInforme(presModo));
  $('#p-prev').onclick = () => verLam(lamIx - 1); $('#p-next').onclick = () => verLam(lamIx + 1);
  $('#pres-puntos').onclick = e => { const i = e.target.dataset.l; if (i != null) verLam(+i); };
  let x0 = null; $('#pres-escena').addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
  $('#pres-escena').addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) verLam(lamIx + (dx < 0 ? 1 : -1)); x0 = null; });
  addEventListener('keydown', e => {
    if ($('#pres').classList.contains('ver')) { if (e.key === 'ArrowRight' || e.key === ' ') verLam(lamIx + 1); if (e.key === 'ArrowLeft') verLam(lamIx - 1); if (e.key === 'Escape') cerrarPres(); }
    else if (e.key === 'Escape') cerrarCajon();
  });
  addEventListener('resize', () => { if ($('#pres').classList.contains('ver')) escalar(); escalarMinis(); });
  $('#velo').onclick = cerrarCajon; $('#cajon-x').onclick = cerrarCajon;

  $('#main').addEventListener('click', e => {
    const t = e.target;
    const cb = t.closest('[data-cb]'); if (cb) { const [c, b] = cb.dataset.cb.split('|'); const rs = S.R.recs.filter(r => r.p.corte === +c && r.b === b); const ct = CORTES.find(x => x.id === +c); abrirCajon(`${BQ[b].n}`, `${ct.n} · ${ct.hora} h`, kpisMini(agregar(rs)) + `<h4>Por sede</h4>` + tablaSedesMini(rs)); return; }
    const bq = t.closest('[data-b]'); if (bq) { const b = bq.dataset.b; const rs = S.R.recs.filter(r => r.b === b); abrirCajon(BQ[b].n, 'Detalle por turno y sede', kpisMini(agregar(rs)) + `<h4>Por turno</h4>` + tablaCortes(rs) + `<h4>Por sede</h4>` + tablaSedesMini(rs)); return; }
    const iv = t.closest('[data-ver]'); if (iv) { abrirPres(iv.dataset.ver); return; }
    const ip = t.closest('[data-pdf]'); if (ip) { const m = ip.dataset.pdf; lams = m === 'informe' ? construirInforme() : construirLaminas(m); pdfPres(); return; }
    if (t.closest('[data-wa-pe]')) { compartir('*SABER-SECTEI 2026 · Resultados de la primera etapa*\n' + new URL('primera-etapa.html', location.href).href); return; }
    const iw = t.closest('[data-wa]'); if (iw) { compartir(textoInforme(iw.dataset.wa)); return; }
    const pm = t.closest('[data-pm]'); if (pm) { perfilM = pm.dataset.pm; pintarPerfil(); return; }
    const pv = t.closest('[data-pv]'); if (pv) { detallePerfil(pv.dataset.pv); return; }
    const sb = t.closest('[data-sb]'); if (sb) { sedesF.b = sb.dataset.sb; pintarSedes(); return; }
    if (t.closest('[data-sf-limpiar]')) { sedesF = { b: '', c: '', a: '' }; pintarSedes(); return; }
    const sm = t.closest('[data-sm]'); if (sm) { sedesModo = sm.dataset.sm; sedesOrden = { k: 'acrP', asc: false }; pintarSedes(); return; }
    const or = t.closest('[data-ord]'); if (or) { const k = or.dataset.ord; sedesOrden = { k, asc: sedesOrden.k === k ? !sedesOrden.asc : k === 'nom' || k === 'alc' }; pintarSedes(); return; }
    const sd = t.closest('[data-sede]'); if (sd) { fichaSede(sd.dataset.sede); return; }
    const rb = t.closest('[data-rb]'); if (rb) { reactB = rb.dataset.rb; pintarReactivos(); return; }
    const al = t.closest('[data-al]'); if (al) { alFiltro = al.dataset.al; pintarAlertas(); return; }
    const fo = t.closest('[data-folio]'); if (fo) { fichaFolio(fo.dataset.folio); return; }
  });
  $('#main').addEventListener('change', e => { const s = e.target.closest('[data-sf]'); if (s) { sedesF[s.dataset.sf] = s.value; pintarSedes(); } });
  $('#main').addEventListener('input', e => { if (e.target.id === 'q-sede') { sedesBusca = e.target.value; const pos = e.target.selectionStart; pintarSedes(); const i = $('#q-sede'); i.focus(); i.setSelectionRange(pos, pos); } });
  $('#cortes').addEventListener('click', e => {
    const c = e.target.closest('[data-corte]'); if (!c || !S.socio) return; const ct = CORTES.find(x => x.id === +c.dataset.corte);
    const rs = S.R.recs.filter(r => r.p.corte === ct.id); abrirCajon(`Corte ${ct.id} · ${ct.hora} h`, ct.n, kpisMini(agregar(rs)) + '<h4>Por bloque</h4>' + tablaPorBloque(rs));
  });
}
function tablaCortes(rs) { const m = agruparPor(rs, r => r.p.corte); return `<table class="tabla"><thead><tr><th>Turno</th><th class="n">Programadas</th><th>Asistencia</th><th>Acreditación</th></tr></thead><tbody>${[...m.entries()].sort((a, b) => a[0] - b[0]).map(([c, xs]) => { const a = agregar(xs), ct = CORTES.find(k => k.id === c); return `<tr><td><b>${ct ? ct.hora + ' h' : '—'}</b><span class="sub">${ct ? ct.n : 'Sin turno'}</span></td><td class="n">${fmt(a.asig)}</td><td>${a.venc ? mb(a.asis, colorPct(a.asis)) : '<span class="chip">Pendiente</span>'}</td><td>${mb(a.acrP)}</td></tr>`; }).join('')}</tbody></table>`; }
function tablaSedesMini(rs) { const m = [...agruparPor(rs, r => r.p.sede).entries()].map(([k, xs]) => ({ k, ...agregar(xs) })).sort((a, b) => (b.acrP ?? -1) - (a.acrP ?? -1)); return `<div class="tabla-w" style="max-height:none"><table class="tabla"><thead><tr><th>Sede</th><th class="n">Prog.</th><th>Asistencia</th><th>Acreditación</th></tr></thead><tbody>${m.map(x => `<tr><td><b>${esc(sedeNombre(x.k))}</b><span class="sub">${esc(sedeAlc(x.k))}</span></td><td class="n">${fmt(x.asig)}</td><td>${x.venc ? mb(x.asis, colorPct(x.asis)) : '<span class="chip">Pend.</span>'}</td><td>${mb(x.acrP)}</td></tr>`).join('')}</tbody></table></div>`; }
function fichaFolio(f) {
  const p = S.socio.get(f); if (!p) return;
  const ints = [...S.intentos.values()].filter(x => x.f === f).sort((a, b) => a.b.localeCompare(b.b) || (a.t0 ?? 0) - (b.t0 ?? 0));
  const rs = [...S.R.recs, ...S.R.extra].filter(r => r.p.f === f);
  abrirCajon(esc(f), `${esc(p.turno)} · ${esc(sedeNombre(p.sede))}`,
    `<h4 style="margin-top:0">Resultado por bloque</h4><table class="tabla"><thead><tr><th>Bloque</th><th>Regla</th><th class="n">Aciertos</th><th>Resultado</th></tr></thead><tbody>${rs.map(r => `<tr><td><b>${r.b}</b>${p.asig.has(r.b) ? '' : '<span class="sub" style="color:#8C4A4A">No asignado</span>'}</td><td>${REGLAS[r.regla] || '—'}</td><td class="n">${r.est === 'presento' ? r.ac + '/' + r.n : '—'}</td><td>${r.est === 'presento' ? (r.acr ? '<span class="chip v">Acredita</span>' : '<span class="chip r">No acredita</span>') : `<span class="chip">${{ ausente: 'No se presentó', pend: 'Pendiente', anulado: 'Anulado', curso: 'En curso' }[r.est]}</span>`}</td></tr>`).join('')}</tbody></table>
     <h4>Intentos registrados en Moodle</h4><table class="tabla"><thead><tr><th>Bloque</th><th>Inicio</th><th>Duración</th><th class="n">Contestó</th><th class="n">Aciertos</th></tr></thead><tbody>${ints.map(x => `<tr><td><b>${x.b}</b></td><td>${esc(x.t0s)}</td><td>${esc(x.dur)}</td><td class="n">${x.it.filter(v => v !== -1).length}/${x.it.length}</td><td class="n">${x.it.filter(v => v === 1).length}</td></tr>`).join('')}</tbody></table>`);
}

tooltips(); eventos(); pintarCortes(); pintar(); cargar(false);
