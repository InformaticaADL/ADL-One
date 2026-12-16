// Gestión de Calidad › Medio Ambiente › Equipos: qué tarjetas del panel ve cada usuario. Lo usan el panel (AdminGcHub) y el
// manual de usuario, para que el manual muestre exactamente las mismas pantallas.

/**
 * Qué tarjetas del panel de Equipos (Gestión de Calidad › Medio Ambiente › Equipos) ve un usuario. Exportada para que el
 * manual de usuario muestre exactamente las mismas pantallas que el panel.
 */
export const equipoVisible = (id: string, hasPermission: (p: string | string[]) => boolean): boolean => {
    const GC_ACCESS = hasPermission('GC_ACCESO') || hasPermission('GC_EQUIPOS') || hasPermission('MA_A_GEST_EQUIPO');
    // Rol «Muestreador Sede»: solo consulta sus equipos (el backend limita todo a su alcance). Ve el inventario, el
    // calendario y la verificación de temperatura; nada más de Gestión de Calidad.
    if (!GC_ACCESS && hasPermission('EQ_CONSULTA_ALCANCE')) {
        if (id === 'gc-verificacion-temperatura') return hasPermission('GC_VERIF_TEMP');
        return id === 'admin-equipos-gestion' || id === 'gc-calendario-vencimientos';
    }
    if (id === 'gc-verificacion-temperatura') return hasPermission('GC_VERIF_TEMP');
    // Mismo permiso de lectura que las fichas en el backend (permisoFichas).
    if (id === 'gc-archivo-fichas') return GC_ACCESS || hasPermission('GC_VERIF_TEMP');
    if (id === 'gc-nuevo-equipo') return GC_ACCESS && hasPermission('AI_MA_CREAR_EQUIPO');
    // Puesta en Marcha y caudal: también quien firma por un área (Área Técnica crea y envía; la otra área aprueba).
    if (id === 'gc-puesta-marcha' || id === 'gc-verificacion-caudal') return GC_ACCESS || hasPermission('GC_PM_FIRMA_CALIDAD'); // Área Técnica las tiene en la unidad Medio Ambiente
    if (id === 'gc-traspasos') return GC_ACCESS;
    // Préstamos: Gestión de Calidad y Área Técnica (quien firma puestas en marcha o gestiona solicitudes de equipos).
    if (id === 'gc-prestamos') return GC_ACCESS || hasPermission(['GC_PM_FIRMA_TECNICA', 'GC_PM_FIRMA_CALIDAD', 'AI_MA_SOLICITUDES']);
    // Verificaciones de terreno: mientras la migración no cree el permiso, basta el acceso de Gestión de Calidad.
    if (id === 'gc-verif-equipos-campo' || id === 'gc-verif-mau' || id === 'gc-lista-materiales') return hasPermission('MA_VERIF_TERRENO') || GC_ACCESS;
    // RB-08: removido AI_MA_ADMIN_ACCESO
    if (id === 'admin-equipos-gestion' || id === 'gc-dashboard-equipos' || id === 'gc-calendario-vencimientos') return GC_ACCESS;
    return false;
};
/** Las tarjetas del panel de Equipos, en su orden. */
export const PANTALLAS_EQUIPOS = ['admin-equipos-gestion', 'gc-nuevo-equipo', 'gc-traspasos', 'gc-prestamos', 'gc-dashboard-equipos', 'gc-calendario-vencimientos',
    'gc-puesta-marcha', 'gc-verificacion-temperatura', 'gc-verificacion-caudal', 'gc-verif-equipos-campo', 'gc-verif-mau', 'gc-lista-materiales', 'gc-archivo-fichas'];
