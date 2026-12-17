import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import apiClient from '../../../../config/axios.config';
import { armarMediciones, type Medicion } from '../../utils/medicionesPunto';
import { TABLA, TABLA_CAJA, TD, TH, TH_FILA } from './estilos';

export interface PuntoVisita { idFicha: number; correlativo: string; nombre: string; hora: string | null; pendiente: boolean }

interface Props {
    puntos: PuntoVisita[];
    /** Avisa si alguna medición de la visita tiene límite, para el texto del encabezado. */
    onConLimites?: (conLimites: boolean) => void;
}

type Fila = { mediciones: Medicion[] } | 'error';
export const clavePunto = (p: { idFicha: number; correlativo: string }) => `${p.idFicha}|${p.correlativo}`;

/** Toda la visita en una tabla: una fila por medición y una columna por punto. En rojo, lo fuera de norma. */
export function TodosLosPuntos({ puntos, onConLimites }: Props) {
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
                    const { mediciones } = armarMediciones(r.data.data || r.data);
                    if (vigente) setFilas((prev) => ({ ...prev, [clavePunto(p)]: { mediciones } }));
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
                <p className="m-0 text-[13px] text-red-700 dark:text-red-400" role="alert">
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
                                            m?.cumplimiento === 'no_cumple' && 'text-red-700 dark:text-red-400')}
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
        </div>
    );
}
