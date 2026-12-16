-- Crea los eventos FICHA_INFORME_COMPLETO y FICHA_CICLO_FINALIZADO. El código los dispara (ficha.service) y el diseño del correo existe
-- (notifications/config/ficha.config.js), pero sin fila en mae_evento_notificacion el envío se descartaba con «Evento no encontrado».
-- Se puede ejecutar más de una vez.
DECLARE @idInforme INT, @idCiclo INT;

IF NOT EXISTS (SELECT 1 FROM mae_evento_notificacion WHERE codigo_evento = 'FICHA_INFORME_COMPLETO')
    INSERT INTO mae_evento_notificacion (codigo_evento, descripcion, asunto_template, cuerpo_template_html, modulo, id_funcionalidad, es_transaccional, oculto_en_hub)
    VALUES ('FICHA_INFORME_COMPLETO', 'Informe completo de un servicio (disponible para facturar)', 'Informe Completo: {REGISTRO}', NULL, 'Medio Ambiente', 2, 0, 0);
IF NOT EXISTS (SELECT 1 FROM mae_evento_notificacion WHERE codigo_evento = 'FICHA_CICLO_FINALIZADO')
    INSERT INTO mae_evento_notificacion (codigo_evento, descripcion, asunto_template, cuerpo_template_html, modulo, id_funcionalidad, es_transaccional, oculto_en_hub)
    VALUES ('FICHA_CICLO_FINALIZADO', 'Ciclo de la ficha finalizado (todos los servicios con informe completo)', 'Ciclo Finalizado: {REGISTRO}', NULL, 'Medio Ambiente', 2, 0, 0);

SELECT @idInforme = id_evento FROM mae_evento_notificacion WHERE codigo_evento = 'FICHA_INFORME_COMPLETO';
SELECT @idCiclo   = id_evento FROM mae_evento_notificacion WHERE codigo_evento = 'FICHA_CICLO_FINALIZADO';

-- Informe completo: Encargado de Facturación (rol 24) y quien creó la ficha.
IF NOT EXISTS (SELECT 1 FROM cfg_notificacion_config WHERE id_evento = @idInforme AND id_rol = 24)
    INSERT INTO cfg_notificacion_config (id_evento, envia_email, envia_web, id_rol, id_usuario, es_propietario, cc_emails) VALUES (@idInforme, 1, 1, 24, NULL, 0, NULL);
IF NOT EXISTS (SELECT 1 FROM cfg_notificacion_config WHERE id_evento = @idInforme AND es_propietario = 1)
    INSERT INTO cfg_notificacion_config (id_evento, envia_email, envia_web, id_rol, id_usuario, es_propietario, cc_emails) VALUES (@idInforme, 1, 1, NULL, NULL, 1, NULL);
-- Ciclo finalizado: quien creó la ficha.
IF NOT EXISTS (SELECT 1 FROM cfg_notificacion_config WHERE id_evento = @idCiclo AND es_propietario = 1)
    INSERT INTO cfg_notificacion_config (id_evento, envia_email, envia_web, id_rol, id_usuario, es_propietario, cc_emails) VALUES (@idCiclo, 1, 1, NULL, NULL, 1, NULL);
