-- Limpia la tabla de eventos de notificación (respaldo previo: tablas-notificaciones.json).
--  1) 12 códigos SOL_EQUIPO_* estaban dos veces (24 filas). Se deja la fila de menor id; si la otra tenía un destinatario distinto, se pasa a la que queda.
--  2) PASSWORD_RESET_REQUESTED / PASSWORD_RESET_COMPLETED: solo se usaban como nombre en la auditoría; el correo real sale por email.service. Sin destinatarios.
-- Se puede ejecutar más de una vez.
SET XACT_ABORT ON;
BEGIN TRAN;

-- Destinatarios de las filas sobrantes que la fila que queda no tiene: se mueven a la que queda.
;WITH extra AS (
    SELECT e.id_evento, e.codigo_evento,
           MIN(e.id_evento) OVER (PARTITION BY e.codigo_evento) AS id_queda
    FROM mae_evento_notificacion e
    WHERE e.codigo_evento IN (SELECT codigo_evento FROM mae_evento_notificacion GROUP BY codigo_evento HAVING COUNT(*) > 1)
)
UPDATE r SET r.id_evento = x.id_queda
FROM rel_evento_destinatario r
JOIN extra x ON x.id_evento = r.id_evento AND x.id_evento <> x.id_queda
WHERE NOT EXISTS (SELECT 1 FROM rel_evento_destinatario k
                  WHERE k.id_evento = x.id_queda AND ISNULL(k.id_usuario, -1) = ISNULL(r.id_usuario, -1)
                    AND ISNULL(k.id_rol, -1) = ISNULL(r.id_rol, -1) AND k.tipo_envio = r.tipo_envio);

-- Lo repetido (destinatarios iguales a los que ya tiene la fila que queda) se borra junto con las filas sobrantes.
;WITH extra AS (
    SELECT e.id_evento,
           MIN(e.id_evento) OVER (PARTITION BY e.codigo_evento) AS id_queda
    FROM mae_evento_notificacion e
    WHERE e.codigo_evento IN (SELECT codigo_evento FROM mae_evento_notificacion GROUP BY codigo_evento HAVING COUNT(*) > 1)
)
SELECT id_evento INTO #sobran FROM extra WHERE id_evento <> id_queda;

DELETE FROM rel_evento_destinatario WHERE id_evento IN (SELECT id_evento FROM #sobran);
DELETE FROM cfg_notificacion_config WHERE id_evento IN (SELECT id_evento FROM #sobran);
DELETE FROM mae_evento_notificacion WHERE id_evento IN (SELECT id_evento FROM #sobran);
DROP TABLE #sobran;

DELETE FROM mae_evento_notificacion
WHERE codigo_evento IN ('PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED')
  AND NOT EXISTS (SELECT 1 FROM cfg_notificacion_config c WHERE c.id_evento = mae_evento_notificacion.id_evento)
  AND NOT EXISTS (SELECT 1 FROM rel_evento_destinatario r WHERE r.id_evento = mae_evento_notificacion.id_evento);

COMMIT;

-- 3) Reglas de notificación repetidas (12 pares idénticos de los mismos SOL_EQUIPO_*): se deja la de menor id.
;WITH r AS (
    SELECT id_regla, ROW_NUMBER() OVER (PARTITION BY codigo_evento, ISNULL(id_tipo_solicitud, -1), ISNULL(id_rol_destino, -1), ISNULL(area_destino, ''),
                                        ISNULL(id_usuario_destino, -1), envia_email, envia_web, estado ORDER BY id_regla) AS n
    FROM mae_notificacion_regla
)
DELETE FROM mae_notificacion_regla WHERE id_regla IN (SELECT id_regla FROM r WHERE n > 1);
