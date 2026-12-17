import React, { useEffect, useRef, useState } from 'react';
import { IconFileUpload, IconCheck, IconAlertTriangle, IconTrash, IconX, IconFingerprint, IconZoomIn } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import { contratacionesService as api, type EstadoCarga } from '../../services/contrataciones.service';
import { codigoFicha, NOMBRE_RHU, type CodigoRhu } from '../../utils/rutaIngreso';
import { cargasEnCurso } from '../../utils/cargasEnCurso';
import { RevisionReparto } from './RevisionReparto';

const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const TIPOS = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_ARCHIVOS = 60;
const MAX_MB = 100;
const nombreFormulario = (c: string) => `${codigoFicha(c as CodigoRhu)} · ${NOMBRE_RHU[c] ?? c}`;

/**
 * Cargar documentos de un registro previo: se suben varias fotos o PDF de una vez y cada hoja se va sola al formulario
 * cuyo código trae impreso. De cada formulario se guarda el documento (la evidencia) y una copia digital donde se pasan
 * solo las firmas y huellas de la hoja; el texto viene de los datos del proceso, no se lee de la foto.
 * Las hojas que no se pudieron asignar quedan para que la persona elija su formulario o las descarte.
 */
export const CargaPorCodigoDialog: React.FC<{
    idContratacion: number;
    nombre: string;
    onCerrar: () => void;
    /** Se guardó al menos un formulario: hay que recargar el proceso y sus documentos. */
    onCambios: () => void;
}> = ({ idContratacion, nombre, onCerrar, onCambios }) => {
    const { showToast } = useToast();
    const [archivos, setArchivos] = useState<File[]>([]);
    const [arrastrando, setArrastrando] = useState(false);
    // Si ya hay una carga de este proceso en el servidor (se cerró la ventana), se retoma su avance.
    const [token, setToken] = useState<string | null>(() => cargasEnCurso.de(idContratacion)?.token ?? null);
    const [carga, setCarga] = useState<EstadoCarga | null>(null);
    const [enviando, setEnviando] = useState(false);
    const [elegidas, setElegidas] = useState<number[]>([]);
    // Hoja abierta en grande (para leer su código o sus datos antes de asignarla).
    const [ampliada, setAmpliada] = useState<{ hoja: number; url: string } | null>(null);
    const verGrande = async (hoja: number) => {
        if (!token) return;
        try {
            const blob = await api.imagenHojaCarga(idContratacion, token, hoja);
            setAmpliada({ hoja, url: URL.createObjectURL(blob) });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir la hoja' });
        }
    };
    const cerrarAmpliada = () => { if (ampliada) URL.revokeObjectURL(ampliada.url); setAmpliada(null); };
    const [destino, setDestino] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const avisados = useRef(0);

    // Mientras lee y guarda, pregunta el avance cada 1,5 s.
    useEffect(() => {
        if (!token || carga?.estado === 'LISTO' || carga?.estado === 'ERROR') return undefined;
        let vigente = true;
        const t = setTimeout(async () => {
            try {
                const c = await api.estadoCarga(idContratacion, token);
                if (vigente) setCarga(c);
            } catch (e) {
                if (vigente) setCarga({ estado: 'ERROR', total: 0, leidas: 0, mensaje: mensajeError(e) || 'Se perdió la carga.', guardados: [], sinAsignar: [], formularios: [] });
            }
        }, carga ? 1500 : 600);
        return () => { vigente = false; clearTimeout(t); };
    }, [token, carga, idContratacion]);

    // Avisa al proceso cuando hay formularios nuevos guardados (para que la lista y el expediente se actualicen).
    useEffect(() => {
        const n = carga?.guardados.length ?? 0;
        if (n > avisados.current) { avisados.current = n; onCambios(); }
    }, [carga?.guardados.length, onCambios]);

    const agregar = (lista: FileList | File[]) => {
        const nuevos = [...lista].filter((f) => TIPOS.includes(f.type));
        const grandes = nuevos.filter((f) => f.size > MAX_MB * 1024 * 1024);
        if (nuevos.length < lista.length) showToast({ type: 'warning', message: 'Solo se aceptan PDF, JPG o PNG.' });
        if (grandes.length) showToast({ type: 'warning', message: `${grandes.length} archivo(s) superan los ${MAX_MB} MB y no se agregaron.` });
        setArchivos((a) => [...a, ...nuevos.filter((f) => !grandes.includes(f))].slice(0, MAX_ARCHIVOS));
    };

    const iniciar = async () => {
        setEnviando(true);
        try {
            const { token: t } = await api.iniciarCarga(idContratacion, archivos);
            cargasEnCurso.guardar({ idContratacion, token: t, nombre, iniciada: new Date().toISOString() });
            setToken(t);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo iniciar la carga' });
        } finally {
            setEnviando(false);
        }
    };

    const conToken = async (accion: (t: string) => Promise<EstadoCarga>, ok: string) => {
        if (!token) return;
        setEnviando(true);
        try {
            setCarga(await accion(token));
            setElegidas([]);
            showToast({ type: 'success', message: ok });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo completar la acción' });
        } finally {
            setEnviando(false);
        }
    };

    const leyendo = !!token && (!carga || carga.estado === 'LEYENDO' || carga.estado === 'GUARDANDO');
    const avance = carga?.total ? Math.round((carga.leidas / carga.total) * 100) : 0;

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !enviando) onCerrar(); }}>
            {/* Se puede cerrar mientras se lee: la carga sigue en el servidor y su avance se ve en la ficha del proceso. */}
            <DialogContent className="shadcn-scope max-h-[90vh] overflow-y-auto sm:max-w-2xl" showCloseButton={!enviando}>
                <DialogHeader>
                    <DialogTitle>Cargar documentos · {nombre}</DialogTitle>
                    <DialogDescription>
                        Suba las fotos o PDF de sus formularios firmados, en cualquier orden. Cada hoja se reconoce por el código impreso
                        (OI-FoGe-Rhu-XX) y va a su formulario. Si son escaneos, solo se guarda el documento de sus hojas. Si es un PDF con texto, además se pasan las firmas y huellas a la copia digital; nunca se guardan como firma de nadie.
                    </DialogDescription>
                </DialogHeader>

                {!token && (
                    <div className="flex flex-col gap-3">
                        <button type="button" onClick={() => input.current?.click()}
                            onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
                            onDragLeave={() => setArrastrando(false)}
                            onDrop={(e) => { e.preventDefault(); setArrastrando(false); agregar(e.dataTransfer.files); }}
                            className={cn('flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-sm transition-colors',
                                arrastrando ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')}>
                            <IconFileUpload size={28} className="text-primary" />
                            <span className="font-medium">Arrastre aquí las fotos o PDF, o haga clic para elegirlos</span>
                            <span className="text-xs text-muted-foreground">PDF, JPG o PNG · hasta {MAX_ARCHIVOS} archivos de {MAX_MB} MB · puede ser un solo PDF con todo escaneado</span>
                        </button>
                        <input ref={input} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" className="hidden"
                            onChange={(e) => { if (e.target.files) agregar(e.target.files); e.target.value = ''; }} />
                        {archivos.length > 0 && (
                            <ul className="m-0 flex max-h-48 list-none flex-col divide-y divide-border overflow-y-auto rounded-md border border-border p-0 text-xs">
                                {archivos.map((f, i) => (
                                    <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 px-3 py-1.5">
                                        <span className="truncate">{f.name}</span>
                                        <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                                            {(f.size / 1024 / 1024).toFixed(1)} MB
                                            <Button size="sm" variant="ghost" className="h-6 w-6 p-0" aria-label={`Quitar ${f.name}`}
                                                onClick={() => setArchivos((a) => a.filter((_, j) => j !== i))}><IconX size={13} /></Button>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <div className="flex justify-end gap-2">
                            {!enviando && <Button variant="outline" onClick={onCerrar}>Cancelar</Button>}
                            <Button disabled={!archivos.length || enviando} onClick={iniciar}>
                                <IconFileUpload size={15} /> {enviando ? 'Subiendo…' : `Leer y repartir (${archivos.length})`}
                            </Button>
                        </div>
                    </div>
                )}

                {leyendo && (
                    <div className="flex flex-col gap-2 py-4" aria-live="polite">
                        <span className="text-sm font-medium">
                            {carga?.estado === 'GUARDANDO' ? 'Guardando los formularios…' : carga?.total ? `Leyendo hoja ${Math.min(carga.leidas + 1, carga.total)} de ${carga.total}…` : 'Preparando las hojas…'}
                        </span>
                        <div className="relative h-2 overflow-hidden rounded-full bg-muted">
                            {/* Sin total todavía: barra que va y viene. Con el total: avance real, con un brillo que se mueve. */}
                            {!carga?.total && carga?.estado !== 'GUARDANDO' ? (
                                <div className="barra-indeterminada absolute inset-y-0 left-0 w-1/3 rounded-full bg-primary" />
                            ) : (
                                <div className="relative h-full overflow-hidden rounded-full bg-primary transition-all duration-500"
                                    style={{ width: `${carga?.estado === 'GUARDANDO' ? 100 : avance}%` }}>
                                    <div className="barra-indeterminada absolute inset-y-0 left-0 w-1/3 rounded-full bg-white/30" />
                                </div>
                            )}
                        </div>
                        <span className="text-xs text-muted-foreground">{leyendo ? 'Cada hoja toma unos segundos. Puede cerrar esta ventana: la carga sigue en segundo plano y su avance se ve en la ficha del proceso.' : 'Cada hoja toma unos segundos.'}</span>
                    </div>
                )}

                {carga?.estado === 'REVISION' && carga.propuesta && (
                    <RevisionReparto propuesta={carga.propuesta} formularios={carga.formularios}
                        nombre={nombreFormulario} ocupado={enviando} onZoom={verGrande}
                        onConfirmar={(grupos) => conToken((t) => api.confirmarCarga(idContratacion, t, grupos), 'Reparto confirmado: guardando los formularios…')} />
                )}

                {carga?.estado === 'ERROR' && (
                    <p className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm"><IconAlertTriangle size={16} /> {carga.mensaje || 'No se pudo procesar la carga.'}</p>
                )}

                {carga?.estado === 'LISTO' && (
                    <div className="flex flex-col gap-4">
                        <section>
                            <h4 className="mb-2 text-sm font-semibold">Formularios guardados ({carga.guardados.length})</h4>
                            {carga.guardados.length === 0 ? <p className="text-xs text-muted-foreground">Ninguna hoja se pudo asignar sola.</p> : (
                                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                    {carga.guardados.map((g, i) => (
                                        <li key={`${g.codigo}-${i}`} className="flex flex-wrap items-center gap-2 rounded-md bg-success/10 px-3 py-2 text-xs">
                                            <IconCheck size={14} className="text-success" />
                                            <span className="font-medium">{nombreFormulario(g.codigo)}</span>
                                            <span className="text-muted-foreground">paso {g.paso} · {g.hojas} {g.hojas === 1 ? 'hoja' : 'hojas'}</span>
                                            {g.firmas.length > 0 && (
                                                <span className="ml-auto flex items-center gap-1 text-muted-foreground">
                                                    <IconFingerprint size={13} /> {g.firmas.length} firma(s)/huella(s) en la copia digital
                                                </span>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>

                        {carga.sinAsignar.length > 0 && (
                            <section>
                                <h4 className="mb-1 text-sm font-semibold">Hojas sin asignar ({carga.sinAsignar.length})</h4>
                                <p className="mb-2 text-xs text-muted-foreground">Marque las hojas de un mismo formulario, elija cuál es y guárdelas; o descártelas si no corresponden.</p>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    {carga.sinAsignar.map((s) => {
                                        const marcada = elegidas.includes(s.hoja);
                                        return (
                                            <div key={s.hoja} className="relative">
                                            <button type="button" aria-pressed={marcada}
                                                onClick={() => setElegidas((e) => (marcada ? e.filter((x) => x !== s.hoja) : [...e, s.hoja]))}
                                                className={cn('flex flex-col gap-1 rounded-md border p-1.5 text-left text-[11px] transition-colors',
                                                    marcada ? 'border-primary ring-2 ring-primary/40' : 'border-border hover:bg-muted/50')}>
                                                {s.miniatura
                                                    ? <img src={s.miniatura} alt={`Hoja ${s.hoja}`} className="aspect-[3/4] w-full rounded bg-white object-contain" />
                                                    : <span className="flex aspect-[3/4] items-center justify-center rounded bg-muted">Hoja {s.hoja}</span>}
                                                <span className="font-medium">Hoja {s.hoja}</span>
                                                <span className="text-muted-foreground">{s.motivo}</span>
                                            </button>
                                            <button type="button" title="Ver la hoja en grande" aria-label={`Ver la hoja ${s.hoja} en grande`}
                                                onClick={() => verGrande(s.hoja)}
                                                className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-md bg-background/90 text-foreground shadow hover:bg-background">
                                                <IconZoomIn size={15} />
                                            </button>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                    <select value={destino} onChange={(e) => setDestino(e.target.value)} aria-label="Formulario para las hojas marcadas"
                                        className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm">
                                        <option value="">Elegir formulario…</option>
                                        {carga.formularios.map((c) => <option key={c} value={c}>{nombreFormulario(c)}</option>)}
                                    </select>
                                    <Button disabled={enviando || !elegidas.length || !destino}
                                        onClick={() => conToken((t) => api.asignarHojas(idContratacion, t, elegidas, destino), `Hojas guardadas en ${codigoFicha(destino as CodigoRhu)}`)}>
                                        <IconCheck size={15} /> Guardar {elegidas.length ? `(${elegidas.length})` : ''}
                                    </Button>
                                    <Button variant="outline" disabled={enviando || !elegidas.length}
                                        onClick={() => conToken((t) => api.descartarHojas(idContratacion, t, elegidas), 'Hojas descartadas')}>
                                        <IconTrash size={15} /> Descartar
                                    </Button>
                                </div>
                            </section>
                        )}
                    </div>
                )}

                {token && !leyendo && (
                    <div className="flex justify-end">
                        <Button disabled={enviando} onClick={onCerrar}>{carga?.sinAsignar.length ? 'Cerrar (las hojas sin asignar no se guardan)' : 'Listo'}</Button>
                    </div>
                )}
            </DialogContent>
            {ampliada && (
                <Dialog open onOpenChange={(o) => { if (!o) cerrarAmpliada(); }}>
                    <DialogContent className="shadcn-scope max-w-4xl">
                        <DialogHeader>
                            <DialogTitle>Hoja {ampliada.hoja}</DialogTitle>
                            <DialogDescription>Así se ve la hoja como se va a guardar (ya enderezada si venía girada).</DialogDescription>
                        </DialogHeader>
                        <img src={ampliada.url} alt={`Hoja ${ampliada.hoja} en grande`} className="max-h-[75vh] w-full rounded bg-white object-contain" />
                    </DialogContent>
                </Dialog>
            )}
        </Dialog>
    );
};

export default CargaPorCodigoDialog;
