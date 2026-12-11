import fs from 'fs';
import path from 'path';
import { nuevoDoc, rect, textoEnCaja, encabezado, pie, texto, NEGRO, imagenFirma, dibujarFirma } from './fichasEquipo.pdf.js';
import { ITEMS_VERIF_EQUIPOS, BUFFERS_PH, ITEMS_MAU, ITEMS_MATERIALES, DISPOSICION_MATERIALES, CARACTERISTICAS, esOtro } from './verificacionTerreno.items.js';

// Los tres formularios de terreno de G.C. Medio Ambiente, réplica de sus Word (carta vertical):
//   OI-FoGe-26 v07 (pH/oxígeno/cloro) · OI-FoMa-03 v06 (muestreador automático) · OI-FoMa-19 v00 (materiales y EPP)
// Medidas tomadas de los .doc impresos a PDF (en puntos). Los Word están en Verdana: si el servidor la tiene, se usa
// en lugar de Helvetica en todo el documento (también en el encabezado común).

const CARTA = 'LETTER';
const HX = 64;            // encabezado
const HW = 484;
const HY = 22;
const X = 79;             // cuerpo
const W = 488;
const LIMITE = 792 - 90;  // no escribir sobre el pie de documento controlado

const DIR_FUENTES = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
const VERDANA = { Helvetica: 'verdana.ttf', 'Helvetica-Bold': 'verdanab.ttf', 'Helvetica-Oblique': 'verdanai.ttf', 'Helvetica-BoldOblique': 'verdanaz.ttf' };
// pdfkit ya trae Helvetica cargada y registrar otra fuente con ese nombre no la reemplaza: se traduce el nombre en
// cada doc.font() de este documento (también los del encabezado común, que piden 'Helvetica').
const usarVerdana = (doc) => {
    const mapa = {};
    for (const [nombre, archivo] of Object.entries(VERDANA)) {
        const ruta = path.join(DIR_FUENTES, archivo);
        if (fs.existsSync(ruta)) { doc.registerFont(`V-${nombre}`, ruta); mapa[nombre] = `V-${nombre}`; }
    }
    if (!Object.keys(mapa).length) return;
    const original = doc.font.bind(doc);
    doc.font = (src, ...resto) => original(typeof src === 'string' && mapa[src] ? mapa[src] : src, ...resto);
    doc.font('Helvetica');
};

// Medida de seguridad: en una ficha llenada, lo que quedó vacío se imprime anulado para que nadie lo complete después
// a mano en el papel. El OI-FoGe-26 lo TACHA con una línea que cruza el espacio en blanco; el OI-FoMa-03 pone «-».
// El formato en blanco («Ver formato de ficha») se pide sin datos y sale sin anular, porque es para llenarlo a mano.
const GUION = '-';
/** Marca de «tachar este espacio»: la dibujan celda, campoLinea, tituloSeccion, las casillas y la firma. */
const TACHAR = Symbol('tachar');
/**
 * Devuelve g(valor): el valor, o la anulación (GUION o TACHAR) si está vacío y la ficha tiene datos.
 * g.anula dice si se está anulando; g.vacio es la anulación que corresponde (o null en el formato en blanco).
 */
const anuladorDe = (v, modo = 'guion') => {
    const anula = Object.keys(v || {}).length > 0;
    const vacio = modo === 'tachar' ? TACHAR : GUION;
    const g = (valor) => (anula && (valor === null || valor === undefined || !texto(valor)) ? vacio : valor);
    g.anula = anula;
    g.vacio = anula ? vacio : null;
    return g;
};

const fechaBarra = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v instanceof Date ? v.toISOString() : String(v ?? ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : texto(v);
};

const linea = (doc, x1, x2, y, grosor = 0.6) => {
    doc.save().lineWidth(grosor).strokeColor(NEGRO).moveTo(x1, y).lineTo(x2, y).stroke().restore();
};
/** Tacha un espacio en blanco: raya horizontal al medio; en un recuadro alto, diagonal de esquina a esquina. */
const tacharEspacio = (doc, x, y, w, h) => {
    doc.save().lineWidth(0.8).strokeColor(NEGRO);
    if (h > 30) doc.moveTo(x + 4, y + 4).lineTo(x + w - 4, y + h - 4).stroke();
    else doc.moveTo(x + 3, y + h / 2).lineTo(x + w - 3, y + h / 2).stroke();
    doc.restore();
};
/** Anulación de una casilla o celda vacía: tachada o con «-». */
const anularCelda = (doc, x, y, w, h, vacio) => {
    if (vacio === TACHAR) tacharEspacio(doc, x, y, w, h);
    else if (vacio) textoEnCaja(doc, x, y, w, h, vacio, { size: 8, bold: true, pad: 0 });
};
const celda = (doc, x, y, w, h, str, opciones = {}) => {
    rect(doc, x, y, w, h, opciones.grosor ?? 0.6);
    if (str === TACHAR) { tacharEspacio(doc, x, y, w, h); return; }
    if (str !== null && str !== undefined && str !== '') textoEnCaja(doc, x, y, w, h, String(str), { size: 7.5, pad: 3, ...opciones });
};
/** Fila de celdas: columnas = bordes x (n+1 valores), textos = n valores. */
const filaCeldas = (doc, y, h, columnas, textos, opciones = {}) => {
    for (let i = 0; i < columnas.length - 1; i++) {
        const o = typeof opciones === 'function' ? opciones(i) : opciones;
        celda(doc, columnas[i], y, columnas[i + 1] - columnas[i], h, textos[i], o);
    }
    return y + h;
};
const escribir = (doc, str, x, y, { size = 7, bold = false, oblique = false, width, align = 'left' } = {}) => {
    const f = bold ? (oblique ? 'Helvetica-BoldOblique' : 'Helvetica-Bold') : (oblique ? 'Helvetica-Oblique' : 'Helvetica');
    doc.font(f).fontSize(size).fillColor(NEGRO).text(str, x, y, { width, align, lineBreak: !!width });
};
/** Valor escrito sobre una línea, como un campo del formulario impreso. */
const campoLinea = (doc, x1, x2, y, valor) => {
    linea(doc, x1, x2, y);
    // Vacío y anulado: raya que cruza el espacio donde iría lo escrito, a media altura del texto.
    if (valor === TACHAR) { linea(doc, x1 + 2, x2 - 2, y - 6.5, 0.9); return; }
    const t = texto(valor);
    if (!t) return;
    // Un valor largo (varios folios) se achica para que quepa en la línea sin montarse sobre lo de abajo.
    const ancho = x2 - x1 - 4;
    let size = 8;
    while (size > 5 && doc.font('Helvetica').fontSize(size).widthOfString(t) > ancho) size -= 0.5;
    escribir(doc, t, x1 + 2, y - 10, { size, width: ancho });
};

/** Casilla con ✓ o ✗ dibujados (para la nota «Marcar con una … si cumple»). */
const casillaSimbolo = (doc, x, y, lado, tipo) => {
    rect(doc, x, y, lado, lado, 0.8);
    doc.save().lineWidth(1.1).strokeColor(NEGRO);
    if (tipo === 'C') doc.moveTo(x + lado * 0.2, y + lado * 0.55).lineTo(x + lado * 0.42, y + lado * 0.8).lineTo(x + lado * 0.95, y - lado * 0.05).stroke();
    else { doc.moveTo(x + lado * 0.25, y + lado * 0.25).lineTo(x + lado * 0.75, y + lado * 0.75).stroke(); doc.moveTo(x + lado * 0.75, y + lado * 0.25).lineTo(x + lado * 0.25, y + lado * 0.75).stroke(); }
    doc.restore();
};
/** Marca de una celda cumple/no cumple/N/A: ✓, ✗ o «N/A». */
const marca = (doc, x, y, w, h, valor) => {
    const lado = Math.min(w, h) - 5;
    const cx = x + (w - lado) / 2;
    const cy = y + (h - lado) / 2;
    doc.save().lineWidth(1.1).strokeColor(NEGRO);
    if (valor === 'C') doc.moveTo(cx + lado * 0.1, cy + lado * 0.55).lineTo(cx + lado * 0.4, cy + lado * 0.9).lineTo(cx + lado, cy + lado * 0.05).stroke();
    else if (valor === 'NC') { doc.moveTo(cx, cy).lineTo(cx + lado, cy + lado).stroke(); doc.moveTo(cx + lado, cy).lineTo(cx, cy + lado).stroke(); }
    doc.restore();
    if (valor === 'NA') textoEnCaja(doc, x, y, w, h, 'N/A', { size: 5, bold: true, pad: 0 });
};
const notaMarcar = (doc, y) => {
    doc.font('Helvetica-Bold').fontSize(6.5);
    const partes = ['Nota:  Marcar con una “', '” si cumple, “', '” no cumple, “N/A” no aplica'];
    const lado = 11;
    const ancho = partes.reduce((s, p) => s + doc.widthOfString(p), 0) + lado * 2 + 2;
    let x = 306 - ancho / 2;
    escribir(doc, partes[0], x, y + 3, { size: 6.5, bold: true }); x += doc.widthOfString(partes[0]);
    casillaSimbolo(doc, x, y - 1, lado, 'C'); x += lado + 1;
    escribir(doc, partes[1], x, y + 3, { size: 6.5, bold: true }); x += doc.widthOfString(partes[1]);
    casillaSimbolo(doc, x, y - 1, lado, 'NC'); x += lado + 1;
    escribir(doc, partes[2], x, y + 3, { size: 6.5, bold: true });
};
/** NOTA: “Si uno de los puntos… el equipo NO se encuentra apto para su uso.” (el NO subrayado). */
/** Escribe trozos seguidos en una línea (pdfkit falla al encadenar texto subrayado con `continued`). */
const enLinea = (doc, x, y, trozos, size) => {
    for (const { t, bold = false, subrayado = false } of trozos) {
        escribir(doc, t, x, y, { size, bold });
        const ancho = doc.widthOfString(t);
        if (subrayado) linea(doc, x, x + ancho, y + size + 0.5, 0.5);
        x += ancho;
    }
    return x;
};
const notaNoCumple = (doc, x, y) => enLinea(doc, x, y, [
    { t: 'NOTA: “Si uno de los puntos de la lista de verificación NO CUMPLE, el equipo ', bold: true },
    { t: 'NO', bold: true, subrayado: true },
    { t: ' se encuentra apto para su uso.', bold: true },
], 5.6);
const copiaOriginal = (doc, y, size = 7.5) => {
    escribir(doc, 'La copia original administrada por Gestión de Calidad posee las firmas correspondientes.', 0, y, { size, oblique: true, width: 612, align: 'center' });
};
/** Línea de firma centrada con «NOMBRE Y FIRMA / Responsable de verificación», como el Word. */
/** `vacio`: cómo se anula la firma si falta (TACHAR, GUION o null para dejarla en blanco). */
const firmaFinal = (doc, y, d, x1 = 196, x2 = 422, vacio = null) => {
    const img = imagenFirma(d.firma);
    if (img) dibujarFirma(doc, img, x1 + 30, y - 46, x2 - x1 - 60, 34);
    if (texto(d.nombre_firma)) escribir(doc, texto(d.nombre_firma), x1, y - 11, { size: 7.5, width: x2 - x1, align: 'center' });
    else if (!img && vacio === TACHAR) doc.save().lineWidth(0.9).strokeColor(NEGRO).moveTo(x1 + 30, y - 34).lineTo(x2 - 30, y - 4).stroke().restore();
    else if (!img && vacio) escribir(doc, vacio, x1, y - 11, { size: 9, bold: true, width: x2 - x1, align: 'center' });
    linea(doc, x1, x2, y, 0.6);
    escribir(doc, 'NOMBRE Y FIRMA', x1, y + 4, { size: 5, bold: true, width: x2 - x1, align: 'center' });
    escribir(doc, 'Responsable de  verificación', x1, y + 11, { size: 5, bold: true, width: x2 - x1, align: 'center' });
};
const nuevaHoja = (doc, formato, enc) => {
    pie(doc, formato);
    doc.addPage();
    encabezado(doc, formato, HX, HY, HW, enc);
    return 124;
};
const tituloSeccion = (doc, str, codigo, y) => {
    // Sin código en una ficha llenada: el espacio del código queda tachado (raya a media altura del texto).
    if (codigo === TACHAR) {
        const x = enLinea(doc, 85, y, [{ t: `${str} `, bold: true }], 9.5);
        linea(doc, x, x + 120, y + 5, 0.8);
        return x + 120;
    }
    return enLinea(doc, 85, y, [
        { t: `${str} `, bold: true },
        texto(codigo) ? { t: texto(codigo), bold: true, subrayado: true } : { t: '___________________', bold: true },
    ], 9.5);
};

// ─── OI-FoGe-26 · pH / oxígeno / cloro ───────────────────────────────────────

/** Lista de parámetros en dos columnas, cada ítem con una casilla (✓ / ✗ / N/A), como el OI-FoGe-26. */
const parametrosDosColumnas = (doc, y, items, marcas, centrado, vacio = null) => {
    const col = [79, 319, 335, 554, 567];
    celda(doc, col[0], y, col[1] - col[0], 12, 'Parámetros  a verificar', { size: 8, bold: true });
    y += 12;
    for (let i = 0; i < items.length; i += 2) {
        [items[i], items[i + 1]].forEach((item, k) => {
            const xL = col[k * 2];
            const xC = col[k * 2 + 1];
            const xF = col[k * 2 + 2];
            celda(doc, xL, y, xC - xL, 13.5, item?.[1], { size: 8, align: centrado ? 'center' : 'left' });
            rect(doc, xC, y, xF - xC, 13.5, 0.6);
            if (item && marcas?.[item[0]]) marca(doc, xC, y, xF - xC, 13.5, marcas[item[0]]);
            else if (item) anularCelda(doc, xC, y, xF - xC, 13.5, vacio);
        });
        y += 13.5;
    }
    notaNoCumple(doc, 85, y + 1.5);
    return y + 10;
};

/** Valores medidos con coma decimal. No se usa en lotes, marcas ni códigos, donde el punto es parte del dato. */
const conComa = (x) => (x === null || x === undefined ? x : String(x).replace(/(\d)\.(\d)/g, '$1,$2'));

/** @param d { encabezado, v: <fila de mae_ma_verif_equipos con los JSON ya parseados> } */
export const pdfVerifEquipos = (d = {}) => {
    const v = d.v || {};
    const g = anuladorDe(v, 'tachar'); // OI-FoGe-26: lo vacío se tacha con una línea
    const F = 'verif_equipos';
    const { doc, listo } = nuevoDoc(`OI-FoGe-26 Verificación de equipos ${v.folio_foma || ''}`.trim(), false, CARTA);
    usarVerdana(doc);
    encabezado(doc, F, HX, HY, HW, d.encabezado);
    copiaOriginal(doc, 134, 7.5);

    // Datos del muestreo, sobre líneas.
    escribir(doc, 'Fecha y Hora Verificación :', 85, 166, { size: 6.5, bold: true });
    campoLinea(doc, 206, 314, 175, g(`${fechaBarra(v.fecha_verificacion)}${v.hora_verificacion ? `  ${v.hora_verificacion}` : ''}`));
    escribir(doc, 'Folio OI-FoMa-01', 342, 158, { size: 6.5, bold: true });
    campoLinea(doc, 422, 525, 175, g(v.folio_foma));
    escribir(doc, 'Responsable Muestreo:', 85, 185, { size: 6.5, bold: true });
    campoLinea(doc, 225, 525, 194, g(v.responsable_muestreo));
    escribir(doc, 'Lugar de muestreo:', 85, 205, { size: 6.5, bold: true });
    campoLinea(doc, 225, 525, 215, g(v.lugar_muestreo));

    // 1 y 2: equipo de pH y su error de temperatura.
    tituloSeccion(doc, '1.- IDENTIFICACIÓN EQUIPO MEDIDOR DE PH/T°:', g(v.codigo_equipo_ph), 236);
    escribir(doc, '2.- ERROR T°:', 85, 249, { size: 9.5, bold: true });
    const colErr = [178, 249, 341, 433];
    filaCeldas(doc, 264, 10.5, colErr, ['Error 0,0', 'Error 15,0', 'Error 30,0'], { size: 6.8, bold: true });
    const err = (x) => (x === null || x === undefined ? '' : String(x).replace('.', ','));
    filaCeldas(doc, 274.5, 17.5, colErr, [err(v.error_t0), err(v.error_t15), err(v.error_t30)].map(g), { size: 8 });

    notaMarcar(doc, 311);
    let y = parametrosDosColumnas(doc, 325, ITEMS_VERIF_EQUIPOS.ph, v.items_ph, false, g.vacio);

    // Control de los buffers de pH (ajuste y verificación).
    const colBuf = [81, 148, 184, 218, 246, 317, 379, 460, 569];
    const tablaBuffer = (titulo, datos) => {
        celda(doc, 81, y, 488, 15, titulo, { size: 8.5, bold: true, grosor: 1.2 });
        y += 15 + 10;
        y = filaCeldas(doc, y, 12, colBuf, ['Buffer pH', 'pH', 'T°', 'T°C', 'N° Lote', 'Marca', 'Vencimiento', 'Desviación Permitida'], { size: 7 });
        BUFFERS_PH.forEach(([buffer, desviacion], fila) => {
            const f = datos?.[fila] || {};
            const desv = desviacion.replace(' - ', '-').replace(' (', '(');
            y = filaCeldas(doc, y, 18.5, colBuf, [buffer, ...[conComa(f.ph), conComa(f.t), conComa(f.tc), f.lote, f.marca, f.vencimiento].map(g), desv],
                (i) => ({ size: 7.5, align: i === 0 ? 'left' : i === 7 ? 'right' : 'center', valign: i === 7 ? 'top' : 'center', pad: i === 7 ? 2 : 4 }));
        });
    };
    y += 6;
    tablaBuffer('Control Medición Ajuste', v.ajuste_ph);
    tablaBuffer('Control Medición Verificación', v.verificacion_ph);

    // 3.- Oxígeno.
    if (y + 215 > LIMITE) y = nuevaHoja(doc, F, d.encabezado); else y += 22;
    tituloSeccion(doc, '3.- IDENTIFICACIÓN EQUIPO MEDIDOR DE OXIGENO:', g(v.codigo_equipo_oxigeno), y);
    notaMarcar(doc, y + 17);
    y = parametrosDosColumnas(doc, y + 31, ITEMS_VERIF_EQUIPOS.oxigeno, v.items_oxigeno, true, g.vacio);
    const refO = v.referencia_oxigeno || {};
    const colRefO = [79, 275, 356, 467, 567];
    y = filaCeldas(doc, y, 12, [79, 567], ['Material de referencia Buffer oxigeno (Calibración)'], { size: 8, bold: true });
    y = filaCeldas(doc, y, 12, colRefO, ['', 'Lote', 'Fecha caducidad', 'Marca'], { size: 8, bold: true });
    y = filaCeldas(doc, y, 12, colRefO, ['Solución 0% oxigeno', ...[refO.lote, refO.caducidad, refO.marca].map(g)], (i) => ({ size: 8, align: i === 0 ? 'left' : 'center' }));
    const medO = v.mediciones_oxigeno || {};
    y = filaCeldas(doc, y, 15, [79, 567], ['Control Medición'], { size: 8, bold: true, grosor: 1.2 });
    y = filaCeldas(doc, y, 14, [79, 356, 567], ['Verificación', 'Ajuste'], { size: 8, bold: true, grosor: 1.2 });
    const colMedO = [79, 121, 221, 356, 467, 567];
    y = filaCeldas(doc, y, 14, colMedO, ['Hora', '0% oxigeno', '100% oxigeno', '0% oxigeno', '100% oxigeno'], { size: 8, bold: true, grosor: 1.2 });
    const vO = medO.verificacion || {};
    const aO = medO.ajuste || {};
    y = filaCeldas(doc, y, 12.5, colMedO, [vO.hora || aO.hora, conComa(vO.cero), conComa(vO.cien), conComa(aO.cero), conComa(aO.cien)].map(g), { size: 7.5 });
    // Segunda fila de medición del Word: en una ficha llenada queda anulada entera.
    y = filaCeldas(doc, y, 12.5, colMedO, ['', '', '', '', ''].map(g), { size: 7.5 });

    // 4.- Cloro.
    if (y + 200 > LIMITE) y = nuevaHoja(doc, F, d.encabezado); else y += 16;
    tituloSeccion(doc, '4.- IDENTIFICACIÓN EQUIPO MEDIDOR DE CLORO:', g(v.codigo_equipo_cloro), y);
    notaMarcar(doc, y + 17);
    y = parametrosDosColumnas(doc, y + 31, ITEMS_VERIF_EQUIPOS.cloro, v.items_cloro, true, g.vacio);
    const refC = v.referencia_cloro || {};
    const colRefC = [79, 232, 324, 427, 567];
    y = filaCeldas(doc, y, 12, [79, 567], ['Material de referencia verificación equipo cloro'], { size: 8, bold: true });
    y = filaCeldas(doc, y, 24, colRefC, ['', 'Lote', 'Fecha\ncaducidad', 'Rango'], { size: 8, bold: true, valign: 'top', pad: 2 });
    [['Estándar 0,00', refC.estandar0], ['Estándar 1,00', refC.estandar1]].forEach(([et, f = {}]) => {
        y = filaCeldas(doc, y, 12, colRefC, [et, ...[f.lote, f.caducidad, conComa(f.rango)].map(g)], (i) => ({ size: 8, align: i === 0 ? 'left' : 'center' }));
    });
    const medC = v.mediciones_cloro || {};
    y = filaCeldas(doc, y, 15, [79, 567], ['Verificación'], { size: 8, bold: true, grosor: 1.2 });
    const colVerC = [79, 194, 318, 443, 567];
    y = filaCeldas(doc, y, 13.5, colVerC, ['Estándar 0,00', 'Estándar 1,00', '-', '-'], { size: 8, align: 'left', grosor: 1.2 });
    y = filaCeldas(doc, y, 12.5, colVerC, [conComa(medC.estandar0), conComa(medC.estandar1), '', ''].map(g), { size: 8 });

    // Observaciones y firma.
    const obs = texto(v.observaciones);
    doc.font('Helvetica').fontSize(8);
    const hObs = Math.max(54, doc.heightOfString(obs || ' ', { width: 480 }) + 10);
    if (y + 16 + 15 + hObs + 52 > LIMITE) y = nuevaHoja(doc, F, d.encabezado); else y += 16;
    celda(doc, 79, y, 490, 15, 'OBSERVACIONES', { size: 7.5, bold: true });
    celda(doc, 79, y + 15, 490, hObs, g(obs), { size: 8, align: 'left', valign: 'top', pad: 5 });
    y += 15 + hObs;
    firmaFinal(doc, Math.min(Math.max(y + 52, 610), LIMITE - 14), v, undefined, undefined, g.vacio);

    pie(doc, F);
    doc.end();
    return listo;
};

// ─── OI-FoMa-03 · Muestreador automático ─────────────────────────────────────

/** @param d { encabezado, v: <fila de mae_ma_verif_mau con items ya parseado> } */
export const pdfVerifMau = (d = {}) => {
    const v = d.v || {};
    const g = anuladorDe(v);
    const F = 'verif_mau';
    const { doc, listo } = nuevoDoc(`OI-FoMa-03 Muestreador automático ${v.folio_foma || ''}`.trim(), false, CARTA);
    usarVerdana(doc);
    encabezado(doc, F, HX, HY, HW, d.encabezado);

    const etiqueta = (str, y) => { escribir(doc, str, 85, y, { size: 6.5, bold: true }); escribir(doc, ':', 191, y, { size: 6.5, bold: true }); };
    escribir(doc, 'Hora Verificación:', 329, 138, { size: 6.5, bold: true });
    campoLinea(doc, 416, 519, 162, g(v.hora_verificacion));
    etiqueta('Fecha Verificación', 147);
    campoLinea(doc, 206, 311, 162, g(fechaBarra(v.fecha_verificacion)));

    // Sin código: en el formato en blanco van las rayas para escribirlo; en una ficha llenada, «-».
    const codigo = (valor, rayas) => texto(valor) || (g.anula ? GUION : rayas);
    etiqueta('Código Equipo', 180);
    const mau = codigo(v.codigo_equipo, 'MAU._______/MA.______');
    const sonda = codigo(v.codigo_sonda_caudal, 'MCA.______/MA.______');
    escribir(doc, `${mau}  /  Cód. Sonda Caudal  ${sonda}`, 215, 178, { size: 6.8 });

    etiqueta('Error T°', 203);
    escribir(doc, `Cód. Sonda pH  ${codigo(v.codigo_sonda_ph, 'pHs ._______/MA._______/')}`, 215, 202, { size: 6.8 });
    const colErr = [215, 274, 333, 395];
    filaCeldas(doc, 221, 15, colErr, ['Error 0,0', 'Error 15,0', 'Error 30,0'], { size: 7.5, bold: true });
    const err = (x) => (x === null || x === undefined ? '' : String(x).replace('.', ','));
    filaCeldas(doc, 236, 19, colErr, [err(v.error_t0), err(v.error_t15), err(v.error_t30)].map(g), { size: 8.5 });

    etiqueta('Folio Muestreo', 279);
    campoLinea(doc, 209, 519, 286, g(v.folio_foma));

    // Lista de parámetros, con sus tres grupos.
    escribir(doc, 'Nota:  Marcar con una “x” en el casillero que corresponda', 85, 326, { size: 7, bold: true });
    const col = [79, 282, 375, 458, 533];
    let y = 336;
    filaCeldas(doc, y, 11, col, ['Parámetros  a verificar', 'Cumple', 'No Cumple', 'N/A'], (i) => ({ size: i === 0 ? 6 : 7.5, bold: true }));
    y += 11;
    const letras = ['a)', 'b)', 'c)'];
    ITEMS_MAU.forEach(({ grupo, items }, nGrupo) => {
        filaCeldas(doc, y, 11.5, col, [`${letras[nGrupo]} ${grupo}`, '', '', ''], (i) => ({ size: 8, bold: true, align: i === 0 ? 'left' : 'center', pad: 2 }));
        y += 11.5;
        for (const [clave, etq] of items) {
            const ultimo = clave === 'estado_equipo';
            doc.font(ultimo ? 'Helvetica-Bold' : 'Helvetica').fontSize(ultimo ? 8 : 7.5);
            const h = Math.max(11.5, doc.heightOfString(etq, { width: col[1] - col[0] - 4 }) + 2);
            const grosor = ultimo ? 1.5 : 0.6;
            celda(doc, col[0], y, col[1] - col[0], h, etq, { size: ultimo ? 8 : 7.5, bold: ultimo, align: 'left', pad: 2, grosor });
            // Sin respuesta: las tres casillas se anulan con «-» para que no se marque después a mano.
            const sinRespuesta = g.anula && !v.items?.[clave];
            ['C', 'NC', 'NA'].forEach((op, i) => {
                rect(doc, col[i + 1], y, col[i + 2] - col[i + 1], h, grosor);
                if (v.items?.[clave] === op) textoEnCaja(doc, col[i + 1], y, col[i + 2] - col[i + 1], h, 'X', { size: 8, bold: true, pad: 0 });
                else if (sinRespuesta) textoEnCaja(doc, col[i + 1], y, col[i + 2] - col[i + 1], h, GUION, { size: 8, bold: true, pad: 0 });
            });
            y += h;
        }
    });
    notaNoCumple(doc, 85, y + 4);
    linea(doc, 79, 518, y + 14, 0.4);

    // Segunda hoja: ajuste de pH, nivel, volumen, observaciones y firma.
    y = nuevaHoja(doc, F, d.encabezado);
    const marco = { x: 79, y: 115, w: 459, h: 297 };
    rect(doc, marco.x, marco.y, marco.w, marco.h, 0.6);
    celda(doc, 85, 123, 442, 21, 'Ajuste/Verificación pH', { size: 9, bold: true });
    const colPh = [85, 118, 163, 199, 234, 269, 298, 333, 373, 446, 536];
    filaCeldas(doc, 148, 37, colPh, ['Buffer\npH', 'pH\nInicio', 'T°\nInicio', 'T° C\nInicio', 'Ph\nTérmino', 'T°\nTérmino', 'T° C\nTérmino', 'N°\nLote', 'Marca', 'Desviación'],
        { size: 5.6, bold: true, valign: 'top', pad: 2 });
    [['4,01', '3,90 - 4,10 pH'], ['7,01', '6,90 – 7,10 pH'], ['10,01', '9,90 – 10,10 pH']].forEach(([b, desv], i) => {
        const f = v.tabla_ph?.[i] || {};
        filaCeldas(doc, 185 + i * 14.5, 14.5, colPh, [b, ...[f.ph_inicio, f.t_inicio, f.tc_inicio, f.ph_termino, f.t_termino, f.tc_termino].map(conComa).map(g), g(f.lote), g(f.marca), desv],
            (k) => ({ size: k === 9 ? 6.5 : 6, bold: k === 0, align: 'left', pad: 2 }));
    });

    celda(doc, 85, 239, 271, 20, 'Verificación Nivel (±5%)', { size: 8.5, bold: true });
    celda(doc, 359, 239, 169, 20, 'Verificación Volumen (±5%)', { size: 8.5, bold: true });
    const colNv = [85, 148, 226, 312, 362, 418, 475, 532];
    filaCeldas(doc, 264, 21, colNv, ['Verificación', 'Nivel Real +/-5%', 'Nivel Equipo +/-5%', 'Acepta\nmedición', 'Volumen\nObtenido', 'Volumen Real', 'Acepta\nmedición'],
        (i) => ({ size: i === 0 ? 7.5 : 5.6, bold: true, align: i === 0 ? 'left' : 'center', pad: 2 }));
    const siNo = (b) => (b === true ? 'SI' : b === false ? 'NO' : '');
    const conHora = (et, hora) => (texto(hora) ? `${et}  ${texto(hora)}` : et);
    filaCeldas(doc, 285, 17, colNv, [conHora('Inicio', v.hora_inicio), ...[conComa(v.nivel_real), conComa(v.nivel_equipo), siNo(v.acepta_nivel), conComa(v.volumen_obtenido), conComa(v.volumen_real), siNo(v.acepta_volumen)].map(g)],
        (i) => ({ size: i === 0 ? 6 : 7.5, bold: i === 0, align: i === 0 ? 'left' : 'center', pad: 2, valign: i === 0 ? 'top' : 'center' }));
    filaCeldas(doc, 302, 17, colNv, [conHora('Término', v.hora_termino), ...[conComa(v.nivel_real_termino), conComa(v.nivel_equipo_termino), siNo(v.acepta_nivel_termino), conComa(v.volumen_obtenido_termino), conComa(v.volumen_real_termino), siNo(v.acepta_volumen_termino)].map(g)],
        (i) => ({ size: i === 0 ? 6 : 7.5, bold: i === 0, align: i === 0 ? 'left' : 'center', pad: 2, valign: i === 0 ? 'top' : 'center' }));

    escribir(doc, 'Observaciones:', 85, 343, { size: 7.5, bold: true });
    escribir(doc, g(texto(v.observaciones)), 85, 357, { size: 8, width: 440 });

    firmaFinal(doc, 577, v, 191, 419, g.vacio);
    pie(doc, F);
    doc.end();
    return listo;
};

// ─── OI-FoMa-19 · Materiales y EPP ───────────────────────────────────────────

const ETIQUETAS_MATERIALES = new Map(ITEMS_MATERIALES.flatMap(({ items }) => items));
const GRUPO_DE = new Map(ITEMS_MATERIALES.flatMap(({ grupo, items }) => items.map(([clave]) => [clave, grupo])));
const PUNTOS = '……………………………………';

/**
 * Qué se imprime en una línea «Otro…»: los puntos, o lo escrito (achicado si hace falta). Si ni así cabe,
 * la línea remite a un detalle bajo las tablas donde va completo.
 */
const lineaOtro = (doc, ancho, escrito, detalle, grupo) => {
    if (!escrito) return { etq: `Otro${PUNTOS}`, size: 6.8 };
    const etq = `Otro: ${escrito}`;
    for (let size = 6.8; size >= 5.4; size -= 0.35) {
        if (doc.font('Helvetica').fontSize(size).widthOfString(etq) <= ancho - 2) return { etq, size };
    }
    detalle.push({ grupo, escrito });
    return { etq: `Otro: ver detalle ${detalle.length}`, size: 6.8 };
};

/**
 * Tabla de tres columnas (ítem + casilla), fila por fila según DISPOSICION_MATERIALES.
 * `titulos` = encabezados en negrita de las tres columnas (o null para no dibujar fila de encabezado).
 */
const tablaMateriales = (doc, y, columnas, marcados, { titulos = null, hFila = 10.25, detalle = [] } = {}) => {
    const col = [72, 214, 228, 388, 402, 546, 565];
    if (titulos) {
        titulos.forEach((t, k) => {
            celda(doc, col[k * 2], y, col[k * 2 + 1] - col[k * 2], 21, t, { size: 6.8, bold: true, align: 'left', valign: 'top', pad: 3 });
            rect(doc, col[k * 2 + 1], y, col[k * 2 + 2] - col[k * 2 + 1], 21, 0.6);
        });
        y += 21;
    }
    const filas = Math.max(...columnas.map((c) => c.length));
    for (let f = 0; f < filas; f++) {
        columnas.forEach((lista, k) => {
            const e = lista[f];
            const xL = col[k * 2];
            const xC = col[k * 2 + 1];
            const xF = col[k * 2 + 2];
            rect(doc, xL, y, xC - xL, hFila, 0.5);
            rect(doc, xC, y, xF - xC, hFila, 0.5);
            if (!e) return;
            if (e.titulo) { textoEnCaja(doc, xL, y, xC - xL, hFila, e.titulo, { size: 6.8, bold: true, align: 'left', pad: 2 }); return; }
            let etq = ETIQUETAS_MATERIALES.get(e) || e;
            let size = 6.8;
            if (esOtro(e)) ({ etq, size } = lineaOtro(doc, xC - xL - 4, marcados?.[e] ? texto(marcados[`${e}_texto`]) : '', detalle, GRUPO_DE.get(e)));
            textoEnCaja(doc, xL, y, xC - xL, hFila, etq, { size, align: 'left', pad: 2 });
            if (marcados?.[e]) textoEnCaja(doc, xC, y, xF - xC, hFila, 'X', { size: 7, bold: true, pad: 0 });
        });
        y += hFila;
    }
    return y;
};

/** @param d { encabezado, v: <fila de mae_ma_lista_materiales con items ya parseado> } */
export const pdfListaMateriales = (d = {}) => {
    const v = d.v || {};
    const F = 'lista_materiales';
    const { doc, listo } = nuevoDoc(`OI-FoMa-19 Materiales y EPP ${v.folio_foma || ''}`.trim(), false, CARTA);
    usarVerdana(doc);
    encabezado(doc, F, HX, HY, HW, d.encabezado);
    copiaOriginal(doc, 114, 8);
    escribir(doc, 'Lista de chequeo materiales y EEPP', 0, 126, { size: 8.5, bold: true, width: 612, align: 'center' });

    // Datos generales: Empresa (con Fecha a la derecha), muestreador, observaciones y lote de lavado.
    const xs = [79, 202, 425, 479, 565];
    let y = 145;
    const hF = 10.4;
    const fila = (et, valor, h = hF) => {
        celda(doc, xs[0], y, xs[1] - xs[0], h, et, { size: 6.8, align: 'left', pad: 2, valign: 'top' });
        celda(doc, xs[1], y, xs[4] - xs[1], h, texto(valor), { size: 6.8, align: 'left', pad: 2, valign: 'top' });
        y += h;
    };
    celda(doc, xs[0], y, xs[1] - xs[0], hF, 'Empresa:', { size: 6.8, align: 'left', pad: 2 });
    celda(doc, xs[1], y, xs[2] - xs[1], hF, texto(v.empresa), { size: 6.8, align: 'left', pad: 2 });
    celda(doc, xs[2], y, xs[3] - xs[2], hF, 'Fecha:', { size: 6.8, align: 'left', pad: 2 });
    celda(doc, xs[3], y, xs[4] - xs[3], hF, fechaBarra(v.fecha), { size: 6.8, align: 'left', pad: 2 });
    y += hF;
    fila('Nombre Muestreador:', v.muestreador);
    doc.font('Helvetica').fontSize(6.8);
    const obs = texto(v.observaciones);
    fila('Observaciones:', obs, Math.max(hF, doc.heightOfString(obs || ' ', { width: xs[4] - xs[1] - 4 }) + 3));
    fila('Lote de lavado de material:', v.lote_lavado);

    // Características de la muestra.
    y += 14;
    enLinea(doc, 85, y, [{ t: 'Características de la muestra ', bold: true }, { t: '(indicar con x, en el casillero respectivo)' }], 6.8);
    y += 9;
    const colCar = [79, 182, 202, 254, 269, 346, 362, 432, 454, 537, 565];
    CARACTERISTICAS.forEach(([clave, etiqueta], i) => {
        const txt = clave === 'OTROS' && v.caracteristica === 'OTROS' && texto(v.caracteristica_otro) ? `Otros: ${texto(v.caracteristica_otro)}` : etiqueta;
        celda(doc, colCar[i * 2], y, colCar[i * 2 + 1] - colCar[i * 2], 9.5, txt, { size: 6.8, align: 'left', pad: 2 });
        rect(doc, colCar[i * 2 + 1], y, colCar[i * 2 + 2] - colCar[i * 2 + 1], 9.5, 0.6);
        if (v.caracteristica === clave) textoEnCaja(doc, colCar[i * 2 + 1], y, colCar[i * 2 + 2] - colCar[i * 2 + 1], 9.5, 'X', { size: 7, bold: true, pad: 0 });
    });
    y += 9.5 + 14;

    // Las tres columnas de materiales y, debajo, los equipos e instrumentos.
    const detalle = [];
    y = tablaMateriales(doc, y, DISPOSICION_MATERIALES.principal, v.items, { detalle, titulos: ['SEGURIDAD', 'RILES', 'IMPLEMENTOS GENERALES\nMUESTREO'] });
    escribir(doc, 'EQUIPOS E INSTRUMENTOS TERRENO', 0, y + 10, { size: 6.8, bold: true, width: 612, align: 'center' });
    y = tablaMateriales(doc, y + 20, DISPOSICION_MATERIALES.equipos, v.items, { detalle });

    // Detalle de los «Otro» que no cupieron en su línea; sigue en otra hoja si no alcanza.
    if (detalle.length) y += 10;
    detalle.forEach(({ grupo, escrito }, i) => {
        const entero = `Detalle ${i + 1} (${grupo}): ${escrito}`;
        doc.font('Helvetica').fontSize(6.8);
        let resto = entero.split(' ');
        while (resto.length) {
            // Se corta por palabras en renglones para poder pasar de hoja en medio de un texto muy largo.
            let n = 1;
            while (n < resto.length && doc.widthOfString(resto.slice(0, n + 1).join(' ')) <= W - 4) n += 1;
            if (y + 9 > LIMITE) { y = nuevaHoja(doc, F, d.encabezado); doc.font('Helvetica').fontSize(6.8); }
            escribir(doc, resto.slice(0, n).join(' '), X, y, { size: 6.8, width: W });
            resto = resto.slice(n);
            y += 9;
        }
    });

    // La imagen de la firma sube 46 pt sobre su línea: con menos separación tapa las últimas filas de la tabla.
    let yFirma = Math.max(y + 48, 625);
    if (yFirma + 18 > LIMITE) yFirma = nuevaHoja(doc, F, d.encabezado) + 60;
    firmaFinal(doc, yFirma, v, 202, 409);
    pie(doc, F);
    doc.end();
    return listo;
};

export default { pdfVerifEquipos, pdfVerifMau, pdfListaMateriales };
