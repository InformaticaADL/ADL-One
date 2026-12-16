// Avisa a Coordinación lo que el muestreador canceló (o deshizo) desde ADL SAMPLING. Es informativo: no hay nada que aprobar.
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from './logger.js';

const escapar = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nombreDePunto = (f) => String(f.punto || '').trim() || 'Sin nombre';

// Punto y ficha en columnas separadas: escritos juntos se leen como si fueran el nombre del punto. Con tabla porque Outlook no admite otra cosa.
const tablaDePuntos = (filas) => {
    const celda = 'padding:6px 10px; border:1px solid #ededec; text-align:left;';
    const cuerpo = filas.map((f) => `<tr><td style="${celda}">${escapar(nombreDePunto(f))}</td><td style="${celda} width:60px;">${Number(f.ficha)}</td></tr>`).join('');
    return `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; border-collapse:collapse; font-size:13px;"><tr><th style="${celda} color:#9b9a97; font-weight:600;">Punto</th><th style="${celda} width:60px; color:#9b9a97; font-weight:600;">Ficha</th></tr>${cuerpo}</table>`;
};

const distintos = (filas, campo) => [...new Set(filas.map((f) => String(f[campo] ?? '').trim()).filter(Boolean))].join(', ');

/** Datos del correo a partir de las filas (una por punto) de una misma cancelación. */
export const contextoDeAviso = (filas) => {
    const n = filas.length;
    const fecha = new Date(filas[0].momento);
    const zona = { timeZone: 'America/Santiago' };
    return {
        CANTIDAD: n === 1 ? '1 punto' : `${n} puntos`,
        EMPRESA: distintos(filas, 'empresa') || 'Sin dato',
        CENTRO: distintos(filas, 'centro') || 'Sin dato',
        PROGRAMA: distintos(filas, 'programa') || 'Sin dato',
        FECHA_MUESTREO: distintos(filas, 'fecha_muestreo') || 'Sin fecha',
        PUNTOS: filas.map(nombreDePunto).join(', '),
        PUNTOS_CORREO: tablaDePuntos(filas),
        FICHA: [...new Set(filas.map((f) => Number(f.ficha)))].join(', '),
        PERSONA: distintos(filas, 'persona') || 'Sin dato',
        MOMENTO: fecha.toLocaleString('es-CL', { ...zona, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
        MOTIVO: distintos(filas, 'motivo') || 'Sin motivo',
    };
};

let ocupado = false;

export const avisarCancelaciones = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
        const pool = await getConnection();
        // Se marcan antes de enviar: un fallo del correo no debe repetirlo cada 20 segundos.
        const marcadas = (await pool.request().query(`
            UPDATE TOP (50) App_Ma_Cancelacion SET avisada = 1
            OUTPUT INSERTED.id_cancelacion, INSERTED.lote, INSERTED.deshecha_por, CASE WHEN INSERTED.deshecha_en IS NULL THEN 0 ELSE 1 END AS deshecha
            WHERE avisada = 0 AND (origen = 'APP' OR deshecha_por = 'Muestreo subido desde terreno')`)).recordset;
        const grupos = new Map();
        for (const m of marcadas) {
            // Un correo por cancelación; al deshacer, uno solo por persona aunque los puntos vengan de cancelaciones distintas
            const clave = m.deshecha ? `deshecha|${m.deshecha_por}` : m.lote;
            if (!grupos.has(clave)) grupos.set(clave, { deshecha: !!m.deshecha, ids: [] });
            grupos.get(clave).ids.push(Number(m.id_cancelacion));
        }
        if (!grupos.size) return;
        const { default: uns } = await import('../services/uns.service.js');
        for (const { deshecha, ids } of grupos.values()) {
            try {
                const req = pool.request();
                ids.forEach((id, i) => req.input(`c${i}`, sql.Int, id));
                const filas = (await req.query(`
                    SELECT a.id_fichaingresoservicio AS ficha, f.ma_punto_muestreo AS punto, e.nombre_empresa AS empresa, ce.nombre_centro AS centro,
                           o.nombre_objetivomuestreo_ma AS programa, CONVERT(VARCHAR(10), a.fecha_muestreo, 103) AS fecha_muestreo, mo.nombre_motivo AS motivo,
                           c.observacion, ${deshecha ? 'c.deshecha_por' : 'c.nombre_usuario'} AS persona,
                           CONVERT(VARCHAR(33), ${deshecha ? 'c.deshecha_en' : 'c.fecha'}, 126) + 'Z' AS momento
                    FROM App_Ma_Cancelacion c
                    INNER JOIN App_Ma_Agenda_MUESTREOS a ON a.id_agendamam = c.id_agendamam
                    INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
                    LEFT JOIN mae_empresa e ON e.id_empresa = f.id_empresa
                    LEFT JOIN mae_centro ce ON ce.id_centro = f.id_centro
                    LEFT JOIN mae_objetivomuestreo_ma o ON o.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
                    LEFT JOIN mae_motivocancelacion mo ON mo.id_motivocancelacion = c.id_motivocancelacion
                    WHERE c.id_cancelacion IN (${ids.map((_, i) => `@c${i}`).join(',')})
                    ORDER BY f.ma_punto_muestreo, a.id_agendamam`)).recordset;
                if (!filas.length) continue;
                const contexto = contextoDeAviso(filas);
                await uns.trigger(deshecha ? 'AVISO_CANCELACION_DESHECHA' : 'AVISO_CANCELACION_TERRENO', {
                    ...contexto,
                    id_usuario_accion: 0, // lo hizo un muestreador, no un usuario de ADL ONE
                    usuario_accion: contexto.PERSONA,
                    observaciones: deshecha ? (contexto.PERSONA === 'Muestreo subido desde terreno' ? 'Llegó el muestreo de estos puntos desde terreno: la cancelación quedó sin efecto. Revise si corresponde.' : 'Los puntos vuelven a estar activos.') : (filas[0].observacion || 'Sin observaciones'),
                    etiqueta_observacion: deshecha ? 'Estado' : 'Observación',
                    correlativo: `Ficha ${contexto.FICHA}`,
                });
            } catch (e) {
                logger.error(`No se pudo avisar la cancelación (${ids.join(', ')}): ${e.message}`);
            }
        }
    } catch (e) {
        logger.error(`Aviso de cancelaciones: ${e.message}`);
    } finally {
        ocupado = false;
    }
};
