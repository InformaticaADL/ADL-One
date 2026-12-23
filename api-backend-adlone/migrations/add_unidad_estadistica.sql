-- Migration: add_unidad_estadistica
-- Nueva unidad «Estadística» en el menú de ADL One.
--   · Permiso EST_ACCESO (se asigna por rol en Configurar rol / permisos).
--   · Módulo de menú 'estadistica' (grupo 'unidades') con el enlace 'est-resumen'.
--   · Rol «Área Estadística» con ese permiso, para asignarlo a los usuarios de la unidad.
--   · Se concede a Informática (rol 1) para que pueda probarla; después se ajusta por rol.
-- Se puede ejecutar más de una vez.

IF NOT EXISTS (SELECT 1 FROM mae_permiso WHERE codigo = 'EST_ACCESO')
BEGIN
    INSERT INTO mae_permiso (codigo, modulo, submodulo, nombre, tipo, orden, habilitado)
    VALUES ('EST_ACCESO', 'Estadística', 'GENERAL', 'Acceso a la unidad Estadística', 'Acceso', 180, 1);
END
GO

IF NOT EXISTS (SELECT 1 FROM mae_menu_modulo WHERE id_modulo = 'estadistica')
BEGIN
    INSERT INTO mae_menu_modulo (id_modulo, label, icon_name, grupo, permissions_str, sort_order, activo)
    VALUES ('estadistica', N'Estadística', 'IconChartPie', 'unidades', 'EST_ACCESO', 180, 1);
END
GO

IF NOT EXISTS (SELECT 1 FROM mae_menu_link WHERE id_modulo = 'estadistica' AND id_accion = 'est-resumen')
BEGIN
    INSERT INTO mae_menu_link (id_modulo, id_accion, label, permissions_str, sort_order, activo)
    VALUES ('estadistica', 'est-resumen', N'Resumen estadístico', 'EST_ACCESO', 10, 1);
END
GO

-- Rol «Área Estadística»: es el que se asigna a los usuarios de la unidad (Usuarios → asignar rol).
IF NOT EXISTS (SELECT 1 FROM mae_rol WHERE nombre_rol = N'Área Estadística')
    INSERT INTO mae_rol (nombre_rol, descripcion, estado)
    VALUES (N'Área Estadística', N'Acceso a la unidad Estadística: indicadores y análisis de datos.', 1);
GO

INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT r.id_rol, p.id_permiso
FROM mae_rol r CROSS JOIN mae_permiso p
WHERE r.nombre_rol = N'Área Estadística' AND p.codigo = 'EST_ACCESO'
AND NOT EXISTS (
    SELECT 1 FROM rel_rol_permiso rp WHERE rp.id_rol = r.id_rol AND rp.id_permiso = p.id_permiso
);
GO

INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT 1, p.id_permiso
FROM mae_permiso p
WHERE p.codigo = 'EST_ACCESO'
AND NOT EXISTS (
    SELECT 1 FROM rel_rol_permiso rp WHERE rp.id_rol = 1 AND rp.id_permiso = p.id_permiso
);
GO

-- El JWT lleva los permisos congelados desde el login: se fuerza a Informática a volver a entrar.
UPDATE mae_usuario
SET permisos_version = ISNULL(permisos_version, 0) + 1
WHERE id_usuario IN (SELECT id_usuario FROM rel_usuario_rol WHERE id_rol = 1);
GO
