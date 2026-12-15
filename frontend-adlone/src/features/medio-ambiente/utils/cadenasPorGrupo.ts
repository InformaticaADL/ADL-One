// Cadenas de custodia por GRUPO de análisis (la misma regla que la API de ADL SAMPLING, utils/cadenasPorGrupo.js).
// La API entrega los grupos con sus opciones (laboratorio y formato); aquí se calcula, para lo que se va eligiendo, qué cadenas resultan y si dos
// grupos coinciden en laboratorio y formato (entonces se decide si es una sola cadena o una por grupo).
import type { GrupoDeAnalisis, OpcionDeGrupo } from '../services/ficha.service';

export interface CadenaResultante {
    id_laboratorio: string;
    laboratorio: string;
    formato: 'hidrolab' | 'adl';
    grupos: string[];
    sufijo: string;
}

const opcionDe = (g: GrupoDeAnalisis, asignacion: Record<string, number>): OpcionDeGrupo => g.opciones.find((o) => o.n === asignacion[g.clave]) ?? g.opciones[0];

function cubos(grupos: GrupoDeAnalisis[], asignacion: Record<string, number>) {
    const mapa = new Map<string, { id_laboratorio: string; laboratorio: string; formato: 'hidrolab' | 'adl'; miembros: { clave: string; indice: number }[] }>();
    grupos.forEach((g, i) => {
        const o = opcionDe(g, asignacion);
        const llave = `${o.id_laboratorio}|${o.formato}`;
        if (!mapa.has(llave)) mapa.set(llave, { id_laboratorio: o.id_laboratorio, laboratorio: o.laboratorio, formato: o.formato, miembros: [] });
        mapa.get(llave)!.miembros.push({ clave: g.clave, indice: i + 1 });
    });
    return [...mapa.values()];
}

/** Grupos que van al mismo laboratorio y formato. */
export const coincidencias = (grupos: GrupoDeAnalisis[], asignacion: Record<string, number>) =>
    cubos(grupos, asignacion).filter((c) => c.miembros.length > 1)
        .map((c) => ({ id_laboratorio: c.id_laboratorio, laboratorio: c.laboratorio, formato: c.formato, grupos: c.miembros.map((m) => m.clave) }));

/** Cadenas que resultan: con `unir` los grupos que coinciden salen juntos; si no, una por grupo con el sufijo «GrupoN». */
export function cadenasDeAsignacion(grupos: GrupoDeAnalisis[], asignacion: Record<string, number>, unir = true): CadenaResultante[] {
    const cadenas: CadenaResultante[] = [];
    for (const c of cubos(grupos, asignacion)) {
        const base = { id_laboratorio: c.id_laboratorio, laboratorio: c.laboratorio, formato: c.formato };
        if (c.miembros.length === 1 || unir) cadenas.push({ ...base, grupos: c.miembros.map((m) => m.clave), sufijo: '' });
        else c.miembros.forEach((m) => cadenas.push({ ...base, grupos: [m.clave], sufijo: `Grupo${m.indice}` }));
    }
    return cadenas;
}

/** Los análisis que lleva una cadena, sin repetir y en el orden de los grupos. */
export function analisisDeCadena(grupos: GrupoDeAnalisis[], cadena: CadenaResultante): string[] {
    const nombres: string[] = [];
    for (const g of grupos) if (cadena.grupos.includes(g.clave)) g.analisis.forEach((a) => { if (!nombres.includes(a)) nombres.push(a); });
    return nombres;
}

export const nombreFormato = (formato: 'hidrolab' | 'adl') => (formato === 'hidrolab' ? 'formato Hidrolab' : 'formato ADL');
export const tituloDeOpcion = (o: { laboratorio: string; formato: 'hidrolab' | 'adl' }) => `${o.laboratorio}, ${nombreFormato(o.formato)}`;
