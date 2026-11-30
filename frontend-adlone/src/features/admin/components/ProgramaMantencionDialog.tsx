import React, { useCallback, useEffect, useState } from 'react';
import { IconDownload, IconDeviceFloppy, IconEye, IconInfoCircle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { formatearFechaHoraCorta } from '@/lib/fechas';
import { useToast } from '../../../contexts/ToastContext';
import PdfViewerModal from '../../facturacion/components/PdfViewerModal';
import { VistaPreviaPdf } from './VistaPreviaPdf';
import { programaMantencionService as api, type DatosPrograma, type VersionPrograma } from '../services/programaMantencion.service';

// OI-FoGe-23 · Programa de Mantención y Calibración Externa de Equipos. Se arma solo con el inventario y las
// revisiones ya hechas: aquí se elige el año y la fecha de actualización, se ve el documento al lado y se descarga
// o se guarda como versión oficial (Revisión documental del año o una actualización por un cambio).

const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const hoy = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dmy = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(2, 4)}` : '—');

interface Props {
    open: boolean;
    onClose: () => void;
    /** Año con que abre (por defecto el actual). */
    anioInicial?: number;
}

export const ProgramaMantencionDialog: React.FC<Props> = ({ open, onClose, anioInicial }) => {
    const { showToast } = useToast();
    const actual = new Date().getFullYear();
    const [anio, setAnio] = useState(anioInicial ?? actual);
    const [actualizacion, setActualizacion] = useState(hoy());
    const [datos, setDatos] = useState<DatosPrograma | null>(null);
    const [versiones, setVersiones] = useState<VersionPrograma[]>([]);
    const [guardando, setGuardando] = useState(false);
    const [bajando, setBajando] = useState(false);
    const [pdf, setPdf] = useState<{ url: string; titulo: string } | null>(null);

    const cargar = useCallback(async () => {
        try {
            const [d, v] = await Promise.all([api.datos(anio), api.versiones(anio)]);
            setDatos(d);
            setVersiones(v);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo armar el programa' });
        }
    }, [anio, showToast]);
    useEffect(() => { if (open) cargar(); }, [open, cargar]);

    const fechaOk = /^\d{4}-\d{2}-\d{2}$/.test(actualizacion);

    const descargar = async () => {
        setBajando(true);
        try {
            const r = await api.pdf(anio, actualizacion);
            const a = document.createElement('a');
            a.href = r.url;
            a.download = r.nombre;
            a.click();
            setTimeout(() => URL.revokeObjectURL(r.url), 4000);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo generar el programa' });
        } finally {
            setBajando(false);
        }
    };

    const guardar = async () => {
        setGuardando(true);
        try {
            await api.guardar(anio, actualizacion);
            showToast({ type: 'success', message: `Programa ${anio} guardado como versión oficial (actualización ${dmy(actualizacion)})` });
            setVersiones(await api.versiones(anio));
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo guardar el programa' });
        } finally {
            setGuardando(false);
        }
    };

    const verVersion = async (v: VersionPrograma) => {
        try {
            setPdf({ url: await api.versionPdfUrl(v.id_documento), titulo: `OI-FoGe-23 Programa ${v.anio} · actualización ${dmy(v.actualizacion)}` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir la versión' });
        }
    };

    // El año de la revisión que se acaba de registrar puede quedar fuera de los tres de siempre.
    const anios = [...new Set([actual - 1, actual, actual + 1, ...(anioInicial ? [anioInicial] : [])])].sort();

    return (
        <>
            <Dialog open={open} onOpenChange={(o) => { if (!o && !guardando) onClose(); }}>
                <DialogContent className="shadcn-scope flex h-[94vh] w-[97vw] max-w-[1400px] flex-col gap-3 overflow-hidden sm:max-w-[1400px]">
                    <DialogHeader>
                        <DialogTitle>Programa de Mantención y Calibración Externa (OI-FoGe-23)</DialogTitle>
                        <DialogDescription>Se arma con el inventario y las revisiones ya registradas. A la derecha se ve el documento como queda.</DialogDescription>
                    </DialogHeader>

                    <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
                        {/* Izquierda: año, fecha de actualización, resumen y versiones guardadas */}
                        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
                            <div>
                                <p className="text-xs font-medium text-muted-foreground">Año del programa</p>
                                <div className="mt-1 flex gap-1.5">
                                    {anios.map((a) => (
                                        <button key={a} type="button" onClick={() => setAnio(a)}
                                            className={cn('h-9 flex-1 rounded-md border text-sm transition-colors',
                                                anio === a ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted')}>
                                            {a}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                                Fecha de actualización
                                <Input type="date" value={actualizacion} onChange={(e) => setActualizacion(e.target.value)} />
                            </label>

                            <div className="rounded-lg border border-border">
                                <div className="flex items-center justify-between border-b border-border px-3 py-2">
                                    <span className="text-xs font-semibold">Equipos en el programa {anio}</span>
                                    <Badge variant="secondary">{datos?.filas.length ?? '…'}</Badge>
                                </div>
                                <div className="divide-y divide-border">
                                    {(datos?.resumen || []).map((r) => (
                                        <div key={r.grupo} className="flex items-center justify-between px-3 py-1.5 text-xs">
                                            <span className="font-mono">{r.grupo}</span>
                                            <span className="flex items-center gap-2">
                                                {r.sin_revisiones > 0 && <span className="text-amber-600">{r.sin_revisiones} sin fechas</span>}
                                                <span className="font-medium">{r.equipos}</span>
                                            </span>
                                        </div>
                                    ))}
                                    {datos && !datos.resumen.length && <p className="px-3 py-2 text-xs text-muted-foreground">Sin equipos para este año.</p>}
                                </div>
                            </div>

                            <p className="flex items-start gap-1.5 rounded-md bg-muted/50 p-2 text-[11px] leading-relaxed text-muted-foreground">
                                <IconInfoCircle size={14} className="mt-px shrink-0" />
                                <span>
                                    La X va en el mes de cada revisión hecha y, desde la última, cada 3 meses (trimestral), 6 (semestral) o 12 (anual).
                                    Un equipo que ingresó en el año aparece solo si ya tuvo su primera revisión; si no, desde el año siguiente.
                                    Los de frecuencia diaria (cloro) van sin X. MOD+SOD y MPA+SON van en una fila.
                                </span>
                            </p>

                            <div className="flex flex-col gap-2">
                                <Button variant="outline" onClick={descargar} disabled={!fechaOk || bajando}>
                                    <IconDownload size={16} /> {bajando ? 'Generando…' : 'Descargar PDF'}
                                </Button>
                                <Button onClick={guardar} disabled={!fechaOk || guardando}>
                                    <IconDeviceFloppy size={16} /> {guardando ? 'Guardando…' : 'Guardar versión oficial'}
                                </Button>
                            </div>

                            <div className="rounded-lg border border-border">
                                <p className="border-b border-border px-3 py-2 text-xs font-semibold">Versiones guardadas {anio}</p>
                                {versiones.length ? (
                                    <div className="divide-y divide-border">
                                        {versiones.map((v) => (
                                            <div key={v.id_documento} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                                                <div className="min-w-0">
                                                    <p className="font-medium">Actualización {dmy(v.actualizacion)}</p>
                                                    <p className="truncate text-[11px] text-muted-foreground">
                                                        {v.nombre_usuario || '—'} · {formatearFechaHoraCorta(v.fecha_creacion)}{v.equipos != null ? ` · ${v.equipos} equipos` : ''}
                                                    </p>
                                                </div>
                                                <Button variant="ghost" size="sm" onClick={() => verVersion(v)}><IconEye size={14} /> Ver</Button>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="px-3 py-2 text-xs text-muted-foreground">Todavía no hay versiones guardadas de este año.</p>
                                )}
                            </div>
                        </div>

                        {/* Derecha: el documento como queda */}
                        <VistaPreviaPdf
                            className="min-h-[60vh] lg:min-h-0"
                            clave={`${anio}|${actualizacion}`}
                            aviso={fechaOk ? null : 'Indique la fecha de actualización.'}
                            generar={() => api.pdf(anio, actualizacion)}
                        />
                    </div>
                </DialogContent>
            </Dialog>
            <PdfViewerModal open={!!pdf} onClose={() => { if (pdf) URL.revokeObjectURL(pdf.url); setPdf(null); }} url={pdf?.url ?? null} title={pdf?.titulo} />
        </>
    );
};

export default ProgramaMantencionDialog;
