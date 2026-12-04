import React from 'react';
import { IconDeviceDesktop, IconSettings, IconChartBar, IconCalendarEvent, IconTemperature, IconArchive, IconCalendarCheck, IconPackageImport, IconPlayerPlay, IconDroplet, IconMessageReport, IconGavel, IconListDetails, IconClipboardCheck, IconClipboardList, IconFlask, IconDeviceAnalytics, IconChecklist, IconArrowsExchange, IconShieldLock, IconUsers } from '@tabler/icons-react';
import { useAuth } from '../../../contexts/AuthContext';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { HubGrid, type HubOption } from '../components/HubGrid';
import { esAreaSistemaCalidad } from '../utils/areasRoles';

interface Props {
    onNavigate: (view: string) => void;
    onBack: () => void;
    /** Qué panel de Gestión de Calidad mostrar: Equipos MAM, Técnicos (de Medio Ambiente), Calidad (quejas y apelaciones) o Laboratorio (sin los suyos propios todavía). */
    seccion: 'mam' | 'tec' | 'cal' | 'lab';
}

// Calidad: submódulos del sistema de gestión de calidad. Sus datos viven en la base de ADLWeb
// y también se administran desde el panel de ADLWeb.
const OPCIONES_CALIDAD: HubOption[] = [
    {
        id: 'gc-dashboard',
        label: 'Dashboard',
        icon: <IconChartBar size={20} stroke={1.75} />,
        description: 'Resumen ejecutivo: auditorías, acciones correctivas, quejas y apelaciones con métricas clave.',
        grupo: 'Visión General',
    },
    {
        id: 'gc-quejas',
        label: 'Quejas',
        icon: <IconMessageReport size={20} stroke={1.75} />,
        description: 'Registro de quejas con su historial: evaluación, tratamiento, acciones correctivas y notificaciones (OI-FoGe-05).',
        grupo: 'Quejas y apelaciones (NCh-ISO/IEC 17025 cl. 7.9)',
    },
    {
        id: 'gc-apelaciones',
        label: 'Apelaciones',
        icon: <IconGavel size={20} stroke={1.75} />,
        description: 'Registro de apelaciones con su historial: reunión de análisis, evaluación, tratamiento y notificaciones (OI-FoGe-05).',
        grupo: 'Quejas y apelaciones (NCh-ISO/IEC 17025 cl. 7.9)',
    },
    {
        id: 'gc-listado-qa',
        label: 'Listado',
        icon: <IconListDetails size={20} stroke={1.75} />,
        description: 'Listado de quejas y apelaciones internas y externas (OI-FoGe-06) en PDF. Los casos cerrados se archivan en ADL-One.',
        grupo: 'Quejas y apelaciones (NCh-ISO/IEC 17025 cl. 7.9)',
    },
    {
        id: 'gc-programa-auditoria',
        label: 'Programa Anual',
        icon: <IconCalendarCheck size={20} stroke={1.75} />,
        description: 'Programa Anual de Auditorías Internas (OI-FoGe-07): qué elemento del sistema de calidad se audita cada mes.',
        grupo: 'Auditorías Internas (ISO 17020)',
    },
    {
        id: 'gc-auditorias',
        label: 'Auditorías',
        icon: <IconClipboardCheck size={20} stroke={1.75} />,
        description: 'Plan (OI-FoGe-08), Reunión Inicial y Final (OI-FoGe-10), Hallazgos (OI-FoGe-09) e Informe (OI-FoGe-11) de cada auditoría.',
        grupo: 'Auditorías Internas (ISO 17020)',
    },
    {
        id: 'gc-acciones',
        label: 'Acciones Correctivas',
        icon: <IconClipboardList size={20} stroke={1.75} />,
        description: 'Acción Correctiva (OI-FoGe-02): de una no conformidad de auditoría u otro origen, con sus seguimientos y eficacia.',
        grupo: 'Auditorías Internas (ISO 17020)',
    },
    {
        id: 'gc-revision-documental',
        label: 'Revisión documental',
        icon: <IconCalendarCheck size={20} stroke={1.75} />,
        description: 'Versión, vigencia y fecha de revisión anual de los formularios (equipos, calidad y terreno), con su formato.',
        grupo: 'Documentación',
    },
    {
        id: 'gc-documentos-protegidos',
        label: 'Documentos',
        icon: <IconShieldLock size={20} stroke={1.75} />,
        description: 'Documentos de consulta del área. Solo se pueden ver: no se descargan, guardan ni imprimen.',
        grupo: 'Documentación',
    },
];

export const AdminGcHub: React.FC<Props> = ({ onNavigate, onBack, seccion }) => {
    const { hasPermission, user } = useAuth();

    const GC_ACCESS = hasPermission('GC_ACCESO') || hasPermission('GC_EQUIPOS') || hasPermission('MA_A_GEST_EQUIPO');
    // Rol «Muestreador Sede»: solo consulta sus equipos (el backend limita todo a su alcance). Ve el inventario, el
    // calendario y la verificación de temperatura; nada más de Gestión de Calidad.
    const SOLO_ALCANCE = !GC_ACCESS && hasPermission('EQ_CONSULTA_ALCANCE');

    const OPTIONS: HubOption[] = [
        {
            id: 'admin-equipos-gestion',
            label: 'Inventario de Equipos',
            icon: (
                <div className="relative">
                    <IconDeviceDesktop size={19} stroke={1.75} />
                    <IconSettings size={11} className="absolute -bottom-0.5 -right-0.5 rounded-full bg-background text-primary" />
                </div>
            ),
            description: 'Inventario, configuración y mantenimiento preventivo de equipos.',
            grupo: 'Equipos',
        },
        {
            id: 'gc-nuevo-equipo',
            label: 'Nuevo Equipo',
            icon: <IconPackageImport size={20} stroke={1.75} />,
            description: 'Ingreso de un equipo al inventario: tipo existente (código automático) o equipo nuevo.',
            grupo: 'Equipos',
        },
        {
            id: 'gc-traspasos',
            label: 'Traspaso de Equipos',
            icon: <IconArrowsExchange size={20} stroke={1.75} />,
            description: 'Fichas de entrega (OI-FoGe-36) de cada traspaso: completados o en proceso de firma. Nuevo traspaso con buscador de equipos.',
            grupo: 'Equipos',
        },
        {
            id: 'gc-dashboard-equipos',
            label: 'Dashboard',
            icon: <IconChartBar size={20} stroke={1.75} />,
            description: 'Resumen general, dashboard de equipos y estadística de temperaturas.',
            grupo: 'Equipos',
        },
        {
            id: 'gc-calendario-vencimientos',
            label: 'Calendario de Vencimientos',
            icon: <IconCalendarEvent size={20} stroke={1.75} />,
            description: 'Vista mensual de vencimientos de equipos con alertas por proximidad.',
            grupo: 'Equipos',
        },
        {
            id: 'gc-puesta-marcha',
            label: 'Puesta en Marcha',
            icon: <IconPlayerPlay size={20} stroke={1.75} />,
            description: 'Recepción, puesta en marcha y verificación de equipos (OI-FoGe-42), con firma de Área Técnica y Calidad.',
            grupo: 'Verificaciones',
        },
        {
            id: 'gc-verificacion-temperatura',
            label: 'Verificación de Temperatura',
            icon: <IconTemperature size={20} stroke={1.75} />,
            description: 'Formulario OI-FoGe-39: mediciones, firma del muestreador y PDF en el equipo.',
            grupo: 'Verificaciones',
        },
        {
            id: 'gc-verificacion-caudal',
            label: 'Verificación Sonda Caudal',
            icon: <IconDroplet size={20} stroke={1.75} />,
            description: 'Formulario OI-FoGe-30: verificación semestral (±10 %) de sondas de caudal contra el molinete, con V°B°.',
            grupo: 'Verificaciones',
        },
        {
            id: 'gc-verif-equipos-campo',
            label: 'Verificación pH, Oxígeno y Cloro',
            icon: <IconFlask size={20} stroke={1.75} />,
            description: 'Formulario OI-FoGe-26: revisión de las fichas que completó el muestreador. Solo consulta.',
            grupo: 'Verificaciones',
        },
        {
            id: 'gc-verif-mau',
            label: 'Muestreador Automático',
            icon: <IconDeviceAnalytics size={20} stroke={1.75} />,
            description: 'Formulario OI-FoMa-03: revisión de las fichas que completó el muestreador. Solo consulta.',
            grupo: 'Verificaciones',
        },
        {
            id: 'gc-lista-materiales',
            label: 'Materiales y EPP',
            icon: <IconChecklist size={20} stroke={1.75} />,
            description: 'Formulario OI-FoMa-19: revisión de las fichas que completó el muestreador. Solo consulta.',
            grupo: 'Verificaciones',
        },
        {
            id: 'gc-archivo-fichas',
            label: 'Archivo de Fichas',
            icon: <IconArchive size={20} stroke={1.75} />,
            description: 'Fichas guardadas de los equipos (OI-FoGe-22/24/36/42) por año de vigencia, formulario y sede.',
            grupo: 'Documentación',
        },
    ];

    const visibleOptions = OPTIONS.filter(opt => {
        if (SOLO_ALCANCE) {
            if (opt.id === 'gc-verificacion-temperatura') return hasPermission('GC_VERIF_TEMP');
            return opt.id === 'admin-equipos-gestion' || opt.id === 'gc-calendario-vencimientos';
        }
        if (opt.id === 'gc-verificacion-temperatura') return hasPermission('GC_VERIF_TEMP');
        // Mismo permiso de lectura que las fichas en el backend (permisoFichas).
        if (opt.id === 'gc-archivo-fichas') return GC_ACCESS || hasPermission('GC_VERIF_TEMP');
        if (opt.id === 'gc-nuevo-equipo') return GC_ACCESS && hasPermission('AI_MA_CREAR_EQUIPO');
        // Puesta en Marcha y caudal: también quien firma por un área (Área Técnica crea y envía; la otra área aprueba).
        if (opt.id === 'gc-puesta-marcha' || opt.id === 'gc-verificacion-caudal') return GC_ACCESS || hasPermission('GC_PM_FIRMA_CALIDAD'); // Área Técnica las tiene en la unidad Medio Ambiente
        if (opt.id === 'gc-traspasos') return GC_ACCESS;
        // Verificaciones de terreno: mientras la migración no cree el permiso, basta el acceso de Gestión de Calidad.
        if (opt.id === 'gc-verif-equipos-campo' || opt.id === 'gc-verif-mau' || opt.id === 'gc-lista-materiales') {
            return hasPermission('MA_VERIF_TERRENO') || GC_ACCESS;
        }
        if (opt.id === 'admin-equipos-gestion' || opt.id === 'gc-dashboard-equipos' || opt.id === 'gc-calendario-vencimientos') {
            // RB-08: removido AI_MA_ADMIN_ACCESO
            return GC_ACCESS;
        }
        return false;
    });

    if (seccion === 'cal') {
        return (
            <div className="shadcn-scope w-full p-4 md:p-6">
                <PageHeader
                    title="Gestión de Calidad · Calidad"
                    subtitle="Sistema de gestión de calidad del laboratorio."
                    onBack={onBack}
                    breadcrumbItems={[{ label: 'Calidad' }]}
                />
                <HubGrid
                    options={esAreaSistemaCalidad(user?.roles) ? OPCIONES_CALIDAD : []}
                    onNavigate={onNavigate}
                    emptyText="Esta sección es exclusiva del área de Gestión de Calidad."
                />
            </div>
        );
    }

    // Técnicos de Gestión de Calidad Medio Ambiente: el personal técnico (hoy, los muestreadores).
    if (seccion === 'tec') {
        const opcionesTecnicos: HubOption[] = [
            {
                id: 'admin-muestreadores',
                label: 'Muestreadores',
                icon: <IconUsers size={20} stroke={1.75} />,
                description: 'Muestreadores activos, su firma, su estado (en entrenamiento u operativo) y sus datos.',
                grupo: 'Técnicos',
            },
        ].filter(() => hasPermission(['MA_MUESTREADORES', 'GC_ACCESO']));
        return (
            <div className="shadcn-scope w-full p-4 md:p-6">
                <PageHeader
                    title="Técnicos"
                    subtitle="Personal técnico de Medio Ambiente."
                    onBack={onBack}
                    breadcrumbItems={[{ label: 'Gestión de Calidad Medio Ambiente' }, { label: 'Técnicos' }]}
                />
                <HubGrid options={opcionesTecnicos} onNavigate={onNavigate} emptyText="No tiene permisos para acceder a los técnicos." />
            </div>
        );
    }

    if (seccion === 'lab') {
        return (
            <div className="shadcn-scope w-full p-4 md:p-6">
                <PageHeader
                    title="Gestión de Calidad Laboratorio"
                    subtitle="Sección pendiente de definir."
                    onBack={onBack}
                    breadcrumbItems={[{ label: 'Gestión de Calidad Laboratorio' }]}
                />
                <Card className="mt-2 bg-muted/40 p-5">
                    <p className="text-center text-sm text-muted-foreground">Sección pendiente de definir.</p>
                </Card>
            </div>
        );
    }

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Equipos MAM"
                subtitle="Inventario, puesta en marcha y verificaciones de los equipos de Medio Ambiente."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Gestión de Calidad Medio Ambiente' }, { label: 'Equipos MAM' }]}
            />
            <HubGrid options={visibleOptions} onNavigate={onNavigate} emptyText="No tiene permisos para acceder a las funcionalidades de este hub." />
        </div>
    );
};
