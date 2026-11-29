import { startTransition, useId, useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { espacioParaSumar } from '../utils/indicacionesMuestreador';

// Técnica y Coordinación pueden sumar una observación para el muestreador al validar: se agrega bajo lo ya escrito (no lo reemplaza).
export const SumarIndicacionMuestreador = ({ actual, area, texto, onTexto, esVisita }: {
    actual: string; area: 'Técnica' | 'Coordinación'; texto: string; onTexto: (t: string) => void; esVisita: boolean;
}) => {
    const id = useId();
    // Texto local y aviso diferido al padre: la pantalla de la ficha es grande y escribir se volvía lento
    const [local, setLocal] = useState(texto);
    const previo = actual.trim();
    const espacio = espacioParaSumar(previo, area);
    return (
        <div className="mt-4 flex flex-col gap-1.5">
            <label htmlFor={id} className="text-[13px] font-semibold text-foreground">Observación para el muestreador (opcional)</label>
            {previo && (
                <p className="m-0 whitespace-pre-line break-words rounded-md border border-border bg-background px-3 py-2 text-[13px] text-muted-foreground">{previo}</p>
            )}
            {espacio > 0 ? (
                <>
                    <Textarea id={id} value={local} onChange={(e) => { const t = e.currentTarget.value; setLocal(t); startTransition(() => onTexto(t)); }} maxLength={espacio} rows={2}
                        placeholder="Lo que debe saber o llevar quien va a terreno" className="bg-background" />
                    <span className="text-xs text-muted-foreground">
                        Se lee en el teléfono{previo ? ', debajo de lo ya escrito' : ''}{esVisita ? ', en todos los puntos de la visita' : ''}. Quedan {Math.max(0, espacio - local.length)} caracteres.
                    </span>
                </>
            ) : (
                <span id={id} className="text-xs text-muted-foreground">Ya se usaron los caracteres disponibles.</span>
            )}
        </div>
    );
};
