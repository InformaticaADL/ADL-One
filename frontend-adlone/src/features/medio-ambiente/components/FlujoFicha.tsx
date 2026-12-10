import React from 'react';
import { cn } from '@/lib/utils';

// Dónde está la ficha en su camino: Comercial → Técnica → Coordinación → Programación → Terreno.
const PASOS = ['Comercial', 'Técnica', 'Coordinación', 'Programación', 'Terreno'] as const;

// id_validaciontecnica → paso actual (índice en PASOS) y una frase corta que dice qué espera.
const ESTADOS: Record<number, { paso: number; texto: string }> = {
    0: { paso: 0, texto: 'En Comercial, todavía no se envía a validar.' },
    2: { paso: 0, texto: 'Devuelta a Comercial por Técnica para corregir.' },
    4: { paso: 0, texto: 'Devuelta a Comercial por Coordinación para corregir.' },
    3: { paso: 1, texto: 'Espera la aprobación del Área Técnica.' },
    1: { paso: 2, texto: 'Espera la aprobación de Coordinación.' },
    6: { paso: 3, texto: 'Aprobada. Falta programarla.' },
    5: { paso: 4, texto: 'Programada: en ejecución en terreno.' },
    8: { paso: 5, texto: 'Ciclo finalizado.' },
};

export const FlujoFicha = ({ idEstado }: { idEstado?: number }) => {
    if (idEstado === 7) return <p className="m-0 text-[13px] font-medium text-destructive">Ficha cancelada.</p>;
    const estado = ESTADOS[Number(idEstado)];
    if (!estado) return null;
    return (
        <div className="flex flex-col gap-2.5">
            <h4 className="m-0 text-[13px] font-semibold text-foreground">Dónde está la ficha</h4>
            <ol className="m-0 grid list-none grid-cols-5 gap-1.5 p-0" aria-label="Pasos de la ficha">
                {PASOS.map((nombre, i) => {
                    const hecho = i < estado.paso;
                    const actual = i === estado.paso;
                    return (
                        <li key={nombre} className="flex flex-col gap-1.5" aria-current={actual ? 'step' : undefined}>
                            <span className={cn('h-1 rounded-sm', hecho ? 'bg-success' : actual ? 'bg-primary' : 'bg-border')} aria-hidden="true" />
                            <span className={cn('text-xs', actual ? 'font-bold text-primary' : hecho ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                                {nombre}
                                <span className="sr-only">{hecho ? ' (listo)' : actual ? ' (paso actual)' : ' (pendiente)'}</span>
                            </span>
                        </li>
                    );
                })}
            </ol>
            <p className="m-0 text-xs text-muted-foreground">{estado.texto}</p>
        </div>
    );
};
