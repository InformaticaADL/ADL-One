import React, { useEffect, useRef } from 'react';
import { IconAlertTriangle, IconCheck } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import type { CargaEnCurso } from '../../services/competenciaFlujo.service';
import { textoAvance, useEscaneosEnCurso } from './escaneosEnCurso';

/** Hoja con una línea de luz que la recorre: la lectura sigue en el servidor. */
export const HojaLeyendo: React.FC<{ className?: string }> = ({ className }) => (
    <span className={cn('relative block h-9 w-7 shrink-0 overflow-hidden rounded-[3px] border border-primary/40 bg-background shadow-sm', className)} aria-hidden="true">
        <span className="absolute inset-x-1.5 top-1.5 flex flex-col gap-[3px]">
            {[100, 80, 90, 60, 85, 70].map((w, i) => <span key={i} className="block h-[2px] rounded-full bg-muted-foreground/30" style={{ width: `${w}%` }} />)}
        </span>
        <span className="linea-escaneo absolute inset-x-0 h-[2px] bg-primary shadow-[0_0_8px_2px] shadow-primary/60" />
    </span>
);

export const BarraAvance: React.FC<{ leidas: number; total: number; className?: string }> = ({ leidas, total, className }) => (
    <span className={cn('relative block h-1.5 overflow-hidden rounded-full bg-muted', className)}>
        {total > 0
            ? <span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(4, (leidas / total) * 100)}%` }} />
            : <span className="barra-indeterminada absolute inset-y-0 left-0 block w-1/3 rounded-full bg-primary" />}
    </span>
);

interface Props {
    // Abre las competencias de ese muestreador con la carga a la vista.
    onAbrir: (c: CargaEnCurso) => void;
    // No se muestra mientras la ventana de competencias está abierta (ahí se ve en el botón).
    oculto?: boolean;
    activo?: boolean;
}

// Aviso flotante de las lecturas de PDF escaneado que siguen con la ventana cerrada.
export const EscaneosSegundoPlano: React.FC<Props> = ({ onAbrir, oculto, activo = true }) => {
    const cargas = useEscaneosEnCurso(activo);
    const { showToast } = useToast();
    const anteriores = useRef(new Map<string, string>());

    // Avisa cuando termina una lectura que estaba en curso.
    useEffect(() => {
        for (const c of cargas) {
            const antes = anteriores.current.get(c.token);
            if (antes === 'LEYENDO' && c.estado === 'REVISION') showToast({ type: 'success', message: `Terminó la lectura del PDF de ${c.nombre_muestreador}: ya puede revisarlo`, duration: 8000 });
            if (antes === 'LEYENDO' && c.estado === 'ERROR') showToast({ type: 'error', message: `No se pudo leer el PDF de ${c.nombre_muestreador}`, duration: 8000 });
        }
        anteriores.current = new Map(cargas.map((c) => [c.token, c.estado]));
    }, [cargas, showToast]);

    if (oculto || cargas.length === 0) return null;

    return (
        // Por encima de las ventanas (z 300), para verse también con Competencias abierta.
        <div data-escaneos-flotantes="" className="pointer-events-none fixed bottom-4 right-4 z-[310] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
            {cargas.map((c) => (
                <div key={c.token} className={cn('adl-fade-in pointer-events-auto flex items-center gap-3 rounded-xl border bg-card p-3 shadow-lg',
                    c.estado === 'REVISION' ? 'border-success/50' : c.estado === 'ERROR' ? 'border-destructive/50' : 'border-border')}>
                    {c.estado === 'LEYENDO' || c.estado === 'GUARDANDO' ? <HojaLeyendo />
                        : c.estado === 'REVISION'
                            ? <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success/15 text-success"><IconCheck size={18} /></span>
                            : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive"><IconAlertTriangle size={18} /></span>}
                    <div className="min-w-0 flex-1">
                        <p className={cn('truncate text-sm font-medium', c.estado === 'LEYENDO' ? 'shimmer' : 'text-foreground')}>
                            {c.estado === 'LEYENDO' ? 'Leyendo PDF escaneado' : c.estado === 'GUARDANDO' ? 'Guardando formularios' : c.estado === 'REVISION' ? 'Listo para revisar' : 'No se pudo leer el PDF'}
                        </p>
                        <p className="truncate text-xs text-muted-foreground" title={c.nombre_muestreador}>{c.nombre_muestreador}</p>
                        {c.estado === 'LEYENDO' && (
                            <>
                                <BarraAvance leidas={c.leidas} total={c.total} className="mt-1.5" />
                                <p className="mt-1 text-[11px] text-muted-foreground">{textoAvance(c)} · en segundo plano</p>
                            </>
                        )}
                    </div>
                    <Button size="sm" variant={c.estado === 'REVISION' ? 'default' : 'outline'} className="shrink-0" onClick={() => onAbrir(c)}>
                        {c.estado === 'REVISION' ? 'Revisar' : 'Ver'}
                    </Button>
                </div>
            ))}
        </div>
    );
};
