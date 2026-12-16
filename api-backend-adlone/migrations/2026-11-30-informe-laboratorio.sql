-- Migration: 2026-11-30-informe-laboratorio
-- Número de informe de laboratorio de cada parámetro de laboratorio de un muestreo (Muestreos completados, GEM) y la historia de sus cambios.
-- Solo crea tablas nuevas: no modifica ninguna existente. Se puede ejecutar más de una vez.

IF OBJECT_ID('mae_informe_lab', 'U') IS NULL
BEGIN
    CREATE TABLE mae_informe_lab (
        id_informe_lab          INT IDENTITY(1, 1) PRIMARY KEY,
        id_agendamam            NUMERIC(10, 0) NOT NULL,     -- el muestreo (punto)
        id_fichaingresoservicio NUMERIC(10, 0) NOT NULL,
        id_referenciaanalisis   NUMERIC(10, 0) NOT NULL,     -- el parámetro dentro del muestreo
        id_laboratorioensayo    NUMERIC(10, 0) NULL,
        numero_informe          NVARCHAR(50)   NOT NULL,
        id_usuario              NUMERIC(10, 0) NULL,
        fecha_modificacion      DATETIME       NOT NULL CONSTRAINT DF_mae_informe_lab_fecha DEFAULT GETDATE(),
        CONSTRAINT UQ_mae_informe_lab UNIQUE (id_agendamam, id_referenciaanalisis)
    );
END
GO

IF OBJECT_ID('mae_informe_lab_evento', 'U') IS NULL
BEGIN
    -- Una fila por muestreo y por guardado (id_lote une las de un mismo guardado). version = el sufijo del OI después del guardado (0 = sin cambios).
    CREATE TABLE mae_informe_lab_evento (
        id_evento       INT IDENTITY(1, 1) PRIMARY KEY,
        id_lote         UNIQUEIDENTIFIER NOT NULL,
        id_agendamam    NUMERIC(10, 0)   NOT NULL,
        oi              VARCHAR(10)      NOT NULL,
        version         INT              NOT NULL,
        es_modificacion BIT              NOT NULL,
        cambios         NVARCHAR(MAX)    NOT NULL,            -- JSON: qué se escribió, cambió o borró
        id_usuario      NUMERIC(10, 0)   NULL,
        nombre_usuario  NVARCHAR(150)    NULL,
        fecha           DATETIME         NOT NULL CONSTRAINT DF_mae_informe_lab_evento_fecha DEFAULT GETDATE()
    );
    CREATE INDEX IX_mae_informe_lab_evento_agenda ON mae_informe_lab_evento (id_agendamam, version);
END
GO
