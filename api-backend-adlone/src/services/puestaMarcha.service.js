import fs from 'fs';
import path from 'path';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import firmaDigitalService from './firmaDigital.service.js';
import fichasEquipoService from './fichasEquipo.service.js';
import gcDocumentosService from './gcDocumentos.service.js';
import { ITEMS_RECEPCION } from './fichasEquipo.pdf.js';
import { equipoService } from './equipo.service.js';
import { SQL_PUESTA_ABIERTA } from '../utils/puestaMarchaAbierta.js';
import auditService from './audit.service.js';
import { areasPorRoles } from '../utils/areasRoles.js';
import { PERMISOS_GC, permisosGc, puedeGc } from '../utils/permisosCalidad.js';
import { calcularSiguiente, resolverModalidad } from '../utils/reglasControlEquipo.js';
import { hoyChile } from '../utils/fechaChile.js';
import { unirFichaConAdjuntos } from '../utils/pdfAdjuntos.js';

// Puesta en Marcha de equipos (OI-FoGe-42) como registro propio (migrations/add_puesta_en_marcha.sql).
//
// Flujo: se registra (equipo, fecha, tipo, recepción, patrón, observación) y queda PENDIENTE_FIRMA. La verificación o
// validación es compartida: si la realiza el Área Técnica de Medio Ambiente la valida Gestión de Calidad, y al revés;
// firman dos personas distintas. Con las dos firmas queda APROBADA y recién ahí entra al historial del equipo. Si el
// equipo queda Operativo o Fuera de Servicio se decide después, en el inventario: aquí no se toca su estado.
//
// Definido por Gestión de Calidad (respuestas a las consultas de desarrollo):
//   · Las tres partes del formulario (Recepción, Puesta en Marcha y Verificación) se marcan siempre, sea cual sea el caso.
//   · El estado de recepción lo elige quien registra; el funcionamiento también (puede no cumplir y quedar operativo).
//   · Firman: por Gestión de Calidad, cualquiera del área; por Medio Ambiente, muestreadores con competencias,
//     coordinadores, jefe de terreno y jefe técnico (roles Área Técnica MAM, Área Coordinación MAM y Gerencia Técnica).
//   · El patrón de referencia, si es un equipo, se elige de la lista (termómetros patrón, molinetes, muestreadores
//     automáticos); si es un buffer, se escribe.
//   · Ya aprobada, solo Gestión de Calidad la edita, complementa o le adjunta documentos. Un documento adjuntado después
//     (informe de diagnóstico, reparación o mantención) con su observación complementa la línea del historial (lo que
//     ven los auditores). Los cambios internos (fechas modificadas, acciones fuera de plazo) quedan en el registro de
//     uso de la aplicación (App_Audit_Log), que solo ve Gestión de Calidad.
//
// ── PARA MEJORAR EN EL FUTURO ──────────────────────────────────────────────────────────────────────────────────────
// La secuencia del historial (lámina 11 del documento «Avance y Observaciones») está implementada como una primera
// versión: una línea de observación con fecha, acción, conector (la observación de la puesta en marcha) y vinculación
// (verificación asociada y documentos adjuntos). Se va a detallar y ajustar más adelante: toda la redacción de esa línea
// está en `lineaHistorial`, un solo lugar para cambiarla. También queda pendiente cómo se registran las modificaciones
// posteriores de una puesta en marcha (hoy los documentos adjuntados después no entran al historial).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const AVISO_FUTURO = 'Primera versión: la secuencia que se escribe en el historial del equipo y el registro de modificaciones posteriores se van a mejorar más adelante.';

const TABLA = 'mae_puesta_marcha';
const TABLA_ADJ = 'mae_puesta_marcha_adjunto';
// Envíos a firmar (migrations/add_puesta_marcha_asignacion_firma.sql): quien registra firma su parte y, si no puede
// firmar la otra, la envía a una persona concreta que sí tiene el permiso; esa persona firma con el mismo endpoint
// de siempre desde su propia sesión. Esta tabla solo registra a quién se le pidió cada firma.
const TABLA_ASIG = 'mae_puesta_marcha_asignacion_firma';
// ASIGNACION: puesta en marcha preventiva por recepción, cuando a un muestreador se le asigna un equipo (Gestión de Calidad).
export const TIPOS = ['EQUIPO_NUEVO', 'RETORNO_SERVICIO', 'CAMBIO_SEDE', 'REACTIVACION', 'ASIGNACION'];
const NOMBRE_TIPO = { EQUIPO_NUEVO: 'equipo nuevo', RETORNO_SERVICIO: 'retorno de servicio externo', CAMBIO_SEDE: 'cambio de sede', REACTIVACION: 'reactivación tras Fuera de Servicio', ASIGNACION: 'recepción por asignación a muestreador' };
const AREAS = ['TECNICA', 'CALIDAD'];
const NOMBRE_AREA = { TECNICA: 'Área Técnica de Medio Ambiente', CALIDAD: 'Gestión de Calidad' };

export const carpetaAdjuntos = path.join(process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads'), 'puestas-marcha');

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const esImagen = (f) => /^data:image\/(png|jpeg);base64,/.test(String(f || '')) && String(f).length <= 900_000;
// Hoy según la hora de Chile (no UTC): ver utils/fechaChile.js.
const hoyYmd = () => hoyChile();
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const dmy = (ymd) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '');
const dmyCorto = (ymd) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(2, 4)}`;
const texto = (v, max) => String(v ?? '').trim().slice(0, max);

/**
 * La línea que queda en el historial del equipo cuando la puesta en marcha se aprueba (lámina 11):
 *   Fecha · Acción · Conector («Realizada por: observación») · Vinculación (verificación y documentos asociados).
 * PRIMERA VERSIÓN: se va a ajustar más adelante (ver nota al inicio del archivo).
 */
export const lineaHistorial = (p, adjuntos = []) => {
    const partes = [`${dmyCorto(p.fecha)} Puesta en marcha (${NOMBRE_TIPO[p.tipo] || p.tipo}). Realizada por: ${p.observacion.replace(/\s+/g, ' ').trim()}`];
    if (p.verificacion_tipo) {
        const doc = p.verificacion_tipo === 'TEMPERATURA' ? 'Verificación de Temperatura' : 'Verificación de Caudal';
        partes.push(`Se asocia ${doc}${p.verificacion_codigo ? ` ${p.verificacion_codigo}` : ''}${p.verificacion_fecha ? ` realizada el ${dmy(p.verificacion_fecha)}` : ''}`);
    }
    if (adjuntos.length) partes.push(`Se asocian documentos: ${adjuntos.map((a) => a.documento).join(', ')}`);
    return `${partes.join('. ')}.`;
};

/** Solo las opciones que trae el formulario OI-FoGe-42 para cada ítem; lo demás queda sin marcar. */
export const itemsValidos = (items) => {
    const r = {};
    for (const [clave, opciones] of Object.entries(ITEMS_RECEPCION)) {
        if (items && opciones.includes(items[clave])) r[clave] = items[clave];
    }
    return r;
};

// Las columnas items / otros llegan con migrations/alter_puesta_marcha_items.sql; sin ellas se registra igual.
let columnasItems = false;
const hayColumnasItems = async (pool) => {
    if (columnasItems) return true;
    const r = await pool.request().query("SELECT COL_LENGTH('mae_puesta_marcha', 'items') AS i, COL_LENGTH('mae_puesta_marcha', 'otros') AS o");
    columnasItems = !!(r.recordset[0].i && r.recordset[0].o);
    return columnasItems;
};
let columnaObsAdjunto = false;
const hayColumnaObsAdjunto = async (pool) => {
    if (columnaObsAdjunto) return true;
    const r = await pool.request().query("SELECT COL_LENGTH('mae_puesta_marcha_adjunto', 'observacion') AS o");
    columnaObsAdjunto = !!r.recordset[0].o;
    return columnaObsAdjunto;
};

// Quién firma por cada parte y quién edita se asigna por permiso en Configurar rol / permisos (utils/permisosCalidad.js).
const areasDe = async (pool, usuario) => {
    const p = await permisosGc(pool, usuario?.id, [PERMISOS_GC.FIRMA_CALIDAD, PERMISOS_GC.FIRMA_TECNICA]);
    return { CALIDAD: p[PERMISOS_GC.FIRMA_CALIDAD], TECNICA: p[PERMISOS_GC.FIRMA_TECNICA] };
};
const puedeEditar = (pool, usuario) => puedeGc(pool, usuario?.id, PERMISOS_GC.EDITAR_PM);
// Soporte (antes, solo el rol de Informática): rellenar desde la web, firmar las dos partes, rechazar o corregir ajenas.
const esInformatica = (pool, idUsuario) => puedeGc(pool, idUsuario, PERMISOS_GC.PM_SOPORTE);
const exigirCalidad = async (pool, usuario, accion) => {
    if (!(await puedeEditar(pool, usuario))) throw error(`No tiene el permiso para ${accion} (Puesta en Marcha: editar).`, 403);
};

/** Registro interno de uso (App_Audit_Log): lo que no va al historial del equipo, solo para Gestión de Calidad. */
const auditar = (usuario, evento, p, descripcion, antes = null, despues = null) => auditService.log({
    usuario_id: usuario?.id ? Number(usuario.id) : null,
    area_key: 'calidad',
    modulo_nombre: 'Puesta en Marcha',
    evento_tipo: evento,
    entidad_nombre: 'mae_puesta_marcha',
    entidad_id: p.id_puesta_marcha,
    descripcion_humana: `${p.codigo_equipo || ''}: ${descripcion}`.slice(0, 500),
    datos_anteriores: antes,
    datos_nuevos: despues,
    severidad: evento === 'EDICION' ? 2 : 1,
});

const leerItems = (json) => { try { return itemsValidos(JSON.parse(json || '{}')); } catch { return {}; } };

/**
 * «Se registra» del formulario: Gestión de Calidad definió que las tres partes (Recepción, Puesta en Marcha y
 * Verificación) se marcan siempre, independiente del caso, aunque el área llene solo una.
 */
export const partesRegistradas = () => ({ recepcion: true, puesta_marcha: true, verificacion: true });

/** Funcionamiento: el que eligió quien registra; si no eligió, sale del estado de recepción. */
export const funcionamientoDe = (estadoRecepcion, elegido) => {
    if (['OPERATIVO', 'NO_OPERATIVO'].includes(elegido)) return elegido;
    if (estadoRecepcion === 'CUMPLE') return 'OPERATIVO';
    if (estadoRecepcion === 'NO_CUMPLE') return 'NO_OPERATIVO';
    return '';
};

// Por qué área puede firmar alguien según sus roles: regla compartida en utils/areasRoles.js.
export { areasPorRoles };

/** La línea que complementa el historial cuando se adjunta un documento a una puesta en marcha ya aprobada. */
export const lineaComplemento = (p, documento, observacion, hoy = hoyYmd()) => {
    const obs = String(observacion || '').replace(/\s+/g, ' ').trim();
    return `${dmyCorto(hoy)} Complemento a la puesta en marcha del ${dmy(p.fecha)}: se adjunta ${documento}.${obs ? ` ${obs}${/[.!?]$/.test(obs) ? '' : '.'}` : ''}`;
};

/** Lo que va en el PDF OI-FoGe-42 de una puesta en marcha (guardada o en borrador). */
const cuerpoPdf = (p, eq = {}) => ({
    nombre: eq.nombre || p.nombre_equipo || '', codigo: eq.codigo || p.codigo_equipo || '', marca: eq.marca || '', modelo: eq.modelo || '', serie: eq.n_serie || '',
    fecha: dmy(p.fecha),
    ...partesRegistradas(p),
    ...(p.items || {}),
    otros: p.otros || '',
    estado_recepcion: p.estado_recepcion === 'CUMPLE' ? 'Cumple' : p.estado_recepcion === 'NO_CUMPLE' ? 'No Cumple' : '',
    funcionamiento: p.funcionamiento === 'OPERATIVO' ? 'Operativo' : p.funcionamiento === 'NO_OPERATIVO' ? 'No Operativo' : '',
    patron_referencia: p.patron_referencia || '',
    observaciones: p.observacion || '',
    firma_recepcion: p.nombre_tecnica || '', imagen_firma_recepcion: p.firma_tecnica || '',
    firma_calidad: p.nombre_calidad || '', imagen_firma_calidad: p.firma_calidad || '',
});

const exigirTablas = async (pool) => {
    const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA}', 'U') AS a, OBJECT_ID('${TABLA_ADJ}', 'U') AS b`);
    if (!r.recordset[0].a || !r.recordset[0].b) throw error('Falta ejecutar la migración add_puesta_en_marcha.sql para usar las puestas en marcha.', 503);
};

let hayTablaAsig = false;
const hayTablaAsignacion = async (pool) => {
    if (hayTablaAsig) return true;
    const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA_ASIG}', 'U') AS a`);
    hayTablaAsig = !!r.recordset[0].a;
    return hayTablaAsig;
};
const exigirTablaAsignacion = async (pool) => {
    if (!(await hayTablaAsignacion(pool))) throw error('Falta ejecutar la migración add_puesta_marcha_asignacion_firma.sql para enviar a firmar.', 503);
};

/** Avisa por la Notificación Unificada (UNS); si falla, solo lo deja en el log (no corta la acción). */
const notificar = async (idUsuario, titulo, mensaje, idPuesta) => {
    try {
        const { default: uns } = await import('./uns.service.js');
        await uns.sendWebNotification(idUsuario, titulo, mensaje, 'INFO', idPuesta, 'PuestaMarcha');
    } catch (e) {
        logger.warn(`Puesta en marcha: no se pudo avisar al usuario ${idUsuario}: ${e.message}`);
    }
};

// ─── Aprobación por áreas (documento «Puesta en marcha: creación y aprobación por áreas») ──────────────────────────
// Crea Área Técnica o Gestión de Calidad (el área sale del permiso de quien crea; Informática, que tiene los dos, elige)
// y aprueba la otra área con la firma de otra persona (Informática es la excepción). El área que aprueba puede rechazar
// con observación: vuelve a quien la creó, que corrige la misma y la reenvía. Quien la creó puede anularla antes de
// aprobarse, también con observación. Solo lo aprobado entra al historial del equipo; cada paso queda en
// mae_puesta_marcha_evento (migrations/add_puesta_marcha_evento.sql).
const TABLA_EVT = 'mae_puesta_marcha_evento';
const otraArea = (area) => (area === 'TECNICA' ? 'CALIDAD' : 'TECNICA');

let hayTablaEvt = false;
const hayTablaEventos = async (pool) => {
    if (hayTablaEvt) return true;
    const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA_EVT}', 'U') AS a`);
    hayTablaEvt = !!r.recordset[0].a;
    return hayTablaEvt;
};

/** Deja un paso en el registro de la puesta en marcha. Si falla (o falta la tabla), solo queda en el log: no corta la acción. */
const registrarEvento = async (pool, idPuesta, accion, { area = null, usuario = null, nombre = null, observacion = null } = {}) => {
    try {
        if (!(await hayTablaEventos(pool))) return;
        await pool.request()
            .input('id', sql.Int, Number(idPuesta))
            .input('acc', sql.VarChar(12), accion)
            .input('area', sql.VarChar(10), area)
            .input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
            .input('n', sql.NVarChar(150), texto(nombre ?? usuario?.name, 150) || null)
            .input('obs', sql.NVarChar(1000), texto(observacion, 1000) || null)
            .query(`INSERT INTO ${TABLA_EVT} (id_puesta_marcha, accion, area, id_usuario, nombre_usuario, observacion)
                    VALUES (@id, @acc, @area, @u, @n, @obs)`);
    } catch (e) {
        logger.warn(`Puesta en marcha ${idPuesta}: no se pudo registrar el paso ${accion}: ${e.message}`);
    }
};

// Rechazo de una puesta en marcha de entrega: la rechazada recibe el paso REEMPLAZADA («…por la N° X») y la nueva, el
// paso RECHAZO_PREV con el motivo y quién rechazó, más su CREADA («…por el rechazo de la N° Y»). Así se encadenan sin
// columnas nuevas en la base de datos.
const nroDe = (texto, patron) => { const m = patron.exec(String(texto || '')); return m ? Number(m[1]) : null; };
export const rechazoAnteriorDe = (eventos = []) => {
    const r = eventos.find((e) => e.accion === 'RECHAZO_PREV');
    if (!r) return null;
    const creada = eventos.find((e) => e.accion === 'CREADA');
    return {
        id_puesta_anterior: nroDe(creada?.observacion, /rechazo de la puesta en marcha N° (\d+)/),
        motivo: r.observacion || '', nombre: r.nombre_usuario || null, fecha: r.fecha,
    };
};
export const reemplazadaPorDe = (eventos = []) => {
    const r = [...eventos].reverse().find((e) => e.accion === 'REEMPLAZADA');
    return r ? nroDe(r.observacion, /puesta en marcha N° (\d+)/) : null;
};

const eventosDe = async (pool, id) => {
    if (!(await hayTablaEventos(pool))) return [];
    return (await pool.request().input('id', sql.Int, Number(id)).query(`
        SELECT id_evento, accion, area, id_usuario, nombre_usuario, observacion, fecha
        FROM ${TABLA_EVT} WHERE id_puesta_marcha = @id ORDER BY fecha, id_evento`)).recordset;
};

/** Avisa a todas las personas que pueden firmar por esa área (menos a quien hizo la acción). No bloquea la respuesta. */
const avisarArea = (area, titulo, mensaje, idPuesta, excepto = null) => {
    (async () => {
        const pool = await getConnection();
        const codigo = area === 'CALIDAD' ? PERMISOS_GC.FIRMA_CALIDAD : PERMISOS_GC.FIRMA_TECNICA;
        // Quienes tienen el permiso por su rol (Configurar rol / permisos), habilitados.
        const r = await pool.request().input('c', sql.VarChar(100), codigo).query(`
            SELECT DISTINCT u.id_usuario
            FROM mae_usuario u
            JOIN rel_usuario_rol ur ON ur.id_usuario = u.id_usuario
            JOIN rel_rol_permiso rp ON rp.id_rol = ur.id_rol
            JOIN mae_permiso pe ON pe.id_permiso = rp.id_permiso
            WHERE pe.codigo = @c AND u.habilitado = 'S'`);
        for (const u of r.recordset) {
            if (excepto && Number(u.id_usuario) === Number(excepto)) continue;
            await notificar(Number(u.id_usuario), titulo, mensaje, idPuesta);
        }
    })().catch((e) => logger.warn(`Puesta en marcha ${idPuesta}: no se pudo avisar a ${NOMBRE_AREA[area]}: ${e.message}`));
};

const CAMPOS_EDITABLES = {
    fecha: 'fecha', estado_recepcion: 'estado de recepción', funcionamiento: 'funcionamiento', patron_referencia: 'patrón de referencia',
    observacion: 'observación', items: 'ítems del formulario', otros: 'otros',
};
/** Recepción por traspaso / asignación: primero firma el Área Técnica y después Gestión de Calidad, como visto bueno. */
const esSecuencial = (p) => p.tipo === 'ASIGNACION';
/** Qué firma falta ahora: 'TECNICA', 'CALIDAD' o null. */
const firmaQueFalta = (p) => {
    if (p.estado !== 'PENDIENTE_FIRMA') return null;
    if (!p.firma_tecnica && (esSecuencial(p) || !p.firma_calidad)) return 'TECNICA';
    if (!p.firma_calidad) return 'CALIDAD';
    return null;
};
/**
 * Quién adjunta o quita documentos. Por traspaso, solo Gestión de Calidad (además de su visto bueno; Informática por soporte);
 * en las demás, cualquiera antes de aprobarse y, ya aprobada, quien tiene «Puesta en Marcha: editar».
 * Devuelve el motivo si no puede, o null si puede.
 */
const motivoSinDocumentos = async (pool, p, usuario) => {
    if (p.estado === 'ANULADA') return 'La puesta en marcha está anulada.';
    if (esSecuencial(p)) {
        if ((await areasDe(pool, usuario)).CALIDAD || (await esInformatica(pool, usuario?.id))) return null;
        return 'Los documentos asociados de esta puesta en marcha los adjunta Gestión de Calidad.';
    }
    if (p.estado === 'APROBADA' && !(await puedeEditar(pool, usuario))) return 'No tiene el permiso para adjuntar o quitar documentos de una puesta en marcha aprobada (Puesta en Marcha: editar).';
    return null;
};
/**
 * La entrega deja el equipo Fuera de Servicio hasta el visto bueno de Gestión de Calidad en su Puesta en Marcha. Es
 * obligatorio desde el 03/12/2026: ningún equipo pasa a Operativo sin ese visto bueno (antes se activaba con
 * PM_TRASPASO_FUERA_SERVICIO=1; esa variable ya no se usa).
 */
const fueraDeServicioPorTraspaso = () => true;

const nombreEquipo = (p) => p.codigo_equipo || p.nombre_equipo || 'un equipo';
const esCreador = (p, usuario) => !!usuario?.id && Number(p.id_usuario_crea) === Number(usuario.id);

const filaPublica = (p) => ({
    id_puesta_marcha: p.id_puesta_marcha,
    id_equipo: Number(p.id_equipo),
    codigo_equipo: p.codigo_equipo,
    nombre_equipo: p.nombre_equipo,
    sede: p.sede,
    tipo: p.tipo,
    fecha: p.fecha,
    area_realiza: p.area_realiza,
    estado_recepcion: p.estado_recepcion,
    funcionamiento: p.funcionamiento,
    patron_referencia: p.patron_referencia,
    observacion: p.observacion,
    verificacion_tipo: p.verificacion_tipo,
    verificacion_id: p.verificacion_id,
    verificacion_codigo: p.verificacion_codigo,
    verificacion_fecha: p.verificacion_fecha,
    estado: p.estado,
    // Recepción por traspaso: el muestreador que recibió el equipo y la ficha de entrega de la que salió.
    muestreador: p.nombre_muestreador || p.muestreador_equipo || null,
    id_ficha_firma: p.id_ficha_firma ?? null,
    secuencial: esSecuencial(p),
    firma_pendiente: firmaQueFalta(p),
    firmas: {
        TECNICA: { firmada: !!p.firma_tecnica, nombre: p.nombre_tecnica, fecha: p.fecha_firma_tecnica },
        CALIDAD: { firmada: !!p.firma_calidad, nombre: p.nombre_calidad, fecha: p.fecha_firma_calidad },
    },
    en_historial: !!p.en_historial,
    fecha_calibracion: p.fecha_calibracion || null,
    motivo_anulacion: p.motivo_anulacion,
    nombre_crea: p.nombre_crea,
    fecha_creacion: p.fecha_creacion,
    n_adjuntos: p.n_adjuntos ?? undefined,
    items: leerItems(p.items),
    otros: p.otros || '',
});

const COLUMNAS = `p.id_puesta_marcha, p.id_equipo, p.codigo_equipo, p.nombre_equipo, p.sede, p.tipo,
    CONVERT(VARCHAR(10), p.fecha, 23) AS fecha, p.area_realiza, p.estado_recepcion, p.funcionamiento, p.patron_referencia, p.observacion,
    p.verificacion_tipo, p.verificacion_id, p.verificacion_codigo, CONVERT(VARCHAR(10), p.verificacion_fecha, 23) AS verificacion_fecha,
    p.estado, p.firma_tecnica, p.nombre_tecnica, p.fecha_firma_tecnica, p.firma_calidad, p.nombre_calidad, p.fecha_firma_calidad,
    p.en_historial, p.motivo_anulacion, p.id_usuario_crea, p.nombre_crea, p.fecha_creacion`;

// Fecha de calibración del informe del proveedor (migrations/add_mejoras_calidad_observaciones.sql).
let columnaFechaCal = false;
const hayColumnaFechaCalibracion = async (pool) => {
    if (columnaFechaCal) return true;
    const r = await pool.request().query("SELECT COL_LENGTH('mae_puesta_marcha', 'fecha_calibracion') AS f");
    columnaFechaCal = !!r.recordset[0].f;
    return columnaFechaCal;
};
// Del equipo: control de fechas y la marca de «pendiente de puesta en marcha» (si existen las columnas).
const columnasControlEquipo = async (pool) => {
    const r = await pool.request().query("SELECT COL_LENGTH('mae_equipo', 'modalidad_control') AS m, COL_LENGTH('mae_equipo', 'pendiente_pm') AS p");
    return { modalidad: !!r.recordset[0].m, pendiente: !!r.recordset[0].p };
};

// Muestreador que recibió el equipo en el traspaso (migrations/add_puesta_marcha_traspaso.sql). Sin la columna, se
// muestra el muestreador que hoy tiene asignado el equipo.
let columnaMuestreador = false;
const hayColumnaMuestreador = async (pool) => {
    if (columnaMuestreador) return true;
    const r = await pool.request().query("SELECT COL_LENGTH('mae_puesta_marcha', 'nombre_muestreador') AS m, COL_LENGTH('mae_puesta_marcha', 'id_ficha_firma') AS f");
    columnaMuestreador = !!(r.recordset[0].m && r.recordset[0].f);
    return columnaMuestreador;
};
const MUESTREADOR_EQUIPO = `(SELECT TOP 1 mu.nombre_muestreador FROM mae_equipo e JOIN mae_muestreador mu ON mu.id_muestreador = e.id_muestreador
    WHERE e.id_equipo = p.id_equipo) AS muestreador_equipo`;

// En el listado las firmas van solo como «firmada sí/no»: la imagen (base64, cientos de KB cada una) no se muestra en la
// tabla y traerla de cada fila hacía lento el listado y el botón «Actualizar».
const COLUMNAS_LISTA = COLUMNAS
    .replace('p.firma_tecnica,', 'CAST(CASE WHEN DATALENGTH(p.firma_tecnica) > 0 THEN 1 ELSE 0 END AS BIT) AS firma_tecnica,')
    .replace('p.firma_calidad,', 'CAST(CASE WHEN DATALENGTH(p.firma_calidad) > 0 THEN 1 ELSE 0 END AS BIT) AS firma_calidad,');

const columnas = async (pool, base = COLUMNAS) => `${base}, ${MUESTREADOR_EQUIPO}${(await hayColumnaMuestreador(pool)) ? ', p.nombre_muestreador, p.id_muestreador, p.id_ficha_firma' : ''}${(await hayColumnasItems(pool)) ? ', p.items, p.otros' : ''}${(await hayColumnaFechaCalibracion(pool)) ? ', CONVERT(VARCHAR(10), p.fecha_calibracion, 23) AS fecha_calibracion' : ''}`;

const cargar = async (pool, id) => {
    const r = await pool.request().input('id', sql.Int, Number(id)).query(`SELECT ${await columnas(pool)} FROM ${TABLA} p WHERE p.id_puesta_marcha = @id`);
    if (!r.recordset[0]) throw error('Puesta en marcha no encontrada.', 404);
    return r.recordset[0];
};

const adjuntosDe = async (pool, id) => (await pool.request().input('id', sql.Int, Number(id)).query(`
    SELECT id_adjunto, documento, archivo_nombre, nombre_usuario, fecha${(await hayColumnaObsAdjunto(pool)) ? ', observacion' : ''}
    FROM ${TABLA_ADJ} WHERE id_puesta_marcha = @id ORDER BY id_adjunto`)).recordset;

/** Envío pendiente por rol (si existe), para mostrar "Enviado a <nombre>, pendiente de su firma". */
const asignacionesDe = async (pool, id) => {
    if (!(await hayTablaAsignacion(pool))) return {};
    const r = await pool.request().input('id', sql.Int, Number(id)).query(`
        SELECT a.rol, a.id_usuario_destino, u.nombre_usuario AS nombre_destino, a.fecha_creacion
        FROM ${TABLA_ASIG} a JOIN mae_usuario u ON u.id_usuario = a.id_usuario_destino
        WHERE a.id_puesta_marcha = @id AND a.estado = 'PENDIENTE'`);
    return Object.fromEntries(r.recordset.map((x) => [x.rol, { id_usuario_destino: x.id_usuario_destino, nombre_destino: x.nombre_destino, fecha_creacion: x.fecha_creacion }]));
};

/** Lo que se llena del formulario (al crear o al rellenar una por traspaso): valida y devuelve los valores a guardar. */
const validarFormulario = async (pool, body, idEquipo) => {
    if (!esFecha(body.fecha)) throw error('Indique la fecha en que se realizó la puesta en marcha.');
    if (body.fecha > hoyYmd()) throw error('La fecha de la puesta en marcha no puede ser futura.');
    if (!['CUMPLE', 'NO_CUMPLE'].includes(body.estado_recepcion)) throw error('Indique si la recepción Cumple o No cumple.');
    const observacion = texto(body.observacion, 1500);
    if (!observacion) throw error('La observación de la puesta en marcha es obligatoria.');
    // El funcionamiento lo elige quien registra (puede no cumplir la recepción y quedar operativo); si no, sale del estado.
    const funcionamiento = funcionamientoDe(body.estado_recepcion, body.funcionamiento);
    const patron = texto(body.patron_referencia, 300);
    if (funcionamiento === 'OPERATIVO' && !patron) throw error('Cite el patrón de referencia: el equipo o el buffer que se usó (ej. Buffer 4.0 / 7.0 / 10.0).');
    if (body.fecha_calibracion && (!esFecha(body.fecha_calibracion) || body.fecha_calibracion > hoyYmd())) {
        throw error('La fecha de calibración del informe del proveedor no es válida o es futura.');
    }

    // Verificación vinculada (opcional): de temperatura, una ficha firmada de este equipo; de caudal, el código y la fecha.
    let vTipo = null, vId = null, vCodigo = null, vFecha = null;
    if (body.verificacion_tipo === 'TEMPERATURA' && body.verificacion_id) {
        const v = (await pool.request().input('v', sql.Int, Number(body.verificacion_id)).input('e', sql.Numeric(10, 0), idEquipo).query(`
            SELECT id_verificacion, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha FROM mae_verificacion_temperatura
            WHERE id_verificacion = @v AND id_equipo = @e AND estado = 'FIRMADA'`)).recordset[0];
        if (!v) throw error('La verificación de temperatura indicada no existe, no es de este equipo o aún no está firmada.');
        vTipo = 'TEMPERATURA'; vId = v.id_verificacion; vCodigo = `(OI-FoGe-39 N° ${v.id_verificacion})`; vFecha = v.fecha;
    } else if (body.verificacion_tipo === 'CAUDAL' && body.verificacion_id) {
        const v = (await pool.request().input('v', sql.Int, Number(body.verificacion_id)).input('e', sql.Numeric(10, 0), idEquipo).query(`
            SELECT id_verificacion, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha FROM mae_verificacion_caudal
            WHERE id_verificacion = @v AND id_equipo = @e AND estado = 'FIRMADA'`)).recordset[0];
        if (!v) throw error('La verificación de caudal indicada no existe, no es de este equipo o aún no tiene V°B°.');
        vTipo = 'CAUDAL'; vId = v.id_verificacion; vCodigo = `(OI-FoGe-30 N° ${v.id_verificacion})`; vFecha = v.fecha;
    } else if (body.verificacion_tipo === 'CAUDAL') {
        // Respaldo: una verificación hecha fuera del sistema (código y fecha a mano).
        if (!texto(body.verificacion_codigo, 100) || !esFecha(body.verificacion_fecha)) throw error('Para vincular una verificación de caudal indique su código y la fecha en que se realizó.');
        vTipo = 'CAUDAL'; vCodigo = texto(body.verificacion_codigo, 100); vFecha = body.verificacion_fecha;
    }
    return { observacion, funcionamiento, patron, vTipo, vId, vCodigo, vFecha };
};

const puestaMarchaService = {
    async listar({ id_equipo, estado, q } = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const req = pool.request();
        const where = ['1 = 1'];
        if (id_equipo) { req.input('eq', sql.Numeric(10, 0), Number(id_equipo)); where.push('p.id_equipo = @eq'); }
        if (estado) { req.input('est', sql.VarChar(15), String(estado)); where.push('p.estado = @est'); }
        if (q) { req.input('q', sql.NVarChar(200), `%${String(q).trim()}%`); where.push('(p.codigo_equipo LIKE @q OR p.nombre_equipo LIKE @q OR p.observacion LIKE @q)'); }
        const r = await req.query(`
            SELECT ${await columnas(pool, COLUMNAS_LISTA)}, (SELECT COUNT(*) FROM ${TABLA_ADJ} a WHERE a.id_puesta_marcha = p.id_puesta_marcha) AS n_adjuntos
            FROM ${TABLA} p WHERE ${where.join(' AND ')} ORDER BY p.fecha DESC, p.id_puesta_marcha DESC`);
        return r.recordset.map(filaPublica);
    },

    async obtener(id, usuario = null) {
        const pool = await getConnection();
        await exigirTablas(pool);
        let p = await cargar(pool, id);
        // Aprobada pero sin su línea en el historial (falló al aprobar): se reintenta, una sola escritura a la vez.
        if (p.estado === 'APROBADA' && !p.en_historial && usuario?.id) {
            const toma = await pool.request().input('id', sql.Int, Number(id)).query(
                `UPDATE ${TABLA} SET en_historial = 1 WHERE id_puesta_marcha = @id AND estado = 'APROBADA' AND en_historial = 0`);
            if (toma.rowsAffected[0]) { await this._escribirHistorial(pool, p, usuario); p = await cargar(pool, id); }
        }
        const areas = await areasDe(pool, usuario);
        const informatica = await esInformatica(pool, usuario?.id);
        const editor = await puedeEditar(pool, usuario);
        const aprueba = otraArea(p.area_realiza);
        const creador = esCreador(p, usuario);
        const eventos = await eventosDe(pool, id);
        const pendiente = p.estado === 'PENDIENTE_FIRMA';
        return {
            ...filaPublica(p), adjuntos: await adjuntosDe(pool, id), aviso_futuro: AVISO_FUTURO,
            id_usuario_crea: p.id_usuario_crea ? Number(p.id_usuario_crea) : null,
            // Aprobación por áreas: quién aprueba, el registro de pasos y lo que puede hacer quien mira.
            area_aprueba: aprueba,
            eventos,
            ultimo_rechazo: p.estado === 'RECHAZADA' ? [...eventos].reverse().find((e) => e.accion === 'RECHAZO') || null : null,
            // Nueva por un rechazo de Gestión de Calidad: el motivo se muestra para corregirlo.
            rechazo_anterior: rechazoAnteriorDe(eventos),
            // Rechazada y reemplazada por otra (queda como historial): cuál la reemplazó.
            reemplazada_por: reemplazadaPorDe(eventos),
            // Por entrega, Gestión de Calidad rechaza recién cuando ya firmó el Área Técnica (es su visto bueno).
            puede_rechazar: pendiente && !!areas[aprueba] && !p[`firma_${aprueba === 'TECNICA' ? 'tecnica' : 'calidad'}`] && (!creador || informatica)
                && (!esSecuencial(p) || !!p.firma_tecnica),
            // Por entrega no se corrige la rechazada: se crea otra nueva (ver `rechazar`).
            puede_reenviar: p.estado === 'RECHAZADA' && !esSecuencial(p) && (creador || informatica),
            puede_anular: (pendiente || p.estado === 'RECHAZADA' || p.estado === 'POR_RELLENAR') && (creador || informatica || editor)
                && !(p.estado === 'RECHAZADA' && esSecuencial(p)),
            // La rellena el muestreador que recibió el equipo, desde ADL SAMPLING. Si no puede, el Área Técnica la rellena
            // desde ADL One (contingencia) y después la firma; Informática también, por soporte.
            puede_rellenar: p.estado === 'POR_RELLENAR' && (informatica || !!areas.TECNICA),
            puede_documentos: !(await motivoSinDocumentos(pool, p, usuario)),
            // Si la entrega deja el equipo Fuera de Servicio mientras tanto (por ahora no).
            fuera_servicio_mientras: fueraDeServicioPorTraspaso(),
            // Partes por las que puede firmar quien mira, y si puede editar (según sus permisos).
            mis_areas: areas, puede_editar: editor && p.estado !== 'ANULADA',
            // Si la parte que falta ya se envió a firmar a alguien, por rol ('TECNICA'/'CALIDAD').
            asignaciones: await asignacionesDe(pool, id),
        };
    },

    /** Equipo con los datos que se rellenan solos en el formulario, y las verificaciones de T° firmadas que se pueden vincular. */
    async datosEquipo(idEquipo) {
        const pool = await getConnection();
        const ctl = await columnasControlEquipo(pool);
        const r = await pool.request().input('id', sql.Int, Number(idEquipo)).query(`
            SELECT id_equipo, codigo, nombre, tipoequipo, sede, marca, modelo, n_serie, Estado AS estado_equipo
                ${ctl.modalidad ? ', modalidad_control' : ''}${ctl.pendiente ? ', CAST(ISNULL(pendiente_pm, 0) AS BIT) AS pendiente_pm' : ''}
            FROM mae_equipo WHERE id_equipo = @id`);
        const e = r.recordset[0];
        if (!e) throw error('Equipo no encontrado.', 404);
        if (!e.modalidad_control) e.modalidad_control = resolverModalidad(e.nombre) || null;
        const v = await pool.request().input('id', sql.Int, Number(idEquipo)).query(`
            IF OBJECT_ID('mae_verificacion_temperatura') IS NOT NULL
                SELECT id_verificacion, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha, cumple, patron_codigo, patron_nombre
                FROM mae_verificacion_temperatura WHERE id_equipo = @id AND estado = 'FIRMADA' ORDER BY fecha_verificacion DESC`);
        // Verificaciones de caudal (OI-FoGe-30) con V°B° de esta sonda, para vincularlas.
        const c = await pool.request().input('id', sql.Int, Number(idEquipo)).query(`
            IF OBJECT_ID('mae_verificacion_caudal') IS NOT NULL
                SELECT id_verificacion, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha, cumple, equipo_referencia
                FROM mae_verificacion_caudal WHERE id_equipo = @id AND estado = 'FIRMADA' ORDER BY fecha_verificacion DESC`);
        return { equipo: e, verificaciones_temperatura: v.recordset || [], verificaciones_caudal: c.recordset || [] };
    },

    async crear(body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const areasCreador = await areasDe(pool, usuario);
        const idEquipo = Number(body.id_equipo);
        if (!Number.isInteger(idEquipo) || idEquipo <= 0) throw error('Indique el equipo (su código).');
        if (!esFecha(body.fecha)) throw error('Indique la fecha en que se realizó la puesta en marcha.');
        if (body.fecha > hoyYmd()) throw error('La fecha de la puesta en marcha no puede ser futura.');
        if (!TIPOS.includes(body.tipo)) throw error('Indique el tipo de puesta en marcha.');
        // El área sale del permiso de quien crea; solo quien tiene los dos (Informática) la elige.
        const misAreas = AREAS.filter((a) => areasCreador[a]);
        if (!misAreas.length) {
            throw error('Para crear una puesta en marcha necesita el permiso de firma de Área Técnica o de Gestión de Calidad.', 403);
        }
        let areaRealiza = misAreas[0];
        if (misAreas.length > 1) {
            if (!AREAS.includes(body.area_realiza)) throw error('Indique por qué área crea la puesta en marcha: Área Técnica o Gestión de Calidad.');
            areaRealiza = body.area_realiza;
        }
        const { observacion, funcionamiento, patron, vTipo, vId, vCodigo, vFecha } = await validarFormulario(pool, body, idEquipo);
        const eq = (await pool.request().input('id', sql.Int, idEquipo).query('SELECT id_equipo, codigo, nombre, sede FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
        if (!eq) throw error('Equipo no encontrado.', 404);

        const r = await pool.request()
            .input('eq', sql.Numeric(10, 0), idEquipo)
            .input('cod', sql.VarChar(100), texto(eq.codigo, 100))
            .input('nom', sql.NVarChar(200), texto(eq.nombre, 200))
            .input('sede', sql.VarChar(10), texto(eq.sede, 10) || null)
            .input('tipo', sql.VarChar(20), body.tipo)
            .input('fecha', sql.Date, body.fecha)
            .input('area', sql.VarChar(10), areaRealiza)
            .input('rec', sql.VarChar(10), body.estado_recepcion)
            .input('fun', sql.VarChar(12), funcionamiento)
            .input('pat', sql.NVarChar(300), patron || null)
            .input('obs', sql.NVarChar(1500), observacion)
            .input('vt', sql.VarChar(12), vTipo)
            .input('vi', sql.Int, vId)
            .input('vc', sql.NVarChar(100), vCodigo)
            .input('vf', sql.Date, vFecha)
            .input('u', sql.Numeric(10, 0), Number(usuario.id))
            .input('un', sql.NVarChar(150), texto(usuario.name, 150) || null)
            .query(`INSERT INTO ${TABLA} (id_equipo, codigo_equipo, nombre_equipo, sede, tipo, fecha, area_realiza, estado_recepcion, funcionamiento,
                        patron_referencia, observacion, verificacion_tipo, verificacion_id, verificacion_codigo, verificacion_fecha, id_usuario_crea, nombre_crea)
                    OUTPUT INSERTED.id_puesta_marcha
                    VALUES (@eq, @cod, @nom, @sede, @tipo, @fecha, @area, @rec, @fun, @pat, @obs, @vt, @vi, @vc, @vf, @u, @un)`);
        const id = r.recordset[0].id_puesta_marcha;
        // Calibración anual de patrón: la fecha que manda es la del informe del proveedor; la puesta en marcha solo
        // respalda que el equipo volvió bien del servicio. Al aprobarse, la vigencia se cuenta desde esa fecha.
        if (esFecha(body.fecha_calibracion) && (await hayColumnaFechaCalibracion(pool))) {
            await pool.request().input('id', sql.Int, id).input('fc', sql.Date, body.fecha_calibracion)
                .query(`UPDATE ${TABLA} SET fecha_calibracion = @fc WHERE id_puesta_marcha = @id`);
        }
        if (await hayColumnasItems(pool)) {
            await pool.request().input('id', sql.Int, id)
                .input('items', sql.NVarChar(1000), JSON.stringify(itemsValidos(body.items)))
                .input('otros', sql.NVarChar(300), texto(body.otros, 300) || null)
                .query(`UPDATE ${TABLA} SET items = @items, otros = @otros WHERE id_puesta_marcha = @id`);
        }
        logger.info(`Puesta en marcha ${id} registrada para el equipo ${eq.codigo} por ${usuario.id}`);
        auditar(usuario, 'CREACION', { id_puesta_marcha: id, codigo_equipo: eq.codigo }, `Puesta en marcha registrada (${NOMBRE_TIPO[body.tipo]}, ${dmy(body.fecha)})`);
        await registrarEvento(pool, id, 'CREADA', { area: areaRealiza, usuario });
        avisarArea(otraArea(areaRealiza), 'Puesta en marcha por aprobar',
            `${texto(usuario.name, 150) || 'Alguien'} (${NOMBRE_AREA[areaRealiza]}) registró la puesta en marcha de ${eq.codigo || eq.nombre}. Le corresponde aprobarla o rechazarla a ${NOMBRE_AREA[otraArea(areaRealiza)]}.`,
            id, usuario.id);
        return this.obtener(id, usuario);
    },

    /**
     * En el momento en que el muestreador firma la recepción del equipo (en ADL SAMPLING, en persona o por QR) se le
     * habilita la Puesta en Marcha de ese equipo: queda «Por rellenar» con el equipo y su nombre.
     *
     * De ahí en adelante: la rellena el muestreador desde ADL SAMPLING, la firma el Área Técnica (Mario Jofré o Pablo
     * Flores) y recién entonces Gestión de Calidad firma el visto bueno. Aprobada, entra al historial del equipo.
     * Si el equipo ya tiene una puesta en marcha en curso, no se crea otra.
     */
    async crearPorTraspaso({ idEquipo, idFicha = null, muestreador = null, idMuestreador = null, creador }) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const eq = (await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo))
            .query('SELECT id_equipo, codigo, nombre, sede, Estado FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
        if (!eq || /baja/i.test(eq.Estado || '')) return null;
        const pendienteAntes = !!(await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo))
            .query('SELECT CAST(ISNULL(pendiente_pm, 0) AS BIT) AS p FROM mae_equipo WHERE id_equipo = @id')).recordset[0]?.p;
        const abierta = (await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo)).query(`
            SELECT TOP 1 id_puesta_marcha FROM ${TABLA} WHERE id_equipo = @id AND ${SQL_PUESTA_ABIERTA}`)).recordset[0];
        let id = abierta?.id_puesta_marcha || null;
        if (!id) {
            const conMuestreador = await hayColumnaMuestreador(pool);
            const r = await pool.request()
                .input('eq', sql.Numeric(10, 0), Number(idEquipo))
                .input('cod', sql.VarChar(100), texto(eq.codigo, 100))
                .input('nom', sql.NVarChar(200), texto(eq.nombre, 200))
                .input('sede', sql.VarChar(10), texto(eq.sede, 10) || null)
                .input('fecha', sql.Date, hoyYmd())
                .input('u', sql.Numeric(10, 0), Number(creador.id))
                .input('un', sql.NVarChar(150), texto(creador.name, 150) || null)
                .input('mn', sql.NVarChar(150), texto(muestreador, 150) || null)
                .input('mi', sql.Numeric(10, 0), idMuestreador ? Number(idMuestreador) : null)
                .input('ff', sql.Int, idFicha ? Number(idFicha) : null)
                .query(`INSERT INTO ${TABLA} (id_equipo, codigo_equipo, nombre_equipo, sede, tipo, fecha, area_realiza, estado_recepcion, funcionamiento,
                            observacion, estado, id_usuario_crea, nombre_crea${conMuestreador ? ', nombre_muestreador, id_muestreador, id_ficha_firma' : ''})
                        OUTPUT INSERTED.id_puesta_marcha
                        VALUES (@eq, @cod, @nom, @sede, 'ASIGNACION', @fecha, 'TECNICA', '', '', '', 'POR_RELLENAR', @u, @un${conMuestreador ? ', @mn, @mi, @ff' : ''})`);
            id = r.recordset[0].id_puesta_marcha;
            await registrarEvento(pool, id, 'CREADA', {
                area: 'TECNICA', usuario: creador,
                // El estado anterior queda en el registro: si la entrega se anula o se rechaza, el equipo vuelve a él.
                observacion: `${muestreador ? `${texto(muestreador, 150)} recibió` : 'Recepción'} el equipo${idFicha ? ` (ficha de entrega N° ${idFicha})` : ''}. Pendiente de rellenar.`
                    + (pendienteAntes ? '' : ` Estado anterior del equipo: ${eq.Estado || 'sin estado'}.`),
            });
            auditar(creador, 'CREACION', { id_puesta_marcha: id, codigo_equipo: eq.codigo }, `Puesta en marcha por traspaso creada, por rellenar${muestreador ? ` (${muestreador})` : ''}`);
            avisarArea('TECNICA', 'Puesta en marcha por rellenar',
                `${texto(muestreador, 150) || 'El muestreador'} recibió ${eq.codigo || eq.nombre}: tiene que rellenar su Puesta en Marcha en ADL SAMPLING${fueraDeServicioPorTraspaso() ? ' (el equipo queda Fuera de Servicio hasta aprobarla)' : ''}. Después la firma el Área Técnica.`,
                id);
        }
        // Si está activado, sin Puesta en Marcha aprobada el equipo queda Fuera de Servicio (conserva sus fechas).
        if (fueraDeServicioPorTraspaso()) {
            await equipoService.updateEquipo(Number(idEquipo), { pendiente_pm: true, estado_equipo: 'Fuera de Servicio', estado: 'Inactivo' }, Number(creador.id));
        }
        logger.info(`Puesta en marcha ${id} por traspaso del equipo ${eq.codigo}${fueraDeServicioPorTraspaso() ? ': equipo Fuera de Servicio hasta aprobarla' : ''}.`);
        return id;
    },

    /**
     * La entrega no se hizo (se anuló o el muestreador la rechazó): si su puesta en marcha sigue por rellenar se anula,
     * y el equipo vuelve al estado que tenía antes de la entrega (si no tiene otra puesta en marcha en curso).
     */
    async anularPorTraspaso(idFicha, motivo, usuario) {
        const pool = await getConnection();
        if (!(await hayTablaEventos(pool))) return null;
        const ev = (await pool.request().input('pat', sql.NVarChar(100), `%ficha de entrega N° ${Number(idFicha)})%`).query(`
            SELECT TOP 1 e.id_puesta_marcha, e.observacion FROM ${TABLA_EVT} e JOIN ${TABLA} p ON p.id_puesta_marcha = e.id_puesta_marcha
            WHERE e.accion = 'CREADA' AND e.observacion LIKE @pat AND p.estado = 'POR_RELLENAR' ORDER BY e.id_evento DESC`)).recordset[0];
        if (!ev) return null;
        const p = await cargar(pool, ev.id_puesta_marcha);
        const m = texto(motivo, 300) || 'La entrega del equipo no se realizó.';
        const upd = await pool.request().input('id', sql.Int, p.id_puesta_marcha).input('m', sql.NVarChar(300), m)
            .query(`UPDATE ${TABLA} SET estado = 'ANULADA', motivo_anulacion = @m, fecha_modificacion = GETDATE()
                    WHERE id_puesta_marcha = @id AND estado = 'POR_RELLENAR'`);
        if (!upd.rowsAffected[0]) return null;
        await registrarEvento(pool, p.id_puesta_marcha, 'ANULACION', { usuario, observacion: m });
        auditar(usuario, 'ANULACION', p, `Anulada porque la entrega no se realizó: ${m}`);
        const previo = /Estado anterior del equipo: ([^.]+)\./.exec(ev.observacion || '')?.[1];
        const otra = (await pool.request().input('eq', sql.Numeric(10, 0), Number(p.id_equipo)).query(`
            SELECT TOP 1 1 AS x FROM ${TABLA} WHERE id_equipo = @eq AND ${SQL_PUESTA_ABIERTA}`)).recordset[0];
        if (fueraDeServicioPorTraspaso() && previo && previo !== 'sin estado' && !otra) {
            await equipoService.updateEquipo(Number(p.id_equipo), {
                pendiente_pm: false, estado_equipo: previo, estado: /operativo/i.test(previo) ? 'Activo' : 'Inactivo',
            }, usuario?.id ? Number(usuario.id) : null);
        }
        logger.info(`Puesta en marcha ${p.id_puesta_marcha} anulada: la entrega ${idFicha} no se realizó. Equipo de vuelta a ${previo || 'su estado'}.`);
        return p.id_puesta_marcha;
    },

    /** Puestas en marcha que este muestreador tiene por rellenar (ADL SAMPLING): las de los equipos que recibió. */
    async pendientesMuestreador(idMuestreador) {
        const pool = await getConnection();
        await exigirTablas(pool);
        // Sin la migración no se sabe de quién es cada una: la app no muestra ninguna (el endpoint no falla).
        if (!(await hayColumnaMuestreador(pool))) return [];
        // Si es nueva por un rechazo de Gestión de Calidad, va el motivo (para que el muestreador sepa qué corregir).
        const conEventos = await hayTablaEventos(pool);
        return (await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador)).query(`
            SELECT p.id_puesta_marcha, p.id_equipo, p.codigo_equipo, p.nombre_equipo, p.sede, p.tipo,
                   CONVERT(VARCHAR(10), p.fecha, 23) AS fecha, p.nombre_muestreador, p.fecha_creacion,
                   ${conEventos ? `(SELECT TOP 1 e.observacion FROM ${TABLA_EVT} e WHERE e.id_puesta_marcha = p.id_puesta_marcha AND e.accion = 'RECHAZO_PREV' ORDER BY e.id_evento DESC)` : 'NULL'} AS motivo_rechazo_anterior
            FROM ${TABLA} p WHERE p.id_muestreador = @m AND p.estado = 'POR_RELLENAR'
            ORDER BY p.fecha_creacion DESC`)).recordset;
    },

    /**
     * El muestreador que recibió el equipo rellena su puesta en marcha desde ADL SAMPLING. Queda Pendiente de la firma
     * del Área Técnica (Mario Jofré o Pablo Flores) y, después de esa firma, del visto bueno de Gestión de Calidad.
     */
    async rellenarMuestreador(id, body = {}, idMuestreador) {
        const pool = await getConnection();
        await exigirTablas(pool);
        if (!(await hayColumnaMuestreador(pool))) throw error('Falta ejecutar la migración add_puesta_marcha_traspaso.sql.', 503);
        const p = await cargar(pool, id);
        if (Number(p.id_muestreador) !== Number(idMuestreador)) throw error('Esta puesta en marcha no es suya.', 404);
        const m = (await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador))
            .query("SELECT nombre_muestreador FROM mae_muestreador WHERE id_muestreador = @m AND ISNULL(habilitado, 'S') = 'S'")).recordset[0];
        if (!m) throw error('Muestreador no encontrado o no habilitado.', 404);
        return this._rellenar(pool, p, body, { nombre: m.nombre_muestreador, idUsuario: null, usuario: { id: null, name: m.nombre_muestreador } });
    },

    /**
     * Rellenar desde ADL One. La rellena el muestreador que recibió el equipo (ADL SAMPLING). Si no puede, el Área Técnica
     * la rellena aquí (contingencia) y después la firma; Informática también, como soporte.
     */
    async rellenar(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        // La rellena el muestreador que recibió el equipo desde ADL SAMPLING; si no puede, el Área Técnica la rellena aquí
        // y después la firma. Informática también, por soporte.
        if (!(await areasDe(pool, usuario)).TECNICA && !(await esInformatica(pool, usuario?.id))) {
            throw error(`La rellena ${p.nombre_muestreador || 'el muestreador que recibió el equipo'} desde ADL SAMPLING o, si no puede, el Área Técnica; después la firma el Área Técnica.`, 403);
        }
        return this._rellenar(pool, p, body, { nombre: texto(usuario.name, 150), idUsuario: Number(usuario.id), usuario });
    },

    /** Guarda lo que se rellenó y la deja Pendiente de la firma del Área Técnica. */
    async _rellenar(pool, p, body = {}, { nombre, idUsuario, usuario }) {
        const id = p.id_puesta_marcha;
        if (p.estado !== 'POR_RELLENAR') throw error('Esta puesta en marcha ya se rellenó.', 409);
        const v = await validarFormulario(pool, body, Number(p.id_equipo));
        const upd = await pool.request()
            .input('id', sql.Int, Number(id))
            .input('fecha', sql.Date, body.fecha)
            .input('rec', sql.VarChar(10), body.estado_recepcion)
            .input('fun', sql.VarChar(12), v.funcionamiento)
            .input('pat', sql.NVarChar(300), v.patron || null)
            .input('obs', sql.NVarChar(1500), v.observacion)
            .input('vt', sql.VarChar(12), v.vTipo)
            .input('vi', sql.Int, v.vId)
            .input('vc', sql.NVarChar(100), v.vCodigo)
            .input('vf', sql.Date, v.vFecha)
            .input('u', sql.Numeric(10, 0), idUsuario)
            .input('un', sql.NVarChar(150), texto(nombre, 150) || null)
            // Queda registrado quién la rellenó. Si la rellenó un muestreador (no es usuario de la aplicación) se
            // conserva el id de quien la creó, porque la columna no admite nulos.
            .query(`UPDATE ${TABLA} SET fecha = @fecha, estado_recepcion = @rec, funcionamiento = @fun, patron_referencia = @pat, observacion = @obs,
                        verificacion_tipo = @vt, verificacion_id = @vi, verificacion_codigo = @vc, verificacion_fecha = @vf,
                        area_realiza = 'TECNICA', estado = 'PENDIENTE_FIRMA', nombre_crea = @un, fecha_modificacion = GETDATE()
                        ${idUsuario ? ', id_usuario_crea = @u' : ''}
                    WHERE id_puesta_marcha = @id AND estado = 'POR_RELLENAR'`);
        if (!upd.rowsAffected[0]) throw error('La puesta en marcha cambió mientras la rellenaba; ábrala de nuevo.', 409);
        if (esFecha(body.fecha_calibracion) && (await hayColumnaFechaCalibracion(pool))) {
            await pool.request().input('id', sql.Int, Number(id)).input('fc', sql.Date, body.fecha_calibracion)
                .query(`UPDATE ${TABLA} SET fecha_calibracion = @fc WHERE id_puesta_marcha = @id`);
        }
        if (await hayColumnasItems(pool)) {
            await pool.request().input('id', sql.Int, Number(id))
                .input('items', sql.NVarChar(1000), JSON.stringify(itemsValidos(body.items)))
                .input('otros', sql.NVarChar(300), texto(body.otros, 300) || null)
                .query(`UPDATE ${TABLA} SET items = @items, otros = @otros WHERE id_puesta_marcha = @id`);
        }
        // El registro de uso de la aplicación es de los usuarios de ADL One. Si la rellenó un muestreador desde ADL
        // SAMPLING queda solo en el registro de la puesta en marcha, que es el que ven los auditores.
        if (idUsuario) auditar(usuario, 'EDICION', p, `Puesta en marcha rellenada por ${nombre} (${dmy(body.fecha)})`);
        await registrarEvento(pool, id, 'RELLENADA', { area: 'TECNICA', usuario: idUsuario ? usuario : null, nombre });
        // Le toca firmar al Área Técnica (Mario Jofré, Pablo Flores); después Gestión de Calidad da el visto bueno.
        avisarArea('TECNICA', 'Puesta en marcha por firmar',
            `${nombre} rellenó la puesta en marcha de ${nombreEquipo(p)}. Falta su firma por el Área Técnica; después Gestión de Calidad da el visto bueno.`,
            Number(id), idUsuario);
        return this.obtener(id, usuario);
    },

    /**
     * Firma una de las dos partes. Quien la realiza y quien la valida son personas distintas; con las dos firmas la puesta en
     * marcha queda aprobada y se escribe en el historial del equipo (una sola vez).
     * body: { rol: 'TECNICA' | 'CALIDAD', imagen? (data URL), usar_registrada?, id_muestreador? }
     * Por Medio Ambiente también firma un muestreador con competencias (body.id_muestreador): con su firma registrada o
     * dibujada en el momento.
     */
    async firmar(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        if (p.estado !== 'PENDIENTE_FIRMA') {
            throw error(p.estado === 'APROBADA' ? 'La puesta en marcha ya está aprobada.'
                : p.estado === 'RECHAZADA' ? 'La puesta en marcha fue rechazada: quien la creó debe corregirla y reenviarla.'
                    : p.estado === 'POR_RELLENAR' ? 'Primero el Área Técnica debe rellenar la puesta en marcha.'
                        : 'La puesta en marcha está anulada.', 409);
        }
        const rol = body.rol;
        if (!AREAS.includes(rol)) throw error('Indique si firma por el Área Técnica o por Gestión de Calidad.');
        const columna = rol === 'TECNICA' ? 'tecnica' : 'calidad';
        const otra = rol === 'TECNICA' ? 'calidad' : 'tecnica';
        if (p[`firma_${columna}`]) throw error(`La firma de ${NOMBRE_AREA[rol]} ya está registrada.`, 409);
        if (rol === 'CALIDAD' && esSecuencial(p) && !p.firma_tecnica) {
            throw error('Primero firma el Área Técnica; Gestión de Calidad da el visto bueno después.', 409);
        }

        let imagen = '';
        let nombre = texto(usuario.name, 150);
        let idFirmante = Number(usuario.id);
        if (rol === 'TECNICA' && body.id_muestreador) {
            // Firma un muestreador con competencias (no es usuario de la aplicación).
            const m = (await pool.request().input('m', sql.Numeric(10, 0), Number(body.id_muestreador)).query(`
                SELECT m.id_muestreador, m.nombre_muestreador, m.firma_muestreador,
                       (SELECT COUNT(*) FROM mae_muestreador_competencia mc WHERE mc.id_muestreador = m.id_muestreador) AS competencias
                FROM mae_muestreador m WHERE m.id_muestreador = @m AND ISNULL(m.habilitado, 'S') = 'S'`)).recordset[0];
            if (!m) throw error('Muestreador no encontrado o no habilitado.', 404);
            if (!m.competencias) throw error(`${m.nombre_muestreador} no tiene competencias registradas: no puede firmar la puesta en marcha.`, 403);
            if (body.usar_registrada) {
                imagen = (await firmaDigitalService.vigente('MUESTREADOR', m.id_muestreador))?.imagen
                    || (String(m.firma_muestreador || '').startsWith('data:image') ? m.firma_muestreador : '');
                if (!imagen) throw error(`${m.nombre_muestreador} no tiene una firma registrada.`);
            }
            nombre = texto(m.nombre_muestreador, 150);
            idFirmante = null;
        } else {
            const areas = await areasDe(pool, usuario);
            if (!areas[rol]) {
                throw error(rol === 'CALIDAD'
                    ? 'No tiene el permiso para firmar por Gestión de Calidad.'
                    : 'No tiene el permiso para firmar por el Área Técnica (también puede firmar un muestreador con competencias).', 403);
            }
            // Firma otra persona por la otra parte; Informática es el caso excepcional (soporte y pruebas).
            if (p[`id_usuario_${otra}`] && Number(p[`id_usuario_${otra}`]) === Number(usuario.id) && !(await esInformatica(pool, usuario.id))) {
                throw error('La puesta en marcha la verifica una persona y la valida otra: ya firmó por la otra parte.', 409);
            }
            if (body.usar_registrada) {
                imagen = (await firmaDigitalService.vigente('USUARIO', usuario.id))?.imagen || '';
                if (!imagen) throw error('No tiene una firma registrada en su perfil.');
            }
        }
        if (!imagen && esImagen(body.imagen)) imagen = body.imagen;
        if (!imagen) throw error('Firme para continuar.');

        const upd = await pool.request()
            .input('id', sql.Int, Number(id))
            .input('firma', sql.NVarChar(sql.MAX), imagen)
            .input('nom', sql.NVarChar(150), nombre || null)
            .input('u', sql.Numeric(10, 0), idFirmante)
            .query(`UPDATE ${TABLA} SET firma_${columna} = @firma, nombre_${columna} = @nom, id_usuario_${columna} = @u,
                        fecha_firma_${columna} = GETDATE(), fecha_modificacion = GETDATE()
                    WHERE id_puesta_marcha = @id AND estado = 'PENDIENTE_FIRMA' AND firma_${columna} IS NULL`);
        if (!upd.rowsAffected[0]) throw error('La puesta en marcha cambió mientras firmaba; ábrala de nuevo.', 409);

        auditar(usuario, 'FIRMA', p, `Firma de ${NOMBRE_AREA[rol]}: ${nombre}`);
        await registrarEvento(pool, id, 'FIRMA', { area: rol, usuario: idFirmante ? usuario : null, nombre });
        // Si esta firma venía de un envío ("Enviar a firmar"), queda resuelto y se avisa a quien la envió.
        if (await hayTablaAsignacion(pool)) {
            const asig = (await pool.request().input('id', sql.Int, Number(id)).input('rol', sql.VarChar(10), rol)
                .query(`UPDATE ${TABLA_ASIG} SET estado = 'FIRMADA', fecha_resuelta = GETDATE()
                        OUTPUT INSERTED.id_usuario_envia
                        WHERE id_puesta_marcha = @id AND rol = @rol AND estado = 'PENDIENTE'`)).recordset[0];
            if (asig?.id_usuario_envia && Number(asig.id_usuario_envia) !== Number(usuario.id)) {
                await notificar(Number(asig.id_usuario_envia), 'Firma registrada',
                    `${nombre || 'Alguien'} firmó la puesta en marcha de ${p.codigo_equipo || p.nombre_equipo} por ${NOMBRE_AREA[rol]}.`, Number(id));
            }
        }
        const actual = await cargar(pool, id);
        if (rol === 'TECNICA' && !actual.firma_calidad) {
            avisarArea('CALIDAD', 'Puesta en marcha para visto bueno',
                `${nombre || 'El Área Técnica'} firmó la puesta en marcha de ${nombreEquipo(actual)} por el Área Técnica. Falta el visto bueno de Gestión de Calidad.`,
                Number(id), usuario.id);
        }
        if (actual.firma_tecnica && actual.firma_calidad && (await this._aprobar(pool, actual, usuario))) {
            await registrarEvento(pool, id, 'APROBACION', { area: rol, usuario: idFirmante ? usuario : null, nombre });
            if (actual.id_usuario_crea && Number(actual.id_usuario_crea) !== Number(usuario.id)) {
                await notificar(Number(actual.id_usuario_crea), 'Puesta en marcha aprobada',
                    `La puesta en marcha de ${nombreEquipo(actual)} fue aprobada por ${NOMBRE_AREA[rol]} (${nombre || 'sin nombre'}) y quedó en el historial del equipo.`, Number(id));
            }
        }
        return this.obtener(id, usuario);
    },

    /** El formulario OI-FoGe-42 de una puesta en marcha suya, para verlo en ADL SAMPLING. */
    async pdfMuestreador(id, idMuestreador) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        if (!(await hayColumnaMuestreador(pool)) || Number(p.id_muestreador) !== Number(idMuestreador)) throw error('Esta puesta en marcha no es suya.', 404);
        return this.pdf(id, { id: null, name: p.nombre_muestreador });
    },

    /** Lo que ADL SAMPLING necesita para mostrar el formulario: las opciones de cada ítem y los patrones de referencia. */
    async opcionesFormulario() {
        return { items: ITEMS_RECEPCION, patrones: await this.patronesReferencia() };
    },

    /** Personas que tienen el permiso para firmar por ese rol (para elegir a quién enviarle la firma). */
    async usuariosParaFirmar(rol) {
        if (!AREAS.includes(rol)) throw error('Indique por qué área: Área Técnica o Gestión de Calidad.');
        const pool = await getConnection();
        const codigo = rol === 'CALIDAD' ? PERMISOS_GC.FIRMA_CALIDAD : PERMISOS_GC.FIRMA_TECNICA;
        const candidatos = (await pool.request().query(
            "SELECT id_usuario, nombre_usuario FROM mae_usuario WHERE habilitado = 'S' ORDER BY nombre_usuario")).recordset;
        const resultado = [];
        for (const u of candidatos) {
            if (await puedeGc(pool, u.id_usuario, codigo)) resultado.push({ id_usuario: u.id_usuario, nombre: u.nombre_usuario });
        }
        return resultado;
    },

    /** Envía a firmar la parte que falta a una persona concreta: le llega como «Firmas pendientes». */
    async enviarAFirmar(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        await exigirTablaAsignacion(pool);
        const p = await cargar(pool, id);
        if (p.estado !== 'PENDIENTE_FIRMA') throw error('Esta puesta en marcha ya no tiene firmas pendientes.', 409);
        const rol = body.rol;
        if (!AREAS.includes(rol)) throw error('Indique por qué área: Área Técnica o Gestión de Calidad.');
        const columna = rol === 'TECNICA' ? 'tecnica' : 'calidad';
        if (p[`firma_${columna}`]) throw error(`La firma de ${NOMBRE_AREA[rol]} ya está registrada.`, 409);
        if (rol === 'CALIDAD' && esSecuencial(p) && !p.firma_tecnica) throw error('Primero firma el Área Técnica; después se envía a Gestión de Calidad.', 409);
        const idDestino = Number(body.id_usuario_destino);
        if (!idDestino) throw error('Elija a quién enviarle la firma.');
        const codigo = rol === 'CALIDAD' ? PERMISOS_GC.FIRMA_CALIDAD : PERMISOS_GC.FIRMA_TECNICA;
        if (!(await puedeGc(pool, idDestino, codigo))) {
            throw error(`Esa persona no tiene el permiso para firmar por ${NOMBRE_AREA[rol]}.`);
        }
        const destino = (await pool.request().input('u', sql.Numeric(10, 0), idDestino)
            .query("SELECT nombre_usuario FROM mae_usuario WHERE id_usuario = @u AND habilitado = 'S'")).recordset[0];
        if (!destino) throw error('Usuario no encontrado o deshabilitado.', 404);

        // Si ya había un envío pendiente para este rol (a otra persona u a la misma), queda anulado: solo rige el último.
        await pool.request().input('id', sql.Int, Number(id)).input('rol', sql.VarChar(10), rol)
            .query(`UPDATE ${TABLA_ASIG} SET estado = 'ANULADA', fecha_resuelta = GETDATE() WHERE id_puesta_marcha = @id AND rol = @rol AND estado = 'PENDIENTE'`);
        await pool.request()
            .input('pm', sql.Int, Number(id)).input('rol', sql.VarChar(10), rol)
            .input('dest', sql.Numeric(10, 0), idDestino).input('envia', sql.Numeric(10, 0), Number(usuario.id))
            .query(`INSERT INTO ${TABLA_ASIG} (id_puesta_marcha, rol, id_usuario_destino, id_usuario_envia) VALUES (@pm, @rol, @dest, @envia)`);

        await notificar(idDestino, 'Firma pendiente: puesta en marcha',
            `${texto(usuario.name, 150) || 'Alguien'} le envió la puesta en marcha de ${p.codigo_equipo || p.nombre_equipo} para que la firme por ${NOMBRE_AREA[rol]}.`,
            Number(id));
        return this.obtener(id, usuario);
    },

    /** Puestas en marcha que le enviaron a firmar a esta persona y siguen pendientes. */
    async misFirmasPendientes(usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        if (!(await hayTablaAsignacion(pool))) return [];
        const r = await pool.request().input('u', sql.Numeric(10, 0), Number(usuario.id)).query(`
            SELECT p.id_puesta_marcha, p.codigo_equipo, p.nombre_equipo, p.nombre_crea, a.rol, a.fecha_creacion
            FROM ${TABLA_ASIG} a JOIN ${TABLA} p ON p.id_puesta_marcha = a.id_puesta_marcha
            WHERE a.id_usuario_destino = @u AND a.estado = 'PENDIENTE' AND p.estado = 'PENDIENTE_FIRMA'
            ORDER BY a.fecha_creacion DESC`);
        return r.recordset;
    },

    /**
     * Escribe la línea de la puesta en marcha en el historial del equipo. Si falla, la deja marcada como pendiente
     * (en_historial = 0) y se vuelve a intentar la próxima vez que alguien abra la puesta en marcha.
     */
    async _escribirHistorial(pool, p, usuario) {
        try {
            const linea = lineaHistorial(p, await adjuntosDe(pool, p.id_puesta_marcha));
            await equipoService.updateEquipo(Number(p.id_equipo), { observacion_agregada: linea }, Number(usuario.id));
            await pool.request().input('id', sql.Int, p.id_puesta_marcha).query(`UPDATE ${TABLA} SET en_historial = 1 WHERE id_puesta_marcha = @id`);
            return true;
        } catch (e) {
            await pool.request().input('id', sql.Int, p.id_puesta_marcha).query(`UPDATE ${TABLA} SET en_historial = 0 WHERE id_puesta_marcha = @id`);
            logger.error(`Puesta en marcha ${p.id_puesta_marcha} aprobada, pero no se pudo escribir en el historial del equipo:`, e);
            return false;
        }
    },

    /**
     * La vigencia nace con la Puesta en Marcha (definido por Gestión de Calidad). Al aprobarse:
     *   · Mantención anual / Contrastación semestral: se cuenta desde la fecha de la puesta en marcha (12 / 6 meses).
     *   · Calibración anual de patrón: desde la fecha del informe de calibración del proveedor (12 meses).
     *   · Verificación trimestral de T°: la fija la Verificación de Temperatura firmada después (3 meses).
     *   · Sin vencimiento: no hay fecha.
     * Solo para los equipos creados en la app (pendientes de su primera puesta en marcha) o cuando se informa la fecha
     * de calibración; los equipos anteriores a la app conservan sus fechas. El estado (Operativo / Fuera de Servicio)
     * se sigue decidiendo en el inventario.
     */
    async _aplicarVigencia(pool, p, usuario) {
        const ctl = await columnasControlEquipo(pool);
        const eq = (await pool.request().input('id', sql.Int, Number(p.id_equipo)).query(`
            SELECT nombre, Estado${ctl.modalidad ? ', modalidad_control' : ''}${ctl.pendiente ? ', CAST(ISNULL(pendiente_pm, 0) AS BIT) AS pendiente_pm' : ''}
            FROM mae_equipo WHERE id_equipo = @id`)).recordset[0];
        if (!eq) return;
        const modalidad = eq.modalidad_control || resolverModalidad(eq.nombre);
        const pendiente = !!eq.pendiente_pm;
        // Fuera de Servicio por su Puesta en Marcha (también los que regularizó el saneamiento): con el visto bueno de
        // Gestión de Calidad, y si funciona, queda Operativo.
        const fueraDeServicio = /fuera de servicio/i.test(eq.Estado || '');
        let base = null;
        if (modalidad === 'CALIBRACION_ANUAL' && esFecha(p.fecha_calibracion)) base = p.fecha_calibracion;
        // La recepción por traspaso no reinicia las fechas: el equipo conserva su control.
        else if (pendiente && p.tipo !== 'ASIGNACION' && (modalidad === 'MANTENCION_ANUAL' || modalidad === 'CONTRASTACION_SEMESTRAL')) base = p.fecha;
        const siguiente = base ? calcularSiguiente(base, modalidad) : null;
        if (!pendiente && !siguiente && !fueraDeServicio) return;
        const payload = {};
        if (siguiente) {
            payload.ultima_verificacion = base;
            payload.siguiente_verificacion = siguiente;
            // updateEquipo no acepta una vigencia ya vencida: en ese caso solo se mueve la siguiente revisión.
            if (siguiente >= hoyYmd()) payload.vigencia = siguiente;
        }
        if (pendiente) payload.pendiente_pm = false;
        // Sin Puesta en Marcha aprobada el equipo estaba Fuera de Servicio: con el visto bueno y funcionando, queda Operativo.
        if ((pendiente || fueraDeServicio) && p.funcionamiento === 'OPERATIVO') { payload.estado_equipo = 'Operativo'; payload.estado = 'Activo'; }
        if (!Object.keys(payload).length) return;
        await equipoService.updateEquipo(Number(p.id_equipo), payload, Number(usuario.id));
    },

    /**
     * Con las dos firmas: queda aprobada, entra al historial del equipo y, si corresponde, fija su vigencia. Si el equipo
     * estaba pendiente de su Puesta en Marcha (Fuera de Servicio) y funciona, queda Operativo.
     */
    async _aprobar(pool, p, usuario) {
        const marca = await pool.request().input('id', sql.Int, p.id_puesta_marcha).query(
            `UPDATE ${TABLA} SET estado = 'APROBADA', en_historial = 1, fecha_modificacion = GETDATE()
             WHERE id_puesta_marcha = @id AND estado = 'PENDIENTE_FIRMA' AND en_historial = 0`);
        if (!marca.rowsAffected[0]) return false;
        await this._escribirHistorial(pool, p, usuario);
        try {
            await this._aplicarVigencia(pool, p, usuario);
        } catch (e) {
            logger.error(`Puesta en marcha ${p.id_puesta_marcha} aprobada, pero no se pudo fijar la vigencia del equipo:`, e);
        }
        // El formulario OI-FoGe-42 firmado queda también en el Archivo de Fichas de Gestión de Calidad, como las demás fichas.
        try {
            const eq = (await pool.request().input('id', sql.Int, Number(p.id_equipo)).query('SELECT id_equipo, codigo, nombre, sede FROM mae_equipo WHERE id_equipo = @id')).recordset[0]
                || { id_equipo: p.id_equipo, codigo: p.codigo_equipo, nombre: p.nombre_equipo, sede: p.sede };
            const pdf = await this.pdf(p.id_puesta_marcha, usuario);
            const firmante = (rolArea) => {
                const c = rolArea === 'TECNICA' ? 'tecnica' : 'calidad';
                return {
                    rol: rolArea === p.area_realiza ? 'REALIZA' : 'VALIDA', tipo_firmante: 'USUARIO', id_firmante: Number(p[`id_usuario_${c}`]) || null,
                    nombre_firmante: p[`nombre_${c}`] || null, cargo: NOMBRE_AREA[rolArea], modo: 'EN_EL_MOMENTO', id_firma: null,
                };
            };
            await gcDocumentosService.guardarFichaEquipo({
                tipo: 'recepcion', equipo: eq, anio: Number(String(p.fecha).slice(0, 4)), ...pdf,
                datos: { origen: 'PUESTA_EN_MARCHA', id_puesta_marcha: p.id_puesta_marcha, tipo: p.tipo, fecha: p.fecha },
                usuario, firmas: [firmante(p.area_realiza), firmante(p.area_realiza === 'TECNICA' ? 'CALIDAD' : 'TECNICA')],
            });
        } catch (e) {
            logger.error(`Puesta en marcha ${p.id_puesta_marcha} aprobada, pero no se pudo guardar en el Archivo de Fichas:`, e);
        }
        return true;
    },

    async anular(id, motivo, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        if (p.estado === 'APROBADA') throw error('Una puesta en marcha aprobada ya está en el historial del equipo y no se puede anular.', 409);
        if (p.estado === 'ANULADA') throw error('Ya está anulada.', 409);
        if (p.estado === 'RECHAZADA' && esSecuencial(p)) throw error('Esta puesta en marcha rechazada ya fue reemplazada por otra: queda como historial.', 409);
        // La retira quien la creó (o Gestión de Calidad, que lleva el control documental, e Informática).
        if (!esCreador(p, usuario) && !(await esInformatica(pool, usuario?.id)) && !(await puedeEditar(pool, usuario))) {
            throw error('Solo quien creó la puesta en marcha puede anularla.', 403);
        }
        const m = texto(motivo, 300);
        if (!m) throw error('Indique la observación de la anulación: es obligatoria y queda en el registro.');
        const upd = await pool.request().input('id', sql.Int, Number(id)).input('m', sql.NVarChar(300), m)
            .query(`UPDATE ${TABLA} SET estado = 'ANULADA', motivo_anulacion = @m, fecha_modificacion = GETDATE()
                    WHERE id_puesta_marcha = @id AND estado IN ('PENDIENTE_FIRMA', 'RECHAZADA', 'POR_RELLENAR')`);
        if (!upd.rowsAffected[0]) throw error('La puesta en marcha cambió mientras la anulaba; ábrala de nuevo.', 409);
        logger.info(`Puesta en marcha ${id} anulada por ${usuario?.id}`);
        auditar(usuario, 'ANULACION', p, `Anulada: ${m}`);
        await registrarEvento(pool, id, 'ANULACION', { usuario, observacion: m });
        avisarArea(otraArea(p.area_realiza), 'Puesta en marcha anulada',
            `${texto(usuario?.name, 150) || 'Alguien'} anuló la puesta en marcha de ${nombreEquipo(p)}: ${m}`, Number(id), usuario?.id);
        return this.obtener(id, usuario);
    },

    /**
     * Rechazo del área que debe aprobar, con observación obligatoria. No toca el historial del equipo: vuelve a quien la
     * creó, que corrige la misma y la reenvía. Queda en el registro de la puesta en marcha.
     */
    async rechazar(id, observacion, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        if (p.estado !== 'PENDIENTE_FIRMA') throw error('Solo se puede rechazar una puesta en marcha pendiente de aprobación.', 409);
        const aprueba = otraArea(p.area_realiza);
        const areas = await areasDe(pool, usuario);
        if (!areas[aprueba]) throw error(`La rechaza el área que debe aprobarla: ${NOMBRE_AREA[aprueba]}.`, 403);
        if (p[`firma_${aprueba === 'TECNICA' ? 'tecnica' : 'calidad'}`]) throw error(`${NOMBRE_AREA[aprueba]} ya la firmó: no se puede rechazar.`, 409);
        if (esCreador(p, usuario) && !(await esInformatica(pool, usuario.id))) throw error('No puede rechazar una puesta en marcha que usted creó.', 403);
        // Por entrega, Gestión de Calidad revisa recién cuando firmó el Área Técnica.
        if (esSecuencial(p) && !p.firma_tecnica) throw error('Primero firma el Área Técnica; después Gestión de Calidad la aprueba o la rechaza.', 409);
        const obs = texto(observacion, 1000);
        if (!obs) throw error('Escriba la observación del rechazo: es obligatoria.');
        const upd = await pool.request().input('id', sql.Int, Number(id))
            .query(`UPDATE ${TABLA} SET estado = 'RECHAZADA', fecha_modificacion = GETDATE() WHERE id_puesta_marcha = @id AND estado = 'PENDIENTE_FIRMA'`);
        if (!upd.rowsAffected[0]) throw error('La puesta en marcha cambió mientras la rechazaba; ábrala de nuevo.', 409);
        auditar(usuario, 'RECHAZO', p, `Rechazada por ${NOMBRE_AREA[aprueba]}: ${obs}`);
        await registrarEvento(pool, id, 'RECHAZO', { area: aprueba, usuario, observacion: obs });
        // Por entrega: la rechazada queda como historial y se crea otra para corregirla (el equipo sigue Fuera de Servicio).
        if (esSecuencial(p)) {
            await this._reemplazarRechazada(pool, p, obs, usuario);
            return this.obtener(id, usuario);
        }
        if (p.id_usuario_crea) {
            await notificar(Number(p.id_usuario_crea), 'Puesta en marcha rechazada',
                `${texto(usuario.name, 150) || 'Alguien'} (${NOMBRE_AREA[aprueba]}) rechazó la puesta en marcha de ${nombreEquipo(p)}: ${obs}. Corríjala y reenvíela.`, Number(id));
        }
        return this.obtener(id, usuario);
    },

    /**
     * Gestión de Calidad rechazó la puesta en marcha de una entrega: se crea una nueva, por rellenar, para el mismo equipo y
     * el mismo muestreador, que muestra el motivo del rechazo. El ciclo vuelve a empezar (rellenar → firma del Área Técnica →
     * visto bueno de Gestión de Calidad). El equipo sigue Fuera de Servicio y el Área Técnica recibe el aviso con el motivo.
     */
    async _reemplazarRechazada(pool, p, motivo, usuario) {
        const conMuestreador = await hayColumnaMuestreador(pool);
        const r = await pool.request()
            .input('eq', sql.Numeric(10, 0), Number(p.id_equipo))
            .input('cod', sql.VarChar(100), texto(p.codigo_equipo, 100))
            .input('nom', sql.NVarChar(200), texto(p.nombre_equipo, 200))
            .input('sede', sql.VarChar(10), texto(p.sede, 10) || null)
            .input('fecha', sql.Date, hoyYmd())
            .input('u', sql.Numeric(10, 0), Number(p.id_usuario_crea || usuario.id))
            .input('un', sql.NVarChar(150), texto(p.nombre_crea || usuario.name, 150) || null)
            .input('mn', sql.NVarChar(150), texto(p.nombre_muestreador, 150) || null)
            .input('mi', sql.Numeric(10, 0), p.id_muestreador ? Number(p.id_muestreador) : null)
            .input('ff', sql.Int, p.id_ficha_firma ? Number(p.id_ficha_firma) : null)
            .query(`INSERT INTO ${TABLA} (id_equipo, codigo_equipo, nombre_equipo, sede, tipo, fecha, area_realiza, estado_recepcion, funcionamiento,
                        observacion, estado, id_usuario_crea, nombre_crea${conMuestreador ? ', nombre_muestreador, id_muestreador, id_ficha_firma' : ''})
                    OUTPUT INSERTED.id_puesta_marcha
                    VALUES (@eq, @cod, @nom, @sede, 'ASIGNACION', @fecha, 'TECNICA', '', '', '', 'POR_RELLENAR', @u, @un${conMuestreador ? ', @mn, @mi, @ff' : ''})`);
        const nueva = r.recordset[0].id_puesta_marcha;
        const quien = texto(usuario.name, 150) || 'Gestión de Calidad';
        await registrarEvento(pool, nueva, 'CREADA', {
            area: 'TECNICA', usuario,
            observacion: `Nueva puesta en marcha por el rechazo de la puesta en marcha N° ${p.id_puesta_marcha}${p.id_ficha_firma ? ` (ficha de entrega N° ${p.id_ficha_firma})` : ''}. Pendiente de rellenar.`,
        });
        await registrarEvento(pool, nueva, 'RECHAZO_PREV', { area: 'CALIDAD', usuario, observacion: motivo });
        await registrarEvento(pool, p.id_puesta_marcha, 'REEMPLAZADA', { area: 'CALIDAD', usuario, observacion: `Reemplazada por la puesta en marcha N° ${nueva}, para corregirla.` });
        auditar(usuario, 'CREACION', { id_puesta_marcha: nueva, codigo_equipo: p.codigo_equipo }, `Puesta en marcha creada por el rechazo de la N° ${p.id_puesta_marcha}`);
        // El equipo sigue Fuera de Servicio y pendiente de su Puesta en Marcha.
        await equipoService.updateEquipo(Number(p.id_equipo), { pendiente_pm: true, estado_equipo: 'Fuera de Servicio', estado: 'Inactivo' }, Number(usuario.id));
        avisarArea('TECNICA', 'Puesta en marcha rechazada',
            `${quien} (Gestión de Calidad) rechazó la puesta en marcha de ${nombreEquipo(p)}: ${motivo}. Se creó la N° ${nueva} para corregirla: la rellena ${p.nombre_muestreador || 'el muestreador'} en ADL SAMPLING o, si no puede, el Área Técnica. El equipo sigue Fuera de Servicio.`,
            Number(nueva), usuario.id);
        logger.info(`Puesta en marcha ${p.id_puesta_marcha} rechazada por Gestión de Calidad: reemplazada por la ${nueva}.`);
        return nueva;
    },

    /**
     * Quien la creó corrige la puesta en marcha rechazada (los mismos campos que la edición) y la reenvía: vuelve a
     * Pendiente y el área que aprueba recibe otra vez el aviso. Es la misma puesta en marcha, no una nueva.
     * body: los campos que cambian (opcional) y `comentario` (opcional: qué se corrigió).
     */
    async reenviar(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        if (p.estado !== 'RECHAZADA') throw error('Solo se reenvía una puesta en marcha rechazada.', 409);
        if (esSecuencial(p)) throw error('La puesta en marcha de una entrega rechazada no se reenvía: se creó una nueva para corregirla.', 409);
        if (!esCreador(p, usuario) && !(await esInformatica(pool, usuario?.id))) throw error('La corrige y reenvía quien la creó.', 403);
        const { antes, despues } = await this._cambios(pool, p, body);
        const comentario = texto(body.comentario, 1000);
        if (Object.keys(despues).length) {
            await this._aplicarCambios(pool, id, despues);
            auditar(usuario, 'EDICION', p, `Corregida tras el rechazo (${Object.keys(despues).join(', ')})`, antes, despues);
        }
        if (Object.keys(despues).length || comentario) {
            const campos = Object.keys(despues).map((k) => CAMPOS_EDITABLES[k] || k).join(', ');
            await registrarEvento(pool, id, 'CORRECCION', {
                area: p.area_realiza, usuario,
                observacion: [campos ? `Corrigió: ${campos}.` : '', comentario].filter(Boolean).join(' '),
            });
        }
        const upd = await pool.request().input('id', sql.Int, Number(id))
            .query(`UPDATE ${TABLA} SET estado = 'PENDIENTE_FIRMA', fecha_modificacion = GETDATE() WHERE id_puesta_marcha = @id AND estado = 'RECHAZADA'`);
        if (!upd.rowsAffected[0]) throw error('La puesta en marcha cambió mientras la reenviaba; ábrala de nuevo.', 409);
        await registrarEvento(pool, id, 'REENVIO', { area: p.area_realiza, usuario });
        avisarArea(otraArea(p.area_realiza), 'Puesta en marcha corregida, por aprobar',
            `${texto(usuario.name, 150) || 'Alguien'} corrigió y reenvió la puesta en marcha de ${nombreEquipo(p)}. Le corresponde aprobarla o rechazarla a ${NOMBRE_AREA[otraArea(p.area_realiza)]}.`,
            Number(id), usuario.id);
        return this.obtener(id, usuario);
    },

    /**
     * Documentos que se adjuntan después (el proveedor demora). Ya aprobada, solo Gestión de Calidad adjunta; el documento
     * con su observación complementa la línea de la puesta en marcha en el historial del equipo.
     */
    async adjuntar(id, { documento, archivo, observacion }, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        const descartar = () => { if (archivo?.path) fs.unlink(archivo.path, () => {}); };
        const sinPermiso = await motivoSinDocumentos(pool, p, usuario);
        if (sinPermiso) { descartar(); throw error(sinPermiso, p.estado === 'ANULADA' ? 409 : 403); }
        const doc = texto(documento, 200);
        if (!doc) { descartar(); throw error('Indique qué documento es.'); }
        if (!archivo) throw error('Seleccione el archivo.');
        const obs = texto(observacion, 500);
        const conObs = await hayColumnaObsAdjunto(pool);
        await pool.request()
            .input('id', sql.Int, Number(id))
            .input('doc', sql.NVarChar(200), doc)
            .input('nom', sql.NVarChar(260), texto(archivo.originalname, 260))
            .input('ruta', sql.NVarChar(500), archivo.filename)
            .input('u', sql.Numeric(10, 0), Number(usuario.id))
            .input('un', sql.NVarChar(150), texto(usuario.name, 150) || null)
            .input('obs', sql.NVarChar(500), obs || null)
            .query(`INSERT INTO ${TABLA_ADJ} (id_puesta_marcha, documento, archivo_nombre, archivo_ruta, id_usuario, nombre_usuario${conObs ? ', observacion' : ''})
                    VALUES (@id, @doc, @nom, @ruta, @u, @un${conObs ? ', @obs' : ''})`);
        auditar(usuario, 'ADJUNTO', p, `Documento adjuntado: ${doc}${obs ? ` (${obs})` : ''}`);
        // Aprobada y ya en el historial: el documento complementa el evento (lo que ven los auditores).
        if (p.estado === 'APROBADA' && p.en_historial) {
            try {
                await equipoService.updateEquipo(Number(p.id_equipo), { observacion_agregada: lineaComplemento(p, doc, obs) }, Number(usuario.id));
            } catch (e) {
                logger.error(`No se pudo complementar el historial con el documento de la puesta en marcha ${id}:`, e);
            }
        }
        return this.obtener(id, usuario);
    },

    async eliminarAdjunto(idAdjunto, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const a = (await pool.request().input('a', sql.Int, Number(idAdjunto)).query(`SELECT id_puesta_marcha, documento, archivo_ruta FROM ${TABLA_ADJ} WHERE id_adjunto = @a`)).recordset[0];
        if (!a) throw error('Documento no encontrado.', 404);
        const p = await cargar(pool, a.id_puesta_marcha);
        const sinPermiso = await motivoSinDocumentos(pool, p, usuario);
        if (sinPermiso) throw error(sinPermiso, p.estado === 'ANULADA' ? 409 : 403);
        await pool.request().input('a', sql.Int, Number(idAdjunto)).query(`DELETE FROM ${TABLA_ADJ} WHERE id_adjunto = @a`);
        fs.unlink(path.join(carpetaAdjuntos, path.basename(a.archivo_ruta)), () => {});
        auditar(usuario, 'ADJUNTO_ELIMINADO', p, `Documento quitado: ${a.documento}`);
        return this.obtener(a.id_puesta_marcha, usuario);
    },

    /**
     * Edición de una puesta en marcha (también ya aprobada): solo Gestión de Calidad, que lleva el control documental.
     * Lo que cambia queda en el registro interno con el valor anterior y el nuevo; no se reescribe el historial del equipo.
     */
    async editar(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        if (p.estado === 'ANULADA') throw error('La puesta en marcha está anulada.', 409);
        if (p.estado === 'POR_RELLENAR') throw error('La puesta en marcha aún no se rellena: use «Rellenar».', 409);
        await exigirCalidad(pool, usuario, 'editar una puesta en marcha');
        const motivo = texto(body.motivo, 300);
        if (!motivo) throw error('Indique el motivo del cambio: queda en el registro interno.');
        const { antes, despues } = await this._cambios(pool, p, body);
        if (!Object.keys(despues).length) return this.obtener(id, usuario);
        await this._aplicarCambios(pool, id, despues);
        auditar(usuario, 'EDICION', p, `Editada (${Object.keys(despues).join(', ')}). Motivo: ${motivo}`, antes, { ...despues, motivo });
        return this.obtener(id, usuario);
    },

    /** Lo que cambia respecto de lo guardado (valida cada campo): { antes, despues }. */
    async _cambios(pool, p, body = {}) {
        const nuevo = {};
        if (body.fecha !== undefined) {
            if (!esFecha(body.fecha) || body.fecha > hoyYmd()) throw error('La fecha no es válida.');
            nuevo.fecha = body.fecha;
        }
        if (body.estado_recepcion !== undefined) {
            if (!['CUMPLE', 'NO_CUMPLE'].includes(body.estado_recepcion)) throw error('Estado de recepción no válido.');
            nuevo.estado_recepcion = body.estado_recepcion;
        }
        if (body.funcionamiento !== undefined) {
            if (!['OPERATIVO', 'NO_OPERATIVO'].includes(body.funcionamiento)) throw error('Funcionamiento no válido.');
            nuevo.funcionamiento = body.funcionamiento;
        }
        if (body.patron_referencia !== undefined) nuevo.patron_referencia = texto(body.patron_referencia, 300) || null;
        if (body.observacion !== undefined) {
            nuevo.observacion = texto(body.observacion, 1500);
            if (!nuevo.observacion) throw error('La observación no puede quedar vacía.');
        }
        const conItems = await hayColumnasItems(pool);
        if (conItems && body.items !== undefined) nuevo.items = JSON.stringify(itemsValidos(body.items));
        if (conItems && body.otros !== undefined) nuevo.otros = texto(body.otros, 300) || null;

        const antes = {};
        const despues = {};
        for (const [k, v] of Object.entries(nuevo)) {
            const previo = p[k] === undefined ? null : p[k];
            if (String(previo ?? '') !== String(v ?? '')) { antes[k] = previo; despues[k] = v; }
        }
        return { antes, despues };
    },

    async _aplicarCambios(pool, id, despues) {
        const req = pool.request().input('id', sql.Int, Number(id));
        const sets = [];
        const TIPOS_SQL = {
            fecha: sql.Date, estado_recepcion: sql.VarChar(10), funcionamiento: sql.VarChar(12), patron_referencia: sql.NVarChar(300),
            observacion: sql.NVarChar(1500), items: sql.NVarChar(1000), otros: sql.NVarChar(300),
        };
        for (const [k, v] of Object.entries(despues)) { req.input(k, TIPOS_SQL[k], v); sets.push(`${k} = @${k}`); }
        await req.query(`UPDATE ${TABLA} SET ${sets.join(', ')}, fecha_modificacion = GETDATE() WHERE id_puesta_marcha = @id`);
    },

    /** Registro interno de uso de una puesta en marcha (quién hizo qué y cuándo): solo para Gestión de Calidad. */
    async registroInterno(id, usuario) {
        const pool = await getConnection();
        await exigirCalidad(pool, usuario, 'ver el registro interno');
        const r = await pool.request().input('id', sql.NVarChar(100), String(Number(id))).query(`
            SELECT TOP 100 a.fecha_registro, a.evento_tipo, a.descripcion_humana, a.datos_anteriores, a.datos_nuevos, u.usuario AS nombre_usuario
            FROM App_Audit_Log a LEFT JOIN mae_usuario u ON u.id_usuario = a.usuario_id
            WHERE a.entidad_nombre = 'mae_puesta_marcha' AND a.entidad_id = @id
            ORDER BY a.fecha_registro DESC`);
        return r.recordset;
    },

    /** Quién puede firmar: las áreas de quien mira y los muestreadores con competencias (firman por Medio Ambiente). */
    async firmantes(usuario) {
        const pool = await getConnection();
        const r = await pool.request().query(`
            SELECT m.id_muestreador, m.nombre_muestreador,
                   CASE WHEN m.firma_muestreador LIKE 'data:image%' THEN 1 ELSE 0 END AS firma_legacy
            FROM mae_muestreador m
            WHERE ISNULL(m.habilitado, 'S') = 'S'
              AND EXISTS (SELECT 1 FROM mae_muestreador_competencia mc WHERE mc.id_muestreador = m.id_muestreador)
            ORDER BY m.nombre_muestreador`);
        const muestreadores = [];
        for (const m of r.recordset) {
            const registrada = !!m.firma_legacy || !!(await firmaDigitalService.vigente('MUESTREADOR', m.id_muestreador).catch(() => null));
            muestreadores.push({ id_muestreador: m.id_muestreador, nombre: m.nombre_muestreador, firma_registrada: registrada });
        }
        return { areas: await areasDe(pool, usuario), muestreadores };
    },

    /** Equipos que sirven de patrón o referencia: termómetros patrón, molinetes y muestreadores automáticos. */
    async patronesReferencia() {
        const pool = await getConnection();
        const r = await pool.request().query(`
            SELECT id_equipo, codigo, nombre, tipoequipo, sede FROM mae_equipo
            WHERE tipoequipo IN ('Termometro patrón', 'Molinete')
              AND ISNULL(Estado, '') NOT LIKE '%baja%'
            ORDER BY tipoequipo, codigo`);
        return r.recordset;
    },

    async archivoAdjunto(idAdjunto) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const a = (await pool.request().input('a', sql.Int, Number(idAdjunto)).query(`SELECT archivo_nombre, archivo_ruta FROM ${TABLA_ADJ} WHERE id_adjunto = @a`)).recordset[0];
        if (!a) throw error('Documento no encontrado.', 404);
        const ruta = path.join(carpetaAdjuntos, path.basename(a.archivo_ruta));
        if (!fs.existsSync(ruta)) throw error('El archivo ya no está en el servidor.', 404);
        return { ruta, nombre: a.archivo_nombre };
    },

    /**
     * El formulario OI-FoGe-42 de esta puesta en marcha, con las firmas que ya tiene. Aprobada: el PDF que se guardó
     * en el Archivo al aprobarla, para que no cambie si después se actualiza el encabezado en Revisión documental;
     * si no hay copia (aprobadas antes del archivo), se arma con el encabezado que regía el día en que se aprobó.
     */
    async pdf(id, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        let fechaEncabezado = null;
        if (p.estado === 'APROBADA') {
            const guardado = await gcDocumentosService.pdfDeOrigen('PUESTA_EN_MARCHA', 'id_puesta_marcha', p.id_puesta_marcha).catch(() => null);
            if (guardado) return guardado;
            const firmas = [p.fecha_firma_tecnica, p.fecha_firma_calidad].filter(Boolean).map((f) => new Date(f).toISOString().slice(0, 10)).sort();
            fechaEncabezado = firmas.at(-1) || null;
        }
        const eq = (await pool.request().input('id', sql.Int, Number(p.id_equipo)).query('SELECT codigo, nombre, marca, modelo, n_serie FROM mae_equipo WHERE id_equipo = @id')).recordset[0] || {};
        return fichasEquipoService.recepcionPdf(cuerpoPdf({ ...p, items: leerItems(p.items) }, eq), usuario, { fechaEncabezado });
    },

    /**
     * El formulario OI-FoGe-42 con sus documentos asociados anexados detrás, en un solo PDF (primero la ficha y luego
     * cada adjunto). Es lo que se ve en el panel de la derecha y lo que se descarga. El PDF que se archiva al aprobar
     * (`pdf`) sigue siendo solo el formulario firmado: los adjuntos pueden cambiar después y no deben alterar esa copia.
     */
    async pdfConAdjuntos(id, usuario) {
        const base = await this.pdf(id, usuario);
        const pool = await getConnection();
        const adj = (await pool.request().input('id', sql.Int, Number(id)).query(
            `SELECT documento, archivo_nombre, archivo_ruta FROM ${TABLA_ADJ} WHERE id_puesta_marcha = @id ORDER BY fecha, id_adjunto`)).recordset;
        if (!adj.length) return base;
        const adjuntos = adj.map((a) => ({
            ruta: path.join(carpetaAdjuntos, path.basename(a.archivo_ruta)),
            extension: path.extname(a.archivo_ruta) || path.extname(a.archivo_nombre || ''),
            titulo: a.documento || a.archivo_nombre,
        }));
        const buffer = await unirFichaConAdjuntos(base.buffer, adjuntos);
        return { buffer, nombre: base.nombre };
    },

    /**
     * Vista previa del OI-FoGe-42 mientras se llena una puesta en marcha nueva (no se guarda nada). Lo que falta queda
     * en blanco, como en el formulario impreso.
     */
    async vistaPrevia(body = {}, usuario) {
        const pool = await getConnection();
        const idEquipo = Number(body.id_equipo);
        const eq = idEquipo > 0
            ? (await pool.request().input('id', sql.Int, idEquipo).query('SELECT codigo, nombre, marca, modelo, n_serie FROM mae_equipo WHERE id_equipo = @id')).recordset[0] || {}
            : {};
        const rec = ['CUMPLE', 'NO_CUMPLE'].includes(body.estado_recepcion) ? body.estado_recepcion : '';
        const borrador = {
            tipo: TIPOS.includes(body.tipo) ? body.tipo : 'EQUIPO_NUEVO',
            fecha: esFecha(body.fecha) ? body.fecha : '',
            estado_recepcion: rec,
            funcionamiento: funcionamientoDe(rec, body.funcionamiento),
            patron_referencia: texto(body.patron_referencia, 300),
            observacion: texto(body.observacion, 1500),
            verificacion_tipo: ['TEMPERATURA', 'CAUDAL'].includes(body.verificacion_tipo) ? body.verificacion_tipo : null,
            items: itemsValidos(body.items),
            otros: texto(body.otros, 300),
        };
        // Sin código ni nombre el formulario no se puede generar: se muestra en blanco con un guion.
        const datos = cuerpoPdf(borrador, eq);
        if (!datos.codigo && !datos.nombre) datos.nombre = '—';
        return fichasEquipoService.recepcionPdf(datos, usuario);
    },

    /**
     * Vista previa del OI-FoGe-42 mientras se edita una puesta en marcha guardada: el formulario como quedaría
     * (con el logo, el encabezado y las firmas que ya tiene) con los cambios aplicados. No guarda nada.
     */
    async vistaPreviaEdicion(id, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const p = await cargar(pool, id);
        const eq = (await pool.request().input('id', sql.Int, Number(p.id_equipo)).query('SELECT codigo, nombre, marca, modelo, n_serie FROM mae_equipo WHERE id_equipo = @id')).recordset[0] || {};
        const editado = { ...p, items: leerItems(p.items) };
        if (esFecha(body.fecha)) editado.fecha = body.fecha;
        if (['CUMPLE', 'NO_CUMPLE'].includes(body.estado_recepcion)) editado.estado_recepcion = body.estado_recepcion;
        if (['OPERATIVO', 'NO_OPERATIVO'].includes(body.funcionamiento)) editado.funcionamiento = body.funcionamiento;
        if (body.patron_referencia !== undefined) editado.patron_referencia = texto(body.patron_referencia, 300);
        if (body.observacion !== undefined) editado.observacion = texto(body.observacion, 1500);
        if (body.items !== undefined) editado.items = itemsValidos(body.items);
        if (body.otros !== undefined) editado.otros = texto(body.otros, 300);
        return fichasEquipoService.recepcionPdf(cuerpoPdf(editado, eq), usuario);
    },
};

export default puestaMarchaService;
