import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    IconTrash, IconChevronDown, IconNotes, IconCircleCheck, IconBan, IconHistory, IconLock, IconFolder, IconSearch,
    IconEye, IconLink, IconScan, IconArrowLeft, IconUsers, IconAlertTriangle, IconChevronRight, IconRefresh,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { adminService } from '../../../services/admin.service';
import { useToast } from '../../../contexts/ToastContext';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import API_CONFIG from '../../../config/api.config';
import { DocumentoViewerModal, ArchivoIcono, type DocumentoVisor } from './DocumentoViewerModal';
import { tipoArchivo, extensionArchivo } from '../utils/tipoArchivo';
import { competenciaFlujoService, type CompetenciaFlujo, type Flujo, type FlujoConCambios } from '../services/competenciaFlujo.service';
import { FlujoCompetencia, EstadoCompetenciaBadges } from './competencias/FlujoCompetencia';
import { DocumentosPersonaCard } from './competencias/DocumentosPersonaCard';
import { VincularContratacionesDialog } from './competencias/VincularContratacionesDialog';
import { CargaEscaneoCompetenciaDialog } from './competencias/CargaEscaneoCompetenciaDialog';
import { SubirDocumentoCompetencia } from './competencias/SubirDocumentoCompetencia';
import { Spinner } from './competencias/campos';
import { setVentanaCompetenciasAbierta, useEscaneosEnCurso } from './competencias/escaneosEnCurso';
import { HojaLeyendo } from './competencias/EscaneosSegundoPlano';
import { DiagramaFlujoCompetencia } from './competencias/DiagramaFlujoCompetencia';
import { IconSitemap } from '@tabler/icons-react';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    // Se llama al cerrar si se habilitó/deshabilitó alguna competencia, para que
    // la lista de muestreadores refresque su columna de competencias.
    onChanged?: () => void;
    muestreador: { id_muestreador: number; nombre_muestreador: string } | null;
    // Competencia que se abre seleccionada (ej. desde el aviso de vencimientos).
    competenciaInicial?: number | null;
    // Abre directo la carga desde PDF escaneado (desde el aviso de lectura en segundo plano).
    // Número que cambia con cada pedido (así se vuelve a abrir aunque la ventana ya esté abierta).
    abrirEscaneo?: boolean | number;
}

interface Competencia {
    id_competencia: number;
    nombre_competencia: string;
    descripcion?: string | null;
    // 'S' en el maestro; las asignadas que después se desactivaron en el
    // maestro llegan con 'N' y se muestran solo para consulta.
    activo: string;
    // Solo en las asignadas al muestreador: con qué observación y quién la habilitó.
    observacion?: string | null;
    fecha_asignacion?: string | null;
    usuario_asignacion?: string | null;
}

const MAX_OBSERVACION = 1000;

interface HistorialCompetencia {
    id_historial: number;
    id_competencia: number;
    accion: 'HABILITADA' | 'DESHABILITADA';
    observacion: string;
    fecha: string;
    usuario?: string | null;
}

interface Documento {
    id_documento: number;
    nombre_documento: string;
    ruta_archivo: string;
    fecha_subida: string;
    id_competencia: number | null;
}

type Seleccion = number | 'personas' | 'generales' | 'flujo';

const formatFecha = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-CL');
};

const urlDocumento = (d: Documento) => `${API_CONFIG.getBaseURL()}${d.ruta_archivo}`;

const ETIQUETA_TIPO = { pdf: 'PDF', imagen: 'Imagen', otro: 'Archivo' } as const;

const FLUJO_VACIO: Flujo = {
    muestreador: { id_muestreador: 0, nombre: '' },
    migracion_pendiente: false,
    pasos_inicial: [],
    pasos_monitoreo: [],
    documentos_persona: [],
    competencias: [],
};

const pasosCumplidos = (c?: CompetenciaFlujo) => (c?.ciclo_actual ? c.ciclo_actual.pasos.filter((p) => p.cumplido).length : 0);

// Espacio de trabajo de Gestión de Calidad (permiso MU_COMPETENCIAS) para las
// competencias de un muestreador: a la izquierda la lista con su estado y a la
// derecha el detalle de la seleccionada (flujo de formularios, monitoreo anual y
// documentos antiguos). Nada de nombre/correo/firma: eso sigue siendo exclusivo
// del formulario completo de Jefe Técnico (MuestreadorForm).
export const CompetenciasMuestreadorModal: React.FC<Props> = ({ isOpen, onClose, onChanged, muestreador, competenciaInicial, abrirEscaneo }) => {
    const { showToast } = useToast();
    const esMovil = useMediaQuery('(max-width: 767px)');

    const [allCompetencias, setAllCompetencias] = useState<Competencia[]>([]);
    const [compAsignadas, setCompAsignadas] = useState<Competencia[]>([]);
    const [habilitadas, setHabilitadas] = useState<number[]>([]);
    const [guardandoId, setGuardandoId] = useState<number | null>(null);
    const [huboCambios, setHuboCambios] = useState(false);

    const [flujo, setFlujo] = useState<Flujo | null>(null);
    const [flujoCargando, setFlujoCargando] = useState(false);
    const [flujoError, setFlujoError] = useState(false);
    const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
    const [vincularAbierto, setVincularAbierto] = useState(false);
    const [escaneoAbierto, setEscaneoAbierto] = useState(false);
    const [otrosAbierto, setOtrosAbierto] = useState(false);

    const [documentos, setDocumentos] = useState<Documento[]>([]);
    const [busqueda, setBusqueda] = useState('');
    const [visor, setVisor] = useState<{ docs: DocumentoVisor[]; indice: number; subtitulo: string } | null>(null);
    const [cambio, setCambio] = useState<{ competencia: Competencia; modo: 'habilitar' | 'deshabilitar' } | null>(null);
    const [observacion, setObservacion] = useState('');
    const [historial, setHistorial] = useState<HistorialCompetencia[]>([]);
    const [docAEliminar, setDocAEliminar] = useState<Documento | null>(null);
    const [eliminando, setEliminando] = useState(false);

    const idMuestreador = muestreador?.id_muestreador;
    // Lectura de PDF escaneado de este muestreador que sigue en segundo plano (la última).
    const escaneos = useEscaneosEnCurso(isOpen);
    const escaneo = escaneos.filter((c) => c.id_muestreador === idMuestreador).at(-1);

    useEffect(() => {
        if (isOpen && abrirEscaneo) setEscaneoAbierto(true);
    }, [isOpen, abrirEscaneo]);

    // El aviso flotante (abajo a la derecha) se ve también con esta ventana abierta; solo se oculta mientras está
    // abierta la carga del PDF escaneado, que ya muestra la lectura (y así no tapa sus botones).
    useEffect(() => {
        setVentanaCompetenciasAbierta(isOpen && escaneoAbierto);
        return () => setVentanaCompetenciasAbierta(false);
    }, [isOpen, escaneoAbierto]);

    const cargarFlujo = useCallback(async () => {
        if (!idMuestreador) return;
        setFlujoCargando(true);
        setFlujoError(false);
        try {
            setFlujo(await competenciaFlujoService.obtener(idMuestreador));
        } catch {
            setFlujo(null);
            setFlujoError(true);
        } finally {
            setFlujoCargando(false);
        }
    }, [idMuestreador]);

    useEffect(() => {
        if (!isOpen || !idMuestreador) return;
        setBusqueda('');
        setHuboCambios(false);
        setFlujo(null);
        setSeleccion(competenciaInicial ?? 'flujo');
        setOtrosAbierto(false);
        adminService.getCompetencias(false).then(setAllCompetencias).catch(() => {});
        adminService.getCompetenciasMuestreador(idMuestreador).then((rows: Competencia[]) => {
            setCompAsignadas(rows);
            setHabilitadas(rows.filter((r) => r.activo === 'S').map((r) => r.id_competencia));
        }).catch(() => {});
        adminService.getDocumentosMuestreador(idMuestreador).then(setDocumentos).catch(() => {});
        adminService.getHistorialCompetenciasMuestreador(idMuestreador).then(setHistorial).catch(() => setHistorial([]));
        cargarFlujo();
    }, [isOpen, idMuestreador, competenciaInicial, cargarFlujo]);

    // Activas del maestro (en su orden) + las asignadas que el maestro ya
    // desactivó, al final, para no perder de vista sus documentos.
    const competencias = useMemo(() => {
        const inactivas = compAsignadas.filter((c) => c.activo !== 'S');
        return [...allCompetencias, ...inactivas];
    }, [allCompetencias, compAsignadas]);

    const asignacionPorId = useMemo(() => new Map(compAsignadas.map((a) => [a.id_competencia, a])), [compAsignadas]);
    const flujoPorId = useMemo(() => new Map((flujo?.competencias ?? []).map((c) => [c.id_competencia, c])), [flujo]);

    // Ya viene del más reciente al más antiguo: el primero es el último cambio.
    const historialPorCompetencia = useMemo(() => {
        const map = new Map<number, HistorialCompetencia[]>();
        for (const h of historial) map.set(h.id_competencia, [...(map.get(h.id_competencia) || []), h]);
        return map;
    }, [historial]);

    const docsPorCompetencia = useMemo(() => {
        const map = new Map<number, Documento[]>();
        for (const d of documentos) {
            if (!d.id_competencia) continue;
            map.set(d.id_competencia, [...(map.get(d.id_competencia) || []), d]);
        }
        return map;
    }, [documentos]);

    // Documentos sin competencia (los sube Jefe Técnico desde el formulario
    // completo) o de una competencia que ya no aparece en la lista.
    const docsGenerales = useMemo(() => {
        const ids = new Set(competencias.map((c) => c.id_competencia));
        return documentos.filter((d) => !d.id_competencia || !ids.has(d.id_competencia));
    }, [documentos, competencias]);

    const competenciasFiltradas = useMemo(() => {
        const q = busqueda.trim().toLowerCase();
        return q ? competencias.filter((c) => c.nombre_competencia.toLowerCase().includes(q)) : competencias;
    }, [competencias, busqueda]);

    // En escritorio siempre hay una seleccionada; en celular se parte por la lista.
    const seleccionEfectiva: Seleccion | null = seleccion ?? (esMovil ? null : 'flujo');

    const resumen = useMemo(() => {
        const lista = flujo?.competencias ?? [];
        return {
            autorizadas: lista.filter((c) => c.estado === 'AUTORIZADA').length,
            capacitacion: lista.filter((c) => c.estado === 'EN_CAPACITACION').length,
            vencidos: lista.filter((c) => c.ciclo_actual?.estado_monitoreo === 'VENCIDO').length,
            porVencer: lista.filter((c) => c.ciclo_actual?.estado_monitoreo === 'POR_VENCER').length,
        };
    }, [flujo]);

    const recargarHistorial = async () => {
        if (!idMuestreador) return;
        setHistorial(await adminService.getHistorialCompetenciasMuestreador(idMuestreador));
    };

    const recargarAsignadas = async () => {
        if (!idMuestreador) return;
        const rows: Competencia[] = await adminService.getCompetenciasMuestreador(idMuestreador);
        setCompAsignadas(rows);
        setHabilitadas(rows.filter((r) => r.activo === 'S').map((r) => r.id_competencia));
    };

    // Cada mutación del flujo devuelve el Flujo completo; el flujo puede haber
    // autorizado, habilitado o deshabilitado competencias, así que se refresca lo demás.
    const alCambiarFlujo = (f: FlujoConCambios) => {
        setFlujo(f);
        setHuboCambios(true);
        recargarAsignadas().catch(() => {});
        recargarHistorial().catch(() => {});
    };

    // El interruptor no cambia nada por sí solo: abre la ventana de
    // confirmación (con observación obligatoria al habilitar) y recién al
    // confirmar se guarda.
    const toggleHabilitada = (c: Competencia, on: boolean) => {
        setObservacion('');
        setCambio({ competencia: c, modo: on ? 'habilitar' : 'deshabilitar' });
    };

    const confirmarCambio = async () => {
        if (!idMuestreador || !cambio) return;
        const { competencia: c, modo } = cambio;
        if (!observacion.trim()) return;
        setGuardandoId(c.id_competencia);
        try {
            if (modo === 'habilitar') {
                await adminService.habilitarCompetenciaMuestreador(idMuestreador, c.id_competencia, observacion.trim());
            } else {
                await adminService.deshabilitarCompetenciaMuestreador(idMuestreador, c.id_competencia, observacion.trim());
            }
            await Promise.all([recargarAsignadas(), recargarHistorial()]);
            cargarFlujo();
            setHuboCambios(true);
            setCambio(null);
            showToast({ type: 'success', message: `"${c.nombre_competencia}" ${modo === 'habilitar' ? 'habilitada' : 'deshabilitada'}` });
        } catch (err) {
            const mensaje = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            showToast({ type: 'error', message: mensaje || `No se pudo ${modo} "${c.nombre_competencia}"` });
        } finally {
            setGuardandoId(null);
        }
    };

    const recargarDocumentos = async () => {
        if (!idMuestreador) return;
        setDocumentos(await adminService.getDocumentosMuestreador(idMuestreador));
    };

    const confirmarEliminar = async () => {
        if (!docAEliminar) return;
        setEliminando(true);
        try {
            await adminService.deleteDocumentoMuestreador(docAEliminar.id_documento);
            setDocumentos((prev) => prev.filter((d) => d.id_documento !== docAEliminar.id_documento));
            showToast({ type: 'success', message: 'Documento eliminado' });
            setDocAEliminar(null);
        } catch (err) {
            const mensaje = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            showToast({ type: 'error', message: mensaje || 'Error al eliminar documento' });
        } finally {
            setEliminando(false);
        }
    };

    // El visor recibe la lista completa del grupo, así se puede pasar de un
    // documento al siguiente sin cerrar.
    const abrirVisor = (docs: Documento[], indice: number, subtitulo: string) => {
        setVisor({
            docs: docs.map((d) => ({ id: d.id_documento, nombre: d.nombre_documento, url: urlDocumento(d), fecha: formatFecha(d.fecha_subida) })),
            indice,
            subtitulo,
        });
    };

    const handleClose = () => {
        if (huboCambios) onChanged?.();
        onClose();
    };

    if (!muestreador) return null;

    const bloqueado = !flujo || flujo.migracion_pendiente;
    const flujoVista = flujo ?? { ...FLUJO_VACIO, muestreador: { id_muestreador: muestreador.id_muestreador, nombre: muestreador.nombre_muestreador } };

    // Competencia del flujo; si todavía no llegó (o falló) se arma una básica con lo de la lista clásica.
    const compFlujoDe = (c: Competencia): CompetenciaFlujo => flujoPorId.get(c.id_competencia) ?? {
        id_competencia: c.id_competencia,
        nombre_competencia: c.nombre_competencia,
        activo: c.activo === 'S' ? 'S' : 'N',
        habilitada: habilitadas.includes(c.id_competencia),
        asignada: asignacionPorId.has(c.id_competencia),
        observacion: asignacionPorId.get(c.id_competencia)?.observacion ?? null,
        sin_flujo: habilitadas.includes(c.id_competencia),
        estado: null,
        ciclo_actual: null,
        ciclos_anteriores: [],
    };

    // soloLectura: competencia deshabilitada — sus documentos se pueden ver
    // pero no eliminar (el backend también lo rechaza).
    const renderDocs = (docs: Documento[], subtitulo: string, soloLectura = false) => (
        docs.length === 0
            ? <p className="rounded-lg border border-dashed border-border py-5 text-center text-xs text-muted-foreground">Aún no hay documentos adjuntos.</p>
            : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {docs.map((d, i) => {
                        const tipo = tipoArchivo(d.ruta_archivo);
                        const ext = extensionArchivo(d.ruta_archivo);
                        return (
                            <div
                                key={d.id_documento}
                                className="group relative flex items-center gap-3 rounded-lg border border-border bg-card p-2 pr-1.5 transition-colors hover:border-primary/40 hover:bg-primary/5"
                            >
                                <button
                                    type="button"
                                    className="absolute inset-0 z-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => abrirVisor(docs, i, subtitulo)}
                                    aria-label={`Ver ${d.nombre_documento}`}
                                />
                                <div className="pointer-events-none relative">
                                    <ArchivoIcono url={urlDocumento(d)} size="md" />
                                    <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-primary/85 text-primary-foreground opacity-0 transition-opacity group-hover:opacity-100">
                                        <IconEye size={18} />
                                    </span>
                                </div>
                                <div className="pointer-events-none min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-foreground" title={d.nombre_documento}>{d.nombre_documento}</p>
                                    <p className="text-xs text-muted-foreground">{ETIQUETA_TIPO[tipo]}{ext ? ` (.${ext})` : ''} · {formatFecha(d.fecha_subida)}</p>
                                </div>
                                <div className="relative z-10 flex shrink-0 items-center gap-0.5">
                                    <Button variant="ghost" size="icon-xs" onClick={() => abrirVisor(docs, i, subtitulo)} aria-label={`Ver ${d.nombre_documento}`} title="Ver">
                                        <IconEye size={14} />
                                    </Button>
                                    {!soloLectura && (
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            onClick={() => setDocAEliminar(d)}
                                            aria-label={`Eliminar ${d.nombre_documento}`}
                                            title="Eliminar"
                                        >
                                            <IconTrash size={14} />
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )
    );

    const filaLista = (key: Seleccion, contenido: React.ReactNode) => (
        <li key={String(key)}>
            <button
                type="button"
                onClick={() => { setSeleccion(key); setOtrosAbierto(false); }}
                aria-current={seleccionEfectiva === key ? 'true' : undefined}
                className={cn(
                    'flex w-full items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    seleccionEfectiva === key ? 'border-primary/50 bg-primary/5 shadow-sm' : 'border-transparent hover:bg-muted',
                )}
            >
                {contenido}
                <IconChevronRight size={14} className="shrink-0 text-muted-foreground md:hidden" />
            </button>
        </li>
    );

    const filaCompetencia = (c: Competencia) => {
        const f = compFlujoDe(c);
        const ciclo = f.ciclo_actual;
        const total = ciclo?.pasos.length ?? 0;
        const hechos = pasosCumplidos(f);
        const aviso = ciclo?.estado_monitoreo === 'VENCIDO' ? 'destructive' : ciclo?.estado_monitoreo === 'POR_VENCER' ? 'warning' : null;
        return filaLista(c.id_competencia, (
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                    <span className={cn('min-w-0 flex-1 truncate text-sm font-medium text-foreground')} title={c.nombre_competencia}>{c.nombre_competencia}</span>
                    {aviso && (
                        <span
                            className={cn('h-2.5 w-2.5 shrink-0 rounded-full', aviso === 'destructive' ? 'bg-destructive' : 'bg-warning')}
                            title={aviso === 'destructive' ? 'Monitoreo anual vencido' : 'Monitoreo anual por vencer'}
                            role="img"
                            aria-label={aviso === 'destructive' ? 'Monitoreo anual vencido' : 'Monitoreo anual por vencer'}
                        />
                    )}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1">
                    <EstadoCompetenciaBadges comp={f} soloEstado />
                    {c.activo !== 'S' && <Badge variant="outline" className="text-[10px]">Inactiva en el maestro</Badge>}
                </span>
                {f.estado === 'EN_CAPACITACION' && total > 0 && (
                    <span className="mt-1.5 flex items-center gap-2">
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={hechos} aria-label="Pasos cumplidos">
                            <span className="block h-full rounded-full bg-primary" style={{ width: `${(hechos / total) * 100}%` }} />
                        </span>
                        <span className="text-[10px] tabular-nums text-muted-foreground">{hechos}/{total} pasos</span>
                    </span>
                )}
            </span>
        ));
    };

    const renderDetalleCompetencia = (c: Competencia) => {
        const habilitada = habilitadas.includes(c.id_competencia);
        const inactivaMaestro = c.activo !== 'S';
        const docs = docsPorCompetencia.get(c.id_competencia) || [];
        const asignacion = habilitada ? asignacionPorId.get(c.id_competencia) : undefined;
        const eventos = historialPorCompetencia.get(c.id_competencia) || [];
        const ultimaBaja = !habilitada && eventos[0]?.accion === 'DESHABILITADA' ? eventos[0] : undefined;
        const hayOtros = habilitada || docs.length > 0 || eventos.length > 0;

        return (
            <div className="flex flex-col gap-4">
                <FlujoCompetencia
                    key={c.id_competencia}
                    idMuestreador={muestreador.id_muestreador}
                    comp={compFlujoDe(c)}
                    flujo={flujoVista}
                    bloqueado={bloqueado}
                    onFlujo={alCambiarFlujo}
                    onContrataciones={() => setVincularAbierto(true)}
                    onEscaneo={() => setEscaneoAbierto(true)}
                    accionesExtra={(
                        <label className="flex items-center gap-2 text-sm text-foreground">
                            <Switch
                                checked={habilitada}
                                disabled={inactivaMaestro || guardandoId !== null}
                                onCheckedChange={(on) => toggleHabilitada(c, on)}
                                aria-label={`${habilitada ? 'Deshabilitar' : 'Habilitar'} ${c.nombre_competencia}`}
                            />
                            <span className={habilitada ? 'font-medium' : 'text-muted-foreground'}>{habilitada ? 'Habilitada' : 'Deshabilitada'}</span>
                        </label>
                    )}
                />

                {(asignacion?.observacion || ultimaBaja) && (
                    <div className="flex flex-col gap-2">
                        {asignacion?.observacion && (
                            <div className="rounded-md border-l-2 border-primary bg-primary/5 px-3 py-2">
                                <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-primary">
                                    <IconNotes size={12} /> Observación de habilitación
                                </p>
                                <p className="whitespace-pre-wrap text-sm text-foreground">{asignacion.observacion}</p>
                                {(asignacion.fecha_asignacion || asignacion.usuario_asignacion) && (
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        Habilitada{asignacion.fecha_asignacion ? ` el ${formatFecha(asignacion.fecha_asignacion)}` : ''}
                                        {asignacion.usuario_asignacion ? ` por ${asignacion.usuario_asignacion}` : ''}
                                    </p>
                                )}
                            </div>
                        )}
                        {ultimaBaja && (
                            <p className="flex items-start gap-1.5 rounded-md bg-destructive/5 px-3 py-2 text-xs text-destructive/90">
                                <IconBan size={13} className="mt-0.5 shrink-0" />
                                <span>Deshabilitada el {formatFecha(ultimaBaja.fecha)}: {ultimaBaja.observacion}</span>
                            </p>
                        )}
                    </div>
                )}

                {hayOtros && (
                    <div className="rounded-lg border border-border">
                        <button
                            type="button"
                            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => setOtrosAbierto((v) => !v)}
                            aria-expanded={otrosAbierto}
                        >
                            <span className="flex items-center gap-2">
                                <IconFolder size={15} /> Otros documentos e historial
                                <Badge variant={docs.length > 0 ? 'default' : 'outline'} className="h-5 min-w-5 justify-center px-1.5 text-[10px]">{docs.length}</Badge>
                            </span>
                            <IconChevronDown size={14} className={cn('transition-transform', otrosAbierto && 'rotate-180')} />
                        </button>
                        {otrosAbierto && (
                            <div className="flex flex-col gap-3 border-t border-border p-3">
                                <p className="text-xs text-muted-foreground">Documentos anteriores al flujo por formulario, sin paso asignado.</p>
                                {habilitada && !inactivaMaestro ? (
                                    <SubirDocumentoCompetencia idMuestreador={muestreador.id_muestreador} competencia={c} onSubido={recargarDocumentos} />
                                ) : (
                                    <p className="flex items-center gap-1.5 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                                        <IconLock size={13} className="shrink-0" />
                                        Competencia deshabilitada: sus documentos son de solo lectura. Se pueden ver, pero no adjuntar nuevos ni eliminar.
                                    </p>
                                )}
                                <div className="max-h-[272px] overflow-y-auto pr-1">{renderDocs(docs, c.nombre_competencia, !habilitada || inactivaMaestro)}</div>
                                {eventos.length > 0 && (
                                    <div className="border-t border-border pt-3">
                                        <p className="mb-2 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <IconHistory size={12} /> Historial de la competencia
                                        </p>
                                        <ol className="flex max-h-40 flex-col gap-2 overflow-y-auto pr-1">
                                            {eventos.map((h) => (
                                                <li key={h.id_historial} className="flex gap-2 text-xs">
                                                    <span className={cn(
                                                        'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                                                        h.accion === 'HABILITADA' ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive',
                                                    )}>
                                                        {h.accion === 'HABILITADA' ? <IconCircleCheck size={12} /> : <IconBan size={12} />}
                                                    </span>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-muted-foreground">
                                                            <span className="font-medium text-foreground">{h.accion === 'HABILITADA' ? 'Habilitada' : 'Deshabilitada'}</span>
                                                            {' · '}{formatFecha(h.fecha)}{h.usuario ? ` · ${h.usuario}` : ''}
                                                        </p>
                                                        <p className="whitespace-pre-wrap text-foreground">{h.observacion}</p>
                                                    </div>
                                                </li>
                                            ))}
                                        </ol>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    };

    const seleccionada = typeof seleccionEfectiva === 'number' ? competencias.find((c) => c.id_competencia === seleccionEfectiva) : undefined;
    const personaDocs = flujo?.documentos_persona.length ?? 0;
    const personaPasos = flujo?.pasos_inicial.filter((p) => p.persona).length ?? 3;

    const detalle = (() => {
        if (seleccionEfectiva === 'flujo') {
            return (
                <div className="flex flex-col items-center gap-4 py-2">
                    <div className="w-full max-w-[520px] text-center">
                        <h3 className="text-base font-semibold text-foreground">Cómo funciona una competencia</h3>
                        <p className="mt-1 text-xs text-muted-foreground">Elija una competencia de la izquierda para ver y cargar sus formularios. Así es el flujo de cada una:</p>
                    </div>
                    <DiagramaFlujoCompetencia />
                </div>
            );
        }
        if (seleccionEfectiva === 'personas') {
            return flujo
                ? <DocumentosPersonaCard idMuestreador={muestreador.id_muestreador} flujo={flujo} bloqueado={bloqueado} onFlujo={alCambiarFlujo} />
                : <p className="py-8 text-center text-sm text-muted-foreground">El flujo de documentos no está disponible.</p>;
        }
        if (seleccionEfectiva === 'generales') {
            return (
                <div className="flex flex-col gap-3">
                    <div className="rounded-xl border border-border bg-card p-4">
                        <h3 className="text-base font-semibold text-foreground">Documentos generales</h3>
                        <p className="mt-1 text-xs text-muted-foreground">Sin competencia asociada (cargados desde la ficha del muestreador).</p>
                    </div>
                    {renderDocs(docsGenerales, 'Documentos generales')}
                </div>
            );
        }
        if (seleccionada) return renderDetalleCompetencia(seleccionada);
        return <p className="py-12 text-center text-sm text-muted-foreground">Seleccione una competencia de la lista.</p>;
    })();

    const nombreSeleccion = seleccionEfectiva === 'flujo' ? 'Cómo funciona' : seleccionEfectiva === 'personas' ? 'Documentos de la persona' : seleccionEfectiva === 'generales' ? 'Documentos generales' : seleccionada?.nombre_competencia ?? '';

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); }}>
            <DialogContent
                className="flex h-[92vh] w-[95vw] max-w-6xl flex-col gap-0 overflow-hidden p-0 md:h-[90vh]"
                // Tocar el aviso flotante de lectura (abajo a la derecha) no cierra esta ventana.
                onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.closest?.('[data-escaneos-flotantes]')) e.preventDefault(); }}
            >
                <DialogHeader className="shrink-0 gap-3 space-y-0 border-b border-border px-4 py-4 pr-12 md:px-5">
                    <div className="min-w-0">
                        <DialogTitle className="truncate">Competencias — {muestreador.nombre_muestreador}</DialogTitle>
                        <DialogDescription className="sr-only">Gestione las competencias del muestreador y los formularios de cada una.</DialogDescription>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5" aria-label="Resumen">
                            <Badge variant="success">Autorizadas {resumen.autorizadas}</Badge>
                            <Badge variant="info">En capacitación {resumen.capacitacion}</Badge>
                            <Badge variant={resumen.vencidos > 0 ? 'destructive' : 'outline'}>Monitoreos vencidos {resumen.vencidos}</Badge>
                            {resumen.porVencer > 0 && <Badge variant="warning">Por vencer {resumen.porVencer}</Badge>}
                            {flujoCargando && <Spinner className="text-muted-foreground" />}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="hidden text-xs text-muted-foreground lg:inline">Adjuntar automáticamente</span>
                            <Button size="sm" variant="outline" disabled={bloqueado} onClick={() => setVincularAbierto(true)}>
                                <IconLink size={14} /> Desde Contrataciones
                            </Button>
                            {escaneo?.estado === 'LEYENDO' ? (
                                <Button size="sm" variant="outline" className="gap-2 border-primary/40" disabled={bloqueado} onClick={() => setEscaneoAbierto(true)} title="La lectura sigue en segundo plano: haga clic para verla">
                                    <HojaLeyendo className="h-5 w-4" />
                                    <span className="shimmer">Leyendo {escaneo.total > 0 ? `${Math.min(escaneo.leidas + 1, escaneo.total)}/${escaneo.total}` : '…'}</span>
                                </Button>
                            ) : escaneo?.estado === 'REVISION' ? (
                                <Button size="sm" disabled={bloqueado} onClick={() => setEscaneoAbierto(true)}>
                                    <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary-foreground/70" /><span className="relative inline-flex h-2 w-2 rounded-full bg-primary-foreground" /></span>
                                    Revisar PDF leído
                                </Button>
                            ) : (
                                <Button size="sm" variant="outline" disabled={bloqueado} onClick={() => setEscaneoAbierto(true)}>
                                    <IconScan size={14} /> Desde PDF escaneado
                                </Button>
                            )}
                        </div>
                    </div>
                </DialogHeader>

                {/* Solo la vista del flujo de documentos: sin flujo no se muestra una gestión alternativa. */}
                {bloqueado ? (
                    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                        {flujo?.migracion_pendiente ? (
                            <>
                                <IconAlertTriangle size={28} className="text-warning" />
                                <p className="max-w-md text-sm text-foreground">Falta ejecutar la migración 2026-12-18-flujo-competencias.sql en la base de datos para gestionar las competencias.</p>
                            </>
                        ) : flujoError && !flujoCargando ? (
                            <>
                                <IconAlertTriangle size={28} className="text-destructive" />
                                <p className="text-sm text-foreground">No se pudieron cargar las competencias del muestreador.</p>
                                <Button size="sm" variant="outline" onClick={cargarFlujo}><IconRefresh size={14} /> Reintentar</Button>
                            </>
                        ) : (
                            <>
                                <Spinner className="h-6 w-6 text-primary" />
                                <p className="text-sm text-muted-foreground">Cargando competencias…</p>
                            </>
                        )}
                    </div>
                ) : (
                <div className="flex min-h-0 flex-1">
                    {/* Lista: en celular ocupa todo el ancho hasta que se elige una competencia. */}
                    <aside className={cn('flex min-h-0 w-full shrink-0 flex-col border-border md:w-72 md:border-r lg:w-80', esMovil && seleccionEfectiva !== null && 'hidden')}>
                        <div className="relative shrink-0 p-3 pb-2">
                            <IconSearch size={14} className="pointer-events-none absolute left-6 top-1/2 -translate-y-[35%] text-muted-foreground" />
                            <Input className="pl-8" placeholder="Buscar competencia..." aria-label="Buscar competencia" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                        </div>
                        <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3">
                            {!busqueda.trim() && filaLista('flujo', (
                                <span className="flex min-w-0 flex-1 items-center gap-2">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><IconSitemap size={15} /></span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-foreground">Cómo funciona</span>
                                        <span className="block text-[11px] text-muted-foreground">Diagrama del flujo de una competencia</span>
                                    </span>
                                </span>
                            ))}
                            {!busqueda.trim() && filaLista('personas', (
                                <span className="flex min-w-0 flex-1 items-center gap-2">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><IconUsers size={15} /></span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-foreground">Documentos de la persona</span>
                                        <span className="block text-[11px] text-muted-foreground">Rhu-09 · Rhu-11 · Rhu-05 · {personaDocs} adjunto(s) de {personaPasos} formularios</span>
                                    </span>
                                </span>
                            ))}
                            {competenciasFiltradas.length === 0 && (
                                <li className="py-8 text-center text-sm text-muted-foreground">
                                    {competencias.length === 0 ? 'No hay competencias configuradas.' : 'Ninguna competencia coincide con la búsqueda.'}
                                </li>
                            )}
                            {competenciasFiltradas.map(filaCompetencia)}
                            {docsGenerales.length > 0 && !busqueda.trim() && filaLista('generales', (
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-foreground">Documentos generales</span>
                                    <span className="block text-[11px] text-muted-foreground">{docsGenerales.length} sin competencia asociada</span>
                                </span>
                            ))}
                        </ul>
                    </aside>

                    <section className={cn('min-h-0 min-w-0 flex-1 flex-col bg-muted/20', esMovil && seleccionEfectiva === null ? 'hidden' : 'flex')} aria-label="Detalle">
                        {esMovil && seleccionEfectiva !== null && (
                            <div className="shrink-0 border-b border-border bg-background px-3 py-2">
                                <Button variant="ghost" size="sm" onClick={() => setSeleccion(null)}>
                                    <IconArrowLeft size={14} /> <span className="truncate">Competencias{nombreSeleccion ? ` · ${nombreSeleccion}` : ''}</span>
                                </Button>
                            </div>
                        )}
                        <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">{detalle}</div>
                    </section>
                </div>
                )}
            </DialogContent>

            <DocumentoViewerModal
                documentos={visor?.docs ?? []}
                indice={visor?.indice ?? null}
                onIndiceChange={(i) => setVisor((prev) => (prev && i !== null ? { ...prev, indice: i } : null))}
                subtitulo={visor?.subtitulo}
            />

            <VincularContratacionesDialog
                isOpen={vincularAbierto}
                onClose={() => setVincularAbierto(false)}
                idMuestreador={muestreador.id_muestreador}
                flujo={flujo}
                onFlujo={alCambiarFlujo}
            />
            <CargaEscaneoCompetenciaDialog
                isOpen={escaneoAbierto}
                onClose={() => setEscaneoAbierto(false)}
                idMuestreador={muestreador.id_muestreador}
                flujo={flujo}
                competenciaInicial={typeof seleccionEfectiva === 'number' ? seleccionEfectiva : null}
                onFlujo={alCambiarFlujo}
            />

            {/* Habilitar y deshabilitar exigen una observación (por qué, con
                qué respaldo); queda en el historial. No se puede cerrar
                mientras se guarda. */}
            <Dialog open={!!cambio} onOpenChange={(open) => { if (!open && guardandoId === null) setCambio(null); }}>
                <DialogContent className="max-w-lg gap-5" showCloseButton={guardandoId === null}>
                    {cambio && (
                        <>
                            <DialogHeader>
                                <div className="flex items-center gap-3">
                                    <div className={cn(
                                        'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                                        cambio.modo === 'habilitar' ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive',
                                    )}>
                                        {cambio.modo === 'habilitar' ? <IconCircleCheck size={22} /> : <IconBan size={22} />}
                                    </div>
                                    <div className="min-w-0 text-left">
                                        <DialogTitle>{cambio.modo === 'habilitar' ? 'Habilitar competencia' : 'Deshabilitar competencia'}</DialogTitle>
                                        <DialogDescription className="truncate" title={cambio.competencia.nombre_competencia}>
                                            {cambio.competencia.nombre_competencia}
                                        </DialogDescription>
                                    </div>
                                </div>
                            </DialogHeader>

                            {cambio.modo === 'deshabilitar' && (
                                <p className="rounded-md bg-destructive/5 px-3 py-2 text-sm text-muted-foreground">
                                    El muestreador dejará de tener esta competencia.
                                    {(docsPorCompetencia.get(cambio.competencia.id_competencia)?.length ?? 0) > 0 && (
                                        <> Sus <b className="text-foreground">{docsPorCompetencia.get(cambio.competencia.id_competencia)!.length} documento(s)</b> se conservan.</>
                                    )}
                                </p>
                            )}

                            <div className="flex flex-col gap-1.5">
                                <label htmlFor="obs-competencia" className="text-sm font-medium text-foreground">
                                    {cambio.modo === 'habilitar' ? 'Observación' : 'Motivo de la deshabilitación'} <span className="text-destructive">*</span>
                                </label>
                                <Textarea
                                    id="obs-competencia"
                                    autoFocus
                                    rows={4}
                                    maxLength={MAX_OBSERVACION}
                                    placeholder={cambio.modo === 'habilitar'
                                        ? 'Ej: Aprobó capacitación y evaluación práctica en terreno el 15-10-2026.'
                                        : 'Ej: Certificado vencido; debe repetir la evaluación práctica.'}
                                    value={observacion}
                                    onChange={(e) => setObservacion(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) confirmarCambio(); }}
                                    disabled={guardandoId !== null}
                                    className="resize-none"
                                />
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Obligatoria. {cambio.modo === 'habilitar' ? 'Indique el motivo o respaldo de la habilitación.' : 'Indique por qué se deshabilita.'}</span>
                                    <span className="tabular-nums">{observacion.length}/{MAX_OBSERVACION}</span>
                                </div>
                            </div>

                            <DialogFooter className="gap-2">
                                <Button variant="outline" onClick={() => setCambio(null)} disabled={guardandoId !== null}>Cancelar</Button>
                                <Button
                                    variant={cambio.modo === 'habilitar' ? 'default' : 'destructive'}
                                    onClick={confirmarCambio}
                                    disabled={guardandoId !== null || !observacion.trim()}
                                >
                                    {guardandoId !== null ? <Spinner /> : cambio.modo === 'habilitar' ? <IconCircleCheck size={14} /> : <IconBan size={14} />}
                                    {cambio.modo === 'habilitar' ? 'Habilitar' : 'Deshabilitar'}
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>

            {/* Confirmación propia (en vez de window.confirm): muestra el archivo
                que se va a borrar y a qué competencia pertenece. No se puede
                cerrar mientras se está eliminando. */}
            <Dialog open={!!docAEliminar} onOpenChange={(open) => { if (!open && !eliminando) setDocAEliminar(null); }}>
                <DialogContent className="max-w-md gap-5" showCloseButton={!eliminando}>
                    <DialogHeader className="items-center text-center sm:text-center">
                        <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                            <IconTrash size={22} />
                        </div>
                        <DialogTitle>¿Eliminar este documento?</DialogTitle>
                        <DialogDescription>Se borrará el archivo de forma permanente. Esta acción no se puede deshacer.</DialogDescription>
                    </DialogHeader>
                    {docAEliminar && (
                        <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/40 p-3">
                            <ArchivoIcono url={urlDocumento(docAEliminar)} size="md" />
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-foreground" title={docAEliminar.nombre_documento}>{docAEliminar.nombre_documento}</p>
                                <p className="truncate text-xs text-muted-foreground">
                                    {[
                                        competencias.find((c) => c.id_competencia === docAEliminar.id_competencia)?.nombre_competencia || 'Documento general',
                                        formatFecha(docAEliminar.fecha_subida),
                                    ].filter(Boolean).join(' · ')}
                                </p>
                            </div>
                        </div>
                    )}
                    <DialogFooter className="gap-2 sm:justify-center">
                        <Button variant="outline" className="sm:min-w-28" onClick={() => setDocAEliminar(null)} disabled={eliminando}>
                            Cancelar
                        </Button>
                        <Button variant="destructive" className="sm:min-w-28" onClick={confirmarEliminar} disabled={eliminando}>
                            {eliminando ? <Spinner /> : <IconTrash size={14} />}
                            {eliminando ? 'Eliminando...' : 'Eliminar'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Dialog>
    );
};
