-- Contactos por centro (correos a los que va el FoMa) y lista de copia interna del FoMa.
-- Ejecutar en la base PruebasInformatica con un usuario que pueda crear tablas. Se puede repetir sin problema.

IF OBJECT_ID(N'dbo.mae_contacto_centro', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.mae_contacto_centro (
        id_contacto_centro   INT IDENTITY(1,1) PRIMARY KEY,
        id_centro            NUMERIC(10,0) NOT NULL,
        email                VARCHAR(200) NOT NULL,
        nombre               VARCHAR(120) NULL,
        -- 'confirmado' se usa en los envíos; 'por_confirmar' viene de terreno y espera aprobación en ADL ONE; 'inactivo' no se usa
        estado               VARCHAR(15) NOT NULL CONSTRAINT DF_mcc_estado DEFAULT 'confirmado',
        origen               VARCHAR(15) NOT NULL CONSTRAINT DF_mcc_origen DEFAULT 'adl_one',   -- 'excel' | 'app' | 'adl_one'
        creado_por_usuario   NUMERIC(10,0) NULL,   -- mae_usuario (ADL ONE)
        creado_por_muestreador NUMERIC(10,0) NULL, -- muestreador que lo escribió en terreno
        creado_en            DATETIME NOT NULL CONSTRAINT DF_mcc_creado DEFAULT GETDATE(),
        confirmado_por       NUMERIC(10,0) NULL,
        confirmado_en        DATETIME NULL,
        CONSTRAINT CK_mcc_estado CHECK (estado IN ('confirmado','por_confirmar','inactivo')),
        CONSTRAINT CK_mcc_origen CHECK (origen IN ('excel','app','adl_one')),
        CONSTRAINT UQ_mcc_centro_email UNIQUE (id_centro, email)
    );
    CREATE INDEX IX_mcc_centro ON dbo.mae_contacto_centro (id_centro, estado);
END
GO
IF OBJECT_ID(N'dbo.cfg_foma_copia', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cfg_foma_copia (
        id_copia     INT IDENTITY(1,1) PRIMARY KEY,
        email        VARCHAR(200) NOT NULL CONSTRAINT UQ_cfc_email UNIQUE,
        nombre       VARCHAR(120) NULL,
        activo       BIT NOT NULL CONSTRAINT DF_cfc_activo DEFAULT 1,
        creado_en    DATETIME NOT NULL CONSTRAINT DF_cfc_creado DEFAULT GETDATE(),
        creado_por   NUMERIC(10,0) NULL
    );
END
GO
-- Copia inicial del FoMa (se edita desde ADL ONE)
INSERT INTO dbo.cfg_foma_copia (email)
SELECT v.email FROM (VALUES ('pflores@adldiagnostic.cl'),('mjofre@adldiagnostic.cl'),('gteneb@adldiagnostic.cl'),('cgamboa@adldiagnostic.cl')) v(email)
WHERE NOT EXISTS (SELECT 1 FROM dbo.cfg_foma_copia c WHERE c.email = v.email);
