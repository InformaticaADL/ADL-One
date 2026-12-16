import React, { useEffect, useState } from 'react';
import apiClient from '../../../config/axios.config';

// Detalle de una solicitud de «Préstamo temporal de equipo». Muestra lo que Gestión de Calidad necesita para decidir:
// el código del equipo, quién lo recibe, por cuántos días, si pide puesta en marcha y el historial del equipo por año.

interface Props {
    dj: Record<string, any>;
    fechaSolicitud: string | null;
    /** Observaciones que escribió quien pidió el préstamo (campo «Observaciones» de la solicitud). */
    observaciones?: string | null;
}

interface LineaHistorial { anio: number; texto: string }
interface Historial { anios: { anio: number; cantidad: number }[]; lineas: LineaHistorial[] }

const si = (v: unknown) => (v ? 'Sí' : 'No');
const fechaLarga = (t: string | null) => (t ? new Date(t).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
const codigoDe = (dj: Record<string, any>) => dj.codigo_equipo || /\[([^\]]+)\]\s*$/.exec(String(dj.nombre_equipo_full || ''))?.[1] || '—';
const nombreDe = (dj: Record<string, any>) => String(dj.nombre_equipo || dj.nombre_equipo_full || '').replace(/\s*\[[^\]]*\]\s*$/, '') || '—';

const Fila: React.FC<{ etiqueta: string; valor: React.ReactNode }> = ({ etiqueta, valor }) => (
    <div className="flex justify-between gap-3 border-b border-border py-1.5">
        <span className="text-sm text-muted-foreground">{etiqueta}</span>
        <span className="text-right text-sm font-semibold text-foreground">{valor}</span>
    </div>
);

export const PrestamoDetalle: React.FC<Props> = ({ dj, fechaSolicitud, observaciones }) => {
    const [historial, setHistorial] = useState<Historial | null>(null);
    const [error, setError] = useState(false);
    const idEquipo = dj.id_equipo;

    useEffect(() => {
        if (!idEquipo) return;
        let vigente = true;
        apiClient.get(`/api/admin/equipos/${idEquipo}/fichas/historial`)
            .then((r) => { if (vigente) setHistorial(r.data.data); })
            .catch(() => { if (vigente) setError(true); });
        return () => { vigente = false; };
    }, [idEquipo]);

    return (
        <div className="flex flex-col gap-4">
            <div>
                <Fila etiqueta="Código del equipo" valor={codigoDe(dj)} />
                <Fila etiqueta="Equipo" valor={nombreDe(dj)} />
                <Fila etiqueta="Muestreador que lo recibe" valor={dj.nombre_muestreador_destino || '—'} />
                <Fila etiqueta="Días de préstamo" valor={dj.dias ? `${dj.dias} día${dj.dias === 1 ? '' : 's'}` : '—'} />
                <Fila etiqueta="Sede a la que se presta" valor={dj.sede_destino || '—'} />
                <Fila etiqueta="Entre sedes" valor={si(dj.entre_sedes)} />
                <Fila etiqueta="Requiere puesta en marcha" valor={si(dj.requiere_puesta_marcha)} />
                <Fila etiqueta="Fecha de solicitud" valor={fechaLarga(fechaSolicitud)} />
                <div className="border-b border-border py-1.5">
                    <span className="text-sm text-muted-foreground">Motivo del préstamo</span>
                    <p className="mt-0.5 whitespace-pre-line text-sm font-semibold text-foreground">{dj.motivo || '—'}</p>
                </div>
                <div className="border-b border-border py-1.5">
                    <span className="text-sm text-muted-foreground">Observaciones de la solicitud</span>
                    <p className="mt-0.5 whitespace-pre-line text-sm font-semibold text-foreground">{observaciones || '—'}</p>
                </div>
            </div>

            <section>
                <h4 className="mb-2 text-sm font-semibold text-foreground">Historial del equipo por año</h4>
                {error && <p className="text-sm text-muted-foreground">No se pudo leer el historial del equipo.</p>}
                {!error && !historial && <p className="text-sm text-muted-foreground">Cargando historial…</p>}
                {historial && historial.anios.length === 0 && <p className="text-sm text-muted-foreground">El equipo todavía no tiene observaciones en su historial.</p>}
                {historial && historial.anios.map((a) => (
                    <details key={a.anio} open={a.anio === historial.anios[0].anio} className="mb-2 rounded-lg border border-border p-2">
                        <summary className="cursor-pointer text-sm font-semibold">{a.anio} · {a.cantidad} registro{a.cantidad === 1 ? '' : 's'}</summary>
                        <ul className="mt-2 flex flex-col gap-1.5">
                            {historial.lineas.filter((l) => l.anio === a.anio).map((l, i) => (
                                <li key={i} className="whitespace-pre-line text-xs text-foreground">{l.texto}</li>
                            ))}
                        </ul>
                    </details>
                ))}
            </section>
        </div>
    );
};

export default PrestamoDetalle;
