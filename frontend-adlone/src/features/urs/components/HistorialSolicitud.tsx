import { IconArrowRight, IconBan, IconCheck, IconChecks, IconClock, IconEye, IconInfoCircle, IconRefresh, IconX } from '@tabler/icons-react';
import type { Icon } from '@tabler/icons-react';
import { Timeline } from '@/components/ui/timeline';
import { cn } from '@/lib/utils';
import { fechaHoraHistorial, type EntradaHistorial, type TipoAccion } from '../utils/historialSolicitud';

const MARCAS: Record<TipoAccion, { icono: Icon; color: string }> = {
    aceptada: { icono: IconCheck, color: 'text-success' },
    realizada: { icono: IconChecks, color: 'text-success' },
    rechazada: { icono: IconX, color: 'text-destructive' },
    cancelada: { icono: IconBan, color: 'text-muted-foreground' },
    revision: { icono: IconEye, color: 'text-primary' },
    derivada: { icono: IconArrowRight, color: 'text-primary' },
    pendiente: { icono: IconClock, color: 'text-warning' },
    estado: { icono: IconRefresh, color: 'text-muted-foreground' },
    nota: { icono: IconInfoCircle, color: 'text-muted-foreground' },
};

/** Quién hizo qué y cuándo; debajo, lo que escribió. */
export default function HistorialSolicitud({ entradas }: { entradas: EntradaHistorial[] }) {
    return (
        <Timeline
            items={entradas.map((e, i) => {
                const { icono: Marca, color } = MARCAS[e.tipo];
                return {
                    key: `${e.fecha}-${i}`,
                    dot: <Marca size={14} stroke={2.5} className={cn('shrink-0', color)} aria-hidden />,
                    content: (
                        <div className="flex flex-col gap-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                <p className="m-0 min-w-0 text-sm text-muted-foreground">
                                    <span className="font-semibold text-foreground">{e.usuario}</span> {e.accion}
                                </p>
                                <time dateTime={e.fecha} className="shrink-0 text-xs tabular-nums text-muted-foreground">{fechaHoraHistorial(e.fecha)}</time>
                            </div>
                            {e.detalle && <p className="m-0 whitespace-pre-line break-words text-[13px] leading-relaxed text-muted-foreground">{e.detalle}</p>}
                        </div>
                    ),
                };
            })}
        />
    );
}
