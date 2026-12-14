import path from 'path';
import { createRequire } from 'module';
import XLSX from 'xlsx';
import logger from '../utils/logger.js';
import { leerZip } from '../utils/zip.js';
import { textoEncabezado, verificacionActiva } from './codigoFormulario.js';

// Revisión documental · reemplazar un formato: antes de dejar obsoleto el formato vigente se revisa que el documento nuevo
// sea del mismo código (OI-FoGe-22, OI-FoMa-03…). Solo se mira el encabezado de cada hoja:
//   · PDF con texto: el texto del cuarto superior de cada página (sin OCR).
//   · PDF escaneado, JPG o PNG: OCR local de la franja de arriba (tesseract, la misma lectura del escaneo de Contrataciones).
//   · Word (.docx): el encabezado del documento; si no trae código ahí, el comienzo del cuerpo.
//   · Excel (.xlsx): las primeras filas de cada hoja.
// Regla: el primer código que aparece en el encabezado de cada hoja tiene que ser el esperado y ninguna hoja puede traer el
// de otro formato (el cuerpo de un formato puede citar otros códigos; por eso solo cuenta el primero de cada encabezado).

const MAX_HOJAS = 10; // basta con las primeras hojas para saber de qué formato es

export const TIPOS = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};
const POR_EXTENSION = Object.fromEntries(Object.entries(TIPOS).map(([m, e]) => [e, m]));
POR_EXTENSION.jpeg = 'image/jpeg';

/** Extensión admitida de un archivo subido (por su tipo o, si el navegador no lo dice, por su nombre); null si no se admite. */
export const extensionDe = (mimetype, nombre) => {
    if (TIPOS[mimetype]) return TIPOS[mimetype];
    const ext = path.extname(String(nombre || '')).slice(1).toLowerCase();
    return POR_EXTENSION[ext] ? (ext === 'jpeg' ? 'jpg' : ext) : null;
};
export const tipoDeExtension = (ext) => POR_EXTENSION[ext] || 'application/octet-stream';

// En los números el OCR a veces confunde letras parecidas: O→0, I/l/|→1, S→5, B→8, Z→2.
const DIGITO = { O: '0', o: '0', D: '0', I: '1', l: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2' };
// «OI-FoGe-22», tolerando lo que cambia el OCR: espacios, guiones distintos o ausentes y letras parecidas a números.
// Las fichas de Contrataciones traen «OI-FoGe/Rhu-16»: ahí la familia sigue con «/Rhu» y no calza la primera forma, sino
// la segunda («Rhu-16», también «Rnu» y letras parecidas a números), y se guarda como «OI-FoGe-Rhu-16».
const RE_CODIGO = /[O0]\s*[I1l|]\s*[-–—_.~]?\s*F\s*[o0]\s*([A-Za-z]{2})\s*[-–—_.~]?\s*([0-9OoDIl|iSsBZz]{1,2})(?![0-9A-Za-z])|R\s*[hn]\s*u\s*[-–—_.~:]?\s*([0-9OoDIl|iSsBZz]{1,2})(?![0-9])/g;

const numeroDe = (numero) => {
    const n = Number([...numero].map((c) => DIGITO[c] ?? c).join(''));
    return Number.isInteger(n) && n > 0 && n < 100 ? String(n).padStart(2, '0') : null;
};
const normalizar = (familia, numero, rhu) => {
    if (rhu) { const n = numeroDe(rhu); return n ? `OI-FoGe-Rhu-${n}` : null; }
    const n = numeroDe(numero);
    return n ? `OI-Fo${familia[0].toUpperCase()}${familia[1].toLowerCase()}-${n}` : null;
};
/** Ficha de Contrataciones (OI-FoGe-Rhu-NN). */
export const esRhu = (codigo) => /^OI-FoGe-Rhu-\d{2}$/.test(String(codigo || ''));

/** Códigos de formato en un texto, en el orden en que aparecen («OI-FoGe-22», «OI-FoGe-Rhu-16»). */
export const codigosEnTexto = (texto) => {
    const lista = [];
    for (const m of String(texto || '').matchAll(RE_CODIGO)) {
        const c = normalizar(m[1], m[2], m[3]);
        if (c) lista.push(c);
    }
    return lista;
};

/** Código con la forma de la base («OI-FoGe-22») o null si no lo es. */
export const codigoNormalizado = (codigo) => codigosEnTexto(codigo)[0] ?? null;

/**
 * Decide con el primer código del encabezado de cada hoja (null si no se vio): al menos una hoja con el esperado y
 * ninguna con otro. Las hojas sin código (continuaciones) no cuentan ni a favor ni en contra.
 */
export const evaluarCodigos = (esperado, porHoja) => {
    const e = codigoNormalizado(esperado);
    const leidos = porHoja.filter(Boolean);
    const otros = [...new Set(leidos.filter((c) => c !== e))];
    return { valido: leidos.includes(e) && otros.length === 0, visto: leidos.includes(e), otros };
};

const primero = (texto) => codigosEnTexto(texto)[0] ?? null;
const textoXml = (xml) => String(xml)
    .replace(/<w:tab\/>|<\/w:p>|<\/a:p>|<w:br\/>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Word: el primer código de cada encabezado; si ningún encabezado lo trae, el del comienzo del cuerpo. */
const codigosDocx = (buffer) => {
    const partes = leerZip(buffer, (n) => /^word\/(header\d*|document)\.xml$/.test(n));
    const encabezados = partes.filter((p) => p.nombre.startsWith('word/header')).map((p) => primero(textoXml(p.datos.toString('utf8'))));
    if (encabezados.some(Boolean)) return encabezados;
    const cuerpo = partes.find((p) => p.nombre === 'word/document.xml');
    return [cuerpo ? primero(textoXml(cuerpo.datos.toString('utf8')).slice(0, 3000)) : null];
};

/** Excel: el primer código de las primeras filas (y del encabezado de impresión) de cada hoja. */
const codigosXlsx = (buffer) => {
    const libro = XLSX.read(buffer, { type: 'buffer', sheetRows: 15, bookFiles: false });
    return libro.SheetNames.slice(0, MAX_HOJAS).map((nombre) => {
        const hoja = libro.Sheets[nombre];
        const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false, defval: '' });
        return primero(filas.map((f) => f.join(' ')).join('\n'));
    });
};

/** PDF: el texto del cuarto superior de cada página; [] si el PDF no trae texto (escaneado). */
const codigosPdfTexto = async (buffer) => {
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
        const porHoja = [];
        let conTexto = false;
        for (let n = 1; n <= Math.min(doc.numPages, MAX_HOJAS); n++) {
            const pagina = await doc.getPage(n);
            const { height } = pagina.getViewport({ scale: 1 });
            const { items } = await pagina.getTextContent();
            if (items.some((i) => String(i.str || '').trim())) conTexto = true;
            // De arriba hacia abajo (en PDF la y crece hacia arriba) y solo el cuarto superior.
            const arriba = items.filter((i) => i.transform && i.transform[5] >= height * 0.75)
                .sort((a, b) => (b.transform[5] - a.transform[5]) || (a.transform[4] - b.transform[4]));
            porHoja.push(primero(arriba.map((i) => i.str).join(' ')));
            pagina.cleanup();
        }
        return conTexto ? porHoja : [];
    } finally {
        await tarea.destroy();
    }
};

/** OCR del encabezado de cada imagen (hasta MAX_HOJAS). */
const codigosOcr = async (imagenes) => {
    const porHoja = [];
    for (const img of imagenes.slice(0, MAX_HOJAS)) porHoja.push(primero(await textoEncabezado(img, (t) => !!primero(t))));
    return porHoja;
};

/**
 * Primer código del encabezado de cada hoja del documento. `verificado: false` cuando hacía falta OCR y está apagado
 * (ESCANEO_VERIFICAR_CODIGO=0): entonces no se pudo revisar. Lanza error si el archivo no se puede leer.
 */
export const leerCodigos = async (buffer, ext) => {
    if (ext === 'docx') return { porHoja: codigosDocx(buffer), verificado: true };
    if (ext === 'xlsx') return { porHoja: codigosXlsx(buffer), verificado: true };
    if (ext === 'pdf') {
        const porHoja = await codigosPdfTexto(buffer);
        if (porHoja.some(Boolean)) return { porHoja, verificado: true };
    }
    if (!verificacionActiva()) return { porHoja: [], verificado: false };
    // Se importa al usarlo: cargaCodigo arrastra el servicio de Contrataciones.
    const { paginasPdf } = await import('./cargaCodigo.service.js');
    const imagenes = ext === 'pdf' ? (await paginasPdf(buffer)).slice(0, MAX_HOJAS) : [buffer];
    const porHoja = await codigosOcr(imagenes);
    logger.info(`[RevisionDocumental] Códigos leídos por OCR: ${porHoja.map((c) => c ?? '—').join(', ')}`);
    return { porHoja, verificado: true };
};

/**
 * Versión y vigencia impresas en el encabezado («Versión 01 … Fecha Vigencia 20/06/2016 … Fecha Revisión 12/01/2026»),
 * como { version: 'Versión 01', fecha_vigencia: '2016-06-20', fecha_revision: '2026-01-12' }; null lo que no se vea.
 */
export const encabezadoEnTexto = (texto) => {
    const t = String(texto || '').replace(/\s+/g, ' ');
    const fecha = (s) => {
        const m = /(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(s || '');
        if (!m) return null;
        const anio = m[3].length === 2 ? `20${m[3]}` : m[3];
        const ymd = `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        return Number.isNaN(Date.parse(`${ymd}T00:00:00Z`)) ? null : ymd;
    };
    const v = /Versi[oó]n\s*(\d{1,3})/i.exec(t);
    return {
        version: v ? `Versión ${v[1].padStart(2, '0')}` : null,
        fecha_vigencia: fecha(/Fecha\s*Vigencia\s*([\d./-]+)/i.exec(t)?.[1]),
        fecha_revision: fecha(/Fecha\s*Revisi[oó]n\s*([\d./-]+)/i.exec(t)?.[1]),
    };
};

/** Encabezado de un PDF (su primera página) y cuántas páginas tiene. */
export const encabezadoPdf = async (buffer) => {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const tarea = getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, verbosity: 0 });
    try {
        const doc = await tarea.promise;
        const pagina = await doc.getPage(1);
        const texto = (await pagina.getTextContent()).items.map((i) => i.str ?? '').join(' ');
        return { ...encabezadoEnTexto(texto), paginas: doc.numPages };
    } finally {
        await tarea.destroy();
    }
};
