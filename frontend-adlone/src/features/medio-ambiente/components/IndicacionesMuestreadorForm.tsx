import React, { useState } from 'react';
import { IconDeviceMobile } from '@tabler/icons-react';

import { LARGO_INDICACION, type Indicaciones } from '../utils/indicacionesMuestreador';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

interface Props {
    puntos: Array<{ id: string; nombre: string }>;
    valor: Indicaciones;
    onChange: (v: Indicaciones) => void;
}

/** Instrucciones que el muestreador lee en el teléfono. Una para todos los puntos y, si hace falta, distinta en alguno. */
export const IndicacionesMuestreadorForm: React.FC<Props> = ({ puntos, valor, onChange }) => {
    const hayPropias = puntos.some((p) => valor.propias[p.id] !== undefined);
    const [abierto, setAbierto] = useState(false);
    const varios = puntos.length > 1;
    const ponerPropia = (id: string, texto: string | undefined) => {
        const propias = { ...valor.propias };
        if (texto === undefined) delete propias[id];
        else propias[id] = texto;
        onChange({ ...valor, propias });
    };
    return (
        <div className="mb-4 rounded-xl border border-primary/40 bg-primary/5 p-4">
            <div className="mb-1 flex flex-wrap items-center gap-2">
                <label htmlFor="indicacion-muestreador" className="text-[13px] font-semibold">Observación para el muestreador</label>
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"><IconDeviceMobile size={13} /> Se ve en el teléfono</span>
            </div>
            <p className="m-0 mb-2 text-xs text-muted-foreground">{varios ? 'Vale para todos los puntos de la visita.' : 'La instrucción que debe leer en terreno.'} Por ejemplo: «Recolectar las muestras a 5 metros de profundidad».</p>
            <Textarea id="indicacion-muestreador" rows={2} maxLength={LARGO_INDICACION} value={valor.general} onChange={(e) => onChange({ ...valor, general: e.target.value })} placeholder="Sin observación para el muestreador" />
            <p className="m-0 mt-1 text-right text-[11px] text-muted-foreground">{valor.general.length} / {LARGO_INDICACION} caracteres</p>
            {varios && (abierto || hayPropias ? (
                <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
                    <span className="text-xs font-semibold">Distinta en algún punto</span>
                    {puntos.map((p, i) => {
                        const propia = valor.propias[p.id];
                        const nombre = p.nombre.trim() || `Punto ${i + 1}`;
                        return (
                            <div key={p.id} className="grid items-start gap-2 md:grid-cols-[180px_minmax(0,1fr)_auto]">
                                <span className="pt-2 text-[13px] font-medium">{nombre}</span>
                                <Textarea rows={1} maxLength={LARGO_INDICACION} aria-label={`Observación para el muestreador en ${nombre}`} value={propia ?? ''}
                                    placeholder={propia === '' ? 'Sin observación en este punto' : 'Igual que la general'}
                                    onChange={(e) => ponerPropia(p.id, e.target.value === '' ? undefined : e.target.value)} />
                                {propia !== undefined ? <Button type="button" variant="ghost" size="sm" onClick={() => ponerPropia(p.id, undefined)}>Usar la general</Button> : <span />}
                            </div>
                        );
                    })}
                </div>
            ) : (
                <Button type="button" variant="ghost" size="sm" onClick={() => setAbierto(true)}>Escribir una distinta en algún punto</Button>
            ))}
        </div>
    );
};
