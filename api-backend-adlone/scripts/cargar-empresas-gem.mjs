// Carga única: copia a ADL ONE (rel_gem_usuario_empresa / cfg_gem_ve_todas) las empresas que hoy ven las personas GEM
// según ADL WEB GO (Resp. solicitudes), para que nadie pierda acceso al cambiar la fuente.
// Uso: node --import dotenv/config scripts/cargar-empresas-gem.mjs [--aplicar]   (sin --aplicar solo muestra lo que haría)
import sql from 'mssql';
import { getConnection } from '../src/config/database.js';
import { llamarWeb } from '../src/services/webEquipo.client.js';

const aplicar = process.argv.includes('--aplicar');
const pool = await getConnection();
const gem = (await pool.request().query(`SELECT u.id_usuario, u.nombre_usuario, LOWER(LTRIM(RTRIM(u.correo_electronico))) correo
    FROM mae_usuario u WHERE u.habilitado = 'S' AND EXISTS (SELECT 1 FROM rel_usuario_rol r WHERE r.id_usuario = u.id_usuario AND r.id_rol = 20)`)).recordset;
const plan = [];
for (const u of gem) {
    const v = await llamarWeb(`equipo/empresas-visibles?email=${encodeURIComponent(u.correo || 'sin-correo@invalido')}`);
    plan.push({ ...u, todas: !v.restringido, ids: v.restringido ? (v.ids_empresa || []).map(Number) : [] });
    console.log(`${u.nombre_usuario}: ${!v.restringido ? 'VE TODAS' : v.ids_empresa.length + ' empresa(s)'} (${v.motivo || ''})`);
}
if (!aplicar) { console.log('\nSimulación: no se escribió nada. Use --aplicar para cargar.'); process.exit(0); }

const tx = new sql.Transaction(pool);
await tx.begin();
try {
    for (const p of plan) {
        const rq = () => new sql.Request(tx).input('u', sql.Numeric(10, 0), p.id_usuario);
        // No pisa lo que ya se haya asignado desde ADL ONE: solo carga a quien aún no tiene nada.
        const ya = (await rq().query('SELECT (SELECT COUNT(*) FROM rel_gem_usuario_empresa WHERE id_usuario=@u)+(SELECT COUNT(*) FROM cfg_gem_ve_todas WHERE id_usuario=@u) n')).recordset[0].n;
        if (ya) { console.log(`${p.nombre_usuario}: ya tenía datos, se omite`); continue; }
        if (p.todas) await rq().query('INSERT INTO cfg_gem_ve_todas (id_usuario) VALUES (@u)');
        else if (p.ids.length) await rq().input('ids', sql.NVarChar(sql.MAX), p.ids.join(',')).query(
            `INSERT INTO rel_gem_usuario_empresa (id_usuario, id_empresa) SELECT @u, CAST(value AS INT) FROM STRING_SPLIT(@ids, ',') WHERE CAST(value AS INT) IN (SELECT id_empresa FROM mae_empresa)`);
    }
    await tx.commit();
    console.log('Carga aplicada.');
} catch (e) { await tx.rollback(); throw e; }
process.exit(0);
