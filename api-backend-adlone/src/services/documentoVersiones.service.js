import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import { extensionDe, tipoDeExtension, leerCodigos, evaluarCodigos, codigoNormalizado, esRhu, encabezadoPdf } from './codigoDocumento.js';
import { fichaDeCarpeta, fichasDeCarpeta } from './fichasGestionCalidad.service.js';

// Revisión documental · dejar obsoleto un formato y reemplazarlo por el nuevo (tabla mae_documento_control_version, migración
// add_documento_control_version.sql). En un solo paso: la observación de por qué queda obsoleto + el documento nuevo del
// mismo código. Si el documento no trae ese código, no se cambia nada. Al reemplazar:
//   · la versión vigente pasa a OBSOLETO, con la observación, quién y cuándo (la primera vez, la versión que estaba en el
//     encabezado se registra como obsoleta, sin archivo, porque nunca se subió);
//   · el documento nuevo queda VIGENTE;
//   · el encabezado del formato (mae_documento_control) toma la versión y la vigencia nuevas, así los PDF que genera la
//     aplicación salen desde ahora con la versión nueva.

export const RAIZ_DOCUMENTOS = process.env.CALIDAD_DOCUMENTOS_PATH
    || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'archivos', 'calidad', 'documentos');
export const CARPETA_TEMPORAL = path.join(RAIZ_DOCUMENTOS, '_temporal');

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const hoyYmd = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const rutaAbsoluta = (relativa) => {
    const abs = path.resolve(RAIZ_DOCUMENTOS, relativa);
    if (!abs.startsWith(path.resolve(RAIZ_DOCUMENTOS) + path.sep)) throw error('Ruta de documento no válida.');
    return abs;
};

const tablaExiste = async (pool) => !!(await pool.request().query("SELECT OBJECT_ID('mae_documento_control_version', 'U') AS t")).recordset[0].t;

/** Revisa que el documento sea del código del formato; lanza 422 con el motivo si no. Devuelve si se pudo revisar. */
const exigirCodigo = async (codigo, buffer, ext) => {
    let r;
    try {
        r = await leerCodigos(buffer, ext);
    } catch (e) {
        logger.error('[RevisionDocumental] No se pudo leer el documento:', e);
        throw error('No se pudo leer el documento. Revise que no esté dañado ni protegido con contraseña.', 422);
    }
    if (!r.verificado) return false;
    const ev = evaluarCodigos(codigo, r.porHoja);
    if (ev.valido) return true;
    if (ev.otros.length) {
        throw error(`El documento no corresponde: es ${ev.otros.length > 1 ? 'de los formatos' : 'del formato'} ${ev.otros.join(', ')}, no del ${codigo}. Suba el formato con el mismo código.`, 422);
    }
    throw error(`No se encontró el código ${codigo} en el encabezado del documento. Suba el formato nuevo con su código visible en el encabezado.`, 422);
};

/** «OI-FoGe-Rhu-16» → «Rhu-16», el código con que lo nombra Contrataciones. */
export const codigoContrataciones = (codigo) => String(codigo).replace(/^OI-FoGe-/, '');

/** Encabezado del PDF de una ficha, guardado por archivo y fecha de modificación (leerlo toma unos 50 ms). */
const encabezados = new Map();
export const encabezadoDeArchivo = async (ruta) => {
    const mtime = fs.statSync(ruta).mtimeMs;
    const g = encabezados.get(ruta);
    if (g && g.mtime === mtime) return g.valor;
    const valor = await encabezadoPdf(fs.readFileSync(ruta)).catch(() => null);
    encabezados.set(ruta, { mtime, valor });
    return valor;
};

/**
 * Versión que está vigente hoy de un formato: { nombre, version, fecha_vigencia, paginas? }. Los de Calidad, de su
 * encabezado (mae_documento_control); una ficha de Contrataciones, de su versión vigente subida o, si nunca se reemplazó,
 * de lo impreso en el PDF de la carpeta del sistema.
 */
const actualDe = async (pool, codigo) => {
    if (!esRhu(codigo)) {
        return (await pool.request().input('c', sql.VarChar(20), codigo).query(`
            SELECT codigo, nombre, version, CONVERT(VARCHAR(10), fecha_vigencia, 23) AS fecha_vigencia FROM mae_documento_control WHERE codigo = @c`)).recordset[0] || null;
    }
    const ficha = fichaDeCarpeta(codigo);
    if (!ficha) return null;
    const vigente = (await pool.request().input('c', sql.VarChar(20), codigo).query(`
        SELECT version, CONVERT(VARCHAR(10), fecha_vigencia, 23) AS fecha_vigencia, ruta_archivo FROM mae_documento_control_version
        WHERE codigo = @c AND estado = 'VIGENTE'`)).recordset[0];
    const ruta = vigente?.ruta_archivo ? rutaAbsoluta(vigente.ruta_archivo) : (ficha.tiene_vista ? ficha._pdf : null);
    const impreso = ruta && fs.existsSync(ruta) ? await encabezadoDeArchivo(ruta) : null;
    return {
        codigo, nombre: ficha.nombre,
        version: vigente?.version || impreso?.version || (ficha.version ? `Versión ${ficha.version.replace(/\D/g, '').padStart(2, '0')}` : 'Versión 00'),
        fecha_vigencia: vigente?.fecha_vigencia || impreso?.fecha_vigencia || null,
        paginas: impreso?.paginas || null,
    };
};

const nombreSeguro = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9.-]+/g, '_').replace(/^_+|_+$/g, '') || 'version';

const documentoVersionesService = {
    tablaExiste: async () => tablaExiste(await getConnection()),

    /** Versiones de todos los formatos, por código (la vigente primero y luego las obsoletas, de la más nueva a la más vieja). */
    async porCodigo(pool) {
        if (!(await tablaExiste(pool))) return null;
        const r = await pool.request().query(`
            SELECT v.id_version, v.codigo, v.version, CONVERT(VARCHAR(10), v.fecha_vigencia, 23) AS fecha_vigencia, v.estado,
                   v.nombre_archivo, v.tipo_archivo, v.tamano, v.codigo_verificado,
                   CASE WHEN v.ruta_archivo IS NULL THEN 0 ELSE 1 END AS con_archivo,
                   v.fecha_subida, us.usuario AS subido_por,
                   v.observacion_obsoleto, v.fecha_obsoleto, uo.usuario AS obsoleto_por
            FROM mae_documento_control_version v
            LEFT JOIN mae_usuario us ON us.id_usuario = v.id_usuario_subida
            LEFT JOIN mae_usuario uo ON uo.id_usuario = v.id_usuario_obsoleto
            ORDER BY v.codigo, CASE WHEN v.estado = 'VIGENTE' THEN 0 ELSE 1 END, v.fecha_subida DESC, v.id_version DESC`);
        const mapa = new Map();
        for (const f of r.recordset) {
            const fila = { ...f, con_archivo: !!f.con_archivo, codigo_verificado: !!f.codigo_verificado };
            mapa.set(f.codigo, [...(mapa.get(f.codigo) || []), fila]);
        }
        return mapa;
    },

    /**
     * Deja obsoleto el formato vigente de `codigo` y deja como vigente `archivo` (el que dejó multer en la carpeta
     * temporal), si trae el mismo código. `datos`: { observacion, version, fecha_vigencia }.
     */
    async reemplazar(codigo, archivo, { observacion, version, fecha_vigencia } = {}, idUsuario) {
        let destino = null;
        try {
            if (!archivo) throw error('Adjunte el documento nuevo.');
            const ext = extensionDe(archivo.mimetype, archivo.originalname);
            if (!ext) throw error('Formato no permitido: suba un PDF, Word (.docx), Excel (.xlsx), JPG o PNG.');
            const rhu = esRhu(codigo);
            // Una ficha de Contrataciones se llena encima de su PDF: la nueva tiene que ser PDF.
            if (rhu && ext !== 'pdf') throw error('Las fichas de Contrataciones se suben en PDF: es el documento sobre el que se llenan.');
            const obs = String(observacion || '').trim();
            if (obs.length < 5) throw error('Escriba la observación de por qué el formato queda obsoleto.');
            if (!codigoNormalizado(codigo)) throw error('Este código no tiene la forma de un formato (OI-FoGe-22).');

            const pool = await getConnection();
            if (!(await tablaExiste(pool))) throw error('Falta ejecutar la migración add_documento_control_version.sql para poder reemplazar formatos.', 503);
            const actual = await actualDe(pool, codigo);
            if (!actual) throw error('Formato no encontrado.', 404);

            const buffer = fs.readFileSync(archivo.path);
            // Primero el código: si el documento es de otro formato, eso es lo que hay que decir.
            const verificado = await exigirCodigo(codigo, buffer, ext);
            // En una ficha de Contrataciones la versión y la vigencia van impresas en el encabezado: mandan las del documento.
            const impreso = rhu ? await encabezadoPdf(buffer).catch(() => null) : null;
            const v = String(impreso?.version || version || '').trim().slice(0, 20);
            if (!v) throw error('Indique la versión del documento nuevo (ej. Versión 02).');
            const vigencia = impreso?.fecha_vigencia || (fecha_vigencia ? String(fecha_vigencia) : hoyYmd());
            if (!esFecha(vigencia)) throw error('La fecha de vigencia no es válida.');
            if (v.toLowerCase() === String(actual.version).trim().toLowerCase()) {
                throw error(`El documento nuevo debe tener otra versión: «${actual.version}» es la que queda obsoleta${impreso?.version ? ' (la versión se leyó del encabezado del PDF)' : ''}.`);
            }
            if (actual.fecha_vigencia && vigencia < actual.fecha_vigencia) throw error('La vigencia del documento nuevo no puede ser anterior a la del que reemplaza.');

            // Si la ficha se llena en ADL One y cambia su número de hojas, los datos podrían quedar en otra hoja: se avisa.
            let aviso = null;
            const { LLENADO } = rhu ? await import('./contrataciones.pdf.js') : { LLENADO: {} };
            if (rhu && actual.paginas && impreso?.paginas && actual.paginas !== impreso.paginas && LLENADO[codigoContrataciones(codigo)]) {
                aviso = `La ficha anterior tenía ${actual.paginas} hojas y la nueva ${impreso.paginas}: revise en Contrataciones que los datos queden en su lugar y avise a Informática si no.`;
            }

            // Se guarda el archivo antes de tocar la base; si la base falla, se borra.
            const relativa = path.join(codigo, `${codigo}_${nombreSeguro(v)}_${Date.now()}.${ext}`);
            destino = rutaAbsoluta(relativa);
            fs.mkdirSync(path.dirname(destino), { recursive: true });
            fs.renameSync(archivo.path, destino);

            const tx = new sql.Transaction(pool);
            await tx.begin();
            try {
                const q = () => new sql.Request(tx);
                const vigente = (await q().input('c', sql.VarChar(20), codigo)
                    .query("SELECT id_version FROM mae_documento_control_version WITH (UPDLOCK, HOLDLOCK) WHERE codigo = @c AND estado = 'VIGENTE'")).recordset[0];
                let idAnterior = vigente?.id_version ?? null;
                if (!idAnterior) {
                    // Primera vez: la versión que estaba en el encabezado no tiene archivo; queda registrada como la obsoleta.
                    idAnterior = (await q()
                        .input('c', sql.VarChar(20), codigo)
                        .input('v', sql.NVarChar(20), actual.version)
                        .input('f', sql.Date, actual.fecha_vigencia)
                        .query(`INSERT INTO mae_documento_control_version (codigo, version, fecha_vigencia, estado, codigo_verificado, fecha_subida)
                                OUTPUT INSERTED.id_version VALUES (@c, @v, ISNULL(@f, CAST(GETDATE() AS DATE)), 'VIGENTE', 0, ISNULL(@f, CAST(GETDATE() AS DATE)))`)).recordset[0].id_version;
                }
                await q().input('id', sql.Int, idAnterior).input('o', sql.NVarChar(500), obs.slice(0, 500)).input('u', sql.Numeric(10, 0), idUsuario || null)
                    .query(`UPDATE mae_documento_control_version SET estado = 'OBSOLETO', observacion_obsoleto = @o, id_usuario_obsoleto = @u, fecha_obsoleto = GETDATE()
                            WHERE id_version = @id`);
                const idNueva = (await q()
                    .input('c', sql.VarChar(20), codigo)
                    .input('v', sql.NVarChar(20), v)
                    .input('f', sql.Date, vigencia)
                    .input('r', sql.NVarChar(400), relativa)
                    .input('n', sql.NVarChar(255), String(archivo.originalname || `${codigo}.${ext}`).slice(0, 255))
                    .input('t', sql.VarChar(100), tipoDeExtension(ext))
                    .input('s', sql.Int, archivo.size || buffer.length)
                    .input('ok', sql.Bit, verificado ? 1 : 0)
                    .input('u', sql.Numeric(10, 0), idUsuario || null)
                    .query(`INSERT INTO mae_documento_control_version (codigo, version, fecha_vigencia, estado, ruta_archivo, nombre_archivo, tipo_archivo, tamano, codigo_verificado, id_usuario_subida)
                            OUTPUT INSERTED.id_version VALUES (@c, @v, @f, 'VIGENTE', @r, @n, @t, @s, @ok, @u)`)).recordset[0].id_version;
                await q().input('id', sql.Int, idAnterior).input('n', sql.Int, idNueva)
                    .query('UPDATE mae_documento_control_version SET id_version_reemplazo = @n WHERE id_version = @id');
                // El encabezado de los PDF de la aplicación pasa a la versión nueva; su revisión propia es la fecha del cambio.
                // (Las fichas de Contrataciones traen su encabezado impreso: no están en mae_documento_control.)
                if (!rhu) await q().input('c', sql.VarChar(20), codigo).input('v', sql.NVarChar(20), v).input('f', sql.Date, vigencia)
                    .input('o', sql.NVarChar(300), `Reemplaza la ${actual.version}: ${obs}`.slice(0, 300)).input('u', sql.Numeric(10, 0), idUsuario || null)
                    .query(`UPDATE mae_documento_control SET version = @v, fecha_vigencia = @f, fecha_revision = @f, motivo = @o, id_usuario = @u,
                                fecha_modificacion = GETDATE() WHERE codigo = @c`);
                await tx.commit();
            } catch (e) {
                await tx.rollback().catch(() => {});
                throw e;
            }
            destino = null; // quedó guardado
            logger.info(`[RevisionDocumental] ${codigo}: ${actual.version} obsoleto, ${v} vigente (código ${verificado ? 'revisado' : 'sin revisar: OCR apagado'})`);
            return { verificado, version: v, fecha_vigencia: vigencia, aviso };
        } finally {
            if (destino && fs.existsSync(destino)) fs.rm(destino, { force: true }, () => {});
            if (archivo?.path && fs.existsSync(archivo.path)) fs.rm(archivo.path, { force: true }, () => {});
        }
    },

    /**
     * Archivo que regía para `codigo` en `fecha` (aaaa-mm-dd o fecha con hora; sin fecha, el vigente hoy): el subido más
     * reciente hasta ese día. null si no hay ninguno subido para ese día (rige el de la carpeta del sistema) o falta la tabla.
     * Así una ficha llenada antes de un reemplazo se sigue mostrando sobre la versión con que se llenó.
     */
    async archivoVigente(codigo, fecha = null) {
        try {
            const pool = await getConnection();
            if (!(await tablaExiste(pool))) return null;
            // Como texto (aaaa-mm-dd hh:mi:ss, hora del servidor de la base): así no se corre por la zona horaria.
            const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/.exec(String(fecha || ''));
            const hasta = m ? `${m[1]} ${m[2] ? m[2].padEnd(8, ':00').slice(0, 8) : '23:59:59'}` : null;
            const req = pool.request().input('c', sql.VarChar(20), codigo);
            if (hasta) req.input('h', sql.VarChar(19), hasta);
            const f = (await req.query(`
                SELECT TOP 1 ruta_archivo FROM mae_documento_control_version
                WHERE codigo = @c AND ruta_archivo IS NOT NULL ${hasta ? 'AND fecha_subida <= CONVERT(DATETIME, @h, 120)' : "AND estado = 'VIGENTE'"}
                ORDER BY fecha_subida DESC, id_version DESC`)).recordset[0];
            if (!f) return null;
            const ruta = rutaAbsoluta(f.ruta_archivo);
            return fs.existsSync(ruta) ? ruta : null;
        } catch (e) {
            logger.warn(`[RevisionDocumental] No se pudo ver la versión vigente de ${codigo}: ${e.message}`);
            return null;
        }
    },

    /**
     * Fichas de Contrataciones (OI-FoGe-Rhu) para Revisión documental: las de la carpeta del sistema, cada una con lo que
     * trae impreso su versión vigente (versión, vigencia, revisión), su grupo y sus versiones. `versiones`: el mapa de
     * porCodigo (null sin la migración). `llenadas`: los códigos que se llenan en ADL One («Rhu-16»).
     */
    async fichasContrataciones(pool, versiones, llenadas = new Set()) {
        const fichas = fichasDeCarpeta().filter((f) => esRhu(f.id));
        return Promise.all(fichas.map(async (f) => {
            const lista = versiones?.get(f.id) || [];
            const vigente = lista.find((v) => v.estado === 'VIGENTE' && v.con_archivo);
            const ruta = (vigente && await this.archivoVigente(f.id)) || (f.tiene_vista ? f._pdf : null);
            const impreso = ruta ? await encabezadoDeArchivo(ruta) : null;
            return {
                codigo: f.id,
                nombre: f.nombre,
                grupo: f.grupo,
                version: vigente?.version || impreso?.version || null,
                fecha_vigencia: vigente?.fecha_vigencia || impreso?.fecha_vigencia || null,
                fecha_revision: impreso?.fecha_revision || null,
                con_vista: !!ruta,
                llena_en_adlone: llenadas.has(codigoContrataciones(f.id)),
                versiones: lista,
            };
        }));
    },

    /** PDF vigente de una ficha de Contrataciones para verlo: el subido o el de la carpeta del sistema. */
    async vistaFicha(codigo) {
        if (!esRhu(codigo)) throw error('Ficha no encontrada.', 404);
        const subido = await this.archivoVigente(codigo);
        if (subido) return { ruta: subido, nombre: `${codigo}.pdf` };
        const f = fichaDeCarpeta(codigo);
        if (!f?.tiene_vista) throw error('Ficha no encontrada.', 404);
        return { ruta: f._pdf, nombre: `${path.parse(f.archivo).name}.pdf` };
    },

    /** Archivo de una versión para descargarlo: { ruta, nombre, tipo, estado }. */
    async archivo(idVersion) {
        const pool = await getConnection();
        if (!(await tablaExiste(pool))) throw error('Documento no encontrado.', 404);
        const f = (await pool.request().input('id', sql.Int, Number(idVersion) || 0).query(`
            SELECT codigo, version, estado, ruta_archivo, nombre_archivo, tipo_archivo FROM mae_documento_control_version WHERE id_version = @id`)).recordset[0];
        if (!f || !f.ruta_archivo) throw error('Documento no encontrado.', 404);
        const ruta = rutaAbsoluta(f.ruta_archivo);
        if (!fs.existsSync(ruta)) throw error('El archivo ya no está en el servidor.', 404);
        return { ruta, nombre: f.nombre_archivo || path.basename(ruta), tipo: f.tipo_archivo || 'application/octet-stream', estado: f.estado };
    },
};

export default documentoVersionesService;
