-- Agrega «Verificación de Temperatura» a la unidad Medio Ambiente para el Área Técnica, que valida las fichas que
-- quedaron «pendiente validación técnica». Se muestra con el permiso GC_VERIF_TEMP_VALIDAR (por respaldo del área
-- TÉCNICA, utils/permisosCalidad.js), así que solo lo ve el Área Técnica; Gestión de Calidad la sigue teniendo en su
-- propia unidad. La pantalla es la misma (gc-verificacion-temperatura). Se puede ejecutar más de una vez.
IF NOT EXISTS (
    SELECT 1 FROM mae_menu_link WHERE id_modulo = 'medio_ambiente' AND id_accion = 'gc-verificacion-temperatura'
)
INSERT INTO mae_menu_link (id_modulo, id_accion, label, permissions_str, sort_order, subgrupo, activo)
VALUES ('medio_ambiente', 'gc-verificacion-temperatura', 'Verificación de Temperatura', 'GC_VERIF_TEMP_VALIDAR',
        (SELECT ISNULL(MAX(sort_order), 0) + 1 FROM mae_menu_link WHERE id_modulo = 'medio_ambiente'), NULL, 1);

SELECT id_link, id_modulo, id_accion, label, permissions_str, sort_order
FROM mae_menu_link WHERE id_modulo = 'medio_ambiente' AND id_accion = 'gc-verificacion-temperatura';
