import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Fichas Gestión de Calidad: los formularios OI-FoGe-Rhu (recursos humanos) que entregó Gestión de Calidad, para verlos
// en ADL One. Viven en api-backend-adlone/fichas-gestion-calidad/:
//   originales/  los archivos tal como se entregaron (.doc, .docx, .odt). No se editan ni se generan: son copias exactas.
//   pdf/         una vista en PDF de cada uno (mismo nombre, extensión .pdf), generada con Word desde una copia temporal para
//                poder mostrarlos en el navegador. Como en las demás fichas de ADL One, la vista va sin la tabla «Elaborado por /
//                Revisado por / Aprobado por» (se borra de la copia antes de convertir). Es solo para mirar: el formulario oficial
//                sigue siendo el original, que no se toca.
// Para agregar o reemplazar un formulario se copia el original a originales/ y su PDF a pdf/; la lista se arma sola.

const BASE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fichas-gestion-calidad');
const DIR_ORIGINALES = path.join(BASE, 'originales');
const DIR_PDF = path.join(BASE, 'pdf');
const EXTENSIONES = ['.doc', '.docx', '.odt', '.pdf'];

// «OI-FoGe-Rhu-01 (Plantilla de Contratación) v01» → código, nombre y versión, tal como vienen en el nombre del archivo.
const RE_NOMBRE = /^(OI-[A-Za-z]+(?:-[A-Za-z]+)?-\d+)\s*\(\s*([^)]*?)\s*(?:\)\s*(.*))?$/;
const numero = (codigo) => Number(/-(\d+)$/.exec(codigo || '')?.[1] ?? 9999);

// Grupos en que se muestran, en este orden, según el número del formulario (OI-FoGe-Rhu-NN). Uno nuevo que no esté
// en la lista queda en «Otros formularios» hasta que se le asigne grupo.
const GRUPOS = [
    ['Contratación e ingreso', [1, 2, 3, 12, 13, 14, 16, 40, 43]],
    ['Capacitación', [5, 6, 7, 9, 10, 18]],
    ['Seguridad', [15, 17, 28, 31]],
    ['Planes de entrenamiento', [11, 33, 36, 37, 38, 41, 44]],
    ['Evaluaciones y autorización de competencias', [4, 20, 21, 24, 25, 26, 27, 42]],
    ['Supervisión y monitoreo', [29, 34, 35, 39]],
];
const OTROS = 'Otros formularios';
const grupoDe = (codigo) => GRUPOS.find(([, nums]) => nums.includes(numero(codigo)))?.[0] ?? OTROS;
const ordenGrupo = (grupo) => { const i = GRUPOS.findIndex(([g]) => g === grupo); return i === -1 ? GRUPOS.length : i; };
const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });

const leerFichas = () => {
    if (!fs.existsSync(DIR_ORIGINALES)) return [];
    return fs.readdirSync(DIR_ORIGINALES, { withFileTypes: true })
        .filter((e) => e.isFile() && EXTENSIONES.includes(path.extname(e.name).toLowerCase()) && !e.name.startsWith('~$'))
        .map((e) => {
            const ext = path.extname(e.name);
            const base = e.name.slice(0, -ext.length);
            const m = RE_NOMBRE.exec(base);
            const codigo = m ? m[1] : base;
            const pdf = ext.toLowerCase() === '.pdf' ? path.join(DIR_ORIGINALES, e.name) : path.join(DIR_PDF, `${base}.pdf`);
            return {
                id: codigo,
                codigo,
                grupo: grupoDe(codigo),
                nombre: m ? m[2].trim() : base,
                version: m && m[3] ? m[3].trim() : null,
                archivo: e.name,
                formato: ext.slice(1).toUpperCase(),
                tamano: fs.statSync(path.join(DIR_ORIGINALES, e.name)).size,
                tiene_vista: fs.existsSync(pdf),
                _pdf: pdf,
            };
        })
        .sort((a, b) => ordenGrupo(a.grupo) - ordenGrupo(b.grupo) || numero(a.codigo) - numero(b.codigo) || a.archivo.localeCompare(b.archivo, 'es'));
};

export const listar = () => leerFichas().map(({ _pdf, ...f }) => f);

/** Ficha tal como está en la carpeta (con la ruta de su PDF en _pdf), o null. Para Revisión documental y Contrataciones. */
export const fichaDeCarpeta = (codigo) => leerFichas().find((f) => f.id === codigo) || null;
/** Todas las fichas de la carpeta, con la ruta de su PDF en _pdf. */
export const fichasDeCarpeta = () => leerFichas();

/** Ruta de la vista PDF de una ficha. El id debe ser uno de la lista: nunca se arma una ruta con lo que llega. */
export const rutaVista = (id) => {
    const ficha = leerFichas().find((f) => f.id === id);
    if (!ficha) throw error('Ficha no encontrada.', 404);
    if (!ficha.tiene_vista) throw error('Esta ficha todavía no tiene vista para mostrar.', 404);
    return { ruta: ficha._pdf, nombre: `${path.parse(ficha.archivo).name}.pdf` };
};

// ---- Búsqueda dentro del contenido de los formularios ----
// El texto de cada vista PDF se extrae una vez y queda en memoria; si el archivo cambia (otra fecha de modificación) se vuelve
// a leer. Se quitan el encabezado y el pie que repiten todos los formularios, para que «calidad» o «documento» no los
// encuentre a todos.
const textos = new Map(); // id → { mtime, texto }
const REPETIDO = [
    /Este documento es v[aá]lido s[oó]lo.{0,250}?controlados\.?/gi,
    /La copia original administrada.{0,80}?correspondientes\./gi,
    /Versi[oó]n\s*\d+\s*Fecha Vigencia\s*[\d/]+\s*Fecha Revisi[oó]n\s*[\d/]+/gi,
];

export const normalizar = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Versión para buscar de un texto que mide lo mismo que el original, letra por letra (á→a, Ñ→n), para que una posición
 * encontrada sirva para cortar el extracto del texto con tildes. Una letra que cambiaría de largo se deja como está.
 */
export const planoMismoLargo = (texto) => texto.replace(/[^ -~]/g, (c) => {
    const b = normalizar(c);
    return b.length === c.length ? b : c;
}).toLowerCase();

const textoDe = async (ficha) => {
    const mtime = fs.statSync(ficha._pdf).mtimeMs;
    const guardado = textos.get(ficha.id);
    if (guardado && guardado.mtime === mtime) return guardado.texto;
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const tarea = getDocument({ data: new Uint8Array(fs.readFileSync(ficha._pdf)), isEvalSupported: false, verbosity: 0 });
    try {
        const doc = await tarea.promise;
        const partes = [];
        for (let n = 1; n <= doc.numPages; n++) {
            const pagina = await doc.getPage(n);
            partes.push((await pagina.getTextContent()).items.map((i) => i.str ?? '').join(' '));
            pagina.cleanup();
        }
        let texto = partes.join(' ').normalize('NFC').replace(/\s+/g, ' ');
        for (const re of REPETIDO) texto = texto.replace(re, ' ');
        texto = texto.replace(/\s+/g, ' ').trim();
        textos.set(ficha.id, { mtime, texto });
        return texto;
    } finally {
        await tarea.destroy();
    }
};

/** Extracto del texto alrededor de la posición `i`, con `margen` letras a cada lado. */
export const extracto = (texto, i, largo, margen = 70) => {
    const desde = Math.max(0, i - margen), hasta = Math.min(texto.length, i + largo + margen);
    return `${desde > 0 ? '…' : ''}${texto.slice(desde, hasta).trim()}${hasta < texto.length ? '…' : ''}`;
};

/**
 * Formularios cuyo contenido incluye `q` (sin distinguir mayúsculas ni tildes): id, cuántas veces aparece y un extracto
 * de la primera. Los que no tienen vista PDF no se pueden leer y quedan fuera.
 */
export const buscar = async (q) => {
    const consulta = normalizar(String(q ?? '').trim());
    if (consulta.length < 3) throw error('Escriba al menos 3 letras para buscar dentro de los formularios.');
    const resultados = [];
    for (const ficha of leerFichas().filter((f) => f.tiene_vista)) {
        let texto;
        try { texto = await textoDe(ficha); } catch { continue; }
        const plano = planoMismoLargo(texto);
        const primera = plano.indexOf(consulta);
        if (primera === -1) continue;
        let veces = 0;
        for (let i = primera; i !== -1; i = plano.indexOf(consulta, i + consulta.length)) veces++;
        resultados.push({ id: ficha.id, veces, extracto: extracto(texto, primera, consulta.length) });
    }
    return resultados;
};

export default { listar, rutaVista, buscar };
