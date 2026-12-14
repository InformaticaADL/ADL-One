// Versiones de FoMa y cadenas de custodia que ADL SAMPLING respalda en «Anteriores» antes de rehacerlas por una enmienda.
// Aquí solo se leen: el documento vigente es el de la carpeta del muestreo; los de «Anteriores» no se imprimen ni se envían.
import fs from 'fs';
import path from 'path';

const CARPETA = 'Anteriores';
const RESPALDO = /^(.+)__antes_enmienda_(\d+)\.pdf$/i;

const tipoYEtiqueta = (base) => {
    if (/^FoMa_/i.test(base)) return { tipo: 'FoMa', label: /^FoMa_Grupo_/i.test(base) ? 'FoMa de puntos que comparten OI' : 'FoMa' };
    const planilla = /_planilla$/i.test(base);
    const resto = base.replace(/_planilla$/i, '').replace(/^CadenaCustodia(Visita)?_[^_]+_/i, '');
    return { tipo: 'Cadena de Custodia', label: `${resto.replace(/_/g, ' ')}, ${planilla ? 'formato Hidrolab' : 'formato ADL'}` };
};

/**
 * @param {string} raiz  carpeta raíz de las fotos (RUTA_FOTOS)
 * @param {Array} documentos  los vigentes, con `ruta` «/fotos/<carpeta>/<archivo>»; se les agrega `enmienda` y `desactualizado`
 * @param {string[]} carpetas  carpetas de muestreo donde buscar respaldos, además de las de los documentos
 * @returns {Array} las versiones anteriores, de la enmienda más reciente a la más antigua
 */
export function anotarVersiones(raiz, documentos, carpetas = []) {
    const deDocumentos = (documentos || []).map((d) => String(d.ruta || '').split('/')[2]);
    const anteriores = [];
    const ultimo = new Map(); // «carpeta/base» → { enmienda, mtimeMs }
    for (const carpeta of new Set([...carpetas, ...deDocumentos].filter(Boolean))) {
        const dir = path.join(raiz, carpeta, CARPETA);
        if (!fs.existsSync(dir)) continue;
        for (const archivo of fs.readdirSync(dir)) {
            const m = RESPALDO.exec(archivo);
            if (!m) continue;
            const [, base, numero] = m;
            const enmienda = Number(numero);
            const clave = `${carpeta}/${base}`.toLowerCase();
            if (!ultimo.has(clave) || ultimo.get(clave).enmienda < enmienda) {
                ultimo.set(clave, { enmienda, mtimeMs: fs.statSync(path.join(dir, archivo)).mtimeMs });
            }
            anteriores.push({ nombre: archivo, ruta: `/fotos/${carpeta}/${CARPETA}/${archivo}`, enmienda, ...tipoYEtiqueta(base) });
        }
    }
    for (const d of documentos || []) {
        const [, , carpeta, archivo] = String(d.ruta || '').split('/');
        const respaldo = archivo && ultimo.get(`${carpeta}/${archivo.replace(/\.pdf$/i, '')}`.toLowerCase());
        if (!respaldo) continue;
        d.enmienda = respaldo.enmienda;
        d.desactualizado = fs.statSync(path.join(raiz, carpeta, archivo)).mtimeMs <= respaldo.mtimeMs + 1000;
    }
    return anteriores.sort((a, b) => b.enmienda - a.enmienda || a.nombre.localeCompare(b.nombre));
}
