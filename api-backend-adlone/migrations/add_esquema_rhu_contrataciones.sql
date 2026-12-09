-- Migration: add_esquema_rhu_contrataciones
-- Apartado propio para contrataciones, capacitaciones y competencias del personal (formularios OI-FoGe-Rhu): el esquema
-- «rhu», separado de lo demás (equipos, fichas de Medio Ambiente, etc., que siguen en dbo).
--
--   rhu.contratacion             un proceso por candidato: su cargo, el paso en que va (1 a 11), ronda, año de monitoreo y estado.
--   rhu.contratacion_formulario  los formularios Rhu que se llenan en cada paso (datos en JSON, borrador o completo).
--
-- Si ya existen dbo.mae_contratacion y dbo.mae_contratacion_formulario (migración add_contrataciones.sql), se MUEVEN al esquema
-- rhu con ALTER SCHEMA ... TRANSFER y se renombran: conservan sus datos, su identidad, sus índices y la llave entre ellas.
-- No se copia ni se borra nada. Si no existen, se crean directamente en rhu.
--
-- Incluye los cambios de la ruta de 11 pasos (reemplaza a alter_contrataciones_ruta_11_pasos.sql, que no se usa):
--   · ciclo: año de monitoreo en que va (paso 11).
--   · el registro único de un formulario incluye el paso: un mismo formulario puede ir en dos pasos
--     (ej. Rhu-35 en la evaluación por supervisión, paso 8, y en el monitoreo anual, paso 11).
--
-- Se ejecuta con un usuario que pueda crear esquemas y tablas (no con adlone_app). Se puede ejecutar más de una vez.
-- Las competencias de muestreadores (mae_competencia, mae_muestreador_competencia) quedan en dbo por ahora: se moverán
-- a rhu en una etapa posterior.

IF SCHEMA_ID('rhu') IS NULL
    EXEC('CREATE SCHEMA rhu AUTHORIZATION dbo');
GO

-- ── Mover las tablas existentes ─────────────────────────────────────────────────────────────────────────────────────
IF OBJECT_ID('dbo.mae_contratacion', 'U') IS NOT NULL AND OBJECT_ID('rhu.contratacion', 'U') IS NULL
BEGIN
    ALTER SCHEMA rhu TRANSFER dbo.mae_contratacion;
    EXEC sp_rename 'rhu.mae_contratacion', 'contratacion';
END;
GO

IF OBJECT_ID('dbo.mae_contratacion_formulario', 'U') IS NOT NULL AND OBJECT_ID('rhu.contratacion_formulario', 'U') IS NULL
BEGIN
    ALTER SCHEMA rhu TRANSFER dbo.mae_contratacion_formulario;
    EXEC sp_rename 'rhu.mae_contratacion_formulario', 'contratacion_formulario';
END;
GO

-- ── Crear las que falten (instalación nueva) ─────────────────────────────────────────────────────────────────────────
IF OBJECT_ID('rhu.contratacion', 'U') IS NULL
BEGIN
    CREATE TABLE rhu.contratacion (
        id_contratacion     INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        id_area             VARCHAR(40)    NOT NULL,          -- cargo de la ruta (ej. gc-contrat-muestreador)
        nombre              NVARCHAR(150)  NOT NULL,          -- nombre del candidato
        rut                 VARCHAR(20)    NULL,
        correo              NVARCHAR(150)  NULL,
        paso_actual         INT            NOT NULL DEFAULT 1, -- 1 a 11
        ronda               INT            NOT NULL DEFAULT 1, -- sube al volver a capacitar (no aprueba) o reentrenar (monitoreo no cumple)
        ciclo               INT            NOT NULL CONSTRAINT DF_contratacion_ciclo DEFAULT 1, -- año de monitoreo (paso 11)
        estado              VARCHAR(20)    NOT NULL DEFAULT 'EN_CURSO', -- EN_CURSO, PAUSADO, EN_MONITOREO, NO_CONTINUA, ANULADO
        id_usuario_crea     NUMERIC(10, 0) NULL,
        fecha_creacion      DATETIME       NOT NULL DEFAULT GETDATE(),
        fecha_modificacion  DATETIME       NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_contratacion_area ON rhu.contratacion (id_area, estado);
END;
GO

IF OBJECT_ID('rhu.contratacion_formulario', 'U') IS NULL
BEGIN
    CREATE TABLE rhu.contratacion_formulario (
        id_formulario       INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        id_contratacion     INT            NOT NULL REFERENCES rhu.contratacion (id_contratacion),
        paso                INT            NOT NULL,
        codigo              VARCHAR(20)    NOT NULL,          -- ej. Rhu-43
        instancia           INT            NOT NULL DEFAULT 1, -- ronda (pasos 4 a 10) o año de monitoreo (paso 11)
        datos               NVARCHAR(MAX)  NULL,              -- lo que se llenó, en JSON
        estado              VARCHAR(20)    NOT NULL DEFAULT 'BORRADOR', -- BORRADOR, COMPLETO
        id_usuario          NUMERIC(10, 0) NULL,
        fecha_completado    DATETIME       NULL,
        fecha_modificacion  DATETIME       NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_contratacion_formulario_paso UNIQUE (id_contratacion, paso, codigo, instancia)
    );
END;
GO

-- ── Ruta de 11 pasos sobre las tablas movidas ────────────────────────────────────────────────────────────────────────
IF COL_LENGTH('rhu.contratacion', 'ciclo') IS NULL
    ALTER TABLE rhu.contratacion ADD ciclo INT NOT NULL CONSTRAINT DF_contratacion_ciclo DEFAULT 1;
GO

IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_contratacion_formulario'
           AND parent_object_id = OBJECT_ID('rhu.contratacion_formulario'))
    ALTER TABLE rhu.contratacion_formulario DROP CONSTRAINT UQ_contratacion_formulario;
GO

IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_contratacion_formulario_paso'
               AND parent_object_id = OBJECT_ID('rhu.contratacion_formulario'))
    ALTER TABLE rhu.contratacion_formulario
        ADD CONSTRAINT UQ_contratacion_formulario_paso UNIQUE (id_contratacion, paso, codigo, instancia);
GO

-- ── Permisos: la aplicación lee y escribe en rhu (adlone_app ya lo puede por db_datareader/db_datawriter; queda explícito) ──
IF USER_ID('adlone_app') IS NOT NULL
    GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::rhu TO adlone_app;
GO
