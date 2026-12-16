import React, { useEffect, useMemo, useState } from 'react';
import { IconClockShare, IconMapPin, IconUser, IconAlertTriangle, IconCircleCheck, IconInfoCircle } from '@tabler/icons-react';
import { Combobox } from '@/components/ui/combobox';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import apiClient from '../../../config/axios.config';
import { useToast } from '../../../contexts/ToastContext';

// Solicitud «Préstamo temporal de equipo» (la hace Área Técnica; la aprueba Gestión de Calidad). Al elegir el equipo se ve
// su sede y quién lo tiene a cargo; al elegir el muestreador, su sede. Si las sedes son distintas, el préstamo pide puesta
// en marcha obligatoria (al prestarlo y al devolverlo). Los días no pueden pasar del máximo que fija Gestión de Calidad.

interface Revision {
    dias_maximo: number;
    equipo: {
        codigo: string; nombre: string; estado_equipo: string | null; sede: string | null; sede_nombre: string | null;
        id_responsable: number | null; responsable: string | null;
        prestamo_activo: { id_prestamo: number; a: string; vence: string } | null;
        tipo: string | null;
    } | null;
    destino: { sede: string | null; sede_nombre: string | null; sede_origen: string | null } | null;
    entre_sedes: boolean;
}

type Opcion = { value: string; label: string };
const titulo = (n: string | null | undefined) => String(n || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const dmyHora = (t: string | null | undefined) => (t ? `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}` : '');


interface Props {
    onDataChange: (data: Record<string, unknown>) => void;
    /** true después de intentar enviar: ahí se marca lo que falta. */
    intento?: boolean;
}

const PrestamoEquipoForm: React.FC<Props> = ({ onDataChange, intento = false }) => {
    const { showToast } = useToast();
    const [equipos, setEquipos] = useState<Opcion[]>([]);
    const [muestreadores, setMuestreadores] = useState<Opcion[]>([]);
    const [cargando, setCargando] = useState(true);
    const [equipoId, setEquipoId] = useState<string | null>(null);
    const [destinoId, setDestinoId] = useState<string | null>(null);
    const [dias, setDias] = useState('');
    const [motivo, setMotivo] = useState('');
    const [rev, setRev] = useState<Revision | null>(null);
    // Para qué equipo y muestreador es la última revisión: mientras no calce con lo elegido, se está revisando.
    const [revisadoPara, setRevisadoPara] = useState('|');
    const clave = `${equipoId ?? ''}|${destinoId ?? ''}`;
    const revisando = clave !== '|' && revisadoPara !== clave;

    useEffect(() => {
        Promise.all([apiClient.get('/api/admin/equipos?limit=500'), apiClient.get('/api/catalogos/muestreadores'), apiClient.get('/api/prestamos-equipo/revisar')])
            .then(([e, m, r]) => {
                setEquipos((e.data.data || [])
                    .filter((x: { estado_equipo?: string }) => !/baja/i.test(x.estado_equipo || ''))
                    .map((x: { id_equipo: number; nombre: string; codigo: string }) => ({ value: String(x.id_equipo), label: `${x.nombre} [${x.codigo}]` })));
                setMuestreadores((m.data.data || []).map((x: { id_muestreador?: number; id?: number; nombre_muestreador?: string; nombre?: string }) => ({
                    value: String(x.id_muestreador ?? x.id), label: x.nombre_muestreador || x.nombre || '',
                })));
                setRev(r.data.data);
            })
            .catch(() => showToast({ type: 'error', message: 'No se pudieron cargar los equipos y muestreadores' }))
            .finally(() => setCargando(false));
    }, [showToast]);

    // Sede y encargado del equipo, sede de quien lo recibe y si es entre sedes.
    useEffect(() => {
        if (!equipoId && !destinoId) return;
        let vigente = true;
        const para = `${equipoId ?? ''}|${destinoId ?? ''}`;
        apiClient.get('/api/prestamos-equipo/revisar', { params: { equipo: equipoId || undefined, destino: destinoId || undefined } })
            .then((r) => { if (vigente) setRev(r.data.data); })
            .catch(() => { if (vigente) showToast({ type: 'error', message: 'No se pudo revisar el equipo o el muestreador' }); })
            .finally(() => { if (vigente) setRevisadoPara(para); });
        return () => { vigente = false; };
    }, [equipoId, destinoId, showToast]);

    // Máximo del tipo del equipo elegido; antes de elegir equipo, el por defecto y sin tope en el campo.
    const maximo = rev?.dias_maximo ?? 5;
    const eq = equipoId ? rev?.equipo ?? null : null;
    const dest = destinoId ? rev?.destino ?? null : null;
    const nombreEquipo = useMemo(() => equipos.find((e) => e.value === equipoId)?.label || '', [equipos, equipoId]);
    const nombreDestino = useMemo(() => muestreadores.find((m) => m.value === destinoId)?.label || '', [muestreadores, destinoId]);
    const opcionesDestino = useMemo(() => muestreadores.filter((m) => !eq?.id_responsable || m.value !== String(eq.id_responsable)), [muestreadores, eq]);
    const diasNum = Number(dias);
    const diasMal = !!dias && (!Number.isInteger(diasNum) || diasNum < 1 || diasNum > maximo);
    // Marcas de lo que falta (solo después de intentar enviar).
    const faltaEquipo = intento && !equipoId;
    const faltaDestino = intento && !destinoId;
    const faltaDias = intento && (!dias || diasMal);
    const faltaMotivo = intento && motivo.trim().length < 15;

    useEffect(() => {
        onDataChange({
            _form_type: 'PRESTAMO_EQUIPO',
            id_equipo: equipoId,
            nombre_equipo_full: nombreEquipo,
            id_muestreador_destino: destinoId,
            nombre_muestreador_destino: nombreDestino,
            dias: dias && !diasMal ? diasNum : null,
            codigo_equipo: eq?.codigo ?? null,
            nombre_equipo: eq?.nombre ?? null,
            motivo,
            // Para leer la solicitud: cómo estaba el equipo y si pide puesta en marcha (el servidor lo vuelve a revisar al aprobar).
            sede_destino: dest?.sede_nombre || dest?.sede || null,
            entre_sedes: !!(eq && dest && rev?.entre_sedes),
            requiere_puesta_marcha: !!(eq && dest && rev?.entre_sedes),
        });
    }, [equipoId, destinoId, dias, diasNum, motivo, nombreEquipo, nombreDestino, maximo, eq, dest, rev, onDataChange]);

    return (
        <Card className="p-4">
            <div className="flex flex-col gap-4">
                <div>
                    <div className="mb-1.5 flex justify-between">
                        <span className="flex items-center gap-2 text-xs font-semibold uppercase text-accent-blue">
                            <IconClockShare size={18} /> Préstamo temporal de equipo
                        </span>
                        <Badge variant="outline">Hasta {maximo} día{maximo === 1 ? '' : 's'}</Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                        El equipo pasa al muestreador elegido cuando Gestión de Calidad apruebe la solicitud, y vuelve solo a su encargado al cumplirse los días (Área Técnica puede devolverlo antes).
                    </span>
                </div>

                <Campo etiqueta="1. Equipo que se presta *" error={faltaEquipo ? 'Falta elegir el equipo.' : undefined}>
                    <Combobox placeholder={cargando ? 'Cargando…' : 'Busque por nombre o código'} searchPlaceholder="Buscar equipo…" emptyText="No se encontraron equipos"
                        options={equipos} value={equipoId ?? undefined} onValueChange={(v) => setEquipoId(v ?? null)} disabled={cargando} />
                </Campo>
                {eq && (
                    <div className="grid gap-1 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs">
                        <span className="flex items-center gap-2"><IconMapPin size={14} className="text-primary" aria-hidden /><strong>Sede del equipo:</strong> {eq.sede_nombre ? titulo(eq.sede_nombre) : 'sin sede registrada'}</span>
                        <span className="flex items-center gap-2"><IconUser size={14} className="text-primary" aria-hidden /><strong>Encargado actual:</strong> {eq.responsable || 'sin encargado'}</span>
                        {eq.estado_equipo && <span className="pl-[22px] text-muted-foreground">Estado: {eq.estado_equipo}</span>}
                        {eq.prestamo_activo && (
                            <span className="mt-1 flex items-center gap-2 font-medium text-destructive">
                                <IconAlertTriangle size={14} aria-hidden /> Ya está prestado a {eq.prestamo_activo.a} hasta el {dmyHora(eq.prestamo_activo.vence)}: no se puede volver a prestar.
                            </span>
                        )}
                    </div>
                )}

                <Campo etiqueta="2. Muestreador que lo recibe *" error={faltaDestino ? 'Falta elegir el muestreador que recibe.' : undefined}>
                    <Combobox placeholder="Seleccione el muestreador" searchPlaceholder="Buscar muestreador…" emptyText="No se encontraron muestreadores"
                        options={opcionesDestino} value={destinoId ?? undefined} onValueChange={(v) => setDestinoId(v ?? null)} disabled={cargando} />
                </Campo>
                {destinoId && dest && (
                    <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                        <span className="flex items-center gap-2"><IconMapPin size={14} className="text-primary" aria-hidden /><strong>Sede del muestreador:</strong>{' '}
                            {dest.sede ? <>{titulo(dest.sede_nombre)} <span className="text-muted-foreground">({dest.sede_origen === 'ASIGNADA' ? 'asignada' : 'según sus equipos'})</span></> : <span className="text-destructive">sin sede: asígnela en Técnicos antes de pedir el préstamo</span>}
                        </span>
                    </div>
                )}

                {eq && dest?.sede && eq.sede && !revisando && (
                    rev?.entre_sedes ? (
                        <p className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-xs">
                            <IconAlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                            <span><strong>Préstamo entre sedes ({titulo(eq.sede_nombre)} → {titulo(dest.sede_nombre)}): requiere puesta en marcha.</strong> El equipo queda Fuera de Servicio hasta que {nombreDestino || 'el muestreador'} la rellene, Área Técnica la firme y Gestión de Calidad dé el visto bueno. Al devolverlo, {eq.responsable || 'su encargado'} tendrá que hacer la suya.</span>
                        </p>
                    ) : (
                        <p className="flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-xs">
                            <IconCircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden />
                            <span>Misma sede: no requiere puesta en marcha. El equipo pasa directo al aprobarse y vuelve directo a su encargado.</span>
                        </p>
                    )
                )}

                <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
                    <Campo etiqueta={eq ? `3. Días de préstamo * (máx. ${maximo} para ${titulo(eq.tipo) || 'este tipo de equipo'})` : '3. Días de préstamo *'} error={faltaDias ? (dias ? `Entre 1 y ${maximo} días.` : 'Falta indicar los días.') : undefined}>
                        <Input type="number" inputMode="numeric" min={1} max={eq ? maximo : undefined} value={dias}
                            onChange={(e) => {
                                // No deja escribir más días que el máximo del tipo del equipo.
                                const v = e.target.value;
                                setDias(eq && v !== '' && Number(v) > maximo ? String(maximo) : v);
                            }} placeholder={`1 a ${maximo}`} aria-invalid={faltaDias} className={faltaDias ? 'border-destructive focus-visible:ring-destructive' : undefined} />
                    </Campo>
                    <Campo etiqueta="4. Motivo / observaciones *" error={faltaMotivo ? 'El motivo debe tener al menos 15 letras.' : undefined}>
                        <Textarea rows={2} maxLength={1000} aria-invalid={faltaMotivo} className={faltaMotivo ? 'border-destructive focus-visible:ring-destructive' : undefined} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: el equipo de Puerto Montt está en calibración y se necesita para el muestreo del jueves." />
                    </Campo>
                </div>
                <p className="flex items-start gap-2 text-[11px] text-muted-foreground">
                    <IconInfoCircle size={13} className="mt-0.5 shrink-0" aria-hidden /> Los días se cuentan desde que Gestión de Calidad aprueba la solicitud.
                </p>
            </div>
        </Card>
    );
};

function Campo({ etiqueta, error, children }: { etiqueta: string; error?: string; children: React.ReactNode }) {
    return (
        <div>
            <span className="mb-1 block text-xs text-muted-foreground">{etiqueta}</span>
            {children}
            {error && <span className="mt-0.5 block text-[11px] text-destructive">{error}</span>}
        </div>
    );
}

export default PrestamoEquipoForm;
