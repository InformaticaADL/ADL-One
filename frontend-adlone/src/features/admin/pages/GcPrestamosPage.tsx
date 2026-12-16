import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    IconClockShare, IconSearch, IconX, IconArrowRight, IconArrowBackUp, IconEye, IconSettings, IconDeviceFloppy, IconAlertTriangle,
    IconInfoCircle, IconTool, IconCircleCheck, IconHourglass, IconMinus, IconPlus,
} from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useNavStore } from '../../../store/navStore';
import { BotonRecargar } from '@/components/common/BotonRecargar';
import { cn } from '@/lib/utils';
import { prestamoEquipoService as api, type PrestamoEquipo, type EstadoPrestamo, type RegistroPrestamos, type TipoEquipoPrestamo } from '../services/prestamoEquipo.service';

// Gestión de Calidad › Medio Ambiente › Equipos › Préstamos: el registro de los préstamos temporales de equipos (quién
// tenía el equipo, a quién se prestó, sedes, días, fechas, observaciones y puestas en marcha), la devolución antes del
// plazo (Área Técnica) y el máximo de días de un préstamo (Gestión de Calidad). Los préstamos se piden y se aprueban en
// Solicitudes («Préstamo temporal de equipo»).

interface Props {
    onBack: () => void;
}

type Filtro = 'activos' | 'pm' | 'finalizados' | 'todos';

const ESTADOS: Record<EstadoPrestamo, { texto: string; clase: string }> = {
    EN_PUESTA_MARCHA: { texto: 'En puesta en marcha', clase: 'border-warning/50 bg-warning/15 text-foreground' },
    EN_PRESTAMO: { texto: 'En préstamo', clase: 'border-primary/40 bg-primary/10 text-primary' },
    DEVUELTO_PM: { texto: 'Devuelto · falta puesta en marcha', clase: 'border-warning/50 bg-warning/15 text-foreground' },
    FINALIZADO: { texto: 'Finalizado', clase: 'border-border bg-muted text-muted-foreground' },
};
const ESTADO_PM: Record<string, string> = {
    POR_RELLENAR: 'Por rellenar', PENDIENTE_FIRMA: 'Pendiente de firma', APROBADA: 'Aprobada', RECHAZADA: 'Rechazada', ANULADA: 'Anulada',
};

const dmy = (t: string | null | undefined) => (t ? `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}` : '—');
const dmyHora = (t: string | null | undefined) => (t ? `${dmy(t)} ${t.slice(11, 16)}` : '—');
const plano = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const SEDES: Record<string, string> = { PM: 'Puerto Montt', VI: 'Villarrica', AY: 'Aysén', PA: 'Punta Arenas', CA: 'Castro' };
const sede = (s: string | null | undefined) => (s ? SEDES[s] || s : '—');
/** Días que faltan para el vencimiento (negativo si ya pasó). */
const diasRestantes = (vence: string) => {
    const v = new Date(vence.replace(' ', 'T'));
    return Math.ceil((v.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
};

export const GcPrestamosPage: React.FC<Props> = ({ onBack }) => {
    const { setActiveSubmodule } = useNavStore();
    const { hasPermission } = useAuth();
    const { showToast } = useToast();
    const puedeDevolver = hasPermission(['MA_A_GEST_EQUIPO', 'GC_PM_FIRMA_TECNICA', 'AI_MA_SOLICITUDES', 'GC_EQUIPOS']);
    const puedeConfigurar = hasPermission(['GC_EQUIPOS', 'GC_PM_FIRMA_CALIDAD']);

    const [datos, setDatos] = useState<RegistroPrestamos | null>(null);
    const [cargando, setCargando] = useState(true);
    const [filtro, setFiltro] = useState<Filtro>('activos');
    const [busqueda, setBusqueda] = useState('');
    const [detalle, setDetalle] = useState<PrestamoEquipo | null>(null);
    const [devolviendo, setDevolviendo] = useState<PrestamoEquipo | null>(null);
    const [configurando, setConfigurando] = useState(false);

    const cargar = useCallback(async () => {
        setCargando(true);
        try { setDatos(await api.listar()); }
        catch (e) { showToast({ type: 'error', message: mensajeError(e) || 'No se pudieron leer los préstamos' }); }
        finally { setCargando(false); }
    }, [showToast]);
    useEffect(() => { cargar(); }, [cargar]);

    const prestamos = useMemo(() => datos?.prestamos ?? [], [datos]);
    const cuenta = useMemo(() => ({
        activos: prestamos.filter((p) => p.estado === 'ACTIVO').length,
        pm: prestamos.filter((p) => p.estado_visible === 'EN_PUESTA_MARCHA' || p.estado_visible === 'DEVUELTO_PM').length,
        finalizados: prestamos.filter((p) => p.estado_visible === 'FINALIZADO').length,
        entreSedes: prestamos.filter((p) => p.entre_sedes).length,
        equipos: new Set(prestamos.map((p) => p.id_equipo)).size,
    }), [prestamos]);

    const visibles = useMemo(() => {
        const q = plano(busqueda.trim());
        return prestamos.filter((p) => {
            if (filtro === 'activos' && p.estado !== 'ACTIVO') return false;
            if (filtro === 'pm' && p.estado_visible !== 'EN_PUESTA_MARCHA' && p.estado_visible !== 'DEVUELTO_PM') return false;
            if (filtro === 'finalizados' && p.estado_visible !== 'FINALIZADO') return false;
            if (!q) return true;
            return [p.codigo_equipo, p.nombre_equipo, p.nombre_original, p.nombre_destino, String(p.id_prestamo), p.id_solicitud ? String(p.id_solicitud) : '']
                .some((t) => t && plano(t).includes(q));
        });
    }, [prestamos, filtro, busqueda]);

    const irAPuestaMarcha = () => setActiveSubmodule('gc-puesta-marcha');

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Préstamos de equipos"
                subtitle="Préstamos temporales entre muestreadores: quién tenía el equipo, a quién se prestó, por cuántos días y sus puestas en marcha."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Equipos', onClick: () => setActiveSubmodule('gc-hub-mam') }, { label: 'Préstamos' }]}
                rightSection={<BotonRecargar onRecargar={cargar} cargando={cargando} />}
            />

            {datos && !datos.disponible && (
                <p className="mb-4 flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
                    <IconInfoCircle size={16} className="shrink-0" aria-hidden /> Para usar los préstamos falta ejecutar la migración <code>add_equipo_prestamo.sql</code>.
                </p>
            )}

            {/* Resumen y máximo de días */}
            <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <Tarjeta icono={<IconClockShare size={18} />} titulo="Préstamos activos" valor={cuenta.activos} />
                <Tarjeta icono={<IconTool size={18} />} titulo="Con puesta en marcha pendiente" valor={cuenta.pm} tono={cuenta.pm ? 'aviso' : undefined} />
                <Tarjeta icono={<IconCircleCheck size={18} />} titulo="Finalizados" valor={cuenta.finalizados} />
                <Tarjeta icono={<IconHourglass size={18} />} titulo="Equipos prestados (total)" valor={cuenta.equipos} detalle={`${prestamos.length} préstamo${prestamos.length === 1 ? '' : 's'} · ${cuenta.entreSedes} entre sedes`} />
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
                    <div>
                        <span className="block text-xs text-muted-foreground">Máximo de días por tipo de equipo</span>
                        <span className="block text-sm font-semibold">{datos?.tipos?.length ?? 0} tipos · por defecto {datos?.dias_maximo ?? 5} día{(datos?.dias_maximo ?? 5) === 1 ? '' : 's'}</span>
                    </div>
                    {puedeConfigurar && datos?.disponible && (
                        <Button size="icon" variant="ghost" className="h-8 w-8" title="Máximo de días por tipo de equipo" aria-label="Máximo de días por tipo de equipo" onClick={() => setConfigurando(true)}>
                            <IconSettings size={16} />
                        </Button>
                    )}
                </div>
            </div>

            <div className="mb-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <Tabs value={filtro} onValueChange={(v) => setFiltro(v as Filtro)}>
                    <TabsList className="h-auto flex-wrap justify-start">
                        <TabsTrigger value="activos">Activos <Badge variant="outline" className="ml-1.5">{cuenta.activos}</Badge></TabsTrigger>
                        <TabsTrigger value="pm">Puesta en marcha pendiente <Badge variant="outline" className="ml-1.5">{cuenta.pm}</Badge></TabsTrigger>
                        <TabsTrigger value="finalizados">Finalizados <Badge variant="outline" className="ml-1.5">{cuenta.finalizados}</Badge></TabsTrigger>
                        <TabsTrigger value="todos">Todos <Badge variant="outline" className="ml-1.5">{prestamos.length}</Badge></TabsTrigger>
                    </TabsList>
                </Tabs>
                <div className="relative md:w-72">
                    <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Equipo, muestreador o N°" aria-label="Buscar préstamos" className="pl-8 pr-8" />
                    {busqueda && (
                        <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><IconX size={14} /></button>
                    )}
                </div>
            </div>

            {!cargando && visibles.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                    {busqueda ? <>Ningún préstamo coincide con «{busqueda}».</> : filtro === 'activos' ? 'No hay préstamos activos. Se piden en Solicitudes con «Préstamo temporal de equipo».' : 'No hay préstamos en esta lista.'}
                </p>
            ) : (
                <>
                    {/* Celular */}
                    <div className="flex flex-col gap-2 md:hidden">
                        {visibles.map((p) => (
                            <div key={p.id_prestamo} className="rounded-xl border border-border bg-card p-3">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <p className="font-semibold">{p.codigo_equipo}</p>
                                        <p className="truncate text-xs text-muted-foreground">{p.nombre_equipo}</p>
                                    </div>
                                    <EstadoBadge p={p} />
                                </div>
                                <p className="mt-2 flex flex-wrap items-center gap-1 text-sm">{p.nombre_original || '—'} <IconArrowRight size={13} aria-hidden /> <strong>{p.nombre_destino}</strong></p>
                                <p className="text-xs text-muted-foreground">{p.dias} día{p.dias === 1 ? '' : 's'} · {plazo(p)}</p>
                                <div className="mt-2 flex justify-end gap-1">
                                    <Button size="sm" variant="outline" onClick={() => setDetalle(p)}><IconEye size={14} /> Detalle</Button>
                                    {puedeDevolver && p.estado === 'ACTIVO' && <Button size="sm" variant="outline" onClick={() => setDevolviendo(p)}><IconArrowBackUp size={14} /> Devolver</Button>}
                                </div>
                            </div>
                        ))}
                    </div>
                    {/* Escritorio */}
                    <div className="hidden overflow-hidden rounded-xl border border-border md:block">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-14">N°</TableHead>
                                    <TableHead>Equipo</TableHead>
                                    <TableHead>Encargado original → Prestado a</TableHead>
                                    <TableHead>Sedes</TableHead>
                                    <TableHead>Plazo</TableHead>
                                    <TableHead>Puesta en marcha</TableHead>
                                    <TableHead>Estado</TableHead>
                                    <TableHead className="w-24 text-right">Acciones</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {visibles.map((p) => (
                                    <TableRow key={p.id_prestamo} className="align-top">
                                        <TableCell className="font-semibold">{p.id_prestamo}</TableCell>
                                        <TableCell>
                                            <p className="whitespace-nowrap font-medium">{p.codigo_equipo}</p>
                                            <p className="max-w-[220px] truncate text-xs text-muted-foreground" title={p.nombre_equipo ?? ''}>{p.nombre_equipo}</p>
                                        </TableCell>
                                        <TableCell>
                                            <p className="flex flex-wrap items-center gap-1 text-sm">{p.nombre_original || '—'} <IconArrowRight size={13} className="text-muted-foreground" aria-hidden /> <strong>{p.nombre_destino}</strong></p>
                                            {p.motivo && <p className="max-w-[280px] truncate text-xs text-muted-foreground" title={p.motivo}>{p.motivo}</p>}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-sm">
                                            {sede(p.sede_equipo)} → {sede(p.sede_destino)}
                                            {p.entre_sedes && <Badge variant="outline" className="ml-1.5 border-warning/60">entre sedes</Badge>}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-sm">
                                            {p.dias} día{p.dias === 1 ? '' : 's'}
                                            <p className="text-xs text-muted-foreground">{plazo(p)}</p>
                                        </TableCell>
                                        <TableCell className="text-xs">
                                            {!p.entre_sedes ? <span className="text-muted-foreground">No requiere</span> : (
                                                <div className="flex flex-col gap-0.5">
                                                    <span>Al prestar: <strong>{p.estado_pm_inicio ? ESTADO_PM[p.estado_pm_inicio] ?? p.estado_pm_inicio : '—'}</strong></span>
                                                    {p.estado === 'DEVUELTO' && <span>Al devolver: <strong>{p.estado_pm_devolucion ? ESTADO_PM[p.estado_pm_devolucion] ?? p.estado_pm_devolucion : '—'}</strong></span>}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell><EstadoBadge p={p} /></TableCell>
                                        <TableCell>
                                            <div className="flex justify-end gap-0.5">
                                                <Button size="icon" variant="ghost" className="h-8 w-8" title="Ver todo el detalle" aria-label={`Ver el préstamo ${p.id_prestamo}`} onClick={() => setDetalle(p)}><IconEye size={15} /></Button>
                                                {puedeDevolver && p.estado === 'ACTIVO' && (
                                                    <Button size="icon" variant="ghost" className="h-8 w-8" title="Devolver antes del plazo" aria-label={`Devolver el préstamo ${p.id_prestamo}`} onClick={() => setDevolviendo(p)}><IconArrowBackUp size={15} /></Button>
                                                )}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </>
            )}

            {detalle && <DetalleDialog p={detalle} onCerrar={() => setDetalle(null)} onPuestaMarcha={irAPuestaMarcha}
                onDevolver={puedeDevolver && detalle.estado === 'ACTIVO' ? () => { setDevolviendo(detalle); setDetalle(null); } : undefined} />}
            {devolviendo && <DevolverDialog p={devolviendo} onCerrar={() => setDevolviendo(null)}
                onListo={() => { setDevolviendo(null); showToast({ type: 'success', message: `Préstamo ${devolviendo.id_prestamo} devuelto: el equipo vuelve a ${devolviendo.nombre_original || 'su encargado'}` }); cargar(); }} />}
            {configurando && datos && <TiposDialog tipos={datos.tipos ?? []} porDefecto={datos.dias_maximo} onCerrar={() => setConfigurando(false)}
                onListo={() => { setConfigurando(false); showToast({ type: 'success', message: 'Máximos de días guardados' }); cargar(); }} />}
        </div>
    );
};

/** «hasta el 18/12/2026 (quedan 2 días)» o «devuelto el …». */
const plazo = (p: PrestamoEquipo) => {
    if (p.estado === 'DEVUELTO') return `${dmy(p.fecha_inicio)} al ${dmy(p.fecha_devolucion)}${p.tipo_devolucion === 'AUTOMATICA' ? ' (al vencer)' : ' (antes del plazo)'}`;
    const d = diasRestantes(p.fecha_vencimiento);
    return `hasta el ${dmyHora(p.fecha_vencimiento)}${d > 0 ? ` · queda${d === 1 ? '' : 'n'} ${d} día${d === 1 ? '' : 's'}` : ' · vence hoy'}`;
};

const EstadoBadge: React.FC<{ p: PrestamoEquipo }> = ({ p }) => {
    const e = ESTADOS[p.estado_visible];
    return <span className={`inline-flex whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${e.clase}`}>{e.texto}</span>;
};

const Tarjeta: React.FC<{ icono: React.ReactNode; titulo: string; valor: number; detalle?: string; tono?: 'aviso' }> = ({ icono, titulo, valor, detalle, tono }) => (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
        <span className={tono === 'aviso' ? 'text-warning' : 'text-primary'}>{icono}</span>
        <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">{titulo}</span>
            <span className="block text-sm font-semibold">{valor}</span>
            {detalle && <span className="block truncate text-[11px] text-muted-foreground">{detalle}</span>}
        </span>
    </div>
);

const Dato: React.FC<{ etiqueta: string; children: React.ReactNode; ancho?: boolean }> = ({ etiqueta, children, ancho }) => (
    <div className={ancho ? 'sm:col-span-2' : undefined}>
        <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
        <dd className="text-sm">{children}</dd>
    </div>
);

/** Todo el detalle de un préstamo. */
const DetalleDialog: React.FC<{ p: PrestamoEquipo; onCerrar: () => void; onPuestaMarcha: () => void; onDevolver?: () => void }> = ({ p, onCerrar, onPuestaMarcha, onDevolver }) => (
    <Dialog open onOpenChange={(o) => { if (!o) onCerrar(); }}>
        <DialogContent className="shadcn-scope max-h-[92vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">Préstamo N° {p.id_prestamo} · {p.codigo_equipo} <EstadoBadge p={p} /></DialogTitle>
                <DialogDescription>{p.nombre_equipo}{p.id_solicitud ? ` · solicitud #${p.id_solicitud}` : ''}</DialogDescription>
            </DialogHeader>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <Dato etiqueta="Encargado original">{p.nombre_original || '—'} <span className="text-muted-foreground">({sede(p.sede_original)})</span></Dato>
                <Dato etiqueta="Prestado a">{p.nombre_destino} <span className="text-muted-foreground">({sede(p.sede_destino)})</span></Dato>
                <Dato etiqueta="Sede del equipo">{sede(p.sede_equipo)}{p.entre_sedes ? ' · préstamo entre sedes' : ' · misma sede'}</Dato>
                <Dato etiqueta="Estado del equipo">{p.estado_equipo_actual || '—'} <span className="text-muted-foreground">(antes del préstamo: {p.estado_equipo_previo || '—'})</span></Dato>
                <Dato etiqueta="Días de préstamo">{p.dias} día{p.dias === 1 ? '' : 's'}</Dato>
                <Dato etiqueta="Desde / vence">{dmyHora(p.fecha_inicio)} → {dmyHora(p.fecha_vencimiento)}</Dato>
                <Dato etiqueta="Pedido por">{p.solicitado_por || '—'}</Dato>
                <Dato etiqueta="Aprobado por (Gestión de Calidad)">{p.aprobado_por || '—'}</Dato>
                <Dato etiqueta="Motivo" ancho>{p.motivo || '—'}</Dato>
                {p.observacion_aprobacion && <Dato etiqueta="Observación al aprobar" ancho>{p.observacion_aprobacion}</Dato>}
            </dl>

            <section className="rounded-lg border border-border p-3">
                <h4 className="mb-2 text-sm font-semibold">Puestas en marcha</h4>
                {!p.entre_sedes ? <p className="text-sm text-muted-foreground">No requiere: el equipo y el muestreador son de la misma sede.</p> : (
                    <ul className="flex flex-col gap-1.5 text-sm">
                        <li>Al prestar ({p.nombre_destino}): <strong>{p.estado_pm_inicio ? ESTADO_PM[p.estado_pm_inicio] ?? p.estado_pm_inicio : '—'}</strong>{p.id_pm_inicio ? ` · N° ${p.id_pm_inicio}` : ''}</li>
                        <li>Al devolver ({p.nombre_original || 'encargado original'}): <strong>{p.estado === 'ACTIVO' ? 'cuando se devuelva' : (p.estado_pm_devolucion ? ESTADO_PM[p.estado_pm_devolucion] ?? p.estado_pm_devolucion : '—')}</strong>{p.id_pm_devolucion ? ` · N° ${p.id_pm_devolucion}` : ''}</li>
                    </ul>
                )}
                {p.entre_sedes && <Button size="sm" variant="link" className="mt-1 h-auto p-0" onClick={onPuestaMarcha}>Ir a Puesta en Marcha</Button>}
            </section>

            {p.estado === 'DEVUELTO' && (
                <section className="rounded-lg border border-border p-3">
                    <h4 className="mb-2 text-sm font-semibold">Devolución</h4>
                    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                        <Dato etiqueta="Fecha">{dmyHora(p.fecha_devolucion)}</Dato>
                        <Dato etiqueta="Cómo">{p.tipo_devolucion === 'AUTOMATICA' ? 'Automática, al cumplirse el plazo' : `Antes del plazo${p.devuelto_por ? `, por ${p.devuelto_por}` : ''}`}</Dato>
                        {p.observacion_devolucion && <Dato etiqueta="Observación" ancho>{p.observacion_devolucion}</Dato>}
                    </dl>
                </section>
            )}

            <div className="flex justify-end gap-2">
                {onDevolver && <Button variant="outline" onClick={onDevolver}><IconArrowBackUp size={15} /> Devolver ahora</Button>}
                <Button onClick={onCerrar}>Cerrar</Button>
            </div>
        </DialogContent>
    </Dialog>
);

/** Área Técnica devuelve el equipo antes del plazo (observación obligatoria). */
const DevolverDialog: React.FC<{ p: PrestamoEquipo; onCerrar: () => void; onListo: () => void }> = ({ p, onCerrar, onListo }) => {
    const [obs, setObs] = useState('');
    const [enviando, setEnviando] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const enviar = async () => {
        setEnviando(true);
        setErrorMsg(null);
        try { await api.devolver(p.id_prestamo, obs.trim()); onListo(); }
        catch (e) { setErrorMsg(mensajeError(e) || 'No se pudo devolver el equipo.'); }
        finally { setEnviando(false); }
    };
    return (
        <Dialog open onOpenChange={(o) => { if (!o && !enviando) onCerrar(); }}>
            <DialogContent className="shadcn-scope sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Devolver {p.codigo_equipo}</DialogTitle>
                    <DialogDescription>
                        El equipo vuelve a {p.nombre_original || 'su encargado original'} y deja de aparecerle a {p.nombre_destino}.
                        {p.entre_sedes ? ` Como fue entre sedes, queda Fuera de Servicio hasta que ${p.nombre_original || 'su encargado'} haga la puesta en marcha.` : ''}
                    </DialogDescription>
                </DialogHeader>
                <label className="flex flex-col gap-1 text-sm font-medium">
                    Observación
                    <Textarea rows={3} maxLength={1000} value={obs} autoFocus onChange={(e) => setObs(e.target.value)} placeholder="Ej.: se terminó el muestreo antes de lo previsto." />
                </label>
                {errorMsg && (
                    <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
                        <IconAlertTriangle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden /> {errorMsg}
                    </p>
                )}
                <div className="flex justify-end gap-2">
                    <Button variant="outline" disabled={enviando} onClick={onCerrar}>Cancelar</Button>
                    <Button disabled={enviando || obs.trim().length < 3} onClick={enviar}><IconArrowBackUp size={15} /> {enviando ? 'Devolviendo…' : 'Devolver'}</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
};

/** Máximo de días por tipo de equipo: buscador, ajuste con + y −, y las filas que cambian quedan marcadas. */
const TiposDialog: React.FC<{ tipos: TipoEquipoPrestamo[]; porDefecto: number; onCerrar: () => void; onListo: () => void }> = ({ tipos, porDefecto, onCerrar, onListo }) => {
    const [valores, setValores] = useState<Record<string, string>>(() => Object.fromEntries(tipos.map((t) => [t.tipo, String(t.dias_maximo)])));
    const [busqueda, setBusqueda] = useState('');
    const [guardando, setGuardando] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const nombre = (tipo: string) => tipo.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    const dias = (tipo: string) => Number(valores[tipo]);
    const valido = (tipo: string) => Number.isInteger(dias(tipo)) && dias(tipo) >= 1 && dias(tipo) <= 60;
    const cambios = tipos.filter((t) => dias(t.tipo) !== t.dias_maximo);
    const todoValido = cambios.every((t) => valido(t.tipo));
    const ajustar = (tipo: string, n: number) => setValores((v) => ({ ...v, [tipo]: String(Math.min(60, Math.max(1, n))) }));
    const q = busqueda.trim().toLowerCase();
    const visibles = q ? tipos.filter((t) => t.tipo.toLowerCase().includes(q) || t.prefijos.some((p) => p.toLowerCase().includes(q))) : tipos;
    const propios = tipos.filter((t) => t.propio).length;

    const guardar = async () => {
        setGuardando(true);
        setErrorMsg(null);
        try {
            for (const t of cambios) await api.guardarDiasMaximo(t.tipo, dias(t.tipo));
            onListo();
        } catch (e) {
            setErrorMsg(mensajeError(e) || 'No se pudo guardar. Algunos tipos pueden haber quedado sin cambiar.');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !guardando) onCerrar(); }}>
            <DialogContent className="shadcn-scope flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
                <DialogHeader className="border-b border-border px-5 pb-4 pt-5">
                    <DialogTitle>Máximo de días por tipo de equipo</DialogTitle>
                    <DialogDescription>Cada tipo tiene su propio máximo para los préstamos temporales. Los préstamos ya aprobados mantienen sus días.</DialogDescription>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-muted px-2.5 py-1">{tipos.length} tipos</span>
                        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-primary">{propios} con máximo propio</span>
                        <span className="rounded-full bg-muted px-2.5 py-1">Por defecto: {porDefecto} día{porDefecto === 1 ? '' : 's'}</span>
                    </div>
                    <div className="relative mt-3">
                        <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                        <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por tipo o código (ej. MPA, PHP)" aria-label="Buscar por tipo o código" className="pl-8" />
                    </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
                    <div className="mb-2 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        <span>Tipo de equipo</span>
                        <span>Días máximos</span>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        {visibles.map((t) => {
                            const cambiado = dias(t.tipo) !== t.dias_maximo;
                            return (
                                <div key={t.tipo} className={cn('flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors',
                                    cambiado ? 'border-primary/50 bg-primary/5' : 'border-border')}>
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">{nombre(t.tipo)}</p>
                                        {t.prefijos.length > 0 && (
                                            <div className="mt-0.5 flex flex-wrap gap-1">
                                                {t.prefijos.slice(0, 6).map((p) => (
                                                    <span key={p} className="rounded bg-muted px-1.5 py-px font-mono text-[10px] text-muted-foreground">{p}</span>
                                                ))}
                                                {t.prefijos.length > 6 && <span className="text-[10px] text-muted-foreground">+{t.prefijos.length - 6}</span>}
                                            </div>
                                        )}
                                        <p className="text-xs text-muted-foreground">
                                            {t.equipos} equipo{t.equipos === 1 ? '' : 's'} · {t.propio ? 'máximo propio' : `por defecto (${porDefecto})`}
                                            {cambiado && <span className="ml-1.5 font-medium text-primary">· sin guardar</span>}
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1">
                                        <Button size="icon" variant="outline" className="h-8 w-8" aria-label={`Restar un día a ${nombre(t.tipo)}`}
                                            disabled={guardando || dias(t.tipo) <= 1} onClick={() => ajustar(t.tipo, dias(t.tipo) - 1)}>
                                            <IconMinus size={14} />
                                        </Button>
                                        <Input type="number" inputMode="numeric" min={1} max={60} aria-label={`Días máximos para ${nombre(t.tipo)}`}
                                            aria-invalid={!valido(t.tipo)} value={valores[t.tipo] ?? ''} disabled={guardando}
                                            onChange={(e) => setValores((v) => ({ ...v, [t.tipo]: e.target.value }))}
                                            className="h-8 w-16 text-center tabular-nums" />
                                        <Button size="icon" variant="outline" className="h-8 w-8" aria-label={`Sumar un día a ${nombre(t.tipo)}`}
                                            disabled={guardando || dias(t.tipo) >= 60} onClick={() => ajustar(t.tipo, dias(t.tipo) + 1)}>
                                            <IconPlus size={14} />
                                        </Button>
                                    </div>
                                </div>
                            );
                        })}
                        {visibles.length === 0 && (
                            <p className="py-8 text-center text-sm text-muted-foreground">
                                {tipos.length === 0 ? 'No hay tipos de equipo para configurar.' : `Ningún tipo coincide con «${busqueda}».`}
                            </p>
                        )}
                    </div>
                </div>

                {errorMsg && <p role="alert" className="mx-5 mb-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{errorMsg}</p>}
                <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
                    <span className="text-xs text-muted-foreground">
                        {cambios.length ? `${cambios.length} cambio${cambios.length === 1 ? '' : 's'} sin guardar` : 'Sin cambios pendientes'}
                    </span>
                    <div className="flex gap-2">
                        <Button variant="outline" disabled={guardando} onClick={onCerrar}>Cancelar</Button>
                        <Button disabled={!todoValido || guardando || cambios.length === 0} onClick={guardar}>
                            <IconDeviceFloppy size={15} /> {guardando ? 'Guardando…' : 'Guardar cambios'}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
};

export default GcPrestamosPage;
