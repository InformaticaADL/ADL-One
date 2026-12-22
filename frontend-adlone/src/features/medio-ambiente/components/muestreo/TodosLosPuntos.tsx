import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import apiClient from '../../../../config/axios.config';
import { armarMediciones, fotosDelPuntoDe, type Medicion } from '../../utils/medicionesPunto';
import type { FotoVisor } from './VisorFotos';
import { TABLA, TABLA_CAJA, TD, TH, TH_FILA } from './estilos';

export interface PuntoVisita { idFicha: number; correlativo: string; nombre: string; hora: string | null; pendiente: boolean }

interface Props {
    puntos: PuntoVisita[];
    /** Avisa si alguna medición de la visita tiene límite, para el texto del encabezado. */
    onConLimites?: (conLimites: boolean) => void;
    /** Abre el visor de fotos con la lista de fotos de un punto, en la foto indicada. */
    onVerFotos?: (fotos: FotoVisor[], indice: number) => void;
}

type Fila = { mediciones: Medicion[]; fotos: FotoVisor[] } | 'error';
export const clavePunto = (p: { idFicha: number; correlativo: string }) => `${p.idFicha}|${p.correlativo}`;

/** Toda la visita en una tabla: una fila por medición y una columna por punto. En rojo, lo fuera de norma. */
export function TodosLosPuntos({ puntos, onConLimites, onVerFotos }: Props) {
    const [filas, setFilas] = useState<Record<string, Fila>>({});
    const [intento, setIntento] = useState(0);
    const ejecutados = puntos.filter((p) => !p.pendiente);

    useEffect(() => {
        let vigente = true;
        setFilas({});
        // Cada punto se lee por separado: si uno falla, los demás se muestran igual
        ejecutados.forEach((p) => {
            apiClient.get(`/api/fichas/${p.idFicha}/execution-detail`, { params: { correlativo: p.correlativo } })
                .then((r) => {
                    const datos = r.data.data || r.data;
                    const { mediciones } = armarMediciones(datos);
                    const fotos = fotosDelPuntoDe(datos);
                    if (vigente) setFilas((prev) => ({ ...prev, [clavePunto(p)]: { mediciones, fotos } }));
                })
                .catch(() => { if (vigente) setFilas((prev) => ({ ...prev, [clavePunto(p)]: 'error' })); });
        });
        return () => { vigente = false; };
    }, [ejecutados.map(clavePunto).join(','), intento]); // eslint-disable-line react-hooks/exhaustive-deps

    // Filas: las mediciones de todos los puntos, en el orden en que aparecen
    const medidas = useMemo(() => {
        const vistas = new Map<string, { nombre: string; unidad: string }>();
        Object.values(filas).forEach((f) => { if (f !== 'error') f.mediciones.forEach((m) => { if (!vistas.has(m.clave)) vistas.set(m.clave, { nombre: m.nombre, unidad: m.unidad }); }); });
        return Array.from(vistas, ([clave, v]) => ({ clave, ...v }));
    }, [filas]);
    const conLimites = useMemo(() => Object.values(filas).some((f) => f !== 'error' && f.mediciones.some((m) => m.cumplimiento !== 'sin_limite')), [filas]);
    useEffect(() => { onConLimites?.(conLimites); }, [conLimites, onConLimites]);

    const cargando = ejecutados.some((p) => !filas[clavePunto(p)]);
    const conError = ejecutados.filter((p) => filas[clavePunto(p)] === 'error').length;
    const datosDe = (p: PuntoVisita) => { const f = filas[clavePunto(p)]; return f && f !== 'error' ? f : null; };

    return (
        <div className="flex flex-col gap-3">
            {cargando && <p className="m-0 text-[13px] text-muted-foreground" role="status">Cargando los puntos…</p>}
            {conError > 0 && !cargando && (
                <p className="m-0 text-[13px] text-destructive" role="alert">
                    No se pudieron leer {conError === 1 ? '1 punto' : `${conError} puntos`}.{' '}
                    <button type="button" className="font-medium underline" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
                </p>
            )}
            <div className={TABLA_CAJA}>
                <table className={TABLA}>
                    <thead>
                        <tr>
                            <th scope="col" className={cn(TH, 'sticky left-0 z-[1] min-w-[160px] bg-background')} style={{ width: '20%' }}>Medición</th>
                            {puntos.map((p) => (
                                <th key={clavePunto(p)} scope="col" className={cn(TH, 'whitespace-nowrap text-right')}>
                                    {p.nombre}{p.pendiente ? ' (pendiente)' : ''}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {medidas.map((c) => (
                            <tr key={c.clave}>
                                <th scope="row" className={cn(TH_FILA, 'sticky left-0 z-[1] bg-background')}>
                                    {c.nombre}
                                    <div className="text-xs font-normal text-muted-foreground">{c.unidad || '\u200b'}</div>
                                </th>
                                {puntos.map((p) => {
                                    const datos = datosDe(p);
                                    const m = datos?.mediciones.find((x) => x.clave === c.clave);
                                    const valor = m ? m.lecturas[m.lecturas.length - 1].valor : null;
                                    return (
                                        <td key={clavePunto(p)} className={cn(TD, 'whitespace-nowrap px-3 py-3.5 text-right text-base font-medium tabular-nums',
                                            m?.cumplimiento === 'no_cumple' && 'text-destructive')}
                                            title={m?.cumplimiento === 'no_cumple' ? `Fuera de norma${m.limite ? `, límite ${m.limite}` : ''}` : undefined}>
                                            {valor ?? (p.pendiente || datos ? <span className="text-muted-foreground">—</span> : '…')}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <FotosDeLaVisita puntos={puntos} datosDe={datosDe} cargando={cargando} onVerFotos={onVerFotos} />
        </div>
    );
}

/** Las fotos de cada punto de la visita, juntas bajo la tabla; cada foto se amplía en el visor con las demás de su punto. */
function FotosDeLaVisita({ puntos, datosDe, cargando, onVerFotos }: { puntos: PuntoVisita[]; datosDe: (p: PuntoVisita) => { fotos: FotoVisor[] } | null; cargando: boolean; onVerFotos?: Props['onVerFotos'] }) {
    const grupos = puntos.map((p) => ({ p, fotos: datosDe(p)?.fotos ?? [] })).filter((g) => g.fotos.length > 0);
    if (grupos.length === 0) return cargando ? null : <section className="flex flex-col gap-3"><h2 className="m-0 text-base font-semibold">Fotos de la visita</h2><p className="m-0 text-sm text-muted-foreground">No hay fotos en esta visita.</p></section>;
    return (
        <section className="flex flex-col gap-4">
            <h2 className="m-0 text-base font-semibold">Fotos de la visita</h2>
            {grupos.map(({ p, fotos }) => (
                <div key={clavePunto(p)} className="flex flex-col gap-2">
                    <h3 className="m-0 text-sm font-medium text-muted-foreground">{p.nombre} <span className="font-normal">({fotos.length} {fotos.length === 1 ? 'foto' : 'fotos'})</span></h3>
                    <div className="flex flex-wrap gap-3">
                        {fotos.map((f, i) => (
                            <button key={f.ruta} type="button" onClick={() => onVerFotos?.(fotos, i)}
                                className="h-[108px] w-40 shrink-0 overflow-hidden rounded-lg border border-border bg-background p-0 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-ring"
                                aria-label={`Ampliar foto de ${p.nombre}: ${f.etiqueta}`} title={f.etiqueta}>
                                <img src={`${apiClient.defaults.baseURL}${f.ruta}`} alt="" className="block h-full w-full object-cover" loading="lazy" />
                            </button>
                        ))}
                    </div>
                </div>
            ))}
        </section>
    );
}
