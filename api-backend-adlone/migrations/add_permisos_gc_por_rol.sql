-- Migration: add_permisos_gc_por_rol
-- Acciones que hasta ahora dependían del NOMBRE del rol (Gestión de Calidad / Informática) pasan a permisos que se
-- otorgan a mano en Configurar rol / permisos (módulo «Gestión de Calidad»):
--
--   GC_QUEJAS                 Calidad: quejas y apelaciones (registro, tratamiento, listado y avisos de plazo)
--   GC_DOCUMENTOS_PROTEGIDOS  Calidad: ver los documentos protegidos
--   GC_DOCUMENTOS_PUBLICAR    Calidad: agregar o quitar documentos protegidos
--   GC_CONTRAT_PERSONAL       Contrataciones: traer muestreadores y agregar personal ya registrado
--   GC_CONTRAT_ENMENDAR       Contrataciones: enmendar un formulario completado
--   GC_CONTRAT_CARGA          Contrataciones: carga de documentos por código (PDF completo)
--   GC_CONTRAT_ELIMINAR       Contrataciones: eliminar un proceso completo
--   GC_EQ_OBS_ELIMINADAS      Equipos: ver las observaciones de historial eliminadas
--   GC_PM_SOPORTE             Puesta en Marcha: soporte (rellenar desde la web, firmar ambas partes, corregir ajenas)
--   GC_ALCANCE_EQUIPOS        Usuarios: asignar el alcance de equipos (sedes y responsables)
--
-- Para que nadie pierda lo que ya hacía, cada permiso se asigna a los roles que hoy lo tienen por su nombre:
--   · Gestión de Calidad sin MAM, e Informática         → GC_QUEJAS, GC_DOCUMENTOS_PROTEGIDOS
--   · Gestión de Calidad (con MAM), e Informática        → GC_CONTRAT_PERSONAL, GC_CONTRAT_ENMENDAR, GC_CONTRAT_CARGA,
--                                                           GC_EQ_OBS_ELIMINADAS
--   · Informática                                         → GC_DOCUMENTOS_PUBLICAR, GC_CONTRAT_ELIMINAR, GC_PM_SOPORTE,
--                                                           GC_ALCANCE_EQUIPOS
-- Después se ajustan rol por rol. Mientras esta migración no se ejecute, la aplicación sigue usando el nombre del rol
-- (src/utils/permisosCalidad.js). Al final lista qué roles y usuarios quedaron con cada permiso.
-- Se puede ejecutar más de una vez. Los permisos van en la sesión: el menú cambia cuando cada usuario vuelve a entrar.

SET XACT_ABORT ON;

DECLARE @p TABLE (codigo VARCHAR(50), submodulo VARCHAR(100), nombre NVARCHAR(200), orden INT);
INSERT INTO @p VALUES
    ('GC_QUEJAS', 'CALIDAD', N'Calidad: quejas y apelaciones (registro, tratamiento, listado y avisos de plazo)', 150),
    ('GC_DOCUMENTOS_PROTEGIDOS', 'CALIDAD', N'Calidad: ver los documentos protegidos', 151),
    ('GC_DOCUMENTOS_PUBLICAR', 'CALIDAD', N'Calidad: agregar o quitar documentos protegidos', 152),
    ('GC_CONTRAT_PERSONAL', 'CONTRATACIONES', N'Contrataciones: traer muestreadores y agregar personal ya registrado', 153),
    ('GC_CONTRAT_ENMENDAR', 'CONTRATACIONES', N'Contrataciones: enmendar un formulario completado', 154),
    ('GC_CONTRAT_CARGA', 'CONTRATACIONES', N'Contrataciones: carga de documentos por código (PDF completo)', 155),
    ('GC_CONTRAT_ELIMINAR', 'CONTRATACIONES', N'Contrataciones: eliminar un proceso completo', 156),
    ('GC_EQ_OBS_ELIMINADAS', 'EQUIPOS', N'Equipos: ver las observaciones de historial eliminadas', 157),
    ('GC_PM_SOPORTE', 'PUESTA EN MARCHA', N'Puesta en Marcha: soporte (rellenar desde la web, firmar ambas partes, corregir ajenas)', 158),
    ('GC_ALCANCE_EQUIPOS', 'USUARIOS', N'Usuarios: asignar el alcance de equipos (sedes y responsables)', 159);

INSERT INTO mae_permiso (codigo, modulo, submodulo, nombre, tipo, orden, habilitado)
SELECT n.codigo, N'Gestión de Calidad', n.submodulo, n.nombre, 'ACCION', n.orden, 1
FROM @p n
WHERE NOT EXISTS (SELECT 1 FROM mae_permiso x WHERE x.codigo = n.codigo);
GO

-- Roles por área (sin distinguir tildes ni mayúsculas), con la misma regla que src/utils/areasRoles.js.
DECLARE @informatica TABLE (id_rol NUMERIC(10, 0));
INSERT INTO @informatica
SELECT id_rol FROM mae_rol WHERE nombre_rol COLLATE Latin1_General_CI_AI LIKE '%informatica%';

-- Gestión de Calidad, incluida la de Medio Ambiente (rol «Área Gestión de Calidad MAM»).
DECLARE @calidad TABLE (id_rol NUMERIC(10, 0));
INSERT INTO @calidad
SELECT id_rol FROM mae_rol WHERE nombre_rol COLLATE Latin1_General_CI_AI LIKE '%gestion de calidad%'
UNION SELECT id_rol FROM @informatica;

-- Sistema de calidad: Gestión de Calidad sin la de Medio Ambiente.
DECLARE @sistema TABLE (id_rol NUMERIC(10, 0));
INSERT INTO @sistema
SELECT id_rol FROM mae_rol
WHERE nombre_rol COLLATE Latin1_General_CI_AI LIKE '%gestion de calidad%'
  AND (' ' + nombre_rol + ' ') COLLATE Latin1_General_CI_AI NOT LIKE '%[^a-z]mam[^a-z]%'
  AND nombre_rol COLLATE Latin1_General_CI_AI NOT LIKE '%medio ambiente%'
UNION SELECT id_rol FROM @informatica;

INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT a.id_rol, p.id_permiso
FROM (
    SELECT id_rol, 'GC_QUEJAS' AS codigo FROM @sistema
    UNION SELECT id_rol, 'GC_DOCUMENTOS_PROTEGIDOS' FROM @sistema
    UNION SELECT id_rol, 'GC_CONTRAT_PERSONAL' FROM @calidad
    UNION SELECT id_rol, 'GC_CONTRAT_ENMENDAR' FROM @calidad
    UNION SELECT id_rol, 'GC_CONTRAT_CARGA' FROM @calidad
    UNION SELECT id_rol, 'GC_EQ_OBS_ELIMINADAS' FROM @calidad
    UNION SELECT id_rol, 'GC_DOCUMENTOS_PUBLICAR' FROM @informatica
    UNION SELECT id_rol, 'GC_CONTRAT_ELIMINAR' FROM @informatica
    UNION SELECT id_rol, 'GC_PM_SOPORTE' FROM @informatica
    UNION SELECT id_rol, 'GC_ALCANCE_EQUIPOS' FROM @informatica
) a
JOIN mae_permiso p ON p.codigo = a.codigo
WHERE NOT EXISTS (SELECT 1 FROM rel_rol_permiso x WHERE x.id_rol = a.id_rol AND x.id_permiso = p.id_permiso);
GO

-- Quiénes quedaron con cada permiso (rol y usuarios habilitados).
SELECT p.codigo, r.nombre_rol, u.nombre_usuario, u.usuario
FROM rel_rol_permiso rp
JOIN mae_permiso p ON p.id_permiso = rp.id_permiso
JOIN mae_rol r ON r.id_rol = rp.id_rol
LEFT JOIN rel_usuario_rol ur ON ur.id_rol = r.id_rol
LEFT JOIN mae_usuario u ON u.id_usuario = ur.id_usuario AND u.habilitado = 'S'
WHERE p.codigo IN ('GC_QUEJAS', 'GC_DOCUMENTOS_PROTEGIDOS', 'GC_DOCUMENTOS_PUBLICAR', 'GC_CONTRAT_PERSONAL', 'GC_CONTRAT_ENMENDAR',
                   'GC_CONTRAT_CARGA', 'GC_CONTRAT_ELIMINAR', 'GC_EQ_OBS_ELIMINADAS', 'GC_PM_SOPORTE', 'GC_ALCANCE_EQUIPOS')
ORDER BY p.codigo, r.nombre_rol, u.usuario;
