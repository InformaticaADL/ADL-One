-- Migration: add_visible_muestreador_catalogo
-- «Visible para muestreadores» (mae_equipo.visible_muestreador) decide qué equipos puede elegir un muestreador en
-- ADL SAMPLING. Depende sólo del TIPO de equipo, así que se guarda una vez por tipo en el catálogo
-- (mae_equipo_catalogo, igual que la sigla o la modalidad de control) y la aplicación se la copia a cada equipo al
-- crearlo, al editarlo y al subir el Excel de actualización, que no trae esa columna. Nadie la marca a mano.
--
-- Esta migración NO modifica ningún equipo: sólo agrega la columna al catálogo y la rellena con lo que ya tienen
-- los equipos de cada tipo (que hoy es coherente: cada tipo está todo en S o todo en N).
-- Se puede ejecutar más de una vez.

IF COL_LENGTH('mae_equipo_catalogo', 'visible_muestreador') IS NULL
    ALTER TABLE mae_equipo_catalogo ADD visible_muestreador CHAR(1) NULL
        CONSTRAINT CK_mae_equipo_catalogo_visible CHECK (visible_muestreador IN ('S', 'N'));
GO

-- Dos tipos del catálogo no tienen sigla y por eso no se enlazaban con sus equipos (GPS y la Malla Surber).
UPDATE mae_equipo_catalogo SET sigla = 'GPS'
WHERE LTRIM(RTRIM(nombre)) = 'Sistema de Posicionamiento Global' AND (sigla IS NULL OR LTRIM(sigla) = '')
  AND NOT EXISTS (SELECT 1 FROM mae_equipo_catalogo x WHERE UPPER(LTRIM(RTRIM(x.sigla))) = 'GPS');
UPDATE mae_equipo_catalogo SET sigla = 'MSU'
WHERE LTRIM(RTRIM(nombre)) IN ('Malla Surver', 'Malla Surber') AND (sigla IS NULL OR LTRIM(sigla) = '')
  AND NOT EXISTS (SELECT 1 FROM mae_equipo_catalogo x WHERE UPPER(LTRIM(RTRIM(x.sigla))) = 'MSU');

-- 1) Por sigla: lo que tienen hoy los equipos de esa sigla, si todos coinciden.
UPDATE c SET visible_muestreador = v.vis
FROM mae_equipo_catalogo c
CROSS APPLY (
    SELECT CASE WHEN SUM(CASE WHEN e.visible_muestreador = 'S' THEN 1 ELSE 0 END) > 0
                 AND SUM(CASE WHEN e.visible_muestreador = 'N' THEN 1 ELSE 0 END) = 0 THEN 'S'
                WHEN SUM(CASE WHEN e.visible_muestreador = 'N' THEN 1 ELSE 0 END) > 0
                 AND SUM(CASE WHEN e.visible_muestreador = 'S' THEN 1 ELSE 0 END) = 0 THEN 'N' END AS vis
    FROM mae_equipo e
    WHERE UPPER(LTRIM(RTRIM(e.sigla))) = UPPER(LTRIM(RTRIM(c.sigla)))
       OR UPPER(LEFT(e.codigo, CHARINDEX('.', e.codigo + '.') - 1)) = UPPER(LTRIM(RTRIM(c.sigla)))
) v
WHERE c.visible_muestreador IS NULL AND v.vis IS NOT NULL AND LTRIM(RTRIM(ISNULL(c.sigla, ''))) <> '';

-- 2) Por tipo, para los que no quedaron resueltos por sigla.
UPDATE c SET visible_muestreador = v.vis
FROM mae_equipo_catalogo c
CROSS APPLY (
    SELECT CASE WHEN SUM(CASE WHEN e.visible_muestreador = 'S' THEN 1 ELSE 0 END) > 0
                 AND SUM(CASE WHEN e.visible_muestreador = 'N' THEN 1 ELSE 0 END) = 0 THEN 'S'
                WHEN SUM(CASE WHEN e.visible_muestreador = 'N' THEN 1 ELSE 0 END) > 0
                 AND SUM(CASE WHEN e.visible_muestreador = 'S' THEN 1 ELSE 0 END) = 0 THEN 'N' END AS vis
    FROM mae_equipo e
    WHERE UPPER(LTRIM(RTRIM(e.tipoequipo))) = UPPER(LTRIM(RTRIM(c.tipo_equipo)))
) v
WHERE c.visible_muestreador IS NULL AND v.vis IS NOT NULL;

-- 3) Molinete y pozómetro: miden en terreno, así que su tipo es visible. Sus equipos quedaron en N porque están
--    inactivos; si se reactivan, al guardarlos toman la S de su tipo.
UPDATE mae_equipo_catalogo SET visible_muestreador = 'S'
WHERE UPPER(LTRIM(RTRIM(sigla))) IN ('MOL', 'POZ');

-- 4) Lo que siga sin definir (p. ej. el PC de informática) no lo ve el muestreador.
UPDATE mae_equipo_catalogo SET visible_muestreador = 'N' WHERE visible_muestreador IS NULL;

SELECT LTRIM(RTRIM(tipo_equipo)) AS tipo, sigla, nombre, visible_muestreador
FROM mae_equipo_catalogo ORDER BY visible_muestreador DESC, tipo_equipo, sigla;
