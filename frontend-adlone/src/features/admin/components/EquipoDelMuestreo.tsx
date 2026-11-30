import React from 'react';
import { IconAlertTriangle, IconLock } from '@tabler/icons-react';
import { cn } from '@/lib/utils';
import type { Muestreo } from '../services/verificacionTerreno.service';

// El equipo de un formulario de terreno, tal como lo dejó el muestreo: no se escribe a mano. Muestra su
// ficha (marca, modelo, serie, estado y vigencia) y avisa si el día del muestreo no estaba en condiciones.

interface Props {
    titulo: string;
    codigo: string | null | undefined;
    /** Error de temperatura 0,0 / 15,0 / 30,0, si el formulario lo pide. */
    errores?: [number | null | undefined, number | null | undefined, number | null | undefined];
    muestreo: Muestreo | null;
    /** Qué se dice cuando el muestreo no usó un equipo de este tipo. */
    sinEquipo: string;
}

const fecha = (v: string | null) => (v ? v.split('-').reverse().join('-') : '—');
const num = (v: number | null | undefined) => (v === null || v === undefined ? '—' : String(v).replace('.', ','));

export const EquipoDelMuestreo: React.FC<Props> = ({ titulo, codigo, errores, muestreo, sinEquipo }) => {
    const ficha = muestreo?.equipos.find((e) => e.codigo === codigo) || null;

    if (!codigo) {
        return (
            <div className="rounded-md border border-dashed border-border bg-muted/30 p-2">
                <p className="text-[11px] font-semibold text-muted-foreground">{titulo}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{sinEquipo}</p>
            </div>
        );
    }

    return (
        <div className={cn('rounded-md border p-2', ficha?.alerta ? 'border-destructive/50 bg-destructive/5' : 'border-border bg-muted/30')}>
            <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-muted-foreground">{titulo}</p>
                <span className="flex items-center gap-1 text-[10px] text-muted-foreground" title="Viene del muestreo; no se edita">
                    <IconLock size={11} /> del muestreo
                </span>
            </div>
            <p className="mt-0.5 text-sm font-semibold">{codigo}</p>
            {ficha && (
                <p className="text-[11px] text-muted-foreground">
                    {[ficha.marca, ficha.modelo, ficha.n_serie && `S/N ${ficha.n_serie}`].filter(Boolean).join(' · ')}
                </p>
            )}
            {ficha && (
                <p className="text-[11px] text-muted-foreground">
                    {ficha.estado_equipo || 'Sin estado'} · vigente hasta {fecha(ficha.vigencia)}
                </p>
            )}
            {ficha?.alerta && (
                <p className="mt-1 flex items-start gap-1 text-[11px] font-medium text-destructive">
                    <IconAlertTriangle size={13} className="mt-px shrink-0" /> {ficha.alerta}
                </p>
            )}
            {errores && (
                <div className="mt-1.5 grid grid-cols-3 gap-1">
                    {(['0,0', '15,0', '30,0'] as const).map((et, i) => (
                        <div key={et} className="rounded border border-border bg-background px-1.5 py-1 text-center">
                            <p className="text-[10px] text-muted-foreground">Error {et}</p>
                            <p className="text-xs font-semibold">{num(errores[i])}</p>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default EquipoDelMuestreo;
