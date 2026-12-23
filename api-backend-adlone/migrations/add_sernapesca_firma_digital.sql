-- Migración en base de datos ReporteSernapesca
-- Tabla dedicada para firmas digitales de informes Sernapesca (Jefe de Laboratorio / GEM)
-- Mantiene historial: cada usuario tiene a lo más una firma vigente (vigente = 1).

IF OBJECT_ID('dbo.sernapesca_firma_digital', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.sernapesca_firma_digital (
        id_firma             INT IDENTITY(1, 1) PRIMARY KEY,
        id_usuario           NUMERIC(10, 0) NOT NULL,
        nombre_firmante      NVARCHAR(150)  NULL,
        cargo                NVARCHAR(150)  NULL,
        imagen               NVARCHAR(MAX)  NOT NULL,
        origen               VARCHAR(15)    NOT NULL CONSTRAINT DF_sernapesca_firma_origen DEFAULT 'IMPORTADA',
        vigente              BIT            NOT NULL CONSTRAINT DF_sernapesca_firma_vigente DEFAULT 1,
        id_usuario_registra  NUMERIC(10, 0) NULL,
        fecha_creacion       DATETIME       NOT NULL CONSTRAINT DF_sernapesca_firma_creacion DEFAULT GETDATE(),
        fecha_baja           DATETIME       NULL,
        CONSTRAINT CK_sernapesca_firma_origen CHECK (origen IN ('DIBUJADA', 'IMPORTADA'))
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'UX_sernapesca_firma_vigente'
      AND object_id = OBJECT_ID('dbo.sernapesca_firma_digital')
)
BEGIN
    CREATE UNIQUE INDEX UX_sernapesca_firma_vigente
        ON dbo.sernapesca_firma_digital (id_usuario)
        WHERE vigente = 1;
END
GO
