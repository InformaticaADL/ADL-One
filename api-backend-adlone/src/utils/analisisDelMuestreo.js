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
