import React, { useEffect, useState } from 'react';
import { IconUserPlus, IconChevronRight, IconTrash } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { useConfirmacion } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '../../../../contexts/ToastContext';
import { useAuth } from '../../../../contexts/AuthContext';
import { contratacionesService as api, ESTADO_CONTRATACION, type Contratacion } from '../../services/contrataciones.service';
import { PASOS_RUTA, TOTAL_PASOS, type AreaRuta } from '../../utils/rutaIngreso';
import { esAreaInformatica } from '../../utils/areasRoles';

const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

type FormCandidato = { nombre: string; rut: string; correo: string };
const VACIO: FormCandidato = { nombre: '', rut: '', correo: '' };
const tieneDatos = (f: FormCandidato) => !!(f.nombre.trim() || f.rut.trim() || f.correo.trim());

// Lo que se va escribiendo de un candidato nuevo, por cargo. Si la ventana se cierra antes de crearlo, al abrirla otra vez
// sigue ahí (también al salir y volver al cargo). Queda solo en memoria —no en el navegador ni en la base— porque son datos
// personales: se pierde al recargar la página o cerrar sesión, y se borra al crear el proceso.
const borradores = new Map<string, FormCandidato>();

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

    useEffect(() => {
        let vigente = true;
        api.listar(area.id).then((l) => { if (vigente) setLista(l); })
            .catch((e) => { if (vigente) { setLista([]); setError(mensajeError(e) || 'No se pudieron leer los procesos.'); } });
        return () => { vigente = false; };
    }, [area.id]);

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
        <section className="mb-6 rounded-xl border border-border bg-card">
            {dialogo}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
                <div>
                    <h3 className="text-sm font-semibold">Procesos de contratación · {area.cargo}</h3>
                    <p className="text-xs text-muted-foreground">Cada candidato recorre la ruta paso a paso: a la izquierda el formulario, a la derecha el documento.</p>
                </div>
                <Button onClick={() => setNuevo(true)} title={hayBorrador ? 'Hay un candidato a medio llenar: se abre para seguir completándolo' : undefined}>
                    <IconUserPlus size={16} /> {hayBorrador ? 'Continuar candidato' : 'Nuevo candidato'}
                    {hayBorrador && <span className="h-2 w-2 rounded-full bg-warning" aria-hidden />}
                </Button>
            </div>
            {error && <p className="m-4 rounded-lg bg-warning/10 px-3 py-2 text-sm">{error}</p>}
            {lista === null ? <p className="p-4 text-sm text-muted-foreground">Cargando…</p>
                : lista.length === 0 ? (!error && <p className="p-4 text-sm text-muted-foreground">Todavía no hay procesos para este cargo. Pulse «Nuevo candidato» para empezar con la entrevista.</p>)
                    : (
                        <div className="divide-y divide-border">
                            {lista.map((c) => {
                                const est = ESTADO_CONTRATACION[c.estado];
                                const paso = PASOS_RUTA.find((x) => x.n === c.paso_actual);
                                return (
                                    <div key={c.id_contratacion} className="flex items-center gap-1 pr-2 transition-colors hover:bg-muted/50">
                                        <button type="button" onClick={() => onAbrir(c.id_contratacion)}
                                            className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left">
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-sm font-semibold">{c.nombre}</span>
                                                <span className="block text-xs text-muted-foreground">
                                                    {c.estado === 'EN_MONITOREO' ? `Monitoreo anual · año ${c.ciclo}` : `Paso ${c.paso_actual} de ${TOTAL_PASOS} · ${paso?.titulo ?? ''}`}{c.ronda > 1 ? ` · ronda ${c.ronda}` : ''}{c.rut ? ` · ${c.rut}` : ''}
                                                </span>
                                            </span>
                                            <Badge variant={est.variante}>{est.texto}</Badge>
                                            <IconChevronRight size={16} className="text-muted-foreground" />
                                        </button>
                                        {puedeEliminar && (
                                            <Button variant="ghost" size="sm" disabled={eliminando === c.id_contratacion}
                                                className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                title="Eliminar del proceso (solo Informática)" aria-label={`Eliminar del proceso a ${c.nombre}`}
                                                onClick={() => eliminar(c)}>
                                                <IconTrash size={16} />
                                            </Button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}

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
