import React, { useEffect, useState } from 'react';
import { IconUserPlus, IconChevronRight, IconTrash, IconUsersGroup, IconUserCheck, IconSearch } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useConfirmacion } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import { useAuth } from '../../../../contexts/AuthContext';
import { contratacionesService as api, ESTADO_CONTRATACION, type Contratacion } from '../../services/contrataciones.service';
import { PASOS_RUTA, TOTAL_PASOS, formulariosDelPaso, pasoSaltado, type AreaRuta } from '../../utils/rutaIngreso';
import { esAreaInformatica, esAreaCalidad } from '../../utils/areasRoles';

const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

type FormCandidato = { nombre: string; rut: string; correo: string };
const VACIO: FormCandidato = { nombre: '', rut: '', correo: '' };
const tieneDatos = (f: FormCandidato) => !!(f.nombre.trim() || f.rut.trim() || f.correo.trim());

// Lo que se va escribiendo de un candidato nuevo, por cargo. Si la ventana se cierra antes de crearlo, al abrirla otra vez
// sigue ahí (también al salir y volver al cargo). Queda solo en memoria —no en el navegador ni en la base— porque son datos
// personales: se pierde al recargar la página o cerrar sesión, y se borra al crear el proceso.
const borradores = new Map<string, FormCandidato>();

// Personal ya registrado: en todos los cargos se agrega uno a uno; los muestreadores además se traen de una vez desde
// el registro de muestreadores (mae_muestreador).
const CARGOS_CON_REGISTRO = new Set(['gc-contrat-muestreador']);
/** Formularios de toda la ruta del cargo (para el contador «x de N» de los registros previos). */
const totalFormularios = (area: AreaRuta) =>
    PASOS_RUTA.filter((p) => !pasoSaltado(p, area)).reduce((n, p) => n + formulariosDelPaso(p, area).length, 0);
type Filtro = 'todos' | 'en_proceso' | 'competentes' | 'previos' | 'sin_documentos';
const FILTROS: [Filtro, string][] = [['todos', 'Todos'], ['en_proceso', 'En proceso'], ['competentes', 'Competentes'], ['previos', 'Ya trabajaban'], ['sin_documentos', 'Sin documentos']];
const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** RUT o texto sin puntos ni espacios, para buscar escriba como escriba. */
const compacto = (t: string) => t.replace(/[.\s]/g, '');
const iniciales = (n: string) => n.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

/** Una opción grande del diálogo «Agregar persona». */
const OpcionAgregar: React.FC<{ icono: React.ReactNode; titulo: string; texto: string; onClick: () => void; disabled?: boolean }> = ({ icono, titulo, texto, onClick, disabled }) => (
    <button type="button" disabled={disabled} onClick={onClick}
        className="flex items-start gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 disabled:opacity-60">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{icono}</span>
        <span>
            <span className="block text-sm font-semibold">{titulo}</span>
            <span className="block text-xs text-muted-foreground">{texto}</span>
        </span>
    </button>
);

/** Procesos de contratación de un cargo: la lista y el botón para empezar uno nuevo (parte en la entrevista, paso 1). */
export const ProcesosArea: React.FC<{ area: AreaRuta; onAbrir: (id: number) => void }> = ({ area, onAbrir }) => {
    const { showToast } = useToast();
    const { user } = useAuth();
    // Eliminar una contratación solo lo puede hacer Informática (el backend también lo valida).
    const puedeEliminar = esAreaInformatica(user?.roles);
    const [lista, setLista] = useState<Contratacion[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [nuevo, setNuevo] = useState(false);
    const [form, setFormEstado] = useState<FormCandidato>(() => borradores.get(area.id) ?? VACIO);
    const [creando, setCreando] = useState(false);
    const setForm = (f: FormCandidato) => {
        setFormEstado(f);
        if (tieneDatos(f)) borradores.set(area.id, f); else borradores.delete(area.id);
    };
    const hayBorrador = tieneDatos(form);
    const esCalidad = esAreaCalidad(user?.roles);
    const puedeImportar = CARGOS_CON_REGISTRO.has(area.id) && esCalidad;
    // Agregar a alguien que ya trabaja en ADL (registro previo), en cualquier cargo.
    const [registrado, setRegistrado] = useState(false);
    const [formReg, setFormReg] = useState<FormCandidato>(VACIO);
    const [agregando, setAgregando] = useState(false);
    const total = totalFormularios(area);
    const [filtro, setFiltro] = useState<Filtro>('todos');
    const [busqueda, setBusqueda] = useState('');
    const [agregar, setAgregar] = useState(false);
    const pasosCargo = PASOS_RUTA.filter((x) => !pasoSaltado(x, area)).map((x) => x.n);
    const [importando, setImportando] = useState(false);
    const [recarga, setRecarga] = useState(0);

    useEffect(() => {
        let vigente = true;
        api.listar(area.id).then((l) => { if (vigente) setLista(l); })
            .catch((e) => { if (vigente) { setLista([]); setError(mensajeError(e) || 'No se pudieron leer los procesos.'); } });
        return () => { vigente = false; };
    }, [area.id, recarga]);

    // Eliminar del proceso: borra todo lo del candidato sin dejar registro. Pide confirmación porque no se puede deshacer.
    const { confirmar, dialogo } = useConfirmacion();
    const [eliminando, setEliminando] = useState<number | null>(null);
    const eliminar = async (c: Contratacion) => {
        const ok = await confirmar({
            titulo: 'Eliminar del proceso',
            mensaje: (
                <>
                    Se eliminará a <b className="text-foreground">{c.nombre}</b> de este proceso: sus formularios, sus documentos firmados y su carpeta.
                    No queda registro de la eliminación ni del proceso, y no se puede deshacer.
                </>
            ),
            textoConfirmar: 'Eliminar',
            peligro: true,
        });
        if (!ok) return;
        setEliminando(c.id_contratacion);
        try {
            await api.eliminar(c.id_contratacion);
            setLista((l) => (l ?? []).filter((x) => x.id_contratacion !== c.id_contratacion));
            showToast({ type: 'success', message: `${c.nombre} se eliminó del proceso` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo eliminar el proceso' });
        } finally {
            setEliminando(null);
        }
    };

    // Trae a los muestreadores habilitados como «Competente · en monitoreo», sin documentos. No duplica a los ya traídos.
    const importar = async () => {
        const ok = await confirmar({
            titulo: 'Traer muestreadores registrados',
            mensaje: (
                <>
                    Se agregan los muestreadores habilitados que aún no están en la lista, como <b className="text-foreground">Competente · en monitoreo</b>.
                    Quedan sin documentos: después se cargan las fotos o PDF de sus formularios firmados y cada hoja va sola a su formulario.
                </>
            ),
            textoConfirmar: 'Traer',
        });
        if (!ok) return;
        setImportando(true);
        try {
            const { agregados } = await api.importarRegistrados();
            showToast({ type: 'success', message: agregados ? `Se agregaron ${agregados} muestreador(es) registrados` : 'Ya estaban todos en la lista' });
            setRecarga((n) => n + 1);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudieron traer los muestreadores' });
        } finally {
            setImportando(false);
        }
    };
    const agregarRegistrado = async () => {
        setAgregando(true);
        try {
            const p = await api.crearRegistrado({ id_area: area.id, nombre: formReg.nombre.trim(), rut: formReg.rut.trim() || undefined, correo: formReg.correo.trim() || undefined });
            setFormReg(VACIO);
            setRegistrado(false);
            showToast({ type: 'success', message: `${p.nombre} agregado como registro previo: cargue sus documentos` });
            onAbrir(p.id_contratacion);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo agregar a la persona' });
        } finally {
            setAgregando(false);
        }
    };
    const q = sinTildes(busqueda.trim());
    const visibles = (lista ?? []).filter((c) => (!q || sinTildes(c.nombre).includes(q) || compacto(sinTildes(c.rut ?? '')).includes(compacto(q)))
        && (filtro === 'todos'
            || (filtro === 'en_proceso' && ['EN_CURSO', 'PAUSADO'].includes(c.estado))
            || (filtro === 'competentes' && c.estado === 'EN_MONITOREO')
            || (filtro === 'previos' && c.origen === 'REGISTRO_PREVIO')
            || (filtro === 'sin_documentos' && c.origen === 'REGISTRO_PREVIO' && !c.documentos)));
    const hayPrevios = (lista ?? []).some((c) => c.origen === 'REGISTRO_PREVIO');
    const cuentas = {
        enProceso: (lista ?? []).filter((c) => ['EN_CURSO', 'PAUSADO'].includes(c.estado)).length,
        competentes: (lista ?? []).filter((c) => c.estado === 'EN_MONITOREO').length,
        sinDocs: (lista ?? []).filter((c) => c.origen === 'REGISTRO_PREVIO' && !c.documentos).length,
    };

    const crear = async () => {
        setCreando(true);
        try {
            const p = await api.crear({ id_area: area.id, nombre: form.nombre.trim(), rut: form.rut.trim() || undefined, correo: form.correo.trim() || undefined });
            setForm(VACIO); // ya está creado: el próximo candidato parte en blanco
            setNuevo(false);
            showToast({ type: 'success', message: 'Proceso creado: empieza con la entrevista' });
            onAbrir(p.id_contratacion);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo crear el proceso' });
        } finally {
            setCreando(false);
        }
    };

    return (
        <section className="mb-6 flex flex-col gap-4">
            {dialogo}
            {/* Encabezado: cuántas personas y un solo botón para agregar */}
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h3 className="text-base font-semibold">Personas · {area.cargo}</h3>
                    <p className="text-xs text-muted-foreground">
                        {lista === null ? 'Cargando…' : `${cuentas.enProceso} en proceso · ${cuentas.competentes} competentes${cuentas.sinDocs ? ` · ${cuentas.sinDocs} sin documentos` : ''}`}
                    </p>
                </div>
                <Button onClick={() => setAgregar(true)}>
                    <IconUserPlus size={16} /> Agregar persona
                    {hayBorrador && <span className="h-2 w-2 rounded-full bg-warning" aria-label="Hay un candidato a medio llenar" />}
                </Button>
            </div>

            {/* Buscar y filtrar */}
            {(lista?.length ?? 0) > 0 && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative sm:w-72">
                        <IconSearch size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                        <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por nombre o RUT" className="pl-8" aria-label="Buscar persona" />
                    </div>
                    <div className="flex gap-1 overflow-x-auto pb-1 sm:pb-0" role="group" aria-label="Filtrar">
                        {FILTROS.filter(([v]) => v !== 'sin_documentos' || hayPrevios).map(([v, t]) => (
                            <Button key={v} size="sm" variant={filtro === v ? 'secondary' : 'ghost'} aria-pressed={filtro === v} className="shrink-0" onClick={() => setFiltro(v)}>{t}</Button>
                        ))}
                    </div>
                </div>
            )}

            {error && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">{error}</p>}
            {lista === null ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />)}
                </div>
            ) : lista.length === 0 ? (!error && (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
                    <IconUserPlus size={28} className="text-primary" />
                    <p className="text-sm font-medium">Todavía no hay personas en este cargo</p>
                    <p className="max-w-md text-xs text-muted-foreground">Pulse «Agregar persona»: un candidato nuevo parte con la entrevista; a quien ya trabaja en ADL solo se le cargan sus documentos.</p>
                </div>
            )) : visibles.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">Nadie coincide con la búsqueda o el filtro.</p>
            ) : (
                <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
                    {visibles.map((c) => {
                        const est = ESTADO_CONTRATACION[c.estado];
                        const previo = c.origen === 'REGISTRO_PREVIO';
                        const paso = PASOS_RUTA.find((x) => x.n === c.paso_actual);
                        const terminado = !['EN_CURSO', 'PAUSADO', 'EN_MONITOREO'].includes(c.estado);
                        // Avance: de un registro previo, sus documentos; de un proceso nuevo, sus pasos.
                        const avance = previo ? (total ? (c.documentos ?? 0) / total : 0)
                            : c.estado === 'EN_MONITOREO' ? 1 : pasosCargo.filter((n) => n < c.paso_actual).length / pasosCargo.length;
                        const detalle = previo ? `Documentos ${c.documentos ?? 0} de ${total}`
                            : c.estado === 'EN_MONITOREO' ? `Monitoreo anual · año ${c.ciclo}`
                                : terminado ? est.texto : `Paso ${c.paso_actual} de ${TOTAL_PASOS} · ${paso?.titulo ?? ''}`;
                        return (
                            <li key={c.id_contratacion} className="group relative">
                                <button type="button" onClick={() => onAbrir(c.id_contratacion)}
                                    className="flex h-full w-full flex-col gap-3 rounded-xl border border-border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                                    <span className="flex items-start gap-3 pr-6">
                                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary" aria-hidden>
                                            {iniciales(c.nombre)}
                                        </span>
                                        <span className="min-w-0">
                                            <span className="block truncate text-sm font-semibold">{c.nombre}</span>
                                            <span className="block truncate text-xs text-muted-foreground">{c.rut || 'Sin RUT'}</span>
                                        </span>
                                    </span>
                                    <span className="flex flex-wrap gap-1.5">
                                        <Badge variant={est.variante}>{est.texto}</Badge>
                                        {previo && <Badge variant="secondary" className="font-normal" title="Ya trabajaba en ADL antes de ADL One: sus fichas se cargan desde el papel">Ya trabajaba</Badge>}
                                    </span>
                                    <span className="mt-auto flex flex-col gap-1.5">
                                        <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                                            <span className={cn('block h-full rounded-full', previo ? 'bg-success' : terminado ? 'bg-muted-foreground/50' : 'bg-primary')} style={{ width: `${Math.round(avance * 100)}%` }} />
                                        </span>
                                        <span className={cn('flex items-center justify-between gap-2 text-xs', previo && !c.documentos ? 'text-warning' : 'text-muted-foreground')}>
                                            <span className="truncate">{detalle}</span>
                                            <IconChevronRight size={14} className="shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
                                        </span>
                                    </span>
                                </button>
                                {puedeEliminar && (
                                    <Button variant="ghost" size="sm" disabled={eliminando === c.id_contratacion}
                                        className="absolute right-2 top-2 h-7 w-7 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                        title="Eliminar del proceso (solo Informática)" aria-label={`Eliminar del proceso a ${c.nombre}`}
                                        onClick={() => eliminar(c)}>
                                        <IconTrash size={15} />
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            {/* Agregar persona: se elige qué tipo, con una explicación corta de cada uno */}
            <Dialog open={agregar} onOpenChange={setAgregar}>
                <DialogContent className="shadcn-scope sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Agregar persona · {area.cargo}</DialogTitle>
                        <DialogDescription>¿Es alguien que se está contratando, o alguien que ya trabaja en ADL?</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-2">
                        <OpcionAgregar icono={<IconUserPlus size={20} />} titulo={hayBorrador ? 'Continuar candidato a medio llenar' : 'Candidato nuevo'}
                            texto="Se está contratando: recorre la ruta paso a paso, empezando por la entrevista."
                            onClick={() => { setAgregar(false); setNuevo(true); }} />
                        {esCalidad && (
                            <OpcionAgregar icono={<IconUserCheck size={20} />} titulo="Ya trabaja en ADL"
                                texto="Queda como competente y solo se cargan sus fichas firmadas (escaneadas o en PDF)."
                                onClick={() => { setAgregar(false); setRegistrado(true); }} />
                        )}
                        {puedeImportar && (
                            <OpcionAgregar icono={<IconUsersGroup size={20} />} titulo={importando ? 'Trayendo…' : 'Traer a todos los muestreadores registrados'}
                                texto="Agrega de una vez a los muestreadores habilitados que aún no están, sin duplicar."
                                disabled={importando} onClick={() => { setAgregar(false); importar(); }} />
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={registrado} onOpenChange={(o) => { if (!o && !agregando) setRegistrado(false); }}>
                <DialogContent className="shadcn-scope sm:max-w-md" onInteractOutside={(e) => e.preventDefault()}>
                    <DialogHeader>
                        <DialogTitle>Agregar ya registrado · {area.cargo}</DialogTitle>
                        <DialogDescription>
                            Para quien ya trabaja en ADL. Queda como «Competente · en monitoreo», sin documentos; después se cargan las fotos o
                            PDF de sus fichas firmadas y cada hoja va sola a su formulario.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-3">
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Nombre completo *
                            <Input value={formReg.nombre} maxLength={150} autoFocus onChange={(e) => setFormReg({ ...formReg, nombre: e.target.value })} />
                        </label>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">RUT
                                <Input value={formReg.rut} maxLength={20} onChange={(e) => setFormReg({ ...formReg, rut: e.target.value })} />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">Correo
                                <Input type="email" value={formReg.correo} maxLength={150} onChange={(e) => setFormReg({ ...formReg, correo: e.target.value })} />
                            </label>
                        </div>
                    </div>
                    <DialogFooter className="gap-2">
                        <Button disabled={agregando || !formReg.nombre.trim()} onClick={agregarRegistrado}><IconUserCheck size={15} /> {agregando ? 'Agregando…' : 'Agregar'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Solo se cierra con la X: ni con un clic fuera ni con Esc, para no perder lo escrito por accidente. */}
            <Dialog open={nuevo} onOpenChange={(o) => { if (!o && !creando) setNuevo(false); }}>
                <DialogContent className="shadcn-scope sm:max-w-md"
                    onInteractOutside={(e) => e.preventDefault()}
                    onEscapeKeyDown={(e) => e.preventDefault()}>
                    <DialogHeader>
                        <DialogTitle>Nuevo candidato · {area.cargo}</DialogTitle>
                        <DialogDescription>
                            El proceso empieza con la evaluación de entrevista (OI-FoGe-Rhu-43). Si cierra esta ventana, lo escrito se guarda para seguir después.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-3">
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Nombre completo *
                            <Input value={form.nombre} maxLength={150} autoFocus onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
                        </label>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">RUT
                                <Input value={form.rut} maxLength={20} onChange={(e) => setForm({ ...form, rut: e.target.value })} />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">Correo
                                <Input type="email" value={form.correo} maxLength={150} onChange={(e) => setForm({ ...form, correo: e.target.value })} />
                            </label>
                        </div>
                    </div>
                    <DialogFooter className="gap-2">
                        {hayBorrador && (
                            <Button variant="ghost" disabled={creando} className="sm:mr-auto" onClick={() => setForm(VACIO)}>Limpiar</Button>
                        )}
                        <Button disabled={creando || !form.nombre.trim()} onClick={crear}><IconUserPlus size={15} /> Empezar entrevista</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
};

export default ProcesosArea;
