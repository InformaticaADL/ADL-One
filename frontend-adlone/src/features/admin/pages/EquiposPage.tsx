import { formatearFecha, formatearFechaHoraCorta } from '@/lib/fechas';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
    IconSearch,
    IconEdit,
    IconPower,
    IconTemperature,
    IconBell,
    IconDownload,
    IconUpload,
    IconAlertTriangle,
    IconInfoCircle,
    IconTrash,
    IconFileStack,
    IconCheck,
    IconX,
    IconEraser,
    IconChartHistogram,
    IconFilter,
    IconPaperclip,
    IconFileSpreadsheet,
    IconChevronUp,
    IconChevronDown,
    IconCalendarEvent,
    IconFileDescription,
    IconHistory,
    IconFileCertificate,
    IconClipboardCheck,
    IconClockExclamation,
    IconQrcode
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Combobox } from '@/components/ui/combobox';
import { DatePicker } from '@/components/ui/date-picker';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { DataPagination } from '@/components/ui/pagination';
import { RowActionsMenu, type RowAction } from '@/components/ui/row-actions-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetFooter } from '@/components/ui/sheet';
import { Attachment, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription, AttachmentActions, AttachmentAction } from '@/components/ui/attachment';
import { cn } from '@/lib/utils';

import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { equipoService, type Equipo, type AnalisisExcelResponse, type AnalisisTemperaturaResponse } from '../services/equipo.service';
import { descargarDocumentoRevision, formatearTamano } from '../utils/documentosEquipo';
import { EquipmentExportModal } from '../components/EquipmentExportModal';
import { EquipoExcelAnalysisModal } from '../components/EquipoExcelAnalysisModal';
import { EquipoTemperaturaAnalysisModal } from '../components/EquipoTemperaturaAnalysisModal';
import { adminService } from '../../../services/admin.service';
import { ursService } from '../../../services/urs.service';
import { EquipoForm } from '../components/EquipoForm';
import { EquipoDetalleLectura } from '../components/EquipoDetalleLectura';
import { FichasEquipoDialog, type TipoFichaEquipo } from '../components/FichasEquipoDialog';
import { QrEquipoDialog } from '../components/QrEquipoDialog';
import { ExpedienteEquipoDialog } from '../components/ExpedienteEquipoDialog';
import { PuestaMarchaEquipoDialog } from '../components/PuestaMarchaEquipoDialog';
import { EquipmentRequestsModal } from '../components/EquipmentRequestsModal';
import type { KpiFilter } from '../components/EquiposDashboard';
import type { ReglasControl } from '../utils/reglasControlEquipo';
import { EquiposPlanificacion } from '../components/EquiposPlanificacion';
import { AplicarSolicitudDialog } from '../components/AplicarSolicitudDialog';
import { GcCalendarioVencimientosPage } from './GcCalendarioVencimientosPage';
import { useToast } from '../../../contexts/ToastContext';
import { useAuth } from '../../../contexts/AuthContext';
import { useNavStore } from '../../../store/navStore';
import { PageHeader } from '../../../components/layout/PageHeader';
import { ProtectedContent } from '../../../components/auth/ProtectedContent';
import { BotonFormatoFicha } from '../components/BotonFormatoFicha';
import { ObservacionesEliminadasDialog } from '../components/ObservacionesEliminadasDialog';
import { PERMISOS_GC } from '../utils/permisosGc';
import { BotonRecargar } from '@/components/common/BotonRecargar';
import { useRecargaSeccion, filaAnimada } from '@/components/common/useRecargaSeccion';

type BadgeVariant = 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'info' | 'destructive';

const getStatusBadgeVariant = (status: string): BadgeVariant => {
    const s = (status || '').toUpperCase().trim();
    switch (s) {
        case 'PENDIENTE':
        case 'PENDIENTE_TECNICA':
        case 'PENDIENTE_CALIDAD': return 'warning';
        case 'EN_REVISION':
        case 'EN_REVISION_TECNICA': return 'secondary';
        case 'ACEPTADA': return 'success';
        case 'RECHAZADA':
        case 'RECHAZADO_TECNICA': return 'destructive';
        case 'REALIZADA': return 'outline';
        default: return 'outline';
    }
};

interface Props {
    onBack: () => void;
}

// Estado del equipo (columna ESTADO del inventario): Operativo, Fuera de
// Servicio o Dado de Baja. Activo/Inactivo (habilitado) es interno y se deriva.
const ESTADOS_EQUIPO = ['Operativo', 'Fuera de Servicio', 'Dado de Baja'];
const estadoDe = (e: Pick<Equipo, 'estado' | 'estado_equipo'>) =>
    e.estado_equipo || (e.estado === 'Activo' ? 'Operativo' : 'Fuera de Servicio');
const esOperativo = (e: Pick<Equipo, 'estado' | 'estado_equipo'>) => estadoDe(e) === 'Operativo';
// Operativo en verde; Fuera de Servicio y Dado de Baja en rojo (no están en uso).
const varianteEstado = (estado: string): 'success' | 'destructive' =>
    estado === 'Operativo' ? 'success' : 'destructive';

const parseDate = (dateStr?: string): Date | null => {
    if (!dateStr) return null;
    // Handle dd/MM/yyyy format (e.g. "30/06/2026")
    const ddmmyyyyPattern = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
    const match = dateStr.match(ddmmyyyyPattern);
    if (match) {
        const day = parseInt(match[1], 10);
        const month = parseInt(match[2], 10) - 1; // 0-indexed month
        const year = parseInt(match[3], 10);
        const date = new Date(year, month, day);
        return isNaN(date.getTime()) ? null : date;
    }
    // Fallback to ISO / standard format
    const parsed = new Date(dateStr);
    return isNaN(parsed.getTime()) ? null : parsed;
};

const isDateExpiringSoon = (dateStr?: string): boolean => {
    const d = parseDate(dateStr);
    if (!d) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const in30Days = new Date(today);
    in30Days.setDate(today.getDate() + 30);
    return d.getTime() >= today.getTime() && d.getTime() <= in30Days.getTime();
};

const isDateExpired = (dateStr?: string): boolean => {
    const d = parseDate(dateStr);
    if (!d) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return d.getTime() < today.getTime();
};

// Días que faltan para la fecha (negativo si ya pasó); null si no hay fecha.
const diasHasta = (dateStr?: string): number | null => {
    const d = parseDate(dateStr);
    if (!d) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((d.getTime() - today.getTime()) / 86400000);
};

type OrdenEquipos = 'vigencia' | 'nombre' | 'activos_primero' | 'ultimas_modificaciones' | 'recien_creados';

// "Modificado 02-11-2026 17:19 · Usuario", al ordenar por últimas modificaciones.
// La fecha viene de un DATETIME de SQL Server (hora local del servidor) que el
// driver entrega como si fuera UTC: se lee con getUTC* para no correrla de hora.
const UltimaModificacion: React.FC<{ equipo: Equipo }> = ({ equipo }) => {
    if (!equipo.ultima_modificacion) return <p className="truncate text-[11px] font-normal text-muted-foreground">Sin modificaciones registradas</p>;
    const d = new Date(equipo.ultima_modificacion);
    const p2 = (n: number) => String(n).padStart(2, '0');
    const texto = `${p2(d.getUTCDate())}-${p2(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
    return (
        <p className="truncate text-[11px] font-normal text-muted-foreground" title={`Modificado el ${texto}${equipo.usuario_modificacion ? ` por ${equipo.usuario_modificacion}` : ''}`}>
            Modificado {texto}{equipo.usuario_modificacion ? ` · ${equipo.usuario_modificacion}` : ''}
        </p>
    );
};

export const EquiposPage: React.FC<Props> = ({ onBack }) => {
    // --- View State ---
    const [viewMode, setViewMode] = useState<'list' | 'form'>('list');
    // Transición listado <-> formulario: la vista que sale se contrae antes de
    // desmontarse (por eso el cambio de viewMode va diferido) y la que entra se
    // despliega sola al montar, vía las utilidades .adl-fold / .adl-unfold.
    const [closingForm, setClosingForm] = useState(false);
    const sinAnimacion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const abrirFormulario = () => {
        setClosingForm(false);
        setViewMode('form');
    };

    const cerrarFormulario = (despues?: () => void) => {
        if (closingForm) return;
        const volver = () => { setViewMode('list'); setClosingForm(false); despues?.(); };
        if (sinAnimacion()) { volver(); return; }
        setClosingForm(true);
        setTimeout(volver, 220);
    };
    const [selectedEquipo, setSelectedEquipo] = useState<Equipo | null>(null);
    // Ficha abierta como ventana emergente desde el calendario (sin salir de la vista).
    const [fichaPopup, setFichaPopup] = useState<Equipo | null>(null);
    // Se incrementa al guardar desde la ventana para que el calendario se recargue.
    const [recargaCalendario, setRecargaCalendario] = useState(0);
    const [solicitudesRealizadas, setSolicitudesRealizadas] = useState<any[]>([]);

    // Modals State
    const [reviewSolicitud, setReviewSolicitud] = useState<any | null>(null);
    const [processingAction, setProcessingAction] = useState(false);
    const [showConfirmBajaModal, setShowConfirmBajaModal] = useState(false);
    const [showConfirmAltaModal, setShowConfirmAltaModal] = useState(false);
    const [equipoBajaPending, setEquipoBajaPending] = useState<{ id: string; nombre: string; datos_json: any; id_solicitud?: number } | null>(null);
    const [bajaObservation, setBajaObservation] = useState('');
    const [equipoAltaPending, setEquipoAltaPending] = useState<{ id: string; nombre: string; codigo: string; originalId: number; datos_json: any; id_solicitud?: number; vigencia_propuesta?: string } | null>(null);
    const [reactivationVigencia, setReactivationVigencia] = useState<string>('');
    const [rejectionTarget, setRejectionTarget] = useState<{ type: 'SOLICITUD' | 'ITEM'; equipo?: any; bulkType?: 'ALTA' | 'BAJA' } | null>(null);
    const [showRejectionReasonModal, setShowRejectionReasonModal] = useState(false);
    const [localRejectionFeedback, setLocalRejectionFeedback] = useState('');
    const [showStatusConfirmModal, setShowStatusConfirmModal] = useState(false);
    const [equipoStatusPending, setEquipoStatusPending] = useState<Equipo | null>(null);
    const [statusObservation, setStatusObservation] = useState('');
    // Eliminación definitiva (solo Informática, solo ingresos erróneos): pide observación obligatoria.
    const [equipoAEliminar, setEquipoAEliminar] = useState<Equipo | null>(null);
    const [motivoEliminar, setMotivoEliminar] = useState('');
    const [eliminandoDefinitivo, setEliminandoDefinitivo] = useState(false);
    const [showResolutionModal, setShowResolutionModal] = useState(false);
    const [resolutionFeedback, setResolutionFeedback] = useState('');
    const [resolutionDate, setResolutionDate] = useState('');
    const [solicitudInResolution, setSolicitudInResolution] = useState<any | null>(null);
    const [showExportModal, setShowExportModal] = useState(false);
    const [showExcelAnalysisModal, setShowExcelAnalysisModal] = useState(false);
    const [showTemperaturaAnalysisModal, setShowTemperaturaAnalysisModal] = useState(false);
    // Botón unificado: sube un Excel, el backend detecta si es Inventario de
    // Equipos o Resumen de Temperaturas, y se abre el modal que corresponda
    // ya con el resultado cargado (sin pasar por su pantalla de subida).
    const [showUploadAutoModal, setShowUploadAutoModal] = useState(false);
    const [archivoSeleccionadoAuto, setArchivoSeleccionadoAuto] = useState<File | null>(null);
    const [dragOverAuto, setDragOverAuto] = useState(false);
    const [analizandoAuto, setAnalizandoAuto] = useState(false);
    const [archivoAnalizado, setArchivoAnalizado] = useState<File | null>(null);
    const [resultadoAutoEquipos, setResultadoAutoEquipos] = useState<AnalisisExcelResponse | null>(null);
    const [resultadoAutoTemperatura, setResultadoAutoTemperatura] = useState<AnalisisTemperaturaResponse | null>(null);
    const fileInputAutoRef = useRef<HTMLInputElement>(null);
    const [activeView, setActiveView] = useState<'general' | 'list' | 'dashboard' | 'calendario' | 'plan'>('general');
    const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
    const [showRequestsModal, setShowRequestsModal] = useState(false);
    const [requestsEquipoInfo, setRequestsEquipoInfo] = useState<{ id: string | number; nombre: string; codigo?: string } | null>(null);
    // El documento de la revisión vigente viene en la misma fila del listado
    // (mae_equipo.documento_*), así que la columna no necesita pedir nada extra.
    const [docDescargando, setDocDescargando] = useState<number | null>(null);
    const [exportandoFormato, setExportandoFormato] = useState<'inventario' | 'temperaturas' | null>(null);
    // Formularios del equipo en PDF (OI-FoGe-22 / 24 / 36).
    const [fichaEquipo, setFichaEquipo] = useState<{ tipo: TipoFichaEquipo; equipo: Equipo; traspaso?: boolean } | null>(null);
    // Expediente del equipo (todos sus documentos en un PDF).
    const [expedienteEquipo, setExpedienteEquipo] = useState<Equipo | null>(null);
    // Recepción y puesta en marcha: se registra en el módulo Puesta en Marcha (con validación y paso al historial).
    const [puestaMarchaEquipo, setPuestaMarchaEquipo] = useState<Equipo | null>(null);
    const [qrEquipo, setQrEquipo] = useState<Equipo | null>(null);
    // Document preview modal
    const [docPreview, setDocPreview] = useState<{
        equipo: Equipo;
        blobUrl: string;
        mimeType: string;
        nombre: string;
    } | null>(null);

    const { showToast } = useToast();
    const { hasPermission } = useAuth();
    const isMobile = useMediaQuery('(max-width: 768px)');
    // Registro interno de observaciones de historial eliminadas: solo Informática y Gestión de Calidad.
    const veEliminadas = hasPermission(PERMISOS_GC.OBS_ELIMINADAS);
    const [eliminadasEquipo, setEliminadasEquipo] = useState<Equipo | null>(null);

    // Permissions — RB-08: AI_MA_ADMIN_ACCESO eliminado
    const isMAMan = hasPermission('AI_MA_SOLICITUDES') || hasPermission('MA_A_GEST_EQUIPO');
    const canEditEquipo = hasPermission('AI_MA_EDITAR_EQUIPO');
    // Rol «Muestreador Sede»: solo consulta sus equipos (el backend ya limita la lista a su alcance).
    const soloAlcance = hasPermission('EQ_CONSULTA_ALCANCE') && !hasPermission(['GC_ACCESO', 'GC_EQUIPOS', 'MA_A_GEST_EQUIPO']);
    // Área Técnica: ve TODO el inventario en solo lectura (ficha técnica, historial, QR, expediente), sin editar ni aprobar.
    const soloConsulta = hasPermission('EQ_CONSULTA') && !hasPermission(['GC_ACCESO', 'GC_EQUIPOS', 'MA_A_GEST_EQUIPO', 'AI_MA_SOLICITUDES']);
    // Cualquier modo de solo lectura (consulta por alcance o Área Técnica): oculta crear/editar/aprobar/eliminar.
    const soloVista = soloAlcance || soloConsulta;
    const isSuper = false;

    // --- Table & Filters State ---
    const [equipos, setEquipos] = useState<Equipo[]>([]);
    const [allEquipos, setAllEquipos] = useState<Equipo[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [localSearchTerm, setLocalSearchTerm] = useState('');

    const associatedActiveEquipos = useMemo(() => {
        if (!equipoStatusPending || !esOperativo(equipoStatusPending)) return [];
        return allEquipos.filter(e =>
            esOperativo(e) &&
            String(e.equipo_asociado).trim().toLowerCase() === String(equipoStatusPending.codigo).trim().toLowerCase() &&
            e.id_equipo !== equipoStatusPending.id_equipo
        );
    }, [equipoStatusPending, allEquipos]);

    const associatedActiveEquiposBaja = useMemo(() => {
        if (!equipoBajaPending) return [];
        const fullEquipo = allEquipos.find(e => String(e.id_equipo) === String(equipoBajaPending.id));
        const codigo = fullEquipo?.codigo || equipoBajaPending.datos_json?.codigo;
        if (!codigo) return [];
        return allEquipos.filter(e =>
            esOperativo(e) &&
            String(e.equipo_asociado).trim().toLowerCase() === String(codigo).trim().toLowerCase() &&
            String(e.id_equipo) !== String(equipoBajaPending.id)
        );
    }, [equipoBajaPending, allEquipos]);

    useEffect(() => {
        const timer = setTimeout(() => {
            setSearchTerm(localSearchTerm);
        }, 400);
        return () => clearTimeout(timer);
    }, [localSearchTerm]);

    const [filterTipo, setFilterTipo] = useState<string | null>(null);
    const [filterSede, setFilterSede] = useState<string | null>(null);
    const [filterEstado, setFilterEstado] = useState<string | null>(null);
    const [filterMuestreador, setFilterMuestreador] = useState<string | null>(null);
    const [filterFechaDesde, setFilterFechaDesde] = useState('');
    const [filterFechaHasta, setFilterFechaHasta] = useState('');
    // Filtros del panel por modalidad de control, estado de vigencia, familia y documento.
    const [filterModalidad, setFilterModalidad] = useState<string | null>(null);
    const [filterVigencia, setFilterVigencia] = useState<string | null>(null);
    const [filterFamilia, setFilterFamilia] = useState<string | null>(null);
    const [filterDocumento, setFilterDocumento] = useState<string | null>(null);
    const [reglasControl, setReglasControl] = useState<ReglasControl | null>(null);
    useEffect(() => {
        equipoService.getReglasControl().then(setReglasControl).catch(() => setReglasControl(null));
    }, []);

    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(10);
    const [totalItems, setTotalItems] = useState(0);
    const [expiringCount, setExpiringCount] = useState(0);
    const [, setExpiredCount] = useState(0);
    const [inactiveSamplerCount, setInactiveSamplerCount] = useState(0);
    const [activeCount, setActiveCount] = useState(0);
    const [fueraServicioCount, setFueraServicioCount] = useState(0);
    const [bajaCount, setBajaCount] = useState(0);
    const [filterExpired, setFilterExpired] = useState(false);
    const [filterInactiveSampler, setFilterInactiveSampler] = useState(false);
    const [muestreadorList, setMuestreadorList] = useState<any[]>([]);
    const [sortBy, setSortBy] = useState<OrdenEquipos>('vigencia');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

    const formatLocalDate = (date: Date): string => {
        const offset = date.getTimezoneOffset();
        const localDate = new Date(date.getTime() - (offset * 60 * 1000));
        return localDate.toISOString().split('T')[0];
    };

    const todayStr = useMemo(() => formatLocalDate(new Date()), []);
    const in30Str = useMemo(() => {
        const d = new Date();
        d.setDate(d.getDate() + 30);
        return formatLocalDate(d);
    }, []);

    // Alerta fija sobre "Volver": equipos Operativos cuya vigencia termina entre hoy y los próximos 5 días.
    const in5Str = useMemo(() => {
        const d = new Date();
        d.setDate(d.getDate() + 5);
        return formatLocalDate(d);
    }, []);
    const [proximosAVencer, setProximosAVencer] = useState<Equipo[]>([]);
    const cargarProximosAVencer = () => {
        equipoService.getEquipos({ estado: 'Operativo', fechaDesde: todayStr, fechaHasta: in5Str, sortBy: 'vigencia', sortOrder: 'asc', limit: 100 })
            .then(res => setProximosAVencer(res?.data || []))
            .catch(() => setProximosAVencer([]));
    };
    // La vigencia puede llegar como «2026-11-24» o como «24/11/2026» (día/mes/año): con el segundo formato el cálculo daba NaN («vence en NaN días»).
    const diasParaVencer = (vigencia: string) => {
        const txt = String(vigencia ?? '').trim();
        const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(txt);
        const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(txt);
        const [y, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : dmy ? [+dmy[3], +dmy[2], +dmy[1]] : [NaN, NaN, NaN];
        const [ty, tm, td] = todayStr.split('-').map(Number);
        return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
    };
    const textoDias = (dias: number) => Number.isNaN(dias) ? 'vence pronto' : dias <= 0 ? 'vence hoy' : dias === 1 ? 'vence mañana' : `vence en ${dias} días`;
    const verProximosAVencer = () => {
        setActiveView('list');
        setFilterExpired(false);
        setFilterInactiveSampler(false);
        setFilterEstado('Operativo');
        setFilterFechaDesde(todayStr);
        setFilterFechaHasta(in5Str);
        setPage(1);
    };

    const isPorVencerActive = useMemo(() => {
        return filterFechaDesde === todayStr && filterFechaHasta === in30Str && !filterExpired && !filterInactiveSampler;
    }, [filterFechaDesde, filterFechaHasta, todayStr, in30Str, filterExpired, filterInactiveSampler]);

    // "Operativos": a diferencia de "Por vencer" (que también filtra por
    // Operativo pero acotado a un rango de fechas), este pill no trae ninguna
    // fecha ni otro filtro — solo Estado = 'Operativo'.
    const esPestanaEstado = (estado: string) =>
        filterEstado === estado && filterFechaDesde === '' && filterFechaHasta === '' && !filterExpired && !filterInactiveSampler;
    const isActivosActive = esPestanaEstado('Operativo');
    // Pestañas por estado (reemplazan a "Vencidos"): solo Estado = 'Fuera de Servicio' / 'Dado de Baja'.
    const isFueraServicioActive = esPestanaEstado('Fuera de Servicio');
    const isBajaActive = esPestanaEstado('Dado de Baja');
    const verEstado = (estado: string) => {
        setActiveView('list');
        setFilterEstado(estado);
        setFilterExpired(false);
        setFilterInactiveSampler(false);
        setFilterFechaDesde('');
        setFilterFechaHasta('');
        setPage(1);
    };

    const [catalogs, setCatalogs] = useState<{ sedes: string[], tipos: string[], estados: string[] }>({
        sedes: ['PM', 'AY', 'VI', 'PA', 'PV', 'CH', 'Terreno'],
        tipos: ['Medidor de pH y Temperatura', 'Medidor de Oxígeno', 'Conductímetro', 'Turbidímetro', 'Multiparamétrico'],
        estados: ESTADOS_EQUIPO
    });

    const { pendingRequestId, setPendingRequestId, hideNotification, setPageBreadcrumb, setActiveSubmodule, aplicarSolicitudId, setAplicarSolicitudId } = useNavStore();

    // Llegó desde un KPI del Dashboard de Gestión de Calidad Medio Ambiente: se abre el listado con ese filtro.
    // (handleKpiClick se define más abajo; el efecto corre después del render, cuando ya existe.)
    const { equiposKpiPendiente, setEquiposKpiPendiente } = useNavStore();
    useEffect(() => {
        if (!equiposKpiPendiente) return;
        handleKpiClick(equiposKpiPendiente);
        setEquiposKpiPendiente(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [equiposKpiPendiente]);

    // EquipoForm ya dibuja su propio título/botón "Volver" (no usa PageHeader),
    // así que en vez de montar un segundo PageHeader visual encima publicamos
    // el tramo de ruta directo al store — mismo mecanismo que PageHeader usa
    // internamente, sin duplicar la barra de título en pantalla.
    useEffect(() => {
        if (viewMode !== 'form') return;
        setPageBreadcrumb([
            { label: 'Inventario de Equipos', onClick: () => cerrarFormulario() },
            { label: selectedEquipo ? 'Editar Equipo' : 'Nuevo Equipo' },
        ]);
        return () => setPageBreadcrumb([]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [viewMode, selectedEquipo]);

    // --- Side Effects ---
    useEffect(() => {
        const fetchFiltersData = async () => {
            try {
                const msRes = await adminService.getMuestreadores('', '');
                if (msRes && msRes.data) {
                    setMuestreadorList(msRes.data);
                }
            } catch (error) {
                console.error("Error loading muestreadores for filters", error);
            }
        };
        fetchFiltersData();
        loadSolicitudes();
    }, []);

    useEffect(() => {
        setPage(1);
    }, [searchTerm, filterTipo, filterSede, filterEstado, filterMuestreador, filterModalidad, filterVigencia, filterFamilia, filterDocumento, filterFechaDesde, filterFechaHasta, filterExpired, filterInactiveSampler, sortBy, sortOrder]);

    useEffect(() => {
        const delayDebounceFn = setTimeout(() => {
            fetchData();
        }, 300);
        return () => clearTimeout(delayDebounceFn);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page, limit, filterTipo, filterSede, filterEstado, searchTerm, filterFechaDesde, filterFechaHasta, filterMuestreador, filterModalidad, filterVigencia, filterFamilia, filterDocumento, filterExpired, filterInactiveSampler, sortBy, sortOrder]);

    // Al cambiar de página el listado se redibuja arriba, pero la vista se
    // quedaba donde estaba —en teléfono, abajo del todo junto a los botones—,
    // así que parecía que "Anterior/Siguiente" no hacían nada. Se vuelve al
    // inicio del listado: en escritorio scrollea la tabla, en teléfono la página.
    const listaRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const cont = listaRef.current;
        if (!cont) return;
        cont.querySelector('.overflow-auto, .overflow-y-auto')?.scrollTo({ top: 0 });
        cont.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, [page]);

    // Notification handling from NavStore
    useEffect(() => {
        if (pendingRequestId && solicitudesRealizadas.length > 0) {
            const sol = solicitudesRealizadas.find(s => s.id_solicitud === pendingRequestId);
            if (sol) {
                handleNotificationClick(sol);
                setPendingRequestId(null);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingRequestId, solicitudesRealizadas]);

    // Date pre-filling for reactivation
    useEffect(() => {
        if (showConfirmAltaModal) {
            if (equipoAltaPending?.datos_json?.motivo) {
                const motive = equipoAltaPending.datos_json.motivo;
                const code = equipoAltaPending.codigo;
                if (code && motive) {
                    const escapedCode = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const regex = new RegExp(`${escapedCode}:\\s*(\\d{2}[/\\-]\\d{2}[/\\-]\\d{4}|\\d{4}[/\\-]\\d{2}[/\\-]\\d{2})`, 'i');
                    const match = motive.match(regex);
                    if (match && match[1]) {
                        let datePart = match[1].replace(/\//g, '-');
                        if (/^\d{2}-\d{2}-\d{4}$/.test(datePart)) {
                            const [d, m, y] = datePart.split('-');
                            datePart = `${y}-${m}-${d}`;
                        }
                        setReactivationVigencia(datePart);
                        return;
                    }
                }
            }
            if (equipoAltaPending?.id && equipoAltaPending?.datos_json?.equipos_alta) {
                const specificEq = equipoAltaPending.datos_json.equipos_alta.find((e: any) => String(e.id) === String(equipoAltaPending.id));
                if (specificEq?.vigencia) {
                    setReactivationVigencia(specificEq.vigencia);
                    return;
                }
            }
            if (equipoAltaPending?.datos_json?.vigencia) {
                setReactivationVigencia(equipoAltaPending.datos_json.vigencia);
            }
        } else {
            setReactivationVigencia('');
        }
    }, [showConfirmAltaModal, equipoAltaPending]);

    // --- Data Loaders ---
    // → true si leyó el inventario (el botón «Actualizar» muestra «Actualizado» solo entonces).
    const fetchData = async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const params = {
                page,
                limit,
                search: searchTerm,
                tipo: filterTipo || '',
                sede: filterSede || '',
                estado: filterEstado || '',
                fechaDesde: filterFechaDesde,
                fechaHasta: filterFechaHasta,
                id_muestreador: filterMuestreador || '',
                modalidad: filterModalidad || '',
                vigencia: filterVigencia || '',
                familia: filterFamilia || '',
                documento: filterDocumento || '',
                expiredOnly: filterExpired,
                inactiveSamplerOnly: filterInactiveSampler,
                sortBy,
                sortOrder
            };
            const response = await equipoService.getEquipos(params);
            if (response) {
                setEquipos(response.data || []);
                // Fetch all equipments asynchronously for active association warnings
                equipoService.getEquipos({ limit: 5000 }).then(res => {
                    if (res && res.data) {
                        setAllEquipos(res.data);
                    }
                }).catch(err => console.error("Error fetching all equipments for association checks", err));

                setTotalItems(response.total || 0);
                setExpiringCount(response.expiringCount ?? 0);
                setExpiredCount(response.expiredCount ?? 0);
                setInactiveSamplerCount(response.inactiveSamplerCount ?? 0);
                setActiveCount(response.activeCount ?? 0);
                setFueraServicioCount(response.fueraServicioCount ?? 0);
                setBajaCount(response.bajaCount ?? 0);
                cargarProximosAVencer();
                if (response.catalogs) {
                    setCatalogs(response.catalogs);
                }
            } else {
                setEquipos([]);
            }
            return true;
        } catch (error) {
            console.error('Error fetching equipos:', error);
            return false;
        } finally {
            setLoading(false);
        }
    };

    const loadSolicitudes = async () => {
        try {
            // Load all active states so sort covers both pending and accepted solicitudes
            const [legacyAceptada, legacyPendiente, ursAceptada, ursPendiente, ursEnRevision] = await Promise.all([
                adminService.getSolicitudes({ estado: 'ACEPTADA' }).catch(() => []),
                adminService.getSolicitudes({ estado: 'PENDIENTE' }).catch(() => []),
                ursService.getRequests({ estado: 'ACEPTADA' }).catch(() => []),
                ursService.getRequests({ estado: 'PENDIENTE' }).catch(() => []),
                ursService.getRequests({ estado: 'EN_REVISION' }).catch(() => []),
            ]);

            // URS solicitudes: accept all (matching by id_equipo in getPendingRequestsForEquipo is the real guard)
            // Legacy solicitudes: filter by modulo/type keywords since they don't use id_equipo the same way
            const ursAll = [
                ...(Array.isArray(ursAceptada) ? ursAceptada : []),
                ...(Array.isArray(ursPendiente) ? ursPendiente : []),
                ...(Array.isArray(ursEnRevision) ? ursEnRevision : []),
            ];
            const legacyAll = [
                ...(Array.isArray(legacyAceptada) ? legacyAceptada : []),
                ...(Array.isArray(legacyPendiente) ? legacyPendiente : []),
            ].filter((s: any) => {
                if (s.modulo_destino === 'EQUIPOS') return true;
                const tipoRaw = (s.tipo_solicitud || '').toUpperCase();
                return tipoRaw.includes('EQUIPO') || tipoRaw.includes('TRASPASO') ||
                       tipoRaw.includes('BAJA') || tipoRaw.includes('ALTA') ||
                       tipoRaw.includes('MUESTREADOR') || tipoRaw.includes('REVISI');
            });

            // Merge and deduplicate by id_solicitud
            const seen = new Set<number>();
            const filteredData = [...ursAll, ...legacyAll].filter((s: any) => {
                const id = s.id_solicitud;
                if (seen.has(id)) return false;
                seen.add(id);
                return true;
            });

            setSolicitudesRealizadas(filteredData);
        } catch (error) {
            console.error("Error loading solicitudes:", error);
        }
    };

    // «Actualizar» recarga el inventario, las solicitudes y el calendario sin perder filtros ni la pestaña abierta;
    // el listado se atenúa con una barra arriba y sus filas vuelven a entrar animadas.
    const { recargando, version, recargar } = useRecargaSeccion(async () => {
        const [ok] = await Promise.all([fetchData(true), loadSolicitudes()]);
        setRecargaCalendario((n) => n + 1);
        return ok;
    });

    // --- Handlers ---
    const handleNotificationClick = async (sol: any) => {
        const type = sol.tipo_solicitud || sol.nombre_tipo || '';
        const isCreation = type === 'NUEVO_EQUIPO' || (type === 'ALTA' && !sol.datos_json?.isReactivation);
        if (isCreation) {
            setSelectedEquipo({
                ...sol.datos_json,
                id_equipo: undefined,
                requestId: sol.id_solicitud,
                requestStatus: sol.estado
            } as Equipo);
            abrirFormulario();
        } else {
            setReviewSolicitud(sol);
        }
    };

    // Avisa si el equipo tiene una solicitud pendiente (al abrir su ficha).
    const avisarSolicitudPendiente = (equipo: Equipo) => {
        const pending = solicitudesRealizadas.find(sol => {
            if (sol.estado !== 'PENDIENTE') return false;
            const datos = sol.datos_json || {};
            if (sol.tipo_solicitud === 'TRASPASO' && String(datos.id_equipo) === String(equipo.id_equipo)) return true;
            if (sol.tipo_solicitud === 'BAJA' && datos.equipos_baja && Array.isArray(datos.equipos_baja)) {
                return datos.equipos_baja.some((eb: any) => String(eb.id) === String(equipo.id_equipo));
            }
            if (sol.tipo_solicitud === 'ALTA' && datos.isReactivation && datos.equipos_alta && Array.isArray(datos.equipos_alta)) {
                return datos.equipos_alta.some((ea: any) => String(ea.id) === String(equipo.id_equipo));
            }
            return false;
        });

        if (pending) {
            showToast({
                id: `pending-solicitude-${equipo.id_equipo}`,
                type: 'warning',
                message: `Atención: Este equipo tiene una solicitud de ${pending.tipo_solicitud} PENDIENTE`,
                duration: 5000
            });
        }
    };

    const handleEdit = (equipo: Equipo) => {
        avisarSolicitudPendiente(equipo);
        setSelectedEquipo(equipo);
        abrirFormulario();
    };

    const abrirFichaPopup = (equipo: Equipo) => {
        avisarSolicitudPendiente(equipo);
        setFichaPopup(equipo);
    };

    const handleToggleStatus = async (equipo: Equipo) => {
        setEquipoStatusPending(equipo);
        setStatusObservation('');
        setShowStatusConfirmModal(true);
    };

    const pendienteOperativo = !!equipoStatusPending && esOperativo(equipoStatusPending);

    // Fuera de Servicio o Dado de Baja: aparece en Verificación de Temperatura solo si Calidad lo habilita aquí.
    const midaTemperatura = (e: Equipo) => /temperatura/i.test(String(e.que_mide || ''));
    // Se confirma en un diálogo propio (no el confirm del navegador).
    const [habilitacionPendiente, setHabilitacionPendiente] = useState<Equipo | null>(null);
    const [guardandoHabilitacion, setGuardandoHabilitacion] = useState(false);
    const cambiarHabilitacionVerifTemp = (equipo: Equipo) => setHabilitacionPendiente(equipo);
    const confirmarHabilitacionVerifTemp = async () => {
        const equipo = habilitacionPendiente;
        if (!equipo) return;
        setGuardandoHabilitacion(true);
        try {
            const r = await equipoService.habilitarVerifTemp(equipo.id_equipo, !equipo.habilitado_verif_temp);
            showToast({ type: 'success', message: r.message || 'Habilitación actualizada' });
            setHabilitacionPendiente(null);
            fetchData(true);
        } catch (error) {
            showToast({ type: 'error', message: (error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'No se pudo cambiar la habilitación' });
        } finally {
            setGuardandoHabilitacion(false);
        }
    };

    const confirmToggleStatus = async () => {
        if (!equipoStatusPending) return;
        setProcessingAction(true);
        try {
            // Operativo ↔ Fuera de Servicio (la baja definitiva va por solicitud de baja).
            const nuevoEstado = esOperativo(equipoStatusPending) ? 'Fuera de Servicio' : 'Operativo';
            const response = await equipoService.getEquipoById(equipoStatusPending.id_equipo);
            const latestData = response.success ? response.data : equipoStatusPending;
            await equipoService.updateEquipo(equipoStatusPending.id_equipo, {
                ...latestData,
                estado_equipo: nuevoEstado,
                estado: nuevoEstado === 'Operativo' ? 'Activo' : 'Inactivo',
                observacion: statusObservation
            });
            showToast({ type: 'success', message: `Equipo puesto como ${nuevoEstado}` });
            setShowStatusConfirmModal(false);
            setEquipoStatusPending(null);
            fetchData();
        } catch (error: any) {
            showToast({ type: 'error', message: error.message || 'Error al cambiar el estado' });
        } finally {
            setProcessingAction(false);
        }
    };

    const handleApprove = async () => {
        if (!reviewSolicitud) return;
        const needsTechnicalReview = reviewSolicitud.estado === 'PENDIENTE_TECNICA';

        if (needsTechnicalReview) {
            setProcessingAction(true);
            try {
                const type = reviewSolicitud.tipo_solicitud;
                const isInternal = type === 'EQUIPO_PERDIDO' || type === 'REPORTE_PROBLEMA';
                await adminService.updateSolicitudStatus(
                    reviewSolicitud.id_solicitud,
                    isInternal ? 'EN_REVISION' : 'PENDIENTE_CALIDAD',
                    isInternal ? 'Aceptado por Área Técnica' : 'Derivado a Calidad'
                );
                showToast({ type: 'success', message: 'Solicitud enviada a la siguiente etapa' });
                hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
                setReviewSolicitud(null);
                loadSolicitudes();
            } catch (error) {
                showToast({ type: 'error', message: 'Error al procesar solicitud' });
            } finally {
                setProcessingAction(false);
            }
            return;
        }

        if (reviewSolicitud.tipo_solicitud === 'BAJA' || reviewSolicitud.tipo_solicitud === 'EQUIPO_PERDIDO') {
            if (reviewSolicitud.datos_json?.id_equipo) {
                setEquipoBajaPending({
                    id: String(reviewSolicitud.datos_json.id_equipo),
                    nombre: reviewSolicitud.datos_json.nombre || reviewSolicitud.datos_json.codigo || 'Equipo',
                    datos_json: reviewSolicitud.datos_json,
                    id_solicitud: reviewSolicitud.id_solicitud
                });
                setBajaObservation('');
                setShowConfirmBajaModal(true);
                setReviewSolicitud(null);
            }
        } else {
            const type = reviewSolicitud.tipo_solicitud;
            if (type === 'ALTA' || type === 'NUEVO_EQUIPO') {
                const isReactivation = type === 'ALTA' && reviewSolicitud.datos_json?.isReactivation;
                if (isReactivation) {
                    setEquipoAltaPending({
                        id: reviewSolicitud.datos_json.id_equipo_original,
                        nombre: reviewSolicitud.datos_json.nombre || 'Equipo',
                        codigo: reviewSolicitud.datos_json.codigo || '',
                        originalId: reviewSolicitud.datos_json.id_equipo_original,
                        datos_json: reviewSolicitud.datos_json,
                        id_solicitud: reviewSolicitud.id_solicitud,
                        vigencia_propuesta: reviewSolicitud.datos_json.vigencia
                    });
                    setReactivationVigencia(reviewSolicitud.datos_json.vigencia || '');
                    setShowConfirmAltaModal(true);
                    setReviewSolicitud(null);
                } else {
                    hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
                    setReviewSolicitud(null);
                    setSelectedEquipo({
                        ...reviewSolicitud.datos_json,
                        id_equipo: undefined,
                        requestId: reviewSolicitud.id_solicitud,
                        requestStatus: reviewSolicitud.estado
                    });
                    abrirFormulario();
                }
            } else if (type === 'TRASPASO') {
                if (reviewSolicitud.datos_json?.id_equipo) {
                    const equipId = Number(reviewSolicitud.datos_json.id_equipo);
                    hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
                    setReviewSolicitud(null);
                    setSelectedEquipo({
                        id_equipo: equipId,
                        requestId: reviewSolicitud.id_solicitud,
                        requestStatus: reviewSolicitud.estado,
                        ubicacion: reviewSolicitud.datos_json.nueva_ubicacion,
                        id_muestreador: reviewSolicitud.datos_json.nuevo_responsable_id || 0,
                        vigencia: reviewSolicitud.datos_json.vigencia
                    } as Equipo);
                    abrirFormulario();
                }
            } else if (type === 'VIGENCIA_PROXIMA') {
                const idEquipo = reviewSolicitud.datos_json.id_equipo;
                if (idEquipo) {
                    setEquipoAltaPending({
                        id: String(idEquipo),
                        nombre: reviewSolicitud.datos_json.nombre_equipo || 'Equipo',
                        codigo: reviewSolicitud.datos_json.codigo_equipo || '',
                        originalId: Number(idEquipo),
                        datos_json: reviewSolicitud.datos_json,
                        id_solicitud: reviewSolicitud.id_solicitud,
                        vigencia_propuesta: reviewSolicitud.datos_json.nueva_vigencia_solicitada
                    });
                    setReactivationVigencia(reviewSolicitud.datos_json.nueva_vigencia_solicitada || '');
                    setShowConfirmAltaModal(true);
                    setReviewSolicitud(null);
                }
            } else if (['EQUIPO_PERDIDO', 'REPORTE_PROBLEMA', 'REVISION', 'EQUIPO_DESHABILITADO'].includes(type)) {
                if (reviewSolicitud.estado === 'PENDIENTE_CALIDAD') {
                    setResolutionFeedback('');
                    setResolutionDate(reviewSolicitud.datos_json?.vigencia || '');
                    setSolicitudInResolution(reviewSolicitud);
                    setShowResolutionModal(true);
                    setReviewSolicitud(null);
                } else {
                    setProcessingAction(true);
                    try {
                        await adminService.updateSolicitudStatus(reviewSolicitud.id_solicitud, 'APROBADO', 'Aprobado por Calidad');
                        showToast({ type: 'success', message: 'Solicitud aprobada' });
                        hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
                        setReviewSolicitud(null);
                        loadSolicitudes();
                        fetchData();
                    } catch (error) {
                        showToast({ type: 'error', message: 'Error al aprobar' });
                    } finally {
                        setProcessingAction(false);
                    }
                }
            }
        }
    };

    const confirmFinalResolution = async () => {
        if (!resolutionFeedback.trim()) return;
        setProcessingAction(true);
        try {
            await adminService.updateSolicitudStatus(solicitudInResolution.id_solicitud, 'APROBADO', resolutionFeedback);
            const idEquipo = solicitudInResolution.datos_json?.id_equipo || solicitudInResolution.datos_json?.id_equipo_original;
            if (idEquipo && resolutionDate) {
                await adminService.updateEquipo(idEquipo, {
                    vigencia: resolutionDate,
                    estado: 'Activo',
                    estado_equipo: 'Operativo',
                    observacion: `Reactivación aprobada: ${resolutionFeedback}`
                });
            }
            showToast({ type: 'success', message: 'Resolución completada' });
            setShowResolutionModal(false);
            loadSolicitudes();
            fetchData();
        } catch (error) {
            showToast({ type: 'error', message: 'Error procesando resolución' });
        } finally {
            setProcessingAction(false);
        }
    };

    const confirmApproveAlta = async () => {
        if (!equipoAltaPending || !reactivationVigencia) return;
        const solicitudId = equipoAltaPending.id_solicitud;
        if (!solicitudId) {
            showToast({ type: 'error', message: 'No se encontró el ID de la solicitud asociada' });
            return;
        }
        setProcessingAction(true);
        try {
            const resp = await equipoService.getEquipoById(equipoAltaPending.originalId);
            const current = resp.success ? resp.data : {};
            const isVigenciaOnly = equipoAltaPending.datos_json?.tipo_solicitud === 'VIGENCIA_PROXIMA';

            await equipoService.updateEquipo(equipoAltaPending.originalId, {
                ...current,
                estado: isVigenciaOnly ? (current.estado || 'Activo') : 'Activo',
                ...(isVigenciaOnly ? {} : { estado_equipo: 'Operativo' }),
                vigencia: reactivationVigencia
            });

            const currentSol = { id_solicitud: solicitudId, datos_json: equipoAltaPending.datos_json };
            const eqAltas = currentSol.datos_json?.equipos_alta;

            if (eqAltas) {
                const updated = eqAltas.map((e: any) => String(e.id) === String(equipoAltaPending.id) ? { ...e, procesado: true } : e);
                const allDone = updated.every((e: any) => e.procesado);
                const newJson = { ...currentSol.datos_json, equipos_alta: updated };

                await adminService.updateSolicitudStatus(
                    equipoAltaPending.id_solicitud!,
                    allDone ? 'APROBADO' : 'PENDIENTE',
                    allDone ? 'Reactivación finalizada' : 'Parcial procesada',
                    newJson,
                    equipoAltaPending.id,
                    'APROBADO'
                );
                if (allDone) {
                    setReviewSolicitud(null);
                    hideNotification(`${equipoAltaPending.id_solicitud}-PENDIENTE`);
                } else {
                    setReviewSolicitud({ ...currentSol, datos_json: newJson });
                }
            } else {
                await adminService.updateSolicitudStatus(equipoAltaPending.id_solicitud!, 'APROBADO', 'Procesado', undefined, equipoAltaPending.id, 'APROBADO');
                setReviewSolicitud(null);
                hideNotification(`${equipoAltaPending.id_solicitud}-PENDIENTE`);
            }

            showToast({ type: 'success', message: 'Reactivación correcta' });
            setShowConfirmAltaModal(false);
            fetchData();
            loadSolicitudes();
        } catch (error) {
            showToast({ type: 'error', message: 'Error al activar' });
        } finally {
            setProcessingAction(false);
        }
    };

    const confirmApproveBaja = async () => {
        if (!equipoBajaPending) return;
        const isLost = equipoBajaPending.datos_json?.tipo_solicitud === 'EQUIPO_PERDIDO';
        if (isLost && !bajaObservation.trim()) return;

        setProcessingAction(true);
        try {
            if (!isLost) await equipoService.deleteEquipo(Number(equipoBajaPending.id));

            const eqBajas = (equipoBajaPending.datos_json?.equipos_baja || []).map((e: any) =>
                String(e.id) === String(equipoBajaPending.id) ? { ...e, procesado: true } : e
            );
            const allDone = eqBajas.every((e: any) => e.procesado);
            const newJson = { ...equipoBajaPending.datos_json, equipos_baja: eqBajas };

            await adminService.updateSolicitudStatus(
                equipoBajaPending.id_solicitud!,
                allDone ? 'APROBADO' : 'PENDIENTE',
                isLost ? bajaObservation : 'Baja procesada',
                newJson,
                equipoBajaPending.id,
                'APROBADO'
            );

            if (allDone) {
                setReviewSolicitud(null);
                hideNotification(`${equipoBajaPending.id_solicitud}-PENDIENTE`);
            } else {
                setReviewSolicitud((prev: any) => prev ? { ...prev, datos_json: newJson } : null);
            }
            setShowConfirmBajaModal(false);
            fetchData();
            loadSolicitudes();
        } catch (error) {
            showToast({ type: 'error', message: 'Error en baja' });
        } finally {
            setProcessingAction(false);
        }
    };

    const handleReject = async (feedback: string) => {
        if (!reviewSolicitud) return;
        setProcessingAction(true);
        try {
            const finalStatus = reviewSolicitud.estado === 'PENDIENTE_TECNICA' ? 'RECHAZADO_TECNICA' : 'RECHAZADA';
            await adminService.updateSolicitudStatus(reviewSolicitud.id_solicitud, finalStatus, feedback);
            showToast({ type: 'success', message: 'Rechazo completado' });
            hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
            setReviewSolicitud(null);
            loadSolicitudes();
        } catch (error) {
            showToast({ type: 'error', message: 'Error al rechazar' });
        } finally {
            setProcessingAction(false);
        }
    };

    const handleApproveAllBaja = async () => {
        if (!reviewSolicitud || !reviewSolicitud.datos_json?.equipos_baja) return;
        setProcessingAction(true);
        try {
            const list = reviewSolicitud.datos_json.equipos_baja;
            const pending = list.filter((e: any) => !e.procesado);
            for (const item of pending) {
                await equipoService.deleteEquipo(Number(item.id));
            }
            const updatedList = list.map((e: any) => ({ ...e, procesado: true }));
            await adminService.updateSolicitudStatus(
                reviewSolicitud.id_solicitud,
                'APROBADO',
                'Baja masiva aprobada por administración',
                { ...reviewSolicitud.datos_json, equipos_baja: updatedList }
            );
            showToast({ type: 'success', message: 'Todos los equipos han sido dados de baja' });
            hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
            setReviewSolicitud(null);
            loadSolicitudes();
            fetchData();
        } catch (error) {
            showToast({ type: 'error', message: 'Error en procesamiento masivo' });
        } finally {
            setProcessingAction(false);
        }
    };

    const handleApproveAllAlta = async () => {
        if (!reviewSolicitud || !reviewSolicitud.datos_json?.equipos_alta) return;
        setProcessingAction(true);
        try {
            const list = reviewSolicitud.datos_json.equipos_alta;
            const pending = list.filter((e: any) => !e.procesado);
            for (const item of pending) {
                const resp = await equipoService.getEquipoById(item.id);
                const current = resp.success ? resp.data : {};
                await equipoService.updateEquipo(item.id, {
                    ...current,
                    estado: 'Activo',
                    estado_equipo: 'Operativo',
                    vigencia: item.vigencia || current.vigencia
                });
            }
            const updatedList = list.map((e: any) => ({ ...e, procesado: true }));
            await adminService.updateSolicitudStatus(
                reviewSolicitud.id_solicitud,
                'APROBADO',
                'Reactivación masiva aprobada',
                { ...reviewSolicitud.datos_json, equipos_alta: updatedList }
            );
            showToast({ type: 'success', message: 'Todos los equipos han sido reactivados' });
            hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
            setReviewSolicitud(null);
            loadSolicitudes();
            fetchData();
        } catch (error) {
            showToast({ type: 'error', message: 'Error en reactivación masiva' });
        } finally {
            setProcessingAction(false);
        }
    };

    const handleOpenIndividualRejection = (item: any, bulkType: 'ALTA' | 'BAJA') => {
        setRejectionTarget({ type: 'ITEM', equipo: item, bulkType });
        setLocalRejectionFeedback('');
        setShowRejectionReasonModal(true);
    };

    const confirmRejectWithFeedback = async () => {
        if (!reviewSolicitud || !localRejectionFeedback.trim()) return;
        setProcessingAction(true);
        try {
            if (rejectionTarget?.type === 'SOLICITUD') {
                await handleReject(localRejectionFeedback);
            } else {
                const { equipo, bulkType } = rejectionTarget!;
                const field = bulkType === 'BAJA' ? 'equipos_baja' : 'equipos_alta';
                const list = reviewSolicitud.datos_json[field];
                const updatedList = list.map((e: any) =>
                    String(e.id) === String(equipo.id) ? { ...e, procesado: true, rechazado: true } : e
                );
                const allDone = updatedList.every((e: any) => e.procesado);
                const someApproved = updatedList.some((e: any) => e.procesado && !e.rechazado);

                await adminService.updateSolicitudStatus(
                    reviewSolicitud.id_solicitud,
                    allDone ? (someApproved ? 'APROBADO' : 'RECHAZADO') : 'PENDIENTE',
                    localRejectionFeedback,
                    { ...reviewSolicitud.datos_json, [field]: updatedList },
                    equipo.id,
                    'RECHAZADO'
                );

                if (allDone) {
                    hideNotification(`${reviewSolicitud.id_solicitud}-${reviewSolicitud.estado}`);
                    setReviewSolicitud(null);
                } else {
                    setReviewSolicitud({
                        ...reviewSolicitud,
                        datos_json: { ...reviewSolicitud.datos_json, [field]: updatedList }
                    });
                }
                showToast({ type: 'info', message: 'Item rechazado' });
            }
            setShowRejectionReasonModal(false);
            loadSolicitudes();
        } catch (error) {
            showToast({ type: 'error', message: 'Error al rechazar' });
        } finally {
            setProcessingAction(false);
        }
    };


    const [solicitudHistorial, setSolicitudHistorial] = useState<any[]>([]);
    const [loadingHistorial, setLoadingHistorial] = useState(false);

    useEffect(() => {
        const fetchHistorial = async () => {
            if (reviewSolicitud?.id_solicitud) {
                setLoadingHistorial(true);
                try {
                    const res = await adminService.getSolicitudHistorial(reviewSolicitud.id_solicitud);
                    setSolicitudHistorial(res.data || []);
                } catch {
                    showToast({ type: 'error', message: 'No se pudo cargar el historial de la solicitud' });
                } finally {
                    setLoadingHistorial(false);
                }
            } else {
                setSolicitudHistorial([]);
            }
        };
        fetchHistorial();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reviewSolicitud]);

    const handleClearFilters = () => {
        setLocalSearchTerm('');
        setSearchTerm('');
        setFilterTipo(null);
        setFilterSede(null);
        setFilterEstado(null);
        setFilterMuestreador(null);
        setFilterFechaDesde('');
        setFilterFechaHasta('');
        setFilterModalidad(null);
        setFilterVigencia(null);
        setFilterFamilia(null);
        setFilterDocumento(null);
        setFilterExpired(false);
        setFilterInactiveSampler(false);
        setPage(1);
    };

    // Clic en el encabezado "Nombre": alterna A-Z / Z-A.
    const handleClickNombre = () => {
        if (sortBy === 'nombre') {
            setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortBy('nombre');
            setSortOrder('asc');
        }
    };

    // Clic en "Sede"/"Estado": recorre los valores disponibles uno a uno
    // (como un filtro rápido) y al llegar al final vuelve a "todos".
    const ciclarValor = (valores: string[], actual: string | null): string | null => {
        if (!actual) return valores[0] ?? null;
        const idx = valores.indexOf(actual);
        return valores[idx + 1] ?? null;
    };

    const handleClickSede = () => {
        setFilterSede(ciclarValor(catalogs.sedes, filterSede));
    };

    const handleClickEstado = () => {
        const next = ciclarValor(catalogs.estados, filterEstado);
        setFilterEstado(next);
        if (next !== 'Operativo') {
            setFilterExpired(false);
            setFilterInactiveSampler(false);
        }
    };

    // Botón unificado "Subir y Analizar Excel": igual que antes, muestra la
    // zona de arrastrar/seleccionar antes de analizar — solo que el backend
    // detecta el tipo (ver analizarExcelAuto en equipo.controller.js), así el
    // usuario no tiene que saber de antemano si es el Inventario o el Resumen
    // de Temperaturas.
    const seleccionarArchivoAuto = (file: File | null) => {
        if (file && !file.name.toLowerCase().endsWith('.xlsx')) {
            showToast({ type: 'error', message: 'El archivo debe ser un Excel (.xlsx)' });
            return;
        }
        setArchivoSeleccionadoAuto(file);
    };

    const handleAnalizarAuto = async () => {
        const file = archivoSeleccionadoAuto;
        if (!file) return;
        setAnalizandoAuto(true);
        try {
            const res = await equipoService.analizarExcelAuto(file);
            setArchivoAnalizado(file);
            if (res.tipo === 'equipos') {
                setResultadoAutoEquipos(res);
                setShowExcelAnalysisModal(true);
            } else {
                setResultadoAutoTemperatura(res);
                setShowTemperaturaAnalysisModal(true);
            }
            setShowUploadAutoModal(false);
            setArchivoSeleccionadoAuto(null);
        } catch (err: any) {
            showToast({ type: 'error', message: err?.response?.data?.message || 'No se pudo analizar el archivo' });
        } finally {
            setAnalizandoAuto(false);
            if (fileInputAutoRef.current) fileInputAutoRef.current.value = '';
        }
    };

    // --- Helper Logic ---
    const getTipoLabelDisplay = (sol: any) => {
        const type = (sol.tipo_solicitud || sol.nombre_tipo || '');
        if (type === 'ALTA') return sol.datos_json?.isReactivation ? 'Activación' : 'Creación';
        if (['NUEVO_EQUIPO', 'BAJA', 'TRASPASO', 'VIGENCIA_PROXIMA', 'REPORTE_PROBLEMA', 'REVISION', 'EQUIPO_PERDIDO', 'EQUIPO_DESHABILITADO', 'BAJA_EQUIPO', 'TRASPASO_EQUIPO'].includes(type) || type.toUpperCase().includes('EQUIPO')) {
            return type.replace(/_/g, ' ');
        }
        return type;
    };

    const getPendingRequestsForEquipo = (id: number) => {
        return solicitudesRealizadas.filter(sol => {
            const d = sol.datos_json || {};
            const typeRaw = (sol.tipo_solicitud || sol.nombre_tipo || '').toUpperCase();
            const formType = (d._form_type || '').toUpperCase();

            // Check direct id_equipo
            if (String(d.id_equipo) === String(id)) return true;
            if (String(d.id_equipo_original) === String(id)) return true;

            // Special cases for bulk or specific types
            if ((typeRaw.includes('TRASPASO') || formType.includes('TRASPASO')) && String(d.id_equipo || d.id_equipo_original) === String(id)) return true;
            if (typeRaw.includes('BAJA') || formType.includes('BAJA')) {
                if (d.equipos_baja?.some((eb: any) => String(eb.id) === String(id))) return true;
                if (String(d.id_equipo || d.id_equipo_original) === String(id)) return true;
            }
            if ((typeRaw.includes('ALTA') || formType.includes('ALTA')) && (d.isReactivation || typeRaw.includes('REACTIVACION') || formType.includes('REACTIVACION'))) {
                if (d.equipos_alta?.some((ea: any) => String(ea.id) === String(id))) return true;
                if (String(d.id_equipo_original || d.id_equipo) === String(id)) return true;
            }

            // Include other types that might reference an equipment
            const typeMatched = ['EQUIPO_PERDIDO', 'REPORTE_PROBLEMA', 'REVISION', 'EQUIPO_DESHABILITADO', 'VIGENCIA_PROXIMA'];
            if (typeMatched.some(t => typeRaw.includes(t) || formType.includes(t)) || typeRaw.includes('REVISI')) {
                if (String(d.id_equipo) === String(id) || String(d.id_equipo_original) === String(id)) return true;
            }

            return false;
        });
    };

    const hasActiveFilters = useMemo(() =>
        searchTerm !== '' || filterTipo || filterSede || filterEstado || filterMuestreador || filterModalidad || filterVigencia || filterFamilia || filterDocumento || filterFechaDesde || filterFechaHasta || filterExpired || filterInactiveSampler,
    [searchTerm, filterTipo, filterSede, filterEstado, filterMuestreador, filterModalidad, filterVigencia, filterFamilia, filterDocumento, filterFechaDesde, filterFechaHasta, filterExpired, filterInactiveSampler]);

    // Cuenta solo los filtros que viven dentro del panel lateral (Tipo/Sede/
    // Estado/Responsable/Vigencia) — búsqueda y los 3 atajos rápidos tienen
    // su propio indicador visual y no suman acá.
    const panelFilterCount = useMemo(() =>
        [filterTipo, filterSede, filterEstado, filterMuestreador, filterModalidad, filterVigencia, filterFamilia, filterDocumento, filterFechaDesde, filterFechaHasta].filter(Boolean).length,
    [filterTipo, filterSede, filterEstado, filterMuestreador, filterModalidad, filterVigencia, filterFamilia, filterDocumento, filterFechaDesde, filterFechaHasta]);

    // Vista por defecto (sortBy === 'vigencia'): solicitudes pendientes
    // primero, luego los que vencen pronto (más cercano primero). Si el
    // usuario eligió otro orden (Nombre o Activos primero, vía el combobox o
    // haciendo clic en el encabezado "Nombre"), el backend ya devolvió las
    // filas en ese orden — no se reordenan acá, o se perdería justo el orden
    // que pidió.
    const sortedEquipos = useMemo(() => {
        if (sortBy !== 'vigencia') return equipos;
        return [...equipos].sort((a, b) => {
            const aAlert = getPendingRequestsForEquipo(a.id_equipo).length > 0 ? 2 : 0;
            const bAlert = getPendingRequestsForEquipo(b.id_equipo).length > 0 ? 2 : 0;
            const aExp = (isDateExpiringSoon(a.vigencia) || isDateExpired(a.vigencia)) ? 1 : 0;
            const bExp = (isDateExpiringSoon(b.vigencia) || isDateExpired(b.vigencia)) ? 1 : 0;
            const priorityDiff = (bAlert + bExp) - (aAlert + aExp);
            if (priorityDiff !== 0) return priorityDiff;
            // Mismo nivel de prioridad: ordenar por fecha de vigencia ascendente (vence antes = primero)
            const aDate = parseDate(a.vigencia)?.getTime() ?? Infinity;
            const bDate = parseDate(b.vigencia)?.getTime() ?? Infinity;
            return aDate - bDate;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [equipos, solicitudesRealizadas, sortBy]);

    // --- Render Logic ---
    if (viewMode === 'form') {
        return (
            // El módulo ya no scrollea a nivel de página (ver isFullHeightModule
            // en MainLayout), así que el formulario —que sí es largo— necesita su
            // propio contenedor con scroll.
            <div className={cn('h-full min-h-0 overflow-y-auto', closingForm ? 'adl-fold' : 'adl-unfold')}>
                <div style={{ padding: 24, width: '100%' }}>
                    <EquipoForm
                        initialData={selectedEquipo}
                        onCancel={() => cerrarFormulario()}
                        onSave={(createdEquipoId) => cerrarFormulario(() => {
                            fetchData();
                            loadSolicitudes();
                            // Al crear una sola unidad, abrir directamente el equipo recién creado.
                            if (createdEquipoId) {
                                equipoService.getEquipoById(createdEquipoId)
                                    .then((resp) => { const eq = resp?.data ?? resp; if (eq?.id_equipo) handleEdit(eq); })
                                    .catch(() => {});
                            }
                        })}
                        pendingRequests={selectedEquipo ? getPendingRequestsForEquipo(selectedEquipo.id_equipo) : []}
                        onRefreshSolicitudes={() => { loadSolicitudes(); fetchData(); }}
                    />
                </div>
            </div>
        );
    }

    const isExpiredOrSoon = (equipo: Equipo) => isDateExpiringSoon(equipo.vigencia) || isDateExpired(equipo.vigencia);

    const exportarFormato = async (formato: 'inventario' | 'temperaturas') => {
        setExportandoFormato(formato);
        try {
            const { blob, nombre } = await equipoService.exportarFormatoExcel(formato);
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', nombre);
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => window.URL.revokeObjectURL(url), 1000);
        } catch {
            showToast({ type: 'error', message: formato === 'inventario' ? 'No se pudo exportar el inventario' : 'No se pudo exportar las temperaturas' });
        } finally {
            setExportandoFormato(null);
        }
    };

    const descargarDoc = async (equipo: Equipo) => {
        setDocDescargando(equipo.id_equipo);
        try {
            await descargarDocumentoRevision('equipo', equipo.id_equipo, equipo.documento_nombre);
        } catch {
            showToast({ type: 'error', message: 'No se pudo descargar el documento' });
        } finally {
            setDocDescargando(null);
        }
    };

    // Opens a preview popup instead of directly downloading.
    // Falls back to a download trigger for unsupported MIME types.
    const abrirDoc = async (equipo: Equipo) => {
        if (docDescargando === equipo.id_equipo) return;
        setDocDescargando(equipo.id_equipo);
        try {
            const blob = await equipoService.descargarDocumentoEquipo(equipo.id_equipo);
            const mimeType = blob.type || 'application/octet-stream';
            const blobUrl = window.URL.createObjectURL(blob);
            const nombre = equipo.documento_nombre || `documento-${equipo.id_equipo}`;
            // Inline-previewable types: PDF and images
            const previewable = mimeType.startsWith('image/') || mimeType === 'application/pdf';
            if (previewable) {
                setDocPreview({ equipo, blobUrl, mimeType, nombre });
            } else {
                // Unsupported: trigger download directly
                const link = document.createElement('a');
                link.href = blobUrl;
                link.setAttribute('download', nombre);
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
            }
        } catch {
            showToast({ type: 'error', message: 'No se pudo abrir el documento' });
        } finally {
            setDocDescargando(null);
        }
    };

    const cerrarDocPreview = () => {
        if (docPreview) window.URL.revokeObjectURL(docPreview.blobUrl);
        setDocPreview(null);
    };

    // Celda de la columna "Documento": el informe de la revisión vigente (el
    // documento sigue siendo opcional al crear/editar un equipo — ver
    // EquipoForm). Las versiones anteriores conservan el suyo y se descargan
    // desde el historial, dentro de "Editar Equipo".
    const renderDocumento = (equipo: Equipo) => {
        if (!equipo.documento_ruta) return <span className="text-xs text-muted-foreground">—</span>;
        const nombre = equipo.documento_nombre || 'Documento';
        return (
            <button
                type="button"
                title={`Ver documento: ${nombre}`}
                disabled={docDescargando === equipo.id_equipo}
                onClick={(e) => { e.stopPropagation(); abrirDoc(equipo); }}
                className="flex w-full min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-xs text-primary transition-colors hover:bg-primary/10 disabled:opacity-60"
            >
                {docDescargando === equipo.id_equipo
                    ? <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    : <IconPaperclip size={13} className="shrink-0" />}
                <span className="truncate">{nombre}</span>
            </button>
        );
    };

    const rowActions = (equipo: Equipo, isInactive: boolean) => {
        const actions: RowAction[] = [
            {
                label: 'Ver datos del equipo',
                icon: <IconFileDescription size={16} />,
                onClick: () => setFichaPopup(equipo),
                hidden: !soloVista,
            },
            {
                // También disponible en la columna "Documento" de la tabla; se deja
                // acá también para el menú de la vista móvil (tarjetas).
                label: docDescargando === equipo.id_equipo ? 'Cargando...' : 'Ver documento',
                icon: <IconPaperclip size={16} />,
                onClick: () => abrirDoc(equipo),
                disabled: docDescargando === equipo.id_equipo,
                hidden: !equipo.documento_ruta,
            },
            {
                label: 'Ficha técnica (OI-FoGe-22)',
                icon: <IconFileDescription size={16} />,
                onClick: () => setFichaEquipo({ tipo: 'tecnica', equipo }),
                separatorBefore: !!equipo.documento_ruta,
                // Las fichas se arman y guardan acá: quien solo consulta no las crea ni modifica.
                hidden: soloAlcance,
            },
            {
                label: 'Historial por año (OI-FoGe-24)',
                icon: <IconHistory size={16} />,
                onClick: () => setFichaEquipo({ tipo: 'historial', equipo }),
                // Quien solo consulta (muestreador con alcance) también lo ve, en modo solo lectura.
            },
            {
                // QR temporal (5 min) que se genera en el momento: al escanearlo se ve toda la información del equipo
                // desde el celular, sin iniciar sesión.
                label: 'Ver info por QR',
                icon: <IconQrcode size={16} />,
                onClick: () => setQrEquipo(equipo),
            },
            {
                label: 'Observaciones de historial eliminadas',
                icon: <IconTrash size={16} />,
                onClick: () => setEliminadasEquipo(equipo),
                hidden: !veEliminadas,
            },
            {
                label: 'Ficha de entrega (OI-FoGe-36)',
                icon: <IconFileCertificate size={16} />,
                onClick: () => setFichaEquipo({ tipo: 'entrega', equipo }),
                hidden: soloVista,
            },
            {
                label: 'Recepción y puesta en marcha (OI-FoGe-42)',
                icon: <IconClipboardCheck size={16} />,
                onClick: () => setPuestaMarchaEquipo(equipo),
                hidden: soloVista,
            },
            {
                label: equipo.habilitado_verif_temp ? 'Quitar habilitación para verificación de T°' : 'Habilitar para verificación de T°',
                icon: <IconTemperature size={16} />,
                onClick: () => cambiarHabilitacionVerifTemp(equipo),
                disabled: !canEditEquipo,
                // Solo hace falta si no está Operativo (los Operativos aparecen siempre) y mide temperatura.
                hidden: !hasPermission('AI_MA_EDITAR_EQUIPO') || esOperativo(equipo) || !midaTemperatura(equipo),
                separatorBefore: true,
            },
            {
                label: 'Editar',
                icon: <IconEdit size={16} />,
                separatorBefore: true,
                onClick: () => handleEdit(equipo),
                disabled: !canEditEquipo,
                hidden: !hasPermission('AI_MA_EDITAR_EQUIPO'),
            },
            {
                label: isInactive ? 'Poner Operativo' : 'Poner Fuera de Servicio',
                icon: <IconPower size={16} />,
                onClick: () => handleToggleStatus(equipo),
                disabled: !canEditEquipo,
                hidden: !hasPermission(isInactive ? 'EQ_ACTIVAR' : 'EQ_DESACTIVAR'),
                danger: !isInactive,
                separatorBefore: true,
            },
            {
                // Solo Informática, y solo sirve para un ingreso erróneo recién creado: si ya tiene
                // verificaciones, puesta en marcha o fichas guardadas, el backend la rechaza y hay que
                // usar "Poner Fuera de Servicio" / "Dar de baja" en su lugar.
                label: 'Eliminar definitivamente',
                icon: <IconTrash size={16} />,
                onClick: () => { setMotivoEliminar(''); setEquipoAEliminar(equipo); },
                hidden: !hasPermission('EQ_ELIMINAR_DEFINITIVO'),
                danger: true,
                separatorBefore: true,
            },
            {
                // Todos los documentos del equipo en un solo PDF (portada, índice y cada documento completo).
                label: 'Descargar expediente',
                icon: <IconFileStack size={16} />,
                onClick: () => setExpedienteEquipo(equipo),
                separatorBefore: true,
            },
        ];
        return (
            <div className="flex justify-end">
                <RowActionsMenu actions={actions} label={`Acciones para ${equipo.nombre}`} />
            </div>
        );
    };

    const handleKpiClick = (filter: KpiFilter) => {
        setActiveView('list');
        setPage(1);
        setFilterExpired(false);
        setFilterInactiveSampler(false);
        setFilterFechaDesde('');
        setFilterFechaHasta('');
        setFilterEstado(null);
        if (filter === 'activos') {
            setFilterEstado('Operativo');
        } else if (filter === 'vencidos') {
            setFilterExpired(true);
        } else if (filter === 'por_vencer') {
            setFilterFechaDesde(todayStr);
            setFilterFechaHasta(in30Str);
            setFilterEstado('Operativo');
        }
        // 'all' y 'sin_asignar' van a la lista sin filtros especiales
    };

    return (
        // En teléfono la página scrollea completa (ver isFullHeightModule en
        // MainLayout): fijar la cabecera dejaba la lista en una franja mínima.
        <div className={cn('shadcn-scope adl-fade-in w-full', !isMobile && 'flex h-full min-h-0 flex-col')}>
            {/* Desde tablet: encabezado, pestañas y filtros quedan fijos arriba. */}
            <div className={cn('flex flex-col gap-4 px-4 pt-4 md:px-6 md:pt-6', !isMobile && 'shrink-0')}>
                {proximosAVencer.length > 0 && (
                    <div role="alert" className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200 sm:flex-row sm:items-center">
                        <IconAlertTriangle size={20} className="shrink-0" />
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold">
                                {proximosAVencer.length === 1
                                    ? '1 equipo operativo vence en los próximos 5 días'
                                    : `${proximosAVencer.length} equipos operativos vencen en los próximos 5 días`}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1.5">
                                {proximosAVencer.slice(0, 8).map(eq => (
                                    <span key={eq.id_equipo} className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs dark:bg-amber-900/50">
                                        <span className="font-semibold">{eq.codigo}</span>
                                        <span>· {textoDias(diasParaVencer(eq.vigencia))} ({formatearFecha(eq.vigencia)})</span>
                                    </span>
                                ))}
                                {proximosAVencer.length > 8 && (
                                    <span className="px-1 py-0.5 text-xs">y {proximosAVencer.length - 8} más</span>
                                )}
                            </div>
                        </div>
                        <Button size="sm" variant="outline" className="shrink-0 border-amber-300 bg-transparent hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/50" onClick={verProximosAVencer}>
                            Ver equipos
                        </Button>
                    </div>
                )}
                <PageHeader
                    title="Inventario de Equipos"
                    subtitle="Administra y supervisa los equipos de medición del sistema."
                    onBack={onBack}
                    rightSection={(
                        <div className="flex flex-wrap items-center gap-2">
                            <BotonFormatoFicha codigos={['OI-FoGe-22', 'OI-FoGe-24', 'OI-FoGe-36', 'OI-FoGe-42']} />
                            {/* Recarga el inventario, las solicitudes y el calendario sin perder filtros ni la pestaña abierta. */}
                            <BotonRecargar onRecargar={recargar} />
                        </div>
                    )}
                    breadcrumbItems={[{ label: 'Medio Ambiente' }, { label: 'Equipos', onClick: () => setActiveSubmodule('gc-hub-mam') }, { label: 'Inventario de Equipos' }]}
                />

                {/* Misma botonera segmentada que el resto de los listados (borde, fondo
                    claro, activo en gris, conteo en gris). En teléfono la fila se desliza
                    en horizontal en vez de comprimir los botones. */}
                {(() => {
                    const tab = (activo: boolean) => cn(
                        'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 text-[13px] font-medium transition-colors',
                        activo ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
                    );
                    const conteo = (n: number) => n > 0 ? <span className="tabular-nums text-muted-foreground">{n}</span> : null;
                    return (
                <div className="scrollbar-none overflow-x-auto">
                <div className="inline-flex gap-0.5 rounded-lg border border-border bg-background p-0.5" role="group" aria-label="Vista de equipos">
                    <button
                        type="button"
                        aria-pressed={activeView === 'general'}
                        onClick={() => {
                            setActiveView('general');
                            setFilterExpired(false);
                            setFilterInactiveSampler(false);
                            setFilterFechaDesde('');
                            setFilterFechaHasta('');
                            setFilterEstado(null);
                            setPage(1);
                        }}
                        className={tab(activeView === 'general')}
                    >
                        General
                    </button>
                    <button
                        type="button"
                        aria-pressed={isPorVencerActive}
                        onClick={() => {
                            setActiveView('list');
                            setFilterFechaDesde(todayStr);
                            setFilterFechaHasta(in30Str);
                            setFilterEstado('Operativo');
                            setFilterExpired(false);
                            setFilterInactiveSampler(false);
                            setPage(1);
                        }}
                        className={tab(isPorVencerActive)}
                    >
                        Por vencer {conteo(expiringCount)}
                    </button>
                    <button type="button" aria-pressed={isFueraServicioActive} onClick={() => verEstado('Fuera de Servicio')} className={tab(isFueraServicioActive)}>
                        Fuera de Servicio {conteo(fueraServicioCount)}
                    </button>
                    <button type="button" aria-pressed={isBajaActive} onClick={() => verEstado('Dado de Baja')} className={tab(isBajaActive)}>
                        Dado de Baja {conteo(bajaCount)}
                    </button>
                    <button
                        type="button"
                        aria-pressed={filterInactiveSampler}
                        onClick={() => {
                            setActiveView('list');
                            setFilterInactiveSampler(true);
                            setFilterEstado('Operativo');
                            setFilterExpired(false);
                            setFilterFechaDesde('');
                            setFilterFechaHasta('');
                            setPage(1);
                        }}
                        className={tab(filterInactiveSampler)}
                    >
                        Muestreador inactivo {conteo(inactiveSamplerCount)}
                    </button>
                    <button
                        type="button"
                        aria-pressed={isActivosActive}
                        onClick={() => {
                            setActiveView('list');
                            setFilterEstado('Operativo');
                            setFilterExpired(false);
                            setFilterInactiveSampler(false);
                            setFilterFechaDesde('');
                            setFilterFechaHasta('');
                            setPage(1);
                        }}
                        className={tab(isActivosActive)}
                    >
                        Operativos {conteo(activeCount)}
                    </button>
                    {/* Vistas aparte del listado: no usan la búsqueda ni los filtros. */}
                    <span className="mx-1 w-px self-stretch bg-border" aria-hidden="true" />
                    {/* El plan de mantención es de Gestión de Calidad: quien solo consulta (alcance o Área Técnica) no lo ve. */}
                    {!soloVista && (
                    <button type="button" aria-pressed={activeView === 'plan'} onClick={() => { setActiveView('plan'); handleClearFilters(); }} className={tab(activeView === 'plan')}>
                        <IconChartHistogram size={14} /> Plan
                    </button>
                    )}
                    <button type="button" aria-pressed={activeView === 'calendario'} onClick={() => { setActiveView('calendario'); handleClearFilters(); }} className={tab(activeView === 'calendario')}>
                        <IconCalendarEvent size={14} /> Calendario
                    </button>
                </div>
                </div>
                    );
                })()}

                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    {/* Búsqueda, orden y filtros solo valen para el listado: el Dashboard y el
                        Calendario van aparte y no los usan. */}
                    <div className={cn('flex w-full flex-wrap items-center gap-2 md:w-auto', (activeView === 'dashboard' || activeView === 'calendario' || activeView === 'plan') && 'hidden')}>
                    <div className="relative w-full sm:w-auto">
                        <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            placeholder="Nombre o código..."
                            value={localSearchTerm}
                            onChange={(e) => setLocalSearchTerm(e.target.value)}
                            className="w-full pl-8 sm:w-56"
                        />
                    </div>

                    <Combobox
                        value={sortBy}
                        onValueChange={(v) => { setSortBy((v || 'vigencia') as OrdenEquipos); setSortOrder('asc'); }}
                        placeholder="Ordenar por"
                        className="w-full sm:w-48"
                        options={[
                            { value: 'vigencia', label: 'Vencimiento (próximo primero)' },
                            { value: 'nombre', label: 'Nombre (A-Z)' },
                            { value: 'activos_primero', label: 'Activos primero' },
                            { value: 'ultimas_modificaciones', label: 'Últimas modificaciones' },
                            { value: 'recien_creados', label: 'Últimos equipos creados' },
                        ]}
                    />

                    <Sheet open={filtersSheetOpen} onOpenChange={setFiltersSheetOpen}>
                        <SheetTrigger asChild>
                            <Button variant="outline">
                                <IconFilter size={16} /> Filtros
                                {panelFilterCount > 0 && (
                                    <Badge variant="secondary" className="ml-1 px-1.5">{panelFilterCount}</Badge>
                                )}
                            </Button>
                        </SheetTrigger>
                        <SheetContent className="flex w-full flex-col gap-6 overflow-y-auto sm:max-w-sm">
                            <SheetHeader>
                                <SheetTitle>Filtros de búsqueda</SheetTitle>
                            </SheetHeader>

                            <div className="flex flex-1 flex-col gap-4">
                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Tipo</Label>
                                    <Combobox
                                        value={filterTipo ?? 'all'}
                                        onValueChange={(v) => setFilterTipo(v === 'all' ? null : v)}
                                        placeholder="Tipo"
                                        searchPlaceholder="Buscar tipo..."
                                        options={[{ value: 'all', label: 'Todos los tipos' }, ...catalogs.tipos.map(t => ({ value: t, label: t }))]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Sede</Label>
                                    <Combobox
                                        value={filterSede ?? 'all'}
                                        onValueChange={(v) => setFilterSede(v === 'all' ? null : v)}
                                        placeholder="Sede"
                                        searchPlaceholder="Buscar sede..."
                                        options={[{ value: 'all', label: 'Todas las sedes' }, ...catalogs.sedes.map(t => ({ value: t, label: t }))]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Estado</Label>
                                    <Combobox
                                        value={filterEstado ?? 'all'}
                                        onValueChange={(v) => {
                                            const nextEstado = v === 'all' ? null : v;
                                            setFilterEstado(nextEstado);
                                            if (nextEstado !== 'Operativo') {
                                                setFilterExpired(false);
                                                setFilterInactiveSampler(false);
                                            }
                                        }}
                                        placeholder="Estado"
                                        searchPlaceholder="Buscar estado..."
                                        options={[{ value: 'all', label: 'Todos los estados' }, ...catalogs.estados.map(t => ({ value: t, label: t }))]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Responsable</Label>
                                    <Combobox
                                        value={filterMuestreador ?? 'all'}
                                        onValueChange={(v) => setFilterMuestreador(v === 'all' ? null : v)}
                                        placeholder="Responsable"
                                        searchPlaceholder="Buscar responsable..."
                                        options={[
                                            { value: 'all', label: 'Todos los responsables' },
                                            ...muestreadorList.map(m => ({
                                                value: String(m.id_muestreador),
                                                label: m.habilitado === 'N' || m.habilitado === false ? `${m.nombre_muestreador} (Inactivo)` : m.nombre_muestreador,
                                            })),
                                        ]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Control de fechas</Label>
                                    <Combobox
                                        value={filterModalidad ?? 'all'}
                                        onValueChange={(v) => setFilterModalidad(v === 'all' ? null : v)}
                                        placeholder="Control de fechas"
                                        options={[
                                            { value: 'all', label: 'Todos' },
                                            ...Object.entries(reglasControl?.modalidades ?? {}).map(([k, m]) => ({ value: k, label: m.nombre })),
                                        ]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Estado de vigencia</Label>
                                    <Combobox
                                        value={filterVigencia ?? 'all'}
                                        onValueChange={(v) => {
                                            setFilterVigencia(v === 'all' ? null : v);
                                            setFilterExpired(false);
                                            setFilterInactiveSampler(false);
                                        }}
                                        placeholder="Estado de vigencia"
                                        options={[
                                            { value: 'all', label: 'Todos' },
                                            { value: 'vencido', label: 'Vencido' },
                                            { value: 'por_vencer', label: 'Por vencer (30 días)' },
                                            { value: 'vigente', label: 'Vigente' },
                                            { value: 'sin_fecha', label: 'Sin fecha' },
                                            { value: 'sin_vencimiento', label: 'Sin vencimiento (complementos)' },
                                            { value: 'pendiente_pm', label: 'Pendiente de puesta en marcha' },
                                        ]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Familia</Label>
                                    <Combobox
                                        value={filterFamilia ?? 'all'}
                                        onValueChange={(v) => setFilterFamilia(v === 'all' ? null : v)}
                                        placeholder="Familia"
                                        searchPlaceholder="Buscar familia..."
                                        options={[
                                            { value: 'all', label: 'Todas las familias' },
                                            ...Object.keys(reglasControl?.familias ?? {}).map((f) => ({ value: f, label: f })),
                                        ]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Documento adjunto</Label>
                                    <Combobox
                                        value={filterDocumento ?? 'all'}
                                        onValueChange={(v) => setFilterDocumento(v === 'all' ? null : v)}
                                        placeholder="Documento adjunto"
                                        options={[
                                            { value: 'all', label: 'Todos' },
                                            { value: 'con', label: 'Con documento' },
                                            { value: 'sin', label: 'Sin documento' },
                                        ]}
                                    />
                                </div>

                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Vigencia desde</Label>
                                    <DatePicker
                                        value={filterFechaDesde}
                                        onChange={(v) => {
                                            setFilterFechaDesde(v);
                                            setFilterExpired(false);
                                            setFilterInactiveSampler(false);
                                        }}
                                    />
                                </div>
                                <div>
                                    <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Vigencia hasta</Label>
                                    <DatePicker
                                        value={filterFechaHasta}
                                        onChange={(v) => {
                                            setFilterFechaHasta(v);
                                            setFilterExpired(false);
                                            setFilterInactiveSampler(false);
                                        }}
                                    />
                                </div>
                            </div>

                            <SheetFooter>
                                {panelFilterCount > 0 && (
                                    <Button
                                        variant="outline"
                                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        onClick={() => {
                                            setFilterTipo(null);
                                            setFilterSede(null);
                                            setFilterEstado(null);
                                            setFilterMuestreador(null);
                                            setFilterFechaDesde('');
                                            setFilterFechaHasta('');
                                            setFilterModalidad(null);
                                            setFilterVigencia(null);
                                            setFilterFamilia(null);
                                            setFilterDocumento(null);
                                            setFilterExpired(false);
                                            setFilterInactiveSampler(false);
                                        }}
                                    >
                                        <IconEraser size={16} /> Limpiar filtros
                                    </Button>
                                )}
                                <Button onClick={() => setFiltersSheetOpen(false)}>Aplicar</Button>
                            </SheetFooter>
                        </SheetContent>
                    </Sheet>

                    {hasActiveFilters && (
                        <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={handleClearFilters}>
                            <IconX size={16} /> Limpiar todo
                        </Button>
                    )}
                    </div>

                    <ProtectedContent permission="EQ_IMPORT_EXCEL">
                        <Button variant="outline" size="sm" onClick={() => setShowUploadAutoModal(true)}>
                            <IconUpload size={15} /> Subir y Analizar Excel
                        </Button>
                    </ProtectedContent>

                    <ProtectedContent permission="EQ_EXP">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={exportandoFormato !== null}
                            title="Descarga el inventario OI-FoGe-21 con el mismo formato que se sube para analizar"
                            onClick={() => exportarFormato('inventario')}
                        >
                            <IconFileSpreadsheet size={15} /> {exportandoFormato === 'inventario' ? 'Exportando…' : 'Exportar inventario'}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setShowExportModal(true)}>
                            <IconDownload size={15} /> Exportar
                        </Button>
                    </ProtectedContent>

                    {/* El resumen de verificaciones intermedias de T° también lo puede descargar
                        el Área Técnica (solo lectura, EQ_CONSULTA), no solo quien exporta (EQ_EXP). */}
                    <ProtectedContent permission={['EQ_EXP', 'EQ_CONSULTA']}>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={exportandoFormato !== null}
                            title="Descarga el resumen de verificaciones intermedias de T° con el mismo formato que se sube para analizar"
                            onClick={() => exportarFormato('temperaturas')}
                        >
                            <IconTemperature size={15} /> {exportandoFormato === 'temperaturas' ? 'Exportando…' : 'Exportar temperaturas'}
                        </Button>
                    </ProtectedContent>
                </div>

            </div>

            {/* Vista Plan: carga de revisiones por mes, sede y tipo de control */}
            {activeView === 'plan' && (
                <div className={cn('px-4 md:px-6', !isMobile && 'min-h-0 flex-1 overflow-y-auto')}>
                    <EquiposPlanificacion
                        reglas={reglasControl}
                        onEditEquipo={abrirFichaPopup}
                        puedeEditar={hasPermission('AI_MA_EDITAR_EQUIPO')}
                        onCambio={() => { fetchData(); setRecargaCalendario((n) => n + 1); }}
                        onIrVerificacionTemperatura={hasPermission('GC_VERIF_TEMP') ? () => setActiveSubmodule('gc-verificacion-temperatura') : undefined}
                    />
                </div>
            )}

            {/* Vista Calendario de Vencimientos */}
            {activeView === 'calendario' && (
                <div className={cn('px-4 md:px-6', !isMobile && 'min-h-0 flex-1 overflow-y-auto')}>
                    <GcCalendarioVencimientosPage onBack={() => setActiveView('general')} hideHeader onEditEquipo={abrirFichaPopup} recargar={recargaCalendario} />
                </div>
            )}

            {/* Solicitud aceptada por Calidad: aquí se ve qué cambia y se aplica en el equipo (y en sus asociados). */}
            <AplicarSolicitudDialog
                idSolicitud={aplicarSolicitudId}
                onClose={() => setAplicarSolicitudId(null)}
                onAplicada={async (plan) => {
                    setAplicarSolicitudId(null);
                    fetchData();
                    loadSolicitudes();
                    setRecargaCalendario((n) => n + 1);
                    // Un traspaso termina con la ficha de entrega, ya con los datos del equipo y su nuevo responsable.
                    if (plan.tipo === 'TRASPASO_EQUIPO') {
                        const principal = plan.equipos.find((e) => e.rol === 'PRINCIPAL');
                        if (principal) {
                            const res = await equipoService.getEquipoById(principal.id_equipo).catch(() => null);
                            if (res?.data) setFichaEquipo({ tipo: 'entrega', equipo: res.data as Equipo, traspaso: true });
                        }
                    }
                }}
            />
            {/* La tarjeta NO lleva flex-1 (se estiraría dejando un hueco en blanco con
                pocas filas) ni la franja lleva overflow-y-auto (scrollearía la página
                entera, empujando la paginación fuera de vista al subir las filas por
                página). Con `min-h-0` y shrink por defecto, la tarjeta mide su contenido
                mientras entra y se encoge cuando no: ahí scrollea la tabla por dentro y
                la paginación, que es shrink-0, queda fija abajo. */}
            <div className={cn('flex flex-col px-4 pb-4 pt-4 md:px-6 md:pb-6', !isMobile && 'min-h-0 flex-1', (activeView === 'dashboard' || activeView === 'calendario' || activeView === 'plan') && 'hidden')}>
                <div ref={listaRef} className="relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
                    {/* Barra de «Actualizar» (igual que SeccionRecargable; aquí no se usa ese componente porque su capa intermedia rompe el scroll interno de la tarjeta). */}
                    {recargando && (
                        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden" role="progressbar" aria-label="Actualizando la sección">
                            <div className="barra-indeterminada h-full w-1/3 bg-primary" />
                        </div>
                    )}
                    {loading && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60">
                            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                        </div>
                    )}

                    {isMobile ? (
                        <div key={version} className={cn('flex flex-col divide-y divide-border transition-opacity duration-200', recargando && 'pointer-events-none opacity-40')} aria-busy={recargando}>
                            {sortedEquipos.length === 0 ? (
                                <p className="p-6 text-center text-sm text-muted-foreground">No se encontraron equipos.</p>
                            ) : (
                                sortedEquipos.map((equipo, i) => {
                                    const isInactive = !esOperativo(equipo);
                                    const pendingRequests = getPendingRequestsForEquipo(equipo.id_equipo);
                                    const hasAccepted = pendingRequests.some(req => req.estado === 'ACEPTADA');
                                    const expired = isExpiredOrSoon(equipo);

                                    return (
                                        <div key={equipo.id_equipo} className={cn('flex flex-col gap-2 p-3.5', filaAnimada(i).className)} style={filaAnimada(i).style}>
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="truncate text-sm font-semibold text-foreground">{equipo.codigo || 'S/N'}</p>
                                                    <p className="truncate text-sm font-medium text-foreground">{equipo.nombre}</p>
                                                    {sortBy === 'ultimas_modificaciones' && <UltimaModificacion equipo={equipo} />}
                                                </div>
                                                <div className="flex shrink-0 items-center gap-1">
                                                    {hasAccepted && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7 text-warning"
                                                            title="Contiene solicitudes aceptadas listas para ejecutarse."
                                                            onClick={() => {
                                                                setRequestsEquipoInfo({ id: equipo.id_equipo, nombre: equipo.nombre, codigo: equipo.codigo });
                                                                setShowRequestsModal(true);
                                                            }}
                                                        >
                                                            <IconAlertTriangle size={16} />
                                                        </Button>
                                                    )}
                                                    <Badge variant={varianteEstado(estadoDe(equipo))} className="whitespace-nowrap">{estadoDe(equipo)}</Badge>
                                                    {equipo.habilitado_verif_temp && !esOperativo(equipo) && (
                                                        <Badge variant="outline" className="ml-1 gap-1 whitespace-nowrap" title="Habilitado para la verificación de temperatura"><IconTemperature size={12} /> Verif. T°</Badge>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                                <span>Tipo: {equipo.tipo}{equipo.es_fijo !== undefined ? (equipo.es_fijo ? ' (fijo)' : ' (portátil)') : ''}</span>
                                                <span>Sede: {equipo.ubicacion}</span>
                                                <span className={cn('inline-flex items-center gap-1', expired && 'font-bold text-foreground', esOperativo(equipo) && isDateExpiringSoon(equipo.vigencia) && 'text-warning', esOperativo(equipo) && isDateExpired(equipo.vigencia) && 'text-destructive')}>
                                                    {esOperativo(equipo) && expired && <IconClockExclamation size={13} />}
                                                    Vigencia: {equipo.estado_vigencia === 'pendiente_pm' ? 'Pendiente de puesta en marcha' : equipo.vigencia}
                                                </span>
                                                <span>
                                                    Resp.: {equipo.nombre_asignado || '---'}
                                                    {equipo.habilitado_muestreador === 'N' && <Badge variant="destructive" className="ml-1">Inactivo</Badge>}
                                                </span>
                                                <span className="flex min-w-0 items-center gap-1">
                                                    Doc.:
                                                    {!equipo.documento_ruta
                                                        ? <span>---</span>
                                                        : (
                                                            <button
                                                                type="button"
                                                                onClick={() => abrirDoc(equipo)}
                                                                className="flex min-w-0 items-center gap-1 text-primary"
                                                            >
                                                                <IconPaperclip size={12} className="shrink-0" />
                                                                <span className="truncate">{equipo.documento_nombre || 'Ver'}</span>
                                                            </button>
                                                        )}
                                                </span>
                                            </div>
                                            <div className="mt-1 flex justify-end">{rowActions(equipo, isInactive)}</div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    ) : (
                        // table-fixed + anchos en %: las 9 columnas se reparten el
                        // ancho disponible y el texto largo se recorta con ellipsis
                        // (el valor completo queda en el title), en vez de estirar
                        // la tabla y obligar a scroll horizontal.
                        <Table className="table-fixed" containerClassName={cn('min-h-0 transition-opacity duration-200', recargando && 'pointer-events-none opacity-40')}>
                            {/* Sticky a nivel de <th> (no de <thead>): así las
                                columnas siguen visibles al scrollear el listado
                                y el borde inferior viaja con ellas. */}
                            <TableHeader>
                                <TableRow className="hover:bg-transparent">
                                    <TableHead className="w-[4%] truncate px-2" title="Alerta">Alerta</TableHead>
                                    <TableHead className="w-[13%]">Código</TableHead>
                                    <TableHead
                                        className="w-[14%] cursor-pointer select-none hover:text-foreground"
                                        onClick={handleClickNombre}
                                        title="Ordenar por nombre"
                                    >
                                        <span className="inline-flex items-center gap-1">
                                            Nombre
                                            {sortBy === 'nombre' && (sortOrder === 'asc' ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />)}
                                        </span>
                                    </TableHead>
                                    <TableHead className="w-[11%]">Tipo</TableHead>
                                    <TableHead
                                        className="w-[8%] cursor-pointer select-none hover:text-foreground"
                                        onClick={handleClickSede}
                                        title="Filtrar por sede (clic para cambiar)"
                                    >
                                        <span className="inline-flex items-center gap-1">
                                            Sede
                                            {filterSede && <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">{filterSede}</Badge>}
                                        </span>
                                    </TableHead>
                                    <TableHead
                                        className="w-[10%] cursor-pointer select-none text-center hover:text-foreground"
                                        onClick={handleClickEstado}
                                        title="Filtrar por estado (clic para cambiar)"
                                    >
                                        <span className="inline-flex w-full items-center justify-center gap-1">
                                            Estado
                                            {filterEstado && <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-normal">{filterEstado}</Badge>}
                                        </span>
                                    </TableHead>
                                    <TableHead className="w-[9%]">Vigencia</TableHead>
                                    <TableHead className="w-[15%]">Responsable</TableHead>
                                    <TableHead className="w-[9%] px-2">Documento</TableHead>
                                    <TableHead className="w-[7%] px-2 text-right">Acciones</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody key={version}>
                                {sortedEquipos.length === 0 ? (
                                    <TableRow className="hover:bg-transparent">
                                        <TableCell colSpan={10} className="py-10 text-center text-sm text-muted-foreground">
                                            No se encontraron equipos.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    sortedEquipos.map((equipo, i) => {
                                        const isInactive = !esOperativo(equipo);
                                        const pendingRequests = getPendingRequestsForEquipo(equipo.id_equipo);
                                        const hasAccepted = pendingRequests.some(req => req.estado === 'ACEPTADA');

                                        const expiringSoon = isDateExpiringSoon(equipo.vigencia);
                                        const expired = isDateExpired(equipo.vigencia);
                                        // Aviso visual solo para equipos Operativos (los demás no están en uso).
                                        const avisoPorVencer = esOperativo(equipo) && expiringSoon;
                                        const avisoVencido = esOperativo(equipo) && expired;
                                        const dias = diasHasta(equipo.vigencia);
                                        const textoAviso = avisoVencido
                                            ? `Vigencia vencida hace ${Math.abs(dias ?? 0)} día${Math.abs(dias ?? 0) === 1 ? '' : 's'}`
                                            : dias === 0 ? 'Vence hoy' : dias === 1 ? 'Vence mañana' : `Vence en ${dias} días`;

                                        return (
                                            <TableRow key={equipo.id_equipo} className={filaAnimada(i).className} style={filaAnimada(i).style}>
                                                <TableCell className="px-2">
                                                    <div className="flex items-center gap-0.5">
                                                    {(avisoPorVencer || avisoVencido) && (
                                                        <span
                                                            className={cn('inline-flex h-8 w-8 items-center justify-center', avisoVencido ? 'text-destructive' : 'text-warning')}
                                                            title={textoAviso}
                                                            aria-label={textoAviso}
                                                        >
                                                            <IconClockExclamation size={17} />
                                                        </span>
                                                    )}
                                                    {hasAccepted && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8 text-warning"
                                                            title="Contiene solicitudes aceptadas listas para ejecutarse. Clic para abrirlas."
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setRequestsEquipoInfo({ id: equipo.id_equipo, nombre: equipo.nombre, codigo: equipo.codigo });
                                                                setShowRequestsModal(true);
                                                            }}
                                                        >
                                                            <IconAlertTriangle size={14} />
                                                        </Button>
                                                    )}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="truncate text-sm font-semibold text-foreground" title={equipo.codigo || 'S/N'}>{equipo.codigo || 'S/N'}</TableCell>
                                                <TableCell className="truncate font-medium text-foreground" title={equipo.nombre}>
                                                    {equipo.nombre}
                                                    {sortBy === 'ultimas_modificaciones' && <UltimaModificacion equipo={equipo} />}
                                                </TableCell>
                                                <TableCell className="text-sm text-muted-foreground" title={equipo.tipo}>
                                                    <span className="block truncate">{equipo.tipo}</span>
                                                    {equipo.es_fijo !== undefined && <span className="block text-xs">{equipo.es_fijo ? 'Fijo' : 'Portátil'}</span>}
                                                </TableCell>
                                                <TableCell className="truncate text-sm text-muted-foreground" title={equipo.ubicacion}>{equipo.ubicacion}</TableCell>
                                                <TableCell className="pr-4 text-center"><Badge variant={varianteEstado(estadoDe(equipo))} className="whitespace-nowrap">{estadoDe(equipo)}</Badge>
                                                    {equipo.habilitado_verif_temp && !esOperativo(equipo) && (
                                                        <Badge variant="outline" className="ml-1 gap-1 whitespace-nowrap" title="Habilitado para la verificación de temperatura"><IconTemperature size={12} /> Verif. T°</Badge>
                                                    )}</TableCell>
                                                <TableCell className="truncate">
                                                    <span
                                                        className={cn('text-sm text-foreground', (expired || expiringSoon) && 'font-bold', avisoPorVencer && 'text-warning', avisoVencido && 'text-destructive')}
                                                        title={avisoPorVencer || avisoVencido ? textoAviso : undefined}
                                                    >
                                                        {equipo.estado_vigencia === 'pendiente_pm'
                                                            ? <Badge variant="warning" className="whitespace-nowrap font-normal" title="Equipo nuevo: la vigencia se fija al aprobar su Puesta en Marcha">Pendiente de PM</Badge>
                                                            : (equipo.vigencia || (equipo.modalidad_control === 'SIN_VENCIMIENTO' ? '—' : ''))}
                                                    </span>
                                                    {equipo.modalidad_control && (
                                                        <span className="block truncate text-xs text-muted-foreground" title={reglasControl?.modalidades?.[equipo.modalidad_control]?.nombre}>
                                                            {reglasControl?.modalidades?.[equipo.modalidad_control]?.corto ?? ''}
                                                        </span>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    {equipo.nombre_asignado ? (
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="whitespace-nowrap text-sm text-muted-foreground">{equipo.nombre_asignado}</span>
                                                            {equipo.habilitado_muestreador === 'N' && <Badge variant="destructive" className="shrink-0">Inactivo</Badge>}
                                                        </div>
                                                    ) : '---'}
                                                </TableCell>
                                                <TableCell className="px-2">{renderDocumento(equipo)}</TableCell>
                                                <TableCell className="px-2">{rowActions(equipo, isInactive)}</TableCell>
                                            </TableRow>
                                        );
                                    })
                                )}
                            </TableBody>
                        </Table>
                    )}
                </div>

                <DataPagination
                    page={page}
                    pageSize={limit}
                    total={totalItems}
                    onPageChange={setPage}
                    onPageSizeChange={(size) => { setLimit(size); setPage(1); }}
                />
            </div>

            {/* --- Modals Area --- */}

            <PuestaMarchaEquipoDialog
                equipo={puestaMarchaEquipo}
                onClose={() => setPuestaMarchaEquipo(null)}
                onFormularioLibre={() => { const e = puestaMarchaEquipo; setPuestaMarchaEquipo(null); if (e) setFichaEquipo({ tipo: 'recepcion', equipo: e }); }}
            />
            <ExpedienteEquipoDialog equipo={expedienteEquipo} onClose={() => setExpedienteEquipo(null)} />
            <FichasEquipoDialog
                tipo={fichaEquipo?.tipo ?? null}
                idEquipo={fichaEquipo?.equipo.id_equipo}
                equipo={fichaEquipo?.equipo}
                desdeTraspaso={!!fichaEquipo?.traspaso}
                soloLectura={soloVista}
                onClose={() => setFichaEquipo(null)}
            />
            <ObservacionesEliminadasDialog
                idEquipo={eliminadasEquipo?.id_equipo ?? null}
                codigo={eliminadasEquipo?.codigo}
                onClose={() => setEliminadasEquipo(null)}
            />
            <QrEquipoDialog equipo={qrEquipo} onClose={() => setQrEquipo(null)} />

            {/* Review Solicitud Dialog */}
            <Dialog open={!!reviewSolicitud} onOpenChange={(open) => { if (!open) setReviewSolicitud(null); }}>
                <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
                    <DialogHeader>
                        <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                            <div className="flex items-center gap-2">
                                <IconBell size={20} className="text-primary" />
                                <DialogTitle>Revisar Solicitud de {reviewSolicitud && getTipoLabelDisplay(reviewSolicitud)}</DialogTitle>
                            </div>
                            {reviewSolicitud && (
                                <Badge variant={getStatusBadgeVariant(reviewSolicitud.estado)}>{reviewSolicitud.estado.replace(/_/g, ' ')}</Badge>
                            )}
                        </div>
                    </DialogHeader>

                    <div className="relative">
                        {(processingAction || loadingHistorial) && (
                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60">
                                <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                            </div>
                        )}
                        {reviewSolicitud && (
                            <div className="flex flex-col gap-5">
                                <div className="rounded-lg border border-border bg-muted/40 p-4">
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <p className="text-xs font-bold uppercase text-muted-foreground">Solicitante</p>
                                            <p className="text-sm font-semibold text-foreground">{reviewSolicitud.nombre_solicitante}</p>
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold uppercase text-muted-foreground">Fecha</p>
                                            <p className="text-sm text-foreground">{formatearFechaHoraCorta(String(reviewSolicitud.fecha_solicitud))}</p>
                                        </div>
                                    </div>
                                </div>

                                {solicitudHistorial.length > 0 && (
                                    <div className="rounded-lg border border-border p-4">
                                        <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase text-muted-foreground">
                                            <IconInfoCircle size={14} /> Historial de acciones
                                        </p>
                                        <div className="flex max-h-[150px] flex-col gap-1.5 overflow-y-auto">
                                            {solicitudHistorial.map((h, i) => (
                                                <div key={i} className={cn('py-1', i < solicitudHistorial.length - 1 && 'border-b border-border')}>
                                                    <div className="flex items-center justify-between">
                                                        <Badge variant={h.accion === 'APROBADO' ? 'success' : h.accion === 'RECHAZADO' ? 'destructive' : 'outline'}>
                                                            {h.accion}
                                                        </Badge>
                                                        <span className="text-[11px] text-muted-foreground">{formatearFechaHoraCorta(String(h.fecha_accion))}</span>
                                                    </div>
                                                    <p className="mt-0.5 text-xs font-semibold text-foreground">{h.nombre_usuario || 'Sistema'}</p>
                                                    <p className="text-xs italic text-muted-foreground">{h.observacion || 'Sin observación'}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Special case for BULK BAJA/ALTA */}
                                {((reviewSolicitud.tipo_solicitud === 'BAJA' && reviewSolicitud.datos_json?.equipos_baja) ||
                                  (reviewSolicitud.tipo_solicitud === 'ALTA' && reviewSolicitud.datos_json?.isReactivation && reviewSolicitud.datos_json?.equipos_alta)) ? (
                                    <div className="flex flex-col gap-2">
                                        <div className="flex items-center justify-between">
                                            <p className="text-sm font-semibold text-foreground">Equipos involucrados</p>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className={reviewSolicitud.tipo_solicitud === 'BAJA'
                                                    ? 'border-destructive/40 text-destructive hover:bg-destructive/10'
                                                    : 'border-success/40 text-success hover:bg-success/10'}
                                                onClick={reviewSolicitud.tipo_solicitud === 'BAJA' ? handleApproveAllBaja : handleApproveAllAlta}
                                            >
                                                Procesar Todo
                                            </Button>
                                        </div>
                                        <div className="flex max-h-[250px] flex-col gap-2 overflow-y-auto">
                                            {(reviewSolicitud.datos_json.equipos_baja || reviewSolicitud.datos_json.equipos_alta).map((eq: any) => (
                                                <div key={eq.id} className={cn('rounded-md border border-border p-2', eq.procesado && 'bg-muted/40')}>
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div>
                                                            <p className={cn('text-sm font-semibold text-foreground', eq.procesado && 'line-through')}>{eq.nombre}</p>
                                                            <p className="text-xs text-muted-foreground">{eq.codigo || eq.datos_originales?.codigo}</p>
                                                            {eq.vigencia && <p className="text-xs font-bold text-success">Propuesta: {eq.vigencia}</p>}
                                                        </div>
                                                        {!eq.procesado ? (
                                                            <div className="flex shrink-0 gap-1.5">
                                                                <Button
                                                                    size="sm"
                                                                    className={reviewSolicitud.tipo_solicitud === 'BAJA'
                                                                        ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                                                                        : 'bg-success text-success-foreground hover:bg-success/90'}
                                                                    onClick={() => {
                                                                        if (reviewSolicitud.tipo_solicitud === 'BAJA') {
                                                                            setEquipoBajaPending({ ...eq, id_solicitud: reviewSolicitud.id_solicitud, datos_json: reviewSolicitud.datos_json });
                                                                            setShowConfirmBajaModal(true);
                                                                        } else {
                                                                            setEquipoAltaPending({ id: String(eq.id), nombre: eq.nombre || '', codigo: eq.codigo || '', originalId: Number(eq.id), datos_json: reviewSolicitud.datos_json, id_solicitud: reviewSolicitud.id_solicitud, vigencia_propuesta: eq.vigencia });
                                                                            setReactivationVigencia(eq.vigencia || '');
                                                                            setShowConfirmAltaModal(true);
                                                                        }
                                                                    }}
                                                                >
                                                                    Aprobar
                                                                </Button>
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="border-destructive/40 text-destructive hover:bg-destructive/10"
                                                                    onClick={() => handleOpenIndividualRejection(eq, reviewSolicitud.tipo_solicitud as 'ALTA' | 'BAJA')}
                                                                >
                                                                    Rechazar
                                                                </Button>
                                                            </div>
                                                        ) : (
                                                            <Badge variant={eq.rechazado ? 'destructive' : 'success'}>{eq.rechazado ? 'RECHAZADO' : 'PROCESADO'}</Badge>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : reviewSolicitud.tipo_solicitud === 'EQUIPO_PERDIDO' ? (
                                    <div className="flex flex-col gap-3">
                                        <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
                                            <IconAlertTriangle size={18} className="mt-0.5 shrink-0 text-destructive" />
                                            <div>
                                                <p className="text-sm font-semibold text-foreground">Reporte de Pérdida / Extravío</p>
                                                <p className="text-sm text-muted-foreground">
                                                    Indica {reviewSolicitud.datos_json?.tipo_perdida} ocurrido el {formatearFecha(reviewSolicitud.datos_json?.fecha_incidente)}.
                                                </p>
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border p-4">
                                            <p className="mb-1 text-xs font-bold uppercase text-muted-foreground">Circunstancias</p>
                                            <p className="text-sm text-foreground">{reviewSolicitud.datos_json?.circunstancias || 'No detalladas'}</p>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="max-h-[350px] overflow-y-auto">
                                        <div className="flex flex-col gap-2">
                                            {Object.entries(reviewSolicitud.datos_json || {}).map(([key, val]) => {
                                                if (!val || ['equipos_baja', 'equipos_alta', 'isReactivation', 'id_muestreador', 'id_equipo_original'].includes(key)) return null;
                                                if (key === 'archivo_adjunto') return (
                                                    <div key={key} className="mt-2">
                                                        <p className="text-xs font-bold uppercase text-muted-foreground">Archivo Adjunto:</p>
                                                        <div className="mt-1 rounded-md border border-border p-1">
                                                            <img
                                                                src={`${import.meta.env.VITE_API_URL || 'http://localhost:8002'}${val}`}
                                                                className="max-h-[200px] w-full object-contain"
                                                                alt="adjunto"
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                                return (
                                                    <div key={key} className="flex items-center justify-between gap-2">
                                                        <span className="text-xs font-bold uppercase text-muted-foreground">{key.replace(/_/g, ' ')}:</span>
                                                        <span className="text-sm font-semibold text-foreground">{String(val)}</span>
                                                    </div>
                                                );
                                            })}
                                            {reviewSolicitud.feedback_admin && (
                                                <div className="mt-4 rounded-lg border border-warning/40 bg-warning/10 p-3">
                                                    <p className="text-sm font-semibold text-foreground">Observación Técnica</p>
                                                    <p className="text-sm text-muted-foreground">{reviewSolicitud.feedback_admin}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <DialogFooter>
                                    <Button variant="outline" onClick={() => setReviewSolicitud(null)}>Cerrar</Button>

                                    {(reviewSolicitud.estado === 'PENDIENTE' || reviewSolicitud.estado === 'PENDIENTE_TECNICA' || reviewSolicitud.estado === 'PENDIENTE_CALIDAD') && (
                                        <>
                                            <Button
                                                variant="destructive"
                                                onClick={() => {
                                                    setRejectionTarget({ type: 'SOLICITUD' });
                                                    setLocalRejectionFeedback('');
                                                    setShowRejectionReasonModal(true);
                                                }}
                                            >
                                                <IconX size={16} /> Rechazar
                                            </Button>

                                            {reviewSolicitud.estado === 'PENDIENTE_TECNICA' && (isMAMan || isSuper) && (
                                                <Button
                                                    className="border-sky-300 bg-sky-600 text-white hover:bg-sky-700"
                                                    onClick={handleApprove}
                                                >
                                                    {(reviewSolicitud.tipo_solicitud === 'EQUIPO_PERDIDO' || reviewSolicitud.tipo_solicitud === 'REPORTE_PROBLEMA')
                                                        ? 'En Revisión' : 'Derivar a Calidad'}
                                                </Button>
                                            )}

                                            {(reviewSolicitud.estado === 'PENDIENTE' || reviewSolicitud.estado === 'PENDIENTE_CALIDAD') && (
                                                <Button
                                                    className="bg-success text-success-foreground hover:bg-success/90"
                                                    onClick={handleApprove}
                                                >
                                                    <IconCheck size={16} /> {reviewSolicitud.estado === 'PENDIENTE_CALIDAD' ? 'Aprobar Final' : 'Aprobar'}
                                                </Button>
                                            )}
                                        </>
                                    )}
                                </DialogFooter>
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            {/* Confirm Baja Dialog */}
            <Dialog open={showConfirmBajaModal} onOpenChange={setShowConfirmBajaModal}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Confirmar Baja / Pérdida</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col items-center gap-4 py-2">
                        <IconTrash size={48} className="text-destructive" />
                        <p className="text-center text-sm text-foreground">
                            ¿Estás seguro de dar de baja al equipo <b>{equipoBajaPending?.nombre}</b>?
                        </p>

                        {associatedActiveEquiposBaja.length > 0 && (
                            <div className="w-full rounded-lg border border-warning/40 bg-warning/10 p-3">
                                <div className="flex items-start gap-2">
                                    <IconAlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm font-semibold text-foreground">Equipo Asociado Activo</p>
                                        <p className="mb-2 text-xs text-muted-foreground">
                                            <strong>Advertencia:</strong> Este equipo se encuentra configurado como el equipo asociado de los siguientes equipos activos. Al darlo de baja, estas unidades perderán su equipo asociado:
                                        </p>
                                        <ul className="max-h-[100px] list-disc overflow-y-auto pl-4 text-xs text-foreground">
                                            {associatedActiveEquiposBaja.map(e => (
                                                <li key={e.id_equipo}><strong>{e.codigo}</strong> - {e.nombre} ({e.ubicacion})</li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            </div>
                        )}

                        {equipoBajaPending?.datos_json?.tipo_solicitud === 'EQUIPO_PERDIDO' && (
                            <div className="w-full">
                                <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Observación Final de Pérdida *</Label>
                                <Textarea value={bajaObservation} onChange={(e) => setBajaObservation(e.target.value)} rows={3} />
                            </div>
                        )}
                    </div>
                    <DialogFooter className="sm:justify-stretch">
                        <Button variant="outline" className="flex-1" onClick={() => setShowConfirmBajaModal(false)}>Cancelar</Button>
                        <Button variant="destructive" className="flex-1" onClick={confirmApproveBaja} disabled={processingAction}>
                            {processingAction && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            Confirmar Baja
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Confirm Alta / Reactivation Dialog */}
            <Dialog open={showConfirmAltaModal} onOpenChange={setShowConfirmAltaModal}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Confirmar Reactivación / Vigencia</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 py-2">
                        <p className="text-center text-sm text-foreground">Se actualizará el equipo: <b>{equipoAltaPending?.nombre}</b></p>
                        <div>
                            <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Nueva Fecha de Vigencia *</Label>
                            <DatePicker value={reactivationVigencia} onChange={setReactivationVigencia} />
                        </div>
                    </div>
                    <DialogFooter className="sm:justify-stretch">
                        <Button variant="outline" className="flex-1" onClick={() => setShowConfirmAltaModal(false)}>Cancelar</Button>
                        <Button className="flex-1 bg-success text-success-foreground hover:bg-success/90" onClick={confirmApproveAlta} disabled={processingAction}>
                            {processingAction && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            Confirmar Actividad
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Resolution Dialog */}
            <Dialog open={showResolutionModal} onOpenChange={setShowResolutionModal}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Resolución Final de Calidad</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4">
                        <div>
                            <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Observación de Calidad *</Label>
                            <Textarea
                                rows={4}
                                placeholder="Escribe la resolución de calidad aquí..."
                                value={resolutionFeedback}
                                onChange={(e) => setResolutionFeedback(e.target.value)}
                            />
                        </div>
                        {['EQUIPO_DESHABILITADO', 'ALTA'].includes(solicitudInResolution?.tipo_solicitud) && (
                            <div>
                                <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Actualizar Vigencia</Label>
                                <DatePicker value={resolutionDate} onChange={setResolutionDate} />
                            </div>
                        )}
                    </div>
                    <DialogFooter className="sm:justify-stretch">
                        <Button variant="outline" className="flex-1" onClick={() => setShowResolutionModal(false)}>Cancelar</Button>
                        <Button className="flex-1 bg-success text-success-foreground hover:bg-success/90" onClick={confirmFinalResolution} disabled={processingAction}>
                            {processingAction && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            Aprobar Final
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Status Confirm Dialog */}
            {/* Habilitar (o quitar) un equipo Fuera de Servicio / Dado de Baja para la verificación de temperatura */}
            <Dialog open={!!habilitacionPendiente} onOpenChange={(o) => { if (!o && !guardandoHabilitacion) setHabilitacionPendiente(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{habilitacionPendiente?.habilitado_verif_temp ? 'Quitar habilitación para verificación de T°' : 'Habilitar para verificación de T°'}</DialogTitle>
                    </DialogHeader>
                    {habilitacionPendiente && (
                        <div className="flex flex-col items-center gap-4">
                            <span className={cn('flex h-16 w-16 items-center justify-center rounded-full',
                                habilitacionPendiente.habilitado_verif_temp ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
                                <IconTemperature size={34} />
                            </span>
                            <div className="text-center">
                                <p className="font-semibold text-foreground">{habilitacionPendiente.codigo}</p>
                                <p className="text-sm text-muted-foreground">{habilitacionPendiente.nombre}</p>
                                <Badge variant={varianteEstado(estadoDe(habilitacionPendiente))} className="mt-2">{estadoDe(habilitacionPendiente)}</Badge>
                            </div>
                            <p className="w-full rounded-lg border border-border bg-muted/40 p-3 text-center text-sm text-foreground">
                                {habilitacionPendiente.habilitado_verif_temp
                                    ? <>Dejará de aparecer en <b>Verificación de Temperatura</b> mientras esté {estadoDe(habilitacionPendiente)}.</>
                                    : <>Aparecerá en <b>Verificación de Temperatura</b> aunque esté {estadoDe(habilitacionPendiente)}, y se le podrán crear fichas.</>}
                            </p>
                        </div>
                    )}
                    <DialogFooter className="sm:justify-stretch">
                        <Button variant="outline" className="flex-1" disabled={guardandoHabilitacion} onClick={() => setHabilitacionPendiente(null)}>Cancelar</Button>
                        <Button className="flex-1" disabled={guardandoHabilitacion} onClick={confirmarHabilitacionVerifTemp}>
                            {guardandoHabilitacion ? 'Guardando…' : habilitacionPendiente?.habilitado_verif_temp ? 'Quitar habilitación' : 'Habilitar'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={showStatusConfirmModal} onOpenChange={setShowStatusConfirmModal}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{pendienteOperativo ? 'Poner Fuera de Servicio' : 'Poner Operativo'}</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col items-center gap-4">
                        <IconPower size={48} className={pendienteOperativo ? 'text-destructive' : 'text-success'} />
                        <p className="text-center text-sm text-foreground">
                            ¿Cambiar estado de <b>{equipoStatusPending?.nombre}</b> a {pendienteOperativo ? 'Fuera de Servicio' : 'Operativo'}?
                        </p>

                        {associatedActiveEquipos.length > 0 && (
                            <div className="w-full rounded-lg border border-warning/40 bg-warning/10 p-3">
                                <div className="flex items-start gap-2">
                                    <IconAlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm font-semibold text-foreground">Equipo Asociado Activo</p>
                                        <p className="mb-2 text-xs text-muted-foreground">
                                            <strong>Advertencia:</strong> Este equipo se encuentra configurado como el equipo asociado de los siguientes equipos operativos. Al ponerlo fuera de servicio, quedará fuera de servicio para ellos:
                                        </p>
                                        <ul className="max-h-[100px] list-disc overflow-y-auto pl-4 text-xs text-foreground">
                                            {associatedActiveEquipos.map(e => (
                                                <li key={e.id_equipo}><strong>{e.codigo}</strong> - {e.nombre} ({e.ubicacion})</li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="w-full">
                            <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                Motivo del cambio{pendienteOperativo ? ' *' : ''}
                            </Label>
                            <Textarea
                                value={statusObservation}
                                onChange={(e) => setStatusObservation(e.target.value)}
                                placeholder={pendienteOperativo ? "Describa por qué queda fuera de servicio (obligatorio)..." : "Observaciones..."}
                            />
                        </div>
                    </div>
                    <DialogFooter className="sm:justify-stretch">
                        <Button variant="outline" className="flex-1" onClick={() => setShowStatusConfirmModal(false)}>Cancelar</Button>
                        <Button
                            className={cn('flex-1', pendienteOperativo
                                ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                                : 'bg-success text-success-foreground hover:bg-success/90')}
                            onClick={confirmToggleStatus}
                            disabled={processingAction || (pendienteOperativo && !statusObservation.trim())}
                        >
                            {processingAction && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            Confirmar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Eliminación definitiva (solo Informática): borra el registro, no queda ni como Dado de Baja. */}
            <Dialog open={!!equipoAEliminar} onOpenChange={(o) => { if (!o) setEquipoAEliminar(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Eliminar definitivamente</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4">
                        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
                            <IconAlertTriangle size={18} className="mt-0.5 shrink-0 text-destructive" />
                            <p className="text-sm text-foreground">
                                Esto borra por completo a <b>{equipoAEliminar?.codigo}</b> ({equipoAEliminar?.nombre}): no queda como "Dado de Baja", y su correlativo queda libre para un equipo nuevo. Solo sirve para un ingreso erróneo: si ya tiene verificaciones, puesta en marcha o fichas guardadas, se rechaza{/^(COM|PC)$/i.test(String(equipoAEliminar?.sigla || '')) || /comput|inform[aá]tic|^pc/i.test(`${equipoAEliminar?.tipo || ''} ${equipoAEliminar?.nombre || ''}`) ? ' (en equipos de informática, sus fichas guardadas se borran junto con el equipo)' : ''}. No se puede deshacer.
                            </p>
                        </div>
                        <div>
                            <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Observación (obligatoria) *</Label>
                            <Textarea
                                rows={3}
                                value={motivoEliminar}
                                onChange={(e) => setMotivoEliminar(e.target.value)}
                                placeholder="Por qué se elimina (ej.: se creó dos veces por error, código mal tipeado...)"
                            />
                        </div>
                    </div>
                    <DialogFooter className="sm:justify-stretch">
                        <Button variant="outline" className="flex-1" onClick={() => setEquipoAEliminar(null)}>Cancelar</Button>
                        <Button
                            className="flex-1 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            disabled={eliminandoDefinitivo || motivoEliminar.trim().length < 5}
                            onClick={async () => {
                                if (!equipoAEliminar) return;
                                setEliminandoDefinitivo(true);
                                try {
                                    await equipoService.eliminarDefinitivo(Number(equipoAEliminar.id_equipo), motivoEliminar.trim());
                                    showToast({ type: 'success', message: 'Equipo eliminado definitivamente' });
                                    setEquipoAEliminar(null);
                                    fetchData();
                                } catch (e) {
                                    showToast({ type: 'error', message: (e as any)?.response?.data?.message || 'No se pudo eliminar el equipo' });
                                } finally {
                                    setEliminandoDefinitivo(false);
                                }
                            }}
                        >
                            {eliminandoDefinitivo && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            Eliminar definitivamente
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Rejection Reason Dialog */}
            <Dialog open={showRejectionReasonModal} onOpenChange={setShowRejectionReasonModal}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Motivo de Rechazo</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4">
                        <p className="text-sm text-foreground">Indique por qué está rechazando esta solicitud/equipo.</p>
                        <div>
                            <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">Feedback / Observaciones *</Label>
                            <Textarea rows={4} value={localRejectionFeedback} onChange={(e) => setLocalRejectionFeedback(e.target.value)} />
                        </div>
                    </div>
                    <DialogFooter className="sm:justify-stretch">
                        <Button variant="outline" className="flex-1" onClick={() => setShowRejectionReasonModal(false)}>Cancelar</Button>
                        <Button variant="destructive" className="flex-1" onClick={confirmRejectWithFeedback} disabled={processingAction}>
                            {processingAction && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            Confirmar Rechazo
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <EquipmentExportModal
                isOpen={showExportModal}
                onClose={() => setShowExportModal(false)}
                catalogs={catalogs}
                muestreadores={muestreadorList}
                initialFilters={{
                    search: searchTerm || '',
                    tipo: filterTipo || '',
                    sede: filterSede || '',
                    estado: filterEstado || '',
                    fechaDesde: filterFechaDesde,
                    fechaHasta: filterFechaHasta,
                    id_muestreador: filterMuestreador || ''
                }}
            />

            <Dialog open={showUploadAutoModal} onOpenChange={(open) => { if (!open && !analizandoAuto) { setShowUploadAutoModal(false); setArchivoSeleccionadoAuto(null); } }}>
                <DialogContent className="max-w-lg">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <IconUpload size={18} className="text-primary" />
                            Subir y Analizar Excel
                        </DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 py-2">
                        <div
                            role="button"
                            tabIndex={0}
                            onClick={() => fileInputAutoRef.current?.click()}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputAutoRef.current?.click(); }}
                            onDragOver={(e) => { e.preventDefault(); setDragOverAuto(true); }}
                            onDragLeave={() => setDragOverAuto(false)}
                            onDrop={(e) => {
                                e.preventDefault();
                                setDragOverAuto(false);
                                seleccionarArchivoAuto(e.dataTransfer.files?.[0] ?? null);
                            }}
                            className={cn(
                                'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-10 text-center transition-colors',
                                dragOverAuto ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40 hover:bg-muted/40'
                            )}
                        >
                            <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                                <IconFileSpreadsheet size={24} />
                            </div>
                            <p className="text-sm font-medium">Arrastre el Excel o haga clic para seleccionarlo</p>
                            <p className="text-xs text-muted-foreground">Inventario de Equipos o Resumen de Temperaturas (.xlsx, hasta 10 MB) — se detecta solo</p>
                            <input
                                ref={fileInputAutoRef}
                                type="file"
                                accept=".xlsx"
                                className="hidden"
                                onChange={(e) => seleccionarArchivoAuto(e.target.files?.[0] ?? null)}
                            />
                        </div>

                        {archivoSeleccionadoAuto && (
                            <Attachment size="sm" className="w-full">
                                <AttachmentMedia>
                                    <IconFileSpreadsheet />
                                </AttachmentMedia>
                                <AttachmentContent>
                                    <AttachmentTitle>{archivoSeleccionadoAuto.name}</AttachmentTitle>
                                    <AttachmentDescription>{formatearTamano(archivoSeleccionadoAuto.size) || 'Listo para analizar'}</AttachmentDescription>
                                </AttachmentContent>
                                <AttachmentActions>
                                    <AttachmentAction aria-label="Quitar archivo" title="Quitar" onClick={() => setArchivoSeleccionadoAuto(null)}>
                                        <IconX size={14} />
                                    </AttachmentAction>
                                </AttachmentActions>
                            </Attachment>
                        )}

                        <Button
                            className="self-center px-8"
                            onClick={handleAnalizarAuto}
                            disabled={!archivoSeleccionadoAuto || analizandoAuto}
                        >
                            {analizandoAuto
                                ? (<><span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" /> Analizando...</>)
                                : (<><IconUpload size={16} /> Analizar</>)}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            <EquipoExcelAnalysisModal
                isOpen={showExcelAnalysisModal}
                onClose={() => { setShowExcelAnalysisModal(false); setResultadoAutoEquipos(null); setArchivoAnalizado(null); }}
                onDataChanged={() => { fetchData(true); loadSolicitudes(); }}
                resultadoInicial={resultadoAutoEquipos}
                archivoInicial={archivoAnalizado}
            />

            <EquipoTemperaturaAnalysisModal
                isOpen={showTemperaturaAnalysisModal}
                onClose={() => { setShowTemperaturaAnalysisModal(false); setResultadoAutoTemperatura(null); setArchivoAnalizado(null); }}
                onDataChanged={() => { fetchData(true); loadSolicitudes(); }}
                resultadoInicial={resultadoAutoTemperatura}
                archivoInicial={archivoAnalizado}
            />

            <EquipmentRequestsModal
                isOpen={showRequestsModal}
                onClose={() => setShowRequestsModal(false)}
                idEquipo={requestsEquipoInfo?.id || null}
                nombreEquipo={requestsEquipoInfo?.nombre || ''}
                codigoEquipo={requestsEquipoInfo?.codigo}
                requests={requestsEquipoInfo ? getPendingRequestsForEquipo(requestsEquipoInfo.id as number).filter((s: any) => s.estado === 'ACEPTADA') : []}
                onRefresh={() => { fetchData(true); loadSolicitudes(); }}
            />

            {/* ── Document Preview Modal ── */}
            <Dialog open={!!docPreview} onOpenChange={(open) => { if (!open) cerrarDocPreview(); }}>
                <DialogContent className="flex max-h-[90vh] w-full max-w-4xl flex-col gap-0 overflow-hidden p-0">
                    <DialogHeader className="border-b px-4 py-3">
                        <DialogTitle className="flex min-w-0 items-center gap-2 pr-8 text-sm font-medium">
                            <IconPaperclip size={16} className="shrink-0 text-primary" />
                            <span className="truncate">{docPreview?.nombre}</span>
                        </DialogTitle>
                    </DialogHeader>

                    <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/30 p-2">
                        {docPreview?.mimeType === 'application/pdf' && (
                            <iframe
                                src={docPreview.blobUrl}
                                title={docPreview.nombre}
                                className="h-[70vh] w-full rounded border-0"
                            />
                        )}
                        {docPreview?.mimeType.startsWith('image/') && (
                            <img
                                src={docPreview.blobUrl}
                                alt={docPreview.nombre}
                                className="max-h-[70vh] max-w-full rounded object-contain shadow"
                            />
                        )}
                    </div>

                    <div className="flex justify-center border-t px-4 py-3">
                        <Button
                            variant="outline"
                            size="sm"
                            className="gap-1.5 text-xs"
                            onClick={async () => {
                                if (!docPreview) return;
                                const link = document.createElement('a');
                                link.href = docPreview.blobUrl;
                                link.setAttribute('download', docPreview.nombre);
                                document.body.appendChild(link);
                                link.click();
                                link.remove();
                            }}
                        >
                            <IconDownload size={14} />
                            Descargar
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Ficha del equipo como ventana emergente (desde el calendario). No se
                cierra al hacer clic afuera, para no perder cambios sin guardar; en solo
                consulta no hay nada que perder y sí se cierra. */}
            <Dialog open={!!fichaPopup} onOpenChange={(o) => { if (!o) setFichaPopup(null); }}>
                <DialogContent
                    className="max-h-[94vh] w-[96vw] max-w-[1400px] overflow-y-auto p-0"
                    onInteractOutside={(e) => { if (!soloVista) e.preventDefault(); }}
                    aria-describedby={undefined}
                >
                    <DialogTitle className="sr-only">Ficha del equipo {fichaPopup?.codigo}</DialogTitle>
                    {fichaPopup && (
                        <div className="p-4 md:p-6">
                            {/* Solo vista: diseño minimalista y responsivo (tarjetas de datos clave + secciones), en vez del formulario con campos deshabilitados. */}
                            {soloVista ? (
                                <EquipoDetalleLectura key={fichaPopup.id_equipo} equipo={fichaPopup} panel onBack={() => setFichaPopup(null)} />
                            ) : (
                                <EquipoForm
                                    key={fichaPopup.id_equipo}
                                    initialData={fichaPopup}
                                    soloLectura={false}
                                    onCancel={() => setFichaPopup(null)}
                                    onSave={() => {
                                        setFichaPopup(null);
                                        fetchData();
                                        loadSolicitudes();
                                        setRecargaCalendario((n) => n + 1);
                                    }}
                                    pendingRequests={getPendingRequestsForEquipo(fichaPopup.id_equipo)}
                                    onRefreshSolicitudes={() => { loadSolicitudes(); fetchData(); setRecargaCalendario((n) => n + 1); }}
                                />
                            )}
                        </div>
                    )}
                </DialogContent>
            </Dialog>

        </div>
    );
};

function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return (
        <textarea
            className={cn(
                'flex min-h-[72px] w-full max-w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                className
            )}
            {...props}
        />
    );
}

export default EquiposPage;
