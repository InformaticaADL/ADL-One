import sql from 'mssql';
import logger from '../utils/logger.js';
import { equipoService } from './equipo.service.js';
import { leerRecibe } from './fichaFirmaRecibe.js';

// Habilitación del equipo por la ficha de entrega (OI-FoGe-36).
//
// Mientras la ficha de entrega no tenga la firma de quien recibe (el muestreador, en persona, por QR o desde ADL
// SAMPLING) y la del responsable de entrega, el equipo queda Fuera de Servicio: no se usa hasta que la entrega esté
// firmada por las dos partes. Con esas dos firmas vuelve al estado que tenía. La firma del responsable de área completa
// la ficha, pero no bloquea el uso del equipo. Si la entrega se anula o se rechaza, el equipo también vuelve.
//
// El estado anterior queda en los datos de la ficha (estado_equipo_previo) y se marca cuándo se restituyó
// (habilitado_en), así se sabe qué bloqueó la ficha y no se repite. Solo se bloquea un equipo Operativo: si ya estaba
// Fuera de Servicio o dado de baja, la ficha no lo toca. Ver también equipo.service.js (no deja ponerlo Operativo a
// mano mientras falten esas firmas).

const datosDe = (txt) => { try { return JSON.parse(txt || '{}'); } catch { return {}; } };
const guardarDatos = (pool, id, datos) => pool.request().input('id', sql.Int, Number(id)).input('d', sql.NVarChar(sql.MAX), JSON.stringify(datos))
    .query('UPDATE mae_ficha_firma SET datos = @d WHERE id_ficha_firma = @id');

/** ¿Firmaron quien recibe y el responsable de entrega? */
export const tieneFirmasDeUso = async (pool, idFicha, f, datos) => {
    const recibe = await leerRecibe(pool, idFicha);
    const firmoRecibe = !!datos.firma_equipo || recibe?.estado === 'ACEPTADA';
    const firmoEntrega = (await pool.request().input('f', sql.Int, Number(idFicha)).query(`
        SELECT COUNT(*) AS n FROM mae_ficha_firma_firmante WHERE id_ficha_firma = @f AND rol = 'ENTREGA' AND estado = 'FIRMADA'`)).recordset[0].n > 0;
    return { firmoRecibe, firmoEntrega, listas: firmoRecibe && firmoEntrega };
};

/**
 * Revisa la ficha y deja el equipo como corresponde: Fuera de Servicio mientras falten las dos firmas de uso, y de
 * vuelta en su estado cuando están (o si la entrega se anuló o se rechazó). Si falla, queda en el log y no corta la
 * firma. Devuelve 'BLOQUEADO', 'HABILITADO' o null (sin cambios).
 */
export const aplicarHabilitacion = async (pool, idFicha, idUsuario = null) => {
    try {
        const f = (await pool.request().input('f', sql.Int, Number(idFicha)).query(`
            SELECT id_ficha_firma, tipo_ficha, id_equipo, codigo_equipo, estado, datos FROM mae_ficha_firma WHERE id_ficha_firma = @f`)).recordset[0];
        if (!f || f.tipo_ficha !== 'ENTREGA' || !f.id_equipo) return null;
        const datos = datosDe(f.datos);
        const eq = (await pool.request().input('e', sql.Numeric(10, 0), Number(f.id_equipo))
            .query('SELECT Estado FROM mae_equipo WHERE id_equipo = @e')).recordset[0];
        if (!eq) return null;
        const { listas } = await tieneFirmasDeUso(pool, idFicha, f, datos);
        const terminada = f.estado === 'CANCELADA' || f.estado === 'COMPLETA' || listas;

        // Bloquear: ficha en firma, sin las dos firmas de uso, y el equipo Operativo.
        if (!terminada && !datos.estado_equipo_previo && /operativo/i.test(eq.Estado || '')) {
            await guardarDatos(pool, idFicha, { ...datos, estado_equipo_previo: eq.Estado, bloqueado_en: new Date().toISOString() });
            await equipoService.updateEquipo(Number(f.id_equipo), { estado_equipo: 'Fuera de Servicio', estado: 'Inactivo' }, idUsuario);
            logger.info(`Ficha de entrega ${idFicha}: ${f.codigo_equipo} queda Fuera de Servicio hasta la firma de quien recibe y del responsable de entrega.`);
            return 'BLOQUEADO';
        }

        // Restituir: ya están las dos firmas (o la entrega no se hizo) y esta ficha lo había bloqueado.
        if (terminada && datos.estado_equipo_previo && !datos.habilitado_en) {
            // Primero se marca, así la regla de equipo.service.js ya no lo considera bloqueado por esta ficha.
            await guardarDatos(pool, idFicha, { ...datos, habilitado_en: new Date().toISOString() });
            if (/fuera de servicio/i.test(eq.Estado || '')) {
                const previo = datos.estado_equipo_previo;
                try {
                    await equipoService.updateEquipo(Number(f.id_equipo), { estado_equipo: previo, estado: /operativo/i.test(previo) ? 'Activo' : 'Inactivo' }, idUsuario);
                } catch (e) {
                    // Otra regla lo mantiene fuera (ej. espera su Puesta en Marcha): queda como está.
                    logger.warn(`Ficha de entrega ${idFicha}: ${f.codigo_equipo} tiene las firmas, pero sigue Fuera de Servicio: ${e.message}`);
                    return null;
                }
            }
            logger.info(`Ficha de entrega ${idFicha}: ${f.codigo_equipo} habilitado de nuevo (${f.estado === 'CANCELADA' ? 'entrega anulada' : 'firmaron quien recibe y el responsable de entrega'}).`);
            return 'HABILITADO';
        }
        return null;
    } catch (e) {
        logger.error(`Ficha de entrega ${idFicha}: no se pudo revisar la habilitación del equipo:`, e);
        return null;
    }
};
