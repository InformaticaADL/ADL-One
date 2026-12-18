import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { createRequire } from 'module';
import auditService from './audit.service.js';
import logger from '../utils/logger.js';

// Documentos protegidos de G. Calidad → Calidad: se ven en ADL One pero no se descargan, guardan ni imprimen.
//
// El archivo original nunca se guarda ni sale del servidor. Al publicarlo se convierte cada página en una imagen,
// que queda en <UPLOAD_PATH>/documentos-protegidos/<id>/ con su meta.json, y el original se descarta. El visor pide
// las páginas de a una (con la sesión) y las pinta sobre un lienzo con la marca de agua. Cada apertura, publicación
// y eliminación queda en el registro de uso (App_Audit_Log).
//
// Se publica un PDF desde la pantalla (Informática o administradores). Un ODT/DOCX se convierte primero a PDF con
// LibreOffice, si el servidor lo tiene (LIBREOFFICE_PATH o la ruta de instalación habitual); si no, se pide en PDF.
// También se puede publicar a mano con scripts/preparar_documento_protegido.py.
//
// Límite honesto: nada impide fotografiar la pantalla o hacer una captura; para eso está la marca de agua.

const carpeta = () => path.join(process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads'), 'documentos-protegidos');
const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const ID_VALIDO = /^[a-z0-9-]{1,60}$/;
const ANCHO_PX = 1600;      // nítida en pantalla completa, sin llegar a calidad de impresión
const CALIDAD_JPG = 82;
const MAX_PAGINAS = 300;
export const EXTENSIONES = ['.pdf', '.odt', '.docx', '.doc'];

const leerMeta = (id) => {
    if (!ID_VALIDO.test(String(id || ''))) throw error('Documento no encontrado.', 404);
    const archivo = path.join(carpeta(), id, 'meta.json');
    if (!fs.existsSync(archivo)) throw error('Documento no encontrado.', 404);
    const m = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    return {
        id, titulo: String(m.titulo || id), paginas: Number(m.paginas) || 0, ancho: Number(m.ancho) || ANCHO_PX, alto: Number(m.alto) || 900,
        publicado: m.publicado || null, publicado_por: m.publicado_por || null,
    };
};

const slug = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 45) || 'documento';

const auditar = (usuario, evento, id, descripcion) => auditService.log({
    usuario_id: Number(usuario.id),
    area_key: 'calidad',
    modulo_nombre: 'Documentos protegidos',
    evento_tipo: evento,
    entidad_nombre: 'documento_protegido',
    entidad_id: id,
    descripcion_humana: descripcion.slice(0, 500),
    severidad: evento === 'ELIMINACION' ? 2 : 1,
});

// ── Conversión ──────────────────────────────────────────────────────────────────────────────────────────────────

/** LibreOffice instalado en el servidor (para ODT/DOCX), o null. */
const rutaLibreOffice = () => [
    process.env.LIBREOFFICE_PATH,
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    '/usr/bin/soffice', '/usr/bin/libreoffice', '/usr/lib/libreoffice/program/soffice',
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
].find((p) => p && fs.existsSync(p)) || null;

export const aPdf = async (buffer, extension, trabajo) => {
    if (extension === '.pdf') return buffer;
    const soffice = rutaLibreOffice();
    if (!soffice) {
        throw error('Este servidor no puede convertir documentos de Word u OpenDocument. Ábralo y guárdelo como PDF (Archivo → Exportar como PDF), y súbalo así.', 415);
    }
    const entrada = path.join(trabajo, `documento${extension}`);
    fs.writeFileSync(entrada, buffer);
    await new Promise((resolve, reject) => execFile(soffice, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', trabajo, entrada],
        { timeout: 120000, windowsHide: true }, (e) => (e ? reject(e) : resolve())));
    const salida = path.join(trabajo, 'documento.pdf');
    if (!fs.existsSync(salida)) throw error('No se pudo convertir el documento a PDF. Súbalo en PDF.', 422);
    return fs.readFileSync(salida);
};

/** Cada página del PDF como JPG en `destino`. Devuelve { paginas, ancho, alto } de la primera. */
const aImagenes = async (pdf, destino) => {
    const require = createRequire(import.meta.url);
    const raiz = path.dirname(require.resolve('pdfjs-dist/package.json'));
    // En Node, pdfjs lee fuentes, cmaps y wasm del disco: rutas de archivo con «/» y la barra final (también en Windows), no URLs.
    const dir = (d) => `${path.join(raiz, d).split(path.sep).join('/')}/`;
    const [{ getDocument }, { createCanvas }] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('@napi-rs/canvas')]);
    const tarea = getDocument({
        data: new Uint8Array(pdf), standardFontDataUrl: dir('standard_fonts'), cMapUrl: dir('cmaps'), cMapPacked: true,
        wasmUrl: dir('wasm'), isEvalSupported: false,
    });
    const doc = await tarea.promise;
    try {
        if (doc.numPages > MAX_PAGINAS) throw error(`El documento tiene ${doc.numPages} páginas: el máximo es ${MAX_PAGINAS}.`);
        let primera = null;
        for (let n = 1; n <= doc.numPages; n++) {
            const pagina = await doc.getPage(n);
            const base = pagina.getViewport({ scale: 1 });
            const vista = pagina.getViewport({ scale: ANCHO_PX / base.width });
            const lienzo = createCanvas(Math.round(vista.width), Math.round(vista.height));
            const ctx = lienzo.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, lienzo.width, lienzo.height);
            await pagina.render({ canvasContext: ctx, viewport: vista, canvas: lienzo }).promise;
            fs.writeFileSync(path.join(destino, `pagina-${String(n).padStart(3, '0')}.jpg`), await lienzo.encode('jpeg', CALIDAD_JPG));
            primera ??= { ancho: lienzo.width, alto: lienzo.height };
            pagina.cleanup();
        }
        return { paginas: doc.numPages, ...primera };
    } finally {
        await tarea.destroy();
    }
};

// ── Servicio ────────────────────────────────────────────────────────────────────────────────────────────────────

const documentosProtegidosService = {
    listar() {
        const base = carpeta();
        if (!fs.existsSync(base)) return [];
        return fs.readdirSync(base, { withFileTypes: true })
            .filter((d) => d.isDirectory() && ID_VALIDO.test(d.name) && fs.existsSync(path.join(base, d.name, 'meta.json')))
            .map((d) => leerMeta(d.name))
            .sort((a, b) => String(b.publicado).localeCompare(String(a.publicado)));
    },

    /** Datos para abrir el visor. Queda registrado quién lo abrió. */
    abrir(id, usuario) {
        const meta = leerMeta(id);
        auditar(usuario, 'VISUALIZACION', meta.id, `${usuario.name || 'Usuario'} abrió «${meta.titulo}» (solo lectura)`);
        return meta;
    },

    /** Ruta de la imagen de una página (1..n), validada para no salir de la carpeta del documento. */
    pagina(id, n) {
        const meta = leerMeta(id);
        const num = Number(n);
        if (!Number.isInteger(num) || num < 1 || num > meta.paginas) throw error('Página no encontrada.', 404);
        const archivo = path.join(carpeta(), id, `pagina-${String(num).padStart(3, '0')}.jpg`);
        if (!fs.existsSync(archivo)) throw error('Página no encontrada.', 404);
        return archivo;
    },

    /**
     * Publica un documento: lo convierte en imágenes de página y descarta el original.
     * archivo: { buffer, originalname } (multer en memoria).
     */
    async publicar({ titulo, archivo }, usuario) {
        const nombre = String(titulo || '').replace(/\s+/g, ' ').trim().slice(0, 150);
        if (!nombre) throw error('Escriba el título con que se verá el documento.');
        if (!archivo?.buffer?.length) throw error('Seleccione el archivo.');
        const extension = path.extname(String(archivo.originalname || '')).toLowerCase();
        if (!EXTENSIONES.includes(extension)) throw error('Formato no permitido: suba un PDF, ODT o DOCX.', 415);
        if (extension === '.pdf' && archivo.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw error('El archivo no es un PDF válido.');

        const id = `${slug(nombre)}-${Date.now().toString(36)}`;
        const destino = path.join(carpeta(), id);
        const trabajo = fs.mkdtempSync(path.join(os.tmpdir(), 'adl-doc-'));
        const temporal = `${destino}.tmp`;
        try {
            const pdf = await aPdf(archivo.buffer, extension, trabajo);
            fs.mkdirSync(temporal, { recursive: true });
            const { paginas, ancho, alto } = await aImagenes(pdf, temporal);
            const meta = { id, titulo: nombre, paginas, ancho, alto, publicado: new Date().toISOString(), publicado_por: usuario.name || null };
            fs.writeFileSync(path.join(temporal, 'meta.json'), JSON.stringify(meta, null, 2));
            fs.renameSync(temporal, destino);
            auditar(usuario, 'PUBLICACION', id, `${usuario.name || 'Usuario'} publicó «${nombre}» (${paginas} páginas, desde ${extension.slice(1).toUpperCase()})`);
            logger.info(`Documento protegido publicado: ${id} (${paginas} páginas) por ${usuario.id}`);
            return leerMeta(id);
        } catch (e) {
            fs.rmSync(temporal, { recursive: true, force: true });
            if (e.statusCode) throw e;
            logger.error('No se pudo convertir el documento protegido:', e);
            throw error('No se pudo leer el documento. Revise que no esté dañado ni protegido con contraseña.', 422);
        } finally {
            fs.rmSync(trabajo, { recursive: true, force: true }); // el original no se guarda
        }
    },

    /** Quita un documento publicado (sus imágenes). Queda en el registro de uso. */
    eliminar(id, usuario) {
        const meta = leerMeta(id);
        fs.rmSync(path.join(carpeta(), meta.id), { recursive: true, force: true });
        auditar(usuario, 'ELIMINACION', meta.id, `${usuario.name || 'Usuario'} quitó «${meta.titulo}» de los documentos protegidos`);
        return { id: meta.id };
    },
};

export default documentosProtegidosService;
