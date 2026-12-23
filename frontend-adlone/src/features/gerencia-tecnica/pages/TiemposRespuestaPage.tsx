import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    IconAlertTriangle,
    IconArrowLeft,
    IconBuilding,
    IconCheck,
    IconChevronLeft,
    IconChevronRight,
    IconClock,
    IconDownload,
    IconFilterOff,
    IconMaximize,
    IconRefresh,
    IconSearch,
} from '@tabler/icons-react';
import * as XLSX from 'xlsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    LineChart,
    Line,
    ReferenceLine,
} from 'recharts';
import { useToast } from '../../../contexts/ToastContext';
import { InfoHelp } from '../../facturacion-salud/components/compartido';
import {
    gerenciaTecnicaService,
    type TiemposRespuestaResponse,
} from '../services/gerenciaTecnica.service';
import {
    EvolucionDetalleModal,
    type TipoGraficoDetalle,
} from '../components/EvolucionDetalleModal';

interface Props {
    onBack?: () => void;
}

const ESTADOS_SLA = [
    { value: 'ALL', label: 'Todos los estados' },
    { value: 'CUMPLE', label: 'Cumple SLA' },
    { value: 'EXCEDIDO', label: 'Excedido SLA' },
    { value: 'PENDIENTE', label: 'Pendiente de envío' },
];

const haceSeisMesesIso = () => {
    const d = new Date();
    d.setMonth(d.getMonth() - 6);
    return d.toISOString().slice(0, 10);
};

const COLORES_SEDE: Record<string, string> = {
    AYSEN: '#f59e0b',
    'PUERTO MONTT': '#2563eb',
    VILLARRICA: '#10b981',
};

export const TiemposRespuestaPage: React.FC<Props> = ({ onBack }) => {
    const { showToast } = useToast();
    const [fechaDesde, setFechaDesde] = useState(() => haceSeisMesesIso());
    const [fechaHasta, setFechaHasta] = useState('');
    const [fechasModificadas, setFechasModificadas] = useState(false);
    const [sedesSeleccionadas, setSedesSeleccionadas] = useState<string[]>([]);
    const [idSeccion, setIdSeccion] = useState('ALL');
    const [idPrograma, setIdPrograma] = useState('ALL');
    const [idEmpresa, setIdEmpresa] = useState('ALL');
    const [estadoSla, setEstadoSla] = useState('ALL');
    const [busqueda, setBusqueda] = useState('');
    const [cargando, setCargando] = useState(true);
    const [data, setData] = useState<TiemposRespuestaResponse | null>(null);
    const [pagina, setPagina] = useState(1);
    const [porPagina, setPorPagina] = useState(25);
    const [detalleModal, setDetalleModal] = useState<{ open: boolean; tipo: TipoGraficoDetalle }>({
        open: false,
        tipo: 'cumplimiento',
    });
    const requestIdRef = useRef(0);

    const cargar = useCallback(async (fresco = false) => {
        const reqId = ++requestIdRef.current;
        setCargando(true);
        try {
            const res = await gerenciaTecnicaService.consultarTiemposRespuesta({
                fechaDesde,
                fechaHasta: fechaHasta || undefined,
                sede: sedesSeleccionadas.length > 0 ? sedesSeleccionadas.join(',') : 'ALL',
                idSeccion,
                idPrograma,
                idEmpresa,
                estadoSla,
                busqueda: busqueda.trim() || undefined,
                limite: fechasModificadas ? 0 : 500,
                fresco: fresco ? true : undefined,
            });
            if (reqId !== requestIdRef.current) return;
            setData(res);
        } catch {
            if (reqId !== requestIdRef.current) return;
            showToast({ type: 'error', message: 'No se pudieron consultar los tiempos de respuesta.' });
        } finally {
            if (reqId === requestIdRef.current) {
                setCargando(false);
            }
        }
    }, [fechaDesde, fechaHasta, fechasModificadas, sedesSeleccionadas, idSeccion, idPrograma, idEmpresa, estadoSla, busqueda, showToast]);

    useEffect(() => {
        cargar();
    }, [cargar]);

    useEffect(() => {
        setPagina(1);
    }, [fechaDesde, fechaHasta, sedesSeleccionadas, idSeccion, idPrograma, idEmpresa, estadoSla, busqueda, porPagina]);

    const alternarSede = (nombreSede: string) => {
        setSedesSeleccionadas((prev) =>
            prev.includes(nombreSede) ? prev.filter((s) => s !== nombreSede) : [...prev, nombreSede]
        );
    };

    const hayFiltroActivo =
        fechasModificadas ||
        sedesSeleccionadas.length > 0 ||
        idSeccion !== 'ALL' ||
        idPrograma !== 'ALL' ||
        idEmpresa !== 'ALL' ||
        estadoSla !== 'ALL' ||
        busqueda.trim() !== '';

    const limpiarFiltros = () => {
        setFechaDesde(haceSeisMesesIso());
        setFechaHasta('');
        setFechasModificadas(false);
        setSedesSeleccionadas([]);
        setIdSeccion('ALL');
        setIdPrograma('ALL');
        setIdEmpresa('ALL');
        setEstadoSla('ALL');
        setBusqueda('');
    };

    const global = data?.resumenGlobal;
    const sedes = data?.resumenPorSede || [];
    const mensual = data?.resumenMensual || [];
    const semanal = data?.resumenSemanal || [];
    const diario = data?.resumenDiario || [];
    const registros = data?.registros || [];
    const totalPaginas = Math.max(1, Math.ceil(registros.length / porPagina));
    const paginaActual = Math.min(pagina, totalPaginas);
    const inicio = (paginaActual - 1) * porPagina;
    const registrosPaginados = registros.slice(inicio, inicio + porPagina);
    const empresas = data?.catalogos?.empresas || [];
    const programas = data?.catalogos?.programas || [];
    const secciones = data?.catalogos?.secciones || [];

    const exportarExcel = () => {
        if (!data) return;
        try {
            const wb = XLSX.utils.book_new();

            const hojaResumen = XLSX.utils.json_to_sheet([
                {
                    'Total Registros': global?.total_registros ?? 0,
                    Evaluados: global?.total_evaluados ?? 0,
                    Pendientes: global?.total_pendientes ?? 0,
                    Cumplen: global?.total_cumplen ?? 0,
                    Excedidos: global?.total_excedidos ?? 0,
                    '% Cumplimiento': global?.porcentaje_cumplimiento ?? 0,
                    'Mediana (días)': global?.mediana_dias_reales ?? '',
                    'Mediana (horas)': global?.mediana_horas_reales ?? '',
                    'Compromiso Promedio (horas)': global?.promedio_horas_comprometidas ?? '',
                },
            ]);
            XLSX.utils.book_append_sheet(wb, hojaResumen, 'Resumen Global');

            if (sedes.length > 0) {
                const hojaSedes = XLSX.utils.json_to_sheet(
                    sedes.map((s) => ({
                        Sede: s.sede,
                        Total: s.total,
                        Evaluados: s.evaluados,
                        Pendientes: s.pendientes,
                        Cumplen: s.cumplen,
                        Excedidos: s.excedidos,
                        '% Cumplimiento': s.porcentaje_cumplimiento,
                        'Mediana (días)': s.mediana_dias_reales ?? '',
                        'Mediana (horas)': s.mediana_horas_reales ?? '',
                        '0 días': s.dias_0,
                        '1 día': s.dias_1,
                        '2 días': s.dias_2,
                        '3+ días': s.dias_3_mas,
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaSedes, 'Por Sede');
            }

            if (mensual.length > 0) {
                const hojaMensual = XLSX.utils.json_to_sheet(
                    mensual.map((m) => ({
                        Mes: m.mes,
                        Total: m.total,
                        Evaluados: m.evaluados,
                        Cumplen: m.cumplen,
                        Excedidos: m.excedidos,
                        '% Cumplimiento': m.porcentaje_cumplimiento,
                        'P90 (días)': m.p90_dias_reales ?? '',
                        'P90 (horas)': m.p90_horas_reales ?? '',
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaMensual, 'Mensual');
            }

            if (semanal.length > 0) {
                const hojaSemanal = XLSX.utils.json_to_sheet(
                    semanal.map((s) => ({
                        Semana: s.semana,
                        Total: s.total,
                        Evaluados: s.evaluados,
                        Cumplen: s.cumplen,
                        Excedidos: s.excedidos,
                        '% Cumplimiento': s.porcentaje_cumplimiento,
                        'P90 (días)': s.p90_dias_reales ?? '',
                        'P90 (horas)': s.p90_horas_reales ?? '',
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaSemanal, 'Semanal');
            }

            if (diario.length > 0) {
                const hojaDiario = XLSX.utils.json_to_sheet(
                    diario.map((d) => ({
                        Día: d.dia,
                        Total: d.total,
                        Evaluados: d.evaluados,
                        Cumplen: d.cumplen,
                        Excedidos: d.excedidos,
                        '% Cumplimiento': d.porcentaje_cumplimiento,
                        'P90 (días)': d.p90_dias_reales ?? '',
                        'P90 (horas)': d.p90_horas_reales ?? '',
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaDiario, 'Diario');
            }

            if (registros.length > 0) {
                const hojaDet = XLSX.utils.json_to_sheet(
                    registros.map((r) => ({
                        Caso: r.caso_adlab,
                        Sede: r.sede,
                        Empresa: r.nombre_empresa,
                        Centro: r.nombre_centro,
                        Programa: r.nombre_programa,
                        Unidad: r.nombre_seccion,
                        Técnica: r.nombre_tecnica,
                        'F. Recepción': r.fecha_recepcion,
                        'F. Informe': r.fecha_informe,
                        'F. Envío': r.fecha_envio,
                        'Días Reales': r.dias_reales ?? '',
                        'Horas Reales': r.horas_reales ?? '',
                        'SLA (horas)': r.tiemporespuesta_horas,
                        'Diferencia (horas)': r.diferencia_horas ?? '',
                        'Estado SLA': r.estado_sla,
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaDet, 'Detalle Análisis');
            }

            const rango = `${fechaDesde || 'inicio'}_${fechaHasta || 'hoy'}`;
            XLSX.writeFile(wb, `tiempos_respuesta_${rango}.xlsx`);
            showToast({ type: 'success', message: `Excel exportado (${registros.length.toLocaleString('es-CL')} análisis).` });
        } catch (err) {
            showToast({ type: 'error', message: 'No se pudo generar el archivo Excel.' });
        }
    };

    return (
        <div className="shadcn-scope flex flex-col gap-5 p-4 md:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    {onBack && (
                        <Button variant="outline" size="sm" onClick={onBack}>
                            <IconArrowLeft size={16} /> Volver
                        </Button>
                    )}
                    <div>
                        <h1 className="m-0 text-xl font-semibold text-foreground">Tiempos de Respuesta por Sede</h1>
                        <p className="m-0 mt-0.5 text-xs text-muted-foreground">
                            Comparación entre el tiempo real (Fecha de Envío − Fecha de Recepción) y el tiempo de respuesta de cada técnica (Salud · todas las unidades y programas).
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={exportarExcel} disabled={cargando || !data}>
                        <IconDownload size={15} /> Exportar Excel ({registros.length.toLocaleString('es-CL')})
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => cargar(true)} disabled={cargando}>
                        <IconRefresh size={15} /> Actualizar
                    </Button>
                </div>
            </div>

            {/* KPIs Globales */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                            <span>Análisis evaluados</span>
                            <InfoHelp texto="Cuenta todos los análisis de Salud recibidos en el período filtrado (todas las unidades y programas, excluyendo Medio Ambiente, NA/costos y anulados) que ya tienen Fecha de Envío válida; los que aún no tienen Fecha de Envío se muestran como pendientes." />
                        </div>
                        <IconClock size={16} className="text-primary" />
                    </div>
                    <p className="mt-1 text-2xl font-bold text-foreground">
                        {(global?.total_evaluados || 0).toLocaleString('es-CL')}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        de {(global?.total_registros || 0).toLocaleString('es-CL')} totales ({(global?.total_pendientes || 0).toLocaleString('es-CL')} sin fecha envío)
                    </p>
                </Card>

                <Card className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                            <span>Cumplimiento SLA</span>
                            <InfoHelp texto="Porcentaje de análisis evaluados cuya respuesta real ((Fecha de Envío − Fecha de Recepción) × 24 hrs) fue menor o igual al tiempo de respuesta configurado para su técnica: (Cumplen / Evaluados) × 100." />
                        </div>
                        <IconCheck size={16} className="text-emerald-600" />
                    </div>
                    <p className="mt-1 text-2xl font-bold text-foreground">
                        {global?.porcentaje_cumplimiento ?? 0}%
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        {(global?.total_cumplen || 0).toLocaleString('es-CL')} dentro de plazo
                    </p>
                </Card>

                <Card className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                            <span>Mediana respuesta real</span>
                            <InfoHelp texto="Ordena los tiempos reales (Fecha de Envío − Fecha de Recepción, en días y horas) de todos los análisis evaluados del período y toma el valor central (percentil 50 / mediana), comparado contra el promedio de horas comprometidas de las técnicas." />
                        </div>
                        <IconBuilding size={16} className="text-sky-600" />
                    </div>
                    <p className="mt-1 text-2xl font-bold text-foreground">
                        {global?.mediana_dias_reales != null ? `${global.mediana_dias_reales} días` : '—'}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        {global?.mediana_horas_reales != null ? `${global.mediana_horas_reales} hrs` : '—'} vs {global?.promedio_horas_comprometidas != null ? `${global.promedio_horas_comprometidas} hrs técnicas` : '—'}
                    </p>
                </Card>

                <Card className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                            <span>Fuera de plazo (Excedidos)</span>
                            <InfoHelp texto="Cantidad de análisis evaluados con tiempo comprometido configurado (> 0 hrs) cuyo tiempo real ((Fecha de Envío − Fecha de Recepción) × 24 hrs) superó el tiempo de respuesta de su técnica." />
                        </div>
                        <IconAlertTriangle size={16} className="text-amber-600" />
                    </div>
                    <p className="mt-1 text-2xl font-bold text-foreground">
                        {(global?.total_excedidos || 0).toLocaleString('es-CL')}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Envío posterior al tiempo de la técnica
                    </p>
                </Card>
            </div>

            {/* Comparativa por Sede */}
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
                {sedes.map((s) => (
                    <Card key={s.sede} className="p-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                                <h3 className="m-0 text-sm font-semibold text-foreground">{s.sede}</h3>
                                <InfoHelp texto={`Indicadores exclusivos de la sede ${s.sede} en el período filtrado (Salud, sin Medio Ambiente, NA ni anulados): Evaluados con Fecha de Envío, mediana de respuesta real (P50) y % de cumplimiento dentro del tiempo de cada técnica.`} />
                            </div>
                            <Badge variant={s.porcentaje_cumplimiento >= 90 ? 'success' : s.porcentaje_cumplimiento >= 75 ? 'warning' : 'destructive'}>
                                {s.porcentaje_cumplimiento}% cumple
                            </Badge>
                        </div>
                        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
                            <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${Math.min(100, Math.max(0, s.porcentaje_cumplimiento))}%` }}
                            />
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                            <div>
                                <div className="text-muted-foreground">Evaluados</div>
                                <div className="font-semibold text-foreground">{s.evaluados.toLocaleString('es-CL')}</div>
                            </div>
                            <div>
                                <div className="text-muted-foreground">Mediana real</div>
                                <div className="font-semibold text-foreground">
                                    {s.mediana_dias_reales != null ? `${s.mediana_dias_reales} d` : '—'} ({s.mediana_horas_reales ?? '—'} h)
                                </div>
                            </div>
                            <div>
                                <div className="text-muted-foreground">Excedidos</div>
                                <div className="font-semibold text-amber-600">{s.excedidos.toLocaleString('es-CL')}</div>
                            </div>
                        </div>
                    </Card>
                ))}
            </div>

            {/* Gráficos */}
            {sedes.length > 0 && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Card className="p-4">
                        <div className="mb-3 flex items-center gap-1.5">
                            <h3 className="m-0 text-sm font-semibold text-foreground">Cumplimiento por Sede (Análisis)</h3>
                            <InfoHelp texto="Toma todos los análisis enviados de Salud (todas las unidades y programas, excluyendo Medio Ambiente y anulados) del período filtrado. Compara (Fecha de Envío − Fecha de Recepción) en horas contra el tiempo de respuesta de cada técnica para contar cuántos cumplen y cuántos se exceden por sede." />
                        </div>
                        <div className="h-64 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={sedes} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                                    <XAxis dataKey="sede" tick={{ fontSize: 12 }} />
                                    <YAxis tick={{ fontSize: 12 }} />
                                    <Tooltip />
                                    <Legend wrapperStyle={{ fontSize: 12 }} />
                                    <Bar dataKey="cumplen" name="Cumplen" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                                    <Bar dataKey="excedidos" name="Excedidos" stackId="a" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </Card>

                    <Card className="p-4">
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                                <h3 className="m-0 text-sm font-semibold text-foreground">Evolución Mensual (% Cumplimiento)</h3>
                                <InfoHelp texto="Agrupa los análisis evaluados (con Fecha de Envío) según su mes de recepción y calcula el porcentaje mensual que salió dentro del tiempo de respuesta de su técnica: (Cumplen / Evaluados) × 100." />
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 px-2 text-xs"
                                onClick={() => setDetalleModal({ open: true, tipo: 'cumplimiento' })}
                            >
                                <IconMaximize size={13} /> Detalle
                            </Button>
                        </div>
                        <div className="h-64 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={mensual} margin={{ top: 8, right: 38, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                                    <XAxis dataKey="mes" tick={{ fontSize: 12 }} />
                                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12 }} />
                                    <Tooltip formatter={(val: unknown) => `${val}%`} />
                                    <Legend wrapperStyle={{ fontSize: 12 }} />
                                    {sedes.length > 1 ? (
                                        sedes.map((s) => (
                                            <Line
                                                key={s.sede}
                                                type="monotone"
                                                dataKey={`pct_${s.sede}`}
                                                name={s.sede}
                                                stroke={COLORES_SEDE[s.sede] || '#64748b'}
                                                strokeWidth={2.5}
                                                dot={{ r: 3.5 }}
                                                activeDot={{ r: 5.5 }}
                                                connectNulls
                                            />
                                        ))
                                    ) : (
                                        <Line
                                            type="monotone"
                                            dataKey="porcentaje_cumplimiento"
                                            name="% Cumplimiento"
                                            stroke="#2563eb"
                                            strokeWidth={2.5}
                                            dot={{ r: 4 }}
                                            activeDot={{ r: 6 }}
                                        />
                                    )}
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </Card>

                    <Card className="p-4">
                        <div className="mb-3 flex items-center gap-1.5">
                            <h3 className="m-0 text-sm font-semibold text-foreground">Distribución de Tiempos por Sede (%)</h3>
                            <InfoHelp texto="Sobre los análisis con Fecha de Envío de cada sede, calcula los días reales (Fecha de Envío − Fecha de Recepción) y muestra qué porcentaje se envió el mismo día (0d), a 1 día (24h), a 2 días (48h) o en 3 o más días (≥72h)." />
                        </div>
                        <div className="h-64 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={sedes} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                                    <XAxis dataKey="sede" tick={{ fontSize: 12 }} />
                                    <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} allowDataOverflow unit="%" tick={{ fontSize: 12 }} />
                                    <Tooltip formatter={(val: unknown) => `${val}%`} />
                                    <Legend wrapperStyle={{ fontSize: 12 }} />
                                    <Bar dataKey="pct_0" name="Mismo día (0d)" stackId="d" fill="#059669" />
                                    <Bar dataKey="pct_1" name="1 día (24h)" stackId="d" fill="#10b981" />
                                    <Bar dataKey="pct_2" name="2 días (48h)" stackId="d" fill="#3b82f6" />
                                    <Bar dataKey="pct_3_mas" name="3+ días (≥72h)" stackId="d" fill="#ef4444" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </Card>

                    <Card className="p-4">
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                                <h3 className="m-0 text-sm font-semibold text-foreground">Evolución Mensual Percentil 90 (P90 hrs)</h3>
                                <InfoHelp texto="Ordena los tiempos reales (Fecha de Envío − Fecha de Recepción en horas) de los análisis evaluados de cada mes y toma el percentil 90: indica el tiempo máximo dentro del cual salió el 90% de los análisis de ese mes, útil para detectar atrasos y cuellos de botella." />
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 px-2 text-xs"
                                onClick={() => setDetalleModal({ open: true, tipo: 'p90' })}
                            >
                                <IconMaximize size={13} /> Detalle
                            </Button>
                        </div>
                        <div className="h-64 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={mensual} margin={{ top: 8, right: 38, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                                    <XAxis dataKey="mes" tick={{ fontSize: 12 }} />
                                    <YAxis unit="h" tick={{ fontSize: 12 }} />
                                    <Tooltip formatter={(val: unknown) => `${val} hrs`} />
                                    <Legend wrapperStyle={{ fontSize: 12 }} />
                                    <ReferenceLine y={24} stroke="#10b981" strokeDasharray="4 4" label={{ value: '24h', position: 'right', fontSize: 11 }} />
                                    <ReferenceLine y={48} stroke="#f59e0b" strokeDasharray="4 4" label={{ value: '48h', position: 'right', fontSize: 11 }} />
                                    {sedes.length > 1 ? (
                                        sedes.map((s) => (
                                            <Line
                                                key={s.sede}
                                                type="monotone"
                                                dataKey={`p90_${s.sede}`}
                                                name={`P90 ${s.sede}`}
                                                stroke={COLORES_SEDE[s.sede] || '#64748b'}
                                                strokeWidth={2.5}
                                                dot={{ r: 3.5 }}
                                                activeDot={{ r: 5.5 }}
                                                connectNulls
                                            />
                                        ))
                                    ) : (
                                        <Line
                                            type="monotone"
                                            dataKey="p90_horas_reales"
                                            name="P90 real (hrs)"
                                            stroke="#8b5cf6"
                                            strokeWidth={2.5}
                                            dot={{ r: 4 }}
                                            activeDot={{ r: 6 }}
                                        />
                                    )}
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </Card>
                </div>
            )}

            {/* Filtros */}
            <Card className="p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Comparar sedes:</span>
                    <Button
                        type="button"
                        size="sm"
                        variant={sedesSeleccionadas.length === 0 ? 'default' : 'outline'}
                        className="h-7 px-2.5 text-xs"
                        onClick={() => setSedesSeleccionadas([])}
                    >
                        Todas
                    </Button>
                    {(data?.catalogos?.sedes || ['AYSEN', 'PUERTO MONTT', 'VILLARRICA']).map((nombreSede) => {
                        const activa = sedesSeleccionadas.includes(nombreSede);
                        const exportarExcel = () => {
        if (!data) return;
        try {
            const wb = XLSX.utils.book_new();

            const hojaResumen = XLSX.utils.json_to_sheet([
                {
                    'Total Registros': global?.total_registros ?? 0,
                    Evaluados: global?.total_evaluados ?? 0,
                    Pendientes: global?.total_pendientes ?? 0,
                    Cumplen: global?.total_cumplen ?? 0,
                    Excedidos: global?.total_excedidos ?? 0,
                    '% Cumplimiento': global?.porcentaje_cumplimiento ?? 0,
                    'Mediana (días)': global?.mediana_dias_reales ?? '',
                    'Mediana (horas)': global?.mediana_horas_reales ?? '',
                    'Compromiso Promedio (horas)': global?.promedio_horas_comprometidas ?? '',
                },
            ]);
            XLSX.utils.book_append_sheet(wb, hojaResumen, 'Resumen Global');

            if (sedes.length > 0) {
                const hojaSedes = XLSX.utils.json_to_sheet(
                    sedes.map((s) => ({
                        Sede: s.sede,
                        Total: s.total,
                        Evaluados: s.evaluados,
                        Pendientes: s.pendientes,
                        Cumplen: s.cumplen,
                        Excedidos: s.excedidos,
                        '% Cumplimiento': s.porcentaje_cumplimiento,
                        'Mediana (días)': s.mediana_dias_reales ?? '',
                        'Mediana (horas)': s.mediana_horas_reales ?? '',
                        '0 días': s.dias_0,
                        '1 día': s.dias_1,
                        '2 días': s.dias_2,
                        '3+ días': s.dias_3_mas,
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaSedes, 'Por Sede');
            }

            if (mensual.length > 0) {
                const hojaMensual = XLSX.utils.json_to_sheet(
                    mensual.map((m) => ({
                        Mes: m.mes,
                        Total: m.total,
                        Evaluados: m.evaluados,
                        Cumplen: m.cumplen,
                        Excedidos: m.excedidos,
                        '% Cumplimiento': m.porcentaje_cumplimiento,
                        'P90 (días)': m.p90_dias_reales ?? '',
                        'P90 (horas)': m.p90_horas_reales ?? '',
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaMensual, 'Mensual');
            }

            if (semanal.length > 0) {
                const hojaSemanal = XLSX.utils.json_to_sheet(
                    semanal.map((s) => ({
                        Semana: s.semana,
                        Total: s.total,
                        Evaluados: s.evaluados,
                        Cumplen: s.cumplen,
                        Excedidos: s.excedidos,
                        '% Cumplimiento': s.porcentaje_cumplimiento,
                        'P90 (días)': s.p90_dias_reales ?? '',
                        'P90 (horas)': s.p90_horas_reales ?? '',
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaSemanal, 'Semanal');
            }

            if (diario.length > 0) {
                const hojaDiario = XLSX.utils.json_to_sheet(
                    diario.map((d) => ({
                        Día: d.dia,
                        Total: d.total,
                        Evaluados: d.evaluados,
                        Cumplen: d.cumplen,
                        Excedidos: d.excedidos,
                        '% Cumplimiento': d.porcentaje_cumplimiento,
                        'P90 (días)': d.p90_dias_reales ?? '',
                        'P90 (horas)': d.p90_horas_reales ?? '',
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaDiario, 'Diario');
            }

            if (registros.length > 0) {
                const hojaDet = XLSX.utils.json_to_sheet(
                    registros.map((r) => ({
                        Caso: r.caso_adlab,
                        Sede: r.sede,
                        Empresa: r.nombre_empresa,
                        Centro: r.nombre_centro,
                        Programa: r.nombre_programa,
                        Unidad: r.nombre_seccion,
                        Técnica: r.nombre_tecnica,
                        'F. Recepción': r.fecha_recepcion,
                        'F. Informe': r.fecha_informe,
                        'F. Envío': r.fecha_envio,
                        'Días Reales': r.dias_reales ?? '',
                        'Horas Reales': r.horas_reales ?? '',
                        'SLA (horas)': r.tiemporespuesta_horas,
                        'Diferencia (horas)': r.diferencia_horas ?? '',
                        'Estado SLA': r.estado_sla,
                    }))
                );
                XLSX.utils.book_append_sheet(wb, hojaDet, 'Detalle Análisis');
            }

            const rango = `${fechaDesde || 'inicio'}_${fechaHasta || 'hoy'}`;
            XLSX.writeFile(wb, `tiempos_respuesta_${rango}.xlsx`);
            showToast({ type: 'success', message: `Excel exportado (${registros.length.toLocaleString('es-CL')} análisis).` });
        } catch (err) {
            showToast({ type: 'error', message: 'No se pudo generar el archivo Excel.' });
        }
    };

    return (
                            <Button
                                key={nombreSede}
                                type="button"
                                size="sm"
                                variant={activa ? 'default' : 'outline'}
                                className="h-7 px-2.5 text-xs"
                                onClick={() => alternarSede(nombreSede)}
                            >
                                {nombreSede}
                            </Button>
                        );
                    })}
                </div>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-6">
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-muted-foreground">Recepción desde</label>
                        <Input
                            type="date"
                            className="h-9"
                            value={fechaDesde}
                            onChange={(e) => {
                                setFechasModificadas(true);
                                setFechaDesde(e.target.value || '2024-01-01');
                            }}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-muted-foreground">Recepción hasta</label>
                        <Input
                            type="date"
                            className="h-9"
                            value={fechaHasta}
                            onChange={(e) => {
                                setFechasModificadas(true);
                                setFechaHasta(e.target.value);
                            }}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-muted-foreground">Unidad</label>
                        <select
                            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                            value={idSeccion}
                            onChange={(e) => setIdSeccion(e.target.value)}
                        >
                            <option value="ALL">Todas las unidades</option>
                            {secciones.map((s) => (
                                <option key={s.id_seccion} value={String(s.id_seccion)}>{s.nombre_seccion}</option>
                            ))}
                        </select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-muted-foreground">Programa</label>
                        <select
                            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                            value={idPrograma}
                            onChange={(e) => setIdPrograma(e.target.value)}
                        >
                            <option value="ALL">Todos los programas</option>
                            {programas.map((p) => (
                                <option key={p.id_programa} value={String(p.id_programa)}>{p.nombre_programa}</option>
                            ))}
                        </select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-muted-foreground">Empresa</label>
                        <select
                            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                            value={idEmpresa}
                            onChange={(e) => setIdEmpresa(e.target.value)}
                        >
                            <option value="ALL">Todas las empresas</option>
                            {empresas.map((emp) => (
                                <option key={emp.id_empresa} value={String(emp.id_empresa)}>
                                    {emp.nombre_empresa}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-muted-foreground">Estado SLA</label>
                        <select
                            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                            value={estadoSla}
                            onChange={(e) => setEstadoSla(e.target.value)}
                        >
                            {ESTADOS_SLA.map((o) => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                        </select>
                    </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                    <div className="relative w-full sm:w-72 md:w-80">
                        <IconSearch size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            className="pl-9"
                            value={busqueda}
                            onChange={(e) => setBusqueda(e.target.value)}
                            placeholder="Buscar por caso, empresa, centro o técnica…"
                        />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground select-none">
                        <Switch
                            checked={estadoSla === 'EXCEDIDO'}
                            onCheckedChange={(checked) => setEstadoSla(checked ? 'EXCEDIDO' : 'ALL')}
                        />
                        <span>Solo excedidos (SLA)</span>
                    </label>
                    <span className="ml-auto text-xs text-muted-foreground">
                        Mostrando {registros.length.toLocaleString('es-CL')} registros {fechasModificadas ? '(máx. 2.000 más recientes)' : '(top 500 más recientes)'}
                    </span>
                    {hayFiltroActivo && (
                        <Button variant="outline" size="sm" onClick={limpiarFiltros}>
                            <IconFilterOff size={15} /> Limpiar filtros
                        </Button>
                    )}
                </div>
            </Card>

            {/* Tabla de Detalle */}
            <Card className="overflow-hidden p-0">
                <Table containerClassName="max-h-[60vh]">
                    <TableHeader>
                            <TableRow>
                                <TableHead>Caso</TableHead>
                                <TableHead>Sede</TableHead>
                                <TableHead>Unidad</TableHead>
                                <TableHead className="min-w-[180px]">Empresa / Centro</TableHead>
                                <TableHead>Programa</TableHead>
                                <TableHead className="min-w-[180px]">Técnica</TableHead>
                                <TableHead>F. Recepción</TableHead>
                                <TableHead>F. Envío</TableHead>
                                <TableHead className="text-right">Real</TableHead>
                                <TableHead className="text-right">T. Técnica</TableHead>
                                <TableHead>Estado</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {cargando ? (
                                <TableRow>
                                    <TableCell colSpan={11} className="py-10 text-center text-muted-foreground">
                                        Consultando tiempos de respuesta en LaboratorioADL…
                                    </TableCell>
                                </TableRow>
                            ) : registrosPaginados.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={11} className="py-10 text-center text-muted-foreground">
                                        No hay registros para los filtros seleccionados.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                registrosPaginados.map((r) => (
                                    <TableRow key={`${r.id_caso}-${r.item}`}>
                                        <TableCell className="font-medium whitespace-nowrap">{r.caso_adlab}</TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">{r.sede}</TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">{r.nombre_seccion}</TableCell>
                                        <TableCell className="text-xs">
                                            <div className="font-medium text-foreground">{r.nombre_empresa}</div>
                                            <div className="text-muted-foreground">{r.nombre_centro}</div>
                                        </TableCell>
                                        <TableCell className="text-xs">{r.nombre_programa}</TableCell>
                                        <TableCell className="text-xs">
                                            <div>{r.nombre_tecnica}</div>
                                            <div className="text-[11px] text-muted-foreground">{r.tipoingreso}</div>
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">{r.fecha_recepcion}</TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">{r.fecha_envio || '—'}</TableCell>
                                        <TableCell className="whitespace-nowrap text-right text-xs tabular-nums">
                                            {r.dias_reales != null ? `${r.dias_reales} d (${r.horas_reales}h)` : '—'}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-right text-xs tabular-nums">
                                            {r.tiemporespuesta_horas > 0 ? `${r.tiemporespuesta_horas}h (${r.tiemporespuesta_horas / 24} d)` : '—'}
                                        </TableCell>
                                        <TableCell>
                                            {r.estado_sla === 'CUMPLE' && <Badge variant="success">Cumple</Badge>}
                                            {r.estado_sla === 'EXCEDIDO' && (
                                                <Badge variant="destructive">
                                                    +{r.diferencia_horas}h
                                                </Badge>
                                            )}
                                            {r.estado_sla === 'PENDIENTE' && <Badge variant="warning">Pendiente</Badge>}
                                            {r.estado_sla === 'SIN_SLA' && <Badge variant="outline">Sin SLA</Badge>}
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                {registros.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
                        <div className="flex items-center gap-2">
                            <span>Filas por página:</span>
                            <select
                                className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                                value={porPagina}
                                onChange={(e) => setPorPagina(Number(e.target.value))}
                            >
                                <option value={25}>25</option>
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                            </select>
                            <span>
                                Mostrando {inicio + 1}–{Math.min(inicio + porPagina, registros.length)} de {registros.length.toLocaleString('es-CL')}
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={paginaActual <= 1}
                                onClick={() => setPagina((p) => Math.max(1, p - 1))}
                            >
                                <IconChevronLeft size={15} /> Anterior
                            </Button>
                            <span className="font-medium text-foreground">
                                Página {paginaActual} de {totalPaginas}
                            </span>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={paginaActual >= totalPaginas}
                                onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                            >
                                Siguiente <IconChevronRight size={15} />
                            </Button>
                        </div>
                    </div>
                )}
            </Card>

            <EvolucionDetalleModal
                open={detalleModal.open}
                onOpenChange={(open) => setDetalleModal((prev) => ({ ...prev, open }))}
                tipoInicial={detalleModal.tipo}
                semanal={semanal}
                diario={diario}
                sedes={sedes}
                coloresSede={COLORES_SEDE}
            />
        </div>
    );
};

export default TiemposRespuestaPage;
