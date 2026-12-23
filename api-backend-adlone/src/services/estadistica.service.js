import sql from 'mssql';
import { getConnection } from '../config/database.js';
import {
  consultarPlantillaISA,
  consultarPlantillaPVA,
  consultarPlantillaPVP,
  consultarPlantillaSRS,
  consultarPlantillaScreening,
} from './estadistica-sernapesca.service.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_FRESCO_MIN_EDAD_MS = 60 * 1000;
const CACHE_MAX_ENTRADAS = 8;
const cache = new Map();

function podarCache() {
  while (cache.size > CACHE_MAX_ENTRADAS) {
    const masVieja = [...cache].filter(([, e]) => !e.promesa).sort((a, b) => a[1].t - b[1].t)[0];
    if (!masVieja) return;
    cache.delete(masVieja[0]);
  }
}

/**
 * Servicio de solo lectura para Estadística — Planillas Sernapesca.
 * Implementa la lógica de los 5 procedimientos almacenados de estadistica_sernapesca.txt
 * sobre LaboratorioADL (192.168.10.5) con filtros parametrizados y caché en memoria,
 * siguiendo el mismo patrón seguro de Biología Molecular.
 */
class EstadisticaService {
  async getCatalogosSernapesca() {
    const clave = 'CATALOGOS_SERNAPESCA';
    const existente = cache.get(clave);
    if (existente?.promesa) return existente.promesa;
    if (existente?.data && Date.now() - existente.t < CACHE_TTL_MS) {
      return existente.data;
    }

    const entrada = { t: existente?.t || 0, data: existente?.data || null, promesa: null };
    entrada.promesa = (async () => {
      const pool = await getConnection();
      const res = await pool.request().query(`
        SELECT id_lugaranalisis, LTRIM(RTRIM(nombre_lugaranalisis)) AS nombre_lugaranalisis
        FROM LaboratorioADL.dbo.mae_lugaranalisis
        WHERE id_lugaranalisis > 0
        ORDER BY id_lugaranalisis;

        SELECT id_programa, LTRIM(RTRIM(nombre_programa)) AS nombre_programa
        FROM LaboratorioADL.dbo.mae_programa
        WHERE id_programa > 0
        ORDER BY nombre_programa;

        SELECT id_tecnica, LTRIM(RTRIM(nombre_tecnica)) AS nombre_tecnica
        FROM LaboratorioADL.dbo.mae_tecnica
        ORDER BY nombre_tecnica;
      `);
      return {
        sedes: res.recordsets?.[0] || [],
        programas: res.recordsets?.[1] || [],
        tecnicas: res.recordsets?.[2] || [],
      };
    })()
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

  async consultarCasosSernapesca(params = {}) {
    const {
      fechaDesde = '',
      fechaHasta = '',
      idLugaranalisis = 'ALL',
      idPrograma = 'ALL',
      idTecnica = 'ALL',
      busqueda = '',
      fresco = false,
    } = params;

    const esFresco = fresco === true || fresco === 'true' || fresco === '1';
    const clave = JSON.stringify([
      'CASOS_SERNAPESCA',
      String(fechaDesde || ''),
      String(fechaHasta || ''),
      String(idLugaranalisis || 'ALL'),
      String(idPrograma || 'ALL'),
      String(idTecnica || 'ALL'),
      String(busqueda || '').trim(),
    ]);

    const existente = cache.get(clave);
    if (existente?.promesa) return existente.promesa;

    const edad = existente?.data ? Date.now() - existente.t : Infinity;
    if (edad < CACHE_TTL_MS && !(esFresco && edad > CACHE_FRESCO_MIN_EDAD_MS)) {
      return existente.data;
    }

    const entrada = { t: existente?.t || 0, data: existente?.data || null, promesa: null };
    entrada.promesa = this._consultarCasosSernapesca({
      fechaDesde,
      fechaHasta,
      idLugaranalisis,
      idPrograma,
      idTecnica,
      busqueda,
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

  async _consultarCasosSernapesca({
    fechaDesde = '',
    fechaHasta = '',
    idLugaranalisis = 'ALL',
    idPrograma = '1',
  } = {}) {
    const hoyIso = new Date().toISOString().slice(0, 10);
    const dDefault = new Date();
    dDefault.setDate(dDefault.getDate() - 30);
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(String(fechaDesde || ''))
      ? fechaDesde
      : dDefault.toISOString().slice(0, 10);
    const hasta = /^\d{4}-\d{2}-\d{2}$/.test(String(fechaHasta || '')) ? fechaHasta : hoyIso;

    const prog = String(idPrograma || '1');
    const args = { fechaDesde: desde, fechaHasta: hasta, idLugaranalisis };

    let registros = [];
    if (prog === '5') {
      registros = await consultarPlantillaISA(args);
    } else if (prog === '10') {
      registros = await consultarPlantillaSRS(args);
    } else if (prog === '2') {
      registros = await consultarPlantillaScreening(args);
    } else if (prog === '3') {
      registros = await consultarPlantillaPVP(args);
    } else {
      registros = await consultarPlantillaPVA(args);
    }

    const totalTruncado = registros.length > 5000;
    const registrosSalida = registros.slice(0, 5000);

    return {
      resumen: {
        fechaDesde: desde,
        fechaHasta: hasta,
        total_casos: registros.length,
        total_muestras: registros.reduce((s, r) => s + Number(r.n_total_peces_muestreados || 0), 0),
        total_centros: new Set(registros.map((r) => r.codigo_rna).filter(Boolean)).size,
        total_empresas: new Set(registros.map((r) => r.id_empresaservicio).filter(Boolean)).size,
      },
      registros: registrosSalida,
      total_truncado: totalTruncado,
    };
  }

  /**
   * Implementa [consulta_srs_tabla_estadio]:
   * puede consultar un caso puntual (@xcaso_adlab) o todos los casos del período filtrado.
   */
  async consultarSrsEstadio({
    casoAdlab = '',
    fechaDesde = '',
    fechaHasta = '',
    idLugaranalisis = 'ALL',
  } = {}) {
    const pool = await getConnection();
    const req = pool.request();

    const conds = [];
    if (casoAdlab && String(casoAdlab).trim() !== '') {
      req.input('xcaso_adlab', sql.VarChar(20), String(casoAdlab).trim());
      conds.push(`LTRIM(RTRIM(m.caso_adlab)) = @xcaso_adlab`);
    } else {
      const hoyIso = new Date().toISOString().slice(0, 10);
      const dDefault = new Date();
      dDefault.setDate(dDefault.getDate() - 30);
      const desde = /^\d{4}-\d{2}-\d{2}$/.test(String(fechaDesde || ''))
        ? fechaDesde
        : dDefault.toISOString().slice(0, 10);
      const hasta = /^\d{4}-\d{2}-\d{2}$/.test(String(fechaHasta || '')) ? fechaHasta : hoyIso;

      req.input('fechaDesde', sql.Date, desde);
      req.input('fechaHasta', sql.Date, hasta);
      conds.push(`m.id_caso >= 52847`);
      conds.push(`LTRIM(RTRIM(ISNULL(m.fecha_informe, ''))) <> ''`);
      conds.push(`TRY_CONVERT(date, LTRIM(RTRIM(m.fecha_informe)), 103) BETWEEN @fechaDesde AND @fechaHasta`);

      if (idLugaranalisis && idLugaranalisis !== 'ALL' && Number(idLugaranalisis) > 0) {
        req.input('idLugaranalisis', sql.Int, Number(idLugaranalisis));
        conds.push(`m.id_lugaranalisis = @idLugaranalisis`);
      }
    }

    const res = await req.query(`
      SELECT
        LTRIM(RTRIM(m.caso_adlab)) AS caso_adlab,
        LTRIM(RTRIM(ISNULL(e.nombre_sernapesca, ''))) AS sernapesca_especie,
        LTRIM(RTRIM(ISNULL(es.nombre_sernapesca, ''))) AS sernapesca_estadio,
        SUM(ISNULL(s.tot_muestras, 0)) AS muestras_x_estadio
      FROM LaboratorioADL.dbo.srs_pool1 s
      INNER JOIN LaboratorioADL.dbo.muestras m ON s.id_caso = m.id_caso
      INNER JOIN LaboratorioADL.dbo.mae_especie e ON s.id_especie = e.id_especie
      INNER JOIN LaboratorioADL.dbo.mae_estadio es ON s.id_estadio = es.id_estadio
      WHERE ${conds.join(' AND ')}
      GROUP BY LTRIM(RTRIM(m.caso_adlab)), LTRIM(RTRIM(ISNULL(e.nombre_sernapesca, ''))), LTRIM(RTRIM(ISNULL(es.nombre_sernapesca, '')))
      ORDER BY caso_adlab DESC, sernapesca_especie, sernapesca_estadio;
    `);

    return res.recordset || [];
  }

  /**
   * Catálogos para el submódulo Confirmación SIFA.
   */
  async getCatalogosConfirmacionSifa() {
    const clave = 'CATALOGOS_CONFIRMACION_SIFA';
    const existente = cache.get(clave);
    if (existente?.promesa) return existente.promesa;
    if (existente?.data && Date.now() - existente.t < CACHE_TTL_MS) {
      return existente.data;
    }

    const entrada = { t: existente?.t || 0, data: existente?.data || null, promesa: null };
    entrada.promesa = (async () => {
      const pool = await getConnection();
      const res = await pool.request().query(`
        SELECT id_empresaservicio, LTRIM(RTRIM(nombre_empresaservicios)) AS nombre_empresaservicios
        FROM PruebasInformatica.dbo.mae_empresaservicios
        WHERE LTRIM(RTRIM(ISNULL(nombre_empresaservicios, ''))) <> ''
        ORDER BY nombre_empresaservicios;

        SELECT id_empresa, LTRIM(RTRIM(nombre_empresa)) AS nombre_empresa
        FROM LaboratorioADL.dbo.mae_empresa
        WHERE LTRIM(RTRIM(ISNULL(nombre_empresa, ''))) <> ''
        ORDER BY nombre_empresa;

        SELECT id_centro, LTRIM(RTRIM(nombre_centro)) AS nombre_centro, LTRIM(RTRIM(ISNULL(codigo_centro, ''))) AS codigo_centro
        FROM LaboratorioADL.dbo.mae_centro
        WHERE LTRIM(RTRIM(ISNULL(nombre_centro, ''))) <> ''
        ORDER BY nombre_centro;

        SELECT id_programa, LTRIM(RTRIM(nombre_programa)) AS nombre_programa
        FROM LaboratorioADL.dbo.mae_programa
        WHERE id_programa > 0
        ORDER BY nombre_programa;

        SELECT id_lugaranalisis, LTRIM(RTRIM(nombre_lugaranalisis)) AS nombre_lugaranalisis
        FROM LaboratorioADL.dbo.mae_lugaranalisis
        WHERE id_lugaranalisis > 0
        ORDER BY id_lugaranalisis;

        SELECT id_tecnica, LTRIM(RTRIM(nombre_tecnica)) AS nombre_tecnica
        FROM LaboratorioADL.dbo.mae_tecnica
        WHERE LTRIM(RTRIM(ISNULL(nombre_tecnica, ''))) <> ''
        ORDER BY nombre_tecnica;
      `);
      return {
        empresasFacturar: res.recordsets?.[0] || [],
        empresasServicio: res.recordsets?.[1] || [],
        centros: res.recordsets?.[2] || [],
        programas: res.recordsets?.[3] || [],
        sedes: res.recordsets?.[4] || [],
        tecnicas: res.recordsets?.[5] || [],
        estados: ['FINAL', 'ENMIENDA-F', 'EN PROCESO', 'INGRESADO', 'NULO'],
      };
    })()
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

  /**
   * Implementa los 4 SPs [consulta_casos_interface*] para Confirmación SIFA
   * de forma segura (solo SELECT sobre LaboratorioADL + #casos_conf_sifa con índice).
   */
  async consultarConfirmacionSifa(params = {}) {
    const {
      casoAdlab = '',
      idEmpresaservicio = 'ALL',
      idEmpresa = 'ALL',
      idCentro = 'ALL',
      estadoCaso = 'ALL',
      idPrograma = 'ALL',
      idLugaranalisis = 'ALL',
      idTecnica = 'ALL',
      fechaDesde = '',
      fechaHasta = '',
      sinFecha = false,
      fresco = false,
    } = params;

    const esFresco = fresco === true || fresco === 'true' || fresco === '1';
    const clave = JSON.stringify([
      'CONFIRMACION_SIFA',
      String(casoAdlab || '').trim(),
      String(idEmpresaservicio || 'ALL'),
      String(idEmpresa || 'ALL'),
      String(idCentro || 'ALL'),
      String(estadoCaso || 'ALL'),
      String(idPrograma || 'ALL'),
      String(idLugaranalisis || 'ALL'),
      String(idTecnica || 'ALL'),
      String(fechaDesde || ''),
      String(fechaHasta || ''),
      sinFecha === true || sinFecha === 'true' || sinFecha === '1',
    ]);

    const existente = cache.get(clave);
    if (existente?.promesa) return existente.promesa;

    const edad = existente?.data ? Date.now() - existente.t : Infinity;
    if (edad < CACHE_TTL_MS && !(esFresco && edad > CACHE_FRESCO_MIN_EDAD_MS)) {
      return existente.data;
    }

    const entrada = { t: existente?.t || 0, data: existente?.data || null, promesa: null };
    entrada.promesa = this._consultarConfirmacionSifa({
      casoAdlab,
      idEmpresaservicio,
      idEmpresa,
      idCentro,
      estadoCaso,
      idPrograma,
      idLugaranalisis,
      idTecnica,
      fechaDesde,
      fechaHasta,
      sinFecha: sinFecha === true || sinFecha === 'true' || sinFecha === '1',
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

  async _consultarConfirmacionSifa({
    casoAdlab = '',
    idEmpresaservicio = 'ALL',
    idEmpresa = 'ALL',
    idCentro = 'ALL',
    estadoCaso = 'ALL',
    idPrograma = 'ALL',
    idLugaranalisis = 'ALL',
    idTecnica = 'ALL',
    fechaDesde = '',
    fechaHasta = '',
    sinFecha = false,
  } = {}) {
    const pool = await getConnection();
    const req = pool.request();

    const conds = [`m.id_caso >= 52847`];

    const casoTrim = String(casoAdlab || '').trim();
    if (casoTrim) {
      req.input('casoAdlab', sql.VarChar(30), `%${casoTrim}%`);
      conds.push(`LTRIM(RTRIM(ISNULL(m.caso_adlab, ''))) LIKE @casoAdlab`);
    }

    if (idEmpresaservicio && idEmpresaservicio !== 'ALL' && Number(idEmpresaservicio) > 0) {
      req.input('idEmpresaservicio', sql.Int, Number(idEmpresaservicio));
      conds.push(`m.id_empresaservicio = @idEmpresaservicio`);
    }

    if (idEmpresa && idEmpresa !== 'ALL' && Number(idEmpresa) > 0) {
      req.input('idEmpresa', sql.Int, Number(idEmpresa));
      conds.push(`m.id_empresa = @idEmpresa`);
    }

    if (idCentro && idCentro !== 'ALL' && Number(idCentro) > 0) {
      req.input('idCentro', sql.Int, Number(idCentro));
      conds.push(`m.id_centro = @idCentro`);
    }

    if (estadoCaso && estadoCaso !== 'ALL' && String(estadoCaso).trim() !== '') {
      req.input('estadoCaso', sql.VarChar(30), String(estadoCaso).trim());
      conds.push(`LTRIM(RTRIM(ISNULL(m.estado_caso, ''))) = @estadoCaso`);
    }

    if (idPrograma && idPrograma !== 'ALL' && Number(idPrograma) > 0) {
      req.input('idPrograma', sql.Int, Number(idPrograma));
      conds.push(`m.id_programa = @idPrograma`);
    }

    if (idLugaranalisis && idLugaranalisis !== 'ALL' && Number(idLugaranalisis) > 0) {
      req.input('idLugaranalisis', sql.Int, Number(idLugaranalisis));
      conds.push(`m.id_lugaranalisis = @idLugaranalisis`);
    }

    const tieneFechaValida =
      /^\d{4}-\d{2}-\d{2}$/.test(String(fechaDesde || '')) &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(fechaHasta || ''));

    if (!sinFecha && tieneFechaValida) {
      req.input('fechaDesde', sql.Date, fechaDesde);
      req.input('fechaHasta', sql.Date, fechaHasta);
      conds.push(`LTRIM(RTRIM(ISNULL(m.fecha_informe, ''))) <> ''`);
      conds.push(`TRY_CONVERT(date, LTRIM(RTRIM(m.fecha_informe)), 103) BETWEEN @fechaDesde AND @fechaHasta`);
    } else if (!sinFecha && !casoTrim) {
      const hoyIso = new Date().toISOString().slice(0, 10);
      const dDefault = new Date();
      dDefault.setDate(dDefault.getDate() - 30);
      req.input('fechaDesde', sql.Date, dDefault.toISOString().slice(0, 10));
      req.input('fechaHasta', sql.Date, hoyIso);
      conds.push(`LTRIM(RTRIM(ISNULL(m.fecha_informe, ''))) <> ''`);
      conds.push(`TRY_CONVERT(date, LTRIM(RTRIM(m.fecha_informe)), 103) BETWEEN @fechaDesde AND @fechaHasta`);
    }

    const tieneTecnica = idTecnica && idTecnica !== 'ALL' && Number(idTecnica) > 0;
    if (tieneTecnica) {
      req.input('xid_tecnica', sql.Numeric(10, 0), Number(idTecnica));
    }

    const res = await req.query(`
      IF OBJECT_ID('tempdb..#casos_conf_sifa') IS NOT NULL DROP TABLE #casos_conf_sifa;

      SELECT TOP 5001
        m.id_caso,
        m.id_empresaservicio,
        m.id_empresa,
        m.id_centro,
        m.fecha_recepcion,
        m.fecha_informe,
        m.n_totalmuestras,
        m.estado_caso,
        m.id_proyecto,
        m.cliente_entrega,
        m.caso_adlab,
        m.id_programa,
        m.id_lugaranalisis,
        m.comentario,
        m.ano,
        m.id_tipomuestreosp,
        m.scree_sd,
        m.id_firma_jl,
        m.id_firma_gm,
        m.firma_jl_cargo,
        m.firma_gm_cargo
      INTO #casos_conf_sifa
      FROM LaboratorioADL.dbo.muestras m
      WHERE ${conds.join(' AND ')}
      ORDER BY m.id_caso DESC;

      CREATE CLUSTERED INDEX ix_casos_conf_sifa ON #casos_conf_sifa (id_caso);

      SELECT
        m.id_caso,
        m.id_empresaservicio,
        COALESCE(NULLIF(LTRIM(RTRIM(es.nombre_empresaservicios)), ''), 'Empresa #' + CAST(m.id_empresaservicio AS VARCHAR(10))) AS empresa_facturar,
        m.id_empresa,
        LTRIM(RTRIM(ISNULL(emp.nombre_empresa, ''))) AS empresa_servicio,
        m.id_centro,
        LTRIM(RTRIM(ISNULL(c.nombre_centro, ''))) AS nombre_centro,
        LTRIM(RTRIM(ISNULL(ta.nombre_tipoagua, ''))) AS nombre_tipoagua,
        LTRIM(RTRIM(ISNULL(m.fecha_recepcion, ''))) AS fecha_recepcion,
        LTRIM(RTRIM(ISNULL(m.fecha_informe, ''))) AS fecha_informe,
        ISNULL(m.n_totalmuestras, 0) AS n_totalmuestras,
        LTRIM(RTRIM(ISNULL(m.estado_caso, ''))) AS estado_caso,
        m.id_proyecto,
        LTRIM(RTRIM(ISNULL(pr.codigo_proyecto, ''))) AS codigo_proyecto,
        LTRIM(RTRIM(ISNULL(pr.nombre_proyecto, ''))) AS nombre_proyecto,
        LTRIM(RTRIM(ISNULL(m.cliente_entrega, ''))) AS cliente_entrega,
        LTRIM(RTRIM(ISNULL(m.caso_adlab, CAST(m.id_caso AS VARCHAR(20))))) AS caso_adlab,
        m.id_programa,
        LTRIM(RTRIM(ISNULL(p.nombre_programa, ''))) AS nombre_programa,
        m.id_lugaranalisis,
        LTRIM(RTRIM(ISNULL(l.nombre_lugaranalisis, ''))) AS nombre_lugaranalisis,
        LTRIM(RTRIM(ISNULL(m.comentario, ''))) AS comentario,
        m.ano,
        LTRIM(RTRIM(ISNULL(tm.nombre_tipomuestreosp, ''))) AS nombre_tipomuestreosp,
        LTRIM(RTRIM(ISNULL(m.scree_sd, ''))) AS scree_sd,
        m.id_firma_jl,
        m.id_firma_gm,
        LTRIM(RTRIM(ISNULL(m.firma_jl_cargo, ''))) AS firma_jl_cargo,
        LTRIM(RTRIM(ISNULL(m.firma_gm_cargo, ''))) AS firma_gm_cargo,
        LTRIM(RTRIM(ISNULL(c.codigo_centro, ''))) AS codigo_centro
        ${
          tieneTecnica
            ? `,
        d.id_tecnica,
        LTRIM(RTRIM(ISNULL(d.nombre_tecnica, ''))) AS nombre_tecnica,
        LTRIM(RTRIM(ISNULL(d.estado, ''))) AS estado,
        d.id_seccion,
        LTRIM(RTRIM(ISNULL(sec.nombre_seccion, ''))) AS nombre_seccion`
            : ''
        }
      FROM #casos_conf_sifa m
      INNER JOIN LaboratorioADL.dbo.mae_centro c ON m.id_centro = c.id_centro
      LEFT JOIN LaboratorioADL.dbo.mae_proyecto pr ON m.id_proyecto = pr.id_proyecto
      INNER JOIN LaboratorioADL.dbo.mae_programa p ON m.id_programa = p.id_programa
      INNER JOIN LaboratorioADL.dbo.mae_lugaranalisis l ON m.id_lugaranalisis = l.id_lugaranalisis
      INNER JOIN LaboratorioADL.dbo.mae_empresa emp ON m.id_empresa = emp.id_empresa
      LEFT JOIN LaboratorioADL.dbo.mae_tipoagua ta ON c.id_tipoagua = ta.id_tipoagua
      LEFT JOIN PruebasInformatica.dbo.mae_empresaservicios es ON m.id_empresaservicio = es.id_empresaservicio
      LEFT JOIN PruebasInformatica.dbo.mae_tipomuestreosp tm ON m.id_tipomuestreosp = tm.id_tipomuestreosp
      ${
        tieneTecnica
          ? `INNER JOIN LaboratorioADL.dbo.muestras_detalle d ON m.id_caso = d.id_caso
      LEFT JOIN PruebasInformatica.dbo.mae_seccion sec ON d.id_seccion = sec.id_seccion
      WHERE d.id_tecnica = @xid_tecnica AND ISNULL(d.estado, '') <> 'ANULA'`
          : ''
      }
      ORDER BY m.id_caso DESC;

      DROP TABLE #casos_conf_sifa;
    `);

    let registros = res.recordset || [];
    if (tieneTecnica) {
      const vistos = new Set();
      const dedup = [];
      for (const r of registros) {
        const k = `${r.id_caso}|${r.id_tecnica}|${r.estado}|${r.id_seccion}`;
        if (vistos.has(k)) continue;
        vistos.add(k);
        dedup.push(r);
      }
      registros = dedup;
    }

    const totalTruncado = registros.length > 5000;
    const salida = registros.slice(0, 5000);
    return {
      total_casos: salida.length,
      total_truncado: totalTruncado,
      registros: salida,
    };
  }
}

export const estadisticaService = new EstadisticaService();
export default estadisticaService;
