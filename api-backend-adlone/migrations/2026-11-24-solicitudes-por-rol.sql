-- Los avisos de solicitudes de equipo van por ROL, no por usuario.
--  1) Los SOL_EQUIPO_* apuntaban fijo a un usuario (id 465): pasan al rol «Área Gestión de Calidad» (5), que es el área destino de esos tipos.
--  2) Los eventos que no tenían ninguna regla (traspasos, deshabilitar muestreador, extender vigencia, baja en revisión) reciben la del mismo rol.
-- Respaldo previo: tablas-notificaciones.json. Se puede ejecutar más de una vez.
SET XACT_ABORT ON;
BEGIN TRAN;

UPDATE mae_notificacion_regla SET id_rol_destino = 5, id_usuario_destino = NULL
WHERE codigo_evento LIKE 'SOL_EQUIPO_%' AND id_usuario_destino IS NOT NULL;

UPDATE r SET r.id_rol = 5, r.id_usuario = NULL
FROM rel_evento_destinatario r
JOIN mae_evento_notificacion e ON e.id_evento = r.id_evento
WHERE e.codigo_evento LIKE 'SOL_EQUIPO_%' AND r.id_usuario IS NOT NULL;

INSERT INTO mae_notificacion_regla (codigo_evento, id_tipo_solicitud, id_rol_destino, area_destino, id_usuario_destino, envia_email, envia_web, estado)
SELECT c.codigo, NULL, 5, NULL, NULL, 1, 1, 1
FROM (VALUES ('SOL_TRASPASO_SEDE_NUEVA'), ('SOL_TRASPASO_MUESTREADOR_NUEVA'), ('SOL_TRASPASO_AMBOS_NUEVA'),
             ('SOL_DESHABILITAR_MUESTREADOR_NUEVA'), ('SOL_EXTENSION_VIGENCIA_NUEVA'), ('SOL_EQUIPO_BAJA_REV')) AS c(codigo)
WHERE NOT EXISTS (SELECT 1 FROM mae_notificacion_regla g WHERE g.codigo_evento = c.codigo AND g.id_rol_destino = 5);

COMMIT;
