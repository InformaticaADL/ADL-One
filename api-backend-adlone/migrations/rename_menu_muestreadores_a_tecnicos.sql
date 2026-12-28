-- Renombra en el menú el enlace «Muestreadores» a «Técnicos» (en Medio Ambiente y en Gestión de Calidad).
-- La pantalla es la misma; solo cambia el rótulo. Se puede ejecutar más de una vez.
UPDATE mae_menu_link SET label = 'Técnicos' WHERE id_accion = 'admin-muestreadores' AND label = 'Muestreadores';

SELECT id_link, id_modulo, id_accion, label FROM mae_menu_link WHERE id_accion = 'admin-muestreadores';
