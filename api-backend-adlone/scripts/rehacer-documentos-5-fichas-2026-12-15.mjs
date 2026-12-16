// Rehace el FoMa y las cadenas de custodia de 5 muestreos cuyos datos se corrigieron el 15-12-2026
// (temperatura corregida con el factor de corrección). La ficha 1111 no va: sus documentos aún no se generan (faltan las firmas) y saldrán bien solos.
// Hace lo mismo que el botón «Rehacer documentos» de ADL ONE: usa la misma función del servicio, que también rehace los de la visita si el punto es parte de una.
//
// SIN opciones: ENSAYO. Solo lee (base de datos y, si responde, la lista de cadenas de ADL SAMPLING) y dice qué haría. No cambia nada.
// Con --ejecutar: pide a ADL SAMPLING que rehaga los documentos. Esto SOBRESCRIBE los PDF actuales de esos muestreos.
//
// Uso, en la carpeta api-backend-adlone del servidor (usa su .env: APP_MAM_API_URL e INTERNAL_API_KEY):
//   node scripts/rehacer-documentos-5-fichas-2026-12-15.mjs              (ensayo)
//   node scripts/rehacer-documentos-5-fichas-2026-12-15.mjs --ejecutar   (hace el cambio)
import 'dotenv/config';
import { getConnection } from '../src/config/database.js';
import fichaService from '../src/services/ficha.service.js';

// Agenda (id_agendamam) -> ficha, y qué se corrigió.
const MUESTREOS = [
    { id: 6324, ficha: 1106, esperado: { corregida: '14.6' } },
    { id: 6521, ficha: 1119, esperado: { corregida: '10.1' } },
    { id: 6525, ficha: 1120, esperado: { corregida: '10.6' } },
    { id: 6529, ficha: 1121, esperado: { corregida: '10.6' } },
    { id: 6533, ficha: 1122, esperado: { corregida: '10.8' } },
];

const ejecutar = process.argv.includes('--ejecutar');
const base = (process.env.APP_MAM_API_URL || '').replace(/\/$/, '');
const clave = process.env.INTERNAL_API_KEY;
const cabeceras = { 'Content-Type': 'application/json', 'x-internal-key': clave || '' };

const pedir = async (ruta, { metodo = 'GET', cuerpo, consulta } = {}) => {
    const url = `${base}${ruta}${consulta ? `?${new URLSearchParams(consulta)}` : ''}`;
    const r = await fetch(url, { method: metodo, headers: cabeceras, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(60000) });
    const texto = await r.text();
    let json = null; try { json = JSON.parse(texto); } catch { /* no era JSON */ }
    return { ok: r.ok, estado: r.status, json, texto: texto.slice(0, 300) };
};

console.log(ejecutar ? '=== EJECUCIÓN REAL: se van a rehacer documentos ===' : '=== ENSAYO: no se cambia nada ===');
if (!base || !clave) { console.log('Falta APP_MAM_API_URL o INTERNAL_API_KEY en el .env. No sigo.'); process.exit(1); }
console.log(`API de ADL SAMPLING: ${base}`);

const pool = await getConnection();
let problemas = 0;

for (const m of MUESTREOS) {
    console.log(`\n--- Ficha ${m.ficha} (agenda ${m.id}) ---`);
    const a = (await pool.request().query(`SELECT frecuencia_correlativo, ma_temperaturai, temperatura_corregidai, sincronizado FROM App_Ma_Agenda_MUESTREOS WHERE id_agendamam = ${m.id}`)).recordset[0];
    if (!a) { console.log('  NO existe esa agenda. La salto.'); problemas++; continue; }
    const equipos = (await pool.request().query(`SELECT codigo_equipo FROM App_Ma_Equipos_MUESTREOS WHERE frecuencia_correlativo = '${a.frecuencia_correlativo}' AND (usado_instalacion = 'S' OR usado_retiro = 'S')`)).recordset.map((e) => e.codigo_equipo).filter(Boolean);
    console.log(`  ${a.frecuencia_correlativo}: lectura ${a.ma_temperaturai}, corregida ${a.temperatura_corregidai}, equipos usados: ${equipos.join(', ') || '(ninguno)'}`);
    if (String(a.temperatura_corregidai) !== m.esperado.corregida) { console.log(`  OJO: la corregida debería ser ${m.esperado.corregida}. La salto.`); problemas++; continue; }
    if (m.esperado.equipos && equipos.join('|') !== m.esperado.equipos.join('|')) { console.log(`  OJO: los equipos deberían ser ${m.esperado.equipos.join(', ')}. La salto.`); problemas++; continue; }
    console.log('  Datos en la base: correctos.');

    // Lectura (no cambia nada): qué cadenas ya existen.
    try {
        const c = await pedir('/ficha/interno/cadena-opciones', { consulta: { id_agendamam: String(m.id) } });
        console.log(`  Cadenas (lectura): HTTP ${c.estado} ${c.ok ? JSON.stringify(c.json?.data ?? c.json).slice(0, 220) : c.texto}`);
    } catch (e) { console.log(`  No pude leer las cadenas: ${e.message}`); problemas++; }

    const esVisita = await fichaService._esPuntoDeVisita(m.id);
    console.log(`  Es punto de una visita con otros puntos: ${esVisita ? 'SÍ (se rehacen también los documentos de toda la visita)' : 'no'}`);
    if (!ejecutar) { console.log('  Haría: rehacer FoMa y cadenas (igual que el botón de ADL ONE)'); continue; }

    try {
        const r = await fichaService.regenerarDocumentos(m.id, { foma: true, cadena: true });
        console.log('  Resultado:', JSON.stringify(r));
        if ([r.foma, r.cadena].some((x) => x && x.ok === false)) problemas++;
    } catch (e) { console.log(`  Falló: ${e.message}`); problemas++; }
}

console.log(`\n${ejecutar ? 'Terminado' : 'Ensayo terminado'}. Problemas: ${problemas}.`);
process.exit(problemas ? 2 : 0);
