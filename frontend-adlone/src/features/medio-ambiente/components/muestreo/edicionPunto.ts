import type { CambioPedido, CoordenadaPedida, PuntoEdicion, TecnicaPedida } from '../../services/ficha.service';
import { cambiosDeEquipos } from './EquiposEditor';

export type Tipo = 'fecha' | 'hora' | 'numero' | 'texto' | 'sino';
export interface Campo { campo: string; etiqueta: string; tipo: Tipo; soloSiTiene?: boolean; soloNoPuntual?: boolean }

// Los mismos campos que el servidor deja corregir (utils/enmiendas.js). Las lecturas (temperatura, pH, totalizador) solo se corrigen si ya hay un valor.
export const GRUPOS: Array<{ titulo: string; campos: Campo[] }> = [
    { titulo: 'Inicio del muestreo', campos: [
        { campo: 'ma_muestreo_fechai', etiqueta: 'Fecha', tipo: 'fecha' }, { campo: 'ma_muestreo_horai', etiqueta: 'Hora', tipo: 'hora' },
        { campo: 'ma_temperaturai', etiqueta: 'Temperatura (°C)', tipo: 'numero', soloSiTiene: true }, { campo: 'ma_phi', etiqueta: 'pH', tipo: 'numero', soloSiTiene: true },
    ] },
    { titulo: 'Término del muestreo', campos: [
        { campo: 'ma_muestreo_fechat', etiqueta: 'Fecha', tipo: 'fecha', soloNoPuntual: true }, { campo: 'ma_muestreo_horat', etiqueta: 'Hora', tipo: 'hora', soloNoPuntual: true },
        { campo: 'ma_temperaturat', etiqueta: 'Temperatura (°C)', tipo: 'numero', soloSiTiene: true, soloNoPuntual: true }, { campo: 'ma_pht', etiqueta: 'pH', tipo: 'numero', soloSiTiene: true, soloNoPuntual: true },
    ] },
    { titulo: 'Muestra compuesta', campos: [
        { campo: 'ma_fecha_compuesta', etiqueta: 'Fecha', tipo: 'fecha', soloSiTiene: true }, { campo: 'ma_hora_compuesta', etiqueta: 'Hora', tipo: 'hora', soloSiTiene: true },
        { campo: 'ma_temperatura_compuesta', etiqueta: 'Temperatura (°C)', tipo: 'numero', soloSiTiene: true }, { campo: 'ma_ph_compuesta', etiqueta: 'pH', tipo: 'numero', soloSiTiene: true },
    ] },
    { titulo: 'Otros datos', campos: [
        { campo: 'totalizador_inicio', etiqueta: 'Totalizador de inicio', tipo: 'numero', soloSiTiene: true }, { campo: 'totalizador_final', etiqueta: 'Totalizador final', tipo: 'numero', soloSiTiene: true },
        { campo: 'vdd', etiqueta: 'VDD', tipo: 'numero', soloSiTiene: true }, { campo: 'id_archivo_terreno', etiqueta: 'ID del archivo de terreno', tipo: 'texto', soloSiTiene: true },
        { campo: 'condicionmedicion_flujolaminar', etiqueta: 'Flujo laminar', tipo: 'sino' }, { campo: 'condicionmedicion_velocidaduniforme', etiqueta: 'Velocidad uniforme', tipo: 'sino' },
        { campo: 'condicionmedicion_observacion', etiqueta: 'Observaciones de las condiciones de medición', tipo: 'texto' },
        { campo: 'observaciones_muestreador', etiqueta: 'Observaciones de instalación', tipo: 'texto' },
        { campo: 'observaciones_muestreador2', etiqueta: 'Observaciones de retiro', tipo: 'texto', soloNoPuntual: true },
    ] },
];

export const tiene = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '';
export const normalizar = (c: Campo, v: unknown): string => {
    const t = String(v ?? '').trim();
    if (c.tipo === 'hora') { const m = /^(\d{1,2}):(\d{2})/.exec(t); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : t; }
    if (c.tipo === 'fecha') return t.slice(0, 10);
    if (c.tipo === 'numero') return t.replace(',', '.');
    if (c.tipo === 'sino') return t.toUpperCase() === 'S' ? 'S' : 'N';
    return t;
};
// Se guarda como «<zona> UTM <norte>E <este>S» (la E y la S son solo separadores; el primer número es el Norte)
const FORMATO_GUARDADO = /^\s*(.*?)\s*UTM\s+([\d.,]+)\s*E\s+([\d.,]+)\s*S\s*$/i;
export const leerCoordenadas = (t: unknown) => { const m = String(t ?? '').match(FORMATO_GUARDADO); return m ? { zona: m[1], norte: m[2], este: m[3] } : { zona: '', norte: '', este: '' }; };
export const soloNumero = (t: string) => t.replace(/[^\d.,]/g, '');

export const esPuntualDe = (p: PuntoEdicion) => p.tipo.toLowerCase() === 'puntual';
export const camposEquipos = (p: PuntoEdicion) => (esPuntualDe(p) ? ['equipos'] : ['equipos_instalacion', 'equipos_retiro']);

/** Los grupos de campos que se muestran de ese punto (las lecturas solo si el muestreador las ingresó). */
export function gruposDe(p: PuntoEdicion) {
    const puntual = esPuntualDe(p);
    return GRUPOS.map((g) => ({ ...g, campos: g.campos.filter((c) => !(c.soloNoPuntual && puntual) && !(c.soloSiTiene && !tiene(p.campos[c.campo]))) })).filter((g) => g.campos.length > 0);
}

export interface Edicion { valores: Record<string, string>; coord: { zona: string; norte: string; este: string }; eq: Record<string, number[]>; term: Record<string, number | null>; tec: Record<number, string> }

/** Lo que hay guardado hoy en el punto, como punto de partida de la edición. */
export function edicionInicial(p: PuntoEdicion): Edicion {
    const valores: Record<string, string> = {};
    for (const g of gruposDe(p)) for (const c of g.campos) valores[c.campo] = normalizar(c, p.campos[c.campo]);
    return {
        valores, coord: leerCoordenadas(p.ma_coordenadas),
        eq: p.equipos ? { ...p.equipos.usados } : {}, term: p.equipos ? { ...p.equipos.termometros } : {},
        tec: Object.fromEntries(p.tecnicas.map((t) => [t.id_tecnica, t.valor])),
    };
}

export interface CambioVisible { etiqueta: string; antes: string; despues: string }
export interface CambiosDePunto { cambios: CambioPedido[]; tecnicas: TecnicaPedida[]; coordenadas: CoordenadaPedida[]; visibles: CambioVisible[]; error: string }

const VACIO = 'Sin dato';
const textoSN = (v: string) => (v === 'S' ? 'Sí' : 'No');

/** Qué cambió en ese punto respecto de lo guardado: lo que se envía al servidor, cómo mostrarlo y por qué no se puede guardar (si no se puede). */
export function cambiosDePunto(p: PuntoEdicion, e: Edicion): CambiosDePunto {
    const id = p.id_agendamam;
    const orig = edicionInicial(p);
    const cambios: CambioPedido[] = [];
    const tecnicas: TecnicaPedida[] = [];
    const visibles: CambioVisible[] = [];
    let error = '';

    for (const g of gruposDe(p)) for (const c of g.campos) {
        const antes = orig.valores[c.campo] ?? '';
        const ahora = e.valores[c.campo] ?? '';
        if (ahora === antes) continue;
        cambios.push({ id_agendamam: id, campo: c.campo, valor: ahora, antes: antes || null });
        visibles.push({ etiqueta: `${g.titulo}: ${c.etiqueta}`, antes: (c.tipo === 'sino' ? textoSN(antes) : antes) || VACIO, despues: (c.tipo === 'sino' ? textoSN(ahora) : ahora) || VACIO });
    }

    const o = orig.coord;
    const cambioCoord = e.coord.zona !== o.zona || e.coord.norte !== o.norte || e.coord.este !== o.este;
    const coordenadas: CoordenadaPedida[] = cambioCoord ? [{ id_agendamam: id, zona: e.coord.zona, utmNorte: e.coord.norte, utmEste: e.coord.este }] : [];
    if (cambioCoord) {
        const texto = (c: typeof o) => (c.zona || c.norte || c.este ? `${c.zona} Este ${c.este}E Norte ${c.norte}N` : VACIO);
        visibles.push({ etiqueta: 'Ubicación del punto', antes: texto(o), despues: texto(e.coord) });
        if (!e.coord.zona || !e.coord.norte || !e.coord.este) error = 'Falta la zona, el Este o el Norte de la ubicación.';
    }

    if (p.equipos) {
        const eq = cambiosDeEquipos(id, p.equipos, camposEquipos(p), e.eq, e.term);
        const nombre = (n: number) => p.equipos?.equipos.find((x) => x.id_equipo === n)?.nombre || `Equipo ${n}`;
        const lista = (txt: string | null) => (txt ? txt.split(',').map((n) => nombre(Number(n))).join(', ') : 'Sin equipos');
        for (const c of eq.cambios) {
            cambios.push(c);
            const esTermometro = c.campo.startsWith('temperatura_fc');
            const etiqueta = esTermometro ? (c.campo === 'temperatura_fc_instalacion' ? 'Termómetro de instalación' : 'Termómetro') : ({ equipos: 'Equipos usados', equipos_instalacion: 'Equipos de instalación', equipos_retiro: 'Equipos de retiro' } as Record<string, string>)[c.campo] || c.campo;
            visibles.push({ etiqueta, antes: lista(c.antes), despues: lista(c.valor) });
        }
        if (eq.error && !error) error = eq.error;
    }

    for (const t of p.tecnicas) {
        const ahora = (e.tec[t.id_tecnica] ?? '').trim();
        if (ahora === t.valor.trim()) continue;
        if (!ahora) { if (!error) error = `${t.nombre} no puede quedar sin valor.`; continue; }
        tecnicas.push({ id_agendamam: id, id_tecnica: t.id_tecnica, valor: ahora, antes: t.valor });
        visibles.push({ etiqueta: `Terreno: ${t.nombre}`, antes: t.valor || VACIO, despues: ahora });
    }
    return { cambios, tecnicas, coordenadas, visibles, error };
}
