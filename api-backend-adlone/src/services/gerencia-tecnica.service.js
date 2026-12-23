import sql from 'mssql';
import { getConnection } from '../config/database.js';

// Caché en memoria (TTL 10 min) con deduplicación en vuelo para evitar sobrecargar
// LaboratorioADL (192.168.10.5, compartido con ADLSOFT) ante consultas repetidas.
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_FRESCO_MIN_EDAD_MS = 60 * 1000;
const CACHE_MAX_ENTRADAS = 10;
const cache = new Map();

function podarCache() {
  while (cache.size > CACHE_MAX_ENTRADAS) {
    const masVieja = [...cache].filter(([, e]) => !e.promesa).sort((a, b) => a[1].t - b[1].t)[0];
    if (!masVieja) return;
    cache.delete(masVieja[0]);
  }
}

const buildPeriodoQueries = (periodoExpr) => `
  WITH Calculado AS (
    SELECT
      ${periodoExpr} AS periodo,
      dias_reales,
      dias_reales * 24 AS horas_reales,
      tiemporespuesta_horas,
      CASE
        WHEN dias_reales IS NULL THEN 'PENDIENTE'
        WHEN tiemporespuesta_horas <= 0 THEN 'SIN_SLA'
        WHEN dias_reales * 24 <= tiemporespuesta_horas THEN 'CUMPLE'
        ELSE 'EXCEDIDO'
      END AS estado_sla
    FROM #BaseTiempos
  ),
  P90Periodo AS (
    SELECT DISTINCT
      periodo,
      PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY CAST(dias_reales AS FLOAT)) OVER (PARTITION BY periodo) AS p90_dias_reales,
      PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY CAST(horas_reales AS FLOAT)) OVER (PARTITION BY periodo) AS p90_horas_reales
    FROM Calculado
    WHERE dias_reales IS NOT NULL
  )
  SELECT
    c.periodo,
    COUNT(*) AS total,
    SUM(CASE WHEN c.dias_reales IS NOT NULL THEN 1 ELSE 0 END) AS evaluados,
    SUM(CASE WHEN c.estado_sla = 'CUMPLE' THEN 1 ELSE 0 END) AS cumplen,
    SUM(CASE WHEN c.estado_sla = 'EXCEDIDO' THEN 1 ELSE 0 END) AS excedidos,
    MAX(p.p90_dias_reales) AS p90_dias_reales,
    MAX(p.p90_horas_reales) AS p90_horas_reales
  FROM Calculado c
  LEFT JOIN P90Periodo p ON p.periodo = c.periodo
  GROUP BY c.periodo
  ORDER BY c.periodo ASC;

  WITH Calculado AS (
    SELECT
      ${periodoExpr} AS periodo,
      sede,
      dias_reales,
      dias_reales * 24 AS horas_reales,
      tiemporespuesta_horas,
      CASE
        WHEN dias_reales IS NULL THEN 'PENDIENTE'
        WHEN tiemporespuesta_horas <= 0 THEN 'SIN_SLA'
        WHEN dias_reales * 24 <= tiemporespuesta_horas THEN 'CUMPLE'
        ELSE 'EXCEDIDO'
      END AS estado_sla
    FROM #BaseTiempos
  ),
  P90PeriodoSede AS (
    SELECT DISTINCT
      periodo,
      sede,
      PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY CAST(horas_reales AS FLOAT)) OVER (PARTITION BY periodo, sede) AS p90_horas_reales
    FROM Calculado
    WHERE dias_reales IS NOT NULL
  )
  SELECT
    c.periodo,
    c.sede,
    SUM(CASE WHEN c.dias_reales IS NOT NULL THEN 1 ELSE 0 END) AS evaluados,
    SUM(CASE WHEN c.estado_sla = 'CUMPLE' THEN 1 ELSE 0 END) AS cumplen,
    MAX(p.p90_horas_reales) AS p90_horas_reales
  FROM Calculado c
  LEFT JOIN P90PeriodoSede p ON p.periodo = c.periodo AND p.sede = c.sede
  GROUP BY c.periodo, c.sede
  ORDER BY c.periodo ASC, c.sede ASC;
`;

const mapResumenPeriodo = (globalRows = [], sedeRows = [], keyName = 'periodo') => {
  const porSedeMap = new Map();
  for (const row of sedeRows) {
    if (!porSedeMap.has(row.periodo)) porSedeMap.set(row.periodo, {});
    const ev = Number(row.evaluados || 0);
    const pct = ev > 0 ? Math.round((Number(row.cumplen || 0) / ev) * 1000) / 10 : null;
    const p90 = row.p90_horas_reales != null ? Math.round(Number(row.p90_horas_reales) * 10) / 10 : null;
    const entry = porSedeMap.get(row.periodo);
    if (pct != null) entry[`pct_${row.sede}`] = pct;
    if (p90 != null) entry[`p90_${row.sede}`] = p90;
  }

  return globalRows.map((m) => ({
    [keyName]: m.periodo,
    total: Number(m.total || 0),
    evaluados: Number(m.evaluados || 0),
    cumplen: Number(m.cumplen || 0),
    excedidos: Number(m.excedidos || 0),
    porcentaje_cumplimiento: m.evaluados > 0 ? Math.round((Number(m.cumplen || 0) / Number(m.evaluados)) * 1000) / 10 : 0,
    p90_dias_reales: m.p90_dias_reales != null ? Math.round(Number(m.p90_dias_reales) * 100) / 100 : null,
    p90_horas_reales: m.p90_horas_reales != null ? Math.round(Number(m.p90_horas_reales) * 10) / 10 : null,
    ...(porSedeMap.get(m.periodo) || {})
  }));
};

/**
 * Servicio de solo lectura para Gerencia Técnica sobre LaboratorioADL (192.168.10.5).
 * No ejecuta escrituras sobre LaboratorioADL.
 */
class GerenciaTecnicaService {
  /**
   * Consulta tiempos de respuesta reales (fecha_envio - FechaRecepcion) vs tiempo comprometido
   * de cada técnica (d.tiemporespuesta en horas) para todas las unidades de Salud y programas
   * (con caché en memoria y deduplicación en vuelo).
   */
  async consultarTiemposRespuesta(params = {}) {
    const {
      fechaDesde = '2026-01-01',
      fechaHasta = '',
      sede = 'ALL',
      idSeccion = 'ALL',
      idPrograma = 'ALL',
      idEmpresa = 'ALL',
      estadoSla = 'ALL',
      busqueda = '',
      limite = 500,
      fresco = false
    } = params;

    const esFresco = fresco === true || fresco === 'true' || fresco === '1';
    const clave = JSON.stringify([
      String(fechaDesde || ''),
      String(fechaHasta || ''),
      String(sede || 'ALL'),
      String(idSeccion ?? 'ALL'),
      String(idPrograma || 'ALL'),
      String(idEmpresa || 'ALL'),
      String(estadoSla || 'ALL'),
      String(busqueda || '').trim(),
      Number(limite) || 500
    ]);

    const existente = cache.get(clave);
    if (existente?.promesa) return existente.promesa;

    const edad = existente?.data ? Date.now() - existente.t : Infinity;
    if (edad < CACHE_TTL_MS && !(esFresco && edad > CACHE_FRESCO_MIN_EDAD_MS)) {
      return existente.data;
    }

    const entrada = { t: existente?.t || 0, data: existente?.data || null, promesa: null };
    entrada.promesa = this._consultarTiemposRespuesta({
      fechaDesde,
      fechaHasta,
      sede,
      idSeccion,
      idPrograma,
      idEmpresa,
      estadoSla,
      busqueda,
      limite
    })
      .then((data) => {
        entrada.data = data;
        entrada.t = Date.now();
        return data;
      })
      .catch((err) => {
        if (!entrada.data) cache.delete(clave);
        throw err;
      })
      .finally(() => {
        entrada.promesa = null;
        podarCache();
      });

    cache.set(clave, entrada);
    return entrada.promesa;
  }

  async _consultarTiemposRespuesta({
    fechaDesde = '2026-01-01',
    fechaHasta = '',
    sede = 'ALL',
    idSeccion = 'ALL',
    idPrograma = 'ALL',
    idEmpresa = 'ALL',
    estadoSla = 'ALL',
    busqueda = '',
    limite = 500
  } = {}) {
    const pool = await getConnection();
    const request = pool.request();

    const desde = /^\d{4}-\d{2}-\d{2}$/.test(String(fechaDesde || '')) ? fechaDesde : '2024-01-01';
    request.input('fechaDesde', sql.Date, desde);

    const condsCasos = [
      `m.FechaRecepcion >= @fechaDesde`,
      `m.id_programa <> 9`
    ];

    if (fechaHasta && /^\d{4}-\d{2}-\d{2}$/.test(String(fechaHasta))) {
      request.input('fechaHasta', sql.Date, fechaHasta);
      condsCasos.push(`m.FechaRecepcion <= @fechaHasta`);
    }

    const condsDetalle = [
      `d.id_seccion NOT IN (0, 14)`,
      `d.estado <> 'ANULA'`
    ];

    if (sede && sede !== 'ALL') {
      const listaSedes = String(sede)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (listaSedes.length === 1) {
        request.input('sede0', sql.VarChar(80), listaSedes[0]);
        condsDetalle.push(`LTRIM(RTRIM(l.nombre_lugaranalisis)) = @sede0`);
      } else if (listaSedes.length > 1) {
        const params = listaSedes.map((val, idx) => {
          const pname = `sede${idx}`;
          request.input(pname, sql.VarChar(80), val);
          return `@${pname}`;
        });
        condsDetalle.push(`LTRIM(RTRIM(l.nombre_lugaranalisis)) IN (${params.join(', ')})`);
      }
    }

    if (idSeccion !== undefined && idSeccion !== null && idSeccion !== '' && idSeccion !== 'ALL' && !Number.isNaN(Number(idSeccion))) {
      request.input('idSeccion', sql.Int, Number(idSeccion));
      condsDetalle.push(`d.id_seccion = @idSeccion`);
    }

    if (idPrograma && idPrograma !== 'ALL' && Number(idPrograma) > 0) {
      request.input('idPrograma', sql.Int, Number(idPrograma));
      condsDetalle.push(`m.id_programa = @idPrograma`);
    }

    if (idEmpresa && idEmpresa !== 'ALL' && Number(idEmpresa) > 0) {
      request.input('idEmpresa', sql.Int, Number(idEmpresa));
      condsDetalle.push(`m.id_empresa = @idEmpresa`);
    }

    if (busqueda && String(busqueda).trim() !== '') {
      request.input('q', sql.VarChar(120), `%${String(busqueda).trim()}%`);
      condsDetalle.push(`(
        m.caso_adlab LIKE @q
        OR e.nombre_empresa LIKE @q
        OR e.rut_empresa LIKE @q
        OR c.nombre_centro LIKE @q
        OR d.nombre_tecnica LIKE @q
      )`);
    }

    const limiteNum = Number(limite);
    const maxRegistros = Number.isFinite(limiteNum) && limiteNum > 0 ? Math.min(limiteNum, 5000) : 2000;
    const topClause = `TOP (${maxRegistros})`;
    const whereCasosSql = condsCasos.join(' AND ');
    const whereDetalleSql = condsDetalle.join(' AND ');

    const query = `
      IF OBJECT_ID('tempdb..#casos') IS NOT NULL DROP TABLE #casos;
      IF OBJECT_ID('tempdb..#BaseTiempos') IS NOT NULL DROP TABLE #BaseTiempos;

      SELECT
        m.id_caso,
        m.id_empresa,
        m.id_centro,
        m.id_programa,
        m.id_lugaranalisis,
        m.FechaRecepcion,
        m.caso_adlab,
        m.fecha_recepcion,
        m.fecha_analisis,
        m.fecha_muestreo,
        m.fecha_informe,
        m.fecha_envio
      INTO #casos
      FROM LaboratorioADL.dbo.muestras AS m
      WHERE ${whereCasosSql};

      CREATE CLUSTERED INDEX ix_casos ON #casos (id_caso);

      SELECT
        m.id_caso,
        LTRIM(RTRIM(ISNULL(m.caso_adlab, CAST(m.id_caso AS VARCHAR(20))))) AS caso_adlab,
        m.id_empresa,
        LTRIM(RTRIM(ISNULL(e.rut_empresa, ''))) AS rut_empresa,
        LTRIM(RTRIM(ISNULL(e.nombre_empresa, ''))) AS nombre_empresa,
        LTRIM(RTRIM(ISNULL(l.nombre_lugaranalisis, ''))) AS sede,
        LTRIM(RTRIM(ISNULL(c.nombre_centro, ''))) AS nombre_centro,
        m.FechaRecepcion,
        LTRIM(RTRIM(ISNULL(m.fecha_recepcion, ''))) AS fecha_recepcion,
        LTRIM(RTRIM(ISNULL(m.fecha_analisis, ''))) AS fecha_analisis,
        LTRIM(RTRIM(ISNULL(m.fecha_muestreo, ''))) AS fecha_muestreo,
        LTRIM(RTRIM(ISNULL(m.fecha_informe, ''))) AS fecha_informe,
        LTRIM(RTRIM(ISNULL(m.fecha_envio, ''))) AS fecha_envio,
        m.id_programa,
        LTRIM(RTRIM(ISNULL(p.nombre_programa, ''))) AS nombre_programa,
        d.id_seccion,
        COALESCE(NULLIF(LTRIM(RTRIM(s.nombre_seccion)), ''), 'Sección ' + CAST(d.id_seccion AS VARCHAR(10))) AS nombre_seccion,
        d.item,
        d.id_tecnica,
        LTRIM(RTRIM(ISNULL(d.nombre_tecnica, ''))) AS nombre_tecnica,
        ISNULL(d.tiemporespuesta, 0) AS tiemporespuesta_horas,
        LTRIM(RTRIM(ISNULL(d.tipoingreso, ''))) AS tipoingreso,
        CASE
          WHEN LTRIM(RTRIM(ISNULL(m.fecha_envio, ''))) LIKE '[0-3][0-9]/[0-1][0-9]/[0-9][0-9][0-9][0-9]'
            THEN DATEDIFF(DAY, m.FechaRecepcion, TRY_CONVERT(date, LTRIM(RTRIM(m.fecha_envio)), 103))
          ELSE NULL
        END AS dias_reales
      INTO #BaseTiempos
      FROM #casos AS m
      INNER JOIN LaboratorioADL.dbo.mae_empresa AS e ON m.id_empresa = e.id_empresa
      INNER JOIN LaboratorioADL.dbo.mae_centro AS c ON m.id_centro = c.id_centro
      INNER JOIN LaboratorioADL.dbo.muestras_detalle AS d ON m.id_caso = d.id_caso
      INNER JOIN LaboratorioADL.dbo.mae_programa AS p ON m.id_programa = p.id_programa
      INNER JOIN LaboratorioADL.dbo.mae_lugaranalisis AS l ON m.id_lugaranalisis = l.id_lugaranalisis
      LEFT JOIN PruebasInformatica.dbo.mae_seccion AS s ON d.id_seccion = s.id_seccion
      WHERE ${whereDetalleSql};

      WITH Calculado AS (
        SELECT
          *,
          dias_reales * 24 AS horas_reales,
          CASE
            WHEN dias_reales IS NULL THEN 'PENDIENTE'
            WHEN tiemporespuesta_horas <= 0 THEN 'SIN_SLA'
            WHEN dias_reales * 24 <= tiemporespuesta_horas THEN 'CUMPLE'
            ELSE 'EXCEDIDO'
          END AS estado_sla
        FROM #BaseTiempos
      )
      SELECT
        COUNT(*) AS total_registros,
        SUM(CASE WHEN dias_reales IS NOT NULL THEN 1 ELSE 0 END) AS total_evaluados,
        SUM(CASE WHEN estado_sla = 'PENDIENTE' THEN 1 ELSE 0 END) AS total_pendientes,
        SUM(CASE WHEN estado_sla = 'CUMPLE' THEN 1 ELSE 0 END) AS total_cumplen,
        SUM(CASE WHEN estado_sla = 'EXCEDIDO' THEN 1 ELSE 0 END) AS total_excedidos,
        AVG(CAST(NULLIF(tiemporespuesta_horas, 0) AS FLOAT)) AS promedio_horas_comprometidas,
        (
          SELECT TOP 1 PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CAST(dias_reales AS FLOAT)) OVER ()
          FROM Calculado WHERE dias_reales IS NOT NULL
        ) AS mediana_dias_reales,
        (
          SELECT TOP 1 PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CAST(horas_reales AS FLOAT)) OVER ()
          FROM Calculado WHERE dias_reales IS NOT NULL
        ) AS mediana_horas_reales
      FROM Calculado;

      WITH Calculado AS (
        SELECT
          sede,
          dias_reales,
          dias_reales * 24 AS horas_reales,
          tiemporespuesta_horas,
          CASE
            WHEN dias_reales IS NULL THEN 'PENDIENTE'
            WHEN tiemporespuesta_horas <= 0 THEN 'SIN_SLA'
            WHEN dias_reales * 24 <= tiemporespuesta_horas THEN 'CUMPLE'
            ELSE 'EXCEDIDO'
          END AS estado_sla
        FROM #BaseTiempos
      ),
      Medianas AS (
        SELECT DISTINCT
          sede,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CAST(dias_reales AS FLOAT)) OVER (PARTITION BY sede) AS mediana_dias_reales,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CAST(horas_reales AS FLOAT)) OVER (PARTITION BY sede) AS mediana_horas_reales
        FROM Calculado
        WHERE dias_reales IS NOT NULL
      )
      SELECT
        c.sede,
        COUNT(*) AS total,
        SUM(CASE WHEN c.dias_reales IS NOT NULL THEN 1 ELSE 0 END) AS evaluados,
        SUM(CASE WHEN c.estado_sla = 'PENDIENTE' THEN 1 ELSE 0 END) AS pendientes,
        SUM(CASE WHEN c.estado_sla = 'CUMPLE' THEN 1 ELSE 0 END) AS cumplen,
        SUM(CASE WHEN c.estado_sla = 'EXCEDIDO' THEN 1 ELSE 0 END) AS excedidos,
        SUM(CASE WHEN c.dias_reales IS NOT NULL AND c.dias_reales <= 0 THEN 1 ELSE 0 END) AS dias_0,
        SUM(CASE WHEN c.dias_reales = 1 THEN 1 ELSE 0 END) AS dias_1,
        SUM(CASE WHEN c.dias_reales = 2 THEN 1 ELSE 0 END) AS dias_2,
        SUM(CASE WHEN c.dias_reales >= 3 THEN 1 ELSE 0 END) AS dias_3_mas,
        MAX(m.mediana_dias_reales) AS mediana_dias_reales,
        MAX(m.mediana_horas_reales) AS mediana_horas_reales,
        AVG(CAST(NULLIF(c.tiemporespuesta_horas, 0) AS FLOAT)) AS promedio_horas_comprometidas
      FROM Calculado c
      LEFT JOIN Medianas m ON m.sede = c.sede
      GROUP BY c.sede
      ORDER BY c.sede;

      WITH Calculado AS (
        SELECT
          *,
          dias_reales * 24 AS horas_reales,
          CASE
            WHEN dias_reales IS NULL THEN 'PENDIENTE'
            WHEN tiemporespuesta_horas <= 0 THEN 'SIN_SLA'
            WHEN dias_reales * 24 <= tiemporespuesta_horas THEN 'CUMPLE'
            ELSE 'EXCEDIDO'
          END AS estado_sla
        FROM #BaseTiempos
      )
      SELECT ${topClause}
        id_caso, caso_adlab, sede, rut_empresa, nombre_empresa, nombre_centro,
        fecha_recepcion, fecha_analisis, fecha_muestreo, fecha_informe, fecha_envio,
        id_programa, nombre_programa, id_seccion, nombre_seccion, item, id_tecnica, nombre_tecnica,
        tiemporespuesta_horas, tipoingreso, dias_reales, horas_reales,
        CASE
          WHEN horas_reales IS NOT NULL AND tiemporespuesta_horas > 0
            THEN horas_reales - tiemporespuesta_horas
          ELSE NULL
        END AS diferencia_horas,
        estado_sla
      FROM Calculado
      ${estadoSla && estadoSla !== 'ALL' ? `WHERE estado_sla = '${String(estadoSla).toUpperCase().replace(/[^A-Z_]/g, '')}'` : ''}
      ORDER BY FechaRecepcion DESC, id_caso DESC, item ASC;

      SELECT DISTINCT id_empresa, nombre_empresa
      FROM #BaseTiempos
      ORDER BY nombre_empresa;

      SELECT DISTINCT id_programa, nombre_programa
      FROM #BaseTiempos
      ORDER BY nombre_programa;

      ${buildPeriodoQueries(`CONVERT(VARCHAR(7), FechaRecepcion, 120)`)}

      ${buildPeriodoQueries(`CONVERT(VARCHAR(10), DATEADD(DAY, -((DATEDIFF(DAY, '19000101', CAST(FechaRecepcion AS DATE))) % 7), CAST(FechaRecepcion AS DATE)), 120)`)}

      ${buildPeriodoQueries(`CONVERT(VARCHAR(10), CAST(FechaRecepcion AS DATE), 120)`)}

      SELECT DISTINCT LTRIM(RTRIM(l.nombre_lugaranalisis)) AS sede
      FROM #casos AS m
      INNER JOIN LaboratorioADL.dbo.mae_lugaranalisis l ON m.id_lugaranalisis = l.id_lugaranalisis
      ORDER BY sede;

      SELECT DISTINCT id_seccion, nombre_seccion
      FROM #BaseTiempos
      ORDER BY nombre_seccion;

      DROP TABLE #BaseTiempos;
      DROP TABLE #casos;
    `;

    const res = await request.query(query);
    const glob = res.recordsets?.[0]?.[0] || {};
    const porSede = (res.recordsets?.[1] || []).map((s) => {
      const ev = Number(s.evaluados || 0);
      const pct = (n) => (ev > 0 ? Math.round((Number(n || 0) / ev) * 1000) / 10 : 0);
      const dec = (n) => (ev > 0 ? Math.round((Number(n || 0) / ev) * 1000) : 0);
      let d0 = dec(s.dias_0);
      let d1 = dec(s.dias_1);
      let d2 = dec(s.dias_2);
      let d3 = dec(s.dias_3_mas);
      if (ev > 0) {
        const diff = 1000 - (d0 + d1 + d2 + d3);
        if (diff !== 0) {
          const maxVal = Math.max(d0, d1, d2, d3);
          if (d1 === maxVal) d1 += diff;
          else if (d0 === maxVal) d0 += diff;
          else if (d2 === maxVal) d2 += diff;
          else d3 += diff;
        }
      }
      const pct_0 = Number((d0 / 10).toFixed(1));
      const pct_1 = Number((d1 / 10).toFixed(1));
      const pct_2 = Number((d2 / 10).toFixed(1));
      const pct_3_mas = Number((d3 / 10).toFixed(1));
      return {
        sede: s.sede,
        total: Number(s.total || 0),
        evaluados: ev,
        pendientes: Number(s.pendientes || 0),
        cumplen: Number(s.cumplen || 0),
        excedidos: Number(s.excedidos || 0),
        dias_0: Number(s.dias_0 || 0),
        dias_1: Number(s.dias_1 || 0),
        dias_2: Number(s.dias_2 || 0),
        dias_3_mas: Number(s.dias_3_mas || 0),
        pct_0,
        pct_1,
        pct_2,
        pct_3_mas,
        porcentaje_cumplimiento: pct(s.cumplen),
        mediana_dias_reales: s.mediana_dias_reales != null ? Math.round(Number(s.mediana_dias_reales) * 100) / 100 : null,
        mediana_horas_reales: s.mediana_horas_reales != null ? Math.round(Number(s.mediana_horas_reales) * 10) / 10 : null,
        promedio_horas_comprometidas: s.promedio_horas_comprometidas != null ? Math.round(Number(s.promedio_horas_comprometidas) * 10) / 10 : null
      };
    });

    const evaluados = Number(glob.total_evaluados || 0);
    const cumplen = Number(glob.total_cumplen || 0);

    const resumenMensual = mapResumenPeriodo(res.recordsets?.[5], res.recordsets?.[6], 'mes');
    const resumenSemanal = mapResumenPeriodo(res.recordsets?.[7], res.recordsets?.[8], 'semana');
    const resumenDiario = mapResumenPeriodo(res.recordsets?.[9], res.recordsets?.[10], 'dia');

    return {
      resumenGlobal: {
        total_registros: Number(glob.total_registros || 0),
        total_evaluados: evaluados,
        total_pendientes: Number(glob.total_pendientes || 0),
        total_cumplen: cumplen,
        total_excedidos: Number(glob.total_excedidos || 0),
        porcentaje_cumplimiento: evaluados > 0 ? Math.round((cumplen / evaluados) * 1000) / 10 : 0,
        mediana_dias_reales: glob.mediana_dias_reales != null ? Math.round(Number(glob.mediana_dias_reales) * 100) / 100 : null,
        mediana_horas_reales: glob.mediana_horas_reales != null ? Math.round(Number(glob.mediana_horas_reales) * 10) / 10 : null,
        promedio_horas_comprometidas: glob.promedio_horas_comprometidas != null ? Math.round(Number(glob.promedio_horas_comprometidas) * 10) / 10 : null
      },
      resumenPorSede: porSede,
      resumenMensual,
      resumenSemanal,
      resumenDiario,
      registros: res.recordsets?.[2] || [],
      catalogos: {
        empresas: res.recordsets?.[3] || [],
        programas: res.recordsets?.[4] || [],
        sedes: (res.recordsets?.[11] || []).map((s) => s.sede).filter(Boolean),
        secciones: res.recordsets?.[12] || []
      }
    };
  }
}

export const gerenciaTecnicaService = new GerenciaTecnicaService();
export default gerenciaTecnicaService;
