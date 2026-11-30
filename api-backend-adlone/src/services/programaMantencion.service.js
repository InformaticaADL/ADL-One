import sql from 'mssql';
import { getConnection } from '../config/database.js';
import { MODALIDADES } from '../utils/reglasControlEquipo.js';
import revisionDocumentalService from './revisionDocumental.service.js';
import gcDocumentosService from './gcDocumentos.service.js';
import { pdfProgramaMantencion } from './programaMantencion.pdf.js';

// OI-FoGe-23 · Programa de Mantención y Calibración Externa de Equipos.
//
// Se arma con el inventario (mae_equipo) y las revisiones ya hechas:
//   · Código y Equipo: del inventario. MOD+SOD y MPA+SON van en una fila (la sonda apunta a su medidor con
//     equipo_asociado).
//   · Actividad y su Frecuencia: de la modalidad de control del equipo (manda la app):
//     Mantención anual → «Mantención / Anual»; Calibración anual → «Calibración / Anual»; lo demás «No Aplica».
//   · C/V y su Frecuencia: verificación trimestral → «V-T°, pH|Ox / Trimestral/Diaria»; contrastación semestral →
//     «C / Semestral»; MAU y cloro (MCL, MCD, MCT) → «V / Diaria»; el resto «No Aplica».
//   · Meses (X): el mes de cada revisión hecha en el año y, desde la última, cada 3, 6 o 12 meses según la modalidad.
//     Trimestral = 3 meses de calendario (una verificación hecha a los 86-90 días cuenta igual como trimestral).
//
// Qué equipos entran en el programa del año A:
//   · Solo estas siglas (en este orden): pHp, MAU, MCA, pHs, MOD+SOD, MCL, MCD, MCT, MPA+SON, MOL, ULT, TPA/STP.
//   · Sin los dados de baja (los que se dieron de baja después de A sí van en el programa de A).
//   · Uno que ingresó en A con ciclo (trimestral, semestral, anual) aparece en A solo si ya tuvo su primera revisión
//     en A; si no, aparece desde A+1. Los de frecuencia diaria aparecen siempre (sin X).
//
// Revisiones hechas: la Ultima_verificacion del equipo y la de cada versión de su historial, más las verificaciones
// de temperatura (OI-FoGe-39) y de caudal (OI-FoGe-30) firmadas.

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const CODIGO = 'OI-FoGe-23';

/** Grupos del documento, en su orden. `par`: la sonda que va en la misma fila que su medidor. */
export const GRUPOS = [
    { clave: 'pHp', siglas: ['pHp'] },
    { clave: 'MAU', siglas: ['MAU'] },
    { clave: 'MCA', siglas: ['MCA'] },
    { clave: 'pHs', siglas: ['pHs'] },
    { clave: 'MOD/SOD', siglas: ['MOD'], par: 'SOD' },
    { clave: 'MCL', siglas: ['MCL'] },
    { clave: 'MCD', siglas: ['MCD'] },
    { clave: 'MCT', siglas: ['MCT'] },
    { clave: 'MPA/SON', siglas: ['MPA'], par: 'SON' },
    { clave: 'MOL', siglas: ['MOL'] },
    { clave: 'ULT', siglas: ['ULT'] },
    { clave: 'TPA/STP', siglas: ['TPA', 'STP'] },
];
const SIGLAS = GRUPOS.flatMap((g) => [...g.siglas, ...(g.par ? [g.par] : [])]);

const ymd = (v) => {
    if (!v) return null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
    const s = String(v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};
const sumarMeses = (fecha, n) => {
    const [y, m, d] = fecha.split('-').map(Number);
    const t = y * 12 + (m - 1) + n;
    const yy = Math.floor(t / 12);
    const mm = (t % 12) + 1;
    const ultimo = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
};
const hoyChile = () => new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);

/** Fecha de ingreso: la de compra o, si no está, la primera línea «dd.mm.aa … ingreso/recepción» de la observación. */
const fechaIngreso = (e) => {
    const compra = ymd(e.fecha_compra);
    if (compra) return compra;
    for (const linea of String(e.observacion || '').split(/\r?\n/)) {
        const m = linea.match(/^\s*(\d{2})[./-](\d{2})[./-](\d{2,4})\b.*\b(ingres|recepci)/i);
        if (m) {
            const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
            return `${anio}-${m[2]}-${m[1]}`;
        }
    }
    return null;
};

const actividadDe = (modalidad) => (
    modalidad === 'MANTENCION_ANUAL' ? ['Mantención', 'Anual']
        : modalidad === 'CALIBRACION_ANUAL' ? ['Calibración', 'Anual']
            : ['No Aplica', 'No Aplica']);

const cvDe = (sigla, modalidad) => {
    if (modalidad === 'VERIFICACION_TRIMESTRAL') return [`V-T°, ${['MOD', 'SOD'].includes(sigla) ? 'Ox' : 'pH'}`, 'Trimestral/Diaria'];
    if (modalidad === 'CONTRASTACION_SEMESTRAL') return ['C', 'Semestral'];
    if (['MAU', 'MCL', 'MCD', 'MCT'].includes(sigla)) return ['V', 'Diaria'];
    return ['No Aplica', 'No Aplica'];
};

/**
 * Meses (0-11) con X en el año: los de las revisiones hechas en el año y, desde la última hecha hasta fin de año,
 * cada `ciclo` meses. Sin ninguna revisión registrada se parte de la Siguiente_verificacion.
 */
export const mesesDelAnio = (eventos, ciclo, anio, siguiente = null) => {
    const marcados = new Set();
    if (!ciclo) return marcados;
    const fin = `${anio}-12-31`;
    const hechos = [...new Set(eventos.filter((f) => f && f <= fin))].sort();
    for (const f of hechos) if (f.startsWith(`${anio}-`)) marcados.add(Number(f.slice(5, 7)) - 1);
    let base = hechos.length ? hechos[hechos.length - 1] : null;
    let f = base ? sumarMeses(base, ciclo) : ymd(siguiente);
    while (f && f <= fin) {
        if (f.startsWith(`${anio}-`)) marcados.add(Number(f.slice(5, 7)) - 1);
        f = sumarMeses(f, ciclo);
    }
    return marcados;
};

const numeroCodigo = (codigo) => Number((String(codigo).match(/\.(\d+)/) || [])[1] || 0);

const programaMantencionService = {
    /** Filas del programa del año (agrupadas como el documento) y un resumen para la pantalla. */
    async datos(anio) {
        const a = Number(anio);
        if (!Number.isInteger(a) || a < 2015 || a > 2100) throw error('Indique un año válido.');
        const pool = await getConnection();
        const lista = SIGLAS.map((s) => `'${s}'`).join(',');
        const equipos = (await pool.request().query(`
            SELECT id_equipo, codigo, nombre, sigla, sede, Estado, fecha_baja, fecha_compra, observacion, modalidad_control,
                   equipo_asociado, Ultima_verificacion, Siguiente_verificacion
            FROM mae_equipo WHERE sigla IN (${lista})`)).recordset
            // La base compara sin distinguir mayúsculas: pHp y PHP no son la misma sigla.
            .filter((e) => SIGLAS.includes(String(e.sigla || '').trim()));
        if (!equipos.length) return { anio: a, filas: [], resumen: [] };

        const ids = equipos.map((e) => Number(e.id_equipo)).join(',');
        const eventos = new Map(equipos.map((e) => [e.id_equipo, [ymd(e.Ultima_verificacion)].filter(Boolean)]));
        const agregar = (filas) => { for (const r of filas) { const f = ymd(r.fecha); if (f) eventos.get(r.id_equipo)?.push(f); } };
        agregar((await pool.request().query(`
            SELECT DISTINCT id_equipo, Ultima_verificacion AS fecha FROM mae_equipo_historial
            WHERE id_equipo IN (${ids}) AND Ultima_verificacion IS NOT NULL`)).recordset);
        for (const tabla of ['mae_verificacion_temperatura', 'mae_verificacion_caudal']) {
            agregar((await pool.request().query(`
                IF OBJECT_ID('${tabla}', 'U') IS NOT NULL
                    SELECT id_equipo, fecha_verificacion AS fecha FROM ${tabla} WHERE id_equipo IN (${ids}) AND estado = 'FIRMADA'
                ELSE SELECT CAST(NULL AS INT) AS id_equipo, CAST(NULL AS DATE) AS fecha WHERE 1 = 0`)).recordset);
        }

        // Filtro del año: dados de baja antes del año y equipos que todavía no entran.
        const entra = (e) => {
            if (/baja/i.test(String(e.Estado || ''))) {
                const fb = ymd(e.fecha_baja);
                if (!fb || Number(fb.slice(0, 4)) <= a) return false; // dado de baja en el año o antes: ya no va (como el Word)
            }
            const ingreso = fechaIngreso(e);
            const anioIngreso = ingreso ? Number(ingreso.slice(0, 4)) : null;
            if (anioIngreso && anioIngreso > a) return false;
            const ciclo = MODALIDADES[e.modalidad_control]?.meses ?? null;
            // Ingresó este año con ciclo: solo si ya tuvo su primera revisión en el año (si no, desde el próximo).
            if (anioIngreso === a && ciclo) return (eventos.get(e.id_equipo) || []).some((f) => f.startsWith(`${a}-`));
            return true;
        };
        const vigentes = equipos.filter(entra);
        const porCodigo = new Map(vigentes.map((e) => [String(e.codigo).trim().toUpperCase(), e]));

        const fila = (e, par = null) => {
            const sigla = String(e.sigla).trim();
            const [actividad, frecuencia] = actividadDe(e.modalidad_control);
            const [cv, frecuenciaCv] = cvDe(sigla, e.modalidad_control);
            const ciclo = MODALIDADES[e.modalidad_control]?.meses ?? null;
            const evs = [...(eventos.get(e.id_equipo) || []), ...(par ? eventos.get(par.id_equipo) || [] : [])];
            const meses = mesesDelAnio(evs, ciclo, a, e.Siguiente_verificacion);
            return {
                id_equipo: e.id_equipo,
                codigo: par ? `${e.codigo}\n${par.codigo}` : e.codigo,
                equipo: String(e.nombre || '').toUpperCase(),
                actividad, frecuencia, cv, frecuencia_cv: frecuenciaCv,
                meses: Array.from({ length: 12 }, (_, i) => meses.has(i)),
                sin_revisiones: !!ciclo && !meses.size,
                sede: e.sede,
            };
        };

        const filas = [];
        const resumen = [];
        for (const g of GRUPOS) {
            const principales = vigentes.filter((e) => g.siglas.includes(String(e.sigla).trim()))
                .sort((x, y) => g.siglas.indexOf(String(x.sigla).trim()) - g.siglas.indexOf(String(y.sigla).trim()) || numeroCodigo(x.codigo) - numeroCodigo(y.codigo));
            const usados = new Set();
            const delGrupo = principales.map((e) => {
                if (!g.par) return fila(e);
                const sonda = vigentes.find((s) => String(s.sigla).trim() === g.par && !usados.has(s.id_equipo)
                    && String(s.equipo_asociado || '').trim().toUpperCase() === String(e.codigo).trim().toUpperCase());
                if (sonda) usados.add(sonda.id_equipo);
                return fila(e, sonda || null);
            });
            // Sondas sin medidor asociado (o con uno que no entra este año): van en su propia fila.
            if (g.par) {
                for (const s of vigentes.filter((x) => String(x.sigla).trim() === g.par && !usados.has(x.id_equipo))
                    .sort((x, y) => numeroCodigo(x.codigo) - numeroCodigo(y.codigo))) {
                    if (porCodigo.has(String(s.equipo_asociado || '').trim().toUpperCase()) && usados.has(s.id_equipo)) continue;
                    delGrupo.push(fila(s));
                }
            }
            if (delGrupo.length) {
                filas.push(...delGrupo.map((f) => ({ ...f, grupo: g.clave })));
                resumen.push({ grupo: g.clave, equipos: delGrupo.length, sin_revisiones: delGrupo.filter((f) => f.sin_revisiones).length });
            }
        }
        return { anio: a, filas, resumen };
    },

    /** PDF del programa. `actualizacion` (aaaa-mm-dd) es la «Fecha de Actualización» del encabezado; sin ella, hoy. */
    async pdf(anio, { actualizacion, encabezado: enc = null } = {}) {
        const d = await this.datos(anio);
        const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(actualizacion || '')) ? actualizacion : hoyChile();
        // `enc`: el que se está editando en Revisión documental; si no, el vigente del año.
        const encabezado = enc || await revisionDocumentalService.encabezado(CODIGO, { anio: d.anio });
        const buffer = await pdfProgramaMantencion({ ...d, actualizacion: fecha, encabezado });
        return { buffer, nombre: `${CODIGO} Programa ${d.anio}.pdf`, datos: d, actualizacion: fecha };
    },

    /** Guarda el programa como versión oficial (archivo de Gestión de Calidad). Las anteriores del año quedan en el historial. */
    async guardar(anio, { actualizacion } = {}, usuario) {
        const { buffer, nombre, datos, actualizacion: fecha } = await this.pdf(anio, { actualizacion });
        const pool = await getConnection();
        const hay = (await pool.request().query("SELECT OBJECT_ID('mae_gc_documento', 'U') AS a")).recordset[0].a;
        if (!hay) throw error('Falta la tabla de documentos de Gestión de Calidad (migrations/add_gc_documentos.sql).', 503);
        // El archivo exige el formulario en su catálogo: la primera vez se registra.
        await pool.request().query(`
            IF NOT EXISTS (SELECT 1 FROM mae_gc_formulario WHERE codigo_formulario = '${CODIGO}')
                INSERT INTO mae_gc_formulario (codigo_formulario, nombre, area, modulo, tipo_documento, version, fecha_vigencia, descripcion, activo)
                VALUES ('${CODIGO}', N'Programa Mantención y Calibración Externa de Equipos', N'Medio Ambiente', 'EQUIPOS', 'PROGRAMA_MANTENCION',
                        N'Versión 01', '2016-06-20', N'Programa anual de mantención, calibración y verificación de los equipos.', 1)`);
        const r = await pool.request()
            .input('form', sql.VarChar(20), CODIGO)
            .input('anio', sql.Int, datos.anio)
            .input('fecha', sql.Date, fecha)
            .input('archivo', sql.NVarChar(200), nombre)
            .input('pdf', sql.VarBinary(sql.MAX), buffer)
            .input('tam', sql.Int, buffer.length)
            .input('datos', sql.NVarChar(sql.MAX), JSON.stringify({ anio: datos.anio, actualizacion: fecha, resumen: datos.resumen, equipos: datos.filas.length }))
            .input('usu', sql.Numeric(10, 0), usuario?.id ? Number(usuario.id) : null)
            .input('nomUsu', sql.NVarChar(150), usuario?.name ? String(usuario.name).slice(0, 150) : null)
            .query(`INSERT INTO mae_gc_documento (codigo_formulario, area, modulo, tipo_documento, entidad_tipo, id_entidad, codigo_entidad,
                        nombre_entidad, sede, anio, fecha_documento, nombre_archivo, pdf, tamano_bytes, datos, con_firmas, id_usuario, nombre_usuario)
                    OUTPUT INSERTED.id_documento, INSERTED.fecha_creacion
                    VALUES (@form, N'Medio Ambiente', 'EQUIPOS', 'PROGRAMA_MANTENCION', 'EQUIPO', NULL, CONCAT('Programa ', @anio),
                        N'Programa Mantención y Calibración Externa de Equipos', NULL, @anio, @fecha, @archivo, @pdf, @tam, @datos, 0, @usu, @nomUsu)`);
        return r.recordset[0];
    },

    /** Versiones guardadas del programa (todas o de un año), la más reciente primero. */
    async versiones(anio = null) {
        const pool = await getConnection();
        const hay = (await pool.request().query("SELECT OBJECT_ID('mae_gc_documento', 'U') AS a")).recordset[0].a;
        if (!hay) return [];
        const req = pool.request().input('form', sql.VarChar(20), CODIGO);
        // Se guarda como documento de EQUIPOS (la tabla solo admite EQUIPO/MUESTREADOR); lo distingue su tipo.
        let where = "codigo_formulario = @form AND tipo_documento = 'PROGRAMA_MANTENCION'";
        if (anio) { req.input('anio', sql.Int, Number(anio)); where += ' AND anio = @anio'; }
        return (await req.query(`
            SELECT id_documento, anio, CONVERT(VARCHAR(10), fecha_documento, 23) AS actualizacion, estado, nombre_usuario, fecha_creacion, datos
            FROM mae_gc_documento WHERE ${where} ORDER BY fecha_creacion DESC`)).recordset
            .map((v) => { let d = {}; try { d = JSON.parse(v.datos || '{}'); } catch { /* sin datos */ } return { ...v, datos: undefined, equipos: d.equipos ?? null }; });
    },

    async pdfVersion(idDocumento) {
        const pool = await getConnection();
        const ok = (await pool.request().input('id', sql.Int, Number(idDocumento)).input('form', sql.VarChar(20), CODIGO)
            .query("SELECT 1 AS ok FROM mae_gc_documento WHERE id_documento = @id AND codigo_formulario = @form AND tipo_documento = 'PROGRAMA_MANTENCION'")).recordset[0];
        if (!ok) throw error('Versión no encontrada.', 404);
        return gcDocumentosService.pdf(Number(idDocumento));
    },
};

export default programaMantencionService;
