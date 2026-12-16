-- Migration: add_equipo_prestamo_dias_por_tipo
-- Máximo de días de un préstamo temporal POR TIPO DE EQUIPO (por ejemplo, 3 días para los medidores y 5 para las baterías).
-- Los tipos sin máximo propio usan el máximo por defecto de cfg_equipo_prestamo.
--
--   cfg_equipo_prestamo_tipo   una fila por tipo: tipo_clave = tipo de equipo en mayúsculas y sin espacios de más.
--
-- Requiere add_equipo_prestamo.sql. Se ejecuta con un usuario que pueda crear tablas. Se puede ejecutar más de una vez.

IF OBJECT_ID('cfg_equipo_prestamo_tipo', 'U') IS NULL
BEGIN
    CREATE TABLE cfg_equipo_prestamo_tipo (
        tipo_clave         VARCHAR(50)    NOT NULL PRIMARY KEY,
        dias_maximo        INT            NOT NULL CONSTRAINT CK_cfg_equipo_prestamo_tipo_dias CHECK (dias_maximo BETWEEN 1 AND 60),
        id_usuario         NUMERIC(10, 0) NULL,
        fecha_modificacion DATETIME       NOT NULL CONSTRAINT DF_cfg_equipo_prestamo_tipo_mod DEFAULT GETDATE()
    );
END
GO
