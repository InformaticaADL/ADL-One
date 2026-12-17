import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface OpcionPunto { clave: string; nombre: string; hora: string | null; pendiente: boolean }

interface Props {
    puntos: OpcionPunto[];
    actual: string;
    onElegir: (clave: string) => void;
}

/** Hasta 4 puntos, botones; desde 5, una lista con flechas (cabe igual con 6 que con 20). Los pendientes no se pueden abrir. */
export function SelectorPunto({ puntos, actual, onElegir }: Props) {
    const abribles = puntos.filter((p) => !p.pendiente);
    const pos = abribles.findIndex((p) => p.clave === actual);
    const ir = (d: number) => { const p = abribles[pos + d]; if (p) onElegir(p.clave); };
    const etiqueta = (p: OpcionPunto, i: number) => `${i + 1}. ${p.nombre}`;

    if (puntos.length <= 4) {
        return (
            <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Punto de la visita">
                {puntos.map((p, i) => (
                    <button key={p.clave} type="button" disabled={p.pendiente} aria-pressed={p.clave === actual} onClick={() => onElegir(p.clave)}
                        title={p.pendiente ? 'Este punto todavía no se ejecuta' : undefined}
                        className={cn('rounded-md px-3 py-1 text-sm font-medium text-muted-foreground transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                            p.clave === actual && 'bg-background text-foreground shadow-sm')}>
                        {etiqueta(p, i)}{p.pendiente ? ' (pendiente)' : ''}
                    </button>
                ))}
            </div>
        );
    }
    return (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Punto de la visita">
            <Button variant="outline" size="icon" disabled={pos <= 0} onClick={() => ir(-1)} aria-label="Punto anterior"><IconChevronLeft size={16} /></Button>
            <Select value={actual} onValueChange={onElegir}>
                <SelectTrigger className="h-9 w-[300px] max-w-full" aria-label="Elegir punto"><SelectValue /></SelectTrigger>
                <SelectContent>
                    {puntos.map((p, i) => (
                        <SelectItem key={p.clave} value={p.clave} disabled={p.pendiente}>
                            {etiqueta(p, i)}{p.pendiente ? ' (pendiente)' : p.hora ? ` (${p.hora})` : ''}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Button variant="outline" size="icon" disabled={pos < 0 || pos >= abribles.length - 1} onClick={() => ir(1)} aria-label="Punto siguiente"><IconChevronRight size={16} /></Button>
            <span className="text-sm tabular-nums text-muted-foreground">{puntos.findIndex((p) => p.clave === actual) + 1} de {puntos.length}</span>
        </div>
    );
}
