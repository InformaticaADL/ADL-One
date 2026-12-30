-- Migration: add_permiso_eq_consulta
-- EQ_CONSULTA: ver el Inventario de Equipos en SOLO LECTURA (lista, ficha técnica OI-FoGe-22, historial por año,
-- QR y expediente), todas las sedes, sin crear/editar/aprobar/eliminar. Pensado para el Área Técnica de Medio Ambiente.
-- Se asigna a los roles del Área Técnica (Área Técnica MAM, Área Coordinación MAM, Gerencia Técnica).
-- Se puede ejecutar más de una vez.

IF NOT EXISTS (SELECT 1 FROM mae_permiso WHERE codigo = 'EQ_CONSULTA')
    INSERT INTO mae_permiso (codigo, modulo, submodulo, nombre, tipo, orden, habilitado)
    VALUES ('EQ_CONSULTA', 'Gestión de Calidad', 'EQUIPOS',
            N'Equipos: ver el inventario completo en solo lectura (ficha técnica, historial, QR y expediente)', 'VISTA', 107, 1);
GO

INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT r.id_rol, p.id_permiso
FROM mae_rol r
CROSS JOIN mae_permiso p
WHERE p.codigo = 'EQ_CONSULTA'
  AND (r.nombre_rol COLLATE Latin1_General_CI_AI LIKE '%tecnica mam%'
    OR r.nombre_rol COLLATE Latin1_General_CI_AI LIKE '%coordinacion mam%'
    OR r.nombre_rol COLLATE Latin1_General_CI_AI LIKE '%gerencia tecnica%')
  AND NOT EXISTS (SELECT 1 FROM rel_rol_permiso x WHERE x.id_rol = r.id_rol AND x.id_permiso = p.id_permiso);
GO
