import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Radio } from '@/components/ui/radio';
import { Combobox } from '@/components/ui/combobox';
import { cn } from '@/lib/utils';
import { IconDownload } from '@tabler/icons-react';

export type FormatoExportar = 'pdf' | 'excel';

export interface AlcanceExportar {
    id: string;
    etiqueta: string;
    cantidad: number;
}

interface Props {
    open: boolean;
    onClose: () => void;
    titulo: string;
    alcances: AlcanceExportar[];
    /** Nombre de lo que se cuenta: singular y plural. */
    unidad: [string, string];
    /** Agrega la opción de exportar un solo elemento, elegido de una lista. */
    uno?: { etiqueta: string; buscar: string; opciones: { value: string; label: string }[] };
    contenido: Record<FormatoExportar, string>;
    /** Cantidad máxima que admite el PDF. */
    maxPdf?: number;
    /** Nombre del archivo, sin extensión. */
    nombreArchivo: string;
    obtener: (alcance: string, formato: FormatoExportar, elegido: string) => Promise<Blob>;
}

const UNO = 'uno';

// Como se pide un archivo, el mensaje de error llega dentro de un Blob.
const motivoDe = async (error: any): Promise<string> => {
    const cuerpo = error?.response?.data;
    if (cuerpo instanceof Blob) {
        try { return JSON.parse(await cuerpo.text())?.message || 'No se pudo generar el archivo.'; } catch { return 'No se pudo generar el archivo.'; }
    }
    return cuerpo?.message || 'No se pudo generar el archivo. Revise la conexión e intente de nuevo.';
};

/** El diálogo del botón «Exportar»: qué se exporta y en qué formato. Los filtros son los de la pantalla; aquí no se repiten. */
export const ExportarDialog: React.FC<Props> = ({ open, onClose, titulo, alcances, unidad, uno, contenido, maxPdf, nombreArchivo, obtener }) => {
    const [alcance, setAlcance] = useState('');
    const [formato, setFormato] = useState<FormatoExportar>('pdf');
    const [elegido, setElegido] = useState('');
    const [generando, setGenerando] = useState(false);
    const [error, setError] = useState('');

    // Al abrir se propone la primera opción que tenga algo.
    useEffect(() => {
        if (!open) return;
        setAlcance(alcances.find((a) => a.cantidad > 0)?.id || alcances[0]?.id || '');
        setElegido('');
        setError('');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const cantidad = alcance === UNO ? (elegido ? 1 : 0) : alcances.find((a) => a.id === alcance)?.cantidad || 0;
    const excedePdf = formato === 'pdf' && !!maxPdf && cantidad > maxPdf;
    const contar = (n: number) => `${n} ${n === 1 ? unidad[0] : unidad[1]}`;

    const descargar = async () => {
        setGenerando(true);
        setError('');
        try {
            const blob = await obtener(alcance, formato, elegido);
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `${nombreArchivo}.${formato === 'excel' ? 'xlsx' : 'pdf'}`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            onClose();
        } catch (e) {
            setError(await motivoDe(e));
        } finally {
            setGenerando(false);
        }
    };

    const opcion = (id: string, etiqueta: string, detalle: string, apagada: boolean) => (
        <label key={id} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm', alcance === id ? 'border-primary bg-primary/5' : 'border-border', apagada ? 'opacity-50' : 'cursor-pointer')}>
            <Radio checked={alcance === id} onChange={() => { setAlcance(id); setError(''); }} disabled={apagada || generando} />
            <span className="min-w-0 flex-1 font-medium">{etiqueta}</span>
            {detalle && <span className="shrink-0 text-xs text-muted-foreground">{detalle}</span>}
        </label>
    );

    return (
        <Dialog open={open} onOpenChange={(o) => { if (!o && !generando) onClose(); }}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{titulo}</DialogTitle>
                </DialogHeader>

                <div role="radiogroup" aria-label="Qué exportar" className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">¿Qué quiere exportar?</span>
                    {alcances.map((a) => opcion(a.id, a.etiqueta, contar(a.cantidad), a.cantidad === 0))}
                    {uno && opcion(UNO, uno.etiqueta, '', false)}
                    {uno && alcance === UNO && (
                        <Combobox options={uno.opciones} value={elegido} onValueChange={(v) => { setElegido(v); setError(''); }} placeholder="Elegir..." searchPlaceholder={uno.buscar} />
                    )}
                </div>

                <div role="radiogroup" aria-label="Formato" className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Formato</span>
                    <div className="grid grid-cols-2 gap-2">
                        {(['pdf', 'excel'] as FormatoExportar[]).map((f) => (
                            <label key={f} className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2', formato === f ? 'border-primary bg-primary/5' : 'border-border')}>
                                <Radio checked={formato === f} onChange={() => { setFormato(f); setError(''); }} disabled={generando} />
                                <span className="min-w-0">
                                    <span className="block text-sm font-medium">{f === 'pdf' ? 'PDF' : 'Excel'}</span>
                                    <span className="block text-xs text-muted-foreground">{contenido[f]}</span>
                                </span>
                            </label>
                        ))}
                    </div>
                </div>

                {excedePdf && <p role="alert" className="m-0 text-sm text-destructive">El PDF admite hasta {contar(maxPdf!)}. Acote los filtros o elija Excel.</p>}
                {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}

                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={generando}>Cancelar</Button>
                    <Button onClick={descargar} disabled={generando || cantidad === 0 || excedePdf}>
                        {generando ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <IconDownload size={16} />}
                        {generando ? 'Generando...' : 'Descargar'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
