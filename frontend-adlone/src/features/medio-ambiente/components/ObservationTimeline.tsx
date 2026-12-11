import React, { useEffect, useState } from 'react';
import { fichaService } from '../services/ficha.service';
import { cn } from '@/lib/utils';
import { FlujoFicha } from './FlujoFicha';
import { construirEventos, fechaCorta, type DatosCreacion, type TimelineEvent, type Tono } from './historialEventos';

interface ObservationTimelineProps {
    /** Sin límite de altura propio: para mostrarla dentro de un panel que ya hace scroll. */
    sinLimiteDeAltura?: boolean;
    fichaId: number;
    /** Estado actual de la ficha (id_validaciontecnica): si se entrega, se muestra en qué paso va. */
    idEstado?: number;
    // Datos para crear el evento de creación si no está en el historial
    creationData?: DatosCreacion;
}

const PUNTO: Record<Tono, string> = { ok: 'bg-success', mal: 'bg-destructive', neutro: 'bg-muted-foreground' };

export const ObservationTimeline: React.FC<ObservationTimelineProps> = ({ fichaId, creationData, sinLimiteDeAltura, idEstado }) => {
    const [events, setEvents] = useState<TimelineEvent[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!fichaId) return;
        setLoading(true);
        fichaService.getHistorial(fichaId)
            .then((data) => {
                setEvents(construirEventos(data || [], creationData));
            })
            .catch((err) => console.error('Error loading history:', err))
            .finally(() => setLoading(false));
    }, [fichaId, creationData]);

    if (loading) return (
        <div className="flex flex-col items-center gap-2 py-8">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <span className="text-xs text-muted-foreground">Cargando historial...</span>
        </div>
    );

    return (
        <div className="flex flex-col gap-5">
            {idEstado !== undefined && <FlujoFicha idEstado={idEstado} />}
            {events.length === 0 ? (
                <div className="py-6 text-center">
                    <span className="text-sm italic text-muted-foreground">No hay eventos registrados.</span>
                </div>
            ) : (
                <div className={cn(idEstado !== undefined && 'border-t border-border pt-4')}>
                    {idEstado !== undefined && <h4 className="mb-3 mt-0 text-[13px] font-semibold text-foreground">Historial</h4>}
                    <div className={cn(sinLimiteDeAltura ? 'overflow-x-hidden' : 'max-h-[420px] overflow-y-auto overflow-x-hidden pr-2')}>
                        <ol className="m-0 flex list-none flex-col p-0">
                            {events.map((e, idx) => (
                                <li key={e.id} className="grid grid-cols-[14px_minmax(0,1fr)] gap-x-3">
                                    <div className="flex flex-col items-center" aria-hidden="true">
                                        <span className={cn('mt-1 h-2.5 w-2.5 shrink-0 rounded-full', PUNTO[e.tono])} />
                                        {idx < events.length - 1 && <span className="w-px flex-1 bg-border" />}
                                    </div>
                                    <div className={cn('min-w-0', idx < events.length - 1 && 'pb-4')}>
                                        <p className="m-0 text-[13px] font-semibold leading-snug text-foreground">
                                            {e.titulo}
                                            {e.estado && (
                                                <span className={cn('ml-2 inline-block rounded-full px-2 py-0.5 align-middle text-[11.5px] font-medium',
                                                    e.tono === 'ok' ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground')}>
                                                    {e.estado}
                                                </span>
                                            )}
                                        </p>
                                        <p className="m-0 text-xs text-muted-foreground">{e.user} · {fechaCorta(e.date)}</p>
                                        {e.comentario && (
                                            <p className="m-0 mt-1.5 whitespace-pre-wrap break-words border-l-2 border-border py-0.5 pl-3 text-[13px] text-foreground">{e.comentario}</p>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </div>
                </div>
            )}
        </div>
    );
};
