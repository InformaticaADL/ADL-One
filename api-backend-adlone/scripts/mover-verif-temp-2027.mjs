// Mueve las verificaciones de temperatura ya realizadas de un periodo a una fecha futura y revierte su efecto en el
// equipo hasta ese día (se re-aplican solas en la fecha, vía la tarea diaria del scheduler + tabla de pendientes).
//
// Qué hace por cada ficha realizada (FIRMADA / VALID_TECNICA / VALIDADA) del periodo indicado:
//   1. Revierte el equipo a su estado anterior a esta verificación, tomándolo del último snapshot de mae_equipo_historial
//      (errores 0/15/30, FC, última/siguiente verificación, observación, estado, versión y documento) y borra ese snapshot.
//   2. Cambia la fecha_verificacion de la ficha a la nueva fecha (futura).
//   3. Deja una pendiente (mae_verificacion_temp_pendiente) con fecha_efecto = nueva fecha: el día que llegue, la tarea
//      diaria vuelve a aplicar al equipo los errores de esta verificación.
//
// Uso (dry-run, NO cambia nada):   node --import dotenv/config scripts/mover-verif-temp-2027.mjs
// Aplicar de verdad:               node --import dotenv/config scripts/mover-verif-temp-2027.mjs --aplicar
// Opcionales:                      --periodo=2026-12   --fecha=2027-01-04
import sql from 'mssql';
import { getConnection } from '../src/config/database.js';
import { sumarMeses } from '../src/utils/verificacionTemperatura.calc.js';

const args = process.argv.slice(2);
const aplicar = args.includes('--aplicar');
const periodo = (args.find((a) => a.startsWith('--periodo=')) || '--periodo=2026-12').split('=')[1];
const nuevaFecha = (args.find((a) => a.startsWith('--fecha=')) || '--fecha=2027-01-04').split('=')[1];

if (!/^\d{4}-\d{2}$/.test(periodo)) { console.error('Periodo inválido (AAAA-MM):', periodo); process.exit(1); }
if (!/^\d{4}-\d{2}-\d{2}$/.test(nuevaFecha)) { console.error('Fecha inválida (AAAA-MM-DD):', nuevaFecha); process.exit(1); }

// Campos que la verificación cambia en el equipo y que hay que revertir (mismos nombres en mae_equipo y en el historial).
const CAMPOS = ['error0', 'error15', 'error30', 'fc0', 'fc15', 'fc30', 'tienefc',
    'Ultima_verificacion', 'Siguiente_verificacion', 'Plazo_Vigencia', 'Estado', 'observacion', 'version',
    'documento_nombre', 'documento_ruta', 'documento_fecha'];

async function main() {
    const pool = await getConnection();

    if ((await pool.request().query("SELECT OBJECT_ID('mae_verificacion_temp_pendiente', 'U') AS t")).recordset[0].t == null) {
        console.error('Falta la tabla mae_verificacion_temp_pendiente. Ejecute antes migrations/add_verificacion_temp_pendiente.sql');
        process.exit(1);
    }

    const fichas = (await pool.request().input('p', sql.VarChar(7), periodo).query(`
        SELECT id_verificacion, id_equipo, codigo_equipo, estado, cumple,
               CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha,
               error0, error15, error30
        FROM mae_verificacion_temperatura
        WHERE periodo = @p AND estado IN ('FIRMADA', 'VALID_TECNICA', 'VALIDADA')
        ORDER BY id_verificacion`)).recordset;

    console.log(`\n${aplicar ? '== APLICANDO ==' : '== DRY-RUN (no cambia nada; use --aplicar) =='}`);
    console.log(`Periodo ${periodo} → nueva fecha ${nuevaFecha}. Fichas realizadas: ${fichas.length}\n`);
    if (!fichas.length) { console.log('No hay fichas realizadas en ese periodo.'); process.exit(0); }

    const numVer = (v) => { const m = String(v || '').match(/\d+/); return m ? Number(m[0]) : NaN; };

    let ok = 0;
    for (const f of fichas) {
        const eqActual = (await pool.request().input('id', sql.Numeric(10, 0), Number(f.id_equipo))
            .query('SELECT version, error0, error15, error30 FROM mae_equipo WHERE id_equipo = @id')).recordset[0] || {};
        const vCur = numVer(eqActual.version);

        // Cada verificación deja dos snapshots (estado viejo y nuevo). El estado ANTERIOR es el snapshot de la versión
        // inmediatamente menor a la actual del equipo; el de la versión actual es el nuevo (se borrará al revertir).
        const snaps = (await pool.request().input('id', sql.Numeric(10, 0), Number(f.id_equipo)).query(`
            SELECT id_historial, ${CAMPOS.join(', ')}
            FROM mae_equipo_historial WHERE id_equipo = @id`)).recordset;
        const previos = snaps.filter((s) => !Number.isNaN(numVer(s.version)) && (Number.isNaN(vCur) || numVer(s.version) < vCur))
            .sort((a, b) => numVer(b.version) - numVer(a.version));
        const snap = previos[0];
        // Snapshots de la versión actual (el estado nuevo de esta verificación): se borran para deshacer su efecto.
        const aBorrar = snaps.filter((s) => !Number.isNaN(vCur) && numVer(s.version) === vCur).map((s) => s.id_historial);

        const antes = snap ? `${snap.error0}/${snap.error15}/${snap.error30} (${snap.version})` : '(sin versión anterior: NO se revierte)';
        console.log(`• ${f.codigo_equipo} (ficha ${f.id_verificacion}, ${f.estado}) fecha ${f.fecha} → ${nuevaFecha}`);
        console.log(`    errores equipo ahora ${eqActual.error0}/${eqActual.error15}/${eqActual.error30}  →  restaurar a ${antes}`);

        if (!aplicar) { ok++; continue; }

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            if (snap) {
                const r = new sql.Request(tx).input('id', sql.Numeric(10, 0), Number(f.id_equipo));
                r.input('error0', sql.Numeric(10, 1), snap.error0);
                r.input('error15', sql.Numeric(10, 1), snap.error15);
                r.input('error30', sql.Numeric(10, 1), snap.error30);
                r.input('fc0', sql.Numeric(10, 1), snap.fc0);
                r.input('fc15', sql.Numeric(10, 1), snap.fc15);
                r.input('fc30', sql.Numeric(10, 1), snap.fc30);
                r.input('tienefc', sql.VarChar(1), snap.tienefc);
                r.input('uv', sql.Date, snap.Ultima_verificacion);
                r.input('sv', sql.Date, snap.Siguiente_verificacion);
                r.input('pv', sql.VarChar(500), snap.Plazo_Vigencia);
                r.input('estado', sql.VarChar(100), snap.Estado);
                r.input('obs', sql.VarChar(sql.MAX), snap.observacion);
                r.input('version', sql.VarChar(10), snap.version);
                r.input('dn', sql.NVarChar(200), snap.documento_nombre);
                r.input('dr', sql.NVarChar(500), snap.documento_ruta);
                r.input('df', sql.DateTime, snap.documento_fecha);
                await r.query(`UPDATE mae_equipo SET
                        error0 = @error0, error15 = @error15, error30 = @error30,
                        fc0 = @fc0, fc15 = @fc15, fc30 = @fc30, tienefc = @tienefc,
                        Ultima_verificacion = @uv, Siguiente_verificacion = @sv, Plazo_Vigencia = @pv,
                        Estado = @estado, observacion = @obs, version = @version,
                        documento_nombre = @dn, documento_ruta = @dr, documento_fecha = @df
                    WHERE id_equipo = @id`);
                // Borra el/los snapshot(s) del estado NUEVO (versión actual): deshace el efecto de esta verificación.
                // Se re-aplicará en su fecha y generará un snapshot nuevo entonces.
                for (const idh of aBorrar) {
                    await new sql.Request(tx).input('idh', sql.Int, Number(idh))
                        .query('DELETE FROM mae_equipo_historial WHERE id_historial = @idh');
                }
            }
            // Mueve la fecha de la ficha a la futura y recalcula su siguiente revisión (null si no cumple).
            const nuevaSig = f.cumple === 'N' ? null : sumarMeses(nuevaFecha);
            await new sql.Request(tx).input('id', sql.Int, Number(f.id_verificacion)).input('fe', sql.Date, nuevaFecha).input('sig', sql.Date, nuevaSig)
                .query('UPDATE mae_verificacion_temperatura SET fecha_verificacion = @fe, siguiente_verificacion = @sig, fecha_modificacion = GETDATE() WHERE id_verificacion = @id');
            // Pendiente: se aplicará el día de la nueva fecha.
            await new sql.Request(tx).input('id', sql.Int, Number(f.id_verificacion))
                .query('DELETE FROM mae_verificacion_temp_pendiente WHERE id_verificacion = @id');
            await new sql.Request(tx)
                .input('idv', sql.Int, Number(f.id_verificacion))
                .input('ide', sql.Numeric(10, 0), Number(f.id_equipo))
                .input('fe', sql.Date, nuevaFecha)
                .query('INSERT INTO mae_verificacion_temp_pendiente (id_verificacion, id_equipo, fecha_efecto, aplicada) VALUES (@idv, @ide, @fe, 0)');
            await tx.commit();
            ok++;
            console.log('    ✔ aplicado');
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            console.error(`    ERROR en ${f.codigo_equipo}:`, e.message);
        }
    }

    console.log(`\n${aplicar ? `Listo. ${ok}/${fichas.length} fichas procesadas.` : `Dry-run: ${ok} fichas se procesarían. Ejecute con --aplicar para hacerlo.`}\n`);
    process.exit(0);
}

main().catch((e) => { console.error('Error:', e); process.exit(1); });
