import {
    IconMessageCircle,
    IconFileInvoice,
    IconClipboardList,
} from '@tabler/icons-react';

export interface DynamicModuleLink {
    id: string;
    label: string;
    permission?: string | string[];
    /** Subcategoría dentro del módulo padre (ej. Gestión de Calidad: "Medio Ambiente" / "Laboratorio"). Sin ella, el enlace se muestra en la lista plana de siempre. */
    subgrupo?: string;
}

export interface DynamicModule {
    id: string;
    label: string;
    icon: string;
    group?: 'unidades' | 'gestion';
    permission?: string | string[];
    links?: DynamicModuleLink[];
}

export interface FixedModule {
    id: string;
    label: string;
    icon: typeof IconMessageCircle;
    permission?: string;
    // Igual que DynamicModule.links: si viene con ítems, el módulo se
    // renderiza como grupo desplegable en vez de como enlace plano (ver
    // Facturación, antes un sidebar propio de 230px dentro del módulo).
    links?: DynamicModuleLink[];
}

// Compartido entre Sidebar.tsx y CommandMenu.tsx — ambos necesitan el mismo
// criterio de "¿el usuario puede ver este módulo/link?" para no divergir
// (ej. que el buscador global muestre algo que el árbol del sidebar oculta).
export function hasAccess(permission: string | string[] | undefined, hasPermission: (p: string) => boolean) {
    if (!permission || permission.length === 0) return true;
    return Array.isArray(permission) ? permission.some(hasPermission) : hasPermission(permission);
}

export function canAccessModule(module: DynamicModule, hasPermission: (p: string) => boolean) {
    const hasBasePermission = hasAccess(module.permission, hasPermission);
    // Si tiene submódulos (links), OBLIGATORIAMENTE debe tener acceso a al menos uno para ver el módulo padre
    if (module.links && module.links.length > 0) {
        const canAccessAnyLink = module.links.some((link) => hasAccess(link.permission, hasPermission));
        return hasBasePermission && canAccessAnyLink;
    }
    return hasBasePermission;
}

// Módulos con iconos de Tabler, fijos (no vienen del menú dinámico del backend).
export const FIXED_TOP_MODULES: FixedModule[] = [
    { label: 'Solicitudes', icon: IconClipboardList, id: 'solicitudes' },
    // «Solicitudes de clientes» ya no está en el menú: esa bandeja vive en ADL WEB GO (/solicitudes), donde el personal de ADL con el módulo
    // «Solicitudes» las atiende. La pantalla y los avisos (notificaciones) siguen funcionando mientras dure la transición.
    { label: 'Chat / Mensajes', icon: IconMessageCircle, id: 'chat' },
    {
        label: 'Facturación', icon: IconFileInvoice, id: 'facturacion', permission: 'FAC_ACCESO',
        links: [
            { id: 'fac-dashboard', label: 'Dashboard', permission: 'FAC_DASHBOARD' },
            { id: 'fac-procesar', label: 'Procesar', permission: 'FAC_PROCESAR' },
            { id: 'fac-prefacturas', label: 'Pre-Facturas', permission: 'FAC_PREFACTURAS_VER' },
            { id: 'fac-cotizaciones', label: 'Cotizaciones', permission: 'FAC_COTIZACIONES_VER' },
            { id: 'fac-ordenes-compra', label: 'Órdenes de Compra', permission: 'FAC_OC_REGISTRAR' },
            { id: 'fac-estado-cuenta', label: 'Estado de cuenta', permission: 'FAC_PREFACTURAS_VER' },
            { id: 'fac-configuracion', label: 'Configuración', permission: 'FAC_UF_ADMIN' },
        ],
    },
    {
        label: 'Facturación Salud', icon: IconFileInvoice, id: 'facturacion_salud', permission: 'FAC_SALUD_ACCESO',
        links: [
            { id: 'fs-dashboard', label: 'Dashboard Salud', permission: 'FAC_SALUD_ACCESO' },
            { id: 'fs-procesar', label: 'Valorizar y Pre-Facturar', permission: 'FAC_SALUD_ACCESO' },
            { id: 'fs-prefacturas', label: 'Pre-Facturas Casos', permission: 'FAC_SALUD_ACCESO' },
            { id: 'fs-otras-ventas', label: 'Otras Ventas y NC/ND', permission: 'FAC_SALUD_ACCESO' },
            { id: 'fs-dte', label: 'Exportación DTE (35 Col)', permission: 'FAC_SALUD_ACCESO' },
        ],
    },
];
