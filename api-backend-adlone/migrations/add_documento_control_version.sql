-- Migration: add_documento_control_version
-- Revisión documental · versiones de cada formato (mae_documento_control). Cuando Gestión de Calidad deja obsoleto un
-- formato, escribe una observación y sube el documento nuevo del mismo código: el anterior queda OBSOLETO (con la
-- observación, quién y cuándo) y el nuevo queda VIGENTE. Solo puede haber un VIGENTE por código.
--
-- Los archivos se guardan en disco (CALIDAD_DOCUMENTOS_PATH, por defecto api-backend-adlone/archivos/calidad/documentos),
-- fuera de /uploads, y se entregan solo por la API.
-- Requiere add_documentos_control.sql. Se puede ejecutar más de una vez.

IF OBJECT_ID('mae_documento_control_version', 'U') IS NULL
BEGIN
    CREATE TABLE mae_documento_control_version (
        id_version           INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        codigo               VARCHAR(20)    NOT NULL,                 -- OI-FoGe-22…
        version              NVARCHAR(20)   NOT NULL,                 -- "Versión 02"
        fecha_vigencia       DATE           NOT NULL,
        estado               VARCHAR(10)    NOT NULL CONSTRAINT CK_mae_documento_control_version_estado CHECK (estado IN ('VIGENTE', 'OBSOLETO')),
        ruta_archivo         NVARCHAR(400)  NULL,                     -- relativa a la carpeta de documentos; NULL = versión anterior sin archivo
        nombre_archivo       NVARCHAR(255)  NULL,
        tipo_archivo         VARCHAR(100)   NULL,
        tamano               INT            NULL,
        codigo_verificado    BIT            NOT NULL CONSTRAINT DF_mae_documento_control_version_verif DEFAULT 0,
        id_usuario_subida    NUMERIC(10, 0) NULL,
        fecha_subida         DATETIME       NOT NULL CONSTRAINT DF_mae_documento_control_version_subida DEFAULT GETDATE(),
        observacion_obsoleto NVARCHAR(500)  NULL,
        id_usuario_obsoleto  NUMERIC(10, 0) NULL,
        fecha_obsoleto       DATETIME       NULL,
        id_version_reemplazo INT            NULL                      -- la versión que la reemplazó
    );
    CREATE INDEX IX_mae_documento_control_version_codigo ON mae_documento_control_version (codigo, fecha_subida DESC);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_mae_documento_control_version_vigente' AND object_id = OBJECT_ID('mae_documento_control_version'))
    CREATE UNIQUE INDEX UX_mae_documento_control_version_vigente ON mae_documento_control_version (codigo) WHERE estado = 'VIGENTE';
GO
