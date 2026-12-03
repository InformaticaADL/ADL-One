// Saneamiento: ningún equipo queda Operativo con su Puesta en Marcha sin el visto bueno de Gestión de Calidad.
//
// Busca los equipos «Operativo» que están pendientes de su Puesta en Marcha (pendiente_pm = 1) o que tienen una Puesta en
// Marcha abierta (por rellenar, por firmar o rechazada sin reemplazar) y los pasa a «Fuera de Servicio». Pasan a Operativo
// solos cuando Gestión de Calidad da el visto bueno (puestaMarcha.service.js → _aplicarVigencia).
//
// Uso (desde api-backend-adlone):
//   node scripts/sanear_puesta_marcha.mjs                       → solo muestra la lista (no cambia nada)
//   node scripts/sanear_puesta_marcha.mjs --aplicar --usuario=22 → aplica, a nombre de ese usuario (queda en el historial)
//
// Cada equipo se actualiza con equipoService.updateEquipo, así queda su versión anterior en el historial del equipo. Al
// aplicar se guarda scripts/salidas/saneamiento_pem_<fecha>.json con el estado previo de cada uno (para revertir si hace falta).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const DIR = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(DIR, '..', '.env') });
const { getConnection } = await import('../src/config/database.js');
const { equipoService } = await import('../src/services/equipo.service.js');
const { SQL_PUESTA_ABIERTA } = await import('../src/utils/puestaMarchaAbierta.js');

const aplicar = process.argv.includes('--aplicar');
const idUsuario = Number((process.argv.find((a) => a.startsWith('--usuario=')) || '').split('=')[1]) || null;
if (aplicar && !idUsuario) {
    console.error('Indique a nombre de quién queda el cambio: --usuario=<id_usuario>');
    process.exit(1);
}

const pool = await getConnection();
const equipos = (await pool.request().query(`
    SELECT e.id_equipo, e.codigo, e.nombre, e.Estado AS estado, e.habilitado, CAST(ISNULL(e.pendiente_pm, 0) AS INT) AS pendiente_pm,
           pm.id_puesta_marcha, pm.tipo, pm.estado AS estado_pm
    FROM mae_equipo e
    OUTER APPLY (SELECT TOP 1 a.id_puesta_marcha, a.tipo, a.estado
                 FROM (SELECT id_puesta_marcha, id_equipo, tipo, estado FROM mae_puesta_marcha WHERE ${SQL_PUESTA_ABIERTA}) a
                 WHERE a.id_equipo = e.id_equipo ORDER BY a.id_puesta_marcha DESC) pm
    WHERE e.Estado LIKE '%perativo%' AND (ISNULL(e.pendiente_pm, 0) = 1 OR pm.id_puesta_marcha IS NOT NULL)
    ORDER BY e.codigo`)).recordset;

console.log(`Equipos Operativos con la Puesta en Marcha sin visto bueno: ${equipos.length}`);
for (const e of equipos) {
    console.log(`  ${e.codigo.padEnd(18)} ${String(e.nombre).padEnd(30)} PEM ${e.id_puesta_marcha ? `N° ${e.id_puesta_marcha} (${e.tipo}, ${e.estado_pm})` : '— (pendiente_pm = 1)'}`);
}
if (!aplicar) {
    console.log('\nNo se cambió nada. Para aplicarlo: node scripts/sanear_puesta_marcha.mjs --aplicar --usuario=<id_usuario>');
    process.exit(0);
}

const hechos = [];
for (const e of equipos) {
    // pendiente_pm solo para las de entrega: en las demás, marcarlo haría que la aprobación reinicie sus fechas de control.
    const payload = { estado_equipo: 'Fuera de Servicio', estado: 'Inactivo', ...(e.tipo === 'ASIGNACION' || e.pendiente_pm ? { pendiente_pm: true } : {}) };
    try {
        await equipoService.updateEquipo(Number(e.id_equipo), payload, idUsuario);
        hechos.push({ id_equipo: e.id_equipo, codigo: e.codigo, estado_previo: e.estado, habilitado_previo: e.habilitado, pendiente_pm_previo: e.pendiente_pm, id_puesta_marcha: e.id_puesta_marcha });
        console.log(`  ✔ ${e.codigo} → Fuera de Servicio`);
    } catch (err) {
        console.log(`  ✘ ${e.codigo}: ${err.message}`);
    }
}
const salidas = path.join(DIR, 'salidas');
fs.mkdirSync(salidas, { recursive: true });
const archivo = path.join(salidas, `saneamiento_pem_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`);
fs.writeFileSync(archivo, JSON.stringify({ fecha: new Date().toISOString(), id_usuario: idUsuario, equipos: hechos }, null, 2));
console.log(`\nListo: ${hechos.length} de ${equipos.length} equipos pasaron a Fuera de Servicio. Respaldo: ${archivo}`);
process.exit(0);
