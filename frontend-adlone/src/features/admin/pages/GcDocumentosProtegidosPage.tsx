import React, { useCallback, useEffect, useRef, useState } from 'react';
import { IconArrowLeft, IconEye, IconFileText, IconFileUpload, IconLock, IconMinus, IconPlus, IconShieldLock, IconTrash, IconUpload } from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../contexts/ToastContext';
import { documentosProtegidosService as api, FORMATOS_DOCUMENTO, type DocumentoProtegido } from '../services/documentosProtegidos.service';

interface Props { onBack: () => void }

// G. Calidad → Calidad → Documentos: documentos que el área necesita consultar pero que no deben salir de ADL One.
// Solo se ven: no hay botón de descarga ni de impresión, el PDF nunca llega al navegador (cada página llega como
// imagen y se pinta en un lienzo), y cada página lleva la marca de agua «ADL DIAGNOSTIC CHILE SPA» con la fecha en que se
// revisa. Quién lo abrió queda en el registro de uso.
// Además se bloquean guardar, imprimir y copiar desde el teclado, el menú del botón derecho y la impresión del navegador,
// y el contenido se oculta cuando la ventana pierde el foco (herramientas de recorte).
// Ninguna página web puede impedir una foto de la pantalla: para eso está la marca de agua, que identifica a quien la tomó.

const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const fechaCorta = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

export const GcDocumentosProtegidosPage: React.FC<Props> = ({ onBack }) => {
    const { showToast } = useToast();
    const [docs, setDocs] = useState<DocumentoProtegido[] | null>(null);
    const [puedePublicar, setPuedePublicar] = useState(false);
    const [abierto, setAbierto] = useState<DocumentoProtegido | null>(null);
    const [agregando, setAgregando] = useState(false);
    const [quitando, setQuitando] = useState<DocumentoProtegido | null>(null);

    const cargar = useCallback(() => {
        api.listar().then((r) => { setDocs(r.documentos); setPuedePublicar(r.puede_publicar); }).catch((e) => {
            setDocs([]);
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudieron leer los documentos' });
        });
    }, [showToast]);
    useEffect(() => { cargar(); }, [cargar]);

    const abrir = async (d: DocumentoProtegido) => {
        try { setAbierto(await api.abrir(d.id)); } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir el documento' });
        }
    };

    const quitar = async () => {
        if (!quitando) return;
        try {
            await api.eliminar(quitando.id);
            showToast({ type: 'success', message: 'Documento quitado' });
            setQuitando(null);
            cargar();
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo quitar el documento' });
        }
    };

    if (abierto) return <VisorProtegido doc={abierto} onCerrar={() => setAbierto(null)} />;

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Documentos"
                subtitle="Documentos de consulta del área. Solo se pueden ver: no se descargan, guardan ni imprimen."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Calidad', onClick: onBack }, { label: 'Documentos' }]}
                rightSection={puedePublicar ? <Button onClick={() => setAgregando(true)}><IconUpload size={16} /> Agregar documento</Button> : undefined}
            />
            {docs === null ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
            ) : docs.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
                    Todavía no hay documentos publicados.
                    {puedePublicar && <Button variant="outline" onClick={() => setAgregando(true)}><IconUpload size={16} /> Agregar el primero</Button>}
                </div>
            ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {docs.map((d) => (
                        <div key={d.id} className="group relative flex items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/50 hover:bg-primary/[0.03]">
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><IconFileText size={22} /></span>
                            {/* Toda la tarjeta abre el documento; el botón de quitar queda por encima. */}
                            <button type="button" onClick={() => abrir(d)} className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:rounded-xl after:content-['']">
                                <span className="block font-semibold leading-snug">{d.titulo}</span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                    {d.paginas} {d.paginas === 1 ? 'página' : 'páginas'}{d.publicado ? ` · publicado el ${fechaCorta(d.publicado)}` : ''}{puedePublicar && d.publicado_por ? ` por ${d.publicado_por}` : ''}
                                </span>
                                <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"><IconLock size={11} /> Solo lectura</span>
                            </button>
                            <span className="flex flex-col items-end gap-2">
                                <span className="inline-flex items-center gap-1 text-sm font-medium text-primary opacity-80 group-hover:opacity-100"><IconEye size={16} /> Ver</span>
                                {puedePublicar && (
                                    <Button size="icon" variant="ghost" className="relative z-10 h-8 w-8 text-muted-foreground hover:text-destructive" title="Quitar documento" onClick={() => setQuitando(d)}>
                                        <IconTrash size={15} />
                                    </Button>
                                )}
                            </span>
                        </div>
                    ))}
                </div>
            )}

            {agregando && (
                <AgregarDocumentoDialog
                    onClose={() => setAgregando(false)}
                    onPublicado={(d) => {
                        setAgregando(false);
                        cargar();
                        showToast({ type: 'success', message: `«${d.titulo}» publicado (${d.paginas} ${d.paginas === 1 ? 'página' : 'páginas'})` });
                    }}
                />
            )}
            {quitando && (
                <Dialog open onOpenChange={(o) => { if (!o) setQuitando(null); }}>
                    <DialogContent className="shadcn-scope max-w-md">
                        <DialogHeader>
                            <DialogTitle>Quitar documento</DialogTitle>
                            <DialogDescription>«{quitando.titulo}» deja de estar disponible para el área. Queda registrado quién lo quitó.</DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                            <Button variant="ghost" onClick={() => setQuitando(null)}>Cancelar</Button>
                            <Button variant="destructive" onClick={quitar}><IconTrash size={15} /> Quitar</Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
};

/** Subir un documento: título y archivo. El servidor lo convierte en imágenes de página; el original no se guarda. */
const AgregarDocumentoDialog: React.FC<{ onClose: () => void; onPublicado: (d: DocumentoProtegido) => void }> = ({ onClose, onPublicado }) => {
    const { showToast } = useToast();
    const [titulo, setTitulo] = useState('');
    const [archivo, setArchivo] = useState<File | null>(null);
    const [avance, setAvance] = useState<number | null>(null);
    const subiendo = avance !== null;

    const elegir = (f: File | null) => {
        setArchivo(f);
        // El título se propone desde el nombre del archivo, si todavía no se escribió.
        if (f && !titulo.trim()) setTitulo(f.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim());
    };

    const publicar = async () => {
        if (!archivo || !titulo.trim()) return;
        setAvance(0);
        try {
            onPublicado(await api.publicar(titulo.trim(), archivo, setAvance));
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo publicar el documento' });
            setAvance(null);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !subiendo) onClose(); }}>
            <DialogContent className="shadcn-scope max-w-lg">
                <DialogHeader>
                    <DialogTitle>Agregar documento</DialogTitle>
                    <DialogDescription>Queda disponible para el área solo para ver: sin descargar, guardar ni imprimir.</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5 text-sm font-medium">
                        Archivo
                        <label className={cn('flex cursor-pointer items-center gap-3 rounded-lg border border-dashed p-4 text-sm font-normal transition-colors', archivo ? 'border-primary/50 bg-primary/[0.04]' : 'border-border hover:bg-muted/50', subiendo && 'pointer-events-none opacity-60')}>
                            <IconFileUpload size={24} className="shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1">
                                {archivo
                                    ? <><span className="block truncate font-medium">{archivo.name}</span><span className="block text-xs text-muted-foreground">{(archivo.size / 1024 / 1024).toFixed(2)} MB</span></>
                                    : <><span className="block">Seleccione el archivo</span><span className="block text-xs text-muted-foreground">PDF (recomendado), ODT o DOCX · hasta 50 MB</span></>}
                            </span>
                            <input type="file" className="sr-only" accept={FORMATOS_DOCUMENTO} disabled={subiendo} onChange={(e) => elegir(e.target.files?.[0] ?? null)} />
                        </label>
                    </div>
                    <label className="flex flex-col gap-1.5 text-sm font-medium">
                        Título
                        <Input value={titulo} maxLength={150} disabled={subiendo} placeholder="Ej. OI-FoGe-02 Acción Correctiva v02" onChange={(e) => setTitulo(e.target.value)} />
                    </label>
                    <p className="flex gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                        <IconShieldLock size={16} className="mt-0.5 shrink-0" />
                        El servidor convierte cada página en una imagen y no guarda el archivo original. Un ODT o DOCX se puede subir si el servidor tiene LibreOffice; si no, guárdelo antes como PDF.
                    </p>
                    {subiendo && (
                        <div className="flex flex-col gap-1.5">
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${avance}%` }} /></div>
                            <p className="text-xs text-muted-foreground">{(avance ?? 0) < 100 ? `Subiendo… ${avance}%` : 'Convirtiendo las páginas…'}</p>
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="ghost" disabled={subiendo} onClick={onClose}>Cancelar</Button>
                    <Button disabled={!archivo || !titulo.trim() || subiendo} onClick={publicar}><IconUpload size={16} /> Publicar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

// ─── Visor ───────────────────────────────────────────────────────────────────

const CLASE_PROTEGIDO = 'adl-doc-protegido';
const ESTILO_ID = 'adl-doc-protegido-estilo';
// Al imprimir (Ctrl+P o el menú del navegador) sale una hoja con el aviso en vez del documento.
const ESTILO_IMPRESION = `@media print {
  html.${CLASE_PROTEGIDO} body * { visibility: hidden !important; }
  html.${CLASE_PROTEGIDO} body::before { content: 'Documento protegido de ADL One: no se puede imprimir.'; visibility: visible; display: block; padding: 40px; font: 16px sans-serif; }
}`;

const VisorProtegido: React.FC<{ doc: DocumentoProtegido; onCerrar: () => void }> = ({ doc, onCerrar }) => {
    const { showToast } = useToast();
    const [zoom, setZoom] = useState(100);
    const [actual, setActual] = useState(1);
    const [oculto, setOculto] = useState(false);
    const contenedor = useRef<HTMLDivElement>(null);
    // Marca de agua de todas las páginas: la empresa y la fecha en que se revisa el documento.
    const [marca] = useState(() => `ADL DIAGNOSTIC CHILE SPA · ${new Date().toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })}`);

    const avisar = useCallback(() => showToast({ type: 'warning', message: 'Documento protegido: solo se puede ver, no guardar, copiar ni imprimir.' }), [showToast]);

    useEffect(() => {
        // Impresión del navegador: se reemplaza por el aviso.
        document.documentElement.classList.add(CLASE_PROTEGIDO);
        if (!document.getElementById(ESTILO_ID)) {
            const st = document.createElement('style');
            st.id = ESTILO_ID;
            st.textContent = ESTILO_IMPRESION;
            document.head.appendChild(st);
        }
        // Teclado: guardar, imprimir, copiar, ver código fuente y seleccionar todo.
        const teclas = (e: KeyboardEvent) => {
            const k = e.key.toLowerCase();
            if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'c', 'u', 'a'].includes(k)) { e.preventDefault(); e.stopPropagation(); avisar(); }
            if (e.key === 'PrintScreen') { setOculto(true); avisar(); setTimeout(() => setOculto(false), 1500); }
            // Tecla Windows (Win+Shift+S abre el recorte) o Cmd en Mac (Cmd+Shift+3/4/5): se cubre antes de que llegue la combinación.
            if (e.key === 'Meta' || e.key === 'OS') {
                if (e.type === 'keydown') setOculto(true);
                else setTimeout(() => { if (document.hasFocus() && !document.hidden) setOculto(false); }, 400);
            }
        };
        // Herramientas de recorte y cambio de ventana: el contenido se oculta mientras la ventana no tiene el foco.
        const sinFoco = () => setOculto(true);
        const conFoco = () => setOculto(false);
        const visibilidad = () => setOculto(document.hidden);
        // Cursor fuera de la pestaña (hacia otra ventana, la barra de tareas o una herramienta de recorte): se difumina
        // en el mismo evento; al volver el cursor, se muestra si la ventana sigue activa.
        const cursorFuera = (e: MouseEvent) => { if (!e.relatedTarget) setOculto(true); };
        const cursorDentro = () => { if (document.hasFocus() && !document.hidden) setOculto(false); };
        window.addEventListener('keydown', teclas, true);
        window.addEventListener('keyup', teclas, true);
        window.addEventListener('blur', sinFoco);
        window.addEventListener('focus', conFoco);
        document.addEventListener('visibilitychange', visibilidad);
        document.addEventListener('mouseout', cursorFuera);
        document.documentElement.addEventListener('mouseleave', sinFoco);
        document.addEventListener('mouseover', cursorDentro);
        return () => {
            document.documentElement.classList.remove(CLASE_PROTEGIDO);
            window.removeEventListener('keydown', teclas, true);
            window.removeEventListener('keyup', teclas, true);
            window.removeEventListener('blur', sinFoco);
            window.removeEventListener('focus', conFoco);
            document.removeEventListener('visibilitychange', visibilidad);
            document.removeEventListener('mouseout', cursorFuera);
            document.documentElement.removeEventListener('mouseleave', sinFoco);
            document.removeEventListener('mouseover', cursorDentro);
        };
    }, [avisar]);

    // Página que más se ve, para el indicador «Página x de n».
    useEffect(() => {
        const raiz = contenedor.current;
        if (!raiz) return undefined;
        const obs = new IntersectionObserver((entradas) => {
            const vis = entradas.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
            if (vis) setActual(Number((vis.target as HTMLElement).dataset.pagina));
        }, { root: raiz, threshold: [0.25, 0.5, 0.75] });
        raiz.querySelectorAll('[data-pagina]').forEach((el) => obs.observe(el));
        return () => obs.disconnect();
    }, [doc.id]);

    return (
        <div className="shadcn-scope flex h-[calc(100dvh-4rem)] w-full flex-col bg-muted/40">
            {/* Barra superior */}
            <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2 sm:px-5">
                <Button variant="ghost" size="sm" className="gap-1" onClick={onCerrar}><IconArrowLeft size={16} /> Documentos</Button>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{doc.titulo}</p>
                    <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><IconShieldLock size={12} /> Solo lectura · no se puede descargar, guardar ni imprimir</p>
                </div>
                <span className="hidden rounded-md bg-muted px-2 py-1 text-xs tabular-nums text-muted-foreground sm:inline">Página {actual} de {doc.paginas}</span>
                <div className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="h-8 w-8" title="Alejar" disabled={zoom <= 50} onClick={() => setZoom((z) => Math.max(50, z - 10))}><IconMinus size={15} /></Button>
                    <button type="button" className="w-12 text-center text-xs tabular-nums text-muted-foreground" title="Ajustar al ancho" onClick={() => setZoom(100)}>{zoom}%</button>
                    <Button variant="outline" size="icon" className="h-8 w-8" title="Acercar" disabled={zoom >= 160} onClick={() => setZoom((z) => Math.min(160, z + 10))}><IconPlus size={15} /></Button>
                </div>
            </div>

            {/* Páginas */}
            <div
                ref={contenedor}
                className="relative min-h-0 flex-1 select-none overflow-auto px-3 py-5 [-webkit-touch-callout:none] sm:px-6"
                onContextMenu={(e) => { e.preventDefault(); avisar(); }}
                onDragStart={(e) => e.preventDefault()}
                onCopy={(e) => { e.preventDefault(); avisar(); }}
            >
                <div className="mx-auto flex flex-col gap-5 transition-[width] duration-150" style={{ width: `min(100%, ${Math.round((doc.alto > doc.ancho ? 8.5 : 12) * zoom)}px)` }}>
                    {Array.from({ length: doc.paginas }, (_, i) => (
                        <PaginaProtegida key={i} doc={doc} n={i + 1} marca={marca} oculto={oculto} />
                    ))}
                </div>
                {oculto && (
                    <div className="pointer-events-none sticky inset-x-0 bottom-6 mx-auto w-fit rounded-full bg-foreground/85 px-4 py-2 text-sm text-background shadow-lg">
                        Documento oculto: vuelva con el cursor a la ventana
                    </div>
                )}
            </div>
        </div>
    );
};

/** Una página: se pide cuando se acerca a la vista y se pinta en un lienzo con la marca de agua encima. */
const PaginaProtegida: React.FC<{ doc: DocumentoProtegido; n: number; marca: string; oculto: boolean }> = ({ doc, n, marca, oculto }) => {
    const caja = useRef<HTMLDivElement>(null);
    const lienzo = useRef<HTMLCanvasElement>(null);
    const [estado, setEstado] = useState<'espera' | 'cargando' | 'lista' | 'error'>('espera');

    useEffect(() => {
        const el = caja.current;
        if (!el || estado !== 'espera') return undefined;
        const obs = new IntersectionObserver((entradas) => {
            if (entradas.some((e) => e.isIntersecting)) { setEstado('cargando'); obs.disconnect(); }
        }, { rootMargin: '600px 0px' });
        obs.observe(el);
        return () => obs.disconnect();
    }, [estado]);

    useEffect(() => {
        if (estado !== 'cargando') return undefined;
        const control = new AbortController();
        api.pagina(doc.id, n, control.signal).then((img) => {
            const c = lienzo.current;
            if (!c) { img.close(); return; }
            c.width = img.width;
            c.height = img.height;
            const ctx = c.getContext('2d');
            if (!ctx) { img.close(); return; }
            ctx.drawImage(img, 0, 0);
            img.close();
            pintarMarca(ctx, c.width, c.height, marca, n, doc.paginas);
            setEstado('lista');
        }).catch((e) => { if (!control.signal.aborted && e?.name !== 'CanceledError') setEstado('error'); });
        return () => control.abort();
    }, [estado, doc.id, doc.paginas, n, marca]);

    return (
        <div ref={caja} data-pagina={n} className="relative overflow-hidden rounded-md bg-white shadow-[0_1px_2px_rgba(0,0,0,0.06),0_10px_28px_-10px_rgba(15,40,70,0.3)] ring-1 ring-black/5" style={{ aspectRatio: `${doc.ancho} / ${doc.alto}` }}>
            <canvas
                ref={lienzo}
                className={cn('block h-full w-full', oculto && 'blur-[40px] saturate-0', estado !== 'lista' && 'invisible')}
                draggable={false}
                aria-label={`Página ${n} de ${doc.paginas}`}
            />
            {estado !== 'lista' && (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                    {estado === 'error'
                        ? <button type="button" className="underline-offset-4 hover:underline" onClick={() => setEstado('cargando')}>No se pudo cargar la página {n}. Reintentar</button>
                        : `Página ${n}…`}
                </div>
            )}
        </div>
    );
};

/** Marca de agua: «ADL DIAGNOSTIC CHILE SPA» y la fecha de revisión, repetidos en diagonal, y una línea al pie. */
function pintarMarca(ctx: CanvasRenderingContext2D, w: number, h: number, texto: string, n: number, total: number) {
    ctx.save();
    const tam = Math.round(w / 42);
    ctx.font = `600 ${tam}px system-ui, sans-serif`;
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 7);
    const paso = ctx.measureText(texto).width + tam * 4;
    // Dos tonos (oscuro y claro, apenas desplazados) para que se lea tanto sobre fondo claro como oscuro.
    ctx.lineWidth = Math.max(1, tam / 14);
    for (let y = -h; y <= h; y += tam * 6) {
        for (let x = -w * 1.2 + ((y / (tam * 6)) % 2) * (paso / 2); x <= w * 1.2; x += paso) {
            ctx.fillStyle = 'rgba(15, 30, 55, 0.13)';
            ctx.fillText(texto, x, y);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
            ctx.strokeText(texto, x, y);
        }
    }
    ctx.restore();
    ctx.save();
    const pie = Math.round(w / 95);
    ctx.font = `${pie}px system-ui, sans-serif`;
    const linea = `${texto} · Documento protegido, solo lectura · Página ${n} de ${total}`;
    const anchoLinea = ctx.measureText(linea).width;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillRect(w - anchoLinea - pie * 2, h - pie * 2.2, anchoLinea + pie * 2, pie * 2.2);
    ctx.fillStyle = 'rgba(20, 40, 70, 0.75)';
    ctx.fillText(linea, w - anchoLinea - pie, h - pie * 0.7);
    ctx.restore();
}

export default GcDocumentosProtegidosPage;
