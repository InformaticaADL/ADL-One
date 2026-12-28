import React, { useEffect, useState } from 'react';
import {
    IconCheck, IconCircleDashed, IconEye, IconTrash, IconPlus, IconPlayerPlay, IconDownload, IconChevronDown,
    IconAlertTriangle, IconUsers, IconHistory, IconRefresh, IconLink, IconScan, IconPlayerStop, IconForms, IconPencil,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useConfirmacion } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import {
    competenciaFlujoService, codigoFormulario, formatFechaISO, mensajeDeError,
    type CicloFlujo, type CompetenciaFlujo, type DocumentoFlujo, type Flujo, type FlujoConCambios, type PasoCiclo, type PasoFlujo,
} from '../../services/competenciaFlujo.service';
import { AdjuntarPasoForm } from './AdjuntarPasoForm';
import { RellenarPasoDialog } from './RellenarPasoDialog';
import { EditarDocumentoDialog } from './EditarDocumentoDialog';
import type { EsquemaFormulario } from '../../services/contrataciones.service';
import { Spinner } from './campos';
import { ETIQUETA_ORIGEN, ETIQUETA_RESULTADO } from './constantes';
import { useVisorFlujo } from './useVisorFlujo';

// Insignias de estado y de monitoreo de una competencia (se usan también en la fila de la lista).
export const EstadoCompetenciaBadges: React.FC<{ comp: CompetenciaFlujo; soloEstado?: boolean }> = ({ comp, soloEstado }) => {
    const ciclo = comp.ciclo_actual;
    let estado: React.ReactNode;
    if (comp.estado === 'AUTORIZADA') {
        estado = <Badge variant="success">Autorizada{ciclo?.fecha_autorizacion ? ` (${formatFechaISO(ciclo.fecha_autorizacion)})` : ''}</Badge>;
    } else if (comp.estado === 'EN_CAPACITACION') {
        estado = <Badge variant="info">En capacitación</Badge>;
    } else if (comp.estado === 'REPROBADA') {
        estado = <Badge variant="destructive">Reprobada</Badge>;
    } else if (comp.estado === 'CANCELADA') {
        estado = <Badge variant="outline">Capacitación cancelada</Badge>;
    } else if (comp.sin_flujo && comp.habilitada) {
        estado = <Badge variant="outline">Sin flujo (habilitada antes)</Badge>;
    } else if (!comp.habilitada && !comp.asignada) {
        estado = <Badge variant="outline">No asignada</Badge>;
    }
    let monitoreo: React.ReactNode = null;
    if (!soloEstado && ciclo?.estado_monitoreo && ciclo.vence_monitoreo) {
        const f = formatFechaISO(ciclo.vence_monitoreo);
        monitoreo = ciclo.estado_monitoreo === 'AL_DIA'
            ? <Badge variant="success">Al día hasta {f}</Badge>
            : ciclo.estado_monitoreo === 'POR_VENCER'
                ? <Badge variant="warning">Por vencer · {f}</Badge>
                : <Badge variant="destructive">Vencido · {f}</Badge>;
    }
    if (!estado && !monitoreo) return null;
    return <span className="flex flex-wrap items-center gap-1">{estado}{monitoreo}</span>;
};

interface Props {
    idMuestreador: number;
    comp: CompetenciaFlujo;
    flujo: Flujo;
    // Se llama con el Flujo devuelto por cada mutación para refrescar la pantalla.
    onFlujo: (flujo: FlujoConCambios) => void;
    // El flujo no se puede operar (migración pendiente o error al cargarlo).
    bloqueado?: boolean;
    // Acciones propias del contenedor (ej. el interruptor de habilitación), junto al encabezado.
    accionesExtra?: React.ReactNode;
    // Atajos del panel vacío (sin ciclo) hacia la carga automática.
    onContrataciones?: () => void;
    onEscaneo?: () => void;
}

// Formularios que se pueden rellenar en pantalla (se piden una vez por sesión de la página).
let formatosCache: Promise<Record<string, EsquemaFormulario>> | null = null;
const cargarFormatos = () => {
    if (!formatosCache) formatosCache = competenciaFlujoService.formatos().catch((e) => { formatosCache = null; throw e; });
    return formatosCache;
};

const nombreChip = (d: DocumentoFlujo) => <Badge variant="outline" className="px-1.5 py-0 text-[10px]">{ETIQUETA_ORIGEN[d.origen]}</Badge>;

export const FlujoCompetencia: React.FC<Props> = ({ idMuestreador, comp, flujo, onFlujo, bloqueado: bloqueadoProp, accionesExtra, onContrataciones, onEscaneo }) => {
    const { showToast } = useToast();
    const { confirmar, dialogo } = useConfirmacion();
    const visor = useVisorFlujo();
    const [formPaso, setFormPaso] = useState<string | null>(null);
    const [iniciando, setIniciando] = useState(false);
    const [eliminandoId, setEliminandoId] = useState<number | null>(null);
    const [descargando, setDescargando] = useState(false);
    const [verAnteriores, setVerAnteriores] = useState(false);
    // Rellenar en pantalla el formulario de un paso (además de adjuntarlo).
    const [formatos, setFormatos] = useState<Record<string, EsquemaFormulario>>({});
    const [rellenando, setRellenando] = useState<PasoFlujo | null>(null);
    // Corregir los datos de un documento (nombre, fecha, resultado del Rhu-39).
    const [editando, setEditando] = useState<DocumentoFlujo | null>(null);
    useEffect(() => {
        let vigente = true;
        cargarFormatos().then((f) => { if (vigente) setFormatos(f); }).catch(() => undefined);
        return () => { vigente = false; };
    }, []);
    // Cancelar la capacitación en curso: la observación es obligatoria.
    const [cancelando, setCancelando] = useState(false);
    const [motivoCancelar, setMotivoCancelar] = useState('');
    const [enviandoCancelar, setEnviandoCancelar] = useState(false);

    const bloqueado = flujo.migracion_pendiente || !!bloqueadoProp;
    const ciclo = comp.ciclo_actual;
    const autorizada = ciclo?.estado === 'AUTORIZADA';
    const enCapacitacion = ciclo?.estado === 'EN_CAPACITACION';

    const iniciar = async () => {
        setIniciando(true);
        try {
            onFlujo(await competenciaFlujoService.iniciarCiclo(idMuestreador, comp.id_competencia));
            showToast({ type: 'success', message: `Capacitación iniciada para «${comp.nombre_competencia}»` });
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo iniciar la capacitación') });
        } finally {
            setIniciando(false);
        }
    };

    const MIN_MOTIVO = 5;
    const confirmarCancelar = async () => {
        if (motivoCancelar.trim().length < MIN_MOTIVO) return;
        setEnviandoCancelar(true);
        try {
            onFlujo(await competenciaFlujoService.cancelarCiclo(idMuestreador, comp.id_competencia, motivoCancelar.trim()));
            showToast({ type: 'success', message: `Capacitación de «${comp.nombre_competencia}» cancelada` });
            setCancelando(false);
            setMotivoCancelar('');
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo cancelar la capacitación') });
        } finally {
            setEnviandoCancelar(false);
        }
    };

    const eliminar = async (d: DocumentoFlujo) => {
        const ok = await confirmar({
            titulo: '¿Eliminar este documento?',
            mensaje: <>Se borrará «{d.nombre_documento}» ({codigoFormulario(d.codigo_formulario)}) de forma permanente.{!d.id_competencia && ' Es un documento de la persona: dejará de contar para todas sus competencias.'}</>,
            textoConfirmar: 'Eliminar',
            peligro: true,
        });
        if (!ok) return;
        setEliminandoId(d.id_documento);
        try {
            onFlujo(await competenciaFlujoService.eliminarDocumento(d.id_documento));
            showToast({ type: 'success', message: 'Documento eliminado' });
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo eliminar el documento') });
        } finally {
            setEliminandoId(null);
        }
    };

    const descargarExpediente = async () => {
        setDescargando(true);
        try {
            const { blob, nombre, omitidos } = await competenciaFlujoService.descargarExpediente(idMuestreador, comp.id_competencia);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = nombre;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            if (omitidos.length > 0) {
                showToast({ type: 'warning', message: `Expediente descargado. No se pudieron incluir: ${omitidos.join(', ')}`, duration: 9000 });
            }
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo descargar el expediente') });
        } finally {
            setDescargando(false);
        }
    };

    const filaDoc = (d: DocumentoFlujo, grupo: DocumentoFlujo[], indice: number, puedeEliminar: boolean) => (
        <li key={d.id_documento} className="flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1.5">
            <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-foreground" title={d.nombre_documento}>{d.nombre_documento}</p>
                <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    {formatFechaISO(d.fecha_documento)}
                    {nombreChip(d)}
                    {d.resultado && (
                        <Badge variant={d.resultado === 'APROBADO' ? 'success' : 'destructive'} className="px-1.5 py-0 text-[10px]">{ETIQUETA_RESULTADO[d.resultado]}</Badge>
                    )}
                </p>
            </div>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => visor.abrir(grupo, indice, `${codigoFormulario(d.codigo_formulario)} · ${comp.nombre_competencia}`)} disabled={visor.cargando} aria-label={`Ver ${d.nombre_documento}`} title="Ver">
                <IconEye size={14} />
            </Button>
            {!bloqueado && (
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditando(d)} aria-label={`Editar ${d.nombre_documento}`} title="Editar nombre, fecha o resultado">
                    <IconPencil size={14} />
                </Button>
            )}
            {puedeEliminar && (
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => eliminar(d)} disabled={eliminandoId !== null} aria-label={`Eliminar ${d.nombre_documento}`} title="Eliminar">
                    {eliminandoId === d.id_documento ? <Spinner /> : <IconTrash size={14} />}
                </Button>
            )}
        </li>
    );

    const botonAdjuntar = (paso: PasoFlujo, etiqueta: string) => (
        <span className="flex shrink-0 gap-1.5">
            {formatos[paso.codigo] && (
                <Button variant="outline" size="sm" className="h-7 shrink-0 px-2" disabled={bloqueado} onClick={() => { setFormPaso(null); setRellenando(paso); }}
                    title={`Rellenar el ${paso.codigo} en pantalla`}>
                    <IconForms size={13} /> {etiqueta.replace('Adjuntar', 'Rellenar')}
                </Button>
            )}
            <Button variant="outline" size="sm" className="h-7 shrink-0 px-2" disabled={bloqueado} onClick={() => setFormPaso(formPaso === paso.paso ? null : paso.paso)} aria-expanded={formPaso === paso.paso}>
                <IconPlus size={13} /> {etiqueta}
            </Button>
        </span>
    );

    const formulario = (paso: PasoFlujo, etiqueta?: string) => formPaso === paso.paso && (
        <AdjuntarPasoForm
            idMuestreador={idMuestreador}
            idCompetencia={comp.id_competencia}
            nombreCompetencia={comp.nombre_competencia}
            paso={paso}
            etiqueta={etiqueta}
            onCancelar={() => setFormPaso(null)}
            onListo={(f) => { setFormPaso(null); onFlujo(f); }}
        />
    );

    // Pasos del primer año como línea de tiempo vertical: círculos numerados unidos
    // por una línea, el siguiente pendiente resaltado.
    const listaPasos = (c: CicloFlujo, editable: boolean) => {
        const abierto = editable && c.estado === 'EN_CAPACITACION';
        const actual = abierto ? c.pasos.findIndex((p) => !p.cumplido) : -1;
        return (
            <ol className="flex flex-col">
                {c.pasos.map((p: PasoCiclo, i) => {
                    const esActual = i === actual;
                    return (
                        <li key={p.paso} className="relative pb-3 pl-11 last:pb-0">
                            {i < c.pasos.length - 1 && (
                                <span aria-hidden="true" className={cn('absolute bottom-0 left-[13px] top-7 w-0.5', p.cumplido ? 'bg-success/40' : 'bg-border')} />
                            )}
                            <span
                                className={cn(
                                    'absolute left-0 top-1 flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold',
                                    p.cumplido ? 'border-success bg-success text-white'
                                        : esActual ? 'border-primary bg-background text-primary' : 'border-border bg-muted text-muted-foreground',
                                )}
                                aria-hidden="true"
                            >
                                {p.cumplido ? <IconCheck size={14} /> : i + 1}
                            </span>
                            <div className={cn('rounded-lg border p-3', esActual ? 'border-primary/50 bg-primary/5 shadow-sm' : 'border-border bg-card')}>
                                <div className="flex items-start gap-2">
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm font-medium text-foreground">
                                            <span className="text-muted-foreground">{codigoFormulario(p.codigo)}</span> · {p.nombre}
                                        </p>
                                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                            {p.cumplido
                                                ? <span className="flex items-center gap-1 font-medium text-success"><IconCheck size={11} /> Cumplido{p.fecha ? ` · ${formatFechaISO(p.fecha)}` : ''}</span>
                                                : <span className="flex items-center gap-1 text-muted-foreground"><IconCircleDashed size={11} /> Pendiente</span>}
                                            {esActual && <Badge variant="default" className="px-1.5 py-0 text-[10px]">Siguiente</Badge>}
                                            {p.persona && (
                                                <span className="flex items-center gap-1 text-primary">
                                                    <IconUsers size={11} />
                                                    {p.cumplido ? 'Desde documentos de la persona' : 'De la persona (vale para todas sus competencias)'}
                                                </span>
                                            )}
                                        </p>
                                    </div>
                                    {abierto && botonAdjuntar(p, 'Adjuntar')}
                                </div>
                                {p.documentos.length > 0 && (
                                    <ul className="mt-2 flex flex-col gap-1.5">
                                        {p.documentos.map((d, k) => filaDoc(d, p.documentos, k, abierto))}
                                    </ul>
                                )}
                                {abierto && formulario(p)}
                            </div>
                        </li>
                    );
                })}
            </ol>
        );
    };

    const monitoreoPaso = (clave: 'MON35' | 'MON39') => flujo.pasos_monitoreo.find((p) => p.paso === clave);
    const mon35 = monitoreoPaso('MON35');
    const mon39 = monitoreoPaso('MON39');

    // Una reprobación reciente se puede deshacer si el ciclo nuevo todavía está vacío.
    const nuevoVacio = !ciclo || ciclo.pasos.every((p) => p.documentos.length === 0);
    const ultimoAnterior = comp.ciclos_anteriores[0];

    return (
        <div className="flex flex-col gap-4">
            <header className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                        <h3 className="text-base font-semibold text-foreground" title={comp.nombre_competencia}>{comp.nombre_competencia}</h3>
                        <div className="mt-1.5"><EstadoCompetenciaBadges comp={comp} /></div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        {accionesExtra}
                        <Button variant="outline" size="sm" onClick={descargarExpediente} disabled={descargando || bloqueado}>
                            {descargando ? <Spinner /> : <IconDownload size={14} />} Descargar expediente
                        </Button>
                    </div>
                </div>
                {enCapacitacion && ciclo && (
                    <div>
                        <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span>Capacitación (primer año) · ciclo {ciclo.numero}</span>
                            <span className="flex items-center gap-3">
                                <span className="tabular-nums">{ciclo.pasos.filter((p) => p.cumplido).length}/{ciclo.pasos.length} pasos</span>
                                {!bloqueado && (
                                    <Button variant="ghost" size="sm" className="h-7 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setCancelando(true)}>
                                        <IconPlayerStop size={14} /> Cancelar capacitación
                                    </Button>
                                )}
                            </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={ciclo.pasos.length} aria-valuenow={ciclo.pasos.filter((p) => p.cumplido).length} aria-label="Avance de la capacitación">
                            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(ciclo.pasos.filter((p) => p.cumplido).length / Math.max(1, ciclo.pasos.length)) * 100}%` }} />
                        </div>
                    </div>
                )}
                {autorizada && ciclo?.vence_monitoreo && (
                    <p className="text-xs text-muted-foreground">Próximo monitoreo anual: vence el {formatFechaISO(ciclo.vence_monitoreo)}.</p>
                )}
            </header>

            {!ciclo && !bloqueado && (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"><IconPlayerPlay size={22} /></span>
                    <div>
                        <p className="text-sm font-semibold text-foreground">
                            {comp.estado === 'REPROBADA' ? 'El ciclo anterior se cerró por reprobación' : comp.estado === 'CANCELADA' ? 'La capacitación anterior se canceló' : comp.sin_flujo ? 'Habilitada antes del flujo de documentos' : 'Todavía no se inicia la capacitación'}
                        </p>
                        <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                            Inicie la capacitación para registrar los formularios del primer año, o cargue documentos automáticamente desde Contrataciones o un PDF escaneado.
                        </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                        <Button size="sm" onClick={iniciar} disabled={iniciando || comp.activo !== 'S'}>
                            {iniciando ? <Spinner /> : <IconPlayerPlay size={14} />} Iniciar capacitación
                        </Button>
                        {onContrataciones && <Button size="sm" variant="outline" onClick={onContrataciones}><IconLink size={14} /> Desde Contrataciones</Button>}
                        {onEscaneo && <Button size="sm" variant="outline" onClick={onEscaneo}><IconScan size={14} /> Desde PDF escaneado</Button>}
                    </div>
                </div>
            )}

            {ciclo && ciclo.advertencias.length > 0 && (
                <ul className="flex flex-col gap-1 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground" aria-label="Advertencias">
                    {ciclo.advertencias.map((a, i) => (
                        <li key={i} className="flex items-start gap-1.5"><IconAlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" /> {a}</li>
                    ))}
                </ul>
            )}

            {ciclo && (
                <section className="flex flex-col gap-2" aria-label="Pasos del primer año">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {autorizada ? 'Formularios del primer año (autorizada)' : 'Formularios del primer año'}
                    </p>
                    {listaPasos(ciclo, true)}
                </section>
            )}

            {autorizada && ciclo && (
                <section className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3" aria-label="Monitoreo anual">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Monitoreo anual</p>
                        <div className="flex gap-2">
                            {mon35 && botonAdjuntar(mon35, 'Adjuntar Rhu-35')}
                            {mon39 && botonAdjuntar(mon39, 'Adjuntar Rhu-39')}
                        </div>
                    </div>
                    {ciclo.vence_monitoreo && (
                        <p className="text-xs text-muted-foreground">Vence el {formatFechaISO(ciclo.vence_monitoreo)} (un año después de la autorización o del último Rhu-39 aprobado).</p>
                    )}
                    {mon35 && formulario(mon35, 'Rhu-35')}
                    {mon39 && formulario(mon39, 'Rhu-39')}
                    {ciclo.monitoreos.length === 0 && <p className="text-xs text-muted-foreground">Aún no hay monitoreos registrados.</p>}
                    {ciclo.monitoreos.map((m) => (
                        <div key={m.numero} className="rounded-lg border border-border bg-card p-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-medium text-foreground">Monitoreo {m.numero}</p>
                                {m.rhu39
                                    ? <Badge variant={m.resultado === 'APROBADO' ? 'success' : 'destructive'}>{m.resultado ? ETIQUETA_RESULTADO[m.resultado] : 'Con Rhu-39'}</Badge>
                                    : <Badge variant="info">En curso</Badge>}
                                {m.fecha && <span className="text-[11px] text-muted-foreground">{formatFechaISO(m.fecha)}</span>}
                            </div>
                            {m.falta_rhu35 && (
                                <p className="mt-1 flex items-center gap-1 text-[11px] text-warning"><IconAlertTriangle size={12} /> Falta el Rhu-35 de este monitoreo.</p>
                            )}
                            {(m.rhu35.length > 0 || m.rhu39) && (
                                <ul className="mt-2 flex flex-col gap-1.5">
                                    {m.rhu35.length > 0 && <li className="text-[10px] font-semibold uppercase text-muted-foreground">{codigoFormulario('Rhu-35')}</li>}
                                    {m.rhu35.map((d, k) => filaDoc(d, m.rhu35, k, true))}
                                    {m.rhu39 && (
                                        <>
                                            <li className="text-[10px] font-semibold uppercase text-muted-foreground">{codigoFormulario('Rhu-39')}</li>
                                            {filaDoc(m.rhu39, [m.rhu39], 0, true)}
                                        </>
                                    )}
                                </ul>
                            )}
                        </div>
                    ))}
                </section>
            )}

            {comp.ciclos_anteriores.length > 0 && (
                <div className="rounded-lg border border-border">
                    <button
                        type="button"
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => setVerAnteriores((v) => !v)}
                        aria-expanded={verAnteriores}
                    >
                        <span className="flex items-center gap-1.5"><IconHistory size={14} /> Ciclos anteriores ({comp.ciclos_anteriores.length})</span>
                        <IconChevronDown size={14} className={cn('transition-transform', verAnteriores && 'rotate-180')} />
                    </button>
                    {verAnteriores && (
                        <div className="flex flex-col gap-3 border-t border-border p-3">
                            {comp.ciclos_anteriores.map((c) => (
                                <div key={c.id_ciclo} className="flex flex-col gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-sm font-medium text-foreground">Ciclo {c.numero}</p>
                                        <Badge variant={c.estado === 'REPROBADA' ? 'destructive' : 'outline'}>{c.estado === 'REPROBADA' ? 'Reprobada' : c.estado === 'CANCELADA' ? 'Cancelada' : c.estado === 'AUTORIZADA' ? 'Autorizada' : 'En capacitación'}</Badge>
                                        <span className="text-[11px] text-muted-foreground">
                                            {[c.fecha_inicio && `Inicio ${formatFechaISO(c.fecha_inicio)}`, c.fecha_autorizacion && `Autorizada ${formatFechaISO(c.fecha_autorizacion)}`, c.fecha_cierre && `Cierre ${formatFechaISO(c.fecha_cierre)}`].filter(Boolean).join(' · ')}
                                        </span>
                                    </div>
                                    {c.motivo_cierre && <p className="flex items-start gap-1.5 rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground"><IconRefresh size={13} className="mt-0.5 shrink-0" /> {c.motivo_cierre}</p>}
                                    {listaPasos(c, false)}
                                    {c.monitoreos.length > 0 && (
                                        <ul className="flex flex-col gap-1.5">
                                            {c.monitoreos.map((m) => (
                                                <li key={m.numero} className="rounded-md border border-border bg-card p-2 text-xs">
                                                    <p className="mb-1 font-medium text-foreground">Monitoreo {m.numero}{m.resultado ? ` · ${ETIQUETA_RESULTADO[m.resultado]}` : ''}</p>
                                                    <ul className="flex flex-col gap-1.5">
                                                        {m.rhu35.map((d, k) => filaDoc(d, m.rhu35, k, false))}
                                                        {m.rhu39 && filaDoc(
                                                            m.rhu39, [m.rhu39], 0,
                                                            // Deshacer un reinicio: el Rhu-39 reprobado del último ciclo, si el nuevo está vacío.
                                                            c.id_ciclo === ultimoAnterior?.id_ciclo && m.resultado === 'REPROBADO' && nuevoVacio,
                                                        )}
                                                    </ul>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {visor.nodo}
            {dialogo}
            {editando && (
                <EditarDocumentoDialog documento={editando} onCerrar={() => setEditando(null)} onListo={(f) => { setEditando(null); onFlujo(f); }} />
            )}
            {rellenando && formatos[rellenando.codigo] && (
                <RellenarPasoDialog
                    idMuestreador={idMuestreador}
                    nombreMuestreador={flujo.muestreador.nombre}
                    idCompetencia={comp.id_competencia}
                    nombreCompetencia={comp.nombre_competencia}
                    paso={rellenando}
                    esquema={formatos[rellenando.codigo]}
                    onCerrar={() => setRellenando(null)}
                    onListo={(f) => { setRellenando(null); onFlujo(f); }}
                />
            )}
            <Dialog open={cancelando} onOpenChange={(o) => { if (!enviandoCancelar) { setCancelando(o); if (!o) setMotivoCancelar(''); } }}>
                <DialogContent className="max-w-[520px]">
                    <DialogHeader>
                        <DialogTitle>Cancelar capacitación</DialogTitle>
                        <DialogDescription>
                            «{comp.nombre_competencia}». El ciclo queda en el historial como cancelado, con sus documentos, y se puede iniciar una capacitación nueva.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="motivo-cancelar">Motivo de la cancelación *</Label>
                        <Textarea
                            id="motivo-cancelar"
                            rows={4}
                            maxLength={400}
                            autoFocus
                            placeholder="Ej.: el muestreador dejó la empresa / se inició por error / cambió de cargo…"
                            value={motivoCancelar}
                            onChange={(e) => setMotivoCancelar(e.target.value)}
                        />
                        <p className={cn('text-[11px]', motivoCancelar.trim().length < MIN_MOTIVO ? 'text-muted-foreground' : 'text-success')}>
                            Obligatorio, al menos {MIN_MOTIVO} caracteres ({motivoCancelar.trim().length}/400). Queda registrado con su nombre y la fecha.
                        </p>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => { setCancelando(false); setMotivoCancelar(''); }} disabled={enviandoCancelar}>Volver</Button>
                        <Button variant="destructive" onClick={confirmarCancelar} disabled={enviandoCancelar || motivoCancelar.trim().length < MIN_MOTIVO}>
                            {enviandoCancelar ? <Spinner /> : <IconPlayerStop size={14} />} Cancelar capacitación
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
};
