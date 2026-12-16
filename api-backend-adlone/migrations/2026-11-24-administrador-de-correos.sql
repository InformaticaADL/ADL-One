-- Administrador de correos: selección de personas dentro de un rol y silencios por persona y canal. Se puede ejecutar más de una vez.
-- No toca las tablas actuales de destinatarios (cfg_notificacion_config, mae_notificacion_regla, rel_evento_destinatario).

-- «De este rol, en este evento, solo estas personas». Si un (evento, rol) no tiene filas aquí, el rol entra completo.
IF OBJECT_ID('dbo.cfg_notificacion_rol_limite', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.cfg_notificacion_rol_limite (
        id_limite     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_cfg_notificacion_rol_limite PRIMARY KEY,
        codigo_evento VARCHAR(50)    NOT NULL,
        id_rol        NUMERIC(10,0)  NOT NULL,
        id_usuario    NUMERIC(10,0)  NOT NULL,
        creado_por    NUMERIC(10,0)  NULL,
        creado_en     DATETIME2(0)   NOT NULL CONSTRAINT DF_cfg_not_rol_limite_creado DEFAULT SYSDATETIME(),
        CONSTRAINT UQ_cfg_notificacion_rol_limite UNIQUE (codigo_evento, id_rol, id_usuario)
    );
END

-- «A esta persona no le llega el correo (o el aviso web, o nada)». codigo_evento NULL = en todos los eventos.
IF OBJECT_ID('dbo.cfg_notificacion_silencio', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.cfg_notificacion_silencio (
        id_silencio   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_cfg_notificacion_silencio PRIMARY KEY,
        id_usuario    NUMERIC(10,0)  NOT NULL,
        codigo_evento VARCHAR(50)    NULL,
        canal         VARCHAR(10)    NOT NULL CONSTRAINT CK_cfg_notificacion_silencio_canal CHECK (canal IN ('EMAIL', 'WEB', 'TODOS')),
        creado_por    NUMERIC(10,0)  NULL,
        creado_en     DATETIME2(0)   NOT NULL CONSTRAINT DF_cfg_not_silencio_creado DEFAULT SYSDATETIME(),
        CONSTRAINT UQ_cfg_notificacion_silencio UNIQUE (id_usuario, codigo_evento, canal)
    );
END
