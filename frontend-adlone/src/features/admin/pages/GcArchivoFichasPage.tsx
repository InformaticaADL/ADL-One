import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatearFechaHoraCorta } from '@/lib/fechas';
import { IconSearch, IconFileTypePdf, IconDownload, IconBan, IconArchive, IconSignature, IconX } from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Combobox } from '@/components/ui/combobox';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { DataPagination } from '@/components/ui/pagination';
import { cn } from '@/lib/utils';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useNavStore } from '../../../store/navStore';
import PdfViewerModal from '../../facturacion/components/PdfViewerModal';
import { BotonFormatoFicha } from '../components/BotonFormatoFicha';
import {
    fichasEquipoService as api,
    type FichaArchivo,
    type AnioArchivo,
    type TipoFichaGuardada,
    type EstadoFichaArchivo,
} from '../services/fichasEquipo.service';
import { BotonRecargar } from '@/components/common/BotonRecargar';
import { SeccionRecargable } from '@/components/common/SeccionRecargable';
import { useRecargaSeccion, filaAnimada } from '@/components/common/useRecargaSeccion';

interface Props {
    onBack: () => void;
}

// Archivo de las fichas de equipo guardadas (OI-FoGe-22/24/36/42) de todos los
// equipos. Cada ficha vale para el año en que se emitió (el historial, para el
// año que cubre), así se consulta "las fichas técnicas del 2026" aunque el
// equipo haya cambiado después.
const TIPOS: { value: TipoFichaGuardada; label: string; formato: string }[] = [
    { value: 'tecnica', label: 'Ficha técnica', formato: 'OI-FoGe-22' },
    { value: 'historial', label: 'Historial', formato: 'OI-FoGe-24' },
    { value: 'entrega', label: 'Ficha de entrega', formato: 'OI-FoGe-36' },
    { value: 'recepcion', label: 'Recepción y puesta en marcha', formato: 'OI-FoGe-42' },
    { value: 'caudal', label: 'Verificación sonda caudal', formato: 'OI-FoGe-30' },
];
const SEDES = ['PM', 'VI', 'AY', 'PA'];
const ESTADOS: { value: EstadoFichaArchivo; label: string }[] = [
    { value: 'VIGENTE', label: 'Vigentes' },
    { value: 'ANULADO', label: 'Anuladas' },
    { value: 'TODOS', label: 'Todas' },
];

// Hora guardada por la base (hora local de Chile): se muestra tal cual, sin convertir de zona.
const fechaHora = (v: string | null | undefined) => formatearFechaHoraCorta(v);
const soloFecha = (v: string | null | undefined) => {
    if (!v) return '';
    const s = String(v).slice(0, 10);
    const [a, m, d] = s.split('-');
    return a && m && d ? `${d}/${m}/${a}` : s;
};
const tamano = (b: number | null) => (b ? (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`) : '');

export const GcArchivoFichasPage: React.FC<Props> = ({ onBack }) => {
    const { setActiveSubmodule } = useNavStore();
    const { showToast } = useToast();
    const { hasPermission } = useAuth();
    const puedeAnular = hasPermission('AI_MA_EDITAR_EQUIPO') || hasPermission('GC_EQUIPOS');

    const [anios, setAnios] = useState<AnioArchivo[]>([]);
    const [anio, setAnio] = useState<number | null>(null);
    const [tipo, setTipo] = useState<TipoFichaGuardada | ''>('');
    const [sede, setSede] = useState('');
    const [estado, setEstado] = useState<EstadoFichaArchivo>('VIGENTE');
    const [busqueda, setBusqueda] = useState('');
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(25);
    const [fichas, setFichas] = useState<FichaArchivo[]>([]);
    const [total, setTotal] = useState(0);
    const [disponible, setDisponible] = useState(true);
    const [cargando, setCargando] = useState(false);
    const [pdf, setPdf] = useState<{ url: string; titulo: string } | null>(null);
    const [aAnular, setAAnular] = useState<FichaArchivo | null>(null);
    const [motivo, setMotivo] = useState('');
    const [anulando, setAnulando] = useState(false);

    // La búsqueda se aplica un momento después de dejar de escribir.
    useEffect(() => {
        const t = setTimeout(() => { setQ(busqueda.trim()); setPage(1); }, 350);
        return () => clearTimeout(t);
    }, [busqueda]);

    const cargarAnios = useCallback(async () => {
        try {
            const r = await api.archivoAnios();
            setAnios(r.anios);
        } catch { /* los filtros por año son opcionales */ }
    }, []);

    // → true si leyó el archivo (el botón «Actualizar» muestra «Actualizado» solo entonces).
    const cargar = useCallback(async () => {
        setCargando(true);
        try {
            const r = await api.archivo({ tipo: tipo || undefined, anio: anio ?? undefined, sede: sede || undefined, estado, q: q || undefined, page, limit });
            setDisponible(r.disponible);
            setFichas(r.fichas);
            setTotal(r.total);
            return true;
        } catch (err) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            showToast({ type: 'error', message: msg || 'No se pudo leer el archivo de fichas' });
            return false;
        } finally {
            setCargando(false);
        }
    }, [tipo, anio, sede, estado, q, page, limit, showToast]);
    // «Actualizar» recarga el listado y los años: el listado se atenúa con una barra arriba y sus filas vuelven a entrar animadas.
    const cargarTodo = useCallback(async () => (await Promise.all([cargar(), cargarAnios()]))[0], [cargar, cargarAnios]);
    const { recargando, version, recargar } = useRecargaSeccion(cargarTodo);

    useEffect(() => { cargarAnios(); }, [cargarAnios]);
    useEffect(() => { cargar(); }, [cargar]);

    const cambiar = <T,>(set: React.Dispatch<React.SetStateAction<T>>) => (v: T) => { set(v); setPage(1); };

    const verPdf = async (f: FichaArchivo) => {
        try {
            const r = await api.guardadaPdf(f.id_ficha);
            setPdf({ url: r.url, titulo: `${f.formato} · ${f.codigo_equipo ?? ''}${f.anio ? ` · ${f.anio}` : ''}` });
        } catch {
            showToast({ type: 'error', message: 'No se pudo abrir el PDF' });
        }
    };

    const descargar = async (f: FichaArchivo) => {
        try {
            const r = await api.guardadaPdf(f.id_ficha);
            const a = document.createElement('a');
            a.href = r.url;
            a.download = r.nombre || f.nombre_archivo;
            a.click();
            setTimeout(() => URL.revokeObjectURL(r.url), 10_000);
        } catch {
            showToast({ type: 'error', message: 'No se pudo descargar el PDF' });
        }
    };

    const anular = async () => {
        if (!aAnular || !motivo.trim()) return;
        setAnulando(true);
        try {
            await api.anularGuardada(aAnular.id_ficha, motivo.trim());
            showToast({ type: 'success', message: `Ficha ${aAnular.formato} de ${aAnular.codigo_equipo ?? ''} anulada` });
            setAAnular(null);
            setMotivo('');
            cargar();
            cargarAnios();
        } catch (err) {
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            showToast({ type: 'error', message: msg || 'No se pudo anular la ficha' });
        } finally {
            setAnulando(false);
        }
    };

    const resumenAnio = useMemo(() => anios.find((a) => a.anio === anio) ?? null, [anios, anio]);
    const hayFiltros = !!(anio || tipo || sede || q || estado !== 'VIGENTE');
    const limpiar = () => { setAnio(null); setTipo(''); setSede(''); setEstado('VIGENTE'); setBusqueda(''); setQ(''); setPage(1); };

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Archivo de fichas de equipo"
                subtitle="Fichas guardadas (OI-FoGe-22 / 24 / 36 / 42) de todos los equipos, consultables por año de vigencia."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Medio Ambiente' }, { label: 'Equipos', onClick: () => setActiveSubmodule('gc-hub-mam') }, { label: 'Archivo de fichas' }]}
                rightSection={(
                    <div className="flex flex-wrap items-center gap-2">
                        <BotonFormatoFicha codigos={['OI-FoGe-22', 'OI-FoGe-24', 'OI-FoGe-36', 'OI-FoGe-42', 'OI-FoGe-39', 'OI-FoGe-30']} />
                        <BotonRecargar onRecargar={recargar} cargando={cargando} />
                    </div>
                )}
            />

            {/* Años con fichas: un clic filtra todo el archivo por ese año. */}
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={() => cambiar(setAnio)(null)}
                    className={cn('rounded-full border px-3 py-1 text-sm font-medium transition-colors', anio === null ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted')}
                >
                    Todos los años
                </button>
                {anios.map((a) => (
                    <button
                        key={a.anio}
                        type="button"
                        onClick={() => cambiar(setAnio)(a.anio)}
                        className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium tabular-nums transition-colors', anio === a.anio ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted')}
                        title={TIPOS.map((t) => `${t.label}: ${a.por_tipo[t.value] ?? 0}`).join(' · ')}
                    >
                        {a.anio}
                        <span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground">{a.total}</span>
                    </button>
                ))}
                {anios.length === 0 && disponible && (
                    <span className="text-sm text-muted-foreground">Todavía no hay fichas guardadas. Se guardan desde el equipo con el botón «Guardar» de cada ficha.</span>
                )}
            </div>

            <div className="mb-4 grid grid-cols-2 items-end gap-3 md:flex md:flex-wrap">
                <div className="col-span-2 md:w-64">
                    <p className="mb-1 text-xs text-muted-foreground">Formulario</p>
                    <Combobox
                        value={tipo}
                        onValueChange={(v) => cambiar(setTipo)(v as TipoFichaGuardada | '')}
                        options={[{ value: '', label: 'Todos los formularios' }, ...TIPOS.map((t) => ({ value: t.value, label: `${t.formato} · ${t.label}` }))]}
                        placeholder="Formulario"
                    />
                </div>
                <div className="md:w-36">
                    <p className="mb-1 text-xs text-muted-foreground">Sede</p>
                    <Combobox value={sede} onValueChange={cambiar(setSede)} options={[{ value: '', label: 'Todas' }, ...SEDES.map((s) => ({ value: s, label: s }))]} placeholder="Sede" />
                </div>
                <div className="md:w-36">
                    <p className="mb-1 text-xs text-muted-foreground">Estado</p>
                    <Combobox value={estado} onValueChange={(v) => cambiar(setEstado)(v as EstadoFichaArchivo)} options={ESTADOS} placeholder="Estado" />
                </div>
                <div className="relative col-span-2 min-w-0 md:min-w-[240px] md:flex-1">
                    <p className="mb-1 text-xs text-muted-foreground">Buscar</p>
                    <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-[30px] text-muted-foreground" />
                    <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Código o nombre del equipo, quién la guardó…" className="pl-8" />
                </div>
                {hayFiltros && (
                    <Button variant="ghost" onClick={limpiar}><IconX size={15} /> Limpiar</Button>
                )}
            </div>

            {resumenAnio && (
                <div className="mb-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Vigentes en {resumenAnio.anio}:</span>
                    {TIPOS.map((t) => (
                        <Badge key={t.value} variant="outline" className="font-normal">{t.label}: {resumenAnio.por_tipo[t.value] ?? 0}</Badge>
                    ))}
                </div>
            )}

            {!disponible && (
                <div className="mb-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                    Falta ejecutar la migración <code>add_gc_documentos.sql</code> en la base de datos para guardar y consultar fichas.
                </div>
            )}

            <SeccionRecargable recargando={recargando} className="rounded-md border border-border bg-card">
                {/* Celular: una tarjeta por ficha (tocarla abre el PDF) */}
                <ul key={version} className="divide-y divide-border lg:hidden">
                    {fichas.map((f, i) => {
                        const t = TIPOS.find((x) => x.value === f.tipo);
                        const anulada = f.estado === 'ANULADO';
                        return (
                            <li key={f.id_ficha} className={cn('p-3', anulada && 'opacity-60', filaAnimada(i).className)} style={filaAnimada(i).style} onClick={() => verPdf(f)}>
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <p className="font-semibold">{f.codigo_equipo ?? <span className="text-muted-foreground">(equipo en creación)</span>}</p>
                                        <p className="truncate text-xs text-muted-foreground">{f.nombre_equipo}</p>
                                    </div>
                                    {anulada ? <Badge variant="destructive" title={f.motivo_anulacion ? `${f.motivo_anulacion} (${fechaHora(f.fecha_anulacion)})` : ''}>Anulada</Badge>
                                        : f.en_firma ? <Badge variant="warning" title={f.en_firma.faltan ? `Falta: ${f.en_firma.faltan}` : ''}>En firma · {f.en_firma.firmas} de {f.en_firma.total}</Badge>
                                            : <Badge variant="success">Vigente</Badge>}
                                </div>
                                <p className="mt-1.5 text-xs">
                                    <span className="font-medium">{f.formato}</span> <span className="text-muted-foreground">· {t?.label ?? f.nombre_formulario ?? ''}</span>
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {[f.sede, f.anio, soloFecha(f.fecha_documento), f.nombre_usuario].filter(Boolean).join(' · ')}{f.con_firmas ? ' · con firmas' : ''}
                                </p>
                                <div className="mt-2 flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                    <Button size="sm" variant="outline" onClick={() => verPdf(f)}><IconFileTypePdf size={15} className="text-red-600" /> Ver</Button>
                                    <Button size="sm" variant="outline" onClick={() => descargar(f)}><IconDownload size={15} /> Descargar</Button>
                                    {puedeAnular && !anulada && (
                                        <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => { setAAnular(f); setMotivo(''); }} title="Anular esta ficha">
                                            <IconBan size={16} />
                                        </Button>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
                <Table containerClassName="hidden lg:block">
                    <TableHeader>
                        <TableRow className="hover:bg-transparent">
                            <TableHead>Formulario</TableHead>
                            <TableHead>Equipo</TableHead>
                            <TableHead>Sede</TableHead>
                            <TableHead className="text-center">Año</TableHead>
                            <TableHead>Fecha</TableHead>
                            <TableHead>Guardada por</TableHead>
                            <TableHead>Estado</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody key={version}>
                        {fichas.map((f, i) => {
                            const t = TIPOS.find((x) => x.value === f.tipo);
                            const anulada = f.estado === 'ANULADO';
                            return (
                                <TableRow key={f.id_ficha} className={cn('cursor-pointer', anulada && 'opacity-60', filaAnimada(i).className)} style={filaAnimada(i).style} onClick={() => verPdf(f)}>
                                    <TableCell>
                                        <p className="font-semibold">{f.formato}</p>
                                        <p className="text-xs text-muted-foreground">{t?.label ?? f.nombre_formulario ?? ''}</p>
                                    </TableCell>
                                    <TableCell>
                                        <p className="font-semibold">{f.codigo_equipo ?? <span className="text-muted-foreground">(equipo en creación)</span>}</p>
                                        <p className="max-w-[260px] truncate text-xs text-muted-foreground">{f.nombre_equipo}</p>
                                    </TableCell>
                                    <TableCell>{f.sede ? <Badge variant="outline">{f.sede}</Badge> : null}</TableCell>
                                    <TableCell className="text-center font-medium tabular-nums">{f.anio ?? '—'}</TableCell>
                                    <TableCell className="whitespace-nowrap text-sm">
                                        <p>{soloFecha(f.fecha_documento)}</p>
                                        <p className="text-xs text-muted-foreground">{fechaHora(f.fecha_creacion)}</p>
                                    </TableCell>
                                    <TableCell className="text-sm">
                                        <p>{f.nombre_usuario ?? '—'}</p>
                                        <p className="text-xs text-muted-foreground">{tamano(f.tamano_bytes)}{f.con_firmas ? ' · con firmas' : ''}</p>
                                    </TableCell>
                                    <TableCell>
                                        {anulada ? <Badge variant="destructive" title={f.motivo_anulacion ? `${f.motivo_anulacion} (${fechaHora(f.fecha_anulacion)})` : ''}>Anulada</Badge>
                                            : f.en_firma ? <Badge variant="warning" title={f.en_firma.faltan ? `Falta: ${f.en_firma.faltan}` : ''}>En firma · {f.en_firma.firmas} de {f.en_firma.total}</Badge>
                                                : <Badge variant="success">Vigente</Badge>}
                                        {f.en_firma?.faltan && <p className="mt-1 max-w-[220px] truncate text-[11px] text-muted-foreground" title={f.en_firma.faltan}>Falta: {f.en_firma.faltan}</p>}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => verPdf(f)} title="Ver PDF">
                                                <IconFileTypePdf size={16} className="text-red-600" />
                                            </Button>
                                            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => descargar(f)} title="Descargar PDF">
                                                <IconDownload size={16} className="text-muted-foreground" />
                                            </Button>
                                            {puedeAnular && !anulada && (
                                                <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => { setAAnular(f); setMotivo(''); }} title="Anular esta ficha (queda registrada como anulada)">
                                                    <IconBan size={16} />
                                                </Button>
                                            )}
                                        </div>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
                {!cargando && fichas.length === 0 && (
                    <div className="flex flex-col items-center gap-2 py-12 text-center">
                        <IconArchive size={28} className="text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">
                            {hayFiltros ? 'Ninguna ficha coincide con los filtros.' : 'Aún no hay fichas guardadas en el archivo.'}
                        </p>
                    </div>
                )}
                {total > 0 && (
                    <DataPagination className="border-t border-border px-3 py-2" page={page} pageSize={limit} total={total} onPageChange={setPage} onPageSizeChange={(n) => { setLimit(n); setPage(1); }} />
                )}
            </SeccionRecargable>

            <PdfViewerModal open={!!pdf} onClose={() => setPdf(null)} url={pdf?.url ?? null} title={pdf?.titulo} />

            <Dialog open={!!aAnular} onOpenChange={(o) => { if (!o && !anulando) setAAnular(null); }}>
                <DialogContent className="shadcn-scope sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2"><IconBan size={18} className="text-destructive" /> Anular ficha guardada</DialogTitle>
                        <DialogDescription>
                            {aAnular?.formato} de {aAnular?.codigo_equipo ?? 'equipo en creación'}{aAnular?.anio ? ` (año ${aAnular.anio})` : ''}, guardada el {fechaHora(aAnular?.fecha_creacion)}.
                            Queda registrada como anulada y el PDF se conserva; no se puede deshacer.
                        </DialogDescription>
                    </DialogHeader>
                    <div>
                        <p className="mb-1 text-xs text-muted-foreground">Motivo (obligatorio)</p>
                        <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={300} placeholder="Por qué se anula esta ficha…" autoFocus />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setAAnular(null)} disabled={anulando}>Cancelar</Button>
                        <Button variant="destructive" onClick={anular} disabled={anulando || !motivo.trim()}>
                            <IconSignature size={15} /> {anulando ? 'Anulando…' : 'Anular ficha'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
};

export default GcArchivoFichasPage;
