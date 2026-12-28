import React, { useState, useMemo } from 'react';
import { IconArrowBackUp, IconClipboardText, IconMapPin, IconPlus, IconTrash, IconWand } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { refAutomatica } from '../utils/utm';
import { MapaUbicacionDialog } from './MapaUbicacionDialog';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { sinCoordenadas, type FilaPunto } from './PuntosVisitaEditor';
import {
    generarPuntos,
    nuevoPunto,
    puntosDesdeTexto,
    type PuntoFila,
} from '../utils/analisisVisita';

interface Props {
    puntos: PuntoFila[];
    onChange: (puntos: PuntoFila[]) => void;
    zonas: ComboboxOption[];
    /** Detecta la zona «No aplica» (entonces no se piden coordenadas). */
    zonaNoAplica: (zona: string) => boolean;
    /** Puntos que la visita ya tiene: van primero en la misma tabla y los nuevos siguen la numeración. */
    existentes?: {
        filas: FilaPunto[];
        /** Cómo estaba cada punto al abrir la edición (para marcar las filas que cambiaron). */
        inicial: FilaPunto[];
        onChange: (filas: FilaPunto[]) => void;
        /** Fichas marcadas para quitar de la visita (se cancelan al guardar). */
        quitados: number[];
        onQuitar?: (id: number) => void;
        onDeshacerQuitar?: (id: number) => void;
    };
}

const estaVacio = (p: PuntoFila) => !p.puntoMuestreo.trim() && !p.zona && !p.utmNorte.trim() && !p.utmEste.trim() && !p.refGoogle.trim();

/**
 * Tabla de puntos de la visita (una ficha por punto). Se pueden escribir uno por uno, generar varios con réplicas
 * («Borde AZE, Control» × 3) o pegar desde Excel.
 */
export const PuntosVisitaTable: React.FC<Props> = ({ puntos, onChange, zonas, zonaNoAplica, existentes }) => {
    // Dejar la zona vacía (no tengo la información) es distinto de «No aplica» (el punto no lleva zona).
    const [mapaDe, setMapaDe] = useState<Pick<PuntoFila, 'puntoMuestreo' | 'zona' | 'utmNorte' | 'utmEste' | 'refGoogle'> | null>(null);
    const opcionesZona = useMemo(() => [{ value: '', label: '— Sin zona —' }, ...zonas], [zonas]);
    const [nombres, setNombres] = useState('');
    const [replicas, setReplicas] = useState('1');
    const [pegarAbierto, setPegarAbierto] = useState(false);
    const [textoPegado, setTextoPegado] = useState('');

    // Lo que se genera o pega parte con la zona del primer punto (suele ser la misma en todo el centro).
    const zonaDelUltimo = () => puntos[puntos.length - 1]?.zona || existentes?.filas[existentes.filas.length - 1]?.zona || '';
    const base = (): Partial<PuntoFila> => ({ zona: puntos[0]?.zona || zonaDelUltimo() });
    const quitados = existentes?.quitados ?? [];
    // La visita no puede quedar sin puntos: si se quitan todos los que estaban, el último punto nuevo no se puede sacar.
    const esElUnico = !!existentes && existentes.filas.length === quitados.length && puntos.length === 1;
    const antes = existentes?.filas.length ?? 0; // los puntos nuevos siguen la numeración de los que ya están
    const cambiarExistente = (id: number, campo: keyof FilaPunto, valor: string) =>
        existentes?.onChange(existentes.filas.map((f) => {
            if (f.id !== id) return f;
            const nuevo = { ...f, [campo]: valor };
            // Con zona «No aplica» (o sin zona) las coordenadas no corresponden.
            if (campo === 'zona' && sinCoordenadas(valor)) { nuevo.utmNorte = ''; nuevo.utmEste = ''; }
            if (campo === 'zona' || campo === 'utmNorte' || campo === 'utmEste') return refAutomatica(nuevo);
            return nuevo;
        }));
    const agregar = (nuevos: PuntoFila[]) => {
        if (nuevos.length === 0) return;
        const sinVacios = puntos.length === 1 && estaVacio(puntos[0]) ? [] : puntos;
        onChange([...sinVacios, ...nuevos]);
    };

    const cambiar = (id: string, campo: keyof PuntoFila, valor: string) =>
        onChange(puntos.map((p) => {
            if (p.id !== id) return p;
            const nuevo = { ...p, [campo]: valor };
            // Con zona «No aplica» las coordenadas no corresponden.
            if (campo === 'zona' && zonaNoAplica(valor)) { nuevo.utmNorte = ''; nuevo.utmEste = ''; }
            if (campo === 'zona' || campo === 'utmNorte' || campo === 'utmEste') return refAutomatica(nuevo);
            return nuevo;
        }));

    // Una sola zona para todos los puntos. Las coordenadas de cada punto se conservan.
    const aplicarZonaATodos = (zona: string) => {
        // Sin zona o «No aplica»: las coordenadas no corresponden y se limpian.
        const conZona = <T extends { zona: string; utmNorte: string; utmEste: string; refGoogle: string }>(p: T): T =>
            refAutomatica(!zona || zonaNoAplica(zona) ? { ...p, zona, utmNorte: '', utmEste: '' } : { ...p, zona });
        existentes?.onChange(existentes.filas.map(conZona));
        onChange(puntos.map(conZona));
    };
    const todas = [...(existentes?.filas ?? []), ...puntos];
    const zonaComun = todas.length > 0 && todas.every((p) => p.zona && p.zona === todas[0].zona) ? todas[0].zona : '';

    const quitar = (id: string) => onChange(puntos.length > 1 || existentes ? puntos.filter((p) => p.id !== id) : [nuevoPunto()]);

    const generar = () => {
        const filas = generarPuntos(nombres, parseInt(replicas, 10) || 1, base());
        if (filas.length === 0) return;
        agregar(filas);
        setNombres('');
    };

    const pegar = () => {
        agregar(puntosDesdeTexto(textoPegado, base()));
        setTextoPegado('');
        setPegarAbierto(false);
    };

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
                <div className="text-sm font-semibold text-foreground">Generar varios puntos</div>
                <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[240px] flex-1">
                        <label className="mb-1 block text-xs text-muted-foreground" htmlFor="gen-nombres">Puntos (separados por coma)</label>
                        <Input
                            id="gen-nombres"
                            value={nombres}
                            onChange={(e) => setNombres(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); generar(); } }}
                            placeholder="Borde AZE, Control"
                        />
                    </div>
                    <div className="w-28">
                        <label className="mb-1 block text-xs text-muted-foreground" htmlFor="gen-replicas">Réplicas por punto</label>
                        <Input id="gen-replicas" type="number" min={1} max={50} value={replicas} onChange={(e) => setReplicas(e.target.value)} />
                    </div>
                    <div className="w-44">
                        <label className="mb-1 block text-xs text-muted-foreground">Zona UTM para todos los puntos</label>
                        <Combobox options={opcionesZona} value={zonaComun || undefined} onValueChange={(v) => aplicarZonaATodos(v || '')} placeholder="Elegir zona…" />
                    </div>
                    <Button type="button" onClick={generar} disabled={!nombres.trim()}><IconWand size={16} /> Generar</Button>
                    <Button type="button" variant="outline" onClick={() => setPegarAbierto(true)}><IconClipboardText size={16} /> Pegar desde Excel</Button>
                </div>
                <p className="m-0 text-xs text-muted-foreground">
                    «Borde AZE, Control» con 3 réplicas crea Borde AZE 1, 2 y 3 y Control 1, 2 y 3. Se crea una ficha por cada punto, todas agrupadas como una sola visita.
                </p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[820px] border-collapse text-sm">
                    <thead>
                        <tr className="bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                            <th className="w-10 px-3 py-2">#</th>
                            <th className="px-3 py-2">Punto de muestreo *</th>
                            <th className="w-40 px-3 py-2">Zona UTM</th>
                            <th className="w-36 px-3 py-2">UTM Este (E)</th>
                            <th className="w-36 px-3 py-2">UTM Norte (N)</th>
                            <th className="px-3 py-2">Referencia Google Maps</th>
                            <th className={cn('px-3 py-2', existentes?.onQuitar ? 'w-24' : 'w-10')} />
                        </tr>
                    </thead>
                    <tbody>
                        {existentes?.filas.map((f, i) => {
                            const sinCoord = sinCoordenadas(f.zona);
                            const cambiada = JSON.stringify(f) !== JSON.stringify(existentes.inicial[i]);
                            const quitado = quitados.includes(f.id);
                            return (
                                <tr key={f.id} className={cn('border-t border-border', cambiada && 'bg-primary/5', quitado && 'bg-destructive/5')}>
                                    <td className="px-3 py-1.5 text-muted-foreground">{i + 1}</td>
                                    <td className="px-2 py-1.5"><Input aria-label={`Nombre del punto ${i + 1}`} disabled={quitado} value={f.punto} onChange={(e) => cambiarExistente(f.id, 'punto', e.target.value)} aria-invalid={!f.punto.trim()} /></td>
                                    <td className="px-2 py-1.5"><Combobox disabled={quitado} options={opcionesZona} value={f.zona || undefined} onValueChange={(v) => cambiarExistente(f.id, 'zona', v || '')} placeholder="Sin zona" /></td>
                                    <td className="px-2 py-1.5"><Input aria-label={`UTM Este (E) del punto ${i + 1}`} inputMode="numeric" value={f.utmEste} disabled={sinCoord || quitado} onChange={(e) => cambiarExistente(f.id, 'utmEste', e.target.value)} /></td>
                                    <td className="px-2 py-1.5"><Input aria-label={`UTM Norte (N) del punto ${i + 1}`} inputMode="numeric" value={f.utmNorte} disabled={sinCoord || quitado} onChange={(e) => cambiarExistente(f.id, 'utmNorte', e.target.value)} /></td>
                                    <td className="px-2 py-1.5"><div className="flex items-center gap-1"><Input aria-label={`Referencia del punto ${i + 1}`} disabled={quitado} value={f.refGoogle} onChange={(e) => cambiarExistente(f.id, 'refGoogle', e.target.value)} placeholder="Opcional (se genera de las UTM)" /><Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={`Ver en el mapa el punto ${i + 1}`} title="Ver en el mapa lo que resulta de la zona y las UTM" onClick={() => setMapaDe({ ...f, puntoMuestreo: f.punto })}><IconMapPin size={16} /></Button></div></td>
                                    {existentes.onQuitar ? (
                                        <td className="px-2 py-1.5 text-right">
                                            {quitado ? (
                                                <Button type="button" variant="ghost" size="sm" onClick={() => existentes.onDeshacerQuitar?.(f.id)}><IconArrowBackUp size={15} /> Deshacer</Button>
                                            ) : (
                                                <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`Quitar el punto ${i + 1}`} onClick={() => existentes.onQuitar?.(f.id)} disabled={existentes.filas.length - quitados.length + puntos.length <= 1}><IconTrash size={15} /> Quitar</Button>
                                            )}
                                        </td>
                                    ) : <td />}
                                </tr>
                            );
                        })}
                        {puntos.map((p, i) => {
                            const sinCoord = !p.zona || zonaNoAplica(p.zona);
                            return (
                                <tr key={p.id} className="border-t border-border align-middle">
                                    <td className="px-3 py-1.5 text-muted-foreground">{antes + i + 1}</td>
                                    <td className="px-2 py-1.5"><Input aria-label={`Nombre del punto ${antes + i + 1}`} value={p.puntoMuestreo} onChange={(e) => cambiar(p.id, 'puntoMuestreo', e.target.value)} placeholder="Ej.: Borde AZE 1" /></td>
                                    <td className="px-2 py-1.5">
                                        <Combobox options={opcionesZona} value={p.zona || undefined} onValueChange={(v) => cambiar(p.id, 'zona', v || '')} placeholder="Sin zona" />
                                    </td>
                                    <td className="px-2 py-1.5"><Input aria-label={`UTM Este (E) del punto ${antes + i + 1}`} inputMode="numeric" value={p.utmEste} disabled={sinCoord} onChange={(e) => cambiar(p.id, 'utmEste', e.target.value)} /></td>
                                    <td className="px-2 py-1.5"><Input aria-label={`UTM Norte (N) del punto ${antes + i + 1}`} inputMode="numeric" value={p.utmNorte} disabled={sinCoord} onChange={(e) => cambiar(p.id, 'utmNorte', e.target.value)} /></td>
                                    <td className="px-2 py-1.5"><div className="flex items-center gap-1"><Input aria-label={`Referencia del punto ${antes + i + 1}`} value={p.refGoogle} onChange={(e) => cambiar(p.id, 'refGoogle', e.target.value)} placeholder="Opcional (se genera de las UTM)" /><Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={`Ver en el mapa el punto ${antes + i + 1}`} title="Ver en el mapa lo que resulta de la zona y las UTM" onClick={() => setMapaDe(p)}><IconMapPin size={16} /></Button></div></td>
                                    <td className="px-1 py-1.5 text-center">
                                        <Button type="button" variant="ghost" size="icon" aria-label={`Quitar el punto ${antes + i + 1}`} disabled={esElUnico} onClick={() => quitar(p.id)}><IconTrash size={16} /></Button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" variant="outline" onClick={() => onChange([...puntos, nuevoPunto({ zona: zonaDelUltimo() })])}>
                    <IconPlus size={16} /> Agregar punto
                </Button>
                <span className="text-xs text-muted-foreground">
                    {existentes
                        ? (puntos.length === 0 ? 'Cada punto nuevo se crea como una ficha más de la visita.' : `Se ${puntos.length === 1 ? 'creará 1 ficha más' : `crearán ${puntos.length} fichas más`} en esta visita, con los parámetros y precios del primer punto; el costo operativo se reparte entre todos.`)
                        : (puntos.length === 1 ? 'Se creará 1 ficha.' : `Se crearán ${puntos.length} fichas, agrupadas como una sola visita.`)} La referencia de Google Maps es opcional: si la deja vacía y escribe las coordenadas UTM, se genera sola; sin ninguna de las dos, la ficha queda inhabilitada para generar rutas.
                    {existentes?.onQuitar ? ' «Quitar» cancela la ficha de ese punto al guardar (con un motivo, sin borrar nada). Debe quedar al menos un punto.' : ''}
                </span>
            </div>

            <Dialog open={pegarAbierto} onOpenChange={setPegarAbierto}>
                <DialogContent className="max-w-[560px]">
                    <DialogHeader>
                        <DialogTitle>Pegar puntos desde Excel</DialogTitle>
                        <DialogDescription>
                            Copie las celdas en Excel y péguelas aquí. Una fila por punto, con las columnas en este orden: Punto, Zona, UTM Este, UTM Norte, Referencia Google Maps. Solo el punto es obligatorio; lo que falte puede completarse después.
                        </DialogDescription>
                    </DialogHeader>
                    <Textarea
                        value={textoPegado}
                        onChange={(e) => setTextoPegado(e.target.value)}
                        rows={8}
                        placeholder={'Borde AZE 1\t19S\t5400000\t600000\nBorde AZE 2\t19S\t5400100\t600050'}
                        aria-label="Puntos pegados desde Excel"
                    />
                    <DialogFooter className="gap-2 sm:gap-2">
                        <Button variant="outline" onClick={() => setPegarAbierto(false)}>Cancelar</Button>
                        <Button onClick={pegar} disabled={!textoPegado.trim()}>Agregar los puntos</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            {mapaDe && <MapaUbicacionDialog open onClose={() => setMapaDe(null)} nombre={mapaDe.puntoMuestreo} zona={mapaDe.zona} utmNorte={mapaDe.utmNorte} utmEste={mapaDe.utmEste} refGoogle={mapaDe.refGoogle} />}
        </div>
    );
};
