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

/**
 * Enriquece el menú dinámico del backend con las unidades/submódulos definidos en frontend
 * (Gerencia Técnica, Biología Molecular y Estadística).
 */
export function enrichDynamicModules(
    dynamicModules: DynamicModule[],
    user: { username?: string | null; permissions?: string[] } | null | undefined,
    hasPermission: (p: string) => boolean
): DynamicModule[] {
    const isFernandoB = (user?.username || '').trim().toUpperCase() === 'FERNANDOB';
    const isInformatica = hasPermission('INF_ACCESO') || (user?.permissions || []).includes('INF_ACCESO');
    const canAccessHistorico = isFernandoB || isInformatica;

    const baseDynamicModules = [...dynamicModules];

    if (!baseDynamicModules.some((m) => m.id === 'gerencia_tecnica')) {
        baseDynamicModules.push({
            id: 'gerencia_tecnica',
            label: 'Gerencia Técnica',
            icon: 'IconMicroscope',
            group: 'unidades',
            links: [],
        });
    }

    if (!baseDynamicModules.some((m) => m.id === 'estadistica')) {
        baseDynamicModules.push({
            id: 'estadistica',
            label: 'Estadística',
            icon: 'IconChartPie',
            group: 'unidades',
            permission: 'EST_ACCESO',
        });
    }

    return baseDynamicModules.map((m) => {
        if (m.id === 'gerencia_tecnica') {
            const links: DynamicModuleLink[] = [
                { id: 'gt-tiempos-respuesta', label: 'Tiempos de Respuesta' },
            ];
            if (canAccessHistorico) {
                links.unshift({ id: 'bm-historico', label: 'Biología Molecular Histórico' });
            }
            return {
                ...m,
                label: 'Gerencia Técnica',
                icon: 'IconMicroscope',
                group: 'unidades',
                links: canAccessHistorico ? links : [],
            };
        }
        if (m.id === 'biologia_molecular') {
            return {
                ...m,
                links: [
                    { id: 'bm-consulta', label: 'Consulta de Muestras', permission: 'BM_ACCESO' },
                ],
            };
        }
        if (m.id === 'estadistica') {
            return {
                ...m,
                links: [
                    { id: 'est-planillas-sernapesca', label: 'Planillas Sernapesca', permission: 'EST_ACCESO' },
                    { id: 'est-confirmacion-sifa', label: 'Confirmación SIFA', permission: 'EST_ACCESO' },
                ],
            };
        }
        return m;
    });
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
