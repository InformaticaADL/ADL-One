import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatearFechaHoraCorta } from '@/lib/fechas';
import { IconPlus, IconSearch, IconFileTypePdf, IconPaperclip, IconTrash, IconDownload, IconBan, IconCircleCheck, IconEdit, IconSend, IconDeviceMobile, IconArrowBackUp, IconX, IconHistory, IconPlayerPlay, IconUser, IconCalendarEvent, IconMapPin, IconSignature, IconCheck, IconClipboardList, IconLock, IconArrowsMaximize } from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { BotonRecargar } from '../../../components/common/BotonRecargar';
import { SeccionRecargable } from '../../../components/common/SeccionRecargable';
import { useRecargaSeccion, filaAnimada } from '../../../components/common/useRecargaSeccion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { EstadoPuestaBadge } from '../components/EstadoPuestaBadge';
import { Combobox } from '@/components/ui/combobox';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useNavStore } from '../../../store/navStore';
import { firmaUsuarioService } from '../../../services/firmaUsuario.service';
import PdfViewerModal from '../../facturacion/components/PdfViewerModal';
import { CampoFirma, type CampoFirmaHandle } from '../components/CampoFirma';
import { FirmaCelularDialog } from '../components/FirmaCelularDialog';
import { equipoService } from '../services/equipo.service';
import { ITEMS_RECEPCION, type ItemRecepcion } from '../services/fichasEquipo.service';
import { BotonFormatoFicha } from '../components/BotonFormatoFicha';
import {
    puestaMarchaService as api,
    TIPOS_PUESTA_MARCHA,
    NOMBRE_AREA,
    type PuestaMarcha,
    type PuestaMarchaDetalle,
    type DatosEquipoPuesta,
    type AreaPuestaMarcha,
    type TipoPuestaMarcha,
    type FirmantesPuesta,
    type RegistroInternoPuesta,
    type EdicionPuestaMarcha,
    type PatronReferencia,
    type EventoPuestaMarcha,
} from '../services/puestaMarcha.service';

interface Props {
    onBack: () => void;
}

const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const hoyYmd = () => new Date().toISOString().slice(0, 10);
const dmy = (ymd: string | null | undefined) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '');
const NOMBRE_TIPO = Object.fromEntries(TIPOS_PUESTA_MARCHA.map((t) => [t.value, t.label])) as Record<TipoPuestaMarcha, string>;
const BUFFERS = ['Buffer 4.0', 'Buffer 7.0', 'Buffer 10.0'];

const EstadoBadge = EstadoPuestaBadge;


// Puestas en marcha de equipos (OI-FoGe-42). Se registran con el código del equipo y la fecha (lo demás sale del
// inventario), las verifican y validan dos personas (Área Técnica ↔ Gestión de Calidad) y, ya aprobadas, quedan en el
// historial del equipo. Cuando el muestreador firma la recepción de un equipo que recibe, se crea sola, «Por rellenar»,
// con el equipo y su nombre: la rellena él desde ADL SAMPLING, la firma el Área Técnica (Mario Jofré o Pablo Flores) y
// al final Gestión de Calidad firma el visto bueno.
export const GcPuestaMarchaPage: React.FC<Props> = ({ onBack }) => {
    const { showToast } = useToast();
    const [filas, setFilas] = useState<PuestaMarcha[]>([]);
    const [cargando, setCargando] = useState(true);
    const [busqueda, setBusqueda] = useState('');
    const [estado, setEstado] = useState('');
    // Nueva puesta en marcha; desde una ficha de entrega firmada llega con el equipo y el tipo «por recepción» ya elegidos.
    const [nueva, setNueva] = useState<{ idEquipo?: number; tipo?: TipoPuestaMarcha; fecha?: string; observacion?: string; rellenar?: { id: number; muestreador?: string | null } } | null>(null);
    const [abierta, setAbierta] = useState<number | null>(null);
    const [pdf, setPdf] = useState<{ url: string; titulo: string } | null>(null);
    const { activeModule, puestaMarchaPendienteId, setPuestaMarchaPendienteId, setActiveSubmodule, pmRecepcionEquipoId, setPmRecepcionEquipoId, pmTraspaso, setPmTraspaso } = useNavStore();

    // Llegó desde un traspaso enviado a firma con «realizar la puesta en marcha»: se abre con lo del traspaso.
    useEffect(() => {
        if (pmTraspaso) {
            setNueva({ idEquipo: pmTraspaso.idEquipo, tipo: 'ASIGNACION', fecha: pmTraspaso.fecha, observacion: pmTraspaso.observacion });
            setPmTraspaso(null);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pmTraspaso]);

    // Llegó desde el aviso de una ficha de entrega firmada: se abre la Puesta en Marcha por recepción de ese equipo.
    useEffect(() => {
        if (pmRecepcionEquipoId) {
            setNueva({ idEquipo: pmRecepcionEquipoId, tipo: 'ASIGNACION' });
            setPmRecepcionEquipoId(null);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pmRecepcionEquipoId]);

    // Llegó desde el aviso de "Enviar a firmar" (o de que ya firmó la otra parte): se abre directo.
    useEffect(() => {
        if (puestaMarchaPendienteId) {
            setAbierta(puestaMarchaPendienteId);
            setPuestaMarchaPendienteId(null);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [puestaMarchaPendienteId]);

    // → true si leyó la lista (el botón «Actualizar» muestra «Actualizado» solo entonces).
    const cargar = useCallback(async () => {
        try {
            setFilas(await api.listar({ q: busqueda.trim() || undefined, estado: estado || undefined }));
            return true;
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudieron leer las puestas en marcha' });
            return false;
        } finally {
            setCargando(false);
        }
    }, [busqueda, estado, showToast]);
    // «Actualizar» recarga solo esta lista: se atenúa con una barra arriba y las filas vuelven a entrar animadas.
    const { recargando, version, recargar } = useRecargaSeccion(cargar);
    useEffect(() => {
        const t = setTimeout(cargar, 250);
        return () => clearTimeout(t);
    }, [cargar]);

    const verPdf = async (p: PuestaMarcha) => {
        try {
            setPdf({ url: await api.pdfUrl(p.id_puesta_marcha), titulo: `OI-FoGe-42 ${p.codigo_equipo ?? ''}` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo generar el PDF' });
        }
    };

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Puesta en Marcha"
                subtitle="Recepción, puesta en marcha y verificación de equipos (OI-FoGe-42)."
                onBack={onBack}
                breadcrumbItems={[...(activeModule === 'medio_ambiente' ? [{ label: 'Medio Ambiente', onClick: () => setActiveSubmodule('') }] : [{ label: 'Medio Ambiente' }, { label: 'Equipos', onClick: () => setActiveSubmodule('gc-hub-mam') }]), { label: 'Puesta en Marcha' }]}
                rightSection={<div className="flex flex-wrap items-center gap-2"><BotonRecargar onRecargar={recargar} cargando={cargando} /><BotonFormatoFicha codigos={['OI-FoGe-42']} /><Button onClick={() => setNueva({})}><IconPlus size={16} /> Nueva puesta en marcha</Button></div>}
            />


            {/* Búsqueda arriba y estados en una fila que en el celular se desliza de lado (no se amontonan en varias líneas). */}
            <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center">
                <div className="relative min-w-0 flex-1">
                    <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-8" placeholder="Buscar por código, nombre u observación…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                </div>
                <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0 md:pb-0">
                    {[['', 'Todas'], ['POR_RELLENAR', 'Por rellenar'], ['PENDIENTE_FIRMA', 'Pendientes de firma'], ['RECHAZADA', 'Rechazadas'], ['APROBADA', 'Aprobadas'], ['ANULADA', 'Anuladas']].map(([v, l]) => (
                        <button
                            key={v || 'todas'}
                            type="button"
                            onClick={() => setEstado(v)}
                            className={cn('h-9 shrink-0 whitespace-nowrap rounded-md border px-3 text-sm transition-colors', estado === v ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted')}
                        >
                            {l}
                        </button>
                    ))}
                </div>
            </div>

            {/* Celular: una tarjeta por puesta en marcha */}
            <SeccionRecargable recargando={recargando} className="md:hidden"><div key={version} className="flex flex-col gap-2">
                {cargando ? (
                    <p className="rounded-xl border border-border py-10 text-center text-sm text-muted-foreground">Cargando…</p>
                ) : filas.length === 0 ? (
                    <p className="rounded-xl border border-border py-10 text-center text-sm text-muted-foreground">No hay puestas en marcha con estos filtros.</p>
                ) : filas.map((p, i) => (
                    <div key={p.id_puesta_marcha} role="button" tabIndex={0} onClick={() => setAbierta(p.id_puesta_marcha)} onKeyDown={(e) => { if (e.key === 'Enter') setAbierta(p.id_puesta_marcha); }}
                        className={cn('rounded-xl border border-border bg-card p-3 active:bg-muted/50', filaAnimada(i).className)} style={filaAnimada(i).style}>
                        <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <p className="font-semibold">{p.codigo_equipo}</p>
                                <p className="truncate text-xs text-muted-foreground">{p.nombre_equipo}</p>
                                {p.muestreador && <p className="truncate text-xs text-muted-foreground">Muestreador: <span className="text-foreground">{p.muestreador}</span></p>}
                            </div>
                            <EstadoBadge estado={p.estado} falta={p.firma_pendiente} />
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">{dmy(p.fecha)} · {NOMBRE_TIPO[p.tipo]}</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                            <Recepcion p={p} />
                            <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                {!!p.n_adjuntos && <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"><IconPaperclip size={13} />{p.n_adjuntos}</span>}
                                <Button size="sm" variant="outline" onClick={() => verPdf(p)}><IconFileTypePdf size={15} /> PDF</Button>
                            </span>
                        </div>
                    </div>
                ))}
            </div></SeccionRecargable>

            {/* Tablet y escritorio: tabla */}
            <SeccionRecargable recargando={recargando} className="hidden overflow-hidden rounded-xl border border-border md:block">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Fecha</TableHead>
                            <TableHead>Equipo</TableHead>
                            <TableHead>Tipo</TableHead>
                            <TableHead>Recepción</TableHead>
                            <TableHead>Estado</TableHead>
                            <TableHead className="w-24 text-right" />
                        </TableRow>
                    </TableHeader>
                    <TableBody key={version}>
                        {cargando ? (
                            <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">Cargando…</TableCell></TableRow>
                        ) : filas.length === 0 ? (
                            <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">No hay puestas en marcha con estos filtros.</TableCell></TableRow>
                        ) : filas.map((p, i) => (
                            <TableRow key={p.id_puesta_marcha} className={cn('cursor-pointer', filaAnimada(i).className)} style={filaAnimada(i).style} onClick={() => setAbierta(p.id_puesta_marcha)}>
                                <TableCell className="whitespace-nowrap">{dmy(p.fecha)}</TableCell>
                                <TableCell>
                                    <span className="font-semibold">{p.codigo_equipo}</span>
                                    <span className="ml-2 text-muted-foreground">{p.nombre_equipo}</span>
                                    {p.muestreador && <span className="block text-xs text-muted-foreground">Muestreador: <span className="text-foreground">{p.muestreador}</span></span>}
                                </TableCell>
                                <TableCell className="text-muted-foreground">{NOMBRE_TIPO[p.tipo]}</TableCell>
                                <TableCell><Recepcion p={p} /></TableCell>
                                <TableCell><EstadoBadge estado={p.estado} falta={p.firma_pendiente} /></TableCell>
                                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                                    {!!p.n_adjuntos && <span className="mr-2 inline-flex items-center gap-0.5 text-xs text-muted-foreground"><IconPaperclip size={13} />{p.n_adjuntos}</span>}
                                    <Button size="icon" variant="ghost" className="h-8 w-8" title="Ver PDF" onClick={() => verPdf(p)}><IconFileTypePdf size={16} /></Button>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </SeccionRecargable>

            {nueva && <NuevaPuestaDialog idEquipoInicial={nueva.idEquipo} tipoInicial={nueva.tipo} fechaInicial={nueva.fecha} observacionInicial={nueva.observacion} rellenar={nueva.rellenar} onClose={() => setNueva(null)} onCreada={(id) => { setNueva(null); cargar(); setAbierta(id); }} />}
            {abierta !== null && <DetalleDialog key={abierta} id={abierta} onClose={() => { setAbierta(null); cargar(); }} onCambio={cargar} verPdf={verPdf}
                onRellenar={(d) => { setAbierta(null); setNueva({ idEquipo: d.id_equipo, tipo: 'ASIGNACION', rellenar: { id: d.id_puesta_marcha, muestreador: d.muestreador } }); }}
                onAbrirOtra={(otra) => { cargar(); setAbierta(otra); }} />}
            <PdfViewerModal open={!!pdf} onClose={() => setPdf(null)} url={pdf?.url ?? null} title={pdf?.titulo} />
        </div>
    );
};

/** Estado de recepción; «—» mientras la puesta en marcha está por rellenar. */
const Recepcion: React.FC<{ p: PuestaMarcha }> = ({ p }) => (
    p.estado === 'POR_RELLENAR' ? <span className="text-xs text-muted-foreground">—</span>
        : <Badge variant={p.estado_recepcion === 'CUMPLE' ? 'success' : 'destructive'}>{p.estado_recepcion === 'CUMPLE' ? 'Cumple' : 'No cumple'}</Badge>
);

// ─── Nueva puesta en marcha ─────────────────────────────────────────────────

interface OpcionEquipo { value: string; label: string }

type Items = Partial<Record<ItemRecepcion, string>>;

// Las secciones del OI-FoGe-42, en el mismo orden y con los mismos nombres que en el documento.
const ITEMS_RECEPCION_EQUIPO: { clave: ItemRecepcion; label: string }[] = [
    { clave: 'caja', label: 'Condición de caja' },
    { clave: 'embalaje', label: 'Condición de embalaje' },
];
const ITEMS_CONTENIDO: { clave: ItemRecepcion; label: string }[] = [
    { clave: 'manual', label: 'Contiene Manual' },
    { clave: 'cable', label: 'Contiene Cable Alimentación' },
    { clave: 'accesorios', label: 'Contiene Accesorios' },
];
const ITEMS_PUESTA: { clave: ItemRecepcion; label: string }[] = [
    { clave: 'interruptor', label: 'Condición interruptor' },
    { clave: 'comandos', label: 'Condición de comandos' },
    { clave: 'encendido', label: 'Encendido' },
];

/** Una sección del formulario, con el mismo título que en el documento. */
const SeccionFormulario: React.FC<{ titulo: string; children: React.ReactNode; accion?: React.ReactNode }> = ({ titulo, children, accion }) => (
    <section className="rounded-lg border border-border">
        <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-1.5">
            <span className="text-xs font-semibold">{titulo}</span>
            {accion}
        </div>
        <div className="divide-y divide-border">{children}</div>
    </section>
);

/** Una fila del formulario: el nombre a la izquierda y lo que se marca o escribe a la derecha. */
const FilaFormulario: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="flex flex-col gap-1.5 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-sm">{label}</span>
        <div className="flex flex-wrap gap-1 sm:justify-end">{children}</div>
    </div>
);

export const NuevaPuestaDialog: React.FC<{
    onClose: () => void; onCreada: (id: number) => void; idEquipoInicial?: number; tipoInicial?: TipoPuestaMarcha; fechaInicial?: string; observacionInicial?: string;
    /** Rellenar la puesta en marcha que creó un traspaso (equipo, tipo y área ya fijos: la realiza el Área Técnica). */
    rellenar?: { id: number; muestreador?: string | null };
}> = ({ onClose, onCreada, idEquipoInicial, tipoInicial, fechaInicial, observacionInicial, rellenar }) => {
    const { showToast } = useToast();
    const { hasPermission } = useAuth();
    const [equipos, setEquipos] = useState<OpcionEquipo[]>([]);
    const [idEquipo, setIdEquipo] = useState('');
    const [datos, setDatos] = useState<DatosEquipoPuesta | null>(null);
    const [fecha, setFecha] = useState(fechaInicial || hoyYmd());
    const [tipo, setTipo] = useState<TipoPuestaMarcha>(tipoInicial ?? 'EQUIPO_NUEVO');
    // Quién la realiza: se detecta por el perfil de quien la está registrando (permisos
    // «Puesta en Marcha: firmar por…», ver permisosCalidad.js). Si el perfil firma solo por
    // una parte, esa queda fija y no se puede cambiar a la otra (no tendría sentido registrar
    // que la realizó un área a la que no pertenece). Si firma por las dos (o por ninguna,
    // ej. un admin) queda libre para elegir, como antes.
    const puedeCalidad = hasPermission('GC_PM_FIRMA_CALIDAD');
    const puedeTecnica = hasPermission('GC_PM_FIRMA_TECNICA');
    const areaFija: AreaPuestaMarcha | null = puedeCalidad !== puedeTecnica ? (puedeCalidad ? 'CALIDAD' : 'TECNICA') : null;
    // Por recepción la realiza el muestreador que recibió el equipo (Área Técnica), salvo que el perfil fije otra.
    const [area, setArea] = useState<AreaPuestaMarcha>(rellenar ? 'TECNICA' : (areaFija ?? 'TECNICA'));
    const [items, setItems] = useState<Items>({});
    const [otros, setOtros] = useState('');
    // Sin marcar hasta que se elija: así el formulario de la derecha muestra solo lo que se ha llenado.
    const [recepcion, setRecepcion] = useState<'' | 'CUMPLE' | 'NO_CUMPLE'>('');
    // El funcionamiento lo elige quien registra (puede no cumplir y quedar operativo); sin elegir, sale del estado.
    const [funcionamientoSel, setFuncionamientoSel] = useState<'' | 'OPERATIVO' | 'NO_OPERATIVO'>('');
    const [patron, setPatron] = useState('');
    const [patrones, setPatrones] = useState<PatronReferencia[]>([]);
    const [observacion, setObservacion] = useState(observacionInicial ?? (tipoInicial === 'ASIGNACION'
        ? `Puesta en marcha preventiva por recepción del equipo asignado ${rellenar?.muestreador ? `a ${rellenar.muestreador}` : 'al muestreador'}, que lo recibe conforme.` : ''));
    const [vinculo, setVinculo] = useState<'' | 'TEMPERATURA' | 'CAUDAL'>('');
    const [verifId, setVerifId] = useState('');
    const [caudalCodigo, setCaudalCodigo] = useState('');
    const [caudalFecha, setCaudalFecha] = useState('');
    // Calibración anual de patrón: la fecha que manda es la del informe del proveedor (la vigencia se cuenta desde ahí).
    const [fechaCalibracion, setFechaCalibracion] = useState('');
    const [guardando, setGuardando] = useState(false);
    // Vista previa del formulario (derecha): se regenera un instante después de cada cambio.
    const [previa, setPrevia] = useState<string | null>(null);
    const [generando, setGenerando] = useState(false);

    useEffect(() => {
        let vigente = true;
        equipoService.getEquipos({ page: 1, limit: 5000 })
            .then((r) => {
                if (!vigente) return;
                setEquipos((r.data || []).filter((e) => !/baja/i.test(String(e.estado_equipo || ''))).map((e) => ({ value: String(e.id_equipo), label: `${e.codigo} · ${e.nombre}` })));
            })
            .catch(() => { if (vigente) setEquipos([]); });
        api.patrones().then((l) => { if (vigente) setPatrones(l); }).catch(() => { if (vigente) setPatrones([]); });
        return () => { vigente = false; };
    }, []);

    const elegirEquipo = useCallback((id: string) => {
        setIdEquipo(id);
        setDatos(null);
        setVerifId('');
        if (id) api.datosEquipo(Number(id)).then(setDatos).catch(() => setDatos(null));
    }, []);
    // Desde el inventario: el equipo ya viene elegido.
    useEffect(() => { if (idEquipoInicial) elegirEquipo(String(idEquipoInicial)); }, [idEquipoInicial, elegirEquipo]);

    const funcionamientoCod = funcionamientoSel || (recepcion === 'CUMPLE' ? 'OPERATIVO' : recepcion === 'NO_CUMPLE' ? 'NO_OPERATIVO' : '');
    const verifElegida = datos?.verificaciones_temperatura.find((v) => String(v.id_verificacion) === verifId);
    const esCalibracion = datos?.equipo.modalidad_control === 'CALIBRACION_ANUAL';

    // «Se registra»: Gestión de Calidad definió que las tres partes se marcan siempre, sea cual sea el caso.
    const registra = { recepcion: true, puesta: true, verificacion: true };

    const elegirItem = (clave: ItemRecepcion, op: string) => setItems((prev) => ({ ...prev, [clave]: prev[clave] === op ? '' : op }));
    // Marca la primera opción («Sin problema», «Cumple», «Con Manual», «Sí», «Bueno»…) en lo que sigue en blanco de la sección.
    const conforme = (lista: { clave: ItemRecepcion }[]) => setItems((prev) => {
        const r = { ...prev };
        for (const { clave } of lista) if (!r[clave]) r[clave] = ITEMS_RECEPCION[clave][0];
        return r;
    });
    const noAplica = (lista: { clave: ItemRecepcion }[]) => setItems((prev) => {
        const r = { ...prev };
        for (const { clave } of lista) r[clave] = 'No Aplica';
        return r;
    });

    const cuerpo = () => ({
        id_equipo: Number(idEquipo), fecha, tipo, area_realiza: area,
        estado_recepcion: (recepcion || undefined) as 'CUMPLE' | 'NO_CUMPLE' | undefined,
        funcionamiento: (funcionamientoCod || undefined) as 'OPERATIVO' | 'NO_OPERATIVO' | undefined,
        items, otros: otros.trim() || undefined,
        patron_referencia: patron.trim() || undefined, observacion: observacion.trim(),
        verificacion_tipo: vinculo || null,
        ...(vinculo === 'TEMPERATURA' ? { verificacion_id: Number(verifId) } : {}),
        // Caudal: una verificación OI-FoGe-30 con V°B° del sistema, o (respaldo) una hecha fuera, con código y fecha.
        ...(vinculo === 'CAUDAL' ? (verifId ? { verificacion_id: Number(verifId) } : { verificacion_codigo: caudalCodigo.trim(), verificacion_fecha: caudalFecha }) : {}),
        ...(esCalibracion && fechaCalibracion ? { fecha_calibracion: fechaCalibracion } : {}),
    });

    useEffect(() => {
        let vigente = true;
        const t = setTimeout(async () => {
            setGenerando(true);
            try {
                const url = await api.vistaPreviaUrl(cuerpo());
                if (!vigente) { URL.revokeObjectURL(url); return; }
                setPrevia((antes) => { if (antes) URL.revokeObjectURL(antes); return url; });
            } catch { /* la vista previa queda como estaba */ }
            finally { if (vigente) setGenerando(false); }
        }, 500);
        return () => { vigente = false; clearTimeout(t); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idEquipo, fecha, tipo, area, recepcion, funcionamientoSel, items, otros, patron, observacion, vinculo, verifId, caudalCodigo, caudalFecha]);
    useEffect(() => () => { setPrevia((antes) => { if (antes) URL.revokeObjectURL(antes); return null; }); }, []);

    const guardar = async () => {
        if (!recepcion) return;
        setGuardando(true);
        try {
            const d = rellenar
                ? await api.rellenar(rellenar.id, { ...cuerpo(), estado_recepcion: recepcion })
                : await api.crear({ ...cuerpo(), estado_recepcion: recepcion });
            showToast({ type: 'success', message: rellenar ? 'Puesta en marcha rellenada: falta la firma del Área Técnica' : 'Puesta en marcha registrada: falta firmarla' });
            onCreada(d.id_puesta_marcha);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo registrar la puesta en marcha' });
        } finally {
            setGuardando(false);
        }
    };

    // Crea quien firma por un área (Área Técnica o Gestión de Calidad); la otra área la aprueba.
    const sinArea = !puedeCalidad && !puedeTecnica;
    const faltan = [
        (rellenar ? !puedeTecnica && !puedeCalidad : sinArea) && 'el permiso de firma de Área Técnica o de Gestión de Calidad',
        !idEquipo && 'el equipo',
        !fecha && 'la fecha',
        !recepcion && 'el estado de recepción',
        funcionamientoCod === 'OPERATIVO' && !patron.trim() && 'el patrón de referencia',
        !observacion.trim() && 'las observaciones',
        vinculo === 'TEMPERATURA' && !verifId && 'la verificación de temperatura',
        vinculo === 'CAUDAL' && !verifId && (!caudalCodigo.trim() || !caudalFecha) && 'la verificación de caudal',
    ].filter(Boolean) as string[];

    const opcion = (activo: boolean) => cn('h-9 flex-1 rounded-md border px-3 text-sm transition-colors', activo ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted');
    const chip = (activo: boolean) => cn('min-w-[84px] rounded-md border px-2 py-1 text-xs transition-colors', activo ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted');
    const accionesSeccion = (lista: { clave: ItemRecepcion }[]) => (
        <span className="flex gap-1">
            <button type="button" className="rounded px-1.5 py-0.5 text-[11px] text-primary hover:bg-primary/10" onClick={() => conforme(lista)}>Todo conforme</button>
            <button type="button" className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted" onClick={() => noAplica(lista)}>No aplica</button>
        </span>
    );
    const filasItems = (lista: { clave: ItemRecepcion; label: string }[]) => lista.map((it) => (
        <FilaFormulario key={it.clave} label={it.label}>
            {ITEMS_RECEPCION[it.clave].map((op) => (
                <button key={op} type="button" aria-pressed={items[it.clave] === op} onClick={() => elegirItem(it.clave, op)} className={chip(items[it.clave] === op)}>{op}</button>
            ))}
        </FilaFormulario>
    ));
    const casilla = (label: string, marcada: boolean) => (
        <span className="flex items-center gap-1.5 text-sm">
            {label}
            <span className={cn('flex h-5 w-5 items-center justify-center rounded border text-xs font-bold', marcada ? 'border-foreground' : 'border-border text-transparent')}>X</span>
        </span>
    );

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !guardando) onClose(); }}>
            <DialogContent className="shadcn-scope flex h-[94vh] w-[97vw] max-w-[1400px] flex-col gap-3 overflow-hidden sm:max-w-[1400px]">
                <DialogHeader>
                    <DialogTitle>{rellenar ? 'Rellenar puesta en marcha por traspaso' : 'Nueva puesta en marcha'}</DialogTitle>
                    <DialogDescription>
                        {rellenar
                            ? `Recepción por asignación${rellenar.muestreador ? ` a ${rellenar.muestreador}` : ''}. La firma primero el Área Técnica y después Gestión de Calidad da el visto bueno; aprobada, el equipo queda Operativo.`
                            : 'Se llena igual que el formulario OI-FoGe-42: a la derecha se ve cómo va quedando.'}
                    </DialogDescription>
                </DialogHeader>

                <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-2">
                    {/* Izquierda: el formulario, en el mismo orden que el documento */}
                    <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
                        {/* Datos del registro: no van impresos en el formulario */}
                        {!rellenar && <div className="space-y-3 rounded-lg border border-dashed border-border p-3">
                            <p className="text-xs font-semibold text-muted-foreground">Datos del registro <span className="font-normal">(no salen en el formulario)</span></p>
                            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                                Tipo de puesta en marcha
                                <div className="grid gap-1 sm:grid-cols-2">
                                    {TIPOS_PUESTA_MARCHA.map((t) => (
                                        <button key={t.value} type="button" onClick={() => setTipo(t.value)} className={cn('rounded-md border px-3 py-1.5 text-left text-sm transition-colors', tipo === t.value ? 'border-primary bg-primary/10 font-medium text-foreground' : 'border-border bg-background hover:bg-muted')}>
                                            {t.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                                La realiza <span className="text-[11px]">({areaFija ? 'según su perfil; ' : ''}la aprueba {area === 'TECNICA' ? 'Gestión de Calidad' : 'Área Técnica'})</span>
                                <div className="flex gap-1">
                                    <button
                                        type="button"
                                        disabled={areaFija === 'CALIDAD'}
                                        title={areaFija === 'CALIDAD' ? 'Su perfil solo puede registrar la puesta en marcha por Gestión de Calidad.' : undefined}
                                        className={cn(opcion(area === 'TECNICA'), areaFija === 'CALIDAD' && 'cursor-not-allowed opacity-50')}
                                        onClick={() => setArea('TECNICA')}
                                    >
                                        Área Técnica
                                    </button>
                                    <button
                                        type="button"
                                        disabled={areaFija === 'TECNICA'}
                                        title={areaFija === 'TECNICA' ? 'Su perfil solo puede registrar la puesta en marcha por el Área Técnica.' : undefined}
                                        className={cn(opcion(area === 'CALIDAD'), areaFija === 'TECNICA' && 'cursor-not-allowed opacity-50')}
                                        onClick={() => setArea('CALIDAD')}
                                    >
                                        Gestión de Calidad
                                    </button>
                                </div>
                            </div>
                        </div>}

                        {/* Encabezado del formulario: equipo y fecha */}
                        <section className="space-y-3 rounded-lg border border-border p-3">
                            <div className="grid gap-3 sm:grid-cols-[1fr_170px]">
                                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                    Equipo (Cód. Interno)
                                    <Combobox options={equipos} value={idEquipo} onValueChange={elegirEquipo} placeholder="Seleccione el equipo…" disabled={!!idEquipoInicial} />
                                </label>
                                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                    Fecha
                                    <Input type="date" value={fecha} max={hoyYmd()} onChange={(e) => setFecha(e.target.value)} />
                                </label>
                            </div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                                {[['Equipo', datos?.equipo.nombre], ['Marca', datos?.equipo.marca], ['Modelo', datos?.equipo.modelo], ['Serie', datos?.equipo.n_serie]].map(([k, v]) => (
                                    <div key={k}><p className="text-[11px] text-muted-foreground">{k}</p><p className="truncate font-medium">{v || '—'}</p></div>
                                ))}
                            </div>
                            {datos?.equipo.pendiente_pm && (
                                <p className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs">
                                    Equipo nuevo, pendiente de su primera Puesta en Marcha: al aprobarla se fija su vigencia según su control de fechas.
                                </p>
                            )}
                            {esCalibracion && (
                                <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:max-w-[260px]">
                                    Fecha de calibración (informe del proveedor)
                                    <Input type="date" value={fechaCalibracion} max={hoyYmd()} onChange={(e) => setFechaCalibracion(e.target.value)} />
                                    <span className="text-[11px]">La vigencia (12 meses) se cuenta desde esta fecha al aprobar la puesta en marcha.</span>
                                </label>
                            )}
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-2">
                                {casilla('Recepción', registra.recepcion)}
                                {casilla('Puesta en Marcha', registra.puesta)}
                                {casilla('Verificación', registra.verificacion)}
                                <span className="text-[11px] text-muted-foreground">Se marcan siempre las tres.</span>
                            </div>
                        </section>

                        <SeccionFormulario titulo="Recepción de Equipo" accion={accionesSeccion(ITEMS_RECEPCION_EQUIPO)}>
                            {filasItems(ITEMS_RECEPCION_EQUIPO)}
                        </SeccionFormulario>

                        <SeccionFormulario titulo="Contenido Caja" accion={accionesSeccion(ITEMS_CONTENIDO)}>
                            {filasItems(ITEMS_CONTENIDO)}
                            <FilaFormulario label="Otros">
                                <Input className="h-8 sm:w-64" placeholder="Ej. maletín, sonda, pilas" value={otros} maxLength={300} onChange={(e) => setOtros(e.target.value)} />
                            </FilaFormulario>
                        </SeccionFormulario>

                        <SeccionFormulario titulo="Puesta en Marcha" accion={accionesSeccion(ITEMS_PUESTA)}>
                            {filasItems(ITEMS_PUESTA)}
                            <FilaFormulario label="Estado Recepción *">
                                <button type="button" aria-pressed={recepcion === 'CUMPLE'} className={chip(recepcion === 'CUMPLE')} onClick={() => setRecepcion((r) => (r === 'CUMPLE' ? '' : 'CUMPLE'))}>Cumple</button>
                                <button type="button" aria-pressed={recepcion === 'NO_CUMPLE'} className={chip(recepcion === 'NO_CUMPLE')} onClick={() => setRecepcion((r) => (r === 'NO_CUMPLE' ? '' : 'NO_CUMPLE'))}>No Cumple</button>
                            </FilaFormulario>
                        </SeccionFormulario>

                        <SeccionFormulario titulo="Verificación">
                            <FilaFormulario label="Funcionamiento">
                                {(['OPERATIVO', 'NO_OPERATIVO'] as const).map((f) => (
                                    <button key={f} type="button" aria-pressed={funcionamientoCod === f} className={chip(funcionamientoCod === f)}
                                        onClick={() => setFuncionamientoSel((s) => (s === f ? '' : f))}>
                                        {f === 'OPERATIVO' ? 'Operativo' : 'No Operativo'}
                                    </button>
                                ))}
                            </FilaFormulario>
                            <p className="px-3 pb-2 text-[11px] text-muted-foreground">Se propone según el estado de recepción; quien registra lo puede cambiar (puede no cumplir y quedar operativo).</p>
                            <div className="space-y-1.5 px-3 py-2">
                                <span className="text-sm">Con Patrón de Referencia {funcionamientoCod === 'OPERATIVO' && '*'}</span>
                                {/* Si el patrón es un equipo, se elige de la lista (trazabilidad por código); si es buffer, se escribe. */}
                                <Combobox
                                    value=""
                                    onValueChange={(v) => {
                                        const e = patrones.find((x) => String(x.id_equipo) === v);
                                        if (e) setPatron(`${e.tipoequipo} ${e.codigo}`);
                                    }}
                                    options={patrones.map((e) => ({ value: String(e.id_equipo), label: `${e.codigo} · ${e.tipoequipo}${e.sede ? ` (${e.sede})` : ''}` }))}
                                    placeholder="Elegir equipo patrón (termómetro patrón o molinete, o No aplica)…"
                                />
                                <Input value={patron} maxLength={300} placeholder="Equipo elegido o buffer usado" onChange={(e) => setPatron(e.target.value)} />
                                <div className="flex flex-wrap gap-1">
                                    <button type="button" onClick={() => setPatron('No aplica')} className="rounded-full border border-border px-2 py-0.5 text-[11px] hover:bg-muted">No aplica</button>
                                    {verifElegida?.patron_codigo && !patron.includes(verifElegida.patron_codigo) && (
                                        <button type="button" className="rounded-full border border-primary/40 px-2 py-0.5 text-[11px] text-primary hover:bg-primary/10" onClick={() => setPatron([verifElegida.patron_codigo, verifElegida.patron_nombre].filter(Boolean).join(' – '))}>
                                            Patrón de la verificación ({verifElegida.patron_codigo})
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className="space-y-1.5 px-3 py-2">
                                <span className="text-sm">Verificación vinculada <span className="text-xs text-muted-foreground">(opcional, no sale en el formulario; queda en el historial)</span></span>
                                <div className="flex gap-1">
                                    <button type="button" className={opcion(vinculo === '')} onClick={() => setVinculo('')}>Ninguna</button>
                                    <button type="button" className={opcion(vinculo === 'TEMPERATURA')} onClick={() => setVinculo('TEMPERATURA')}>De temperatura</button>
                                    <button type="button" className={opcion(vinculo === 'CAUDAL')} onClick={() => setVinculo('CAUDAL')}>De sonda caudal</button>
                                </div>
                                {vinculo === 'TEMPERATURA' && (
                                    datos?.verificaciones_temperatura.length ? (
                                        <Combobox
                                            options={datos.verificaciones_temperatura.map((v) => ({ value: String(v.id_verificacion), label: `OI-FoGe-39 N° ${v.id_verificacion} · ${dmy(v.fecha)}${v.cumple === 'S' ? ' · Cumple' : v.cumple === 'N' ? ' · No cumple' : ''}` }))}
                                            value={verifId}
                                            onValueChange={setVerifId}
                                            placeholder="Seleccione la verificación firmada…"
                                        />
                                    ) : <p className="text-[11px] text-muted-foreground">{idEquipo ? 'Este equipo no tiene verificaciones de temperatura firmadas.' : 'Elija primero el equipo.'}</p>
                                )}
                                {vinculo === 'CAUDAL' && (
                                    <div className="space-y-2">
                                        {!!datos?.verificaciones_caudal?.length && (
                                            <Combobox
                                                options={datos.verificaciones_caudal.map((v) => ({ value: String(v.id_verificacion), label: `OI-FoGe-30 N° ${v.id_verificacion} · ${dmy(v.fecha)}${v.cumple === true ? ' · Cumple' : v.cumple === false ? ' · No cumple' : ''}` }))}
                                                value={verifId}
                                                onValueChange={setVerifId}
                                                placeholder="Seleccione la verificación de caudal con V°B°…"
                                            />
                                        )}
                                        {!verifId && (
                                            <>
                                                <p className="text-[11px] text-muted-foreground">{datos?.verificaciones_caudal?.length ? 'O, si se hizo fuera del sistema, su código y fecha:' : 'Esta sonda no tiene verificaciones de caudal con V°B° en el sistema. Si se hizo fuera, indique su código y fecha:'}</p>
                                                <div className="grid gap-2 sm:grid-cols-2">
                                                    <Input placeholder="Código del documento" value={caudalCodigo} maxLength={100} onChange={(e) => setCaudalCodigo(e.target.value)} />
                                                    <Input type="date" value={caudalFecha} max={hoyYmd()} onChange={(e) => setCaudalFecha(e.target.value)} />
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </SeccionFormulario>

                        <SeccionFormulario titulo="Observaciones *">
                            <div className="space-y-2 px-3 py-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs text-muted-foreground mr-1">Buffers probados:</span>
                                    {BUFFERS.map((b) => (
                                        <button key={b} type="button" onClick={() => setObservacion((obs) => (obs.includes(b) ? obs : [obs.trim(), b].filter(Boolean).join(' - ')))} className="rounded-full border border-border px-2 py-0.5 text-[11px] hover:bg-muted">{b}</button>
                                    ))}
                                </div>
                                <Textarea rows={3} maxLength={1500} value={observacion} placeholder="Es lo que queda escrito en el historial del equipo." onChange={(e) => setObservacion(e.target.value)} />
                            </div>
                        </SeccionFormulario>

                        <div className="grid gap-2 sm:grid-cols-2">
                            {['Firma Recepción Área Técnica Medio Ambiente', 'Firma Área Gestión de Calidad'].map((f) => (
                                <div key={f} className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                                    <p className="font-medium text-foreground">{f}</p>
                                    Se firma después de registrar.
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Derecha: cómo va quedando el formulario */}
                    <div className="relative hidden min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-muted/30 lg:flex">
                        <div className="flex items-center justify-between border-b border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
                            <span>Vista previa · OI-FoGe-42</span>
                            {generando && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />}
                        </div>
                        {previa
                            ? <iframe title="Vista previa del formulario OI-FoGe-42" src={`${previa}#toolbar=0&navpanes=0&view=FitH`} className="min-h-0 w-full flex-1 bg-white" />
                            : <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Generando vista previa…</div>}
                    </div>
                </div>

                <DialogFooter className="items-center gap-2 sm:justify-between">
                    <span className="text-xs text-muted-foreground">{faltan.length ? `Falta: ${faltan.join(', ')}.` : 'Listo para registrar.'}</span>
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={onClose} disabled={guardando}>Cancelar</Button>
                        <Button onClick={guardar} disabled={faltan.length > 0 || guardando}>{rellenar ? 'Guardar y pasar a firma' : 'Registrar'}</Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

// ─── Detalle: firmas, documentos y anulación ────────────────────────────────

export const DetalleDialog: React.FC<{ id: number; onClose: () => void; onCambio: () => void; verPdf: (p: PuestaMarcha) => void; onRellenar?: (p: PuestaMarchaDetalle) => void; onAbrirOtra?: (id: number) => void }> = ({ id, onClose, onCambio, verPdf, onRellenar, onAbrirOtra }) => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const [p, setP] = useState<PuestaMarchaDetalle | null>(null);
    const [miFirma, setMiFirma] = useState<string | null>(null);
    const [firmantes, setFirmantes] = useState<FirmantesPuesta | null>(null);
    // Quién firma por Medio Ambiente: el usuario conectado o un muestreador con competencias.
    const [muestreador, setMuestreador] = useState('');
    const [firma, setFirma] = useState<{ imagen: string | null; usar: boolean }>({ imagen: null, usar: false });
    const [claveFirma, setClaveFirma] = useState(0);
    const [ocupado, setOcupado] = useState(false);
    const [documento, setDocumento] = useState('');
    const archivo = useRef<HTMLInputElement>(null);
    // La firma que llega del celular se fija en el campo con su ref (igual que en Fichas de Equipo), no remontando el campo.
    const firmaRef = useRef<CampoFirmaHandle | null>(null);
    const [anulando, setAnulando] = useState(false);
    const [motivo, setMotivo] = useState('');
    const [editando, setEditando] = useState(false);
    // Rechazo (área que aprueba, observación obligatoria) y corrección + reenvío (quien la creó).
    const [rechazando, setRechazando] = useState(false);
    const [obsRechazo, setObsRechazo] = useState('');
    const [corrigiendo, setCorrigiendo] = useState(false);
    const [registro, setRegistro] = useState<RegistroInternoPuesta[] | null>(null);
    // Enviar a firmar: a quién, de la parte que no puede firmar quien mira.
    const [enviandoRol, setEnviandoRol] = useState<AreaPuestaMarcha | null>(null);
    const [candidatos, setCandidatos] = useState<{ id_usuario: number; nombre: string }[] | null>(null);
    const [destinoElegido, setDestinoElegido] = useState('');
    const [enviando, setEnviando] = useState(false);
    const [qrAbierto, setQrAbierto] = useState(false);
    const [adjuntando, setAdjuntando] = useState(false);
    // El formulario OI-FoGe-42 como va quedando, a la derecha (se regenera cuando cambia la puesta en marcha).
    const [formato, setFormato] = useState<string | null>(null);
    const firmaFormato = p ? `${p.estado}|${p.firmas.TECNICA.firmada}|${p.firmas.CALIDAD.firmada}|${p.fecha}|${p.observacion}|${p.estado_recepcion}|${p.funcionamiento}|${p.adjuntos.map((a) => a.id_adjunto).join(',')}` : '';
    useEffect(() => {
        if (!p) return undefined;
        let vigente = true;
        api.pdfUrl(p.id_puesta_marcha)
            .then((url) => { if (!vigente) { URL.revokeObjectURL(url); return; } setFormato((antes) => { if (antes) URL.revokeObjectURL(antes); return url; }); })
            .catch(() => { /* sin vista del formulario: queda el botón Ver PDF */ });
        return () => { vigente = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [firmaFormato]);
    useEffect(() => () => { setFormato((antes) => { if (antes) URL.revokeObjectURL(antes); return null; }); }, []);

    useEffect(() => {
        let vigente = true;
        api.obtener(id).then((d) => { if (vigente) setP(d); }).catch((e) => {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir la puesta en marcha' });
            onClose();
        });
        firmaUsuarioService.obtener().then((f) => { if (vigente) setMiFirma(f.firma); }).catch(() => { if (vigente) setMiFirma(null); });
        api.firmantes().then((f) => { if (vigente) setFirmantes(f); }).catch(() => { if (vigente) setFirmantes(null); });
        return () => { vigente = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    const ejecutar = async (fn: () => Promise<PuestaMarchaDetalle>, ok: string) => {
        setOcupado(true);
        try {
            setP(await fn());
            onCambio();
            showToast({ type: 'success', message: ok });
            if (registro) setRegistro(await api.registroInterno(id).catch(() => registro));
            return true;
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo completar la acción' });
            return false;
        } finally {
            setOcupado(false);
        }
    };

    if (!p) return null;
    const pendiente = p.estado === 'PENDIENTE_FIRMA';
    const aprobada = p.estado === 'APROBADA';
    const falta = (['TECNICA', 'CALIDAD'] as AreaPuestaMarcha[]).filter((a) => !p.firmas[a].firmada);
    const valida: AreaPuestaMarcha = p.area_realiza === 'TECNICA' ? 'CALIDAD' : 'TECNICA';
    const areas = p.mis_areas || { TECNICA: false, CALIDAD: false };
    const muestreadorElegido = firmantes?.muestreadores.find((m) => String(m.id_muestreador) === muestreador) || null;
    // Por qué partes puede firmar ahora: un muestreador elegido firma solo por Medio Ambiente.
    // Por traspaso, Gestión de Calidad firma (visto bueno) recién después del Área Técnica.
    const enSuTurno = (rol: AreaPuestaMarcha) => !(p.secuencial && rol === 'CALIDAD' && !p.firmas.TECNICA.firmada);
    const rolesFirmables = falta.filter((rol) => enSuTurno(rol) && (muestreadorElegido ? rol === 'TECNICA' : areas[rol]));
    // Partes que faltan y quien mira no puede firmar: se pueden enviar a alguien que sí tenga el permiso.
    const rolesParaEnviar = falta.filter((rol) => enSuTurno(rol) && !areas[rol]);
    const firmaLista = !!firma.imagen || firma.usar;
    // Ya aprobada, solo quien tiene el permiso de editar agrega o quita documentos.
    const puedeDocumentos = p.puede_documentos ?? (p.estado !== 'ANULADA' && (!aprobada || p.puede_editar));

    const firmar = async (rol: AreaPuestaMarcha) => {
        const cuerpo = { rol, ...(muestreadorElegido ? { id_muestreador: muestreadorElegido.id_muestreador } : {}), ...(firma.usar ? { usar_registrada: true } : { imagen: firma.imagen ?? undefined }) };
        const ok = await ejecutar(() => api.firmar(p.id_puesta_marcha, cuerpo), 'Firma registrada');
        if (ok) { setFirma({ imagen: null, usar: false }); setClaveFirma((k) => k + 1); setMuestreador(''); }
    };

    // Enviar a firmar la parte que falta (quien mira no puede firmarla): elige a quién.
    const abrirEnvio = async (rol: AreaPuestaMarcha) => {
        setEnviandoRol(rol);
        setDestinoElegido('');
        setCandidatos(null);
        try { setCandidatos(await api.usuariosParaFirmar(rol)); } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo leer quién puede firmar' });
            setCandidatos([]);
        }
    };
    const confirmarEnvio = async () => {
        if (!enviandoRol || !destinoElegido) return;
        setEnviando(true);
        try {
            setP(await api.enviarAFirmar(p.id_puesta_marcha, { rol: enviandoRol, id_usuario_destino: Number(destinoElegido) }));
            showToast({ type: 'success', message: 'Enviado a firmar' });
            setEnviandoRol(null);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo enviar a firmar' });
        } finally {
            setEnviando(false);
        }
    };

    const adjuntar = async () => {
        const f = archivo.current?.files?.[0];
        if (!f || !documento.trim()) return;
        const ok = await ejecutar(() => api.adjuntar(p.id_puesta_marcha, documento.trim(), f), 'Documento adjuntado');
        if (ok) { setDocumento(''); setAdjuntando(false); if (archivo.current) archivo.current.value = ''; }
    };

    const verRegistro = async () => {
        try { setRegistro(await api.registroInterno(id)); } catch (e) { showToast({ type: 'error', message: mensajeError(e) || 'No se pudo leer el registro interno' }); }
    };

    const editandoAlgo = editando || corrigiendo;
    const calidadEsperando = !!p.secuencial && areas.CALIDAD && !p.firmas.CALIDAD.firmada && (p.estado === 'POR_RELLENAR' || (pendiente && !p.firmas.TECNICA.firmada));
    const datosLlenos = p.estado !== 'POR_RELLENAR';

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !ocupado) onClose(); }}>
            <DialogContent className="shadcn-scope flex h-[94vh] max-h-[94vh] w-[97vw] max-w-[1440px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1440px] sm:p-0">
                {/* ── Cabecera: el equipo, en qué paso está y quién la tiene ── */}
                <DialogHeader className="gap-0 border-b border-border bg-gradient-to-b from-muted/60 to-card px-5 pb-4 pt-5 sm:px-7">
                    <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                        Puesta en marcha N° {p.id_puesta_marcha} · OI-FoGe-42
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2 pr-8">
                        <DialogTitle className="text-2xl font-semibold tracking-tight">{p.codigo_equipo}</DialogTitle>
                        <span className="text-base text-muted-foreground">{p.nombre_equipo}</span>
                        <EstadoBadge estado={p.estado} falta={p.firma_pendiente} />
                    </div>
                    <DialogDescription asChild>
                        <div className="mt-3 flex flex-wrap gap-2 text-xs">
                            <Chip icono={<IconPlayerPlay size={13} />}>{NOMBRE_TIPO[p.tipo]}</Chip>
                            {p.muestreador && <Chip icono={<IconUser size={13} />}>Muestreador: <b className="font-semibold text-foreground">{p.muestreador}</b></Chip>}
                            <Chip icono={<IconCalendarEvent size={13} />}>{dmy(p.fecha)}</Chip>
                            {p.sede && <Chip icono={<IconMapPin size={13} />}>Sede {p.sede}</Chip>}
                        </div>
                    </DialogDescription>
                    {!editandoAlgo && <Pasos p={p} />}
                </DialogHeader>

                {/* ── Cuerpo: a la izquierda lo que se hace; a la derecha el formulario ── */}
                <div className={cn('grid min-h-0 flex-1', !editandoAlgo && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]')}>
                    <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-5 sm:px-7">
                        {editandoAlgo ? (
                            <EditarPuestaForm p={p} ocupado={ocupado} modo={corrigiendo ? 'reenvio' : 'edicion'}
                                onCancelar={() => { setEditando(false); setCorrigiendo(false); }}
                                onGuardar={async (cambios) => {
                                    if (corrigiendo) {
                                        const { motivo, ...resto } = cambios;
                                        if (await ejecutar(() => api.reenviar(p.id_puesta_marcha, { ...resto, comentario: motivo || undefined }), 'Puesta en marcha corregida y reenviada')) setCorrigiendo(false);
                                    } else if (await ejecutar(() => api.editar(p.id_puesta_marcha, cambios), 'Puesta en marcha actualizada')) setEditando(false);
                                }} />
                        ) : (
                            <>
                                {/* ── Ahora: lo que falta y lo que puede hacer quien mira ── */}
                                {p.rechazo_anterior && p.estado !== 'APROBADA' && (
                                    <Ahora tono="error" titulo="Corregir: Gestión de Calidad rechazó la puesta en marcha anterior" icono={<IconArrowBackUp size={18} />}>
                                        <blockquote className="whitespace-pre-wrap border-l-2 border-destructive/50 pl-3">
                                            {p.rechazo_anterior.motivo}
                                            <span className="mt-1 block text-xs text-muted-foreground">{p.rechazo_anterior.nombre || 'Gestión de Calidad'} · {formatearFechaHoraCorta(p.rechazo_anterior.fecha)}</span>
                                        </blockquote>
                                        {p.rechazo_anterior.id_puesta_anterior && (
                                            <Button variant="outline" size="sm" className="w-fit" onClick={() => onAbrirOtra?.(p.rechazo_anterior!.id_puesta_anterior!)}>
                                                Ver la rechazada (N° {p.rechazo_anterior.id_puesta_anterior})
                                            </Button>
                                        )}
                                    </Ahora>
                                )}

                                {p.estado === 'POR_RELLENAR' && (
                                    <Ahora tono="aviso" titulo="La rellena el muestreador" icono={<IconDeviceMobile size={18} />}>
                                        <p>
                                            <b>{p.muestreador || 'El muestreador'}</b> firmó la recepción de <b>{p.codigo_equipo}</b>
                                            {p.fuera_servicio_mientras ? <>, que queda <b>Fuera de Servicio</b> hasta el visto bueno de Gestión de Calidad</> : ''}
                                            {' '}y tiene que rellenarla desde <b>ADL SAMPLING</b>. Después la firma el Área Técnica y Gestión de Calidad da el visto bueno.
                                        </p>
                                        {p.puede_rellenar && (
                                            <>
                                                <Button variant="outline" className="mt-1 w-fit gap-1.5" disabled={ocupado} onClick={() => onRellenar?.(p)}><IconEdit size={16} /> Rellenar en lugar del muestreador</Button>
                                                <p className="text-xs text-muted-foreground">Si el muestreador no puede rellenarla, el Área Técnica la rellena aquí y después la firma.</p>
                                            </>
                                        )}
                                    </Ahora>
                                )}

                                {p.estado === 'RECHAZADA' && (
                                    <Ahora tono="error" titulo={`Rechazada${p.ultimo_rechazo?.area ? ` por ${NOMBRE_AREA[p.ultimo_rechazo.area]}` : ''}`} icono={<IconArrowBackUp size={18} />}>
                                        {p.ultimo_rechazo && (
                                            <blockquote className="whitespace-pre-wrap border-l-2 border-destructive/50 pl-3">
                                                {p.ultimo_rechazo.observacion}
                                                <span className="mt-1 block text-xs text-muted-foreground">{p.ultimo_rechazo.nombre_usuario || '—'} · {formatearFechaHoraCorta(p.ultimo_rechazo.fecha)}</span>
                                            </blockquote>
                                        )}
                                        {p.reemplazada_por ? (
                                            <>
                                                <p className="text-sm">Queda en el historial. Se creó la <b>puesta en marcha N° {p.reemplazada_por}</b> para corregirla; el equipo sigue Fuera de Servicio hasta su visto bueno.</p>
                                                <Button className="w-fit gap-1.5" onClick={() => onAbrirOtra?.(p.reemplazada_por!)}>Abrir la N° {p.reemplazada_por}</Button>
                                            </>
                                        ) : p.puede_reenviar
                                            ? <Button className="w-fit gap-1.5" disabled={ocupado} onClick={() => setCorrigiendo(true)}><IconEdit size={16} /> Corregir y reenviar</Button>
                                            : <p className="text-xs text-muted-foreground">La corrige y reenvía quien la creó{p.nombre_crea ? ` (${p.nombre_crea})` : ''}.</p>}
                                    </Ahora>
                                )}

                                {aprobada && (
                                    <Ahora tono="ok" titulo="Aprobada" icono={<IconCircleCheck size={18} />}>
                                        <p>Tiene las dos firmas y quedó en el historial del equipo y en el Archivo de Fichas.</p>
                                    </Ahora>
                                )}

                                {p.estado === 'ANULADA' && (
                                    <Ahora tono="error" titulo="Anulada" icono={<IconBan size={18} />}>
                                        <p className="whitespace-pre-wrap">{p.motivo_anulacion}</p>
                                    </Ahora>
                                )}

                                {/* Gestión de Calidad ve su visto bueno desde el inicio; se habilita cuando firma el Área Técnica */}
                                {calidadEsperando && (
                                    <Ahora tono="espera" titulo="Su visto bueno · Gestión de Calidad" icono={<IconSignature size={18} />}>
                                        <div className="pointer-events-none max-w-md select-none opacity-45" aria-disabled>
                                            <CampoFirma titulo="Su firma" nombre={user?.name || ''} guardada={miFirma} usarGuardadaInicial={false} onChange={() => undefined} />
                                        </div>
                                        <div className="flex flex-wrap items-center gap-3">
                                            <Button className="w-fit" disabled>Firmar visto bueno</Button>
                                            <span className="text-xs text-muted-foreground">
                                                {p.estado === 'POR_RELLENAR'
                                                    ? 'Se habilita cuando el muestreador la rellene y la firme el Área Técnica. Le llegará un aviso.'
                                                    : 'Se habilita cuando firme el Área Técnica. Le llegará un aviso.'}
                                            </span>
                                        </div>
                                    </Ahora>
                                )}

                                {pendiente && !calidadEsperando && (
                                    <Ahora tono="accion" titulo="Firmar" icono={<IconSignature size={18} />}>
                                        {/* Por Medio Ambiente también firma un muestreador con competencias */}
                                        {!p.firmas.TECNICA.firmada && !!firmantes?.muestreadores.length && rolesFirmables.includes('TECNICA') && (
                                            <label className="flex max-w-md flex-col gap-1 text-xs text-muted-foreground">
                                                Quién firma por Medio Ambiente
                                                <Combobox
                                                    value={muestreador}
                                                    onValueChange={(v) => { setMuestreador(v); setFirma({ imagen: null, usar: false }); setClaveFirma((k) => k + 1); }}
                                                    options={[{ value: '', label: `Yo (${user?.name || 'usuario conectado'})` }, ...firmantes.muestreadores.map((m) => ({ value: String(m.id_muestreador), label: `${m.nombre} · muestreador con competencias` }))]}
                                                    placeholder="Quién firma"
                                                />
                                            </label>
                                        )}
                                        {rolesFirmables.length > 0 ? (
                                            <>
                                                <div className="max-w-md">
                                                    <CampoFirma
                                                        key={claveFirma}
                                                        ref={firmaRef}
                                                        titulo={muestreadorElegido ? `Firma de ${muestreadorElegido.nombre}` : 'Su firma'}
                                                        nombre={muestreadorElegido ? muestreadorElegido.nombre : (user?.name || '')}
                                                        guardada={muestreadorElegido ? null : miFirma}
                                                        importable={!!muestreadorElegido}
                                                        usarGuardadaInicial={false}
                                                        onChange={(f, usar) => setFirma({ imagen: f, usar })}
                                                    />
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {rolesFirmables.map((rol) => (
                                                        <Button key={rol} disabled={!firmaLista || ocupado} onClick={() => firmar(rol)}>
                                                            {rol === 'CALIDAD' && p.secuencial ? 'Firmar visto bueno' : `Firmar por ${NOMBRE_AREA[rol]}`}
                                                        </Button>
                                                    ))}
                                                    <Button type="button" variant="outline" className="gap-1.5" disabled={ocupado} onClick={() => setQrAbierto(true)}>
                                                        <IconDeviceMobile size={15} /> Con el celular (QR)
                                                    </Button>
                                                </div>
                                                <FirmaCelularDialog
                                                    open={qrAbierto}
                                                    onClose={() => setQrAbierto(false)}
                                                    titulo={`Firma · ${p.codigo_equipo || p.nombre_equipo}`}
                                                    subtitulo={muestreadorElegido ? muestreadorElegido.nombre : (user?.name || '')}
                                                    slots={[{ id: 'firma', titulo: 'Firma', nombre: muestreadorElegido ? muestreadorElegido.nombre : (user?.name || ''), firmada: false }]}
                                                    onFirma={(_id, imagen) => { firmaRef.current?.fijar(imagen); setQrAbierto(false); }}
                                                />
                                                <p className="text-[11px] text-muted-foreground">Quien realiza y quien aprueba son personas distintas (salvo Informática).</p>
                                            </>
                                        ) : (
                                            <p className="text-sm text-muted-foreground">
                                                {p.firma_pendiente
                                                    ? `Falta la firma de ${NOMBRE_AREA[p.firma_pendiente]}; usted no tiene ese permiso.`
                                                    : 'No tiene el permiso para firmar las partes pendientes.'}
                                            </p>
                                        )}

                                        {/* Enviar a firmar la parte que falta y que quien mira no puede firmar */}
                                        {rolesParaEnviar.map((rol) => (
                                            <div key={rol} className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3">
                                                {p.asignaciones?.[rol] && enviandoRol !== rol ? (
                                                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                                        <span>{NOMBRE_AREA[rol]}: enviada a <b>{p.asignaciones[rol]!.nombre_destino}</b>, pendiente de su firma.</span>
                                                        <Button type="button" size="sm" variant="outline" onClick={() => abrirEnvio(rol)}>Enviar a otra persona</Button>
                                                    </div>
                                                ) : enviandoRol === rol ? (
                                                    <div className="flex flex-wrap items-end gap-2">
                                                        <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-xs text-muted-foreground">
                                                            Quién firma por {NOMBRE_AREA[rol]}
                                                            <Combobox
                                                                value={destinoElegido}
                                                                onValueChange={setDestinoElegido}
                                                                options={(candidatos || []).map((c) => ({ value: String(c.id_usuario), label: c.nombre }))}
                                                                placeholder={candidatos === null ? 'Cargando…' : 'Seleccione a quién enviar'}
                                                            />
                                                        </label>
                                                        <Button type="button" size="sm" disabled={!destinoElegido || enviando} onClick={confirmarEnvio}>Enviar</Button>
                                                        <Button type="button" size="sm" variant="ghost" onClick={() => setEnviandoRol(null)}>Cancelar</Button>
                                                    </div>
                                                ) : (
                                                    <Button type="button" size="sm" variant="outline" className="w-fit gap-1.5" onClick={() => abrirEnvio(rol)}>
                                                        <IconSend size={14} /> Enviar a firmar a {NOMBRE_AREA[rol]}
                                                    </Button>
                                                )}
                                            </div>
                                        ))}

                                        {/* Rechazo: el área que debe aprobar, con observación obligatoria */}
                                        {p.puede_rechazar && (
                                            rechazando ? (
                                                <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                                                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                                        Observación del rechazo * <span className="text-[11px]">{p.tipo === 'ASIGNACION'
                                                            ? 'Queda en el historial, se avisa al Área Técnica y se crea una nueva puesta en marcha que muestra este motivo. El equipo sigue Fuera de Servicio.'
                                                            : 'Vuelve a quien la creó para corregirla; no entra al historial del equipo.'}</span>
                                                        <Textarea rows={3} maxLength={1000} value={obsRechazo} placeholder="Qué hay que corregir" onChange={(e) => setObsRechazo(e.target.value)} />
                                                    </label>
                                                    <div className="flex flex-wrap justify-end gap-2">
                                                        <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => { setRechazando(false); setObsRechazo(''); }}>Cancelar</Button>
                                                        <Button size="sm" variant="destructive" disabled={!obsRechazo.trim() || ocupado}
                                                            onClick={async () => { if (await ejecutar(() => api.rechazar(p.id_puesta_marcha, obsRechazo.trim()), 'Puesta en marcha rechazada')) { setRechazando(false); setObsRechazo(''); } }}>
                                                            <IconX size={14} /> Rechazar
                                                        </Button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <Button type="button" size="sm" variant="outline" className="w-fit gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={ocupado} onClick={() => setRechazando(true)}>
                                                    <IconX size={14} /> Rechazar puesta en marcha
                                                </Button>
                                            )
                                        )}
                                    </Ahora>
                                )}

                                {/* ── Firmas ── */}
                                <Seccion titulo="Firmas" icono={<IconSignature size={15} />}>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                        {(p.secuencial ? ['TECNICA', 'CALIDAD'] as AreaPuestaMarcha[] : [p.area_realiza, valida]).map((a, i) => {
                                            const f = p.firmas[a];
                                            const espera = p.estado === 'POR_RELLENAR' ? 'Cuando el muestreador la rellene' : !enSuTurno(a) ? 'Después del Área Técnica' : p.asignaciones?.[a] ? `Enviada a ${p.asignaciones[a]!.nombre_destino}` : 'Pendiente';
                                            return (
                                                <div key={a} className={cn('flex items-start gap-3 rounded-lg border p-3', f.firmada ? 'border-success/40 bg-success/5' : 'border-border')}>
                                                    <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold', f.firmada ? 'bg-success text-white' : 'bg-muted text-muted-foreground')}>
                                                        {f.firmada ? <IconCheck size={15} /> : i + 1}
                                                    </span>
                                                    <span className="min-w-0">
                                                        <span className="block text-xs text-muted-foreground">{NOMBRE_AREA[a]} · {a === p.area_realiza ? 'realiza' : (p.secuencial ? 'visto bueno' : 'valida')}</span>
                                                        {f.firmada
                                                            ? <span className="block text-sm font-medium">{f.nombre}<span className="block text-xs font-normal text-muted-foreground">{f.fecha ? formatearFechaHoraCorta(f.fecha) : ''}</span></span>
                                                            : <span className="block text-sm text-muted-foreground">{espera}</span>}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </Seccion>

                                {/* ── Lo registrado ── */}
                                {datosLlenos && (
                                    <Seccion titulo="Lo registrado" icono={<IconClipboardList size={15} />}>
                                        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                                            <Dato etiqueta="Recepción">{p.estado_recepcion === 'CUMPLE' ? 'Cumple' : 'No cumple'}</Dato>
                                            <Dato etiqueta="Funcionamiento">{p.funcionamiento === 'OPERATIVO' ? 'Operativo' : 'No operativo'}</Dato>
                                            <Dato etiqueta="La realiza">{NOMBRE_AREA[p.area_realiza]}</Dato>
                                            <Dato etiqueta="Patrón de referencia">{p.patron_referencia || '—'}</Dato>
                                            {p.fecha_calibracion && <Dato etiqueta="Fecha de calibración (proveedor)">{dmy(p.fecha_calibracion)}</Dato>}
                                            {p.verificacion_tipo && <Dato etiqueta="Verificación vinculada">{p.verificacion_tipo === 'TEMPERATURA' ? 'Temperatura' : 'Sonda caudal'} {p.verificacion_codigo} · {dmy(p.verificacion_fecha)}</Dato>}
                                            <Dato etiqueta="Observación" ancho>{p.observacion}</Dato>
                                        </dl>
                                    </Seccion>
                                )}

                                {/* ── Documentos asociados ── */}
                                <Seccion
                                    titulo="Documentos asociados"
                                    icono={<IconPaperclip size={15} />}
                                    accion={puedeDocumentos && !adjuntando ? <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setAdjuntando(true)}><IconPlus size={14} /> Adjuntar</Button> : undefined}
                                >
                                    {p.adjuntos.length === 0 && !adjuntando && (
                                        <p className="text-sm text-muted-foreground">Sin documentos. Se pueden adjuntar después, cuando el proveedor los entregue.</p>
                                    )}
                                    {p.adjuntos.length > 0 && (
                                        <ul className="divide-y divide-border rounded-lg border border-border">
                                            {p.adjuntos.map((a) => (
                                                <li key={a.id_adjunto} className="flex items-start gap-2 px-3 py-2 text-sm">
                                                    <IconFileTypePdf size={18} className="mt-0.5 shrink-0 text-muted-foreground" />
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block truncate font-medium">{a.documento}</span>
                                                        <span className="block truncate text-xs text-muted-foreground">{a.archivo_nombre}{a.nombre_usuario ? ` · ${a.nombre_usuario}` : ''}</span>
                                                        {a.observacion && <span className="mt-0.5 block text-xs">{a.observacion}</span>}
                                                    </span>
                                                    <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" title="Descargar" onClick={() => api.descargarAdjunto(a)}><IconDownload size={15} /></Button>
                                                    {puedeDocumentos && (
                                                        <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive" title="Quitar" disabled={ocupado} onClick={() => ejecutar(() => api.eliminarAdjunto(a.id_adjunto), 'Documento quitado')}><IconTrash size={15} /></Button>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    {puedeDocumentos && adjuntando && (
                                        <div className="grid gap-2 rounded-lg bg-muted/40 p-3 sm:grid-cols-2">
                                            <Input placeholder="Qué documento es (ej. Informe de mantención)" value={documento} maxLength={200} onChange={(e) => setDocumento(e.target.value)} />
                                            <Input ref={archivo} type="file" accept="application/pdf,image/*" />
                                            <div className="flex justify-end gap-2 sm:col-span-2">
                                                <Button variant="ghost" onClick={() => { setAdjuntando(false); setDocumento(''); }}>Cancelar</Button>
                                                <Button disabled={!documento.trim() || ocupado} onClick={async () => { await adjuntar(); }}>Adjuntar documento</Button>
                                            </div>
                                        </div>
                                    )}
                                    {!puedeDocumentos && p.estado !== 'ANULADA' && p.secuencial && (
                                        <p className="text-xs text-muted-foreground">Los adjunta Gestión de Calidad.</p>
                                    )}
                                    {aprobada && !p.secuencial && !p.puede_editar && (
                                        <p className="text-xs text-muted-foreground">Ya aprobada: adjuntar o quitar documentos requiere el permiso «Puesta en Marcha: editar».</p>
                                    )}
                                </Seccion>

                                {/* ── Registro de pasos ── */}
                                {!!p.eventos?.length && <RegistroPasos eventos={p.eventos} />}

                                {/* ── Registro interno (solo Gestión de Calidad) ── */}
                                {p.puede_editar && (
                                    <Seccion
                                        titulo="Registro interno"
                                        icono={<IconLock size={15} />}
                                        nota="Solo con «Puesta en Marcha: editar»"
                                        accion={<Button size="sm" variant="ghost" className="h-8" onClick={registro ? () => setRegistro(null) : verRegistro}>{registro ? 'Ocultar' : 'Ver'}</Button>}
                                    >
                                        {registro && (registro.length === 0
                                            ? <p className="text-sm text-muted-foreground">Sin movimientos registrados.</p>
                                            : (
                                                <ul className="space-y-2 text-sm">
                                                    {registro.map((r, i) => (
                                                        <li key={i} className="border-l-2 border-border pl-3">
                                                            <span className="block text-xs text-muted-foreground">{formatearFechaHoraCorta(r.fecha_registro)} · {r.nombre_usuario || '—'}</span>
                                                            {r.descripcion_humana}
                                                        </li>
                                                    ))}
                                                </ul>
                                            ))}
                                    </Seccion>
                                )}
                            </>
                        )}
                    </div>

                    {/* ── Derecha: el formulario OI-FoGe-42 como una hoja sobre el escritorio ── */}
                    {!editandoAlgo && (
                        <aside className="hidden min-h-0 flex-col border-l border-border bg-muted/50 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:14px_14px] lg:flex">
                            <div className="flex items-center justify-between gap-2 border-b border-border bg-card/80 px-4 py-2.5 backdrop-blur">
                                <span className="min-w-0">
                                    <span className="block text-sm font-semibold">Formulario OI-FoGe-42</span>
                                    <span className="block text-xs text-muted-foreground">
                                        {p.estado === 'POR_RELLENAR' ? 'Se completa al rellenarla' : aprobada ? 'Firmado y archivado' : 'Como va quedando'}
                                    </span>
                                </span>
                                <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => verPdf(p)}><IconArrowsMaximize size={14} /> Abrir</Button>
                            </div>
                            <div className="min-h-0 flex-1 p-4">
                                <div className="h-full overflow-hidden rounded-md bg-white shadow-[0_1px_2px_rgba(0,0,0,0.06),0_12px_32px_-8px_rgba(15,40,70,0.25)] ring-1 ring-black/5">
                                    {formato
                                        ? <iframe title="Formulario OI-FoGe-42" src={`${formato}#toolbar=0&navpanes=0&view=FitH`} className="h-full w-full" />
                                        : <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Cargando formulario…</div>}
                                </div>
                            </div>
                        </aside>
                    )}
                </div>

                {/* ── Pie: acciones generales ── */}
                <DialogFooter className="flex-row flex-wrap items-center gap-2 border-t border-border bg-card px-5 py-3 sm:justify-between sm:px-7">
                    {anulando ? (
                        <div className="flex w-full flex-wrap items-center gap-2">
                            <Input className="min-w-0 flex-1" placeholder="Observación de la anulación (obligatoria)" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} autoFocus />
                            <Button variant="destructive" disabled={!motivo.trim() || ocupado} onClick={() => ejecutar(() => api.anular(p.id_puesta_marcha, motivo.trim()), 'Puesta en marcha anulada')}>Confirmar anulación</Button>
                            <Button variant="ghost" onClick={() => setAnulando(false)}>Cancelar</Button>
                        </div>
                    ) : (
                        <>
                            <div className="flex flex-wrap gap-2">
                                <Button variant="outline" className="gap-1.5 lg:hidden" onClick={() => verPdf(p)}><IconFileTypePdf size={15} /> Ver PDF</Button>
                                {p.puede_editar && p.estado !== 'POR_RELLENAR' && !editandoAlgo && (
                                    <Button variant="outline" className="gap-1.5" onClick={() => setEditando(true)}><IconEdit size={15} /> Editar</Button>
                                )}
                                {p.puede_anular && (
                                    <Button variant="ghost" className="gap-1.5 text-destructive hover:bg-destructive/10" onClick={() => setAnulando(true)}><IconBan size={15} /> Anular</Button>
                                )}
                            </div>
                            <Button variant="ghost" disabled={ocupado} onClick={onClose}>Cerrar</Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

const ACCION_PASO: Record<EventoPuestaMarcha['accion'], string> = {
    CREADA: 'Creada', RELLENADA: 'Rellenada', FIRMA: 'Firma', RECHAZO: 'Rechazada', CORRECCION: 'Corregida', REENVIO: 'Reenviada', ANULACION: 'Anulada', APROBACION: 'Aprobada',
};

/** Registro de la puesta en marcha: cada paso con quién, cuándo y su observación (lo rechazado no va al historial del equipo). */
const RegistroPasos: React.FC<{ eventos: EventoPuestaMarcha[] }> = ({ eventos }) => (
    <Seccion titulo="Registro" icono={<IconHistory size={15} />}>
        <ol className="relative ml-1.5 space-y-3 border-l border-border pl-5">
            {eventos.map((e) => {
                const malo = e.accion === 'RECHAZO' || e.accion === 'ANULACION';
                const bueno = e.accion === 'APROBACION' || e.accion === 'FIRMA';
                return (
                    <li key={e.id_evento} className="relative text-sm">
                        <span className={cn('absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-card', malo ? 'bg-destructive' : bueno ? 'bg-success' : 'bg-primary/60')} />
                        <span className="font-medium">{ACCION_PASO[e.accion] || e.accion}</span>
                        {e.area && <span className="text-muted-foreground"> · {NOMBRE_AREA[e.area]}</span>}
                        <span className="block text-xs text-muted-foreground">{e.nombre_usuario || '—'} · {formatearFechaHoraCorta(e.fecha)}</span>
                        {e.observacion && <span className="mt-0.5 block whitespace-pre-wrap text-[13px]">{e.observacion}</span>}
                    </li>
                );
            })}
        </ol>
    </Seccion>
);

// ─── Piezas del detalle ─────────────────────────────────────────────────────

const Chip: React.FC<{ icono: React.ReactNode; children: React.ReactNode }> = ({ icono, children }) => (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-muted-foreground">
        {icono}{children}
    </span>
);

const Seccion: React.FC<{ titulo: string; icono: React.ReactNode; nota?: string; accion?: React.ReactNode; children?: React.ReactNode }> = ({ titulo, icono, nota, accion, children }) => (
    <section className="rounded-xl border border-border bg-card p-4">
        <header className={cn('flex items-center justify-between gap-2', children ? 'mb-3' : '')}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <span className="text-muted-foreground">{icono}</span>{titulo}
                {nota && <span className="text-xs font-normal text-muted-foreground">· {nota}</span>}
            </h3>
            {accion}
        </header>
        {children}
    </section>
);

const Dato: React.FC<{ etiqueta: string; ancho?: boolean; children: React.ReactNode }> = ({ etiqueta, ancho, children }) => (
    <div className={cn('min-w-0', ancho && 'sm:col-span-2')}>
        <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{etiqueta}</dt>
        <dd className="mt-0.5 whitespace-pre-wrap text-sm">{children}</dd>
    </div>
);

const TONO_AHORA = {
    aviso: 'border-warning/50 bg-warning/[0.06] [--acento:var(--color-warning)]',
    accion: 'border-primary/40 bg-primary/[0.04] [--acento:var(--color-primary)]',
    espera: 'border-border bg-muted/30 [--acento:var(--color-muted-foreground)]',
    error: 'border-destructive/40 bg-destructive/[0.05] [--acento:var(--color-destructive)]',
    ok: 'border-success/40 bg-success/[0.06] [--acento:var(--color-success)]',
} as const;

/** Lo que pasa ahora con la puesta en marcha y lo que puede hacer quien la mira: una sola tarjeta destacada. */
const Ahora: React.FC<{ tono: keyof typeof TONO_AHORA; titulo: string; icono: React.ReactNode; children: React.ReactNode }> = ({ tono, titulo, icono, children }) => (
    <section className={cn('relative overflow-hidden rounded-xl border p-4 pl-5', TONO_AHORA[tono])}>
        <span className="absolute inset-y-0 left-0 w-1 bg-[var(--acento)]" />
        <h3 className="mb-2 flex items-center gap-2 text-base font-semibold"><span className="text-[var(--acento)]">{icono}</span>{titulo}</h3>
        <div className="flex flex-col gap-3 text-sm leading-relaxed">{children}</div>
    </section>
);

const CORTO: Record<AreaPuestaMarcha, string> = { TECNICA: 'Área Técnica', CALIDAD: 'Gestión de Calidad' };

/** El recorrido de la puesta en marcha: qué pasos ya están, cuál toca y cuáles faltan. */
const Pasos: React.FC<{ p: PuestaMarchaDetalle }> = ({ p }) => {
    const valida: AreaPuestaMarcha = p.area_realiza === 'TECNICA' ? 'CALIDAD' : 'TECNICA';
    const pasos: { titulo: string; detalle: string; hecho: boolean }[] = p.secuencial
        ? [
            { titulo: 'Recepción', detalle: 'Firmada por el muestreador', hecho: true },
            { titulo: 'Rellenada', detalle: 'Muestreador · ADL SAMPLING', hecho: p.estado !== 'POR_RELLENAR' },
            { titulo: 'Firma', detalle: 'Área Técnica', hecho: p.firmas.TECNICA.firmada },
            { titulo: 'Visto bueno', detalle: 'Gestión de Calidad', hecho: p.firmas.CALIDAD.firmada },
            { titulo: 'Aprobada', detalle: 'Historial del equipo', hecho: p.estado === 'APROBADA' },
        ]
        : [
            { titulo: 'Registrada', detalle: CORTO[p.area_realiza], hecho: true },
            { titulo: 'Firma', detalle: CORTO[p.area_realiza], hecho: p.firmas[p.area_realiza].firmada },
            { titulo: 'Valida', detalle: CORTO[valida], hecho: p.firmas[valida].firmada },
            { titulo: 'Aprobada', detalle: 'Historial del equipo', hecho: p.estado === 'APROBADA' },
        ];
    const actual = p.estado === 'ANULADA' || p.estado === 'APROBADA' ? -1 : pasos.findIndex((x) => !x.hecho);
    const rechazada = p.estado === 'RECHAZADA';
    return (
        <ol className="mt-5 grid gap-y-3" style={{ gridTemplateColumns: `repeat(${pasos.length}, minmax(0, 1fr))` }}>
            {pasos.map((x, i) => {
                const esActual = i === actual;
                return (
                    <li key={x.titulo + i} className="relative flex flex-col items-center px-1 text-center">
                        {i > 0 && <span className={cn('absolute right-1/2 top-[13px] h-0.5 w-full -translate-x-[14px]', x.hecho || esActual ? 'bg-primary/50' : 'bg-border')} />}
                        <span className={cn(
                            'relative z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold transition-colors',
                            x.hecho ? 'border-success bg-success text-white'
                                : esActual ? (rechazada ? 'border-destructive bg-destructive/10 text-destructive' : 'border-primary bg-card text-primary shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-primary)_18%,transparent)]')
                                    : p.estado === 'ANULADA' ? 'border-border bg-muted text-muted-foreground/60' : 'border-border bg-card text-muted-foreground',
                        )}>
                            {x.hecho ? <IconCheck size={14} /> : rechazada && esActual ? <IconX size={13} /> : i + 1}
                        </span>
                        <span className={cn('mt-1.5 text-xs font-semibold', esActual ? (rechazada ? 'text-destructive' : 'text-primary') : x.hecho ? 'text-foreground' : 'text-muted-foreground')}>
                            {rechazada && esActual ? 'Rechazada' : x.titulo}
                        </span>
                        <span className="hidden text-[11px] text-muted-foreground sm:block">{x.detalle}</span>
                    </li>
                );
            })}
        </ol>
    );
};

// Edición por Gestión de Calidad (también ya aprobada). Lo que cambie queda en el registro interno con el motivo; el
// historial del equipo no se reescribe (para complementarlo, se adjunta un documento con su observación).
const EditarPuestaForm: React.FC<{
    p: PuestaMarchaDetalle;
    ocupado: boolean;
    onCancelar: () => void;
    onGuardar: (cambios: EdicionPuestaMarcha) => void;
    /** «reenvio»: quien la creó corrige la rechazada y la reenvía (el comentario es opcional). */
    modo?: 'edicion' | 'reenvio';
}> = ({ p, ocupado, onCancelar, onGuardar, modo = 'edicion' }) => {
    const reenvio = modo === 'reenvio';
    const [fecha, setFecha] = useState(p.fecha);
    const [recepcion, setRecepcion] = useState(p.estado_recepcion);
    const [funcionamiento, setFuncionamiento] = useState(p.funcionamiento);
    const [patron, setPatron] = useState(p.patron_referencia || '');
    const [observacion, setObservacion] = useState(p.observacion);
    const [motivo, setMotivo] = useState('');
    // Vista previa (derecha): el formulario OI-FoGe-42 con logo, encabezado y firmas, con los cambios aplicados.
    const [previa, setPrevia] = useState<string | null>(null);
    const [generando, setGenerando] = useState(false);
    useEffect(() => {
        let vigente = true;
        const t = setTimeout(async () => {
            setGenerando(true);
            try {
                const url = await api.vistaPreviaEdicionUrl(p.id_puesta_marcha, {
                    fecha, estado_recepcion: recepcion, funcionamiento, patron_referencia: patron, observacion,
                });
                if (!vigente) { URL.revokeObjectURL(url); return; }
                setPrevia((antes) => { if (antes) URL.revokeObjectURL(antes); return url; });
            } catch { /* la vista previa queda como estaba */ }
            finally { if (vigente) setGenerando(false); }
        }, 500);
        return () => { vigente = false; clearTimeout(t); };
    }, [p.id_puesta_marcha, fecha, recepcion, funcionamiento, patron, observacion]);
    useEffect(() => () => { setPrevia((antes) => { if (antes) URL.revokeObjectURL(antes); return null; }); }, []);
    const chip = (activo: boolean) => cn('min-w-[90px] rounded-md border px-2 py-1 text-xs transition-colors', activo ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted');

    return (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3 self-start rounded-lg border border-primary/40 p-3 text-sm">
            <p className="font-semibold">{reenvio ? 'Corregir y reenviar' : 'Editar puesta en marcha'}</p>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:max-w-[200px]">
                Fecha
                <Input type="date" value={fecha} max={hoyYmd()} onChange={(e) => setFecha(e.target.value)} />
            </label>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                Estado de recepción
                <button type="button" className={chip(recepcion === 'CUMPLE')} onClick={() => setRecepcion('CUMPLE')}>Cumple</button>
                <button type="button" className={chip(recepcion === 'NO_CUMPLE')} onClick={() => setRecepcion('NO_CUMPLE')}>No Cumple</button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                Funcionamiento
                <button type="button" className={chip(funcionamiento === 'OPERATIVO')} onClick={() => setFuncionamiento('OPERATIVO')}>Operativo</button>
                <button type="button" className={chip(funcionamiento === 'NO_OPERATIVO')} onClick={() => setFuncionamiento('NO_OPERATIVO')}>No Operativo</button>
            </div>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Patrón de referencia
                <Input value={patron} maxLength={300} onChange={(e) => setPatron(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Observación
                <Textarea rows={3} maxLength={1500} value={observacion} onChange={(e) => setObservacion(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                {reenvio
                    ? <>Qué corrigió (opcional) <span className="text-[11px]">Queda en el registro de la puesta en marcha junto al rechazo.</span></>
                    : <>Motivo del cambio * <span className="text-[11px]">Queda en el registro interno (lo ve quien tiene el permiso de editar); no se escribe en el historial del equipo.</span></>}
                <Input value={motivo} maxLength={reenvio ? 1000 : 300} placeholder={reenvio ? 'Ej. se corrigió el patrón de referencia' : 'Ej. corrección de fecha, acción fuera de plazo'} onChange={(e) => setMotivo(e.target.value)} />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={onCancelar} disabled={ocupado}>Cancelar</Button>
                <Button disabled={ocupado || (!reenvio && !motivo.trim()) || !observacion.trim()} onClick={() => onGuardar({
                    fecha, estado_recepcion: recepcion, funcionamiento, patron_referencia: patron.trim(), observacion: observacion.trim(), motivo: motivo.trim(),
                })}>{reenvio ? <><IconSend size={14} /> Reenviar</> : 'Guardar cambios'}</Button>
            </div>
        </div>
        <div className="relative hidden min-h-[70vh] flex-col overflow-hidden rounded-lg border border-border bg-muted/30 lg:flex">
            <div className="flex items-center justify-between border-b border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
                <span>Vista previa · OI-FoGe-42</span>
                {generando && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />}
            </div>
            {previa
                ? <iframe title="Vista previa del formulario OI-FoGe-42" src={`${previa}#toolbar=0&navpanes=0&view=FitH`} className="min-h-0 w-full flex-1 bg-white" />
                : <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Generando vista previa…</div>}
        </div>
        </div>
    );
};

export default GcPuestaMarchaPage;
