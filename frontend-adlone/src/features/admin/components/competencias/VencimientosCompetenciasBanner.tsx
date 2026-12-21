import React, { useEffect, useState } from 'react';
import { IconAlertTriangle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { competenciaFlujoService, formatFechaISO, type VencimientoCompetencia } from '../../services/competenciaFlujo.service';

interface Props {
    // Se abre la ventana de competencias de ese muestreador, con la competencia seleccionada.
    onAbrir: (v: VencimientoCompetencia) => void;
    // Cambia cuando hay que volver a consultar (ej. se cerró la ventana de competencias).
    recargarKey?: number;
}

// Aviso de competencias con monitoreo anual vencido o por vencer. No se muestra
// si la migración del flujo está pendiente, si no hay casos o si la consulta falla.
export const VencimientosCompetenciasBanner: React.FC<Props> = ({ onAbrir, recargarKey }) => {
    const [lista, setLista] = useState<VencimientoCompetencia[]>([]);
    const [abierto, setAbierto] = useState(false);

    useEffect(() => {
        let activo = true;
        competenciaFlujoService.vencimientos()
            .then((r) => { if (activo) setLista(r.migracion_pendiente ? [] : r.lista); })
            .catch(() => { if (activo) setLista([]); });
        return () => { activo = false; };
    }, [recargarKey]);

    if (lista.length === 0) return null;

    return (
        <>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2" role="status">
                <IconAlertTriangle size={16} className="shrink-0 text-warning" />
                <p className="min-w-0 flex-1 text-sm text-foreground">{lista.length} competencia(s) con monitoreo anual vencido o por vencer</p>
                <Button size="sm" variant="outline" onClick={() => setAbierto(true)}>Ver</Button>
            </div>
            <Dialog open={abierto} onOpenChange={setAbierto}>
                <DialogContent className="flex max-h-[85vh] w-[95vw] max-w-2xl flex-col gap-4">
                    <DialogHeader>
                        <DialogTitle>Monitoreos anuales por vencer o vencidos</DialogTitle>
                        <DialogDescription>Haga clic en una fila para abrir las competencias de ese muestreador.</DialogDescription>
                    </DialogHeader>
                    <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-1">
                        {lista.map((v) => (
                            <li key={`${v.id_muestreador}-${v.id_competencia}`}>
                                <button
                                    type="button"
                                    onClick={() => { setAbierto(false); onAbrir(v); }}
                                    className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <span className="min-w-0 flex-1 basis-48">
                                        <span className="block truncate text-sm font-medium text-foreground">{v.nombre_muestreador}</span>
                                        <span className="block truncate text-xs text-muted-foreground">{v.nombre_competencia}</span>
                                    </span>
                                    <span className="text-xs text-muted-foreground">Vence {formatFechaISO(v.vence)}</span>
                                    <Badge variant={v.estado === 'VENCIDO' ? 'destructive' : 'warning'}>{v.estado === 'VENCIDO' ? 'Vencido' : 'Por vencer'}</Badge>
                                </button>
                            </li>
                        ))}
                    </ul>
                </DialogContent>
            </Dialog>
        </>
    );
};
