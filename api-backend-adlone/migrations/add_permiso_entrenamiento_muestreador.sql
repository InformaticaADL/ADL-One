-- Permiso «Cambiar entrenamiento / operativo» (MU_ENTRENAMIENTO) de Muestreadores.
--
-- Marca a un muestreador En entrenamiento u Operativo sin dar el permiso completo de editar su información
-- (AI_MA_EDITAR_MUESTREADOR, que sigue sirviendo también para esto). Se le da al rol «Área Gestión de Calidad»
-- (subgerencia de Gestión de Calidad). Solo datos (DML); se puede ejecutar más de una vez.

SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF NOT EXISTS (SELECT 1 FROM mae_permiso WHERE codigo = 'MU_ENTRENAMIENTO')
    INSERT INTO mae_permiso (codigo, nombre, modulo, submodulo, tipo, orden, habilitado)
    VALUES ('MU_ENTRENAMIENTO', N'Cambiar entrenamiento / operativo', N'Gestión de Calidad', 'MUESTREADORES', 'ACCION', 126, 1);

DECLARE @permiso INT = (SELECT id_permiso FROM mae_permiso WHERE codigo = 'MU_ENTRENAMIENTO');
DECLARE @rol INT = (SELECT id_rol FROM mae_rol WHERE nombre_rol = N'Área Gestión de Calidad');

IF @rol IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rel_rol_permiso WHERE id_rol = @rol AND id_permiso = @permiso)
    INSERT INTO rel_rol_permiso (id_rol, id_permiso) VALUES (@rol, @permiso);

-- Las sesiones de quienes tienen el rol se renuevan para tomar el permiso nuevo.
UPDATE u SET permisos_version = ISNULL(u.permisos_version, 0) + 1
FROM mae_usuario u JOIN rel_usuario_rol ur ON ur.id_usuario = u.id_usuario
WHERE ur.id_rol = @rol;

COMMIT TRANSACTION;

SELECT u.usuario, r.nombre_rol FROM rel_rol_permiso rp
JOIN mae_rol r ON r.id_rol = rp.id_rol JOIN rel_usuario_rol ur ON ur.id_rol = r.id_rol JOIN mae_usuario u ON u.id_usuario = ur.id_usuario
WHERE rp.id_permiso = (SELECT id_permiso FROM mae_permiso WHERE codigo = 'MU_ENTRENAMIENTO') AND u.habilitado = 'S';
