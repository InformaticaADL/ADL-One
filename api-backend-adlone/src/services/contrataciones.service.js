import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import {
    AREAS_RUTA, areaPorId, formulariosDelPaso, instanciaDe, avance, rutaDocumento, carpetaProceso, CARPETA_PASO,
    PASO_EVALUACION, PASO_MONITOREO, TOTAL_PASOS, PASO_TP, TIPOS_EVALUACION_TP, eligeEvaluacionTp, formulariosRequeridos,
    pasoListo, pasoSiguiente,
} from '../utils/rutaIngreso.js';
import { LLENADO } from './contrataciones.pdf.js';
import { ESQUEMAS, camposDe, confidencialesDeEsquema, faltantesObligatorios } from './formatosRhu/index.js';
import { cifrarCampos, descifrarCampos } from '../utils/cifrado.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';
import { normalizarRut } from '../utils/rut.js';

// Campos confidenciales por formulario (datos personales sensibles): se guardan CIFRADOS en la base y se descifran solo al
// leerlos para la pantalla o el PDF. El nombre del candidato NO se cifra: va aparte en rhu.contratacion (listas, carpeta).
const CONFIDENCIAL = {
    'Rhu-02': ['rut', 'fecha_nacimiento', 'domicilio', 'telefono', 'contacto', 'telefono_contacto', 'banco', 'cuenta', 'afp', 'isapre_nombre', 'remuneracion'],
    'Rhu-14': ['remuneracion', 'cuenta_banco'],
    'Rhu-01': ['rut', 'fecha_nacimiento', 'domicilio', 'sueldo'],
};
// Los formularios con esquema (formatosRhu/Rhu-XX.json) marcan sus campos confidenciales en el propio esquema.
const confidencialesDe = (codigo) => CONFIDENCIAL[codigo] ?? confidencialesDeEsquema(ESQUEMAS[codigo]);

// Gestión de Calidad › Contrataciones: cada candidato recorre la ruta de ingreso y capacitación (11 pasos, ver
// utils/rutaIngreso.js) paso a paso. Cada paso tiene sus formularios OI-FoGe-Rhu; al completarlos, el proceso avanza.
//   · Paso 1 (Rhu-43): inicio de contratación → paso 2; pausa → queda pausado; no continúa → el proceso termina.
//   · Paso 6: basta la capacitación interna (Rhu-05) o la externa (Rhu-18).
//   · Paso 7: se salta si el cargo no tiene evaluación teórica/práctica propia.
//   · Paso 9 (Rhu-06): si no aprueba, vuelve al paso 6 en una ronda nueva.
//   · Paso 10 (Rhu-04): entrega la competencia y el proceso queda en monitoreo (paso 11), un registro por año.
//   · Paso 11: la conclusión del Rhu-35 decide: cumple → el año siguiente; no cumple → vuelve al paso 4 (reentrena).
// Un formulario que todavía no se llena en ADL One (sin diseño en contrataciones.pdf.js) se registra como realizado,
// con su fecha y una observación.

// Apartado propio de contrataciones, capacitaciones y competencias: el esquema «rhu» (migración add_esquema_rhu_contrataciones.sql),
// separado de equipos y de las fichas de Medio Ambiente.
const T = 'rhu.contratacion';
const TF = 'rhu.contratacion_formulario';
const TD = 'rhu.contratacion_documento';
const TE = 'rhu.contratacion_enmienda'; // migración add_rhu_contratacion_enmienda.sql

// Documentos firmados: una carpeta por proceso, ordenada por paso (ver rutaDocumento). Fuera de /uploads —que se sirve
// público— para que solo se entreguen por la API, con sesión y permiso. RHU_ARCHIVOS_PATH permite llevarla a otro disco.
export const RAIZ_ARCHIVOS = process.env.RHU_ARCHIVOS_PATH
    || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'archivos', 'rhu');
/** Donde multer deja el archivo mientras llega; dentro de la misma raíz para moverlo sin copiar. */
export const CARPETA_TEMPORAL = path.join(RAIZ_ARCHIVOS, '_temporal');
const TIPOS_DOCUMENTO = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
export const tiposDocumento = Object.keys(TIPOS_DOCUMENTO);

/** Ruta absoluta de un documento; nunca fuera de la raíz (la ruta viene de la base, pero se revisa igual). */
const rutaAbsoluta = (relativa) => {
    const abs = path.resolve(RAIZ_ARCHIVOS, relativa);
    if (!abs.startsWith(path.resolve(RAIZ_ARCHIVOS) + path.sep)) throw error('Ruta de documento no válida.', 400);
    return abs;
};
const borrarSilencioso = (archivo) => { try { if (archivo) fs.unlinkSync(archivo); } catch { /* ya no está */ } };
const ESTADOS_ABIERTOS = ['EN_CURSO', 'PAUSADO', 'EN_MONITOREO'];
const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const texto = (v, max = 4000) => String(v ?? '').trim().slice(0, max);

const exigirTablas = async (pool) => {
    const r = await pool.request().query(`SELECT OBJECT_ID('${T}', 'U') AS a, OBJECT_ID('${TF}', 'U') AS b, COL_LENGTH('${T}', 'ciclo') AS ciclo`);
    if (!r.recordset[0].a || !r.recordset[0].b || !r.recordset[0].ciclo) throw error('Falta ejecutar la migración add_esquema_rhu_contrataciones.sql.', 503);
};
const exigirDocumentos = async (pool) => {
    await exigirTablas(pool);
    const r = await pool.request().query(`SELECT OBJECT_ID('${TD}', 'U') AS d`);
    if (!r.recordset[0].d) throw error('Falta ejecutar la migración add_rhu_contratacion_documento.sql.', 503);
};

const documentosDe = async (pool, id) => (await pool.request().input('id', sql.Int, Number(id)).query(`
    SELECT d.id_documento, d.paso, d.codigo, d.instancia, d.version, d.nombre_original, d.tipo_mime, d.tamano, d.ruta, d.origen,
           CONVERT(VARCHAR(19), d.fecha_subida, 120) AS fecha_subida, u.nombre_usuario AS subido_por
    FROM ${TD} d LEFT JOIN mae_usuario u ON u.id_usuario = d.id_usuario
    WHERE d.id_contratacion = @id ORDER BY d.paso, d.instancia, d.codigo, d.version`)).recordset;

// Contrataciones NO deja rastro en la auditoría: los datos del candidato son personales y un proceso se puede eliminar
// por completo (la tabla App_Audit_Log es inmutable, no se podría borrar lo que se escribiera). Por eso no se audita nada.
const auditar = () => {};

/**
 * Lo que decide el camino del proceso: la definición de la entrevista (Rhu-43), si aprueba la evaluación (Rhu-06) y si
 * cumple el monitoreo (Rhu-35). Se exige siempre, también cuando el formulario se completa solo con su documento firmado.
 */
const validarDecision = (codigo, d, paso) => {
    if (codigo === 'Rhu-43' && !['INICIO', 'PAUSA', 'NO_CONTINUA'].includes(d.definicion)) throw error('Elija la definición del proceso (punto 5).');
    if (codigo === 'Rhu-06' && paso === PASO_EVALUACION && !['SI', 'NO'].includes(d.aprueba)) throw error('Indique si aprueba la evaluación para capacitación.');
    if (codigo === 'Rhu-35' && paso === PASO_MONITOREO && !['SI', 'NO'].includes(d.cumple)) throw error('Indique la conclusión del monitoreo: si cumple o no.');
};

/** Solo los campos de decisión de un formulario (los demás datos del documento quedan en el papel). */
const decisionDe = (codigo, paso, d = {}) => {
    if (codigo === 'Rhu-43') return { definicion: d.definicion };
    if (codigo === 'Rhu-06' && paso === PASO_EVALUACION) return { aprueba: d.aprueba };
    if (codigo === 'Rhu-35' && paso === PASO_MONITOREO) return { cumple: d.cumple };
    return {};
};

/** Lo que cada formulario necesita para darse por completo. */
const validar = (codigo, d, paso) => {
    if (codigo === 'Rhu-43') {
        if (!texto(d.nombre)) throw error('Indique el nombre del candidato.');
        if (!esFecha(d.fecha)) throw error('Indique la fecha de la entrevista.');
        if (!texto(d.cargo)) throw error('Indique el cargo al que opta.');
        validarDecision(codigo, d, paso);
        if (!texto(d.responsable_nombre)) throw error('Indique el responsable del proceso.');
        return;
    }
    validarDecision(codigo, d, paso);
    if (!LLENADO[codigo] && !esFecha(d.fecha)) throw error('Indique la fecha en que se realizó.');
    const faltan = ESQUEMAS[codigo] ? faltantesObligatorios(ESQUEMAS[codigo], d) : [];
    if (faltan.length) throw error(`Faltan campos obligatorios: ${faltan.join(', ')}.`);
};

/**
 * Que `codigo` sea de los que hay que llenar en el paso en que va el proceso. En el paso 7 (evaluación teórica y/o
 * práctica) solo los de la evaluación elegida, y antes de elegirla, ninguno.
 */
const exigirRequerido = (c, codigo) => {
    const area = areaPorId(c.id_area);
    if (c.paso_actual === PASO_TP && eligeEvaluacionTp(area) && c.evaluacion_tp === null) {
        throw error('Primero elija qué evaluación se hace en este paso: teórica, práctica o ambas.', 409);
    }
    if (!formulariosRequeridos(c.paso_actual, area, c.evaluacion_tp).includes(codigo)) {
        const otraEvaluacion = c.paso_actual === PASO_TP && formulariosDelPaso(PASO_TP, area).includes(codigo);
        throw error(otraEvaluacion
            ? 'Ese formulario no es de la evaluación elegida para este paso. Cambie la elección si también se hará.'
            : 'Ese formulario no corresponde al paso en que va el proceso.', 409);
    }
};

/** Correo vacío → null; con algo, debe tener forma de correo. */
const correoValido = (v) => {
    const correo = texto(v, 150);
    if (!correo) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw error('El correo no es válido.');
    return correo;
};

const cargar = async (pool, id) => {
    const c = (await pool.request().input('id', sql.Int, Number(id)).query(`SELECT * FROM ${T} WHERE id_contratacion = @id`)).recordset[0];
    if (!c) throw error('Proceso de contratación no encontrado.', 404);
    return c;
};

const formulariosDe = async (pool, id) => (await pool.request().input('id', sql.Int, Number(id)).query(`
    SELECT id_formulario, paso, codigo, instancia, datos, estado, CONVERT(VARCHAR(19), fecha_completado, 120) AS fecha_completado,
           CONVERT(VARCHAR(19), fecha_modificacion, 120) AS fecha_modificacion
    FROM ${TF} WHERE id_contratacion = @id ORDER BY paso, instancia, codigo`)).recordset
    .map((f) => {
        let datos;
        try { datos = JSON.parse(f.datos || '{}'); } catch { datos = {}; }
        return { ...f, datos: descifrarCampos(datos, confidencialesDe(f.codigo)) };
    });

// Registro previo (migración add_rhu_contratacion_registro_previo.sql): personal que ya trabajaba en ADL antes de ADL One,
// en cualquier cargo de la ruta, como proceso completo (Competente · en monitoreo) para cargarle sus fichas firmadas.
// Los muestreadores se traen de mae_muestreador; el resto se agrega uno a uno (nombre, RUT, correo).
const AREA_MUESTREADOR = 'gc-contrat-muestreador';
const hayRegistroPrevio = async (pool) => {
    const r = await pool.request().query(`SELECT COL_LENGTH('${T}', 'origen') AS o, COL_LENGTH('${TD}', 'codigo_verificado') AS v`);
    return !!r.recordset[0].o && !!r.recordset[0].v;
};
/** Muestreador operativo: habilitado y no en entrenamiento (como lo marcan «En entrenamiento / Operativo»). */
const OPERATIVO = "ISNULL(m.habilitado, 'S') = 'S' AND ISNULL(m.en_entrenamiento, 'N') = 'N' AND LEN(LTRIM(RTRIM(ISNULL(m.nombre_muestreador, '')))) > 0";
/**
 * Contrataciones › Muestreador Medio Ambiente refleja a los muestreadores operativos: agrega a los que faltan como
 * registro previo (Competente · en monitoreo) y quita los traídos que ya no son operativos, solo si no tienen ningún
 * formulario ni documento (no se pierde nada). Los agregados a mano (sin id_muestreador) no se tocan.
 * Devuelve { agregados, quitados }. Sin la migración, no hace nada.
 */
const sincronizarOperativos = async (pool) => {
    if (!(await hayRegistroPrevio(pool))) return { agregados: 0, quitados: 0 };
    const r = await pool.request().input('a', sql.VarChar(40), AREA_MUESTREADOR).query(`
        DELETE c FROM ${T} c
        WHERE c.id_area = @a AND c.origen = 'REGISTRO_PREVIO' AND c.id_muestreador IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM mae_muestreador m WHERE m.id_muestreador = c.id_muestreador AND ${OPERATIVO})
          AND NOT EXISTS (SELECT 1 FROM ${TF} f WHERE f.id_contratacion = c.id_contratacion)
          AND NOT EXISTS (SELECT 1 FROM ${TD} d WHERE d.id_contratacion = c.id_contratacion);
        INSERT INTO ${T} (id_area, nombre, rut, correo, paso_actual, ronda, ciclo, estado, id_usuario_crea, origen, id_muestreador)
        SELECT @a, LEFT(m.nombre_muestreador, 150), LEFT(m.rut_muestreador, 20), LEFT(m.correo_electronico, 150),
               ${TOTAL_PASOS}, 1, 1, 'EN_MONITOREO', NULL, 'REGISTRO_PREVIO', m.id_muestreador
        FROM mae_muestreador m
        WHERE ${OPERATIVO}
          AND NOT EXISTS (SELECT 1 FROM ${T} c WHERE c.origen = 'REGISTRO_PREVIO' AND c.id_muestreador = m.id_muestreador);`);
    const [quitados = 0, agregados = 0] = r.rowsAffected ?? [];
    if (agregados || quitados) logger.info(`[Contrataciones] Muestreadores operativos: ${agregados} agregado(s), ${quitados} quitado(s)`);
    return { agregados, quitados };
};

const exigirRegistroPrevio = async (pool) => {
    if (!(await hayRegistroPrevio(pool))) throw error('Falta ejecutar la migración add_rhu_contratacion_registro_previo.sql.', 503);
};

const hayEnmiendas = async (pool) => !!(await pool.request().query(`SELECT OBJECT_ID('${TE}', 'U') AS e`)).recordset[0].e;

/** Historial de enmiendas de un proceso (sin los datos anteriores: esos quedan solo en la base, de respaldo). */
const enmiendasDe = async (pool, id) => {
    if (!(await hayEnmiendas(pool))) return [];
    return (await pool.request().input('id', sql.Int, Number(id)).query(`
        SELECT e.id_enmienda, e.id_formulario, e.paso, e.codigo, e.instancia, e.motivo, e.campos,
               CONVERT(VARCHAR(19), e.fecha_enmienda, 120) AS fecha_enmienda, u.nombre_usuario AS enmendado_por
        FROM ${TE} e LEFT JOIN mae_usuario u ON u.id_usuario = e.id_usuario
        WHERE e.id_contratacion = @id ORDER BY e.fecha_enmienda DESC, e.id_enmienda DESC`)).recordset
        .map((e) => ({ ...e, campos: String(e.campos || '').split(',').filter(Boolean) }));
};

/** Claves que cambiaron entre dos versiones del formulario (comparando el valor de cada una). */
const camposCambiados = (antes = {}, despues = {}) => [...new Set([...Object.keys(antes), ...Object.keys(despues)])]
    .filter((k) => JSON.stringify(antes[k] ?? null) !== JSON.stringify(despues[k] ?? null));

const publica = (c) => ({
    id_contratacion: c.id_contratacion,
    id_area: c.id_area,
    cargo: areaPorId(c.id_area)?.cargo ?? c.id_area,
    nombre: c.nombre,
    rut: c.rut,
    correo: c.correo,
    paso_actual: c.paso_actual,
    ronda: c.ronda,
    ciclo: c.ciclo,
    estado: c.estado,
    fecha_creacion: c.fecha_creacion,
    origen: c.origen || 'NUEVO',
    // Paso 7: TEORICA, PRACTICA, AMBAS o null (sin elegir). No viene si la base aún no tiene la columna.
    ...(c.evaluacion_tp !== undefined ? { evaluacion_tp: c.evaluacion_tp } : {}),
    id_muestreador: c.id_muestreador ?? null,
    ...(c.documentos !== undefined ? { documentos: c.documentos } : {}),
});

const contratacionesService = {
    async listar({ area } = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const req = pool.request();
        let filtro = '';
        if (area) { req.input('a', sql.VarChar(40), String(area)); filtro = 'WHERE id_area = @a'; }
        // Los muestreadores operativos aparecen solos. Si falla (dos pantallas a la vez, por ejemplo), la lista se muestra igual.
        if (area === AREA_MUESTREADOR) {
            try { await sincronizarOperativos(pool); } catch (e) { logger.warn(`[Contrataciones] No se pudo sincronizar a los muestreadores operativos: ${e.message}`); }
        }
        // Cuántos formularios tienen documento cargado (para el contador «x de N» de los registros previos).
        const hayDocs = (await pool.request().query(`SELECT OBJECT_ID('${TD}', 'U') AS d`)).recordset[0].d;
        const docs = hayDocs ? `, (SELECT COUNT(DISTINCT CONCAT(d.paso, '|', d.codigo)) FROM ${TD} d WHERE d.id_contratacion = c.id_contratacion) AS documentos` : '';
        const r = await req.query(`SELECT c.*${docs} FROM ${T} c ${filtro}
            ORDER BY CASE estado WHEN 'EN_CURSO' THEN 0 WHEN 'PAUSADO' THEN 0 WHEN 'EN_MONITOREO' THEN 1 ELSE 2 END, fecha_modificacion DESC`);
        return r.recordset.map(publica);
    },

    /**
     * Sincroniza ahora a los muestreadores operativos (lo mismo que pasa solo al abrir la lista). Antes: traía a los habilitados que aún no están: un proceso
     * de registro previo por cada uno (paso 11, Competente · en monitoreo, sin formularios llenados). Se puede llamar
     * más de una vez: no duplica. Solo Gestión de Calidad (o Informática). Devuelve cuántos se agregaron.
     */
    async importarRegistrados(usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        await exigirRegistroPrevio(pool);
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.CONTRAT_PERSONAL))) throw error('No tiene el permiso para traer a los muestreadores registrados (Contrataciones: personal registrado).', 403);
        // Ya no hace falta pulsarlo (la lista se sincroniza sola); queda como «sincronizar ahora».
        const { agregados } = await sincronizarOperativos(pool);
        return { agregados };
    },

    /**
     * Agrega a una persona que ya trabaja en ADL, en cualquier cargo de la ruta, como registro previo: paso 11,
     * Competente · en monitoreo, sin formularios llenados. No duplica: rechaza el mismo RUT (o, sin RUT, el mismo
     * nombre) ya registrado en ese cargo. Solo Gestión de Calidad (o Informática).
     */
    async crearRegistrado(body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        await exigirRegistroPrevio(pool);
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.CONTRAT_PERSONAL))) throw error('No tiene el permiso para agregar personal ya registrado (Contrataciones: personal registrado).', 403);
        const area = areaPorId(body.id_area);
        if (!area) throw error('Elija un cargo válido.');
        const nombre = texto(body.nombre, 150);
        if (!nombre) throw error('Indique el nombre de la persona.');
        const rut = normalizarRut(body.rut);
        const repetido = (await pool.request()
            .input('a', sql.VarChar(40), area.id).input('n', sql.NVarChar(150), nombre).input('rut', sql.VarChar(20), rut)
            .query(`SELECT TOP 1 1 AS x FROM ${T} WHERE id_area = @a AND origen = 'REGISTRO_PREVIO' AND estado <> 'ANULADO'
                    AND ((@rut IS NOT NULL AND REPLACE(REPLACE(rut, '.', ''), ' ', '') = REPLACE(REPLACE(@rut, '.', ''), ' ', ''))
                         OR (@rut IS NULL AND LOWER(LTRIM(RTRIM(nombre))) = LOWER(@n)))`)).recordset.length;
        if (repetido) throw error(`${nombre} ya está registrado en ${area.cargo}.`, 409);
        const r = await pool.request()
            .input('a', sql.VarChar(40), area.id)
            .input('n', sql.NVarChar(150), nombre)
            .input('rut', sql.VarChar(20), rut)
            .input('c', sql.NVarChar(150), correoValido(body.correo))
            .input('u', sql.Numeric(10, 0), Number(usuario.id))
            .query(`INSERT INTO ${T} (id_area, nombre, rut, correo, paso_actual, ronda, ciclo, estado, id_usuario_crea, origen)
                    OUTPUT INSERTED.id_contratacion
                    VALUES (@a, @n, @rut, @c, ${TOTAL_PASOS}, 1, 1, 'EN_MONITOREO', @u, 'REGISTRO_PREVIO')`);
        const id = r.recordset[0].id_contratacion;
        auditar(usuario, 'CREACION', id, `Registro previo: ${nombre} (${area.cargo})`);
        return this.obtener(id);
    },

    /**
     * Formulario digital de un registro previo a partir de su documento en papel: lo que ADL One ya sabe (nombre, RUT,
     * cargo) y las firmas y huellas recortadas del papel. Queda completo en su paso; si ya existía, se le suman las
     * firmas nuevas. Las firmas quedan solo en este formulario (no son la firma registrada de nadie).
     */
    async registrarDigital(id, paso, codigo, firmas = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        if (c.origen !== 'REGISTRO_PREVIO') throw error('Solo los registros previos se pasan a digital desde el papel.', 409);
        const area = areaPorId(c.id_area);
        const n = Number(paso);
        if (!formulariosDelPaso(n, area).includes(codigo)) throw error('Ese formulario no corresponde a ese paso para este cargo.');
        const previos = (await formulariosDe(pool, id)).filter((f) => f.paso === n && f.codigo === codigo);
        const instancia = previos.length ? Math.max(...previos.map((f) => f.instancia)) : instanciaDe(c, n);
        const anterior = previos.find((f) => f.instancia === instancia)?.datos ?? {};
        const fuentes = { nombre: c.nombre, rut: c.rut || '', cargo: area?.cargo || '' };
        const prellenado = {};
        for (const campo of camposDe(ESQUEMAS[codigo])) {
            if (fuentes[campo.prellenar]) prellenado[campo.clave] = fuentes[campo.prellenar];
        }
        const datos = { ...prellenado, ...anterior, ...firmas };
        const json = JSON.stringify(cifrarCampos(datos, confidencialesDe(codigo)));
        if (json.length > 2_000_000) throw error('El formulario es demasiado grande (revise las firmas).');
        await pool.request()
            .input('id', sql.Int, c.id_contratacion).input('p', sql.Int, n).input('cod', sql.VarChar(20), codigo).input('i', sql.Int, instancia)
            .input('d', sql.NVarChar(sql.MAX), json)
            .query(`
                MERGE ${TF} AS t
                USING (SELECT @id AS id_contratacion, @p AS paso, @cod AS codigo, @i AS instancia) AS s
                  ON t.id_contratacion = s.id_contratacion AND t.paso = s.paso AND t.codigo = s.codigo AND t.instancia = s.instancia
                WHEN MATCHED THEN UPDATE SET datos = @d, fecha_modificacion = GETDATE()
                WHEN NOT MATCHED THEN INSERT (id_contratacion, paso, codigo, instancia, datos, estado, id_usuario, fecha_completado)
                    VALUES (@id, @p, @cod, @i, @d, 'COMPLETO', NULL, GETDATE());`);
        return Object.keys(firmas);
    },

    /**
     * Registro previo (persona que ya trabajaba): llenar a mano un formulario de su ruta, además de poder subir su documento
     * firmado. Se guarda en el paso indicado como borrador o completo; el proceso NO cambia de paso ni de estado (ya está
     * en monitoreo). Un formulario ya completo no se reescribe aquí: se corrige con «Enmendar».
     */
    async llenarPrevio(id, paso, codigo, datos = {}, completar = false, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        if (c.origen !== 'REGISTRO_PREVIO') throw error('Solo en un registro previo se llenan formularios de pasos anteriores.', 409);
        if (c.estado === 'ANULADO') throw error('El proceso está anulado: no se puede modificar.', 409);
        if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw error('Datos del formulario no válidos.');
        const area = areaPorId(c.id_area);
        const n = Number(paso);
        if (!Number.isInteger(n) || !formulariosDelPaso(n, area).includes(codigo)) throw error('Ese formulario no corresponde a ese paso para este cargo.');
        const previos = (await formulariosDe(pool, id)).filter((f) => f.paso === n && f.codigo === codigo);
        const instancia = previos.length ? Math.max(...previos.map((f) => f.instancia)) : instanciaDe(c, n);
        const actual = previos.find((f) => f.instancia === instancia);
        if (actual?.estado === 'COMPLETO') throw error('Este formulario ya está completo: para corregirlo use «Enmendar».', 409);
        if (completar) validar(codigo, datos, n);
        const estado = completar ? 'COMPLETO' : 'BORRADOR';
        const json = JSON.stringify(cifrarCampos(datos, confidencialesDe(codigo)));
        if (json.length > 2_000_000) throw error('El formulario es demasiado grande (revise la firma).');
        await pool.request()
            .input('id', sql.Int, c.id_contratacion).input('p', sql.Int, n).input('cod', sql.VarChar(20), codigo).input('i', sql.Int, instancia)
            .input('d', sql.NVarChar(sql.MAX), json).input('e', sql.VarChar(20), estado)
            .input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
            .query(`
                MERGE ${TF} AS t
                USING (SELECT @id AS id_contratacion, @p AS paso, @cod AS codigo, @i AS instancia) AS s
                  ON t.id_contratacion = s.id_contratacion AND t.paso = s.paso AND t.codigo = s.codigo AND t.instancia = s.instancia
                WHEN MATCHED THEN UPDATE SET datos = @d, estado = @e, id_usuario = @u, fecha_modificacion = GETDATE(),
                    fecha_completado = CASE WHEN @e = 'COMPLETO' THEN GETDATE() ELSE NULL END
                WHEN NOT MATCHED THEN INSERT (id_contratacion, paso, codigo, instancia, datos, estado, id_usuario, fecha_completado)
                    VALUES (@id, @p, @cod, @i, @d, @e, @u, CASE WHEN @e = 'COMPLETO' THEN GETDATE() ELSE NULL END);`);
        if (completar) auditar(usuario, 'EDICION', c.id_contratacion, `${c.nombre}: ${codigo} (paso ${n}) llenado a mano en el registro previo`);
        return this.obtener(id);
    },

    async obtener(id) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        const area = areaPorId(c.id_area);
        return {
            ...publica(c),
            formularios: await formulariosDe(pool, id),
            // Formularios del paso en que va (los que se llenan ahora).
            // En el paso 7, solo los de la evaluación elegida (teórica, práctica o ambas).
            pendientes: formulariosRequeridos(c.paso_actual, area, c.evaluacion_tp),
            enmiendas: await enmiendasDe(pool, id),
        };
    },

    /**
     * Enmienda un formulario YA COMPLETO que tiene un error. Solo Gestión de Calidad (o Informática, por soporte), con
     * un motivo obligatorio. El formulario se actualiza y sigue completo (no cambia su fecha de completado ni el paso en
     * que va el proceso); en rhu.contratacion_enmienda queda quién, cuándo, por qué, qué cambió y cómo estaba antes.
     */
    async enmendar(id, idFormulario, datos = {}, motivo, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        if (!(await hayEnmiendas(pool))) throw error('Falta ejecutar la migración add_rhu_contratacion_enmienda.sql.', 503);
        if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.CONTRAT_ENMENDAR))) throw error('No tiene el permiso para enmendar un formulario completado (Contrataciones: enmendar).', 403);
        const porque = texto(motivo, 1000);
        if (porque.length < 10) throw error('Escriba el motivo de la enmienda (al menos 10 caracteres).');
        if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw error('Datos del formulario no válidos.');

        const c = await cargar(pool, id);
        if (c.estado === 'ANULADO') throw error('El proceso está anulado: sus formularios no se pueden enmendar.', 409);
        const f = (await formulariosDe(pool, id)).find((x) => x.id_formulario === Number(idFormulario));
        if (!f) throw error('Formulario no encontrado en este proceso.', 404);
        if (f.estado !== 'COMPLETO') throw error('Solo se enmiendan formularios completados; este todavía se puede editar como borrador.', 409);

        // Las mismas reglas de un formulario completo: una enmienda no puede dejar vacío lo obligatorio.
        validar(f.codigo, datos, f.paso);
        const campos = camposCambiados(f.datos, datos);
        if (!campos.length) throw error('No hay cambios que enmendar.');

        const confidenciales = confidencialesDe(f.codigo);
        const nuevo = JSON.stringify(cifrarCampos(datos, confidenciales));
        if (nuevo.length > 2_000_000) throw error('El formulario es demasiado grande (revise la firma).');
        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            await new sql.Request(tx)
                .input('f', sql.Int, f.id_formulario).input('d', sql.NVarChar(sql.MAX), nuevo)
                .query(`UPDATE ${TF} SET datos = @d, fecha_modificacion = GETDATE() WHERE id_formulario = @f AND estado = 'COMPLETO'`);
            await new sql.Request(tx)
                .input('id', sql.Int, c.id_contratacion).input('f', sql.Int, f.id_formulario).input('p', sql.Int, f.paso)
                .input('cod', sql.VarChar(20), f.codigo).input('i', sql.Int, f.instancia).input('m', sql.NVarChar(1000), porque)
                .input('campos', sql.NVarChar(1000), campos.join(',').slice(0, 1000))
                .input('antes', sql.NVarChar(sql.MAX), JSON.stringify(cifrarCampos(f.datos, confidenciales)))
                .input('u', sql.Numeric(10, 0), Number(usuario.id))
                .query(`INSERT INTO ${TE} (id_contratacion, id_formulario, paso, codigo, instancia, motivo, campos, datos_anteriores, id_usuario)
                        VALUES (@id, @f, @p, @cod, @i, @m, @campos, @antes, @u)`);
            await tx.commit();
        } catch (e) {
            await tx.rollback().catch(() => {});
            throw e;
        }
        return this.obtener(id);
    },

    async crear(body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const area = areaPorId(body.id_area);
        if (!area) throw error('Elija un cargo válido.');
        const nombre = texto(body.nombre, 150);
        if (!nombre) throw error('Indique el nombre del candidato.');
        const r = await pool.request()
            .input('a', sql.VarChar(40), area.id)
            .input('n', sql.NVarChar(150), nombre)
            .input('rut', sql.VarChar(20), normalizarRut(body.rut))
            .input('c', sql.NVarChar(150), correoValido(body.correo))
            .input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
            .query(`INSERT INTO ${T} (id_area, nombre, rut, correo, id_usuario_crea) OUTPUT INSERTED.id_contratacion VALUES (@a, @n, @rut, @c, @u)`);
        const id = r.recordset[0].id_contratacion;
        auditar(usuario, 'CREACION', id, `Nuevo proceso de contratación: ${nombre} (${area.cargo})`);
        return this.obtener(id);
    },

    /**
     * Paso 7: qué evaluación se hace (TEORICA, PRACTICA o AMBAS); desde ahí solo se piden esos formularios. Se puede
     * cambiar mientras el proceso esté en el paso 7. Si con la elección ya están completos los que corresponden, el paso
     * se cierra y el proceso sigue al 8.
     */
    async elegirEvaluacionTp(id, tipo) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        if (c.evaluacion_tp === undefined) throw error('Falta ejecutar la migración add_rhu_contratacion_evaluacion_tp.sql.', 503);
        if (!TIPOS_EVALUACION_TP.includes(tipo)) throw error('Elija teórica, práctica o ambas.');
        if (!ESTADOS_ABIERTOS.includes(c.estado)) throw error('El proceso ya terminó: no se puede modificar.', 409);
        const area = areaPorId(c.id_area);
        if (c.paso_actual !== PASO_TP) throw error('La evaluación se elige cuando el proceso está en el paso 7.', 409);
        if (!eligeEvaluacionTp(area)) throw error('Este cargo no tiene evaluaciones teóricas y prácticas para elegir.', 409);
        const listo = pasoListo(PASO_TP, area, instanciaDe(c, PASO_TP), await formulariosDe(pool, id), tipo);
        await pool.request()
            .input('id', sql.Int, c.id_contratacion).input('t', sql.VarChar(10), tipo)
            .input('p', sql.Int, listo ? pasoSiguiente(PASO_TP, area) : PASO_TP)
            .query(`UPDATE ${T} SET evaluacion_tp = @t, paso_actual = @p, fecha_modificacion = GETDATE() WHERE id_contratacion = @id`);
        return this.obtener(id);
    },

    /**
     * Datos básicos de la persona (nombre, RUT y correo): para completarlos o corregirlos. El RUT se revisa con su dígito
     * verificador. Los formularios que ya se llenaron no cambian; los que se llenen desde ahora usan los datos nuevos.
     */
    async actualizarDatos(id, body = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        if (c.estado === 'ANULADO') throw error('El proceso está anulado: sus datos no se pueden cambiar.', 409);
        const nombre = texto(body.nombre, 150);
        if (!nombre) throw error('Indique el nombre.');
        const rut = normalizarRut(body.rut);
        const correo = correoValido(body.correo);
        if (rut) {
            const otro = (await pool.request()
                .input('id', sql.Int, c.id_contratacion).input('a', sql.VarChar(40), c.id_area).input('rut', sql.VarChar(20), rut)
                .query(`SELECT TOP 1 nombre FROM ${T} WHERE id_area = @a AND id_contratacion <> @id
                        AND REPLACE(REPLACE(REPLACE(UPPER(rut), '.', ''), '-', ''), ' ', '') = REPLACE(REPLACE(@rut, '.', ''), '-', '')`)).recordset[0];
            if (otro) throw error(`Ese RUT ya está en este cargo, en el proceso de ${otro.nombre}.`, 409);
        }
        await pool.request()
            .input('id', sql.Int, c.id_contratacion).input('n', sql.NVarChar(150), nombre)
            .input('rut', sql.VarChar(20), rut).input('c', sql.NVarChar(150), correo)
            .query(`UPDATE ${T} SET nombre = @n, rut = @rut, correo = @c, fecha_modificacion = GETDATE() WHERE id_contratacion = @id`);
        return this.obtener(id);
    },

    /** Guarda lo llenado de un formulario del paso actual sin darlo por completo. */
    async guardar(id, codigo, datos = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        if (!ESTADOS_ABIERTOS.includes(c.estado)) throw error('El proceso ya terminó: no se puede modificar.', 409);
        exigirRequerido(c, codigo);
        await this._escribir(pool, c, codigo, datos, 'BORRADOR', usuario);
        return this.obtener(id);
    },

    /** Que `codigo` se pueda completar ahora: proceso abierto, formulario del paso en que va y en su orden. */
    async _exigirCompletable(pool, c, codigo) {
        if (!ESTADOS_ABIERTOS.includes(c.estado)) throw error('El proceso ya terminó: no se puede modificar.', 409);
        exigirRequerido(c, codigo);
        if (c.estado === 'PAUSADO' && codigo !== 'Rhu-43') throw error('El proceso está pausado en la entrevista.', 409);
        // En orden: el Rhu-07 (antecedentes) va después de la evaluación de capacitación de esta ronda.
        if (codigo === 'Rhu-07') {
            const r06 = (await formulariosDe(pool, c.id_contratacion)).find((f) => f.paso === PASO_EVALUACION && f.codigo === 'Rhu-06' && f.instancia === c.ronda);
            if (r06?.estado !== 'COMPLETO') throw error('Primero complete la evaluación de capacitación (Rhu-06).', 409);
        }
    },

    /**
     * Antes de recibir el documento firmado que completa un formulario: que se pueda completar y que venga su decisión.
     * Devuelve el paso en que va (donde se guarda el documento).
     */
    async revisarCompletablePorDocumento(id, codigo, decision = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        await this._exigirCompletable(pool, c, codigo);
        validarDecision(codigo, decisionDe(codigo, c.paso_actual, decision), c.paso_actual);
        return { paso: c.paso_actual };
    },

    /**
     * Completa un formulario del paso actual con su documento firmado ya subido, sin llenarlo en ADL One: queda con lo
     * que ADL One ya sabe (nombre, RUT, cargo), lo que hubiera en borrador, la decisión y la marca `por_documento`.
     */
    async completarPorDocumento(id, codigo, decision = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        const area = areaPorId(c.id_area);
        const borrador = (await formulariosDe(pool, id))
            .find((f) => f.paso === c.paso_actual && f.codigo === codigo && f.instancia === instanciaDe(c, c.paso_actual))?.datos ?? {};
        const fuentes = { nombre: c.nombre, rut: c.rut || '', cargo: area?.cargo || '' };
        const prellenado = {};
        for (const campo of camposDe(ESQUEMAS[codigo])) {
            if (fuentes[campo.prellenar]) prellenado[campo.clave] = fuentes[campo.prellenar];
        }
        if (codigo === 'Rhu-43') Object.assign(prellenado, { nombre: c.nombre, cargo: fuentes.cargo }); // sin esquema: formulario propio
        const datos = { ...prellenado, ...borrador, ...decisionDe(codigo, c.paso_actual, decision), por_documento: true };
        return this.completar(id, codigo, datos, usuario, { porDocumento: true });
    },

    /**
     * Completa un formulario del paso actual y, si con él se cierra el paso, avanza el proceso. `porDocumento`: se
     * completó con su documento firmado, así que solo se exige la decisión (el resto de los datos está en el papel).
     */
    async completar(id, codigo, datos = {}, usuario, { porDocumento = false } = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        await this._exigirCompletable(pool, c, codigo);
        const area = areaPorId(c.id_area);
        if (porDocumento) validarDecision(codigo, datos, c.paso_actual);
        else validar(codigo, datos, c.paso_actual);
        await this._escribir(pool, c, codigo, datos, 'COMPLETO', usuario);

        // Qué pasa con el proceso (regla en utils/rutaIngreso.js).
        const { paso, estado, ronda, ciclo } = avance(c, area, codigo, datos, await formulariosDe(pool, id));
        await pool.request()
            .input('id', sql.Int, Number(id)).input('p', sql.Int, paso).input('e', sql.VarChar(20), estado)
            .input('r', sql.Int, ronda).input('ci', sql.Int, ciclo)
            .query(`UPDATE ${T} SET paso_actual = @p, estado = @e, ronda = @r, ciclo = @ci, fecha_modificacion = GETDATE() WHERE id_contratacion = @id`);
        auditar(usuario, 'EDICION', Number(id), `${c.nombre}: ${codigo} completo · paso ${paso} · ${estado}`);
        return this.obtener(id);
    },

    async _escribir(pool, c, codigo, datos, estado, usuario) {
        const paso = c.paso_actual;
        const instancia = instanciaDe(c, paso);
        // Los campos confidenciales se guardan cifrados; el resto, normal.
        const json = JSON.stringify(cifrarCampos(datos ?? {}, confidencialesDe(codigo)));
        if (json.length > 2_000_000) throw error('El formulario es demasiado grande (revise la firma).');
        await pool.request()
            .input('id', sql.Int, c.id_contratacion).input('p', sql.Int, paso).input('cod', sql.VarChar(20), codigo).input('i', sql.Int, instancia)
            .input('d', sql.NVarChar(sql.MAX), json).input('e', sql.VarChar(20), estado)
            .input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
            .query(`
                MERGE ${TF} AS t
                USING (SELECT @id AS id_contratacion, @p AS paso, @cod AS codigo, @i AS instancia) AS s
                  ON t.id_contratacion = s.id_contratacion AND t.paso = s.paso AND t.codigo = s.codigo AND t.instancia = s.instancia
                WHEN MATCHED THEN UPDATE SET datos = @d, estado = @e, id_usuario = @u, fecha_modificacion = GETDATE(),
                    fecha_completado = CASE WHEN @e = 'COMPLETO' THEN GETDATE() ELSE NULL END
                WHEN NOT MATCHED THEN INSERT (id_contratacion, paso, codigo, instancia, datos, estado, id_usuario, fecha_completado)
                    VALUES (@id, @p, @cod, @i, @d, @e, @u, CASE WHEN @e = 'COMPLETO' THEN GETDATE() ELSE NULL END);`);
    },

    /**
     * Datos guardados de un formulario para su PDF (el de ese paso, si se indica, en su último registro) y cuándo se
     * completó, para mostrarlo sobre la versión del formato que regía ese día.
     */
    async formularioParaPdf(id, codigo, paso) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = (await formulariosDe(pool, id)).filter((x) => x.codigo === codigo && (!paso || x.paso === Number(paso))).at(-1);
        return { datos: f?.datos ?? {}, fecha: f?.estado === 'COMPLETO' ? f.fecha_completado : null };
    },

    /**
     * Elimina un proceso por completo, sin dejar rastro: sus documentos (tabla y carpeta), sus formularios, el proceso y
     * los registros de auditoría de ese proceso (su creación y cada formulario completado). No se notifica a nadie ni se
     * registra la eliminación. No se puede deshacer.
     */
    async eliminar(id) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const c = await cargar(pool, id);
        const hayDocs = (await pool.request().query(`SELECT OBJECT_ID('${TD}', 'U') AS d`)).recordset[0].d;
        const conEnmiendas = await hayEnmiendas(pool);
        // Solo tablas del esquema rhu: Contrataciones no escribe en la auditoría, así que no hay nada que borrar allí.
        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            const req = () => new sql.Request(tx).input('id', sql.Int, c.id_contratacion);
            // Las enmiendas primero: apuntan a los formularios.
            if (conEnmiendas) await req().query(`DELETE FROM ${TE} WHERE id_contratacion = @id`);
            if (hayDocs) await req().query(`DELETE FROM ${TD} WHERE id_contratacion = @id`);
            await req().query(`DELETE FROM ${TF} WHERE id_contratacion = @id`);
            await req().query(`DELETE FROM ${T} WHERE id_contratacion = @id`);
            await tx.commit();
        } catch (e) {
            await tx.rollback().catch(() => {});
            throw e;
        }
        // La carpeta del proceso con sus documentos firmados.
        const carpeta = rutaAbsoluta(carpetaProceso(c.id_contratacion));
        fs.rmSync(carpeta, { recursive: true, force: true });
        return { id_contratacion: c.id_contratacion };
    },

    // ── Documentos firmados (carpeta por proceso) ──────────────────────────────────────────────────────────────────

    /** Documentos subidos de un proceso, por paso; sin la ruta en disco. */
    async documentos(id) {
        const pool = await getConnection();
        await exigirDocumentos(pool);
        await cargar(pool, id);
        return (await documentosDe(pool, id)).map(({ ruta, ...d }) => ({ ...d, archivo: ruta.split('/').pop() }));
    },

    /**
     * Guarda el documento firmado de un formulario en la carpeta del proceso. `archivo`: el que dejó multer en la carpeta
     * temporal ({ path, originalname, mimetype, size }). Va al paso indicado, si ya se llegó a él, en la ronda o año en que
     * se llenó; si ya había uno, queda como versión nueva (no se sobrescribe).
     */
    async subirDocumento(id, paso, codigo, archivo, usuario, { origen = 'SUBIDO', verificado = false } = {}) {
        try {
            const pool = await getConnection();
            await exigirDocumentos(pool);
            const c = await cargar(pool, id);
            const area = areaPorId(c.id_area);
            const n = Number(paso);
            if (!Number.isInteger(n) || n < 1 || n > TOTAL_PASOS) throw error('Paso no válido.');
            if (!formulariosDelPaso(n, area).includes(codigo)) throw error('Ese formulario no corresponde a ese paso para este cargo.');
            if (!archivo) throw error('Adjunte el documento (PDF o imagen).');
            const ext = TIPOS_DOCUMENTO[archivo.mimetype];
            if (!ext) throw error('Formato no permitido: adjunte un PDF, JPG o PNG.');

            const formularios = (await formulariosDe(pool, id)).filter((f) => f.paso === n && f.codigo === codigo);
            // Instancia: la vigente si es el paso en que va; si es un paso anterior, la última en que se llenó.
            let instancia;
            if (n === c.paso_actual) instancia = instanciaDe(c, n);
            else if (formularios.length) instancia = Math.max(...formularios.map((f) => f.instancia));
            else if (n < c.paso_actual) instancia = instanciaDe(c, n);
            else throw error('El proceso todavía no llega a ese paso.', 409);

            const r = await pool.request()
                .input('id', sql.Int, c.id_contratacion).input('p', sql.Int, n).input('cod', sql.VarChar(20), codigo).input('i', sql.Int, instancia)
                .query(`SELECT ISNULL(MAX(version), 0) + 1 AS v FROM ${TD} WHERE id_contratacion = @id AND paso = @p AND codigo = @cod AND instancia = @i`);
            const version = r.recordset[0].v;
            const relativa = rutaDocumento({ id: c.id_contratacion, paso: n, instancia, codigo, version, ext });
            const destino = rutaAbsoluta(relativa);
            if (fs.existsSync(destino)) throw error('Ya existe un documento con esa versión; vuelva a intentarlo.', 409);
            fs.mkdirSync(path.dirname(destino), { recursive: true });
            fs.renameSync(archivo.path, destino);
            // Origen del documento (subido, escaneado con el celular o carga por código), si la migración ya está.
            const conOrigen = await hayRegistroPrevio(pool);
            try {
                await pool.request()
                    .input('id', sql.Int, c.id_contratacion).input('p', sql.Int, n).input('cod', sql.VarChar(20), codigo)
                    .input('i', sql.Int, instancia).input('v', sql.Int, version).input('ruta', sql.NVarChar(400), relativa)
                    .input('nom', sql.NVarChar(255), texto(archivo.originalname, 255) || null).input('mime', sql.VarChar(100), archivo.mimetype)
                    .input('tam', sql.BigInt, archivo.size).input('u', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
                    .input('o', sql.VarChar(10), ['SUBIDO', 'ESCANEO', 'CARGA'].includes(origen) ? origen : 'SUBIDO').input('cv', sql.Bit, verificado ? 1 : 0)
                    .query(`INSERT INTO ${TD} (id_contratacion, paso, codigo, instancia, version, ruta, nombre_original, tipo_mime, tamano, id_usuario${conOrigen ? ', origen, codigo_verificado' : ''})
                            VALUES (@id, @p, @cod, @i, @v, @ruta, @nom, @mime, @tam, @u${conOrigen ? ', @o, @cv' : ''})`);
            } catch (e) {
                borrarSilencioso(destino); // sin registro en la base, el archivo no debe quedar suelto
                throw e;
            }
            auditar(usuario, 'CREACION', c.id_contratacion, `${c.nombre}: documento ${codigo} del paso ${n} (versión ${version})`);
            return this.documentos(id);
        } finally {
            borrarSilencioso(archivo?.path && fs.existsSync(archivo.path) ? archivo.path : null);
        }
    },

    /**
     * Elimina un documento subido o escaneado por error (registro y archivo), para volver a subirlo o escanearlo. No toca
     * las otras versiones ni el formulario llenado en ADL One. En un proceso anulado no se puede, igual que subir.
     */
    async eliminarDocumento(id, idDocumento) {
        const pool = await getConnection();
        await exigirDocumentos(pool);
        const c = await cargar(pool, id);
        if (c.estado === 'ANULADO') throw error('El proceso está anulado: sus documentos no se pueden modificar.', 409);
        const d = (await documentosDe(pool, id)).find((x) => x.id_documento === Number(idDocumento));
        if (!d) throw error('Documento no encontrado.', 404);
        // Primero el registro: si borrar el archivo fallara, queda un archivo suelto, nunca un registro sin archivo.
        await pool.request()
            .input('id', sql.Int, c.id_contratacion).input('doc', sql.Int, d.id_documento)
            .query(`DELETE FROM ${TD} WHERE id_documento = @doc AND id_contratacion = @id`);
        borrarSilencioso(rutaAbsoluta(d.ruta));
        return this.documentos(id);
    },

    /** Un documento para verlo o descargarlo: su ruta en disco y un nombre legible. */
    async archivoDocumento(id, idDocumento) {
        const pool = await getConnection();
        await exigirDocumentos(pool);
        const d = (await documentosDe(pool, id)).find((x) => x.id_documento === Number(idDocumento));
        if (!d) throw error('Documento no encontrado.', 404);
        const ruta = rutaAbsoluta(d.ruta);
        if (!fs.existsSync(ruta)) throw error('El archivo del documento no está en el servidor.', 404);
        return { ruta, mime: d.tipo_mime, nombre: `OI-FoGe-${d.ruta.split('/').pop()}` };
    },

    /**
     * Expediente completo de un proceso para el ZIP: cada documento subido con su ruta dentro de la carpeta del proceso
     * (01-entrevista/Rhu-43.pdf…) y los formularios que se llenan en ADL One, ya completos, para generarlos en PDF.
     */
    async expediente(id) {
        const pool = await getConnection();
        await exigirDocumentos(pool);
        const c = await cargar(pool, id);
        const prefijo = `${carpetaProceso(c.id_contratacion)}/`;
        const documentos = (await documentosDe(pool, id)).map((d) => ({
            nombre: d.ruta.startsWith(prefijo) ? d.ruta.slice(prefijo.length) : d.ruta.split('/').pop(),
            ruta: rutaAbsoluta(d.ruta),
            fecha: d.fecha_subida ? new Date(d.fecha_subida.replace(' ', 'T')) : new Date(),
        })).filter((d) => fs.existsSync(d.ruta));
        const generados = (await formulariosDe(pool, id))
            .filter((f) => f.estado === 'COMPLETO' && LLENADO[f.codigo])
            .map((f) => ({ codigo: f.codigo, datos: f.datos, fecha: f.fecha_completado, nombre: `${CARPETA_PASO[f.paso]}/${f.codigo} (llenado en ADL One).pdf` }));
        // El nombre del candidato va solo en el nombre del ZIP que se descarga, no en el servidor.
        const nombreZip = `${String(c.id_contratacion).padStart(6, '0')} - ${c.nombre}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
        return { documentos, generados, nombreZip };
    },

    /**
     * Fichas registradas de un formulario Rhu en todos los procesos (para «Fichas registradas» en Fichas): quién, cargo,
     * paso, ronda/año, estado y fecha, y el último documento subido si lo hay. Sin los datos llenados (datos personales).
     */
    async registrosFormulario(codigo) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const r = await pool.request().input('cod', sql.VarChar(20), codigo).query(`
            SELECT f.id_contratacion, c.nombre, c.id_area, f.paso, f.instancia, f.estado,
                   CONVERT(VARCHAR(19), f.fecha_completado, 120) AS fecha_completado,
                   CONVERT(VARCHAR(19), f.fecha_modificacion, 120) AS fecha_modificacion
            FROM ${TF} f JOIN ${T} c ON c.id_contratacion = f.id_contratacion
            WHERE f.codigo = @cod AND c.estado <> 'ANULADO'
            ORDER BY f.fecha_modificacion DESC`);
        let docs = [];
        const hayDocs = (await pool.request().query(`SELECT OBJECT_ID('${TD}', 'U') AS d`)).recordset[0].d;
        if (hayDocs) {
            docs = (await pool.request().input('cod', sql.VarChar(20), codigo).query(`
                SELECT id_documento, id_contratacion, paso, instancia, version FROM ${TD} WHERE codigo = @cod`)).recordset;
        }
        return r.recordset.map((f) => {
            const delRegistro = docs.filter((d) => d.id_contratacion === f.id_contratacion && d.paso === f.paso && d.instancia === f.instancia)
                .sort((a, b) => b.version - a.version);
            return { ...f, cargo: areaPorId(f.id_area)?.cargo ?? f.id_area, documento: delRegistro[0]?.id_documento ?? null, digital: !!LLENADO[codigo] };
        });
    },

    areas: () => AREAS_RUTA,
};

export default contratacionesService;
