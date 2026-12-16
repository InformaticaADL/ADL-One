-- Los avisos de equipos por vencer salían por fuera del administrador de correos (a quien tuviera GC_ACCESO). Ahora son un aviso más:
--  · destinatario: Manuel Sanchez (id 450), por correo y aviso web; se cambia desde Notificaciones o el Administrador de correos;
--  · techo: solo lo recibe quien tenga algún permiso de gestión de equipos.
-- Se puede ejecutar más de una vez.
IF NOT EXISTS (SELECT 1 FROM mae_evento_notificacion WHERE codigo_evento = 'EQUIPOS_POR_VENCER')
    INSERT INTO mae_evento_notificacion (codigo_evento, descripcion, asunto_template, cuerpo_template_html, modulo, id_funcionalidad, es_transaccional, oculto_en_hub)
    VALUES ('EQUIPOS_POR_VENCER', 'Equipos por vencer (30 y 7 días)', 'Equipos por vencer', NULL, 'Medio Ambiente', 1, 0, 0);

DECLARE @id INT = (SELECT id_evento FROM mae_evento_notificacion WHERE codigo_evento = 'EQUIPOS_POR_VENCER');
IF NOT EXISTS (SELECT 1 FROM cfg_notificacion_config WHERE id_evento = @id AND id_usuario = 450)
    INSERT INTO cfg_notificacion_config (id_evento, envia_email, envia_web, id_rol, id_usuario, es_propietario, cc_emails) VALUES (@id, 1, 1, NULL, 450, 0, NULL);

INSERT INTO cfg_evento_permiso (codigo_evento, permiso)
SELECT 'EQUIPOS_POR_VENCER', v.p FROM (VALUES ('EQ_UPDATE'), ('EQ_EXP'), ('EQ_HISTORY'), ('MA_A_GEST_EQUIPO'), ('GC_ACCESO'), ('GC_EQUIPOS')) v(p)
WHERE NOT EXISTS (SELECT 1 FROM cfg_evento_permiso x WHERE x.codigo_evento = 'EQUIPOS_POR_VENCER' AND x.permiso = v.p);
