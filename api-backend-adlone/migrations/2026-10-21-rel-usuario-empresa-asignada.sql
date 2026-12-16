-- Qué usuario de ADL ONE atiende las Solicitudes de clientes de WebClientesV2 de qué empresa,
-- separado por área (LAB/MAM). id_empresa es el mismo catálogo que mae_empresa (LIMS).
IF OBJECT_ID(N'dbo.rel_usuario_empresa_asignada', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.rel_usuario_empresa_asignada (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        id_usuario      NUMERIC(10,0) NOT NULL,
        id_empresa      INT NOT NULL,
        area            VARCHAR(10) NOT NULL,
        asignado_en     DATETIME NOT NULL CONSTRAINT DF_ruea_asignado DEFAULT GETDATE(),
        asignado_por    NUMERIC(10,0) NULL,
        CONSTRAINT CK_ruea_area CHECK (area IN ('LAB','MAM')),
        CONSTRAINT UQ_ruea UNIQUE (id_usuario, id_empresa, area),
        CONSTRAINT FK_ruea_usuario FOREIGN KEY (id_usuario) REFERENCES dbo.mae_usuario(id_usuario),
        CONSTRAINT FK_ruea_asignador FOREIGN KEY (asignado_por) REFERENCES dbo.mae_usuario(id_usuario)
    );
    CREATE INDEX IX_ruea_empresa_area ON dbo.rel_usuario_empresa_asignada (id_empresa, area);
END
