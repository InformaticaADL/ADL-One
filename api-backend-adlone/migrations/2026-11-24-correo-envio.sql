-- Registro de correos enviados por ADL ONE y ADL SAMPLING (ADL WEB GO ya tiene el suyo: dbo.correo_envio).
-- Solo guarda quién, cuándo, qué tipo y el resultado; NUNCA el cuerpo del correo (puede traer enlaces de un solo uso).
-- Se puede ejecutar más de una vez.
IF OBJECT_ID('dbo.App_Correo_Envio', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.App_Correo_Envio (
        id_envio            BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_App_Correo_Envio PRIMARY KEY,
        fecha_envio         DATETIME2(0)  NOT NULL CONSTRAINT DF_App_Correo_Envio_fecha DEFAULT SYSDATETIME(),
        origen              VARCHAR(20)   NOT NULL,            -- 'ADL ONE' | 'ADL SAMPLING'
        tipo                VARCHAR(80)   NULL,                -- código del evento o del correo (ej. FICHA_CREADA, recuperacion_clave)
        asunto              NVARCHAR(300) NULL,
        destinatarios_reales NVARCHAR(1000) NULL,              -- a quién habría llegado sin el modo pruebas
        destino_final       NVARCHAR(1000) NULL,               -- a quién se envió de verdad
        redirigido          BIT           NOT NULL CONSTRAINT DF_App_Correo_Envio_redir DEFAULT 0,
        estado              VARCHAR(20)   NOT NULL,            -- enviado | fallido | bloqueado
        error               NVARCHAR(500) NULL
    );
    CREATE INDEX IX_App_Correo_Envio_fecha ON dbo.App_Correo_Envio (fecha_envio DESC);
    CREATE INDEX IX_App_Correo_Envio_tipo ON dbo.App_Correo_Envio (tipo, fecha_envio DESC);
END
