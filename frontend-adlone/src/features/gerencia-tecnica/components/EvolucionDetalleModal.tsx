import React, { useEffect, useMemo, useState } from 'react';
import {
    CartesianGrid,
    Legend,
    Line,
    LineChart,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type {
    ResumenDiario,
    ResumenSede,
    ResumenSemanal,
} from '../services/gerenciaTecnica.service';

export type TipoGraficoDetalle = 'cumplimiento' | 'p90';
type Granularidad = 'semanas' | 'dias';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    tipoInicial: TipoGraficoDetalle;
    semanal: ResumenSemanal[];
    diario: ResumenDiario[];
    sedes: ResumenSede[];
    coloresSede: Record<string, string>;
}

const getIsoWeek = (isoDate: string): number => {
    const [y, m, d] = isoDate.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
};

const formatFechaCorta = (isoDate: string): string => {
    const [, m, d] = isoDate.split('-');
    return `${d}/${m}`;
};

const addDaysIso = (isoDate: string, days: number): string => {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
};

const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const formatDiaTooltip = (isoDate: string): string => {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return `${DIAS_SEMANA[dt.getUTCDay()]} ${d}/${m}/${y}`;
};

export const EvolucionDetalleModal: React.FC<Props> = ({
    open,
    onOpenChange,
    tipoInicial,
    semanal,
    diario,
    sedes,
    coloresSede,
}) => {
    const [granularidad, setGranularidad] = useState<Granularidad>('semanas');
    const [tipo, setTipo] = useState<TipoGraficoDetalle>(tipoInicial);

    useEffect(() => {
        if (open) {
            setTipo(tipoInicial);
        }
    }, [open, tipoInicial]);

    const datos = useMemo(() => {
        if (granularidad === 'semanas') {
            return semanal.map((s) => {
                const finSem = addDaysIso(s.semana, 6);
                const isoWeek = getIsoWeek(s.semana);
                return {
                    ...s,
                    etiqueta: `S${isoWeek} (${formatFechaCorta(s.semana)})`,
                    etiquetaCompleta: `Semana ${isoWeek}: ${formatFechaCorta(s.semana)} al ${formatFechaCorta(finSem)}`,
                };
            });
        }

        return diario.map((d) => ({
            ...d,
            etiqueta: formatFechaCorta(d.dia),
            etiquetaCompleta: formatDiaTooltip(d.dia),
        }));
    }, [granularidad, semanal, diario]);

    const esP90 = tipo === 'p90';
    const multiSede = sedes.length > 1;
    const minChartWidth = Math.max(760, datos.length * (granularidad === 'dias' ? 38 : 58));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[96vw] max-w-[96vw] sm:max-w-[95vw] 2xl:max-w-[1680px]">
                <DialogHeader>
                    <DialogTitle>
                        {esP90
                            ? 'Detalle de Percentil 90 (P90 hrs) por Semanas y Días'
                            : 'Detalle de Evolución (% Cumplimiento) por Semanas y Días'}
                    </DialogTitle>
                    <DialogDescription>
                        Desglose del eje X por semana o día calendario según los filtros actuales.
                    </DialogDescription>
                </DialogHeader>

                {/* Controles */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Eje X:</span>
                        <Button
                            type="button"
                            size="sm"
                            variant={granularidad === 'semanas' ? 'default' : 'outline'}
                            className="h-7 px-3 text-xs"
                            onClick={() => setGranularidad('semanas')}
                        >
                            Semanas ({semanal.length})
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={granularidad === 'dias' ? 'default' : 'outline'}
                            className="h-7 px-3 text-xs"
                            onClick={() => setGranularidad('dias')}
                        >
                            Días ({diario.length})
                        </Button>
                    </div>

                    <div className="flex items-center gap-1.5">
                        <Button
                            type="button"
                            size="sm"
                            variant={!esP90 ? 'default' : 'outline'}
                            className="h-7 px-2.5 text-xs"
                            onClick={() => setTipo('cumplimiento')}
                        >
                            % Cumplimiento
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={esP90 ? 'default' : 'outline'}
                            className="h-7 px-2.5 text-xs"
                            onClick={() => setTipo('p90')}
                        >
                            P90 (hrs)
                        </Button>
                    </div>
                </div>

                {/* Gráfico con scroll horizontal si hay muchos puntos */}
                {datos.length === 0 ? (
                    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                        No hay datos para el período seleccionado.
                    </div>
                ) : (
                    <div className="w-full overflow-x-auto pb-1">
                        <div style={{ minWidth: `${minChartWidth}px` }} className="h-80">
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={datos} margin={{ top: 10, right: 38, left: 0, bottom: 16 }}>
                                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                                    <XAxis
                                        dataKey="etiqueta"
                                        tick={{ fontSize: 11 }}
                                        angle={-35}
                                        textAnchor="end"
                                        height={56}
                                        interval={0}
                                    />
                                    <YAxis
                                        domain={esP90 ? undefined : [0, 100]}
                                        unit={esP90 ? 'h' : '%'}
                                        tick={{ fontSize: 12 }}
                                    />
                                    <Tooltip
                                        labelFormatter={(_, payload) => payload?.[0]?.payload?.etiquetaCompleta || ''}
                                        formatter={(val: unknown) => (esP90 ? `${val} hrs` : `${val}%`)}
                                    />
                                    <Legend wrapperStyle={{ fontSize: 12 }} />
                                    {esP90 && (
                                        <>
                                            <ReferenceLine y={24} stroke="#10b981" strokeDasharray="4 4" label={{ value: '24h', position: 'right', fontSize: 11 }} />
                                            <ReferenceLine y={48} stroke="#f59e0b" strokeDasharray="4 4" label={{ value: '48h', position: 'right', fontSize: 11 }} />
                                        </>
                                    )}
                                    {multiSede ? (
                                        sedes.map((s) => (
                                            <Line
                                                key={s.sede}
                                                type="monotone"
                                                dataKey={esP90 ? `p90_${s.sede}` : `pct_${s.sede}`}
                                                name={esP90 ? `P90 ${s.sede}` : s.sede}
                                                stroke={coloresSede[s.sede] || '#64748b'}
                                                strokeWidth={2}
                                                dot={{ r: 3 }}
                                                activeDot={{ r: 5 }}
                                                connectNulls
                                            />
                                        ))
                                    ) : (
                                        <Line
                                            type="monotone"
                                            dataKey={esP90 ? 'p90_horas_reales' : 'porcentaje_cumplimiento'}
                                            name={esP90 ? 'P90 real (hrs)' : '% Cumplimiento'}
                                            stroke={esP90 ? '#8b5cf6' : '#2563eb'}
                                            strokeWidth={2.5}
                                            dot={{ r: 3.5 }}
                                            activeDot={{ r: 5.5 }}
                                        />
                                    )}
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                )}

                {/* Tabla resumen del período */}
                {datos.length > 0 && (
                    <Table containerClassName="max-h-56 rounded-md border border-border">
                        <TableHeader className="[&_th]:bg-muted">
                            <TableRow>
                                <TableHead className="text-xs">{granularidad === 'semanas' ? 'Semana' : 'Día'}</TableHead>
                                <TableHead className="text-right text-xs">Total</TableHead>
                                <TableHead className="text-right text-xs">Evaluados</TableHead>
                                <TableHead className="text-right text-xs">Cumplen</TableHead>
                                <TableHead className="text-right text-xs">Excedidos</TableHead>
                                <TableHead className="text-right text-xs">% Cumpl.</TableHead>
                                <TableHead className="text-right text-xs">P90 (hrs)</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {datos.map((row) => (
                                <TableRow key={row.etiquetaCompleta}>
                                    <TableCell className="py-1.5 text-xs font-medium">{row.etiquetaCompleta}</TableCell>
                                    <TableCell className="py-1.5 text-right text-xs">{row.total.toLocaleString('es-CL')}</TableCell>
                                    <TableCell className="py-1.5 text-right text-xs">{row.evaluados.toLocaleString('es-CL')}</TableCell>
                                    <TableCell className="py-1.5 text-right text-xs text-foreground">{row.cumplen.toLocaleString('es-CL')}</TableCell>
                                    <TableCell className="py-1.5 text-right text-xs text-rose-600">{row.excedidos.toLocaleString('es-CL')}</TableCell>
                                    <TableCell className="py-1.5 text-right text-xs font-semibold">{row.porcentaje_cumplimiento}%</TableCell>
                                    <TableCell className="py-1.5 text-right text-xs font-semibold">
                                        {row.p90_horas_reales != null ? `${row.p90_horas_reales}h` : '—'}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </DialogContent>
        </Dialog>
    );
};
