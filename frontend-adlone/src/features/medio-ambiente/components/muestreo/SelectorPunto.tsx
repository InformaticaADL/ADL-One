import { cn } from '@/lib/utils';

export interface OpcionPunto { clave: string; nombre: string; hora: string | null; pendiente: boolean }

interface Props {
    puntos: OpcionPunto[];
    /** Clave del punto abierto; vacía cuando se está viendo «Todos». */
    actual: string;
    onElegir: (clave: string) => void;
    /** «Todos» solo existe en Resultados. */
    conTodos?: boolean;
    todosActivo?: boolean;
    onTodos?: () => void;
}

const base = 'inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50';
const apagado = 'border-border bg-background text-foreground hover:bg-muted';
const encendido = 'border-primary bg-primary text-primary-foreground';

/** Los puntos de la visita por su nombre, sin numerarlos ni contarlos. Los pendientes no se pueden abrir. */
export function SelectorPunto({ puntos, actual, onElegir, conTodos, todosActivo, onTodos }: Props) {
    return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Puntos de muestreo">
            {conTodos && (
                <button type="button" aria-pressed={!!todosActivo} onClick={onTodos} className={cn(base, todosActivo ? encendido : apagado)}>Todos</button>
            )}
            {puntos.map((p) => {
                const activo = !todosActivo && p.clave === actual;
                return (
                    <button key={p.clave} type="button" disabled={p.pendiente} aria-pressed={activo} onClick={() => onElegir(p.clave)}
                        title={p.pendiente ? 'Este punto todavía no se ejecuta' : undefined}
                        className={cn(base, activo ? encendido : apagado)}>
                        {p.nombre}
                    </button>
                );
            })}
        </div>
    );
}
