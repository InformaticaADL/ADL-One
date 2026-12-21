-- Flujo de documentos por competencia del muestreador (Gestión de Calidad, 18/12/2026).
-- Se puede ejecutar más de una vez.
--
-- Primer año (capacitación): Rhu-09 → Rhu-11 → Rhu-05 → Rhu-06 práctica → Rhu-20 → Rhu-06 supervisión → Rhu-35 → Rhu-04.
--   Rhu-09, Rhu-11 y Rhu-05 son de la persona (sirven para todas sus competencias); los demás, de cada competencia.
--   Con todos los pasos cumplidos (Rhu-04 incluido) la competencia queda autorizada y habilitada.
-- Años siguientes (monitoreo): Rhu-35 → Rhu-39. Un Rhu-39 reprobado cierra el ciclo y abre otro desde el Rhu-09.
SET XACT_ABORT ON;

-- Ciclo de una competencia de un muestreador: capacitación → autorizada → (reprobada → ciclo nuevo).
IF OBJECT_ID('mae_muestreador_competencia_ciclo', 'U') IS NULL
BEGIN
    CREATE TABLE mae_muestreador_competencia_ciclo (
        id_ciclo           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        id_muestreador     NUMERIC(10,0) NOT NULL,
        id_competencia     INT NOT NULL,
        numero             INT NOT NULL,
        estado             VARCHAR(15) NOT NULL CONSTRAINT DF_mmcc_estado DEFAULT 'EN_CAPACITACION', -- EN_CAPACITACION | AUTORIZADA | REPROBADA
        -- Desde cuándo cuentan los documentos de la persona (Rhu-09, 11, 05) en este ciclo. NULL en el primero: valen todos.
        fecha_inicio       DATE NULL,
        fecha_autorizacion DATE NULL,
        fecha_cierre       DATE NULL,
        motivo_cierre      NVARCHAR(500) NULL,
        id_usuario_crea    NUMERIC(10,0) NULL,
        fecha_creacion     DATETIME NOT NULL CONSTRAINT DF_mmcc_fecha DEFAULT GETDATE(),
        CONSTRAINT UQ_mmcc_numero UNIQUE (id_muestreador, id_competencia, numero),
        CONSTRAINT CK_mmcc_estado CHECK (estado IN ('EN_CAPACITACION', 'AUTORIZADA', 'REPROBADA'))
    );
END;

-- Documentos del flujo: van en la misma tabla de documentos del muestreador, con su paso.
IF COL_LENGTH('mae_muestreador_documento', 'paso') IS NULL
    ALTER TABLE mae_muestreador_documento ADD
        paso                       VARCHAR(12) NULL,   -- RHU09 RHU11 RHU05 RHU06P RHU20 RHU06S RHU35 RHU04 MON35 MON39
        codigo_formulario          VARCHAR(10) NULL,   -- Rhu-09…
        id_ciclo                   INT NULL,           -- NULL en los de la persona (Rhu-09, 11, 05)
        fecha_documento            DATE NULL,          -- fecha en que se realizó (la del formulario)
        resultado                  VARCHAR(10) NULL,   -- Rhu-39: APROBADO | REPROBADO
        origen                     VARCHAR(12) NULL,   -- MANUAL | CONTRATACION | ESCANEO
        ruta_privada               NVARCHAR(400) NULL, -- archivo fuera de /uploads (solo por la API, con sesión)
        tipo_mime                  VARCHAR(100) NULL,
        id_contratacion            INT NULL,           -- vinculado desde Contrataciones (sin copiar el archivo)
        id_contratacion_documento  INT NULL,
        id_contratacion_formulario INT NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_mmd_flujo' AND object_id = OBJECT_ID('mae_muestreador_documento'))
    CREATE INDEX IX_mmd_flujo ON mae_muestreador_documento (id_muestreador, paso, id_ciclo);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_mmcc_muestreador' AND object_id = OBJECT_ID('mae_muestreador_competencia_ciclo'))
    CREATE INDEX IX_mmcc_muestreador ON mae_muestreador_competencia_ciclo (id_muestreador, id_competencia);
