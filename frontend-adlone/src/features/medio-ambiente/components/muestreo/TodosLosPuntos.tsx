import { Fragment, useEffect, useMemo, useState } from 'react';
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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

// Con más mediciones que estas no caben como columnas: quedan temperatura y pH, y el resto se resume por punto
const MAX_COLUMNAS = 4;
const PRINCIPALES = ['tecnica_488', 'tecnica_466'];
const valorDe = (m: Medicion) => `${m.lecturas[m.lecturas.length - 1].valor}${m.unidad ? ` ${m.unidad}` : ''}`;

type Fila = { mediciones: Medicion[]; fotos: number } | 'error';
export const clavePunto = (p: { idFicha: number; correlativo: string }) => `${p.idFicha}|${p.correlativo}`;

/** Tabla de toda la visita: un punto por fila y una columna por medición, con lo que está fuera de norma o sin foto marcado. */
export function TodosLosPuntos({ puntos, actual, onElegir }: Props) {
    const [filas, setFilas] = useState<Record<string, Fila>>({});
    const [intento, setIntento] = useState(0);
    const [abiertos, setAbiertos] = useState<string[]>([]);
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

    // Columnas: las mediciones de todos los puntos, en el orden en que aparecen
    const columnas = useMemo(() => {
        const vistas = new Map<string, string>();
        Object.values(filas).forEach((f) => { if (f !== 'error') f.mediciones.forEach((m) => { if (!vistas.has(m.clave)) vistas.set(m.clave, m.nombre); }); });
        return Array.from(vistas, ([clave, nombre]) => ({ clave, nombre }));
    }, [filas]);
    const compacto = columnas.length > MAX_COLUMNAS;
    const visibles = compacto ? columnas.filter((c) => PRINCIPALES.includes(c.clave)) : columnas;
    const totalColumnas = 2 + visibles.length + (compacto ? 1 : 0) + 2;
    const cargando = ejecutados.some((p) => !filas[clavePunto(p)]);
    const conError = ejecutados.filter((p) => filas[clavePunto(p)] === 'error').length;

    return (
        <div className="flex flex-col gap-3">
            <div>
                <h3 className="m-0 text-sm font-semibold">Los {puntos.length} puntos de la visita</h3>
                <p className="m-0 text-sm text-muted-foreground" role="status">
                    {cargando ? 'Cargando los puntos…' : 'En rojo, lo que está fuera de norma. Toque un punto para ver su detalle.'}
                </p>
            </div>
            {conError > 0 && !cargando && (
                <div role="alert" className="text-sm text-destructive">
                    No se pudieron leer {conError === 1 ? '1 punto' : `${conError} puntos`}. <Button variant="link" className="h-auto p-0" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>
                </div>
            )}
            <Card className="overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="sticky left-0 z-[1] bg-background">Punto</TableHead>
                            <TableHead>Hora</TableHead>
                            {visibles.map((c) => <TableHead key={c.clave} className="whitespace-nowrap">{c.nombre}</TableHead>)}
                            {compacto && <TableHead className="whitespace-nowrap">Otras mediciones ({columnas.length - visibles.length})</TableHead>}
                            <TableHead>Fotos</TableHead>
                            <TableHead>Estado</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {puntos.map((p, i) => {
                            const fila = filas[clavePunto(p)];
                            const datos = fila && fila !== 'error' ? fila : null;
                            const vacio = <span className="text-muted-foreground">—</span>;
                            const clave = clavePunto(p);
                            const otras = datos ? datos.mediciones.filter((m) => !visibles.some((v) => v.clave === m.clave)) : [];
                            const fuera = otras.filter((m) => m.cumplimiento === 'no_cumple');
                            const abierto = abiertos.includes(clave);
                            return (
                                <Fragment key={clave}>
                                <TableRow aria-current={clavePunto(p) === actual}
                                    className={cn(!p.pendiente && 'cursor-pointer', clavePunto(p) === actual && 'bg-primary/5')}
                                    onClick={() => { if (!p.pendiente) onElegir(p); }}>
                                    <TableCell className={cn('sticky left-0 z-[1] whitespace-nowrap bg-background', clave === actual && 'shadow-[inset_2px_0_0_var(--sc-primary)]')}>
                                        {p.pendiente
                                            ? <span className="text-muted-foreground">{i + 1}. {p.nombre}</span>
                                            : <button type="button" className="font-medium hover:underline" onClick={(e) => { e.stopPropagation(); onElegir(p); }}>{i + 1}. {p.nombre}</button>}
                                    </TableCell>
                                    <TableCell className="tabular-nums">{p.hora || vacio}</TableCell>
                                    {visibles.map((c) => {
                                        const m = datos?.mediciones.find((x) => x.clave === c.clave);
                                        const valor = m ? m.lecturas[m.lecturas.length - 1].valor : null;
                                        return (
                                            <TableCell key={c.clave} className={cn('whitespace-nowrap tabular-nums', m?.cumplimiento === 'no_cumple' && 'font-semibold text-destructive')}>
                                                {valor && m ? valorDe(m) : (p.pendiente || datos ? vacio : '…')}
                                            </TableCell>
                                        );
                                    })}
                                    {compacto && (
                                        <TableCell className="whitespace-nowrap">
                                            {!datos ? (p.pendiente ? vacio : '…') : otras.length === 0 ? vacio : (
                                                <button type="button" aria-expanded={abierto} onClick={(e) => { e.stopPropagation(); setAbiertos((a) => (abierto ? a.filter((x) => x !== clave) : [...a, clave])); }}
                                                    className={cn('inline-flex items-center gap-1 text-sm hover:underline', fuera.length ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                                                    {fuera.length ? `${fuera.length} fuera de norma` : `${otras.length} mediciones`}
                                                    {abierto ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                                                </button>
                                            )}
                                        </TableCell>
                                    )}
                                    <TableCell>{datos ? (datos.fotos > 0 ? <span className="tabular-nums">{datos.fotos}</span> : <Badge variant="warning">Sin fotos</Badge>) : vacio}</TableCell>
                                    <TableCell>{p.pendiente ? <Badge variant="warning">Pendiente</Badge> : <Badge variant="success">Ejecutado</Badge>}</TableCell>
                                </TableRow>
                                {compacto && abierto && otras.length > 0 && (
                                    <TableRow className="hover:bg-transparent">
                                        <TableCell colSpan={totalColumnas} className="bg-muted/40 py-3">
                                            <dl className="m-0 grid gap-x-6 gap-y-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
                                                {otras.map((m) => (
                                                    <div key={m.clave} className="min-w-0">
                                                        <dt className="truncate text-xs text-muted-foreground" title={m.nombre}>{m.nombre}</dt>
                                                        <dd className={cn('m-0 text-sm font-medium tabular-nums', m.cumplimiento === 'no_cumple' && 'text-destructive')}>{valorDe(m)}{m.cumplimiento === 'no_cumple' ? ' (fuera de norma)' : ''}</dd>
                                                    </div>
                                                ))}
                                            </dl>
                                        </TableCell>
                                    </TableRow>
                                )}
                                </Fragment>
                            );
                        })}
                    </TableBody>
                </Table>
            </Card>
        </div>
    );
}
