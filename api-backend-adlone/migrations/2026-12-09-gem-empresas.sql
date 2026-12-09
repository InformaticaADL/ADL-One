-- Empresas que ve cada persona del rol GEM (Muestreos completados, avisos, etc.). La fuente es ADL ONE:
-- se asigna por empresa del laboratorio (mae_empresa) y de ahí se refleja en ADL WEB GO (Resp. solicitudes).
-- Tablas aparte de rel_usuario_empresa_asignada, que es la asignación antigua de Solicitudes y no debe mezclarse.
IF OBJECT_ID(N'dbo.rel_gem_usuario_empresa', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.rel_gem_usuario_empresa (
        id_usuario    NUMERIC(10,0) NOT NULL,
        id_empresa    INT NOT NULL,
        asignado_en   DATETIME NOT NULL CONSTRAINT DF_rgue_asignado DEFAULT GETDATE(),
        asignado_por  NUMERIC(10,0) NULL,
        CONSTRAINT PK_rgue PRIMARY KEY (id_usuario, id_empresa),
        CONSTRAINT FK_rgue_usuario FOREIGN KEY (id_usuario) REFERENCES dbo.mae_usuario(id_usuario),
        CONSTRAINT FK_rgue_asignador FOREIGN KEY (asignado_por) REFERENCES dbo.mae_usuario(id_usuario)
    );
END
GO
-- Quien está en esta tabla ve todas las empresas (también las que se creen después), sin asignarlas una a una.
IF OBJECT_ID(N'dbo.cfg_gem_ve_todas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cfg_gem_ve_todas (
        id_usuario    NUMERIC(10,0) NOT NULL PRIMARY KEY,
        asignado_en   DATETIME NOT NULL CONSTRAINT DF_cgvt_asignado DEFAULT GETDATE(),
        asignado_por  NUMERIC(10,0) NULL,
        CONSTRAINT FK_cgvt_usuario FOREIGN KEY (id_usuario) REFERENCES dbo.mae_usuario(id_usuario),
        CONSTRAINT FK_cgvt_asignador FOREIGN KEY (asignado_por) REFERENCES dbo.mae_usuario(id_usuario)
    );
END
