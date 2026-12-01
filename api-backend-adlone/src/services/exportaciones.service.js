import { getConnection } from '../config/database.js';
import fichaService from './ficha.service.js';
import { excelDeListado, pdfDeListado, leerFilas } from '../utils/exportarListado.js';

// Botón «Exportar» de la exploración de fichas y del calendario.

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const MAX_PDF_FICHAS = 200; // cada ficha completa son varias páginas
const MAX_FILAS = 5000;

const COLUMNAS_FICHAS = [
    { clave: 'ficha', titulo: 'Ficha', ancho: 9 }, { clave: 'estado', titulo: 'Estado', ancho: 22 }, { clave: 'fecha', titulo: 'Fecha', ancho: 12 },
    { clave: 'tipo', titulo: 'Tipo', ancho: 12 }, { clave: 'empresa_servicio', titulo: 'Empresa de servicio', ancho: 28 },
    { clave: 'empresa_facturar', titulo: 'Facturar a', ancho: 28 }, { clave: 'centro', titulo: 'Centro', ancho: 26 }, { clave: 'punto', titulo: 'Punto', ancho: 22 },
    { clave: 'programa', titulo: 'Programa', ancho: 22 }, { clave: 'subarea', titulo: 'Sub área', ancho: 16 }, { clave: 'usuario', titulo: 'Usuario', ancho: 18 },
];

const COLUMNAS_CALENDARIO = [
    { clave: 'fecha', titulo: 'Fecha', ancho: 11 }, { clave: 'tipo', titulo: 'Actividad', ancho: 13 }, { clave: 'centro', titulo: 'Centro', ancho: 26 },
    { clave: 'empresa', titulo: 'Empresa de servicio', ancho: 24 }, { clave: 'punto', titulo: 'Punto', ancho: 22 }, { clave: 'servicio', titulo: 'Servicio', ancho: 16 },
    { clave: 'muestreador', titulo: 'Muestreador', ancho: 20 }, { clave: 'estado', titulo: 'Estado', ancho: 13 }, { clave: 'programa', titulo: 'Programa', ancho: 20 },
];

// Algunas columnas de la base vienen rellenas con espacios.
const sinRelleno = (fila) => Object.fromEntries(Object.entries(fila).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));

const idsValidos = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];

const exportacionesService = {
    /** Las fichas elegidas: PDF = las fichas completas; Excel = el listado. */
    async fichas(ids, formato) {
        const lista = idsValidos(ids);
        if (!lista.length) throw error('No hay fichas para exportar.');
        if (formato === 'pdf') {
            if (lista.length > MAX_PDF_FICHAS) throw error(`El PDF admite hasta ${MAX_PDF_FICHAS} fichas completas (eligió ${lista.length}). Acote los filtros o use Excel.`);
            return fichaService.generateBulkFichaPdfBuffer(lista.sort((a, b) => b - a));
        }
        if (lista.length > MAX_FILAS) throw error(`Se pueden exportar hasta ${MAX_FILAS} fichas a la vez.`);
        const pool = await getConnection();
        // Los números ya se validaron como enteros.
        const filas = (await pool.request().query(`
            SELECT CAST(ISNULL(f.fichaingresoservicio, f.id_fichaingresoservicio) AS int) AS ficha, f.estado_ficha AS estado,
                   CONVERT(varchar(10), f.fecha_fichacomercial, 105) AS fecha, f.tipo_fichaingresoservicio AS tipo, es.nombre_empresaservicios AS empresa_servicio,
                   e.nombre_empresa AS empresa_facturar, c.nombre_centro AS centro, f.ma_punto_muestreo AS punto, om.nombre_objetivomuestreo_ma AS programa,
                   sa.nombre_subarea AS subarea, u.nombre_usuario AS usuario
            FROM App_Ma_FichaIngresoServicio_ENC f
            LEFT JOIN mae_empresa e ON f.id_empresa = e.id_empresa
            LEFT JOIN mae_empresaservicios es ON f.id_empresaservicio = es.id_empresaservicio
            LEFT JOIN mae_centro c ON f.id_centro = c.id_centro
            LEFT JOIN mae_objetivomuestreo_ma om ON f.id_objetivomuestreo_ma = om.id_objetivomuestreo_ma
            LEFT JOIN mae_subarea sa ON f.id_subarea = sa.id_subarea
            LEFT JOIN mae_usuario u ON f.id_usuario = u.id_usuario
            WHERE f.id_fichaingresoservicio IN (${lista.join(',')})
            ORDER BY f.id_fichaingresoservicio DESC`)).recordset;
        return excelDeListado({ titulo: 'Fichas', columnas: COLUMNAS_FICHAS, filas: filas.map(sinRelleno) });
    },

    /** El calendario tal como se está viendo: las filas las arma la pantalla. */
    async calendario({ titulo, filas, formato }) {
        const limpias = leerFilas(filas, COLUMNAS_CALENDARIO);
        if (!limpias.length) throw error('No hay muestreos para exportar en lo que está viendo.');
        if (limpias.length > MAX_FILAS) throw error(`Se pueden exportar hasta ${MAX_FILAS} muestreos a la vez.`);
        const nombre = String(titulo || 'Calendario de muestreos').slice(0, 120);
        return formato === 'pdf'
            ? pdfDeListado({ titulo: nombre, columnas: COLUMNAS_CALENDARIO, filas: limpias })
            : excelDeListado({ titulo: 'Calendario', columnas: COLUMNAS_CALENDARIO, filas: limpias });
    },
};

export default exportacionesService;
