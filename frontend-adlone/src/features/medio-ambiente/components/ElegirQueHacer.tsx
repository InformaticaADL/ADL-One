// Antes de cancelar o quitar una asignación se pregunta qué va a pasar con el muestreo: las tres acciones se confunden y solo una es definitiva.
import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ProtectedContent } from '../../../components/auth/ProtectedContent';

interface Props {
    abierto: boolean;
    /** «este muestreo» o «los N puntos pendientes de la visita». */
    sujeto: string;
    onCerrar: () => void;
    onReagendar: () => void;
    onQuitar: () => void;
    onCancelar: () => void;
}

const Opcion: React.FC<{ pregunta: string; accion: string; efecto: string; onClick: () => void; peligro?: boolean }> = ({ pregunta, accion, efecto, onClick, peligro }) => (
    <button
        type="button"
        onClick={onClick}
        className={`w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${peligro ? 'border-destructive/40 hover:bg-destructive/5' : 'border-border hover:bg-muted'}`}
    >
        <span className="block text-[13px] text-muted-foreground">{pregunta}</span>
        <span className={`block text-sm font-semibold ${peligro ? 'text-destructive' : 'text-foreground'}`}>{accion}</span>
        <span className="block text-[13px] text-foreground/80">{efecto}</span>
    </button>
);

export const ElegirQueHacer: React.FC<Props> = ({ abierto, sujeto, onCerrar, onReagendar, onQuitar, onCancelar }) => (
    <Dialog open={abierto} onOpenChange={(o) => { if (!o) onCerrar(); }}>
        <DialogContent>
            <DialogHeader><DialogTitle>¿Se va a hacer {sujeto}?</DialogTitle></DialogHeader>
            <div className="flex flex-col gap-2">
                <ProtectedContent permission={['MA_CALENDARIO_REAGENDAR', 'MA_CALENDARIO_REASIGNAR']}>
                    <Opcion pregunta="Sí, y ya sé cuándo o quién" accion="Reagendar o reasignar" efecto="Sigue programado, con la nueva fecha o muestreador." onClick={onReagendar} />
                </ProtectedContent>
                <ProtectedContent permission={['FI_GEST_ASIG', 'MA_CALENDARIO_CANCELAR']}>
                    <Opcion pregunta="Sí, pero todavía no sé cuándo" accion="Quitar asignación" efecto="Queda pendiente de coordinar, sin fecha ni muestreador. No se cancela nada y se puede agendar de nuevo." onClick={onQuitar} />
                </ProtectedContent>
                <ProtectedContent permission="MA_CALENDARIO_CANCELAR">
                    <Opcion peligro pregunta="No se va a hacer" accion="Cancelar" efecto="Queda como cancelado, con motivo y observación. No vuelve a la cola de coordinación." onClick={onCancelar} />
                </ProtectedContent>
            </div>
            <DialogFooter><Button variant="outline" onClick={onCerrar}>Volver sin cambios</Button></DialogFooter>
        </DialogContent>
    </Dialog>
);
