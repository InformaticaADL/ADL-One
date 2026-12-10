// Los análisis de un muestreo (App_Ma_Resultados) se copian de la ficha al asignarlo. Un análisis quitado de la ficha queda en ella con
// activo = 0, así que solo se copian los vigentes; y si el muestreo ya tenía una copia anterior, se quita lo que sobra.

const TABLAS = { det: 'App_Ma_FichaIngresoServicio_DET', res: 'App_Ma_Resultados', agenda: 'App_Ma_Agenda_MUESTREOS' };

/** Parámetro: @idFicha. */
export const sqlAnalisisVigentes = ({ det } = TABLAS) =>
    `SELECT * FROM ${det} WHERE id_fichaingresoservicio = @idFicha AND activo = 1 ORDER BY item`;

/**
 * Filas de un muestreo que ya no corresponden a la ficha (análisis quitados o copias en una posición antigua). Solo las que no tienen
 * resultado, y nunca en un muestreo ejecutado, empezado en terreno o con caso de laboratorio.
 * Parámetros: @idFicha, @correlativo, @idAgenda.
 */
export const sqlQuitarSobrantes = ({ det, res, agenda } = TABLAS) => `
    DELETE r FROM ${res} r
    WHERE r.id_fichaingresoservicio = @idFicha AND r.frecuencia_correlativo = @correlativo
      AND ISNULL(r.estado, '') = '' AND ISNULL(r.cumplimiento, '') = ''
      AND EXISTS (SELECT 1 FROM ${det} d WHERE d.id_fichaingresoservicio = @idFicha AND d.id_referenciaanalisis = r.id_referenciaanalisis)
      AND NOT EXISTS (SELECT 1 FROM ${det} v WHERE v.id_fichaingresoservicio = @idFicha AND v.activo = 1 AND v.item = r.item)
      AND NOT EXISTS (SELECT 1 FROM ${agenda} a WHERE a.id_agendamam = @idAgenda
            AND (a.id_estadomuestreo = 3 OR a.instalacion_completado IN ('S', 'SI', '1') OR a.retiro_completado IN ('S', 'SI', '1')
                 OR a.realizado_por_gem IN ('S', 'SI', '1') OR LTRIM(RTRIM(ISNULL(a.caso_adlab, ''))) <> ''))`;

// ── Editar los análisis de una ficha que ya tiene muestreos hechos ────────────────────────────────────────────────────────────────
// Comercial puede cambiar los análisis aunque algún muestreo ya se haya ejecutado. El cambio vale SOLO para los muestreos que aún no empiezan;
// los ejecutados (o empezados, con documentos enviados o con caso de laboratorio) quedan exactamente como están.

const marcado = (v) => v === true || v === 1 || ['S', 'SI', 'SÍ', '1', 'TRUE'].includes(String(v ?? '').trim().toUpperCase());

/**
 * ¿Este muestreo todavía no empezó, o sea que se puede ajustar a los análisis nuevos de la ficha? `a` es una fila de App_Ma_Agenda_MUESTREOS.
 * Mismo criterio que usa la regla de «ficha ya ejecutada» (ficha.service._exigirSinEjecucion), dicho al revés.
 */
export function muestreoSinEmpezar(a) {
    if (String(a.estado_caso || '').toUpperCase().includes('CANCELAD')) return false;
    if (String(a.estado_caso || '').toUpperCase().includes('REALIZADO')) return false;
    if (Number(a.id_estadomuestreo) === 3 || marcado(a.realizado_por_gem)) return false;
    if (marcado(a.instalacion_completado) || marcado(a.retiro_completado)) return false;
    if (marcado(a.foma_enviado) || marcado(a.cadena_enviada)) return false;
    if (String(a.caso_adlab || '').trim()) return false;
    return true;
}

/** Un muestreo ya asignado tiene una copia de los análisis (App_Ma_Resultados) bajo su correlativo; uno «por asignar» todavía no. */
export const tieneCopiaDeAnalisis = (a) => {
    const c = String(a.frecuencia_correlativo || '').trim();
    return c !== '' && c.toLowerCase() !== 'porasignar';
};

/** Parámetro: @idFicha. Muestreos de la ficha con lo necesario para decidir si se ajustan. */
export const sqlMuestreosDeLaFicha = ({ agenda } = TABLAS) => `
    SELECT id_agendamam, frecuencia_correlativo, id_muestreador, id_estadomuestreo, estado_caso, realizado_por_gem, instalacion_completado,
           retiro_completado, foma_enviado, cadena_enviada, caso_adlab
    FROM ${agenda} WHERE id_fichaingresoservicio = @idFicha ORDER BY id_agendamam`;

/**
 * Quita de la copia de un muestreo que no empezó los análisis sin resultado (los que la ficha ya no pide y los que cambian de posición); después se
 * vuelven a insertar los vigentes con sqlInsertarVigentes. Parámetros: @idFicha, @correlativo.
 */
export const sqlBorrarCopiaSinResultado = ({ res } = TABLAS) => `
    DELETE FROM ${res}
    WHERE id_fichaingresoservicio = @idFicha AND frecuencia_correlativo = @correlativo
      AND ISNULL(estado, '') = '' AND ISNULL(cumplimiento, '') = ''`;

/** Copia a un muestreo los análisis vigentes de la ficha que aún no tenga (por posición). Parámetros: @idFicha, @correlativo, @idMuestreador. */
export const sqlInsertarVigentes = ({ det, res } = TABLAS) => `
    INSERT INTO ${res}(
        id_fichaingresoservicio, frecuencia_correlativo, id_muestreador,
        id_tecnica, id_normativa, id_normativareferencia, id_referenciaanalisis,
        limitemax_d, limitemax_h, llevaerror, error_min, error_max,
        tipo_analisis, uf_individual, estado, cumplimiento, cumplimiento_app,
        item, id_laboratorioensayo, id_tipoentrega, id_transporte,
        transporte_orden, resultado_fecha, resultado_hora, llevatraduccion,
        traduccion_0, traduccion_1
    )
    SELECT d.id_fichaingresoservicio, @correlativo, @idMuestreador,
        d.id_tecnica, d.id_normativa, d.id_normativareferencia, d.id_referenciaanalisis,
        d.limitemax_d, d.limitemax_h, d.llevaerror, d.error_min, d.error_max,
        d.tipo_analisis, d.uf_individual, d.estado, d.cumplimiento, d.cumplimiento_app,
        d.item, d.id_laboratorioensayo, d.id_tipoentrega, d.id_transporte,
        d.transporte_orden, d.resultado_fecha, d.resultado_hora, d.llevatraduccion,
        d.traduccion_0, d.traduccion_1
    FROM ${det} d
    WHERE d.id_fichaingresoservicio = @idFicha AND d.activo = 1
      AND NOT EXISTS (SELECT 1 FROM ${res} r WHERE r.id_fichaingresoservicio = @idFicha AND r.frecuencia_correlativo = @correlativo AND r.item = d.item)`;
