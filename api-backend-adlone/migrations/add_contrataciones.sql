-- Migration: add_contrataciones
-- Gestión de Calidad › Contrataciones: la ruta de ingreso y capacitación del personal, paso a paso.
--   mae_contratacion             un proceso por candidato: su cargo (área de la ruta), el paso en que va y su estado.
--   mae_contratacion_formulario  los formularios OI-FoGe-Rhu que se llenan en cada paso (datos en JSON, borrador o completo).
-- Se puede ejecutar más de una vez.
-- Después la mueve al esquema propio «rhu» add_esquema_rhu_contrataciones.sql (rhu.contratacion, rhu.contratacion_formulario);
-- si ya se movieron, esta migración no crea nada.

IF OBJECT_ID('mae_contratacion', 'U') IS NULL AND OBJECT_ID('rhu.contratacion', 'U') IS NULL
BEGIN
    CREATE TABLE mae_contratacion (
        id_contratacion     INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        id_area             VARCHAR(40)    NOT NULL,          -- cargo de la ruta (ej. gc-contrat-muestreador)
        nombre              NVARCHAR(150)  NOT NULL,          -- nombre del candidato
        rut                 VARCHAR(20)    NULL,
        correo              NVARCHAR(150)  NULL,
        paso_actual         INT            NOT NULL DEFAULT 1, -- 1 a 7
        ronda               INT            NOT NULL DEFAULT 1, -- sube cada vez que no aprueba y vuelve a reforzar (pasos 5 a 7)
        estado              VARCHAR(20)    NOT NULL DEFAULT 'EN_CURSO', -- EN_CURSO, PAUSADO, NO_CONTINUA, CAPACITADO, ANULADO
        id_usuario_crea     NUMERIC(10, 0) NULL,
        fecha_creacion      DATETIME       NOT NULL DEFAULT GETDATE(),
        fecha_modificacion  DATETIME       NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_contratacion_area ON mae_contratacion (id_area, estado);
END;
GO

IF OBJECT_ID('mae_contratacion_formulario', 'U') IS NULL AND OBJECT_ID('rhu.contratacion_formulario', 'U') IS NULL
BEGIN
    CREATE TABLE mae_contratacion_formulario (
        id_formulario       INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        id_contratacion     INT            NOT NULL REFERENCES mae_contratacion (id_contratacion),
        paso                INT            NOT NULL,
        codigo              VARCHAR(20)    NOT NULL,          -- ej. Rhu-43
        instancia           INT            NOT NULL DEFAULT 1, -- más de una (ej. una Rhu-05 por sesión o refuerzo)
        datos               NVARCHAR(MAX)  NULL,              -- lo que se llenó, en JSON
        estado              VARCHAR(20)    NOT NULL DEFAULT 'BORRADOR', -- BORRADOR, COMPLETO
        id_usuario          NUMERIC(10, 0) NULL,
        fecha_completado    DATETIME       NULL,
        fecha_modificacion  DATETIME       NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_contratacion_formulario UNIQUE (id_contratacion, codigo, instancia)
    );
END;
GO
