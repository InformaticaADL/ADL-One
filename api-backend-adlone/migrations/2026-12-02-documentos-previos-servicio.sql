-- Documentos previos al servicio (OI-FoGe-26, OI-FoMa-03, OI-FoMa-19) que rellena el muestreador desde ADL SAMPLING.
-- Base: PruebasInformatica. Solo AGREGA: tres columnas a cada tabla de formularios, una tabla de enlace e índices. No borra ni modifica datos.
-- Se puede ejecutar más de una vez. Requiere un usuario que pueda alterar tablas.

IF COL_LENGTH('mae_ma_verif_equipos', 'id_centro') IS NULL
    ALTER TABLE mae_ma_verif_equipos ADD id_centro NUMERIC(10, 0) NULL, fecha_visita DATE NULL, id_muestreador NUMERIC(10, 0) NULL;
GO
IF COL_LENGTH('mae_ma_verif_mau', 'id_centro') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD id_centro NUMERIC(10, 0) NULL, fecha_visita DATE NULL, id_muestreador NUMERIC(10, 0) NULL;
GO
IF COL_LENGTH('mae_ma_lista_materiales', 'id_centro') IS NULL
    ALTER TABLE mae_ma_lista_materiales ADD id_centro NUMERIC(10, 0) NULL, fecha_visita DATE NULL, id_muestreador NUMERIC(10, 0) NULL;
GO

-- Qué servicios (agendas) cubre cada documento: así quedan vinculados al muestreo y aparecen en sus documentos.
IF OBJECT_ID('mae_ma_documento_servicio', 'U') IS NULL
BEGIN
    CREATE TABLE mae_ma_documento_servicio (
        id_documento_servicio INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        tipo VARCHAR(12) NOT NULL CHECK (tipo IN ('equipos', 'mau', 'materiales')),
        id_documento INT NOT NULL,
        id_agendamam NUMERIC(10, 0) NOT NULL,
        fecha_creacion DATETIME NOT NULL DEFAULT GETDATE(),
        UNIQUE (tipo, id_documento, id_agendamam)
    );
    CREATE INDEX IX_documento_servicio_agenda ON mae_ma_documento_servicio (id_agendamam);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_verif_equipos_visita')
    CREATE INDEX IX_verif_equipos_visita ON mae_ma_verif_equipos (id_centro, fecha_visita);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_verif_mau_visita')
    CREATE INDEX IX_verif_mau_visita ON mae_ma_verif_mau (id_centro, fecha_visita);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_lista_materiales_visita')
    CREATE INDEX IX_lista_materiales_visita ON mae_ma_lista_materiales (id_centro, fecha_visita);
GO
