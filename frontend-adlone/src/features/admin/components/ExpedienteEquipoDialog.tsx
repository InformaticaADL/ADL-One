import React, { useEffect, useState } from 'react';
import { IconFileStack, IconDownload, IconAlertTriangle, IconCircleCheck } from '@tabler/icons-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { equipoService, type AvanceExpediente, type OpcionesExpediente } from '../services/equipo.service';

// Expediente del equipo: todos sus documentos en un solo PDF, cada uno completo y empezando en hoja nueva. Se arma en el
// servidor en segundo plano. El seguimiento vive fuera de la ventana: si se cierra, el expediente se sigue armando y se
// descarga solo al terminar.

interface Seguimiento { token: string; avance: AvanceExpediente | null; falla: string | null; descargado: boolean }
const seguimientos = new Map<number, Seguimiento>();
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

const bajar = async (idEquipo: number, s: Seguimiento) => {
    const blob = await equipoService.descargarExpediente(idEquipo, s.token);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = s.avance?.nombre || 'Expediente.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
};

const seguir = async (idEquipo: number) => {
    const s = seguimientos.get(idEquipo);
    if (!s) return;
    try {
        s.avance = await equipoService.estadoExpediente(idEquipo, s.token);
        s.falla = null;
    } catch (e) {
        const r = (e as { response?: { status?: number; data?: { message?: string } } })?.response;
        if (r?.status === 404 || r?.status === 403) {
            s.falla = r.data?.message || 'El expediente ya no está disponible: vuelva a generarlo.';
            avisar();
            return;
        }
    }
    avisar();
    if (s.avance?.estado === 'LISTO' && !s.descargado) {
        s.descargado = true;
        try { await bajar(idEquipo, s); } catch { s.falla = 'No se pudo descargar el expediente. Intente con «Descargar de nuevo».'; }
        avisar();
        return;
    }
    if (s.avance?.estado === 'ARMANDO' || !s.avance) setTimeout(() => seguir(idEquipo), 1200);
};

interface Props {
    equipo: { id_equipo: number; codigo?: string | null; nombre?: string | null } | null;
    onClose: () => void;
}

export const ExpedienteEquipoDialog: React.FC<Props> = ({ equipo, onClose }) => {
    const [anteriores, setAnteriores] = useState(false);
    const [anulados, setAnulados] = useState(false);
    const [desde, setDesde] = useState('');
    const [hasta, setHasta] = useState('');
    const [iniciando, setIniciando] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [, refrescar] = useState(0);
    const id = equipo?.id_equipo ?? null;
    const s = id ? seguimientos.get(id) ?? null : null;
    const avance = s?.avance ?? null;
    const armando = !!s && !s.falla && (!avance || avance.estado === 'ARMANDO');

    useEffect(() => {
        const f = () => refrescar((n) => n + 1);
        oyentes.add(f);
        return () => { oyentes.delete(f); };
    }, []);

    const anioValido = (v: string) => !v || (/^\d{4}$/.test(v) && Number(v) >= 1990 && Number(v) <= 2100);
    const rangoMalo = !anioValido(desde) || !anioValido(hasta) || (!!desde && !!hasta && Number(desde) > Number(hasta));

    const generar = async () => {
        if (!id || rangoMalo) return;
        setIniciando(true);
        setError(null);
        try {
            const opciones: OpcionesExpediente = { anteriores, anulados, desde: desde ? Number(desde) : null, hasta: hasta ? Number(hasta) : null };
            const token = await equipoService.iniciarExpediente(id, opciones);
            seguimientos.set(id, { token, avance: null, falla: null, descargado: false });
            avisar();
            seguir(id);
        } catch (e) {
            setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'No se pudo empezar a armar el expediente.');
        } finally {
            setIniciando(false);
        }
    };

    const nuevo = () => { if (id) { seguimientos.delete(id); avisar(); } };
    const pct = avance && avance.total ? Math.round((avance.hechos / avance.total) * 100) : 0;

    return (
        <Dialog open={!!equipo} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2"><IconFileStack size={20} /> Descargar expediente</DialogTitle>
                    <DialogDescription>
                        Todos los documentos de <span className="font-semibold text-foreground">{equipo?.codigo || equipo?.nombre}</span> en un solo PDF,
                        cada uno completo y empezando en hoja nueva: primero la ficha técnica y después, por cada revisión anual,
                        su historial seguido de los documentos de esa revisión en orden de fecha.
                    </DialogDescription>
                </DialogHeader>

                {!s && (
                    <div className="flex flex-col gap-4">
                        <label className="flex cursor-pointer items-start gap-3 text-sm">
                            <Checkbox checked={anteriores} onCheckedChange={(v) => setAnteriores(v === true)} className="mt-0.5" />
                            <span>Incluir los documentos de versiones anteriores del equipo<span className="block text-xs text-muted-foreground">Informes o certificados que el equipo tuvo antes del vigente.</span></span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-3 text-sm">
                            <Checkbox checked={anulados} onCheckedChange={(v) => setAnulados(v === true)} className="mt-0.5" />
                            <span>Incluir los anulados<span className="block text-xs text-muted-foreground">Fichas, puestas en marcha y verificaciones anuladas.</span></span>
                        </label>
                        <div className="flex flex-col gap-1.5">
                            <span className="text-sm font-medium">Revisiones (años) <span className="font-normal text-muted-foreground">(opcional; la ficha técnica va siempre)</span></span>
                            <div className="flex items-center gap-2">
                                <Input type="number" inputMode="numeric" placeholder="Desde" value={desde} onChange={(e) => setDesde(e.target.value)} className="w-28" aria-label="Desde el año" />
                                <span className="text-muted-foreground">a</span>
                                <Input type="number" inputMode="numeric" placeholder="Hasta" value={hasta} onChange={(e) => setHasta(e.target.value)} className="w-28" aria-label="Hasta el año" />
                            </div>
                            {rangoMalo && <span className="text-xs text-destructive">Escriba años de 4 dígitos, y «desde» no puede ser mayor que «hasta».</span>}
                        </div>
                        {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-sm text-destructive">{error}</p>}
                    </div>
                )}

                {s && armando && (
                    <div className="flex flex-col gap-2" role="status" aria-live="polite">
                        <p className="text-sm font-medium">
                            {avance?.total ? `Leyendo documento ${Math.min(avance.hechos + 1, avance.total)} de ${avance.total}` : 'Buscando los documentos del equipo…'}
                        </p>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                            {avance?.total
                                ? <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                                : <div className="barra-indeterminada h-full w-1/3 rounded-full bg-primary" />}
                        </div>
                        {avance?.actual && <p className="truncate text-xs text-muted-foreground">{avance.actual}</p>}
                        <p className="text-xs text-muted-foreground">Puede cerrar esta ventana: el expediente se descarga solo al terminar.</p>
                    </div>
                )}

                {s && avance?.estado === 'LISTO' && !s.falla && (
                    <div className="flex items-start gap-2 rounded-md border border-success/40 bg-success/10 p-3 text-sm">
                        <IconCircleCheck size={18} className="mt-0.5 shrink-0 text-success" />
                        <span>Expediente listo{avance.paginas ? `: ${avance.paginas} páginas` : ''}. Se descargó como «{avance.nombre}».</span>
                    </div>
                )}
                {s && avance?.estado === 'LISTO' && !!avance.omitidos?.length && (
                    <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                        <p className="font-medium">No se pudieron incluir:</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
                            {avance.omitidos.map((o, i) => <li key={i}>{o.titulo}: {o.motivo}</li>)}
                        </ul>
                    </div>
                )}

                {s && (avance?.estado === 'ERROR' || s.falla) && (
                    <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                        <IconAlertTriangle size={18} className="mt-0.5 shrink-0" />
                        <span>{s.falla || avance?.mensaje || 'No se pudo armar el expediente.'}</span>
                    </div>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Cerrar</Button>
                    {!s && (
                        <Button onClick={generar} disabled={iniciando || rangoMalo} aria-busy={iniciando}>
                            <IconFileStack size={16} /> {iniciando ? 'Iniciando…' : 'Generar expediente'}
                        </Button>
                    )}
                    {s && avance?.estado === 'LISTO' && (
                        <Button variant="outline" onClick={() => { if (id && s) bajar(id, s).catch(() => setError('No se pudo descargar.')); }}>
                            <IconDownload size={16} /> Descargar de nuevo
                        </Button>
                    )}
                    {s && !armando && <Button onClick={nuevo}>Generar otro</Button>}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

export default ExpedienteEquipoDialog;
