-- El Área Técnica de Medio Ambiente también gestiona las competencias de los muestreadores, igual que Gestión de
-- Calidad: habilitarlas, llevar el proceso completo en digital o cargar los documentos escaneados (permiso MU_COMPETENCIAS).
SET XACT_ABORT ON;

INSERT INTO rel_rol_permiso (id_rol, id_permiso)
SELECT r.id_rol, p.id_permiso
FROM mae_rol r
JOIN mae_permiso p ON p.codigo = 'MU_COMPETENCIAS'
WHERE r.nombre_rol COLLATE Latin1_General_CI_AI = 'Area Tecnica MAM'
  AND NOT EXISTS (SELECT 1 FROM rel_rol_permiso x WHERE x.id_rol = r.id_rol AND x.id_permiso = p.id_permiso);

-- Quiénes quedaron con el permiso.
SELECT r.nombre_rol, u.nombre_usuario
FROM rel_rol_permiso rp
JOIN mae_permiso p ON p.id_permiso = rp.id_permiso
JOIN mae_rol r ON r.id_rol = rp.id_rol
LEFT JOIN rel_usuario_rol ur ON ur.id_rol = r.id_rol
LEFT JOIN mae_usuario u ON u.id_usuario = ur.id_usuario AND u.habilitado = 'S'
WHERE p.codigo = 'MU_COMPETENCIAS'
ORDER BY r.nombre_rol, u.nombre_usuario;
