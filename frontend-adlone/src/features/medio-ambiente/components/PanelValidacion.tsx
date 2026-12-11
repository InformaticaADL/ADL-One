import React, { startTransition, useEffect, useId, useState } from 'react';
import { Textarea } from '@/components/ui/textarea';

// Lo que cabe en la base para las observaciones de Técnica y Coordinación.
export const LARGO_OBSERVACION = 1000;

// Texto local y aviso diferido al padre: la pantalla de la ficha es grande y escribir se volvía lento.
const CampoTexto = ({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (t: string) => void; placeholder: string }) => {
    const [local, setLocal] = useState(value);
    useEffect(() => { setLocal(value); }, [value]);
    return (
        <>
            <Textarea
                id={id} value={local} rows={3} maxLength={LARGO_OBSERVACION} placeholder={placeholder} className="bg-background"
                onChange={(e) => { const t = e.currentTarget.value; setLocal(t); startTransition(() => onChange(t)); }}
            />
            {local.length >= LARGO_OBSERVACION * 0.8 && (
                <span className="text-right text-xs text-muted-foreground">{LARGO_OBSERVACION - local.length} restantes</span>
            )}
        </>
    );
};

// Panel único para validar una ficha (Técnica y Coordinación) y para el motivo de los cambios de Comercial:
// el mismo diseño y los mismos colores en todas las áreas; el color queda solo en los botones.
export const PanelValidacion = ({
    titulo, descripcion, etiqueta, etiquetaObservacion = 'Observación de la ficha',
    ayudaObservacion = 'Queda en el historial. La ven Comercial, Técnica y Coordinación.',
    observacion, onObservacion, placeholder, faltantes = [], muestreador, acciones,
}: {
    titulo: string;
    descripcion: string;
    /** Rótulo corto junto al título, p. ej. «Visita · 6 puntos». */
    etiqueta?: string;
    etiquetaObservacion?: string;
    ayudaObservacion?: string;
    observacion: string;
    onObservacion: (t: string) => void;
    placeholder: string;
    /** Pestañas que aún no se revisan (impiden aprobar). */
    faltantes?: string[];
    /** Bloque «Observación para el muestreador», si corresponde. */
    muestreador?: React.ReactNode;
    /** Botones de acción. */
    acciones?: React.ReactNode;
}) => {
    const id = useId();
    return (
        <section className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5" aria-label={titulo}>
            <header className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                    <h5 className="m-0 text-base font-bold text-foreground">{titulo}</h5>
                    <p className="m-0 text-[13px] text-muted-foreground">{descripcion}</p>
                </div>
                {etiqueta && <span className="shrink-0 whitespace-nowrap rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">{etiqueta}</span>}
            </header>

            <div className="flex flex-col gap-1.5">
                <label htmlFor={id} className="text-[13px] font-semibold text-foreground">{etiquetaObservacion}</label>
                <p className="m-0 text-xs text-muted-foreground">{ayudaObservacion}</p>
                <CampoTexto id={id} value={observacion} onChange={onObservacion} placeholder={placeholder} />
            </div>

            {muestreador}

            {(acciones || faltantes.length > 0) && (
                <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <p className="m-0 text-xs text-muted-foreground">
                        {faltantes.length > 0 && <>Falta revisar {faltantes.length === 1 ? 'la pestaña' : 'las pestañas'} <b className="font-semibold text-foreground">{faltantes.join(', ')}</b> para poder aprobar.</>}
                    </p>
                    <div className="flex flex-wrap gap-2.5">{acciones}</div>
                </footer>
            )}
        </section>
    );
};
