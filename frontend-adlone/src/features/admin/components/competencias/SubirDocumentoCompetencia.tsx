import React, { useState, useEffect, useRef } from 'react';
import { IconUpload, IconTrash, IconFileTypePdf, IconPencil, IconCloudUpload, IconX } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { adminService } from '../../../../services/admin.service';
import { useToast } from '../../../../contexts/ToastContext';
import { extensionArchivo } from '../../utils/tipoArchivo';

const esArchivoPermitido = (f: File) => f.type === 'application/pdf' || f.type.startsWith('image/');
// Máximo por archivo (el mismo que acepta el servidor): PDF escaneados de gran tamaño.
const MAX_MB = 200;

const formatTamano = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

// Nombre sugerido para el documento: el del archivo sin la extensión.
const nombreSinExtension = (nombre: string) => nombre.replace(/\.[^.]+$/, '');

interface ArchivoPendiente {
    key: string;
    file: File;
    // Nombre con que se guarda el documento; editable por archivo.
    nombre: string;
    estado: 'pendiente' | 'subiendo' | 'error';
    error?: string;
    // Avance de la subida (0 a 100) mientras sube.
    avance?: number;
    // Vista previa local (solo imágenes), para reconocer el archivo antes de subirlo.
    preview?: string;
}

// Zona de subida de una sola competencia: cada panel abierto tiene su propia
// lista de archivos pendientes, así no se mezclan entre competencias. Se
// pueden elegir o arrastrar varios a la vez (y seguir agregando), cada uno con
// su propio nombre; se suben uno tras otro. Los que fallan quedan en la lista
// con su error para reintentar; los que suben bien salen de ella.
export const SubirDocumentoCompetencia: React.FC<{
    idMuestreador: number;
    competencia: { id_competencia: number; nombre_competencia: string };
    onSubido: () => Promise<void>;
}> = ({ idMuestreador, competencia, onSubido }) => {
    const { showToast } = useToast();
    const [pendientes, setPendientes] = useState<ArchivoPendiente[]>([]);
    const [subiendo, setSubiendo] = useState(false);
    const [progreso, setProgreso] = useState<{ hecho: number; total: number } | null>(null);
    const [dragOver, setDragOver] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    // Libera las vistas previas al desmontar (cerrar el panel o la ventana).
    const previewsRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        const previews = previewsRef.current;
        return () => previews.forEach((u) => URL.revokeObjectURL(u));
    }, []);

    const liberar = (p: ArchivoPendiente) => {
        if (!p.preview) return;
        URL.revokeObjectURL(p.preview);
        previewsRef.current.delete(p.preview);
    };

    const agregar = (lista: FileList | null) => {
        const todos = Array.from(lista ?? []);
        const permitidos = todos.filter(esArchivoPermitido);
        if (permitidos.length < todos.length) showToast({ type: 'error', message: 'Solo se aceptan archivos PDF o imágenes; los demás se omitieron' });
        const validos = permitidos.filter((f) => f.size <= MAX_MB * 1024 * 1024);
        if (validos.length < permitidos.length) showToast({ type: 'error', message: `Cada archivo puede pesar hasta ${MAX_MB} MB; los más grandes se omitieron` });
        if (inputRef.current) inputRef.current.value = '';
        if (validos.length === 0) return;
        setPendientes((prev) => {
            // El mismo archivo elegido dos veces no se duplica.
            const yaEstan = new Set(prev.map((p) => p.key));
            const nuevos: ArchivoPendiente[] = [];
            for (const file of validos) {
                const key = `${file.name}-${file.size}-${file.lastModified}`;
                if (yaEstan.has(key)) continue;
                yaEstan.add(key);
                const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
                if (preview) previewsRef.current.add(preview);
                nuevos.push({ key, file, nombre: nombreSinExtension(file.name), estado: 'pendiente', preview });
            }
            return [...prev, ...nuevos];
        });
    };

    const quitar = (key: string) => {
        setPendientes((prev) => {
            const p = prev.find((x) => x.key === key);
            if (p) liberar(p);
            return prev.filter((x) => x.key !== key);
        });
    };

    const quitarTodos = () => {
        pendientes.forEach(liberar);
        setPendientes([]);
    };

    const renombrar = (key: string, nombre: string) => setPendientes((prev) => prev.map((p) => (p.key === key ? { ...p, nombre } : p)));

    const subir = async () => {
        const cola = pendientes;
        if (cola.length === 0) return;
        setSubiendo(true);
        setProgreso({ hecho: 0, total: cola.length });
        let ok = 0;
        for (const p of cola) {
            setPendientes((prev) => prev.map((x) => (x.key === p.key ? { ...x, estado: 'subiendo', error: undefined, avance: 0 } : x)));
            try {
                await adminService.uploadDocumentoMuestreador(idMuestreador, p.file, p.nombre.trim() || p.file.name, undefined, competencia.id_competencia,
                    (avance) => setPendientes((prev) => prev.map((x) => (x.key === p.key ? { ...x, avance } : x))));
                ok++;
                liberar(p);
                setPendientes((prev) => prev.filter((x) => x.key !== p.key));
            } catch (err) {
                const mensaje = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'No se pudo subir este archivo';
                setPendientes((prev) => prev.map((x) => (x.key === p.key ? { ...x, estado: 'error', error: mensaje } : x)));
            }
            setProgreso((prev) => (prev ? { ...prev, hecho: prev.hecho + 1 } : prev));
        }
        setSubiendo(false);
        setProgreso(null);
        if (ok > 0) await onSubido();
        if (ok === cola.length) {
            showToast({ type: 'success', message: ok === 1 ? `Documento agregado a "${competencia.nombre_competencia}"` : `${ok} documentos agregados a "${competencia.nombre_competencia}"` });
        } else {
            showToast({ type: 'error', message: `Se subieron ${ok} de ${cola.length}. Los que fallaron quedaron en la lista para reintentar.` });
        }
    };

    const total = pendientes.length;
    const conError = pendientes.filter((p) => p.estado === 'error').length;

    return (
        <div className="flex flex-col gap-2">
            <input
                ref={inputRef}
                type="file"
                multiple
                accept="application/pdf,image/*"
                className="hidden"
                onChange={(e) => agregar(e.target.files)}
            />
            <div
                role="button"
                tabIndex={0}
                aria-disabled={subiendo}
                onClick={() => !subiendo && inputRef.current?.click()}
                onKeyDown={(e) => { if (!subiendo && (e.key === 'Enter' || e.key === ' ')) inputRef.current?.click(); }}
                onDragOver={(e) => { e.preventDefault(); if (!subiendo) setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!subiendo) agregar(e.dataTransfer.files); }}
                className={cn(
                    'flex items-center gap-3 rounded-lg border-2 border-dashed px-3 py-2.5 transition-colors',
                    subiendo ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                    dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40 hover:bg-muted/40'
                )}
            >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <IconCloudUpload size={16} />
                </div>
                <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                    {total === 0 ? (
                        <><span className="font-medium text-foreground">Arrastre uno o varios archivos aquí</span> o haga clic para seleccionarlos · PDF o imagen, hasta {MAX_MB} MB cada uno</>
                    ) : (
                        <><span className="font-medium text-foreground">Agregar más archivos</span> · arrastre o haga clic</>
                    )}
                </p>
            </div>

            {total > 0 && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-2">
                    <div className="flex items-center justify-between gap-2 px-1">
                        <p className="flex items-center gap-2 text-xs">
                            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">{total}</span>
                            <span className="font-medium text-foreground">{total === 1 ? 'Archivo listo para subir' : 'Archivos listos para subir'}</span>
                            <span className="text-muted-foreground">· {formatTamano(pendientes.reduce((s, p) => s + p.file.size, 0))}</span>
                            {conError > 0 && !subiendo && <span className="text-destructive">· {conError} con error</span>}
                        </p>
                        {!subiendo && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive" onClick={quitarTodos}>
                                <IconTrash size={13} /> Quitar todos
                            </Button>
                        )}
                    </div>

                    <ul className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
                        {pendientes.map((p) => {
                            const ext = extensionArchivo(p.file.name);
                            return (
                                <li
                                    key={p.key}
                                    className={cn(
                                        'group/pend relative flex items-center gap-3 rounded-lg border bg-background p-2 pr-9 transition-colors',
                                        p.estado === 'error' ? 'border-destructive/50 bg-destructive/5'
                                            : p.estado === 'subiendo' ? 'border-primary/50' : 'border-border hover:border-primary/30',
                                    )}
                                >
                                    {/* Miniatura con borde y fondo para que también se vean las imágenes claras. */}
                                    <div className={cn(
                                        'relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border',
                                        p.preview ? 'border-border bg-muted' : 'border-red-100 bg-red-50 dark:border-red-900/50 dark:bg-red-950/40',
                                    )}>
                                        {p.preview ? (
                                            <img src={p.preview} alt="" className="h-full w-full object-cover" />
                                        ) : (
                                            <IconFileTypePdf size={22} className="text-red-600 dark:text-red-400" />
                                        )}
                                        {p.preview && ext && (
                                            <span className="absolute inset-x-0 bottom-0 bg-foreground/70 text-center text-[8px] font-bold uppercase leading-3 text-background">{ext}</span>
                                        )}
                                        {p.estado === 'subiendo' && (
                                            <span className="absolute inset-0 flex items-center justify-center bg-background/70">
                                                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                                            </span>
                                        )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        {/* Nombre editable "en línea": parece texto y se vuelve campo al pasar o hacer foco. */}
                                        <div className="relative">
                                            <input
                                                className="h-7 w-full rounded-md border border-transparent bg-transparent px-1.5 pr-6 text-sm font-medium text-foreground outline-none transition-colors placeholder:text-muted-foreground hover:border-border focus:border-ring focus:bg-background disabled:opacity-70"
                                                value={p.nombre}
                                                onChange={(e) => renombrar(p.key, e.target.value)}
                                                disabled={subiendo}
                                                placeholder={p.file.name}
                                                title="Nombre con que se guardará el documento"
                                                aria-label={`Nombre del documento para ${p.file.name}`}
                                            />
                                            {!subiendo && (
                                                <IconPencil size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground opacity-0 transition-opacity group-hover/pend:opacity-100" />
                                            )}
                                        </div>
                                        <p className={cn('truncate px-1.5 text-[11px]', p.estado === 'error' ? 'text-destructive' : 'text-muted-foreground')} title={p.error || p.file.name}>
                                            {p.estado === 'error'
                                                ? p.error
                                                : p.estado === 'subiendo'
                                                    ? (p.avance !== undefined && p.avance < 100 ? `Subiendo... ${p.avance}% de ${formatTamano(p.file.size)}` : 'Guardando...')
                                                    : `${ext ? ext.toUpperCase() : 'Archivo'} · ${formatTamano(p.file.size)}`}
                                        </p>
                                    </div>
                                    {!subiendo && (
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            className="absolute right-1.5 top-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                            onClick={() => quitar(p.key)}
                                            aria-label={`Quitar ${p.file.name}`}
                                            title="Quitar de la lista"
                                        >
                                            <IconX size={14} />
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>

                    {progreso && (
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(progreso.hecho / progreso.total) * 100}%` }} />
                        </div>
                    )}

                    <div className="flex items-center justify-between gap-2 px-1">
                        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <IconPencil size={11} /> Haga clic en un nombre para cambiarlo antes de subir.
                        </span>
                        <Button size="sm" onClick={subir} disabled={subiendo}>
                            {subiendo ? (
                                <>
                                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                                    Subiendo {progreso ? `${progreso.hecho + 1}/${progreso.total}` : '...'}
                                </>
                            ) : (
                                <><IconUpload size={14} /> {conError > 0 ? 'Reintentar' : 'Adjuntar'}{total > 1 ? ` ${total} archivos` : ''}</>
                            )}
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
};
