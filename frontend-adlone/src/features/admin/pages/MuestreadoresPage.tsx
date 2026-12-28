import React, { useState, useEffect, useMemo } from 'react';
import {
    IconPlus,
    IconSearch,
    IconEdit,
    IconPower,
    IconFileDescription,
    IconCheck,
    IconBell,
    IconSchool,
    IconChartBar,
    IconAward,
    IconUserPlus,
    IconUserCheck,
} from '@tabler/icons-react';

import type { ColumnDef } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Combobox } from '@/components/ui/combobox';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { DataTable } from '@/components/ui/data-table';
import { cn } from '@/lib/utils';

import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { adminService } from '../../../services/admin.service';
import { ursService } from '../../../services/urs.service';
import { ConfirmModal } from '../../../components/common/ConfirmModal';
import { MuestreadorForm, type MuestreadorCreado } from '../components/MuestreadorForm';
import { ResumenTecnicos } from '../components/ResumenTecnicos';
import { CompetenciasMuestreadorModal } from '../components/CompetenciasMuestreadorModal';
import { VencimientosCompetenciasBanner } from '../components/competencias/VencimientosCompetenciasBanner';
import { tomarPedidoEscaneo, usePedidoEscaneo } from '../components/competencias/escaneosEnCurso';
import { MuestreadorPerfilView } from './MuestreadorPerfilView';
import { SamplerRequestsModal } from '../components/SamplerRequestsModal';
import SamplerDeactivationModal from '../components/SamplerDeactivationModal';
import { PageHeader } from '../../../components/layout/PageHeader';
import { useToast } from '../../../contexts/ToastContext';
import { useNavStore } from '../../../store/navStore';
import { ProtectedContent } from '../../../components/auth/ProtectedContent';
import { useAuth } from '../../../contexts/AuthContext';
import { RowActionsMenu, type RowAction } from '@/components/ui/row-actions-menu';

interface Props {
    onBack: () => void;
}

const getInitials = (name: string) =>
    (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

// Mismo criterio de orden "es" (acentos, numérico) que usaba useTableSort,
// para no perder calidad de orden al migrar a @tanstack/react-table.
const localeSort = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

export const MuestreadoresPage: React.FC<Props> = ({ onBack }) => {
    const [viewMode, setViewMode] = useState<'list' | 'form' | 'perfil'>('list');
    const [perfilMuestreador, setPerfilMuestreador] = useState<any | null>(null);
    const [muestreadores, setMuestreadores] = useState<any[]>([]);
    const [catalogoCompetencias, setCatalogoCompetencias] = useState<any[]>([]);
    const [solicitudesRealizadas, setSolicitudesRealizadas] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('ACTIVOS');

    const [selectedMuestreador, setSelectedMuestreador] = useState<any | null>(null);

    const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
    const [muestreadorToDisable, setMuestreadorToDisable] = useState<any | null>(null);
    const [isEnableConfirmOpen, setIsEnableConfirmOpen] = useState(false);
    const [muestreadorToEnable, setMuestreadorToEnable] = useState<any | null>(null);
    const [showRequestsModal, setShowRequestsModal] = useState(false);
    const [requestsSamplerInfo, setRequestsSamplerInfo] = useState<{ id: string | number; nombre: string } | null>(null);
    const [showCompetenciasModal, setShowCompetenciasModal] = useState(false);
    const [competenciasMuestreador, setCompetenciasMuestreador] = useState<{ id_muestreador: number; nombre_muestreador: string } | null>(null);

    const [competenciaInicial, setCompetenciaInicial] = useState<number | null>(null);
    const [vencimientosKey, setVencimientosKey] = useState(0);
    // Se abre la ventana de competencias directo en la carga de PDF escaneado (desde el aviso flotante).
    // Cambia con cada pedido (0 = no abrir), para abrir la carga aunque la ventana ya esté abierta.
    const [abrirEscaneo, setAbrirEscaneo] = useState(0);

    // «Ver» / «Revisar» en el aviso flotante de lectura en segundo plano (desde cualquier sección): se abren las
    // competencias de esa persona directo en la carga.
    const pedidoEscaneo = usePedidoEscaneo();
    useEffect(() => {
        if (!pedidoEscaneo) return;
        const p = tomarPedidoEscaneo();
        if (!p) return;
        setCompetenciasMuestreador(p);
        setCompetenciaInicial(null);
        setAbrirEscaneo((n) => n + 1);
        setShowCompetenciasModal(true);
    }, [pedidoEscaneo]);

    const [zoomedImage, setZoomedImage] = useState<string | null>(null);
    const [isExporting, setIsExporting] = useState(false);

    const { showToast } = useToast();
    const { hasPermission } = useAuth();
    const { pendingRequestId, activeModule, setActiveSubmodule } = useNavStore();

    const isMobile = useMediaQuery('(max-width: 768px)');

    const fetchData = async () => {
        setLoading(true);
        try {
            const result = await adminService.getMuestreadores(searchTerm, statusFilter);
            setMuestreadores(result.data || []);
        } catch (error) {
            console.error('Error fetching muestreadores:', error);
            showToast({ type: 'error', message: 'Error al cargar los muestreadores' });
        } finally {
            setLoading(false);
        }
    };

    const loadSolicitudes = async () => {
        try {
            const targetStates = 'ACEPTADA';
            const [legacyData, ursData] = await Promise.all([
                adminService.getSolicitudes({ estado: targetStates }).catch(() => []),
                ursService.getRequests({ estado: targetStates }).catch(() => []),
            ]);
            const data = [...(Array.isArray(legacyData) ? legacyData : []), ...(Array.isArray(ursData) ? ursData : [])];
            const filtered = data.filter((s: any) => {
                if (s.modulo_destino === 'MUESTREADORES') return true;
                const typeRaw = (s.tipo_solicitud || s.nombre_tipo || '').toUpperCase();
                return typeRaw.includes('MUESTREADOR') || typeRaw.includes('FIRMA') || typeRaw.includes('DESHABILITAR');
            });
            setSolicitudesRealizadas(filtered);
        } catch (error) {
            console.error('Error loading solicitudes:', error);
        }
    };

    useEffect(() => {
        loadSolicitudes();
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchData();
        }, 300);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchTerm, statusFilter]);

    useEffect(() => {
        if (!pendingRequestId || solicitudesRealizadas.length === 0 || muestreadores.length === 0) return;
        const sol = solicitudesRealizadas.find((s) => s.id_solicitud === pendingRequestId);
        if (!sol) return;
        const d = sol.datos_json || {};
        const idStr = String(d.id_muestreador || d.muestreador_origen_id || d.nuevo_responsable_id || '');
        const target = muestreadores.find((m) => String(m.id_muestreador) === idStr);
        if (target) {
            handleOpenRequests(target);
        }
    }, [pendingRequestId, solicitudesRealizadas, muestreadores]);

    // «Nuevo muestreador» pregunta primero: recién contratado (nuevo) o que ya trabaja en ADL (existente).
    const [eligiendoAlta, setEligiendoAlta] = useState(false);
    const [modoAlta, setModoAlta] = useState<'nuevo' | 'existente'>('nuevo');
    const handleCreate = () => setEligiendoAlta(true);
    const elegirAlta = (modo: 'nuevo' | 'existente') => {
        setEligiendoAlta(false);
        setModoAlta(modo);
        setSelectedMuestreador(null);
        setViewMode('form');
    };

    const handleEdit = (m: any) => {
        setSelectedMuestreador(m);
        setViewMode('form');
    };

    const handleOpenRequests = (m: any) => {
        setRequestsSamplerInfo({ id: m.id_muestreador, nombre: m.nombre_muestreador });
        setShowRequestsModal(true);
    };

    const pendingBySampler = useMemo(() => {
        const map = new Map<string, any[]>();
        for (const sol of solicitudesRealizadas) {
            const d = sol.datos_json || {};
            const ids = [d.id_muestreador, d.muestreador_origen_id, d.muestreador_destino_id, d.nuevo_responsable_id, d.id_muestreador_nuevo]
                .filter(Boolean).map(String);
            for (const idStr of ids) {
                if (!map.has(idStr)) map.set(idStr, []);
                map.get(idStr)!.push(sol);
            }
        }
        return map;
    }, [solicitudesRealizadas]);

    const getPendingRequestsForSampler = (id: number) => pendingBySampler.get(String(id)) ?? [];

    const handleDisableClick = (m: any) => {
        setMuestreadorToDisable(m);
        setIsConfirmModalOpen(true);
    };

    const handleEnableClick = (m: any) => {
        setMuestreadorToEnable(m);
        setIsEnableConfirmOpen(true);
    };

    const confirmEnable = async () => {
        if (!muestreadorToEnable) return;
        try {
            await adminService.enableMuestreador(muestreadorToEnable.id_muestreador);
            showToast({ type: 'success', message: 'Muestreador habilitado correctamente' });
            fetchData();
            setIsEnableConfirmOpen(false);
            setMuestreadorToEnable(null);
        } catch (error) {
            console.error(error);
            showToast({ type: 'error', message: 'Error al habilitar' });
        }
    };

    const handleToggleEntrenamiento = async (m: any) => {
        const nuevo = m.en_entrenamiento === 'S' ? 'N' : 'S';
        try {
            await adminService.setEntrenamiento(m.id_muestreador, nuevo);
            showToast({ type: 'success', message: nuevo === 'N' ? 'Marcado como Operativo' : 'Marcado En entrenamiento' });
            fetchData();
        } catch {
            showToast({ type: 'error', message: 'Error al actualizar estado de entrenamiento' });
        }
    };

    useEffect(() => { adminService.getCompetencias(false).then((c: any[]) => setCatalogoCompetencias(c || [])).catch(() => setCatalogoCompetencias([])); }, []);

    const parseCompetencias = (m: any): { nombre: string; activo: string }[] => {
        try { return JSON.parse(m.competencias_json || '[]'); } catch { return []; }
    };

    const renderCompetencias = (m: any) => {
        const comps = parseCompetencias(m);
        if (comps.length === 0) return <span className="text-xs text-muted-foreground">Sin competencias</span>;
        return (
            <div className="flex flex-wrap gap-1">
                {comps.map((c, i) => (
                    <Badge
                        key={i}
                        variant="outline"
                        className={c.activo !== 'S' ? 'opacity-50' : undefined}
                        title={c.activo === 'S' ? c.nombre : `${c.nombre} (inactiva)`}
                    >
                        {c.nombre}
                    </Badge>
                ))}
            </div>
        );
    };

    const handleExportPdf = async () => {
        setIsExporting(true);
        try {
            const blob = await adminService.getMuestreadoresPdf(searchTerm, statusFilter);
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Muestreadores_${new Date().toISOString().split('T')[0]}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Error exporting PDF:', error);
            showToast({ type: 'error', message: 'Error al exportar PDF' });
        } finally {
            setIsExporting(false);
        }
    };

    // Cambiar En entrenamiento / Operativo: quien edita al muestreador o quien tiene solo ese permiso (Gestión de Calidad).
    const puedeCambiarEntrenamiento = hasPermission('AI_MA_EDITAR_MUESTREADOR') || hasPermission('MU_ENTRENAMIENTO');
    const trainingBadge = (m: any) => (
        <Badge
            variant={m.en_entrenamiento === 'S' ? 'warning' : 'success'}
            className={puedeCambiarEntrenamiento ? 'cursor-pointer' : undefined}
            title={puedeCambiarEntrenamiento
                ? (m.en_entrenamiento === 'S' ? 'En entrenamiento — clic para marcar Operativo' : 'Operativo — clic para marcar En entrenamiento')
                : (m.en_entrenamiento === 'S' ? 'En entrenamiento' : 'Operativo')}
            onClick={puedeCambiarEntrenamiento ? () => handleToggleEntrenamiento(m) : undefined}
            data-no-row-click={puedeCambiarEntrenamiento ? '' : undefined}
        >
            <IconSchool size={10} className="mr-1" /> {m.en_entrenamiento === 'S' ? 'En entrenamiento' : 'Operativo'}
        </Badge>
    );

    const signature = (m: any, size: 'sm' | 'lg') => (
        m.firma_muestreador ? (
            <div
                onClick={() => setZoomedImage(m.firma_muestreador)}
                data-no-row-click=""
                title="Ver firma ampliada"
                className={cn(
                    'flex cursor-pointer items-center justify-center overflow-hidden rounded-md border border-border bg-muted/30',
                    size === 'sm' ? 'h-10 w-24' : 'h-12 w-28'
                )}
            >
                <img src={m.firma_muestreador} className="h-9 object-contain" alt="Firma" />
            </div>
        ) : (
            <span className="text-xs italic text-muted-foreground">Sin firma registrada</span>
        )
    );

    // Un clic en cualquier parte de la fila abre «Gestionar competencias» SOLO para Gestión de Calidad
    // (quien tiene acceso GC). El Área Técnica, aunque tenga MU_COMPETENCIAS, no abre nada al pulsar la
    // fila: gestiona al técnico desde el menú de los 3 puntos.
    const esGestionCalidad = hasPermission('GC_ACCESO') || hasPermission('GC_EQUIPOS') || hasPermission('MA_A_GEST_EQUIPO');
    const clicAbreCompetencias = activeModule === 'gestion_calidad' && esGestionCalidad && hasPermission('MU_COMPETENCIAS');
    // Los muestreadores «base»/«sede» (correo sinasignar…) solo se gestionan desde Gestión de Calidad; el Área Técnica y las demás vistas no los ven.
    const esBaseSede = (m: any) => /^sinasignar/i.test(String(m?.correo_electronico || ''));
    // En Gestión de Calidad se ven todos, con las bases/sedes al final de la lista; en las demás vistas (Área Técnica) no aparecen.
    const muestreadoresVisibles = activeModule === 'gestion_calidad'
        ? [...muestreadores.filter((m) => !esBaseSede(m)), ...muestreadores.filter(esBaseSede)]
        : muestreadores.filter((m) => !esBaseSede(m));
    const tecnicosReales = useMemo(() => muestreadores.filter((m) => !esBaseSede(m)), [muestreadores]);
    const abrirCompetencias = (m: any) => {
        setCompetenciasMuestreador(m);
        setCompetenciaInicial(null);
        setShowCompetenciasModal(true);
    };

    const columns: ColumnDef<any>[] = [
        {
            id: 'nombre',
            header: 'Muestreador',
            accessorFn: (m) => m.nombre_muestreador || '',
            sortingFn: (a, b) => localeSort(a.getValue('nombre'), b.getValue('nombre')),
            cell: ({ row }) => (
                <div className="flex items-center gap-2.5">
                    <Avatar className="h-8 w-8 shrink-0">
                        <AvatarFallback className="bg-muted text-xs text-muted-foreground">
                            {getInitials(row.original.nombre_muestreador)}
                        </AvatarFallback>
                    </Avatar>
                    <div>
                        <p className="text-sm font-medium text-foreground">{row.original.nombre_muestreador}</p>
                        <p className="text-xs text-muted-foreground">ID: {row.original.id_muestreador}</p>
                    </div>
                </div>
            ),
        },
        {
            id: 'contacto',
            header: 'Contacto',
            accessorFn: (m) => m.correo_electronico || '',
            sortingFn: (a, b) => localeSort(a.getValue('contacto'), b.getValue('contacto')),
            cell: ({ row }) => <span className="text-sm text-muted-foreground">{row.original.correo_electronico || '—'}</span>,
        },
        {
            id: 'estado',
            header: 'Estado',
            accessorFn: (m) => (m.habilitado === 'S' ? 0 : 1),
            cell: ({ row }) => (
                <Badge variant={row.original.habilitado === 'S' ? 'success' : 'destructive'}>
                    {row.original.habilitado === 'S' ? 'Activo' : 'Inactivo'}
                </Badge>
            ),
        },
        {
            id: 'entrenamiento',
            header: 'Entrenamiento',
            accessorFn: (m) => (m.en_entrenamiento === 'S' ? 0 : 1),
            cell: ({ row }) => trainingBadge(row.original),
        },
        ...(hasPermission('MU_COMPETENCIAS') ? [{
            id: 'competencias',
            header: 'Competencias',
            enableSorting: false,
            cell: ({ row }: any) => renderCompetencias(row.original),
        }] : []),
        {
            id: 'firma',
            header: 'Firma digital',
            enableSorting: false,
            cell: ({ row }) => signature(row.original, 'sm'),
        },
        {
            id: 'acciones',
            header: () => <div className="text-center">Acciones</div>,
            enableSorting: false,
            cell: ({ row }) => {
                const m = row.original;
                const hasPending = getPendingRequestsForSampler(m.id_muestreador).length > 0;
                const actions: RowAction[] = [
                    {
                        label: 'Ver perfil y rendimiento',
                        icon: <IconChartBar size={16} />,
                        onClick: () => { setPerfilMuestreador(m); setViewMode('perfil'); },
                        hidden: !hasPermission('MU_PERFIL'),
                    },
                    {
                        label: hasPending ? 'Ver solicitudes (pendientes)' : 'Ver solicitudes',
                        icon: <IconBell size={16} className={hasPending ? 'text-warning' : undefined} />,
                        onClick: () => handleOpenRequests(m),
                        hidden: !hasPermission('MU_SOLICITUDES'),
                    },
                    {
                        label: 'Gestionar Competencias',
                        icon: <IconAward size={16} />,
                        onClick: () => { setCompetenciasMuestreador(m); setShowCompetenciasModal(true); },
                        hidden: !hasPermission('MU_COMPETENCIAS'),
                    },
                    {
                        label: 'Editar información',
                        icon: <IconEdit size={16} />,
                        onClick: () => handleEdit(m),
                        hidden: !hasPermission('AI_MA_EDITAR_MUESTREADOR'),
                    },
                    {
                        label: m.habilitado === 'S' ? 'Deshabilitar muestreador' : 'Habilitar muestreador',
                        icon: m.habilitado === 'S' ? <IconPower size={16} /> : <IconCheck size={16} />,
                        onClick: () => m.habilitado === 'S' ? handleDisableClick(m) : handleEnableClick(m),
                        hidden: !hasPermission('AI_MA_DESHABILITAR_MUESTREADOR'),
                        danger: m.habilitado === 'S',
                        separatorBefore: true,
                    },
                ];
                const visibles = actions.filter((a) => !a.hidden);
                return (
                    <div className="flex justify-center">
                        {visibles.length === 1 ? (
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label={visibles[0].label}
                                title={visibles[0].label}
                                className={visibles[0].danger ? 'text-destructive hover:bg-destructive/10 hover:text-destructive' : undefined}
                                onClick={visibles[0].onClick}
                                disabled={visibles[0].disabled}
                            >
                                {visibles[0].icon}
                            </Button>
                        ) : (
                            <RowActionsMenu actions={actions} label={`Acciones para ${m.nombre_muestreador}`} />
                        )}
                    </div>
                );
            },
        },
    ];

    // El módulo ya no scrollea a nivel de página (ver isFullHeightModule en
    // MainLayout), así que las vistas largas —el formulario y el perfil, con sus
    // pestañas— necesitan su propio contenedor con scroll.
    const content = viewMode === 'perfil' && perfilMuestreador ? (
        <div className="h-full min-h-0 overflow-y-auto">
            <MuestreadorPerfilView muestreador={perfilMuestreador} onBack={() => setViewMode('list')} />
        </div>
    ) : viewMode === 'form' ? (
        <div className="h-full min-h-0 overflow-y-auto">
            <MuestreadorForm
                initialData={selectedMuestreador}
                modo={modoAlta}
                pendingRequests={selectedMuestreador ? getPendingRequestsForSampler(selectedMuestreador.id_muestreador) : []}
                onSave={(creado?: MuestreadorCreado) => {
                    fetchData();
                    loadSolicitudes();
                    setViewMode('list');
                    // Existente con competencias: se abren sus competencias para habilitarlas y cargar los documentos.
                    if (creado?.conCompetencias && hasPermission('MU_COMPETENCIAS')) {
                        setCompetenciasMuestreador({ id_muestreador: creado.id_muestreador, nombre_muestreador: creado.nombre_muestreador });
                        setCompetenciaInicial(null);
                        setShowCompetenciasModal(true);
                    }
                }}
                onCancel={() => setViewMode('list')}
                onViewRequests={() => handleOpenRequests(selectedMuestreador!)}
                onGestionarCompetencias={selectedMuestreador ? () => {
                    setCompetenciasMuestreador({ id_muestreador: selectedMuestreador.id_muestreador, nombre_muestreador: selectedMuestreador.nombre_muestreador });
                    setCompetenciaInicial(null);
                    setShowCompetenciasModal(true);
                } : undefined}
            />
        </div>
    ) : (
        // En teléfono la página scrollea completa (ver isFullHeightModule en
        // MainLayout): fijar la cabecera dejaba la lista en una franja mínima.
        <div className={cn('shadcn-scope w-full p-4 md:p-6', !isMobile && 'flex h-full min-h-0 flex-col')}>
            {/* Desde tablet: encabezado y filtros quedan fijos arriba. */}
            <div className={cn('px-4 pt-4 md:px-6 md:pt-6', !isMobile && 'shrink-0')}>
                <PageHeader
                    title="Gestión de Técnicos"
                    subtitle={!isMobile ? 'Administra el personal de muestreo técnico y sus firmas digitales autorizadas.' : undefined}
                    onBack={onBack}
                    breadcrumbItems={activeModule === 'gestion_calidad'
                        ? [{ label: 'Medio Ambiente' }, { label: 'Técnicos', onClick: () => setActiveSubmodule('gc-hub-tecnicos') }, { label: 'Técnicos' }]
                        : [{ label: 'Técnicos' }]}
                    rightSection={
                        <div className="flex w-full gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
                            <ProtectedContent permission="MU_EXP">
                                <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={handleExportPdf} disabled={isExporting}>
                                    <IconFileDescription size={16} /> Exportar PDF
                                </Button>
                            </ProtectedContent>
                            <ProtectedContent permission="AI_MA_CREAR_NUEVO_MUESTREADOR">
                                <Button onClick={handleCreate}>
                                    <IconPlus size={16} /> Nuevo{!isMobile && ' muestreador'}
                                </Button>
                            </ProtectedContent>
                        </div>
                    }
                />

                {hasPermission('MU_COMPETENCIAS') && (
                    <div className="empty:hidden [&:not(:empty)]:pb-4">
                        <VencimientosCompetenciasBanner
                            recargarKey={vencimientosKey}
                            onAbrir={(v) => {
                                setCompetenciasMuestreador({ id_muestreador: v.id_muestreador, nombre_muestreador: v.nombre_muestreador });
                                setCompetenciaInicial(v.id_competencia);
                                setShowCompetenciasModal(true);
                            }}
                        />
                    </div>
                )}

                <ResumenTecnicos tecnicos={tecnicosReales} catalogo={catalogoCompetencias} />

                <div className={cn('flex gap-4 pb-4', isMobile ? 'flex-col' : 'flex-row items-center')}>
                    <div className="relative flex-1">
                        <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input placeholder="Buscar por nombre o ID..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-8" />
                    </div>
                    <Combobox
                        value={statusFilter}
                        onValueChange={(v) => setStatusFilter(v || 'ACTIVOS')}
                        placeholder="Filtrar por estado"
                        searchPlaceholder="Buscar..."
                        className={isMobile ? undefined : 'w-56'}
                        options={[
                            { value: 'ACTIVOS', label: 'Solo activos' },
                            { value: 'INACTIVOS', label: 'Solo inactivos' },
                            { value: 'TODOS', label: 'Todos' },
                        ]}
                    />
                </div>
            </div>

            {/* Esta franja scrollea completa cuando hace falta (overflow-y-auto) en
                vez de forzar la tarjeta a flex-1: con pocos resultados (ej. tras
                filtrar) la tarjeta ya no se estira dejando un hueco en blanco
                debajo de la última fila — mide su contenido real. */}
            <div className={cn('flex flex-col px-4 pb-4 md:px-6 md:pb-6', !isMobile && 'min-h-0 flex-1')}>
                {/* En escritorio la tarjeta la dibuja DataTable (para que su paginación
                    quede fuera del borde); acá sólo queda el borde de la lista móvil. */}
                <div className={cn('relative flex min-h-0 flex-col', isMobile && 'overflow-hidden rounded-xl border border-border bg-card')}>
                    {loading && (
                        <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/60">
                            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                        </div>
                    )}

                    {!isMobile ? (
                        <DataTable
                            columns={columns}
                            data={muestreadoresVisibles}
                            className="min-h-0"
                            containerClassName="min-h-0"
                            emptyMessage="No se encontraron muestreadores con los filtros aplicados."
                            pageSize={10}
                            onRowClick={clicAbreCompetencias ? abrirCompetencias : undefined}
                            rowLabel={(m) => `Gestionar competencias de ${m.nombre_muestreador}`}
                        />
                    ) : (
                        <div className="flex flex-col gap-3 p-3">
                            {muestreadoresVisibles.length === 0 && !loading ? (
                                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No se encontraron muestreadores.</p>
                            ) : (
                                muestreadoresVisibles.map((m) => {
                                    const hasPending = getPendingRequestsForSampler(m.id_muestreador).length > 0;
                                    return (
                                        <div
                                            key={m.id_muestreador}
                                            className={cn('rounded-xl border border-border p-3.5', clicAbreCompetencias && 'cursor-pointer transition-colors active:bg-muted/40')}
                                            onClick={clicAbreCompetencias ? (e) => {
                                                // Los botones, la firma y el estado de entrenamiento tienen su propia acción.
                                                const destino = e.target as HTMLElement;
                                                if (!e.currentTarget.contains(destino) || destino.closest('button, a, [role="button"], [role="menuitem"], [data-no-row-click]')) return;
                                                abrirCompetencias(m);
                                            } : undefined}
                                        >
                                            <div className="mb-3 flex items-start justify-between gap-2">
                                                <div>
                                                    <p className="text-sm font-semibold text-primary">{m.nombre_muestreador}</p>
                                                    <p className="text-xs font-medium text-muted-foreground">ID: {m.id_muestreador}</p>
                                                </div>
                                                <div className="flex flex-wrap justify-end gap-1">
                                                    <Badge variant={m.habilitado === 'S' ? 'success' : 'destructive'}>{m.habilitado === 'S' ? 'Activo' : 'Inactivo'}</Badge>
                                                    {trainingBadge(m)}
                                                </div>
                                            </div>

                                            <div className="flex flex-col gap-3 border-t border-dashed border-border pt-3">
                                                <div>
                                                    <p className="mb-1 text-[10px] font-bold uppercase text-muted-foreground">Contacto</p>
                                                    <p className="text-sm font-medium text-foreground">{m.correo_electronico || 'Sin correo registrado'}</p>
                                                </div>
                                                <div>
                                                    <p className="mb-1 text-[10px] font-bold uppercase text-muted-foreground">Firma digital</p>
                                                    {signature(m, 'lg')}
                                                </div>
                                                {hasPermission('MU_COMPETENCIAS') && (
                                                    <div>
                                                        <p className="mb-1 text-[10px] font-bold uppercase text-muted-foreground">Competencias</p>
                                                        {renderCompetencias(m)}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Con varias acciones no caben en una fila del celular: pasan a la siguiente. */}
                                            <div className="mt-3 flex flex-wrap gap-2 border-t border-dashed border-border pt-3 [&>*]:min-w-[7rem] [&>*]:flex-1">
                                                <ProtectedContent permission="MU_SOLICITUDES">
                                                    <Button variant="outline" size="sm" className={cn('flex-1', hasPending && 'text-warning')} onClick={() => handleOpenRequests(m)}>
                                                        <IconBell size={16} /> Solicitudes
                                                    </Button>
                                                </ProtectedContent>
                                                <ProtectedContent permission="MU_COMPETENCIAS">
                                                    <Button variant="outline" size="sm" className="flex-1" onClick={() => { setCompetenciasMuestreador(m); setShowCompetenciasModal(true); }}>
                                                        <IconAward size={16} /> Competencias
                                                    </Button>
                                                </ProtectedContent>
                                                <ProtectedContent permission="AI_MA_EDITAR_MUESTREADOR">
                                                    <Button variant="outline" size="sm" className="flex-1" onClick={() => handleEdit(m)}>
                                                        <IconEdit size={16} /> Editar
                                                    </Button>
                                                </ProtectedContent>
                                                <ProtectedContent permission="AI_MA_DESHABILITAR_MUESTREADOR">
                                                    {m.habilitado === 'S' ? (
                                                        <Button variant="outline" size="sm" className="flex-1 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => handleDisableClick(m)}>
                                                            <IconPower size={16} /> Baja
                                                        </Button>
                                                    ) : (
                                                        <Button variant="outline" size="sm" className="flex-1 text-success hover:bg-success/10 hover:text-success" onClick={() => handleEnableClick(m)}>
                                                            <IconCheck size={16} /> Alta
                                                        </Button>
                                                    )}
                                                </ProtectedContent>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );

    return (
        <>
            {content}
            <SamplerRequestsModal
                idMuestreador={requestsSamplerInfo?.id || null}
                nombreMuestreador={requestsSamplerInfo?.nombre || ''}
                isOpen={showRequestsModal}
                onClose={() => setShowRequestsModal(false)}
                onRefresh={() => {
                    loadSolicitudes();
                    fetchData();
                }}
                requests={getPendingRequestsForSampler(Number(requestsSamplerInfo?.id))}
            />

            <CompetenciasMuestreadorModal
                isOpen={showCompetenciasModal}
                onClose={() => { setShowCompetenciasModal(false); setCompetenciasMuestreador(null); setCompetenciaInicial(null); setAbrirEscaneo(0); }}
                onChanged={() => { fetchData(); setVencimientosKey((k) => k + 1); }}
                competenciaInicial={competenciaInicial}
                muestreador={competenciasMuestreador}
                abrirEscaneo={abrirEscaneo}
            />


            <SamplerDeactivationModal
                opened={isConfirmModalOpen}
                onClose={() => {
                    setIsConfirmModalOpen(false);
                    setMuestreadorToDisable(null);
                }}
                sampler={{
                    id_muestreador: muestreadorToDisable?.id_muestreador,
                    nombre_muestreador: muestreadorToDisable?.nombre_muestreador || '',
                }}
                onSuccess={() => {
                    fetchData();
                    loadSolicitudes();
                }}
            />

            <ConfirmModal
                isOpen={isEnableConfirmOpen}
                title="Confirmar Habilitación"
                message={`¿Está seguro de habilitar a ${muestreadorToEnable?.nombre_muestreador}? El muestreador podrá ser asignado a nuevas fichas.`}
                confirmText="Habilitar"
                tone="success"
                onConfirm={confirmEnable}
                onCancel={() => {
                    setIsEnableConfirmOpen(false);
                    setMuestreadorToEnable(null);
                }}
            />

            <Dialog open={eligiendoAlta} onOpenChange={setEligiendoAlta}>
                <DialogContent className="max-w-[560px]">
                    <DialogHeader>
                        <DialogTitle>Agregar muestreador</DialogTitle>
                        <DialogDescription>¿Es un muestreador que ya trabaja en ADL o uno nuevo?</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <OpcionAlta
                            icono={<IconUserCheck size={22} />}
                            titulo="Muestreador existente"
                            detalle="Ya trabaja en ADL. Datos personales, clave de ADL Sampling y firma; después sus competencias si las tiene (si no, queda En entrenamiento)."
                            onClick={() => elegirAlta('existente')}
                        />
                        <OpcionAlta
                            icono={<IconUserPlus size={22} />}
                            titulo="Nuevo muestreador"
                            detalle="Recién contratado: datos personales, clave de ADL Sampling y firma digital."
                            onClick={() => elegirAlta('nuevo')}
                        />
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={!!zoomedImage} onOpenChange={(open) => !open && setZoomedImage(null)}>
                <DialogContent className="max-w-[560px]">
                    <DialogHeader>
                        <DialogTitle>Firma Digital</DialogTitle>
                    </DialogHeader>
                    <div className="flex justify-center rounded-lg border border-border bg-muted/40 p-6">
                        <img src={zoomedImage ?? undefined} className="max-h-[400px] object-contain" alt="Firma ampliada" />
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
};

function OpcionAlta({ icono, titulo, detalle, onClick }: { icono: React.ReactNode; titulo: string; detalle: string; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="flex flex-col items-start gap-2 rounded-lg border border-border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
            <span className="text-primary">{icono}</span>
            <span className="text-sm font-semibold text-foreground">{titulo}</span>
            <span className="text-xs text-muted-foreground">{detalle}</span>
        </button>
    );
}
