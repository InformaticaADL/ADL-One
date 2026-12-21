import React, { useEffect, useMemo, useState } from 'react';
import { IconLink, IconAlertTriangle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import {
    competenciaFlujoService, codigoFormulario, formatFechaISO, hoyISO, mensajeDeError, mensajesDeCambios,
    type CandidatoContratacion, type Flujo, type FlujoConCambios, type PasoClave, type ResultadoMonitoreo,
} from '../../services/competenciaFlujo.service';
import { SelectNativo, Spinner } from './campos';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    idMuestreador: number;
    flujo: Flujo | null;
    onFlujo: (flujo: FlujoConCambios) => void;
}

interface FilaEstado {
    marcado: boolean;
    destino: PasoClave;
    fecha: string;
    resultado: ResultadoMonitoreo | '';
    competencias: number[];
}

export const VincularContratacionesDialog: React.FC<Props> = ({ isOpen, onClose, idMuestreador, flujo, onFlujo }) => {
    const { showToast } = useToast();
    const [candidatos, setCandidatos] = useState<CandidatoContratacion[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [filas, setFilas] = useState<Record<string, FilaEstado>>({});
    const [guardando, setGuardando] = useState(false);

    const pasos = useMemo(() => {
        const todos = flujo ? [...flujo.pasos_inicial, ...flujo.pasos_monitoreo] : [];
        return new Map(todos.map((p, i) => [p.paso, { ...p, orden: i }]));
    }, [flujo]);

    // Competencias que se marcan por defecto: con ciclo abierto o asignadas/habilitadas; si no hay, todas las activas.
    const activas = useMemo(() => (flujo?.competencias ?? []).filter((c) => c.activo === 'S'), [flujo]);
    const porDefecto = useMemo(() => {
        const con = activas.filter((c) => c.ciclo_actual || c.asignada || c.habilitada);
        return (con.length > 0 ? con : activas).map((c) => c.id_competencia);
    }, [activas]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelado = false;
        setCandidatos(null);
        setError(null);
        competenciaFlujoService.listarContrataciones(idMuestreador).then((lista) => {
            if (cancelado) return;
            setCandidatos(lista);
            setFilas(Object.fromEntries(lista.map((c) => [c.clave, {
                marcado: !c.ya_vinculado,
                destino: c.destino_sugerido,
                fecha: c.fecha ?? '',
                resultado: '' as const,
                competencias: porDefecto,
            }])));
        }).catch(async (err) => {
            if (!cancelado) setError(await mensajeDeError(err, 'No se pudieron cargar los formularios de Contrataciones'));
        });
        return () => { cancelado = true; };
        // porDefecto se calcula al abrir; no se recarga la lista si cambia el flujo.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, idMuestreador]);

    const ordenados = useMemo(
        () => [...(candidatos ?? [])].sort((a, b) =>
            (pasos.get(a.destino_sugerido)?.orden ?? 99) - (pasos.get(b.destino_sugerido)?.orden ?? 99)
            || (a.fecha ?? '').localeCompare(b.fecha ?? '')),
        [candidatos, pasos],
    );

    const cambiar = (clave: string, parcial: Partial<FilaEstado>) =>
        setFilas((prev) => ({ ...prev, [clave]: { ...prev[clave], ...parcial } }));

    const alternarCompetencia = (clave: string, id: number) => {
        const actual = filas[clave].competencias;
        cambiar(clave, { competencias: actual.includes(id) ? actual.filter((x) => x !== id) : [...actual, id] });
    };

    const problema = (c: CandidatoContratacion): string | null => {
        const f = filas[c.clave];
        if (!f || !f.marcado) return null;
        if (!f.fecha) return 'Indique la fecha del documento.';
        if (f.fecha > hoyISO()) return 'La fecha no puede ser futura.';
        if (f.destino === 'MON39' && !f.resultado) return 'Indique el resultado (Aprobado o Reprobado).';
        if (!pasos.get(f.destino)?.persona && f.competencias.length === 0) return 'Seleccione al menos una competencia.';
        return null;
    };

    const marcados = ordenados.filter((c) => filas[c.clave]?.marcado);
    const hayProblemas = marcados.some((c) => problema(c));

    const vincular = async () => {
        if (marcados.length === 0 || hayProblemas) return;
        setGuardando(true);
        try {
            const res = await competenciaFlujoService.vincularContrataciones(idMuestreador, marcados.map((c) => {
                const f = filas[c.clave];
                const persona = !!pasos.get(f.destino)?.persona;
                return {
                    clave: c.clave,
                    destino: f.destino,
                    ...(persona ? {} : { competencias: f.competencias }),
                    fecha_documento: f.fecha,
                    ...(f.destino === 'MON39' && f.resultado ? { resultado: f.resultado } : {}),
                };
            }));
            showToast({ type: 'success', message: `${res.agregados} documento(s) vinculados` });
            mensajesDeCambios(res.cambios, res).forEach((m) => showToast({ ...m, duration: 8000 }));
            onFlujo(res);
            onClose();
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudieron vincular los documentos') });
        } finally {
            setGuardando(false);
        }
    };

    let grupoActual: PasoClave | null = null;

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !guardando) onClose(); }}>
            <DialogContent className="flex max-h-[92vh] w-[95vw] max-w-4xl flex-col gap-4 overflow-hidden" showCloseButton={!guardando}>
                <DialogHeader>
                    <DialogTitle>Adjuntar desde Contrataciones</DialogTitle>
                    <DialogDescription>
                        Formularios de esta persona ya registrados en Contrataciones. Revise el paso destino y la fecha de cada uno antes de vincularlos.
                    </DialogDescription>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                    {!candidatos && !error && (
                        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Spinner /> Buscando formularios…</div>
                    )}
                    {error && <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
                    {candidatos && candidatos.length === 0 && (
                        <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                            No se encontraron formularios de esta persona en Contrataciones (se busca por su ficha y por RUT).
                        </p>
                    )}
                    <ul className="flex flex-col gap-2">
                        {ordenados.map((c) => {
                            const f = filas[c.clave];
                            if (!f) return null;
                            const paso = pasos.get(f.destino);
                            const aviso = problema(c);
                            const encabezado = c.destino_sugerido !== grupoActual;
                            grupoActual = c.destino_sugerido;
                            const pasoGrupo = pasos.get(c.destino_sugerido);
                            const idFila = `vc-${c.clave.replace(/[^a-zA-Z0-9]/g, '_')}`;
                            return (
                                <React.Fragment key={c.clave}>
                                    {encabezado && (
                                        <li className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground first:mt-0" aria-hidden="true">
                                            {pasoGrupo ? `${codigoFormulario(pasoGrupo.codigo)} · ${pasoGrupo.nombre}` : c.codigo}
                                        </li>
                                    )}
                                    <li className={cn('flex flex-col gap-2 rounded-lg border p-3', f.marcado ? 'border-primary/40 bg-primary/5' : 'border-border bg-card')}>
                                        <div className="flex items-start gap-2.5">
                                            <Checkbox id={idFila} className="mt-0.5" checked={f.marcado} onCheckedChange={(v) => cambiar(c.clave, { marcado: v === true })} aria-label={`Vincular ${c.nombre}`} />
                                            <div className="min-w-0 flex-1">
                                                <label htmlFor={idFila} className="block cursor-pointer text-sm font-medium text-foreground">{c.nombre}</label>
                                                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                                    <span>{c.codigo}</span>
                                                    <span>· {c.proceso}</span>
                                                    {c.ya_vinculado && <Badge variant="outline" className="px-1.5 py-0 text-[10px]">Ya vinculado</Badge>}
                                                </p>
                                            </div>
                                        </div>

                                        {f.marcado && (
                                            <div className="grid grid-cols-1 gap-2 pl-6 sm:grid-cols-2 lg:grid-cols-3">
                                                <div className="flex flex-col gap-1">
                                                    <label htmlFor={`${idFila}-p`} className="text-xs font-medium text-foreground">Paso destino</label>
                                                    {c.destinos.length > 1 ? (
                                                        <SelectNativo id={`${idFila}-p`} className="h-8" value={f.destino} onChange={(e) => cambiar(c.clave, { destino: e.target.value as PasoClave, resultado: '' })}>
                                                            {c.destinos.map((d) => {
                                                                const p = pasos.get(d);
                                                                return <option key={d} value={d}>{p ? `${codigoFormulario(p.codigo)} · ${p.nombre}` : d}</option>;
                                                            })}
                                                        </SelectNativo>
                                                    ) : (
                                                        <p id={`${idFila}-p`} className="flex h-8 items-center text-sm text-foreground">{paso ? `${codigoFormulario(paso.codigo)} · ${paso.nombre}` : f.destino}</p>
                                                    )}
                                                </div>
                                                <div className="flex flex-col gap-1">
                                                    <label htmlFor={`${idFila}-f`} className="text-xs font-medium text-foreground">Fecha del documento <span className="text-destructive">*</span></label>
                                                    <Input
                                                        id={`${idFila}-f`}
                                                        type="date"
                                                        max={hoyISO()}
                                                        value={f.fecha}
                                                        onChange={(e) => cambiar(c.clave, { fecha: e.target.value })}
                                                        className={cn('h-8', c.fecha_origen === 'CARGA' && 'border-warning ring-1 ring-warning/50')}
                                                        aria-describedby={c.fecha_origen === 'CARGA' ? `${idFila}-hint` : undefined}
                                                    />
                                                    {c.fecha_origen === 'CARGA' && (
                                                        <p id={`${idFila}-hint`} className="flex items-start gap-1 text-[11px] text-warning">
                                                            <IconAlertTriangle size={12} className="mt-0.5 shrink-0" />
                                                            Fecha de carga del archivo ({formatFechaISO(c.fecha)}): revise la fecha del formulario.
                                                        </p>
                                                    )}
                                                </div>
                                                {f.destino === 'MON39' && (
                                                    <div className="flex flex-col gap-1">
                                                        <label htmlFor={`${idFila}-r`} className="text-xs font-medium text-foreground">Resultado <span className="text-destructive">*</span></label>
                                                        <SelectNativo id={`${idFila}-r`} className="h-8" value={f.resultado} onChange={(e) => cambiar(c.clave, { resultado: e.target.value as ResultadoMonitoreo | '' })}>
                                                            <option value="">Seleccione…</option>
                                                            <option value="APROBADO">Aprobado</option>
                                                            <option value="REPROBADO">Reprobado</option>
                                                        </SelectNativo>
                                                    </div>
                                                )}
                                                <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3">
                                                    {paso?.persona ? (
                                                        <p className="text-[11px] text-muted-foreground">Formulario de la persona: vale para todas sus competencias.</p>
                                                    ) : (
                                                        <>
                                                            <span className="text-xs font-medium text-foreground" id={`${idFila}-c`}>Competencias <span className="text-destructive">*</span></span>
                                                            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" role="group" aria-labelledby={`${idFila}-c`}>
                                                                {activas.map((k) => {
                                                                    const on = f.competencias.includes(k.id_competencia);
                                                                    return (
                                                                        <button
                                                                            key={k.id_competencia}
                                                                            type="button"
                                                                            aria-pressed={on}
                                                                            onClick={() => alternarCompetencia(c.clave, k.id_competencia)}
                                                                            className={cn(
                                                                                'rounded-full border px-2.5 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                                                                on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-muted-foreground hover:bg-muted',
                                                                            )}
                                                                        >
                                                                            {k.nombre_competencia}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                        {aviso && <p className="pl-6 text-[11px] text-destructive" role="alert">{aviso}</p>}
                                    </li>
                                </React.Fragment>
                            );
                        })}
                    </ul>
                </div>

                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onClose} disabled={guardando}>Cancelar</Button>
                    <Button onClick={vincular} disabled={guardando || marcados.length === 0 || hayProblemas}>
                        {guardando ? <Spinner /> : <IconLink size={14} />}
                        Vincular {marcados.length > 0 ? `${marcados.length} documento(s)` : ''}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
