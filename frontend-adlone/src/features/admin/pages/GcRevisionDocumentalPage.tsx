import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    IconCalendarCheck, IconPlus, IconTrash, IconDeviceFloppy, IconInfoCircle, IconEdit, IconFileText, IconCalendarStats,
    IconFileOff, IconPaperclip, IconEye, IconSearch, IconUsers, IconX,
} from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useNavStore } from '../../../store/navStore';
import { ProgramaMantencionDialog } from '../components/ProgramaMantencionDialog';
import { EditarDocumentoDialog } from '../components/EditarEncabezadoDialog';
import { ObsoletarFormatoDialog, type FormatoAObsoletar } from '../components/ObsoletarFormatoDialog';
import {
    revisionDocumentalService as api, type RevisionesDocumentales, type DocumentoControlado, type VersionDocumento,
} from '../services/revisionDocumental.service';
import { BotonRecargar } from '@/components/common/BotonRecargar';
import { SeccionRecargable } from '@/components/common/SeccionRecargable';
import { useRecargaSeccion } from '@/components/common/useRecargaSeccion';

// Revisión documental, en tres pestañas:
//   · Formatos de Calidad: los formularios que genera ADL One (equipos, auditorías, verificaciones). Su encabezado
//     (Versión, Fecha Vigencia, Fecha Revisión) se edita aquí y sale en cada PDF.
//   · Fichas de Contrataciones: los formularios OI-FoGe-Rhu sobre los que Contrataciones llena cada ficha. Su encabezado
//     viene impreso en el PDF.
//   · Revisión anual: la fecha en que inicia cada revisión (la Fecha Revisión que rige para los formatos de Calidad).
// En las dos primeras, «Dejar obsoleto» pide la observación y el documento nuevo del mismo código; el anterior queda
// tachado en rojo con su observación.

interface Props {
    onBack: () => void;
}

type Pestana = 'calidad' | 'contrataciones' | 'anual';

const dmy = (ymd: string | null | undefined) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const plano = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Abre un PDF o imagen en otra pestaña; otro tipo de archivo se descarga. */
const abrirArchivo = (blob: Blob, nombre: string) => {
    const url = URL.createObjectURL(blob);
    if (/^(application\/pdf|image\/)/.test(blob.type)) window.open(url, '_blank', 'noopener');
    else { const a = document.createElement('a'); a.href = url; a.download = nombre; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** Una fila de las tablas de formatos, ya con lo que se muestra. */
interface Fila {
    codigo: string;
    nombre: string;
    version: string | null;
    vigencia: string | null; // dd/mm/aaaa
    revision: string | null; // dd/mm/aaaa
    propia?: boolean;
    versiones: VersionDocumento[];
    acciones: React.ReactNode;
}

export const GcRevisionDocumentalPage: React.FC<Props> = ({ onBack }) => {
    const { setActiveSubmodule } = useNavStore();
    const { hasPermission } = useAuth();
    const { showToast } = useToast();
    const puede = hasPermission('GC_EQUIPOS') || hasPermission('MA_A_GEST_EQUIPO');

    const [datos, setDatos] = useState<RevisionesDocumentales | null>(null);
    const [cargando, setCargando] = useState(true);
    const [pestana, setPestana] = useState<Pestana>('calidad');
    const [busqueda, setBusqueda] = useState('');
    const [editando, setEditando] = useState<DocumentoControlado | null>(null);
    const [obsoletando, setObsoletando] = useState<FormatoAObsoletar | null>(null);
    const [programa, setPrograma] = useState<number | null>(null); // programa de mantención (OI-FoGe-23) abierto para ese año
    const [abriendo, setAbriendo] = useState<string | null>(null);

    // Lee los datos; true si lo logró (el botón «Actualizar» no muestra «Actualizado» si falla).
    const leer = useCallback(async () => {
        try {
            setDatos(await api.listar());
            return true;
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo leer la revisión documental' });
            return false;
        }
    }, [showToast]);
    const cargar = useCallback(async () => {
        setCargando(true);
        try { await leer(); } finally { setCargando(false); }
    }, [leer]);
    useEffect(() => { cargar(); }, [cargar]);
    const { recargando, version, recargar } = useRecargaSeccion(leer);

    const documentos = useMemo(() => datos?.documentos ?? [], [datos]);
    const fichas = useMemo(() => datos?.fichas ?? [], [datos]);
    const revisiones = datos?.revisiones ?? [];
    const vigente = revisiones.find((r) => r.vigente);
    const puedeObsoletar = puede && !!datos?.versiones_editables;
    const obsoletos = [...documentos, ...fichas].reduce((n, d) => n + (d.versiones ?? []).filter((v) => v.estado === 'OBSOLETO').length, 0);

    const coincide = useCallback((codigo: string, nombre: string) => {
        const q = plano(busqueda.trim());
        return !q || plano(codigo).includes(q) || plano(nombre).includes(q);
    }, [busqueda]);

    const abrir = async (clave: string, obtener: () => Promise<Blob>, nombre: string) => {
        setAbriendo(clave);
        try { abrirArchivo(await obtener(), nombre); }
        catch (e) { showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir el documento' }); }
        finally { setAbriendo(null); }
    };

    // ── Filas de cada pestaña ──
    const botonVer = (clave: string, titulo: string, obtener: () => Promise<Blob>, nombre: string) => (
        <Button size="icon" variant="ghost" className="h-8 w-8" title={titulo} aria-label={titulo} disabled={abriendo === clave}
            onClick={() => abrir(clave, obtener, nombre)}><IconEye size={15} /></Button>
    );
    const botonObsoleto = (f: FormatoAObsoletar) => puedeObsoletar && (
        <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive"
            title="Dejar obsoleto y subir el nuevo" aria-label={`Dejar obsoleto ${f.codigo}`} onClick={() => setObsoletando(f)}><IconFileOff size={15} /></Button>
    );

    const gruposCalidad = useMemo(() => agrupar(documentos.filter((d) => coincide(d.codigo, d.nombre)), (d) => d.grupo ?? 'Otros formatos'), [documentos, coincide]);
    const filasCalidad = (lista: DocumentoControlado[]): Fila[] => lista.map((d) => ({
        codigo: d.codigo,
        nombre: d.nombre,
        version: d.encabezado.version,
        vigencia: d.encabezado.vigencia,
        revision: d.encabezado.revision,
        propia: !!d.fecha_revision && dmy(d.fecha_revision) === d.encabezado.revision,
        versiones: d.versiones ?? [],
        acciones: <>
            {botonVer(`f-${d.codigo}`, 'Ver el formato en blanco', () => api.formato(d.codigo), `${d.codigo}.pdf`)}
            {d.codigo === 'OI-FoGe-23' && (
                <Button size="icon" variant="ghost" className="h-8 w-8" title="Generar el programa (OI-FoGe-23)" aria-label="Generar el programa" onClick={() => setPrograma(new Date().getFullYear())}><IconCalendarStats size={15} /></Button>
            )}
            {puede && datos?.documentos_editables && (
                <Button size="icon" variant="ghost" className="h-8 w-8" title="Editar encabezado" aria-label={`Editar encabezado de ${d.codigo}`} onClick={() => setEditando(d)}><IconEdit size={15} /></Button>
            )}
            {botonObsoleto({ codigo: d.codigo, nombre: d.nombre, version: d.version, fecha_vigencia: d.fecha_vigencia })}
        </>,
    }));

    const gruposContrataciones = useMemo(() => agrupar(fichas.filter((f) => coincide(f.codigo, f.nombre)), (f) => f.grupo), [fichas, coincide]);
    const filasFicha = (lista: typeof fichas): Fila[] => lista.map((f) => ({
        codigo: f.codigo,
        nombre: f.nombre,
        version: f.version,
        vigencia: f.fecha_vigencia ? dmy(f.fecha_vigencia) : null,
        revision: f.fecha_revision ? dmy(f.fecha_revision) : null,
        versiones: f.versiones,
        acciones: <>
            {f.con_vista && botonVer(`r-${f.codigo}`, 'Ver la ficha vigente', () => api.ficha(f.codigo), `${f.codigo}.pdf`)}
            {botonObsoleto({ codigo: f.codigo, nombre: f.nombre, version: f.version, fecha_vigencia: f.fecha_vigencia, rhu: true, llenaEnAdlone: f.llena_en_adlone })}
        </>,
    }));

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Revisión documental"
                subtitle="Versión, vigencia y revisión de cada formato de Calidad y de cada ficha de Contrataciones."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Calidad', onClick: () => setActiveSubmodule('gc-hub-cal') }, { label: 'Revisión documental' }]}
                rightSection={<BotonRecargar onRecargar={recargar} cargando={cargando} />}
            />

            <SeccionRecargable recargando={recargando}>
            {/* Resumen */}
            <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Resumen icono={<IconCalendarCheck size={18} />} titulo="Revisión anual vigente"
                    valor={vigente ? `${vigente.anio} · desde ${dmy(vigente.fecha_inicio)}` : '—'} onClick={() => setPestana('anual')} />
                <Resumen icono={<IconFileText size={18} />} titulo="Formatos de Calidad" valor={String(documentos.length)} onClick={() => setPestana('calidad')} />
                <Resumen icono={<IconUsers size={18} />} titulo="Fichas de Contrataciones" valor={String(fichas.length)} onClick={() => setPestana('contrataciones')} />
                <Resumen icono={<IconFileOff size={18} />} titulo="Versiones obsoletas" valor={String(obsoletos)} tono={obsoletos ? 'rojo' : undefined} />
            </div>

            {puede && datos && !datos.versiones_editables && (
                <Aviso>Para dejar formatos obsoletos y subir los nuevos falta ejecutar la migración <code>add_documento_control_version.sql</code>.</Aviso>
            )}

            <Tabs value={pestana} onValueChange={(v) => setPestana(v as Pestana)}>
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <TabsList className="h-auto w-full flex-wrap justify-start md:w-auto">
                        <TabsTrigger value="calidad">Formatos de Calidad <Badge variant="outline" className="ml-1.5">{documentos.length}</Badge></TabsTrigger>
                        <TabsTrigger value="contrataciones">Fichas de Contrataciones <Badge variant="outline" className="ml-1.5">{fichas.length}</Badge></TabsTrigger>
                        <TabsTrigger value="anual">Revisión anual</TabsTrigger>
                    </TabsList>
                    {pestana !== 'anual' && (
                        <div className="relative md:w-72">
                            <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por código o nombre" aria-label="Buscar por código o nombre" className="pl-8 pr-8" />
                            {busqueda && (
                                <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><IconX size={14} /></button>
                            )}
                        </div>
                    )}
                </div>

                <TabsContent value="calidad" className="mt-3">
                    <p className="mb-3 text-xs text-muted-foreground">
                        El encabezado de estos formatos sale en cada PDF que genera ADL One. La Fecha Revisión es la de la revisión anual vigente o, si el formato se modificó a mitad de año, la propia.
                    </p>
                    {datos && !datos.documentos_editables && (
                        <Aviso>Se muestran los encabezados actuales. Para poder cambiarlos falta ejecutar la migración <code>add_documentos_control.sql</code>.</Aviso>
                    )}
                    <div key={version} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500"><Grupos grupos={gruposCalidad.map(([g, l]) => [g, filasCalidad(l)])} cargando={cargando} busqueda={busqueda} conRevisionPropia /></div>
                </TabsContent>

                <TabsContent value="contrataciones" className="mt-3">
                    <p className="mb-3 text-xs text-muted-foreground">
                        Las fichas sobre las que Contrataciones llena cada formulario. Versión, vigencia y revisión vienen impresas en el encabezado de cada ficha. Al reemplazar una, las fichas ya completadas se siguen viendo con la versión con que se llenaron.
                    </p>
                    <div key={version} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500"><Grupos grupos={gruposContrataciones.map(([g, l]) => [g, filasFicha(l)])} cargando={cargando} busqueda={busqueda} /></div>
                </TabsContent>

                <TabsContent value="anual" className="mt-3">
                    <RevisionAnual datos={datos} puede={puede} cargando={cargando} onCambio={setDatos} onPrograma={setPrograma} />
                </TabsContent>
            </Tabs>
            </SeccionRecargable>

            {obsoletando && (
                <ObsoletarFormatoDialog doc={obsoletando} onCerrar={() => setObsoletando(null)}
                    onListo={(r) => {
                        setDatos(r);
                        showToast({
                            type: r.aviso || !r.verificado ? 'warning' : 'success',
                            message: r.aviso
                                ?? (r.verificado
                                    ? `${obsoletando.codigo}: la ${obsoletando.version ?? 'versión anterior'} quedó obsoleta y la ${r.version} está vigente`
                                    : `${obsoletando.codigo} reemplazado (no se pudo revisar el código: la lectura de escaneos está apagada en el servidor)`),
                        });
                        setObsoletando(null);
                    }} />
            )}
            {editando && <EditarDocumentoDialog doc={editando} onClose={() => setEditando(null)} onGuardado={setDatos} />}
            {programa !== null && <ProgramaMantencionDialog open anioInicial={programa} onClose={() => setPrograma(null)} />}
        </div>
    );
};

// ── Piezas de la página ──────────────────────────────────────────────────────────────────────────────────────────────

const Resumen: React.FC<{ icono: React.ReactNode; titulo: string; valor: string; tono?: 'rojo'; onClick?: () => void }> = ({ icono, titulo, valor, tono, onClick }) => {
    const contenido = (
        <>
            <span className={tono === 'rojo' ? 'text-destructive' : 'text-primary'}>{icono}</span>
            <span className="min-w-0 text-left">
                <span className="block text-xs text-muted-foreground">{titulo}</span>
                <span className={`block truncate text-sm font-semibold ${tono === 'rojo' ? 'text-destructive' : ''}`}>{valor}</span>
            </span>
        </>
    );
    const clase = 'flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5';
    return onClick
        ? <button type="button" onClick={onClick} className={`${clase} transition-colors hover:bg-muted/50`}>{contenido}</button>
        : <div className={clase}>{contenido}</div>;
};

const Aviso: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <p className="mb-3 flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
        <IconInfoCircle size={16} className="shrink-0" aria-hidden /> <span>{children}</span>
    </p>
);

const SinResultados: React.FC<{ busqueda: string }> = ({ busqueda }) => (
    <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        {busqueda ? <>Ningún formato coincide con «{busqueda}».</> : 'No hay formatos para mostrar.'}
    </p>
);

/** Agrupa una lista en el orden en que aparecen sus grupos (la lista ya viene ordenada por grupo). */
function agrupar<T>(lista: T[], grupoDe: (x: T) => string): [string, T[]][] {
    const mapa = new Map<string, T[]>();
    lista.forEach((x) => mapa.set(grupoDe(x), [...(mapa.get(grupoDe(x)) ?? []), x]));
    return [...mapa.entries()];
}

/** Una sección por grupo, con su tabla de formatos. */
const Grupos: React.FC<{ grupos: [string, Fila[]][]; cargando: boolean; busqueda: string; conRevisionPropia?: boolean }> = ({ grupos, cargando, busqueda, conRevisionPropia }) => {
    if (!cargando && grupos.length === 0) return <SinResultados busqueda={busqueda} />;
    return (
        <>
            {grupos.map(([grupo, filas]) => (
                <section key={grupo} className="mb-5">
                    <h3 className="mb-2 text-sm font-semibold">{grupo} <span className="font-normal text-muted-foreground">· {filas.length}</span></h3>
                    <TablaFormatos filas={filas} cargando={false} conRevisionPropia={conRevisionPropia} />
                </section>
            ))}
        </>
    );
};

/** Tabla de formatos (escritorio) o tarjetas (celular), con las versiones obsoletas bajo cada nombre. */
const TablaFormatos: React.FC<{ filas: Fila[]; cargando: boolean; conRevisionPropia?: boolean }> = ({ filas, cargando, conRevisionPropia }) => {
    if (!cargando && filas.length === 0) return <SinResultados busqueda="" />;
    const revision = (f: Fila) => <>{f.revision ?? '—'}{conRevisionPropia && f.propia && <Badge variant="outline" className="ml-1.5">propia</Badge>}</>;
    return (
        <>
            <div className="flex flex-col gap-2 md:hidden">
                {filas.map((f) => (
                    <div key={f.codigo} className="rounded-xl border border-border bg-card p-3">
                        <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <p className="font-semibold">{f.codigo}</p>
                                <p className="text-xs text-muted-foreground">{f.nombre}</p>
                            </div>
                            <div className="flex shrink-0">{f.acciones}</div>
                        </div>
                        <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                            <div><dt className="text-muted-foreground">Versión</dt><dd className="font-medium">{f.version ?? '—'}</dd></div>
                            <div><dt className="text-muted-foreground">Vigencia</dt><dd className="font-medium">{f.vigencia ?? '—'}</dd></div>
                            <div><dt className="text-muted-foreground">Revisión</dt><dd className="font-medium">{revision(f)}</dd></div>
                        </dl>
                        <Versiones versiones={f.versiones} />
                    </div>
                ))}
            </div>
            <div className="hidden overflow-hidden rounded-xl border border-border md:block">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-40">Código</TableHead>
                            <TableHead>Documento</TableHead>
                            <TableHead className="w-28">Versión</TableHead>
                            <TableHead className="w-32">Fecha Vigencia</TableHead>
                            <TableHead className="w-40">Fecha Revisión</TableHead>
                            <TableHead className="w-36 text-right">Acciones</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {filas.map((f) => (
                            <TableRow key={f.codigo} className="align-top">
                                <TableCell className="whitespace-nowrap font-semibold">{f.codigo}</TableCell>
                                <TableCell>{f.nombre}<Versiones versiones={f.versiones} /></TableCell>
                                <TableCell className="whitespace-nowrap">{f.version ?? '—'}</TableCell>
                                <TableCell className="whitespace-nowrap">{f.vigencia ?? '—'}</TableCell>
                                <TableCell className="whitespace-nowrap">{revision(f)}</TableCell>
                                <TableCell><div className="flex justify-end gap-0.5">{f.acciones}</div></TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>
        </>
    );
};

/**
 * Versiones de un formato bajo su nombre: el archivo vigente (si se subió) y las obsoletas tachadas en rojo, con su
 * observación. Un formato obsoleto ya no se debe usar: solo Gestión de Calidad puede abrir su archivo, como registro.
 */
const Versiones: React.FC<{ versiones?: VersionDocumento[] }> = ({ versiones }) => {
    const { showToast } = useToast();
    if (!versiones?.length) return null;
    const abrir = async (v: VersionDocumento) => {
        try {
            abrirArchivo(await api.archivoVersion(v.id_version), v.nombre_archivo || v.codigo);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir el documento' });
        }
    };
    const vigente = versiones.find((v) => v.estado === 'VIGENTE');
    const obsoletas = versiones.filter((v) => v.estado === 'OBSOLETO');
    return (
        <div className="mt-1.5 flex flex-col gap-1 text-xs">
            {vigente?.con_archivo && (
                <button type="button" onClick={() => abrir(vigente)} className="flex w-fit items-center gap-1 text-primary hover:underline">
                    <IconPaperclip size={12} aria-hidden /> Documento vigente · {vigente.version}
                </button>
            )}
            {obsoletas.map((v) => (
                <div key={v.id_version} className="rounded-md border-l-2 border-destructive bg-destructive/5 px-2 py-1 text-destructive">
                    <span className="line-through decoration-2">{v.version} · vigente desde {dmy(v.fecha_vigencia)}</span>
                    <span className="ml-1.5 font-semibold uppercase">Obsoleto</span>
                    {v.fecha_obsoleto && <span> el {dmy(String(v.fecha_obsoleto).slice(0, 10))}{v.obsoleto_por ? ` por ${v.obsoleto_por}` : ''}</span>}
                    {v.con_archivo && <button type="button" onClick={() => abrir(v)} className="ml-1.5 underline">ver</button>}
                    {v.observacion_obsoleto && <p className="mt-0.5 text-[11px] text-destructive/80">Observación: {v.observacion_obsoleto}</p>}
                </div>
            ))}
        </div>
    );
};

/** Revisión anual: la fecha en que inicia cada año (registrar, corregir o eliminar). */
const RevisionAnual: React.FC<{
    datos: RevisionesDocumentales | null;
    puede: boolean;
    cargando: boolean;
    onCambio: (r: RevisionesDocumentales) => void;
    onPrograma: (anio: number) => void;
}> = ({ datos, puede, cargando, onCambio, onPrograma }) => {
    const { showToast } = useToast();
    const [anio, setAnio] = useState(String(new Date().getFullYear() + 1));
    const [fecha, setFecha] = useState('');
    const [motivo, setMotivo] = useState('');
    const [guardando, setGuardando] = useState(false);
    const [aEliminar, setAEliminar] = useState<number | null>(null);
    const [eliminando, setEliminando] = useState(false);
    const filas = datos?.revisiones ?? [];
    const editable = !!datos?.editable;
    const vigente = filas.find((f) => f.vigente);

    const guardar = async () => {
        setGuardando(true);
        try {
            onCambio(await api.guardar(Number(anio), { fecha_inicio: fecha, motivo: motivo.trim() || undefined }));
            setFecha(''); setMotivo('');
            showToast({ type: 'success', message: `Revisión ${anio} guardada` });
            // La revisión anual actualiza el programa de mantención (OI-FoGe-23) de ese año: se abre para generarlo.
            onPrograma(Number(anio));
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo guardar la fecha de revisión' });
        } finally {
            setGuardando(false);
        }
    };

    const eliminar = async (a: number) => {
        setEliminando(true);
        try {
            onCambio(await api.eliminar(a));
            showToast({ type: 'success', message: `Revisión ${a} eliminada` });
            setAEliminar(null);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo eliminar la revisión' });
        } finally {
            setEliminando(false);
        }
    };

    const botonEliminar = (a: number) => puede && editable && (
        <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => setAEliminar(a)} title="Eliminar esta revisión" aria-label={`Eliminar la revisión ${a}`}>
            <IconTrash size={15} />
        </Button>
    );

    return (
        <>
            {vigente && (
                <div className="mb-4 flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
                    <IconCalendarCheck size={22} className="shrink-0 text-primary" aria-hidden />
                    <p className="text-sm">
                        Hoy rige la <b>revisión {vigente.anio}</b>: inicia el <b>{dmy(vigente.fecha_inicio)}</b>
                        {vigente.fecha_fin ? <> y termina el {dmy(vigente.fecha_fin)}</> : <> y rige hasta que se registre la siguiente</>}.
                        Es la Fecha Revisión de los formatos de Calidad; el historial de equipo usa la del año que muestra.
                    </p>
                </div>
            )}
            {!editable && !cargando && datos && (
                <Aviso>Se muestran las fechas por defecto. Para poder cambiarlas falta ejecutar la migración <code>add_revision_documental.sql</code>.</Aviso>
            )}

            <div className="flex flex-col gap-2 md:hidden">
                {[...filas].reverse().map((f) => (
                    <div key={f.anio} className="flex items-start justify-between gap-2 rounded-xl border border-border bg-card p-3">
                        <div className="min-w-0 text-sm">
                            <div className="font-semibold">Revisión {f.anio} {f.vigente && <Badge variant="success" className="ml-1">Vigente</Badge>}</div>
                            <p className="text-xs text-muted-foreground">Del {dmy(f.fecha_inicio)} {f.fecha_fin ? `al ${dmy(f.fecha_fin)}` : 'en adelante'}</p>
                            {f.motivo && <p className="text-xs text-muted-foreground">{f.motivo}</p>}
                        </div>
                        {botonEliminar(f.anio)}
                    </div>
                ))}
            </div>
            <div className="hidden overflow-hidden rounded-xl border border-border md:block">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Año</TableHead>
                            <TableHead>Fecha de revisión (inicio)</TableHead>
                            <TableHead>Rige hasta</TableHead>
                            <TableHead>Motivo</TableHead>
                            <TableHead className="w-12" />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {[...filas].reverse().map((f) => (
                            <TableRow key={f.anio}>
                                <TableCell className="font-semibold">{f.anio} {f.vigente && <Badge variant="success" className="ml-2">Vigente</Badge>}</TableCell>
                                <TableCell>{dmy(f.fecha_inicio)}</TableCell>
                                <TableCell>{dmy(f.fecha_fin)}</TableCell>
                                <TableCell className="text-muted-foreground">{f.motivo || ''}</TableCell>
                                <TableCell>{botonEliminar(f.anio)}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>

            {puede && editable && (
                <div className="mt-5 rounded-xl border border-border p-4">
                    <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><IconPlus size={15} aria-hidden /> Registrar o corregir una revisión</p>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[110px_180px_1fr_auto] lg:items-end">
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                            Año
                            <Input type="number" value={anio} onChange={(e) => setAnio(e.target.value)} />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                            Fecha en que inicia
                            <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                            Motivo (opcional)
                            <Input value={motivo} maxLength={300} placeholder="Revisión anual, cambio de un documento…" onChange={(e) => setMotivo(e.target.value)} />
                        </label>
                        <Button onClick={guardar} disabled={guardando || !fecha || !anio}>
                            <IconDeviceFloppy size={15} /> Guardar
                        </Button>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">Si el año ya existe, se cambia su fecha. La fecha debe quedar entre la de la revisión anterior y la siguiente.</p>
                </div>
            )}

            <Dialog open={aEliminar !== null} onOpenChange={(o) => { if (!o && !eliminando) setAEliminar(null); }}>
                <DialogContent className="shadcn-scope sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>¿Eliminar la revisión {aEliminar}?</DialogTitle>
                        <DialogDescription>
                            Los formularios de ese año usarán la revisión anterior. Esta acción no se puede deshacer.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="gap-2">
                        <Button variant="outline" onClick={() => setAEliminar(null)} disabled={eliminando}>Cancelar</Button>
                        <Button variant="destructive" onClick={() => aEliminar !== null && eliminar(aEliminar)} disabled={eliminando}>
                            <IconTrash size={15} /> Eliminar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
};

export default GcRevisionDocumentalPage;
