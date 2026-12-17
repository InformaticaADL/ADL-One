import React, { useMemo, useState } from 'react';
import { IconCheck, IconZoomIn, IconArrowRight } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Revisión del reparto antes de guardar: a la izquierda, los formularios que el sistema propone (con cuántas hojas trae
// cada uno); a la derecha, sus hojas. Se pueden seleccionar hojas y moverlas a otro formulario o dejarlas sin asignar.
// Nada se guarda hasta confirmar.

const SIN = '__sin__';

// Código leído en la hoja (número 35 o texto «Rhu-35») → «Rhu-35».
const codigoDe = (v: string | number | null | undefined): string | null => {
    if (v === null || v === undefined || v === '') return null;
    return typeof v === 'number' ? `Rhu-${String(v).padStart(2, '0')}` : String(v);
};

export interface HojaRevision { hoja: number; miniatura: string | null; codigoLeido: string | number | null }
export interface PropuestaRevision {
    grupos: { codigo: string; hojas: number[] }[];
    sinAsignar: { hoja: number; codigoLeido: string | number | null; motivo: string }[];
    hojas: HojaRevision[];
}

interface Props {
    propuesta: PropuestaRevision;
    formularios: string[];
    nombre: (codigo: string) => string;
    ocupado: boolean;
    onConfirmar: (grupos: Record<string, number[]>) => void;
    onZoom: (hoja: number) => void;
}

export const RevisionReparto: React.FC<Props> = ({ propuesta, formularios, nombre, ocupado, onConfirmar, onZoom }) => {
    // Reparto actual: formulario → hojas (la clave SIN son las hojas sin asignar).
    const [reparto, setReparto] = useState<Record<string, number[]>>(() => {
        const r: Record<string, number[]> = {};
        for (const g of propuesta.grupos) r[g.codigo] = [...g.hojas].sort((a, b) => a - b);
        r[SIN] = propuesta.sinAsignar.map((x) => x.hoja).sort((a, b) => a - b);
        return r;
    });
    const [activo, setActivo] = useState<string>(() => propuesta.grupos[0]?.codigo ?? SIN);
    const [seleccion, setSeleccion] = useState<number[]>([]);
    const [destino, setDestino] = useState<string>('');

    const miniatura = useMemo(() => new Map(propuesta.hojas.map((h) => [h.hoja, h])), [propuesta.hojas]);
    const claves = useMemo(() => [...Object.keys(reparto).filter((k) => k !== SIN && reparto[k].length > 0), SIN], [reparto]);
    const hojasActivo = reparto[activo] ?? [];
    const totalGuardar = Object.entries(reparto).filter(([k, h]) => k !== SIN && h.length > 0).reduce((n, [, h]) => n + h.length, 0);

    const alternar = (hoja: number) => setSeleccion((s) => (s.includes(hoja) ? s.filter((x) => x !== hoja) : [...s, hoja]));

    const mover = () => {
        if (!destino || !seleccion.length) return;
        setReparto((r) => {
            const nuevo: Record<string, number[]> = {};
            for (const [k, hs] of Object.entries(r)) nuevo[k] = hs.filter((h) => !seleccion.includes(h));
            nuevo[destino] = [...(nuevo[destino] ?? []), ...seleccion].sort((a, b) => a - b);
            return nuevo;
        });
        setSeleccion([]);
        setDestino('');
    };

    const confirmar = () => {
        const grupos: Record<string, number[]> = {};
        for (const [k, hs] of Object.entries(reparto)) if (k !== SIN && hs.length) grupos[k] = hs;
        onConfirmar(grupos);
    };

    const destinos = [...new Set([...Object.keys(reparto).filter((k) => k !== SIN), ...formularios])].filter((k) => k !== activo);

    return (
        <div className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">
                Revise el reparto. Si una hoja está en el formulario que no es, selecciónela y muévala. Nada se guarda hasta que confirme.
            </p>
            <div className="grid gap-3 md:grid-cols-[220px_1fr]">
                {/* Formularios propuestos */}
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {claves.map((k) => (
                        <li key={k}>
                            <button type="button" onClick={() => { setActivo(k); setSeleccion([]); }} aria-pressed={activo === k}
                                className={cn('flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors',
                                    activo === k ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                                    k === SIN && 'border-dashed')}>
                                <span className="min-w-0 truncate font-medium">{k === SIN ? 'Sin asignar' : nombre(k)}</span>
                                <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px]', k === SIN ? 'bg-warning/20 text-warning-foreground' : 'bg-muted text-muted-foreground')}>
                                    {(reparto[k] ?? []).length}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>

                {/* Hojas del formulario elegido */}
                <div className="flex min-w-0 flex-col gap-2">
                    <p className="text-xs font-medium">
                        {activo === SIN ? 'Hojas sin asignar' : nombre(activo)} · {hojasActivo.length} {hojasActivo.length === 1 ? 'hoja' : 'hojas'}
                        {seleccion.length > 0 && <span className="ml-2 text-primary">· {seleccion.length} seleccionada{seleccion.length === 1 ? '' : 's'}</span>}
                    </p>
                    {hojasActivo.length === 0 ? (
                        <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">No hay hojas aquí.</p>
                    ) : (
                        <div className="grid max-h-[46vh] grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                            {hojasActivo.map((n) => {
                                const h = miniatura.get(n);
                                const marcada = seleccion.includes(n);
                                // Si la hoja dice otro formulario, se avisa: puede estar mal asignada.
                                const leido = codigoDe(h?.codigoLeido);
                                const choca = !!leido && activo !== SIN && leido !== activo;
                                return (
                                    <div key={n} className="relative">
                                        <button type="button" aria-pressed={marcada} onClick={() => alternar(n)}
                                            className={cn('flex w-full flex-col gap-1 rounded-md border p-1 text-left text-[11px]',
                                                marcada ? 'border-primary ring-2 ring-primary/40' : 'border-border hover:bg-muted/50')}>
                                            {h?.miniatura
                                                ? <img src={h.miniatura} alt={`Hoja ${n}`} className="aspect-[3/4] w-full rounded bg-white object-contain" />
                                                : <span className="flex aspect-[3/4] items-center justify-center rounded bg-muted">Hoja {n}</span>}
                                            <span className="font-medium">Hoja {n}</span>
                                            {choca && <span className="rounded bg-destructive/15 px-1 py-px font-medium text-destructive">Dice {leido}</span>}
                                        </button>
                                        <button type="button" title="Ver la hoja en grande" aria-label={`Ver la hoja ${n} en grande`} onClick={() => onZoom(n)}
                                            className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-background/90 shadow hover:bg-background">
                                            <IconZoomIn size={13} />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {seleccion.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2">
                            <span className="text-xs">Mover {seleccion.length} hoja{seleccion.length === 1 ? '' : 's'} a</span>
                            <select value={destino} onChange={(e) => setDestino(e.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-xs">
                                <option value="">Elija el destino…</option>
                                {destinos.map((k) => <option key={k} value={k}>{k === SIN ? 'Sin asignar' : nombre(k)}</option>)}
                            </select>
                            <Button size="sm" variant="outline" disabled={!destino} onClick={mover}><IconArrowRight size={14} /> Mover</Button>
                        </div>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">{totalGuardar} hoja{totalGuardar === 1 ? '' : 's'} para guardar; las sin asignar quedan sin guardar.</span>
                <Button disabled={ocupado || totalGuardar === 0} onClick={confirmar} aria-busy={ocupado}>
                    <IconCheck size={15} /> {ocupado ? 'Guardando…' : 'Confirmar y guardar'}
                </Button>
            </div>
        </div>
    );
};

export default RevisionReparto;
