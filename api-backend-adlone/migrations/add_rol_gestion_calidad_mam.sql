-- Rol «Área Gestión de Calidad MAM»: Gestión de Calidad de Medio Ambiente.
--
-- Hace lo mismo que «Área Gestión de Calidad» en Medio Ambiente (equipos, verificaciones, puesta en marcha, V°B° de
-- caudal, traspasos, muestreadores, solicitudes de equipos y sus avisos), pero en la unidad Gestión de Calidad solo ve
-- «Gestión de Calidad Medio Ambiente» y «Muestreadores»: no entra a la subsección Calidad (quejas y apelaciones,
-- auditorías, acciones correctivas, documentos). Eso lo decide el nombre del rol (utils/areasRoles.js →
-- veSistemaCalidad) y que no tiene los permisos GC_AUDITORIAS ni GC_AUDITORIAS_EDITAR.
--
-- Pasa a Manuel Sanchez (msanchez) de «Área Gestión de Calidad» a este rol. Solo datos (DML); se puede ejecutar
-- más de una vez.

SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @base INT = (SELECT id_rol FROM mae_rol WHERE nombre_rol = N'Área Gestión de Calidad');
IF @base IS NULL THROW 50001, N'No existe el rol «Área Gestión de Calidad».', 1;

IF NOT EXISTS (SELECT 1 FROM mae_rol WHERE nombre_rol = N'Área Gestión de Calidad MAM')
    INSERT INTO mae_rol (nombre_rol, descripcion, estado)
    VALUES (N'Área Gestión de Calidad MAM',
            N'Gestión de Calidad de Medio Ambiente: equipos, verificaciones, puesta en marcha y muestreadores. No ve la subsección Calidad.',
            1);
DECLARE @mam INT = (SELECT id_rol FROM mae_rol WHERE nombre_rol = N'Área Gestión de Calidad MAM');

-- Permisos: los de Gestión de Calidad, menos los de la subsección Calidad.
INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT @mam, rp.id_permiso
FROM rel_rol_permiso rp JOIN mae_permiso p ON p.id_permiso = rp.id_permiso
WHERE rp.id_rol = @base
  AND p.codigo NOT IN ('GC_AUDITORIAS', 'GC_AUDITORIAS_EDITAR')
  AND NOT EXISTS (SELECT 1 FROM rel_rol_permiso x WHERE x.id_rol = @mam AND x.id_permiso = rp.id_permiso);

-- Avisos de solicitudes de equipos (todos los del rol base son de Medio Ambiente).
INSERT INTO rel_evento_destinatario (id_evento, id_usuario, id_rol, tipo_envio)
SELECT d.id_evento, NULL, @mam, d.tipo_envio
FROM rel_evento_destinatario d
WHERE d.id_rol = @base
  AND NOT EXISTS (SELECT 1 FROM rel_evento_destinatario x WHERE x.id_rol = @mam AND x.id_evento = d.id_evento AND x.tipo_envio = d.tipo_envio);

-- Solicitudes que gestiona, deriva o recibe (equipos y muestreadores).
INSERT INTO rel_solicitud_tipo_permiso (id_tipo, id_rol, id_usuario, tipo_acceso)
SELECT s.id_tipo, @mam, NULL, s.tipo_acceso
FROM rel_solicitud_tipo_permiso s
WHERE s.id_rol = @base
  AND NOT EXISTS (SELECT 1 FROM rel_solicitud_tipo_permiso x WHERE x.id_rol = @mam AND x.id_tipo = s.id_tipo AND x.tipo_acceso = s.tipo_acceso);

INSERT INTO mae_solicitud_tipo_permiso (id_tipo, id_usuario, id_rol, accion, fecha_asignacion)
SELECT s.id_tipo, NULL, @mam, s.accion, GETDATE()
FROM mae_solicitud_tipo_permiso s
WHERE s.id_rol = @base
  AND NOT EXISTS (SELECT 1 FROM mae_solicitud_tipo_permiso x WHERE x.id_rol = @mam AND x.id_tipo = s.id_tipo AND x.accion = s.accion);

-- Manuel Sanchez pasa al rol nuevo. Su sesión se renueva sola (permisos_version) para tomar los cambios.
DECLARE @manuel NUMERIC(10, 0) = (SELECT id_usuario FROM mae_usuario WHERE nombre_usuario = 'msanchez');
IF @manuel IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM rel_usuario_rol WHERE id_usuario = @manuel AND id_rol = @mam)
        INSERT INTO rel_usuario_rol (id_usuario, id_rol) VALUES (@manuel, @mam);
    DELETE FROM rel_usuario_rol WHERE id_usuario = @manuel AND id_rol = @base;
    UPDATE mae_usuario SET permisos_version = ISNULL(permisos_version, 0) + 1 WHERE id_usuario = @manuel;
END

COMMIT TRANSACTION;

SELECT r.id_rol, r.nombre_rol,
       (SELECT COUNT(*) FROM rel_rol_permiso x WHERE x.id_rol = r.id_rol) AS permisos,
       (SELECT COUNT(*) FROM rel_evento_destinatario x WHERE x.id_rol = r.id_rol) AS avisos,
       (SELECT COUNT(*) FROM rel_solicitud_tipo_permiso x WHERE x.id_rol = r.id_rol) AS solicitudes,
       (SELECT COUNT(*) FROM rel_usuario_rol x WHERE x.id_rol = r.id_rol) AS usuarios
FROM mae_rol r WHERE r.nombre_rol IN (N'Área Gestión de Calidad', N'Área Gestión de Calidad MAM');
