import PDFDocument from 'pdfkit';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import { obtenerFirmasPorIds } from './estadistica-firmas.service.js';
import logger from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOGO_PATH = path.join(__dirname, '../assets/logo_adl_diagnostic.png');

const BLUE_LINE = '#003399';
const BLUE_ACCENT = '#0033cc';
const FOOTER_LINE = '#7c2d12';

const LUGAR_DIRECCION = {
    1: 'SECTOR LA VARA S/N, CAMINO ALERCE, PUERTO MONTT',
    3: 'AYSEN',
    4: 'JULIO ZEGERS 483 - VILLARRICA'
};

const clean = (v, fallback = '') => {
    if (v === null || v === undefined) return fallback;
    const s = String(v)
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/\t+/g, '  ')
        .trim();
    return s === '' ? fallback : s;
};

const formatHora = (h, fallback = 'NI') => {
    const s = clean(h);
    if (!s || s === ':') return fallback;
    return s.length >= 5 ? s.slice(0, 5) : s;
};

const formatNum = (n, decimals = 2) => {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return '0,00';
    const factor = 10 ** decimals;
    const truncated = Math.trunc(Number((Number(n) * factor).toPrecision(12))) / factor;
    return truncated.toFixed(decimals).replace('.', ',');
};

const formatIntMiles = (n) => {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
    return Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const mapResultadoBmo = (val, isElf = false) => {
    const s = clean(val).toUpperCase();
    if (isElf) {
        if (s === 'P' || s.startsWith('APROB') || s.startsWith('ACEP')) return 'Aceptado';
        if (s === 'N' || s.startsWith('RECH')) return 'Rechazado';
        return clean(val, 'Aceptado');
    }
    if (s === 'P' || s.startsWith('POSITIV')) return 'Positivo';
    if (s === 'N' || s.startsWith('NEGATIV')) return 'Negativo';
    if (!s) return 'Pendiente';
    return clean(val);
};

const colorForResultado = (res) => {
    const s = clean(res).toLowerCase();
    if (s.includes('positiv') || s.includes('rechaz')) return '#dc2626';
    if (s.includes('negativ')) return '#1d4ed8';
    if (s.includes('acept') || s.includes('aprob')) return '#000000';
    return '#6b7280';
};

const getAlcanceBySede = (row, idLugar) => {
    const sede = Number(idLugar) === 4 ? clean(row.alcance_vi) : Number(idLugar) === 3 ? clean(row.alcance_ay) : clean(row.alcance_pm);
    return sede || clean(row.metodologia);
};

const safeQuery = async (pool, queryStr, params = {}) => {
    try {
        const req = pool.request();
        for (const [k, [type, val]] of Object.entries(params)) {
            req.input(k, type, val);
        }
        const res = await req.query(queryStr);
        return res.recordset || [];
    } catch {
        return [];
    }
};

/**
 * Reconstruye "Constituido por" (ej. J-209(1) ; J-209(2) ; J-209(3)) a partir de la tabla de pooles
 * y el tamaño de pool cuando pool_text viene vacío en biologiamolecular.
 */
function buildConstituidoPorMap(poolRows, nPecesPorPool) {
    const map = new Map();
    if (!poolRows?.length || !nPecesPorPool || nPecesPorPool <= 0) return map;

    const units = [];
    for (const r of poolRows) {
        const cont = clean(r.contenedor);
        const tot = Number(r.tot_muestras || 0);
        for (let i = 1; i <= tot; i++) {
            units.push(`${cont}(${i})`);
        }
    }

    let poolNum = 1;
    for (let i = 0; i < units.length; i += nPecesPorPool) {
        map.set(poolNum, units.slice(i, i + nPecesPorPool).join(' ; '));
        poolNum++;
    }
    return map;
}

/**
 * Obtiene desde LaboratorioADL (solo SELECT) toda la información de un caso
 * necesaria para cualquiera de los 5 formatos de informe Sernapesca.
 */
async function fetchDatosCaso(pool, casoAdlab) {
    const req = pool.request();
    req.input('caso', sql.VarChar(50), casoAdlab);

    const headerRes = await req.query(`
        SELECT TOP 1
            m.id_caso,
            m.caso_adlab,
            m.id_programa,
            m.n_recepcion,
            m.n_folio,
            m.n_informe,
            m.n_sanitario,
            m.solicitudsp,
            m.comentario,
            m.poblacion,
            m.pp_centro,
            m.muestreo_semestre,
            m.id_tipomuestreosp,
            m.id_lugaranalisis,
            la.nombre_lugaranalisis,
            m.estado_caso,
            m.lote,
            m.contenedor,
            m.n_totalmuestras,
            m.fecha_muestreo,
            m.fecha_desove,
            m.hora_muestreo,
            m.fecha_recepcion,
            m.hora_recepcion,
            m.hora_caso,
            m.fecha_analisis,
            m.fecha_informe,
            m.cliente_entrega,
            m.nombre_zonageografica,
            m.sexo,
            m.nomenclatura,
            m.sc_ncrotalini,
            m.sc_ncrotalfin,
            m.id_firma_gm,
            m.id_firma_jl,
            m.firma_gm_cargo,
            m.firma_jl_cargo,
            e.nombre_empresa,
            e.rut_empresa,
            e.direccion_empresa,
            e.contacto_empresa,
            p.nombre_programa,
            c.nombre_centro,
            c.codigo_centro,
            c.ubicacion,
            esp.nombre_especie,
            est.nombre_estadio,
            tm.nombre_tipomuestra,
            tmu.nombre_tipomuestreo,
            ta.nombre_tipoagua,
            v.nombre_veterinario,
            v.n_inscripcion
        FROM LaboratorioADL.dbo.muestras m
        LEFT JOIN LaboratorioADL.dbo.mae_lugaranalisis la ON la.id_lugaranalisis = m.id_lugaranalisis
        LEFT JOIN LaboratorioADL.dbo.mae_empresa e ON e.id_empresa = m.id_empresa
        LEFT JOIN LaboratorioADL.dbo.mae_programa p ON p.id_programa = m.id_programa
        LEFT JOIN LaboratorioADL.dbo.mae_centro c ON c.id_centro = m.id_centro
        LEFT JOIN LaboratorioADL.dbo.mae_especie esp ON esp.id_especie = m.id_especie
        LEFT JOIN LaboratorioADL.dbo.mae_estadio est ON est.id_estadio = m.id_estadio
        LEFT JOIN LaboratorioADL.dbo.mae_tipomuestra tm ON tm.id_tipomuestra = m.id_tipomuestra
        LEFT JOIN LaboratorioADL.dbo.mae_tipomuestreo tmu ON tmu.id_tipomuestreo = m.id_tipomuestreo
        LEFT JOIN LaboratorioADL.dbo.mae_tipoagua ta ON ta.id_tipoagua = c.id_tipoagua
        LEFT JOIN LaboratorioADL.dbo.mae_veterinario v ON v.id_veterinario = m.id_veterinario
        WHERE RTRIM(m.caso_adlab) = RTRIM(@caso)
    `);

    const caso = headerRes.recordset[0];
    if (!caso) return null;

    // Tipo muestreo Sernapesca desde PruebasInformatica
    let tipoMuestreoSp = 'No informado';
    if (caso.id_tipomuestreosp) {
        const tmspRows = await safeQuery(
            pool,
            'SELECT TOP 1 LTRIM(RTRIM(nombre_tipomuestreosp)) AS nombre FROM PruebasInformatica.dbo.mae_tipomuestreosp WHERE id_tipomuestreosp = @id',
            { id: [sql.Int, caso.id_tipomuestreosp] }
        );
        if (tmspRows[0]?.nombre) tipoMuestreoSp = tmspRows[0].nombre;
    }

    // Firmas desde PruebasInformatica.dbo.mae_usuario + imágenes desde ReporteSernapesca.dbo.sernapesca_firma_digital
    let firmaGm = '';
    let firmaJl = '';
    let firmaGmImg = null;
    let firmaJlImg = null;
    const firmaIds = [caso.id_firma_gm, caso.id_firma_jl].filter((x) => Number.isInteger(x) && x > 0);
    if (firmaIds.length > 0) {
        try {
            const [fRes, firmasMap] = await Promise.all([
                pool.request().query(`
                    SELECT id_usuario, usuario
                    FROM PruebasInformatica.dbo.mae_usuario
                    WHERE id_usuario IN (${firmaIds.join(',')})
                `),
                obtenerFirmasPorIds(firmaIds),
            ]);
            for (const f of fRes.recordset) {
                if (f.id_usuario === caso.id_firma_gm) firmaGm = clean(f.usuario);
                if (f.id_usuario === caso.id_firma_jl) firmaJl = clean(f.usuario);
            }
            const fGm = firmasMap.get(Number(caso.id_firma_gm));
            const fJl = firmasMap.get(Number(caso.id_firma_jl));
            if (fGm?.imagen) firmaGmImg = fGm.imagen;
            if (fJl?.imagen) firmaJlImg = fJl.imagen;
            if (!firmaGm && fGm?.nombre_firmante) firmaGm = clean(fGm.nombre_firmante);
            if (!firmaJl && fJl?.nombre_firmante) firmaJl = clean(fJl.nombre_firmante);
        } catch (err) {
            logger.warn(`No se pudieron leer firmas para caso ${casoAdlab}: ${err.message}`);
        }
    }

    const idCaso = caso.id_caso;
    const [bmoEnc, extraExams, bmoDet, referencias, cisaPool, srsPool, pvaPool, necroExt, necroInt, morfometria] = await Promise.all([
        safeQuery(pool, `
            SELECT t.id_tecnica, t.nombre_tecnica, o.nombre_organo, b.resultado, b.pol_npooles, b.pol_npeces, b.positivos, b.negativos
            FROM LaboratorioADL.dbo.biologiamolecular_enc b
            LEFT JOIN LaboratorioADL.dbo.mae_tecnica t ON t.id_tecnica = b.id_tecnica
            LEFT JOIN LaboratorioADL.dbo.mae_organo o ON o.id_organo = b.id_organo
            WHERE b.id_caso = @id_caso
            ORDER BY b.id_tecnica, b.id_organo
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT 'Cultivo Celular' AS nombre_tecnica, o.nombre_organo,
                CASE WHEN ISNULL(cc.ihnv, 'Negativo') <> 'Negativo' THEN 'Positivo' ELSE 'Negativo' END AS resultado,
                1 AS total,
                CASE WHEN ISNULL(cc.ihnv, 'Negativo') <> 'Negativo' THEN 1 ELSE 0 END AS positivos,
                CASE WHEN ISNULL(cc.ihnv, 'Negativo') = 'Negativo' THEN 1 ELSE 0 END AS negativos
            FROM LaboratorioADL.dbo.cultivo_celular cc
            LEFT JOIN LaboratorioADL.dbo.mae_organo o ON o.id_organo = cc.id_organo
            WHERE cc.id_caso = @id_caso
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT b.id_tecnica, t.nombre_tecnica, b.pool, o.nombre_organo, b.resultado, b.ct, b.pool_text,
                   b.pol_npeces, b.bmo_resolucion_fecha, b.bmo_resolucion_hora
            FROM LaboratorioADL.dbo.biologiamolecular b
            LEFT JOIN LaboratorioADL.dbo.mae_tecnica t ON t.id_tecnica = b.id_tecnica
            LEFT JOIN LaboratorioADL.dbo.mae_organo o ON o.id_organo = b.id_organo
            WHERE b.id_caso = @id_caso
            ORDER BY b.id_tecnica, b.pool, b.id_organo
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT DISTINCT d.id_tecnica, d.nombre_tecnica, d.resultado_fecha, d.resultado_hora,
                   t.alcance_pm, t.alcance_vi, t.alcance_ay, t.metodologia
            FROM LaboratorioADL.dbo.muestras_detalle d
            LEFT JOIN LaboratorioADL.dbo.mae_tecnica t ON t.id_tecnica = d.id_tecnica
            WHERE d.id_caso = @id_caso
              AND ISNULL(d.id_tecnica, 0) > 0
              AND LOWER(LTRIM(RTRIM(ISNULL(d.nombre_tecnica, '')))) NOT IN ('costo operativo', 'na')
            ORDER BY d.nombre_tecnica
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT esp.nombre_especie, p.lote, p.contenedor, est.nombre_estadio, p.tot_muestras
            FROM LaboratorioADL.dbo.cisa_pool1 p
            LEFT JOIN LaboratorioADL.dbo.mae_especie esp ON esp.id_especie = p.id_especie
            LEFT JOIN LaboratorioADL.dbo.mae_estadio est ON est.id_estadio = p.id_estadio
            WHERE p.id_caso = @id_caso
            ORDER BY p.orden, p.contenedor
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT esp.nombre_especie, p.lote, p.contenedor, est.nombre_estadio, p.tot_muestras
            FROM LaboratorioADL.dbo.srs_pool1 p
            LEFT JOIN LaboratorioADL.dbo.mae_especie esp ON esp.id_especie = p.id_especie
            LEFT JOIN LaboratorioADL.dbo.mae_estadio est ON est.id_estadio = p.id_estadio
            WHERE p.id_caso = @id_caso
            ORDER BY p.contenedor
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT esp.nombre_especie, p.lote, p.contenedor, est.nombre_estadio, p.tot_muestras
            FROM LaboratorioADL.dbo.pva_pool1 p
            LEFT JOIN LaboratorioADL.dbo.mae_especie esp ON esp.id_especie = p.id_especie
            LEFT JOIN LaboratorioADL.dbo.mae_estadio est ON est.id_estadio = p.id_estadio
            WHERE p.id_caso = @id_caso
            ORDER BY p.orden, p.contenedor
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT
                o.nombre_necroext_organo AS organo,
                COALESCE(NULLIF(LTRIM(RTRIM(h.nombre_necroext_hallazgo)), ''), LTRIM(RTRIM(n.hallazgo))) AS hallazgo,
                ISNULL(NULLIF(LTRIM(RTRIM(l.nombre_necroext_localizacion)), ''), 'NA') AS localizacion,
                ISNULL(NULLIF(LTRIM(RTRIM(i.nombre_necroext_intensidad)), ''), 'NA') AS intensidad,
                n.muestra,
                n.total_muestra
            FROM LaboratorioADL.dbo.necropsia_externa n
            LEFT JOIN LaboratorioADL.dbo.mae_necroext_organo o ON o.id_necroext_organo = n.id_necroext_organo
            LEFT JOIN LaboratorioADL.dbo.mae_necroext_hallazgo h ON h.id_necroext_hallazgo = n.id_necroext_hallazgo
            LEFT JOIN LaboratorioADL.dbo.mae_necroext_localizacion l ON l.id_necroext_localizacion = n.id_necroext_localizacion
            LEFT JOIN LaboratorioADL.dbo.mae_necroext_intensidad i ON i.id_necroext_intensidad = n.id_necroext_intensidad
            WHERE n.id_caso = @id_caso
            ORDER BY o.nombre_necroext_organo, hallazgo, localizacion, intensidad
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT
                o.nombre_necroint_organo AS organo,
                COALESCE(NULLIF(LTRIM(RTRIM(h.nombre_necroint_hallazgo)), ''), LTRIM(RTRIM(n.hallazgo))) AS hallazgo,
                ISNULL(NULLIF(LTRIM(RTRIM(l.nombre_necroint_localizacion)), ''), 'NA') AS localizacion,
                ISNULL(NULLIF(LTRIM(RTRIM(i.nombre_necroint_intensidad)), ''), 'NA') AS intensidad,
                n.muestra,
                n.total_muestra
            FROM LaboratorioADL.dbo.necropsia_interna n
            LEFT JOIN LaboratorioADL.dbo.mae_necroint_organo o ON o.id_necroint_organo = n.id_necroint_organo
            LEFT JOIN LaboratorioADL.dbo.mae_necroint_hallazgo h ON h.id_necroint_hallazgo = n.id_necroint_hallazgo
            LEFT JOIN LaboratorioADL.dbo.mae_necroint_localizacion l ON l.id_necroint_localizacion = n.id_necroint_localizacion
            LEFT JOIN LaboratorioADL.dbo.mae_necroint_intensidad i ON i.id_necroint_intensidad = n.id_necroint_intensidad
            WHERE n.id_caso = @id_caso
            ORDER BY o.nombre_necroint_organo, hallazgo, localizacion, intensidad
        `, { id_caso: [sql.Int, idCaso] }),

        safeQuery(pool, `
            SELECT n_pez, peso, longitud, fc
            FROM LaboratorioADL.dbo.morfometria
            WHERE id_caso = @id_caso
            ORDER BY n_pez
        `, { id_caso: [sql.Int, idCaso] }),
    ]);

    return {
        caso,
        tipoMuestreoSp,
        firmaGm,
        firmaJl,
        firmaGmImg,
        firmaJlImg,
        bmoEnc,
        extraExams,
        bmoDet,
        referencias,
        cisaPool,
        srsPool,
        pvaPool,
        necroExt,
        necroInt,
        morfometria,
    };
}

// ============================================================================
// Primitivas compartidas de dibujo PDFKit
// ============================================================================

function drawCommonHeader(doc, {
    casoAdlab,
    title = 'INFORME ENSAYOS DE LABORATORIO',
    subtitle = '',
    rightLines = [],
}) {
    const startY = 20;
    if (fs.existsSync(LOGO_PATH)) {
        try {
            doc.image(LOGO_PATH, 28, startY, { width: 145 });
        } catch {
            // continuar sin logo
        }
    }

    if (rightLines.length > 0) {
        let ry = startY + 6;
        for (const line of rightLines) {
            doc.font('Helvetica-Bold').fontSize(line.size || 9).fillColor('#000000')
                .text(line.label, 330, ry, { width: 155, align: 'right' });
            doc.font('Helvetica-Bold').fontSize(line.size || 9).fillColor(line.color || '#000000')
                .text(clean(line.value, '----'), 490, ry, { width: 94, align: 'left' });
            ry += line.gap || 13;
        }
    } else {
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#000000')
            .text('N° Caso:', 415, startY + 26, { width: 60, align: 'right' });
        doc.font('Helvetica-Bold').fontSize(11).fillColor(BLUE_ACCENT)
            .text(clean(casoAdlab), 478, startY + 26, { width: 100, align: 'left' });
    }

    doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#000000')
        .text(title, 28, startY + 62, { width: 556, align: 'center' });
    let lineTop = startY + 80;
    if (subtitle) {
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#000000')
            .text(subtitle, 28, startY + 78, { width: 556, align: 'center' });
        lineTop = startY + 93;
    }

    doc.moveTo(28, lineTop).lineTo(584, lineTop).lineWidth(1.6).stroke(BLUE_LINE);
    return lineTop + 8;
}

function drawSectionHeader(doc, title, y) {
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#000000')
        .text(title, 28, y, { width: 556 });
    const lineY = y + 13;
    doc.moveTo(28, lineY).lineTo(584, lineY).lineWidth(1.2).stroke(BLUE_LINE);
    return lineY + 5;
}

function drawTwoColPairs(doc, leftItems, rightItems, startY, leftLabelW = 82, rightLabelW = 104) {
    const drawColumn = (items, xBase, labelW, valW) => {
        let cy = startY;
        for (const [label, val] of items) {
            const valStr = clean(val, 'No informado');
            doc.font('Helvetica').fontSize(8.2).fillColor('#000000')
                .text(label, xBase, cy, { width: labelW });
            doc.font('Helvetica').fontSize(8.2).fillColor('#000000')
                .text(':', xBase + labelW, cy, { width: 8 });
            doc.font('Helvetica').fontSize(8.2).fillColor('#000000')
                .text(valStr, xBase + labelW + 10, cy, { width: valW });
            const h = doc.heightOfString(valStr, { width: valW });
            cy += Math.max(12, h + 2.5);
        }
        return cy;
    };

    const yL = drawColumn(leftItems, 28, leftLabelW, 278 - leftLabelW);
    const yR = drawColumn(rightItems, 318, rightLabelW, 256 - rightLabelW);
    return Math.max(yL, yR) + 5;
}

function drawSimpleTable(doc, headers, colWidths, alignments, rows, startY, options = {}) {
    const {
        rowColorFn = null,
        cellStyleFn = null,
        bordered = false,
        headerFontSize = 8,
        bodyFontSize = 7.8,
        minRowHeight = 13,
        rowPad = 4,
        xStart = 28,
        summaryLastRow = false,
        emptyPlaceholder = '-',
        onNewPage = null,
    } = options;

    let y = startY;
    const tableW = colWidths.reduce((a, b) => a + b, 0);

    const drawHeaderRow = (currY) => {
        if (bordered) {
            doc.moveTo(xStart, currY).lineTo(xStart + tableW, currY).lineWidth(0.7).stroke('#334155');
        }
        const hHeights = headers.map((h, idx) =>
            doc.font('Helvetica-Bold').fontSize(headerFontSize).heightOfString(h, { width: colWidths[idx] - 4 })
        );
        const headerH = Math.max(15, Math.max(...hHeights) + 6);
        let x = xStart;
        headers.forEach((h, idx) => {
            doc.font('Helvetica-Bold').fontSize(headerFontSize).fillColor('#000000')
                .text(h, x + 2, currY + 3, { width: colWidths[idx] - 4, align: alignments[idx] || 'left' });
            x += colWidths[idx];
        });
        const lineY = currY + headerH;
        doc.moveTo(xStart, lineY).lineTo(xStart + tableW, lineY).lineWidth(0.7).stroke('#334155');
        return lineY + (bordered ? 0 : 4);
    };

    y = drawHeaderRow(y);

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        const isSummary = summaryLastRow && rIdx === rows.length - 1;
        const heights = row.map((cell, idx) =>
            doc.font('Helvetica').fontSize(bodyFontSize).heightOfString(clean(cell, emptyPlaceholder), { width: colWidths[idx] - 4 })
        );
        const rowH = Math.max(minRowHeight, Math.max(...heights) + rowPad);

        if (y + rowH > 720) {
            const nextY = onNewPage ? onNewPage() : 108;
            y = drawHeaderRow(nextY);
        }

        if (isSummary) {
            doc.moveTo(xStart, y).lineTo(xStart + tableW, y).lineWidth(0.7).stroke('#000000');
            y += 2;
        }

        let x = xStart;
        row.forEach((cell, idx) => {
            const txtColor = rowColorFn ? rowColorFn(row, idx) : '#000000';
            const fontName = cellStyleFn ? cellStyleFn(row, idx) : 'Helvetica';
            doc.font(fontName).fontSize(bodyFontSize).fillColor(txtColor)
                .text(clean(cell, emptyPlaceholder), x + 2, y + 2, {
                    width: colWidths[idx] - 4,
                    align: alignments[idx] || 'left'
                });
            x += colWidths[idx];
        });

        if (isSummary) {
            doc.moveTo(xStart, y + rowH).lineTo(xStart + tableW, y + rowH).lineWidth(0.7).stroke('#000000');
        } else if (bordered) {
            doc.moveTo(xStart, y + rowH).lineTo(xStart + tableW, y + rowH).lineWidth(0.4).stroke('#cbd5e1');
        }
        y += rowH;
    }

    return y + 4;
}

function drawLegend(doc, y) {
    doc.rect(28, y, 7, 7).fill('#dc2626');
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#dc2626').text('Positivo', 38, y);

    doc.rect(82, y, 7, 7).fill('#1d4ed8');
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#1d4ed8').text('Negativo', 92, y);

    doc.rect(136, y, 7, 7).fill('#6b7280');
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#6b7280').text('Pendiente', 146, y);

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#000000').text('Leyenda', 28, y + 13, { underline: true });
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000000').text('NA : No Aplica', 28, y + 25);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000000').text('NI : No Informado', 28, y + 36);
    return y + 48;
}

function drawReferenciasAndSignatures(doc, data, startY, trackPage, headerOpts, useBlueLegal = true) {
    const { caso, firmaGm, firmaJl, firmaGmImg, firmaJlImg, bmoDet, referencias } = data;
    let y = startY;

    const newPage = () => {
        doc.addPage();
        trackPage();
        return drawCommonHeader(doc, headerOpts);
    };

    if (y > 600) y = newPage();

    y = drawSectionHeader(doc, 'Fecha y hora de la obtención de resultados de análisis', y);
    const refRows = referencias.length > 0
        ? referencias.map((r) => [
            clean(r.nombre_tecnica),
            clean(r.resultado_fecha, clean(caso.fecha_analisis, '-')),
            formatHora(r.resultado_hora, '-'),
            getAlcanceBySede(r, caso.id_lugaranalisis) || 'NI'
        ])
        : bmoDet.slice(0, 1).map((r) => [
            clean(r.nombre_tecnica),
            clean(r.bmo_resolucion_fecha, '-'),
            formatHora(r.bmo_resolucion_hora, '-'),
            'NI'
        ]);

    if (refRows.length > 0) {
        y = drawSimpleTable(
            doc,
            ['Técnica', 'Fecha', 'Hora', 'Referencia'],
            [216, 68, 48, 224],
            ['left', 'left', 'left', 'left'],
            refRows,
            y,
            { onNewPage: newPage }
        );
    }

    if (y > 610) y = newPage();

    const finLineY = y + 4;
    doc.moveTo(28, finLineY).lineTo(584, finLineY).lineWidth(1.2).stroke(BLUE_LINE);

    const legalColor = useBlueLegal ? BLUE_ACCENT : '#000000';
    const txt1 = 'FIN DEL CASO: Este documento no puede ser reproducido por ningún medio, tanto parcial como total, sin autorización escrita de ADL diagnostic Chile SpA. Los resultados expresados en el presente informe sólo se limitan a la presente muestra y no necesariamente reflejan el estado sanitario de la población.';
    const txt2 = 'Los resultados emitidos aplican a la muestra tal como se recibió. (*) Corresponde a información entregada por el cliente.';

    const notaY = finLineY + 5;
    doc.font('Helvetica').fontSize(7.2).fillColor(legalColor).text(txt1, 28, notaY, { width: 556 });
    const nota2Y = notaY + doc.heightOfString(txt1, { width: 556 }) + 2;
    doc.font('Helvetica').fontSize(7.2).fillColor(legalColor).text(txt2, 28, nota2Y, { width: 556 });

    const sigImgY = nota2Y + 20;
    const sigTextY = sigImgY + 46;
    if (sigTextY + 40 > 730) {
        y = newPage();
    }

    const imgBaseY = sigTextY + 40 > 730 ? y + 10 : sigImgY;
    const textBaseY = imgBaseY + 46;

    const drawSigImage = (dataUrl, xBox) => {
        if (!dataUrl || typeof dataUrl !== 'string') return;
        const m = dataUrl.match(/^data:image\/(?:png|jpeg|jpg|webp);base64,(.+)$/i);
        if (!m) return;
        try {
            const imgBuf = Buffer.from(m[1], 'base64');
            doc.image(imgBuf, xBox, imgBaseY, { fit: [150, 42], align: 'left', valign: 'bottom' });
        } catch (err) {
            logger.warn(`No se pudo dibujar imagen de firma en PDF: ${err.message}`);
        }
    };
    drawSigImage(firmaGmImg, 68);
    drawSigImage(firmaJlImg, 368);

    const sedeUpper = clean(caso.nombre_lugaranalisis, '').toUpperCase();
    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#000000')
        .text(firmaGm || 'Encargado Gestión de Muestras', 68, textBaseY, { width: 230 });
    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#000000')
        .text(clean(caso.firma_gm_cargo, 'Encargado Gestión de Muestras (GEM)'), 68, textBaseY + 11, { width: 230 });
    if (sedeUpper) doc.font('Helvetica-Bold').fontSize(8.8).text(sedeUpper, 68, textBaseY + 22, { width: 230 });

    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#000000')
        .text(firmaJl || 'Jefe Laboratorio', 368, textBaseY, { width: 210 });
    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#000000')
        .text(clean(caso.firma_jl_cargo, 'Jefe Laboratorio'), 368, textBaseY + 11, { width: 210 });
    if (sedeUpper) doc.font('Helvetica-Bold').fontSize(8.8).text(sedeUpper, 368, textBaseY + 22, { width: 210 });
}

function renderExamSummarySection(doc, data, y, newPage) {
    y = drawSectionHeader(doc, 'Exámenes convencionales:', y);
    const examRows = [
        ...data.bmoEnc.map((r) => [
            clean(r.nombre_tecnica),
            clean(r.nombre_organo),
            mapResultadoBmo(r.resultado, clean(r.nombre_tecnica).toUpperCase().includes('ELF')),
            'NA',
            String(r.pol_npooles ?? r.pol_npeces ?? 1),
            String(r.positivos ?? 0),
            String(r.negativos ?? 0)
        ]),
        ...data.extraExams.map((r) => [
            clean(r.nombre_tecnica),
            clean(r.nombre_organo),
            mapResultadoBmo(r.resultado),
            'NA',
            String(r.total ?? 1),
            String(r.positivos ?? 0),
            String(r.negativos ?? 0)
        ])
    ];

    if (examRows.length > 0) {
        y = drawSimpleTable(
            doc,
            ['Técnica', 'Tejido', 'Resultado', 'Intensidad', 'Total', 'Pos', 'Neg'],
            [196, 100, 75, 65, 40, 40, 40],
            ['left', 'left', 'left', 'left', 'right', 'right', 'right'],
            examRows,
            y,
            {
                rowColorFn: (row) => colorForResultado(row[2]),
                cellStyleFn: (_row, idx) => (idx === 2 ? 'Helvetica-Oblique' : 'Helvetica'),
                onNewPage: newPage
            }
        );
    } else {
        doc.font('Helvetica').fontSize(8).fillColor('#64748b').text('Sin registros de exámenes asociados.', 28, y);
        y += 16;
    }

    return drawLegend(doc, y + 6);
}

// ============================================================================
// Formato 1: PVP (id_programa = 3)
// ============================================================================
function renderPvpCase(doc, data, trackPage) {
    if (data.morfometria?.length > 0 || data.necroExt?.length > 0 || data.necroInt?.length > 0) {
        renderIsaCase(doc, data, trackPage);
        return;
    }
    const { caso, bmoDet } = data;
    const headerOpts = { casoAdlab: caso.caso_adlab };
    const newPage = () => {
        doc.addPage();
        trackPage();
        return drawCommonHeader(doc, headerOpts);
    };

    let y = drawCommonHeader(doc, headerOpts);
    y = drawSectionHeader(doc, 'Datos del Cliente:', y);
    y = drawTwoColPairs(doc, [
        ['Empresa', caso.nombre_empresa],
        ['Dirección', caso.direccion_empresa],
        ['Contacto', clean(caso.cliente_entrega) || clean(caso.contacto_empresa, 'No informado')],
        ['Programa', caso.nombre_programa],
    ], [
        ['Nombre Centro', caso.nombre_centro],
        ['Código Centro', caso.codigo_centro],
        ['Ubicación', clean(caso.nombre_zonageografica) || clean(caso.ubicacion, 'No informado')],
        ['Zona Sernapesca', 'No informado'],
    ], y);

    const lugarStr = LUGAR_DIRECCION[caso.id_lugaranalisis] || clean(caso.nombre_lugaranalisis, 'No informado');
    y = drawSectionHeader(doc, 'Datos de la Muestra:', y + 2);
    y = drawTwoColPairs(doc, [
        ['N° Recepción', caso.n_recepcion],
        ['Lugar Análisis', lugarStr],
        ['Estado Informe', clean(caso.estado_caso, 'FINAL')],
        ['*Especie', caso.nombre_especie],
        ['*Estadío', caso.nombre_estadio],
        ['*Tipo Agua', caso.nombre_tipoagua],
        ['*Lote', caso.lote],
        ['*Contenedor', caso.contenedor],
    ], [
        ['*Tipo Muestra', caso.nombre_tipomuestra],
        ['*Tipo Muestreo', caso.nombre_tipomuestreo],
        ['*N° Muestras', caso.n_totalmuestras],
        ['*Fecha Muestreo', caso.fecha_muestreo],
        ['*Fecha Recepción', caso.fecha_recepcion],
        ['Hora Recepción', formatHora(caso.hora_recepcion || caso.hora_caso)],
        ['Fecha Análisis', caso.fecha_analisis],
        ['Fecha Informe', caso.fecha_informe],
    ], y);

    y = renderExamSummarySection(doc, data, y + 8, newPage);

    if (clean(caso.comentario)) {
        y = drawSectionHeader(doc, 'Comentario:', y + 4);
        doc.font('Helvetica').fontSize(8).fillColor('#000000').text(clean(caso.comentario), 28, y, { width: 556 });
    }

    // Página 2
    y = newPage();
    if (bmoDet.length > 0) {
        y = drawSectionHeader(doc, 'Tabla CT:', y);
        const ctRows = bmoDet.map((r) => [
            clean(r.nombre_tecnica),
            String(r.pool ?? ''),
            clean(r.nombre_organo),
            mapResultadoBmo(r.resultado),
            clean(r.ct, 'no Ct')
        ]);
        y = drawSimpleTable(
            doc,
            ['Técnica', 'Pool', 'Tejido', 'Resultado', 'CT'],
            [236, 45, 130, 75, 70],
            ['left', 'right', 'left', 'left', 'right'],
            ctRows,
            y,
            {
                rowColorFn: (row, idx) => (idx >= 3 && clean(row[3]).toLowerCase().includes('positiv') ? '#dc2626' : '#000000'),
                cellStyleFn: (_row, idx) => (idx === 2 || idx === 3 ? 'Helvetica-Oblique' : 'Helvetica'),
                onNewPage: newPage
            }
        );
    }

    drawReferenciasAndSignatures(doc, data, y + 6, trackPage, headerOpts, true);
}

// ============================================================================
// Formato 2: ISA (id_programa = 5, ref. PM-172097.pdf)
// ============================================================================
function renderIsaCase(doc, data, trackPage) {
    const { caso, necroExt, necroInt, morfometria } = data;
    const headerOpts = { casoAdlab: caso.caso_adlab };
    const newPage = () => {
        doc.addPage();
        trackPage();
        return drawCommonHeader(doc, headerOpts);
    };

    let y = drawCommonHeader(doc, headerOpts);
    y = drawSectionHeader(doc, 'Datos del Cliente:', y);
    y = drawTwoColPairs(doc, [
        ['Empresa', caso.nombre_empresa],
        ['Dirección', caso.direccion_empresa],
        ['Contacto', clean(caso.cliente_entrega) || clean(caso.contacto_empresa, 'No informado')],
        ['Programa', caso.nombre_programa],
    ], [
        ['Nombre Centro', caso.nombre_centro],
        ['Código Centro', caso.codigo_centro],
        ['Ubicación', clean(caso.nombre_zonageografica) || clean(caso.ubicacion, 'No informado')],
        ['Zona Sernapesca', 'No informado'],
    ], y);

    const lugarStr = LUGAR_DIRECCION[caso.id_lugaranalisis] || clean(caso.nombre_lugaranalisis, 'No informado');
    y = drawSectionHeader(doc, 'Datos de la Muestra:', y + 2);
    y = drawTwoColPairs(doc, [
        ['N° Recepción', caso.n_recepcion],
        ['Lugar Análisis', lugarStr],
        ['Estado Informe', clean(caso.estado_caso, 'FINAL')],
        ['*Especie', caso.nombre_especie],
        ['*Estadío', caso.nombre_estadio],
        ['*Tipo Agua', caso.nombre_tipoagua],
        ['*Lote', caso.lote],
        ['*Contenedor', caso.contenedor],
    ], [
        ['*Tipo Muestra', caso.nombre_tipomuestra],
        ['*Tipo Muestreo', caso.nombre_tipomuestreo],
        ['*N° Muestras', caso.n_totalmuestras],
        ['*Fecha Muestreo', caso.fecha_muestreo],
        ['*Fecha Recepción', caso.fecha_recepcion],
        ['Hora Recepción', formatHora(caso.hora_recepcion || caso.hora_caso)],
        ['Fecha Análisis', caso.fecha_analisis],
        ['Fecha Informe', caso.fecha_informe],
    ], y);

    if (morfometria?.length > 0) {
        y = drawSectionHeader(doc, 'Morfometría:', y + 4);
        const morfoRows = morfometria.map((m) => [
            clean(m.contenedor || caso.contenedor),
            String(m.id_pez ?? m.n_pez ?? ''),
            formatNum(m.peso),
            formatNum(m.longitud ?? m.long),
            formatNum(m.fc),
        ]);
        const avgPeso = morfometria.reduce((s, m) => s + Number(m.peso || 0), 0) / morfometria.length;
        const avgLong = morfometria.reduce((s, m) => s + Number(m.longitud ?? m.long ?? 0), 0) / morfometria.length;
        const avgFc = morfometria.reduce((s, m) => s + Number(m.fc || 0), 0) / morfometria.length;
        morfoRows.push(['', 'Promedio:', formatNum(avgPeso), formatNum(avgLong), formatNum(avgFc)]);

        y = drawSimpleTable(
            doc,
            ['Contenedor', 'N° Pez', 'Peso (g)', 'Long (cm)', 'FC'],
            [140, 56, 58, 58, 56],
            ['left', 'right', 'right', 'right', 'right'],
            morfoRows,
            y,
            {
                xStart: 78,
                bodyFontSize: 7.4,
                minRowHeight: 11,
                rowPad: 2,
                summaryLastRow: true,
                emptyPlaceholder: '',
                cellStyleFn: (row) => (row[1] === 'Promedio:' ? 'Helvetica-Bold' : 'Helvetica'),
                onNewPage: newPage
            }
        );
    }

    if (necroExt.length > 0) {
        if (y > 600) y = newPage();
        y = drawSectionHeader(doc, 'Necropsia Externa:', y + 2);
        y = drawSimpleTable(
            doc,
            ['Organo', 'Hallazgo', 'Localización', 'Intensidad/Cant.', 'Unid / Total'],
            [110, 140, 110, 110, 86],
            ['left', 'left', 'left', 'left', 'right'],
            necroExt.map((n) => [
                clean(n.organo),
                clean(n.hallazgo, 'NA'),
                clean(n.localizacion, 'NA'),
                clean(n.intensidad, 'NA'),
                `${n.muestra ?? 0}  de  ${n.total_muestra ?? caso.n_totalmuestras ?? 0}`
            ]),
            y,
            { bodyFontSize: 7.5, onNewPage: newPage }
        );
    }

    if (necroInt.length > 0) {
        if (y > 600) y = newPage();
        y = drawSectionHeader(doc, 'Necropsia Interna:', y + 2);
        y = drawSimpleTable(
            doc,
            ['Organo', 'Hallazgo', 'Localización', 'Intensidad/Cant.', 'Unid / Total'],
            [110, 140, 110, 110, 86],
            ['left', 'left', 'left', 'left', 'right'],
            necroInt.map((n) => [
                clean(n.organo),
                clean(n.hallazgo, 'NA'),
                clean(n.localizacion, 'NA'),
                clean(n.intensidad, 'NA'),
                `${n.muestra ?? 0}  de  ${n.total_muestra ?? caso.n_totalmuestras ?? 0}`
            ]),
            y,
            { bodyFontSize: 7.5, onNewPage: newPage }
        );
    }

    if (y > 560) y = newPage();
    y = renderExamSummarySection(doc, data, y + 4, newPage);

    if (clean(caso.comentario)) {
        if (y > 620) y = newPage();
        y = drawSectionHeader(doc, 'Comentario:', y + 4);
        doc.font('Helvetica').fontSize(8).fillColor('#000000').text(clean(caso.comentario), 28, y, { width: 556 });
        y += doc.heightOfString(clean(caso.comentario), { width: 556 }) + 10;
    }

    drawReferenciasAndSignatures(doc, data, y + 6, trackPage, headerOpts, true);
}

// ============================================================================
// Formato 2 & 3: ISA (id_programa = 5) y PSEVC - SRS (id_programa = 10)
// ============================================================================
function renderIsaOrSrsCase(doc, data, trackPage, isSrs) {
    const { caso, tipoMuestreoSp, bmoDet, cisaPool, srsPool, necroExt, necroInt } = data;
    const headerOpts = {
        rightLines: [
            { label: 'N° Caso:', value: caso.caso_adlab, size: 11 },
            { label: 'N° Informe sanitario:', value: clean(caso.n_sanitario, '----'), size: 8.5, gap: 11 },
        ]
    };
    const newPage = () => {
        doc.addPage();
        trackPage();
        return drawCommonHeader(doc, headerOpts);
    };

    let y = drawCommonHeader(doc, headerOpts);
    y = drawSectionHeader(doc, 'Datos del Cliente:', y);

    if (isSrs) {
        doc.font('Helvetica').fontSize(8.2).fillColor('#000000').text('Programa', 28, y, { width: 82 });
        doc.text(':', 110, y);
        doc.text(clean(caso.nombre_programa), 120, y, { width: 460 });
        y += 13;
        y = drawTwoColPairs(doc, [
            ['Empresa', caso.nombre_empresa],
            ['Dirección', caso.direccion_empresa],
            ['Contacto', clean(caso.cliente_entrega) || clean(caso.contacto_empresa, 'No informado')],
        ], [
            ['Nombre Centro', caso.nombre_centro],
            ['Código Centro', caso.codigo_centro],
            ['Ubicación', clean(caso.nombre_zonageografica) || clean(caso.ubicacion, 'No informado')],
            ['Zona Sernapesca', 'No informado'],
            ['N° Solicitud Muestreo', clean(caso.n_folio || caso.n_informe, 'NI')],
        ], y);
    } else {
        y = drawTwoColPairs(doc, [
            ['Empresa', caso.nombre_empresa],
            ['Dirección', caso.direccion_empresa],
            ['Contacto', clean(caso.cliente_entrega) || clean(caso.contacto_empresa, 'No informado')],
            ['Programa', caso.nombre_programa],
        ], [
            ['Nombre Centro', caso.nombre_centro],
            ['Código Centro', caso.codigo_centro],
            ['Ubicación', clean(caso.nombre_zonageografica) || clean(caso.ubicacion, 'No informado')],
            ['Zona Sernapesca', 'No informado'],
            ['N° Solicitud Muestreo', clean(caso.n_folio || caso.n_informe, 'NI')],
        ], y);
    }

    const lugarStr = LUGAR_DIRECCION[caso.id_lugaranalisis] || clean(caso.nombre_lugaranalisis, 'No informado');
    const certificadorStr = clean(caso.nombre_veterinario)
        ? `${clean(caso.nombre_veterinario)}${clean(caso.n_inscripcion) ? ` - N° Insc.: ${clean(caso.n_inscripcion)}` : ''}`
        : 'No informado';
    y = drawSectionHeader(doc, 'Datos de la Muestra:', y);
    y = drawTwoColPairs(doc, [
        ['N° Recepción', caso.n_recepcion],
        ['Lugar Análisis', lugarStr],
        ['Estado Informe', clean(caso.estado_caso, 'FINAL')],
        ['*Estadío', caso.nombre_estadio],
        ['*Tipo Agua', caso.nombre_tipoagua],
        ['Certificador', certificadorStr],
        ['Tipo Muestreo Sernapesca', tipoMuestreoSp],
    ], [
        ['*Tipo Muestra', caso.nombre_tipomuestra],
        ['*Tipo Muestreo', caso.nombre_tipomuestreo],
        ['*N° Muestras', caso.n_totalmuestras],
        ['*W x Centro (gr)', formatNum(caso.pp_centro)],
        ['*Fecha/Hora Muestreo', `${clean(caso.fecha_muestreo)} - ${formatHora(caso.hora_muestreo)}`],
        ['Fecha/Hora Recepción', `${clean(caso.fecha_recepcion)} - ${formatHora(caso.hora_recepcion || caso.hora_caso)}`],
        ['Fecha Análisis', caso.fecha_analisis],
        ['Fecha Informe', caso.fecha_informe],
        ['*Metodología de Muestreo', 'LABD-NT1'],
    ], y, 108, 108);

    const pools = isSrs ? srsPool : cisaPool;
    if (pools.length > 0) {
        y = drawSectionHeader(doc, isSrs ? 'Tabla de datos' : 'Tabla de datos - Constitución de pooles', y + 2);
        y = drawSimpleTable(
            doc,
            ['*Especie', '*Lote', '*Contenedor', isSrs ? '*Estadío' : '*Estadio', '*N° Muestras'],
            [70, 180, 120, 106, 80],
            ['left', 'left', 'left', 'left', 'right'],
            pools.map((r) => [
                clean(r.nombre_especie),
                clean(r.lote),
                clean(r.contenedor),
                clean(r.nombre_estadio),
                String(r.tot_muestras ?? 0)
            ]),
            y,
            { bordered: true, bodyFontSize: 7.5, onNewPage: newPage }
        );
    }

    if (!isSrs && necroExt.length > 0) {
        y = drawSectionHeader(doc, 'Necropsia Externa:', y + 2);
        y = drawSimpleTable(
            doc,
            ['Organo', 'Hallazgo', 'Localización', 'Intensidad/Cant.', 'Unid / Total'],
            [110, 140, 110, 110, 86],
            ['left', 'left', 'left', 'left', 'right'],
            necroExt.map((n) => [
                clean(n.organo),
                clean(n.hallazgo, 'NA'),
                clean(n.localizacion, 'NA'),
                clean(n.intensidad, 'NA'),
                `${n.muestra ?? 0}  de  ${n.total_muestra ?? caso.n_totalmuestras ?? 0}`
            ]),
            y,
            { bodyFontSize: 7.5, onNewPage: newPage }
        );
    }

    if (!isSrs && necroInt.length > 0) {
        y = drawSectionHeader(doc, 'Necropsia Interna:', y + 2);
        y = drawSimpleTable(
            doc,
            ['Organo', 'Hallazgo', 'Localización', 'Intensidad/Cant.', 'Unid / Total'],
            [110, 140, 110, 110, 86],
            ['left', 'left', 'left', 'left', 'right'],
            necroInt.map((n) => [
                clean(n.organo),
                clean(n.hallazgo, 'NA'),
                clean(n.localizacion, 'NA'),
                clean(n.intensidad, 'NA'),
                `${n.muestra ?? 0}  de  ${n.total_muestra ?? caso.n_totalmuestras ?? 0}`
            ]),
            y,
            { bodyFontSize: 7.5, onNewPage: newPage }
        );
    }

    if (y > 560) y = newPage();
    y = renderExamSummarySection(doc, data, y + 4, newPage);

    // Tabla CT (matricial si es 1 patógeno + ELF/srs_pool1; estándar si hay múltiples técnicas)
    if (bmoDet.length > 0) {
        if (y > 560) y = newPage();
        y = drawSectionHeader(doc, 'Tabla CT:', y + 4);

        const isElfTec = (name) => clean(name).toUpperCase().includes('ELF');
        const distinctNonElf = [...new Set(bmoDet.filter((r) => !isElfTec(r.nombre_tecnica)).map((r) => clean(r.nombre_tecnica)))];
        const elfTec = bmoDet.find((r) => isElfTec(r.nombre_tecnica));

        if (distinctNonElf.length <= 1 && (pools.length > 0 || elfTec)) {
            const mainTec = bmoDet.find((r) => !isElfTec(r.nombre_tecnica));
            const mainLabel = clean(mainTec?.nombre_tecnica, isSrs ? 'RT-PCR Piscirickettsia salmonis' : 'RT-PCR ISAV');
            const nPecesPool = Number(mainTec?.pol_npeces || 3);
            const constMap = buildConstituidoPorMap(pools, nPecesPool);

            const byPool = new Map();
            for (const r of bmoDet) {
                const p = Number(r.pool || 0);
                if (!byPool.has(p)) byPool.set(p, { pool: p, organo: clean(r.nombre_organo), main: null, elf: null, poolText: clean(r.pool_text) });
                const entry = byPool.get(p);
                if (isElfTec(r.nombre_tecnica)) entry.elf = r;
                else entry.main = r;
            }

            const ctMatrixRows = [...byPool.values()].sort((a, b) => a.pool - b.pool).map((e) => [
                String(e.pool),
                clean(caso.nombre_especie),
                e.organo || '-',
                clean(e.main?.ct, 'no Ct'),
                e.main ? mapResultadoBmo(e.main.resultado, false) : '-',
                clean(e.elf?.ct, ''),
                e.elf ? mapResultadoBmo(e.elf.resultado, true) : '',
                e.poolText || constMap.get(e.pool) || ''
            ]);

            y = drawSimpleTable(
                doc,
                ['Pool', 'Especie', 'Matriz', `${mainLabel} Ct`, 'Interp.', 'ELF Ct', 'Interp.', 'Constituido por'],
                [28, 44, 96, 86, 48, 42, 48, 164],
                ['right', 'left', 'left', 'right', 'left', 'right', 'left', 'left'],
                ctMatrixRows,
                y,
                {
                    bordered: true,
                    headerFontSize: 7.2,
                    bodyFontSize: 7.2,
                    cellStyleFn: (row) => (row[4] === 'Positivo' ? 'Helvetica-Bold' : 'Helvetica'),
                    onNewPage: newPage
                }
            );

            y += 2;
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#000000')
                .text(`Rangos de referencia:  ${mainLabel}: <= 35,000 Positivo / > 35,000 Negativo   |   RT-PCR ELF: <= 30,000 Aceptado / > 30,000 Rechazado`, 28, y, { width: 556 });
            y += 14;
        } else {
            const ctRows = bmoDet.map((r) => [
                clean(r.nombre_tecnica),
                String(r.pool ?? ''),
                clean(r.nombre_organo),
                mapResultadoBmo(r.resultado, isElfTec(r.nombre_tecnica)),
                clean(r.ct, '-')
            ]);
            y = drawSimpleTable(
                doc,
                ['Técnica', 'Pool', 'Tejido', 'Resultado', 'CT'],
                [236, 45, 130, 75, 70],
                ['left', 'right', 'left', 'left', 'right'],
                ctRows,
                y,
                {
                    rowColorFn: (row, idx) => (idx >= 3 ? colorForResultado(row[3]) : '#000000'),
                    cellStyleFn: (_row, idx) => (idx === 2 || idx === 3 ? 'Helvetica-Oblique' : 'Helvetica'),
                    onNewPage: newPage
                }
            );
        }
    }

    drawReferenciasAndSignatures(doc, data, y + 6, trackPage, headerOpts, true);
}

// ============================================================================
// Formato 4: PVA (id_programa = 1)
// ============================================================================
function renderPvaCase(doc, data, trackPage) {
    const { caso, bmoDet, pvaPool } = data;
    const headerOpts = {
        title: 'INFORME ENSAYOS DE LABORATORIO INF/PSEV LABD-NT2',
        rightLines: [
            { label: 'N° Caso:', value: caso.caso_adlab, size: 11 },
            { label: 'N° Informe SERNAPESCA Online:', value: clean(caso.n_sanitario ? `${caso.n_sanitario}26` : '----'), size: 8, gap: 10 },
            { label: 'N° Solicitud Muestreo:', value: clean(caso.n_folio || caso.n_informe, '----'), size: 8, gap: 10 },
            { label: 'N° Informe sanitario:', value: clean(caso.n_sanitario, '----'), size: 8, gap: 10 },
            { label: 'Código Laboratorio:', value: '1001', size: 8, gap: 10 },
        ]
    };
    const newPage = () => {
        doc.addPage();
        trackPage();
        return drawCommonHeader(doc, headerOpts);
    };

    let y = drawCommonHeader(doc, headerOpts);
    y = drawSectionHeader(doc, 'Datos del Cliente:', y);
    y = drawTwoColPairs(doc, [
        ['Empresa', caso.nombre_empresa],
        ['Dirección', caso.direccion_empresa],
        ['Contacto', clean(caso.cliente_entrega) || clean(caso.contacto_empresa, 'No informado')],
        ['Programa', 'PVA'],
    ], [
        ['Nombre Centro', caso.nombre_centro],
        ['Código Centro', caso.codigo_centro],
        ['Ubicación', clean(caso.nombre_zonageografica) || clean(caso.ubicacion, 'No informado')],
        ['Rut', clean(caso.rut_empresa, 'No informado')],
    ], y);

    const lugarStr = LUGAR_DIRECCION[caso.id_lugaranalisis] || clean(caso.nombre_lugaranalisis, 'No informado');
    const certificadorStr = clean(caso.nombre_veterinario)
        ? `${clean(caso.nombre_veterinario)}${clean(caso.n_inscripcion) ? ` - N° Insc.: ${clean(caso.n_inscripcion)}` : ''}`
        : 'No informado';
    const matrizTxt = clean(bmoDet[0]?.nombre_organo, 'Riñón-Bazo-Corazón');
    y = drawSectionHeader(doc, 'Datos de la Muestra:', y);
    y = drawTwoColPairs(doc, [
        ['N° Recepción', caso.n_recepcion],
        ['Lugar Análisis', lugarStr],
        ['Estado Informe', clean(caso.estado_caso, 'FINAL')],
        ['*Especie', caso.nombre_especie],
        ['*Estadío', caso.nombre_estadio],
        ['*Tipo Agua', caso.nombre_tipoagua],
        ['Población', formatIntMiles(caso.poblacion)],
        ['Certificador', certificadorStr],
    ], [
        ['*Tipo Muestra', caso.nombre_tipomuestra],
        ['*Tipo Muestreo', caso.nombre_tipomuestreo],
        ['*N° Muestras', caso.n_totalmuestras],
        ['*W x Centro (gr)', formatNum(caso.pp_centro)],
        ['*Fecha Muestreo', `${clean(caso.fecha_muestreo)} - ${formatHora(caso.hora_muestreo)}`],
        ['Fecha/Hora Recepción', `${clean(caso.fecha_recepcion)} - ${formatHora(caso.hora_recepcion || caso.hora_caso)}`],
        ['Fecha Análisis', caso.fecha_analisis],
        ['Fecha Informe', caso.fecha_informe],
        ['*Metodología de Muestreo', 'LABD-NT1'],
        ['Muestreo', clean(caso.muestreo_semestre, 'No informado')],
        ['Matriz de reporte SIFA', matrizTxt],
        ['Matriz muestreada', matrizTxt],
    ], y, 90, 108);

    if (pvaPool.length > 0) {
        y = drawSectionHeader(doc, 'Tabla de datos - Constitución de pooles', y + 2);
        y = drawSimpleTable(
            doc,
            ['*Especie', '*Lote', '*Contenedor', '*Estadio', '*N° Muestras'],
            [70, 180, 120, 106, 80],
            ['left', 'left', 'left', 'left', 'right'],
            pvaPool.map((r) => [clean(r.nombre_especie), clean(r.lote), clean(r.contenedor), clean(r.nombre_estadio), String(r.tot_muestras ?? 0)]),
            y,
            { bordered: true, bodyFontSize: 7.5, onNewPage: newPage }
        );
    }

    // Resultados de Biología Molecular (Alphavirus, Totivirus, IHNV, VHSV, EHNV, ELF)
    y = drawSectionHeader(doc, 'Resultados de Biología Molecular:', y + 2);
    const virusCols = ['Alphavirus', 'Totivirus', 'IHNV', 'VHSV', 'EHNV', 'ELF'];
    const matchVirus = (name) => {
        const u = clean(name).toUpperCase();
        if (u.includes('ALPHAVIRUS') || u.includes('PD')) return 'Alphavirus';
        if (u.includes('PMCV') || u.includes('LOVOLL') || u.includes('TOTIVIRUS')) return 'Totivirus';
        if (u.includes('IHNV')) return 'IHNV';
        if (u.includes('VHSV')) return 'VHSV';
        if (u.includes('EHNV')) return 'EHNV';
        if (u.includes('ELF')) return 'ELF';
        return null;
    };

    const byPool = new Map();
    let nPecesPool = 5;
    for (const r of bmoDet) {
        if (r.pol_npeces) nPecesPool = Number(r.pol_npeces);
        const p = Number(r.pool || 0);
        if (!byPool.has(p)) byPool.set(p, { pool: p, poolText: clean(r.pool_text) });
        const key = matchVirus(r.nombre_tecnica);
        if (key) {
            byPool.get(p)[key] = {
                ct: clean(r.ct, 'no Ct'),
                interp: mapResultadoBmo(r.resultado, key === 'ELF')
            };
        }
    }

    const pvaMatrixRows = [...byPool.values()].sort((a, b) => a.pool - b.pool).map((e) => [
        String(e.pool),
        ...virusCols.map((v) => (v === 'ELF' ? (e[v]?.interp || '') : e[v] ? `${e[v].ct} ${e[v].interp}` : '-'))
    ]);

    y = drawSimpleTable(
        doc,
        ['Pool', ...virusCols],
        [36, 92, 92, 92, 92, 92, 60],
        ['right', 'left', 'left', 'left', 'left', 'left', 'left'],
        pvaMatrixRows,
        y,
        { bordered: true, headerFontSize: 7.5, bodyFontSize: 7.2, onNewPage: newPage }
    );

    // Página 2: N° Pool | Pool (constituido por) + Referencias + Firmas
    y = newPage();
    const constMap = buildConstituidoPorMap(pvaPool, nPecesPool);
    const poolCompRows = [...byPool.values()].sort((a, b) => a.pool - b.pool).map((e) => [
        String(e.pool),
        e.poolText || constMap.get(e.pool) || '-'
    ]);
    if (poolCompRows.length > 0) {
        y = drawSimpleTable(
            doc,
            ['N° Pool', 'Pool'],
            [60, 496],
            ['left', 'left'],
            poolCompRows,
            y,
            { bordered: true, bodyFontSize: 7.5, onNewPage: newPage }
        );
    }

    drawReferenciasAndSignatures(doc, data, y + 8, trackPage, headerOpts, false);
}

// ============================================================================
// Formato 5: SCREE (id_programa = 2)
// ============================================================================
function renderScreeCase(doc, data, trackPage) {
    const { caso, bmoDet } = data;
    const headerOpts = {
        title: 'INFORME SCREENING DE REPRODUCTORES (INF/PSGR)',
        subtitle: 'Código SERNAPESCA del Laboratorio: 1001',
        rightLines: [
            { label: 'N° Informe:', value: clean(caso.n_informe, '1'), size: 9.5, gap: 12 },
            { label: 'N° Caso:', value: caso.caso_adlab, size: 9.5, gap: 14 },
            { label: 'N° Informe Muestreo:', value: clean(caso.n_sanitario, '----'), size: 8, gap: 11 },
            { label: 'N° Solicitud Muestreo:', value: clean(caso.n_folio, '----'), size: 8, gap: 11 },
        ]
    };
    const newPage = () => {
        doc.addPage();
        trackPage();
        return drawCommonHeader(doc, headerOpts);
    };

    let y = drawCommonHeader(doc, headerOpts);
    y = drawSectionHeader(doc, 'Datos del Cliente:', y);
    y = drawTwoColPairs(doc, [
        ['Empresa', caso.nombre_empresa],
        ['Rut', clean(caso.rut_empresa, 'No informado')],
    ], [
        ['Nombre Centro', caso.nombre_centro],
        ['Código Centro', caso.codigo_centro],
    ], y);

    const lugarStr = LUGAR_DIRECCION[caso.id_lugaranalisis] || clean(caso.nombre_lugaranalisis, 'No informado');
    y = drawSectionHeader(doc, 'Datos de la Muestra:', y);
    y = drawTwoColPairs(doc, [
        ['Lugar Análisis', lugarStr],
        ['Estado Informe', clean(caso.estado_caso, 'FINAL')],
        ['*N° Muestras', caso.n_totalmuestras],
        ['*W x Centro (gr)', formatNum(caso.pp_centro)],
        ['*Tipo Muestra', caso.nombre_tipomuestra],
        ['*Especie', caso.nombre_especie],
    ], [
        ['Muestreador', clean(caso.cliente_entrega, 'No informado')],
        ['Sexo', clean(caso.sexo, 'No informado')],
        ['*Fecha/Hora Des./Mues.', `${clean(caso.fecha_desove || caso.fecha_muestreo)} - ${formatHora(caso.hora_muestreo)}`],
        ['Fecha/Hora Recepción', `${clean(caso.fecha_recepcion)} - ${formatHora(caso.hora_recepcion || caso.hora_caso)}`],
        ['Fecha Análisis', caso.fecha_analisis],
        ['Fecha Informe', caso.fecha_informe],
        ['*Metodología de Muestreo', 'LABD-NT1'],
    ], y, 90, 108);

    y = drawSimpleTable(
        doc,
        ['*Lote, Cepa ó Grupo', 'Desde', 'Hasta'],
        [330, 110, 116],
        ['left', 'right', 'right'],
        [[clean(caso.lote), String(caso.sc_ncrotalini ?? 1), String(caso.sc_ncrotalfin ?? caso.n_totalmuestras ?? 1)]],
        y,
        { bordered: true, bodyFontSize: 7.8, onNewPage: newPage }
    );
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000000').text(`*Contenedor: ${clean(caso.contenedor, '-')}`, 28, y);
    y += 14;

    // Tabla de resultados por reproductor/pool
    y = drawSectionHeader(doc, 'Resultados:', y + 2);
    const classifyScreeTec = (name) => {
        const u = clean(name).toUpperCase();
        if (u.includes('ISAV') || u.includes('ISA')) return 'ISAV';
        if (u.includes('IPNV') || u.includes('IPN')) return 'IPNV';
        if (u.includes('RENIBACTERIUM') || u.includes('BKD')) return 'BKD';
        if (u.includes('ELF')) return 'ELF';
        return null;
    };

    const rowsByPoolAndOrgano = new Map();
    for (const r of bmoDet) {
        const p = Number(r.pool || 0);
        const org = clean(r.nombre_organo, 'Riñón');
        const k = `${org}__${p}`;
        if (!rowsByPoolAndOrgano.has(k)) {
            rowsByPoolAndOrgano.set(k, {
                pool: p,
                organo: org,
                repro: clean(r.pool_text) || `${clean(caso.nomenclatura, 'REP')}-${p}`,
            });
        }
        const tecKey = classifyScreeTec(r.nombre_tecnica);
        if (tecKey) {
            rowsByPoolAndOrgano.get(k)[tecKey] = {
                res: tecKey === 'ELF' ? (clean(r.resultado).toUpperCase() === 'P' ? 'Aprobado' : mapResultadoBmo(r.resultado, true)) : mapResultadoBmo(r.resultado, false),
                ct: clean(r.ct, '-')
            };
        }
    }

    const screeRows = [...rowsByPoolAndOrgano.values()].map((e) => [
        e.repro,
        '',
        String(e.pool),
        e.organo,
        e.ISAV ? `${e.ISAV.res} (${e.ISAV.ct})` : '',
        e.IPNV ? `${e.IPNV.res} (${e.IPNV.ct})` : '',
        e.BKD ? `${e.BKD.res} (${e.BKD.ct})` : '',
        e.ELF ? `${e.ELF.res} (${e.ELF.ct})` : '',
    ]);

    y = drawSimpleTable(
        doc,
        ['Reproductor', 'Crotal', 'Pool', 'Tejido', 'RT-PCR-ISAV', 'RT-PCR-IPNV', 'RT-PCR-BKD', 'RT-PCR-ELF'],
        [72, 42, 32, 90, 80, 80, 80, 80],
        ['left', 'left', 'right', 'left', 'left', 'left', 'left', 'left'],
        screeRows,
        y,
        { bordered: true, headerFontSize: 7.2, bodyFontSize: 7, onNewPage: newPage }
    );

    drawReferenciasAndSignatures(doc, data, y + 6, trackPage, headerOpts, false);
}

// ============================================================================
// Dispatcher por programa
// ============================================================================
function renderCaseByProgram(doc, data, isFirstCase, programOverride) {
    if (!isFirstCase) doc.addPage();

    const pageIndices = [];
    const trackPage = () => {
        const range = doc.bufferedPageRange();
        pageIndices.push(range.start + range.count - 1);
    };
    trackPage();

    const prog = String(data.caso.id_programa || programOverride || '3').trim();
    if (prog === '5') {
        renderIsaCase(doc, data, trackPage);
    } else if (prog === '10') {
        renderIsaOrSrsCase(doc, data, trackPage, true);
    } else if (prog === '1') {
        renderPvaCase(doc, data, trackPage);
    } else if (prog === '2') {
        renderScreeCase(doc, data, trackPage);
    } else {
        renderPvpCase(doc, data, trackPage);
    }

    return pageIndices;
}

function stampCasePageFooters(doc, casePageGroups) {
    for (const pages of casePageGroups) {
        const total = pages.length;
        pages.forEach((globalPageIdx, localIdx) => {
            doc.switchToPage(globalPageIdx);
            doc.moveTo(28, 742).lineTo(584, 742).lineWidth(1.5).stroke(FOOTER_LINE);
            doc.font('Helvetica-Bold').fontSize(8).fillColor('#000000')
                .text(`Página:  ${localIdx + 1} de ${total}`, 420, 747, { width: 164, align: 'right' });
        });
    }
}

async function buildSingleCasePdfBuffer(data, programOverride) {
    const doc = new PDFDocument({
        size: 'LETTER',
        margin: 28,
        bufferPages: true,
        info: {
            Title: `Informe de Ensayos - ${clean(data.caso.caso_adlab)}`,
            Author: 'ADL Diagnostic Chile SpA'
        }
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));

    const donePromise = new Promise((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });

    const pages = renderCaseByProgram(doc, data, true, programOverride);
    stampCasePageFooters(doc, [pages]);

    doc.end();
    return donePromise;
}

/**
 * Genera un Buffer PDF individual por cada caso positivo encontrado según el formato de su programa.
 * @param {string[]} casosAdlab
 * @param {string} [idPrograma]
 * @returns {Promise<{ archivos: Array<{ caso: string, filename: string, buffer: Buffer }>, noEncontrados: string[] }>}
 */
export async function generarPdfsPositivosPorCaso(casosAdlab, idPrograma) {
    const uniqueCasos = [...new Set((casosAdlab || []).map((c) => clean(c)).filter(Boolean))];
    if (uniqueCasos.length === 0) {
        throw new Error('Debe indicar al menos un caso positivo para generar los PDFs.');
    }

    const pool = await getConnection();
    const archivos = [];
    const noEncontrados = [];

    for (const c of uniqueCasos) {
        const data = await fetchDatosCaso(pool, c);
        if (!data) {
            noEncontrados.push(c);
            continue;
        }
        const buffer = await buildSingleCasePdfBuffer(data, idPrograma);
        const casoClean = clean(data.caso.caso_adlab);
        const safeName = casoClean.replace(/[<>:"/\\|?*]+/g, '_');
        archivos.push({
            caso: casoClean,
            filename: `${safeName}.pdf`,
            buffer
        });
    }

    if (archivos.length === 0) {
        throw new Error('No se encontraron datos en LaboratorioADL para los casos solicitados.');
    }

    return { archivos, noEncontrados };
}

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        t[i] = c >>> 0;
    }
    return t;
})();

function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Empaqueta archivos dentro de una carpeta en un Buffer ZIP estándar (sin dependencias externas).
 */
export function buildZipBuffer(archivos, folderName = 'casos-positivos') {
    const safeFolder = clean(folderName, 'casos-positivos').replace(/[<>:"/\\|?*]+/g, '_');
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const { filename, buffer } of archivos) {
        const entryName = Buffer.from(`${safeFolder}/${filename}`, 'utf8');
        const compressed = zlib.deflateRawSync(buffer);
        const crc = crc32(buffer);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0x0800, 6);
        localHeader.writeUInt16LE(8, 8);
        localHeader.writeUInt16LE(0, 10);
        localHeader.writeUInt16LE(0, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(buffer.length, 22);
        localHeader.writeUInt16LE(entryName.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localParts.push(localHeader, entryName, compressed);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0x0800, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(buffer.length, 24);
        centralHeader.writeUInt16LE(entryName.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralParts.push(centralHeader, entryName);
        offset += localHeader.length + entryName.length + compressed.length;
    }

    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(archivos.length, 8);
    eocd.writeUInt16LE(archivos.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralDir, eocd]);
}

export async function generarPdfInformesPositivos(casosAdlab, idPrograma) {
    const uniqueCasos = [...new Set((casosAdlab || []).map((c) => clean(c)).filter(Boolean))];
    if (uniqueCasos.length === 0) {
        throw new Error('Debe indicar al menos un caso positivo para generar el PDF.');
    }

    const pool = await getConnection();
    const datosCasos = [];
    const noEncontrados = [];

    for (const c of uniqueCasos) {
        const data = await fetchDatosCaso(pool, c);
        if (data) datosCasos.push(data);
        else noEncontrados.push(c);
    }

    if (datosCasos.length === 0) {
        throw new Error('No se encontraron datos en LaboratorioADL para los casos solicitados.');
    }

    const doc = new PDFDocument({
        size: 'LETTER',
        margin: 28,
        bufferPages: true,
        info: {
            Title: 'Informes de Ensayos de Laboratorio - Casos Positivos',
            Author: 'ADL Diagnostic Chile SpA'
        }
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));

    const donePromise = new Promise((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });

    const casePageGroups = [];
    datosCasos.forEach((data, idx) => {
        const pages = renderCaseByProgram(doc, data, idx === 0, idPrograma);
        casePageGroups.push(pages);
    });

    stampCasePageFooters(doc, casePageGroups);

    doc.end();
    const buffer = await donePromise;

    return {
        buffer,
        encontrados: datosCasos.map((d) => clean(d.caso.caso_adlab)),
        noEncontrados
    };
}
