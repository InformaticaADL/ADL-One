-- Migration: add_equipo_prestamo
-- Préstamo temporal de equipos (Medio Ambiente). Área Técnica pide prestar un equipo a otro muestreador por unos días;
-- Gestión de Calidad aprueba la solicitud y recién ahí el equipo pasa al muestreador que lo recibe.
--   · Misma sede (la del equipo = la del muestreador que lo recibe): el equipo pasa directo.
--   · Sedes distintas: puesta en marcha obligatoria (la rellena quien lo recibe, firma Área Técnica, visto bueno de Calidad);
--     el equipo queda Fuera de Servicio hasta aprobarla.
-- Al devolverlo (Área Técnica antes del plazo, o solo al vencer) vuelve a su encargado original; si fue entre sedes, queda
-- Fuera de Servicio hasta que ese encargado haga su propia puesta en marcha.
--
--   mae_equipo_prestamo   cada préstamo, con todo su detalle (quién tenía el equipo, a quién se prestó, sedes, días,
--                         fechas, observaciones y las puestas en marcha de inicio y devolución).
--   cfg_equipo_prestamo   el máximo de días de un préstamo (una sola fila; Gestión de Calidad lo cambia).
--   mae_solicitud_tipo    el tipo de solicitud «Préstamo temporal de equipo», con los mismos permisos que
--                         «Traspaso de Equipo» salvo el envío de los muestreadores (lo pide Área Técnica).
--
-- Requiere add_puesta_en_marcha.sql y add_muestreador_sede.sql. Se ejecuta con un usuario que pueda crear tablas. Se
-- puede ejecutar más de una vez.

IF OBJECT_ID('mae_equipo_prestamo', 'U') IS NULL
BEGIN
    CREATE TABLE mae_equipo_prestamo (
        id_prestamo              INT IDENTITY(1, 1) NOT NULL PRIMARY KEY,
        id_solicitud             NUMERIC(10, 0) NULL,              -- solicitud URS que lo pidió
        id_equipo                NUMERIC(10, 0) NOT NULL,
        codigo_equipo            VARCHAR(100)   NULL,              -- como estaba al prestarlo
        nombre_equipo            NVARCHAR(200)  NULL,
        sede_equipo              VARCHAR(10)    NULL,
        estado_equipo_previo     VARCHAR(50)    NULL,
        id_muestreador_original  NUMERIC(10, 0) NULL,              -- encargado del equipo antes del préstamo
        nombre_original          NVARCHAR(150)  NULL,
        sede_original            VARCHAR(10)    NULL,
        id_muestreador_destino   NUMERIC(10, 0) NOT NULL,          -- a quién se le prestó
        nombre_destino           NVARCHAR(150)  NULL,
        sede_destino             VARCHAR(10)    NULL,
        entre_sedes              BIT            NOT NULL CONSTRAINT DF_mae_equipo_prestamo_entre DEFAULT 0,
        dias                     INT            NOT NULL,
        motivo                   NVARCHAR(1000) NULL,              -- por qué se pidió (de la solicitud)
        observacion_aprobacion   NVARCHAR(1000) NULL,              -- lo que escribió Calidad al aprobar
        estado                   VARCHAR(12)    NOT NULL CONSTRAINT CK_mae_equipo_prestamo_estado CHECK (estado IN ('ACTIVO', 'DEVUELTO')),
        fecha_inicio             DATETIME       NOT NULL CONSTRAINT DF_mae_equipo_prestamo_inicio DEFAULT GETDATE(),
        fecha_vencimiento        DATETIME       NOT NULL,
        fecha_devolucion         DATETIME       NULL,
        tipo_devolucion          VARCHAR(12)    NULL CONSTRAINT CK_mae_equipo_prestamo_dev CHECK (tipo_devolucion IS NULL OR tipo_devolucion IN ('ANTICIPADA', 'AUTOMATICA')),
        observacion_devolucion   NVARCHAR(1000) NULL,
        id_pm_inicio             INT            NULL,              -- puesta en marcha de quien lo recibe (entre sedes)
        id_pm_devolucion         INT            NULL,              -- puesta en marcha del encargado original al volver
        id_usuario_solicita      NUMERIC(10, 0) NULL,
        id_usuario_aprueba       NUMERIC(10, 0) NULL,
        id_usuario_devuelve      NUMERIC(10, 0) NULL,              -- NULL en la devolución automática
        fecha_creacion           DATETIME       NOT NULL CONSTRAINT DF_mae_equipo_prestamo_creacion DEFAULT GETDATE()
    );
    CREATE INDEX IX_mae_equipo_prestamo_equipo ON mae_equipo_prestamo (id_equipo, estado);
    CREATE INDEX IX_mae_equipo_prestamo_vence ON mae_equipo_prestamo (estado, fecha_vencimiento);
END
GO

-- Un equipo no puede tener dos préstamos activos a la vez.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_mae_equipo_prestamo_activo' AND object_id = OBJECT_ID('mae_equipo_prestamo'))
    CREATE UNIQUE INDEX UX_mae_equipo_prestamo_activo ON mae_equipo_prestamo (id_equipo) WHERE estado = 'ACTIVO';
GO

IF OBJECT_ID('cfg_equipo_prestamo', 'U') IS NULL
BEGIN
    CREATE TABLE cfg_equipo_prestamo (
        id                 INT            NOT NULL PRIMARY KEY CONSTRAINT CK_cfg_equipo_prestamo_uno CHECK (id = 1),
        dias_maximo        INT            NOT NULL CONSTRAINT CK_cfg_equipo_prestamo_dias CHECK (dias_maximo BETWEEN 1 AND 60),
        id_usuario         NUMERIC(10, 0) NULL,
        fecha_modificacion DATETIME       NOT NULL CONSTRAINT DF_cfg_equipo_prestamo_mod DEFAULT GETDATE()
    );
    INSERT INTO cfg_equipo_prestamo (id, dias_maximo) VALUES (1, 5);
END
GO

-- Tipo de solicitud. Mismo destino y módulo que «Traspaso de Equipo».
IF NOT EXISTS (SELECT 1 FROM mae_solicitud_tipo WHERE nombre = N'Préstamo temporal de equipo')
    INSERT INTO mae_solicitud_tipo (nombre, area_destino, cod_permiso_crear, cod_permiso_resolver, estado, modulo_destino)
    SELECT N'Préstamo temporal de equipo', area_destino, cod_permiso_crear, cod_permiso_resolver, 1, modulo_destino
    FROM mae_solicitud_tipo WHERE nombre = 'Traspaso de Equipo';
GO

-- Permisos: los de «Traspaso de Equipo» (Calidad gestiona y deriva; Área Técnica e Informática envían), sin el envío del
-- rol Muestreador: el préstamo lo pide Área Técnica.
DECLARE @nuevo NUMERIC(10, 0) = (SELECT TOP 1 id_tipo FROM mae_solicitud_tipo WHERE nombre = N'Préstamo temporal de equipo');
DECLARE @traspaso NUMERIC(10, 0) = (SELECT TOP 1 id_tipo FROM mae_solicitud_tipo WHERE nombre = 'Traspaso de Equipo');
DECLARE @rolMuestreador NUMERIC(10, 0) = (SELECT TOP 1 id_rol FROM mae_rol WHERE nombre_rol = 'Muestreador');
IF @nuevo IS NOT NULL AND @traspaso IS NOT NULL
    INSERT INTO rel_solicitud_tipo_permiso (id_tipo, id_rol, id_usuario, tipo_acceso)
    SELECT @nuevo, p.id_rol, p.id_usuario, p.tipo_acceso
    FROM rel_solicitud_tipo_permiso p
    WHERE p.id_tipo = @traspaso
      AND NOT (p.tipo_acceso = 'ENVIO' AND p.id_rol = @rolMuestreador)
      AND NOT EXISTS (SELECT 1 FROM rel_solicitud_tipo_permiso x WHERE x.id_tipo = @nuevo AND x.tipo_acceso = p.tipo_acceso
                        AND ISNULL(x.id_rol, -1) = ISNULL(p.id_rol, -1) AND ISNULL(x.id_usuario, -1) = ISNULL(p.id_usuario, -1));
GO
