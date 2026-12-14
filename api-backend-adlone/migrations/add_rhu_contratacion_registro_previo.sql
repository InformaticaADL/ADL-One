-- Migration: add_rhu_contratacion_registro_previo
-- Personal que ya trabajaba en ADL antes de ADL One, en Contrataciones.
--
-- El personal que ya trabaja en ADL (cualquier cargo de Contrataciones; los muestreadores se traen de mae_muestreador)
-- aparece como un proceso de «registro previo»:
-- con su ruta completa (Competente · en monitoreo), sin formularios llenados, listo para cargarle sus fichas firmadas.
-- Al cargar las fichas (fotos o PDF), ADL One lee el código de cada hoja, guarda el documento en su formulario y pone en
-- el formulario digital las firmas y huellas recortadas del papel (solo en ese formulario).
--
--   rhu.contratacion.origen            NUEVO (proceso de contratación normal) o REGISTRO_PREVIO (personal que ya trabajaba).
--   rhu.contratacion.id_muestreador    dbo.mae_muestreador (referencia lógica). Único entre los registros previos: un
--                                      muestreador no se importa dos veces.
--   rhu.contratacion_documento.origen  SUBIDO (desde el computador), ESCANEO (celular) o CARGA (carga por código).
--   rhu.contratacion_documento.codigo_verificado  1 si el código del formulario se leyó en el papel.
--
-- Requiere add_esquema_rhu_contrataciones.sql y add_rhu_contratacion_documento.sql. Se ejecuta con un usuario que pueda
-- modificar tablas (no con adlone_app). Se puede ejecutar más de una vez.

IF COL_LENGTH('rhu.contratacion', 'origen') IS NULL
    ALTER TABLE rhu.contratacion ADD origen VARCHAR(20) NOT NULL
        CONSTRAINT DF_contratacion_origen DEFAULT 'NUEVO';
GO

IF COL_LENGTH('rhu.contratacion', 'id_muestreador') IS NULL
    ALTER TABLE rhu.contratacion ADD id_muestreador NUMERIC(10, 0) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_contratacion_registro_previo' AND object_id = OBJECT_ID('rhu.contratacion'))
    CREATE UNIQUE INDEX UX_contratacion_registro_previo ON rhu.contratacion (id_muestreador)
        WHERE origen = 'REGISTRO_PREVIO' AND id_muestreador IS NOT NULL;
GO

IF COL_LENGTH('rhu.contratacion_documento', 'origen') IS NULL
    ALTER TABLE rhu.contratacion_documento ADD origen VARCHAR(10) NOT NULL
        CONSTRAINT DF_contratacion_documento_origen DEFAULT 'SUBIDO';
GO

IF COL_LENGTH('rhu.contratacion_documento', 'codigo_verificado') IS NULL
    ALTER TABLE rhu.contratacion_documento ADD codigo_verificado BIT NOT NULL
        CONSTRAINT DF_contratacion_documento_verificado DEFAULT 0;
GO
