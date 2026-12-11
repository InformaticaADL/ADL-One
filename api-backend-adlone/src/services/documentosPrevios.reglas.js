// Documentos que el muestreador rellena antes de una visita (centro y día), definidos el 02-12-2026:
//   · OI-FoMa-19 (materiales y EPP): en todos los servicios.
//   · OI-FoMa-03 (muestreador automático): solo si algún punto es compuesto.
//   · OI-FoGe-26 (pH, oxígeno y cloro): solo si el servicio mide alguno de esos parámetros, y únicamente esas partes.
// Ningún campo es obligatorio (decisión del 02-12): el muestreador responde por lo que envía y puede revisarlo antes en la vista previa.
import { ITEMS_VERIF_EQUIPOS, BUFFERS_PH, ITEMS_MAU, ITEMS_MATERIALES, CARACTERISTICAS, esOtro } from './verificacionTerreno.items.js';

/** Técnicas de terreno de cada parte del OI-FoGe-26. */
export const TECNICAS = {
    ph: [466],
    oxigeno: [463, 604], // Oxígeno disuelto y % de saturación
    cloro: [363, 532], // Cloro libre y cloro total
};

export const DOCUMENTOS = {
    materiales: { codigo: 'OI-FoMa-19', nombre: 'Materiales y EPP' },
    mau: { codigo: 'OI-FoMa-03', nombre: 'Muestreador automático' },
    equipos: { codigo: 'OI-FoGe-26', nombre: 'Verificación de pH, oxígeno y cloro' },
};

const esCompuesta = (tipo) => /compuest/i.test(String(tipo || ''));

/** Partes del OI-FoGe-26 (pH, oxígeno, cloro) que mide este conjunto de puntos. */
const partesQueMide = (puntos) => {
    const medidas = new Set(puntos.flatMap((p) => p.tecnicas || []).map(Number));
    return Object.keys(TECNICAS).filter((parte) => TECNICAS[parte].some((id) => medidas.has(id)));
};

/** Qué puntos necesita cada documento: el FoMa-19 todos, el FoMa-03 los compuestos y el FoGe-26 los que miden pH, oxígeno o cloro. */
const NECESITA = {
    materiales: () => true,
    mau: (p) => esCompuesta(p.tipo_ficha),
    equipos: (p) => partesQueMide([p]).length > 0,
};

/**
 * Qué documentos pide una visita. `puntos` = [{ id_agendamam?, punto?, programa?, tipo_ficha, tecnicas: [id_tecnica de terreno] }].
 * Devuelve [{ tipo, codigo, nombre, partes?, agendas, donde }] en el orden en que se llenan. El documento se rellena una vez por visita, pero solo
 * se pide en los puntos que lo necesitan: `agendas` son sus ids y `donde` dice cuáles son y de qué programa.
 */
export const documentosDeVisita = (puntos = []) => {
    const aplicaA = (tipo) => puntos.filter(NECESITA[tipo]);
    const detalle = (tipo) => ({
        agendas: aplicaA(tipo).map((p) => p.id_agendamam).filter((id) => id !== undefined && id !== null).map(Number),
        donde: aplicaA(tipo).map((p) => ({ id_agendamam: p.id_agendamam ?? null, punto: p.punto ?? null, programa: p.programa ?? null })),
    });
    const partes = partesQueMide(puntos);
    const pedidos = [{ tipo: 'materiales', ...DOCUMENTOS.materiales, ...detalle('materiales') }];
    if (aplicaA('mau').length) pedidos.push({ tipo: 'mau', ...DOCUMENTOS.mau, ...detalle('mau') });
    if (partes.length) pedidos.push({ tipo: 'equipos', ...DOCUMENTOS.equipos, partes, ...detalle('equipos') });
    return pedidos;
};

/** Los tipos de documento que pide un solo punto (para mostrar o enlazar un documento ya hecho solo donde corresponde). */
export const tiposQueNecesita = (punto) => documentosDeVisita([punto]).map((d) => d.tipo);

const fallo = (mensaje) => ({ error: mensaje });
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const entero = (v) => (/^\d{1,10}$/.test(String(v ?? '')) ? Number(v) : null);
const decimal = (v) => {
    const s = String(v ?? '').trim().replace(',', '.');
    return /^-?\d{1,8}(\.\d{1,3})?$/.test(s) ? Number(s) : null;
};
const hora = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v ?? '')) ? String(v) : null);
const siNo = (v) => (v === true || v === false ? v : null);

/** Los puntos de la lista que vienen marcados como Cumple (C), No cumple (NC) o No aplica (NA). */
const marcas = (items, lista) => {
    const salida = {};
    for (const [clave] of lista) {
        if (['C', 'NC', 'NA'].includes(items?.[clave])) salida[clave] = items[clave];
    }
    return salida;
};

const campos = (origen, claves, max = 40) => {
    const salida = {};
    claves.forEach((c) => { const v = texto(origen?.[c], max); if (v) salida[c] = v; });
    return salida;
};

const materiales = (d) => {
    const marcados = {};
    ITEMS_MATERIALES.flatMap((g) => g.items).forEach(([clave]) => {
        if (d.items?.[clave] !== true) return;
        marcados[clave] = true;
        // Sin límite de largo: lo que no cabe en la línea del formulario se imprime completo al final.
        const escrito = esOtro(clave) ? String(d.items[`${clave}_texto`] ?? '').replace(/\s+/g, ' ').trim() : '';
        if (escrito) marcados[`${clave}_texto`] = escrito;
    });
    const caracteristica = CARACTERISTICAS.some(([c]) => c === d.caracteristica) ? d.caracteristica : null;
    const otro = caracteristica === 'OTROS' ? texto(d.caracteristica_otro, 100) : '';
    return {
        campos: {
            items: marcados, caracteristica, caracteristica_otro: otro || null,
            lote_lavado: texto(d.lote_lavado, 100) || null, observaciones: texto(d.observaciones, 1500) || null,
        },
    };
};

const mau = (d) => {
    const id = entero(d.id_equipo);
    const items = marcas(d.items, ITEMS_MAU.flatMap((g) => g.items));
    const observaciones = texto(d.observaciones, 1500);
    return {
        campos: {
            id_equipo: id, id_sonda_caudal: entero(d.id_sonda_caudal), id_sonda_ph: entero(d.id_sonda_ph), items,
            nivel_real: decimal(d.nivel_real), nivel_equipo: decimal(d.nivel_equipo), acepta_nivel: siNo(d.acepta_nivel),
            volumen_obtenido: decimal(d.volumen_obtenido), volumen_real: decimal(d.volumen_real), acepta_volumen: siNo(d.acepta_volumen),
            hora_inicio: hora(d.hora_inicio), hora_termino: hora(d.hora_termino), observaciones: observaciones || null,
            // Segunda fila de la verificación (término de la prueba) y tabla de ajuste/verificación de pH (buffers 4,01, 7,01 y 10,01).
            nivel_real_termino: decimal(d.nivel_real_termino), nivel_equipo_termino: decimal(d.nivel_equipo_termino), acepta_nivel_termino: siNo(d.acepta_nivel_termino),
            volumen_obtenido_termino: decimal(d.volumen_obtenido_termino), volumen_real_termino: decimal(d.volumen_real_termino), acepta_volumen_termino: siNo(d.acepta_volumen_termino),
            tabla_ph: [0, 1, 2].map((i) => campos(Array.isArray(d.tabla_ph) ? d.tabla_ph[i] : null, ['ph_inicio', 't_inicio', 'tc_inicio', 'ph_termino', 't_termino', 'tc_termino', 'lote', 'marca'])),
        },
    };
};

const equipos = (d, partes) => {
    const salida = {};
    for (const parte of partes) {
        salida[`id_equipo_${parte}`] = entero(d[`id_equipo_${parte}`]);
        salida[`items_${parte}`] = marcas(d[`items_${parte}`], ITEMS_VERIF_EQUIPOS[parte]);
    }
    if (partes.includes('ph')) {
        const tabla = (filas) => BUFFERS_PH.map((_, i) => campos(Array.isArray(filas) ? filas[i] : null, ['ph', 't', 'tc', 'lote', 'marca', 'vencimiento']));
        salida.ajuste_ph = tabla(d.ajuste_ph);
        salida.verificacion_ph = tabla(d.verificacion_ph);
    }
    if (partes.includes('oxigeno')) {
        salida.referencia_oxigeno = campos(d.referencia_oxigeno, ['lote', 'caducidad', 'marca']);
        salida.mediciones_oxigeno = {
            verificacion: campos(d.mediciones_oxigeno?.verificacion, ['hora', 'cero', 'cien']),
            ajuste: campos(d.mediciones_oxigeno?.ajuste, ['hora', 'cero', 'cien']),
        };
    }
    if (partes.includes('cloro')) {
        salida.referencia_cloro = {
            estandar0: campos(d.referencia_cloro?.estandar0, ['lote', 'caducidad', 'rango']),
            estandar1: campos(d.referencia_cloro?.estandar1, ['lote', 'caducidad', 'rango']),
        };
        salida.mediciones_cloro = campos(d.mediciones_cloro, ['estandar0', 'estandar1']);
    }
    salida.observaciones = texto(d.observaciones, 1500) || null;
    return { campos: salida };
};

/** Días que un documento firmado sin conexión puede tardar en llegar desde el teléfono. */
export const DIAS_PARA_SUBIR = 15;

/** Cuándo se firmó en el teléfono (envíos sin conexión). `null` si no viene o no es creíble: se usa la hora del servidor. */
export const momentoDeFirma = (valor, ahora = new Date()) => {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valor)) return null;
    const d = new Date(valor);
    const atraso = ahora.getTime() - d.getTime();
    // 10 minutos de margen por el reloj del teléfono.
    return Number.isFinite(atraso) && atraso >= -10 * 60 * 1000 && atraso <= DIAS_PARA_SUBIR * 86400000 ? d : null;
};

/** true si no hay ningún dato escrito ni marcado (null, texto vacío, listas y objetos vacíos). Un «no» (false) o un 0 sí cuentan como respuesta. */
export const sinDatos = (valor) => {
    if (valor === null || valor === undefined) return true;
    if (typeof valor === 'string') return valor.trim() === '';
    if (Array.isArray(valor)) return valor.every(sinDatos);
    if (typeof valor === 'object') return Object.values(valor).every(sinDatos);
    return false;
};

const MENSAJE_EN_BLANCO = 'El documento está en blanco. Rellena al menos un dato antes de enviarlo.';

/** Revisa lo que envía la app y deja solo lo que el formulario define: `{ campos }` o `{ error }`. Un documento sin ningún dato no se recibe. */
export const validarDocumento = (tipo, datos, partes = []) => {
    const d = datos && typeof datos === 'object' ? datos : {};
    let r;
    if (tipo === 'materiales') r = materiales(d);
    else if (tipo === 'mau') r = mau(d);
    else if (tipo === 'equipos' && partes.length) r = equipos(d, partes);
    else return fallo('Formulario desconocido.');
    return sinDatos(r.campos) ? fallo(MENSAJE_EN_BLANCO) : r;
};

/**
 * Folios que debe mostrar un documento previo: uno por cada FoMa de sus muestreos, con el mismo reparto que la app (api-app-mam pdf/gruposFoma.js):
 * en una visita de puntuales comparten FoMa los puntos con el mismo OI y, sin OI, Certificación ASC junta toda la visita; el resto, uno por punto.
 * Un FoMa compartido lleva el folio del primer punto muestreado.
 * `agendas`: [{ id, folio, grupo, servicio, programa, tipo, oi, hecho: 'AAAA-MM-DD HH:mm' | null }].
 */
export const foliosDeFoma = (agendas = []) => {
    const visita = (a) => `${a.grupo}-${a.servicio}`;
    const conCompuesta = new Set(agendas.filter((a) => a.grupo && esCompuesta(a.tipo)).map(visita));
    const clave = (a) => {
        if (!a.grupo || conCompuesta.has(visita(a))) return `punto:${a.id}`;
        const oi = String(a.oi ?? '').trim();
        if (oi) return `${visita(a)}:oi:${oi}`;
        return /\bASC\b/i.test(String(a.programa || '')) ? `${visita(a)}:asc` : `punto:${a.id}`;
    };
    const antes = (a, b) => String(a.hecho || '9999').localeCompare(String(b.hecho || '9999')) || a.id - b.id;
    const porFoma = new Map();
    for (const a of [...agendas].sort(antes)) {
        const folio = Number(a.folio);
        if (folio > 0 && !porFoma.has(clave(a))) porFoma.set(clave(a), folio);
    }
    return [...new Set(porFoma.values())].sort((a, b) => a - b).map(String);
};
