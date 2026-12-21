-- Competencias de los muestreadores (mae_competencia): deja activas solo las 13 definidas por Gestión de Calidad el 18/12/2026.
-- Se puede ejecutar más de una vez.
--  * Las que son la misma competencia con otro nombre se renombran: sus asignaciones, historial y documentos se conservan.
--  * Las que ya no van se desactivan (activo = 'N'), no se borran: las asignaciones antiguas quedan como registro.
--  * Las nuevas se agregan. El orden queda el de la lista.
-- Nombres anteriores (para revertir): 1 «Muestreo y medición Agua Residual», 2 «Muestreo y medición Agua Superficial»,
-- 4 «Muestreo y medición Agua de mar», 5 «Muestreo y medición Agua Potable», 7 «Uso y manejo de Software Flowlink»,
-- 8 «Uso y manejo equipos muestreadores automáticos», 9 «Llenado de formularios y registros del OI».
-- Se desactivan: «Muestreo y medición Agua Subterránea», «Uso y manejo de equipos portátiles (...)», «Muestreo compuesto», «Muestreo puntual».
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @lista TABLE (orden INT PRIMARY KEY, nombre NVARCHAR(200) NOT NULL, anterior NVARCHAR(200) NULL);
INSERT INTO @lista (orden, nombre, anterior) VALUES
 (1,  N'Muestreo y medición de Agua Residual (OI-PoMa-02)', N'Muestreo y medición Agua Residual'),
 (2,  N'Muestreo y medición de Agua Superficial (OI-PoMa-03)', N'Muestreo y medición Agua Superficial'),
 (3,  N'Muestreo y medición de Agua de Mar (OI-PoMa-04)', N'Muestreo y medición Agua de mar'),
 (4,  N'Muestreo y medición de Agua Potable (OI-PoMa-08)', N'Muestreo y medición Agua Potable'),
 (5,  N'Muestreo de Agua de Mar – ASC (OI-PoMa-09)', NULL),
 (6,  N'Muestreo y medición PTAS (OI-InMa-31)', NULL),
 (7,  N'Medición de parámetros en terreno / in situ (OI-PoMa-05)', NULL),
 (8,  N'Preservación, transporte y manejo de muestras (OI-PoMa-06)', NULL),
 (9,  N'Muestreo y medición de Seguimientos Ambientales', NULL),
 (10, N'Muestreo de Lodos', NULL),
 (11, N'Uso, manejo y programación de equipos muestreadores automáticos (ISCO 6712)', N'Uso y manejo equipos muestreadores automáticos'),
 (12, N'Descarga y reporte de datos desde software Flowlink', N'Uso y manejo de Software Flowlink'),
 (13, N'Llenado, registro y emisión de documentos asociados al proceso de monitoreo', N'Llenado de formularios y registros del OI');

-- 1) Renombrar las que ya existían con el nombre anterior (si todavía no existe una con el nombre nuevo).
UPDATE c SET c.nombre_competencia = l.nombre
FROM mae_competencia c
JOIN @lista l ON l.anterior IS NOT NULL AND LOWER(LTRIM(RTRIM(c.nombre_competencia))) = LOWER(l.anterior)
WHERE NOT EXISTS (SELECT 1 FROM mae_competencia x WHERE LOWER(LTRIM(RTRIM(x.nombre_competencia))) = LOWER(l.nombre));

-- 2) Agregar las que faltan.
INSERT INTO mae_competencia (nombre_competencia, descripcion, orden)
SELECT l.nombre, NULL, l.orden FROM @lista l
WHERE NOT EXISTS (SELECT 1 FROM mae_competencia x WHERE LOWER(LTRIM(RTRIM(x.nombre_competencia))) = LOWER(l.nombre));

-- 3) Activas y en el orden de la lista.
UPDATE c SET c.activo = 'S', c.orden = l.orden
FROM mae_competencia c JOIN @lista l ON LOWER(LTRIM(RTRIM(c.nombre_competencia))) = LOWER(l.nombre);

-- 4) Desactivar todas las demás.
UPDATE mae_competencia SET activo = 'N'
WHERE activo = 'S' AND LOWER(LTRIM(RTRIM(nombre_competencia))) NOT IN (SELECT LOWER(nombre) FROM @lista);

COMMIT TRANSACTION;
