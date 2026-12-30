import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import ExcelJS from 'exceljs';
import equipoService from './equipo.service.js';
import { resolverModalidad, normalizarNombreEquipo } from '../utils/reglasControlEquipo.js';

// Exporta el inventario de equipos en los mismos dos formatos que se suben para analizar:
//  - Inventario OI-FoGe-21 (hoja "EQUIPOS MUESTREO"), que lee equipo-excel-import.service.js.
//  - Resumen de Verificaciones Intermedias de T° (hoja "Verif. T°"), que lee equipo-temperatura-import.service.js.
// Los encabezados y su orden son los del archivo real, así el Excel descargado se puede volver a
// subir tal cual y sale "coincide" en todos los equipos que no se tocaron.

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'logo-adl-formulario.jpeg');

const BORDE_FINO = { style: 'thin', color: { indexed: 64 } };
const BORDES = { top: BORDE_FINO, left: BORDE_FINO, bottom: BORDE_FINO, right: BORDE_FINO };
const DOBLE = { style: 'double', color: { indexed: 64 } };
const FORMATO_FECHA = 'dd-mm-yyyy';
const FORMATO_PESOS = '_ "$"* #,##0_ ;_ "$"* -#,##0_ ;_ "$"* "-"_ ;_ @_ ';
const relleno = (fgColor) => ({ type: 'pattern', pattern: 'solid', fgColor });

// Mismos colores que usa la planilla para marcar el estado de cada equipo.
const RELLENO_INVENTARIO = {
    'Dado de Baja': relleno({ theme: 9, tint: 0.7999816888943144 }),
    'Fuera de Servicio': relleno({ argb: 'FFFFFF00' }),
};
const RELLENO_TEMPERATURA = {
    'Dado de Baja': relleno({ theme: 5, tint: 0.7999816888943144 }),
    'Fuera de Servicio': relleno({ argb: 'FFFFFF00' }),
};

// Verde "Correcto" de Excel, para los equipos operativos y con verificación al día.
const RELLENO_VERDE = relleno({ argb: 'FFC6EFCE' });
const FUENTE_VERDE = { color: { argb: 'FF006100' } };

const NO_APLICA = 'No Aplica';

// 'YYYY-MM-DD…' o Date → Date a medianoche UTC (lo que ExcelJS escribe como el día exacto).
const aFecha = (v) => {
    if (!v) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v instanceof Date ? v.toISOString() : String(v));
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
};
const texto = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const sinAsociado = (v) => !v || v === '0' || normalizarNombreEquipo(v) === 'NO APLICA';
const fechaCorta = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)}`;

// Orden de la planilla: por nombre de equipo y, dentro, por correlativo.
const ordenar = (a, b) =>
    String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es')
    || (Number(a.correlativo) || 0) - (Number(b.correlativo) || 0)
    || String(a.codigo || '').localeCompare(String(b.codigo || ''), 'es');

const todosLosEquipos = async () => {
    const { data } = await equipoService.getEquipos({ page: 1, limit: 100000 });
    return (data || []).filter((e) => e.codigo);
};

const agregarLogo = (wb, ws, tl, br) => {
    if (!fs.existsSync(LOGO)) return;
    const imageId = wb.addImage({ buffer: fs.readFileSync(LOGO), extension: 'jpeg' });
    ws.addImage(imageId, { tl, br, editAs: 'oneCell' });
};

// ── Inventario OI-FoGe-21 ─────────────────────────────────────────────────────────────────────
// Columnas B…AA de la hoja "EQUIPOS MUESTREO". L y Z van vacías como en el archivo real.
const COLUMNAS_INVENTARIO = [
    { col: 2, titulo: 'Área', ancho: 18.6 },
    { col: 3, titulo: ' NOMBRE DE EQUIPO', ancho: 45.6 },
    { col: 4, titulo: 'MARCA', ancho: 34.3 },
    { col: 5, titulo: 'MODELO', ancho: 26.4 },
    { col: 6, titulo: 'Nº DE SERIE', ancho: 22.9 },
    { col: 7, titulo: 'CÓDIGO', ancho: 28.6 },
    { col: 8, titulo: 'Sede', ancho: 16 },
    { col: 9, titulo: 'ESTADO', ancho: 20.4 },
    { col: 10, titulo: 'INFLUENCIA SIGNIFICATIVA', ancho: 28.3 },
    { col: 11, titulo: 'JUSTIFICACIÓN', ancho: 28.3 },
    { col: 12, titulo: null, ancho: 5.7 },
    { col: 13, titulo: 'Observaciones', ancho: 80.3 },
    { col: 14, titulo: 'Responsable', ancho: 23 },
    { col: 15, titulo: 'Proveedor', ancho: 26.4 },
    { col: 16, titulo: 'Fecha', ancho: 15.3, fecha: true },
    { col: 17, titulo: 'Documento', ancho: 19 },
    { col: 18, titulo: 'N° Docto', ancho: 14.4 },
    { col: 19, titulo: 'Valor Unitario', ancho: 17.1 },
    { col: 20, titulo: 'Última Mantención Anual Preventiva', ancho: 26.4, fecha: true },
    { col: 21, titulo: 'Proxíma Mantención Preventiva', ancho: 24.3, fecha: true },
    { col: 22, titulo: 'Última Contrastación Semestral', ancho: 20.9, fecha: true },
    { col: 23, titulo: 'Próxima Contrastación Semestral', ancho: 18.9, fecha: true },
    { col: 24, titulo: 'Última Verificación Trimestral T°', ancho: 22.1, fecha: true },
    { col: 25, titulo: 'Proxima Verificación Trimestral T°', ancho: 22.9, fecha: true },
    { col: 26, titulo: null, ancho: 11.4 },
    { col: 27, titulo: 'Fecha dado de baja\nFechas concretas y algunas redondeadas', ancho: 40.7, fecha: true },
];

// Columnas (última, próxima) donde la planilla guarda cada control; el importador las lee igual.
const COLUMNAS_CONTROL = {
    MANTENCION_ANUAL: [20, 21],
    CONTRASTACION_SEMESTRAL: [22, 23],
    VERIFICACION_TRIMESTRAL: [24, 25],
    CALIBRACION_ANUAL: [24, 25],
};

const membreteInventario = (wb, ws, hoy) => {
    const fuente = (extra = {}) => ({ name: 'Verdana', family: 2, size: 10, ...extra });
    const centro = { horizontal: 'center', vertical: 'middle', wrapText: true };
    ws.mergeCells('D2:E6');
    ws.mergeCells('F2:F3');
    ws.mergeCells('G2:G3');
    ws.mergeCells('F4:G4');
    ws.mergeCells('F5:F6');
    ws.mergeCells('G5:G6');
    ws.mergeCells('C7:G8');
    const celda = (ref, valor, font, border) => {
        const c = ws.getCell(ref);
        c.value = valor;
        c.font = font;
        c.alignment = centro;
        c.border = border;
    };
    celda('D2', 'FOMULARIO \nGENERAL DE GESTIÓN\n', fuente(), { top: DOBLE, left: DOBLE, bottom: DOBLE });
    celda('F2', 'Área\nGestión de \nCalidad', fuente({ size: 9 }), { top: DOBLE, left: DOBLE, right: DOBLE });
    celda('G2', 'Unidad\nNo Aplica', fuente({ size: 9 }), { top: DOBLE, right: DOBLE });
    celda('F4', 'Versión 02', fuente({ bold: true }), { top: DOBLE, left: DOBLE, bottom: DOBLE, right: DOBLE });
    celda('F5', 'Fecha Vigencia\n20/06/2016', { name: 'Arial', family: 2, size: 9 }, { top: DOBLE, left: DOBLE, right: DOBLE, bottom: DOBLE });
    celda('G5', 'Fecha Revisión\n22.06.26', { name: 'Arial', family: 2, size: 9 }, { top: DOBLE, left: DOBLE, right: DOBLE, bottom: DOBLE });
    celda('C7', 'CODIGO:                                                                   OI-FoGe-21 (Inventario de Equipos)',
        fuente(), { top: DOBLE, left: DOBLE, bottom: DOBLE, right: DOBLE });
    // Recuadro del logo (C2:C6) con el mismo borde doble.
    for (let r = 2; r <= 6; r++) {
        ws.getCell(`C${r}`).border = { left: DOBLE, right: DOBLE, ...(r === 2 ? { top: DOBLE } : {}), ...(r === 6 ? { bottom: DOBLE } : {}) };
    }
    agregarLogo(wb, ws, { col: 2.15, row: 1.15 }, { col: 2.95, row: 5.85 });

    const etiqueta = ws.getCell('C11');
    etiqueta.value = 'Fecha de Actualización :';
    etiqueta.font = fuente({ bold: true });
    etiqueta.alignment = centro;
    const fecha = ws.getCell('D11');
    fecha.value = hoy;
    fecha.numFmt = FORMATO_FECHA;
    fecha.font = fuente({ bold: true });
    fecha.alignment = { horizontal: 'left', vertical: 'middle' };
    [[2, 15], [3, 28.5], [4, 15.75], [5, 15.75], [6, 15.75], [7, 15.75], [8, 16.5], [11, 27.75]]
        .forEach(([r, h]) => { ws.getRow(r).height = h; });
};

const filaInventario = (e) => {
    const valores = {
        2: 'MEDIO AMBIENTE',
        3: e.nombre,
        4: texto(e.marca),
        5: texto(e.modelo),
        6: texto(e.n_serie),
        7: e.codigo,
        8: texto(e.ubicacion),
        9: texto(e.estado_equipo),
        10: texto(e.influencia_significativa),
        11: texto(e.justificacion_influencia),
        13: texto(e.observacion),
        14: texto(e.nombre_asignado),
        15: texto(e.proveedor),
        16: aFecha(e.fecha_compra),
        17: texto(e.documento_compra),
        18: texto(e.n_documento_compra),
        19: e.valor_unitario ?? null,
        27: aFecha(e.fecha_baja),
    };
    // Las fechas de control van en el par de columnas de su control; el resto de los
    // controles queda "No Aplica", que es como la planilla marca los que no corresponden.
    const modalidad = resolverModalidad(e.nombre, e.modalidad_control) || e.modalidad_control || null;
    for (let c = 20; c <= 25; c++) valores[c] = NO_APLICA;
    const par = COLUMNAS_CONTROL[modalidad] || (modalidad === 'SIN_VENCIMIENTO' ? null : COLUMNAS_CONTROL.MANTENCION_ANUAL);
    if (par) {
        valores[par[0]] = aFecha(e.ultima_verificacion) || NO_APLICA;
        valores[par[1]] = aFecha(e.siguiente_verificacion) || NO_APLICA;
    }
    return valores;
};

export const generarInventarioExcel = async () => {
    const equipos = (await todosLosEquipos()).sort(ordenar);
    const hoy = aFecha(new Date().toISOString());

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ADL One';
    wb.created = new Date();
    const ws = wb.addWorksheet('EQUIPOS MUESTREO', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 12, showGridLines: false, zoomScale: 85, zoomScaleNormal: 85 }],
    });
    ws.getColumn(1).width = 4;
    for (const c of COLUMNAS_INVENTARIO) ws.getColumn(c.col).width = c.ancho;

    membreteInventario(wb, ws, hoy);

    const FILA_TITULOS = 12;
    const titulos = ws.getRow(FILA_TITULOS);
    titulos.height = 42.75;
    for (const c of COLUMNAS_INVENTARIO) {
        if (!c.titulo) continue;
        const celda = titulos.getCell(c.col);
        celda.value = c.titulo;
        celda.font = { name: 'Verdana', family: 2, size: 10, bold: true };
        celda.fill = relleno({ argb: 'FFFFFF99' });
        celda.border = BORDES;
        celda.alignment = { horizontal: c.col <= 3 ? 'left' : 'center', vertical: 'middle', wrapText: true };
    }

    equipos.forEach((e, i) => {
        const fila = ws.getRow(FILA_TITULOS + 1 + i);
        const valores = filaInventario(e);
        const fondo = RELLENO_INVENTARIO[e.estado_equipo];
        for (const c of COLUMNAS_INVENTARIO) {
            if (!c.titulo) continue;
            const celda = fila.getCell(c.col);
            celda.value = valores[c.col] ?? null;
            celda.font = { name: 'Verdana', family: 2, size: 10 };
            celda.border = BORDES;
            celda.alignment = { horizontal: [3, 11, 13].includes(c.col) ? 'left' : 'center', vertical: 'middle', wrapText: true };
            if (c.fecha) celda.numFmt = FORMATO_FECHA;
            if (c.col === 19) celda.numFmt = FORMATO_PESOS;
            if (fondo) celda.fill = fondo;
        }
    });
    ws.autoFilter = { from: { row: FILA_TITULOS, column: 2 }, to: { row: FILA_TITULOS, column: 27 } };

    const nombre = `OI-FoGe-21 (Inventario de equipos Medio Ambiente) ${fechaCorta(new Date())}.xlsx`;
    return { buffer: await wb.xlsx.writeBuffer(), nombre, total: equipos.length };
};

// ── Resumen de Verificaciones Intermedias de T° ───────────────────────────────────────────────
// Equipos que entran al resumen, en el orden y con el nombre corto que usa la planilla.
const EQUIPOS_TEMPERATURA = [
    ['SONDA PH/TEMPERATURA', 'Sonda pH/T°'],
    ['SONDA MULTIPARAMETRO', 'Sonda Multiparametro'],
    ['MEDIDOR PH PORTATIL', 'Medidor pH Portatil'],
    ['MEDIDOR DE PH', 'Medidor de pH'],
    ['TERMOCUPLA', 'Termocupla'],
    ['SONDA OXIGENO DISUELTO', 'Sonda Oxigeno Disuelto'],
];
const ETIQUETA_TEMPERATURA = new Map(EQUIPOS_TEMPERATURA);
const ORDEN_TEMPERATURA = new Map(EQUIPOS_TEMPERATURA.map(([n], i) => [n, i]));

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export const generarTemperaturasExcel = async () => {
    const equipos = (await todosLosEquipos())
        .filter((e) => ETIQUETA_TEMPERATURA.has(normalizarNombreEquipo(e.nombre)))
        .sort((a, b) => (ORDEN_TEMPERATURA.get(normalizarNombreEquipo(a.nombre)) - ORDEN_TEMPERATURA.get(normalizarNombreEquipo(b.nombre))) || ordenar(a, b));
    const hoy = new Date();

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ADL One';
    wb.created = hoy;
    const ws = wb.addWorksheet('Verif. T°', {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 4, showGridLines: false, zoomScale: 118, zoomScaleNormal: 118 }],
    });
    [3, 29.1, 22.6, 14.3, 27, 19, 13.3, 13.3, 13.3, 13.3, 13.3, 13.3, 21, 108.1, 29.3]
        .forEach((w, i) => { ws.getColumn(i + 1).width = w; });

    const titulo = ws.getCell('B2');
    titulo.value = `Verificaciones Intermedias de T° (${fechaCorta(hoy)})`;
    titulo.font = { name: 'Verdana', family: 2, size: 11, bold: true };

    const encabezado = (celda, valor) => {
        celda.value = valor;
        celda.font = { name: 'Verdana', family: 2, size: 11, bold: true, color: { theme: 0 } };
        celda.fill = relleno({ argb: 'FF002060' });
        celda.border = BORDES;
        celda.alignment = { horizontal: 'center', vertical: 'middle' };
    };
    ws.mergeCells('G3:I3');
    ws.mergeCells('J3:L3');
    encabezado(ws.getCell('G3'), 'Error');
    encabezado(ws.getCell('J3'), 'Factor de Corrección');
    // Los puntos de Error van antes que los de Factor de Corrección: el importador toma la
    // primera columna que dice "0,0" / "15,0" / "30,0", que debe ser la de Error.
    const TITULOS = ['Equipo', 'Codigo Interno', 'Sede', 'Responsable', 'Fecha', '0,0° C', '15,0°C', '30,0° C', '0,0°', '15,0°', '30,0°', 'Estado', 'Observaciones', 'Equipos asociados'];
    const filaTitulos = ws.getRow(4);
    filaTitulos.height = 16.5;
    TITULOS.forEach((t, i) => encabezado(filaTitulos.getCell(i + 2), t));

    equipos.forEach((e, i) => {
        const r = 5 + i;
        const fila = ws.getRow(r);
        // El error solo se escribe si el equipo tiene factor de corrección registrado: el
        // importador interpreta cualquier error escrito como "tiene FC".
        const conFc = String(e.tiene_fc || '').toUpperCase().startsWith('S');
        const error = (v) => (conFc && v !== null && v !== undefined && v !== '' ? Number(v) : null);
        const errores = [error(e.error0), error(e.error15), error(e.error30)];
        const valores = [
            ETIQUETA_TEMPERATURA.get(normalizarNombreEquipo(e.nombre)),
            e.codigo,
            texto(e.ubicacion),
            texto(e.nombre_asignado),
            aFecha(e.ultima_verificacion),
            ...errores,
            // Factor de corrección = error con el signo cambiado (misma fórmula que la planilla).
            ...['G', 'H', 'I'].map((col, k) => (errores[k] === null ? null : {
                formula: `IF(${col}${r}<=0,ABS(${col}${r}),${col}${r}*(-1))`,
                result: errores[k] <= 0 ? Math.abs(errores[k]) : -errores[k],
            })),
            texto(e.estado_equipo),
            texto(e.observacion),
            sinAsociado(e.equipo_asociado) ? null : e.equipo_asociado,
        ];
        const fondo = RELLENO_TEMPERATURA[e.estado_equipo];
        // Operativo y con verificación al día (siguiente verificación aún no vencida) →
        // fila en verde y subrayada. No aplica a equipos fuera de servicio / dados de baja,
        // que tienen su propio color.
        const operativo = /operativo/i.test(String(e.estado_equipo || ''));
        const alDia = e.estado_vigencia === 'vigente' || e.estado_vigencia === 'por_vencer';
        const verde = !fondo && operativo && alDia;
        valores.forEach((v, k) => {
            const col = k + 2;
            const celda = fila.getCell(col);
            celda.value = v;
            celda.font = { name: 'Verdana', family: 2, size: 11, ...(verde ? { underline: true, ...FUENTE_VERDE } : {}) };
            celda.border = BORDES;
            celda.alignment = { horizontal: col >= 7 && col <= 12 ? 'center' : 'left', vertical: 'middle', wrapText: col === 15 };
            if (col === 6) celda.numFmt = FORMATO_FECHA;
            if (col >= 7 && col <= 12) celda.numFmt = '#,##0.0';
            if (fondo) celda.fill = fondo;
            else if (verde) celda.fill = RELLENO_VERDE;
        });
    });
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 15 } };

    const nombre = `Resumen Verificaciones Intermedias T° MAM - ${MESES[hoy.getMonth()]} ${hoy.getFullYear()}.xlsx`;
    return { buffer: await wb.xlsx.writeBuffer(), nombre, total: equipos.length };
};

export default { generarInventarioExcel, generarTemperaturasExcel };
