import { useEffect } from 'react';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import apiClient from '../../../../config/axios.config';

export interface FotoVisor { ruta: string; etiqueta: string }

interface Props {
    fotos: FotoVisor[];
    indice: number | null;
    onCambiar: (indice: number | null) => void;
}

/** Foto ampliada; con flechas (en pantalla o del teclado) se pasa a la siguiente foto del punto. */
export function VisorFotos({ fotos, indice, onCambiar }: Props) {
    const abierta = indice !== null && !!fotos[indice];
    const hay = (i: number) => i >= 0 && i < fotos.length;

    useEffect(() => {
        if (!abierta) return undefined;
        const tecla = (e: KeyboardEvent) => {
            if (e.key === 'ArrowLeft' && hay((indice as number) - 1)) onCambiar((indice as number) - 1);
            if (e.key === 'ArrowRight' && hay((indice as number) + 1)) onCambiar((indice as number) + 1);
        };
        window.addEventListener('keydown', tecla);
        return () => window.removeEventListener('keydown', tecla);
    }, [abierta, indice, fotos.length]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!abierta) return null;
    const foto = fotos[indice as number];
    return (
        <Dialog open onOpenChange={(o) => { if (!o) onCambiar(null); }}>
            <DialogContent className="max-w-[min(960px,92vw)] gap-3">
                <DialogHeader>
                    <DialogTitle className="flex flex-wrap items-baseline justify-between gap-2 pr-8">
                        <span>{foto.etiqueta}</span>
                        <span className="text-sm font-normal tabular-nums text-muted-foreground">{(indice as number) + 1} de {fotos.length}</span>
                    </DialogTitle>
                </DialogHeader>
                <img src={`${apiClient.defaults.baseURL}${foto.ruta}`} alt={foto.etiqueta} className="max-h-[72vh] w-full rounded-md bg-muted object-contain" />
                {fotos.length > 1 && (
                    <div className="flex justify-between">
                        <Button variant="outline" disabled={!hay((indice as number) - 1)} onClick={() => onCambiar((indice as number) - 1)}>
                            <IconChevronLeft size={16} /> Anterior
                        </Button>
                        <Button variant="outline" disabled={!hay((indice as number) + 1)} onClick={() => onCambiar((indice as number) + 1)}>
                            Siguiente <IconChevronRight size={16} />
                        </Button>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
