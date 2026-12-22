// Arma las mediciones en terreno de un punto para la pantalla del muestreo completado: valor, cumplimiento, equipo usado, fotos y
// correcciones, todo junto en una fila por medición. Sin React, para poder probarlo.

export type Cumplimiento = 'cumple' | 'no_cumple' | 'sin_limite';

export interface Lectura {
    /** «Instalación», «Retiro» o «Compuesta» en las fichas compuestas; null en las puntuales (una sola lectura). */
    fase: string | null;
    valor: string;
    /** Temperatura: lo que marcó el termómetro y lo que se le sumó para llegar a la corregida. */
    leida?: string;
    correccion?: string;
}

export interface Correccion {
    tipo: 'EDICION' | 'ENMIENDA';
    numero: number | null;
    antes: string | null;
    despues: string | null;
    usuario: string;
    fecha: string;
    motivo: string;
}

export interface FotoMedicion { ruta: string; etiqueta: string }

export interface Medicion {
    clave: string;
    nombre: string;
    unidad: string;
    lecturas: Lectura[];
    cumplimiento: Cumplimiento;
    limite: string | null;
    equipo: { nombre: string; codigo: string } | null;
    fotos: FotoMedicion[];
    correcciones: Correccion[];
    observacion: string;
}

interface Analisis { parametro?: string; valor?: string; tipo_analisis?: string; id_tecnica?: number; cumplimiento?: string; limitemax_d?: number | null; limitemax_h?: number | null; observacion?: string | null }
interface Equipo { id_equipo?: number; nombre?: string; codigo?: string; que_mide?: string; tipoequipo?: string; usado_instalacion?: string; usado_retiro?: string }
interface Historial { tipo: 'EDICION' | 'ENMIENDA'; numero: number | null; motivo: string; usuario: string; fecha: string; cambios: Array<{ campo: string; antes: string | null; despues: string | null }> }

export interface DatosPunto {
    ficha: Record<string, any>;
    analisis?: Analisis[];
    equipos?: Equipo[];
    media?: { ma_fotografia?: string | null; fotos_medicion?: Array<{ ruta: string; parametro: string; fase: string | null }> } | null;
    documentos?: { historial?: Historial[] } | null;
}

const TEMPERATURA = 488;
const PH = 466;

/** «Óxígeno  Disuelto» → «oxigeno disuelto». */
export const normalizar = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const numero = (v: unknown) => {
    const n = parseFloat(String(v ?? '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
};

/** Valor como se lee en Chile: «9.0» → «9,0». Lo que no es número («Ausencia») queda igual. */
export const conComa = (v: unknown) => {
    const s = String(v ?? '').trim();
    return /^-?\d+(\.\d+)?$/.test(s) ? s.replace('.', ',') : s;
};

const unDecimal = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');

/** Texto del límite de la norma; null si la ficha no tiene (los dos en 0). */
export const textoLimite = (desde: unknown, hasta: unknown) => {
    const d = numero(desde) ?? 0;
    const h = numero(hasta) ?? 0;
    if (d === 0 && h === 0) return null;
    return `${conComa(String(d))} a ${conComa(String(h))}`;
};

/** Manda lo que guardó la app; si no guardó nada y hay límite, se calcula con el valor. */
export const cumplimientoDe = (guardado: unknown, valor: unknown, desde: unknown, hasta: unknown): Cumplimiento => {
    const g = normalizar(guardado);
    if (g === 'cumple') return 'cumple';
    if (g === 'no cumple') return 'no_cumple';
    if (!textoLimite(desde, hasta)) return 'sin_limite';
    const v = numero(valor);
    if (v === null) return 'sin_limite';
    return v >= (numero(desde) ?? 0) && v <= (numero(hasta) ?? 0) ? 'cumple' : 'no_cumple';
};

const PALABRAS_COMUNES = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'o', 'no', 'en', 'total', 'totales']);

/** Equipo con que se midió: la temperatura, el termómetro anotado; el resto, por lo que el equipo dice medir. */
function equipoDe(idTecnica: number, nombre: string, equipos: Equipo[], termometro: number) {
    const usados = equipos.filter((e) => e.usado_instalacion === 'S' || e.usado_retiro === 'S' || e.usado_instalacion === undefined);
    const ver = (e?: Equipo) => (e ? { nombre: String(e.nombre || e.tipoequipo || '').trim(), codigo: String(e.codigo || '').trim() } : null);
    if (idTecnica === TEMPERATURA) return ver(equipos.find((e) => Number(e.id_equipo) === termometro));
    const mide = (e: Equipo) => ` ${normalizar(e.que_mide)} `;
    if (idTecnica === PH) return ver(usados.find((e) => mide(e).includes(' ph ')));
    const palabras = normalizar(nombre).split(' ').filter((p) => p.length >= 4 && !PALABRAS_COMUNES.has(p));
    if (!palabras.length) return null;
    return ver(usados.find((e) => normalizar(e.que_mide) !== 'no aplica' && palabras.some((p) => mide(e).includes(` ${p}`))));
}

const FASE_FOTO: Record<string, string> = { inicio: 'Instalación', termino: 'Retiro', compuesta: 'Compuesta' };

/** El nombre de la foto trae el parámetro sin tildes y, en temperatura y pH, el momento («Temperatura inicio»). */
function separarFoto(parametro: string) {
    const n = normalizar(parametro);
    const m = /^(.*?)\s+(inicio|termino|compuesta)$/.exec(n);
    return m ? { base: m[1], momento: m[2] } : { base: n, momento: null };
}

const correspondeFoto = (base: string, medicion: string) => {
    const m = normalizar(medicion);
    return !!base && (m === base || m.startsWith(base + ' ') || base.startsWith(m + ' '));
};

/** Campo corregido → medición a la que pertenece. */
function claveDeCampo(campo: string) {
    if (/^ma_temperatura|^temperatura_fc/.test(campo)) return `tecnica_${TEMPERATURA}`;
    if (/^ma_ph/.test(campo)) return `tecnica_${PH}`;
    if (/^tecnica_\d+$/.test(campo)) return campo;
    return null;
}

/** Lecturas de temperatura o pH en una ficha compuesta (instalación, retiro y compuesta) o puntual (una). */
function lecturas(idTecnica: number, ficha: Record<string, any>, puntual: boolean, valorResultado: string): Lectura[] {
    const temp = idTecnica === TEMPERATURA;
    const campos = temp
        ? [['Instalación', 'ma_temperaturai', 'temperatura_corregidai'], ['Retiro', 'ma_temperaturat', 'temperatura_corregidat'], ['Compuesta', 'ma_temperatura_compuesta', 'temperatura_corregidacompuesta']]
        : [['Instalación', 'ma_phi'], ['Retiro', 'ma_pht'], ['Compuesta', 'ma_ph_compuesta']];
    const leer = ([fase, campo, corregida]: string[]): Lectura | null => {
        const valor = corregida ? ficha[corregida] : ficha[campo];
        if (numero(valor) === null) return null;
        const l: Lectura = { fase: puntual ? null : fase, valor: conComa(valor) };
        const leida = numero(ficha[campo]);
        if (corregida && leida !== null) {
            const dif = (numero(valor) as number) - leida;
            l.leida = conComa(ficha[campo]);
            l.correccion = `${dif < 0 ? '−' : '+'}${unDecimal(Math.abs(dif))}`;
        }
        return l;
    };
    const lista = (puntual ? campos.slice(0, 1) : campos).map(leer).filter((x): x is Lectura => !!x);
    return lista.length ? lista : [{ fase: null, valor: conComa(valorResultado) }];
}

export function armarMediciones(datos: DatosPunto): { mediciones: Medicion[]; otrasFotos: FotoMedicion[] } {
    const ficha = datos.ficha || {};
    const puntual = normalizar(ficha.tipo_fichaingresoservicio) === 'puntual';
    const terreno = (datos.analisis || []).filter((a) => a.tipo_analisis !== 'Laboratorio' && a.tipo_analisis !== 'CostoOperativo');
    const equipos = datos.equipos || [];
    const termometro = Number(ficha.temperatura_fc) || 0;
    const fotos = (datos.media?.fotos_medicion || []).map((f) => ({ ...f, ...separarFoto(f.parametro) }));
    const usadas = new Set<string>();

    const correcciones = new Map<string, Correccion[]>();
    for (const h of datos.documentos?.historial || []) {
        for (const c of h.cambios || []) {
            const clave = claveDeCampo(c.campo);
            if (!clave) continue;
            const lista = correcciones.get(clave) || [];
            lista.push({ tipo: h.tipo, numero: h.numero, antes: c.antes, despues: c.despues, usuario: h.usuario, fecha: h.fecha, motivo: h.motivo });
            correcciones.set(clave, lista);
        }
    }

    const mediciones = terreno.map((a): Medicion => {
        const id = Number(a.id_tecnica) || 0;
        const nombre = String(a.parametro || '').trim();
        const clave = id ? `tecnica_${id}` : `parametro_${normalizar(nombre)}`;
        const valor = String(a.valor ?? '');
        const propias = fotos.filter((f) => !usadas.has(f.ruta) && correspondeFoto(f.base, nombre));
        propias.forEach((f) => usadas.add(f.ruta));
        return {
            clave,
            nombre,
            unidad: id === TEMPERATURA ? '°C' : '',
            lecturas: id === TEMPERATURA || id === PH ? lecturas(id, ficha, puntual, valor) : [{ fase: null, valor: conComa(valor) }],
            cumplimiento: cumplimientoDe(a.cumplimiento, valor, a.limitemax_d, a.limitemax_h),
            limite: textoLimite(a.limitemax_d, a.limitemax_h),
            equipo: equipoDe(id, nombre, equipos, termometro),
            fotos: propias.map((f) => ({ ruta: f.ruta, etiqueta: [nombre, !puntual && f.momento ? FASE_FOTO[f.momento] : null].filter(Boolean).join(', ') })),
            correcciones: correcciones.get(clave) || [],
            observacion: String(a.observacion || '').trim(),
        };
    });
    // Temperatura y pH primero: son las que se miden en todos los puntos
    const orden = (m: Medicion) => (m.clave === `tecnica_${TEMPERATURA}` ? 0 : m.clave === `tecnica_${PH}` ? 1 : 2);
    mediciones.sort((x, y) => orden(x) - orden(y));
    const otrasFotos = fotos.filter((f) => !usadas.has(f.ruta)).map((f) => ({ ruta: f.ruta, etiqueta: f.parametro }));
    return { mediciones, otrasFotos };
}

/** Todas las fotos de un punto, en el orden de la vista del punto: primero las de cada medición y luego las del punto (instalación/retiro o «muestreo»). */
export function fotosDelPuntoDe(datos: DatosPunto): Array<{ ruta: string; etiqueta: string }> {
    const { mediciones, otrasFotos } = armarMediciones(datos);
    const puntual = normalizar(datos.ficha?.tipo_fichaingresoservicio) === 'puntual';
    const rutas = String(datos.media?.ma_fotografia || '').split(';').filter(Boolean);
    const esInstalacion = (p: string) => p.toLowerCase().includes('instalacion') || /_muestreo\.[a-z0-9]+$/i.test(p);
    const esRetiro = (p: string) => p.toLowerCase().includes('retiro');
    const unicas = (l: string[]) => l.filter((p, i) => l.indexOf(p) === i);
    const generales = puntual
        ? unicas(rutas.filter((p) => esInstalacion(p) || esRetiro(p))).map((ruta) => ({ ruta, etiqueta: 'Foto del punto' }))
        : [...rutas.filter(esInstalacion).map((ruta) => ({ ruta, etiqueta: 'Instalación' })), ...rutas.filter(esRetiro).map((ruta) => ({ ruta, etiqueta: 'Retiro' }))];
    return [...mediciones.flatMap((m) => m.fotos), ...generales, ...otrasFotos];
}
