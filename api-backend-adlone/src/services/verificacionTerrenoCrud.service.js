import sql from 'mssql';
import { getConnection } from '../config/database.js';
import revisionDocumentalService from './revisionDocumental.service.js';
import { pdfVerifEquipos, pdfVerifMau, pdfListaMateriales } from './verificacionTerreno.pdf.js';
import { datosDeFolio } from './verificacionTerreno.service.js';
import { foliosDeFoma } from './documentosPrevios.reglas.js';

// CRUD de los tres formularios de terreno. Comparten forma (se crean desde un folio, se guardan como
// borrador, se firman y se pueden anular), así que el tipo sólo cambia tabla, columnas y generador de PDF.

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const COMUNES = ['folio_foma', 'id_agendamam', 'empresa', 'observaciones'];

export const TIPOS = {
    equipos: {
        tabla: 'mae_ma_verif_equipos', pk: 'id_verificacion', formato: 'verif_equipos', codigo: 'OI-FoGe-26',
        pdf: pdfVerifEquipos, fecha: 'fecha_verificacion',
        // Las completa el muestreador: desde G.C. MAM sólo se revisan las ya firmadas, no se crean ni se editan.
        soloConsulta: true,
        columnas: [...COMUNES, 'fecha_verificacion', 'hora_verificacion', 'responsable_muestreo', 'lugar_muestreo',
            'id_equipo_ph', 'codigo_equipo_ph', 'error_t0', 'error_t15', 'error_t30',
            'id_equipo_oxigeno', 'codigo_equipo_oxigeno', 'id_equipo_cloro', 'codigo_equipo_cloro'],
        json: ['items_ph', 'ajuste_ph', 'verificacion_ph', 'items_oxigeno', 'referencia_oxigeno', 'mediciones_oxigeno',
            'items_cloro', 'referencia_cloro', 'mediciones_cloro'],
        desdeFolio: (m) => ({
            folio_foma: m.folio, id_agendamam: m.id_agendamam, fecha_verificacion: m.fecha, hora_verificacion: m.hora,
            responsable_muestreo: m.muestreador, lugar_muestreo: m.lugar_muestreo, empresa: m.empresa,
            id_equipo_ph: m.sugerencias.ph?.id_equipo ?? null, codigo_equipo_ph: m.sugerencias.ph?.codigo ?? null,
            error_t0: m.sugerencias.ph?.error_t0 ?? null, error_t15: m.sugerencias.ph?.error_t15 ?? null, error_t30: m.sugerencias.ph?.error_t30 ?? null,
            id_equipo_oxigeno: m.sugerencias.oxigeno?.id_equipo ?? null, codigo_equipo_oxigeno: m.sugerencias.oxigeno?.codigo ?? null,
            id_equipo_cloro: m.sugerencias.cloro?.id_equipo ?? null, codigo_equipo_cloro: m.sugerencias.cloro?.codigo ?? null,
        }),
    },
    mau: {
        tabla: 'mae_ma_verif_mau', pk: 'id_verificacion', formato: 'verif_mau', codigo: 'OI-FoMa-03',
        pdf: pdfVerifMau, fecha: 'fecha_verificacion',
        // Las completa el muestreador: desde G.C. MAM sólo se revisan las ya firmadas, no se crean ni se editan.
        soloConsulta: true,
        columnas: [...COMUNES, 'fecha_verificacion', 'hora_verificacion', 'responsable_muestreo', 'lugar_muestreo',
            'id_equipo', 'codigo_equipo', 'id_sonda_caudal', 'codigo_sonda_caudal', 'id_sonda_ph', 'codigo_sonda_ph', 'error_t0', 'error_t15', 'error_t30',
            'nivel_real', 'nivel_equipo', 'acepta_nivel', 'volumen_obtenido', 'volumen_real', 'acepta_volumen',
            'hora_inicio', 'hora_termino', 'nivel_real_termino', 'nivel_equipo_termino', 'acepta_nivel_termino',
            'volumen_obtenido_termino', 'volumen_real_termino', 'acepta_volumen_termino'],
        json: ['items', 'tabla_ph'],
        desdeFolio: (m) => ({
            folio_foma: m.folio, id_agendamam: m.id_agendamam, fecha_verificacion: m.fecha, hora_verificacion: m.hora,
            responsable_muestreo: m.muestreador, lugar_muestreo: m.lugar_muestreo, empresa: m.empresa,
            id_equipo: m.sugerencias.mau?.id_equipo ?? null, codigo_equipo: m.sugerencias.mau?.codigo ?? null,
            id_sonda_caudal: m.sugerencias.sonda_caudal?.id_equipo ?? null, codigo_sonda_caudal: m.sugerencias.sonda_caudal?.codigo ?? null,
            id_sonda_ph: m.sugerencias.sonda_ph?.id_equipo ?? null, codigo_sonda_ph: m.sugerencias.sonda_ph?.codigo ?? null,
            error_t0: m.sugerencias.sonda_ph?.error_t0 ?? null, error_t15: m.sugerencias.sonda_ph?.error_t15 ?? null, error_t30: m.sugerencias.sonda_ph?.error_t30 ?? null,
            hora_inicio: m.hora, hora_termino: m.hora_termino,
        }),
    },
    materiales: {
        tabla: 'mae_ma_lista_materiales', pk: 'id_lista', formato: 'lista_materiales', codigo: 'OI-FoMa-19',
        pdf: pdfListaMateriales, fecha: 'fecha',
        // Las completa el muestreador: desde G.C. MAM sólo se revisan las ya firmadas, no se crean ni se editan.
        soloConsulta: true,
        columnas: [...COMUNES, 'fecha', 'muestreador', 'lote_lavado', 'caracteristica', 'caracteristica_otro'],
        json: ['items'],
        desdeFolio: (m) => ({
            folio_foma: m.folio, id_agendamam: m.id_agendamam, fecha: m.fecha, empresa: m.empresa,
            muestreador: m.muestreador, caracteristica: m.caracteristica,
        }),
    },
};

/** Folios de los FoMa (OI-FoMa-01) de los muestreos que cubre un documento, o null si aún no tienen. */
const foliosDeSusMuestreos = async (tipo, id) => {
    const pool = await getConnection();
    const r = await pool.request().input('t', sql.VarChar(12), tipo).input('d', sql.Int, Number(id)).query(`
        SELECT a.id_agendamam AS id, a.Folio AS folio, gf.id_grupo AS grupo, LTRIM(RTRIM(a.frecuencia_correlativo)) AS correlativo,
               o.nombre_objetivomuestreo_ma AS programa, f.tipo_fichaingresoservicio AS tipo, a.caso_adlab AS oi,
               CASE WHEN YEAR(a.ma_muestreo_fechai) > 1900 AND NULLIF(LTRIM(CONVERT(VARCHAR(8), a.ma_muestreo_horai)), '') IS NOT NULL
                    THEN CONVERT(VARCHAR(10), a.ma_muestreo_fechai, 23) + ' ' + LEFT(LTRIM(CONVERT(VARCHAR(8), a.ma_muestreo_horai)), 5) END AS hecho
        FROM mae_ma_documento_servicio l
        JOIN App_Ma_Agenda_MUESTREOS a ON a.id_agendamam = l.id_agendamam
        JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
        LEFT JOIN mae_objetivomuestreo_ma o ON o.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
        LEFT JOIN App_Ma_GrupoMuestreo_Ficha gf ON gf.id_fichaingresoservicio = a.id_fichaingresoservicio
        WHERE l.tipo = @t AND l.id_documento = @d AND a.Folio IS NOT NULL`);
    const agendas = r.recordset.map((x) => ({ ...x, id: Number(x.id), servicio: String(x.correlativo || '').split('-')[1] }));
    return foliosDeFoma(agendas).join(', ') || null;
};

const tipoDe = (nombre) => TIPOS[nombre] || (() => { throw error('Formulario desconocido.', 404); })();

/** Los tipos en solo consulta se leen y se imprimen, pero no se crean ni se modifican. */
const exigirEditable = (t) => {
    if (t.soloConsulta) throw error(`${t.codigo} es sólo de consulta en Gestión de Calidad Medio Ambiente: lo completa el muestreador.`, 409);
};

const existeTabla = async (pool, tabla) =>
    !!(await pool.request().query(`SELECT OBJECT_ID('${tabla}', 'U') AS id`)).recordset[0].id;

const exigirTabla = async (pool, t) => {
    if (!(await existeTabla(pool, t.tabla))) {
        throw error('Falta ejecutar la migración add_verificaciones_terreno.sql en la base de datos.', 503);
    }
};

/** Columnas JSON: en la base viajan como texto y hacia afuera como objeto. */
const parsear = (t, fila) => {
    if (!fila) return null;
    const salida = { ...fila };
    for (const c of t.json) {
        try { salida[c] = fila[c] ? JSON.parse(fila[c]) : null; } catch { salida[c] = null; }
    }
    return salida;
};

const tipoSql = (columna, valor) => {
    if (/^(id_|folio_)/.test(columna)) return [sql.Numeric(10, 0), valor === '' || valor === undefined ? null : valor];
    if (/^(error_|nivel_|volumen_)/.test(columna)) return [sql.Decimal(12, 3), valor === '' || valor === undefined ? null : valor];
    if (/^acepta_/.test(columna)) return [sql.Bit, valor === null || valor === undefined || valor === '' ? null : (valor ? 1 : 0)];
    if (/^(fecha|hora)/.test(columna)) return [columna.startsWith('fecha') ? sql.Date : sql.VarChar(5), valor || null];
    return [sql.NVarChar(sql.MAX), valor === undefined ? null : valor];
};

/** UPDATE de las columnas indicadas (y JSON) de un formulario. */
const escribir = async (pool, t, id, datos, columnas) => {
    const sets = [];
    const req = pool.request().input('id', sql.Int, Number(id));
    for (const c of columnas) {
        if (!(c in datos)) continue;
        if (t.json.includes(c)) {
            req.input(`j_${c}`, sql.NVarChar(sql.MAX), datos[c] ? JSON.stringify(datos[c]) : null);
            sets.push(`${c} = @j_${c}`);
        } else {
            const [tipo, val] = tipoSql(c, datos[c]);
            req.input(`c_${c}`, tipo, val);
            sets.push(`${c} = @c_${c}`);
        }
    }
    if (sets.length) await req.query(`UPDATE ${t.tabla} SET ${sets.join(', ')} WHERE ${t.pk} = @id`);
};

/**
 * Columnas que salen del muestreo (encabezado, equipo, errores, horas). No las escribe nadie a mano: en un
 * borrador se vuelven a tomar del folio cada vez que se abre, así un formulario creado con datos viejos
 * o equivocados se corrige solo, y lo que llegue del navegador para ellas se ignora al guardar.
 */
const derivadas = (t) => Object.keys(t.desdeFolio({ sugerencias: {}, equipos: [] })).filter((c) => t.columnas.includes(c));

const servicio = {
    /** Lo que trae el muestreo para precargar el formulario (sin crearlo todavía). */
    async previo(nombre, folio) {
        const t = tipoDe(nombre);
        const m = await datosDeFolio(folio);
        return { muestreo: m, campos: t.desdeFolio(m) };
    },

    async listar(nombre, { anio, estado } = {}) {
        const t = tipoDe(nombre);
        const pool = await getConnection();
        if (!(await existeTabla(pool, t.tabla))) return [];
        const req = pool.request();
        const where = [];
        if (anio) { req.input('anio', sql.Int, Number(anio)); where.push(`YEAR(${t.fecha}) = @anio`); }
        if (estado) { req.input('estado', sql.VarChar(15), String(estado)); where.push('estado = @estado'); }
        const r = await req.query(`
            SELECT ${t.pk} AS id, folio_foma, empresa, CONVERT(VARCHAR(10), ${t.fecha}, 23) AS fecha,
                   (SELECT LTRIM(RTRIM(c.nombre_centro)) FROM mae_centro c WHERE c.id_centro = ${t.tabla}.id_centro) AS centro,
                   CONVERT(VARCHAR(10), fecha_visita, 23) AS fecha_visita,
                   estado, nombre_crea, nombre_firma, fecha_creacion
            FROM ${t.tabla} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
            ORDER BY ${t.fecha} DESC, ${t.pk} DESC`);
        return r.recordset;
    },

    async obtener(nombre, id) {
        const t = tipoDe(nombre);
        const pool = await getConnection();
        await exigirTabla(pool, t);
        // Ojo: no se puede pedir `SELECT *` y además un CONVERT con el mismo alias que la columna de fecha;
        // serían dos columnas con un nombre y el driver las devuelve juntas en un array. La fecha se formatea aquí.
        const r = await pool.request().input('id', sql.Int, Number(id))
            .query(`SELECT * FROM ${t.tabla} WHERE ${t.pk} = @id`);
        const fila = r.recordset[0];
        if (!fila) throw error('No se encontró el formulario.', 404);
        if (fila[t.fecha] instanceof Date) fila[t.fecha] = fila[t.fecha].toISOString().slice(0, 10);
        // Documentos de visita: centro y día para mostrarlos
        if (fila.id_centro) {
            fila.centro = (await pool.request().input('c', sql.Numeric(10, 0), Number(fila.id_centro))
                .query('SELECT LTRIM(RTRIM(nombre_centro)) AS n FROM mae_centro WHERE id_centro = @c')).recordset[0]?.n || null;
            if (fila.fecha_visita instanceof Date) fila.fecha_visita = fila.fecha_visita.toISOString().slice(0, 10);
        }
        if (fila.estado === 'BORRADOR' && fila.folio_foma && !t.soloConsulta) {
            try {
                const { campos } = await this.previo(nombre, fila.folio_foma);
                const cols = derivadas(t);
                const frescos = Object.fromEntries(cols.map((c) => [c, campos[c] ?? null]));
                await escribir(pool, t, id, frescos, cols);
                Object.assign(fila, frescos);
            } catch { /* si el muestreo no se puede leer, se muestra lo guardado */ }
        }
        return parsear(t, fila);
    },

    /** Crea el formulario ya rellenado con lo que trae el muestreo. */
    async crear(nombre, folio, usuario) {
        const t = tipoDe(nombre);
        exigirEditable(t);
        const pool = await getConnection();
        await exigirTabla(pool, t);
        const { campos } = await this.previo(nombre, folio);
        const cols = Object.keys(campos).filter((c) => t.columnas.includes(c));
        const req = pool.request()
            .input('uid', sql.Numeric(10, 0), Number(usuario?.id) || 0)
            .input('ucrea', sql.NVarChar(150), usuario?.name || usuario?.username || null);
        cols.forEach((c, i) => { const [tipo, val] = tipoSql(c, campos[c]); req.input(`p${i}`, tipo, val); });
        const r = await req.query(`
            INSERT INTO ${t.tabla} (${cols.join(', ')}, id_usuario_crea, nombre_crea)
            OUTPUT INSERTED.${t.pk} AS id
            VALUES (${cols.map((_, i) => `@p${i}`).join(', ')}, @uid, @ucrea)`);
        return { id: r.recordset[0].id, folio: Number(folio) };
    },

    /**
     * Abre el formulario de un muestreo: si ya existe lo devuelve, y si no lo crea con los datos del folio.
     * Así no hay un paso manual de «crear»: se elige el muestreo y el formulario aparece ya rellenado.
     */
    async abrir(nombre, folio, usuario) {
        const t = tipoDe(nombre);
        const pool = await getConnection();
        await exigirTabla(pool, t);
        const r = await pool.request().input('folio', sql.Numeric(10, 0), Number(folio)).query(
            `SELECT TOP 1 ${t.pk} AS id FROM ${t.tabla} WHERE folio_foma = @folio AND estado <> 'ANULADA' ORDER BY ${t.pk} DESC`);
        if (r.recordset.length) return { id: r.recordset[0].id, folio: Number(folio), creado: false };
        const nuevo = await this.crear(nombre, folio, usuario);
        return { ...nuevo, creado: true };
    },

    async guardar(nombre, id, datos = {}) {
        const t = tipoDe(nombre);
        exigirEditable(t);
        const pool = await getConnection();
        await exigirTabla(pool, t);
        const actual = await this.obtener(nombre, id);
        if (actual.estado !== 'BORRADOR') throw error('El formulario ya está firmado o anulado: no se puede editar.', 409);

        const fijas = derivadas(t);
        const manuales = [...t.columnas.filter((c) => !fijas.includes(c)), ...t.json];
        await escribir(pool, t, id, datos, manuales);
        return { ok: true };
    },

    async firmar(nombre, id, { nombre: quien, firma } = {}) {
        const t = tipoDe(nombre);
        exigirEditable(t);
        const pool = await getConnection();
        await exigirTabla(pool, t);
        const actual = await this.obtener(nombre, id);
        if (actual.estado !== 'BORRADOR') throw error('El formulario ya está firmado o anulado.', 409);
        await pool.request().input('id', sql.Int, Number(id))
            .input('n', sql.NVarChar(150), quien || null)
            .input('f', sql.NVarChar(sql.MAX), firma || null)
            .query(`UPDATE ${t.tabla} SET estado = 'FIRMADA', nombre_firma = @n, firma = @f, fecha_firma = GETDATE() WHERE ${t.pk} = @id`);
        return { ok: true };
    },

    async anular(nombre, id, motivo) {
        const t = tipoDe(nombre);
        exigirEditable(t);
        if (!String(motivo || '').trim()) throw error('Indique el motivo de la anulación.');
        const pool = await getConnection();
        await exigirTabla(pool, t);
        await pool.request().input('id', sql.Int, Number(id)).input('m', sql.NVarChar(300), String(motivo).trim())
            .query(`UPDATE ${t.tabla} SET estado = 'ANULADA', motivo_anulacion = @m WHERE ${t.pk} = @id AND estado <> 'ANULADA'`);
        return { ok: true };
    },

    /** PDF de lo guardado. */
    async pdf(nombre, id) {
        const t = tipoDe(nombre);
        const v = await this.obtener(nombre, id);
        // Los documentos llenados antes de la visita todavía no tienen folio: se toma de sus muestreos al generar el PDF.
        const folio = v.folio_foma || await foliosDeSusMuestreos(nombre, id);
        const buffer = await t.pdf({ v: { ...v, folio_foma: folio }, encabezado: await revisionDocumentalService.encabezado(t.codigo) });
        return { buffer, nombre: `${t.codigo} ${v.folio_foma || id}.pdf` };
    },

    /** PDF de lo que se está escribiendo, sin guardarlo: alimenta la vista previa en vivo. */
    async vistaPrevia(nombre, datos = {}) {
        const t = tipoDe(nombre);
        const buffer = await t.pdf({ v: datos, encabezado: await revisionDocumentalService.encabezado(t.codigo) });
        return { buffer, nombre: `${t.codigo}.pdf` };
    },
};

export { derivadas, tipoSql };
export default servicio;
