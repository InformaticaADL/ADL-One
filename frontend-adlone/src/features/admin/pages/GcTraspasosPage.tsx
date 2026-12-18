import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IconArrowsExchange, IconSearch, IconFileTypePdf, IconCircleCheck, IconClock, IconBan } from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { BotonRecargar } from '../../../components/common/BotonRecargar';
import { SeccionRecargable } from '../../../components/common/SeccionRecargable';
import { useRecargaSeccion, filaAnimada } from '../../../components/common/useRecargaSeccion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Combobox } from '@/components/ui/combobox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatearFecha } from '@/lib/fechas';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '../../../contexts/ToastContext';
import { useNavStore } from '../../../store/navStore';
import PdfViewerModal from '../../facturacion/components/PdfViewerModal';
import { FichasEquipoDialog } from '../components/FichasEquipoDialog';
import { BotonFormatoFicha } from '../components/BotonFormatoFicha';
import { equipoService } from '../services/equipo.service';
import { fichaFirmaService, type TraspasoEquipo } from '../services/fichaFirma.service';
import type { Equipo } from '../services/equipo.service';

// Gestión de Calidad Medio Ambiente > Traspaso de Equipos. Cada traspaso termina en una ficha de entrega (OI-FoGe-36) que firman quien recibe,
// el responsable de entrega y el responsable de área. Completado = firmaron todos; En proceso = faltan firmas.
// «Nuevo traspaso» busca el equipo y abre su ficha de entrega (con la pregunta de la puesta en marcha al enviarla).

type Filtro = '' | 'PENDIENTE' | 'COMPLETA' | 'CANCELADA';
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const NOMBRE_ROL = { RECIBE: 'Recibe', ENTREGA: 'Entrega', RESPONSABLE_AREA: 'Área' } as const;

const EstadoTraspaso: React.FC<{ t: TraspasoEquipo }> = ({ t }) => {
    if (t.estado === 'COMPLETA') return <Badge variant="success" className="gap-1"><IconCircleCheck size={12} /> Completado</Badge>;
    if (t.estado === 'CANCELADA') return <Badge variant="destructive" className="gap-1"><IconBan size={12} /> Cancelado</Badge>;
    // El equipo no se usa hasta que firmen quien lo recibe y el responsable de entrega (el de área no lo bloquea).
    const firmoEntrega = t.firmantes.some((f) => f.rol === 'ENTREGA' && f.estado === 'FIRMADA');
    const sinUso = !t.recibe_firmo || !firmoEntrega;
    return (
        <span className="inline-flex flex-col items-start gap-1">
            <Badge variant="warning" className="gap-1"><IconClock size={12} /> En proceso</Badge>
            {sinUso && (
                <span className="text-[11px] leading-tight text-destructive" title="Vuelve a estar habilitado cuando firmen quien recibe y el responsable de entrega">
                    Equipo fuera de servicio hasta la firma de {[!t.recibe_firmo && 'quien recibe', !firmoEntrega && 'entrega'].filter(Boolean).join(' y ')}
                </span>
            )}
        </span>
    );
};

/** Las tres firmas de la ficha: quien recibe (la pone junto al responsable de entrega), entrega y área. */
const Firmas: React.FC<{ t: TraspasoEquipo }> = ({ t }) => {
    const lista = [
        { clave: 'recibe', rol: 'Recibe', nombre: t.recibe || '—', firmada: t.recibe_firmo || t.estado === 'COMPLETA' },
        ...t.firmantes.map((f) => ({ clave: `${f.rol}`, rol: NOMBRE_ROL[f.rol], nombre: f.nombre, firmada: f.estado === 'FIRMADA' })),
    ];
    return (
        <div className="flex flex-col gap-0.5">
            {lista.map((f) => (
                <span key={f.clave} className="flex items-center gap-1.5 text-xs">
                    {f.firmada
                        ? <IconCircleCheck size={13} className="shrink-0 text-emerald-600" />
                        : <IconClock size={13} className="shrink-0 text-amber-500" />}
                    <span className="text-muted-foreground">{f.rol}:</span>
                    <span className="truncate">{f.nombre}</span>
                </span>
            ))}
        </div>
    );
};

export const GcTraspasosPage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
    const { showToast } = useToast();
    const { setActiveSubmodule } = useNavStore();
    const [filas, setFilas] = useState<TraspasoEquipo[]>([]);
    const [cargando, setCargando] = useState(true);
    const [busqueda, setBusqueda] = useState('');
    const [filtro, setFiltro] = useState<Filtro>('');
    const [pdf, setPdf] = useState<{ url: string; titulo: string } | null>(null);
    // Nuevo traspaso: primero se elige el equipo; luego se abre su ficha de entrega.
    const [eligiendo, setEligiendo] = useState(false);
    const [ficha, setFicha] = useState<Equipo | null>(null);
    // Anular un traspaso en proceso (equivocación), con observación obligatoria.
    const [anulando, setAnulando] = useState<TraspasoEquipo | null>(null);
    const [obsAnular, setObsAnular] = useState('');
    const [anulandoOcupado, setAnulandoOcupado] = useState(false);

    // → true si leyó los traspasos (el botón «Actualizar» muestra «Actualizado» solo entonces).
    const cargar = useCallback(async () => {
        try {
            setFilas(await fichaFirmaService.traspasos());
            return true;
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudieron leer los traspasos' });
            return false;
        } finally {
            setCargando(false);
        }
    }, [showToast]);
    // «Actualizar» recarga solo esta tabla: se atenúa con una barra arriba y las filas vuelven a entrar animadas.
    const { recargando, version, recargar } = useRecargaSeccion(cargar);
    useEffect(() => { cargar(); }, [cargar]);

    const conteo = useMemo(() => ({
        '': filas.length,
        PENDIENTE: filas.filter((f) => f.estado === 'PENDIENTE').length,
        COMPLETA: filas.filter((f) => f.estado === 'COMPLETA').length,
        CANCELADA: filas.filter((f) => f.estado === 'CANCELADA').length,
    }), [filas]);

    const visibles = useMemo(() => {
        const q = busqueda.trim().toLowerCase();
        return filas.filter((f) => {
            if (filtro && f.estado !== filtro) return false;
            if (!q) return true;
            return [f.codigo_equipo, f.nombre_equipo, f.recibe, f.nombre_crea, f.sede, ...f.firmantes.map((x) => x.nombre)]
                .some((v) => String(v || '').toLowerCase().includes(q));
        });
    }, [filas, busqueda, filtro]);

    const confirmarAnular = async () => {
        if (!anulando || obsAnular.trim().length < 3) return;
        setAnulandoOcupado(true);
        try {
            await fichaFirmaService.anularTraspaso(anulando.id_ficha_firma, obsAnular.trim());
            showToast({ type: 'success', message: `Traspaso de ${anulando.codigo_equipo || 'el equipo'} anulado` });
            setAnulando(null);
            setObsAnular('');
            cargar();
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo anular el traspaso' });
        } finally {
            setAnulandoOcupado(false);
        }
    };

    const verPdf = async (t: TraspasoEquipo) => {
        try {
            setPdf({ url: await fichaFirmaService.traspasoPdfUrl(t.id_ficha_firma), titulo: `OI-FoGe-36 ${t.codigo_equipo ?? ''}` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo generar la ficha' });
        }
    };

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Traspaso de Equipos"
                subtitle="Fichas de entrega (OI-FoGe-36) de cada traspaso, con el estado de sus firmas."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Medio Ambiente' }, { label: 'Equipos', onClick: () => setActiveSubmodule('gc-hub-mam') }, { label: 'Traspaso de Equipos' }]}
                rightSection={(
                    <div className="flex flex-wrap items-center gap-2">
                        <BotonRecargar onRecargar={recargar} cargando={cargando} />
                        <BotonFormatoFicha codigos={['OI-FoGe-36']} />
                        <Button onClick={() => setEligiendo(true)}><IconArrowsExchange size={16} /> Nuevo traspaso</Button>
                    </div>
                )}
            />

            <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center">
                <div className="relative min-w-0 flex-1">
                    <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-8" placeholder="Buscar por código o nombre del equipo, quien recibe o quien firma…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                </div>
                <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0 md:pb-0">
                    {([['', 'Todos'], ['PENDIENTE', 'En proceso'], ['COMPLETA', 'Completados'], ['CANCELADA', 'Cancelados']] as [Filtro, string][]).map(([v, l]) => (
                        <button
                            key={v || 'todos'}
                            type="button"
                            onClick={() => setFiltro(v)}
                            className={cn('shrink-0 rounded-full border px-3 py-1 text-xs transition-colors',
                                filtro === v ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted')}
                        >
                            {l} <span className="opacity-70">({conteo[v]})</span>
                        </button>
                    ))}
                </div>
            </div>

            <SeccionRecargable recargando={recargando} className="overflow-x-auto rounded-xl border border-border bg-card">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Equipo</TableHead>
                            <TableHead>Recibe</TableHead>
                            <TableHead>Firmas</TableHead>
                            <TableHead>Fecha de entrega</TableHead>
                            <TableHead>Estado</TableHead>
                            <TableHead className="text-right">Ficha</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody key={version}>
                        {cargando && !filas.length ? (
                            <TableRow><TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">Cargando…</TableCell></TableRow>
                        ) : !visibles.length ? (
                            <TableRow><TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                                {filas.length ? 'Ningún traspaso coincide con la búsqueda.' : 'Todavía no hay traspasos enviados a firmar.'}
                            </TableCell></TableRow>
                        ) : visibles.map((t, i) => (
                            <TableRow key={t.id_ficha_firma} className={filaAnimada(i).className} style={filaAnimada(i).style}>
                                <TableCell className="min-w-[180px]">
                                    <div className="font-mono text-xs font-semibold">{t.codigo_equipo || 'Sin código'}</div>
                                    <div className="text-xs text-muted-foreground">{t.nombre_equipo}{t.sede ? ` · ${t.sede}` : ''}</div>
                                </TableCell>
                                <TableCell className="min-w-[140px] text-sm">{t.recibe || '—'}</TableCell>
                                <TableCell className="min-w-[200px]"><Firmas t={t} /></TableCell>
                                <TableCell className="whitespace-nowrap text-sm">
                                    {formatearFecha(t.fecha_entrega || t.fecha_creacion)}
                                    {t.nombre_crea && <div className="text-[11px] text-muted-foreground">Envió: {t.nombre_crea}</div>}
                                </TableCell>
                                <TableCell className="min-w-[120px]">
                                    <EstadoTraspaso t={t} />
                                    {t.estado === 'COMPLETA' && t.fecha_completa && <div className="mt-0.5 text-[11px] text-muted-foreground">{formatearFecha(t.fecha_completa)}</div>}
                                    {t.estado === 'CANCELADA' && t.motivo_cancelacion && <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{t.motivo_cancelacion}</div>}
                                </TableCell>
                                <TableCell className="text-right">
                                    <div className="flex justify-end gap-1.5">
                                        <Button variant="outline" size="sm" onClick={() => verPdf(t)}><IconFileTypePdf size={15} /> Ver</Button>
                                        {t.estado === 'PENDIENTE' && (
                                            <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10" title="Anular este traspaso"
                                                onClick={() => { setAnulando(t); setObsAnular(''); }}>
                                                <IconBan size={15} /> Anular
                                            </Button>
                                        )}
                                    </div>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </SeccionRecargable>

            {eligiendo && (
                <ElegirEquipoDialog
                    onClose={() => setEligiendo(false)}
                    onElegido={(e) => { setEligiendo(false); setFicha(e); }}
                />
            )}
            <FichasEquipoDialog
                tipo={ficha ? 'entrega' : null}
                idEquipo={ficha?.id_equipo}
                equipo={ficha}
                desdeTraspaso
                onClose={() => { setFicha(null); cargar(); }}
            />
            <Dialog open={!!anulando} onOpenChange={(o) => { if (!o && !anulandoOcupado) setAnulando(null); }}>
                <DialogContent className="shadcn-scope max-w-md">
                    <DialogHeader>
                        <DialogTitle>Anular traspaso · {anulando?.codigo_equipo}</DialogTitle>
                        <DialogDescription>
                            La ficha de entrega deja de estar en firma y queda como «Cancelado» con su observación. Se avisa a quienes faltaban por firmar.
                        </DialogDescription>
                    </DialogHeader>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                        Observación de la anulación *
                        <Textarea rows={3} maxLength={250} autoFocus value={obsAnular} placeholder="Ej.: se eligió el equipo equivocado" onChange={(e) => setObsAnular(e.target.value)} />
                    </label>
                    <DialogFooter>
                        <Button variant="outline" disabled={anulandoOcupado} onClick={() => setAnulando(null)}>Cancelar</Button>
                        <Button variant="destructive" disabled={obsAnular.trim().length < 3 || anulandoOcupado} onClick={confirmarAnular}>
                            <IconBan size={15} /> {anulandoOcupado ? 'Anulando…' : 'Anular traspaso'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <PdfViewerModal open={!!pdf} onClose={() => { if (pdf) URL.revokeObjectURL(pdf.url); setPdf(null); }} url={pdf?.url ?? null} title={pdf?.titulo} />
        </div>
    );
};

/** Buscador de equipos del inventario (sin los dados de baja) para iniciar un traspaso. */
const ElegirEquipoDialog: React.FC<{ onClose: () => void; onElegido: (e: Equipo) => void }> = ({ onClose, onElegido }) => {
    const { showToast } = useToast();
    const [equipos, setEquipos] = useState<Equipo[]>([]);
    const [cargando, setCargando] = useState(true);
    const [id, setId] = useState('');
    const [abriendo, setAbriendo] = useState(false);

    useEffect(() => {
        let vigente = true;
        equipoService.getEquipos({ page: 1, limit: 5000 })
            .then((r) => { if (vigente) setEquipos(((r.data || []) as Equipo[]).filter((e) => !/baja/i.test(String(e.estado_equipo || '')))); })
            .catch(() => { if (vigente) setEquipos([]); })
            .finally(() => { if (vigente) setCargando(false); });
        return () => { vigente = false; };
    }, []);

    const opciones = useMemo(() => equipos.map((e) => ({
        value: String(e.id_equipo),
        label: `${e.codigo} · ${e.nombre}${e.nombre_asignado ? ` · ${e.nombre_asignado}` : ''}`,
    })), [equipos]);
    const elegido = equipos.find((e) => String(e.id_equipo) === id);

    const continuar = async () => {
        if (!id) return;
        setAbriendo(true);
        try {
            // Datos completos del equipo para llenar la ficha de entrega.
            const r = await equipoService.getEquipoById(Number(id));
            onElegido((r?.data || elegido) as Equipo);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo leer el equipo' });
        } finally {
            setAbriendo(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !abriendo) onClose(); }}>
            <DialogContent className="max-w-lg grid-cols-[minmax(0,1fr)] gap-4">
                <DialogHeader>
                    <DialogTitle>Nuevo traspaso</DialogTitle>
                    <DialogDescription>Busque el equipo por código, nombre o responsable actual. Se abre su ficha de entrega para elegir quién lo recibe y enviarla a firmar.</DialogDescription>
                </DialogHeader>
                <Combobox
                    options={opciones}
                    value={id}
                    onValueChange={setId}
                    placeholder={cargando ? 'Cargando equipos…' : 'Seleccione el equipo…'}
                    searchPlaceholder="Buscar equipo…"
                    emptyText="Ningún equipo coincide."
                    disabled={cargando}
                    wrapOptions
                />
                {elegido && (
                    <dl className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm sm:grid-cols-2">
                        <div><dt className="text-[11px] text-muted-foreground">Equipo</dt><dd className="font-medium">{elegido.codigo} · {elegido.nombre}</dd></div>
                        <div><dt className="text-[11px] text-muted-foreground">Responsable actual</dt><dd>{elegido.nombre_asignado || '—'}</dd></div>
                        <div><dt className="text-[11px] text-muted-foreground">Ubicación</dt><dd>{elegido.ubicacion || '—'}</dd></div>
                        <div><dt className="text-[11px] text-muted-foreground">Estado</dt><dd>{elegido.estado_equipo || '—'}</dd></div>
                    </dl>
                )}
                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onClose} disabled={abriendo}>Cancelar</Button>
                    <Button onClick={continuar} disabled={!id || abriendo}><IconArrowsExchange size={16} /> {abriendo ? 'Abriendo…' : 'Abrir ficha de entrega'}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

export default GcTraspasosPage;
