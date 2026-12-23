import sql from 'mssql';
import { getConnection } from '../config/database.js';

const trim = (v) => String(v ?? '').trim();

const fmtFechaGuion = (v) => trim(v).replace(/\//g, '-');

const toCodigoRnaNum = (v) => {
  const s = trim(v);
  const n = Number(s);
  return s !== '' && Number.isFinite(n) ? n : s;
};

const parseFechaEs = (s) => {
  const t = trim(s);
  const m = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : t;
};

const normalizarSalidaSernapesca = (filas) =>
  filas.map((r) => ({
    ...r,
    fecha_muestreo: fmtFechaGuion(r.fecha_muestreo),
    fecha_ingreso_muestra: fmtFechaGuion(r.fecha_ingreso_muestra),
    fecha_informe: fmtFechaGuion(r.fecha_informe),
    codigo_rna: toCodigoRnaNum(r.codigo_rna),
  }));

function buildSedeFilter(req, idLugaranalisis, alias = 'm') {
  if (idLugaranalisis && idLugaranalisis !== 'ALL' && Number(idLugaranalisis) > 0) {
    req.input('xid_la', sql.Int, Number(idLugaranalisis));
    return `AND ${alias}.id_lugaranalisis = @xid_la`;
  }
  return '';
}

/**
 * Materializa #casos_base UNA sola vez por consulta con CLUSTERED INDEX (id_caso),
 * evitando re-escanear LaboratorioADL.dbo.muestras en cada rama UNION ALL
 * y filtrando codigo_rna (5-6 caracteres) directo en SQL.
 */
function buildCasosBaseSql({ programasSql, filtroSede, extraWhere = '' }) {
  return `
    IF OBJECT_ID('tempdb..#casos_base') IS NOT NULL DROP TABLE #casos_base;

    SELECT
      m.id_caso,
      LTRIM(RTRIM(m.caso_adlab)) AS n_informe,
      LTRIM(RTRIM(ISNULL(m.n_folio, ''))) AS n_folio,
      LTRIM(RTRIM(ISNULL(m.fecha_muestreo, ''))) AS fecha_muestreo,
      LTRIM(RTRIM(ISNULL(m.fecha_recepcion, ''))) AS fecha_ingreso_muestra,
      LTRIM(RTRIM(ISNULL(m.fecha_informe, ''))) AS fecha_informe,
      LTRIM(RTRIM(ISNULL(c.codigo_centro, ''))) AS codigo_rna,
      LTRIM(RTRIM(ISNULL(c.nombre_centro, ''))) AS nombre_centro,
      LTRIM(RTRIM(ISNULL(m.estado_caso, ''))) AS estado_caso,
      m.id_programa,
      LTRIM(RTRIM(ISNULL(p.nombre_programa, ''))) AS nombre_programa,
      m.id_empresaservicio,
      m.id_empresa,
      m.id_especie,
      m.id_estadio,
      ISNULL(m.n_totalmuestras, 0) AS n_totalmuestras,
      ISNULL(m.sc_ncrotaltot, 0) AS sc_ncrotaltot,
      LTRIM(RTRIM(ISNULL(m.sexo, ''))) AS sexo,
      LTRIM(RTRIM(ISNULL(m.muestreo_semestre, ''))) AS muestreo_semestre,
      LTRIM(RTRIM(ISNULL(m.caso_derivado, ''))) AS caso_derivado,
      LTRIM(RTRIM(ISNULL(l.nombre_lugaranalisis, ''))) AS sede,
      LTRIM(RTRIM(ISNULL(tm.nombre_sernapesca, ''))) AS tipo_muestreo_sp,
      LTRIM(RTRIM(ISNULL(tm.nombre_tipomuestreosp, ''))) AS nombre_tipomuestreosp
    INTO #casos_base
    FROM LaboratorioADL.dbo.muestras m
    INNER JOIN LaboratorioADL.dbo.mae_centro c ON m.id_centro = c.id_centro
    INNER JOIN LaboratorioADL.dbo.mae_lugaranalisis l ON m.id_lugaranalisis = l.id_lugaranalisis
    INNER JOIN LaboratorioADL.dbo.mae_programa p ON m.id_programa = p.id_programa
    INNER JOIN PruebasInformatica.dbo.mae_tipomuestreosp tm ON m.id_tipomuestreosp = tm.id_tipomuestreosp
    WHERE m.id_programa IN (${programasSql})
      AND LTRIM(RTRIM(ISNULL(m.fecha_informe, ''))) <> ''
      AND TRY_CONVERT(date, LTRIM(RTRIM(m.fecha_informe)), 103) BETWEEN @xfecha_ini AND @xfecha_fin
      AND m.estado_caso IN ('FINAL', 'ENMIENDA-F')
      AND LEN(LTRIM(RTRIM(ISNULL(c.codigo_centro, '')))) BETWEEN 5 AND 6
      ${filtroSede}
      ${extraWhere};

    CREATE CLUSTERED INDEX ix_casos_base ON #casos_base (id_caso);
  `;
}

/**
 * 1. ISA — Contingencia ISA (Exporta_SIFA_Plantilla_ISAV + Exporta_SIFA_Plantilla_ISAV_sd_id + reglas VFP)
 */
export async function consultarPlantillaISA({ fechaDesde, fechaHasta, idLugaranalisis = 'ALL' }) {
  const pool = await getConnection();
  const req = pool.request();
  req.input('xfecha_ini', sql.Date, fechaDesde);
  req.input('xfecha_fin', sql.Date, fechaHasta);
  const filtroSede = buildSedeFilter(req, idLugaranalisis, 'm');

  const query = `
    ${buildCasosBaseSql({ programasSql: '5, 3, 4', filtroSede })}

    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.tipo_muestreo_sp AS tipo_muestreo,
      b.tipo_muestreo_sp AS conformacion_analisis,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      SUM(ISNULL(cp.tot_muestras, 0)) AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_isa, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.nombre_sernapesca, ''))) AS tecnica,
      LTRIM(RTRIM(ISNULL(t.nombre_sernapesca, ''))) AS variante_tecnica,
      ISNULL(bm.positivos, 0) AS resultado_positivo_isav,
      LTRIM(RTRIM(ISNULL(est1.mix, ''))) AS mix,
      ISNULL(bm.pol_npeces, 0) AS pol_npeces,
      ISNULL(bm.pol_npooles, 0) AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.nombre_tipomuestreosp,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.biologiamolecular_enc bm ON b.id_caso = bm.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON bm.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON bm.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.cisa_pool1 cp ON b.id_caso = cp.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON cp.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON cp.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.mae_estadio est1 ON b.id_estadio = est1.id_estadio
    WHERE b.id_programa = 5
      AND t.id_tecnica = 146
    GROUP BY
      b.n_informe, b.n_folio, b.fecha_muestreo, b.fecha_ingreso_muestra, b.fecha_informe,
      b.tipo_muestreo_sp, b.codigo_rna, esp.nombre_sernapesca, est.nombre_sernapesca,
      o.sernapesca_isa, t.nombre_sernapesca, bm.pol_npeces, bm.pol_npooles, b.estado_caso,
      b.sede, b.id_programa, b.nombre_tipomuestreosp, bm.positivos, b.id_estadio,
      est1.mix, b.id_empresaservicio

    UNION ALL

    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.tipo_muestreo_sp AS tipo_muestreo,
      b.tipo_muestreo_sp AS conformacion_analisis,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_isa, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.nombre_sernapesca, ''))) AS tecnica,
      LTRIM(RTRIM(ISNULL(t.nombre_sernapesca, ''))) AS variante_tecnica,
      ISNULL(bm.positivos, 0) AS resultado_positivo_isav,
      LTRIM(RTRIM(ISNULL(est1.mix, ''))) AS mix,
      ISNULL(bm.pol_npeces, 0) AS pol_npeces,
      ISNULL(bm.pol_npooles, 0) AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.nombre_tipomuestreosp,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.biologiamolecular_enc bm ON b.id_caso = bm.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON bm.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON bm.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_estadio est1 ON b.id_estadio = est1.id_estadio
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    WHERE b.id_programa IN (3, 4)
      AND t.id_tecnica = 146
    GROUP BY
      b.n_informe, b.n_folio, b.fecha_muestreo, b.fecha_ingreso_muestra, b.fecha_informe,
      b.tipo_muestreo_sp, b.codigo_rna, esp.nombre_sernapesca, est.nombre_sernapesca,
      o.sernapesca_isa, t.nombre_sernapesca, bm.pol_npeces, bm.pol_npooles, b.estado_caso,
      b.sede, b.id_programa, b.nombre_tipomuestreosp, bm.positivos, b.id_estadio,
      est1.mix, b.n_totalmuestras, b.id_empresaservicio;

    DROP TABLE #casos_base;
  `;

  const res = await req.query(query);
  const MOVIMIENTOS = new Set(['Traslado', 'Tralado Agua dulce', 'Tralado Agua mar', 'Trimestral y Traslado']);

  const filas = (res.recordset || []).map((r) => {
    let tipo_muestreo = r.tipo_muestreo;
    if (Number(r.id_programa) === 5) {
      tipo_muestreo = MOVIMIENTOS.has(trim(r.nombre_tipomuestreosp)) ? '4-Movimiento' : '10-Vigilancia oficial';
    } else if (Number(r.id_programa) === 3 || Number(r.id_programa) === 4) {
      tipo_muestreo = '11-Privado';
    }

    const conformacion_analisis = Number(r.pol_npeces) === 1 ? '70-INDIVIDUAL' : '69-POOL';
    const n_solicitud_sernapesca = trim(r.n_solicitud_sernapesca) || trim(r.n_informe);
    let resultado_positivo_isav = Number(r.resultado_positivo_isav || 0);
    if (resultado_positivo_isav > 0 && trim(r.mix) === 'S') {
      resultado_positivo_isav = 1234567890;
    }

    return {
      n_informe: trim(r.n_informe),
      n_solicitud_sernapesca,
      fecha_muestreo: trim(r.fecha_muestreo),
      fecha_ingreso_muestra: trim(r.fecha_ingreso_muestra),
      fecha_informe: trim(r.fecha_informe),
      tipo_muestreo,
      conformacion_analisis,
      codigo_rna: trim(r.codigo_rna),
      especie: trim(r.especie),
      etapa_desarrollo: trim(r.etapa_desarrollo),
      n_total_peces_muestreados: Number(r.n_total_peces_muestreados || 0),
      tipo_muestra: trim(r.tipo_muestra),
      tecnica: trim(r.tecnica),
      variante_tecnica: '24-Snow, 2006',
      resultado_positivo_isav,
      mix: trim(r.mix),
      pol_npeces: Number(r.pol_npeces || 0),
      pol_npooles: Number(r.pol_npooles || 0),
      estado_caso: trim(r.estado_caso),
      sede: trim(r.sede),
      id_programa: Number(r.id_programa),
      nombre_tipomuestreosp: trim(r.nombre_tipomuestreosp),
      id_empresaservicio: Number(r.id_empresaservicio),
    };
  });

  filas.sort((a, b) => {
    const da = parseFechaEs(a.fecha_informe);
    const db = parseFechaEs(b.fecha_informe);
    if (da !== db) return da.localeCompare(db);
    if (a.n_informe !== b.n_informe) return a.n_informe.localeCompare(b.n_informe);
    return a.tipo_muestra.localeCompare(b.tipo_muestra);
  });

  return normalizarSalidaSernapesca(filas);
}

/**
 * 2. Screening (Exporta_SIFA_Plantilla_SCR_todos + Exporta_SIFA_Plantilla_SCR_porcaso + reglas VFP)
 */
export async function consultarPlantillaScreening({ fechaDesde, fechaHasta, idLugaranalisis = 'ALL' }) {
  const pool = await getConnection();
  const req = pool.request();
  req.input('xfecha_ini', sql.Date, fechaDesde);
  req.input('xfecha_fin', sql.Date, fechaHasta);
  const filtroSede = buildSedeFilter(req, idLugaranalisis, 'm');

  const res = await req.query(`
    ${buildCasosBaseSql({
      programasSql: '2',
      filtroSede,
      extraWhere: "AND (m.scree_sd IS NULL OR LTRIM(RTRIM(m.scree_sd)) = '')",
    })}

    SELECT
      b.id_caso,
      b.n_informe,
      b.n_folio AS n_solicitud_muestreo,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      b.sc_ncrotaltot AS n_total_peces_muestreados,
      b.estado_caso,
      b.sexo,
      LTRIM(RTRIM(ISNULL(es.nombre_empresaservicios, ''))) AS empresa_facturar,
      LTRIM(RTRIM(ISNULL(emp.nombre_empresa, ''))) AS empresa_servicio,
      b.nombre_centro,
      b.sede,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN PruebasInformatica.dbo.mae_empresaservicios es ON b.id_empresaservicio = es.id_empresaservicio
    INNER JOIN LaboratorioADL.dbo.mae_empresa emp ON b.id_empresa = emp.id_empresa;

    SELECT
      bm.id_caso,
      bm.id_tecnica,
      LTRIM(RTRIM(ISNULL(t.sp_scree, ''))) AS sp_scree,
      ISNULL(bm.positivos, 0) AS positivos,
      LTRIM(RTRIM(ISNULL(o.sernapesca_scree, ''))) AS sernapesca_scree,
      b.sexo
    FROM LaboratorioADL.dbo.biologiamolecular_enc bm
    INNER JOIN #casos_base b ON bm.id_caso = b.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON bm.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON bm.id_organo = o.id_organo
    WHERE bm.id_tecnica IN (146, 56, 215, 960, 961, 962)
    ORDER BY bm.id_caso, bm.id_tecnica;

    DROP TABLE #casos_base;
  `);

  const casos = res.recordsets?.[0] || [];
  const porCasoMap = new Map();
  for (const d of res.recordsets?.[1] || []) {
    if (!porCasoMap.has(d.id_caso)) porCasoMap.set(d.id_caso, []);
    porCasoMap.get(d.id_caso).push(d);
  }

  const filas = casos.map((r) => {
    const nPeces = Number(r.n_total_peces_muestreados || 0);
    const out = {
      n_informe: trim(r.n_informe),
      n_solicitud_muestreo: trim(r.n_solicitud_muestreo),
      fecha_muestreo: trim(r.fecha_muestreo),
      fecha_ingreso_muestra: trim(r.fecha_ingreso_muestra),
      fecha_informe: trim(r.fecha_informe),
      codigo_rna: trim(r.codigo_rna),
      especie: trim(r.especie),
      n_total_peces_muestreados: nPeces,
      n_machos: 0,
      n_hembras: 0,
      isa_tipomuestra: '',
      isa_tecnica: '',
      isa_n_machos: 0,
      isa_n_hembras: 0,
      ipnv_tipomuestra: '',
      ipnv_tecnica: '',
      ipnv_n_machos: 0,
      ipnv_n_hembras: 0,
      bkd_tipomuestra: '',
      bkd_tecnica: '',
      bkd_n_machos: 0,
      bkd_n_hembras: 0,
      estado_caso: trim(r.estado_caso),
      sede: trim(r.sede),
      empresa_facturar: trim(r.empresa_facturar),
      empresa_servicio: trim(r.empresa_servicio),
      nombre_centro: trim(r.nombre_centro),
      id_empresaservicio: Number(r.id_empresaservicio),
      filtro_positivos: '',
    };

    for (const det of porCasoMap.get(r.id_caso) || []) {
      const idTec = Number(det.id_tecnica);
      const pos = Number(det.positivos || 0);
      const esMacho = trim(det.sexo) === 'Macho';
      if (idTec === 56 || idTec === 961) {
        out.ipnv_tecnica = trim(det.sp_scree);
        out.ipnv_tipomuestra = trim(det.sernapesca_scree);
        if (esMacho) out.ipnv_n_machos = pos;
        else out.ipnv_n_hembras = pos;
        if (pos > 0) out.filtro_positivos = 'S';
      } else if (idTec === 146 || idTec === 960) {
        out.isa_tecnica = trim(det.sp_scree);
        out.isa_tipomuestra = trim(det.sernapesca_scree);
        if (esMacho) out.isa_n_machos = pos;
        else out.isa_n_hembras = pos;
        if (pos > 0) out.filtro_positivos = 'S';
      } else if (idTec === 215 || idTec === 962) {
        out.bkd_tecnica = trim(det.sp_scree);
        out.bkd_tipomuestra = trim(det.sernapesca_scree);
        if (esMacho) out.bkd_n_machos = pos;
        else out.bkd_n_hembras = pos;
        if (pos > 0) out.filtro_positivos = 'S';
      }
      if (esMacho) out.n_machos = nPeces;
      else out.n_hembras = nPeces;
    }
    return out;
  });

  filas.sort((a, b) => {
    const da = parseFechaEs(a.fecha_informe);
    const db = parseFechaEs(b.fecha_informe);
    if (da !== db) return da.localeCompare(db);
    return a.n_informe.localeCompare(b.n_informe);
  });

  return normalizarSalidaSernapesca(filas);
}

/**
 * 3. PVA — Programa Vigilancia Activa (bm_pd, bm_EHNV, bm_IHNV, bm_VHSV, bm_lovoll, cc + reglas VFP)
 */
export async function consultarPlantillaPVA({ fechaDesde, fechaHasta, idLugaranalisis = 'ALL' }) {
  const pool = await getConnection();
  const req = pool.request();
  req.input('xfecha_ini', sql.Date, fechaDesde);
  req.input('xfecha_fin', sql.Date, fechaHasta);
  const filtroSede = buildSedeFilter(req, idLugaranalisis, 'm');

  const res = await req.query(`
    ${buildCasosBaseSql({ programasSql: '1', filtroSede })}

    SELECT
      b.id_caso,
      b.n_informe,
      b.muestreo_semestre AS muestreo_1_2,
      b.n_folio AS n_solicitud_muestreo,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(o.sernapesca_pva, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      SUM(ISNULL(pp.tot_muestras, 0)) AS n_total_peces_muestreados,
      bm.id_tecnica,
      ISNULL(bm.positivos, 0) AS positivos,
      b.estado_caso,
      b.id_programa,
      b.caso_derivado,
      b.id_empresaservicio,
      b.sede
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.biologiamolecular_enc bm ON b.id_caso = bm.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON bm.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.pva_pool1 pp ON b.id_caso = pp.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON pp.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON pp.id_estadio = est.id_estadio
    WHERE bm.id_tecnica IN (55, 139, 706, 57, 58, 285)
    GROUP BY
      b.id_caso, b.n_informe, b.muestreo_semestre, b.n_folio,
      b.fecha_muestreo, b.fecha_ingreso_muestra, b.fecha_informe, b.codigo_rna,
      o.sernapesca_pva, esp.nombre_sernapesca, est.nombre_sernapesca,
      bm.id_tecnica, bm.positivos, b.estado_caso, b.id_programa,
      b.caso_derivado, b.id_empresaservicio, b.sede;

    SELECT b.id_caso, lc.ihnv, lc.vhsv, lc.ehnv, lc.omv
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.pva_lineacelular lc ON b.id_caso = lc.id_caso
    GROUP BY b.id_caso, lc.ihnv, lc.vhsv, lc.ehnv, lc.omv;

    DROP TABLE #casos_base;
  `);

  const bmRows = res.recordsets?.[0] || [];
  const ccRows = res.recordsets?.[1] || [];

  const ccRevisarPorCaso = new Map();
  for (const c of ccRows) {
    const neg =
      trim(c.ihnv) === 'Negativo' &&
      trim(c.vhsv) === 'Negativo' &&
      trim(c.ehnv) === 'Negativo' &&
      trim(c.omv) === 'Negativo';
    if (!neg) ccRevisarPorCaso.set(c.id_caso, true);
    else if (!ccRevisarPorCaso.has(c.id_caso)) ccRevisarPorCaso.set(c.id_caso, false);
  }

  const mapMuestreo = (val) => {
    const ch = trim(val).slice(0, 1).toUpperCase();
    if (ch === 'P') return '1º Muestreo';
    if (ch === 'S') return '2º Muestreo';
    return 'REVISAR';
  };

  const mapFilas = new Map();
  for (const r of bmRows) {
    const key = `${r.n_informe}|${r.etapa_desarrollo}`;
    if (!mapFilas.has(key)) {
      const ccRev = ccRevisarPorCaso.get(r.id_caso) === true;
      mapFilas.set(key, {
        n_informe: trim(r.n_informe),
        muestreo_1_2: mapMuestreo(r.muestreo_1_2),
        n_solicitud_muestreo: trim(r.n_solicitud_muestreo),
        fecha_muestreo: trim(r.fecha_muestreo),
        fecha_ingreso_muestra: trim(r.fecha_ingreso_muestra),
        fecha_informe: trim(r.fecha_informe),
        codigo_rna: trim(r.codigo_rna),
        tipo_muestra: trim(r.tipo_muestra),
        especie: trim(r.especie),
        etapa_desarrollo: trim(r.etapa_desarrollo),
        n_total_peces_muestreados: Number(r.n_total_peces_muestreados || 0),
        tecnica_patogenos: '1-Cultivo Celular',
        variante_tecnica: '22-CHSE-214+BF 2',
        n_pos_ihn: ccRev ? 1 : 0,
        tecnica_pd: '16-RT_PCR Tiempo real',
        variante_pd: '21-Hodneland & Endresen (2006)',
        n_pos_pd: 0,
        tecnica_pcmv: '16-RT_PCR Tiempo real',
        variante_pcmv: '30-Lovoll,2010',
        n_pos_pcmv: 0,
        tecnica_ihnv: '16-RT_PCR Tiempo real',
        variante_ihnv: '41-Purcell et al, 2013',
        n_pos_ihnv: 0,
        tecnica_vhsv: '16-RT_PCR Tiempo real',
        variante_vhsv: '42-Jonstrup et al, 2013',
        n_pos_vhsv: 0,
        tecnica_ehnv: '16-RT_PCR Tiempo real',
        variante_ehnv: '43-Pallister et al, 2007',
        n_pos_ehnv: 0,
        estado_caso: trim(r.estado_caso),
        sede: trim(r.sede),
        id_programa: Number(r.id_programa),
        caso_derivado: trim(r.caso_derivado),
        id_empresaservicio: Number(r.id_empresaservicio),
      });
    }

    const row = mapFilas.get(key);
    const pos = Number(r.positivos || 0);
    const idTec = Number(r.id_tecnica);
    if (idTec === 55) row.n_pos_pd = pos;
    else if (idTec === 285) row.n_pos_pcmv = pos;
    else if (idTec === 57) row.n_pos_ihnv = pos;
    else if (idTec === 58) row.n_pos_vhsv = pos;
    else if (idTec === 139 || idTec === 706) row.n_pos_ehnv = pos;
  }

  const filas = [...mapFilas.values()];
  filas.sort((a, b) => {
    const da = parseFechaEs(a.fecha_informe);
    const db = parseFechaEs(b.fecha_informe);
    if (da !== db) return da.localeCompare(db);
    if (a.n_informe !== b.n_informe) return a.n_informe.localeCompare(b.n_informe);
    return a.tipo_muestra.localeCompare(b.tipo_muestra);
  });
  return normalizarSalidaSernapesca(filas);
}

/**
 * 4. PSEVC / SRS — Piscirickettsiosis (Exporta_SIFA_Plantilla_SRS + IFAT + Cultivo Especial + reglas VFP)
 */
export async function consultarPlantillaSRS({ fechaDesde, fechaHasta, idLugaranalisis = 'ALL' }) {
  const pool = await getConnection();
  const req = pool.request();
  req.input('xfecha_ini', sql.Date, fechaDesde);
  req.input('xfecha_fin', sql.Date, fechaHasta);
  const filtroSede = buildSedeFilter(req, idLugaranalisis, 'm');

  const res = await req.query(`
    ${buildCasosBaseSql({ programasSql: '10, 18, 3, 4', filtroSede })}

    -- RT-PCR SRS (214, 42, 605, 606)
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_srs, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.nombre_sernapesca, ''))) AS tecnica,
      ISNULL(bm.positivos, 0) AS resultado_positivo_srs,
      ISNULL(bm.pol_npeces, 0) AS pol_npeces,
      ISNULL(bm.pol_npooles, 0) AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      LTRIM(RTRIM(ISNULL(emp.nombre_empresa, ''))) AS nombre_empresa,
      b.nombre_centro,
      b.nombre_programa,
      b.caso_derivado,
      b.id_empresaservicio,
      'POOL' AS modo_conformacion
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.biologiamolecular_enc bm ON b.id_caso = bm.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON bm.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON bm.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_empresa emp ON b.id_empresa = emp.id_empresa
    WHERE t.id_tecnica IN (214, 42, 605, 606)
      AND o.id_organo NOT IN (233, 436, 437, 27)

    UNION ALL

    -- IFAT SRS (id_tecnica = 17)
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_srs, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.nombre_sernapesca, ''))) AS tecnica,
      SUM(ISNULL(mic.positivos, 0)) AS resultado_positivo_srs,
      1 AS pol_npeces,
      0 AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      LTRIM(RTRIM(ISNULL(emp.nombre_empresa, ''))) AS nombre_empresa,
      b.nombre_centro,
      b.nombre_programa,
      b.caso_derivado,
      b.id_empresaservicio,
      'INDIVIDUAL' AS modo_conformacion
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.microscopia mic ON b.id_caso = mic.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON mic.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON mic.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_empresa emp ON b.id_empresa = emp.id_empresa
    WHERE mic.id_tecnica = 17
    GROUP BY
      b.n_informe, b.n_folio, b.fecha_muestreo, b.fecha_ingreso_muestra, b.fecha_informe,
      b.codigo_rna, esp.nombre_sernapesca, est.nombre_sernapesca, b.n_totalmuestras,
      o.sernapesca_srs, t.nombre_sernapesca, b.estado_caso, b.sede, b.id_programa,
      emp.nombre_empresa, b.nombre_centro, b.nombre_programa, b.caso_derivado, b.id_empresaservicio

    UNION ALL

    -- Cultivo Especial SRS (id_tecnica = 25)
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_srs, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.nombre_sernapesca, ''))) AS tecnica,
      SUM(ISNULL(br.n_pos, 0)) AS resultado_positivo_srs,
      1 AS pol_npeces,
      0 AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      LTRIM(RTRIM(ISNULL(emp.nombre_empresa, ''))) AS nombre_empresa,
      b.nombre_centro,
      b.nombre_programa,
      b.caso_derivado,
      b.id_empresaservicio,
      'INDIVIDUAL' AS modo_conformacion
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.bacteriologia_resultado br ON b.id_caso = br.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON br.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON br.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_empresa emp ON b.id_empresa = emp.id_empresa
    WHERE br.id_tecnica = 25
    GROUP BY
      b.n_informe, b.n_folio, b.fecha_muestreo, b.fecha_ingreso_muestra, b.fecha_informe,
      b.codigo_rna, esp.nombre_sernapesca, est.nombre_sernapesca, b.n_totalmuestras,
      o.sernapesca_srs, t.nombre_sernapesca, b.estado_caso, b.sede, b.id_programa,
      emp.nombre_empresa, b.nombre_centro, b.nombre_programa, b.caso_derivado, b.id_empresaservicio;

    -- Validación de estadío contra srs_pool1 (consulta_srs_p3_v2_n_informe en lote)
    SELECT DISTINCT
      b.n_informe,
      LTRIM(RTRIM(ISNULL(es.nombre_sernapesca, ''))) AS estadio_srs
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.srs_pool1 s ON b.id_caso = s.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_estadio es ON s.id_estadio = es.id_estadio;

    DROP TABLE #casos_base;
  `);

  const estadiosSrsPorCaso = new Map();
  for (const row of res.recordsets?.[1] || []) {
    const k = trim(row.n_informe);
    if (!estadiosSrsPorCaso.has(k)) estadiosSrsPorCaso.set(k, new Set());
    estadiosSrsPorCaso.get(k).add(trim(row.estadio_srs));
  }

  const filas = (res.recordsets?.[0] || []).map((r) => {
    const tipo_muestreo = Number(r.id_programa) === 10 ? '10-Vigilancia oficial' : '11-Privado';
    const conformacion_analisis =
      r.modo_conformacion === 'INDIVIDUAL' || Number(r.pol_npeces) === 1 ? '70-INDIVIDUAL' : '69-POOL';
    const tecRaw = trim(r.tecnica);
    const casoDerivado = trim(r.caso_derivado);
    const tec = casoDerivado ? `REVISAR DERIVACIONES - ${tecRaw}` : tecRaw;
    let variante = '';
    if (tecRaw === '2-PCR Tiempo Real') variante = '38-Propio';
    else if (tecRaw === '20-Otros') variante = '33-Otra variante';
    else if (tecRaw === '4-IFAT') variante = '39-OIE';
    else if (tecRaw === '22-PCR') variante = 'REVISAR';

    const nInf = trim(r.n_informe);
    let etapa_desarrollo = trim(r.etapa_desarrollo);
    let marca2 = '';
    const estadiosPool = estadiosSrsPorCaso.get(nInf);
    if (estadiosPool && estadiosPool.size > 0) {
      const hayDiferencia = [...estadiosPool].some((e) => e !== etapa_desarrollo);
      if (hayDiferencia) {
        etapa_desarrollo = 'REVISAR ESTADÍO';
        marca2 = 'S';
      }
    }

    return {
      n_informe: nInf,
      n_solicitud_sernapesca: trim(r.n_solicitud_sernapesca) || nInf,
      fecha_muestreo: trim(r.fecha_muestreo),
      fecha_ingreso_muestra: trim(r.fecha_ingreso_muestra),
      fecha_informe: trim(r.fecha_informe),
      tipo_muestreo,
      conformacion_analisis,
      codigo_rna: trim(r.codigo_rna),
      especie: trim(r.especie),
      etapa_desarrollo,
      n_total_peces_muestreados: Number(r.n_total_peces_muestreados || 0),
      tipo_muestra: trim(r.tipo_muestra),
      tecnica: tec,
      variante,
      resultado_positivo_srs: Number(r.resultado_positivo_srs || 0),
      pol_npeces: Number(r.pol_npeces || 0),
      pol_npooles: Number(r.pol_npooles || 0),
      estado_caso: trim(r.estado_caso),
      sede: trim(r.sede),
      id_programa: Number(r.id_programa),
      nombre_programa: trim(r.nombre_programa),
      nombre_empresa: trim(r.nombre_empresa),
      nombre_centro: trim(r.nombre_centro),
      marca2,
      caso_derivado: casoDerivado,
      id_empresaservicio: Number(r.id_empresaservicio),
    };
  });

  filas.sort((a, b) => {
    const da = parseFechaEs(a.fecha_informe);
    const db = parseFechaEs(b.fecha_informe);
    if (da !== db) return da.localeCompare(db);
    return a.n_informe.localeCompare(b.n_informe);
  });
  return normalizarSalidaSernapesca(filas);
}

/**
 * 5. PVP — Programa Vigilancia Pasiva (nec, mic, bm, bac, cc, ccLC + reglas VFP)
 */
export async function consultarPlantillaPVP({ fechaDesde, fechaHasta, idLugaranalisis = 'ALL' }) {
  const pool = await getConnection();
  const req = pool.request();
  req.input('xfecha_ini', sql.Date, fechaDesde);
  req.input('xfecha_fin', sql.Date, fechaHasta);
  const filtroSede = buildSedeFilter(req, idLugaranalisis, 'm');

  const res = await req.query(`
    ${buildCasosBaseSql({ programasSql: '3, 4', filtroSede })}

    -- Necropsia Caligus (id_necroext_hallazgo = 156)
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      '11-Caligus sp.' AS agente,
      b.n_totalmuestras AS n_total_peces_muestreados,
      '17-Otros' AS tipo_muestra,
      '20-Otros' AS tecnica,
      ISNULL(ne.muestra, 0) AS resultado_positivo_pvp,
      0 AS pol_npeces,
      0 AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.caso_derivado,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.necropsia_externa ne ON b.id_caso = ne.id_caso
    WHERE ne.muestra > 0
      AND ne.id_necroext_hallazgo = 156

    UNION ALL

    -- Microscopía PVP
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      LTRIM(RTRIM(ISNULL(ag.agente_sp, ''))) AS agente,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_pvp, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.sp_pvp, ''))) AS tecnica,
      SUM(ISNULL(mic.positivos, 0)) AS resultado_positivo_pvp,
      0 AS pol_npeces,
      0 AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.caso_derivado,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.microscopia mic ON b.id_caso = mic.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON mic.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON mic.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_agente ag ON mic.id_agente = ag.id_agente
    WHERE LTRIM(RTRIM(ISNULL(ag.agente_sp, ''))) <> ''
    GROUP BY
      b.n_informe, b.n_folio, b.fecha_muestreo, b.fecha_ingreso_muestra, b.fecha_informe,
      b.codigo_rna, esp.nombre_sernapesca, est.nombre_sernapesca, ag.agente_sp,
      b.n_totalmuestras, o.sernapesca_pvp, t.sp_pvp, b.estado_caso,
      b.sede, b.id_programa, b.caso_derivado, b.id_empresaservicio
    HAVING SUM(ISNULL(mic.positivos, 0)) > 0

    UNION ALL

    -- Biología Molecular PVP
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      LTRIM(RTRIM(ISNULL(t.agente_pvp, ''))) AS agente,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_pvp, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.sp_pvp, ''))) AS tecnica,
      ISNULL(bm.positivos, 0) AS resultado_positivo_pvp,
      ISNULL(bm.pol_npeces, 0) AS pol_npeces,
      ISNULL(bm.pol_npooles, 0) AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.caso_derivado,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.biologiamolecular_enc bm ON b.id_caso = bm.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON bm.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON bm.id_organo = o.id_organo
    WHERE LTRIM(RTRIM(ISNULL(t.agente_pvp, ''))) <> ''
      AND ISNULL(bm.positivos, 0) > 0

    UNION ALL

    -- Bacteriología PVP
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      LTRIM(RTRIM(ISNULL(ag.agente_sp, ''))) AS agente,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_pvp, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.sp_pvp, ''))) AS tecnica,
      SUM(ISNULL(br.n_pos, 0)) AS resultado_positivo_pvp,
      0 AS pol_npeces,
      0 AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.caso_derivado,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.bacteriologia_resultado br ON b.id_caso = br.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON br.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON br.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_agente ag ON br.id_agente = ag.id_agente
    WHERE LTRIM(RTRIM(ISNULL(t.sp_pvp, ''))) <> ''
    GROUP BY
      b.n_informe, b.n_folio, b.fecha_muestreo, b.fecha_ingreso_muestra, b.fecha_informe,
      b.codigo_rna, esp.nombre_sernapesca, est.nombre_sernapesca, ag.agente_sp,
      b.n_totalmuestras, o.sernapesca_pvp, t.sp_pvp, b.estado_caso,
      b.sede, b.id_programa, b.caso_derivado, b.id_empresaservicio
    HAVING SUM(ISNULL(br.n_pos, 0)) > 0

    UNION ALL

    -- Cultivo celular PVP
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      LTRIM(RTRIM(ISNULL(ag.agente_sp, ''))) AS agente,
      b.n_totalmuestras AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_pvp, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.sp_pvp, ''))) AS tecnica,
      ISNULL(cc.positivos, 0) AS resultado_positivo_pvp,
      0 AS pol_npeces,
      0 AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.caso_derivado,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.cultivo_celular cc ON b.id_caso = cc.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON cc.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON cc.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_agente ag ON cc.id_agente = ag.id_agente
    WHERE ISNULL(cc.positivos, 0) > 0
      AND LTRIM(RTRIM(ISNULL(ag.agente_sp, ''))) <> ''

    UNION ALL

    -- Cultivo celular LC PVP (virologia_diagnostico + virologia_lineacelular)
    SELECT
      b.n_informe,
      b.n_folio AS n_solicitud_sernapesca,
      b.fecha_muestreo,
      b.fecha_ingreso_muestra,
      b.fecha_informe,
      b.codigo_rna,
      LTRIM(RTRIM(ISNULL(esp.nombre_sernapesca, ''))) AS especie,
      LTRIM(RTRIM(ISNULL(est.nombre_sernapesca, ''))) AS etapa_desarrollo,
      LTRIM(RTRIM(ISNULL(v.nombre_virus, ''))) AS agente,
      ISNULL(vl.pol_npooles, 0) AS n_total_peces_muestreados,
      LTRIM(RTRIM(ISNULL(o.sernapesca_pvp, ''))) AS tipo_muestra,
      LTRIM(RTRIM(ISNULL(t.sp_pvp, ''))) AS tecnica,
      ISNULL(vd.positivo, 0) AS resultado_positivo_pvp,
      0 AS pol_npeces,
      ISNULL(vl.pol_npooles, 0) AS pol_npooles,
      b.estado_caso,
      b.sede,
      b.id_programa,
      b.caso_derivado,
      b.id_empresaservicio
    FROM #casos_base b
    INNER JOIN LaboratorioADL.dbo.mae_especie esp ON b.id_especie = esp.id_especie
    INNER JOIN LaboratorioADL.dbo.mae_estadio est ON b.id_estadio = est.id_estadio
    INNER JOIN LaboratorioADL.dbo.virologia_diagnostico vd ON b.id_caso = vd.id_caso
    INNER JOIN LaboratorioADL.dbo.mae_tecnica t ON vd.id_tecnica = t.id_tecnica
    INNER JOIN LaboratorioADL.dbo.mae_organo o ON vd.id_organo = o.id_organo
    INNER JOIN LaboratorioADL.dbo.mae_virus v ON vd.id_virus = v.id_virus
    INNER JOIN LaboratorioADL.dbo.virologia_lineacelular vl
      ON vd.id_caso = vl.id_caso
     AND vd.id_tecnica = vl.id_tecnica
     AND vd.id_organo = vl.id_organo
     AND vd.id_pasaje = vl.id_pasaje
    WHERE ISNULL(vd.positivo, 0) > 0;

    DROP TABLE #casos_base;
  `);

  const filas = (res.recordset || []).map((r) => {
    const tot = Number(r.n_total_peces_muestreados || 0);
    let pos = Number(r.resultado_positivo_pvp || 0);
    if (pos > tot && tot > 0) pos = tot;
    return {
      n_informe: trim(r.n_informe),
      n_solicitud_sernapesca: trim(r.n_solicitud_sernapesca),
      fecha_muestreo: trim(r.fecha_muestreo),
      fecha_ingreso_muestra: trim(r.fecha_ingreso_muestra),
      fecha_informe: trim(r.fecha_informe),
      codigo_rna: trim(r.codigo_rna),
      especie: trim(r.especie) || 'REVISAR',
      etapa_desarrollo: trim(r.etapa_desarrollo) || 'REVISAR',
      agente: trim(r.agente),
      n_total_peces_muestreados: tot,
      tipo_muestra: trim(r.tipo_muestra),
      tecnica: trim(r.tecnica),
      resultado_positivo_pvp: pos,
      pol_npeces: Number(r.pol_npeces || 0),
      pol_npooles: Number(r.pol_npooles || 0),
      estado_caso: trim(r.estado_caso),
      sede: trim(r.sede),
      id_programa: Number(r.id_programa),
      caso_derivado: trim(r.caso_derivado),
      id_empresaservicio: Number(r.id_empresaservicio),
    };
  });

  filas.sort((a, b) => {
    const da = parseFechaEs(a.fecha_informe);
    const db = parseFechaEs(b.fecha_informe);
    if (da !== db) return da.localeCompare(db);
    return a.n_informe.localeCompare(b.n_informe);
  });
  return normalizarSalidaSernapesca(filas);
}
