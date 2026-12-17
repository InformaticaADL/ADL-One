import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import apiClient from '../../../../config/axios.config';
import { armarMediciones, type Medicion } from '../../utils/medicionesPunto';

export interface PuntoVisita { idFicha: number; correlativo: string; nombre: string; hora: string | null; pendiente: boolean }

interface Props {
    puntos: PuntoVisita[];
    /** Clave del punto abierto («idFicha|correlativo»). */
    actual: string;
    onElegir: (punto: PuntoVisita) => void;
}

type Fila = { mediciones: Medicion[]; fotos: number } | 'error';
export const clavePunto = (p: { idFicha: number; correlativo: string }) => `${p.idFicha}|${p.correlativo}`;
const valorDe = (m: Medicion) => `${m.lecturas[m.lecturas.length - 1].valor}${m.unidad ? ` ${m.unidad}` : ''}`;

/** Toda la visita en una tabla: una fila por medición y una columna por punto (caben 8 puntos, o 20 con desplazamiento). En rojo, lo fuera de norma. */
export function TodosLosPuntos({ puntos, actual, onElegir }: Props) {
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
                    const { mediciones, otrasFotos } = armarMediciones(datos);
                    const fotos = mediciones.reduce((n, m) => n + m.fotos.length, otrasFotos.length);
                    if (vigente) setFilas((prev) => ({ ...prev, [clavePunto(p)]: { mediciones, fotos } }));
                })
                .catch(() => { if (vigente) setFilas((prev) => ({ ...prev, [clavePunto(p)]: 'error' })); });
        });
        return () => { vigente = false; };
    }, [ejecutados.map(clavePunto).join(','), intento]); // eslint-disable-line react-hooks/exhaustive-deps

    // Filas: las mediciones de todos los puntos, en el orden en que aparecen
    const medidas = useMemo(() => {
        const vistas = new Map<string, string>();
        Object.values(filas).forEach((f) => { if (f !== 'error') f.mediciones.forEach((m) => { if (!vistas.has(m.clave)) vistas.set(m.clave, m.nombre); }); });
        return Array.from(vistas, ([clave, nombre]) => ({ clave, nombre }));
    }, [filas]);
    const cargando = ejecutados.some((p) => !filas[clavePunto(p)]);
    const conError = ejecutados.filter((p) => filas[clavePunto(p)] === 'error').length;
    const vacio = <span className="text-muted-foreground">—</span>;
    const datosDe = (p: PuntoVisita) => { const f = filas[clavePunto(p)]; return f && f !== 'error' ? f : null; };

    return (
        <div className="flex flex-col gap-3">
            <p className="m-0 text-sm text-muted-foreground" role="status">
                {cargando ? 'Cargando los puntos…' : 'En rojo, lo que está fuera de norma. Toque el nombre de un punto para ver su detalle.'}
            </p>
            {conError > 0 && !cargando && (
                <div role="alert" className="text-sm text-destructive">
                    No se pudieron leer {conError === 1 ? '1 punto' : `${conError} puntos`}. <Button variant="link" className="h-auto p-0" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>
                </div>
            )}
            <div className="overflow-x-auto rounded-xl border border-border">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead scope="col" className="sticky left-0 z-[1] min-w-[170px] bg-background">Medición</TableHead>
                            {puntos.map((p) => (
                                <TableHead key={clavePunto(p)} scope="col" className={cn('whitespace-nowrap', clavePunto(p) === actual && 'text-foreground')}>
                                    {p.pendiente
                                        ? <span>{p.nombre} <Badge variant="warning">Pendiente</Badge></span>
                                        : <button type="button" className="font-medium hover:underline" onClick={() => onElegir(p)}>{p.nombre}</button>}
                                </TableHead>
                            ))}
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        <TableRow>
                            <TableCell className="sticky left-0 z-[1] bg-background font-medium">Hora</TableCell>
                            {puntos.map((p) => <TableCell key={clavePunto(p)} className="tabular-nums">{p.hora || vacio}</TableCell>)}
                        </TableRow>
                        {medidas.map((c) => (
                            <TableRow key={c.clave}>
                                <TableCell className="sticky left-0 z-[1] whitespace-nowrap bg-background font-medium">{c.nombre}</TableCell>
                                {puntos.map((p) => {
                                    const datos = datosDe(p);
                                    const m = datos?.mediciones.find((x) => x.clave === c.clave);
                                    return (
                                        <TableCell key={clavePunto(p)} className={cn('whitespace-nowrap tabular-nums', m?.cumplimiento === 'no_cumple' && 'font-semibold text-destructive')}>
                                            {m ? valorDe(m) : (p.pendiente || datos ? vacio : '…')}
                                        </TableCell>
                                    );
                                })}
                            </TableRow>
                        ))}
                        <TableRow>
                            <TableCell className="sticky left-0 z-[1] bg-background font-medium">Fotos</TableCell>
                            {puntos.map((p) => {
                                const datos = datosDe(p);
                                return <TableCell key={clavePunto(p)}>{datos ? (datos.fotos > 0 ? <span className="tabular-nums">{datos.fotos}</span> : <Badge variant="warning">Sin fotos</Badge>) : vacio}</TableCell>;
                            })}
                        </TableRow>
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
