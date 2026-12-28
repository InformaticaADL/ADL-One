import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import sql from 'mssql';
import { PDFDocument } from 'pdf-lib';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import { normalizarRut } from '../utils/rut.js';
import {
    PASOS_INICIAL, PASOS_MONITOREO, CODIGOS_FLUJO, pasoPorClave, esPasoPersona, esPasoMonitoreo, pasosDeCodigo,
    estadoCiclo, cuentaEnCiclo,
} from '../utils/flujoCompetencia.js';
import contratacionesService from './contrataciones.service.js';
import { pdfFormulario, LLENADO } from './contrataciones.pdf.js';
import { ESQUEMAS, esquemaPublico, faltantesObligatorios } from './formatosRhu/index.js';
import { comoPdf } from './expedienteEquipo.service.js';
import { leerHoja } from './codigoFormulario.js';
import { formularioPorContenido } from './firmasPapel.js';
import { pdfDeImagenes } from './escaneoRemoto.service.js';
import { paginasPdf } from './cargaCodigo.service.js';

// Flujo de documentos por competencia del muestreador (reglas en utils/flujoCompetencia.js). Tablas: migración
// migrations/2026-12-18-flujo-competencias.sql (mae_muestreador_competencia_ciclo y columnas nuevas de
// mae_muestreador_documento). Los documentos del flujo tienen datos personales: se guardan fuera de /uploads —que se
// sirve público— y solo se entregan por la API, con sesión y permiso. Los que vienen de Contrataciones no se copian:
// se vinculan y se leen desde su carpeta.

const TC = 'mae_muestreador_competencia_ciclo';
// Un ciclo sigue abierto mientras está en capacitación o autorizado; reprobado y cancelado quedan solo como registro.
const esAbierto = (c) => c.estado === 'EN_CAPACITACION' || c.estado === 'AUTORIZADA';
const TD = 'mae_muestreador_documento';
const MIME = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };
export const TIPOS_FLUJO = Object.keys(MIME);

export const RAIZ_COMPETENCIAS = process.env.COMPETENCIAS_ARCHIVOS_PATH
    || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'archivos', 'competencias');
export const TEMPORAL_COMPETENCIAS = path.join(RAIZ_COMPETENCIAS, '_temporal');

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const hoy = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const dmy = (f) => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '');
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const borrar = (archivo) => { try { if (archivo && fs.existsSync(archivo)) fs.unlinkSync(archivo); } catch { /* ya no está */ } };

const rutaAbsoluta = (relativa) => {
    const abs = path.resolve(RAIZ_COMPETENCIAS, relativa);
    if (!abs.startsWith(path.resolve(RAIZ_COMPETENCIAS) + path.sep)) throw error('Ruta de documento no válida.');
    return abs;
};

let tablasListas = false;
const hayTablas = async (pool) => {
    if (tablasListas) return true;
    const r = await pool.request().query(`SELECT OBJECT_ID('${TC}', 'U') AS c, COL_LENGTH('${TD}', 'paso') AS p,
        COL_LENGTH('mae_muestreador_competencia', 'habilitado') AS h, OBJECT_ID('mae_muestreador_competencia_historial', 'U') AS hi`);
    const x = r.recordset[0];
    tablasListas = !!(x.c && x.p && x.h && x.hi);
    return tablasListas;
};
const exigirTablas = async (pool) => {
    if (!(await hayTablas(pool))) throw error('Falta ejecutar la migración 2026-12-18-flujo-competencias.sql (flujo de documentos por competencia).', 503);
};

const COLUMNAS_DOC = `d.id_documento, d.id_muestreador, d.id_competencia, d.id_ciclo, d.paso, d.codigo_formulario, d.nombre_documento,
    CONVERT(VARCHAR(10), d.fecha_documento, 23) AS fecha_documento, d.resultado, d.origen, d.tipo_mime, d.id_contratacion,
    CONVERT(VARCHAR(19), d.fecha_subida, 120) AS fecha_subida,
    (SELECT TOP 1 u.nombre_usuario FROM mae_usuario u WHERE u.id_usuario = d.id_usuario_subida) AS subido_por`;

const muestreador = async (pool, id) => {
    const m = (await pool.request().input('id', sql.Numeric(10, 0), Number(id))
        .query('SELECT id_muestreador, nombre_muestreador, rut_muestreador FROM mae_muestreador WHERE id_muestreador = @id')).recordset[0];
    if (!m) throw error('Muestreador no encontrado.', 404);
    return m;
};
const ciclosDe = async (pool, idM, idComp = null) => {
    const req = pool.request().input('m', sql.Numeric(10, 0), Number(idM));
    if (idComp) req.input('c', sql.Int, Number(idComp));
    return (await req.query(`SELECT id_ciclo, id_muestreador, id_competencia, numero, estado,
            CONVERT(VARCHAR(10), fecha_inicio, 23) AS fecha_inicio, CONVERT(VARCHAR(10), fecha_autorizacion, 23) AS fecha_autorizacion,
            CONVERT(VARCHAR(10), fecha_cierre, 23) AS fecha_cierre, motivo_cierre, CONVERT(VARCHAR(19), fecha_creacion, 120) AS fecha_creacion
        FROM ${TC} WHERE id_muestreador = @m ${idComp ? 'AND id_competencia = @c' : ''} ORDER BY id_competencia, numero`)).recordset;
};
const docsFlujo = async (pool, idM) => (await pool.request().input('m', sql.Numeric(10, 0), Number(idM))
    .query(`SELECT ${COLUMNAS_DOC} FROM ${TD} d WHERE d.id_muestreador = @m AND d.paso IS NOT NULL`)).recordset;

/** Ciclo abierto (en capacitación o autorizado) de la competencia; si no hay y `crear`, abre uno nuevo. */
const cicloAbierto = async (pool, idM, idComp, usuario, { crear = true, fechaInicio = null } = {}) => {
    const ciclos = await ciclosDe(pool, idM, idComp);
    const abierto = ciclos.find(esAbierto);
    if (abierto || !crear) return abierto || null;
    const numero = (ciclos.at(-1)?.numero || 0) + 1;
    const r = await pool.request()
        .input('m', sql.Numeric(10, 0), Number(idM)).input('c', sql.Int, Number(idComp)).input('n', sql.Int, numero)
        .input('fi', sql.Date, fechaInicio || (numero > 1 ? hoy() : null)).input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
        .query(`INSERT INTO ${TC} (id_muestreador, id_competencia, numero, fecha_inicio, id_usuario_crea) OUTPUT INSERTED.id_ciclo
                VALUES (@m, @c, @n, @fi, @u)`);
    return (await ciclosDe(pool, idM, idComp)).find((c) => c.id_ciclo === r.recordset[0].id_ciclo);
};

/** Habilita o deshabilita la competencia del muestreador dejando el motivo en el historial (como hace Calidad a mano). */
const marcarCompetencia = async (pool, idM, idComp, habilitar, observacion, usuario) => {
    await pool.request()
        .input('m', sql.Numeric(10, 0), Number(idM)).input('c', sql.Int, Number(idComp))
        .input('obs', sql.NVarChar(1000), texto(observacion, 1000)).input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
        .input('h', sql.Char(1), habilitar ? 'S' : 'N').input('acc', sql.VarChar(20), habilitar ? 'HABILITADA' : 'DESHABILITADA')
        .query(`IF EXISTS (SELECT 1 FROM mae_muestreador_competencia WHERE id_muestreador = @m AND id_competencia = @c)
                    UPDATE mae_muestreador_competencia SET habilitado = @h, observacion = @obs, id_usuario_asignacion = @u, fecha_modificacion = GETDATE()
                    WHERE id_muestreador = @m AND id_competencia = @c
                ELSE
                    INSERT INTO mae_muestreador_competencia (id_muestreador, id_competencia, habilitado, observacion, id_usuario_asignacion, fecha_modificacion)
                    VALUES (@m, @c, @h, @obs, @u, GETDATE());
                INSERT INTO mae_muestreador_competencia_historial (id_muestreador, id_competencia, accion, observacion, id_usuario)
                VALUES (@m, @c, @acc, @obs, @u);`);
};

/**
 * Aplica las reglas después de cada cambio de documentos: un ciclo en capacitación con todos sus pasos queda autorizado
 * (y la competencia habilitada); un ciclo autorizado con un Rhu-39 reprobado se cierra (la competencia se deshabilita) y
 * se abre otro que parte desde el Rhu-09. `soloCompetencia`: solo esa; si no, todas las del muestreador (al cambiar un
 * documento de la persona).
 */
const reevaluar = async (pool, idM, usuario, soloCompetencia = null) => {
    const docs = await docsFlujo(pool, idM);
    const persona = docs.filter((d) => esPasoPersona(d.paso));
    const ciclos = (await ciclosDe(pool, idM, soloCompetencia)).filter(esAbierto);
    const cambios = [];
    for (const c of ciclos) {
        const e = estadoCiclo(c, docs.filter((d) => d.id_ciclo === c.id_ciclo), persona, hoy());
        if (c.estado === 'EN_CAPACITACION' && e.completo) {
            const fecha = e.fecha_para_autorizar || hoy();
            const upd = await pool.request().input('id', sql.Int, c.id_ciclo).input('f', sql.Date, fecha)
                .query(`UPDATE ${TC} SET estado = 'AUTORIZADA', fecha_autorizacion = @f WHERE id_ciclo = @id AND estado = 'EN_CAPACITACION'`);
            if (upd.rowsAffected[0]) {
                await marcarCompetencia(pool, idM, c.id_competencia, true,
                    `Autorizada con el Rhu-04 del ${dmy(fecha)}: flujo de la competencia completo (ciclo ${c.numero}).`, usuario);
                cambios.push({ id_competencia: c.id_competencia, accion: 'AUTORIZADA' });
            }
        } else if (c.estado === 'AUTORIZADA' && e.rhu39_reprobado) {
            const fecha = e.rhu39_reprobado.fecha_documento || hoy();
            const motivo = `Reprobó el monitoreo anual (Rhu-39 del ${dmy(fecha)}): se reinicia el proceso desde el Rhu-09.`;
            const upd = await pool.request().input('id', sql.Int, c.id_ciclo).input('f', sql.Date, fecha).input('mot', sql.NVarChar(500), motivo)
                .query(`UPDATE ${TC} SET estado = 'REPROBADA', fecha_cierre = @f, motivo_cierre = @mot WHERE id_ciclo = @id AND estado = 'AUTORIZADA'`);
            if (upd.rowsAffected[0]) {
                await marcarCompetencia(pool, idM, c.id_competencia, false, motivo, usuario);
                await cicloAbierto(pool, idM, c.id_competencia, usuario, { fechaInicio: fecha });
                cambios.push({ id_competencia: c.id_competencia, accion: 'REINICIADA' });
            }
        }
    }
    return cambios;
};

/** Dónde puede ir un documento de la competencia: el ciclo abierto, en capacitación para el primer año y autorizado para el monitoreo. */
const cicloParaPaso = async (pool, idM, idComp, paso, usuario) => {
    if (!idComp) throw error('Indique la competencia del documento.');
    const comp = (await pool.request().input('c', sql.Int, Number(idComp))
        .query('SELECT id_competencia, nombre_competencia, activo FROM mae_competencia WHERE id_competencia = @c')).recordset[0];
    if (!comp) throw error('Competencia no encontrada.', 404);
    const existente = await cicloAbierto(pool, idM, idComp, usuario, { crear: false });
    if (!existente && comp.activo !== 'S') throw error('La competencia está inactiva en el maestro: no se puede iniciar su capacitación.', 409);
    const ciclo = existente || (await cicloAbierto(pool, idM, idComp, usuario));
    if (esPasoMonitoreo(paso) && ciclo.estado !== 'AUTORIZADA') {
        throw error(`«${comp.nombre_competencia}» todavía no está autorizada: el monitoreo anual (Rhu-35, Rhu-39) va después del Rhu-04.`, 409);
    }
    if (!esPasoMonitoreo(paso) && ciclo.estado === 'AUTORIZADA') {
        throw error(`«${comp.nombre_competencia}» ya está autorizada: lo que se adjunta ahora es su monitoreo anual (Rhu-35, Rhu-39).`, 409);
    }
    return ciclo;
};

const validarDatos = ({ paso, fecha_documento: fecha, resultado }) => {
    if (!pasoPorClave(paso)) throw error('Paso del flujo no válido.');
    if (!esFecha(fecha)) throw error('Indique la fecha del documento (la fecha en que se realizó).');
    if (fecha > hoy()) throw error('La fecha del documento no puede ser futura.');
    if (paso === 'MON39' && !['APROBADO', 'REPROBADO'].includes(resultado)) throw error('Indique si el Rhu-39 está aprobado o reprobado.');
};

/** Inserta un documento del flujo (persona: un registro; competencia: uno en el ciclo). */
const insertarDoc = async (pool, idM, { paso, idComp, idCiclo, fecha, resultado, nombre, origen, rutaPrivada, mime, idContratacion, idDocContratacion, idFormContratacion }, usuario) => {
    const p = pasoPorClave(paso);
    const r = await pool.request()
        .input('m', sql.Numeric(10, 0), Number(idM))
        .input('nom', sql.NVarChar(200), texto(nombre, 200) || `${p.codigo} ${p.nombre}`.slice(0, 200))
        .input('desc', sql.NVarChar(500), `${p.codigo} · ${p.nombre}`.slice(0, 500))
        .input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
        .input('comp', sql.Int, p.persona ? null : Number(idComp))
        .input('paso', sql.VarChar(12), paso).input('cod', sql.VarChar(10), p.codigo)
        .input('ciclo', sql.Int, p.persona ? null : Number(idCiclo))
        .input('f', sql.Date, fecha).input('res', sql.VarChar(10), paso === 'MON39' ? resultado : null)
        .input('o', sql.VarChar(12), origen).input('rp', sql.NVarChar(400), rutaPrivada || null).input('mime', sql.VarChar(100), mime || null)
        .input('ic', sql.Int, idContratacion || null).input('icd', sql.Int, idDocContratacion || null).input('icf', sql.Int, idFormContratacion || null)
        .query(`INSERT INTO ${TD} (id_muestreador, nombre_documento, descripcion, ruta_archivo, id_usuario_subida, id_competencia, paso, codigo_formulario,
                    id_ciclo, fecha_documento, resultado, origen, ruta_privada, tipo_mime, id_contratacion, id_contratacion_documento, id_contratacion_formulario)
                OUTPUT INSERTED.id_documento
                VALUES (@m, @nom, @desc, '', @u, @comp, @paso, @cod, @ciclo, @f, @res, @o, @rp, @mime, @ic, @icd, @icf)`);
    return r.recordset[0].id_documento;
};

/** Guarda un archivo (ruta temporal o buffer) en la carpeta privada del muestreador. Devuelve la ruta relativa. */
const guardarArchivo = (idM, paso, { rutaTemporal = null, buffer = null, extension }) => {
    const relativa = `muestreador-${Number(idM)}/${paso}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${extension}`;
    const destino = rutaAbsoluta(relativa);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    if (rutaTemporal) fs.renameSync(rutaTemporal, destino);
    else fs.writeFileSync(destino, buffer);
    return relativa;
};

// ── Contrataciones: los formularios Rhu que la persona ya tiene en su proceso ───────────────────────────────────────

const contratacionesDe = async (pool, m) => {
    const existe = (await pool.request().query("SELECT OBJECT_ID('rhu.contratacion', 'U') AS c, OBJECT_ID('rhu.contratacion_documento', 'U') AS d")).recordset[0];
    if (!existe.c) return [];
    const conMuestreador = !!(await pool.request().query("SELECT COL_LENGTH('rhu.contratacion', 'id_muestreador') AS c")).recordset[0].c;
    const filas = (await pool.request().input('m', sql.Numeric(10, 0), Number(m.id_muestreador))
        .query(`SELECT id_contratacion, nombre, rut, estado ${conMuestreador ? ', id_muestreador' : ', NULL AS id_muestreador'}
                FROM rhu.contratacion WHERE estado <> 'ANULADO'`)).recordset;
    const rut = normalizarRut(m.rut_muestreador || '');
    return filas.filter((c) => Number(c.id_muestreador) === Number(m.id_muestreador) || (rut && normalizarRut(c.rut || '') === rut));
};

/** Paso sugerido para un formulario de Contrataciones, según su código y cómo va la persona. */
const destinoSugerido = (codigo, pasoContratacion, yaHay, hayAutorizada) => {
    if (codigo === 'Rhu-06') return yaHay.has('RHU06P') && !yaHay.has('RHU06S') ? 'RHU06S' : 'RHU06P';
    // Monitoreo solo si ya tiene alguna competencia autorizada en este flujo; si no, es la supervisión del primer año.
    if (codigo === 'Rhu-35') return hayAutorizada && Number(pasoContratacion) === 11 ? 'MON35' : 'RHU35';
    return pasosDeCodigo(codigo)[0];
};

const competenciaFlujoService = {
    PASOS_INICIAL,
    PASOS_MONITOREO,

    /** Todo el flujo del muestreador: los pasos, los documentos de la persona y cada competencia con sus ciclos. */
    async flujo(idM) {
        const pool = await getConnection();
        const m = await muestreador(pool, idM);
        const base = { pasos_inicial: PASOS_INICIAL, pasos_monitoreo: PASOS_MONITOREO, muestreador: { id_muestreador: Number(m.id_muestreador), nombre: m.nombre_muestreador } };
        if (!(await hayTablas(pool))) return { ...base, migracion_pendiente: true, documentos_persona: [], competencias: [] };
        const [docs, ciclos, comps] = await Promise.all([
            docsFlujo(pool, idM),
            ciclosDe(pool, idM),
            pool.request().input('m', sql.Numeric(10, 0), Number(idM)).query(`
                SELECT c.id_competencia, c.nombre_competencia, c.activo, c.orden, mc.habilitado, mc.observacion,
                       CONVERT(VARCHAR(10), mc.fecha_asignacion, 23) AS fecha_asignacion
                FROM mae_competencia c
                LEFT JOIN mae_muestreador_competencia mc ON mc.id_competencia = c.id_competencia AND mc.id_muestreador = @m
                WHERE c.activo = 'S' OR mc.id_muestreador IS NOT NULL
                   OR EXISTS (SELECT 1 FROM ${TC} k WHERE k.id_muestreador = @m AND k.id_competencia = c.id_competencia)
                ORDER BY CASE WHEN c.orden IS NULL THEN 1 ELSE 0 END, c.orden, c.nombre_competencia`).then((r) => r.recordset),
        ]);
        const persona = docs.filter((d) => esPasoPersona(d.paso));
        const fecha = hoy();
        return {
            ...base,
            migracion_pendiente: false,
            documentos_persona: persona.sort((a, b) => String(a.fecha_documento).localeCompare(String(b.fecha_documento))),
            competencias: comps.map((c) => {
                const suyos = ciclos.filter((k) => k.id_competencia === c.id_competencia)
                    .map((k) => estadoCiclo(k, docs.filter((d) => d.id_ciclo === k.id_ciclo), persona, fecha));
                const actual = suyos.filter(esAbierto).at(-1) || null;
                return {
                    id_competencia: c.id_competencia, nombre_competencia: c.nombre_competencia, activo: c.activo,
                    habilitada: c.habilitado === 'S', asignada: c.habilitado != null, observacion: c.observacion,
                    // Habilitada antes de este flujo, sin ciclo registrado.
                    sin_flujo: c.habilitado === 'S' && !suyos.length,
                    estado: actual?.estado || suyos.at(-1)?.estado || null,
                    ciclo_actual: actual,
                    ciclos_anteriores: suyos.filter((k) => k !== actual).reverse(),
                };
            }),
        };
    },

    /** Empieza la capacitación de una competencia (ciclo nuevo en el Rhu-09), si no tiene uno abierto. */
    async iniciarCiclo(idM, idComp, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        await muestreador(pool, idM);
        if (await cicloAbierto(pool, idM, idComp, usuario, { crear: false })) throw error('La competencia ya tiene un proceso abierto.', 409);
        const comp = (await pool.request().input('c', sql.Int, Number(idComp)).query("SELECT activo FROM mae_competencia WHERE id_competencia = @c")).recordset[0];
        if (!comp) throw error('Competencia no encontrada.', 404);
        if (comp.activo !== 'S') throw error('La competencia está inactiva en el maestro.', 409);
        await cicloAbierto(pool, idM, idComp, usuario);
        return this.flujo(idM);
    },

    /**
     * Cancela la capacitación en curso de una competencia. La observación es obligatoria y queda en el ciclo (motivo de
     * cierre, con quién la canceló); sus documentos quedan como registro y se puede iniciar una capacitación nueva.
     */
    async cancelarCiclo(idM, idComp, observacion, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        await muestreador(pool, idM);
        const motivo = texto(observacion, 400);
        if (motivo.length < 5) throw error('Escriba el motivo de la cancelación (al menos 5 caracteres).');
        const ciclo = await cicloAbierto(pool, idM, idComp, usuario, { crear: false });
        if (!ciclo || ciclo.estado !== 'EN_CAPACITACION') throw error('La competencia no tiene una capacitación en curso para cancelar.', 409);
        const quien = texto(usuario?.name || usuario?.username || '', 80);
        let upd;
        try {
            upd = await pool.request().input('id', sql.Int, ciclo.id_ciclo).input('f', sql.Date, hoy())
                .input('mot', sql.NVarChar(500), `Capacitación cancelada${quien ? ` por ${quien}` : ''}: ${motivo}`)
                .query(`UPDATE ${TC} SET estado = 'CANCELADA', fecha_cierre = @f, motivo_cierre = @mot WHERE id_ciclo = @id AND estado = 'EN_CAPACITACION'`);
        } catch (e) {
            // 547: la restricción CK_mmcc_estado todavía no admite CANCELADA.
            if (e.number === 547) throw error('Falta ejecutar la migración add_ciclo_competencia_cancelada.sql (estado «cancelada» de la capacitación).', 503);
            throw e;
        }
        if (!upd.rowsAffected[0]) throw error('La capacitación cambió mientras tanto; recargue e intente de nuevo.', 409);
        return this.flujo(idM);
    },

    /**
     * Adjunta a mano el documento de un paso. `archivo`: el que dejó multer en la carpeta temporal. body: { paso,
     * id_competencia (no en Rhu-09/11/05), fecha_documento, resultado (Rhu-39), nombre_documento }.
     */
    async subirDocumento(idM, body = {}, archivo, usuario, origen = 'MANUAL') {
        try {
            const pool = await getConnection();
            await exigirTablas(pool);
            await muestreador(pool, idM);
            validarDatos(body);
            if (!archivo) throw error('Adjunte el documento (PDF o imagen).');
            const extension = MIME[archivo.mimetype];
            if (!extension) throw error('Formato no permitido: adjunte un PDF, JPG o PNG.');
            const persona = esPasoPersona(body.paso);
            const ciclo = persona ? null : await cicloParaPaso(pool, idM, body.id_competencia, body.paso, usuario);
            const relativa = guardarArchivo(idM, body.paso, { rutaTemporal: archivo.path, extension });
            try {
                await insertarDoc(pool, idM, {
                    paso: body.paso, idComp: body.id_competencia, idCiclo: ciclo?.id_ciclo, fecha: body.fecha_documento, resultado: body.resultado,
                    nombre: body.nombre_documento || archivo.originalname, origen, rutaPrivada: relativa, mime: archivo.mimetype,
                }, usuario);
            } catch (e) {
                borrar(rutaAbsoluta(relativa));
                throw e;
            }
            const cambios = await reevaluar(pool, idM, usuario, persona ? null : body.id_competencia);
            return { ...(await this.flujo(idM)), cambios };
        } finally {
            borrar(archivo?.path);
        }
    },

    /** Formularios del flujo que se pueden rellenar en pantalla: su esquema (sin posiciones del PDF), por código. */
    formatos() {
        return Object.fromEntries(CODIGOS_FLUJO.filter((c) => ESQUEMAS[c] && LLENADO[c]).map((c) => [c, esquemaPublico(ESQUEMAS[c])]));
    },

    /** Vista previa del formulario con lo que lleva rellenado (no guarda nada). */
    async vistaPrevia(codigo, datos = {}, fecha = null) {
        if (!CODIGOS_FLUJO.includes(codigo) || !ESQUEMAS[codigo] || !LLENADO[codigo]) throw error('Formulario no válido.');
        const d = datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : {};
        return pdfFormulario(codigo, d, { fecha: esFecha(fecha) ? fecha : null });
    },

    /**
     * Rellena en pantalla el formulario de un paso (en vez de adjuntar el papel): con los datos se genera el PDF del
     * formato vigente a la fecha del documento y queda como documento del paso, con origen FORMULARIO. body: { paso,
     * id_competencia, fecha_documento, resultado (Rhu-39), datos }.
     */
    async rellenarFormulario(idM, body = {}, usuario) {
        validarDatos(body);
        const p = pasoPorClave(body.paso);
        const esquema = ESQUEMAS[p.codigo];
        if (!esquema || !LLENADO[p.codigo]) throw error(`El ${p.codigo} no se puede rellenar en pantalla: adjunte el documento.`);
        const datos = body.datos && typeof body.datos === 'object' && !Array.isArray(body.datos) ? body.datos : {};
        const faltan = faltantesObligatorios(esquema, datos);
        if (faltan.length) throw error(`Faltan datos obligatorios: ${faltan.join(', ')}.`);
        const pdf = await pdfFormulario(p.codigo, datos, { fecha: body.fecha_documento });
        fs.mkdirSync(TEMPORAL_COMPETENCIAS, { recursive: true });
        const ruta = path.join(TEMPORAL_COMPETENCIAS, `form-${crypto.randomBytes(8).toString('hex')}.pdf`);
        fs.writeFileSync(ruta, pdf);
        const nombre = `OI-FoGe-${p.codigo} ${p.nombre} (rellenado en ADL One)`.slice(0, 200);
        return this.subirDocumento(idM, { ...body, nombre_documento: nombre },
            { path: ruta, mimetype: 'application/pdf', originalname: `${nombre}.pdf` }, usuario, 'FORMULARIO');
    },

    /**
     * Corrige los datos de un documento del flujo (nombre, fecha del documento y, en el Rhu-39, el resultado), sin volver
     * a subirlo: por ejemplo, una fecha mal leída en un PDF escaneado. Vale también en ciclos autorizados; en uno cerrado
     * (reprobado o cancelado) el resultado no cambia. Si es el Rhu-04 de un ciclo autorizado, la fecha de autorización
     * sigue a la del documento. Después se vuelven a aplicar las reglas del flujo.
     */
    async editarDocumento(idDoc, body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const d = (await pool.request().input('id', sql.Int, Number(idDoc))
            .query(`SELECT ${COLUMNAS_DOC} FROM ${TD} d WHERE d.id_documento = @id AND d.paso IS NOT NULL`)).recordset[0];
        if (!d) throw error('Documento no encontrado.', 404);
        const nombre = body.nombre_documento === undefined ? d.nombre_documento : texto(body.nombre_documento, 200);
        if (!nombre) throw error('Escriba el nombre del documento.');
        const fecha = body.fecha_documento === undefined ? d.fecha_documento : String(body.fecha_documento);
        if (!esFecha(fecha)) throw error('Indique la fecha del documento (la fecha en que se realizó).');
        if (fecha > hoy()) throw error('La fecha del documento no puede ser futura.');
        let resultado = d.resultado;
        const ciclo = d.id_ciclo ? (await ciclosDe(pool, d.id_muestreador)).find((c) => c.id_ciclo === d.id_ciclo) : null;
        if (d.paso === 'MON39' && body.resultado !== undefined && body.resultado !== d.resultado) {
            if (!['APROBADO', 'REPROBADO'].includes(body.resultado)) throw error('Indique si el Rhu-39 está aprobado o reprobado.');
            if (ciclo && !esAbierto(ciclo)) throw error('Este Rhu-39 es de un ciclo cerrado: su resultado queda como registro y no se puede cambiar.', 409);
            resultado = body.resultado;
        }
        await pool.request().input('id', sql.Int, d.id_documento).input('nom', sql.NVarChar(200), nombre)
            .input('f', sql.Date, fecha).input('res', sql.VarChar(10), d.paso === 'MON39' ? resultado : null)
            .query(`UPDATE ${TD} SET nombre_documento = @nom, fecha_documento = @f, resultado = @res WHERE id_documento = @id`);
        if (d.paso === 'RHU04' && ciclo?.estado === 'AUTORIZADA') {
            await pool.request().input('c', sql.Int, ciclo.id_ciclo).query(`
                UPDATE ${TC} SET fecha_autorizacion = (SELECT MIN(fecha_documento) FROM ${TD} WHERE id_ciclo = @c AND paso = 'RHU04')
                WHERE id_ciclo = @c`);
        }
        logger.info(`[Competencias] ${usuario?.name || usuario?.id} editó el documento ${d.id_documento} (${d.codigo_formulario}): `
            + `${d.fecha_documento} → ${fecha}${resultado !== d.resultado ? `, ${d.resultado} → ${resultado}` : ''}`);
        const cambios = await reevaluar(pool, d.id_muestreador, usuario, esPasoPersona(d.paso) ? null : d.id_competencia);
        return { ...(await this.flujo(d.id_muestreador)), cambios };
    },

    /**
     * Quita un documento del flujo. Lo que ya respalda una autorización o un cierre queda de solo lectura; la excepción es
     * el Rhu-39 reprobado mientras el ciclo nuevo no tiene nada: quitarlo deshace el reinicio (por si fue un error).
     */
    async eliminarDocumento(idDoc, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const d = (await pool.request().input('id', sql.Int, Number(idDoc))
            .query(`SELECT ${COLUMNAS_DOC}, d.ruta_privada FROM ${TD} d WHERE d.id_documento = @id AND d.paso IS NOT NULL`)).recordset[0];
        if (!d) throw error('Documento no encontrado.', 404);
        const ciclos = await ciclosDe(pool, d.id_muestreador);
        let deshacer = null;
        if (esPasoPersona(d.paso)) {
            const cerrado = ciclos.find((c) => (c.estado === 'AUTORIZADA' || c.estado === 'REPROBADA') && cuentaEnCiclo(d, c));
            if (cerrado) throw error('Este documento respalda una competencia ya autorizada o cerrada: queda como registro y no se puede quitar.', 409);
        } else {
            const ciclo = ciclos.find((c) => c.id_ciclo === d.id_ciclo);
            if (ciclo?.estado === 'AUTORIZADA' && !esPasoMonitoreo(d.paso)) {
                throw error('La competencia ya está autorizada: los documentos del primer año quedan como registro y no se pueden quitar.', 409);
            }
            if (ciclo?.estado === 'CANCELADA') throw error('Este documento es de una capacitación cancelada: queda como registro y no se puede quitar.', 409);
            if (ciclo?.estado === 'REPROBADA') {
                const siguiente = ciclos.find((c) => c.id_competencia === ciclo.id_competencia && c.numero === ciclo.numero + 1);
                const vacio = siguiente && !(await pool.request().input('c', sql.Int, siguiente.id_ciclo)
                    .query(`SELECT COUNT(*) AS n FROM ${TD} WHERE id_ciclo = @c`)).recordset[0].n;
                if (!(d.paso === 'MON39' && d.resultado === 'REPROBADO' && vacio)) {
                    throw error('Este documento es de un ciclo cerrado: queda como registro y no se puede quitar.', 409);
                }
                deshacer = { ciclo, siguiente };
            }
        }
        await pool.request().input('id', sql.Int, d.id_documento).query(`DELETE FROM ${TD} WHERE id_documento = @id`);
        if (d.ruta_privada) borrar(rutaAbsoluta(d.ruta_privada));
        if (deshacer) {
            // El Rhu-39 reprobado era un error: se borra el ciclo nuevo (vacío) y el anterior vuelve a estar autorizado.
            await pool.request().input('n', sql.Int, deshacer.siguiente.id_ciclo).input('a', sql.Int, deshacer.ciclo.id_ciclo).query(`
                DELETE FROM ${TC} WHERE id_ciclo = @n;
                UPDATE ${TC} SET estado = 'AUTORIZADA', fecha_cierre = NULL, motivo_cierre = NULL WHERE id_ciclo = @a;`);
            await marcarCompetencia(pool, d.id_muestreador, d.id_competencia, true,
                `Se quitó el Rhu-39 reprobado del ${dmy(d.fecha_documento)}: la competencia vuelve a estar autorizada (ciclo ${deshacer.ciclo.numero}).`, usuario);
        }
        await reevaluar(pool, d.id_muestreador, usuario, esPasoPersona(d.paso) ? null : d.id_competencia);
        return this.flujo(d.id_muestreador);
    },

    /** El archivo de un documento del flujo: el propio, o el de Contrataciones (subido o generado de lo llenado en ADL One). */
    async archivo(idDoc) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const d = (await pool.request().input('id', sql.Int, Number(idDoc))
            .query(`SELECT ${COLUMNAS_DOC}, d.ruta_privada, d.id_contratacion_documento, d.id_contratacion_formulario
                    FROM ${TD} d WHERE d.id_documento = @id AND d.paso IS NOT NULL`)).recordset[0];
        if (!d) throw error('Documento no encontrado.', 404);
        const nombre = `OI-FoGe-${d.codigo_formulario} ${dmy(d.fecha_documento).replace(/\//g, '-')}`;
        if (d.ruta_privada) {
            const ruta = rutaAbsoluta(d.ruta_privada);
            if (!fs.existsSync(ruta)) throw error('El archivo del documento no está en el servidor.', 404);
            return { ruta, mime: d.tipo_mime || 'application/pdf', nombre: `${nombre}${path.extname(ruta)}` };
        }
        if (d.id_contratacion_documento) {
            const a = await contratacionesService.archivoDocumento(d.id_contratacion, d.id_contratacion_documento);
            return { ruta: a.ruta, mime: a.mime, nombre: `${nombre}${path.extname(a.ruta)}` };
        }
        if (d.id_contratacion_formulario) {
            const f = (await pool.request().input('f', sql.Int, d.id_contratacion_formulario)
                .query('SELECT paso, codigo FROM rhu.contratacion_formulario WHERE id_formulario = @f')).recordset[0];
            if (!f) throw error('El formulario ya no está en Contrataciones.', 404);
            const { datos, fecha } = await contratacionesService.formularioParaPdf(d.id_contratacion, f.codigo, f.paso);
            return { buffer: Buffer.from(await pdfFormulario(f.codigo, datos, { fecha })), mime: 'application/pdf', nombre: `${nombre}.pdf` };
        }
        throw error('El documento no tiene archivo.', 404);
    },

    /**
     * Formularios del flujo que la persona tiene en Contrataciones (por su ficha de muestreador o su RUT): los documentos
     * firmados subidos (la última versión) y los llenados en ADL One sin documento. Con el paso sugerido y si ya se vinculó.
     */
    async candidatosContrataciones(idM) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const m = await muestreador(pool, idM);
        const procesos = await contratacionesDe(pool, m);
        const vinculados = (await pool.request().input('m', sql.Numeric(10, 0), Number(idM)).query(`
            SELECT id_contratacion_documento AS d, id_contratacion_formulario AS f, paso, id_competencia FROM ${TD}
            WHERE id_muestreador = @m AND origen = 'CONTRATACION'`)).recordset;
        const yaHay = new Set((await docsFlujo(pool, idM)).map((d) => d.paso));
        const hayAutorizada = (await ciclosDe(pool, idM)).some((c) => c.estado === 'AUTORIZADA');
        const lista = [];
        for (const p of procesos) {
            const detalle = await contratacionesService.obtener(p.id_contratacion);
            const formularios = detalle.formularios.filter((f) => CODIGOS_FLUJO.includes(f.codigo));
            // Fecha del formulario: la llenada en él; si no, cuándo se completó; si no, cuándo se cargó el archivo (esa
            // no es la fecha en que se hizo: fecha_origen 'CARGA' y la pantalla pide revisarla).
            const fechaDe = (paso, codigo, instancia, respaldo) => {
                const f = formularios.find((x) => x.paso === paso && x.codigo === codigo && x.instancia === instancia);
                if (/^\d{4}-\d{2}-\d{2}/.test(f?.datos?.fecha || '')) return { fecha: f.datos.fecha.slice(0, 10), fecha_origen: 'FORMULARIO' };
                if (f?.fecha_completado) return { fecha: f.fecha_completado.slice(0, 10), fecha_origen: 'COMPLETADO' };
                return { fecha: respaldo ? String(respaldo).slice(0, 10) : null, fecha_origen: respaldo ? 'CARGA' : null };
            };
            let documentos = [];
            try { documentos = await contratacionesService.documentos(p.id_contratacion); } catch { /* sin tabla de documentos */ }
            // Última versión de cada formulario (paso, código, instancia).
            const ultimos = new Map();
            for (const d of documentos.filter((x) => CODIGOS_FLUJO.includes(x.codigo))) {
                const k = `${d.paso}|${d.codigo}|${d.instancia}`;
                if (!ultimos.has(k) || ultimos.get(k).version < d.version) ultimos.set(k, d);
            }
            const agregar = (x) => {
                const destino = destinoSugerido(x.codigo, x.paso_contratacion, yaHay, hayAutorizada);
                const yaVinculado = vinculados.filter((v) => (x.tipo === 'DOCUMENTO' ? v.d === x.id : v.f === x.id));
                lista.push({
                    ...x, id_contratacion: p.id_contratacion, proceso: p.nombre,
                    destinos: pasosDeCodigo(x.codigo), destino_sugerido: destino, persona: esPasoPersona(destino),
                    ya_vinculado: yaVinculado.length > 0, competencias_vinculadas: [...new Set(yaVinculado.map((v) => v.id_competencia).filter(Boolean))],
                });
            };
            for (const d of ultimos.values()) {
                agregar({ clave: `D${d.id_documento}`, tipo: 'DOCUMENTO', id: d.id_documento, codigo: d.codigo, paso_contratacion: d.paso,
                    instancia: d.instancia, ...fechaDe(d.paso, d.codigo, d.instancia, d.fecha_subida), nombre: d.nombre_original || d.archivo });
            }
            // Llenados en ADL One y completos, sin documento subido de ese mismo formulario: se vinculan como PDF generado.
            for (const f of formularios.filter((x) => x.estado === 'COMPLETO' && LLENADO[x.codigo]
                && ![...ultimos.values()].some((d) => d.paso === x.paso && d.codigo === x.codigo && d.instancia === x.instancia))) {
                agregar({ clave: `F${f.id_formulario}`, tipo: 'FORMULARIO', id: f.id_formulario, codigo: f.codigo, paso_contratacion: f.paso,
                    instancia: f.instancia, ...fechaDe(f.paso, f.codigo, f.instancia, f.fecha_completado), nombre: `${f.codigo} (llenado en ADL One)` });
            }
        }
        return lista.sort((a, b) => PASOS_INICIAL.concat(PASOS_MONITOREO).findIndex((p) => p.paso === a.destino_sugerido)
            - PASOS_INICIAL.concat(PASOS_MONITOREO).findIndex((p) => p.paso === b.destino_sugerido) || String(a.fecha).localeCompare(String(b.fecha)));
    },

    /**
     * Vincula formularios de Contrataciones al flujo. items: [{ clave, destino, competencias: [id], fecha_documento?,
     * resultado? }]. Los de la persona van una vez; los demás, a cada competencia elegida. Lo ya vinculado se salta.
     */
    async vincularContrataciones(idM, items, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        if (!Array.isArray(items) || !items.length) throw error('Elija al menos un documento.');
        const candidatos = await this.candidatosContrataciones(idM);
        const vinculados = (await pool.request().input('m', sql.Numeric(10, 0), Number(idM)).query(`
            SELECT id_contratacion_documento AS d, id_contratacion_formulario AS f, paso, id_ciclo FROM ${TD}
            WHERE id_muestreador = @m AND origen = 'CONTRATACION'`)).recordset;
        // Primero se valida todo; después se guarda.
        const planes = items.map((it) => {
            const c = candidatos.find((x) => x.clave === it.clave);
            if (!c) throw error('Uno de los documentos ya no está en Contrataciones. Vuelva a buscar.', 409);
            const destino = it.destino || c.destino_sugerido;
            if (!c.destinos.includes(destino)) throw error(`${c.codigo} no puede ir en ese paso del flujo.`);
            const fecha = it.fecha_documento || c.fecha;
            validarDatos({ paso: destino, fecha_documento: fecha, resultado: it.resultado });
            const comps = esPasoPersona(destino) ? [null] : [...new Set((it.competencias || []).map(Number).filter(Boolean))];
            if (!comps.length) throw error(`Elija la competencia de ${c.codigo} (${pasoPorClave(destino).nombre}).`);
            return { c, destino, fecha, resultado: it.resultado, comps };
        });
        let agregados = 0;
        for (const { c, destino, fecha, resultado, comps } of planes) {
            for (const idComp of comps) {
                const ciclo = idComp ? await cicloParaPaso(pool, idM, idComp, destino, usuario) : null;
                const repetido = vinculados.some((v) => (c.tipo === 'DOCUMENTO' ? v.d === c.id : v.f === c.id) && v.paso === destino
                    && (v.id_ciclo ?? null) === (ciclo?.id_ciclo ?? null));
                if (repetido) continue;
                await insertarDoc(pool, idM, {
                    paso: destino, idComp, idCiclo: ciclo?.id_ciclo, fecha, resultado, nombre: c.nombre, origen: 'CONTRATACION',
                    mime: 'application/pdf', idContratacion: c.id_contratacion,
                    idDocContratacion: c.tipo === 'DOCUMENTO' ? c.id : null, idFormContratacion: c.tipo === 'FORMULARIO' ? c.id : null,
                }, usuario);
                vinculados.push({ d: c.tipo === 'DOCUMENTO' ? c.id : null, f: c.tipo === 'FORMULARIO' ? c.id : null, paso: destino, id_ciclo: ciclo?.id_ciclo ?? null });
                agregados++;
            }
        }
        const cambios = await reevaluar(pool, idM, usuario);
        return { ...(await this.flujo(idM)), agregados, cambios };
    },

    /** Expediente de una competencia: sus documentos en un PDF, ciclo por ciclo en el orden del flujo y luego los monitoreos. */
    async expediente(idM, idComp) {
        const flujo = await this.flujo(idM);
        if (flujo.migracion_pendiente) throw error('Falta ejecutar la migración 2026-12-18-flujo-competencias.sql.', 503);
        const comp = flujo.competencias.find((c) => c.id_competencia === Number(idComp));
        if (!comp) throw error('Competencia no encontrada.', 404);
        const ciclos = [comp.ciclo_actual, ...comp.ciclos_anteriores].filter(Boolean).sort((a, b) => a.numero - b.numero);
        const docs = ciclos.flatMap((k) => [
            ...k.pasos.flatMap((p) => p.documentos),
            ...k.monitoreos.flatMap((mo) => [...mo.rhu35, mo.rhu39].filter(Boolean)),
        ]);
        if (!docs.length) throw error('La competencia todavía no tiene documentos.', 404);
        const salida = await PDFDocument.create();
        const omitidos = [];
        const trabajo = fs.mkdtempSync(path.join(os.tmpdir(), 'exp-comp-'));
        try {
            for (const d of docs) {
                try {
                    const a = await this.archivo(d.id_documento);
                    const buffer = a.buffer || fs.readFileSync(a.ruta);
                    const pdf = await comoPdf(buffer, a.ruta ? path.extname(a.ruta) : '.pdf', trabajo);
                    const paginas = await salida.copyPages(pdf, pdf.getPageIndices());
                    paginas.forEach((pg) => salida.addPage(pg));
                } catch (e) {
                    omitidos.push(`${d.codigo_formulario} del ${dmy(d.fecha_documento)}: ${e.message}`);
                }
            }
        } finally {
            fs.rmSync(trabajo, { recursive: true, force: true });
        }
        if (!salida.getPageCount()) throw error(`No se pudo leer ningún documento. ${omitidos.join(' ')}`, 422);
        if (omitidos.length) logger.warn(`[Competencias] Expediente ${idM}/${idComp}: omitidos ${omitidos.join(' | ')}`);
        const nombre = `Expediente ${comp.nombre_competencia} - ${flujo.muestreador.nombre}`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 150).trim();
        return { buffer: Buffer.from(await salida.save()), nombre: `${nombre}.pdf`, omitidos };
    },

    /** Competencias autorizadas con el monitoreo anual vencido o por vencer (30 días), de todos los muestreadores habilitados. */
    async vencimientos() {
        const pool = await getConnection();
        if (!(await hayTablas(pool))) return { migracion_pendiente: true, lista: [] };
        const ciclos = (await pool.request().query(`
            SELECT k.id_ciclo, k.id_muestreador, k.id_competencia, k.numero, k.estado,
                   CONVERT(VARCHAR(10), k.fecha_inicio, 23) AS fecha_inicio, CONVERT(VARCHAR(10), k.fecha_autorizacion, 23) AS fecha_autorizacion,
                   m.nombre_muestreador, c.nombre_competencia
            FROM ${TC} k
            JOIN mae_muestreador m ON m.id_muestreador = k.id_muestreador AND ISNULL(m.habilitado, 'S') = 'S'
            JOIN mae_competencia c ON c.id_competencia = k.id_competencia
            WHERE k.estado = 'AUTORIZADA'`)).recordset;
        if (!ciclos.length) return { migracion_pendiente: false, lista: [] };
        const docs = (await pool.request().query(`SELECT ${COLUMNAS_DOC} FROM ${TD} d WHERE d.paso IN ('MON35', 'MON39')`)).recordset;
        const fecha = hoy();
        const lista = ciclos.map((k) => {
            const e = estadoCiclo(k, docs.filter((d) => d.id_ciclo === k.id_ciclo), [], fecha);
            return { id_muestreador: Number(k.id_muestreador), nombre_muestreador: k.nombre_muestreador, id_competencia: k.id_competencia,
                nombre_competencia: k.nombre_competencia, vence: e.vence_monitoreo, estado: e.estado_monitoreo };
        }).filter((x) => x.estado === 'VENCIDO' || x.estado === 'POR_VENCER').sort((a, b) => a.vence.localeCompare(b.vence));
        return { migracion_pendiente: false, lista };
    },
};

// ── Carga de documentos escaneados: se separan solos por formulario y por competencia ──────────────────────────────
// Se puede subir el archivo completo de la persona (p. ej. 49 hojas: Rhu-09, 11 y 05 una vez y después un bloque
// Rhu-06 → Rhu-20 → Rhu-06 → Rhu-35 → Rhu-04 por cada competencia). En segundo plano (leer una hoja toma 1-2 s):
//   · cada hoja va al formulario cuyo código trae impreso (o se reconoce por su contenido);
//   · los Rhu-09/11/05 son de la persona; el resto se corta en bloques: cada bloque termina en un Rhu-04 (primer año)
//     o en un Rhu-39 (monitoreo);
//   · la competencia de cada bloque se reconoce por el código del procedimiento escrito en sus hojas (el Rhu-04 dice
//     «Muestreo agua de OI-PoMa-08»), que es el mismo que lleva el nombre de la competencia en el maestro; las que no
//     tienen código, por palabras clave;
//   · la fecha de cada formulario se propone desde la hoja (sin las del encabezado ni la de ingreso a la empresa).
// La persona revisa la propuesta (formulario, competencia, fecha) y la confirma: recién ahí se guarda.

// La carga no vence mientras se lee ni mientras se revisa: se borra al guardarla o al descartarla. Solo como resguardo
// de memoria del servidor, una carga que nadie consulta en 12 horas (p. ej. se cerró el navegador) se suelta.
const SIN_USO_MS = 12 * 60 * 60 * 1000;
const MAX_HOJAS = 150;
const cargas = new Map();
const limpiarVencidas = () => {
    const t = Date.now();
    for (const [k, c] of cargas) if (c.estado !== 'LEYENDO' && c.estado !== 'GUARDANDO' && c.usada + SIN_USO_MS < t) cargas.delete(k);
};
const codigoRhu = (n) => `Rhu-${String(n).padStart(2, '0')}`;
const PERSONA = ['Rhu-09', 'Rhu-11', 'Rhu-05'];
const CIERRA_BLOQUE = ['Rhu-04', 'Rhu-39'];

/**
 * Agrupa hojas leídas ({ codigo: número | null }) en formularios y bloques. Hojas seguidas con el mismo código forman un
 * formulario; los de la persona (Rhu-09/11/05) se juntan aunque vengan separados. Los demás van en bloques que se cierran
 * con un Rhu-04 o un Rhu-39. En cada bloque el primer Rhu-06 es la evaluación práctica y el segundo la de supervisión; el
 * Rhu-35 es del primer año si el bloque es de capacitación y del monitoreo si cierra con un Rhu-39. Pura (se prueba aparte).
 */
export const agruparHojas = (lecturas) => {
    const grupos = [];
    const sinAsignar = [];
    const bloques = [];
    let bloque = null;
    let anterior = null;
    lecturas.forEach((l, i) => {
        const numero = l.codigo ?? l.codigoPorContenido;
        if (numero === null || numero === undefined) { sinAsignar.push({ hoja: i + 1, motivo: 'No se ve el código del formulario' }); anterior = null; return; }
        const codigo = codigoRhu(numero);
        if (!CODIGOS_FLUJO.includes(codigo)) { sinAsignar.push({ hoja: i + 1, motivo: `${codigo} no es del flujo de competencias` }); anterior = null; return; }
        if (PERSONA.includes(codigo)) {
            let g = grupos.find((x) => x.codigo === codigo);
            if (!g) { g = { codigo, hojas: [], bloque: null }; grupos.push(g); }
            g.hojas.push(i + 1);
            anterior = g;
            return;
        }
        if (anterior?.codigo === codigo && anterior.bloque !== null) { anterior.hojas.push(i + 1); return; }
        if (!bloque) { bloque = { bloque: bloques.length + 1, grupos: [] }; bloques.push(bloque); }
        const g = { codigo, hojas: [i + 1], bloque: bloque.bloque };
        grupos.push(g);
        bloque.grupos.push(g);
        anterior = g;
        if (CIERRA_BLOQUE.includes(codigo)) bloque = null;
    });
    // Paso de cada formulario.
    for (const g of grupos.filter((x) => x.bloque === null)) g.paso = pasosDeCodigo(g.codigo)[0];
    const salida = bloques.map((b) => {
        const monitoreo = b.grupos.some((g) => g.codigo === 'Rhu-39') && !b.grupos.some((g) => g.codigo === 'Rhu-04');
        let rhu06 = 0;
        for (const g of b.grupos) {
            if (g.codigo === 'Rhu-06') g.paso = rhu06++ === 0 ? 'RHU06P' : 'RHU06S';
            else if (g.codigo === 'Rhu-35') g.paso = monitoreo ? 'MON35' : 'RHU35';
            else g.paso = pasosDeCodigo(g.codigo)[0];
        }
        return { bloque: b.bloque, tipo: monitoreo ? 'MONITOREO' : 'CAPACITACION', hojas: b.grupos.flatMap((g) => g.hojas) };
    });
    return { grupos, sinAsignar, bloques: salida };
};

// Competencias sin código de procedimiento en su nombre: se reconocen por palabras (sin tildes, en minúsculas).
const PALABRAS_COMPETENCIA = [
    [/\blodos?\b/, /lodo/], [/\bisco\b|6712/, /isco|automatic/], [/flowlink|flow\s*link/, /flowlink/],
    [/seguimientos?\s+ambientales?/, /seguimiento/], [/llenado|emision\s+de\s+documentos/, /llenado/],
];
const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Código de procedimiento en un texto: «OI-PoMa-08», «PoMa 08», «InMa-31»… → 'POMA-08'. */
export const codigosProcedimiento = (textoHoja) => [...sinTildes(textoHoja).matchAll(/\b(poma|inma)\s*[-–_.]?\s*(\d{1,2})\b/g)]
    .map((m) => `${m[1].toUpperCase()}-${m[2].padStart(2, '0')}`);

/**
 * Competencias de un bloque según el texto de sus hojas. `competencias`: [{ id_competencia, nombre_competencia }]. Pesa
 * más lo que dice el Rhu-04 (la actividad autorizada). Devuelve { ids, detectado } (detectado: lo que se leyó).
 */
export const competenciasDelTexto = (textos, competencias, textoAutorizacion = '') => {
    const porCodigo = new Map();
    for (const c of competencias) {
        const m = String(c.nombre_competencia).match(/\b(?:OI-)?(PoMa|InMa)-(\d{1,2})\b/i);
        if (m) porCodigo.set(`${m[1].toUpperCase()}-${m[2].padStart(2, '0')}`, c.id_competencia);
    }
    const contar = (lista) => lista.reduce((acc, k) => acc.set(k, (acc.get(k) || 0) + 1), new Map());
    for (const fuente of [textoAutorizacion, textos.join(' ')]) {
        const encontrados = [...contar(codigosProcedimiento(fuente)).entries()].filter(([k]) => porCodigo.has(k)).sort((a, b) => b[1] - a[1]);
        if (encontrados.length) {
            const ids = fuente === textoAutorizacion ? encontrados.map(([k]) => porCodigo.get(k)) : [porCodigo.get(encontrados[0][0])];
            return { ids: [...new Set(ids)], detectado: (fuente === textoAutorizacion ? encontrados.map(([k]) => k) : [encontrados[0][0]]).map((k) => `OI-${k.replace('POMA', 'PoMa').replace('INMA', 'InMa')}`).join(', ') };
        }
    }
    const texto = sinTildes(`${textoAutorizacion} ${textos.join(' ')}`);
    for (const [patron, enNombre] of PALABRAS_COMPETENCIA) {
        if (!patron.test(texto)) continue;
        const c = competencias.find((x) => enNombre.test(sinTildes(x.nombre_competencia)));
        if (c) return { ids: [c.id_competencia], detectado: c.nombre_competencia };
    }
    return { ids: [], detectado: null };
};

/**
 * Fecha del formulario según su hoja: la primera fecha escrita fuera del encabezado (el 22 % de arriba tiene la vigencia
 * y la revisión del formato) que no sea la de ingreso a la empresa. `palabras`: [{ texto, y }], `alto`: alto de la hoja.
 */
const FECHA_PALABRA = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/;
export const fechaDeHoja = (palabras, alto) => {
    const lista = palabras || [];
    const esFechaPalabra = (i) => !!lista[i] && FECHA_PALABRA.test(String(lista[i].texto));
    const candidatas = [];
    for (let i = 0; i < lista.length; i++) {
        const p = lista[i];
        if (alto && p.y < alto * 0.22) continue;
        const m = String(p.texto).match(FECHA_PALABRA);
        if (!m) continue;
        // La vigencia y la revisión del formato van juntas (dos fechas seguidas), también en hojas apaisadas.
        if (esFechaPalabra(i - 1) || esFechaPalabra(i + 1)) continue;
        const antes = sinTildes(lista.slice(Math.max(0, i - 5), i).map((x) => x.texto).join(' '));
        if (/ingreso|vigencia|revision|version|nacimiento/.test(antes)) continue;
        const [d, mes, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
        if (mes < 1 || mes > 12 || d < 1 || d > 31 || a < 2000 || a > 2100) continue;
        const f = `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (!esFecha(f) || f > hoy()) continue;
        candidatas.push({ f, conEtiqueta: /fecha/.test(antes.split(' ').slice(-3).join(' ')) });
    }
    // La que viene después de «Fecha» manda; si no hay, la primera.
    return (candidatas.find((c) => c.conEtiqueta) || candidatas[0])?.f ?? null;
};

const miniatura = async (buffer, ancho = 220) => {
    const img = await loadImage(buffer);
    const escala = ancho / img.width;
    const lienzo = createCanvas(ancho, Math.round(img.height * escala));
    lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
    return `data:image/jpeg;base64,${lienzo.toBuffer('image/jpeg', 70).toString('base64')}`;
};

const textoDe = (h) => (h.lectura?.palabras || []).map((p) => p.texto).join(' ');

const procesarCarga = async (c, archivos) => {
    try {
        for (const a of archivos) {
            const esPdf = a.mimetype === 'application/pdf';
            const buffers = esPdf ? await paginasPdf(a.buffer) : [a.buffer];
            for (const b of buffers) {
                if (c.hojas.length >= MAX_HOJAS) throw error(`Máximo ${MAX_HOJAS} hojas por carga.`);
                c.hojas.push({ original: b, lectura: null });
            }
        }
        c.total = c.hojas.length;
        for (const h of c.hojas) {
            // Si se descartó a mitad de la lectura, no se sigue gastando el servidor.
            if (c.descartada) return;
            const l = await leerHoja(h.original);
            if (l.enderezada) h.original = l.enderezada;
            // Solo lo que se usa: el código, las palabras (para la competencia y la fecha) y el alto de la hoja.
            h.lectura = { codigo: l.codigo, palabras: l.palabras, alto: l.alto };
            if (h.lectura.codigo == null) {
                const r = await formularioPorContenido(l.palabras, CODIGOS_FLUJO).catch(() => null);
                if (r) h.lectura.codigoPorContenido = Number(r.codigo.replace(/\D/g, ''));
            }
            c.leidas++;
        }
        const { grupos, sinAsignar, bloques } = agruparHojas(c.hojas.map((h) => h.lectura));
        // Fecha propuesta de cada formulario: la de su primera hoja que tenga una.
        for (const g of grupos) {
            g.fecha_sugerida = null;
            for (const n of g.hojas) {
                const h = c.hojas[n - 1];
                g.fecha_sugerida = fechaDeHoja(h.lectura.palabras, h.lectura.alto);
                if (g.fecha_sugerida) break;
            }
        }
        // Competencia de cada bloque (si se eligió una al empezar y no se reconoce nada, esa).
        for (const b of bloques) {
            const suyos = grupos.filter((g) => g.bloque === b.bloque);
            const textos = suyos.flatMap((g) => g.hojas.map((n) => textoDe(c.hojas[n - 1])));
            const autorizacion = suyos.filter((g) => g.codigo === 'Rhu-04').flatMap((g) => g.hojas.map((n) => textoDe(c.hojas[n - 1]))).join(' ');
            const r = competenciasDelTexto(textos, c.competencias, autorizacion);
            b.competencias_sugeridas = r.ids.length ? r.ids : (c.idComp ? [c.idComp] : []);
            b.detectado = r.detectado;
        }
        c.propuesta = { grupos, sinAsignar, bloques };
        c.miniaturas = [];
        for (const h of c.hojas) c.miniaturas.push(await miniatura(h.original));
        // Las palabras ya no hacen falta: se sueltan (datos de la persona en memoria lo mínimo).
        for (const h of c.hojas) h.lectura = { codigo: h.lectura.codigo, codigoPorContenido: h.lectura.codigoPorContenido };
        c.estado = 'REVISION';
        logger.info(`[Competencias] Carga ${c.idM}: ${c.total} hoja(s), ${grupos.length} formulario(s), ${bloques.length} bloque(s), ${sinAsignar.length} sin asignar`);
    } catch (e) {
        c.estado = 'ERROR';
        c.mensaje = e.statusCode && e.statusCode < 500 ? e.message : 'No se pudo leer el archivo. Intente de nuevo.';
        if (!e.statusCode) logger.error('[Competencias] carga escaneada', e);
    }
};

const cargaVigente = (token, idM, usuario) => {
    limpiarVencidas();
    const c = cargas.get(token);
    if (!c || c.idM !== Number(idM)) throw error('La carga ya no existe: se guardó o se descartó.', 404);
    if (c.usuario?.id && Number(c.usuario.id) !== Number(usuario?.id)) throw error('Esta carga es de otro usuario.', 403);
    c.usada = Date.now();
    return c;
};

const resumenCarga = (token, c) => ({ token, id_muestreador: c.idM, nombre_muestreador: c.nombreM, estado: c.estado,
    total: c.total, leidas: c.leidas, mensaje: c.mensaje, creada: c.creada });

const estadoCarga = (c) => ({
    estado: c.estado, total: c.total, leidas: c.leidas, mensaje: c.mensaje, guardados: c.guardados.length, id_competencia: c.idComp,
    propuesta: c.estado === 'REVISION' ? {
        grupos: c.propuesta.grupos, sinAsignar: c.propuesta.sinAsignar, bloques: c.propuesta.bloques,
        hojas: c.hojas.map((h, i) => {
            const n = h.lectura?.codigo ?? h.lectura?.codigoPorContenido;
            return { hoja: i + 1, miniatura: c.miniaturas[i], codigoLeido: n != null ? codigoRhu(n) : null };
        }),
    } : null,
});

Object.assign(competenciaFlujoService, {
    /**
     * Empieza a leer los documentos escaneados (PDF o fotos; puede ser el archivo completo de la persona). id_competencia
     * (opcional): la que se propone para los bloques en que no se reconoce ninguna.
     */
    async iniciarCarga(idM, idComp, archivos, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const m = await muestreador(pool, idM);
        if (!archivos?.length) throw error('Adjunte el PDF escaneado o las fotos.');
        const competencias = (await pool.request().query("SELECT id_competencia, nombre_competencia FROM mae_competencia WHERE activo = 'S'")).recordset;
        limpiarVencidas();
        const token = crypto.randomBytes(16).toString('hex');
        const ahora = Date.now();
        const c = { idM: Number(idM), nombreM: m.nombre_muestreador, idComp: Number(idComp) || null, competencias, usuario: { id: usuario?.id, name: usuario?.name },
            estado: 'LEYENDO', total: 0, leidas: 0, hojas: [], guardados: [], mensaje: null, creada: new Date(ahora).toISOString(), usada: ahora };
        cargas.set(token, c);
        procesarCarga(c, archivos);
        return { token };
    },

    estadoCarga(token, idM, usuario) { return estadoCarga(cargaVigente(token, idM, usuario)); },

    /** Cargas abiertas del usuario (leyendo, por revisar o con error), sin las hojas: para seguirlas en segundo plano. */
    cargasDelUsuario(usuario) {
        limpiarVencidas();
        return [...cargas.entries()]
            .filter(([, c]) => Number(c.usuario?.id) === Number(usuario?.id) && c.estado !== 'LISTO')
            .map(([token, c]) => { c.usada = Date.now(); return resumenCarga(token, c); })
            .sort((a, b) => a.creada.localeCompare(b.creada));
    },

    /** Descarta la carga (al cerrar la revisión sin guardar o al cancelar la lectura). Lo que se esté leyendo se detiene. */
    descartarCarga(token, idM, usuario) {
        const c = cargaVigente(token, idM, usuario);
        if (c.estado === 'GUARDANDO') throw error('La carga se está guardando.', 409);
        c.descartada = true;
        cargas.delete(token);
        return { descartada: true };
    },

    async imagenHoja(token, idM, n, usuario) {
        const c = cargaVigente(token, idM, usuario);
        const h = c.hojas[Number(n) - 1];
        if (!h) throw error('Hoja no encontrada.', 404);
        const img = await loadImage(h.original);
        const escala = Math.min(1, 1200 / img.width);
        const lienzo = createCanvas(Math.round(img.width * escala), Math.round(img.height * escala));
        lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
        return lienzo.toBuffer('image/jpeg', 88);
    },

    /**
     * Guarda la propuesta confirmada. grupos: [{ hojas: [n], paso, fecha_documento, resultado?, competencias?: [id] }]
     * (hojas desde 1). Los de la persona se guardan una vez; los demás, en cada competencia indicada (o `id_competencia`
     * del cuerpo / la elegida al empezar). Primero los de la persona y el primer año; después el monitoreo, así un mismo
     * archivo puede traer la autorización y los monitoreos siguientes.
     */
    async confirmarCarga(token, idM, body = {}, usuario) {
        const pool = await getConnection();
        const c = cargaVigente(token, idM, usuario);
        if (c.estado !== 'REVISION') throw error('La carga no está esperando confirmación.', 409);
        const grupos = Array.isArray(body.grupos) ? body.grupos : [];
        if (!grupos.length) throw error('No hay formularios para guardar.');
        const porDefecto = Number(body.id_competencia) || c.idComp;
        const vistas = new Set();
        for (const g of grupos) {
            validarDatos(g);
            const hojas = [...new Set((g.hojas || []).map(Number))];
            if (!hojas.length) throw error('Un formulario no tiene hojas.');
            for (const n of hojas) {
                if (!Number.isInteger(n) || n < 1 || n > c.total) throw error(`La hoja ${n} no existe.`);
                if (vistas.has(n)) throw error(`La hoja ${n} está en más de un formulario.`);
                vistas.add(n);
            }
            g.hojas = hojas.sort((a, b) => a - b);
            g.comps = esPasoPersona(g.paso) ? [null]
                : [...new Set((Array.isArray(g.competencias) && g.competencias.length ? g.competencias : [porDefecto]).map(Number).filter(Boolean))];
            if (!g.comps.length) throw error(`Elija la competencia de ${pasoPorClave(g.paso).codigo} (${pasoPorClave(g.paso).nombre}).`);
        }
        // Lo del primer año se valida antes de guardar nada (el monitoreo depende de que el primer año se autorice).
        for (const g of grupos.filter((x) => !esPasoPersona(x.paso) && !esPasoMonitoreo(x.paso))) {
            for (const idComp of g.comps) await cicloParaPaso(pool, idM, idComp, g.paso, usuario);
        }
        const orden = (g) => (esPasoPersona(g.paso) ? 0 : esPasoMonitoreo(g.paso) ? 2 : 1);
        c.estado = 'GUARDANDO';
        try {
            let etapa = 0;
            for (const g of [...grupos].sort((a, b) => orden(a) - orden(b) || a.hojas[0] - b.hojas[0])) {
                // Al pasar al monitoreo, primero se autoriza lo que quedó completo.
                if (orden(g) === 2 && etapa < 2) await reevaluar(pool, idM, usuario);
                etapa = orden(g);
                const pdf = await pdfDeImagenes(g.hojas.map((n) => c.hojas[n - 1].original), { tamanoFijo: true });
                const p = pasoPorClave(g.paso);
                for (const idComp of g.comps) {
                    // Si un intento anterior falló a medias, lo ya guardado no se repite.
                    const clave = `${g.hojas.join(',')}|${idComp}`;
                    if (c.hechos?.has(clave)) continue;
                    const ciclo = idComp ? await cicloParaPaso(pool, idM, idComp, g.paso, usuario) : null;
                    const relativa = guardarArchivo(idM, g.paso, { buffer: pdf, extension: '.pdf' });
                    await insertarDoc(pool, idM, { paso: g.paso, idComp, idCiclo: ciclo?.id_ciclo, fecha: g.fecha_documento, resultado: g.resultado,
                        nombre: `${p.codigo} ${p.nombre} (escaneado)`, origen: 'ESCANEO', rutaPrivada: relativa, mime: 'application/pdf' }, usuario);
                    c.guardados.push({ paso: g.paso, hojas: g.hojas.length, id_competencia: idComp });
                    (c.hechos ||= new Set()).add(clave);
                }
            }
            c.estado = 'LISTO';
        } catch (e) {
            c.estado = 'REVISION';
            throw e;
        }
        const cambios = await reevaluar(pool, idM, usuario);
        cargas.delete(token);
        return { ...(await this.flujo(idM)), cambios, guardados: c.guardados.length };
    },
});

export default competenciaFlujoService;
