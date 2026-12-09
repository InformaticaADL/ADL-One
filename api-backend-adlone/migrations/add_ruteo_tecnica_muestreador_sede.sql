-- Ruteo de solicitudes de los Muestreadores de Sede (rol 28) hacia el Área Técnica.
--
-- Qué hace el sistema (código, urs.service.js -> createRequest):
--   Cuando un Muestreador de Sede (rol 28) envía CUALQUIER solicitud, esta:
--     1) queda con area_actual = 'TECNICA', y
--     2) se registra una DERIVACIÓN automática al rol "Área Técnica MAM" (id 3).
--   Gracias a (2), el Área Técnica la ve en su bandeja y puede APROBAR/CERRAR, RECHAZAR
--   o DERIVAR a Gestión de Calidad (o a donde corresponda), porque las solicitudes
--   derivadas a su rol las puede gestionar (canActOnRequest / getRequests).
--
-- Importante: NO se le da al Área Técnica permiso de GESTIÓN global sobre estos tipos,
-- justamente para que SOLO vea las solicitudes de los muestreadores de sede (las que se
-- le derivan) y no las que envían otros usuarios. La visibilidad se logra por la
-- derivación, no por el tipo.
--
-- Esta config solo agrega el DESTINO de derivación "Gestión de Calidad" en los tipos que
-- hoy no lo tenían (2, 3, 5, 6), para que el Área Técnica pueda elegir "derivar a Calidad"
-- desde la interfaz. Los tipos 10, 11 y 14 ya lo tenían.
--
-- Roles:  3 = Área Técnica MAM | 5 = Área Gestión de Calidad | 25 = Área Gestión de Calidad MAM
--
-- Idempotente: se puede ejecutar varias veces sin duplicar filas.

SET NOCOUNT ON;

DECLARE @tipos TABLE (id_tipo INT);
INSERT INTO @tipos (id_tipo) VALUES (2), (3), (5), (6);

-- 0) Limpieza: quitar un posible GESTIÓN global del Área Técnica (rol 3) sobre estos tipos.
--    (Daría al Área Técnica visibilidad de TODAS las solicitudes del tipo, no solo las
--     derivadas desde los muestreadores de sede.) La visibilidad se da por derivación.
DELETE p
FROM rel_solicitud_tipo_permiso p
JOIN @tipos t ON t.id_tipo = p.id_tipo
WHERE p.id_rol = 3 AND p.tipo_acceso = 'GESTION';

-- 1) Destino de derivación: el Área Técnica puede derivar estos tipos a Gestión de Calidad
--    (rol 5) y GC MAM (rol 25). Alimenta el selector "derivar a" de la interfaz.
INSERT INTO rel_solicitud_tipo_permiso (id_tipo, id_rol, id_usuario, tipo_acceso)
SELECT t.id_tipo, r.id_rol, NULL, 'DESTINO_DERIVACION'
FROM @tipos t
CROSS JOIN (VALUES (5), (25)) AS r(id_rol)
WHERE NOT EXISTS (
    SELECT 1 FROM rel_solicitud_tipo_permiso p
    WHERE p.id_tipo = t.id_tipo AND p.id_rol = r.id_rol AND p.tipo_acceso = 'DESTINO_DERIVACION'
);

-- Verificación
SELECT p.id_tipo, st.nombre AS tipo, p.tipo_acceso, p.id_rol, r.nombre_rol
FROM rel_solicitud_tipo_permiso p
LEFT JOIN mae_solicitud_tipo st ON st.id_tipo = p.id_tipo
LEFT JOIN mae_rol r ON r.id_rol = p.id_rol
WHERE p.id_tipo IN (2, 3, 5, 6) AND p.tipo_acceso IN ('GESTION', 'DESTINO_DERIVACION')
ORDER BY p.id_tipo, p.tipo_acceso, p.id_rol;
