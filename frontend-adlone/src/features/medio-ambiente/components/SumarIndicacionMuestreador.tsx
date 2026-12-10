import { startTransition, useId, useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { espacioParaSumar } from '../utils/indicacionesMuestreador';

// Técnica y Coordinación pueden sumar una observación para el muestreador al validar: se agrega bajo lo ya escrito (no lo reemplaza).
export const SumarIndicacionMuestreador = ({ actual, area, texto, onTexto, esVisita, total }: {
    actual: string; area: 'Técnica' | 'Coordinación'; texto: string; onTexto: (t: string) => void; esVisita: boolean; total?: number;
}) => {
    const id = useId();
    // Texto local y aviso diferido al padre: la pantalla de la ficha es grande y escribir se volvía lento
    const [local, setLocal] = useState(texto);
    const previo = actual.trim();
    const espacio = espacioParaSumar(previo, area);
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-[13px] font-semibold text-foreground">Observación para el muestreador</label>
            <p className="m-0 text-xs text-muted-foreground">
                Se lee en el teléfono{esVisita ? `, en ${total ? `los ${total} puntos` : 'todos los puntos'} de la visita` : ''}{previo ? ', debajo de lo ya escrito' : ''}.
            </p>
            {previo && (
                <p className="m-0 whitespace-pre-line break-words border-l-2 border-border py-0.5 pl-3 text-[13px] text-foreground">{previo}</p>
            )}
            {espacio > 0 ? (
                <>
                    <Textarea id={id} value={local} onChange={(e) => { const t = e.currentTarget.value; setLocal(t); startTransition(() => onTexto(t)); }} maxLength={espacio} rows={3}
                        placeholder="Lo que debe saber o llevar quien va a terreno" className="bg-background" />
                    <span className="text-right text-xs text-muted-foreground">{Math.max(0, espacio - local.length)} restantes</span>
                </>
            ) : (
                <span id={id} className="text-xs text-muted-foreground">Ya se usaron los caracteres disponibles.</span>
            )}
        </div>
    );
};
