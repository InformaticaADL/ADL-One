-- Migration: add_rhu_contratacion_documento
-- Documentos firmados (PDF o escaneo) de cada formulario Rhu de un proceso de contratación.
-- El archivo vive en una carpeta por proceso, ordenada por paso (no en la base ni en /uploads, que es público):
--   archivos/rhu/contrataciones/000123/01-entrevista/Rhu-43.pdf
--                                     /06-capacitacion/ronda-1/Rhu-05.pdf
--                                     /11-monitoreo/anio-1/Rhu-35.pdf
-- La carpeta lleva el número del proceso, no el nombre ni el RUT (datos personales). Nada se sobrescribe: un documento
-- vuelto a subir es una versión nueva (Rhu-05_v2.pdf) y la anterior queda de historial.
-- Requiere add_esquema_rhu_contrataciones.sql. Se ejecuta con un usuario que pueda crear tablas. Se puede ejecutar más de una vez.

IF OBJECT_ID('rhu.contratacion_documento', 'U') IS NULL
BEGIN
    CREATE TABLE rhu.contratacion_documento (
        id_documento        INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        id_contratacion     INT            NOT NULL REFERENCES rhu.contratacion (id_contratacion),
        paso                INT            NOT NULL,          -- 1 a 11
        codigo              VARCHAR(20)    NOT NULL,          -- ej. Rhu-05
        instancia           INT            NOT NULL DEFAULT 1, -- ronda (pasos 4 a 10) o año de monitoreo (paso 11)
        version             INT            NOT NULL DEFAULT 1, -- sube cada vez que se vuelve a subir el mismo documento
        ruta                NVARCHAR(400)  NOT NULL,          -- relativa a archivos/rhu (ej. contrataciones/000123/01-entrevista/Rhu-43.pdf)
        nombre_original     NVARCHAR(255)  NULL,              -- nombre del archivo como se subió
        tipo_mime           VARCHAR(100)   NOT NULL,
        tamano              BIGINT         NOT NULL,
        id_usuario          NUMERIC(10, 0) NULL,              -- quién lo subió
        fecha_subida        DATETIME       NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_contratacion_documento UNIQUE (id_contratacion, paso, codigo, instancia, version)
    );
    CREATE INDEX IX_contratacion_documento_codigo ON rhu.contratacion_documento (codigo);
END;
GO
