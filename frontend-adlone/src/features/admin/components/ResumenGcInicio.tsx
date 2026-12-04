import React, { useEffect, useMemo, useState } from 'react';
import {
    IconAlertTriangle, IconCalendarDue, IconRocket, IconTicket, IconSignature, IconArrowRight, IconChartBar, IconTemperature,
} from '@tabler/icons-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useNavStore } from '../../../store/navStore';
import { useAuth } from '../../../contexts/AuthContext';
import { equipoService, type Equipo, type ResumenCalidad } from '../services/equipo.service';
import { puestaMarchaService, type PuestaMarcha } from '../services/puestaMarcha.service';
import { fichaFirmaService, type FirmaPendiente } from '../services/fichaFirma.service';
import { ursService } from '../../../services/urs.service';
import { verificacionTemperaturaService, type ResumenVerificaciones } from '../services/verificacionTemperatura.service';

// Resumen de Gestión de Calidad Medio Ambiente para la página de inicio: equipos vencidos y por vencer,
// puestas en marcha pendientes, solicitudes abiertas y firmas por hacer. Cada indicador abre su pantalla.
// Si una fuente falla (o la persona no tiene ese permiso), ese indicador simplemente no se muestra.
//
// soloEquipos (rol «Muestreador Sede»): «Mis equipos», solo con los equipos de su alcance (el backend ya los limita):
// vencidos, por vencer, sus verificaciones de temperatura del mes y los próximos vencimientos.

interface SolicitudUrs {
    id_solicitud: number;
    id_solicitante?: number | string;
    titulo?: string;
    nombre_tipo?: string;
    nombre_solicitante?: string;
    estado: string;
    fecha_creacion?: string;
}

const ABIERTAS = ['PENDIENTE', 'EN_REVISION', 'ACEPTADA'];
const ESTADO_SOLICITUD: Record<string, string> = { PENDIENTE: 'Pendiente', EN_REVISION: 'En revisión', ACEPTADA: 'Aceptada' };
const TIPO_FICHA: Record<string, string> = { ENTREGA: 'Ficha de entrega' };

const textoDias = (e: Equipo) => {
    const d = e.dias_restantes;
    if (d === null || d === undefined) return '';
    if (d < 0) return `venció hace ${-d} ${d === -1 ? 'día' : 'días'}`;
    if (d === 0) return 'vence hoy';
    return `vence en ${d} ${d === 1 ? 'día' : 'días'}`;
};

/** Indicador del inicio: número grande, etiqueta y una línea de detalle; clic = abrir la pantalla. */
function Indicador({ titulo, valor, detalle, icono, tono, onClick }: {
    titulo: string; valor: number | null; detalle: string; icono: React.ReactNode; tono?: 'rojo' | 'ambar' | 'azul'; onClick: () => void;
}) {
    const color = valor ? (tono === 'rojo' ? 'var(--sc-destructive)' : tono === 'ambar' ? 'var(--sc-warning)' : tono === 'azul' ? 'var(--sc-primary)' : undefined) : undefined;
    return (
        <button type="button" onClick={onClick} className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary hover:bg-primary/5">
            <span className="flex items-center gap-2 text-xs font-semibold text-muted-foreground" style={color ? { color } : undefined}>{icono}{titulo}</span>
            <span className="text-3xl font-extrabold leading-none tracking-tight">{valor ?? '—'}</span>
            <span className="text-xs text-muted-foreground">{detalle}</span>
        </button>
    );
}

export const ResumenGcInicio: React.FC<{ soloEquipos?: boolean }> = ({ soloEquipos = false }) => {
    const nav = useNavStore();
    const { user } = useAuth();
    const [resumen, setResumen] = useState<ResumenCalidad | null>(null);
    const [puestas, setPuestas] = useState<PuestaMarcha[] | null>(null);
    const [solicitudes, setSolicitudes] = useState<SolicitudUrs[] | null>(null);
    const [firmas, setFirmas] = useState<FirmaPendiente[] | null>(null);
    const [temperatura, setTemperatura] = useState<ResumenVerificaciones | null>(null);
    const [cargando, setCargando] = useState(true);

    // Se trae todo junto y se aplica al llegar (cada 2 minutos se refresca), salvo que ya no esté en pantalla.
    useEffect(() => {
        let vigente = true;
        const nada = Promise.reject(new Error('no aplica'));
        nada.catch(() => { /* fuente que no aplica a «Mis equipos» */ });
        const traer = () => Promise.allSettled([
            equipoService.getResumenCalidad(),
            soloEquipos ? nada : puestaMarchaService.listar(),
            soloEquipos ? nada : ursService.getRequests(),
            soloEquipos ? nada : fichaFirmaService.pendientes(),
            soloEquipos ? verificacionTemperaturaService.resumen() : nada,
        ]).then(([r, p, s, f, t]) => {
            if (!vigente) return;
            setTemperatura(t.status === 'fulfilled' ? t.value : null);
            setResumen(r.status === 'fulfilled' ? r.value : null);
            setPuestas(p.status === 'fulfilled' && Array.isArray(p.value) ? p.value : null);
            setSolicitudes(s.status === 'fulfilled' && Array.isArray(s.value) ? s.value : null);
            setFirmas(f.status === 'fulfilled' && Array.isArray(f.value) ? f.value : null);
            setCargando(false);
        });
        traer();
        const t = setInterval(traer, 120000);
        return () => { vigente = false; clearInterval(t); };
    }, [soloEquipos]);

    const datos = useMemo(() => {
        const eq = resumen?.equipos ?? [];
        const vencidos = eq.filter((e) => e.estado_vigencia === 'vencido');
        const porVencer = eq.filter((e) => e.estado_vigencia === 'por_vencer' && e.estado === 'Activo');
        const pm = (puestas ?? []).filter((x) => x.estado === 'POR_RELLENAR' || x.estado === 'PENDIENTE_FIRMA');
        // Solo las que le llegan a la persona (las que ella envió no son tareas suyas).
        const abiertas = (solicitudes ?? [])
            .filter((x) => ABIERTAS.includes(x.estado) && Number(x.id_solicitante) !== Number(user?.id))
            .sort((a, b) => String(a.fecha_creacion ?? '').localeCompare(String(b.fecha_creacion ?? '')));
        const proximos = [...vencidos, ...porVencer]
            .sort((a, b) => (a.dias_restantes ?? 0) - (b.dias_restantes ?? 0))
            .slice(0, 6);
        return {
            vencidos: resumen ? (resumen.kpis.vencidos ?? vencidos.length) : null,
            porVencer: resumen ? (resumen.kpis.porVencer ?? porVencer.length) : null,
            en7: porVencer.filter((e) => (e.dias_restantes ?? 99) <= 7).length,
            pendientePm: resumen ? eq.filter((e) => e.estado_vigencia === 'pendiente_pm').length : null,
            pmRellenar: pm.filter((x) => x.estado === 'POR_RELLENAR').length,
            pmVoBo: pm.filter((x) => x.estado === 'PENDIENTE_FIRMA' && x.firma_pendiente === 'CALIDAD').length,
            pmTecnica: pm.filter((x) => x.estado === 'PENDIENTE_FIRMA' && x.firma_pendiente === 'TECNICA').length,
            abiertas,
            proximos,
        };
    }, [resumen, puestas, solicitudes, user?.id]);

    const irGc = (submodulo: string) => { nav.setActiveModule('gestion_calidad'); nav.setActiveSubmodule(submodulo); };
    const irInventario = (filtro: 'vencidos' | 'por_vencer') => { nav.setEquiposKpiPendiente(filtro); irGc('admin-equipos-gestion'); };
    const irSolicitud = (id?: number) => { nav.setActiveModule('solicitudes'); nav.setActiveSubmodule(''); if (id) nav.setPendingRequestId(id); };
    const irFirma = (id?: number) => { nav.setActiveModule('solicitudes'); nav.setActiveSubmodule(''); nav.setFirmaPendienteId(id ?? firmas?.[0]?.id_ficha_firma ?? null); };

    const titulo = soloEquipos ? 'Mis equipos' : 'Gestión de Calidad · Medio Ambiente';
    // Verificación de temperatura del mes: fichas que le quedan por completar o firmar.
    const tEquipos = (temperatura?.equipos ?? []).filter((e) => !e.dado_baja);
    const tBorrador = tEquipos.filter((e) => e.estado === 'BORRADOR').length;
    const tPorFirmar = tEquipos.filter((e) => e.estado === 'PENDIENTE_FIRMA').length;
    const tFirmadas = tEquipos.filter((e) => e.estado === 'FIRMADA').length;

    if (cargando) {
        return (
            <section aria-busy="true">
                <h2 className="mb-3 mt-0 text-lg font-bold tracking-tight">{titulo}</h2>
                <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                    {Array.from({ length: 5 }).map((_, i) => <div key={i} aria-hidden="true" className="h-[104px] animate-pulse rounded-xl border border-border bg-muted/40" />)}
                </div>
            </section>
        );
    }
    if (!resumen && !puestas && !solicitudes && !firmas) return null;

    const nSolicitudes = solicitudes ? datos.abiertas.length : null;
    const nFirmas = firmas ? firmas.length : null;

    return (
        <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
                <h2 className="m-0 text-lg font-bold tracking-tight">{titulo}</h2>
                <button type="button" onClick={() => irGc(soloEquipos ? 'admin-equipos-gestion' : 'gc-dashboard-equipos')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                    <IconChartBar size={14} /> {soloEquipos ? 'Ver mis equipos' : 'Ver dashboard'} <IconArrowRight size={12} />
                </button>
            </div>

            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                {resumen && (
                    <Indicador titulo="Equipos vencidos" valor={datos.vencidos} tono="rojo" icono={<IconAlertTriangle size={15} />}
                        detalle={datos.vencidos ? 'Con la vigencia vencida' : 'Ninguno vencido'} onClick={() => irInventario('vencidos')} />
                )}
                {resumen && (
                    <Indicador titulo="Por vencer · 30 días" valor={datos.porVencer} tono="ambar" icono={<IconCalendarDue size={15} />}
                        detalle={datos.en7 ? `${datos.en7} ${datos.en7 === 1 ? 'vence' : 'vencen'} en 7 días` : 'Ninguno en los próximos 7 días'} onClick={() => irInventario('por_vencer')} />
                )}
                {soloEquipos && temperatura && (
                    <Indicador titulo="Verificación T° del mes" valor={tBorrador + tPorFirmar} tono="ambar" icono={<IconTemperature size={15} />}
                        detalle={tBorrador + tPorFirmar
                            ? [tBorrador && `${tBorrador} en borrador`, tPorFirmar && `${tPorFirmar} por firmar`].filter(Boolean).join(' · ')
                            : (tFirmadas ? `${tFirmadas} firmadas este mes` : 'Sin fichas pendientes')}
                        onClick={() => irGc('gc-verificacion-temperatura')} />
                )}
                {!soloEquipos && (resumen || puestas) && (
                    <Indicador titulo="Puesta en marcha pendiente" valor={datos.pendientePm ?? (datos.pmRellenar + datos.pmVoBo + datos.pmTecnica)} tono="azul" icono={<IconRocket size={15} />}
                        detalle={puestas
                            ? [datos.pmRellenar && `${datos.pmRellenar} por rellenar`, datos.pmTecnica && `${datos.pmTecnica} en Área Técnica`, datos.pmVoBo && `${datos.pmVoBo} esperan V°B° de Calidad`].filter(Boolean).join(' · ') || 'Nada por firmar'
                            : 'Equipos sin puesta en marcha aprobada'}
                        onClick={() => irGc('gc-puesta-marcha')} />
                )}
                {solicitudes && (
                    <Indicador titulo="Solicitudes por atender" valor={nSolicitudes} tono="azul" icono={<IconTicket size={15} />}
                        detalle={nSolicitudes ? 'Recibidas y aún abiertas' : 'Sin solicitudes abiertas'} onClick={() => irSolicitud()} />
                )}
                {firmas && (
                    <Indicador titulo="Fichas por firmar" valor={nFirmas} tono="ambar" icono={<IconSignature size={15} />}
                        detalle={nFirmas ? 'Esperan tu firma' : 'No tienes firmas pendientes'} onClick={() => irFirma()} />
                )}
            </div>

            {(datos.proximos.length > 0 || datos.abiertas.length > 0 || (firmas?.length ?? 0) > 0) && (
                <div className="grid gap-4 lg:grid-cols-2">
                    {resumen && (
                        <Card className="flex flex-col rounded-xl p-5">
                            <h3 className="mb-3 mt-0 flex items-center gap-2 text-sm font-bold"><IconCalendarDue size={16} />Próximos vencimientos</h3>
                            {datos.proximos.length === 0 ? (
                                <p className="m-0 rounded-md bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">No hay equipos vencidos ni por vencer.</p>
                            ) : (
                                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                    {datos.proximos.map((e) => {
                                        const vencido = e.estado_vigencia === 'vencido';
                                        return (
                                            <li key={e.id_equipo}>
                                                <button type="button" onClick={() => irInventario(vencido ? 'vencidos' : 'por_vencer')}
                                                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:border-primary hover:bg-primary/5">
                                                    <span className="min-w-0">
                                                        <span className="block truncate text-[13px] font-semibold">{e.codigo}</span>
                                                        <span className="block truncate text-xs text-muted-foreground">{[e.nombre, e.ubicacion && `Sede ${e.ubicacion}`, e.nombre_asignado].filter(Boolean).join(' · ')}</span>
                                                    </span>
                                                    <span className={cn('shrink-0 text-xs font-medium', vencido ? 'text-destructive' : 'text-muted-foreground')}>{textoDias(e)}</span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </Card>
                    )}

                    {(solicitudes || firmas) && (
                        <Card className="flex flex-col rounded-xl p-5">
                            <h3 className="mb-3 mt-0 flex items-center gap-2 text-sm font-bold"><IconTicket size={16} />Solicitudes y firmas</h3>
                            {datos.abiertas.length === 0 && (firmas?.length ?? 0) === 0 ? (
                                <p className="m-0 rounded-md bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">No tienes solicitudes abiertas ni fichas por firmar.</p>
                            ) : (
                                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                    {(firmas ?? []).slice(0, 3).map((f) => (
                                        <li key={`f-${f.id_ficha_firma}`}>
                                            <button type="button" onClick={() => irFirma(f.id_ficha_firma)}
                                                className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:border-primary hover:bg-primary/5">
                                                <span className="min-w-0">
                                                    <span className="block truncate text-[13px] font-semibold">{TIPO_FICHA[f.tipo_ficha] || f.tipo_ficha} · {f.codigo_equipo || 'sin equipo'}</span>
                                                    <span className="block truncate text-xs text-muted-foreground">{[f.nombre_equipo, f.nombre_crea && `de ${f.nombre_crea}`].filter(Boolean).join(' · ')}</span>
                                                </span>
                                                <span className="shrink-0 text-xs text-muted-foreground">{f.firmadas}/{f.total} firmas</span>
                                            </button>
                                        </li>
                                    ))}
                                    {datos.abiertas.slice(0, 4).map((s) => (
                                        <li key={`s-${s.id_solicitud}`}>
                                            <button type="button" onClick={() => irSolicitud(s.id_solicitud)}
                                                className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:border-primary hover:bg-primary/5">
                                                <span className="min-w-0">
                                                    <span className="block truncate text-[13px] font-semibold">#{s.id_solicitud} · {s.titulo || s.nombre_tipo || 'Solicitud'}</span>
                                                    <span className="block truncate text-xs text-muted-foreground">{[s.nombre_tipo !== s.titulo && s.nombre_tipo, s.nombre_solicitante].filter(Boolean).join(' · ')}</span>
                                                </span>
                                                <span className="shrink-0 text-xs text-muted-foreground">{ESTADO_SOLICITUD[s.estado] || s.estado}</span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </Card>
                    )}
                </div>
            )}
        </section>
    );
};

export default ResumenGcInicio;
