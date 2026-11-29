import React, { useState } from 'react';
import { IconTrash } from '@tabler/icons-react';

import type { BorradorFicha } from '../utils/borradoresFicha';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Props {
    abierto: boolean;
    borradores: BorradorFicha[];
    /** Borrador que se está editando ahora (no se ofrece abrirlo de nuevo). */
    actualId?: string | null;
    textoCerrar: string;
    onCerrar: () => void;
    onAbrir: (b: BorradorFicha) => void;
    onEliminar: (b: BorradorFicha) => void;
}

const detalleDe = (b: BorradorFicha) => {
    const n = (b.datos?.puntos || []).filter((p: any) => String(p?.puntoMuestreo || '').trim()).length;
    const cuando = new Date(b.guardadoEn).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
    return n > 0 ? `${n} ${n === 1 ? 'punto' : 'puntos'}, guardado el ${cuando}` : `Guardado el ${cuando}`;
};

/** Lista de borradores para retomar una ficha a medio crear. Eliminar pide confirmarlo en la misma fila. */
export const BorradoresFichaDialog: React.FC<Props> = ({ abierto, borradores, actualId, textoCerrar, onCerrar, onAbrir, onEliminar }) => {
    const [porEliminar, setPorEliminar] = useState<string | null>(null);
    return (
        <Dialog open={abierto} onOpenChange={(o) => { if (!o) { setPorEliminar(null); onCerrar(); } }}>
            <DialogContent className="max-w-[560px]">
                <DialogHeader>
                    <DialogTitle>Borradores guardados</DialogTitle>
                    <DialogDescription>Retome una ficha que quedó a medias o empiece otra. Los borradores se guardan en este navegador.</DialogDescription>
                </DialogHeader>
                {borradores.length === 0 ? (
                    <p className="m-0 py-4 text-center text-sm text-muted-foreground">No hay borradores guardados.</p>
                ) : (
                    <ul className="m-0 flex max-h-[50vh] list-none flex-col gap-2 overflow-y-auto p-0">
                        {borradores.map((b) => (
                            <li key={b.id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm font-semibold">{b.nombre}</div>
                                    <div className="text-xs text-muted-foreground">{detalleDe(b)}</div>
                                </div>
                                {porEliminar === b.id ? (
                                    <>
                                        <Button type="button" variant="destructive" size="sm" onClick={() => { setPorEliminar(null); onEliminar(b); }}>Eliminar</Button>
                                        <Button type="button" variant="ghost" size="sm" onClick={() => setPorEliminar(null)}>No</Button>
                                    </>
                                ) : b.id === actualId ? (
                                    <span className="shrink-0 text-xs font-medium text-primary">En edición</span>
                                ) : (
                                    <>
                                        <Button type="button" size="sm" onClick={() => onAbrir(b)}>Continuar</Button>
                                        <Button type="button" variant="ghost" size="icon" aria-label={`Eliminar el borrador ${b.nombre}`} onClick={() => setPorEliminar(b.id)}><IconTrash size={16} /></Button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => { setPorEliminar(null); onCerrar(); }}>{textoCerrar}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
