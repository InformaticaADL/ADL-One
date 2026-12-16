-- Observaciones de Área Técnica y de Coordinación: de 250 a 1000 caracteres. Solo agranda; no toca datos.
SET LOCK_TIMEOUT 5000;

IF COL_LENGTH('dbo.App_Ma_FichaIngresoServicio_ENC', 'observaciones_jefaturatecnica') < 1000
    ALTER TABLE dbo.App_Ma_FichaIngresoServicio_ENC ALTER COLUMN observaciones_jefaturatecnica VARCHAR(1000) COLLATE Modern_Spanish_CI_AS NULL;

IF COL_LENGTH('dbo.App_Ma_FichaIngresoServicio_ENC', 'observaciones_coordinador') < 1000
    ALTER TABLE dbo.App_Ma_FichaIngresoServicio_ENC ALTER COLUMN observaciones_coordinador VARCHAR(1000) COLLATE Modern_Spanish_CI_AS NULL;
