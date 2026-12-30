import sql from 'mssql';
import { hayColumnaHabilitaVerifTemp, filtroEstadoVerifTemp, requiereHabilitacion } from '../utils/habilitacionVerifTemp.js';
import fs from 'fs';
import path from 'path';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import equipoService from './equipo.service.js';
import { generarPdfVerificacion } from './verificacionTemperatura.pdf.js';
import revisionDocumentalService from './revisionDocumental.service.js';
import firmaRemotaService from './firmaRemota.service.js';
import auditService from './audit.service.js';
import { aceptacionEnAppActiva, avisarEnLaApp } from './fichaFirmaRecibe.js';
import { calcularVerificacion, normalizarLecturas, lecturasVacias, sumarMeses, TOLERANCIA } from '../utils/verificacionTemperatura.calc.js';
import { condicionAlcance, equipoDentro, errorFueraDeAlcance } from '../utils/alcanceEquipos.js';
import { firmaDeMuestreador } from './firmaMuestreador.js';
import firmaDigitalService from './firmaDigital.service.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';
import { avisarUsuario, avisarPermiso, PERMISO_AREA_TECNICA } from '../utils/avisosCalidad.js';

// Alcance de equipos (utils/alcanceEquipos.js): quien lo tiene solo ve y hace las verificaciones de sus equipos y
// firma como su propio muestreador. `alcance` = null → sin restricción.
// Además, solo ve SUS fichas: las que creó él o las que le toca firmar (su muestreador), no las de los demás.
export const condicionFichaPropia = (alcance, req, aliasV = 'v') => {
    if (!alcance) return '1 = 1';
    const partes = [];
    if (alcance.idUsuario) { req.input('propia_u', sql.Numeric(10, 0), Number(alcance.idUsuario)); partes.push(`${aliasV}.id_usuario_crea = @propia_u`); }
    if (alcance.muestreador) { req.input('propia_m', sql.Numeric(10, 0), Number(alcance.muestreador)); partes.push(`${aliasV}.id_muestreador = @propia_m`); }
    return partes.length ? `(${partes.join(' OR ')})` : '1 = 0';
};
const existeEquipoEnAlcance = (alcance, req, aliasV = 'v') => (alcance
    ? `EXISTS (SELECT 1 FROM mae_equipo ea WHERE ea.id_equipo = ${aliasV}.id_equipo AND ${condicionAlcance(alcance, req, 'ea', 'alcv')}) AND ${condicionFichaPropia(alcance, req, aliasV)}`
    : '1 = 1');

// Firma registrada de un muestreador: la de ADL SAMPLING (o su firma digital) y, si quien firma es ese mismo
// muestreador con su usuario de ADL One, la de su Perfil.
const firmaRegistradaDe = async (pool, idMuestreador, { idUsuario = null, alcance = null } = {}) => {
    const deApp = await firmaDeMuestreador(pool, idMuestreador);
    if (deApp?.imagen) return deApp.imagen;
    if (idUsuario && alcance?.muestreador && Number(alcance.muestreador) === Number(idMuestreador)) {
        const propia = await firmaDigitalService.vigente('USUARIO', idUsuario).catch(() => null);
        if (propia?.imagen) return propia.imagen;
    }
    return null;
};

// Formulario OI-FoGe-39 "Verificación Intermedia de Temperatura" digitalizado.
// Ver migrations/add_verificacion_temperatura.sql para el flujo de estados.

const TABLA = 'mae_verificacion_temperatura';
// Verificaciones con fecha futura que aún no se aplican al equipo (se aplican el día de su fecha; ver scheduler).
const TABLA_PEND = 'mae_verificacion_temp_pendiente';
const hayTablaPendiente = async (pool) => {
    const r = await pool.request().query("SELECT OBJECT_ID('mae_verificacion_temp_pendiente', 'U') AS t");
    return !!r.recordset[0].t;
};
const PDF_DIR = path.join(process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads'), 'equipos');

// Equipos que llevan este formulario: los que miden temperatura según su
// catálogo (Sondas pH/T°, Medidores de pH, Medidores de Oxígeno Disuelto y
// Multiparámetros — exactamente los tipos de la planilla Excel), menos los
// propios termómetros patrón (se calibran afuera), los cables de descarga
// (su "qué mide" dice Temperatura porque transmiten ese dato, pero no miden).
// Por estado: los Operativos siempre; los Fuera de Servicio y Dados de Baja solo si Gestión de Calidad los
// habilitó para la verificación desde el Inventario de Equipos (utils/habilitacionVerifTemp.js).
const FILTRO_TIPO = `
    e.que_mide LIKE '%temperatura%'
    AND ISNULL(e.tipoequipo, '') NOT IN ('Termometro patrón', 'Cable de descarga de datos')`;
const filtroElegibles = async (pool) => `${FILTRO_TIPO}
    AND ${filtroEstadoVerifTemp(await hayColumnaHabilitaVerifTemp(pool))}`;

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });

// "Antecedentes del Termómetro Patrón" (C23:H28 de la hoja Excel). mae_equipo no
// los tiene: se guardan en cada ficha y una ficha nueva con el mismo patrón los
// copia de la última que los tenga, para no reescribirlos cada vez.
const CAMPOS_PATRON = [
    { campo: 'patron_marca', tipo: () => sql.NVarChar(100), max: 100 },
    { campo: 'patron_modelo', tipo: () => sql.NVarChar(100), max: 100 },
    { campo: 'patron_serie', tipo: () => sql.NVarChar(100), max: 100 },
    { campo: 'patron_identificacion', tipo: () => sql.NVarChar(150), max: 150 },
    { campo: 'patron_intervalo', tipo: () => sql.NVarChar(100), max: 100 },
    { campo: 'patron_fecha_calibracion', tipo: () => sql.Date, fecha: true },
    { campo: 'patron_empresa', tipo: () => sql.NVarChar(150), max: 150 },
    { campo: 'patron_maxima_division', tipo: () => sql.NVarChar(50), max: 50 },
];
const LISTA_CAMPOS_PATRON = CAMPOS_PATRON.map((c) => c.campo).join(', ');
const ALGUNO_CAMPO_PATRON = CAMPOS_PATRON.map((c) => `${c.campo} IS NOT NULL`).join(' OR ');

// Las columnas llegan con add_patron_antecedentes_verificacion_temperatura.sql;
// sin ella todo sigue funcionando, solo que esta sección no se guarda.
let columnasPatronExisten = false;
const hayColumnasPatron = async (pool) => {
    if (columnasPatronExisten) return true;
    try {
        const r = await pool.request().query(`SELECT COL_LENGTH('${TABLA}', 'patron_marca') AS c`);
        columnasPatronExisten = !!r.recordset[0]?.c;
        if (!columnasPatronExisten) logger.warn('Faltan los antecedentes del patrón — ejecute migrations/add_patron_antecedentes_verificacion_temperatura.sql');
    } catch (e) {
        logger.warn('No se pudo verificar patron_marca: ' + e.message);
    }
    return columnasPatronExisten;
};

// Trazabilidad: quién envió a firma, devolvió a borrador, registró la firma o
// anuló (migrations/add_trazabilidad_verificacion_temperatura.sql). Sin esas
// columnas todo sigue igual, solo que no se guarda quién lo hizo.
let columnasTrazaExisten = false;
let columnasTrazaRevisadas = 0;
const hayColumnasTraza = async (pool) => {
    if (columnasTrazaExisten) return true;
    if (Date.now() - columnasTrazaRevisadas < 5 * 60 * 1000) return false;
    columnasTrazaRevisadas = Date.now();
    try {
        const r = await pool.request().query(`SELECT COL_LENGTH('${TABLA}', 'id_usuario_envio_firma') AS c`);
        columnasTrazaExisten = !!r.recordset[0]?.c;
        if (!columnasTrazaExisten) logger.warn('Falta la trazabilidad de verificaciones — ejecute migrations/add_trazabilidad_verificacion_temperatura.sql');
    } catch (e) {
        logger.warn('No se pudo verificar id_usuario_envio_firma: ' + e.message);
    }
    return columnasTrazaExisten;
};

// V°B° de Gestión de Calidad (migrations/add_vobo_calidad_verificaciones.sql): el muestreador firma → PENDIENTE_VOBO →
// Calidad da el V°B. (se aplica al equipo y queda FIRMADA) o la rechaza (RECHAZADA y se crea otra en borrador).
// Sin esas columnas rige el flujo anterior: la firma del muestreador se aplica de inmediato.
let columnasVoboExisten = false;
let columnasVoboRevisadas = 0;
const hayColumnasVobo = async (pool) => {
    if (columnasVoboExisten) return true;
    if (Date.now() - columnasVoboRevisadas < 60 * 1000) return false;
    columnasVoboRevisadas = Date.now();
    try {
        const r = await pool.request().query(`SELECT COL_LENGTH('${TABLA}', 'id_verificacion_origen') AS c`);
        columnasVoboExisten = !!r.recordset[0]?.c;
    } catch (e) {
        logger.warn('No se pudo verificar el V°B° de verificación de temperatura: ' + e.message);
    }
    return columnasVoboExisten;
};
const AREA_AVISO = 'VerificacionTemperatura';
const nombreDe = (usuario) => String(usuario?.name || usuario?.username || '').trim().slice(0, 150) || null;

// Registro en App_Audit_Log de cada cambio de estado de una ficha. Nunca
// interrumpe la acción (audit.service ya captura sus propios errores).
// El registro exige un usuario: lo que se hace desde ADL SAMPLING lo anota verificacionTemperaturaMuestreador.js.
const auditar = (idUsuario, evento, v, descripcion, extra = {}) => idUsuario && auditService.log({
    usuario_id: idUsuario || null,
    area_key: 'gestion-calidad',
    modulo_nombre: 'Verificación de Temperatura',
    evento_tipo: evento,
    entidad_nombre: TABLA,
    entidad_id: v.id_verificacion,
    descripcion_humana: `${descripcion} — ${v.codigo_equipo} (${v.periodo})`,
    datos_anteriores: { estado: v.estado },
    datos_nuevos: extra,
}).catch(() => { /* ya registrado por audit.service */ });

// Máxima división del termómetro verificado y del patrón: siempre 5, no se modifica.
const MAXIMA_DIVISION_FIJA = '5';

// Cada lectura queda registrada cuando se escribe su temperatura TP (marca `reg`): desde ahí la TP queda bloqueada y no
// cambia aunque llegue otro valor; solo se puede borrar (la × del formulario desregistra la fila) y vuelve a quedar por
// registrar con la TP nominal del rango. La hora y el minuto se digitan a mano, aparte, y se guardan tal cual llegan.
// Hora y fecha de Chile, sin depender de la zona horaria del servidor.
const ZONA = 'America/Santiago';
const partesChile = (d = new Date()) => Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(d).map((p) => [p.type, p.value]),
);
export const bloquearTpRegistradas = (previas, nuevas) => {
    for (const r of Object.keys(nuevas)) {
        nuevas[r] = nuevas[r].map((f, i) => {
            const prev = previas[r]?.[i];
            const reg = !!f.reg;
            // Registrada: la TP no cambia su valor hasta que se desregistre. Sin registrar: queda la TP nominal.
            const tp = reg ? (prev?.reg ? prev.tp : f.tp) : Number(r);
            return { ...f, reg, tp };
        });
    }
    return nuevas;
};
// Filas sin TP registrada.
const tpSinRegistrar = (lecturas) => Object.values(lecturas).reduce((n, filas) => n + filas.filter((f) => !f.reg).length, 0);

// Antecedentes vigentes de cada patrón (marca, modelo, serie, calibración…),
// en mae_termometro_patron_antecedentes (migrations/add_antecedentes_termometro_patron.sql).
// Sin esa tabla se usan los de la última ficha con el mismo patrón.
const TABLA_ANT_PATRON = 'mae_termometro_patron_antecedentes';
let tablaAntPatronExiste = false;
let tablaAntPatronRevisada = 0; // si falta, se vuelve a revisar (y avisar) cada 5 min
const hayTablaAntPatron = async (pool) => {
    if (tablaAntPatronExiste) return true;
    if (Date.now() - tablaAntPatronRevisada < 5 * 60 * 1000) return false;
    tablaAntPatronRevisada = Date.now();
    try {
        const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA_ANT_PATRON}', 'U') AS o`);
        tablaAntPatronExiste = !!r.recordset[0]?.o;
        if (!tablaAntPatronExiste) logger.warn(`Falta ${TABLA_ANT_PATRON} — ejecute migrations/add_antecedentes_termometro_patron.sql`);
    } catch (e) {
        logger.warn(`No se pudo verificar ${TABLA_ANT_PATRON}: ${e.message}`);
    }
    return tablaAntPatronExiste;
};

const fechaYmd = (f) => (f instanceof Date ? f.toISOString().slice(0, 10) : (f ? String(f).slice(0, 10) : null));

// Datos del inventario OI-FoGe-21 (hoja EQUIPOS MUESTREO), los mismos que
// siembra la migración. Respaldo para cuando la tabla aún no existe o le falta
// un dato: así la ficha se llena igual.
const ANTECEDENTES_INVENTARIO = {
    'TPA.01/MA.PM': { patron_marca: 'HANNA INSTRUMENTS', patron_modelo: 'HI935003', patron_serie: 'TA02360040', patron_fecha_calibracion: '2026-06-17', patron_empresa: 'CESMEC' },
    'TPA.02/MA.VI': { patron_marca: 'HANNA INSTRUMENTS', patron_modelo: 'HI935005', patron_serie: '7400002101', patron_fecha_calibracion: '2026-09-29', patron_empresa: 'CESMEC' },
    'TPA.03/MA.AY': { patron_marca: 'HANNA INSTRUMENTS', patron_modelo: 'HI935005', patron_serie: '7400048101', patron_fecha_calibracion: '2026-09-29', patron_empresa: 'CESMEC' },
};

// Antecedentes de un patrón campo por campo: los de la tabla de patrones; donde
// falte algo, los de su última ficha; y si aún falta, los del inventario
// (identificación especial = código del patrón). id_patron → { patron_marca, … }.
const antecedentesDePatrones = async (pool, idPatron = null) => {
    const conTabla = await hayTablaAntPatron(pool);
    const conFichas = await hayColumnasPatron(pool);
    const req = pool.request();
    if (idPatron) req.input('p', sql.Numeric(10, 0), Number(idPatron));
    const r = await req.query(`
        SELECT e.id_equipo, e.codigo,
               ${CAMPOS_PATRON.map((c) => {
                   const fuentes = [conTabla && `t.${c.campo}`, conFichas && `f.${c.campo}`].filter(Boolean);
                   const valor = fuentes.length > 1 ? `COALESCE(${fuentes.join(', ')})` : (fuentes[0] || 'NULL');
                   return `${valor} AS ${c.campo}`;
               }).join(',\n               ')}
        FROM mae_equipo e
        ${conTabla ? `LEFT JOIN ${TABLA_ANT_PATRON} t ON t.id_equipo = e.id_equipo` : ''}
        ${conFichas ? `OUTER APPLY (SELECT TOP 1 ${LISTA_CAMPOS_PATRON} FROM ${TABLA}
                                     WHERE id_patron = e.id_equipo AND (${ALGUNO_CAMPO_PATRON})
                                     ORDER BY ISNULL(fecha_modificacion, fecha_creacion) DESC) f` : ''}
        WHERE ${FILTRO_PATRON.replace(/(tipoequipo|codigo)/g, 'e.$1')} ${idPatron ? 'AND e.id_equipo = @p' : ''}`);
    return Object.fromEntries(r.recordset.map((p) => {
        const inventario = { patron_identificacion: p.codigo, ...(ANTECEDENTES_INVENTARIO[String(p.codigo || '').trim()] || {}) };
        return [
            Number(p.id_equipo),
            Object.fromEntries(CAMPOS_PATRON.map((c) => {
                if (c.campo === 'patron_maxima_division') return [c.campo, MAXIMA_DIVISION_FIJA];
                const v = c.fecha ? fechaYmd(p[c.campo]) : p[c.campo];
                return [c.campo, v ?? inventario[c.campo] ?? null];
            })),
        ];
    }));
};

// Copia a la ficha los antecedentes vigentes del patrón.
const heredarAntecedentesPatron = async (pool, idVerificacion, idPatron) => {
    if (!idPatron || !(await hayColumnasPatron(pool))) return;
    const ant = (await antecedentesDePatrones(pool, idPatron))[Number(idPatron)];
    if (!ant || CAMPOS_PATRON.every((c) => ant[c.campo] == null)) return;
    const req = pool.request().input('id', sql.Int, Number(idVerificacion));
    for (const c of CAMPOS_PATRON) req.input(c.campo, c.tipo(), ant[c.campo]);
    await req.query(`UPDATE ${TABLA} SET ${CAMPOS_PATRON.map((c) => `${c.campo} = @${c.campo}`).join(', ')} WHERE id_verificacion = @id`);
};

// Lo que se guarda en una ficha pasa a ser lo vigente del patrón (ej. una
// nueva fecha de calibración): las fichas siguientes ya lo traen.
const guardarAntecedentesPatron = async (pool, idPatron, valores) => {
    if (!idPatron || !(await hayTablaAntPatron(pool))) return;
    if (CAMPOS_PATRON.every((c) => valores[c.campo] == null)) return;
    const req = pool.request().input('p', sql.Numeric(10, 0), Number(idPatron));
    for (const c of CAMPOS_PATRON) req.input(c.campo, c.tipo(), valores[c.campo]);
    await req.query(`
        IF EXISTS (SELECT 1 FROM ${TABLA_ANT_PATRON} WHERE id_equipo = @p)
            UPDATE ${TABLA_ANT_PATRON} SET ${CAMPOS_PATRON.map((c) => `${c.campo} = @${c.campo}`).join(', ')}, fecha_modificacion = GETDATE()
            WHERE id_equipo = @p
        ELSE
            INSERT INTO ${TABLA_ANT_PATRON} (id_equipo, ${LISTA_CAMPOS_PATRON})
            VALUES (@p, ${CAMPOS_PATRON.map((c) => `@${c.campo}`).join(', ')})`);
};

const hoyYmd = () => {
    const p = partesChile();
    return `${p.year}-${p.month}-${p.day}`;
};

const ymd = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : (v ? String(v).slice(0, 10) : null));

const validarFecha = (f) => {
    const s = ymd(f);
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw error('Fecha de verificación inválida');
    // Se admite cualquier fecha (incluidas futuras, p. ej. campañas del próximo año).
    return s;
};

const validarPeriodo = (p, fecha) => {
    const s = p ? String(p) : String(fecha).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(s)) throw error('Periodo inválido (formato AAAA-MM)');
    return s;
};

const nombreUsuario = async (pool, idUsuario) => {
    if (!idUsuario) return null;
    const r = await pool.request().input('u', sql.Numeric(10, 0), Number(idUsuario))
        .query('SELECT TOP 1 ISNULL(NULLIF(LTRIM(RTRIM(usuario)), \'\'), nombre_usuario) AS n FROM mae_usuario WHERE id_usuario = @u');
    return r.recordset[0]?.n || null;
};

// Patrón por defecto según la sede del equipo: el termómetro patrón (TPA.*)
// de esa sede; si la sede no tiene uno (ej. Punta Arenas) se usa el de Puerto
// Montt, que es lo que hacía la planilla.
// Solo los termómetros patrón TPA (los de la planilla); las sondas patrón STP no se usan en este formulario.
const FILTRO_PATRON = "tipoequipo = 'Termometro patrón' AND codigo LIKE 'TPA%'";

const patronPorSede = async (pool, sede) => {
    const r = await pool.request().input('s', sql.VarChar(10), sede || 'PM').query(`
        SELECT TOP 1 id_equipo, codigo, nombre, sede, error0, error15, error30
        FROM mae_equipo
        WHERE ${FILTRO_PATRON} AND habilitado = 'S'
        ORDER BY CASE WHEN sede = @s THEN 0 WHEN sede = 'PM' THEN 1 ELSE 2 END, codigo`);
    return r.recordset[0] || null;
};

const obtenerPatron = async (pool, idPatron) => {
    const r = await pool.request().input('id', sql.Numeric(10, 0), Number(idPatron))
        .query(`SELECT id_equipo, codigo, nombre, sede, error0, error15, error30 FROM mae_equipo WHERE id_equipo = @id AND ${FILTRO_PATRON} AND habilitado = 'S'`);
    if (!r.recordset[0]) throw error('El termómetro patrón seleccionado no existe o está deshabilitado', 404);
    return r.recordset[0];
};

// Certificado del patrón que estaba vigente en la fecha de la verificación (el
// último calibrado hasta esa fecha), de mae_termometro_patron_errores. null si
// la tabla no existe o el patrón no tiene un certificado anterior a esa fecha.
const certificadoPatron = async (pool, idPatron, fecha) => {
    if (!idPatron || !fecha || !(await hayTablaErrPatron(pool))) return null;
    const r = await pool.request()
        .input('p', sql.Numeric(10, 0), Number(idPatron))
        .input('f', sql.Date, String(fecha).slice(0, 10))
        .query(`
            SELECT TOP 1 anio, CONVERT(VARCHAR(10), fecha_calibracion, 23) AS fecha_calibracion,
                   error0, error15, error30, CONVERT(VARCHAR(10), valido_hasta, 23) AS valido_hasta
            FROM ${TABLA_ERR_PATRON}
            WHERE id_equipo = @p AND COALESCE(fecha_calibracion, DATEFROMPARTS(anio, 1, 1)) <= @f
            ORDER BY COALESCE(fecha_calibracion, DATEFROMPARTS(anio, 1, 1)) DESC, anio DESC`);
    return r.recordset[0] || null;
};

// Errores del patrón que corresponden a la fecha: los de su certificado de esa
// fecha; si no hay, los vigentes del equipo patrón.
const erroresParaFecha = async (pool, patron, fecha) => {
    const cert = await certificadoPatron(pool, patron?.id_equipo, fecha);
    if (!cert) return patron;
    return {
        ...patron,
        error0: cert.error0 ?? patron.error0,
        error15: cert.error15 ?? patron.error15,
        error30: cert.error30 ?? patron.error30,
    };
};

// No se envía a firma ni se firma con un patrón cuyo certificado ya había
// vencido en la fecha de la verificación.
const exigirPatronVigente = async (pool, v) => {
    if (!v.id_patron) throw error('La ficha no tiene termómetro patrón');
    const cert = await certificadoPatron(pool, v.id_patron, v.fecha_verificacion);
    if (cert?.valido_hasta && cert.valido_hasta < String(v.fecha_verificacion).slice(0, 10)) {
        const [y, m, d] = cert.valido_hasta.split('-');
        throw error(`El certificado del patrón ${v.patron_codigo || ''} venció el ${d}-${m}-${y}, antes de la fecha de la verificación. Registre el certificado nuevo en "Errores de patrón" o use otro patrón.`, 409);
    }
};

const SELECT_LISTA = `
    SELECT v.id_verificacion, v.id_equipo, v.codigo_equipo, v.nombre_equipo, v.sede, v.periodo,
           CONVERT(VARCHAR(10), v.fecha_verificacion, 23) AS fecha_verificacion,
           v.patron_codigo, v.error0, v.error15, v.error30, v.cumple, v.estado,
           v.id_muestreador, m.nombre_muestreador AS muestreador_nombre,
           v.id_usuario_responsable,
           (SELECT TOP 1 ISNULL(NULLIF(LTRIM(RTRIM(u.usuario)), ''), u.nombre_usuario) FROM mae_usuario u WHERE u.id_usuario = v.id_usuario_responsable) AS responsable_nombre,
           v.fecha_firma, CONVERT(VARCHAR(10), v.siguiente_verificacion, 23) AS siguiente_verificacion,
           v.pdf_ruta, v.motivo_anulacion, v.fecha_creacion, v.fecha_modificacion
    FROM ${TABLA} v
    LEFT JOIN mae_muestreador m ON m.id_muestreador = v.id_muestreador`;

const cargar = async (pool, id) => {
    const r = await pool.request().input('id', sql.Int, Number(id)).query(`
        SELECT v.*, CONVERT(VARCHAR(10), v.fecha_verificacion, 23) AS fecha_ymd,
               CONVERT(VARCHAR(10), v.siguiente_verificacion, 23) AS siguiente_ymd,
               m.nombre_muestreador AS muestreador_nombre,
               CASE WHEN m.firma_muestreador IS NOT NULL AND LEN(m.firma_muestreador) > 0 THEN 1 ELSE 0 END AS muestreador_tiene_firma,
               (SELECT TOP 1 ISNULL(NULLIF(LTRIM(RTRIM(u.usuario)), ''), u.nombre_usuario) FROM mae_usuario u WHERE u.id_usuario = v.id_usuario_responsable) AS responsable_nombre,
               (SELECT TOP 1 em.nombre_muestreador FROM mae_equipo e JOIN mae_muestreador em ON em.id_muestreador = e.id_muestreador WHERE e.id_equipo = v.id_equipo) AS equipo_muestreador_nombre
        FROM ${TABLA} v
        LEFT JOIN mae_muestreador m ON m.id_muestreador = v.id_muestreador
        WHERE v.id_verificacion = @id`);
    const v = r.recordset[0];
    if (!v) throw error('Ficha de verificación no encontrada', 404);
    // DATE llega como objeto Date: se deja en 'AAAA-MM-DD' como las demás fechas.
    if (v.patron_fecha_calibracion instanceof Date) v.patron_fecha_calibracion = v.patron_fecha_calibracion.toISOString().slice(0, 10);
    v.fecha_verificacion = v.fecha_ymd;
    v.siguiente_verificacion = v.siguiente_ymd;
    delete v.fecha_ymd;
    delete v.siguiente_ymd;
    // Fichas abiertas: máxima división fija y, si la ficha aún no tiene
    // antecedentes del patrón, los vigentes del patrón (formulario y PDF).
    if (v.estado === 'BORRADOR' || v.estado === 'PENDIENTE_FIRMA') {
        v.maxima_division = MAXIMA_DIVISION_FIJA;
        // Cada dato del patrón que la ficha no tenga se toma de los vigentes del
        // patrón. Vale también al estar pendiente de firma: con esto se genera el
        // PDF definitivo al firmar.
        if (v.id_patron && CAMPOS_PATRON.some((c) => v[c.campo] == null || v[c.campo] === '')) {
            const ant = (await antecedentesDePatrones(pool, v.id_patron))[Number(v.id_patron)];
            if (ant) for (const c of CAMPOS_PATRON) if (v[c.campo] == null || v[c.campo] === '') v[c.campo] = ant[c.campo];
        }
        v.patron_maxima_division = MAXIMA_DIVISION_FIJA;
    }
    return v;
};

const resultadoCalculo = (v) => calcularVerificacion(normalizarLecturas(v.lecturas), {
    0: v.patron_error0, 15: v.patron_error15, 30: v.patron_error30,
});

// Sesión de firma por celular de una ficha (ver firmaRemota.service.js), con
// los datos que ve el muestreador antes de firmar. urlDe=null: sin QR (se abre
// desde el propio celular).
const sesionFirma = async (pool, v, idMuestreador, urlDe, idUsuario) => {
    if (v.estado !== 'PENDIENTE_FIRMA') throw error('La ficha debe estar pendiente de firma', 409);
    if (!idMuestreador) throw error('Seleccione el muestreador que firma');
    const m = (await pool.request().input('m', sql.Numeric(10, 0), idMuestreador)
        .query('SELECT nombre_muestreador FROM mae_muestreador WHERE id_muestreador = @m')).recordset[0];
    if (!m) throw error('Muestreador no encontrado', 404);
    const calc = resultadoCalculo(v);
    return firmaRemotaService.crear({
        idVerificacion: Number(v.id_verificacion),
        idMuestreador,
        idUsuario,
        url: urlDe,
        info: {
            codigo_equipo: v.codigo_equipo,
            nombre_equipo: v.nombre_equipo,
            fecha_verificacion: v.fecha_verificacion,
            muestreador: m.nombre_muestreador,
            cumple: calc.cumple,
            errores: [0, 15, 30].map((r) => ({ rango: r, error: calc.rangos[r].promedio })),
            observacion: v.observacion || null,
        },
    });
};

const fmt1 = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 2 }));

// ── Errores de patrón por año (migrations/add_errores_termometro_patron.sql) ──
// El año más reciente de cada patrón es el vigente: sus errores se copian a
// mae_equipo, que es de donde los toman las fichas nuevas.
const TABLA_ERR_PATRON = 'mae_termometro_patron_errores';
let tablaErrPatronExiste = false;
let tablaErrPatronRevisada = 0;
const hayTablaErrPatron = async (pool) => {
    if (tablaErrPatronExiste) return true;
    if (Date.now() - tablaErrPatronRevisada < 5 * 60 * 1000) return false;
    tablaErrPatronRevisada = Date.now();
    try {
        const r = await pool.request().query(`SELECT OBJECT_ID('${TABLA_ERR_PATRON}', 'U') AS o`);
        tablaErrPatronExiste = !!r.recordset[0]?.o;
        if (!tablaErrPatronExiste) logger.warn(`Falta ${TABLA_ERR_PATRON} — ejecute migrations/add_errores_termometro_patron.sql`);
    } catch (e) {
        logger.warn(`No se pudo verificar ${TABLA_ERR_PATRON}: ${e.message}`);
    }
    return tablaErrPatronExiste;
};
const exigirTablaErrPatron = async (pool) => {
    // Forzar la revisión: quien guarda puede haber corrido la migración recién.
    tablaErrPatronRevisada = 0;
    if (!(await hayTablaErrPatron(pool))) throw error('Falta ejecutar la migración add_errores_termometro_patron.sql en la base de datos', 503);
};

// Error de un patrón: número con hasta 2 decimales, en ±5 °C (los reales son décimas).
const errorPatron = (v, nombre) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n) || Math.abs(n) > 5) throw error(`${nombre}: ingrese un número entre -5 y 5`);
    return Math.round(n * 100) / 100;
};
const fechaOpcional = (f, nombre) => {
    if (f === null || f === undefined || f === '') return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f)) || Number.isNaN(new Date(f).getTime())) throw error(`${nombre}: fecha inválida`);
    return String(f);
};
const filaErrorPatron = (f) => {
    const anio = Number(f.anio);
    if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) throw error('Año inválido');
    if (!f.id_equipo) throw error('Falta el termómetro patrón');
    const fila = {
        id_equipo: Number(f.id_equipo),
        anio,
        fecha_calibracion: fechaOpcional(f.fecha_calibracion, 'Última calibración'),
        error0: errorPatron(f.error0, '0 °C'),
        error15: errorPatron(f.error15, '15 °C'),
        error30: errorPatron(f.error30, '30 °C'),
        valido_hasta: fechaOpcional(f.valido_hasta, 'Válido hasta'),
    };
    // Un rango vacío se tomaba como error 0: el certificado trae los tres.
    const faltan = [['0 °C', fila.error0], ['15 °C', fila.error15], ['30 °C', fila.error30]].filter(([, v]) => v === null).map(([n]) => n);
    if (faltan.length) throw error(`Ingrese el error del patrón en ${faltan.join(', ')} (si el certificado indica 0, escriba 0)`);
    // La fecha de calibración decide qué certificado usa cada ficha según su fecha.
    if (!fila.fecha_calibracion) throw error('Ingrese la fecha de la última calibración (la del certificado)');
    if (fila.fecha_calibracion > hoyYmd()) throw error('La fecha de calibración no puede ser futura');
    if (fila.valido_hasta && fila.valido_hasta < fila.fecha_calibracion) {
        throw error('"Válido hasta" no puede ser anterior a la última calibración');
    }
    return fila;
};

// Copia el año más reciente del patrón a mae_equipo (errores) y a los
// antecedentes (fecha de calibración), para que las fichas nuevas lo usen.
// Ficha del equipo patrón con el certificado nuevo: errores, última
// calibración, próxima revisión (válido hasta) y una línea en la observación
// con la misma forma que deja la firma de una ficha. Pasa por updateEquipo
// para que quede como una versión más en el historial del equipo.
const actualizarEquipoPatron = async (tx, f, observacion, idUsuario) => {
    const actual = await equipoService.getEquipoById(f.id_equipo);
    const fecha = f.fecha_calibracion || hoyYmd();
    const [y, mo, d] = fecha.split('-');
    const vh = f.valido_hasta ? f.valido_hasta.split('-').reverse().join('-') : null;
    const lineaObs = `${d}.${mo}.${y.slice(2)} Calibración termómetro patrón (certificado ${f.anio}): `
        + `error 0/15/30 °C ${fmt1(f.error0)} / ${fmt1(f.error15)} / ${fmt1(f.error30)}.${vh ? ` Válido hasta ${vh}.` : ''} ${observacion}`;
    const obsActual = String(actual?.observacion || '').trim();
    const payload = {
        error0: f.error0 ?? 0,
        error15: f.error15 ?? 0,
        error30: f.error30 ?? 0,
        tiene_fc: 'SI',
        observacion: obsActual && obsActual !== 'No Aplica' ? `${obsActual}\n${lineaObs}` : lineaObs,
    };
    if (f.fecha_calibracion) payload.ultima_verificacion = f.fecha_calibracion;
    if (f.valido_hasta) {
        payload.siguiente_verificacion = f.valido_hasta;
        // updateEquipo rechaza una vigencia ya vencida: un certificado atrasado solo mueve la siguiente revisión.
        if (f.valido_hasta >= hoyYmd()) payload.vigencia = f.valido_hasta;
    }
    await equipoService.updateEquipo(f.id_equipo, payload, idUsuario, tx);
};

const sincronizarPatronVigente = async (tx, idEquipo) => {
    const r = await new sql.Request(tx).input('p', sql.Numeric(10, 0), idEquipo).query(`
        SELECT TOP 1 anio, fecha_calibracion, error0, error15, error30, valido_hasta
        FROM ${TABLA_ERR_PATRON} WHERE id_equipo = @p ORDER BY anio DESC`);
    const v = r.recordset[0];
    if (!v) return;
    await new sql.Request(tx)
        .input('p', sql.Numeric(10, 0), idEquipo)
        .input('e0', sql.Decimal(6, 2), v.error0 ?? 0)
        .input('e15', sql.Decimal(6, 2), v.error15 ?? 0)
        .input('e30', sql.Decimal(6, 2), v.error30 ?? 0)
        .input('fc', sql.Date, v.fecha_calibracion || null)
        .input('vh', sql.Date, v.valido_hasta || null)
        .query(`UPDATE mae_equipo 
                SET error0 = @e0, error15 = @e15, error30 = @e30,
                    Ultima_verificacion = ISNULL(@fc, Ultima_verificacion),
                    Siguiente_verificacion = ISNULL(@vh, Siguiente_verificacion)
                WHERE id_equipo = @p AND tipoequipo = 'Termometro patrón'`);
    if (v.fecha_calibracion && (await hayTablaAntPatron(tx))) {
        await new sql.Request(tx)
            .input('p', sql.Numeric(10, 0), idEquipo)
            .input('f', sql.Date, v.fecha_calibracion)
            .query(`UPDATE ${TABLA_ANT_PATRON} SET patron_fecha_calibracion = @f, fecha_modificacion = GETDATE()
                    WHERE id_equipo = @p`);
    }
    logger.info(`Errores de patrón: ${idEquipo} sincronizado con el año ${v.anio}`);
};

// Escribe la ficha en el equipo (dentro de la transacción `tx`): errores, FC, revisión y el PDF como documento de esta
// revisión (la anterior pasa al historial). Un equipo que NO CUMPLE pasa a Fuera de Servicio.
const escribirEnEquipo = async (tx, v, calc, ruta, siguiente, idUsuario) => {
    const noCumple = calc.cumple === false;
    const actual = await equipoService.getEquipoById(v.id_equipo);
    const [y, mo, d] = v.fecha_verificacion.split('-');
    const lineaObs = `${d}.${mo}.${y.slice(2)} Verificación intermedia de temperatura (OI-FoGe-39, ficha N° ${v.id_verificacion}): `
        + `${calc.cumple ? 'Cumple' : 'NO CUMPLE'}. Error 0/15/30 °C: ${fmt1(calc.rangos[0].promedio)} / ${fmt1(calc.rangos[15].promedio)} / ${fmt1(calc.rangos[30].promedio)}.`
        + (noCumple ? ' Equipo pasa a Fuera de Servicio hasta su corrección y nueva verificación.' : '');
    const obsActual = String(actual?.observacion || '').trim();
    const redondear1 = (n) => Math.round(Number(n) * 10) / 10;
    const payload = {
        error0: redondear1(calc.rangos[0].promedio),
        error15: redondear1(calc.rangos[15].promedio),
        error30: redondear1(calc.rangos[30].promedio),
        tiene_fc: 'SI',
        ultima_verificacion: v.fecha_verificacion,
        observacion: obsActual && obsActual !== 'No Aplica' ? `${obsActual}\n${lineaObs}` : lineaObs,
        documento_ruta: ruta,
        documento_nombre: `OI-FoGe-39 Verificación T° ${d}-${mo}-${y}`,
    };
    if (noCumple) {
        // Un equipo dado de baja se queda así.
        if (!/baja/i.test(String(actual?.estado_equipo || ''))) payload.estado_equipo = 'Fuera de Servicio';
    } else {
        payload.siguiente_verificacion = siguiente;
        // updateEquipo rechaza una vigencia ya vencida; si la verificación se
        // registra tarde, se actualiza solo la siguiente revisión.
        if (siguiente >= hoyYmd()) payload.vigencia = siguiente;
    }
    await equipoService.updateEquipo(v.id_equipo, payload, idUsuario, tx);
};

// Punto único de aplicación al equipo. Si la fecha de la verificación es POSTERIOR a hoy, no toca el equipo todavía:
// guarda una pendiente que la tarea diaria aplicará cuando llegue esa fecha (hasta entonces el equipo conserva sus
// errores anteriores). Si la fecha es hoy o anterior, se aplica de inmediato como siempre.
const aplicarAlEquipo = async (tx, v, calc, ruta, siguiente, idUsuario) => {
    const pool = await getConnection();
    if (v.fecha_verificacion > hoyYmd() && (await hayTablaPendiente(pool))) {
        await new sql.Request(tx).input('idv', sql.Int, Number(v.id_verificacion))
            .query(`DELETE FROM ${TABLA_PEND} WHERE id_verificacion = @idv`);
        await new sql.Request(tx)
            .input('idv', sql.Int, Number(v.id_verificacion))
            .input('ide', sql.Numeric(10, 0), Number(v.id_equipo))
            .input('fe', sql.Date, v.fecha_verificacion)
            .query(`INSERT INTO ${TABLA_PEND} (id_verificacion, id_equipo, fecha_efecto, aplicada) VALUES (@idv, @ide, @fe, 0)`);
        return;
    }
    await escribirEnEquipo(tx, v, calc, ruta, siguiente, idUsuario);
};

const verificacionTemperaturaService = {
    // Tarea diaria (scheduler): aplica al equipo las verificaciones futuras cuya fecha ya llegó (fecha_efecto <= hoy).
    // Hasta ese día el equipo mantiene sus errores anteriores; ese día adopta los de la verificación.
    async aplicarVerificacionesPendientes() {
        const pool = await getConnection();
        if (!(await hayTablaPendiente(pool))) return { aplicadas: 0, codigos: [] };
        const hoy = hoyYmd();
        const pend = await pool.request().input('hoy', sql.Date, hoy)
            .query(`SELECT id_pendiente, id_verificacion FROM ${TABLA_PEND} WHERE aplicada = 0 AND fecha_efecto <= @hoy ORDER BY fecha_efecto, id_pendiente`);
        const codigos = [];
        for (const row of pend.recordset) {
            try {
                const v = await cargar(pool, row.id_verificacion);
                v.lecturas = normalizarLecturas(v.lecturas);
                // Si la ficha ya no está en un estado aplicable (anulada, rechazada, vuelta a borrador…), se descarta la pendiente.
                if (!['FIRMADA', 'VALID_TECNICA', 'VALIDADA'].includes(v.estado)) {
                    await pool.request().input('id', sql.Int, row.id_pendiente).query(`DELETE FROM ${TABLA_PEND} WHERE id_pendiente = @id`);
                    continue;
                }
                const calc = resultadoCalculo(v);
                const siguiente = calc.cumple === false ? null : sumarMeses(v.fecha_verificacion);
                const tx = new sql.Transaction(pool);
                await tx.begin();
                try {
                    await escribirEnEquipo(tx, v, calc, v.pdf_ruta, siguiente, null);
                    await new sql.Request(tx).input('id', sql.Int, row.id_pendiente).input('fa', sql.DateTime, new Date())
                        .query(`UPDATE ${TABLA_PEND} SET aplicada = 1, fecha_aplicacion = @fa WHERE id_pendiente = @id`);
                    await tx.commit();
                    codigos.push(v.codigo_equipo);
                } catch (e) {
                    try { await tx.rollback(); } catch { /* ya revertida */ }
                    throw e;
                }
            } catch (e) {
                logger.error(`[VerifTempPendiente] No se pudo aplicar la verificación ${row.id_verificacion} al equipo:`, e);
            }
        }
        if (codigos.length) global.io?.emit('verificacionTemperatura:cambio', { en: Date.now() });
        return { aplicadas: codigos.length, codigos };
    },

    async listar({ periodo, estado, sede, search, _alcance = null } = {}) {
        const pool = await getConnection();
        const req = pool.request();
        const where = [existeEquipoEnAlcance(_alcance, req)];
        if (periodo) { req.input('periodo', sql.VarChar(7), periodo); where.push('v.periodo = @periodo'); }
        if (estado) { req.input('estado', sql.VarChar(20), estado); where.push('v.estado = @estado'); }
        if (sede) { req.input('sede', sql.VarChar(10), sede); where.push('v.sede = @sede'); }
        if (search) { req.input('q', sql.NVarChar(200), `%${search}%`); where.push('(v.codigo_equipo LIKE @q OR v.nombre_equipo LIKE @q)'); }
        // Último creado primero: a medida que se crean fichas, las nuevas quedan arriba.
        const r = await req.query(`${SELECT_LISTA} WHERE ${where.join(' AND ')} ORDER BY v.fecha_creacion DESC, v.id_verificacion DESC`);
        return r.recordset;
    },

    async periodos(_alcance = null) {
        const pool = await getConnection();
        const req = pool.request();
        const r = await req.query(`
            SELECT periodo, COUNT(*) AS total,
                   SUM(CASE WHEN estado IN ('FIRMADA', 'VALID_TECNICA', 'VALIDADA') THEN 1 ELSE 0 END) AS firmadas
            FROM ${TABLA} v WHERE estado NOT IN ('ANULADA', 'RECHAZADA') AND ${existeEquipoEnAlcance(_alcance, req)}
            GROUP BY periodo ORDER BY periodo DESC`);
        return r.recordset;
    },

    async elegibles({ sede, periodo, _alcance = null } = {}) {
        const pool = await getConnection();
        const conCol = await hayColumnaHabilitaVerifTemp(pool);
        const req = pool.request().input('periodo', sql.VarChar(7), periodo || '');
        let filtroSede = `AND ${condicionAlcance(_alcance, req, 'e')}`;
        if (sede) { req.input('sede', sql.VarChar(10), sede); filtroSede += ' AND e.sede = @sede'; }
        // Los equipos que miden temperatura aparecen todos. Los Fuera de Servicio / Dados de Baja que
        // aún no se habilitaron quedan marcados (requiere_habilitacion = 1): se muestran pero no se
        // pueden verificar hasta habilitarlos.
        const habilitadoSel = conCol ? 'ISNULL(e.habilitado_verif_temp, 0)' : '0';
        const r = await req.query(`
            SELECT e.id_equipo, e.codigo, e.nombre, e.tipoequipo, e.sede, e.Estado AS estado_equipo, e.habilitado,
                   CASE WHEN ISNULL(e.Estado, '') LIKE '%baja%' THEN 1 ELSE 0 END AS dado_baja,
                   CASE WHEN (ISNULL(e.Estado, '') LIKE '%baja%' OR ISNULL(e.Estado, '') LIKE '%fuera%')
                             AND ${habilitadoSel} <> 1 THEN 1 ELSE 0 END AS requiere_habilitacion,
                   e.id_muestreador, m.nombre_muestreador,
                   CONVERT(VARCHAR(10), e.Ultima_verificacion, 23) AS ultima_verificacion,
                   CONVERT(VARCHAR(10), e.Siguiente_verificacion, 23) AS siguiente_verificacion,
                   (SELECT TOP 1 v.id_verificacion FROM ${TABLA} v
                    WHERE v.id_equipo = e.id_equipo AND v.periodo = @periodo AND v.estado NOT IN ('ANULADA', 'RECHAZADA')) AS id_ficha_periodo
            FROM mae_equipo e
            LEFT JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador
            WHERE ${FILTRO_TIPO} ${filtroSede}
            ORDER BY requiere_habilitacion, dado_baja, e.sede, e.tipoequipo, e.codigo`);
        return r.recordset;
    },

    // Habilita un equipo Fuera de Servicio / Dado de Baja para la verificación de temperatura
    // (mae_equipo.habilitado_verif_temp = 1). Lo define Gestión de Calidad.
    async habilitarVerifTemp(idEquipo, idUsuario, alcance = null) {
        const pool = await getConnection();
        if (!(await hayColumnaHabilitaVerifTemp(pool))) {
            throw error('Falta la migración alter_equipo_habilitado_verif_temp.sql para habilitar equipos fuera de servicio', 409);
        }
        const eq = (await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo))
            .query(`SELECT e.id_equipo, e.codigo, e.sede FROM mae_equipo e WHERE e.id_equipo = @id AND ${FILTRO_TIPO}`)).recordset[0];
        if (!eq) throw error('El equipo no existe o no corresponde a verificación de temperatura', 404);
        if (!equipoDentro(alcance, eq)) throw errorFueraDeAlcance(eq.codigo);
        await pool.request().input('id', sql.Numeric(10, 0), Number(idEquipo))
            .query('UPDATE mae_equipo SET habilitado_verif_temp = 1 WHERE id_equipo = @id');
        return { id_equipo: Number(idEquipo), codigo: eq.codigo };
    },

    // Cada patrón trae sus últimos antecedentes conocidos, para llenarlos al
    // elegirlo en el formulario.
    async patrones() {
        const pool = await getConnection();
        const r = await pool.request().query(`
            SELECT e.id_equipo, e.codigo, e.nombre, e.sede, e.error0, e.error15, e.error30
            FROM mae_equipo e
            WHERE ${FILTRO_PATRON.replace(/(tipoequipo|codigo)/g, 'e.$1')} AND e.habilitado = 'S'
            ORDER BY e.sede, e.codigo`);
        const ant = await antecedentesDePatrones(pool);
        return r.recordset.map((p) => ({ ...p, antecedentes: ant[Number(p.id_equipo)] || null }));
    },

    // Firma registrada del muestreador (para mostrarla antes de usarla).
    async firmaRegistrada(idMuestreador, { idUsuario = null, alcance = null } = {}) {
        const pool = await getConnection();
        // Quien solo ve sus equipos firma como él mismo: no consulta la firma de otros muestreadores.
        if (alcance && Number(alcance.muestreador) !== Number(idMuestreador)) throw error('Solo puede usar su propia firma', 403);
        const r = await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador))
            .query('SELECT id_muestreador, nombre_muestreador FROM mae_muestreador WHERE id_muestreador = @m');
        const m = r.recordset[0];
        if (!m) throw error('Muestreador no encontrado', 404);
        const firma = await firmaRegistradaDe(pool, idMuestreador, { idUsuario, alcance });
        return { id_muestreador: m.id_muestreador, nombre_muestreador: m.nombre_muestreador, firma };
    },

    // Genera el QR para que el muestreador firme desde su celular. Si ya firmó
    // esta ficha en el celular, devuelve esa firma (estado 'firmado').
    async iniciarFirmaRemota(id, { id_muestreador }, urlDe, idUsuario) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        const idMuestreador = Number(id_muestreador || v.id_muestreador);
        return sesionFirma(pool, v, idMuestreador, urlDe, idUsuario);
    },

    // Celular: fichas del mismo muestreador que siguen pendientes de firma.
    async pendientesCelular(token) {
        const { idMuestreador, idVerificacion } = firmaRemotaService.sesion(token);
        const pool = await getConnection();
        const r = await pool.request().input('m', sql.Numeric(10, 0), idMuestreador).query(`
            SELECT id_verificacion, codigo_equipo, nombre_equipo, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha_verificacion, cumple
            FROM ${TABLA}
            WHERE estado = 'PENDIENTE_FIRMA' AND id_muestreador = @m
            ORDER BY fecha_verificacion DESC, codigo_equipo`);
        return r.recordset
            .filter((x) => x.id_verificacion !== idVerificacion)
            .map((x) => ({ ...x, firmada_celular: false }));
    },

    // Celular: abre la firma de otra ficha pendiente del mismo muestreador.
    async abrirDesdeCelular(token, idVerificacion) {
        const { idMuestreador, idUsuario } = firmaRemotaService.sesion(token);
        const pool = await getConnection();
        const v = await cargar(pool, idVerificacion);
        if (Number(v.id_muestreador) !== idMuestreador) throw error('Esta ficha no le corresponde a este muestreador', 403);
        const s = await sesionFirma(pool, v, idMuestreador, null, idUsuario);
        return { token: s.token };
    },

    estadoFirmaRemota(id, token) {
        return firmaRemotaService.estado(token, id);
    },

    async muestreadores() {
        const pool = await getConnection();
        const r = await pool.request().query(`
            SELECT id_muestreador, nombre_muestreador, habilitado,
                   CASE WHEN firma_muestreador IS NOT NULL AND LEN(firma_muestreador) > 0 THEN 1 ELSE 0 END AS tiene_firma
            FROM mae_muestreador ORDER BY CASE WHEN habilitado = 'S' THEN 0 ELSE 1 END, nombre_muestreador`);
        return r.recordset;
    },

    async obtener(id) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        v.lecturas = normalizarLecturas(v.lecturas);
        // La fecha de calibración siempre se toma del certificado vigente del termómetro patrón
        // en la fecha de la verificación (no se digita a mano).
        if (v.id_patron) {
            const cert = await certificadoPatron(pool, v.id_patron, v.fecha_verificacion);
            if (cert?.fecha_calibracion) v.patron_fecha_calibracion = cert.fecha_calibracion;
        }
        v.calculo = resultadoCalculo(v);
        // La firma (imagen) no viaja en el detalle: solo si existe.
        v.tiene_firma = !!v.firma_muestreador;
        delete v.firma_muestreador;
        // V°B° de Calidad: la nueva que reemplaza a una rechazada y, en la nueva, el rechazo de la anterior.
        if (await hayColumnasVobo(pool)) {
            const r = (await pool.request().input('id', sql.Int, Number(id)).query(`
                SELECT (SELECT TOP 1 n.id_verificacion FROM ${TABLA} n WHERE n.id_verificacion_origen = @id ORDER BY n.id_verificacion DESC) AS nueva,
                       o.id_verificacion AS origen, o.motivo_rechazo, o.nombre_rechazo, o.fecha_rechazo
                FROM ${TABLA} v LEFT JOIN ${TABLA} o ON o.id_verificacion = v.id_verificacion_origen
                WHERE v.id_verificacion = @id`)).recordset[0] || {};
            v.id_verificacion_nueva = r.nueva || null;
            v.rechazo_anterior = r.origen
                ? { id_verificacion: r.origen, motivo: r.motivo_rechazo, nombre: r.nombre_rechazo, fecha: r.fecha_rechazo }
                : null;
        }
        return v;
    },

    async crear(idUsuario, { id_equipo, fecha, periodo }, alcance = null) {
        const pool = await getConnection();
        const fechaOk = validarFecha(fecha || hoyYmd());
        const periodoOk = validarPeriodo(periodo, fechaOk);
        const eq = await pool.request().input('id', sql.Numeric(10, 0), Number(id_equipo)).query(`
            SELECT e.id_equipo, e.codigo, e.nombre, e.sede, e.id_muestreador FROM mae_equipo e
            WHERE e.id_equipo = @id AND ${await filtroElegibles(pool)}`);
        const equipo = eq.recordset[0];
        if (!equipo) {
            const fuera = (await pool.request().input('id', sql.Numeric(10, 0), Number(id_equipo))
                .query("SELECT codigo, Estado FROM mae_equipo WHERE id_equipo = @id")).recordset[0];
            if (fuera && requiereHabilitacion(fuera.Estado)) {
                throw error(`${fuera.codigo} está ${/baja/i.test(fuera.Estado) ? 'dado de baja' : 'fuera de servicio'}: para hacerle una verificación de temperatura, habilítelo desde el Inventario de Equipos`, 409);
            }
            throw error('El equipo no existe o no corresponde a verificación de temperatura', 404);
        }
        if (!equipoDentro(alcance, equipo)) throw errorFueraDeAlcance(equipo.codigo);
        // Quien tiene alcance hace la verificación y la firma él mismo (también la de Base / Sede Villarrica).
        if (alcance?.muestreador) equipo.id_muestreador = alcance.muestreador;

        const dup = await pool.request()
            .input('id', sql.Numeric(10, 0), Number(id_equipo))
            .input('p', sql.VarChar(7), periodoOk)
            .query(`SELECT TOP 1 id_verificacion FROM ${TABLA} WHERE id_equipo = @id AND periodo = @p AND estado NOT IN ('ANULADA', 'RECHAZADA')`);
        if (dup.recordset[0]) throw error(`${equipo.codigo} ya tiene una ficha en el periodo ${periodoOk}`, 409);

        const patronSede = await patronPorSede(pool, equipo.sede);
        const patron = patronSede ? await erroresParaFecha(pool, patronSede, fechaOk) : null;
        const r = await pool.request()
            .input('id_equipo', sql.Numeric(10, 0), equipo.id_equipo)
            .input('codigo', sql.VarChar(100), equipo.codigo)
            .input('nombre', sql.NVarChar(200), equipo.nombre)
            .input('sede', sql.VarChar(10), equipo.sede)
            .input('periodo', sql.VarChar(7), periodoOk)
            .input('fecha', sql.Date, fechaOk)
            .input('id_patron', sql.Numeric(10, 0), patron?.id_equipo ?? null)
            .input('p_cod', sql.VarChar(100), patron?.codigo ?? null)
            .input('p_nom', sql.NVarChar(200), patron?.nombre ?? null)
            .input('p_e0', sql.Decimal(6, 2), patron?.error0 ?? 0)
            .input('p_e15', sql.Decimal(6, 2), patron?.error15 ?? 0)
            .input('p_e30', sql.Decimal(6, 2), patron?.error30 ?? 0)
            .input('lecturas', sql.NVarChar(sql.MAX), JSON.stringify(lecturasVacias()))
            .input('maxdiv', sql.NVarChar(50), MAXIMA_DIVISION_FIJA)
            .input('resp', sql.Numeric(10, 0), idUsuario || null)
            .input('muest', sql.Numeric(10, 0), equipo.id_muestreador || null)
            .query(`INSERT INTO ${TABLA} (id_equipo, codigo_equipo, nombre_equipo, sede, periodo, fecha_verificacion,
                        id_patron, patron_codigo, patron_nombre, patron_error0, patron_error15, patron_error30,
                        lecturas, estado, id_usuario_responsable, id_muestreador, id_usuario_crea, maxima_division)
                    OUTPUT INSERTED.id_verificacion
                    VALUES (@id_equipo, @codigo, @nombre, @sede, @periodo, @fecha,
                        @id_patron, @p_cod, @p_nom, @p_e0, @p_e15, @p_e30,
                        @lecturas, 'BORRADOR', @resp, @muest, @resp, @maxdiv)`)
            .catch((e) => {
                // Índice único UX_mae_verif_temp_equipo_periodo (una ficha no anulada por equipo y periodo):
                // dos creaciones simultáneas del mismo equipo.
                if (e.number === 2601 || e.number === 2627) throw error(`${equipo.codigo} ya tiene una ficha en el periodo ${periodoOk}`, 409);
                throw e;
            });
        const idNueva = r.recordset[0].id_verificacion;
        await heredarAntecedentesPatron(pool, idNueva, patron?.id_equipo);
        return { id_verificacion: idNueva };
    },

    async crearLote(idUsuario, { ids_equipo, fecha, periodo }, alcance = null) {
        const ids = [...new Set((ids_equipo || []).map(Number).filter(Boolean))];
        if (!ids.length) throw error('Seleccione al menos un equipo');
        const creadas = [];
        const omitidas = [];
        for (const id of ids) {
            try {
                creadas.push(await this.crear(idUsuario, { id_equipo: id, fecha, periodo }, alcance));
            } catch (e) {
                if (!e.statusCode) throw e;
                omitidas.push({ id_equipo: id, motivo: e.message });
            }
        }
        return { creadas: creadas.length, ids: creadas.map((c) => c.id_verificacion), omitidas };
    },

    // puedePatron: el usuario tiene GC_VERIF_TEMP_PATRON; solo así los
    // antecedentes del patrón que manda el formulario se guardan (pasan a ser
    // los vigentes del patrón para las fichas siguientes).
    async actualizar(id, data, { puedePatron = false, alcance = null } = {}) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        if (v.estado !== 'BORRADOR') throw error('Solo se puede editar una ficha en borrador', 409);
        // Quien tiene alcance no cambia quién firma: es él.
        if (alcance?.muestreador) data = { ...data, id_muestreador: alcance.muestreador };

        const fecha = data.fecha_verificacion ? validarFecha(data.fecha_verificacion) : v.fecha_verificacion;
        let patron = { id_equipo: v.id_patron, codigo: v.patron_codigo, nombre: v.patron_nombre, error0: v.patron_error0, error15: v.patron_error15, error30: v.patron_error30 };
        // Cambiar de patrón vuelve a tomar su error actual; mantenerlo conserva el de la ficha.
        if (data.id_patron && Number(data.id_patron) !== Number(v.id_patron)) patron = await obtenerPatron(pool, data.id_patron);
        // Si hay certificados por año, manda el que estaba vigente en la fecha de
        // la verificación (un certificado nuevo no cambia lecturas anteriores a él).
        patron = await erroresParaFecha(pool, patron, fecha);
        const lecturas = data.lecturas ? bloquearTpRegistradas(normalizarLecturas(v.lecturas), normalizarLecturas(data.lecturas)) : normalizarLecturas(v.lecturas);
        const calc = calcularVerificacion(lecturas, { 0: patron.error0, 15: patron.error15, 30: patron.error30 });

        await pool.request()
            .input('id', sql.Int, Number(id))
            .input('fecha', sql.Date, fecha)
            .input('maxdiv', sql.NVarChar(50), MAXIMA_DIVISION_FIJA)
            .input('id_patron', sql.Numeric(10, 0), patron.id_equipo ?? null)
            .input('p_cod', sql.VarChar(100), patron.codigo ?? null)
            .input('p_nom', sql.NVarChar(200), patron.nombre ?? null)
            .input('p_e0', sql.Decimal(6, 2), patron.error0 ?? 0)
            .input('p_e15', sql.Decimal(6, 2), patron.error15 ?? 0)
            .input('p_e30', sql.Decimal(6, 2), patron.error30 ?? 0)
            .input('lecturas', sql.NVarChar(sql.MAX), JSON.stringify(lecturas))
            .input('e0', sql.Decimal(6, 2), calc.rangos[0].promedio)
            .input('e15', sql.Decimal(6, 2), calc.rangos[15].promedio)
            .input('e30', sql.Decimal(6, 2), calc.rangos[30].promedio)
            .input('cumple', sql.Char(1), calc.cumple === null ? null : (calc.cumple ? 'S' : 'N'))
            .input('obs', sql.NVarChar(2000), data.observacion !== undefined ? (String(data.observacion || '').slice(0, 2000) || null) : v.observacion)
            .input('muest', sql.Numeric(10, 0), data.id_muestreador !== undefined ? (Number(data.id_muestreador) || null) : v.id_muestreador)
            .query(`UPDATE ${TABLA} SET fecha_verificacion = @fecha, maxima_division = @maxdiv,
                        id_patron = @id_patron, patron_codigo = @p_cod, patron_nombre = @p_nom,
                        patron_error0 = @p_e0, patron_error15 = @p_e15, patron_error30 = @p_e30,
                        lecturas = @lecturas, error0 = @e0, error15 = @e15, error30 = @e30, cumple = @cumple,
                        observacion = @obs, id_muestreador = @muest, fecha_modificacion = GETDATE()
                    WHERE id_verificacion = @id`);

        // Antecedentes del patrón: los que manda el formulario (y pasan a ser
        // los vigentes del patrón); si cambió de patrón y no mandó nada, los
        // vigentes de ese patrón.
        const ant = puedePatron ? data.patron_antecedentes : null;
        if (ant && typeof ant === 'object' && (await hayColumnasPatron(pool))) {
            const valores = {};
            for (const c of CAMPOS_PATRON) {
                let val = ant[c.campo];
                val = val === undefined || val === null || String(val).trim() === '' ? null : String(val).trim();
                if (val && c.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(val.slice(0, 10))) throw error('Fecha de calibración del patrón inválida');
                valores[c.campo] = val && c.fecha ? val.slice(0, 10) : (val ? val.slice(0, c.max) : null);
            }
            valores.patron_maxima_division = MAXIMA_DIVISION_FIJA;
            const req = pool.request().input('id', sql.Int, Number(id));
            for (const c of CAMPOS_PATRON) req.input(c.campo, c.tipo(), valores[c.campo]);
            await req.query(`UPDATE ${TABLA} SET ${CAMPOS_PATRON.map((c) => `${c.campo} = @${c.campo}`).join(', ')} WHERE id_verificacion = @id`);
            await guardarAntecedentesPatron(pool, patron.id_equipo, valores);
        } else if (Number(patron.id_equipo) !== Number(v.id_patron)) {
            await heredarAntecedentesPatron(pool, id, patron.id_equipo);
        }
        return this.obtener(id);
    },

    async enviarFirma(id, idUsuario = null) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        if (v.estado !== 'BORRADOR') throw error('La ficha no está en borrador', 409);
        const calc = resultadoCalculo(v);
        if (!calc.completas) throw error('Faltan lecturas: complete las 5 mediciones de cada rango (0, 15 y 30 °C)');
        const sinTp = tpSinRegistrar(normalizarLecturas(v.lecturas));
        if (sinTp > 0) throw error(`Faltan ${sinTp} temperatura(s) TP por registrar`);
        if (!v.id_muestreador) throw error('Indique el muestreador que debe firmar la ficha');
        await exigirPatronVigente(pool, v);
        // La observación es obligatoria: el formulario la empieza con "- dd/mm/aaaa"
        // y debe tener texto después de esa fecha.
        if (!String(v.observacion || '').replace(/^\s*-\s*\d{1,2}[./-]\d{1,2}[./-]\d{4}\s*/, '').trim()) {
            throw error(calc.cumple === false
                ? 'La verificación NO CUMPLE: registre una observación antes de enviarla a firma'
                : 'Escriba la observación de la verificación antes de enviarla a firma');
        }
        const traza = (await hayColumnasTraza(pool)) ? ', id_usuario_envio_firma = @u, fecha_envio_firma = GETDATE()' : '';
        await pool.request().input('id', sql.Int, Number(id)).input('u', sql.Numeric(10, 0), idUsuario || null)
            .query(`UPDATE ${TABLA} SET estado = 'PENDIENTE_FIRMA', fecha_modificacion = GETDATE()${traza} WHERE id_verificacion = @id AND estado = 'BORRADOR'`);
        auditar(idUsuario, 'ENVIO_FIRMA', v, 'Ficha enviada a firma', { estado: 'PENDIENTE_FIRMA' });
        if (aceptacionEnAppActiva()) {
            await avisarEnLaApp(v.id_muestreador, 'Documento por firmar', `Revise y firme la verificación de temperatura de ${v.codigo_equipo} en Documentos.`);
        }
        return this.obtener(id);
    },

    async volverBorrador(id, idUsuario = null) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        if (v.estado !== 'PENDIENTE_FIRMA') throw error('Solo una ficha pendiente de firma puede volver a borrador', 409);
        const traza = (await hayColumnasTraza(pool)) ? ', id_usuario_vuelve_borrador = @u, fecha_vuelve_borrador = GETDATE()' : '';
        await pool.request().input('id', sql.Int, Number(id)).input('u', sql.Numeric(10, 0), idUsuario || null)
            .query(`UPDATE ${TABLA} SET estado = 'BORRADOR', fecha_modificacion = GETDATE()${traza} WHERE id_verificacion = @id AND estado = 'PENDIENTE_FIRMA'`);
        auditar(idUsuario, 'VUELVE_BORRADOR', v, 'Ficha devuelta a borrador', { estado: 'BORRADOR' });
        return this.obtener(id);
    },

    // Firmadas: el PDF definitivo guardado. Antes de la firma: vista previa
    // temporal generada al vuelo (no se guarda en ningún lado).
    async pdf(id) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        // Estados con PDF definitivo ya guardado (firmado por muestreador con V°B°, o realizado y firmado por el responsable).
        if (['FIRMADA', 'VALID_TECNICA', 'VALIDADA'].includes(v.estado) && v.pdf_ruta) {
            const abs = path.join(PDF_DIR, path.basename(v.pdf_ruta));
            if (fs.existsSync(abs)) return { buffer: fs.readFileSync(abs), nombre: path.basename(abs) };
        }
        // Firmada pero sin su PDF en disco: se rearma con el encabezado que regía el día de la firma.
        const fechaEncabezado = v.estado === 'FIRMADA' && v.fecha_firma ? new Date(v.fecha_firma).toISOString().slice(0, 10) : null;
        const buffer = await generarPdfVerificacion({ ...v, encabezado: await revisionDocumentalService.encabezado('OI-FoGe-39', { fecha: fechaEncabezado }) });
        return { buffer, nombre: `OI-FoGe-39_${String(v.codigo_equipo || v.id_verificacion).replace(/[^\w.-]+/g, '-')}_borrador.pdf` };
    },

    async firmar(id, idUsuario, { id_muestreador, firma, usar_firma_registrada }, alcance = null) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        if (v.estado !== 'PENDIENTE_FIRMA') throw error('La ficha debe estar pendiente de firma', 409);

        // Quien tiene alcance firma solo como él mismo.
        const idMuestreador = Number(alcance?.muestreador || id_muestreador || v.id_muestreador);
        if (!idMuestreador) throw error('Indique el muestreador que firma');
        if (alcance && !alcance.muestreador) throw error('Su usuario no está vinculado a un muestreador: no puede firmar la verificación', 403);
        const m = (await pool.request().input('m', sql.Numeric(10, 0), idMuestreador)
            .query('SELECT id_muestreador, nombre_muestreador FROM mae_muestreador WHERE id_muestreador = @m')).recordset[0];
        if (!m) throw error('Muestreador no encontrado', 404);

        let imagenFirma = null;
        if (usar_firma_registrada) {
            imagenFirma = await firmaRegistradaDe(pool, idMuestreador, { idUsuario, alcance });
            if (!imagenFirma) throw error(`${m.nombre_muestreador} no tiene una firma registrada`);
        } else {
            const f = String(firma || '');
            if (!/^data:image\/(png|jpeg);base64,/.test(f)) throw error('Falta la firma del muestreador');
            if (f.length > 900_000) throw error('La imagen de la firma es demasiado grande');
            imagenFirma = f;
        }

        const calc = resultadoCalculo(v);
        if (!calc.completas) throw error('La ficha tiene lecturas incompletas');
        await exigirPatronVigente(pool, v);
        // Un equipo que NO CUMPLE no queda vigente: no se le programa la próxima
        // verificación ni se extiende su vigencia, y pasa a Fuera de Servicio
        // hasta que se corrija y se verifique de nuevo.
        const noCumple = calc.cumple === false;
        const siguiente = noCumple ? null : sumarMeses(v.fecha_verificacion);
        const fechaFirma = new Date();
        const conTraza = await hayColumnasTraza(pool);

        // 1. PDF definitivo, con la firma. Se escribe antes de tocar la base y
        //    se borra si algo de lo que sigue falla.
        const datosPdf = { ...v, encabezado: await revisionDocumentalService.encabezado('OI-FoGe-39'), id_muestreador: idMuestreador, muestreador_nombre: m.nombre_muestreador, firma_muestreador: imagenFirma, fecha_firma: fechaFirma };
        const buffer = await generarPdfVerificacion(datosPdf);
        fs.mkdirSync(PDF_DIR, { recursive: true });
        const archivo = `verif-temp-${v.id_verificacion}-${Date.now()}.pdf`;
        const abs = path.join(PDF_DIR, archivo);
        fs.writeFileSync(abs, buffer);
        const ruta = `/uploads/equipos/${archivo}`;

        // Con el V°B° de Gestión de Calidad: la firma deja la ficha esperando el V°B. El equipo no cambia hasta
        // que Calidad lo dé (darVobo); si la rechaza, se crea otra (rechazarVobo).
        if (await hayColumnasVobo(pool)) {
            try {
                const r = await pool.request()
                    .input('id', sql.Int, Number(id))
                    .input('m', sql.Numeric(10, 0), idMuestreador)
                    .input('firma', sql.NVarChar(sql.MAX), imagenFirma)
                    .input('ff', sql.DateTime, fechaFirma)
                    .input('sig', sql.Date, siguiente)
                    .input('ruta', sql.NVarChar(500), ruta)
                    .input('u', sql.Numeric(10, 0), idUsuario || null)
                    .query(`UPDATE ${TABLA} SET estado = 'PENDIENTE_VOBO', id_muestreador = @m, firma_muestreador = @firma,
                                fecha_firma = @ff, siguiente_verificacion = @sig, pdf_ruta = @ruta, fecha_modificacion = GETDATE()
                                ${conTraza ? ', id_usuario_registra_firma = @u' : ''}
                            WHERE id_verificacion = @id AND estado = 'PENDIENTE_FIRMA'`);
                if (!r.rowsAffected[0]) throw error('La ficha ya fue firmada o cambió de estado; vuelva a abrirla', 409);
            } catch (e) {
                try { fs.unlinkSync(abs); } catch { /* ya no existe */ }
                throw e;
            }
            firmaRemotaService.marcarRegistrada(id, imagenFirma);
            auditar(idUsuario, 'FIRMA', v, `Ficha firmada por ${m.nombre_muestreador}: queda para el V°B° de Gestión de Calidad`, {
                estado: 'PENDIENTE_VOBO', id_muestreador: idMuestreador, cumple: calc.cumple,
            });
            avisarPermiso(PERMISOS_GC.VOBO_TEMP, 'Verificación de temperatura para V°B°',
                `${m.nombre_muestreador} firmó la verificación de temperatura de ${v.codigo_equipo} (${v.periodo}): ${calc.cumple ? 'Cumple' : 'NO CUMPLE'}. Falta el V°B° de Gestión de Calidad.`,
                id, AREA_AVISO, { excepto: idUsuario, respaldo: 'GC_ACCESO' });
            return this.obtener(id);
        }

        // 2. Cerrar la ficha y aplicarla al equipo en UNA transacción: o quedan
        //    las dos cosas o ninguna. El UPDATE exige que la ficha siga pendiente
        //    de firma: si dos personas firman a la vez, la segunda no pasa (antes
        //    el equipo recibía la observación y la versión dos veces).
        const tx = new sql.Transaction(pool);
        try {
            await tx.begin();
            const cierre = await new sql.Request(tx)
                .input('id', sql.Int, Number(id))
                .input('m', sql.Numeric(10, 0), idMuestreador)
                .input('firma', sql.NVarChar(sql.MAX), imagenFirma)
                .input('ff', sql.DateTime, fechaFirma)
                .input('sig', sql.Date, siguiente)
                .input('ruta', sql.NVarChar(500), ruta)
                .input('u', sql.Numeric(10, 0), idUsuario || null)
                .query(`UPDATE ${TABLA} SET estado = 'FIRMADA', id_muestreador = @m, firma_muestreador = @firma,
                            fecha_firma = @ff, siguiente_verificacion = @sig, pdf_ruta = @ruta, fecha_modificacion = GETDATE()
                            ${conTraza ? ', id_usuario_registra_firma = @u' : ''}
                        WHERE id_verificacion = @id AND estado = 'PENDIENTE_FIRMA'`);
            if (!cierre.rowsAffected[0]) throw error('La ficha ya fue firmada o cambió de estado; vuelva a abrirla', 409);

            await aplicarAlEquipo(tx, v, calc, ruta, siguiente, idUsuario);

            await tx.commit();
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            try { fs.unlinkSync(abs); } catch { /* ya no existe */ }
            if (e.statusCode) throw e;
            logger.error(`[VerificacionTemperatura] No se pudo aplicar la ficha ${id} al equipo ${v.id_equipo}:`, e);
            throw error(`No se pudo actualizar el equipo: ${e.message}`, 500);
        }

        // Si había un QR de firma por celular, la web ve que ya quedó firmada.
        firmaRemotaService.marcarRegistrada(id, imagenFirma);
        auditar(idUsuario, 'FIRMA', v, `Ficha firmada por ${m.nombre_muestreador}`, {
            estado: 'FIRMADA', id_muestreador: idMuestreador, cumple: calc.cumple, siguiente_verificacion: siguiente,
            ...(noCumple ? { estado_equipo: 'Fuera de Servicio' } : {}),
        });
        return this.obtener(id);
    },

    /**
     * Firma de quien REALIZA la verificación (no un muestreador de terreno): el propio usuario conectado es el
     * responsable y firma con la firma de su perfil o una dibujada. No pasa por el V°B° de Gestión de Calidad: la
     * ficha queda en VALID_TECNICA ("Verificación realizada · pendiente validación técnica"), que es solo visual
     * pero YA se aplica al equipo (nueva versión, observación, errores, próxima verificación y el PDF). Cubre a quien
     * la haga desde cualquier sede (Puerto Montt, Aysén/Llanquihue, Villarrica, etc.).
     */
    async firmarResponsable(id, usuario, { firma, usar_firma_perfil } = {}) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        if (v.estado !== 'PENDIENTE_FIRMA') throw error('La ficha debe estar pendiente de firma', 409);
        const idUsuario = Number(usuario?.id);
        if (!idUsuario) throw error('No se pudo identificar al usuario que firma', 401);
        const nombre = nombreDe(usuario) || 'Responsable';

        let imagenFirma = null;
        if (usar_firma_perfil) {
            const propia = await firmaDigitalService.vigente('USUARIO', idUsuario).catch(() => null);
            imagenFirma = propia?.imagen || null;
            if (!imagenFirma) throw error('No tiene una firma registrada en su perfil; dibújela o regístrela primero');
        } else {
            const f = String(firma || '');
            if (!/^data:image\/(png|jpeg);base64,/.test(f)) throw error('Falta la firma de quien realiza la verificación');
            if (f.length > 900_000) throw error('La imagen de la firma es demasiado grande');
            imagenFirma = f;
        }

        const calc = resultadoCalculo(v);
        if (!calc.completas) throw error('La ficha tiene lecturas incompletas');
        await exigirPatronVigente(pool, v);
        const noCumple = calc.cumple === false;
        const siguiente = noCumple ? null : sumarMeses(v.fecha_verificacion);
        const fechaFirma = new Date();
        const conTraza = await hayColumnasTraza(pool);

        // PDF definitivo con la firma del responsable (el PDF ya rotula el bloque como "Responsable:").
        const datosPdf = { ...v, encabezado: await revisionDocumentalService.encabezado('OI-FoGe-39'), id_muestreador: null, muestreador_nombre: nombre, firma_muestreador: imagenFirma, fecha_firma: fechaFirma };
        const buffer = await generarPdfVerificacion(datosPdf);
        fs.mkdirSync(PDF_DIR, { recursive: true });
        const archivo = `verif-temp-${v.id_verificacion}-${Date.now()}.pdf`;
        const abs = path.join(PDF_DIR, archivo);
        fs.writeFileSync(abs, buffer);
        const ruta = `/uploads/equipos/${archivo}`;

        // Cerrar la ficha y aplicarla al equipo en una transacción (o las dos cosas o ninguna).
        const tx = new sql.Transaction(pool);
        try {
            await tx.begin();
            const cierre = await new sql.Request(tx)
                .input('id', sql.Int, Number(id))
                .input('resp', sql.Numeric(10, 0), idUsuario)
                .input('firma', sql.NVarChar(sql.MAX), imagenFirma)
                .input('ff', sql.DateTime, fechaFirma)
                .input('sig', sql.Date, siguiente)
                .input('ruta', sql.NVarChar(500), ruta)
                .query(`UPDATE ${TABLA} SET estado = 'VALID_TECNICA', id_usuario_responsable = @resp, id_muestreador = NULL,
                            firma_muestreador = @firma, fecha_firma = @ff, siguiente_verificacion = @sig, pdf_ruta = @ruta, fecha_modificacion = GETDATE()
                            ${conTraza ? ', id_usuario_registra_firma = @resp' : ''}
                        WHERE id_verificacion = @id AND estado = 'PENDIENTE_FIRMA'`);
            if (!cierre.rowsAffected[0]) throw error('La ficha ya fue firmada o cambió de estado; vuelva a abrirla', 409);
            await aplicarAlEquipo(tx, v, calc, ruta, siguiente, idUsuario);
            await tx.commit();
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            try { fs.unlinkSync(abs); } catch { /* ya no existe */ }
            if (e.statusCode) throw e;
            logger.error(`[VerificacionTemperatura] No se pudo aplicar la ficha ${id} (responsable) al equipo ${v.id_equipo}:`, e);
            throw error(`No se pudo actualizar el equipo: ${e.message}`, 500);
        }

        firmaRemotaService.marcarRegistrada(id, imagenFirma);
        auditar(idUsuario, 'FIRMA', v, `Verificación realizada y firmada por ${nombre} (pendiente validación técnica)`, {
            estado: 'VALID_TECNICA', cumple: calc.cumple, siguiente_verificacion: siguiente,
            ...(noCumple ? { estado_equipo: 'Fuera de Servicio' } : {}),
        });
        return this.obtener(id);
    },

    /**
     * Validación del Área Técnica de una ficha «pendiente validación técnica» (realizada y firmada por el responsable):
     * la deja VALIDADA. No vuelve a tocar el equipo (ya quedó actualizado al firmarla); solo cierra el ciclo y registra
     * quién validó y cuándo.
     */
    async validarTecnica(id, usuario) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        if (v.estado !== 'VALID_TECNICA') throw error('Solo se puede validar una verificación que esté «pendiente validación técnica»', 409);
        const nombre = nombreDe(usuario);
        const req = pool.request().input('id', sql.Int, Number(id));
        let setExtra = '';
        if (await hayColumnasVobo(pool)) {
            req.input('u', sql.Numeric(10, 0), usuario?.id || null).input('n', sql.NVarChar(150), nombre).input('fv', sql.DateTime, new Date());
            setExtra = ', id_usuario_vobo = @u, nombre_vobo = @n, fecha_vobo = @fv';
        }
        const r = await req.query(`UPDATE ${TABLA} SET estado = 'VALIDADA', fecha_modificacion = GETDATE()${setExtra} WHERE id_verificacion = @id AND estado = 'VALID_TECNICA'`);
        if (!r.rowsAffected[0]) throw error('La ficha cambió de estado; vuelva a abrirla', 409);
        auditar(usuario?.id, 'VALIDACION_TECNICA', v, `Validada por el Área Técnica (${nombre || 'sin nombre'})`, { estado: 'VALIDADA' });
        return this.obtener(id);
    },

    /**
     * V°B° de Gestión de Calidad a una ficha ya firmada por el muestreador: recién ahí se aplica al equipo (errores,
     * vigencia y el PDF con el V°B.) y queda FIRMADA. Avisa a quien la creó y al muestreador.
     */
    async darVobo(id, usuario) {
        const pool = await getConnection();
        if (!(await hayColumnasVobo(pool))) throw error('Falta ejecutar la migración add_vobo_calidad_verificaciones.sql', 503);
        const v = await cargar(pool, id);
        if (v.estado !== 'PENDIENTE_VOBO') throw error('La ficha no está esperando el V°B° de Gestión de Calidad', 409);
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.VOBO_TEMP))) throw error('El V°B° de la verificación de temperatura lo da Gestión de Calidad', 403);
        const calc = resultadoCalculo(v);
        const noCumple = calc.cumple === false;
        const siguiente = noCumple ? null : sumarMeses(v.fecha_verificacion);
        const nombre = nombreDe(usuario);
        const fechaVobo = new Date();

        // PDF definitivo con la firma del muestreador y el V°B. de Calidad.
        const fechaFirma = v.fecha_firma ? new Date(v.fecha_firma) : fechaVobo;
        const buffer = await generarPdfVerificacion({
            ...v, encabezado: await revisionDocumentalService.encabezado('OI-FoGe-39', { fecha: fechaFirma.toISOString().slice(0, 10) }),
            fecha_firma: fechaFirma, vobo_nombre: nombre, vobo_fecha: fechaVobo,
        });
        fs.mkdirSync(PDF_DIR, { recursive: true });
        const archivo = `verif-temp-${v.id_verificacion}-vobo-${Date.now()}.pdf`;
        const abs = path.join(PDF_DIR, archivo);
        fs.writeFileSync(abs, buffer);
        const ruta = `/uploads/equipos/${archivo}`;

        const tx = new sql.Transaction(pool);
        try {
            await tx.begin();
            const r = await new sql.Request(tx)
                .input('id', sql.Int, Number(id))
                .input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
                .input('n', sql.NVarChar(150), nombre)
                .input('fv', sql.DateTime, fechaVobo)
                .input('sig', sql.Date, siguiente)
                .input('ruta', sql.NVarChar(500), ruta)
                .query(`UPDATE ${TABLA} SET estado = 'FIRMADA', id_usuario_vobo = @u, nombre_vobo = @n, fecha_vobo = @fv,
                            siguiente_verificacion = @sig, pdf_ruta = @ruta, fecha_modificacion = GETDATE()
                        WHERE id_verificacion = @id AND estado = 'PENDIENTE_VOBO'`);
            if (!r.rowsAffected[0]) throw error('La ficha cambió de estado; vuelva a abrirla', 409);
            await aplicarAlEquipo(tx, v, calc, ruta, siguiente, usuario?.id || null);
            await tx.commit();
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            try { fs.unlinkSync(abs); } catch { /* ya no existe */ }
            if (e.statusCode) throw e;
            logger.error(`[VerificacionTemperatura] No se pudo aplicar el V°B° de la ficha ${id} al equipo ${v.id_equipo}:`, e);
            throw error(`No se pudo actualizar el equipo: ${e.message}`, 500);
        }

        auditar(usuario?.id, 'VOBO', v, `V°B° de Gestión de Calidad (${nombre || 'sin nombre'})`, {
            estado: 'FIRMADA', cumple: calc.cumple, siguiente_verificacion: siguiente, ...(noCumple ? { estado_equipo: 'Fuera de Servicio' } : {}),
        });
        const msg = `${nombre || 'Gestión de Calidad'} dio el V°B° a la verificación de temperatura de ${v.codigo_equipo} (${v.periodo}): `
            + `${calc.cumple ? 'Cumple' : 'NO CUMPLE'}. Quedó registrada en el equipo.`;
        avisarUsuario(v.id_usuario_crea, 'Verificación de temperatura con V°B°', msg, id, AREA_AVISO, usuario?.id);
        if (aceptacionEnAppActiva() && v.id_muestreador) await avisarEnLaApp(v.id_muestreador, 'V°B° de Gestión de Calidad', msg).catch(() => {});
        return this.obtener(id);
    },

    /**
     * Gestión de Calidad rechaza una ficha firmada por el muestreador, con motivo: queda RECHAZADA (el equipo no
     * cambia) y se crea otra en borrador con lo mismo, para corregirla y volver a firmarla. Avisa a quien la creó,
     * al Área Técnica y al muestreador.
     */
    async rechazarVobo(id, motivo, usuario) {
        const pool = await getConnection();
        if (!(await hayColumnasVobo(pool))) throw error('Falta ejecutar la migración add_vobo_calidad_verificaciones.sql', 503);
        const v = await cargar(pool, id);
        if (v.estado !== 'PENDIENTE_VOBO') throw error('Solo se puede rechazar una ficha que espera el V°B° de Gestión de Calidad', 409);
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.VOBO_TEMP))) throw error('El rechazo de la verificación de temperatura lo hace Gestión de Calidad', 403);
        const m = String(motivo || '').trim();
        if (m.length < 3) throw error('Indique el motivo del rechazo');
        const nombre = nombreDe(usuario);

        let idNueva = null;
        const tx = new sql.Transaction(pool);
        try {
            await tx.begin();
            const r = await new sql.Request(tx)
                .input('id', sql.Int, Number(id))
                .input('mot', sql.NVarChar(1000), m.slice(0, 1000))
                .input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
                .input('n', sql.NVarChar(150), nombre)
                .query(`UPDATE ${TABLA} SET estado = 'RECHAZADA', motivo_rechazo = @mot, id_usuario_rechazo = @u, nombre_rechazo = @n,
                            fecha_rechazo = GETDATE(), fecha_modificacion = GETDATE()
                        WHERE id_verificacion = @id AND estado = 'PENDIENTE_VOBO'`);
            if (!r.rowsAffected[0]) throw error('La ficha cambió de estado; vuelva a abrirla', 409);
            // La nueva, en borrador, con las mismas lecturas, patrón y observación (sin firma).
            const nueva = await new sql.Request(tx).input('id', sql.Int, Number(id)).query(`
                INSERT INTO ${TABLA} (id_equipo, codigo_equipo, nombre_equipo, sede, periodo, fecha_verificacion,
                    id_patron, patron_codigo, patron_nombre, patron_error0, patron_error15, patron_error30,
                    lecturas, error0, error15, error30, cumple, observacion, estado,
                    id_usuario_responsable, id_muestreador, id_usuario_crea, maxima_division, id_verificacion_origen)
                OUTPUT INSERTED.id_verificacion
                SELECT id_equipo, codigo_equipo, nombre_equipo, sede, periodo, fecha_verificacion,
                    id_patron, patron_codigo, patron_nombre, patron_error0, patron_error15, patron_error30,
                    lecturas, error0, error15, error30, cumple, observacion, 'BORRADOR',
                    id_usuario_responsable, id_muestreador, id_usuario_crea, maxima_division, id_verificacion
                FROM ${TABLA} WHERE id_verificacion = @id`);
            idNueva = nueva.recordset[0].id_verificacion;
            await tx.commit();
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            throw e;
        }
        await heredarAntecedentesPatron(pool, idNueva, v.id_patron).catch(() => {});

        auditar(usuario?.id, 'RECHAZO_VOBO', v, `Rechazada por Gestión de Calidad (${nombre || 'sin nombre'}): ${m.slice(0, 300)}`, {
            estado: 'RECHAZADA', motivo: m.slice(0, 1000), id_verificacion_nueva: idNueva,
        });
        const msg = `${nombre || 'Gestión de Calidad'} rechazó la verificación de temperatura de ${v.codigo_equipo} (${v.periodo}). `
            + `Motivo: ${m.slice(0, 300)}. Se creó la ficha N° ${idNueva} en borrador para corregirla.`;
        avisarUsuario(v.id_usuario_crea, 'Verificación de temperatura rechazada', msg, idNueva, AREA_AVISO, usuario?.id);
        avisarPermiso(PERMISO_AREA_TECNICA, 'Verificación de temperatura rechazada', msg, idNueva, AREA_AVISO, { excepto: usuario?.id });
        if (aceptacionEnAppActiva() && v.id_muestreador) await avisarEnLaApp(v.id_muestreador, 'Verificación rechazada por Gestión de Calidad', msg).catch(() => {});
        return { id_verificacion: Number(id), id_verificacion_nueva: idNueva };
    },

    async anular(id, motivo, idUsuario = null) {
        const pool = await getConnection();
        const v = await cargar(pool, id);
        if (v.estado === 'RECHAZADA') throw error('La ficha ya fue rechazada: corrija la ficha nueva que se creó', 409);
        if (v.estado === 'FIRMADA') throw error('Una ficha firmada no se puede anular: ya quedó registrada en el equipo', 409);
        if (v.estado === 'ANULADA') throw error('La ficha ya está anulada', 409);
        const m = String(motivo || '').trim();
        if (!m) throw error('Indique el motivo de la anulación');
        const traza = (await hayColumnasTraza(pool)) ? ', id_usuario_anula = @u, fecha_anulacion = GETDATE()' : '';
        await pool.request().input('id', sql.Int, Number(id)).input('mot', sql.NVarChar(500), m.slice(0, 500)).input('u', sql.Numeric(10, 0), idUsuario || null)
            .query(`UPDATE ${TABLA} SET estado = 'ANULADA', motivo_anulacion = @mot, fecha_modificacion = GETDATE()${traza} WHERE id_verificacion = @id AND estado <> 'FIRMADA'`);
        auditar(idUsuario, 'ANULACION', v, 'Ficha anulada', { estado: 'ANULADA', motivo: m.slice(0, 500) });
        return { success: true };
    },

    // Descartar una ficha que se estaba llenando: se borra del todo (no queda
    // como anulada). Solo en borrador: lo enviado a firma o firmado ya es registro.
    async eliminar(id, idUsuario = null) {
        const pool = await getConnection();
        // Eliminar una ficha (sin dejar observación) es solo de Informática; Gestión de Calidad no elimina fichas.
        if (!(await puedeGc(pool, idUsuario, PERMISOS_GC.VERIF_TEMP_ELIMINAR))) {
            throw error('Solo Informática puede eliminar fichas de verificación de temperatura.', 403);
        }
        const v = await cargar(pool, id);
        if (v.estado !== 'BORRADOR') throw error('Solo se puede eliminar una ficha en borrador; las enviadas a firma se anulan', 409);
        await pool.request().input('id', sql.Int, Number(id))
            .query(`DELETE FROM ${TABLA} WHERE id_verificacion = @id AND estado = 'BORRADOR'`);
        logger.info(`Verificación T° ficha ${id} (${v.codigo_equipo}, ${v.periodo}) eliminada en borrador`);
        auditar(idUsuario, 'ELIMINACION', v, 'Ficha en borrador eliminada', { estado: 'ELIMINADA' });
        return { success: true };
    },

    /**
     * Elimina una ficha en CUALQUIER estado, sin dejarla registrada (solo Informática; para limpiar pruebas). No deshace
     * lo que una ficha FIRMADA ya aplicó al equipo (errores, FC, próxima verificación, observación): eso se corrige en el
     * equipo. Si una Puesta en Marcha la cita como verificación vinculada, no se borra.
     */
    async eliminarDefinitivo(id, usuario) {
        const pool = await getConnection();
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.VERIF_TEMP_ELIMINAR))) {
            throw error('Solo Informática puede eliminar fichas que no están en borrador.', 403);
        }
        const v = await cargar(pool, id);
        const conPm = (await pool.request().query("SELECT COL_LENGTH('mae_puesta_marcha', 'verificacion_id') AS c")).recordset[0]?.c;
        const pm = conPm ? (await pool.request().input('id', sql.Int, Number(id)).query(
            "SELECT COUNT(*) AS n FROM mae_puesta_marcha WHERE verificacion_tipo = 'TEMPERATURA' AND verificacion_id = @id")).recordset[0].n : 0;
        if (pm) throw error('Una Puesta en Marcha cita esta ficha como su verificación vinculada: no se puede eliminar.', 409);
        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            if (await hayColumnasVobo(pool)) {
                await new sql.Request(tx).input('id', sql.Int, Number(id))
                    .query(`UPDATE ${TABLA} SET id_verificacion_origen = NULL WHERE id_verificacion_origen = @id`);
            }
            await new sql.Request(tx).input('id', sql.Int, Number(id)).query(`DELETE FROM ${TABLA} WHERE id_verificacion = @id`);
            await tx.commit();
        } catch (e) {
            await tx.rollback().catch(() => {});
            throw e;
        }
        // El PDF de una ficha firmada queda como documento del equipo: no se borra.
        if (v.pdf_ruta && v.estado !== 'FIRMADA') {
            try { fs.unlinkSync(path.join(PDF_DIR, path.basename(v.pdf_ruta))); } catch { /* ya no estaba */ }
        }
        logger.info(`Verificación T° ficha ${id} (${v.codigo_equipo}, ${v.periodo}, ${v.estado}) eliminada por ${usuario?.name || usuario?.id}`);
        auditar(usuario?.id, 'ELIMINACION', v, `Ficha en estado ${v.estado} eliminada (Informática)`, { estado: 'ELIMINADA' });
        return { success: true };
    },

    // ── Resumen y estadística (hoja "Resumen" de la planilla) ────────────────
    // Una fila por equipo con su última ficha no anulada hasta el periodo
    // elegido (fecha, error y FC por rango, resultado y estado del registro),
    // más la serie por periodo para los gráficos.
    async resumen({ periodo, _alcance = null } = {}) {
        const pool = await getConnection();
        const hasta = /^\d{4}-\d{2}$/.test(String(periodo || '')) ? String(periodo) : hoyYmd().slice(0, 7);
        const reqEq = pool.request().input('hasta', sql.VarChar(7), hasta);
        const condEq = condicionAlcance(_alcance, reqEq, 'e');
        const r = await reqEq.query(`
            SELECT e.id_equipo, e.codigo, e.nombre, e.tipoequipo, e.sede, e.Estado AS estado_equipo, e.habilitado,
                   CASE WHEN ISNULL(e.Estado, '') LIKE '%baja%' THEN 1 ELSE 0 END AS dado_baja,
                   NULLIF(NULLIF(LTRIM(RTRIM(e.equipo_asociado)), '0'), 'No Aplica') AS equipo_asociado,
                   m.nombre_muestreador,
                   -- Lo registrado en el equipo (planilla / última ficha firmada):
                   -- se muestra cuando aún no hay ficha en el sistema.
                   e.error0 AS eq_error0, e.error15 AS eq_error15, e.error30 AS eq_error30,
                   CONVERT(VARCHAR(10), e.Ultima_verificacion, 23) AS eq_ultima_verificacion,
                   CONVERT(VARCHAR(10), e.Siguiente_verificacion, 23) AS eq_siguiente_verificacion,
                   -- Resultado: la última ficha FIRMADA hasta el periodo (un borrador o
                   -- una ficha pendiente aún no es un resultado: puede estar a medio llenar).
                   u.id_verificacion, u.periodo, CONVERT(VARCHAR(10), u.fecha_verificacion, 23) AS fecha_verificacion,
                   u.error0, u.error15, u.error30, u.cumple,
                   -- Registro del periodo elegido: la ficha no anulada de ese mes, en el estado que esté.
                   p.estado, p.id_verificacion AS id_ficha_periodo,
                   CASE WHEN p.id_verificacion IS NULL THEN 0 ELSE 1 END AS del_periodo
            FROM mae_equipo e
            LEFT JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador
            OUTER APPLY (
                SELECT TOP 1 v.id_verificacion, v.periodo, v.fecha_verificacion, v.error0, v.error15, v.error30, v.cumple
                FROM ${TABLA} v
                WHERE v.id_equipo = e.id_equipo AND v.estado = 'FIRMADA' AND v.periodo <= @hasta
                ORDER BY v.periodo DESC, v.fecha_verificacion DESC, v.id_verificacion DESC
            ) u
            OUTER APPLY (
                SELECT TOP 1 v.id_verificacion, v.estado
                FROM ${TABLA} v
                WHERE v.id_equipo = e.id_equipo AND v.estado NOT IN ('ANULADA', 'RECHAZADA') AND v.periodo = @hasta
                ORDER BY v.id_verificacion DESC
            ) p
            -- Dashboard: incluye TODOS los equipos de temperatura, también los Fuera de Servicio y Dados de Baja
            -- aunque no estén habilitados para verificación (es solo visualización/estadística). El flujo de crear y
            -- llenar fichas sigue usando filtroElegibles, que sí exige la habilitación.
            WHERE ${FILTRO_TIPO} AND ${condEq}
            ORDER BY e.tipoequipo, e.codigo`);
        // Conteo de registros por estado; resultados y errores solo de las firmadas.
        const reqSerie = pool.request();
        const condSerie = existeEquipoEnAlcance(_alcance, reqSerie);
        const s = await reqSerie.query(`
            SELECT periodo,
                   COUNT(*) AS total,
                   SUM(CASE WHEN estado = 'FIRMADA' THEN 1 ELSE 0 END) AS firmadas,
                   SUM(CASE WHEN estado = 'PENDIENTE_FIRMA' THEN 1 ELSE 0 END) AS pendientes,
                   SUM(CASE WHEN estado = 'PENDIENTE_VOBO' THEN 1 ELSE 0 END) AS pendientes_vobo,
                   SUM(CASE WHEN estado = 'BORRADOR' THEN 1 ELSE 0 END) AS borradores,
                   SUM(CASE WHEN estado = 'FIRMADA' AND cumple = 'S' THEN 1 ELSE 0 END) AS cumplen,
                   SUM(CASE WHEN estado = 'FIRMADA' AND cumple = 'N' THEN 1 ELSE 0 END) AS no_cumplen,
                   AVG(CASE WHEN estado = 'FIRMADA' THEN ABS(CAST(error0 AS FLOAT)) END) AS prom_abs0,
                   AVG(CASE WHEN estado = 'FIRMADA' THEN ABS(CAST(error15 AS FLOAT)) END) AS prom_abs15,
                   AVG(CASE WHEN estado = 'FIRMADA' THEN ABS(CAST(error30 AS FLOAT)) END) AS prom_abs30
            FROM ${TABLA} v
            WHERE estado NOT IN ('ANULADA', 'RECHAZADA') AND ${condSerie}
            GROUP BY periodo
            ORDER BY periodo`);
        const red = (n) => (n === null || n === undefined ? null : Math.round(Number(n) * 1000) / 1000);
        return {
            periodo: hasta,
            tolerancia: TOLERANCIA,
            equipos: r.recordset,
            serie: s.recordset.map((x) => ({ ...x, prom_abs0: red(x.prom_abs0), prom_abs15: red(x.prom_abs15), prom_abs30: red(x.prom_abs30) })),
        };
    },

    // ── Errores de patrón ────────────────────────────────────────────────────
    // Patrones TPA (con los errores que usan hoy las fichas nuevas) y su
    // historial por año.
    async erroresPatron() {
        const pool = await getConnection();
        const p = await pool.request().query(`
            SELECT e.id_equipo, e.codigo, e.nombre, e.sede, e.habilitado, e.error0, e.error15, e.error30
            FROM mae_equipo e
            WHERE ${FILTRO_PATRON.replace(/(tipoequipo|codigo)/g, 'e.$1')}
            ORDER BY e.codigo`);
        if (!(await hayTablaErrPatron(pool))) return { disponible: false, patrones: p.recordset, registros: [] };
        const r = await pool.request().query(`
            SELECT x.id_error, x.id_equipo, e.codigo, x.anio, x.fecha_calibracion, x.error0, x.error15, x.error30, x.valido_hasta, x.fecha_modificacion
            FROM ${TABLA_ERR_PATRON} x
            JOIN mae_equipo e ON e.id_equipo = x.id_equipo
            ORDER BY x.anio DESC, e.codigo`);
        const registros = r.recordset.map((x) => ({ ...x, fecha_calibracion: ymd(x.fecha_calibracion), valido_hasta: ymd(x.valido_hasta) }));
        return { disponible: true, patrones: p.recordset, registros };
    },

    // Agrega un año nuevo para uno o varios patrones ("Nuevo año"). Los
    // registros son un historial: nunca se reemplazan ni se eliminan, y el año
    // nuevo tiene que ser posterior al vigente del patrón. Con el certificado
    // nuevo se actualiza también la ficha del equipo patrón (errores, última
    // calibración, próxima revisión y una línea en su observación con lo que
    // escribió el usuario), como una revisión más en su historial.
    async guardarErroresPatron(idUsuario, body) {
        const pool = await getConnection();
        await exigirTablaErrPatron(pool);
        const filas = (Array.isArray(body?.filas) ? body.filas : [body]).map(filaErrorPatron);
        if (!filas.length) throw error('No hay filas para guardar');
        const observacion = String(body?.observacion || '').trim();
        if (!observacion) throw error('Escriba una observación para el registro del nuevo certificado (queda en la ficha del equipo patrón)');
        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            for (const f of filas) {
                const ok = await new sql.Request(tx).input('p', sql.Numeric(10, 0), f.id_equipo)
                    .query(`SELECT 1 AS ok FROM mae_equipo WHERE id_equipo = @p AND ${FILTRO_PATRON}`);
                if (!ok.recordset.length) throw error('El equipo indicado no es un termómetro patrón TPA');
                const max = await new sql.Request(tx).input('p', sql.Numeric(10, 0), f.id_equipo)
                    .query(`SELECT MAX(anio) AS anio FROM ${TABLA_ERR_PATRON} WHERE id_equipo = @p`);
                const vigente = max.recordset[0]?.anio;
                if (vigente && f.anio <= vigente) {
                    throw error(f.anio === vigente
                        ? `Ese patrón ya tiene registro para ${f.anio}: edita la fila vigente`
                        : `${f.anio} es anterior al año vigente (${vigente}) de ese patrón: los años pasados no se modifican`, 409);
                }
                await new sql.Request(tx)
                    .input('p', sql.Numeric(10, 0), f.id_equipo)
                    .input('anio', sql.Int, f.anio)
                    .input('fc', sql.Date, f.fecha_calibracion)
                    .input('e0', sql.Decimal(6, 2), f.error0)
                    .input('e15', sql.Decimal(6, 2), f.error15)
                    .input('e30', sql.Decimal(6, 2), f.error30)
                    .input('vh', sql.Date, f.valido_hasta)
                    .input('u', sql.Numeric(10, 0), idUsuario ? Number(idUsuario) : null)
                    .query(`
                        INSERT INTO ${TABLA_ERR_PATRON} (id_equipo, anio, fecha_calibracion, error0, error15, error30, valido_hasta, id_usuario)
                        VALUES (@p, @anio, @fc, @e0, @e15, @e30, @vh, @u)`);
                await actualizarEquipoPatron(tx, f, observacion, idUsuario);
            }
            for (const idEquipo of new Set(filas.map((f) => f.id_equipo))) await sincronizarPatronVigente(tx, idEquipo);
            await tx.commit();
        } catch (e) {
            await tx.rollback().catch(() => {});
            if (e.statusCode || e.status) throw e;
            throw error(`No se pudo actualizar el equipo patrón: ${e.message}`, 500);
        }
        for (const f of filas) {
            auditService.log({
                usuario_id: idUsuario, area_key: 'GC', modulo_nombre: 'Verificación de Temperatura', evento_tipo: 'PATRON_NUEVO_ANIO',
                entidad_nombre: 'mae_equipo', entidad_id: String(f.id_equipo),
                descripcion_humana: `Certificado ${f.anio} del termómetro patrón registrado — error 0/15/30 °C ${fmt1(f.error0)} / ${fmt1(f.error15)} / ${fmt1(f.error30)}`,
                datos_nuevos: { ...f, observacion },
            }).catch(() => {});
        }
        return this.erroresPatron();
    },

    // Solo se corrige el registro vigente (el año más reciente del patrón), y
    // sin cambiarle el año. Los años pasados quedan como historial.
    // Cada corrección exige un motivo y queda en la auditoría con el valor
    // anterior y el nuevo (cambia los errores que usan las fichas).
    async actualizarErrorPatron(idError, idUsuario, body) {
        const pool = await getConnection();
        await exigirTablaErrPatron(pool);
        const motivo = String(body?.motivo || '').trim().slice(0, 500);
        if (!motivo) throw error('Indique el motivo de la corrección (queda en la auditoría)');
        const r = await pool.request().input('id', sql.Int, Number(idError)).query(`
            SELECT x.id_equipo, x.anio, e.codigo,
                   CONVERT(VARCHAR(10), x.fecha_calibracion, 23) AS fecha_calibracion,
                   x.error0, x.error15, x.error30,
                   CONVERT(VARCHAR(10), x.valido_hasta, 23) AS valido_hasta,
                   (SELECT MAX(y.anio) FROM ${TABLA_ERR_PATRON} y WHERE y.id_equipo = x.id_equipo) AS anio_vigente
            FROM ${TABLA_ERR_PATRON} x
            JOIN mae_equipo e ON e.id_equipo = x.id_equipo
            WHERE x.id_error = @id`);
        const actual = r.recordset[0];
        if (!actual) throw error('Registro no encontrado', 404);
        if (actual.anio !== actual.anio_vigente) {
            throw error(`El registro ${actual.anio} ya no está vigente (vigente: ${actual.anio_vigente}): los años pasados no se modifican`, 409);
        }
        const f = filaErrorPatron({ ...body, id_equipo: actual.id_equipo, anio: actual.anio });
        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            await new sql.Request(tx)
                .input('id', sql.Int, Number(idError))
                .input('anio', sql.Int, f.anio)
                .input('fc', sql.Date, f.fecha_calibracion)
                .input('e0', sql.Decimal(6, 2), f.error0)
                .input('e15', sql.Decimal(6, 2), f.error15)
                .input('e30', sql.Decimal(6, 2), f.error30)
                .input('vh', sql.Date, f.valido_hasta)
                .input('u', sql.Numeric(10, 0), idUsuario ? Number(idUsuario) : null)
                .query(`UPDATE ${TABLA_ERR_PATRON}
                        SET anio = @anio, fecha_calibracion = @fc, error0 = @e0, error15 = @e15, error30 = @e30, valido_hasta = @vh,
                            id_usuario = @u, fecha_modificacion = GETDATE()
                        WHERE id_error = @id`);
            await sincronizarPatronVigente(tx, f.id_equipo);
            await tx.commit();
        } catch (e) {
            await tx.rollback().catch(() => {});
            throw e;
        }
        const { anio_vigente: _v, codigo, id_equipo: _e, ...antes } = actual;
        const despues = { anio: f.anio, fecha_calibracion: f.fecha_calibracion, error0: f.error0, error15: f.error15, error30: f.error30, valido_hasta: f.valido_hasta };
        auditService.log({
            usuario_id: idUsuario, area_key: 'GC', modulo_nombre: 'Verificación de Temperatura', evento_tipo: 'PATRON_CORRECCION',
            entidad_nombre: 'mae_termometro_patron_errores', entidad_id: String(idError),
            descripcion_humana: `Corrección del certificado ${f.anio} del termómetro patrón ${codigo} — error 0/15/30 °C ${fmt1(antes.error0)} / ${fmt1(antes.error15)} / ${fmt1(antes.error30)} → ${fmt1(f.error0)} / ${fmt1(f.error15)} / ${fmt1(f.error30)}. Motivo: ${motivo}`,
            datos_anteriores: antes,
            datos_nuevos: { ...despues, motivo },
        }).catch(() => {});
        return this.erroresPatron();
    },

    // Elimina todos los registros de errores de un año en caso de duplicados
    // o casos excepcionales. Cada patrón se resincroniza con su año anterior vigente.
    async eliminarAnioErroresPatron(anio, idUsuario) {
        const anioNum = parseInt(anio, 10);
        if (!anioNum || isNaN(anioNum)) throw error('Año no válido', 400);

        const pool = await getConnection();
        await exigirTablaErrPatron(pool);

        const r = await pool.request()
            .input('anio', sql.Int, anioNum)
            .query(`
                SELECT x.id_error, x.id_equipo, e.codigo, x.error0, x.error15, x.error30
                FROM ${TABLA_ERR_PATRON} x
                JOIN mae_equipo e ON e.id_equipo = x.id_equipo
                WHERE x.anio = @anio`);

        if (!r.recordset.length) {
            throw error(`No hay registros para el año ${anioNum}`, 404);
        }

        const registros = r.recordset;
        const idsEquipo = [...new Set(registros.map((x) => x.id_equipo))];

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            await new sql.Request(tx)
                .input('anio', sql.Int, anioNum)
                .query(`DELETE FROM ${TABLA_ERR_PATRON} WHERE anio = @anio`);

            for (const idEquipo of idsEquipo) {
                await sincronizarPatronVigente(tx, idEquipo);
            }

            await tx.commit();
        } catch (e) {
            await tx.rollback().catch(() => {});
            if (e.statusCode || e.status) throw e;
            throw error(`No se pudo eliminar el año ${anioNum}: ${e.message}`, 500);
        }

        auditService.log({
            usuario_id: idUsuario, area_key: 'GC', modulo_nombre: 'Verificación de Temperatura', evento_tipo: 'PATRON_ELIMINAR_ANIO',
            entidad_nombre: 'mae_termometro_patron_errores', entidad_id: String(anioNum),
            descripcion_humana: `Eliminación del año ${anioNum} de errores de termómetro patrón (${registros.length} registro(s): ${registros.map((x) => x.codigo).join(', ')})`,
            datos_anteriores: { anio: anioNum, registros },
        }).catch(() => {});

        return this.erroresPatron();
    },

    nombreUsuario: async (idUsuario) => nombreUsuario(await getConnection(), idUsuario),
};

export default verificacionTemperaturaService;
