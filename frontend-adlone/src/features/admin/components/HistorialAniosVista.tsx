import React, { useEffect, useState } from 'react';
import { IconCalendarEvent } from '@tabler/icons-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { VistaPreviaPdf } from './VistaPreviaPdf';
import { AvisoHistorialCompartido } from './OrigenHistorial';
import { fichasEquipoService as api, type HistorialAnios } from '../services/fichasEquipo.service';
import type { Equipo } from '../services/equipo.service';

// Historial por año (OI-FoGe-24) solo para consultar: los años en una columna y, al lado, el documento del año elegido.
// No se agregan ni corrigen observaciones aquí (eso se hace desde la ficha del equipo, en Equipos).

interface Props {
    equipo: Equipo | null;
    onClose: () => void;
}

export const HistorialAniosVista: React.FC<Props> = ({ equipo, onClose }) => {
    const idEquipo = equipo?.id_equipo ?? null;
    const [historial, setHistorial] = useState<HistorialAnios | null>(null);
    const [anio, setAnio] = useState<number | null>(null);
    const [falla, setFalla] = useState(false);
    // Equipo cuyo historial ya llegó: mientras no coincide con el abierto, se muestra «Cargando…».
    const [cargadoDe, setCargadoDe] = useState<number | null>(null);

    useEffect(() => {
        if (!idEquipo) return;
        let vigente = true;
        api.historialAnios(idEquipo)
            .then((h) => { if (!vigente) return; setHistorial(h); setAnio(h.anios[0]?.anio ?? null); setFalla(false); setCargadoDe(idEquipo); })
            .catch(() => { if (!vigente) return; setHistorial(null); setFalla(true); setCargadoDe(idEquipo); });
        return () => { vigente = false; };
    }, [idEquipo]);

    const cargando = cargadoDe !== idEquipo;
    const anios = cargando ? [] : historial?.anios ?? [];
    const aviso = cargando ? 'Cargando el historial…'
        : falla ? 'No se pudo cargar el historial del equipo.'
            : anios.length === 0 ? 'Las observaciones de este equipo no tienen fechas: aún no hay años para el historial.'
                : null;

    return (
        <Dialog open={!!equipo} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="flex max-h-[94vh] w-[96vw] max-w-5xl flex-col gap-4 overflow-hidden lg:h-[94vh]">
                <DialogHeader>
                    <DialogTitle className="flex flex-wrap items-center gap-2">
                        Historial por año
                        <Badge variant="secondary" className="font-mono text-[11px]">OI-FoGe-24</Badge>
                    </DialogTitle>
                    <DialogDescription>
                        Equipo <span className="font-semibold text-foreground">{equipo?.codigo}</span>{equipo?.nombre ? ` · ${equipo.nombre}` : ''}
                    </DialogDescription>
                </DialogHeader>

                {!cargando && <AvisoHistorialCompartido asociados={historial?.asociados} />}

                <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[150px_minmax(0,1fr)]">
                    {/* Años, uno bajo otro (el más reciente arriba). */}
                    <nav aria-label="Años del historial" className="flex min-h-0 gap-2 overflow-x-auto md:flex-col md:overflow-y-auto md:overflow-x-visible">
                        {anios.map((a) => (
                            <button
                                key={a.anio}
                                type="button"
                                onClick={() => setAnio(a.anio)}
                                aria-pressed={anio === a.anio}
                                className={cn(
                                    'flex shrink-0 flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors',
                                    anio === a.anio ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card hover:bg-muted',
                                )}
                            >
                                <span className="text-sm font-semibold tabular-nums">{a.anio}</span>
                                <span className="text-xs text-muted-foreground">{a.cantidad} {a.cantidad === 1 ? 'registro' : 'registros'}</span>
                            </button>
                        ))}
                        {!cargando && anios.length === 0 && (
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><IconCalendarEvent size={14} /> Sin años</span>
                        )}
                    </nav>

                    {/* Documento del año elegido. */}
                    <VistaPreviaPdf
                        className="min-h-[60vh] md:min-h-0"
                        clave={`${idEquipo}-${anio}`}
                        aviso={aviso}
                        generar={async () => (idEquipo && anio ? api.historialPdf(idEquipo, anio) : null)}
                    />
                </div>
            </DialogContent>
        </Dialog>
    );
};

export default HistorialAniosVista;
