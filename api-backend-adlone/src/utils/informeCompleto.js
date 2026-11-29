// «Informe completo» significa que los resultados de laboratorio están cargados. La base cierra el informe con solo la fecha de resultado, que la
// subida de terreno deja también en esos análisis: por eso aquí se exige además que ninguno esté sin valor. Se usa sobre el alias `a` (agenda).
export const SIN_LABORATORIO_PENDIENTE = `NOT EXISTS (SELECT 1 FROM App_Ma_Resultados r
    WHERE r.id_fichaingresoservicio = a.id_fichaingresoservicio AND r.frecuencia_correlativo = a.frecuencia_correlativo
      AND r.tipo_analisis = 'Laboratorio' AND ISNULL(r.estado, '') = '')`;
