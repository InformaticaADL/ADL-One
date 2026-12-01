import React, { useEffect, useState } from 'react';
import { IconTrash, IconLock } from '@tabler/icons-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { formatearFechaHoraCorta } from '@/lib/fechas';
import { fichasEquipoService as api, type ObservacionEliminada } from '../services/fichasEquipo.service';

// Observaciones de historial eliminadas de un equipo: registro interno, solo para Informática y Gestión de Calidad
// (el servidor lo exige). Es un dato aparte: no entra en el Historial por año, el OI-FoGe-24 ni ninguna otra ficha.

interface Props {
    idEquipo: number | null;
    codigo?: string | null;
    onClose: () => void;
}

export const ObservacionesEliminadasDialog: React.FC<Props> = ({ idEquipo, codigo, onClose }) => {
    const [lista, setLista] = useState<ObservacionEliminada[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!idEquipo) return;
        let vigente = true;
        setLista(null);
        setError(null);
        api.historialEliminadas(idEquipo)
            .then((r) => { if (vigente) setLista(r.eliminadas); })
            .catch((e) => {
                if (!vigente) return;
                setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'No se pudieron leer las observaciones eliminadas.');
            });
        return () => { vigente = false; };
    }, [idEquipo]);

    return (
        <Dialog open={!!idEquipo} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="shadcn-scope max-h-[85vh] w-[95vw] max-w-2xl overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2"><IconTrash size={18} /> Observaciones de historial eliminadas{codigo ? ` · ${codigo}` : ''}</DialogTitle>
                    <DialogDescription className="flex items-start gap-1.5">
                        <IconLock size={14} className="mt-0.5 shrink-0" />
                        Registro interno (Informática y Gestión de Calidad): qué se eliminó, cuándo y por qué. No aparece en el historial del equipo ni en ninguna ficha.
                    </DialogDescription>
                </DialogHeader>

                {error ? (
                    <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>
                ) : lista === null ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>
                ) : lista.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">No se ha eliminado ninguna observación del historial de este equipo.</p>
                ) : (
                    <ul className="flex flex-col gap-2">
                        {lista.map((x, i) => (
                            <li key={i} className="flex flex-col gap-1.5 rounded-lg border border-border p-3 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant="outline">{x.anio ? `Historial ${x.anio}` : 'Sin año'}</Badge>
                                    {x.fecha && <span className="text-xs text-muted-foreground">Fecha de la observación: {x.fecha}</span>}
                                </div>
                                <p className="whitespace-pre-wrap text-muted-foreground line-through">{x.texto}</p>
                                <p><span className="font-medium">Motivo:</span> {x.motivo || '—'}</p>
                                <p className="text-xs text-muted-foreground">Eliminada por {x.usuario || '—'} · {formatearFechaHoraCorta(x.eliminada)}</p>
                            </li>
                        ))}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    );
};

export default ObservacionesEliminadasDialog;
