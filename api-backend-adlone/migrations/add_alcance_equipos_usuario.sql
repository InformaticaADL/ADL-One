-- Rol «Muestreador Sede» y alcance de equipos por usuario.
--
-- Para muestreadores de sede que entran a ADL One solo a sus equipos:
--   · Inventario de Equipos en solo consulta (EQ_CONSULTA_ALCANCE), Calendario de Vencimientos y Dashboard,
--     todo limitado a los equipos de su alcance.
--   · Verificación de Temperatura (GC_VERIF_TEMP + GC_VERIF_TEMP_FIRMAR): la hacen y la firman ellos mismos, solo
--     de los equipos de su alcance. No anulan ni corrigen errores de patrón.
--   · Solicitudes de equipos hacia el Área Técnica / Gestión de Calidad, solo de sus equipos.
--
-- El alcance (rel_usuario_alcance_equipo) lo aplica el backend (src/utils/alcanceEquipos.js):
--   SEDE         todos los equipos de esa sede.
--   RESPONSABLE  los equipos a cargo de ese muestreador.
--   MUESTREADOR  el muestreador que es el propio usuario: sus equipos y con quién firma.
-- Un usuario sin filas en la tabla no cambia: sigue viendo todo como hoy.
--
-- Usuarios (contraseña aparte, no queda en este archivo):
--   vlazo      Viviana Lazo    sus equipos + Base Villarrica + Sede Villarrica
--   bapablaza  Boris Apablaza  sus equipos + Base Villarrica + Sede Villarrica
--   mcarcamo   Mario Carcamo   sus equipos + Base Villarrica + Sede Villarrica
--   lllanos    Liseth Llanos   todos los equipos de Aysén + los suyos
--
-- Crea una tabla (DDL) y datos (DML). Se puede ejecutar más de una vez.

SET XACT_ABORT ON;

-- ── 1. Tabla del alcance ─────────────────────────────────────────────────────
IF OBJECT_ID('rel_usuario_alcance_equipo', 'U') IS NULL
BEGIN
    CREATE TABLE rel_usuario_alcance_equipo (
        id_alcance      INT IDENTITY(1, 1) NOT NULL CONSTRAINT PK_rel_usuario_alcance_equipo PRIMARY KEY,
        id_usuario      NUMERIC(10, 0) NOT NULL,
        tipo            VARCHAR(15) NOT NULL
            CONSTRAINT CK_rel_usuario_alcance_equipo_tipo CHECK (tipo IN ('SEDE', 'RESPONSABLE', 'MUESTREADOR')),
        valor           VARCHAR(20) NOT NULL,
        fecha_creacion  DATETIME NOT NULL CONSTRAINT DF_rel_usuario_alcance_equipo_fecha DEFAULT GETDATE(),
        CONSTRAINT UQ_rel_usuario_alcance_equipo UNIQUE (id_usuario, tipo, valor)
    );
END
GO

SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- ── 2. Permiso de consulta de equipos según alcance ──────────────────────────
IF NOT EXISTS (SELECT 1 FROM mae_permiso WHERE codigo = 'EQ_CONSULTA_ALCANCE')
    INSERT INTO mae_permiso (codigo, nombre, modulo, submodulo, tipo, orden, habilitado)
    VALUES ('EQ_CONSULTA_ALCANCE', N'Equipos: consultar solo los equipos asignados (alcance por sede / responsable)',
            N'Gestión de Calidad', N'Medio Ambiente', 'VISTA', 101, 1);

-- ── 3. Rol «Muestreador Sede» ────────────────────────────────────────────────
IF NOT EXISTS (SELECT 1 FROM mae_rol WHERE nombre_rol = N'Muestreador Sede')
    INSERT INTO mae_rol (nombre_rol, descripcion, estado)
    VALUES (N'Muestreador Sede',
            N'Muestreadores de sede: consultan sus equipos, hacen y firman su verificación de temperatura y envían solicitudes de equipos. Todo limitado a su alcance.',
            1);
DECLARE @rol INT = (SELECT id_rol FROM mae_rol WHERE nombre_rol = N'Muestreador Sede');

INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT @rol, p.id_permiso
FROM mae_permiso p
WHERE p.codigo IN ('EQ_CONSULTA_ALCANCE', 'GC_VERIF_TEMP', 'GC_VERIF_TEMP_FIRMAR')
  AND NOT EXISTS (SELECT 1 FROM rel_rol_permiso x WHERE x.id_rol = @rol AND x.id_permiso = p.id_permiso);

-- Menú: el módulo Gestión de Calidad y el Inventario de Equipos también se abren con EQ_CONSULTA_ALCANCE.
UPDATE mae_menu_modulo SET permissions_str = permissions_str + ',EQ_CONSULTA_ALCANCE'
WHERE id_modulo = 'gestion_calidad' AND ',' + permissions_str + ',' NOT LIKE '%,EQ_CONSULTA_ALCANCE,%';
UPDATE mae_menu_link SET permissions_str = permissions_str + ',EQ_CONSULTA_ALCANCE'
WHERE id_modulo = 'gestion_calidad' AND id_accion = 'admin-equipos-gestion'
  AND ',' + permissions_str + ',' NOT LIKE '%,EQ_CONSULTA_ALCANCE,%';

-- ── 4. Solicitudes que pueden enviar (las de equipos que envía el Área Técnica) ──
INSERT INTO rel_solicitud_tipo_permiso (id_tipo, id_rol, id_usuario, tipo_acceso)
SELECT t.id_tipo, @rol, NULL, 'ENVIO'
FROM mae_solicitud_tipo t
WHERE t.nombre IN (N'Baja de Equipo', N'Traspaso de Equipo', N'Reporte de Problema', N'Solicitud de Baja de Equipo',
                   N'Solicitud de Revisión Técnica', N'Reporte de Extravío/Robo', N'Consulta sobre Equipo')
  AND NOT EXISTS (SELECT 1 FROM rel_solicitud_tipo_permiso x WHERE x.id_tipo = t.id_tipo AND x.id_rol = @rol AND x.tipo_acceso = 'ENVIO');

-- ── 5. Usuarios ──────────────────────────────────────────────────────────────
-- Cargo «Muestreador Medio Ambiente» (el mismo de su ficha de muestreador), si existe.
DECLARE @cargo NUMERIC(10, 0) = (SELECT TOP 1 id_cargo FROM mae_muestreador WHERE id_muestreador = 21);

-- Viviana Lazo y Liseth Llanos: se reusan sus usuarios (VLAZO pasa a minúscula).
UPDATE mae_usuario SET nombre_usuario = 'vlazo', usuario = 'Viviana Lazo', correo_electronico = 'vlazo@adldiagnostic.cl',
       habilitado = 'S', id_cargo = ISNULL(id_cargo, @cargo)
WHERE id_usuario = 162;
UPDATE mae_usuario SET nombre_usuario = 'lllanos', usuario = 'Liseth Llanos', correo_electronico = 'lllanos@adldiagnostic.cl',
       habilitado = 'S', id_cargo = ISNULL(id_cargo, @cargo)
WHERE id_usuario = 354;

-- Boris Apablaza y Mario Carcamo: usuarios nuevos (mae_usuario no tiene id automático).
IF NOT EXISTS (SELECT 1 FROM mae_usuario WHERE LOWER(nombre_usuario) = 'bapablaza')
    INSERT INTO mae_usuario (id_usuario, nombre_usuario, usuario, correo_electronico, habilitado, id_cargo, permisos_version)
    SELECT ISNULL(MAX(id_usuario), 0) + 1, 'bapablaza', 'Boris Apablaza', 'bapablaza@adldiagnostic.cl', 'S', @cargo, 0 FROM mae_usuario;
IF NOT EXISTS (SELECT 1 FROM mae_usuario WHERE LOWER(nombre_usuario) = 'mcarcamo')
    INSERT INTO mae_usuario (id_usuario, nombre_usuario, usuario, correo_electronico, habilitado, id_cargo, permisos_version)
    SELECT ISNULL(MAX(id_usuario), 0) + 1, 'mcarcamo', 'Mario Carcamo', 'mcarcamo@adldiagnostic.cl', 'S', @cargo, 0 FROM mae_usuario;

DECLARE @u TABLE (id_usuario NUMERIC(10, 0), id_muestreador INT, alcance VARCHAR(10));
INSERT INTO @u (id_usuario, id_muestreador, alcance)
SELECT id_usuario, 21,   'VILLARRICA' FROM mae_usuario WHERE id_usuario = 162
UNION ALL SELECT id_usuario, 1011, 'AYSEN' FROM mae_usuario WHERE id_usuario = 354
UNION ALL SELECT id_usuario, 1005, 'VILLARRICA' FROM mae_usuario WHERE LOWER(nombre_usuario) = 'bapablaza'
UNION ALL SELECT id_usuario, 1014, 'VILLARRICA' FROM mae_usuario WHERE LOWER(nombre_usuario) = 'mcarcamo';

-- Rol
INSERT INTO rel_usuario_rol (id_usuario, id_rol)
SELECT u.id_usuario, @rol FROM @u u
WHERE NOT EXISTS (SELECT 1 FROM rel_usuario_rol x WHERE x.id_usuario = u.id_usuario AND x.id_rol = @rol);

-- ── 6. Alcance ───────────────────────────────────────────────────────────────
-- Cada uno es su propio muestreador (sus equipos y con quién firma).
INSERT INTO rel_usuario_alcance_equipo (id_usuario, tipo, valor)
SELECT u.id_usuario, 'MUESTREADOR', CAST(u.id_muestreador AS VARCHAR(20)) FROM @u u
WHERE NOT EXISTS (SELECT 1 FROM rel_usuario_alcance_equipo x WHERE x.id_usuario = u.id_usuario AND x.tipo = 'MUESTREADOR' AND x.valor = CAST(u.id_muestreador AS VARCHAR(20)));

-- Villarrica: además los equipos de Base Villarrica y Sede Villarrica.
INSERT INTO rel_usuario_alcance_equipo (id_usuario, tipo, valor)
SELECT u.id_usuario, 'RESPONSABLE', CAST(m.id_muestreador AS VARCHAR(20))
FROM @u u CROSS JOIN mae_muestreador m
WHERE u.alcance = 'VILLARRICA' AND m.nombre_muestreador IN (N'Base Villarrica', N'Sede Villarrica')
  AND NOT EXISTS (SELECT 1 FROM rel_usuario_alcance_equipo x WHERE x.id_usuario = u.id_usuario AND x.tipo = 'RESPONSABLE' AND x.valor = CAST(m.id_muestreador AS VARCHAR(20)));

-- Aysén: todos los equipos de la sede AY.
INSERT INTO rel_usuario_alcance_equipo (id_usuario, tipo, valor)
SELECT u.id_usuario, 'SEDE', 'AY' FROM @u u
WHERE u.alcance = 'AYSEN'
  AND NOT EXISTS (SELECT 1 FROM rel_usuario_alcance_equipo x WHERE x.id_usuario = u.id_usuario AND x.tipo = 'SEDE' AND x.valor = 'AY');

-- Sesiones renovadas para tomar el rol.
UPDATE mae_usuario SET permisos_version = ISNULL(permisos_version, 0) + 1
WHERE id_usuario IN (SELECT id_usuario FROM @u);

COMMIT TRANSACTION;

-- Resultado
SELECT u.id_usuario, u.nombre_usuario, u.usuario, u.correo_electronico, u.habilitado,
       (SELECT STRING_AGG(r.nombre_rol, ', ') FROM rel_usuario_rol ur JOIN mae_rol r ON r.id_rol = ur.id_rol WHERE ur.id_usuario = u.id_usuario) AS roles,
       (SELECT STRING_AGG(a.tipo + '=' + a.valor, ', ') FROM rel_usuario_alcance_equipo a WHERE a.id_usuario = u.id_usuario) AS alcance
FROM mae_usuario u
WHERE u.id_usuario IN (SELECT id_usuario FROM rel_usuario_alcance_equipo);
