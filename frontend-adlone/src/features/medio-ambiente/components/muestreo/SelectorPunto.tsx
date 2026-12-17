import { cn } from '@/lib/utils';

export interface OpcionPunto { clave: string; nombre: string; hora: string | null; pendiente: boolean }

interface Props {
    puntos: OpcionPunto[];
    /** Clave del punto abierto; se ignora mientras se ve «Todos». */
    actual: string;
    onElegir: (clave: string) => void;
    /** «Todos» solo existe en Resultados. */
    conTodos?: boolean;
    todosActivo?: boolean;
    onTodos?: () => void;
}

const BASE = 'inline-flex h-11 items-center justify-center rounded-lg border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50';
const APAGADO = 'border-border bg-background text-foreground hover:bg-muted';
const ENCENDIDO = 'border-primary bg-primary text-primary-foreground';

/** Los puntos de la visita por su nombre, sin numerarlos ni contarlos. Los pendientes no se pueden abrir. */
export function SelectorPunto({ puntos, actual, onElegir, conTodos, todosActivo, onTodos }: Props) {
    return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Puntos de muestreo">
            {conTodos && (
                <button type="button" aria-pressed={!!todosActivo} onClick={onTodos} className={cn(BASE, todosActivo ? ENCENDIDO : APAGADO)}>Todos</button>
            )}
            {puntos.map((p) => {
                const activo = !todosActivo && p.clave === actual;
                return (
                    <button key={p.clave} type="button" disabled={p.pendiente} aria-pressed={activo} onClick={() => onElegir(p.clave)}
                        title={p.pendiente ? 'Este punto todavía no se ejecuta' : undefined}
                        className={cn(BASE, activo ? ENCENDIDO : APAGADO)}>
                        {p.nombre}
                    </button>
                );
            })}
        </div>
    );
}
