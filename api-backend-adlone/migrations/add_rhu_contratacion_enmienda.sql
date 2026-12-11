-- Migration: add_rhu_contratacion_enmienda
-- Enmiendas de los formularios Rhu ya completados de un proceso de contratación.
--
-- Un formulario completo queda en solo lectura. Si tiene un error, SOLO Gestión de Calidad (roles de Gestión de Calidad;
-- Informática también, por soporte) puede corregirlo con «Enmendar», escribiendo una observación OBLIGATORIA con el motivo.
-- El formulario se actualiza (sigue COMPLETO, con su fecha de completado original) y aquí queda el registro de cada
-- enmienda: quién, cuándo, por qué, qué campos cambió y cómo estaba antes.
--
--   datos_anteriores: el formulario completo tal como estaba antes de la enmienda (JSON). Los campos confidenciales van
--                     cifrados, igual que en rhu.contratacion_formulario.datos.
--   campos:           las claves de los campos que cambiaron, separadas por coma (ej. "rut,fecha_entrega").
--
-- Al eliminar un proceso (solo Informática), sus enmiendas se eliminan con él, como sus formularios y documentos.
-- Requiere add_esquema_rhu_contrataciones.sql. Se ejecuta con un usuario que pueda crear tablas. Se puede ejecutar más de una vez.

IF OBJECT_ID('rhu.contratacion_enmienda', 'U') IS NULL
BEGIN
    CREATE TABLE rhu.contratacion_enmienda (
        id_enmienda         INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        id_contratacion     INT            NOT NULL REFERENCES rhu.contratacion (id_contratacion),
        id_formulario       INT            NOT NULL REFERENCES rhu.contratacion_formulario (id_formulario),
        paso                INT            NOT NULL,          -- 1 a 11 (copia, para leer el historial sin unir tablas)
        codigo              VARCHAR(20)    NOT NULL,          -- ej. Rhu-16
        instancia           INT            NOT NULL DEFAULT 1, -- ronda (pasos 4 a 10) o año de monitoreo (paso 11)
        motivo              NVARCHAR(1000) NOT NULL,          -- observación obligatoria: por qué se enmendó
        campos              NVARCHAR(1000) NOT NULL,          -- claves de los campos que cambiaron
        datos_anteriores    NVARCHAR(MAX)  NOT NULL,          -- el formulario antes de la enmienda (confidenciales cifrados)
        id_usuario          NUMERIC(10, 0) NOT NULL,          -- quién enmendó
        fecha_enmienda      DATETIME       NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_contratacion_enmienda_proceso ON rhu.contratacion_enmienda (id_contratacion, id_formulario);
END;
GO
