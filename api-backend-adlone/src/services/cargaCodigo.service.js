import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import logger from '../utils/logger.js';
import { leerHoja } from './codigoFormulario.js';
import { firmasDeHojas, formularioPorContenido } from './firmasPapel.js';
import { pdfDeImagenes } from './escaneoRemoto.service.js';
import contratacionesService, { CARPETA_TEMPORAL } from './contrataciones.service.js';
import { areaPorId, formulariosDelPaso, TOTAL_PASOS } from '../utils/rutaIngreso.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';
import { getConnection } from '../config/database.js';

// Carga por código (Contrataciones · registro previo): se suben varias fotos o PDF a la vez y cada hoja va al
// formulario cuyo código trae impreso. Por cada formulario: el documento escaneado (PDF) queda en su carpeta y el
// formulario digital queda con las firmas y huellas recortadas del papel.
//
// Corre en segundo plano (leer una hoja toma 1-2 s): iniciar() devuelve un token y la pantalla pregunta el estado.
// Las hojas que no se pudieron asignar quedan 30 minutos para que la persona les elija formulario o las descarte.
//
// Reglas de agrupación, en el orden en que llegan las hojas:
//   · hoja con código de la ruta del cargo → va al grupo de ese formulario (un solo documento por formulario, aunque
//     sus hojas vengan separadas en la pila);
//   · hoja sin código legible → se reconoce por su contenido (el texto impreso del formato); si no es claro, es la
//     continuación del formulario anterior (segundas páginas sin encabezado);
//   · hoja sin código sin grupo antes, o con un código que no es de la ruta → «sin asignar», con el motivo.

const DURACION_MS = 30 * 60 * 1000;
// Toda la ruta de un muestreador son ~66 hojas; con monitoreos y hojas de más, cabe holgada en una sola carga.
export const MAX_HOJAS = 200;
const cargas = new Map(); // token → carga

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const codigoRhu = (n) => `Rhu-${String(n).padStart(2, '0')}`;

const limpiarVencidas = () => {
    const ahora = Date.now();
    for (const [t, c] of cargas) if (c.expira < ahora) cargas.delete(t);
};

/** Formularios de la ruta del cargo: código → paso (en la ruta del muestreador cada código va en un solo paso). */
export const pasoPorCodigo = (area) => {
    const m = new Map();
    for (let p = 1; p <= TOTAL_PASOS; p++) for (const cod of formulariosDelPaso(p, area)) if (!m.has(cod)) m.set(cod, p);
    return m;
};

/**
 * Agrupa hojas ya leídas ({ codigo: número | null }) según las reglas de arriba. Devuelve { grupos: [{ codigo, hojas: [i] }],
 * sinAsignar: [{ i, codigoLeido, motivo }] }. Pura: no lee ni guarda nada (se prueba aparte).
 */
export const agrupar = (lecturas, rutaCodigos) => {
    const grupos = [];
    const sinAsignar = [];
    lecturas.forEach((l, i) => {
        const numero = l.codigo ?? l.codigoPorContenido;
        if (numero !== null && numero !== undefined) {
            const cod = codigoRhu(numero);
            if (!rutaCodigos.has(cod)) {
                sinAsignar.push({ i, codigoLeido: cod, motivo: `${cod} no es de la ruta de este cargo` });
                return;
            }
            let grupo = grupos.find((g) => g.codigo === cod);
            if (!grupo) { grupo = { codigo: cod, hojas: [] }; grupos.push(grupo); }
            grupo.hojas.push(i);
            return;
        }
        // Sin código ni contenido reconocible: no se pega a la hoja anterior (podía ser otro formulario); queda para elegir.
        sinAsignar.push({ i, codigoLeido: null, motivo: 'No se ve el código del formulario' });
    });
    return { grupos, sinAsignar };
};

/** ¿El PDF tiene texto seleccionable? (los escaneos no lo tienen). Mira las primeras páginas. */
const pdfConTexto = async (buffer) => {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const tarea = getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, verbosity: 0 });
    try {
        const doc = await tarea.promise;
        for (let n = 1; n <= Math.min(doc.numPages, 3); n++) {
            const pagina = await doc.getPage(n);
            const { items } = await pagina.getTextContent();
            pagina.cleanup();
            if (items.some((i) => String(i.str || '').trim().length > 2)) return true;
        }
        return false;
    } finally {
        await tarea.destroy();
    }
};

/** Páginas de un PDF como imágenes PNG (~2 px por punto). */
export const paginasPdf = async (buffer) => {
    const require = createRequire(import.meta.url);
    const raiz = path.dirname(require.resolve('pdfjs-dist/package.json'));
    const dir = (d) => `${path.join(raiz, d).split(path.sep).join('/')}/`;
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const tarea = getDocument({
        data: new Uint8Array(buffer), standardFontDataUrl: dir('standard_fonts'), cMapUrl: dir('cmaps'), cMapPacked: true,
        wasmUrl: dir('wasm'), isEvalSupported: false, verbosity: 0,
    });
    const doc = await tarea.promise;
    try {
        const paginas = [];
        for (let n = 1; n <= doc.numPages; n++) {
            const pagina = await doc.getPage(n);
            const vista = pagina.getViewport({ scale: 2 });
            const lienzo = createCanvas(Math.round(vista.width), Math.round(vista.height));
            const ctx = lienzo.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, lienzo.width, lienzo.height);
            await pagina.render({ canvasContext: ctx, viewport: vista, canvas: lienzo }).promise;
            // JPEG y no PNG: una carga grande (cientos de hojas) queda en memoria hasta guardarse.
            paginas.push(lienzo.toBuffer('image/jpeg', 88));
            pagina.cleanup();
        }
        return paginas;
    } finally {
        await tarea.destroy();
    }
};

/** Miniatura JPEG (data URL) para mostrar una hoja sin asignar. */
const miniatura = async (buffer) => {
    const img = await loadImage(buffer);
    const escala = 260 / img.width;
    const lienzo = createCanvas(260, Math.round(img.height * escala));
    lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
    return `data:image/jpeg;base64,${lienzo.toBuffer('image/jpeg', 70).toString('base64')}`;
};

/** Guarda un grupo de hojas en su formulario: el PDF escaneado y el formulario digital con sus firmas y huellas. */
const guardarGrupo = async (carga, codigo, indices, { verificado }) => {
    const paso = carga.ruta.get(codigo);
    const hojas = indices.map((i) => carga.hojas.at(i));
    // Cada hoja va completa, sin recortar ni achicar, y todas las páginas del PDF quedan del mismo tamaño (carta).
    const pdf = await pdfDeImagenes(hojas.map((h) => h.original), { tamanoFijo: true });
    fs.mkdirSync(CARPETA_TEMPORAL, { recursive: true });
    const ruta = path.join(CARPETA_TEMPORAL, `carga-${crypto.randomBytes(8).toString('hex')}.pdf`);
    fs.writeFileSync(ruta, pdf);
    await contratacionesService.subirDocumento(carga.idContratacion, paso, codigo,
        { path: ruta, originalname: `${codigo} cargado.pdf`, mimetype: 'application/pdf', size: pdf.length },
        carga.usuario, { origen: 'CARGA', verificado });
    // Un escaneo (papel pasado por scanner, o fotos) solo se guarda como documento: no se crea la copia digital del
    // formulario. Un PDF con texto (no es un escaneo) sí pasa sus firmas y huellas a la copia digital.
    const digital = hojas.every((h) => !h.escaneada);
    let firmas = [];
    if (digital) {
        try {
            const r = await firmasDeHojas(codigo, hojas.map((h) => h.lectura));
            firmas = await contratacionesService.registrarDigital(carga.idContratacion, paso, codigo, r.firmas);
        } catch (e) {
            // Sin firmas digitales el documento escaneado queda igual: no se pierde la carga.
            logger.error(`[CargaCodigo] ${codigo}: no se pudieron pasar las firmas a digital:`, e);
        }
    }
    carga.guardados.push({ codigo, paso, hojas: indices.length, firmas, escaneado: !digital });
};

const procesar = async (carga, archivos) => {
    try {
        // 1. Hojas: cada imagen es una hoja; cada PDF, una por página.
        for (const a of archivos) {
            const esPdf = a.mimetype === 'application/pdf';
            // Escaneo = imagen, o PDF sin texto (la página es una foto del papel).
            const escaneada = !esPdf || !(await pdfConTexto(a.buffer));
            const buffers = esPdf ? await paginasPdf(a.buffer) : [a.buffer];
            for (const b of buffers) {
                if (carga.hojas.length >= MAX_HOJAS) throw error(`Máximo ${MAX_HOJAS} hojas por carga.`);
                carga.hojas.push({ original: b, lectura: null, escaneada });
            }
        }
        carga.total = carga.hojas.length;
        // 2. Leer cada hoja (código y palabras).
        for (const h of carga.hojas) {
            h.lectura = await leerHoja(h.original);
            // Diagnóstico: qué leyó la hoja (código, giro y el texto de cabecera) para revisar las cargas que no reparten bien.
            logger.info(`[CargaCodigo] hoja ${carga.hojas.indexOf(h) + 1}/${carga.hojas.length}: código ${h.lectura.codigo ?? 'sin código'}, giro ${h.lectura.rotacion ?? 0}°, cabecera: ${String(h.lectura.palabras.slice(0, 12).map((p) => p.texto).join(' ')).slice(0, 200)}`);
            // Si la hoja venía girada, se guarda enderezada (así el PDF y sus firmas se ven bien).
            if (h.lectura.enderezada) h.original = h.lectura.enderezada;
            carga.leidas++;
        }
        // 3. Las hojas sin código legible se reconocen por su contenido, entre los formularios de la ruta del cargo.
        const codigos = [...carga.ruta.keys()];
        for (const h of carga.hojas.filter((x) => x.lectura.codigo == null)) {
            const r = await formularioPorContenido(h.lectura.palabras, codigos);
            if (r) h.lectura.codigoPorContenido = Number(r.codigo.replace(/\D/g, ''));
        }
        // 4. Proponer el reparto: la persona lo revisa y lo confirma antes de guardar nada.
        const { grupos, sinAsignar } = agrupar(carga.hojas.map((h) => h.lectura), carga.ruta);
        carga.propuesta = {
            grupos: grupos.map((g) => ({ codigo: g.codigo, hojas: g.hojas.map((i) => i + 1) })),
            sinAsignar: sinAsignar.map((x) => ({ hoja: x.i + 1, codigoLeido: x.codigoLeido, motivo: x.motivo })),
        };
        carga.miniaturas = [];
        for (const h of carga.hojas) carga.miniaturas.push(await miniatura(h.original));
        carga.estado = 'REVISION';
        logger.info(`[CargaCodigo] Proceso ${carga.idContratacion}: ${carga.total} hoja(s) leídas, ${grupos.length} formulario(s) propuesto(s), ${sinAsignar.length} sin asignar; esperando confirmación`);
    } catch (e) {
        carga.estado = 'ERROR';
        carga.mensaje = e.statusCode && e.statusCode < 500 ? e.message : 'No se pudo procesar la carga. Intente de nuevo.';
        if (!e.statusCode) logger.error('[CargaCodigo]', e);
    }
};

const vigente = (token, idContratacion, usuario) => {
    limpiarVencidas();
    const c = cargas.get(token);
    if (!c || c.idContratacion !== Number(idContratacion)) throw error('La carga no existe o ya venció.', 404);
    if (c.usuario?.id && Number(c.usuario.id) !== Number(usuario?.id)) throw error('Esta carga es de otro usuario.', 403);
    return c;
};

/** Guarda los formularios del reparto confirmado. Las hojas que quedaron fuera pasan a «sin asignar». */
const guardarConfirmado = async (c, grupos) => {
    try {
        for (const [codigo, hojas] of Object.entries(grupos)) {
            const indices = hojas.map((n) => n - 1);
            const numero = Number(codigo.replace(/\D/g, ''));
            // Verificado solo si cada hoja trae el código del formulario en el que quedó.
            const verificado = indices.every((i) => (c.hojas.at(i).lectura.codigo ?? c.hojas.at(i).lectura.codigoPorContenido) === numero);
            await guardarGrupo(c, codigo, indices, { verificado });
        }
        const usadas = new Set(Object.values(grupos).flat().map((n) => n - 1));
        c.sinAsignar = c.hojas.map((_, i) => i).filter((i) => !usadas.has(i))
            .map((i) => ({ i, codigoLeido: c.hojas.at(i).lectura.codigo ?? null, motivo: 'Sin asignar: elija el formulario', miniatura: c.miniaturas[i] }));
        c.estado = 'LISTO';
        logger.info(`[CargaCodigo] Proceso ${c.idContratacion}: reparto confirmado, ${Object.keys(grupos).length} formulario(s) guardado(s), ${c.sinAsignar.length} sin asignar`);
    } catch (e) {
        c.estado = 'ERROR';
        c.mensaje = e.statusCode && e.statusCode < 500 ? e.message : 'No se pudo guardar el reparto. Intente de nuevo.';
        if (!e.statusCode) logger.error('[CargaCodigo] guardado', e);
    }
};

const exigirCalidad = async (usuario) => {
    const pool = await getConnection();
    if (!(await puedeGc(pool, usuario?.id, PERMISOS_GC.CONTRAT_CARGA))) throw error('No tiene el permiso para cargar documentos por código (Contrataciones: carga por código).', 403);
};

const cargaCodigoService = {
    /** Empieza una carga: valida el proceso y deja el trabajo corriendo. Devuelve { token }. */
    async iniciar(idContratacion, archivos, usuario) {
        await exigirCalidad(usuario);
        if (!archivos?.length) throw error('Adjunte al menos una foto o un PDF.');
        const proceso = await contratacionesService.obtener(idContratacion);
        if (proceso.estado === 'ANULADO') throw error('El proceso está anulado.', 409);
        limpiarVencidas();
        const token = crypto.randomBytes(16).toString('hex');
        const carga = {
            idContratacion: Number(idContratacion), usuario: { id: usuario?.id, name: usuario?.name },
            ruta: pasoPorCodigo(areaPorId(proceso.id_area)),
            estado: 'LEYENDO', total: 0, leidas: 0, hojas: [], guardados: [], sinAsignar: [], mensaje: null,
            expira: Date.now() + DURACION_MS,
        };
        cargas.set(token, carga);
        procesar(carga, archivos); // en segundo plano: la pantalla pregunta el estado
        return { token };
    },

    /** Una hoja de la carga en tamaño grande (JPEG, hasta 1200 px de ancho), para revisarla al asignarla. n: desde 1. */
    async imagenHoja(token, idContratacion, n, usuario) {
        const c = vigente(token, idContratacion, usuario);
        const h = c.hojas[Number(n) - 1];
        if (!h) throw error('Hoja no encontrada.', 404);
        const img = await loadImage(h.original);
        const escala = Math.min(1, 1200 / img.width);
        const lienzo = createCanvas(Math.round(img.width * escala), Math.round(img.height * escala));
        lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
        return lienzo.toBuffer('image/jpeg', 88);
    },

    /** Estado para la pantalla: avance, formularios guardados y hojas sin asignar (con su miniatura). */
    estado(token, idContratacion, usuario) {
        const c = vigente(token, idContratacion, usuario);
        return {
            estado: c.estado, total: c.total, leidas: c.leidas, mensaje: c.mensaje, guardados: c.guardados,
            sinAsignar: c.sinAsignar.map(({ i, codigoLeido, motivo, miniatura: m }) => ({ hoja: i + 1, codigoLeido, motivo, miniatura: m })),
            formularios: [...c.ruta.keys()],
            // En revisión: el reparto propuesto y todas las hojas (para moverlas antes de guardar).
            propuesta: c.estado === 'REVISION' && c.propuesta ? {
                grupos: c.propuesta.grupos,
                sinAsignar: c.propuesta.sinAsignar,
                hojas: c.hojas.map((h, i) => ({ hoja: i + 1, miniatura: c.miniaturas[i], codigoLeido: h.lectura?.codigo ?? h.lectura?.codigoPorContenido ?? null })),
            } : null,
        };
    },

    /**
     * La persona confirma el reparto (grupos: { Rhu-35: [1, 2, 5], … } con hojas numeradas desde 1). Las hojas que no
     * van en ningún formulario quedan sin asignar. Se guarda en segundo plano.
     */
    async confirmar(token, idContratacion, grupos, usuario) {
        await exigirCalidad(usuario);
        const c = vigente(token, idContratacion, usuario);
        if (c.estado !== 'REVISION') throw error('La carga no está esperando confirmación.', 409);
        if (!grupos || typeof grupos !== 'object' || Array.isArray(grupos)) throw error('Indique el reparto de las hojas.');
        const vistas = new Set();
        const limpio = {};
        for (const [codigo, lista] of Object.entries(grupos)) {
            if (!c.ruta.has(codigo)) throw error(`${codigo} no es de la ruta de este cargo.`);
            const hojas = [...new Set((Array.isArray(lista) ? lista : []).map(Number))];
            for (const n of hojas) {
                if (!Number.isInteger(n) || n < 1 || n > c.total) throw error(`La hoja ${n} no existe.`);
                if (vistas.has(n)) throw error(`La hoja ${n} está en más de un formulario.`);
                vistas.add(n);
            }
            if (hojas.length) limpio[codigo] = hojas.sort((a, b) => a - b);
        }
        if (!Object.keys(limpio).length) throw error('No hay hojas para guardar.');
        c.estado = 'GUARDANDO';
        guardarConfirmado(c, limpio); // en segundo plano: la pantalla pregunta el estado
        return this.estado(token, idContratacion, usuario);
    },

    /** La persona elige el formulario de hojas sin asignar (numeradas desde 1): se guardan juntas como un documento. */
    async asignar(token, idContratacion, hojas, codigo, usuario) {
        await exigirCalidad(usuario);
        const c = vigente(token, idContratacion, usuario);
        if (c.estado !== 'LISTO') throw error('La carga todavía se está procesando.', 409);
        if (!c.ruta.has(codigo)) throw error('Ese formulario no es de la ruta de este cargo.');
        const indices = [...new Set((Array.isArray(hojas) ? hojas : []).map((n) => Number(n) - 1))]
            .filter((i) => c.sinAsignar.some((s) => s.i === i)).sort((a, b) => a - b);
        if (!indices.length) throw error('Elija al menos una hoja sin asignar.');
        await guardarGrupo(c, codigo, indices, { verificado: false });
        c.sinAsignar = c.sinAsignar.filter((s) => !indices.includes(s.i));
        return this.estado(token, idContratacion, usuario);
    },

    /** Descarta hojas sin asignar (no se guardan). */
    descartar(token, idContratacion, hojas, usuario) {
        const c = vigente(token, idContratacion, usuario);
        const fuera = new Set((Array.isArray(hojas) ? hojas : []).map((n) => Number(n) - 1));
        c.sinAsignar = c.sinAsignar.filter((s) => !fuera.has(s.i));
        return this.estado(token, idContratacion, usuario);
    },
};

export default cargaCodigoService;
