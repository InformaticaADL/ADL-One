import { useCallback, useEffect, useId, useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { fichaService } from '../services/ficha.service';
import { espacioParaSumar } from '../utils/indicacionesMuestreador';
import { fechaCorta, notasParaMuestreador, type NotaMuestreador } from './historialEventos';

interface Props {
    fichaId: number;
    /** Lo ya guardado en la ficha (para saber cuánto espacio queda). */
    actual: string;
    /** Área desde la que puede escribir quien mira; null = solo lectura. */
    etapa: 'tecnica' | 'coordinacion' | null;
    esVisita: boolean;
    total?: number;
    onGuardado: () => void;
    onError: (mensaje: string) => void;
}

// Aparte de la línea de tiempo: lo que Técnica y Coordinación le dejaron escrito al muestreador, y un formulario para sumar otra.
export const NotasParaMuestreador = ({ fichaId, actual, etapa, esVisita, total, onGuardado, onError }: Props) => {
    const id = useId();
    const [notas, setNotas] = useState<NotaMuestreador[]>([]);
    const [texto, setTexto] = useState('');
    const [guardando, setGuardando] = useState(false);
    const area = etapa === 'coordinacion' ? 'Coordinación' : 'Técnica';
    const espacio = espacioParaSumar(actual || '', area);

    const cargar = useCallback(() => {
        if (!fichaId) return;
        fichaService.getHistorial(fichaId).then((d) => setNotas(notasParaMuestreador(d || []))).catch(() => setNotas([]));
    }, [fichaId]);
    useEffect(cargar, [cargar]);

    const guardar = async () => {
        if (!etapa || !texto.trim() || guardando) return;
        setGuardando(true);
        try {
            await fichaService.agregarIndicacionMuestreador(fichaId, etapa, texto.trim());
            setTexto('');
            cargar();
            onGuardado();
        } catch (e: any) {
            onError(e?.response?.data?.message || e?.message || 'No se pudo guardar la observación.');
        } finally { setGuardando(false); }
    };

    return (
        <div className="flex flex-col gap-3">
            <div>
                <h4 className="mb-1 mt-0 text-lg font-semibold">Observaciones para el muestreador</h4>
                <p className="m-0 text-xs text-muted-foreground">
                    Se leen en el teléfono{esVisita ? `, en ${total ? `los ${total} puntos` : 'todos los puntos'} de la visita` : ''}. Se pueden sumar en cualquier momento.
                </p>
            </div>
            {notas.length === 0 ? (
                <p className="m-0 text-sm italic text-muted-foreground">No hay observaciones para el muestreador.</p>
            ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                    {notas.map((n) => (
                        <li key={n.id} className="min-w-0">
                            <p className="m-0 text-xs text-muted-foreground">{n.area ? `${n.area} · ` : ''}{n.user} · {fechaCorta(n.date)}</p>
                            <p className="m-0 mt-1 whitespace-pre-wrap break-words border-l-2 border-border py-0.5 pl-3 text-[13px] text-foreground">{n.texto}</p>
                        </li>
                    ))}
                </ul>
            )}
            {etapa && (espacio > 0 ? (
                <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                    <label htmlFor={id} className="text-[13px] font-semibold text-foreground">Nueva observación ({area})</label>
                    <Textarea id={id} value={texto} onChange={(e) => setTexto(e.currentTarget.value)} maxLength={espacio} rows={3}
                        placeholder="Lo que debe saber o llevar quien va a terreno" className="bg-background" />
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-muted-foreground">{Math.max(0, espacio - texto.length)} restantes</span>
                        <Button onClick={guardar} disabled={!texto.trim() || guardando}>{guardando ? 'Guardando…' : 'Guardar observación'}</Button>
                    </div>
                </div>
            ) : (
                <span className="text-xs text-muted-foreground">Ya se usaron los caracteres disponibles.</span>
            ))}
        </div>
    );
};

