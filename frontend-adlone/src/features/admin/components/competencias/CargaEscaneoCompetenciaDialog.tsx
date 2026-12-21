import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconCloudUpload, IconScan, IconTrash, IconX, IconAlertTriangle, IconCheck } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useConfirmacion } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import {
    competenciaFlujoService, codigoFormulario, hoyISO, mensajeDeError, mensajesDeCambios,
    type EstadoLoteEscaneo, type Flujo, type FlujoConCambios, type PasoClave, type PropuestaEscaneo, type ResultadoMonitoreo,
} from '../../services/competenciaFlujo.service';
import { SelectNativo, Spinner } from './campos';
import { esArchivoValido } from './constantes';
import { useVisorFlujo } from './useVisorFlujo';
import { quitarEscaneo, refrescarEscaneos, textoAvance } from './escaneosEnCurso';
import { BarraAvance, HojaLeyendo } from './EscaneosSegundoPlano';

const MAX_MB = 100;
const MAX_ARCHIVOS = 30;
const INTERVALO_MS = 1200;

interface Props {
    isOpen: boolean;
    onClose: () => void;
    idMuestreador: number;
    flujo: Flujo | null;
    // Competencia seleccionada en el modal (valor inicial del selector).
    competenciaInicial?: number | null;
    onFlujo: (flujo: FlujoConCambios) => void;
}

interface GrupoEditable {
    id: number;
    codigo: string;
    paso: PasoClave;
    hojas: number[];
    fecha: string;
    // La fecha vino leída de la hoja (se muestra para que la revise).
    fechaLeida: boolean;
    resultado: ResultadoMonitoreo | '';
    // Bloque de la competencia; null en los de la persona (Rhu-09/11/05).
    bloque: number | null;
}

interface BloqueEditable {
    bloque: number;
    tipo: 'CAPACITACION' | 'MONITOREO';
    competencias: number[];
    detectado: string | null;
}

interface HojaSuelta { hoja: number; motivo: string }

const formatTamano = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / (1024 * 1024)).toFixed(1)} MB`);

export const CargaEscaneoCompetenciaDialog: React.FC<Props> = ({ isOpen, onClose, idMuestreador, flujo, competenciaInicial, onFlujo }) => {
    const { showToast } = useToast();
    const { confirmar, dialogo } = useConfirmacion();
    const visor = useVisorFlujo();
    const inputRef = useRef<HTMLInputElement>(null);
    const urlsHoja = useRef<string[]>([]);

    const [idCompetencia, setIdCompetencia] = useState<number | null>(null);
    const [archivos, setArchivos] = useState<File[]>([]);
    const [dragOver, setDragOver] = useState(false);
    const [subida, setSubida] = useState<number | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const [lote, setLote] = useState<EstadoLoteEscaneo | null>(null);
    const [propuesta, setPropuesta] = useState<PropuestaEscaneo | null>(null);
    const [grupos, setGrupos] = useState<GrupoEditable[]>([]);
    const [bloques, setBloques] = useState<BloqueEditable[]>([]);
    const [sueltas, setSueltas] = useState<HojaSuelta[]>([]);
    const [errorTexto, setErrorTexto] = useState<string | null>(null);
    const [confirmando, setConfirmando] = useState(false);
    // Al abrir se busca si este muestreador ya tiene una carga en curso (se cerró la ventana mientras leía).
    const [buscando, setBuscando] = useState(false);
    const [descartando, setDescartando] = useState(false);
    const idGrupo = useRef(1);

    const pasosTodos = useMemo(() => (flujo ? [...flujo.pasos_inicial, ...flujo.pasos_monitoreo] : []), [flujo]);
    const pasoPorClave = useMemo(() => new Map(pasosTodos.map((p) => [p.paso, p])), [pasosTodos]);
    const competencias = useMemo(() => (flujo?.competencias ?? []).filter((c) => c.activo === 'S'), [flujo]);

    const reiniciar = useCallback(() => {
        setArchivos([]); setSubida(null); setToken(null); setLote(null); setPropuesta(null);
        setGrupos([]); setBloques([]); setSueltas([]); setErrorTexto(null); setConfirmando(false);
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        let activo = true;
        reiniciar();
        setIdCompetencia(competenciaInicial ?? null);
        setBuscando(true);
        refrescarEscaneos().then((lista) => {
            if (!activo) return;
            const enCurso = lista.filter((c) => c.id_muestreador === idMuestreador).at(-1);
            if (enCurso) {
                setToken(enCurso.token);
                setLote({ estado: enCurso.estado, total: enCurso.total, leidas: enCurso.leidas, mensaje: enCurso.mensaje, guardados: 0, id_competencia: null, propuesta: null });
            }
        }).finally(() => { if (activo) setBuscando(false); });
        return () => { activo = false; };
        // Solo al abrir.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    useEffect(() => {
        const urls = urlsHoja.current;
        return () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls.length = 0; };
    }, []);

    // Sondeo del avance mientras el servidor lee las hojas.
    useEffect(() => {
        if (!isOpen || !token) return;
        let activo = true;
        let t: ReturnType<typeof setTimeout>;
        const tick = async () => {
            try {
                const e = await competenciaFlujoService.estadoEscaneo(idMuestreador, token);
                if (!activo) return;
                setLote(e);
                if (e.estado === 'LEYENDO') { t = setTimeout(tick, INTERVALO_MS); return; }
                void refrescarEscaneos();
                if (e.id_competencia) setIdCompetencia((actual) => actual ?? e.id_competencia);
                if (e.estado === 'REVISION' && e.propuesta) {
                    setPropuesta(e.propuesta);
                    setGrupos(e.propuesta.grupos.map((g) => ({
                        id: idGrupo.current++, codigo: g.codigo, paso: g.paso, hojas: g.hojas, bloque: g.bloque ?? null,
                        fecha: g.fecha_sugerida ?? '', fechaLeida: !!g.fecha_sugerida, resultado: '',
                    })));
                    setBloques((e.propuesta.bloques ?? []).map((b) => ({
                        bloque: b.bloque, tipo: b.tipo, detectado: b.detectado,
                        competencias: b.competencias_sugeridas.length ? b.competencias_sugeridas : (e.id_competencia ? [e.id_competencia] : []),
                    })));
                    setSueltas(e.propuesta.sinAsignar);
                }
            } catch (err) {
                if (activo) setErrorTexto(await mensajeDeError(err, 'No se pudo consultar el avance de la lectura'));
            }
        };
        t = setTimeout(tick, INTERVALO_MS);
        return () => { activo = false; clearTimeout(t); };
    }, [isOpen, token, idMuestreador]);

    const agregar = (lista: FileList | null) => {
        const todos = Array.from(lista ?? []);
        const validos = todos.filter((f) => esArchivoValido(f) && f.size <= MAX_MB * 1024 * 1024);
        if (validos.length < todos.length) showToast({ type: 'error', message: `Solo se aceptan PDF, JPG o PNG de hasta ${MAX_MB} MB; los demás se omitieron` });
        if (inputRef.current) inputRef.current.value = '';
        setArchivos((prev) => {
            const claves = new Set(prev.map((f) => `${f.name}-${f.size}-${f.lastModified}`));
            const nuevos = validos.filter((f) => !claves.has(`${f.name}-${f.size}-${f.lastModified}`));
            const total = [...prev, ...nuevos];
            if (total.length > MAX_ARCHIVOS) showToast({ type: 'error', message: `Se pueden cargar hasta ${MAX_ARCHIVOS} archivos a la vez` });
            return total.slice(0, MAX_ARCHIVOS);
        });
    };

    const leer = async () => {
        if (archivos.length === 0) return;
        setErrorTexto(null);
        setSubida(0);
        try {
            const r = await competenciaFlujoService.iniciarEscaneo(idMuestreador, archivos, idCompetencia, setSubida);
            setToken(r.token);
            setLote({ estado: 'LEYENDO', total: 0, leidas: 0, mensaje: null, guardados: 0, id_competencia: idCompetencia, propuesta: null });
            // Para seguirla aunque se cierre la ventana.
            void refrescarEscaneos();
        } catch (err) {
            setErrorTexto(await mensajeDeError(err, 'No se pudieron enviar los archivos'));
        } finally {
            setSubida(null);
        }
    };

    const miniatura = (n: number) => propuesta?.hojas.find((h) => h.hoja === n);

    const ampliar = async (n: number) => {
        if (!token) return;
        try {
            const blob = await competenciaFlujoService.hojaEscaneo(idMuestreador, token, n);
            const url = URL.createObjectURL(blob);
            urlsHoja.current.push(url);
            visor.abrirUrls([{ id: n, nombre: `Hoja ${n}`, url, ruta: 'hoja.jpg' }], 0, 'PDF escaneado');
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo abrir la hoja') });
        }
    };

    const alternativas = (codigo: string, paso: PasoClave): PasoClave[] => {
        const mismos = pasosTodos.filter((p) => p.codigo === codigo).map((p) => p.paso);
        return mismos.length > 0 ? mismos : [paso];
    };
    const etiquetaPaso = (clave: PasoClave) => {
        const p = pasoPorClave.get(clave);
        if (!p) return clave;
        const extra = clave === 'RHU06P' ? ' (práctica)' : clave === 'RHU06S' ? ' (supervisión)' : clave === 'MON35' ? ' (monitoreo)' : clave === 'RHU35' ? ' (primer año)' : '';
        return `${codigoFormulario(p.codigo)}${extra}`;
    };

    const cambiarGrupo = (id: number, parcial: Partial<GrupoEditable>) => setGrupos((prev) => prev.map((g) => (g.id === id ? { ...g, ...parcial } : g)));

    const quitarGrupo = (id: number) => {
        const g = grupos.find((x) => x.id === id);
        if (!g) return;
        setSueltas((prev) => [...prev, ...g.hojas.map((hoja) => ({ hoja, motivo: 'Quitada de un formulario' }))].sort((a, b) => a.hoja - b.hoja));
        setGrupos((prev) => prev.filter((x) => x.id !== id));
    };

    const asignarSuelta = (hoja: number, valor: string) => {
        if (!valor) return;
        if (valor.startsWith('g:')) {
            const id = Number(valor.slice(2));
            setGrupos((prev) => prev.map((g) => (g.id === id ? { ...g, hojas: [...g.hojas, hoja].sort((a, b) => a - b) } : g)));
        } else {
            const paso = valor.slice(2) as PasoClave;
            const codigo = pasoPorClave.get(paso)?.codigo ?? paso;
            // Uno de la competencia va al último bloque; si no hay ninguno, se abre uno.
            let bloque: number | null = null;
            if (!pasoPorClave.get(paso)?.persona) {
                bloque = bloques.at(-1)?.bloque ?? null;
                if (bloque === null) {
                    bloque = 1;
                    setBloques([{ bloque, tipo: paso.startsWith('MON') ? 'MONITOREO' : 'CAPACITACION', competencias: idCompetencia ? [idCompetencia] : [], detectado: null }]);
                }
            }
            setGrupos((prev) => [...prev, { id: idGrupo.current++, codigo, paso, hojas: [hoja], fecha: '', fechaLeida: false, resultado: '', bloque }]);
        }
        setSueltas((prev) => prev.filter((s) => s.hoja !== hoja));
    };

    const alternarCompetencia = (bloque: number, id: number) => setBloques((prev) => prev.map((b) => (b.bloque !== bloque ? b
        : { ...b, competencias: b.competencias.includes(id) ? b.competencias.filter((x) => x !== id) : [...b.competencias, id] })));

    const errorGrupo = (g: GrupoEditable): string | null => {
        if (!g.fecha) return 'Indique la fecha del formulario.';
        if (g.fecha > hoyISO()) return 'La fecha no puede ser futura.';
        if (g.paso === 'MON39' && !g.resultado) return 'Indique el resultado.';
        return null;
    };
    const gruposPersona = grupos.filter((g) => g.bloque === null);
    const bloquesConGrupos = bloques.filter((b) => grupos.some((g) => g.bloque === b.bloque));
    const bloqueSinCompetencia = bloquesConGrupos.some((b) => b.competencias.length === 0);
    const hayErrores = grupos.some(errorGrupo) || bloqueSinCompetencia;

    const confirmarGuardado = async () => {
        if (!token || grupos.length === 0 || hayErrores) return;
        if (grupos.some((g) => g.paso === 'MON39' && g.resultado === 'REPROBADO')) {
            const ok = await confirmar({
                titulo: 'Registrar Rhu-39 reprobado',
                mensaje: 'Un Rhu-39 reprobado deshabilita la competencia y reinicia el proceso desde el Rhu-09. ¿Desea continuar?',
                textoConfirmar: 'Continuar', peligro: true,
            });
            if (!ok) return;
        }
        setConfirmando(true);
        try {
            const res = await competenciaFlujoService.confirmarEscaneo(idMuestreador, token, grupos.map((g) => ({
                hojas: g.hojas, paso: g.paso, fecha_documento: g.fecha, ...(g.paso === 'MON39' && g.resultado ? { resultado: g.resultado } : {}),
                ...(g.bloque !== null ? { competencias: bloques.find((b) => b.bloque === g.bloque)?.competencias ?? [] } : {}),
            })), idCompetencia);
            quitarEscaneo(token);
            showToast({ type: 'success', message: `${res.guardados} documento(s) guardados desde el PDF escaneado` });
            mensajesDeCambios(res.cambios, res).forEach((m) => showToast({ ...m, duration: 8000 }));
            onFlujo(res);
            onClose();
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudieron guardar los documentos') });
        } finally {
            setConfirmando(false);
        }
    };

    const leyendo = !!token && lote?.estado === 'LEYENDO' && !errorTexto;
    const revision = !!propuesta && lote?.estado === 'REVISION';
    const conError = lote?.estado === 'ERROR' || (!!errorTexto && !!token);
    // Esperando la propuesta de una carga que ya terminó de leerse (se retomó al abrir).
    const trayendo = !!token && lote?.estado === 'REVISION' && !propuesta && !errorTexto;
    const ocupado = subida !== null || confirmando || descartando;

    // Borra la carga en el servidor (las hojas leídas se pierden).
    const descartar = async () => {
        if (!token) return;
        setDescartando(true);
        try {
            await competenciaFlujoService.descartarEscaneo(idMuestreador, token);
        } catch { /* si ya no existía, da lo mismo */ }
        quitarEscaneo(token);
        setDescartando(false);
    };

    // Cerrar mientras lee: sigue en segundo plano. Cerrar la revisión: la carga se descarta (con confirmación).
    const cerrar = async () => {
        if (ocupado) return;
        if (leyendo || trayendo) {
            showToast({ type: 'info', message: 'La lectura sigue en segundo plano. Le avisaremos cuando termine.' });
            onClose();
            return;
        }
        if (revision) {
            const ok = await confirmar({
                titulo: 'Descartar la lectura',
                mensaje: `Se descartarán las ${propuesta!.hojas.length} hoja(s) leídas y no se guardará ningún formulario. ¿Desea cerrar?`,
                textoConfirmar: 'Descartar', peligro: true,
            });
            if (!ok) return;
        }
        if (token) await descartar();
        onClose();
    };

    const cancelarLectura = async () => {
        const ok = await confirmar({
            titulo: 'Cancelar la lectura',
            mensaje: 'Se detiene la lectura y se descartan las hojas. ¿Desea cancelar?',
            textoConfirmar: 'Cancelar lectura', textoCancelar: 'Seguir leyendo', peligro: true,
        });
        if (!ok) return;
        await descartar();
        reiniciar();
    };

    const miniaturaBtn = (n: number) => {
        const m = miniatura(n);
        return (
            <button key={n} type="button" onClick={() => ampliar(n)} className="group relative h-20 w-14 shrink-0 overflow-hidden rounded-md border border-border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Ampliar hoja ${n}`} title={`Hoja ${n}${m?.codigoLeido ? ` · leído: ${m.codigoLeido}` : ''}`}>
                {m ? <img src={m.miniatura} alt="" className="h-full w-full object-cover" /> : null}
                <span className="absolute inset-x-0 bottom-0 bg-foreground/70 text-center text-[10px] font-semibold leading-4 text-background">{n}</span>
            </button>
        );
    };

    const tarjetaGrupo = (g: GrupoEditable) => {
        const err = errorGrupo(g);
        const opciones = alternativas(g.codigo, g.paso);
        return (
            <li key={g.id} className="rounded-lg border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">{codigoFormulario(g.codigo)} <span className="font-normal text-muted-foreground">· {g.hojas.length} hoja(s)</span></p>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={confirmando} onClick={() => quitarGrupo(g.id)} aria-label={`Quitar formulario ${codigoFormulario(g.codigo)}`} title="Quitar este formulario"><IconTrash size={14} /></Button>
                </div>
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1">{g.hojas.map(miniaturaBtn)}</div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`g${g.id}-p`} className="text-xs font-medium text-foreground">Paso</label>
                        {opciones.length > 1 ? (
                            <SelectNativo id={`g${g.id}-p`} className="h-8" value={g.paso} onChange={(e) => cambiarGrupo(g.id, { paso: e.target.value as PasoClave, resultado: '' })} disabled={confirmando}>
                                {opciones.map((o) => <option key={o} value={o}>{etiquetaPaso(o)} · {pasoPorClave.get(o)?.nombre}</option>)}
                            </SelectNativo>
                        ) : <p id={`g${g.id}-p`} className="flex h-8 items-center text-sm">{pasoPorClave.get(g.paso)?.nombre ?? g.paso}</p>}
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`g${g.id}-f`} className="text-xs font-medium text-foreground">Fecha <span className="text-destructive">*</span></label>
                        <Input id={`g${g.id}-f`} type="date" max={hoyISO()} className="h-8" value={g.fecha} onChange={(e) => cambiarGrupo(g.id, { fecha: e.target.value, fechaLeida: false })} disabled={confirmando} aria-describedby={g.fechaLeida ? `g${g.id}-fl` : undefined} />
                        {g.fechaLeida && <p id={`g${g.id}-fl`} className="text-[11px] text-muted-foreground">Leída de la hoja: revísela.</p>}
                    </div>
                    {g.paso === 'MON39' && (
                        <div className="flex flex-col gap-1">
                            <label htmlFor={`g${g.id}-r`} className="text-xs font-medium text-foreground">Resultado <span className="text-destructive">*</span></label>
                            <SelectNativo id={`g${g.id}-r`} className="h-8" value={g.resultado} onChange={(e) => cambiarGrupo(g.id, { resultado: e.target.value as ResultadoMonitoreo | '' })} disabled={confirmando}>
                                <option value="">Seleccione…</option>
                                <option value="APROBADO">Aprobado</option>
                                <option value="REPROBADO">Reprobado</option>
                            </SelectNativo>
                        </div>
                    )}
                </div>
                {err && <p className="mt-1.5 text-[11px] text-destructive" role="alert">{err}</p>}
            </li>
        );
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open) void cerrar(); }}>
            <DialogContent className="flex max-h-[92vh] w-[95vw] max-w-4xl flex-col gap-4 overflow-hidden" showCloseButton={!ocupado}>
                <DialogHeader>
                    <DialogTitle>Adjuntar desde PDF escaneado</DialogTitle>
                    <DialogDescription>El sistema lee cada hoja, la agrupa por formulario y usted confirma la fecha antes de guardar.</DialogDescription>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                    {(buscando || trayendo) && (
                        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground" role="status">
                            <Spinner /> {trayendo ? 'Abriendo la lectura terminada…' : 'Revisando si hay una lectura en curso…'}
                        </div>
                    )}

                    {!token && !buscando && (
                        <div className="flex flex-col gap-4">
                            <div className="flex flex-col gap-1">
                                <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground">
                                    Puede subir el archivo completo de la persona: el sistema separa cada formulario, reconoce a qué
                                    competencia corresponde cada bloque (por el código del procedimiento, p. ej. OI-PoMa-08) y propone
                                    las fechas. Usted lo revisa antes de guardar.
                                </p>
                                <label htmlFor="esc-comp" className="text-sm font-medium text-foreground">Competencia por defecto <span className="font-normal text-muted-foreground">(opcional)</span></label>
                                <SelectNativo id="esc-comp" value={idCompetencia ?? ''} onChange={(e) => setIdCompetencia(e.target.value ? Number(e.target.value) : null)} disabled={ocupado}>
                                    <option value="">Reconocer automáticamente</option>
                                    {competencias.map((c) => <option key={c.id_competencia} value={c.id_competencia}>{c.nombre_competencia}</option>)}
                                </SelectNativo>
                                <p className="text-xs text-muted-foreground">Se usa solo en los bloques donde no se reconozca la competencia. Rhu-09, Rhu-11 y Rhu-05 son de la persona y no la necesitan.</p>
                            </div>

                            <input ref={inputRef} type="file" multiple accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => agregar(e.target.files)} />
                            <div
                                role="button"
                                tabIndex={0}
                                aria-label="Elegir o arrastrar archivos"
                                onClick={() => !ocupado && inputRef.current?.click()}
                                onKeyDown={(e) => { if (!ocupado && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); inputRef.current?.click(); } }}
                                onDragOver={(e) => { e.preventDefault(); if (!ocupado) setDragOver(true); }}
                                onDragLeave={() => setDragOver(false)}
                                onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!ocupado) agregar(e.dataTransfer.files); }}
                                className={cn('flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors', ocupado ? 'cursor-not-allowed opacity-60' : 'cursor-pointer', dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40 hover:bg-muted/40')}
                            >
                                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><IconCloudUpload size={20} /></span>
                                <p className="text-sm font-medium text-foreground">Arrastre los archivos aquí o haga clic para elegirlos</p>
                                <p className="text-xs text-muted-foreground">PDF, JPG o PNG · hasta {MAX_MB} MB cada uno · máximo {MAX_ARCHIVOS} archivos</p>
                            </div>

                            {archivos.length > 0 && (
                                <ul className="flex flex-col gap-1.5">
                                    {archivos.map((f) => (
                                        <li key={`${f.name}-${f.size}-${f.lastModified}`} className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-sm">
                                            <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                                            <span className="shrink-0 text-xs text-muted-foreground">{formatTamano(f.size)}</span>
                                            <Button variant="ghost" size="icon" className="h-7 w-7" disabled={ocupado} onClick={() => setArchivos((prev) => prev.filter((x) => x !== f))} aria-label={`Quitar ${f.name}`}><IconX size={14} /></Button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {subida !== null && (
                                <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={subida} aria-valuemin={0} aria-valuemax={100} aria-label="Envío de archivos">
                                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${subida}%` }} />
                                </div>
                            )}
                            {errorTexto && <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{errorTexto}</p>}
                        </div>
                    )}

                    {leyendo && (
                        <div className="flex flex-col items-center gap-4 py-10 text-center" role="status" aria-live="polite">
                            <div className="relative flex items-end gap-1.5" aria-hidden="true">
                                <HojaLeyendo className="h-14 w-11 -rotate-6 opacity-50" />
                                <HojaLeyendo className="z-10 h-20 w-16" />
                                <HojaLeyendo className="h-14 w-11 rotate-6 opacity-50" />
                            </div>
                            <div className="flex flex-col items-center gap-2">
                                <p className="shimmer text-sm font-semibold">{lote ? textoAvance(lote) : 'Preparando las hojas…'}</p>
                                <BarraAvance leidas={lote?.leidas ?? 0} total={lote?.total ?? 0} className="w-64 max-w-full" />
                                {lote?.mensaje && <p className="text-xs text-muted-foreground">{lote.mensaje}</p>}
                            </div>
                            <p className="max-w-sm rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                                Puede cerrar esta ventana y seguir trabajando: la lectura continúa en segundo plano y le avisaremos
                                cuando esté lista para revisar.
                            </p>
                        </div>
                    )}

                    {conError && (
                        <div className="flex flex-col items-center gap-3 py-10 text-center" role="alert">
                            <IconAlertTriangle size={28} className="text-destructive" />
                            <p className="max-w-md text-sm text-foreground">{errorTexto || lote?.mensaje || 'No se pudo leer el PDF escaneado.'}</p>
                            <Button variant="outline" size="sm" disabled={descartando} onClick={async () => { await descartar(); reiniciar(); }}>Intentar de nuevo</Button>
                        </div>
                    )}

                    {revision && (
                        <div className="flex flex-col gap-4">
                            <p className="text-sm text-muted-foreground">
                                Se leyeron {propuesta!.hojas.length} hoja(s). Revise cada formulario, indique su fecha y confirme. Haga clic en una hoja para ampliarla.
                            </p>
                            {grupos.length === 0 && <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">No hay formularios para guardar.</p>}

                            {gruposPersona.length > 0 && (
                                <section aria-label="Documentos de la persona" className="flex flex-col gap-2">
                                    <div>
                                        <p className="text-sm font-semibold text-foreground">Documentos de la persona</p>
                                        <p className="text-xs text-muted-foreground">Se guardan una vez y valen para todas sus competencias.</p>
                                    </div>
                                    <ul className="flex flex-col gap-3">{gruposPersona.map(tarjetaGrupo)}</ul>
                                </section>
                            )}

                            {bloquesConGrupos.map((b) => (
                                <section key={b.bloque} aria-label={`Bloque ${b.bloque}`} className="flex flex-col gap-2 rounded-xl border border-border bg-muted/30 p-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-sm font-semibold text-foreground">
                                            {b.tipo === 'MONITOREO' ? 'Monitoreo anual' : 'Capacitación'} · bloque {b.bloque}
                                        </p>
                                        {b.detectado
                                            ? <span className="rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">Reconocido en las hojas: {b.detectado}</span>
                                            : <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">No se reconoció la competencia: elíjala</span>}
                                    </div>
                                    <div className="flex flex-col gap-1">
                                        <p className="text-xs font-medium text-foreground">Competencia(s) <span className="text-destructive">*</span></p>
                                        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Competencias del bloque ${b.bloque}`}>
                                            {competencias.map((c) => {
                                                const activa = b.competencias.includes(c.id_competencia);
                                                return (
                                                    <button
                                                        key={c.id_competencia}
                                                        type="button"
                                                        aria-pressed={activa}
                                                        disabled={confirmando}
                                                        onClick={() => alternarCompetencia(b.bloque, c.id_competencia)}
                                                        className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                                            activa ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground')}
                                                    >
                                                        {c.nombre_competencia}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {b.competencias.length === 0 && <p className="text-[11px] text-destructive" role="alert">Elija al menos una competencia para este bloque.</p>}
                                    </div>
                                    <ul className="flex flex-col gap-3">{grupos.filter((g) => g.bloque === b.bloque).map(tarjetaGrupo)}</ul>
                                </section>
                            ))}
                            {sueltas.length > 0 && (
                                <section aria-label="Hojas sin asignar" className="flex flex-col gap-2">
                                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-warning"><IconAlertTriangle size={13} /> Hojas sin asignar ({sueltas.length})</p>
                                    <ul className="flex flex-col gap-2">
                                        {sueltas.map((s) => (
                                            <li key={s.hoja} className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/5 p-2.5">
                                                {miniaturaBtn(s.hoja)}
                                                <div className="min-w-0 flex-1 basis-40">
                                                    <p className="text-xs text-foreground">{s.motivo}</p>
                                                    <p className="text-[11px] text-muted-foreground">Si no la asigna, se deja fuera.</p>
                                                </div>
                                                <SelectNativo className="h-8 w-full sm:w-56" value="" onChange={(e) => asignarSuelta(s.hoja, e.target.value)} aria-label={`Asignar la hoja ${s.hoja}`} disabled={confirmando}>
                                                    <option value="">Dejar fuera</option>
                                                    {grupos.length > 0 && (
                                                        <optgroup label="Agregar a…">
                                                            {grupos.map((g) => <option key={g.id} value={`g:${g.id}`}>{codigoFormulario(g.codigo)} (hojas {g.hojas.join(', ')})</option>)}
                                                        </optgroup>
                                                    )}
                                                    <optgroup label="Formulario nuevo">
                                                        {pasosTodos.map((p) => <option key={p.paso} value={`n:${p.paso}`}>{etiquetaPaso(p.paso)}</option>)}
                                                    </optgroup>
                                                </SelectNativo>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            )}
                        </div>
                    )}
                </div>

                <DialogFooter className="gap-2">
                    {leyendo ? (
                        <>
                            <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={cancelarLectura} disabled={ocupado}>Cancelar lectura</Button>
                            <Button onClick={() => void cerrar()} disabled={ocupado}>Seguir en segundo plano</Button>
                        </>
                    ) : (
                        <Button variant="outline" onClick={() => void cerrar()} disabled={ocupado}>
                            {descartando ? <Spinner /> : null}{revision ? 'Descartar' : 'Cancelar'}
                        </Button>
                    )}
                    {!token && !buscando && (
                        <Button onClick={leer} disabled={archivos.length === 0 || ocupado}>
                            {subida !== null ? <Spinner /> : <IconScan size={14} />}
                            {subida !== null ? `Enviando ${subida}%` : 'Leer documentos'}
                        </Button>
                    )}
                    {revision && (
                        <Button onClick={confirmarGuardado} disabled={confirmando || grupos.length === 0 || hayErrores}>
                            {confirmando ? <Spinner /> : <IconCheck size={14} />} Guardar {grupos.length} formulario(s)
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
            {visor.nodo}
            {dialogo}
        </Dialog>
    );
};
