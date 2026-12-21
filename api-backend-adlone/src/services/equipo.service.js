import { getConnection } from '../config/database.js';
import sql from 'mssql';
import { validarCodigoTipoNuevo, partesCodigo } from '../utils/codigoEquipo.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';
import logger from '../utils/logger.js';
import { ordenarObservacion } from '../utils/observacionEquipo.js';
import { normalizarEstadoEquipo, ESTADOS_EQUIPO, bajaCumplida, lineaBajaAutomatica } from '../utils/estadoEquipo.js';
import { condicionAlcance } from '../utils/alcanceEquipos.js';

// Con la «Fecha Dado de Baja» ya cumplida (hoy o antes) el equipo queda Dado de Baja, diga lo que diga el
// formulario. Si recién pasa a baja, la observación lo deja anotado. Para reactivarlo hay que borrar esa fecha.
const aplicarBajaPorFecha = (data, current = null) => {
    const fechaBaja = Object.prototype.hasOwnProperty.call(data, 'fecha_baja') ? data.fecha_baja : current?.fecha_baja;
    if (!bajaCumplida(fechaBaja)) return;
    const yaEstaba = normalizarEstadoEquipo(current?.Estado) === 'Dado de Baja';
    data.estado_equipo = 'Dado de Baja';
    data.estado = 'Inactivo';
    if (current && !yaEstaba) {
        data.observacion_agregada = [String(data.observacion_agregada ?? '').trim(), lineaBajaAutomatica(fechaBaja)].filter(Boolean).join('\n');
    }
};
import { resolverModalidad, familiaDeEquipo, MODALIDADES, FAMILIAS } from '../utils/reglasControlEquipo.js';
import { excluirSinVencimiento } from '../utils/sinVencimientoSql.js';
import { hayColumnaHabilitaVerifTemp, requiereHabilitacion } from '../utils/habilitacionVerifTemp.js';
import auditService from './audit.service.js';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { visibilidadParaGuardar } from '../utils/visibilidadMuestreador.js';
import { SQL_PUESTA_ABIERTA } from '../utils/puestaMarchaAbierta.js';
import { fijoSegunTipo, esTipoFijo, hayFijoEnCatalogo } from '../utils/equipoFijo.js';

// Valor unitario del equipo: vacío, «-» o algo que no es número se guarda como «sin valor» (NULL), no como error.
// Acepta «1.250.000», «1250000,50» o «$ 15.000».
const montoONull = (v) => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    let t = String(v).replace(/[$\s]/g, '');
    if (!t || t === '-') return null;
    if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? n : null;
};

// Un equipo asignado a un muestreador después de que éste ya tenía muestreos agendados debe aparecerle también en esos muestreos (y en la app ADL SAMPLING).
// Se hace sin esperar y sin que un error afecte al guardado del equipo; además un proceso periódico (utils/scheduler.js) cubre cualquier otra vía.
const sincronizarEquiposDeMuestreadores = (ids) => {
    const lista = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (lista.length === 0) return;
    import('./ficha.service.js').then(async (m) => {
        for (const idMuestreador of lista) await m.default.sincronizarEquiposMuestreo({ idMuestreador });
    }).catch((e) => logger.warn('[EQUIPOS] No se pudo actualizar los muestreos con el equipo nuevo:', e.message));
};

// Las columnas documento_* las agrega migrations/003_add_documento_to_equipo.sql.
// Referenciar una columna inexistente no es un filtro que no matchea: rompe la
// compilación del SELECT completo y dejaría Gestión de Equipos en blanco en
// cualquier base donde todavía no se corrió la migración. Por eso se comprueba
// una vez (y se cachea) antes de incluirlas.
let docsColumnsExist = null;
const hasDocsColumns = async (pool) => {
    if (docsColumnsExist !== null) return docsColumnsExist;
    try {
        const r = await pool.request().query(`SELECT
            COL_LENGTH('mae_equipo', 'documento_ruta')           AS equipo,
            COL_LENGTH('mae_equipo_historial', 'documento_ruta') AS historial`);
        const row = r.recordset[0] || {};
        docsColumnsExist = !!row.equipo && !!row.historial;
        if (!docsColumnsExist) logger.warn('Faltan las columnas documento_* — ejecute migrations/003_add_documento_to_equipo.sql para habilitar el documento de mantención');
    } catch (e) {
        logger.warn('No se pudieron verificar las columnas documento_*: ' + e.message);
        docsColumnsExist = false;
    }
    return docsColumnsExist;
};

// Datos del inventario OI-FoGe-21 que mae_equipo no tenía: marca, modelo,
// N° de serie, influencia significativa (Alta/Media/Baja) y su justificación.
// Llegan con migrations/add_equipo_datos_inventario.sql; sin ella todo sigue
// funcionando, solo que estos campos no se leen ni se guardan.
const CAMPOS_INVENTARIO = [
    { campo: 'marca', tipo: () => sql.NVarChar(100), max: 100 },
    { campo: 'modelo', tipo: () => sql.NVarChar(100), max: 100 },
    { campo: 'n_serie', tipo: () => sql.NVarChar(100), max: 100 },
    { campo: 'influencia_significativa', tipo: () => sql.NVarChar(20), max: 20 },
    { campo: 'justificacion_influencia', tipo: () => sql.NVarChar(1000), max: 1000 },
];
// Modalidad de control de fechas (mantención anual / contrastación semestral /
// verificación trimestral / calibración anual / sin vencimiento). Llega con
// migrations/add_modalidad_control_equipo.sql y viaja por el mismo camino que los
// datos de inventario, pero se activa por separado: sin esa migración todo sigue
// igual que antes.
const CAMPO_MODALIDAD = { campo: 'modalidad_control', tipo: () => sql.NVarChar(30), max: 30 };
let invColumnsExist = false;
let modalidadColumnsExist = false;
let CAMPOS_ACTIVOS = []; // los de inventario y/o la modalidad que existen en la BD
let invColumnsRevisadas = 0; // si faltan, se vuelve a revisar (y avisar) cada 5 min

// Alta desde la app (migrations/add_mejoras_calidad_observaciones.sql): un equipo creado en la app nace
// «pendiente de puesta en marcha» (pendiente_pm = 1), Fuera de Servicio y sin vigencia; la vigencia la
// calcula la aprobación de su Puesta en Marcha. `requisitos` guarda (JSON) lo que el equipo requiere.
// Los equipos anteriores a la app (cargados del inventario) no tienen la marca y quedan como estaban.
let altaColumnsExist = false;
let altaColumnsRevisadas = 0;
const hasAltaColumns = async (pool) => {
    if (altaColumnsExist) return true;
    if (Date.now() - altaColumnsRevisadas < 5 * 60 * 1000) return false;
    altaColumnsRevisadas = Date.now();
    try {
        const r = await pool.request().query("SELECT COL_LENGTH('mae_equipo', 'pendiente_pm') AS p, COL_LENGTH('mae_equipo', 'requisitos') AS r");
        altaColumnsExist = !!(r.recordset[0].p && r.recordset[0].r);
        if (!altaColumnsExist) logger.warn('Faltan pendiente_pm / requisitos en equipos — ejecute migrations/add_mejoras_calidad_observaciones.sql');
    } catch (e) {
        logger.warn('No se pudieron verificar las columnas de alta de equipos: ' + e.message);
    }
    return altaColumnsExist;
};
const altaCols = (alias = 'e') => (altaColumnsExist ? `, CAST(ISNULL(${alias}.pendiente_pm, 0) AS BIT) AS pendiente_pm, ${alias}.requisitos` : '');
/** Marca de alta y requisitos de un equipo recién creado o editado (solo si existen las columnas). */
const guardarAlta = async (transaction, id, data) => {
    if (!altaColumnsExist) return;
    const tienePend = Object.prototype.hasOwnProperty.call(data, 'pendiente_pm');
    const tieneReq = Object.prototype.hasOwnProperty.call(data, 'requisitos');
    if (!tienePend && !tieneReq) return;
    const req = new sql.Request(transaction).input('id', sql.Numeric(10, 0), Number(id));
    const sets = [];
    if (tienePend) { req.input('pend', sql.Bit, data.pendiente_pm ? 1 : 0); sets.push('pendiente_pm = @pend'); }
    if (tieneReq) {
        const v = data.requisitos === null || data.requisitos === undefined || data.requisitos === '' ? null
            : (typeof data.requisitos === 'string' ? data.requisitos : JSON.stringify(data.requisitos));
        req.input('req', sql.NVarChar(500), v ? v.slice(0, 500) : null);
        sets.push('requisitos = @req');
    }
    await req.query(`UPDATE mae_equipo SET ${sets.join(', ')} WHERE id_equipo = @id`);
};
/** Un equipo creado en la app nace sin vigencia y Fuera de Servicio hasta su Puesta en Marcha. */
const prepararAltaPendiente = (data) => {
    if (!data.pendiente_pm) return;
    data.estado_equipo = 'Fuera de Servicio';
    data.estado = 'Inactivo';
    data.vigencia = null;
    data.siguiente_verificacion = null;
};

const hasInvColumns = async (pool) => {
    await hasAltaColumns(pool);
    if (invColumnsExist && modalidadColumnsExist) return true;
    if (Date.now() - invColumnsRevisadas < 5 * 60 * 1000) return invColumnsExist || modalidadColumnsExist;
    invColumnsRevisadas = Date.now();
    try {
        const r = await pool.request().query(`SELECT
            COL_LENGTH('mae_equipo', 'justificacion_influencia')           AS equipo,
            COL_LENGTH('mae_equipo_historial', 'justificacion_influencia') AS historial,
            COL_LENGTH('mae_equipo', 'modalidad_control')                  AS mod_equipo,
            COL_LENGTH('mae_equipo_historial', 'modalidad_control')        AS mod_historial`);
        const row = r.recordset[0] || {};
        invColumnsExist = !!row.equipo && !!row.historial;
        modalidadColumnsExist = !!row.mod_equipo && !!row.mod_historial;
        CAMPOS_ACTIVOS = [...(invColumnsExist ? CAMPOS_INVENTARIO : []), ...(modalidadColumnsExist ? [CAMPO_MODALIDAD] : [])];
        if (!invColumnsExist) logger.warn('Faltan marca/modelo/serie/influencia en equipos — ejecute migrations/add_equipo_datos_inventario.sql');
        if (!modalidadColumnsExist) logger.warn('Falta modalidad_control en equipos — ejecute migrations/add_modalidad_control_equipo.sql');
    } catch (e) {
        logger.warn('No se pudieron verificar las columnas de inventario: ' + e.message);
    }
    return invColumnsExist || modalidadColumnsExist;
};
// Fragmentos SQL (vacíos si las columnas no existen).
const invCols = (alias = '') => (CAMPOS_ACTIVOS.length ? ', ' + CAMPOS_ACTIVOS.map((c) => (alias ? `${alias}.${c.campo}` : c.campo)).join(', ') : '');
const invVals = (suf = '') => (CAMPOS_ACTIVOS.length ? ', ' + CAMPOS_ACTIVOS.map((c) => `@${c.campo}${suf}`).join(', ') : '');
const invSet = (suf = '') => (CAMPOS_ACTIVOS.length ? ', ' + CAMPOS_ACTIVOS.map((c) => `${c.campo} = @${c.campo}${suf}`).join(', ') : '');
const textoInv = (c, v) => {
    const t = v === null || v === undefined ? '' : String(v).trim();
    return t ? t.slice(0, c.max) : null;
};
const invInputs = (req, src, suf = '') => {
    for (const c of CAMPOS_ACTIVOS) req.input(`${c.campo}${suf}`, c.tipo(), textoInv(c, src?.[c.campo]));
};
// Modalidad que rige para el equipo según su nombre (ver reglasControlEquipo.js):
// respeta la elegida si es una de las permitidas; si no, la de por defecto. Un nombre
// sin regla conserva lo que ya traía.
const aplicarModalidad = (data, actual = {}) => {
    if (!modalidadColumnsExist) return;
    const nombre = data.nombre ?? actual.nombre;
    const pedida = Object.prototype.hasOwnProperty.call(data, 'modalidad_control') ? data.modalidad_control : actual.modalidad_control;
    const resuelta = resolverModalidad(nombre, pedida);
    if (resuelta) data.modalidad_control = resuelta;
};
// Rama del CASE de vigencia para los complementos (solo si existe la columna).
const sinVencimientoWhen = (alias) => (modalidadColumnsExist ? `WHEN ${alias}.modalidad_control = 'SIN_VENCIMIENTO' THEN 'sin_vencimiento'` : '');

// Helper to parse dates in various formats (ISO, DD/MM/YYYY, Date objects)
const parseSqlDate = (dateVal) => {
    if (!dateVal) return null;
    if (dateVal instanceof Date) return dateVal;

    // Check if it's a string in DD/MM/YYYY format
    if (typeof dateVal === 'string' && dateVal.includes('/')) {
        const parts = dateVal.split('/');
        if (parts.length === 3) {
            const day = parseInt(parts[0], 10);
            const month = parseInt(parts[1], 10) - 1; // JS months are 0-indexed
            const year = parseInt(parts[2], 10);
            const date = new Date(year, month, day);
            if (!isNaN(date.getTime())) return date;
        }
    }

    // Fallback to standard constructor (handles ISO strings)
    const fallbackDate = new Date(dateVal);
    return isNaN(fallbackDate.getTime()) ? null : fallbackDate;
};

// Copia una fila de mae_equipo (con su documento) a mae_equipo_historial bajo
// la etiqueta de versión indicada.
// mae_equipo_historial tiene columnas más angostas que mae_equipo (tienefc,
// visible_muestreador, informe: varchar(1); codigo: 20; nombre y tipoequipo: 50;
// sigla: 10; equipo_asociado: 20) y mae_equipo guarda 'Si'/'No' en los flags.
// Un valor más largo que el tipo declarado rompe el paquete TDS (error 8016).
const flagSN = (v, def) => {
    const t = String(v ?? '').trim().toUpperCase();
    if (!t) return def;
    return (t === 'S' || t === 'SI') ? 'S' : 'N';
};
const clip = (v, n) => (v === null || v === undefined ? v : String(v).substring(0, n));

// Factor de Corrección = Error con el signo invertido (confirmado contra el
// Excel real "Resumen Verificaciones Intermedias T°", donde cada punto trae
// su columna espejo de FC). Se recalcula server-side cada vez que cambia el
// Error correspondiente — no es un campo editable a mano. Si el equipo no
// tiene Factor de Corrección activado (tienefc != 'S'), no corresponde
// guardar ningún valor: queda null.
const calcularFC = (error, tieneFc) => {
    if (tieneFc !== 'S') return null;
    const e = parseFloat(error);
    return Number.isNaN(e) ? null : Number((-e).toFixed(1));
};

const insertHistorialSnapshot = async (transaction, row, version, userId, docsOk) => {
    const req = new sql.Request(transaction);
    req.input('id_equipo', sql.Numeric(10, 0), Number(row.id_equipo));
    req.input('usuario_cambio', sql.Numeric(10, 0), userId);
    req.input('version', sql.VarChar(10), clip(version, 10));
    req.input('codigo', sql.VarChar(20), clip(row.codigo, 20));
    req.input('nombre', sql.VarChar(50), clip(row.nombre, 50));
    req.input('tipoequipo', sql.VarChar(50), clip(row.tipoequipo, 50));
    req.input('sede', sql.VarChar(2), clip(row.sede, 2));
    req.input('fecha_vigencia', sql.Date, row.fecha_vigencia);
    req.input('id_muestreador', sql.Numeric(10, 0), row.id_muestreador || 0);
    req.input('habilitado', sql.VarChar(1), flagSN(row.habilitado, 'S'));
    req.input('sigla', sql.VarChar(10), clip(row.sigla || '', 10));
    req.input('correlativo', sql.Numeric(10, 0), row.correlativo || 0);
    const tienefcSnapshot = flagSN(row.tienefc, 'N');
    req.input('tienefc', sql.VarChar(1), tienefcSnapshot);
    req.input('error0', sql.Numeric(10, 1), row.error0 || 0);
    req.input('error15', sql.Numeric(10, 1), row.error15 || 0);
    req.input('error30', sql.Numeric(10, 1), row.error30 || 0);
    req.input('equipo_asociado', sql.VarChar(20), clip(row.equipo_asociado || '0', 20));
    req.input('observacion', sql.VarChar(8000), row.observacion || '');
    req.input('visible_muestreador', sql.VarChar(1), flagSN(row.visible_muestreador, 'N'));
    req.input('que_mide', sql.VarChar(8000), row.que_mide || '');
    req.input('unidad_medida_textual', sql.VarChar(8000), row.unidad_medida_textual || '');
    req.input('unidad_medida_sigla', sql.VarChar(8000), row.unidad_medida_sigla || '');
    req.input('informe', sql.VarChar(1), flagSN(row.informe, 'N'));
    req.input('ultima_verificacion', sql.Date, parseSqlDate(row.Ultima_verificacion) || null);
    req.input('siguiente_verificacion', sql.Date, parseSqlDate(row.Siguiente_verificacion) || null);
    req.input('plazo_vigencia', sql.VarChar(500), row.Plazo_Vigencia || null);
    req.input('estado_equipo_h', sql.VarChar(100), row.Estado || null);
    req.input('fc0', sql.Numeric(10, 1), calcularFC(row.error0, tienefcSnapshot));
    req.input('fc15', sql.Numeric(10, 1), calcularFC(row.error15, tienefcSnapshot));
    req.input('fc30', sql.Numeric(10, 1), calcularFC(row.error30, tienefcSnapshot));
    req.input('proveedor', sql.NVarChar(200), row.proveedor || null);
    req.input('fecha_compra', sql.Date, parseSqlDate(row.fecha_compra) || null);
    req.input('documento_compra', sql.NVarChar(50), row.documento_compra || null);
    req.input('n_documento_compra', sql.NVarChar(50), row.n_documento_compra || null);
    req.input('valor_unitario', sql.Numeric(12, 2), montoONull(row.valor_unitario));
    req.input('fecha_baja', sql.Date, parseSqlDate(row.fecha_baja) || null);
    invInputs(req, row);
    if (docsOk) {
        req.input('doc_nombre_h', sql.NVarChar(200), row.documento_nombre || null);
        req.input('doc_ruta_h', sql.NVarChar(500), row.documento_ruta || null);
        req.input('doc_fecha_h', sql.DateTime, row.documento_fecha || null);
    }
    await req.query(`
        INSERT INTO mae_equipo_historial (
            id_equipo, codigo, nombre, tipoequipo, sede, fecha_vigencia, id_muestreador, habilitado,
            sigla, correlativo, tienefc, error0, error15, error30, equipo_asociado,
            observacion, visible_muestreador, que_mide, unidad_medida_textual, unidad_medida_sigla, informe,
            Ultima_verificacion, Siguiente_verificacion, Plazo_Vigencia, Estado,
            fc0, fc15, fc30, proveedor, fecha_compra, documento_compra, n_documento_compra, valor_unitario, fecha_baja${invCols()},
            usuario_cambio, version, fecha_cambio${docsOk ? ', documento_nombre, documento_ruta, documento_fecha' : ''}
        ) VALUES (
            @id_equipo, @codigo, @nombre, @tipoequipo, @sede, @fecha_vigencia, @id_muestreador, @habilitado,
            @sigla, @correlativo, @tienefc, @error0, @error15, @error30, @equipo_asociado,
            @observacion, @visible_muestreador, @que_mide, @unidad_medida_textual, @unidad_medida_sigla, @informe,
            @ultima_verificacion, @siguiente_verificacion, @plazo_vigencia, @estado_equipo_h,
            @fc0, @fc15, @fc30, @proveedor, @fecha_compra, @documento_compra, @n_documento_compra, @valor_unitario, @fecha_baja${invVals()},
            @usuario_cambio, @version, GETDATE()${docsOk ? ', @doc_nombre_h, @doc_ruta_h, @doc_fecha_h' : ''}
        )
    `);
};

// Un equipo "vencido" es el que pasó su Siguiente_verificacion y sigue siendo
// del parque: activo, o inactivado automáticamente por el vencimiento
// (inactivateExpiredEquipos deja habilitado='N' pero Estado='Operativo').
// Los dados de baja / fuera de servicio se retiraron a propósito y no cuentan.
const vencidoCondition = (a) => `(
    ${a}.Siguiente_verificacion IS NOT NULL
    AND CAST(${a}.Siguiente_verificacion AS DATE) < CAST(GETDATE() AS DATE)
    AND (${a}.habilitado = 'S' OR ${a}.Estado LIKE '%operativo%')
    ${modalidadColumnsExist ? `AND ISNULL(${a}.modalidad_control, '') <> 'SIN_VENCIMIENTO'` : ''}
)`;

// Estado de vigencia de un equipo (retirado / sin_vencimiento / sin_fecha / vencido /
// por_vencer / vigente). Una sola definición para la lista, el resumen de calidad y el
// filtro "Estado de vigencia", así los tres siempre coinciden.
const estadoVigenciaCase = (a) => `CASE
                        ${altaColumnsExist ? `WHEN ISNULL(${a}.pendiente_pm, 0) = 1 AND ISNULL(${a}.Estado, '') NOT LIKE '%baja%' THEN 'pendiente_pm'` : ''}
                        WHEN ISNULL(${a}.Estado, '') LIKE '%baja%' OR ISNULL(${a}.Estado, '') LIKE '%fuera de servicio%' THEN 'retirado'
                        ${sinVencimientoWhen(a)}
                        WHEN ${a}.Siguiente_verificacion IS NULL THEN 'sin_fecha'
                        WHEN ${vencidoCondition(a)} THEN 'vencido'
                        WHEN CAST(${a}.Siguiente_verificacion AS DATE) < CAST(GETDATE() AS DATE) THEN 'retirado'
                        WHEN DATEDIFF(day, CAST(GETDATE() AS DATE), CAST(${a}.Siguiente_verificacion AS DATE)) <= 30 THEN 'por_vencer'
                        ELSE 'vigente'
                    END`;
const VIGENCIAS_FILTRO = ['vencido', 'por_vencer', 'vigente', 'sin_fecha', 'sin_vencimiento', 'pendiente_pm'];

// El código de un equipo no se repite (el correlativo es único por tipo y sede, ver hoja NMCL
// del inventario). Se revisa al crear, dentro de la misma transacción, y vale aunque el otro
// equipo esté dado de baja: un código dado de baja no se reutiliza.
const asegurarCodigoUnico = async (transaction, codigo) => {
    const c = String(codigo ?? '').trim();
    if (!c) return;
    const r = await new sql.Request(transaction)
        .input('codigo', sql.VarChar(200), c)
        .query('SELECT TOP 1 id_equipo FROM mae_equipo WHERE LTRIM(RTRIM(codigo)) = @codigo');
    if (r.recordset.length) throw new Error(`El código ${c} ya existe en el inventario. Los códigos no se repiten, ni siquiera con equipos dados de baja.`);
};

// Un equipo fuera de servicio o dado de baja ya no está en uso: su vigencia puede estar vencida (no se exige una fecha futura).
// Tipo de equipo nuevo (Nuevo Equipo > «Equipo nuevo»): Calidad define la sigla (3 letras, no se repite entre tipos) y
// el código lleva la sede del equipo. Al crearlo, el tipo queda en el catálogo para que los siguientes equipos iguales
// se ingresen como «Equipo existente», con el correlativo automático.
const errorValidacion = (mensaje) => Object.assign(new Error(mensaje), { statusCode: 400 });
let catalogoConSigla = false;
const hayColumnasCatalogo = async (poolOTx) => {
    if (catalogoConSigla) return true;
    const req = poolOTx.request ? poolOTx.request() : new sql.Request(poolOTx);
    const r = await req.query("SELECT COL_LENGTH('mae_equipo_catalogo', 'sigla') AS s, COL_LENGTH('mae_equipo_catalogo', 'modalidad_control') AS m");
    catalogoConSigla = !!(r.recordset[0].s && r.recordset[0].m);
    return catalogoConSigla;
};

/**
 * ¿Se puede usar esta sigla para un tipo nuevo? No debe tenerla otro equipo ni otro tipo del catálogo.
 * → { disponible, usada_por } (usada_por: el tipo o equipo que ya la tiene).
 */
export const siglaDisponible = async (poolOTx, sigla) => {
    const s = String(sigla || '').trim().toUpperCase();
    const req = () => (poolOTx.request ? poolOTx.request() : new sql.Request(poolOTx));
    const e = (await req().input('s', sql.VarChar(20), s)
        .query('SELECT TOP 1 codigo, tipoequipo, nombre FROM mae_equipo WHERE UPPER(LTRIM(RTRIM(sigla))) = @s')).recordset[0];
    if (e) return { disponible: false, usada_por: `${e.tipoequipo || e.nombre || 'otro tipo'} (${e.codigo})` };
    if (await hayColumnasCatalogo(poolOTx)) {
        const c = (await req().input('s', sql.VarChar(20), s)
            .query('SELECT TOP 1 nombre FROM mae_equipo_catalogo WHERE UPPER(LTRIM(RTRIM(sigla))) = @s')).recordset[0];
        if (c) return { disponible: false, usada_por: `el tipo ${c.nombre} del catálogo` };
    }
    return { disponible: true, usada_por: null };
};
const validarTipoNuevo = async (transaction, data, userId = null) => {
    // La sigla de un tipo nuevo la define Gestión de Calidad: lo hace quien tenga el permiso «Nuevo Equipo: registrar un
    // tipo de equipo nuevo» (Configurar rol / permisos).
    if (userId && !(await puedeGc(transaction, userId, PERMISOS_GC.CREAR_TIPO))) {
        throw Object.assign(new Error('No tiene el permiso para registrar tipos de equipo nuevos (define la sigla).'), { statusCode: 403 });
    }
    const msg = validarCodigoTipoNuevo(data.codigo, data.ubicacion);
    if (msg) throw errorValidacion(msg);
    const { sigla } = partesCodigo(data.codigo);
    const libre = await siglaDisponible(transaction, sigla);
    if (!libre.disponible) throw errorValidacion(`La sigla ${sigla} ya la usa ${libre.usada_por}: elija otra, o si es el mismo tipo ingréselo como «Equipo existente».`);
    const nombre = String(data.nombre || '').trim();
    if (nombre) {
        const ya = (await new sql.Request(transaction).input('n', sql.NVarChar(200), nombre)
            .query('SELECT TOP 1 1 AS x FROM mae_equipo_catalogo WHERE LTRIM(RTRIM(nombre)) = @n')).recordset[0];
        if (ya) throw errorValidacion(`El equipo «${nombre}» ya está en el catálogo: ingréselo como «Equipo existente».`);
    }
    data.sigla = sigla;
    data.correlativo = partesCodigo(data.codigo).correlativo;
};
// Influencia significativa y justificación por tipo (migrations/add_mejoras_calidad_observaciones.sql).
let catalogoConInfluencia = false;
const hayInfluenciaEnCatalogo = async (pool) => {
    if (catalogoConInfluencia) return true;
    const r = await pool.request().query("SELECT COL_LENGTH('mae_equipo_catalogo', 'influencia_significativa') AS i");
    catalogoConInfluencia = !!r.recordset[0].i;
    return catalogoConInfluencia;
};
/**
 * «Visible para muestreadores» sale del tipo (ver utils/visibilidadMuestreador.js), no de lo que llegue del formulario
 * o del Excel. Sólo al registrar un tipo nuevo se respeta lo indicado, porque es ahí donde se define para ese tipo.
 */
const fijarVisibilidad = async (poolOTx, data, { tipoNuevo = !!data.tipo_nuevo, actual = null } = {}) => {
    if (tipoNuevo) {
        data.visible_muestreador = (data.visible_muestreador === 'S' || data.visible_muestreador === 'SI') ? 'S' : 'N';
        return;
    }
    // Si el tipo no está en el catálogo (o aún no corre la migración), se conserva lo indicado o lo que ya tenía.
    const indicado = data.visible_muestreador === 'S' || data.visible_muestreador === 'SI' ? 'S' : null;
    data.visible_muestreador = await visibilidadParaGuardar(poolOTx, data, actual ?? indicado);
};

/**
 * Cambió la visibilidad de un tipo en el catálogo: se aplica a todos sus equipos, que es lo que ve el muestreador.
 * Se enlaza por la sigla del tipo (o por su nombre de tipo si no tiene sigla). Devuelve cuántos equipos cambiaron.
 */
const propagarVisibilidadDeTipo = async (pool, id) => {
    const r = await pool.request().input('id', sql.Int, Number(id)).query(`
        UPDATE e SET e.visible_muestreador = c.visible_muestreador
        FROM mae_equipo e
        JOIN mae_equipo_catalogo c ON c.id_equipocatalogo = @id
        WHERE c.visible_muestreador IN ('S', 'N')
          AND ISNULL(e.visible_muestreador, '') <> c.visible_muestreador
          AND (
                (LTRIM(RTRIM(ISNULL(c.sigla, ''))) <> ''
                 AND (UPPER(LTRIM(RTRIM(e.sigla))) = UPPER(LTRIM(RTRIM(c.sigla)))
                      OR UPPER(LEFT(e.codigo, CHARINDEX('.', e.codigo + '.') - 1)) = UPPER(LTRIM(RTRIM(c.sigla)))))
             OR (LTRIM(RTRIM(ISNULL(c.sigla, ''))) = ''
                 AND UPPER(LTRIM(RTRIM(e.tipoequipo))) = UPPER(LTRIM(RTRIM(c.tipo_equipo))))
          );
        SELECT @@ROWCOUNT AS n`);
    return r.recordset[0]?.n || 0;
};

/** Cambió «Fijo / Portátil» de un tipo en el catálogo: se aplica a todos sus equipos. Devuelve cuántos cambiaron. */
const propagarFijoDeTipo = async (pool, id) => {
    const r = await pool.request().input('id', sql.Int, Number(id)).query(`
        UPDATE e SET e.es_fijo = c.es_fijo
        FROM mae_equipo e
        JOIN mae_equipo_catalogo c ON c.id_equipocatalogo = @id
        WHERE c.es_fijo IS NOT NULL
          AND e.es_fijo <> c.es_fijo
          AND (
                (LTRIM(RTRIM(ISNULL(c.sigla, ''))) <> ''
                 AND (UPPER(LTRIM(RTRIM(e.sigla))) = UPPER(LTRIM(RTRIM(c.sigla)))
                      OR UPPER(LEFT(e.codigo, CHARINDEX('.', e.codigo + '.') - 1)) = UPPER(LTRIM(RTRIM(c.sigla)))))
             OR (LTRIM(RTRIM(ISNULL(c.sigla, ''))) = ''
                 AND UPPER(LTRIM(RTRIM(e.tipoequipo))) = UPPER(LTRIM(RTRIM(c.tipo_equipo))))
          );
        SELECT @@ROWCOUNT AS n`);
    return r.recordset[0]?.n || 0;
};
const flagFijo = (v) => (v === true || v === 1 || v === '1' || v === 'S' ? true : v === false || v === 0 || v === '0' || v === 'N' ? false : null);

const hayVisibleEnCatalogo = async (pool) =>
    !!(await pool.request().query("SELECT COL_LENGTH('mae_equipo_catalogo', 'visible_muestreador') AS c")).recordset[0].c;
const flagSNCatalogo = (v) => (v === 'S' || v === 'SI' || v === true ? 'S' : v === 'N' || v === 'NO' || v === false ? 'N' : null);

const registrarTipoEnCatalogo = async (pool, data) => {
    try {
        const nombre = String(data.nombre || '').trim();
        if (!nombre) return;
        const ya = await pool.request().input('n', sql.NVarChar(200), nombre).query('SELECT TOP 1 1 AS x FROM mae_equipo_catalogo WHERE LTRIM(RTRIM(nombre)) = @n');
        if (ya.recordset[0]) return;
        const conSigla = await hayColumnasCatalogo(pool);
        const conInfluencia = await hayInfluenciaEnCatalogo(pool);
        const conVisible = !!(await pool.request().query("SELECT COL_LENGTH('mae_equipo_catalogo', 'visible_muestreador') AS c")).recordset[0].c;
        const conFijo = await hayFijoEnCatalogo(() => pool.request());
        await pool.request()
            .input('nombre', sql.NVarChar(200), nombre)
            .input('que_mide', sql.NVarChar(500), data.que_mide || null)
            .input('umt', sql.NVarChar(200), data.unidad_medida_textual || null)
            .input('ums', sql.NVarChar(100), data.unidad_medida_sigla || null)
            .input('tipo', sql.NVarChar(200), data.tipo || null)
            .input('sigla', sql.VarChar(10), String(data.sigla || '').trim() || null)
            .input('mod', sql.VarChar(30), data.modalidad_control || null)
            .input('infl', sql.NVarChar(20), String(data.influencia_significativa || '').trim() || null)
            .input('just', sql.NVarChar(1000), String(data.justificacion_influencia || '').trim().slice(0, 1000) || null)
            .input('vis', sql.Char(1), data.visible_muestreador === 'S' ? 'S' : 'N')
            .input('fijo', sql.Bit, esTipoFijo(data.tipo) || esTipoFijo(nombre) ? 1 : 0)
            .query(`INSERT INTO mae_equipo_catalogo (nombre, que_mide, unidad_medida_textual, unidad_medida_sigla, tipo_equipo${conSigla ? ', sigla, modalidad_control' : ''}${conInfluencia ? ', influencia_significativa, justificacion_influencia' : ''}${conVisible ? ', visible_muestreador' : ''}${conFijo ? ', es_fijo' : ''})
                    VALUES (@nombre, @que_mide, @umt, @ums, @tipo${conSigla ? ', @sigla, @mod' : ''}${conInfluencia ? ', @infl, @just' : ''}${conVisible ? ', @vis' : ''}${conFijo ? ', @fijo' : ''})`);
        logger.info(`Tipo de equipo nuevo agregado al catálogo: ${nombre}`);
    } catch (e) {
        logger.error('No se pudo registrar el tipo nuevo en el catálogo:', e);
    }
};

const estadoSinVigenciaExigida = (estado) => {
    const e = String(normalizarEstadoEquipo(estado) || estado || '').toLowerCase();
    return e.includes('baja') || e.includes('fuera de servicio');
};

// Mientras no se trabaje con Adquisiciones, el N° de documento de compra (factura u orden de compra) lo ingresa
// Gestión de Calidad al crear el equipo: es obligatorio. La subida del inventario en Excel carga lo que traiga.
const exigirDocumentoCompra = (data) => {
    if (data?.origen_excel) return;
    if (!String(data?.n_documento_compra ?? '').trim()) {
        throw Object.assign(new Error('Indique el N° de documento de compra del equipo (factura u orden de compra).'), { statusCode: 400 });
    }
};

/**
 * Habilita (o deja de habilitar) un equipo para la verificación de temperatura. Solo hace falta si está Fuera de
 * Servicio o Dado de Baja: los Operativos aparecen siempre.
 */
export const habilitarVerifTemp = async (id, habilitado, userId = null) => {
    const pool = await getConnection();
    if (!(await hayColumnaHabilitaVerifTemp(pool))) {
        throw Object.assign(new Error('Falta ejecutar la migración alter_equipo_habilitado_verif_temp.sql.'), { statusCode: 503 });
    }
    const eq = (await pool.request().input('id', sql.Numeric(10, 0), Number(id))
        .query('SELECT id_equipo, codigo, Estado, que_mide, CAST(ISNULL(habilitado_verif_temp, 0) AS BIT) AS habilitado_verif_temp FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
    if (!eq) throw Object.assign(new Error('Equipo no encontrado.'), { statusCode: 404 });
    const valor = !!habilitado;
    if (valor && !/temperatura/i.test(String(eq.que_mide || ''))) {
        throw Object.assign(new Error(`${eq.codigo} no mide temperatura: no lleva verificación de temperatura.`), { statusCode: 400 });
    }
    if (valor && !requiereHabilitacion(eq.Estado)) {
        throw Object.assign(new Error(`${eq.codigo} está Operativo: ya aparece en Verificación de Temperatura sin habilitarlo.`), { statusCode: 400 });
    }
    await pool.request().input('id', sql.Numeric(10, 0), Number(id)).input('h', sql.Bit, valor)
        .query('UPDATE mae_equipo SET habilitado_verif_temp = @h WHERE id_equipo = @id');
    auditService.log({
        usuario_id: userId ? Number(userId) : null,
        area_key: 'calidad',
        modulo_nombre: 'Inventario de Equipos',
        evento_tipo: 'EDICION',
        entidad_nombre: 'mae_equipo',
        entidad_id: Number(id),
        descripcion_humana: `${eq.codigo}: ${valor ? 'habilitado' : 'ya no habilitado'} para la verificación de temperatura (estado ${eq.Estado || '—'})`,
        datos_anteriores: { habilitado_verif_temp: !!eq.habilitado_verif_temp },
        datos_nuevos: { habilitado_verif_temp: valor },
        severidad: 1,
    });
    return { id_equipo: Number(id), codigo: eq.codigo, habilitado_verif_temp: valor };
};

export const equipoService = {
    /**
     * Get unique names and metadata from the master catalog
     */
    getEquipoCatalogo: async () => {
        try {
            const pool = await getConnection();
            const result = await pool.request().query('SELECT * FROM mae_equipo_catalogo ORDER BY nombre');
            return result.recordset;
        } catch (error) {
            logger.error('Error in getEquipoCatalogo service:', error);
            throw error;
        }
    },

    /**
     * Create a new catalog item
     */
    createEquipoCatalogo: async (data) => {
        try {
            const pool = await getConnection();
            const { nombre, que_mide, unidad_medida_textual, unidad_medida_sigla, tipo_equipo } = data;
            const conVisible = await hayVisibleEnCatalogo(pool);
            const conFijo = await hayFijoEnCatalogo(() => pool.request());
            const fijo = flagFijo(data.es_fijo);

            await pool.request()
                .input('nombre', sql.NVARCHAR, nombre)
                .input('que_mide', sql.NVARCHAR, que_mide)
                .input('unidad_medida_textual', sql.NVARCHAR, unidad_medida_textual)
                .input('unidad_medida_sigla', sql.NVARCHAR, unidad_medida_sigla)
                .input('tipo_equipo', sql.NVARCHAR, tipo_equipo)
                .input('vis', sql.Char(1), flagSNCatalogo(data.visible_muestreador) || 'N')
                .input('fijo', sql.Bit, (fijo ?? esTipoFijo(tipo_equipo)) ? 1 : 0)
                .query(`
                    INSERT INTO mae_equipo_catalogo (nombre, que_mide, unidad_medida_textual, unidad_medida_sigla, tipo_equipo${conVisible ? ', visible_muestreador' : ''}${conFijo ? ', es_fijo' : ''})
                    VALUES (@nombre, @que_mide, @unidad_medida_textual, @unidad_medida_sigla, @tipo_equipo${conVisible ? ', @vis' : ''}${conFijo ? ', @fijo' : ''})
                `);
            return { success: true };
        } catch (error) {
            logger.error('Error in createEquipoCatalogo service:', error);
            throw error;
        }
    },

    /**
     * Update a catalog item
     */
    updateEquipoCatalogo: async (id, data) => {
        try {
            const pool = await getConnection();
            const { nombre, que_mide, unidad_medida_textual, unidad_medida_sigla, tipo_equipo } = data;
            
            await pool.request()
                .input('id', sql.INT, id)
                .input('nombre', sql.NVARCHAR, nombre)
                .input('que_mide', sql.NVARCHAR, que_mide)
                .input('unidad_medida_textual', sql.NVARCHAR, unidad_medida_textual)
                .input('unidad_medida_sigla', sql.NVARCHAR, unidad_medida_sigla)
                .input('tipo_equipo', sql.NVARCHAR, tipo_equipo)
                .query(`
                    UPDATE mae_equipo_catalogo
                    SET nombre = @nombre,
                        que_mide = @que_mide,
                        unidad_medida_textual = @unidad_medida_textual,
                        unidad_medida_sigla = @unidad_medida_sigla,
                        tipo_equipo = @tipo_equipo
                    WHERE id_equipocatalogo = @id
                `);
            // La visibilidad para el muestreador es del tipo: si cambia, cambia en todos sus equipos.
            const vis = flagSNCatalogo(data.visible_muestreador);
            let equiposActualizados = 0;
            if (vis && await hayVisibleEnCatalogo(pool)) {
                await pool.request().input('id', sql.INT, id).input('vis', sql.Char(1), vis)
                    .query('UPDATE mae_equipo_catalogo SET visible_muestreador = @vis WHERE id_equipocatalogo = @id');
                equiposActualizados = await propagarVisibilidadDeTipo(pool, id);
                if (equiposActualizados) logger.info(`Visible para muestreadores = ${vis} aplicado a ${equiposActualizados} equipos del tipo ${tipo_equipo || nombre}.`);
            }
            // «Fijo / Portátil» también es del tipo: si cambia, cambia en todos sus equipos (ADL SAMPLING lo usa para ocuparlos hasta el retiro).
            const fijo = flagFijo(data.es_fijo);
            let equiposFijoActualizados = 0;
            if (fijo !== null && await hayFijoEnCatalogo(() => pool.request())) {
                await pool.request().input('id', sql.INT, id).input('fijo', sql.Bit, fijo ? 1 : 0)
                    .query('UPDATE mae_equipo_catalogo SET es_fijo = @fijo WHERE id_equipocatalogo = @id');
                equiposFijoActualizados = await propagarFijoDeTipo(pool, id);
                if (equiposFijoActualizados) logger.info(`${fijo ? 'Fijo' : 'Portátil'} aplicado a ${equiposFijoActualizados} equipos del tipo ${tipo_equipo || nombre}.`);
            }
            return { success: true, equiposActualizados, equiposFijoActualizados };
        } catch (error) {
            logger.error('Error in updateEquipoCatalogo service:', error);
            throw error;
        }
    },

    /**
     * Delete a catalog item
     */
    deleteEquipoCatalogo: async (id) => {
        try {
            const pool = await getConnection();
            await pool.request()
                .input('id', sql.INT, id)
                .query('DELETE FROM mae_equipo_catalogo WHERE id_equipocatalogo = @id');
            return { success: true };
        } catch (error) {
            logger.error('Error in deleteEquipoCatalogo service:', error);
            throw error;
        }
    },

    /**
     * Get list of equipment with filters and pagination
     */
    getEquipos: async (params = {}) => {
        try {
            const { search, tipo, sede, estado, fechaDesde, fechaHasta, id_muestreador, expiredOnly, inactiveSamplerOnly, modalidad, vigencia, familia, documento, sortBy, sortOrder, page = 1, limit = 10 } = params;
            // Alcance del usuario (utils/alcanceEquipos.js): lo pone el controlador, nunca viene de la URL.
            const alcance = params._alcance || null;
            const direccionOrden = sortOrder === 'desc' ? 'DESC' : 'ASC';
            logger.info('getEquipos params: ' + JSON.stringify({ ...params, _alcance: undefined }));
            const pool = await getConnection();
            await hasInvColumns(pool);

            // Filters logic for both count and data
            const request = pool.request();
            let whereClause = ` WHERE ${condicionAlcance(alcance, request, 'e')}`;
            // Los conteos de las pestañas y la lista de sedes, con el mismo alcance.
            const conAlcance = (alias = 'e') => {
                const r = pool.request();
                return { r, cond: condicionAlcance(alcance, r, alias) };
            };

            if (search) {
                request.input('search', sql.VarChar(8000), `%${search}%`);
                whereClause += ` AND (
                    e.codigo LIKE @search OR 
                    e.nombre LIKE @search OR 
                    e.tipoequipo LIKE @search OR 
                    e.sede LIKE @search OR 
                    m.nombre_muestreador LIKE @search
                )`;
            }

            if (tipo && tipo !== 'Todos') {
                request.input('tipo', sql.VarChar(8000), tipo);
                whereClause += ` AND e.tipoequipo = @tipo`;
            }

            if (sede && sede !== 'Todos') {
                request.input('sede', sql.VarChar(8000), sede);
                whereClause += ` AND e.sede = @sede`;
            }

            if (estado && estado !== 'Todos') {
                // Operativo / Fuera de Servicio / Dado de Baja filtran por el estado del
                // inventario; Activo / Inactivo (compatibilidad) por el flag habilitado.
                if (estado === 'Activo' || estado === 'Inactivo') {
                    request.input('habilitado', sql.VarChar(8000), estado === 'Activo' ? 'S' : 'N');
                    whereClause += ` AND e.habilitado = @habilitado`;
                } else {
                    request.input('estadoEquipo', sql.VarChar(100), normalizarEstadoEquipo(estado));
                    whereClause += ` AND e.Estado = @estadoEquipo`;
                }
            }

            if (id_muestreador && id_muestreador !== 'Todos') {
                request.input('id_muestreador', sql.Int, Number(id_muestreador));
                whereClause += ` AND e.id_muestreador = @id_muestreador`;
            }

            if (fechaDesde) {
                request.input('fechaDesde', sql.Date, new Date(fechaDesde));
                whereClause += ` AND CAST(e.Siguiente_verificacion AS DATE) >= @fechaDesde`;
            }

            if (fechaHasta) {
                request.input('fechaHasta', sql.Date, new Date(fechaHasta));
                whereClause += ` AND CAST(e.Siguiente_verificacion AS DATE) <= @fechaHasta`;
            }

            if (expiredOnly === 'true' || expiredOnly === true) {
                whereClause += ` AND ${vencidoCondition('e')}`;
            }

            if (inactiveSamplerOnly === 'true' || inactiveSamplerOnly === true) {
                whereClause += ` AND e.habilitado = 'S' AND m.habilitado = 'N'`;
            }

            // Filtros del panel: control de fechas, estado de vigencia, familia y documento.
            if (modalidad && modalidadColumnsExist && Object.prototype.hasOwnProperty.call(MODALIDADES, modalidad)) {
                request.input('modalidad', sql.NVarChar(30), modalidad);
                whereClause += ` AND e.modalidad_control = @modalidad`;
            }

            if (vigencia && VIGENCIAS_FILTRO.includes(vigencia)) {
                request.input('vigencia', sql.VarChar(20), vigencia);
                whereClause += ` AND (${estadoVigenciaCase('e')}) = @vigencia`;
            }

            if (familia && FAMILIAS[familia]) {
                const nombresFamilia = FAMILIAS[familia];
                const marcas = nombresFamilia.map((n, i) => {
                    request.input(`fam${i}`, sql.NVarChar(200), n);
                    return `@fam${i}`;
                });
                whereClause += ` AND LTRIM(RTRIM(e.nombre)) COLLATE Latin1_General_CI_AI IN (${marcas.join(', ')})`;
            }

            if ((documento === 'con' || documento === 'sin') && (await hasDocsColumns(pool))) {
                whereClause += documento === 'con'
                    ? ` AND ISNULL(e.documento_ruta, '') <> ''`
                    : ` AND ISNULL(e.documento_ruta, '') = ''`;
            }

            // 1. Get total for pagination
            const countQuery = `
                SELECT COUNT(*) as total 
                FROM mae_equipo e 
                LEFT JOIN mae_muestreador m ON e.id_muestreador = m.id_muestreador
                ${whereClause}
            `;
            const countResult = await request.query(countQuery);
            const total = countResult.recordset[0].total;

            // 2. Get data
            const offset = (Math.max(1, Number(page)) - 1) * Number(limit);
            request.input('offset', sql.Int, offset);
            request.input('limit', sql.Int, Number(limit));

            // Columna "Documento" del listado: el de la revisión vigente, que es
            // justamente lo que guarda mae_equipo.
            const docsColumns = ((await hasDocsColumns(pool)) ? `,
                    e.documento_nombre,
                    e.documento_ruta,
                    e.documento_fecha` : '')
                // Habilitado para la verificación de temperatura aunque esté Fuera de Servicio o Dado de Baja.
                + ((await hayColumnaHabilitaVerifTemp(pool)) ? `,
                    CAST(ISNULL(e.habilitado_verif_temp, 0) AS BIT) AS habilitado_verif_temp` : '');

            const query = `
                SELECT 
                    e.id_equipo,
                    e.codigo,
                    e.nombre,
                    e.tipoequipo as tipo,
                    CAST(ISNULL(e.es_fijo, 1) AS BIT) AS es_fijo,
                    e.sede as ubicacion,
                    FORMAT(e.Siguiente_verificacion, 'dd/MM/yyyy') as vigencia,
                    e.id_muestreador,
                    CASE WHEN e.habilitado = 'S' THEN 'Activo' ELSE 'Inactivo' END as estado,
                    m.nombre_muestreador as nombre_asignado,
                    m.habilitado as habilitado_muestreador,
                    e.sigla,
                    e.correlativo,
                    e.tienefc as tiene_fc,
                    e.error0,
                    e.error15,
                    e.error30,
                    e.equipo_asociado,
                    e.observacion,
                    e.visible_muestreador,
                    e.que_mide,
                    e.unidad_medida_textual,
                    e.unidad_medida_sigla,
                    e.informe,
                    e.fc0,
                    e.fc15,
                    e.fc30,
                    e.proveedor,
                    e.fecha_compra,
                    e.documento_compra,
                    e.n_documento_compra,
                    e.valor_unitario,
                    e.fecha_baja${invCols('e')}${altaCols('e')},
                    e.version,
                    CONVERT(VARCHAR(10), e.Ultima_verificacion, 23) as ultima_verificacion,
                    CONVERT(VARCHAR(10), e.Siguiente_verificacion, 23) as siguiente_verificacion,
                    e.Plazo_Vigencia as plazo_vigencia,
                    e.Estado as estado_equipo,
                    -- Vigencia calculada acá, con las mismas reglas que el resumen
                    -- de calidad, la revisión diaria y los avisos: la pantalla no
                    -- la recalcula.
                    DATEDIFF(day, CAST(GETDATE() AS DATE), CAST(e.Siguiente_verificacion AS DATE)) AS dias_restantes,
                    ${estadoVigenciaCase('e')} AS estado_vigencia,
                    um.ultima_modificacion,
                    um.usuario_modificacion${docsColumns}
                FROM mae_equipo e
                LEFT JOIN mae_muestreador m ON e.id_muestreador = m.id_muestreador
                -- Última modificación: mae_equipo no guarda fecha propia; cada
                -- edición deja (o refresca) una fila en el historial con su fecha y usuario.
                OUTER APPLY (
                    SELECT TOP 1 h.fecha_cambio AS ultima_modificacion,
                           (SELECT TOP 1 ISNULL(NULLIF(LTRIM(RTRIM(u.usuario)), ''), u.nombre_usuario)
                            FROM mae_usuario u WHERE u.id_usuario = h.usuario_cambio) AS usuario_modificacion
                    FROM mae_equipo_historial h
                    WHERE h.id_equipo = e.id_equipo
                    ORDER BY h.fecha_cambio DESC
                ) um
                ${whereClause}
                ORDER BY
                    ${sortBy === 'ultimas_modificaciones'
                        // Lo más reciente primero; los nunca editados al final (por id, los nuevos antes).
                        ? 'CASE WHEN um.ultima_modificacion IS NULL THEN 1 ELSE 0 END ASC, um.ultima_modificacion DESC, e.id_equipo DESC'
                        : sortBy === 'recien_creados'
                        // mae_equipo no guarda fecha de creación propia; el id es correlativo y creciente,
                        // así que el id más alto es el equipo creado más recientemente.
                        ? 'e.id_equipo DESC'
                        : `(CASE WHEN EXISTS (
                        SELECT 1 FROM mae_solicitud s
                        JOIN mae_solicitud_tipo t ON s.id_tipo = t.id_tipo
                        WHERE s.estado IN ('PENDIENTE', 'ACEPTADA', 'EN_REVISION')
                          AND t.modulo_destino = 'EQUIPOS'
                          -- Se identifica por el CÓDIGO que nombra la solicitud: el id que guarda puede apuntar a otro equipo si el catálogo se recargó.
                          AND (CASE WHEN ISNULL(JSON_VALUE(s.datos_json, '$.codigo_equipo'), '') <> ''
                                    THEN CASE WHEN LTRIM(RTRIM(JSON_VALUE(s.datos_json, '$.codigo_equipo'))) = LTRIM(RTRIM(e.codigo)) THEN 1 ELSE 0 END
                                    ELSE CASE WHEN JSON_VALUE(s.datos_json, '$.id_equipo') = CAST(e.id_equipo AS NVARCHAR(20)) THEN 1 ELSE 0 END END) = 1
                    ) THEN 0 ELSE 1 END) ASC,
                    ${sortBy === 'vigencia'
                        // Primero los Operativos y, dentro de ellos, los que vencen pronto (desde hoy en adelante);
                        // después los Operativos ya vencidos, luego Fuera de Servicio y al final Dado de Baja.
                        // Los sin fecha van al final de cada estado.
                        ? `CASE WHEN e.Estado = 'Operativo' THEN 0 WHEN e.Estado = 'Fuera de Servicio' THEN 1 ELSE 2 END ASC,
                           CASE WHEN e.Siguiente_verificacion IS NULL THEN 2
                                WHEN CAST(e.Siguiente_verificacion AS DATE) >= CAST(GETDATE() AS DATE) THEN 0
                                ELSE 1 END ASC,
                           e.Siguiente_verificacion ${direccionOrden},`
                        : sortBy === 'nombre'
                        ? `e.nombre ${direccionOrden},`
                        : sortBy === 'activos_primero'
                        ? "CASE WHEN e.Estado = 'Operativo' THEN 0 WHEN e.Estado = 'Fuera de Servicio' THEN 1 ELSE 2 END ASC,"
                        : ''}
                    e.id_equipo ASC`}
                OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
            `;

            const result = await request.query(query);

            // 3. Get unique types and states based on current OTHER filters
            const getCatalogs = async (currentSede) => {
                const sedeParam = (currentSede && currentSede !== 'Todos') ? currentSede : null;
                
                let typesQuery;
                if (sedeParam) {
                    typesQuery = 'SELECT DISTINCT tipoequipo as tipo FROM mae_equipo WHERE tipoequipo IS NOT NULL AND sede = @sedeFilter';
                } else {
                    typesQuery = 'SELECT DISTINCT tipo_equipo as tipo FROM mae_equipo_catalogo WHERE tipo_equipo IS NOT NULL';
                }

                // Estados del inventario (ver utils/estadoEquipo.js), en orden fijo.
                let statesQuery = "SELECT DISTINCT Estado AS estado FROM mae_equipo WHERE Estado IS NOT NULL";
                if (sedeParam) {
                    statesQuery += ' AND sede = @sedeFilter';
                }

                const sedesAlc = conAlcance('e');
                let sedesQuery = `SELECT DISTINCT e.sede FROM mae_equipo e WHERE e.sede IS NOT NULL AND LEN(TRIM(e.sede)) > 0 AND ${sedesAlc.cond}`;
                
                // NAMES and METADATA now come from mae_equipo_catalogo
                let namesQuery = 'SELECT * FROM mae_equipo_catalogo ORDER BY nombre';
                
                let queMideQuery;
                if (sedeParam) {
                    queMideQuery = 'SELECT DISTINCT que_mide FROM mae_equipo WHERE que_mide IS NOT NULL AND LEN(TRIM(que_mide)) > 0 AND sede = @sedeFilter';
                } else {
                    queMideQuery = `
                        SELECT DISTINCT que_mide FROM mae_equipo WHERE que_mide IS NOT NULL AND LEN(TRIM(que_mide)) > 0
                        UNION
                        SELECT DISTINCT que_mide FROM mae_equipo_catalogo WHERE que_mide IS NOT NULL AND LEN(TRIM(que_mide)) > 0
                    `;
                }

                let unidadesQuery;
                if (sedeParam) {
                    unidadesQuery = 'SELECT DISTINCT unidad_medida_textual as unidad FROM mae_equipo WHERE unidad_medida_textual IS NOT NULL AND LEN(TRIM(unidad_medida_textual)) > 0 AND sede = @sedeFilter';
                } else {
                    unidadesQuery = `
                        SELECT DISTINCT unidad_medida_textual as unidad FROM mae_equipo WHERE unidad_medida_textual IS NOT NULL AND LEN(TRIM(unidad_medida_textual)) > 0
                        UNION
                        SELECT DISTINCT unidad_medida_textual as unidad FROM mae_equipo_catalogo WHERE unidad_medida_textual IS NOT NULL AND LEN(TRIM(unidad_medida_textual)) > 0
                    `;
                }

                const makeRequest = () => {
                    const r = pool.request();
                    if (sedeParam) r.input('sedeFilter', sql.VarChar(100), sedeParam);
                    return r;
                };

                const [tRes, sRes, lRes, nRes, qRes, uRes] = await Promise.all([
                    makeRequest().query(typesQuery),
                    makeRequest().query(statesQuery),
                    sedesAlc.r.query(sedesQuery),
                    pool.request().query(namesQuery),
                    makeRequest().query(queMideQuery),
                    makeRequest().query(unidadesQuery)
                ]);
                return {
                    tipos: tRes.recordset.map(r => r.tipo).sort(),
                    estados: ESTADOS_EQUIPO.filter(x => sRes.recordset.some(r => r.estado === x)),
                    sedes: lRes.recordset.map(r => r.sede).sort(),
                    nombres: nRes.recordset, // Return full objects for frontend metadata extraction
                    que_mide: qRes.recordset.map(r => r.que_mide).sort(),
                    unidades: uRes.recordset.map(r => r.unidad).sort()
                };

            };

            const [aPorVencer, aVencidos, aSinMuestreador, aPorEstado] = [conAlcance(), conAlcance(), conAlcance(), conAlcance()];
            const [catalogs, expiringResult, expiredResult, inactiveSamplerResult, activeResult] = await Promise.all([
                getCatalogs(sede),
                aPorVencer.r.query(`
                    SELECT COUNT(*) as cnt
                    FROM mae_equipo e
                    WHERE e.Estado = 'Operativo'
                      AND e.Siguiente_verificacion IS NOT NULL
                      AND CAST(e.Siguiente_verificacion AS DATE) <= CAST(DATEADD(day, 30, GETDATE()) AS DATE)
                      AND CAST(e.Siguiente_verificacion AS DATE) >= CAST(GETDATE() AS DATE)
                      AND ${aPorVencer.cond}
                `),
                aVencidos.r.query(`
                    SELECT COUNT(*) as cnt
                    FROM mae_equipo e
                    WHERE ${vencidoCondition('e')} AND ${aVencidos.cond}
                `),
                aSinMuestreador.r.query(`
                    SELECT COUNT(*) as cnt
                    FROM mae_equipo e
                    INNER JOIN mae_muestreador m ON e.id_muestreador = m.id_muestreador
                    WHERE e.Estado = 'Operativo' AND m.habilitado = 'N' AND ${aSinMuestreador.cond}
                `),
                // Un conteo por estado: Operativos, Fuera de Servicio y Dados de Baja (pestañas).
                aPorEstado.r.query(`
                    SELECT e.Estado AS estado, COUNT(*) as cnt
                    FROM mae_equipo e
                    WHERE e.Estado IN ('Operativo', 'Fuera de Servicio', 'Dado de Baja') AND ${aPorEstado.cond}
                    GROUP BY e.Estado
                `)
            ]);
            const porEstado = (e) => activeResult.recordset.find((r) => r.estado === e)?.cnt ?? 0;

            return {
                data: result.recordset,
                total,
                page: Number(page),
                limit: Number(limit),
                totalPages: Math.ceil(total / limit),
                expiringCount: expiringResult.recordset[0].cnt,
                expiredCount: expiredResult.recordset[0].cnt,
                inactiveSamplerCount: inactiveSamplerResult.recordset[0].cnt,
                activeCount: porEstado('Operativo'),
                fueraServicioCount: porEstado('Fuera de Servicio'),
                bajaCount: porEstado('Dado de Baja'),
                catalogs
            };
        } catch (error) {
            logger.error('Error in getEquipos service:', error);
            throw error;
        }
    },

    // Datos para el Dashboard y el Calendario de Vencimientos de Gestión de
    // Calidad: solo los campos que usan esas pantallas, con el estado de vigencia
    // y los KPIs calculados acá, con las mismas reglas que la revisión diaria y
    // los avisos (vencido = vencidoCondition; por vencer = activo y vence en 0-30
    // días). Los dados de baja / fuera de servicio quedan como 'retirado': no
    // cuentan como vencidos ni por vencer.
    getResumenCalidad: async (alcance = null) => {
        const pool = await getConnection();
        await hasInvColumns(pool);
        const req = pool.request();
        const cond = condicionAlcance(alcance, req, 'e');
        const r = await req.query(`
            SELECT
                e.id_equipo, e.codigo, e.nombre, e.tipoequipo AS tipo, e.sede AS ubicacion,
                CASE WHEN e.habilitado = 'S' THEN 'Activo' ELSE 'Inactivo' END AS estado,
                e.Estado AS estado_equipo,${modalidadColumnsExist ? ' e.modalidad_control,' : ''}
                e.id_muestreador, m.nombre_muestreador AS nombre_asignado, m.habilitado AS habilitado_muestreador,
                FORMAT(e.Siguiente_verificacion, 'dd/MM/yyyy') AS vigencia,
                CONVERT(VARCHAR(10), e.Ultima_verificacion, 23) AS ultima_verificacion,
                CONVERT(VARCHAR(10), e.Siguiente_verificacion, 23) AS siguiente_verificacion,
                e.Plazo_Vigencia AS plazo_vigencia${altaCols('e')},
                e.tienefc AS tiene_fc, e.error0, e.error15, e.error30, e.fc0, e.fc15, e.fc30,
                CONVERT(VARCHAR(10), e.fecha_compra, 23) AS fecha_compra,
                DATEDIFF(day, CAST(GETDATE() AS DATE), CAST(e.Siguiente_verificacion AS DATE)) AS dias_restantes,
                ${estadoVigenciaCase('e')} AS estado_vigencia
            FROM mae_equipo e
            LEFT JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador
            WHERE ${cond}
            ORDER BY e.Siguiente_verificacion, e.codigo
        `);
        const equipos = r.recordset;
        const kpis = {
            total: equipos.length,
            activos: equipos.filter((e) => e.estado === 'Activo').length,
            vencidos: equipos.filter((e) => e.estado_vigencia === 'vencido').length,
            // Igual que el KPI de Gestión de Equipos: activos que vencen en 0-30 días.
            porVencer: equipos.filter((e) => e.estado_vigencia === 'por_vencer' && e.estado === 'Activo').length,
            sinAsignar: equipos.filter((e) => !e.id_muestreador).length,
            retirados: equipos.filter((e) => e.estado_vigencia === 'retirado').length,
        };
        return { kpis, equipos };
    },

    getNextCorrelativo: async (tipo) => {
        try {
            const pool = await getConnection();
            const request = pool.request();
            request.input('tipo', sql.VarChar(8000), tipo);

            const query = `
                SELECT MAX(correlativo) as lastCorrelativo 
                FROM mae_equipo 
                WHERE tipoequipo = @tipo
            `;
            const result = await request.query(query);
            const raw = result.recordset[0].lastCorrelativo;
            const lastNum = (raw !== null && raw !== undefined && !isNaN(Number(raw))) ? Number(raw) : 0;
            return { nextCorrelativo: lastNum + 1 };
        } catch (error) {
            logger.error('Error in getNextCorrelativo service:', error);
            throw error;
        }
    },

    suggestNextCode: async (tipo, ubicacion, nombre = '') => {
        try {
            const pool = await getConnection();

            // 1. Try to find the most common sigla for this name or type
            const siglaRequest = pool.request();
            siglaRequest.input('tipo', sql.VarChar(8000), `%${tipo}%`);
            siglaRequest.input('nombre', sql.VarChar(8000), `%${nombre}%`);

            // Priority: Name match, then Type match
            const siglaQuery = `
                SELECT TOP 1 sigla 
                FROM mae_equipo 
                WHERE (nombre LIKE @nombre OR tipoequipo LIKE @tipo)
                AND sigla IS NOT NULL AND sigla != ''
                GROUP BY sigla 
                ORDER BY MAX(CASE WHEN nombre LIKE @nombre THEN 1 ELSE 0 END) DESC, COUNT(*) DESC
            `;
            const siglaResult = await siglaRequest.query(siglaQuery);

            let sigla = 'EQ'; // Default if none found
            // La sigla que Calidad registró para ese tipo en el catálogo manda sobre la que se deduce de otros equipos.
            let siglaCatalogo = null;
            if (nombre && await hayColumnasCatalogo(pool)) {
                const c = (await pool.request().input('n', sql.NVarChar(200), String(nombre).trim())
                    .query("SELECT TOP 1 sigla FROM mae_equipo_catalogo WHERE LTRIM(RTRIM(nombre)) = @n AND ISNULL(sigla, '') <> ''")).recordset[0];
                siglaCatalogo = c?.sigla ? String(c.sigla).trim() : null;
            }
            if (siglaCatalogo) {
                sigla = siglaCatalogo;
            } else if (siglaResult.recordset.length > 0 && siglaResult.recordset[0].sigla) {
                sigla = siglaResult.recordset[0].sigla;
            } else {
                // Fallback: common mappings
                const commonMappings = {
                    'Analizador': 'ANA',
                    'Balanza': 'BAL',
                    'Cámara': 'CAM',
                    'Centrífuga': 'CEN',
                    'GPS': 'GPS',
                    'Sistema de Posicionamiento Global': 'GPS',
                    'Molinete': 'MOL',
                    'Instrumento': 'INS',
                    'Medidor': 'MED',
                    'Multiparámetro': 'MPA',
                    'Phmetro': 'PHM',
                    'Sonda Caudal': 'MCA',
                    'Sonda': 'SON'
                };

                const searchStr = (nombre + ' ' + tipo).toLowerCase();
                for (const [key, val] of Object.entries(commonMappings)) {
                    if (searchStr.includes(key.toLowerCase())) {
                        sigla = val;
                        break;
                    }
                }
            }

            // 2. Find the previous equipment for this sigla to get its correlativo and code
            const corrRequest = pool.request();
            corrRequest.input('sigla', sql.VarChar(8000), sigla);
            const corrQuery = `
                SELECT TOP 1 
                    correlativo as lastCorrelativo, 
                    codigo as previousCode, 
                    CASE WHEN habilitado = 'S' THEN 'Activo' ELSE 'Inactivo' END as previousStatus
                FROM mae_equipo 
                WHERE sigla = @sigla
                ORDER BY correlativo DESC
            `;
            const corrResult = await corrRequest.query(corrQuery);

            let lastCorrelativo = 0;
            let previousCode = null;
            let previousStatus = null;

            if (corrResult.recordset.length > 0) {
                lastCorrelativo = Number(corrResult.recordset[0].lastCorrelativo) || 0;
                previousCode = corrResult.recordset[0].previousCode;
                previousStatus = corrResult.recordset[0].previousStatus;
            }

            const nextCorr = lastCorrelativo + 1;

            // 3. Format code: [Sigla].[Correlativo]/MA.[Ubicacion]
            const formattedCorr = String(nextCorr).padStart(2, '0');
            const suggestedCode = `${sigla}.${formattedCorr}/MA.${ubicacion}`;

            return {
                sigla,
                correlativo: nextCorr,
                suggestedCode,
                previousCode,
                previousStatus
            };
        } catch (error) {
            logger.error('Error in suggestNextCode service:', error);
            throw error;
        }
    },

    getEquipoById: async (id) => {
        try {
            const pool = await getConnection();
            await hasInvColumns(pool);
            const request = pool.request();
            request.input('id', sql.Int, id);

            // El formulario de edición hidrata desde acá, así que necesita el
            // documento de la revisión vigente para poder mostrarlo y decidir
            // si se reemplaza o se quita.
            const docsColumns = (await hasDocsColumns(pool)) ? `,
                    e.documento_nombre,
                    e.documento_ruta,
                    e.documento_fecha` : '';

            const query = `
                SELECT 
                    e.id_equipo,
                    e.codigo,
                    e.nombre,
                    e.tipoequipo as tipo,
                    CAST(ISNULL(e.es_fijo, 1) AS BIT) AS es_fijo,
                    e.sede as ubicacion,
                    FORMAT(e.Siguiente_verificacion, 'dd/MM/yyyy') as vigencia,
                    e.id_muestreador,
                    CASE WHEN e.habilitado = 'S' THEN 'Activo' ELSE 'Inactivo' END as estado,
                    m.nombre_muestreador as nombre_asignado,
                    m.habilitado as habilitado_muestreador,
                    e.sigla,
                    e.correlativo,
                    e.tienefc as tiene_fc,
                    e.error0,
                    e.error15,
                    e.error30,
                    e.equipo_asociado,
                    e.observacion,
                    e.visible_muestreador,
                    e.que_mide,
                    e.unidad_medida_textual,
                    e.unidad_medida_sigla,
                    e.informe,
                    e.fc0,
                    e.fc15,
                    e.fc30,
                    e.proveedor,
                    e.fecha_compra,
                    e.documento_compra,
                    e.n_documento_compra,
                    e.valor_unitario,
                    e.fecha_baja${invCols('e')}${altaCols('e')},
                    e.version,
                    CONVERT(VARCHAR(10), e.Ultima_verificacion, 23) as ultima_verificacion,
                    CONVERT(VARCHAR(10), e.Siguiente_verificacion, 23) as siguiente_verificacion,
                    e.Plazo_Vigencia as plazo_vigencia,
                    e.Estado as estado_equipo${docsColumns}
                FROM mae_equipo e
                LEFT JOIN mae_muestreador m ON e.id_muestreador = m.id_muestreador
                WHERE e.id_equipo = @id
            `;

            const result = await request.query(query);
            return result.recordset[0];
        } catch (error) {
            logger.error('Error in getEquipoById service:', error);
            throw error;
        }
    },

    // `transaction`: dentro de updateEquipo el historial ya tiene filas
    // modificadas (sin commit) por esa misma transacción; leer con otra conexión
    // se bloquea hasta el timeout de 15 s. `excludeVersion`: la versión vigente
    // no cuenta como "versión anterior a reutilizar".
    findMatchingVersion: async (id_equipo, data, transaction = null, excludeVersion = null) => {
        try {
            const request = transaction
                ? new sql.Request(transaction)
                : (await getConnection()).request();
            request.input('id_equipo', sql.Numeric(10, 0), Number(id_equipo));

            // Fetch all history entries for this equipment
            const result = await request.query('SELECT * FROM mae_equipo_historial WHERE id_equipo = @id_equipo ORDER BY version DESC');
            const history = result.recordset;

            for (const h of history) {
                if (excludeVersion && h.version === excludeVersion) continue;
                // Compare all relevant fields
                // Note: Use fuzzy comparison for numbers and handle nulls

                // Safe date comparison
                const hDate = h.fecha_vigencia ? h.fecha_vigencia.toISOString().split('T')[0] : null;
                const dDate = data.vigencia ? new Date(data.vigencia).toISOString().split('T')[0] : null;

                // Si data tiene documento_ruta, solo coincide si el documento también es igual
                // De lo contrario, no reutilizamos versiones cuando hay cambios de documento
                const docMatches = !Object.prototype.hasOwnProperty.call(data, 'documento_ruta') ||
                    ((h.documento_ruta || null) === (data.documento_ruta || null));

                const matches =
                    h.codigo === data.codigo &&
                    h.nombre === data.nombre &&
                    h.tipoequipo === data.tipo &&
                    h.sede === data.ubicacion &&
                    hDate === dDate &&
                    Number(h.id_muestreador) === Number(data.id_muestreador || 0) &&
                    h.habilitado === (data.estado === 'Activo' ? 'S' : 'N') &&
                    h.sigla === (data.sigla || '') &&
                    Number(h.correlativo) === Number(data.correlativo || 0) &&
                    h.tienefc === ((data.tiene_fc === 'SI' || data.tiene_fc === 'S') ? 'S' : 'N') &&
                    Number(h.error0) === Number(data.error0 || 0) &&
                    Number(h.error15) === Number(data.error15 || 0) &&
                    Number(h.error30) === Number(data.error30 || 0) &&
                    h.equipo_asociado === ((data.equipo_asociado === null || data.equipo_asociado === undefined || data.equipo_asociado === 'No Aplica') ? '0' : String(data.equipo_asociado)) &&
                    (h.observacion || '') === (data.observacion || '') &&
                    h.visible_muestreador === ((data.visible_muestreador === 'SI' || data.visible_muestreador === 'S') ? 'S' : 'N') &&
                    (h.que_mide || '') === (data.que_mide || '') &&
                    (h.unidad_medida_textual || '') === (data.unidad_medida_textual || '') &&
                    (h.unidad_medida_sigla || '') === (data.unidad_medida_sigla || '') &&
                    h.informe === ((data.informe === 'SI' || data.informe === 'S') ? 'S' : 'N') &&
                    docMatches;

                if (matches) return h.version;
            }
            return null;
        } catch (error) {
            logger.error('Error in findMatchingVersion:', error);
            return null; // Don't crash the whole save if matching fails
        }
    },

    createEquipo: async (data, userId = null) => {
        exigirDocumentoCompra(data);
        prepararAltaPendiente(data);
        aplicarBajaPorFecha(data);
        await fijarVisibilidad(await getConnection(), data);
        // Validate Vigencia (no aplica si el equipo queda fuera de servicio o dado de baja, ni a los equipos que se crean
        // desde la subida del inventario en Excel: esos se cargan tal como vienen, aunque su vigencia ya esté vencida).
        if (data.vigencia && !estadoSinVigenciaExigida(data.estado_equipo) && !data.origen_excel) {
            const vigenciaDate = new Date(data.vigencia);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            if (vigenciaDate < today) {
                const vigenciaStr = vigenciaDate.toISOString().split('T')[0];
                const todayStr = today.toISOString().split('T')[0];
                if (vigenciaStr < todayStr) { // Double check with strings to avoid timezone issues
                    throw Object.assign(new Error(`«Siguiente Revisión (Vigente hasta)» es ${vigenciaStr.split('-').reverse().join('-')}, una fecha ya pasada: ingrese una fecha desde hoy, o deje el equipo Fuera de Servicio o Dado de Baja.`), { statusCode: 400 });
                }
            }
        }
        const pool = await getConnection();
        await hasInvColumns(pool);
        aplicarModalidad(data);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            if (data.tipo_nuevo) await validarTipoNuevo(transaction, data, userId);
            await asegurarCodigoUnico(transaction, data.codigo);
            // 1. Generate new ID manually (Pattern from ficha.service.js)
            const idResult = await transaction.request()
                .query('SELECT ISNULL(MAX(id_equipo), 0) + 1 as NewId FROM mae_equipo');
            const newId = idResult.recordset[0].NewId;

            const request = new sql.Request(transaction);

            // Bind all inputs
            request.input('id_equipo', sql.Numeric(10, 0), newId);
            request.input('codigo', sql.VarChar(8000), data.codigo);
            request.input('nombre', sql.VarChar(8000), data.nombre);
            request.input('tipoequipo', sql.VarChar(8000), data.tipo);
            request.input('es_fijo', sql.Bit, (await fijoSegunTipo(await getConnection(), { codigo: data.codigo, sigla: data.sigla, tipo: data.tipo, nombre: data.nombre })) ? 1 : 0);
            request.input('sede', sql.VarChar(8000), data.ubicacion);
            request.input('fecha_vigencia', sql.Date, parseSqlDate(data.vigencia));
            request.input('id_muestreador', sql.Numeric(10, 0), data.id_muestreador || 0);
            // Anchos reales de mae_equipo (confirmados contra import_all_equipos.js, el script
            // que originalmente cargó la tabla): sigla VarChar(20), equipo_asociado VarChar(200).
            // Usar anchos más angostos acá rompe el protocolo TDS con cualquier valor real que
            // los supere — mismo tipo de bug ya confirmado y corregido para tienefc.
            // Si sigla/correlativo no vienen del body o vienen en 0, extraerlos del código (ej: "BAT.222/MA.PM" → sigla=BAT, correlativo=222)
            let siglaCreate = data.sigla || '';
            let correlativoCreate = Number(data.correlativo) || 0;
            if (data.codigo) {
                const cleanCod = data.codigo.trim();
                const m = cleanCod.match(/^([A-Za-z0-9_\-]+?)[.\- ]+(\d+)/) || cleanCod.match(/(\d+)/);
                if (m) {
                    if (!siglaCreate && m[1] && isNaN(Number(m[1]))) siglaCreate = m[1];
                    const numExtracted = parseInt(m[2] || m[1], 10);
                    if (!correlativoCreate || correlativoCreate === 0) {
                        correlativoCreate = numExtracted;
                    }
                }
            }
            request.input('sigla', sql.VarChar(20), siglaCreate);
            request.input('correlativo', sql.Numeric(10, 0), correlativoCreate);
            const tienefcCreate = (data.tiene_fc === 'SI' || data.tiene_fc === 'S') ? 'S' : 'N';
            request.input('tienefc', sql.VarChar(1), tienefcCreate);
            request.input('error0', sql.Numeric(10, 1), isNaN(parseFloat(data.error0)) ? 0 : parseFloat(data.error0));
            request.input('error15', sql.Numeric(10, 1), isNaN(parseFloat(data.error15)) ? 0 : parseFloat(data.error15));
            request.input('error30', sql.Numeric(10, 1), isNaN(parseFloat(data.error30)) ? 0 : parseFloat(data.error30));
            request.input('fc0', sql.Numeric(10, 1), calcularFC(data.error0, tienefcCreate));
            request.input('fc15', sql.Numeric(10, 1), calcularFC(data.error15, tienefcCreate));
            request.input('fc30', sql.Numeric(10, 1), calcularFC(data.error30, tienefcCreate));
            request.input('proveedor', sql.NVarChar(200), data.proveedor || null);
            request.input('fecha_compra', sql.Date, parseSqlDate(data.fecha_compra) || null);
            request.input('documento_compra', sql.NVarChar(50), data.documento_compra || null);
            request.input('n_documento_compra', sql.NVarChar(50), data.n_documento_compra || null);
            request.input('valor_unitario', sql.Numeric(12, 2), montoONull(data.valor_unitario));
            request.input('fecha_baja', sql.Date, parseSqlDate(data.fecha_baja) || null);
            invInputs(request, data);
            request.input('equipo_asociado', sql.VarChar(200), (data.equipo_asociado === null || data.equipo_asociado === undefined || data.equipo_asociado === 'No Aplica') ? '0' : String(data.equipo_asociado));
            request.input('observacion', sql.VarChar(8000), ordenarObservacion(data.observacion) || '');
            request.input('visible_muestreador', sql.VarChar(1), (data.visible_muestreador === 'SI' || data.visible_muestreador === 'S') ? 'S' : 'N');
            request.input('que_mide', sql.VarChar(8000), data.que_mide || '');
            request.input('unidad_medida_textual', sql.VarChar(8000), data.unidad_medida_textual || '');
            request.input('unidad_medida_sigla', sql.VarChar(8000), data.unidad_medida_sigla || '');
            request.input('informe', sql.VarChar(1), (data.informe === 'SI' || data.informe === 'S') ? 'S' : 'N');
            request.input('ultima_verificacion', sql.Date, parseSqlDate(data.ultima_verificacion) || null);
            request.input('siguiente_verificacion', sql.Date, parseSqlDate(data.siguiente_verificacion) || null);
            request.input('plazo_vigencia', sql.VarChar(500), data.plazo_vigencia || null);
            // Estado sincroniza con habilitado: Dado de Baja o Fuera de Servicio → 'N', Operativo
            // u otro valor → lo que vino de "estado". Un solo request.input('habilitado', ...):
            // mssql no permite declarar el mismo parámetro dos veces.
            const estadoEquipoCreate = normalizarEstadoEquipo(data.estado_equipo);
            const estadoEquipoCreateL = estadoEquipoCreate ? estadoEquipoCreate.toLowerCase() : '';
            const habilitadoCreate = (estadoEquipoCreateL.includes('baja') || estadoEquipoCreateL.includes('fuera de servicio'))
                ? 'N'
                : (data.estado === 'Activo' ? 'S' : 'N');
            request.input('habilitado', sql.VarChar(1), habilitadoCreate);
            request.input('estado_equipo', sql.VarChar(100), estadoEquipoCreate);

            const queryMain = `
                INSERT INTO mae_equipo (
                    id_equipo, codigo, nombre, tipoequipo, sede, fecha_vigencia, id_muestreador, habilitado,
                    sigla, correlativo, tienefc, error0, error15, error30, equipo_asociado,
                    observacion, visible_muestreador, que_mide, unidad_medida_textual, unidad_medida_sigla, informe, version,
                    Ultima_verificacion, Siguiente_verificacion, Plazo_Vigencia, Estado,
                    fc0, fc15, fc30, proveedor, fecha_compra, documento_compra, n_documento_compra, valor_unitario, fecha_baja, es_fijo${invCols()}
                ) VALUES (
                    @id_equipo, @codigo, @nombre, @tipoequipo, @sede, @fecha_vigencia, @id_muestreador, @habilitado,
                    @sigla, @correlativo, @tienefc, @error0, @error15, @error30, @equipo_asociado,
                    @observacion, @visible_muestreador, @que_mide, @unidad_medida_textual, @unidad_medida_sigla, @informe, 'v1',
                    @ultima_verificacion, @siguiente_verificacion, @plazo_vigencia, @estado_equipo,
                    @fc0, @fc15, @fc30, @proveedor, @fecha_compra, @documento_compra, @n_documento_compra, @valor_unitario, @fecha_baja, @es_fijo${invVals()}
                );
            `;

            await request.query(queryMain);
            await guardarAlta(transaction, newId, data);

            await transaction.commit();
            if (data.tipo_nuevo) await registrarTipoEnCatalogo(pool, data);
            sincronizarEquiposDeMuestreadores([data.id_muestreador]);
            return { id: newId, ...data };
        } catch (error) {
            try { await transaction.rollback(); } catch (rollbackError) {}
            logger.error('Error in createEquipo service:', error);
            throw error;
        }
    },

    createEquiposBulk: async (equiposData, userId = null) => {
        if (!Array.isArray(equiposData) || equiposData.length === 0) {
            throw new Error('No hay equipos para crear');
        }
        equiposData.forEach(exigirDocumentoCompra);
        equiposData.forEach(prepararAltaPendiente);

        const pool = await getConnection();
        // En un alta de tipo nuevo todos los equipos son de ese tipo y comparten lo que se definió para él;
        // si no, cada uno (p. ej. cada fila del Excel) toma la de su tipo en el catálogo.
        const tipoNuevo = !!equiposData[0]?.tipo_nuevo;
        for (const d of equiposData) {
            if (tipoNuevo) d.visible_muestreador = equiposData[0].visible_muestreador;
            await fijarVisibilidad(pool, d, { tipoNuevo });
        }
        await hasInvColumns(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            
            // 1. Get initial ID
            const idResult = await transaction.request()
                .query('SELECT ISNULL(MAX(id_equipo), 0) as MaxId FROM mae_equipo');
            let currentId = Number(idResult.recordset[0].MaxId);

            const results = [];

            const codigosDelLote = new Set();
            // Varios equipos de un tipo nuevo: la sigla se valida con el primero (los demás la comparten).
            if (equiposData[0]?.tipo_nuevo) {
                await validarTipoNuevo(transaction, equiposData[0], userId);
                for (const d of equiposData.slice(1)) {
                    const msg = validarCodigoTipoNuevo(d.codigo, d.ubicacion);
                    if (msg) throw errorValidacion(`${d.codigo}: ${msg}`);
                }
            }
            for (const data of equiposData) {
                currentId++;
                aplicarModalidad(data);
                const codigoLote = String(data.codigo ?? '').trim().toLowerCase();
                if (codigoLote && codigosDelLote.has(codigoLote)) throw new Error(`El código ${data.codigo} está repetido dentro del lote.`);
                codigosDelLote.add(codigoLote);
                await asegurarCodigoUnico(transaction, data.codigo);
                const request = new sql.Request(transaction);

                // Bind all inputs
                request.input('id_equipo', sql.Numeric(10, 0), currentId);
                request.input('codigo', sql.VarChar(8000), data.codigo);
                request.input('nombre', sql.VarChar(8000), data.nombre);
                request.input('tipoequipo', sql.VarChar(8000), data.tipo);
                request.input('es_fijo', sql.Bit, (await fijoSegunTipo(await getConnection(), { codigo: data.codigo, sigla: data.sigla, tipo: data.tipo, nombre: data.nombre })) ? 1 : 0);
                request.input('sede', sql.VarChar(8000), data.ubicacion);
                request.input('fecha_vigencia', sql.Date, parseSqlDate(data.vigencia));
                request.input('id_muestreador', sql.Numeric(10, 0), data.id_muestreador || 0);
                request.input('habilitado', sql.VarChar(1), data.estado === 'Activo' ? 'S' : 'N');
                request.input('sigla', sql.VarChar(20), data.sigla || '');
                request.input('correlativo', sql.Numeric(10, 0), data.correlativo || 0);
                const tienefcBulk = (data.tiene_fc === 'SI' || data.tiene_fc === 'S') ? 'S' : 'N';
                request.input('tienefc', sql.VarChar(1), tienefcBulk);
                request.input('error0', sql.Numeric(10, 1), isNaN(parseFloat(data.error0)) ? 0 : parseFloat(data.error0));
                request.input('error15', sql.Numeric(10, 1), isNaN(parseFloat(data.error15)) ? 0 : parseFloat(data.error15));
                request.input('error30', sql.Numeric(10, 1), isNaN(parseFloat(data.error30)) ? 0 : parseFloat(data.error30));
                request.input('fc0', sql.Numeric(10, 1), calcularFC(data.error0, tienefcBulk));
                request.input('fc15', sql.Numeric(10, 1), calcularFC(data.error15, tienefcBulk));
                request.input('fc30', sql.Numeric(10, 1), calcularFC(data.error30, tienefcBulk));
                request.input('proveedor', sql.NVarChar(200), data.proveedor || null);
                request.input('fecha_compra', sql.Date, parseSqlDate(data.fecha_compra) || null);
                request.input('documento_compra', sql.NVarChar(50), data.documento_compra || null);
                request.input('n_documento_compra', sql.NVarChar(50), data.n_documento_compra || null);
                request.input('valor_unitario', sql.Numeric(12, 2), montoONull(data.valor_unitario));
                request.input('fecha_baja', sql.Date, parseSqlDate(data.fecha_baja) || null);
                invInputs(request, data);
                request.input('equipo_asociado', sql.VarChar(200), (data.equipo_asociado === null || data.equipo_asociado === undefined || data.equipo_asociado === 'No Aplica') ? '0' : String(data.equipo_asociado));
                request.input('observacion', sql.VarChar(8000), ordenarObservacion(data.observacion) || '');
                request.input('visible_muestreador', sql.VarChar(1), (data.visible_muestreador === 'SI' || data.visible_muestreador === 'S') ? 'S' : 'N');
                request.input('que_mide', sql.VarChar(8000), data.que_mide || '');
                request.input('unidad_medida_textual', sql.VarChar(8000), data.unidad_medida_textual || '');
                request.input('unidad_medida_sigla', sql.VarChar(8000), data.unidad_medida_sigla || '');
                request.input('informe', sql.VarChar(1), (data.informe === 'SI' || data.informe === 'S') ? 'S' : 'N');
                request.input('ultima_verificacion', sql.Date, parseSqlDate(data.ultima_verificacion) || null);
                request.input('siguiente_verificacion', sql.Date, parseSqlDate(data.siguiente_verificacion) || null);
                request.input('plazo_vigencia', sql.VarChar(500), data.plazo_vigencia || null);
                request.input('estado_equipo', sql.VarChar(100), normalizarEstadoEquipo(data.estado_equipo));

                const queryMain = `
                    INSERT INTO mae_equipo (
                        id_equipo, codigo, nombre, tipoequipo, sede, fecha_vigencia, id_muestreador, habilitado,
                        sigla, correlativo, tienefc, error0, error15, error30, equipo_asociado,
                        observacion, visible_muestreador, que_mide, unidad_medida_textual, unidad_medida_sigla, informe, version,
                        Ultima_verificacion, Siguiente_verificacion, Plazo_Vigencia, Estado,
                        fc0, fc15, fc30, proveedor, fecha_compra, documento_compra, n_documento_compra, valor_unitario, fecha_baja, es_fijo${invCols()}
                    ) VALUES (
                        @id_equipo, @codigo, @nombre, @tipoequipo, @sede, @fecha_vigencia, @id_muestreador, @habilitado,
                        @sigla, @correlativo, @tienefc, @error0, @error15, @error30, @equipo_asociado,
                        @observacion, @visible_muestreador, @que_mide, @unidad_medida_textual, @unidad_medida_sigla, @informe, 'v1',
                        @ultima_verificacion, @siguiente_verificacion, @plazo_vigencia, @estado_equipo,
                        @fc0, @fc15, @fc30, @proveedor, @fecha_compra, @documento_compra, @n_documento_compra, @valor_unitario, @fecha_baja, @es_fijo${invVals()}
                    );
                `;

                await request.query(queryMain);
                await guardarAlta(transaction, currentId, data);
                results.push({ id: currentId, ...data });
            }

            await transaction.commit();
            if (equiposData[0]?.tipo_nuevo) await registrarTipoEnCatalogo(pool, equiposData[0]);
            sincronizarEquiposDeMuestreadores(results.map((r) => r.id_muestreador));
            return results;
        } catch (error) {
            try { await transaction.rollback(); } catch (rollbackError) {}
            logger.error('Error in createEquiposBulk service:', error);
            throw error;
        }
    },

    // `txExterna`: transacción ya abierta por quien llama (ej. la firma de una
    // verificación de temperatura, que actualiza el equipo y cierra la ficha
    // juntos). En ese caso no se abre, confirma ni revierte acá: lo hace el
    // llamador. Sin ella, se maneja una transacción propia como siempre.
    updateEquipo: async (id, data, userId = null, txExterna = null) => {
        const pool = await getConnection();
        await hasInvColumns(pool);
        // Si la migración 003 todavía no corrió, el equipo se actualiza igual:
        // simplemente sin la parte del documento (ver hasDocsColumns).
        const docsColumnsOk = await hasDocsColumns(pool);
        const transaction = txExterna || new sql.Transaction(pool);
        const propia = !txExterna;
        try {
            if (propia) await transaction.begin();

            // 1. Fetch CURRENT state (to move to history and check date)
            const currentRequest = new sql.Request(transaction);
            currentRequest.input('id', sql.Int, id);
            const currentResult = await currentRequest.query('SELECT * FROM mae_equipo WHERE id_equipo = @id');
            const current = currentResult.recordset[0];

            if (!current) throw new Error('Equipo no encontrado');
            aplicarModalidad(data, current);
            aplicarBajaPorFecha(data, current);
            // Sin Puesta en Marcha aprobada el equipo queda Fuera de Servicio: solo la aprobación (que limpia la marca en
            // el mismo cambio) lo deja Operativo. Darlo de baja sí se puede.
            if (current.pendiente_pm && data.pendiente_pm !== false && String(data.estado_equipo || '').toLowerCase() === 'operativo') {
                throw Object.assign(new Error('El equipo está pendiente de su Puesta en Marcha: queda Fuera de Servicio hasta que se apruebe (firmas del Área Técnica y de Gestión de Calidad).'), { statusCode: 409 });
            }
            // Con una Puesta en Marcha abierta (por rellenar, por firmar o rechazada sin reemplazar) el equipo no pasa a
            // Operativo: solo el visto bueno de Gestión de Calidad lo habilita (la marca APROBADA antes de cambiar el estado).
            if (String(data.estado_equipo || '').toLowerCase() === 'operativo' && !/operativo/i.test(current.Estado || '')) {
                const pem = (await new sql.Request(transaction).input('eq', sql.Numeric(10, 0), Number(id)).query(`
                    IF OBJECT_ID('mae_puesta_marcha', 'U') IS NOT NULL
                        SELECT TOP 1 id_puesta_marcha, estado FROM mae_puesta_marcha
                        WHERE id_equipo = @eq AND ${SQL_PUESTA_ABIERTA} ORDER BY id_puesta_marcha DESC`)).recordset?.[0];
                if (pem) {
                    throw Object.assign(new Error(`El equipo tiene su Puesta en Marcha N° ${pem.id_puesta_marcha} en curso: queda Fuera de Servicio hasta el visto bueno de Gestión de Calidad.`), { statusCode: 409 });
                }
            }
            // Una ficha de entrega en firma lo dejó Fuera de Servicio: vuelve a Operativo solo con la firma de quien
            // recibe y la del responsable de entrega (services/fichaFirmaHabilitacion.js), no a mano.
            if (String(data.estado_equipo || '').toLowerCase() === 'operativo' && !/operativo/i.test(current.Estado || '')) {
                const bloqueo = (await new sql.Request(transaction).input('eq', sql.Numeric(10, 0), Number(id)).query(`
                    IF OBJECT_ID('mae_ficha_firma', 'U') IS NOT NULL
                        SELECT TOP 1 id_ficha_firma FROM mae_ficha_firma
                        WHERE id_equipo = @eq AND tipo_ficha = 'ENTREGA' AND estado = 'PENDIENTE'
                          AND JSON_VALUE(datos, '$.estado_equipo_previo') IS NOT NULL AND JSON_VALUE(datos, '$.habilitado_en') IS NULL`)).recordset?.[0];
                if (bloqueo) {
                    throw Object.assign(new Error(`El equipo tiene una ficha de entrega en firma (N° ${bloqueo.id_ficha_firma}): queda Fuera de Servicio hasta que firmen quien lo recibe y el responsable de entrega.`), { statusCode: 409 });
                }
            }

            // --- REFINED DATE VALIDATION ---
            // Only validate if a NEW date is provided and it's different from the current one
            if (data.vigencia) {
                const incomingDate = parseSqlDate(data.vigencia);
                const currentVigDate = current.fecha_vigencia ? new Date(current.fecha_vigencia) : null;

                const toYMD = (d) => {
                    if (!d || isNaN(d.getTime())) return null;
                    const year = d.getUTCFullYear();
                    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
                    const day = String(d.getUTCDate()).padStart(2, '0');
                    return `${year}-${month}-${day}`;
                };

                const vigStr = toYMD(incomingDate);
                const currentVigStr = toYMD(currentVigDate);

                logger.debug('DEBUG updateEquipo Date Validation:', {
                    vigenciaInput: data.vigencia,
                    incomingDate: incomingDate?.toISOString(),
                    currentVigDate: currentVigDate?.toISOString(),
                    vigStr,
                    currentVigStr,
                    hasChanged: vigStr !== currentVigStr
                });

                // Only throw error if the user is TRYING to set a NEW date that is in the past
                // Si el equipo queda fuera de servicio o dado de baja, su vigencia puede estar vencida.
                const estadoFinal = Object.prototype.hasOwnProperty.call(data, 'estado_equipo') ? data.estado_equipo : current.Estado;
                if (vigStr && vigStr !== currentVigStr && !estadoSinVigenciaExigida(estadoFinal)) {
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);
                    const todayStr = toYMD(today);

                    if (vigStr < todayStr) {
                        throw Object.assign(new Error(`«Siguiente Revisión (Vigente hasta)» es ${vigStr.split('-').reverse().join('-')}, una fecha ya pasada: ingrese una fecha desde hoy, o deje el equipo Fuera de Servicio o Dado de Baja.`), { statusCode: 400 });
                    }
                }
            }
            // -------------------------------

            // 2. Count existing history entries to determine version
            const countRequest = new sql.Request(transaction);
            countRequest.input('id_equipo', sql.Numeric(10, 0), Number(id));
            const countResult = await countRequest.query('SELECT COUNT(*) as total FROM mae_equipo_historial WHERE id_equipo = @id_equipo');
            const versionNum = countResult.recordset[0].total + 1;
            // const nextVersionLabel = `v${versionNum + 1}`; // This will be determined dynamically

            // 3. ARCHIVE CURRENT state into History (Upsert)
            const checkHistReq = new sql.Request(transaction);
            checkHistReq.input('id_equipo', sql.Numeric(10, 0), Number(id));
            checkHistReq.input('version', sql.VarChar(10), current.version || 'v1');
            const checkHistRes = await checkHistReq.query('SELECT id_historial FROM mae_equipo_historial WHERE id_equipo = @id_equipo AND version = @version');

            if (checkHistRes.recordset.length > 0) {
                // UPDATE existing history entry — refresh timestamp AND record who made this edit
                const updHistReq = new sql.Request(transaction);
                updHistReq.input('id_h', sql.Numeric(10, 0), checkHistRes.recordset[0].id_historial);
                updHistReq.input('usuario_cambio', sql.Numeric(10, 0), userId);
                await updHistReq.query('UPDATE mae_equipo_historial SET fecha_cambio = GETDATE(), usuario_cambio = @usuario_cambio WHERE id_historial = @id_h');
            } else {
                // El documento viaja con la versión que se archiva: la mantención
                // anterior conserva su informe y el nuevo queda en mae_equipo como
                // el de la revisión vigente.
                await insertHistorialSnapshot(transaction, current, current.version || 'v1', userId, docsColumnsOk);
            }

            // 4. Update Main Table with NEW data and increment version
            const requestMain = new sql.Request(transaction);
            requestMain.input('id', sql.Int, id);

            // Partial Update Support: If a field is missing in 'data', use 'current' value
            const nuevoCodigo = data.hasOwnProperty('codigo') ? data.codigo : current.codigo;
            requestMain.input('codigo', sql.VarChar(8000), nuevoCodigo);
            requestMain.input('nombre', sql.VarChar(8000), data.hasOwnProperty('nombre') ? data.nombre : current.nombre);
            requestMain.input('tipoequipo', sql.VarChar(8000), data.hasOwnProperty('tipo') ? data.tipo : current.tipoequipo);
            requestMain.input('es_fijo', sql.Bit, (await fijoSegunTipo(await getConnection(), {
                codigo: nuevoCodigo,
                sigla: data.hasOwnProperty('sigla') ? data.sigla : current.sigla,
                tipo: data.hasOwnProperty('tipo') ? data.tipo : current.tipoequipo,
                nombre: data.hasOwnProperty('nombre') ? data.nombre : current.nombre,
            })) ? 1 : 0);
            requestMain.input('sede', sql.VarChar(8000), data.hasOwnProperty('ubicacion') ? data.ubicacion : current.sede);

            // Fix for EPARAM error: Ensure date is properly parsed before binding
            const vigDate = data.hasOwnProperty('vigencia') ? data.vigencia : current.fecha_vigencia;
            requestMain.input('fecha_vigencia', sql.Date, parseSqlDate(vigDate));

            requestMain.input('id_muestreador', sql.Numeric(10, 0), data.hasOwnProperty('id_muestreador') ? data.id_muestreador : (current.id_muestreador || 0));
            // Si el estado_equipo se cambió explícitamente a 'baja'/'fuera de servicio' u
            // 'operativo', sincronizar el flag habilitado AQUÍ (un solo .input) para no generar
            // el error "A parameter with this name already exists" de mssql.
            const estadoEqFinal = data.hasOwnProperty('estado_equipo') ? normalizarEstadoEquipo(data.estado_equipo) : current.Estado;
            let habilitadoFinal = data.hasOwnProperty('estado') ? (data.estado === 'Activo' ? 'S' : 'N') : current.habilitado;
            if (estadoEqFinal) {
                const eL = estadoEqFinal.toLowerCase();
                if (eL.includes('baja') || eL.includes('fuera de servicio')) habilitadoFinal = 'N';
                else if (eL.includes('operativo')) habilitadoFinal = 'S';
            }
            requestMain.input('habilitado', sql.VarChar(1), habilitadoFinal);
            // Ancho real de mae_equipo.sigla (ver nota en createEquipo) es VarChar(20), no 10.
            let siglaUpdate = data.hasOwnProperty('sigla') ? (data.sigla || '') : (current.sigla || '');
            let corrUpdate = data.hasOwnProperty('correlativo') ? Number(data.correlativo) : Number(current.correlativo);
            if (nuevoCodigo && (!corrUpdate || isNaN(corrUpdate) || corrUpdate === 0)) {
                const cleanCod = nuevoCodigo.trim();
                const m = cleanCod.match(/^([A-Za-z0-9_\-]+?)[.\- ]+(\d+)/) || cleanCod.match(/(\d+)/);
                if (m) {
                    corrUpdate = parseInt(m[2] || m[1], 10);
                }
            }
            requestMain.input('sigla', sql.VarChar(20), siglaUpdate);
            requestMain.input('correlativo', sql.Numeric(10, 0), isNaN(corrUpdate) ? 0 : corrUpdate);
            // flagSN normaliza siempre a 1 char — hay ~655 equipos con tienefc='Si' (2
            // chars) heredado de antes de que la app normalizara este flag; bindearlo
            // crudo contra un parámetro VarChar(1) rompe el protocolo TDS.
            const tienefcFinal = data.hasOwnProperty('tiene_fc') ? flagSN(data.tiene_fc, 'N') : flagSN(current.tienefc, 'N');
            requestMain.input('tienefc', sql.VarChar(1), tienefcFinal);

            const error0 = data.hasOwnProperty('error0') ? data.error0 : current.error0;
            requestMain.input('error0', sql.Numeric(10, 1), isNaN(parseFloat(error0)) ? 0 : parseFloat(error0));

            const error15 = data.hasOwnProperty('error15') ? data.error15 : current.error15;
            requestMain.input('error15', sql.Numeric(10, 1), isNaN(parseFloat(error15)) ? 0 : parseFloat(error15));

            const error30 = data.hasOwnProperty('error30') ? data.error30 : current.error30;
            requestMain.input('error30', sql.Numeric(10, 1), isNaN(parseFloat(error30)) ? 0 : parseFloat(error30));

            // Factor de Corrección: se recalcula siempre a partir del Error y del flag
            // tienefc vigentes (hayan cambiado o no en este update) — así, si se
            // desmarca "Tiene Factor de Corrección" sin tocar el Error, el FC queda
            // en null igual, en vez de conservar un valor stale.
            requestMain.input('fc0', sql.Numeric(10, 1), calcularFC(error0, tienefcFinal));
            requestMain.input('fc15', sql.Numeric(10, 1), calcularFC(error15, tienefcFinal));
            requestMain.input('fc30', sql.Numeric(10, 1), calcularFC(error30, tienefcFinal));

            requestMain.input('proveedor', sql.NVarChar(200), data.hasOwnProperty('proveedor') ? (data.proveedor || null) : (current.proveedor || null));
            requestMain.input('fecha_compra', sql.Date, parseSqlDate(data.hasOwnProperty('fecha_compra') ? data.fecha_compra : current.fecha_compra) || null);
            requestMain.input('documento_compra', sql.NVarChar(50), data.hasOwnProperty('documento_compra') ? (data.documento_compra || null) : (current.documento_compra || null));
            requestMain.input('n_documento_compra', sql.NVarChar(50), data.hasOwnProperty('n_documento_compra') ? (data.n_documento_compra || null) : (current.n_documento_compra || null));
            requestMain.input('valor_unitario', sql.Numeric(12, 2), montoONull(data.hasOwnProperty('valor_unitario') ? data.valor_unitario : current.valor_unitario));
            requestMain.input('fecha_baja', sql.Date, parseSqlDate(data.hasOwnProperty('fecha_baja') ? data.fecha_baja : current.fecha_baja) || null);
            // Datos de inventario: lo que mande el formulario; si no viene el campo, se conserva.
            invInputs(requestMain, Object.fromEntries(CAMPOS_ACTIVOS.map((c) => [c.campo, Object.prototype.hasOwnProperty.call(data, c.campo) ? data[c.campo] : current[c.campo]])));

            const eqAsoc = data.hasOwnProperty('equipo_asociado') ? data.equipo_asociado : current.equipo_asociado;
            requestMain.input('equipo_asociado', sql.VarChar(200), (eqAsoc === null || eqAsoc === undefined || eqAsoc === 'No Aplica') ? '0' : String(eqAsoc));

            // La observación se guarda con sus líneas ordenadas por fecha (más nueva abajo). Lo que llega en
            // observacion_agregada (la observación obligatoria de una actualización o de una revisión) se
            // pone al final, debajo de todo lo anterior, sin reordenarse con las fechas de las otras líneas.
            const observacionBase = data.hasOwnProperty('observacion') ? (ordenarObservacion(data.observacion) || '') : (current.observacion || '');
            const observacionAgregada = String(data.observacion_agregada ?? '').trim();
            requestMain.input('observacion', sql.VarChar(8000), [String(observacionBase).trim(), observacionAgregada].filter(Boolean).join('\n'));

            const visMuest = await visibilidadParaGuardar(transaction, {
                codigo: data.codigo ?? current.codigo,
                sigla: data.sigla ?? current.sigla,
                tipo: data.hasOwnProperty('tipo') ? data.tipo : current.tipoequipo,
                nombre: data.nombre ?? current.nombre,
            }, String(current.visible_muestreador || '').trim());
            data.visible_muestreador = visMuest;
            requestMain.input('visible_muestreador', sql.VarChar(1), visMuest);

            requestMain.input('que_mide', sql.VarChar(8000), data.hasOwnProperty('que_mide') ? (data.que_mide || '') : (current.que_mide || ''));
            requestMain.input('unidad_medida_textual', sql.VarChar(8000), data.hasOwnProperty('unidad_medida_textual') ? (data.unidad_medida_textual || '') : (current.unidad_medida_textual || ''));
            requestMain.input('unidad_medida_sigla', sql.VarChar(8000), data.hasOwnProperty('unidad_medida_sigla') ? (data.unidad_medida_sigla || '') : (current.unidad_medida_sigla || ''));

            const inf = data.hasOwnProperty('informe') ? data.informe : current.informe;
            requestMain.input('informe', sql.VarChar(1), (inf === 'SI' || inf === 'S') ? 'S' : 'N');

            // Campos nuevos
            const ultVerif = data.hasOwnProperty('ultima_verificacion') ? data.ultima_verificacion : current.Ultima_verificacion;
            requestMain.input('ultima_verificacion', sql.Date, parseSqlDate(ultVerif) || null);

            const sigVerif = data.hasOwnProperty('siguiente_verificacion') ? data.siguiente_verificacion : current.Siguiente_verificacion;
            requestMain.input('siguiente_verificacion', sql.Date, parseSqlDate(sigVerif) || null);

            requestMain.input('plazo_vigencia', sql.VarChar(500), data.hasOwnProperty('plazo_vigencia') ? (data.plazo_vigencia || null) : (current.Plazo_Vigencia || null));

            requestMain.input('estado_equipo', sql.VarChar(100), estadoEqFinal || null);

            // Increment version based on current OR reuse if matches history
            let nextVersionLabel;
            const matchingVersion = await equipoService.findMatchingVersion(id, data, transaction, current.version || 'v1');

            if (matchingVersion) {
                nextVersionLabel = matchingVersion;
            } else {
                const currentVersionNum = (current.version && current.version.startsWith('v')) ? parseInt(current.version.substring(1)) : 1;
                nextVersionLabel = `v${currentVersionNum + 1}`;
            }

            requestMain.input('version', sql.VarChar(10), nextVersionLabel);

            // documento_* solo se toca si el formulario mandó el campo: un update
            // parcial (ej. activar/desactivar desde el listado) no debe borrar el
            // informe de la última mantención. Mandar documento_ruta en null es la
            // forma explícita de quitarlo.
            let docSet = '';
            if (docsColumnsOk && Object.prototype.hasOwnProperty.call(data, 'documento_ruta')) {
                requestMain.input('doc_nombre', sql.NVarChar(200), data.documento_ruta ? (data.documento_nombre || null) : null);
                requestMain.input('doc_ruta', sql.NVarChar(500), data.documento_ruta || null);
                docSet = `,
                    documento_nombre = @doc_nombre,
                    documento_ruta = @doc_ruta,
                    documento_fecha = CASE
                        WHEN @doc_ruta IS NULL THEN NULL
                        WHEN @doc_ruta <> ISNULL(documento_ruta, '') THEN GETDATE()
                        ELSE documento_fecha
                    END`;
            }

            const queryUpdate = `
                UPDATE mae_equipo 
                SET codigo = @codigo,
                    nombre = @nombre,
                    tipoequipo = @tipoequipo,
                    es_fijo = @es_fijo,
                    sede = @sede,
                    fecha_vigencia = @fecha_vigencia,
                    id_muestreador = @id_muestreador,
                    habilitado = @habilitado,
                    sigla = @sigla,
                    correlativo = @correlativo,
                    tienefc = @tienefc,
                    error0 = @error0,
                    error15 = @error15,
                    error30 = @error30,
                    equipo_asociado = @equipo_asociado,
                    observacion = @observacion,
                    visible_muestreador = @visible_muestreador,
                    que_mide = @que_mide,
                    unidad_medida_textual = @unidad_medida_textual,
                    unidad_medida_sigla = @unidad_medida_sigla,
                    informe = @informe,
                    Ultima_verificacion = @ultima_verificacion,
                    Siguiente_verificacion = @siguiente_verificacion,
                    Plazo_Vigencia = @plazo_vigencia,
                    Estado = @estado_equipo,
                    fc0 = @fc0,
                    fc15 = @fc15,
                    fc30 = @fc30,
                    proveedor = @proveedor,
                    fecha_compra = @fecha_compra,
                    documento_compra = @documento_compra,
                    n_documento_compra = @n_documento_compra,
                    valor_unitario = @valor_unitario,
                    fecha_baja = @fecha_baja${invSet()},
                    version = @version${docSet}
                WHERE id_equipo = @id
            `;
            // Si el código cambió, cualquier OTRO equipo que lo tuviera guardado como
            // "equipo asociado" (es una referencia por texto, no por FK) se actualiza acá
            // mismo al código nuevo, dentro de la misma transacción — si no, ese vínculo
            // quedaba apuntando en silencio a un código que ya no existe.
            if (nuevoCodigo && current.codigo && nuevoCodigo !== current.codigo) {
                await new sql.Request(transaction)
                    .input('codigoViejo', sql.VarChar(200), current.codigo)
                    .input('codigoNuevo', sql.VarChar(200), nuevoCodigo)
                    .input('idActual', sql.Int, id)
                    .query(`
                        UPDATE mae_equipo
                        SET equipo_asociado = @codigoNuevo
                        WHERE equipo_asociado = @codigoViejo AND id_equipo != @idActual
                    `);
                // Lo mismo con los equipos de los muestreos: cada fila guarda el código del equipo (codigo_equipo) y los documentos
                // unen por ese código. Sin esto, tras un traspaso de sede el equipo dejaría de aparecer en los muestreos ya creados.
                await new sql.Request(transaction)
                    .input('codigoViejo', sql.VarChar(100), current.codigo)
                    .input('codigoNuevo', sql.VarChar(100), nuevoCodigo)
                    .query(`
                        UPDATE App_Ma_Equipos_MUESTREOS
                        SET codigo_equipo = @codigoNuevo
                        WHERE codigo_equipo = @codigoViejo
                    `);
            }

            await requestMain.query(queryUpdate);
            // Requisitos del equipo y la marca de «pendiente de puesta en marcha» (la limpia la aprobación de la PM).
            await guardarAlta(transaction, id, data);

            // La versión nueva también queda en el historial con su documento
            // (documento_nombre/ruta/fecha), no solo en mae_equipo: hasta ahora
            // llegaba al historial recién en la edición siguiente. Si se reutilizó
            // una versión anterior, esa fila ya existe y no se toca.
            if (!matchingVersion) {
                const freshRes = await new sql.Request(transaction)
                    .input('id', sql.Int, id)
                    .query('SELECT * FROM mae_equipo WHERE id_equipo = @id');
                const fresh = freshRes.recordset[0];
                const existeRes = await new sql.Request(transaction)
                    .input('id_equipo', sql.Numeric(10, 0), Number(id))
                    .input('version', sql.VarChar(10), nextVersionLabel)
                    .query('SELECT 1 AS existe FROM mae_equipo_historial WHERE id_equipo = @id_equipo AND version = @version');
                if (fresh && existeRes.recordset.length === 0) {
                    await insertHistorialSnapshot(transaction, fresh, nextVersionLabel, userId, docsColumnsOk);
                }
            }

            if (propia) await transaction.commit();
            if (propia && Object.prototype.hasOwnProperty.call(data, 'id_muestreador')) sincronizarEquiposDeMuestreadores([data.id_muestreador]);
            return { id, ...data, version: nextVersionLabel };
        } catch (error) {
            if (propia) { try { await transaction.rollback(); } catch (rollbackError) {} }
            logger.error('Error in updateEquipo service:', error);
            throw error;
        }
    },

    getEquipoHistorial: async (id) => {
        try {
            const parsedId = Number(id);
            if (!Number.isInteger(parsedId) || parsedId <= 0) throw new Error('ID de equipo inválido');
            const pool = await getConnection();
            await hasInvColumns(pool);
            const request = pool.request();
            request.input('id', sql.Numeric(10, 0), parsedId);

            // Cada versión conserva el documento con que se registró esa revisión.
            const docsColumns = (await hasDocsColumns(pool)) ? `,
                    h.documento_nombre,
                    h.documento_ruta,
                    h.documento_fecha` : '';

            const query = `
                SELECT TOP 7
                    h.id_historial,
                    h.id_equipo,
                    h.codigo,
                    h.nombre,
                    h.tipoequipo as tipo,
                    h.sede as ubicacion,
                    FORMAT(h.fecha_vigencia, 'dd/MM/yyyy') as vigencia,
                    h.Ultima_verificacion as ultima_verificacion,
                    h.Siguiente_verificacion as siguiente_verificacion,
                    h.Plazo_Vigencia as plazo_vigencia,
                    h.Estado as estado_equipo,
                    h.id_muestreador,
                    CASE WHEN h.habilitado = 'S' THEN 'Activo' ELSE 'Inactivo' END as estado,
                    h.sigla,
                    h.correlativo,
                    h.tienefc as tiene_fc,
                    h.error0,
                    h.error15,
                    h.error30,
                    h.equipo_asociado as equipo_asociado,
                    h.observacion,
                    h.visible_muestreador,
                    h.que_mide,
                    h.unidad_medida_textual,
                    h.unidad_medida_sigla,
                    h.informe${invCols('h')},
                    h.fecha_cambio,
                    h.version,
                    u.usuario as nombre_usuario_cambio${docsColumns}
                FROM mae_equipo_historial h
                LEFT JOIN mae_usuario u ON h.usuario_cambio = u.id_usuario
                WHERE h.id_equipo = @id
                ORDER BY h.fecha_cambio DESC
            `;

            const result = await request.query(query);
            return result.recordset;
        } catch (error) {
            logger.error('Error in getEquipoHistorial service:', error);
            throw error;
        }
    },

    deleteEquipo: async (id, userId = null) => {
        const pool = await getConnection();
        await hasInvColumns(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();

            // 1. Get current equipment data to populate history
            const requestGet = new sql.Request(transaction);
            requestGet.input('id', sql.Int, id);
            const currentRes = await requestGet.query('SELECT * FROM mae_equipo WHERE id_equipo = @id');
            const current = currentRes.recordset[0];

            if (!current) {
                throw new Error('Equipo no encontrado');
            }

            // 2. Update Main Table to 'N' (Habilitado)
            await new sql.Request(transaction)
                .input('id', sql.Int, id)
                .query("UPDATE mae_equipo SET habilitado = 'N' WHERE id_equipo = @id");

            // 3. Insert into History (New Snapshot with current version)
            const requestHist = new sql.Request(transaction);
            requestHist.input('id_equipo', sql.Numeric(10, 0), Number(id));
            requestHist.input('usuario_cambio', sql.Numeric(10, 0), userId);
            requestHist.input('version', sql.VarChar(10), current.version || 'v1');

            requestHist.input('codigo', sql.VarChar(8000), current.codigo);
            requestHist.input('nombre', sql.VarChar(8000), current.nombre);
            requestHist.input('tipoequipo', sql.VarChar(8000), current.tipoequipo);
            requestHist.input('sede', sql.VarChar(8000), current.sede);
            requestHist.input('fecha_vigencia', sql.Date, current.fecha_vigencia);
            requestHist.input('id_muestreador', sql.Numeric(10, 0), current.id_muestreador);
            requestHist.input('habilitado', sql.VarChar(1), 'N');
            // mae_equipo_historial tiene columnas más angostas que mae_equipo (ver nota al
            // inicio del archivo): sin clip(), un sigla/equipo_asociado que cupiera en
            // mae_equipo pero no en el historial rompe el protocolo TDS igual que tienefc.
            requestHist.input('sigla', sql.VarChar(10), clip(current.sigla, 10));
            requestHist.input('correlativo', sql.Numeric(10, 0), current.correlativo);
            requestHist.input('tienefc', sql.VarChar(1), flagSN(current.tienefc, 'N'));
            requestHist.input('error0', sql.Numeric(10, 1), current.error0);
            requestHist.input('error15', sql.Numeric(10, 1), current.error15);
            requestHist.input('error30', sql.Numeric(10, 1), current.error30);
            requestHist.input('equipo_asociado', sql.VarChar(20), clip(current.equipo_asociado, 20));
            requestHist.input('observacion', sql.VarChar(8000), current.observacion);
            requestHist.input('visible_muestreador', sql.VarChar(1), current.visible_muestreador);
            requestHist.input('que_mide', sql.VarChar(8000), current.que_mide);
            requestHist.input('unidad_medida_textual', sql.VarChar(8000), current.unidad_medida_textual);
            requestHist.input('unidad_medida_sigla', sql.VarChar(8000), current.unidad_medida_sigla);
            requestHist.input('informe', sql.VarChar(1), current.informe);
            requestHist.input('ultima_verificacion', sql.Date, parseSqlDate(current.Ultima_verificacion) || null);
            requestHist.input('siguiente_verificacion', sql.Date, parseSqlDate(current.Siguiente_verificacion) || null);
            requestHist.input('plazo_vigencia', sql.VarChar(500), current.Plazo_Vigencia || null);
            requestHist.input('estado_equipo_del', sql.VarChar(100), current.Estado || null);
            requestHist.input('fc0', sql.Numeric(10, 1), current.fc0);
            requestHist.input('fc15', sql.Numeric(10, 1), current.fc15);
            requestHist.input('fc30', sql.Numeric(10, 1), current.fc30);
            requestHist.input('proveedor', sql.NVarChar(200), current.proveedor);
            requestHist.input('fecha_compra', sql.Date, current.fecha_compra);
            requestHist.input('documento_compra', sql.NVarChar(50), current.documento_compra);
            requestHist.input('n_documento_compra', sql.NVarChar(50), current.n_documento_compra);
            requestHist.input('valor_unitario', sql.Numeric(12, 2), current.valor_unitario);
            requestHist.input('fecha_baja', sql.Date, current.fecha_baja);
            invInputs(requestHist, current);

            const queryHist = `
                INSERT INTO mae_equipo_historial (
                    id_equipo, codigo, nombre, tipoequipo, sede, fecha_vigencia, id_muestreador, habilitado,
                    sigla, correlativo, tienefc, error0, error15, error30, equipo_asociado,
                    observacion, visible_muestreador, que_mide, unidad_medida_textual, unidad_medida_sigla, informe,
                    Ultima_verificacion, Siguiente_verificacion, Plazo_Vigencia, Estado,
                    fc0, fc15, fc30, proveedor, fecha_compra, documento_compra, n_documento_compra, valor_unitario, fecha_baja${invCols()},
                    usuario_cambio, version
                ) VALUES (
                    @id_equipo, @codigo, @nombre, @tipoequipo, @sede, @fecha_vigencia, @id_muestreador, @habilitado,
                    @sigla, @correlativo, @tienefc, @error0, @error15, @error30, @equipo_asociado,
                    @observacion, @visible_muestreador, @que_mide, @unidad_medida_textual, @unidad_medida_sigla, @informe,
                    @ultima_verificacion, @siguiente_verificacion, @plazo_vigencia, @estado_equipo_del,
                    @fc0, @fc15, @fc30, @proveedor, @fecha_compra, @documento_compra, @n_documento_compra, @valor_unitario, @fecha_baja${invVals()},
                    @usuario_cambio, @version
                );
            `;
            await requestHist.query(queryHist);

            await transaction.commit();
            return { success: true };
        } catch (error) {
            try { await transaction.rollback(); } catch (rollbackError) {}
            logger.error('Error in deleteEquipo (soft delete) service:', error);
            throw error;
        }
    },

    /**
     * Eliminación DEFINITIVA (distinta de deleteEquipo, que es la baja suave de siempre): borra el registro de
     * mae_equipo y su historial, liberando el correlativo. Solo para ingresos erróneos — si el equipo ya tiene
     * verificaciones, puesta en marcha o fichas guardadas, se bloquea (esos son documentos, no se borran; ahí
     * corresponde "Dar de baja"). Pide una observación obligatoria y deja una copia completa en
     * mae_equipo_eliminado antes de borrar (migrations/add_equipo_eliminado.sql).
     */
    eliminarEquipoDefinitivo: async (id, { observacion } = {}, usuario = null) => {
        const err = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
        const motivo = String(observacion ?? '').trim();
        if (motivo.length < 5) throw err('Escriba una observación que explique por qué se elimina (ingreso erróneo).');

        const pool = await getConnection();
        const existe = await pool.request().query("SELECT OBJECT_ID('mae_equipo_eliminado', 'U') AS a, COL_LENGTH('mae_permiso', 'codigo') AS b");
        if (!existe.recordset[0].a) throw err('Falta ejecutar la migración add_equipo_eliminado.sql.', 503);

        const current = (await pool.request().input('id', sql.Int, Number(id)).query('SELECT * FROM mae_equipo WHERE id_equipo = @id')).recordset[0];
        if (!current) throw err('Equipo no encontrado.', 404);

        // Equipos de informática (computadores, PC): no son instrumentos de medición, así que sus fichas guardadas no
        // los atan; se borran junto con el equipo (queda copia de sus datos, sin el PDF, en mae_equipo_eliminado).
        const esInformatica = /^(COM|PC)$/i.test(String(current.sigla || '').trim())
            || /comput|inform[aá]tic|^pc\b/i.test(`${current.tipoequipo || ''} ${current.nombre || ''}`);

        // Documentos y registros ya generados con este equipo: si tiene alguno, no se borra (usar "Dar de baja").
        const asociados = (await pool.request().input('id', sql.Int, Number(id)).input('info', sql.Bit, esInformatica ? 1 : 0).query(`
            SELECT
                (SELECT COUNT(*) FROM mae_verificacion_temperatura WHERE id_equipo = @id) +
                (SELECT CASE WHEN OBJECT_ID('mae_verificacion_caudal', 'U') IS NULL THEN 0 ELSE
                    (SELECT COUNT(*) FROM mae_verificacion_caudal WHERE id_equipo = @id) END) +
                (SELECT CASE WHEN OBJECT_ID('mae_puesta_marcha', 'U') IS NULL THEN 0 ELSE
                    (SELECT COUNT(*) FROM mae_puesta_marcha WHERE id_equipo = @id) END) +
                (SELECT CASE WHEN OBJECT_ID('mae_gc_documento', 'U') IS NULL OR @info = 1 THEN 0 ELSE
                    (SELECT COUNT(*) FROM mae_gc_documento WHERE entidad_tipo = 'EQUIPO' AND id_entidad = @id) END) +
                -- Muestreos, fichas de firma y errores del termómetro patrón: la base los protege con claves foráneas, así que se avisa antes
                -- de intentar borrar en vez de dejar que falle con un error de base de datos.
                (SELECT COUNT(*) FROM App_Ma_Equipos_MUESTREOS WHERE id_equipo = @id) +
                (SELECT COUNT(*) FROM mae_ficha_firma WHERE id_equipo = @id) +
                (SELECT COUNT(*) FROM mae_termometro_patron_errores WHERE id_equipo = @id)
                AS total`)).recordset[0].total;
        if (asociados > 0) {
            throw err('Este equipo ya tiene verificaciones, puesta en marcha o fichas guardadas asociadas: no se puede eliminar definitivamente. Use "Dar de baja".', 409);
        }

        // Informática: las fichas guardadas que se van a borrar (sin el PDF) quedan en la copia del equipo eliminado.
        let fichas = [];
        if (esInformatica) {
            const hayDocs = (await pool.request().query("SELECT OBJECT_ID('mae_gc_documento', 'U') AS a")).recordset[0].a;
            if (hayDocs) {
                fichas = (await pool.request().input('id', sql.Numeric(10, 0), Number(id)).query(`
                    SELECT id_documento, codigo_formulario, tipo_documento, codigo_entidad, anio, fecha_documento, nombre_archivo,
                           estado, motivo_anulacion, nombre_usuario, fecha_creacion, datos
                    FROM mae_gc_documento WHERE entidad_tipo = 'EQUIPO' AND id_entidad = @id`)).recordset;
            }
        }

        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            await new sql.Request(transaction)
                .input('id_eq', sql.Numeric(10, 0), Number(id))
                .input('cod', sql.VarChar(100), current.codigo || null)
                .input('nom', sql.NVarChar(200), current.nombre || null)
                .input('tipo', sql.NVarChar(200), current.tipoequipo || null)
                .input('sede', sql.VarChar(10), current.sede || null)
                .input('snap', sql.NVarChar(sql.MAX), JSON.stringify(fichas.length ? { ...current, fichas_eliminadas: fichas } : current))
                .input('motivo', sql.NVarChar(500), motivo)
                .input('usu', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
                .input('nomUsu', sql.NVarChar(150), usuario?.name ? String(usuario.name).slice(0, 150) : null)
                .query(`INSERT INTO mae_equipo_eliminado (id_equipo_original, codigo, nombre, tipoequipo, sede, snapshot_json, motivo, id_usuario_elimina, nombre_usuario)
                        VALUES (@id_eq, @cod, @nom, @tipo, @sede, @snap, @motivo, @usu, @nomUsu)`);
            if (fichas.length) {
                const ids = fichas.map((f) => Number(f.id_documento)).join(',');
                await new sql.Request(transaction).query(`
                    IF OBJECT_ID('mae_gc_documento_firma', 'U') IS NOT NULL DELETE FROM mae_gc_documento_firma WHERE id_documento IN (${ids});
                    DELETE FROM mae_gc_documento WHERE id_documento IN (${ids});`);
            }
            await new sql.Request(transaction).input('id', sql.Numeric(10, 0), Number(id))
                .query('DELETE FROM mae_equipo_historial WHERE id_equipo = @id');
            const del = await new sql.Request(transaction).input('id', sql.Int, Number(id))
                .query('DELETE FROM mae_equipo WHERE id_equipo = @id');
            if (!del.rowsAffected[0]) throw err('El equipo cambió mientras se eliminaba; ábralo de nuevo.', 409);
            await transaction.commit();
            return { success: true };
        } catch (e) {
            try { await transaction.rollback(); } catch (_) { /* noop */ }
            logger.error('Error in eliminarEquipoDefinitivo service:', e);
            throw e;
        }
    },

    /** Registro de equipos eliminados definitivamente (mae_equipo_eliminado), más recientes primero. */
    equiposEliminados: async ({ q } = {}) => {
        const pool = await getConnection();
        const existe = await pool.request().query("SELECT OBJECT_ID('mae_equipo_eliminado', 'U') AS a");
        if (!existe.recordset[0].a) return [];
        const req = pool.request();
        let where = '1 = 1';
        if (q) { req.input('q', sql.NVarChar(200), `%${String(q).trim()}%`); where += ' AND (codigo LIKE @q OR nombre LIKE @q OR motivo LIKE @q OR nombre_usuario LIKE @q)'; }
        const r = await req.query(`
            SELECT id_eliminado, id_equipo_original, codigo, nombre, tipoequipo, sede, motivo, nombre_usuario, fecha_eliminacion
            FROM mae_equipo_eliminado WHERE ${where} ORDER BY fecha_eliminacion DESC`);
        return r.recordset;
    },

    restoreEquipoVersion: async (id, idHistorial, userId = null) => {
        const pool = await getConnection();
        await hasInvColumns(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();

            // 1. Fetch CURRENT state from main table (to move to history)
            const currentReq = new sql.Request(transaction);
            currentReq.input('id', sql.Int, id);
            const currentRes = await currentReq.query('SELECT * FROM mae_equipo WHERE id_equipo = @id');
            const current = currentRes.recordset[0];
            if (!current) throw new Error('Equipo no encontrado');

            // 2. Fetch TARGET snapshot from history table
            const targetReq = new sql.Request(transaction);
            targetReq.input('idHistId', sql.Numeric(10, 0), idHistorial);
            const targetRes = await targetReq.query('SELECT * FROM mae_equipo_historial WHERE id_historial = @idHistId');
            const target = targetRes.recordset[0];
            if (!target) throw new Error('Versión histórica no encontrada');

            // 3. Determine next version label (In restore, it matches the history version directly)
            const nextVersionLabel = target.version || 'v1';

            // 4. Snapshot CURRENT into history (Upsert/Bubble up)
            const checkHistReq = new sql.Request(transaction);
            checkHistReq.input('id_equipo', sql.Numeric(10, 0), Number(id));
            checkHistReq.input('version', sql.VarChar(10), current.version || 'v1');
            const checkHistRes = await checkHistReq.query('SELECT id_historial FROM mae_equipo_historial WHERE id_equipo = @id_equipo AND version = @version');

            if (checkHistRes.recordset.length > 0) {
                // UPDATE existing history entry's timestamp (Bubble up)
                const updHistReq = new sql.Request(transaction);
                updHistReq.input('id_h', sql.Numeric(10, 0), checkHistRes.recordset[0].id_historial);
                await updHistReq.query('UPDATE mae_equipo_historial SET fecha_cambio = GETDATE() WHERE id_historial = @id_h');
            } else {
                // Sin esto, al restaurar otra versión el documento de la vigente se perdía.
                await insertHistorialSnapshot(transaction, current, current.version || 'v1', userId, await hasDocsColumns(pool));
            }

            // 5. Update main table with HISTORICAL data and NEW version label
            const updReq = new sql.Request(transaction);
            updReq.input('id', sql.Int, id);
            updReq.input('codigo', sql.VarChar(8000), target.codigo);
            updReq.input('nombre', sql.VarChar(8000), target.nombre);
            updReq.input('tipoequipo', sql.VarChar(8000), target.tipoequipo);
            updReq.input('sede', sql.VarChar(8000), target.sede);
            updReq.input('fecha_vigencia', sql.Date, target.fecha_vigencia);
            updReq.input('id_muestreador', sql.Numeric(10, 0), target.id_muestreador || 0);
            updReq.input('habilitado', sql.VarChar(1), target.habilitado || 'S');
            updReq.input('sigla', sql.VarChar(20), target.sigla || '');
            updReq.input('correlativo', sql.Numeric(10, 0), target.correlativo || 0);
            const tienefcRestore = flagSN(target.tienefc, 'N');
            updReq.input('tienefc', sql.VarChar(1), tienefcRestore);
            updReq.input('error0', sql.Numeric(10, 1), target.error0 || 0);
            updReq.input('error15', sql.Numeric(10, 1), target.error15 || 0);
            updReq.input('error30', sql.Numeric(10, 1), target.error30 || 0);
            updReq.input('equipo_asociado', sql.VarChar(200), target.equipo_asociado || '0');
            updReq.input('observacion', sql.VarChar(8000), target.observacion || '');
            updReq.input('visible_muestreador', sql.VarChar(1), await visibilidadParaGuardar(transaction, { codigo: target.codigo, sigla: target.sigla, tipo: target.tipoequipo, nombre: target.nombre }, String(target.visible_muestreador || '').trim()));
            updReq.input('que_mide', sql.VarChar(8000), target.que_mide || '');
            updReq.input('unidad_medida_textual', sql.VarChar(8000), target.unidad_medida_textual || '');
            updReq.input('unidad_medida_sigla', sql.VarChar(8000), target.unidad_medida_sigla || '');
            updReq.input('informe', sql.VarChar(1), target.informe || 'N');
            updReq.input('ultima_verificacion_r', sql.Date, parseSqlDate(target.Ultima_verificacion) || null);
            updReq.input('siguiente_verificacion_r', sql.Date, parseSqlDate(target.Siguiente_verificacion) || null);
            updReq.input('plazo_vigencia_r', sql.VarChar(500), target.Plazo_Vigencia || null);
            updReq.input('estado_equipo_r', sql.VarChar(100), target.Estado || null);
            updReq.input('fc0_r', sql.Numeric(10, 1), calcularFC(target.error0, tienefcRestore));
            updReq.input('fc15_r', sql.Numeric(10, 1), calcularFC(target.error15, tienefcRestore));
            updReq.input('fc30_r', sql.Numeric(10, 1), calcularFC(target.error30, tienefcRestore));
            updReq.input('proveedor_r', sql.NVarChar(200), target.proveedor || null);
            updReq.input('fecha_compra_r', sql.Date, target.fecha_compra || null);
            updReq.input('documento_compra_r', sql.NVarChar(50), target.documento_compra || null);
            updReq.input('n_documento_compra_r', sql.NVarChar(50), target.n_documento_compra || null);
            updReq.input('valor_unitario_r', sql.Numeric(12, 2), target.valor_unitario ?? null);
            updReq.input('fecha_baja_r', sql.Date, target.fecha_baja || null);
            invInputs(updReq, target, '_r');
            updReq.input('version', sql.VarChar(10), nextVersionLabel);

            // Restaurar una versión también restaura su documento: si se vuelve a
            // la v2, el informe vigente pasa a ser el que tenía la v2.
            let docRestore = '';
            if (await hasDocsColumns(pool)) {
                updReq.input('doc_nombre_r', sql.NVarChar(200), target.documento_nombre || null);
                updReq.input('doc_ruta_r', sql.NVarChar(500), target.documento_ruta || null);
                updReq.input('doc_fecha_r', sql.DateTime, target.documento_fecha || null);
                docRestore = ', documento_nombre=@doc_nombre_r, documento_ruta=@doc_ruta_r, documento_fecha=@doc_fecha_r';
            }

            await updReq.query(`
                UPDATE mae_equipo 
                SET codigo=@codigo, nombre=@nombre, tipoequipo=@tipoequipo, sede=@sede, 
                    fecha_vigencia=@fecha_vigencia, id_muestreador=@id_muestreador, habilitado=@habilitado,
                    sigla=@sigla, correlativo=@correlativo, tienefc=@tienefc, error0=@error0, 
                    error15=@error15, error30=@error30, equipo_asociado=@equipo_asociado,
                    observacion=@observacion, visible_muestreador=@visible_muestreador, 
                    que_mide=@que_mide, unidad_medida_textual=@unidad_medida_textual, 
                    unidad_medida_sigla=@unidad_medida_sigla, informe=@informe,
                    Ultima_verificacion=@ultima_verificacion_r, Siguiente_verificacion=@siguiente_verificacion_r,
                    Plazo_Vigencia=@plazo_vigencia_r, Estado=@estado_equipo_r,
                    fc0=@fc0_r, fc15=@fc15_r, fc30=@fc30_r,
                    proveedor=@proveedor_r, fecha_compra=@fecha_compra_r,
                    documento_compra=@documento_compra_r, n_documento_compra=@n_documento_compra_r,
                    valor_unitario=@valor_unitario_r, fecha_baja=@fecha_baja_r${invSet('_r')},
                    version=@version${docRestore}
                WHERE id_equipo = @id
            `);

            // 6. Keep the target version in history — removing it would make re-restore impossible.
            // The next edit will find it by version label and update its timestamp (bubble-up logic).

            await transaction.commit();
            return { success: true, newVersion: nextVersionLabel };
        } catch (error) {
            try { await transaction.rollback(); } catch (rollbackError) {}
            logger.error('Error in restoreEquipoVersion service:', error);
            throw error;
        }
    },

    // --- AUTOMATED TASKS ---
    inactivateExpiredEquipos: async () => {
        const pool = await getConnection();
        await hasInvColumns(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();

            // 1. Find Expired & Active Equipment
            // Use CAST(GETDATE() AS DATE) to ignore time part, so if expires at 00:00 today, it is expired today?
            // Actually, usually expiry means "up to and including". So if vigencia is TODAY, it is still valid. 
            // It expires tomorrow. So find where vigencia < TODAY.
            const findReq = new sql.Request(transaction);
            // Los complementos (modalidad SIN_VENCIMIENTO) nunca se inactivan por fecha.
            const sinVencimientoCond = await excluirSinVencimiento(pool);
            const findQuery = `
                SELECT id_equipo, nombre, codigo 
                FROM mae_equipo 
                WHERE habilitado = 'S' 
                AND CAST(Siguiente_verificacion AS DATE) < CAST(GETDATE() AS DATE)${sinVencimientoCond}
            `;
            const findRes = await findReq.query(findQuery);
            const expiredEquipos = findRes.recordset;

            if (expiredEquipos.length === 0) {
                await transaction.commit();
                return { processed: 0, message: 'No expired equipment found.' };
            }

            logger.info(`Found ${expiredEquipos.length} expired equipment to inactivate.`);

            for (const eq of expiredEquipos) {
                // A. Fetch current for history
                const curReq = new sql.Request(transaction);
                curReq.input('id', sql.Int, eq.id_equipo);
                const curRes = await curReq.query('SELECT * FROM mae_equipo WHERE id_equipo = @id');
                const current = curRes.recordset[0];

                if (!current) continue;

                // B. Update to Inactive
                const updReq = new sql.Request(transaction);
                updReq.input('id', sql.Int, eq.id_equipo);
                await updReq.query("UPDATE mae_equipo SET habilitado = 'N' WHERE id_equipo = @id");

                // C. Insert into History
                const histReq = new sql.Request(transaction);
                histReq.input('id_equipo', sql.Numeric(10, 0), Number(eq.id_equipo));
                histReq.input('usuario_cambio', sql.Numeric(10, 0), 0); // 0 for System
                histReq.input('version', sql.VarChar(10), current.version || 'v1');

                // Bind all
                histReq.input('codigo', sql.VarChar(20), String(current.codigo || '').substring(0, 20));
                histReq.input('nombre', sql.VarChar(50), String(current.nombre || '').substring(0, 50));
                histReq.input('tipoequipo', sql.VarChar(50), String(current.tipoequipo || '').substring(0, 50));
                histReq.input('sede', sql.VarChar(2), String(current.sede || '').substring(0, 2));
                histReq.input('fecha_vigencia', sql.Date, current.fecha_vigencia);
                histReq.input('id_muestreador', sql.Numeric(10, 0), current.id_muestreador || 0);
                histReq.input('habilitado', sql.VarChar(1), 'N'); // New state
                histReq.input('sigla', sql.VarChar(10), String(current.sigla || '').substring(0, 10));
                histReq.input('correlativo', sql.Numeric(10, 0), current.correlativo || 0);
                const tienefcExp = String(current.tienefc || 'N').trim().substring(0, 1);
                histReq.input('tienefc', sql.VarChar(1), tienefcExp);
                histReq.input('error0', sql.Numeric(10, 1), current.error0 || 0);
                histReq.input('error15', sql.Numeric(10, 1), current.error15 || 0);
                histReq.input('error30', sql.Numeric(10, 1), current.error30 || 0);
                histReq.input('equipo_asociado', sql.VarChar(20), String(current.equipo_asociado || '0').substring(0, 20));
                histReq.input('observacion', sql.VarChar(8000), `[SISTEMA] Inactivación automática por vencimiento. Obs anterior: ${current.observacion || ''}`.substring(0, 500));
                histReq.input('visible_muestreador', sql.VarChar(1), String(current.visible_muestreador || 'N').trim().substring(0, 1));
                histReq.input('que_mide', sql.VarChar(250), current.que_mide ? String(current.que_mide).substring(0, 250) : '');
                histReq.input('unidad_medida_textual', sql.VarChar(250), current.unidad_medida_textual ? String(current.unidad_medida_textual).substring(0, 250) : '');
                histReq.input('unidad_medida_sigla', sql.VarChar(100), current.unidad_medida_sigla ? String(current.unidad_medida_sigla).substring(0, 100) : '');
                histReq.input('informe', sql.VarChar(1), String(current.informe || 'N').trim().substring(0, 1));
                histReq.input('ultima_verificacion', sql.Date, parseSqlDate(current.Ultima_verificacion) || null);
                histReq.input('siguiente_verificacion', sql.Date, parseSqlDate(current.Siguiente_verificacion) || null);
                histReq.input('plazo_vigencia', sql.VarChar(500), current.Plazo_Vigencia != null ? String(current.Plazo_Vigencia).substring(0, 500) : null);
                histReq.input('estado_equipo_exp', sql.VarChar(100), current.Estado != null ? String(current.Estado).substring(0, 100) : null);
                histReq.input('fc0', sql.Numeric(10, 1), calcularFC(current.error0, tienefcExp));
                histReq.input('fc15', sql.Numeric(10, 1), calcularFC(current.error15, tienefcExp));
                histReq.input('fc30', sql.Numeric(10, 1), calcularFC(current.error30, tienefcExp));
                histReq.input('proveedor', sql.NVarChar(200), current.proveedor || null);
                histReq.input('fecha_compra', sql.Date, current.fecha_compra || null);
                histReq.input('documento_compra', sql.NVarChar(50), current.documento_compra || null);
                histReq.input('n_documento_compra', sql.NVarChar(50), current.n_documento_compra || null);
                histReq.input('valor_unitario', sql.Numeric(12, 2), current.valor_unitario ?? null);
                histReq.input('fecha_baja', sql.Date, current.fecha_baja || null);
                invInputs(histReq, current);

                await histReq.query(`
                    INSERT INTO mae_equipo_historial (
                        id_equipo, codigo, nombre, tipoequipo, sede, fecha_vigencia, id_muestreador, habilitado,
                        sigla, correlativo, tienefc, error0, error15, error30, equipo_asociado,
                        observacion, visible_muestreador, que_mide, unidad_medida_textual, unidad_medida_sigla, informe,
                        Ultima_verificacion, Siguiente_verificacion, Plazo_Vigencia, Estado,
                        fc0, fc15, fc30, proveedor, fecha_compra, documento_compra, n_documento_compra, valor_unitario, fecha_baja${invCols()},
                        usuario_cambio, version, fecha_cambio
                    ) VALUES (
                        @id_equipo, @codigo, @nombre, @tipoequipo, @sede, @fecha_vigencia, @id_muestreador, @habilitado,
                        @sigla, @correlativo, @tienefc, @error0, @error15, @error30, @equipo_asociado,
                        @observacion, @visible_muestreador, @que_mide, @unidad_medida_textual, @unidad_medida_sigla, @informe,
                        @ultima_verificacion, @siguiente_verificacion, @plazo_vigencia, @estado_equipo_exp,
                        @fc0, @fc15, @fc30, @proveedor, @fecha_compra, @documento_compra, @n_documento_compra, @valor_unitario, @fecha_baja${invVals()},
                        @usuario_cambio, @version, GETDATE()
                    );
                `);
            }

            await transaction.commit();
            return { processed: expiredEquipos.length, message: 'Process completed successfully.' };

        } catch (error) {
            try { await transaction.rollback(); } catch (rollbackError) {}
            logger.error('Error in inactivateExpiredEquipos service:', error);
            throw error;
        }
    },

    // Equipos cuya «Fecha Dado de Baja» ya llegó y todavía no están Dados de Baja: pasan por updateEquipo (que
    // aplica la baja por fecha), así quedan con su versión en el historial y la línea en la observación.
    darDeBajaPorFecha: async () => {
        const pool = await getConnection();
        const res = await pool.request().query(`
            SELECT id_equipo, codigo, fecha_baja FROM mae_equipo
            WHERE fecha_baja IS NOT NULL AND CAST(fecha_baja AS DATE) <= CAST(GETDATE() AS DATE)
              AND ISNULL(Estado, '') <> 'Dado de Baja'`);
        const codigos = [];
        for (const e of res.recordset) {
            if (!bajaCumplida(e.fecha_baja)) continue;
            try {
                await equipoService.updateEquipo(e.id_equipo, {}, null);
                codigos.push(e.codigo);
            } catch (error) {
                logger.error(`Baja por fecha del equipo ${e.codigo} (${e.id_equipo}): ${error.message}`);
            }
        }
        return { processed: codigos.length, codigos };
    },

    // Contraparte de inactivateExpiredEquipos: el equipo que quedó inactivo por
    // vencimiento (habilitado='N' pero Estado sigue 'Operativo') y ya tiene una
    // Siguiente_verificacion vigente se vuelve a activar. Los dados de baja y
    // fuera de servicio no se tocan: esos se retiraron a propósito.
    reactivarEquiposRenovados: async () => {
        const pool = await getConnection();
        await hasInvColumns(pool);
        const docsOk = await hasDocsColumns(pool);
        const transaction = new sql.Transaction(pool);
        try {
            await transaction.begin();
            const res = await new sql.Request(transaction).query(`
                SELECT * FROM mae_equipo
                WHERE habilitado = 'N'
                  AND Estado LIKE '%operativo%'
                  AND Siguiente_verificacion IS NOT NULL
                  AND CAST(Siguiente_verificacion AS DATE) >= CAST(GETDATE() AS DATE)
            `);
            for (const current of res.recordset) {
                const upd = new sql.Request(transaction);
                upd.input('id', sql.Int, current.id_equipo);
                await upd.query("UPDATE mae_equipo SET habilitado = 'S' WHERE id_equipo = @id");
                // Igual que la inactivación: el historial guarda el estado nuevo, usuario 0 = sistema.
                await insertHistorialSnapshot(transaction, { ...current, habilitado: 'S' }, current.version || 'v1', 0, docsOk);
            }
            await transaction.commit();
            return { processed: res.recordset.length, codigos: res.recordset.map((e) => e.codigo) };
        } catch (error) {
            try { await transaction.rollback(); } catch { /* sin transacción abierta */ }
            logger.error('Error in reactivarEquiposRenovados service:', error);
            throw error;
        }
    },

    /**
     * Export equipment data to Excel with native charts
     */
    exportEquiposExcel: async (params = {}) => {
        try {
            const { search, tipo, sede, estado, id_muestreador, fechaDesde, fechaHasta } = params;
            const pool = await getConnection();
            await hasInvColumns(pool);
            const request = pool.request();

            // 1. Build where clause (Same as getEquipos but without pagination)
            let whereClause = ' WHERE 1=1';
            if (search) {
                request.input('search', sql.VarChar(8000), `%${search}%`);
                whereClause += ` AND (
                    e.codigo LIKE @search OR 
                    e.nombre LIKE @search OR 
                    e.tipoequipo LIKE @search OR 
                    e.sede LIKE @search OR 
                    m.nombre_muestreador LIKE @search
                )`;
            }
            if (tipo && tipo !== 'Todos') {
                request.input('tipo', sql.VarChar(8000), tipo);
                whereClause += ` AND e.tipoequipo = @tipo`;
            }
            if (sede && sede !== 'Todos') {
                request.input('sede', sql.VarChar(8000), sede);
                whereClause += ` AND e.sede = @sede`;
            }
            if (estado && estado !== 'Todos') {
                // Operativo / Fuera de Servicio / Dado de Baja filtran por el estado del
                // inventario; Activo / Inactivo (compatibilidad) por el flag habilitado.
                if (estado === 'Activo' || estado === 'Inactivo') {
                    request.input('habilitado', sql.VarChar(8000), estado === 'Activo' ? 'S' : 'N');
                    whereClause += ` AND e.habilitado = @habilitado`;
                } else {
                    request.input('estadoEquipo', sql.VarChar(100), normalizarEstadoEquipo(estado));
                    whereClause += ` AND e.Estado = @estadoEquipo`;
                }
            }
            if (id_muestreador && id_muestreador !== 'Todos') {
                request.input('id_muestreador', sql.Int, Number(id_muestreador));
                whereClause += ` AND e.id_muestreador = @id_muestreador`;
            }
            if (fechaDesde) {
                request.input('fechaDesde', sql.Date, new Date(fechaDesde));
                whereClause += ` AND CAST(e.Siguiente_verificacion AS DATE) >= @fechaDesde`;
            }
            if (fechaHasta) {
                request.input('fechaHasta', sql.Date, new Date(fechaHasta));
                whereClause += ` AND CAST(e.Siguiente_verificacion AS DATE) <= @fechaHasta`;
            }

            const queryDetail = `
                SELECT 
                    e.id_equipo, e.codigo, e.nombre, e.tipoequipo as tipo, e.sede as ubicacion,
                    FORMAT(e.Siguiente_verificacion, 'dd/MM/yyyy') as vigencia,
                    FORMAT(e.Ultima_verificacion, 'dd/MM/yyyy') as fecha_creacion,
                    ISNULL(e.Estado, CASE WHEN e.habilitado = 'S' THEN 'Operativo' ELSE 'Fuera de Servicio' END) as estado,
                    m.nombre_muestreador as nombre_asignado, e.sigla, e.correlativo,
                    e.tienefc as tiene_fc, e.error0, e.error15, e.error30, e.equipo_asociado,
                    e.observacion, e.visible_muestreador, e.que_mide, e.unidad_medida_textual,
                    e.unidad_medida_sigla, e.informe, e.version${invCols('e')}
                FROM mae_equipo e
                LEFT JOIN mae_muestreador m ON e.id_muestreador = m.id_muestreador
                ${whereClause}
                ORDER BY e.id_equipo ASC
            `;
            const result = await request.query(queryDetail);
            const data = result.recordset;

            // 2. Aggregate data for "Reportes" sheet
            const stats = {
                estado: Object.fromEntries(ESTADOS_EQUIPO.map((x) => [x, 0])),
                tipo: {},
                ubicacion: {},
                responsable: {}
            };

            data.forEach(item => {
                // Estado
                stats.estado[item.estado] = (stats.estado[item.estado] || 0) + 1;
                
                // Tipo
                const t = item.tipo || 'Sin Tipo';
                stats.tipo[t] = (stats.tipo[t] || 0) + 1;
                
                // Ubicación
                const u = item.ubicacion || 'Sin Ubicación';
                stats.ubicacion[u] = (stats.ubicacion[u] || 0) + 1;
                
                // Responsable (Muestreador)
                const r = item.nombre_asignado || 'Sin Asignar';
                stats.responsable[r] = (stats.responsable[r] || 0) + 1;
            });

            // 3. Generate Excel with ExcelJS
            const workbook = new ExcelJS.Workbook();
            
            // --- SHEET 1: EQUIPOS (First) ---
            const wsData = workbook.addWorksheet('Equipos');
            wsData.columns = [
                { header: 'ID', key: 'id_equipo', width: 10 },
                { header: 'CÓDIGO', key: 'codigo', width: 15 },
                { header: 'NOMBRE', key: 'nombre', width: 30 },
                ...(invColumnsExist ? [
                    { header: 'MARCA', key: 'marca', width: 20 },
                    { header: 'MODELO', key: 'modelo', width: 20 },
                    { header: 'N° DE SERIE', key: 'n_serie', width: 18 },
                ] : []),
                { header: 'ESTADO', key: 'estado', width: 12 },
                { header: 'TIPO', key: 'tipo', width: 20 },
                { header: 'UBICACIÓN', key: 'ubicacion', width: 25 },
                { header: 'VIGENCIA', key: 'vigencia', width: 15 },
                { header: 'CONTROL DE FECHAS', key: 'control_fechas', width: 30 },
                { header: 'FAMILIA', key: 'familia', width: 26 },
                { header: 'FECHA CREACIÓN', key: 'fecha_creacion', width: 15 },
                { header: 'ASIGNADO A', key: 'nombre_asignado', width: 25 },
                { header: 'SIGLA', key: 'sigla', width: 10 },
                { header: 'CORRELATIVO', key: 'correlativo', width: 10 },
                { header: 'TIENE FC', key: 'tiene_fc', width: 10 },
                { header: 'ERROR 0', key: 'error0', width: 10 },
                { header: 'ERROR 15', key: 'error15', width: 10 },
                { header: 'ERROR 30', key: 'error30', width: 10 },
                { header: 'EQUIPO ASOCIADO', key: 'equipo_asociado', width: 20 },
                { header: 'QUE MIDE', key: 'que_mide', width: 20 },
                { header: 'UNIDAD TEXTUAL', key: 'unidad_medida_textual', width: 15 },
                { header: 'UNIDAD SIGLA', key: 'unidad_medida_sigla', width: 10 },
                { header: 'INFORME', key: 'informe', width: 15 },
                { header: 'VERSIÓN', key: 'version', width: 10 },
                { header: 'VISIBLE MUEST.', key: 'visible_muestreador', width: 12 },
                ...(invColumnsExist ? [
                    { header: 'INFLUENCIA SIGNIFICATIVA', key: 'influencia_significativa', width: 14 },
                    { header: 'JUSTIFICACIÓN', key: 'justificacion_influencia', width: 45 },
                ] : []),
                { header: 'OBSERVACIÓN', key: 'observacion', width: 40 }
            ];
            
            data.forEach((row, index) => {
                row.control_fechas = MODALIDADES[row.modalidad_control]?.nombre || '';
                row.familia = familiaDeEquipo(row.nombre);
                const newRow = wsData.addRow(row);
                // Alternating row colors (Light blue-ish / White)
                if (index % 2 !== 0) {
                    newRow.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFF1F5F9' } // Slate 100
                    };
                }
            });
            
            // Format header
            wsData.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
            wsData.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
            wsData.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: wsData.columns.length } };

            // --- SHEET 2: REPORTES ---
            const wsReports = workbook.addWorksheet('Reportes');
            
            // Function to add a summary table
            const addSummaryTable = (ws, title, dataObj, startRow) => {
                ws.getCell(`A${startRow}`).value = title;
                ws.getCell(`A${startRow}`).font = { bold: true, size: 12 };
                
                const headerRow = startRow + 1;
                ws.getCell(`A${headerRow}`).value = 'Categoría';
                ws.getCell(`B${headerRow}`).value = 'Cantidad';
                ws.getRow(headerRow).font = { bold: true };
                ws.getRow(headerRow).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
                
                let currentRow = headerRow + 1;
                Object.entries(dataObj).forEach(([key, val]) => {
                    ws.getCell(`A${currentRow}`).value = key;
                    ws.getCell(`B${currentRow}`).value = val;
                    currentRow++;
                });
                
                // Add a border / format as table
                ws.addTable({
                    name: title.replace(/\s+/g, '_') + '_' + Math.floor(Math.random() * 1000), // Randomize name to avoid conflicts if same title used
                    ref: `A${headerRow}`,
                    headerRow: true,
                    totalsRow: true,
                    style: { theme: 'TableStyleMedium2', showRowStripes: true },
                    columns: [{ name: 'Categoría' }, { name: 'Cantidad', totalsRowFunction: 'sum' }],
                    rows: Object.entries(dataObj)
                });

                return currentRow + 2; // Next start row
            };

            let nextRow = 1;
            nextRow = addSummaryTable(wsReports, 'Resumen por Estado', stats.estado, nextRow);
            nextRow = addSummaryTable(wsReports, 'Resumen por Tipo', stats.tipo, nextRow);
            nextRow = addSummaryTable(wsReports, 'Resumen por Ubicación', stats.ubicacion, nextRow);
            nextRow = addSummaryTable(wsReports, 'Resumen por Responsable', stats.responsable, nextRow);

            wsReports.getColumn(1).width = 40;
            wsReports.getColumn(2).width = 15;

            return await workbook.xlsx.writeBuffer();
        } catch (error) {
            logger.error('Error in exportEquiposExcel service:', error);
            throw error;
        }
    },

    /**
     * Executes equipment reassignment logic (used by URS and directly by Admin)
     */
    executeEquipmentReassignment: async (idMuestreadorOrigen, options, requestId = null) => {
        try {
            const pool = await getConnection();
            const { tipoTraspaso, baseDestino, idDestino, reasignacionManual } = options;
            
            const baseMap = {
                'Base Aysén': { id: 1023, code: 'AY' },
                'Base Puerto Montt': { id: 1024, code: 'PM' },
                'Base Villarrica': { id: 1025, code: 'VI' },
                'Sede Villarrica': { id: 1026, code: 'VI' },
                'Base Punta Arenas': { id: 0, code: 'PA' }
            };

            const reqInfo = requestId ? ` (Solicitud URS ${requestId})` : ' (Acción Directa)';

            if (tipoTraspaso === 'BASE') {
                const mappedBase = baseMap[baseDestino] || { id: 0, code: (baseDestino || '').substring(0, 2).toUpperCase() };
                await pool.request()
                    .input('id_m', sql.Numeric(10, 0), idMuestreadorOrigen)
                    .input('id_d', sql.Numeric(10, 0), mappedBase.id)
                    .input('base', sql.VarChar(2), mappedBase.code)
                    .input('obs', sql.VarChar(sql.MAX), `Traspaso a ${baseDestino} por deshabilitación de muestreador${reqInfo}.`)
                    .query(`
                        UPDATE mae_equipo 
                        SET id_muestreador = @id_d, 
                            sede = @base,
                            observacion = @obs
                        WHERE id_muestreador = @id_m
                    `);
                logger.info(`EQUIPMENT REASSIGNMENT: All equipment for ${idMuestreadorOrigen} moved to ${baseDestino}.`);
            } else if (tipoTraspaso === 'MUESTREADOR') {
                await pool.request()
                    .input('id_m', sql.Numeric(10, 0), idMuestreadorOrigen)
                    .input('id_d', sql.Numeric(10, 0), idDestino)
                    .input('obs', sql.VarChar(sql.MAX), `Traspaso a nuevo responsable (ID ${idDestino}) por deshabilitación de muestreador${reqInfo}.`)
                    .query(`
                        UPDATE mae_equipo 
                        SET id_muestreador = @id_d,
                            observacion = @obs
                        WHERE id_muestreador = @id_m
                    `);
                logger.info(`EQUIPMENT REASSIGNMENT: All equipment for ${idMuestreadorOrigen} moved to Sampler ${idDestino}.`);
            } else if (tipoTraspaso === 'MANUAL') {
                const reasignaciones = reasignacionManual || [];
                for (const re of reasignaciones) {
                    if (re.id_equipo) {
                        const sedeManual = re.sede_nueva || 'PM';
                        const mappedSede = baseMap[sedeManual] || { id: re.id_muestreador_nuevo || 0, code: (sedeManual.length > 2 ? sedeManual.substring(0, 2).toUpperCase() : sedeManual) };
                        
                        await pool.request()
                            .input('id_e', sql.Numeric(10, 0), re.id_equipo)
                            .input('id_d', sql.Numeric(10, 0), mappedSede.id)
                            .input('sede', sql.VarChar(2), mappedSede.code)
                            .input('obs', sql.VarChar(sql.MAX), `Traspaso manual por deshabilitación de muestreador${reqInfo}.`)
                            .query(`
                                UPDATE mae_equipo 
                                SET id_muestreador = @id_d,
                                    sede = @sede,
                                    observacion = @obs
                                WHERE id_equipo = @id_e
                            `);
                    }
                }
                logger.info(`EQUIPMENT REASSIGNMENT: ${reasignaciones.length} equipments reassigned manually.`);
            }
            return { success: true };
        } catch (error) {
            logger.error('Error in executeEquipmentReassignment service:', error);
            throw error;
        }
    },

    getEquipmentComparisonForResampling: async (idOriginal, idNueva, idMuestreador) => {
        try {
            const pool = await getConnection();
            const request = pool.request();
            request.input('idOriginal', sql.Numeric(10, 0), Number(idOriginal));
            request.input('idNueva', sql.Numeric(10, 0), Number(idNueva));
            request.input('idMuestreador', sql.Numeric(10, 0), Number(idMuestreador));

            // LEFT: Equipment snapshot from the original ficha (APP_MA_EQUIPOS_MUESTREOS)
            // RIGHT: Current live data from mae_equipo (master table - real current state)
            const query = `
                SELECT DISTINCT
                    e.id_equipo,
                    e.nombre,
                    e.codigo,
                    e.tienefc,
                    orig.version as version_original,
                    orig.error0 as error0_original,
                    orig.error15 as error15_original,
                    orig.error30 as error30_original,
                    e.version as version_nueva,
                    e.error0 as error0_nueva,
                    e.error15 as error15_nueva,
                    e.error30 as error30_nueva
                FROM APP_MA_EQUIPOS_MUESTREOS orig
                INNER JOIN mae_equipo e ON orig.id_equipo = e.id_equipo
                WHERE orig.id_fichaingresoservicio = @idOriginal
                AND orig.id_muestreador = @idMuestreador
                AND ISNULL(orig.estado, 'ACTIVO') = 'ACTIVO'
            `;

            const result = await request.query(query);
            return result.recordset;
        } catch (error) {
            logger.error('Error in getEquipmentComparisonForResampling service:', error);
            throw error;
        }
    },

    // --- DOCUMENTO DE LA REVISIÓN / MANTENCIÓN ---
    // No hay tabla de adjuntos: el documento es un atributo de la versión del
    // equipo. mae_equipo tiene el de la revisión vigente y mae_equipo_historial
    // conserva el de cada versión anterior (ver updateEquipo, que archiva el
    // estado actual antes de sobrescribirlo).

    // Documento vigente del equipo, para descargarlo desde el listado.
    getDocumentoEquipo: async (idEquipo) => {
        const pool = await getConnection();
        if (!(await hasDocsColumns(pool))) return null;
        const r = await pool.request()
            .input('id', sql.Int, Number(idEquipo))
            .query(`SELECT id_equipo, codigo, documento_nombre, documento_ruta, documento_fecha
                    FROM mae_equipo WHERE id_equipo = @id`);
        const row = r.recordset[0];
        return row?.documento_ruta ? row : null;
    },

    // Documento de una versión archivada, para descargarlo desde el historial.
    getDocumentoHistorial: async (idHistorial) => {
        const pool = await getConnection();
        if (!(await hasDocsColumns(pool))) return null;
        const r = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(idHistorial))
            .query(`SELECT id_historial, id_equipo, version, documento_nombre, documento_ruta, documento_fecha
                    FROM mae_equipo_historial WHERE id_historial = @id`);
        const row = r.recordset[0];
        return row?.documento_ruta ? row : null;
    },

    // Traduce la ruta relativa guardada (/uploads/equipos/doc-x.pdf) a una ruta
    // absoluta dentro de UPLOAD_PATH, y rechaza cualquier cosa que se salga de
    // esa carpeta (path traversal vía una fila manipulada en la BD).
    resolveDocumentoPath: (rutaArchivo) => {
        if (!rutaArchivo) return null;
        const uploadRoot = process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads');
        const equiposRoot = path.resolve(uploadRoot, 'equipos');
        const abs = path.resolve(uploadRoot, rutaArchivo.replace(/^\/uploads\//, ''));
        if (abs !== equiposRoot && !abs.startsWith(equiposRoot + path.sep)) return null;
        return abs;
    }
};

export default equipoService;
