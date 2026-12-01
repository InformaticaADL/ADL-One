-- Puesta en marcha creada por un traspaso de equipo (estado POR_RELLENAR).
-- Guarda el muestreador que recibió el equipo y la ficha de entrega de la que salió.
-- Sin estas columnas la aplicación funciona igual: muestra el muestreador que hoy tiene asignado el equipo.

IF COL_LENGTH('mae_puesta_marcha', 'nombre_muestreador') IS NULL
    ALTER TABLE mae_puesta_marcha ADD nombre_muestreador NVARCHAR(150) NULL;
GO
IF COL_LENGTH('mae_puesta_marcha', 'id_muestreador') IS NULL
    ALTER TABLE mae_puesta_marcha ADD id_muestreador NUMERIC(10, 0) NULL;
GO
IF COL_LENGTH('mae_puesta_marcha', 'id_ficha_firma') IS NULL
    ALTER TABLE mae_puesta_marcha ADD id_ficha_firma INT NULL;
GO
