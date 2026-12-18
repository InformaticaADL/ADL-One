import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import sql from 'mssql';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import { equipoService } from './equipo.service.js';
import puestaMarchaService from './puestaMarcha.service.js';
import verificacionCaudalService from './verificacionCaudal.service.js';
import verificacionTemperaturaService from './verificacionTemperatura.service.js';
import { aPdf } from './documentosProtegidos.service.js';
import fichasEquipoService from './fichasEquipo.service.js';
import revisionDocumentalService, { anioDeHistorial } from './revisionDocumental.service.js';

// Expediente de un equipo: todos sus documentos en un solo PDF, uno tras otro, cada uno completo y empezando en hoja
// nueva, con un pie que dice qué documento es. La ficha técnica y el historial por año se generan con los datos del
// equipo si no hay uno guardado. Los PDF van tal cual, las fotos una por hoja, y Word / Excel se convierten (LibreOffice). Lo que no
// se puede incluir se informa en la pantalla. Se arma en segundo plano: la pantalla pregunta el avance y lo descarga.

const DURACION_MS = 20 * 60 * 1000;       // un expediente listo se guarda 20 minutos para descargarlo
const MAX_DOCUMENTOS = 400;
const trabajos = new Map();               // token → trabajo

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });

const limpiarVencidos = () => {
    const ahora = Date.now();
    for (const [t, j] of trabajos) if (j.expira < ahora) trabajos.delete(t);
};

// Helvetica (fuente estándar del PDF) solo escribe Latin-1: el resto se reemplaza para que no falle.
const latin1 = (t) => String(t ?? '')
    .replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...')
    .replace(/[^\u0000-ÿ]/g, '?');

const fechaTexto = (ymd) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};


const NOMBRE_FORMULARIO = {
    'OI-FoGe-22': 'Ficha técnica', 'OI-FoGe-24': 'Historial por año', 'OI-FoGe-36': 'Ficha de entrega',
    'OI-FoGe-42': 'Recepción y puesta en marcha', 'OI-FoGe-30': 'Verificación de caudal',
};

const IMAGENES_DIRECTAS = ['.jpg', '.jpeg', '.png'];
const IMAGENES_CONVERTIR = ['.webp', '.gif', '.bmp', '.tif', '.tiff'];
const OFICINA = ['.doc', '.docx', '.odt', '.rtf', '.xls', '.xlsx', '.ods', '.ppt', '.pptx', '.odp', '.txt'];

/** Un documento (buffer + extensión) como PDF independiente. */
export const comoPdf = async (buffer, extension, trabajoDir) => {
    const ext = String(extension || '').toLowerCase();
    if (buffer.subarray(0, 5).toString('latin1') === '%PDF-' || ext === '.pdf') {
        return PDFDocument.load(buffer, { ignoreEncryption: true });
    }
    if (IMAGENES_DIRECTAS.includes(ext) || IMAGENES_CONVERTIR.includes(ext)) {
        const doc = await PDFDocument.create();
        let imagen;
        if (ext === '.png') imagen = await doc.embedPng(buffer);
        else if (ext === '.jpg' || ext === '.jpeg') imagen = await doc.embedJpg(buffer);
        else {
            const img = await loadImage(buffer);
            const lienzo = createCanvas(img.width, img.height);
            lienzo.getContext('2d').drawImage(img, 0, 0);
            imagen = await doc.embedJpg(lienzo.toBuffer('image/jpeg', 90));
        }
        // Una foto por hoja: carta vertical u horizontal según la foto, ajustada con margen y centrada.
        const [ancho, alto] = imagen.width > imagen.height ? [792, 612] : [612, 792];
        const pagina = doc.addPage([ancho, alto]);
        const escala = Math.min((ancho - 60) / imagen.width, (alto - 70) / imagen.height, 1);
        const w = imagen.width * escala, h = imagen.height * escala;
        pagina.drawImage(imagen, { x: (ancho - w) / 2, y: (alto - h) / 2 + 8, width: w, height: h });
        return doc;
    }
    if (OFICINA.includes(ext)) {
        const dir = fs.mkdtempSync(path.join(trabajoDir, 'conv-'));
        return PDFDocument.load(await aPdf(buffer, ext, dir), { ignoreEncryption: true });
    }
    throw error(`formato ${ext || 'desconocido'} no se puede incluir`);
};

/** Lista de documentos del equipo, cada uno con cómo obtener su archivo. */
export const documentosDe = async (pool, equipo, { anteriores, anulados, desde, hasta }) => {
    const id = Number(equipo.id_equipo);
    const docs = [];
    const existe = async (tabla) => !!(await pool.request().query(`SELECT OBJECT_ID('${tabla}', 'U') AS t`)).recordset[0].t;
    const archivoEquipo = (ruta) => async () => {
        const abs = equipoService.resolveDocumentoPath(ruta);
        if (!abs || !fs.existsSync(abs)) throw error('el archivo ya no está en el servidor');
        return { buffer: fs.readFileSync(abs), extension: path.extname(abs) };
    };

    // 0. Formularios del equipo que se arman con sus datos: la ficha técnica (OI-FoGe-22) y el historial de cada año
    //    (OI-FoGe-24). Si ya hay uno guardado (vigente) se usa ese; si no, se genera ahora, así todo equipo trae los suyos.
    const guardados = (await existe('mae_gc_documento'))
        ? (await pool.request().input('id', sql.Numeric(10, 0), id).query(`
            SELECT codigo_formulario, anio FROM mae_gc_documento
            WHERE entidad_tipo = 'EQUIPO' AND id_entidad = @id AND estado = 'VIGENTE' AND codigo_formulario IN ('OI-FoGe-22', 'OI-FoGe-24')`)).recordset
        : [];
    let historial = null;
    try {
        historial = await fichasEquipoService.historialAnios(id);
    } catch (e) {
        logger.warn(`[Expediente] ${equipo.codigo}: no se pudo leer el historial por año: ${e.message}`);
    }
    // La ficha técnica obedece a la creación del equipo: su Fecha Revisión es la que regía cuando se generó su
    // documentación (la primera fecha del historial; si no tiene, la fecha de compra).
    const fechasHistorial = (historial?.lineas || []).map((l) => l.fecha_iso).filter(Boolean).sort();
    const creacion = fechasHistorial[0] || equipo.fecha_compra_txt || null;
    if (!guardados.some((g) => g.codigo_formulario === 'OI-FoGe-22')) {
        docs.push({ grupo: 0, ficha: true, titulo: 'Ficha técnica (OI-FoGe-22)', fecha: creacion, estado: 'VIGENTE',
            obtener: async () => ({ ...(await fichasEquipoService.fichaTecnicaPdf(id, {}, null, { fechaEncabezado: creacion })), extension: '.pdf' }) });
    }
    for (const { anio } of [...(historial?.anios || [])].sort((a, b) => a.anio - b.anio)) {
        if (guardados.some((g) => g.codigo_formulario === 'OI-FoGe-24' && Number(g.anio) === Number(anio))) continue;
        docs.push({ grupo: 0, historialDe: Number(anio), titulo: `Historial por año (OI-FoGe-24) ${anio}`, fecha: null, estado: 'VIGENTE',
            obtener: async () => ({ ...(await fichasEquipoService.historialPdf(id, anio)), extension: '.pdf' }) });
    }

    // 1. Documento del equipo (informe o certificado vigente) y, si se pide, los de versiones anteriores.
    if (equipo.documento_ruta) {
        docs.push({ grupo: 1, titulo: `Documento del equipo${equipo.documento_nombre ? `: ${equipo.documento_nombre}` : ''}`,
            fecha: equipo.documento_fecha_txt, estado: 'VIGENTE', obtener: archivoEquipo(equipo.documento_ruta) });
    }
    if (anteriores && equipo.documento_ruta !== undefined) {
        const r = await pool.request().input('id', sql.Numeric(10, 0), id).query(`
            SELECT version, documento_nombre, documento_ruta, CONVERT(VARCHAR(10), documento_fecha, 23) AS fecha
            FROM mae_equipo_historial
            WHERE id_equipo = @id AND ISNULL(documento_ruta, '') <> ''
            ORDER BY version`);
        const vistos = new Set([equipo.documento_ruta]);
        for (const h of r.recordset) {
            if (vistos.has(h.documento_ruta)) continue;
            vistos.add(h.documento_ruta);
            docs.push({ grupo: 1, titulo: `Documento anterior (versión ${h.version})${h.documento_nombre ? `: ${h.documento_nombre}` : ''}`,
                fecha: h.fecha, estado: 'ANTERIOR', obtener: archivoEquipo(h.documento_ruta) });
        }
    }

    // 2. Fichas guardadas en el archivo de Gestión de Calidad (técnica, historial por año, entrega, recepción…). Las de
    //    Puesta en Marcha y Caudal salen de su propio registro (más abajo), para incluir también las que siguen en curso.
    if (await existe('mae_gc_documento')) {
        const r = await pool.request().input('id', sql.Numeric(10, 0), id).query(`
            SELECT id_documento, codigo_formulario, anio, estado, nombre_archivo, CONVERT(VARCHAR(10), fecha_creacion, 23) AS fecha
            FROM mae_gc_documento
            WHERE entidad_tipo = 'EQUIPO' AND id_entidad = @id ${anulados ? '' : "AND estado = 'VIGENTE'"}
              AND ISNULL(CASE WHEN ISJSON(datos) = 1 THEN JSON_VALUE(datos, '$.origen') END, '') NOT IN ('PUESTA_EN_MARCHA', 'VERIFICACION_CAUDAL')
            ORDER BY fecha_creacion`);
        for (const d of r.recordset) {
            const nombre = NOMBRE_FORMULARIO[d.codigo_formulario] || 'Ficha';
            const esHistorial = d.codigo_formulario === 'OI-FoGe-24' && Number(d.anio);
            docs.push({ grupo: 2, titulo: `${nombre} (${d.codigo_formulario})${esHistorial ? ` ${d.anio}` : ''}`,
                ficha: d.codigo_formulario === 'OI-FoGe-22', historialDe: esHistorial ? Number(d.anio) : null,
                fecha: d.fecha, estado: d.estado,
                obtener: async () => {
                    const p = (await pool.request().input('d', sql.Int, d.id_documento).query('SELECT pdf FROM mae_gc_documento WHERE id_documento = @d')).recordset[0];
                    if (!p?.pdf) throw error('la ficha no tiene su PDF guardado');
                    return { buffer: p.pdf, extension: '.pdf' };
                } });
        }
    }

    // 3. Puestas en marcha (OI-FoGe-42) y sus documentos adjuntos. Las que aún no se rellenan no tienen contenido.
    if (await existe('mae_puesta_marcha')) {
        const estados = ['PENDIENTE_FIRMA', 'RECHAZADA', 'APROBADA', ...(anulados ? ['ANULADA'] : [])];
        const r = await pool.request().input('id', sql.Int, id).query(`
            SELECT id_puesta_marcha, tipo, estado, CONVERT(VARCHAR(10), ISNULL(fecha, fecha_creacion), 23) AS fecha
            FROM mae_puesta_marcha
            WHERE id_equipo = @id AND estado IN (${estados.map((e) => `'${e}'`).join(', ')})
            ORDER BY ISNULL(fecha, fecha_creacion), id_puesta_marcha`);
        const hayAdjuntos = await existe('mae_puesta_marcha_adjunto');
        for (const p of r.recordset) {
            docs.push({ grupo: 3, titulo: `Puesta en marcha N° ${p.id_puesta_marcha} (OI-FoGe-42)`,
                fecha: p.fecha, estado: p.estado,
                obtener: async () => ({ ...(await puestaMarchaService.pdf(p.id_puesta_marcha, null)), extension: '.pdf' }) });
            if (!hayAdjuntos) continue;
            const adj = await pool.request().input('p', sql.Int, p.id_puesta_marcha).query(`
                SELECT id_adjunto, documento, archivo_nombre, CONVERT(VARCHAR(10), fecha, 23) AS fecha
                FROM mae_puesta_marcha_adjunto WHERE id_puesta_marcha = @p ORDER BY fecha, id_adjunto`);
            for (const a of adj.recordset) {
                docs.push({ grupo: 3, titulo: `Adjunto de la puesta en marcha N° ${p.id_puesta_marcha}: ${a.documento || a.archivo_nombre || 'documento'}`,
                    fecha: a.fecha, estado: p.estado,
                    obtener: async () => {
                        const { ruta, nombre } = await puestaMarchaService.archivoAdjunto(a.id_adjunto);
                        return { buffer: fs.readFileSync(ruta), extension: path.extname(nombre || ruta) || path.extname(ruta) };
                    } });
            }
        }
    }

    // 4. Verificaciones de caudal (OI-FoGe-30) y de temperatura: las firmadas y las que esperan el V°B°.
    const verificaciones = [
        { tabla: 'mae_verificacion_caudal', grupo: 4, titulo: 'Verificación de caudal (OI-FoGe-30)', servicio: verificacionCaudalService },
        { tabla: 'mae_verificacion_temperatura', grupo: 5, titulo: 'Verificación de temperatura', servicio: verificacionTemperaturaService },
    ];
    for (const v of verificaciones) {
        if (!(await existe(v.tabla))) continue;
        const estados = ['FIRMADA', 'PENDIENTE_VOBO', ...(anulados ? ['ANULADA'] : [])];
        const r = await pool.request().input('id', sql.Int, id).query(`
            SELECT id_verificacion, estado, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha
            FROM ${v.tabla} WHERE id_equipo = @id AND estado IN (${estados.map((e) => `'${e}'`).join(', ')})
            ORDER BY fecha_verificacion, id_verificacion`);
        for (const x of r.recordset) {
            docs.push({ grupo: v.grupo, titulo: `${v.titulo} N° ${x.id_verificacion}`, fecha: x.fecha, estado: x.estado,
                obtener: async () => ({ ...(await v.servicio.pdf(x.id_verificacion)), extension: '.pdf' }) });
        }
    }

    // Orden del expediente, por revisión anual (como pide Gestión de Calidad):
    //   1. la ficha técnica;
    //   2. por cada revisión (2025, 2026…): su historial y después los documentos de esa revisión, por fecha.
    // El año de cada documento es el de la revisión documental que regía en su fecha, igual que en el historial
    // (un documento del 05.01.26 es de la revisión 2025 si la de 2026 empieza el 12.01.26). Los sin fecha van al final.
    const revisiones = await revisionDocumentalService.lista();
    for (const d of docs) {
        const ymd = /^\d{4}-\d{2}-\d{2}/.test(String(d.fecha || '')) ? String(d.fecha).slice(0, 10) : null;
        d.anio = d.historialDe || (ymd ? anioDeHistorial(revisiones, ymd.replace(/-/g, '')) : null);
    }
    const rango = (d) => (d.ficha ? 0 : d.anio ? 1 : 2);
    return docs
        .filter((d) => d.ficha || !d.anio || ((!desde || d.anio >= desde) && (!hasta || d.anio <= hasta)))
        .sort((a, b) => rango(a) - rango(b)
            || (a.anio || 0) - (b.anio || 0)
            || (b.historialDe ? 1 : 0) - (a.historialDe ? 1 : 0)
            || String(a.fecha || '').localeCompare(String(b.fecha || ''))
            || a.grupo - b.grupo);
};

/** Arma el PDF: lee cada documento, después la portada y el índice (ya sabiendo en qué página empieza cada uno). */
const armar = async (trabajo) => {
    const pool = await getConnection();
    const dirTrabajo = fs.mkdtempSync(path.join(os.tmpdir(), 'expediente-'));
    try {
        const equipo = (await pool.request().input('id', sql.Int, trabajo.idEquipo).query(`
            SELECT e.id_equipo, e.codigo, e.nombre, e.tipoequipo, e.sede, e.marca, e.modelo, e.n_serie, e.Estado AS estado,
                   e.documento_nombre, e.documento_ruta, CONVERT(VARCHAR(10), e.documento_fecha, 23) AS documento_fecha_txt,
                   CONVERT(VARCHAR(10), e.fecha_vigencia, 23) AS vigencia, CONVERT(VARCHAR(10), e.fecha_compra, 23) AS fecha_compra_txt,
                   m.nombre_muestreador AS responsable
            FROM mae_equipo e LEFT JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador
            WHERE e.id_equipo = @id`)).recordset[0];
        if (!equipo) throw error('El equipo no existe.', 404);
        trabajo.codigo = equipo.codigo;

        const docs = (await documentosDe(pool, equipo, trabajo.opciones)).slice(0, MAX_DOCUMENTOS);
        trabajo.total = docs.length;

        // 1. Cada documento como PDF propio (lo que falla queda anotado en el índice).
        for (const d of docs) {
            trabajo.actual = d.titulo;
            try {
                const { buffer, extension } = await d.obtener();
                d.pdf = await comoPdf(Buffer.from(buffer), extension, dirTrabajo);
                d.paginas = d.pdf.getPageCount();
                if (!d.paginas) throw error('el documento no tiene hojas');
            } catch (e) {
                d.pdf = null;
                d.paginas = 0;
                d.falla = e.statusCode ? e.message : 'no se pudo leer el documento';
                if (!e.statusCode) logger.warn(`[Expediente] ${equipo.codigo} · ${d.titulo}: ${e.message}`);
            }
            trabajo.hechos++;
        }

        // 2. Solo los documentos, uno tras otro, cada uno empezando en hoja nueva, con un pie que dice qué es.
        const incluidos = docs.filter((d) => d.pdf);
        if (!incluidos.length) throw error('Este equipo no tiene documentos que se puedan incluir.', 404);
        const totalPaginas = incluidos.reduce((n, d) => n + d.paginas, 0);
        trabajo.omitidos = docs.filter((d) => !d.pdf).map((d) => ({ titulo: d.titulo, motivo: d.falla }));

        trabajo.actual = 'Uniendo los documentos';
        const salida = await PDFDocument.create();
        salida.setTitle(latin1(`Expediente ${equipo.codigo}`));
        salida.setAuthor('ADL One');
        const normal = await salida.embedFont(StandardFonts.Helvetica);
        const gris = rgb(0.42, 0.47, 0.53);
        let pagina = 0;
        for (const d of incluidos) {
            trabajo.actual = `Uniendo: ${d.titulo}`;
            const copiadas = await salida.copyPages(d.pdf, d.pdf.getPageIndices());
            copiadas.forEach((p, i) => {
                salida.addPage(p);
                pagina++;
                const { width } = p.getSize();
                let s = latin1(`${equipo.codigo} · ${d.titulo}${fechaTexto(d.fecha) && d.grupo !== 0 ? ` (${fechaTexto(d.fecha)})` : ''} · hoja ${i + 1} de ${copiadas.length} · página ${pagina} de ${totalPaginas}`);
                while (s.length > 10 && normal.widthOfTextAtSize(s, 7) > width - 40) s = s.slice(0, -4) + '...';
                p.drawRectangle({ x: 14, y: 4, width: normal.widthOfTextAtSize(s, 7) + 8, height: 11, color: rgb(1, 1, 1), opacity: 0.85 });
                p.drawText(s, { x: 18, y: 7, size: 7, font: normal, color: gris });
            });
            d.pdf = null; // libera el documento leído
        }

        trabajo.buffer = Buffer.from(await salida.save());
        trabajo.paginas = totalPaginas;
        trabajo.nombre = `Expediente ${equipo.codigo || equipo.id_equipo}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
        trabajo.estado = 'LISTO';
        trabajo.expira = Date.now() + DURACION_MS;
        logger.info(`[Expediente] ${equipo.codigo}: ${incluidos.length}/${docs.length} documento(s), ${totalPaginas} página(s)`);
    } catch (e) {
        trabajo.estado = 'ERROR';
        trabajo.mensaje = e.statusCode && e.statusCode < 500 ? e.message : 'No se pudo armar el expediente. Intente de nuevo.';
        trabajo.expira = Date.now() + DURACION_MS;
        if (!e.statusCode) logger.error('[Expediente]', e);
    } finally {
        fs.rm(dirTrabajo, { recursive: true, force: true }, () => {});
    }
};

const delUsuario = (token, idEquipo, usuario) => {
    limpiarVencidos();
    const t = trabajos.get(String(token || ''));
    if (!t || t.idEquipo !== Number(idEquipo)) throw error('El expediente no existe o ya venció: vuelva a generarlo.', 404);
    if (t.usuario?.id && Number(t.usuario.id) !== Number(usuario?.id)) throw error('Este expediente lo pidió otro usuario.', 403);
    return t;
};

const anioValido = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1990 && n <= 2100 ? n : null;
};

const expedienteEquipoService = {
    /** Empieza a armar el expediente y devuelve { token } para seguir el avance. */
    iniciar(idEquipo, opciones = {}, usuario = null) {
        const id = Number(idEquipo);
        if (!Number.isInteger(id) || id <= 0) throw error('Equipo no válido');
        limpiarVencidos();
        // Uno a la vez por persona y equipo: si ya se está armando, se sigue ese.
        for (const [token, t] of trabajos) {
            if (t.idEquipo === id && Number(t.usuario?.id) === Number(usuario?.id) && t.estado === 'ARMANDO') return { token };
        }
        const token = crypto.randomBytes(16).toString('hex');
        const trabajo = {
            idEquipo: id, usuario: { id: usuario?.id, name: usuario?.name }, estado: 'ARMANDO', total: 0, hechos: 0, actual: null,
            opciones: {
                anteriores: !!opciones.anteriores, anulados: !!opciones.anulados,
                desde: anioValido(opciones.desde), hasta: anioValido(opciones.hasta),
            },
            buffer: null, nombre: null, mensaje: null, expira: Date.now() + DURACION_MS,
        };
        trabajos.set(token, trabajo);
        armar(trabajo);
        return { token };
    },

    estado(token, idEquipo, usuario) {
        const t = delUsuario(token, idEquipo, usuario);
        // Mientras se arma, no vence (un expediente grande puede tardar).
        if (t.estado === 'ARMANDO') t.expira = Date.now() + DURACION_MS;
        return { estado: t.estado, total: t.total, hechos: t.hechos, actual: t.actual, mensaje: t.mensaje, nombre: t.nombre, paginas: t.paginas ?? null, omitidos: t.omitidos ?? [] };
    },

    archivo(token, idEquipo, usuario) {
        const t = delUsuario(token, idEquipo, usuario);
        if (t.estado !== 'LISTO' || !t.buffer) throw error('El expediente todavía no está listo.', 409);
        return { buffer: t.buffer, nombre: t.nombre };
    },
};

export default expedienteEquipoService;
