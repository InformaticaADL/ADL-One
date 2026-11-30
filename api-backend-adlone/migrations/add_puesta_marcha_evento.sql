-- Migration: add_puesta_marcha_evento
-- Registro de cada paso de una puesta en marcha: quién la creó, firmó, rechazó, corrigió, reenvió, anuló o aprobó,
-- cuándo y con qué observación. Una fila por paso; nunca se borran ni se modifican.
--
-- Lo aprobado entra al historial del equipo como hasta ahora (mae_equipo.observacion). Los rechazos, correcciones y
-- anulaciones NO van al historial del equipo: quedan solo aquí. Una puesta en marcha rechazada dos veces y luego
-- aprobada tiene aquí sus dos rechazos y una sola línea en el historial.
--
-- Los estados nuevos (RECHAZADA en mae_puesta_marcha, PENDIENTE_VOBO en mae_verificacion_caudal) no necesitan
-- cambios: las columnas estado son VARCHAR(15) y no tienen CHECK.
-- Se puede ejecutar más de una vez.

IF OBJECT_ID('mae_puesta_marcha_evento', 'U') IS NULL
BEGIN
    CREATE TABLE mae_puesta_marcha_evento (
        id_evento         INT IDENTITY(1, 1) PRIMARY KEY,
        id_puesta_marcha  INT            NOT NULL,
        accion            VARCHAR(12)    NOT NULL,   -- CREADA · FIRMA · RECHAZO · CORRECCION · REENVIO · ANULACION · APROBACION
        area              VARCHAR(10)    NULL,       -- TECNICA · CALIDAD: por qué área actuó (firma, rechazo)
        id_usuario        NUMERIC(10, 0) NULL,       -- NULL si firmó un muestreador con competencias (no es usuario)
        nombre_usuario    NVARCHAR(150)  NULL,
        observacion       NVARCHAR(1000) NULL,       -- obligatoria en RECHAZO y ANULACION (lo exige el servicio)
        fecha             DATETIME       NOT NULL CONSTRAINT DF_mae_pm_evento_fecha DEFAULT GETDATE(),
        CONSTRAINT FK_mae_pm_evento_puesta FOREIGN KEY (id_puesta_marcha) REFERENCES mae_puesta_marcha (id_puesta_marcha)
    );
    CREATE INDEX IX_mae_pm_evento_puesta ON mae_puesta_marcha_evento (id_puesta_marcha, fecha);
END
GO
