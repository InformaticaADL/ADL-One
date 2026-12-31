import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import ExcelJS from 'exceljs';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import service from './verificacionTemperatura.service.js';

// Exporta a Excel las verificaciones de temperatura (OI-FoGe-39) de un periodo (campaña): las que se hicieron o se están
// haciendo, con su estado y todo lo correspondiente. Es una foto del periodo, no el formato que se vuelve a subir (ese es
// "Exportar temperaturas" del inventario). Deja fuera las anuladas y rechazadas (no cuentan como trabajo del periodo).

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'logo-adl-formulario.jpeg');

const BORDE_FINO = { style: 'thin', color: { argb: 'FFD0D5DD' } };
const BORDES = { top: BORDE_FINO, left: BORDE_FINO, bottom: BORDE_FINO, right: BORDE_FINO };
const FORMATO_FECHA = 'dd-mm-yyyy';
const relleno = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

// Mismas etiquetas de estado que la pantalla (ESTADO_META del front).
const ESTADO_LABEL = {
    BORRADOR: 'Borrador',
    PENDIENTE_FIRMA: 'Pendiente de firma',
    PENDIENTE_VOBO: 'Pendiente V°B° Calidad',
    VALID_TECNICA: 'Verificación realizada · pendiente validación técnica',
    VALIDADA: 'Validada',
    FIRMADA: 'Firmada',
    ANULADA: 'Anulada',
    RECHAZADA: 'Rechazada',
};

const aFecha = (v) => {
    if (!v) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v instanceof Date ? v.toISOString() : String(v));
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
};
const texto = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
// 'AAAA-MM' → 'Mes AAAA' (nombre del periodo/campaña).
const nombrePeriodo = (periodo) => {
    const [anio, mes] = String(periodo || '').split('-');
    return mes ? `${MESES[Number(mes) - 1]} ${anio}` : (periodo || '');
};

const agregarLogo = (wb, ws, tl, br) => {
    if (!fs.existsSync(LOGO)) return;
    const imageId = wb.addImage({ buffer: fs.readFileSync(LOGO), extension: 'jpeg' });
    ws.addImage(imageId, { tl, br, editAs: 'oneCell' });
};

// Columnas de la planilla: ancho y título. El error va con una decimal; el resultado y el estado en texto.
const COLUMNAS = [
    { t: 'Equipo', w: 16 },
    { t: 'Nombre del equipo', w: 30 },
    { t: 'Sede', w: 8 },
    { t: 'Fecha verificación', w: 16 },
    { t: 'Patrón', w: 14 },
    { t: 'Error 0,0 °C', w: 12 },
    { t: 'Error 15,0 °C', w: 12 },
    { t: 'Error 30,0 °C', w: 12 },
    { t: 'Resultado', w: 12 },
    { t: 'Estado', w: 42 },
    { t: 'Responsable verificación', w: 24 },
    { t: 'Responsable del equipo', w: 24 },
    { t: 'Fecha de firma', w: 16 },
    { t: 'Siguiente verificación', w: 18 },
];

export const generarResumenPeriodoExcel = async (periodo, alcance = null) => {
    const filas = (await service.listar({ periodo, _alcance: alcance }))
        .filter((f) => f.estado !== 'ANULADA' && f.estado !== 'RECHAZADA');
    const hoy = new Date();

    // "Responsable del equipo": el muestreador asignado al equipo (mae_equipo.id_muestreador), no el de la verificación
    // (que puede venir nulo cuando la hace el responsable). Se trae por el id_equipo de cada ficha.
    const responsableEquipo = new Map();
    const ids = [...new Set(filas.map((f) => Number(f.id_equipo)).filter(Boolean))];
    if (ids.length) {
        const pool = await getConnection();
        const req = pool.request();
        const marcadores = ids.map((id, i) => { req.input(`e${i}`, sql.Int, id); return `@e${i}`; }).join(',');
        const r = await req.query(`
            SELECT e.id_equipo, m.nombre_muestreador
            FROM mae_equipo e LEFT JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador
            WHERE e.id_equipo IN (${marcadores})`);
        for (const x of r.recordset) responsableEquipo.set(Number(x.id_equipo), x.nombre_muestreador || null);
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ADL One';
    wb.created = hoy;
    const ws = wb.addWorksheet('Verif. T°', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
    COLUMNAS.forEach((c, i) => { ws.getColumn(i + 1).width = c.w; });

    agregarLogo(wb, ws, { col: 0.15, row: 0.15 }, { col: 1.85, row: 2.85 });

    const titulo = ws.getCell('C2');
    titulo.value = `Verificación Intermedia de T° (OI-FoGe-39) — ${nombrePeriodo(periodo)}`;
    titulo.font = { name: 'Verdana', family: 2, size: 12, bold: true, color: { argb: 'FF002060' } };
    const sub = ws.getCell('C3');
    sub.value = `${filas.length} ficha(s) · generado el ${String(hoy.getDate()).padStart(2, '0')}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${hoy.getFullYear()}`;
    sub.font = { name: 'Verdana', family: 2, size: 9, color: { argb: 'FF667085' } };

    const filaTitulos = ws.getRow(4);
    filaTitulos.height = 28;
    COLUMNAS.forEach((c, i) => {
        const celda = filaTitulos.getCell(i + 1);
        celda.value = c.t;
        celda.font = { name: 'Verdana', family: 2, size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
        celda.fill = relleno('FF002060');
        celda.border = BORDES;
        celda.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });

    filas.forEach((f, i) => {
        const r = 5 + i;
        const fila = ws.getRow(r);
        const cumpleTxt = f.cumple === 'S' ? 'Cumple' : (f.cumple === 'N' ? 'No cumple' : '—');
        const respVerif = texto(f.responsable_nombre) || texto(f.muestreador_nombre);
        const valores = [
            texto(f.codigo_equipo), texto(f.nombre_equipo), texto(f.sede), aFecha(f.fecha_verificacion),
            texto(f.patron_codigo), num(f.error0), num(f.error15), num(f.error30), cumpleTxt,
            ESTADO_LABEL[f.estado] || f.estado, respVerif, texto(responsableEquipo.get(Number(f.id_equipo))),
            aFecha(f.fecha_firma), aFecha(f.siguiente_verificacion),
        ];
        valores.forEach((v, k) => {
            const col = k + 1;
            const celda = fila.getCell(col);
            celda.value = v;
            celda.font = { name: 'Verdana', family: 2, size: 9.5 };
            celda.border = BORDES;
            const centrado = (col >= 3 && col <= 9) || col === 13 || col === 14;
            celda.alignment = { horizontal: centrado ? 'center' : 'left', vertical: 'middle', wrapText: col === 2 || col === 10 };
            if (col === 4 || col === 13 || col === 14) celda.numFmt = FORMATO_FECHA;
            if (col >= 6 && col <= 8) celda.numFmt = '0.0';
        });
        // El resultado "No cumple" se destaca en rojo, como en la pantalla.
        if (f.cumple === 'N') {
            const c = fila.getCell(9);
            c.fill = relleno('FFFDECEC');
            c.font = { name: 'Verdana', family: 2, size: 9.5, bold: true, color: { argb: 'FFC0392B' } };
        } else if (f.cumple === 'S') {
            fila.getCell(9).font = { name: 'Verdana', family: 2, size: 9.5, color: { argb: 'FF15803D' } };
        }
    });

    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: COLUMNAS.length } };

    const nombre = `Verificaciones Intermedias T° - ${nombrePeriodo(periodo)}.xlsx`;
    return { buffer: await wb.xlsx.writeBuffer(), nombre, total: filas.length };
};

export default { generarResumenPeriodoExcel };
