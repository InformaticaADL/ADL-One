-- Deshabilita (no borra) cinco competencias que no se usan, para que no aparezcan (2026-12-24):
--   Muestreo y medición de Seguimientos Ambientales · Muestreo de Lodos ·
--   Uso, manejo y programación de equipos muestreadores automáticos (ISCO 6712) ·
--   Descarga y reporte de datos desde software Flowlink ·
--   Llenado, registro y emisión de documentos asociados al proceso de monitoreo
-- Se buscan por nombre (los ids pueden variar entre bases). Quedan en el maestro con activo = 'N': sus asignaciones,
-- ciclos, historial y documentos, si los hay, se conservan. Para volver a mostrarlas: activo = 'S'.
-- Se puede ejecutar más de una vez.
-- Ojo: 2026-12-18-competencias-muestreador.sql las vuelve a activar; no volver a ejecutarla.
SET XACT_ABORT ON;

UPDATE mae_competencia SET activo = 'N'
WHERE nombre_competencia IN (
    N'Muestreo y medición de Seguimientos Ambientales',
    N'Muestreo de Lodos',
    N'Uso, manejo y programación de equipos muestreadores automáticos (ISCO 6712)',
    N'Descarga y reporte de datos desde software Flowlink',
    N'Llenado, registro y emisión de documentos asociados al proceso de monitoreo');

SELECT id_competencia, nombre_competencia, activo FROM mae_competencia
WHERE nombre_competencia IN (
    N'Muestreo y medición de Seguimientos Ambientales',
    N'Muestreo de Lodos',
    N'Uso, manejo y programación de equipos muestreadores automáticos (ISCO 6712)',
    N'Descarga y reporte de datos desde software Flowlink',
    N'Llenado, registro y emisión de documentos asociados al proceso de monitoreo');
