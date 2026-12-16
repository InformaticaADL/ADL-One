-- Techo de acceso para los avisos de fichas: cada aviso declara qué permiso necesita quien lo recibe (basta UNO de la lista). Los avisos de solicitudes
-- no usan esta tabla: su techo es el acceso al tipo de solicitud (rel_solicitud_tipo_permiso). Un aviso sin filas aquí no tiene techo por permiso.
-- Se puede ejecutar más de una vez.
IF OBJECT_ID('dbo.cfg_evento_permiso', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.cfg_evento_permiso (
        id_evento_permiso INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_cfg_evento_permiso PRIMARY KEY,
        codigo_evento     VARCHAR(50) NOT NULL,
        permiso           VARCHAR(100) NOT NULL,
        CONSTRAINT UQ_cfg_evento_permiso UNIQUE (codigo_evento, permiso)
    );
END

;WITH nuevos(codigo_evento, permiso) AS (
    -- Ver la ficha (consultar, ver detalle o editar)
    SELECT e.c, p.p FROM (VALUES ('FICHA_CREADA'), ('FICHA_APROBADA_TECNICA'), ('FICHA_APROBADA_COORDINACION'), ('FICHA_RECHAZADA_TECNICA'), ('FICHA_RECHAZADA_COORDINACION'),
        ('FICHA_ASIGNADA'), ('FICHA_MUESTREO_REASIGNADO'), ('FICHA_MUESTREO_REAGENDADO'), ('FICHA_MUESTREO_REAGENDADO_REASIGNADO'), ('FICHA_MUESTREO_REPROGRAMADO'),
        ('FICHA_MUESTREO_CANCELADO'), ('FICHA_REMUESTREO_CREADA')) e(c)
    CROSS JOIN (VALUES ('FI_CONSULTAR'), ('FI_VER'), ('FI_EDITAR')) p(p)
    UNION ALL
    -- Muestreo completado: se mira en «Muestreos Completados»
    SELECT 'FICHA_MUESTREO_COMPLETADO', x FROM (VALUES ('MA_COMERCIAL_HISTORIAL_ACCESO'), ('FI_EXP_MC')) v(x)
    UNION ALL
    -- Informe completo y ciclo finalizado: quien ve la ficha, los muestreos completados o facturación
    SELECT e.c, p.p FROM (VALUES ('FICHA_INFORME_COMPLETO'), ('FICHA_CICLO_FINALIZADO')) e(c)
    CROSS JOIN (VALUES ('FI_CONSULTAR'), ('FI_VER'), ('FI_EDITAR'), ('MA_COMERCIAL_HISTORIAL_ACCESO'), ('FAC_ACCESO'), ('FACT_ACCESO')) p(p)
)
INSERT INTO dbo.cfg_evento_permiso (codigo_evento, permiso)
SELECT n.codigo_evento, n.permiso FROM nuevos n
WHERE NOT EXISTS (SELECT 1 FROM dbo.cfg_evento_permiso x WHERE x.codigo_evento = n.codigo_evento AND x.permiso = n.permiso);
