-- Migration: add_verificacion_temp_pendiente
-- Aplicación diferida de verificaciones de temperatura con fecha futura (OI-FoGe-39).
-- La ficha se firma/valida ahora, pero si su fecha de verificación es posterior a hoy, sus errores, FC, revisión,
-- observación y documento NO se aplican al equipo todavía: se guarda aquí como pendiente. Una tarea diaria los aplica
-- cuando fecha_efecto <= hoy. Hasta ese día el equipo mantiene los errores que tenía antes.
-- Se puede ejecutar más de una vez.

IF OBJECT_ID('mae_verificacion_temp_pendiente', 'U') IS NULL
BEGIN
    CREATE TABLE mae_verificacion_temp_pendiente (
        id_pendiente     INT IDENTITY(1,1) PRIMARY KEY,
        id_verificacion  INT NOT NULL,
        id_equipo        NUMERIC(10,0) NOT NULL,
        fecha_efecto     DATE NOT NULL,
        aplicada         BIT NOT NULL CONSTRAINT DF_verif_temp_pend_aplicada DEFAULT 0,
        fecha_aplicacion DATETIME NULL,
        fecha_creacion   DATETIME NOT NULL CONSTRAINT DF_verif_temp_pend_creacion DEFAULT GETDATE()
    );
    -- Una sola pendiente por ficha (si se vuelve a firmar, reemplaza la anterior).
    CREATE UNIQUE INDEX UX_verif_temp_pend_verif ON mae_verificacion_temp_pendiente (id_verificacion);
END
GO
