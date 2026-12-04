-- V°B° de Gestión de Calidad en las verificaciones.
--
-- Regla: si Gestión de Calidad firma la ficha, esa firma ES su V°B° (Puesta en Marcha, Verificación de Caudal). Si no
-- la firma, la revisa con «Dar V°B.» o «Rechazar» (Verificación de Temperatura: firma el muestreador).
--
--   Verificación de Temperatura (OI-FoGe-39): el muestreador firma → PENDIENTE_VOBO → Calidad da el V°B. (recién ahí
--   se aplica al equipo y queda FIRMADA) o la rechaza con motivo (RECHAZADA) y se crea una ficha nueva en borrador
--   con lo mismo, para corregirla.
--   Verificación de Caudal (OI-FoGe-30): Calidad da el V°B. firmando, como hoy, o la rechaza con motivo (RECHAZADA) y
--   se crea una nueva en borrador.
--
-- Una ficha rechazada no cuenta para «una ficha por equipo y periodo». Tabla, índice y permiso (DDL + DML).
-- Se puede ejecutar más de una vez.

SET XACT_ABORT ON;

-- ── Verificación de Temperatura ──────────────────────────────────────────────
IF COL_LENGTH('mae_verificacion_temperatura', 'id_usuario_vobo') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD id_usuario_vobo NUMERIC(10, 0) NULL;
IF COL_LENGTH('mae_verificacion_temperatura', 'nombre_vobo') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD nombre_vobo NVARCHAR(150) NULL;
IF COL_LENGTH('mae_verificacion_temperatura', 'fecha_vobo') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD fecha_vobo DATETIME NULL;
IF COL_LENGTH('mae_verificacion_temperatura', 'motivo_rechazo') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD motivo_rechazo NVARCHAR(1000) NULL;
IF COL_LENGTH('mae_verificacion_temperatura', 'id_usuario_rechazo') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD id_usuario_rechazo NUMERIC(10, 0) NULL;
IF COL_LENGTH('mae_verificacion_temperatura', 'nombre_rechazo') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD nombre_rechazo NVARCHAR(150) NULL;
IF COL_LENGTH('mae_verificacion_temperatura', 'fecha_rechazo') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD fecha_rechazo DATETIME NULL;
-- La ficha nueva apunta a la rechazada que reemplaza.
IF COL_LENGTH('mae_verificacion_temperatura', 'id_verificacion_origen') IS NULL
    ALTER TABLE mae_verificacion_temperatura ADD id_verificacion_origen INT NULL;
GO

-- Una ficha por equipo y periodo, sin contar anuladas ni rechazadas.
-- (Un índice filtrado no admite NOT IN: va con dos <>.)
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_mae_verif_temp_equipo_periodo' AND object_id = OBJECT_ID('mae_verificacion_temperatura'))
    DROP INDEX UX_mae_verif_temp_equipo_periodo ON mae_verificacion_temperatura;
CREATE UNIQUE INDEX UX_mae_verif_temp_equipo_periodo
    ON mae_verificacion_temperatura (id_equipo, periodo)
    WHERE estado <> 'ANULADA' AND estado <> 'RECHAZADA';
GO

-- ── Verificación de Caudal ───────────────────────────────────────────────────
IF COL_LENGTH('mae_verificacion_caudal', 'motivo_rechazo') IS NULL
    ALTER TABLE mae_verificacion_caudal ADD motivo_rechazo NVARCHAR(1000) NULL;
IF COL_LENGTH('mae_verificacion_caudal', 'id_usuario_rechazo') IS NULL
    ALTER TABLE mae_verificacion_caudal ADD id_usuario_rechazo NUMERIC(10, 0) NULL;
IF COL_LENGTH('mae_verificacion_caudal', 'nombre_rechazo') IS NULL
    ALTER TABLE mae_verificacion_caudal ADD nombre_rechazo NVARCHAR(150) NULL;
IF COL_LENGTH('mae_verificacion_caudal', 'fecha_rechazo') IS NULL
    ALTER TABLE mae_verificacion_caudal ADD fecha_rechazo DATETIME NULL;
IF COL_LENGTH('mae_verificacion_caudal', 'id_verificacion_origen') IS NULL
    ALTER TABLE mae_verificacion_caudal ADD id_verificacion_origen INT NULL;
GO

-- ── Permiso: V°B° de la verificación de temperatura ──────────────────────────
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF NOT EXISTS (SELECT 1 FROM mae_permiso WHERE codigo = 'GC_VERIF_TEMP_VOBO')
    INSERT INTO mae_permiso (codigo, nombre, modulo, submodulo, tipo, orden, habilitado)
    VALUES ('GC_VERIF_TEMP_VOBO', N'Verificación de Temperatura: dar el V°B° o rechazar (Gestión de Calidad)',
            N'Gestión de Calidad', N'Medio Ambiente', 'ACCION', 102, 1);

INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT r.id_rol, p.id_permiso
FROM mae_rol r CROSS JOIN mae_permiso p
WHERE p.codigo = 'GC_VERIF_TEMP_VOBO'
  AND r.nombre_rol IN (N'Área Gestión de Calidad', N'Área Gestión de Calidad MAM', N'Área Informática')
  AND NOT EXISTS (SELECT 1 FROM rel_rol_permiso x WHERE x.id_rol = r.id_rol AND x.id_permiso = p.id_permiso);

-- Sesiones renovadas para tomar el permiso.
UPDATE u SET permisos_version = ISNULL(u.permisos_version, 0) + 1
FROM mae_usuario u
WHERE EXISTS (SELECT 1 FROM rel_usuario_rol ur JOIN mae_rol r ON r.id_rol = ur.id_rol
              WHERE ur.id_usuario = u.id_usuario
                AND r.nombre_rol IN (N'Área Gestión de Calidad', N'Área Gestión de Calidad MAM', N'Área Informática'));

COMMIT TRANSACTION;

SELECT r.nombre_rol FROM rel_rol_permiso rp
JOIN mae_rol r ON r.id_rol = rp.id_rol JOIN mae_permiso p ON p.id_permiso = rp.id_permiso
WHERE p.codigo = 'GC_VERIF_TEMP_VOBO';
