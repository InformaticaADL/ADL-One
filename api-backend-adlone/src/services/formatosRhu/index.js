import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Esquemas de llenado de los formularios OI-FoGe-Rhu (un JSON por formulario, Rhu-XX.json, en esta carpeta).
// Cada esquema dice qué campos tiene el formulario (para la pantalla, a la izquierda) y dónde va cada valor en el
// PDF original (para el documento, a la derecha). Rhu-43, Rhu-02, Rhu-14 y Rhu-01 tienen llenado propio en
// contrataciones.pdf.js y no usan esquema. Formato: ver README.md en esta carpeta.

const DIR = path.dirname(fileURLToPath(import.meta.url));

const leer = () => {
    const esquemas = {};
    for (const f of fs.readdirSync(DIR)) {
        if (!/^Rhu-\d+\.json$/.test(f)) continue;
        try {
            const e = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
            esquemas[e.codigo || f.replace(/\.json$/, '')] = e;
        } catch (err) {
            // Un esquema mal escrito no debe botar el servidor: ese formulario queda sin llenado.
            console.error(`[formatosRhu] No se pudo leer ${f}: ${err.message}`);
        }
    }
    return esquemas;
};

export const ESQUEMAS = leer();

/** Todos los campos de un esquema, en orden. */
export const camposDe = (esquema) => (esquema?.secciones ?? []).flatMap((s) => s.campos ?? []);

/** Claves de los campos marcados como confidenciales (se guardan cifrados). */
export const confidencialesDeEsquema = (esquema) => camposDe(esquema).filter((c) => c.confidencial).map((c) => c.clave);

const vacio = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Esquema para la pantalla: los mismos campos, sin las posiciones del PDF (solo las usa el servidor al llenarlo). */
export const esquemaPublico = (e) => {
    const sinPdf = (c) => {
        const { pdf: _pdf, ...resto } = c;
        if (Array.isArray(resto.opciones)) resto.opciones = resto.opciones.map(({ pdf: _p, x: _x, ...o }) => o);
        if (Array.isArray(resto.filas)) resto.filas = resto.filas.map((f) => (typeof f === 'object' ? { clave: f.clave, texto: f.texto } : f));
        if (Array.isArray(resto.columnas)) resto.columnas = resto.columnas.map(({ x: _x, ancho: _a, tamano: _t, ...col }) => col);
        delete resto.obs;
        return { ...resto, ...(c.obs ? { conObservacion: true } : {}) };
    };
    return { ...e, secciones: (e.secciones ?? []).map((s) => ({ ...s, campos: (s.campos ?? []).map(sinPdf) })) };
};

/** Etiquetas de los campos obligatorios que faltan para completar el formulario. */
export const faltantesObligatorios = (esquema, datos = {}) => camposDe(esquema)
    .filter((c) => c.requerido && vacio(datos[c.clave]))
    .map((c) => c.etiqueta || c.clave);
