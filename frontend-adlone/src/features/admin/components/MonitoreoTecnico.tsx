import React, { useMemo } from 'react';
import {
    PieChart, Pie, Cell, Legend, Tooltip, ResponsiveContainer,
    ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid,
} from 'recharts';
import dayjs from 'dayjs';
import { IconChartDonut, IconActivity, IconBuildingCommunity, IconTargetArrow, IconArrowsLeftRight } from '@tabler/icons-react';
import { Tarjeta, Ranking, Vacio } from './dashboard-gc/comun';
import { COLOR } from './dashboard-gc/datos';
import type { HistorialDia } from '../../medio-ambiente/services/tracking.service';

// Vista de "monitoreo" del técnico dentro de su perfil: toma los muestreos reales del período
// (estadísticas de la agenda + jornadas GPS, ya cargados por el perfil) y los muestra como gráficos:
// estado de los muestreos, actividad diaria (km/horas/fichas), clientes y objetivos más atendidos,
// e instalación vs retiro. No pide datos nuevos: todo se calcula de lo que ya trae el perfil.

interface Estadisticas { total: number; ejecutadas: number; pendientes: number; atrasadas: number; cumplimiento: number }

interface Props {
    stats: Estadisticas | null;
    agenda: Record<string, unknown>[];
    historial: HistorialDia[];
    periodoLabel: string;
}

const COLORES_ESTADO = { ejecutadas: COLOR.ok, pendientes: COLOR.warn, atrasadas: COLOR.bad };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Globo: React.FC<any> = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    return (
        <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md">
            {label && <div className="mb-1 font-semibold text-foreground">{label}</div>}
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {payload.map((p: any, i: number) => (
                <div key={i} className="text-muted-foreground">
                    {p.name ?? p.dataKey}: <span className="font-medium text-foreground">{p.value}</span>
                </div>
            ))}
        </div>
    );
};

const eje = { fontSize: 10, fill: 'var(--muted-foreground)' };

type Fila = Record<string, unknown>;

const texto = (v: unknown) => String(v ?? '').trim() || 'Sin dato';

/** Cuenta los muestreos agrupados por una clave y devuelve el ranking de mayor a menor. */
const contarPorClave = (filas: Fila[], clave: (a: Fila) => unknown, max = 6): { name: string; value: number }[] => {
    const m = new Map<string, number>();
    for (const a of filas) { const k = texto(clave(a)); m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].map(([name, value]) => ({ name, value })).sort((x, y) => y.value - x.value).slice(0, max);
};

export const MonitoreoTecnico: React.FC<Props> = ({ stats, agenda, historial, periodoLabel }) => {
    // Estado de los muestreos: ejecutadas / pendientes a tiempo / no realizadas (atrasadas).
    const estado = useMemo(() => {
        if (!stats) return [];
        const pendientesATiempo = Math.max(0, stats.pendientes - stats.atrasadas);
        return [
            { name: 'Ejecutadas', value: stats.ejecutadas, color: COLORES_ESTADO.ejecutadas },
            { name: 'Pendientes', value: pendientesATiempo, color: COLORES_ESTADO.pendientes },
            { name: 'No realizadas', value: stats.atrasadas, color: COLORES_ESTADO.atrasadas },
        ].filter((d) => d.value > 0);
    }, [stats]);

    // Actividad diaria desde las jornadas GPS: km, horas y fichas completadas por día.
    const actividad = useMemo(() =>
        [...historial]
            .sort((a, b) => a.dia.localeCompare(b.dia))
            .map((d) => ({
                dia: dayjs(d.dia).format('DD/MM'),
                km: Number((d.km_recorridos || 0).toFixed(1)),
                horas: Number(((d.horas_trabajadas_minutos || 0) / 60).toFixed(1)),
                fichas: d.fichas_completadas || 0,
            })),
        [historial]);

    const clientes = useMemo(() => contarPorClave(agenda, (a) => a.cliente), [agenda]);
    const objetivos = useMemo(() => contarPorClave(agenda, (a) => a.objetivo), [agenda]);

    // Instalación vs retiro según el rol del técnico en cada muestreo.
    const roles = useMemo(() => {
        let inst = 0, ret = 0;
        for (const a of agenda) { if (a.rol === 'Retiro') ret++; else inst++; }
        return [
            { name: 'Instalación', value: inst, color: COLOR.main },
            { name: 'Retiro', value: ret, color: '#7C5CC4' },
        ].filter((d) => d.value > 0);
    }, [agenda]);

    const sinMuestreos = !stats || stats.total === 0;

    return (
        <div className="flex flex-col gap-4">
            {sinMuestreos ? (
                <Vacio texto={`Sin muestreos asignados en el período (${periodoLabel}).`} />
            ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Tarjeta titulo="Estado de los muestreos" subtitulo={`${stats!.total} asignados · ${periodoLabel}`}>
                        <div className="flex items-center gap-2">
                            <IconChartDonut size={14} className="shrink-0 text-muted-foreground" />
                            <span className="text-[11px] text-muted-foreground">Cumplimiento {stats!.cumplimiento}%</span>
                        </div>
                        {estado.length === 0 ? <Vacio texto="Sin datos." /> : (
                            <ResponsiveContainer width="100%" height={220}>
                                <PieChart>
                                    <Pie data={estado} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2} stroke="var(--card)" strokeWidth={2}>
                                        {estado.map((d) => <Cell key={d.name} fill={d.color} />)}
                                    </Pie>
                                    <Tooltip content={<Globo />} />
                                    <Legend iconSize={9} wrapperStyle={{ fontSize: 11 }} />
                                </PieChart>
                            </ResponsiveContainer>
                        )}
                    </Tarjeta>

                    <Tarjeta titulo="Instalación vs. retiro" subtitulo="Rol del técnico en cada muestreo">
                        <div className="flex items-center gap-2">
                            <IconArrowsLeftRight size={14} className="shrink-0 text-muted-foreground" />
                            <span className="text-[11px] text-muted-foreground">{agenda.length} muestreos en agenda</span>
                        </div>
                        {roles.length === 0 ? <Vacio texto="Sin datos." /> : (
                            <ResponsiveContainer width="100%" height={220}>
                                <PieChart>
                                    <Pie data={roles} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2} stroke="var(--card)" strokeWidth={2}>
                                        {roles.map((d) => <Cell key={d.name} fill={d.color} />)}
                                    </Pie>
                                    <Tooltip content={<Globo />} />
                                    <Legend iconSize={9} wrapperStyle={{ fontSize: 11 }} />
                                </PieChart>
                            </ResponsiveContainer>
                        )}
                    </Tarjeta>

                    <Tarjeta titulo="Actividad diaria" subtitulo="Kilómetros, horas y fichas por jornada GPS" className="lg:col-span-2">
                        <div className="mb-1 flex items-center gap-2">
                            <IconActivity size={14} className="shrink-0 text-muted-foreground" />
                            <span className="text-[11px] text-muted-foreground">Según el seguimiento de la app móvil</span>
                        </div>
                        {actividad.length === 0 ? (
                            <Vacio texto="Sin jornadas registradas en el período. Se generan desde la app móvil al iniciar el seguimiento GPS." />
                        ) : (
                            <ResponsiveContainer width="100%" height={260}>
                                <ComposedChart data={actividad} margin={{ left: -12, right: 8, top: 8, bottom: 0 }}>
                                    <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.35} />
                                    <XAxis dataKey="dia" tick={eje} axisLine={false} tickLine={false} />
                                    <YAxis yAxisId="l" tick={eje} axisLine={false} tickLine={false} allowDecimals={false} />
                                    <YAxis yAxisId="r" orientation="right" tick={eje} axisLine={false} tickLine={false} allowDecimals={false} />
                                    <Tooltip content={<Globo />} cursor={{ fill: 'var(--muted)', opacity: 0.4 }} />
                                    <Legend iconSize={9} wrapperStyle={{ fontSize: 11 }} />
                                    <Area yAxisId="l" type="monotone" dataKey="km" name="Km" stroke={COLOR.main} fill={COLOR.main} fillOpacity={0.18} strokeWidth={2} dot={{ r: 2 }} />
                                    <Line yAxisId="l" type="monotone" dataKey="horas" name="Horas" stroke={COLOR.warn} strokeWidth={2} dot={{ r: 2 }} />
                                    <Line yAxisId="r" type="monotone" dataKey="fichas" name="Fichas" stroke={COLOR.ok} strokeWidth={2} dot={{ r: 2 }} />
                                </ComposedChart>
                            </ResponsiveContainer>
                        )}
                    </Tarjeta>

                    <Tarjeta titulo="Clientes más atendidos" subtitulo="Muestreos por cliente en el período">
                        <div className="mb-1 flex items-center gap-2">
                            <IconBuildingCommunity size={14} className="shrink-0 text-muted-foreground" />
                        </div>
                        <Ranking datos={clientes} nombre="Muestreos" vacio="Sin clientes en el período." />
                    </Tarjeta>

                    <Tarjeta titulo="Objetivos de muestreo" subtitulo="Tipo de muestreo realizado">
                        <div className="mb-1 flex items-center gap-2">
                            <IconTargetArrow size={14} className="shrink-0 text-muted-foreground" />
                        </div>
                        <Ranking datos={objetivos} color={COLOR.ok} nombre="Muestreos" vacio="Sin objetivos en el período." />
                    </Tarjeta>
                </div>
            )}
        </div>
    );
};

export default MonitoreoTecnico;
