import React from 'react';
import { IconLink, IconUser } from '@tabler/icons-react';
import { cn } from '@/lib/utils';
import type { EquipoHistorialCompartido, OrigenLineaHistorial } from '../services/fichasEquipo.service';

// Historial compartido entre equipos asociados (OI-FoGe-24): de qué equipo viene cada línea.

const nombreEquipo = (e: EquipoHistorialCompartido) => `${e.codigo}${e.nombre ? ` · ${e.nombre}` : ''}`;

/** Etiqueta bajo la observación: «Propio», «Compartido · de TER.01…» o «Propio y en TER.01…». */
export const OrigenLineaBadge: React.FC<{ origen?: OrigenLineaHistorial; equipos?: EquipoHistorialCompartido[]; codigoPropio?: string }> = ({ origen = 'PROPIO', equipos = [], codigoPropio }) => {
    const otros = equipos.map(nombreEquipo).join(', ');
    const texto = origen === 'COMPARTIDO' ? `Compartido · escrita en ${otros}`
        : origen === 'AMBOS' ? `Propio · también en ${otros}`
            : `Propio${codigoPropio ? ` · ${codigoPropio}` : ''}`;
    return (
        <span
            className={cn('inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                origen === 'PROPIO' ? 'border-border bg-muted/60 text-muted-foreground' : 'border-info/40 bg-info/10 text-info')}
            title={texto}
        >
            {origen === 'PROPIO' ? <IconUser size={11} className="shrink-0" /> : <IconLink size={11} className="shrink-0" />}
            <span className="truncate">{texto}</span>
        </span>
    );
};

/** Aviso sobre la tabla: con qué equipos comparte el historial y cuántas líneas son propias y compartidas. */
export const AvisoHistorialCompartido: React.FC<{ asociados?: EquipoHistorialCompartido[]; propias?: number; compartidas?: number }> = ({ asociados = [], propias, compartidas }) => {
    if (asociados.length === 0) return null;
    return (
        <div className="flex items-start gap-2 rounded-lg border border-info/30 bg-info/5 px-3 py-2 text-xs text-foreground" role="note">
            <IconLink size={14} className="mt-0.5 shrink-0 text-info" />
            <div className="min-w-0">
                <p>
                    Comparte el historial con{' '}
                    {asociados.map((a, i) => (
                        <React.Fragment key={a.codigo}>
                            {i > 0 && ', '}
                            <span className="font-semibold">{nombreEquipo(a)}</span>
                            <span className="text-muted-foreground"> ({a.relacion === 'ASOCIADO_DE_ESTE' ? 'su equipo asociado' : 'lo tiene como asociado'})</span>
                        </React.Fragment>
                    ))}
                    .
                </p>
                {propias !== undefined && compartidas !== undefined && (
                    <p className="mt-0.5 text-muted-foreground">En este año: {propias} propia{propias === 1 ? '' : 's'} y {compartidas} compartida{compartidas === 1 ? '' : 's'}.</p>
                )}
            </div>
        </div>
    );
};
