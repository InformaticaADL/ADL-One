-- Permiso para configurar las asignaciones usuario↔empresa para las Solicitudes de clientes de WebClientesV2.
-- Se otorga desde el panel RBAC (igual que el resto de permisos).
IF NOT EXISTS (SELECT 1 FROM mae_permiso WHERE codigo = 'AI_SOLICITUDES_CLIENTES_CONFIG')
BEGIN
    INSERT INTO mae_permiso (codigo, nombre, modulo, submodulo, tipo, orden, habilitado)
    VALUES (
        'AI_SOLICITUDES_CLIENTES_CONFIG',
        'Configurar asignaciones de Solicitudes',
        'Administración',
        'Solicitudes de Clientes',
        'Configuración',
        2100,
        1
    );
    PRINT 'Permiso AI_SOLICITUDES_CLIENTES_CONFIG creado correctamente';
END
ELSE
BEGIN
    PRINT 'Permiso AI_SOLICITUDES_CLIENTES_CONFIG ya existe';
END
GO

-- Descripción:
-- Controla quién puede ver, crear y borrar asignaciones de empresa-área para
-- enrutar solicitudes del portal de clientes (WebClientesV2) a usuarios de ADL ONE.
-- Se otorga a jefatura/coordinación desde el panel RBAC existente.
