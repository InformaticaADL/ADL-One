import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    IconCheck, IconDeviceFloppy, IconArrowRight, IconPlayerPause, IconX, IconFileText, IconRotate, IconCalendarRepeat,
    IconUpload, IconFolder, IconDownload, IconEye, IconLock, IconPlus, IconTrash, IconDeviceMobile, IconScan, IconEdit, IconHistory,
    IconFileUpload, IconChevronDown, IconPaperclip, IconUserEdit,
} from '@tabler/icons-react';
import { CargaPorCodigoDialog } from './CargaPorCodigoDialog';
import { CargaEnCurso } from './CargaEnCurso';
import { SubirCompletoDialog } from './SubirCompletoDialog';
import { DatosBasicosDialog } from './DatosBasicosDialog';
import { PageHeader } from '../../../../components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useAuth } from '../../../../contexts/AuthContext';
import { useToast } from '../../../../contexts/ToastContext';
import { firmaUsuarioService } from '../../../../services/firmaUsuario.service';
import { VistaPreviaPdf } from '../VistaPreviaPdf';
import { CampoFirma, type CampoFirmaHandle } from '../CampoFirma';
import { FirmaCelularDialog } from '../FirmaCelularDialog';
import {
    contratacionesService as api, ESTADO_CONTRATACION, type ContratacionDetalle, type DocumentoContratacion,
    type EsquemaFormulario, type CampoEsquema,
} from '../../services/contrataciones.service';
import {
    PASOS_RUTA, NOMBRE_RHU, TOTAL_PASOS, PASO_EVALUACION, PASO_MONITOREO, PASO_TP, codigoFicha, formulariosDelPaso, pasoSaltado, instanciaDelPaso,
    eligeEvaluacionTp, formulariosRequeridos, type AreaRuta, type CodigoRhu, type PasoRuta, type TipoEvaluacionTp,
} from '../../utils/rutaIngreso';
import { PERMISOS_GC } from '../../utils/permisosGc';
import { BotonRecargar } from '@/components/common/BotonRecargar';
import { SeccionRecargable } from '@/components/common/SeccionRecargable';
import { useRecargaSeccion } from '@/components/common/useRecargaSeccion';

// Un proceso de contratación: arriba el resumen (fase y avance); luego «Qué sigue» con los formularios del paso en que va
// (o, si ya trabajaba en ADL, sus documentos por cargar) y la ruta completa plegada por paso. Cada formulario se llena en
// una ventana amplia y su PDF se ve solo con «Ver documento». Al completar un paso, sigue el próximo.
// Un mismo formulario puede ir en dos pasos (ej. Rhu-35 en supervisión y en monitoreo), por eso se elige por paso y código.

type Datos = Record<string, unknown>;
type Seleccion = { paso: number; codigo: string };
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const hoyYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const ABIERTOS = ['EN_CURSO', 'PAUSADO', 'EN_MONITOREO'];
const FASES = ['Selección', 'Ingreso', 'Capacitación', 'Competencia'] as const;
const fechaCorta = (s: string | null | undefined) => (s ? `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}` : '');
/** Qué le pasó al proceso al completar `cod` (para el aviso): de `antes` a `d`. */
const mensajeAvance = (antes: ContratacionDetalle, d: ContratacionDetalle, cod: string) => {
    if (d.estado === antes.estado && d.paso_actual === antes.paso_actual && d.ronda === antes.ronda && d.ciclo === antes.ciclo) return `${codigoFicha(cod as CodigoRhu)} completo`;
    if (d.ronda > antes.ronda && d.paso_actual === 6) return 'No aprueba: vuelve a la capacitación (paso 6) en una ronda nueva';
    if (d.ronda > antes.ronda && d.paso_actual === 4) return 'Monitoreo no cumple: vuelve a detección de necesidades (paso 4)';
    if (d.estado === 'EN_MONITOREO' && antes.estado !== 'EN_MONITOREO') return 'Competencia entregada: el proceso pasa a monitoreo anual';
    if (d.ciclo > antes.ciclo) return `Monitoreo del año ${antes.ciclo} cerrado: sigue el año ${d.ciclo}`;
    if (ABIERTOS.includes(d.estado) && d.estado !== 'PAUSADO') return `Paso ${antes.paso_actual} completo: sigue el paso ${d.paso_actual}`;
    return `Proceso ${ESTADO_CONTRATACION[d.estado].texto.toLowerCase()}`;
};
// Paso 7: qué evaluación se hace.
const OPCIONES_TP: { tipo: TipoEvaluacionTp; texto: string }[] = [
    { tipo: 'TEORICA', texto: 'Teórica' }, { tipo: 'PRACTICA', texto: 'Práctica' }, { tipo: 'AMBAS', texto: 'Ambas' },
];
const tamanoLegible = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
/** «ronda 2» o «año 1» según el paso (los pasos 1 a 3 no se repiten). */
const etiquetaInstancia = (paso: number, instancia: number) => (paso === PASO_MONITOREO ? `año ${instancia}` : paso >= 4 ? `ronda ${instancia}` : '');

/** Documentos firmados de un formulario del paso: lista (la versión más nueva arriba), ver y subir otro. */
/**
 * Escanear el documento firmado con el celular: QR → el celular toma una foto por hoja → llega como un PDF.
 * Mientras está abierto pregunta cada 2 s si ya llegó; al llegar avisa con la lista de documentos actualizada.
 */
const EscanearCelularDialog: React.FC<{
    abierto: boolean; idContratacion: number; paso: number; codigo: string; titulo: string;
    onCerrar: () => void; onListo: (docs: DocumentoContratacion[], paginas: number) => void;
}> = ({ abierto, idContratacion, paso, codigo, titulo, onCerrar, onListo }) => {
    // Se monta solo mientras está abierto (cada apertura parte de cero).
    const [sesion, setSesion] = useState<{ token: string; url: string; qr: string } | null>(null);
    const [estadoSesion, setEstadoSesion] = useState<'PENDIENTE' | 'SUBIENDO' | 'VENCIDO' | 'ERROR'>('PENDIENTE');
    const [intento, setIntento] = useState(0);
    /** El último envío se rechazó (las hojas no traen el código de este formulario). */
    const [rechazo, setRechazo] = useState<string | null>(null);
    const listoRef = useRef(onListo);
    useEffect(() => { listoRef.current = onListo; }, [onListo]);
    // Sin sesión todavía: preparando el código (o error al prepararlo).
    const estado = sesion ? estadoSesion : estadoSesion === 'ERROR' ? 'ERROR' : 'CARGANDO';
    const otroCodigo = () => { setSesion(null); setEstadoSesion('PENDIENTE'); setIntento((n) => n + 1); };

    // Al abrir (o al pedir otro código) se crea la sesión.
    useEffect(() => {
        if (!abierto) return;
        let vigente = true;
        api.escaneo(idContratacion, paso, codigo, titulo)
            .then((s) => { if (vigente) { setSesion(s); setEstadoSesion('PENDIENTE'); } })
            .catch(() => { if (vigente) setEstadoSesion('ERROR'); });
        return () => { vigente = false; };
    }, [abierto, idContratacion, paso, codigo, titulo, intento]);

    // Mientras espera, pregunta si el celular ya envió el documento.
    useEffect(() => {
        if (!abierto || !sesion) return;
        const t = setInterval(async () => {
            try {
                const r = await api.estadoEscaneo(sesion.token);
                if (r.estado === 'LISTO' && r.documentos) { clearInterval(t); listoRef.current(r.documentos, r.paginas ?? 0); }
                else if (r.estado === 'VENCIDO') { clearInterval(t); setEstadoSesion('VENCIDO'); }
                else {
                    setEstadoSesion(r.estado === 'SUBIENDO' ? 'SUBIENDO' : 'PENDIENTE');
                    setRechazo(r.estado === 'SUBIENDO' ? null : r.mensaje ?? null);
                }
            } catch { /* se reintenta en el próximo ciclo */ }
        }, 2000);
        return () => clearInterval(t);
    }, [abierto, sesion]);

    return (
        <Dialog open={abierto} onOpenChange={(o) => { if (!o) onCerrar(); }}>
            <DialogContent className="shadcn-scope sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Escanear con el celular</DialogTitle>
                    <DialogDescription>{codigoFicha(codigo as CodigoRhu)} · paso {paso}. Escanee el código con la cámara del celular.</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col items-center gap-3">
                    {estado === 'CARGANDO' && <p className="py-10 text-sm text-muted-foreground">Preparando el código…</p>}
                    {estado === 'ERROR' && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm">No se pudo preparar el escaneo. Intente de nuevo.</p>}
                    {estado === 'VENCIDO' && (
                        <>
                            <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">El código venció (dura 20 minutos).</p>
                            <Button variant="outline" onClick={otroCodigo}>Generar otro código</Button>
                        </>
                    )}
                    {(estado === 'PENDIENTE' || estado === 'SUBIENDO') && sesion && (
                        <>
                            <img src={sesion.qr} alt="Código QR para escanear con el celular" className="h-56 w-56 rounded-md border border-border bg-white p-2" />
                            <ol className="w-full list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                                <li>Escanee el código; el celular debe estar en la misma red Wi-Fi.</li>
                                <li>Toque <b>Escanear hoja</b> y fotografíe cada hoja (una o varias).</li>
                                <li>Toque <b>Enviar</b>: llega aquí como un solo PDF, en la carpeta del proceso.</li>
                            </ol>
                            <p className="w-full text-[11px] text-muted-foreground">
                                Solo se acepta el formulario <b>OI-FoGe/{codigo}</b>: el código impreso en el encabezado debe verse en la foto.
                            </p>
                            {rechazo && <p className="w-full rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{rechazo}</p>}
                            <p className={cn('flex items-center gap-2 text-sm', estado === 'SUBIENDO' ? 'text-primary' : 'text-muted-foreground')}>
                                <span className="h-2 w-2 animate-pulse rounded-full bg-current" />
                                {estado === 'SUBIENDO' ? 'Recibiendo las hojas…' : 'Esperando el documento desde el celular…'}
                            </p>
                            <p className="w-full break-all text-center text-[10px] text-muted-foreground">{sesion.url}</p>
                        </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
};

const DocumentosFormulario: React.FC<{
    docs: DocumentoContratacion[] | null; error: string | null; paso: number; codigo: string;
    puedeSubir: boolean; subiendo: boolean; verId: number | null;
    onSubir: (f: File) => void; onVer: (d: DocumentoContratacion) => void; onEscanear: () => void;
    /** Elimina un documento (subido o escaneado por error); se pide confirmación antes. */
    onEliminar: (d: DocumentoContratacion) => Promise<void>;
}> = ({ docs, error, paso, codigo, puedeSubir, subiendo, verId, onSubir, onVer, onEscanear, onEliminar }) => {
    const input = useRef<HTMLInputElement>(null);
    const [porEliminar, setPorEliminar] = useState<DocumentoContratacion | null>(null);
    const [eliminando, setEliminando] = useState(false);
    const confirmarEliminar = async () => {
        if (!porEliminar) return;
        setEliminando(true);
        try {
            await onEliminar(porEliminar);
            setPorEliminar(null);
        } catch {
            /* el aviso de error ya lo muestra onEliminar; la confirmación queda abierta para reintentar */
        } finally {
            setEliminando(false);
        }
    };
    const lista = (docs ?? []).filter((d) => d.paso === paso && d.codigo === codigo)
        .sort((a, b) => b.instancia - a.instancia || b.version - a.version);
    return (
        <Seccion titulo="Documento firmado">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
                Suba el formulario firmado (PDF o foto del papel). Queda en la carpeta de este proceso, en el paso {paso}; si lo sube de nuevo, se guarda como versión nueva y la anterior queda de historial.
            </p>
            {error && <p className="rounded-md bg-warning/10 px-2 py-1.5 text-xs">{error}</p>}
            {lista.length > 0 && (
                <ul className="divide-y divide-border rounded-md border border-border">
                    {lista.map((d) => (
                        <li key={d.id_documento} className={cn('flex items-center gap-2 px-2.5 py-2 text-xs', d.id_documento === verId && 'bg-primary/5')}>
                            <IconFileText size={15} className="shrink-0 text-primary" />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{d.archivo}{etiquetaInstancia(d.paso, d.instancia) && <span className="font-normal text-muted-foreground"> · {etiquetaInstancia(d.paso, d.instancia)}</span>}</span>
                                <span className="block text-muted-foreground">{fechaCorta(d.fecha_subida)}{d.subido_por ? ` · ${d.subido_por}` : ''} · {tamanoLegible(d.tamano)}</span>
                            </span>
                            <Button size="sm" variant={d.id_documento === verId ? 'default' : 'outline'} onClick={() => onVer(d)}><IconEye size={14} /> Ver</Button>
                            {puedeSubir && (
                                <Button size="sm" variant="outline" className="px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    disabled={subiendo} onClick={() => setPorEliminar(d)} title="Eliminar este documento" aria-label={`Eliminar ${d.archivo}`}>
                                    <IconTrash size={14} />
                                </Button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            <Dialog open={!!porEliminar} onOpenChange={(o) => { if (!o && !eliminando) setPorEliminar(null); }}>
                <DialogContent className="shadcn-scope sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>¿Eliminar el documento?</DialogTitle>
                        <DialogDescription>
                            Se elimina <b>{porEliminar?.archivo}</b> de la carpeta del proceso y no se puede recuperar. Después puede volver a subirlo o escanearlo. El formulario llenado en ADL One no cambia.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" disabled={eliminando} onClick={() => setPorEliminar(null)}>Cancelar</Button>
                        <Button variant="destructive" disabled={eliminando} onClick={confirmarEliminar}>
                            <IconTrash size={14} /> {eliminando ? 'Eliminando…' : 'Eliminar'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
            {!error && docs !== null && lista.length === 0 && <p className="text-xs text-muted-foreground">Todavía no hay documento subido para este formulario.</p>}
            {puedeSubir && !error && (
                <>
                    <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onSubir(f); }} />
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" disabled={subiendo} onClick={() => input.current?.click()}>
                            <IconUpload size={14} /> {subiendo ? 'Subiendo…' : lista.length ? 'Subir versión nueva' : 'Subir documento firmado'}
                        </Button>
                        <Button variant="outline" size="sm" disabled={subiendo} onClick={onEscanear}>
                            <IconScan size={14} /> Escanear con el celular
                        </Button>
                    </div>
                </>
            )}
        </Seccion>
    );
};


const Opcion: React.FC<{ activa: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }> = ({ activa, onClick, children, disabled }) => (
    <button type="button" disabled={disabled} onClick={onClick}
        className={cn('rounded-md border px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed',
            activa ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted')}>
        {children}
    </button>
);
/** ¿El valor de un campo está vacío (falta por llenar)? Texto vacío, nulo o lista sin elementos. */
const vac = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
/** Clase para resaltar en ámbar un campo vacío (`!` para ganarle al borde propio del input). */
const CLASE_VACIO = '!border-2 !border-amber-400 !bg-amber-50 dark:!border-amber-500/70 dark:!bg-amber-500/10';
/** Marca «por llenar» junto a la etiqueta de un campo vacío. */
const PorLlenar: React.FC = () => (
    <span className="ml-1 rounded bg-amber-100 px-1 text-[9px] font-semibold uppercase text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">por llenar</span>
);

// Campo de formulario. Con `vacio`, se marca «por llenar» y se resaltan en ámbar el borde y el fondo del campo.
const Campo: React.FC<{ label: React.ReactNode; children: React.ReactNode; className?: string; vacio?: boolean }> = ({ label, children, className, vacio }) => (
    <label className={cn('flex flex-col gap-1 text-xs text-muted-foreground', className)}>
        <span className="flex flex-wrap items-center gap-x-1">{label}{vacio && <PorLlenar />}</span>
        <div className={cn(vacio && 'rounded-md [&_input]:!border-2 [&_input]:!border-amber-400 [&_input]:!bg-amber-50 [&_textarea]:!border-2 [&_textarea]:!border-amber-400 [&_textarea]:!bg-amber-50 dark:[&_input]:!border-amber-500/70 dark:[&_input]:!bg-amber-500/10 dark:[&_textarea]:!border-amber-500/70 dark:[&_textarea]:!bg-amber-500/10')}>
            {children}
        </div>
    </label>
);

/** Aviso arriba del formulario con cuántos campos faltan por llenar. */
const ResumenPendientes: React.FC<{ faltan: number; total: number }> = ({ faltan, total }) => (
    faltan > 0
        ? <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            Faltan <b>{faltan}</b> de {total} campos por llenar (marcados en ámbar).
        </p>
        : <p className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-xs font-medium text-foreground">
            <IconCheck size={13} className="mr-1 inline text-success" /> Todos los campos de este formulario están llenos.
        </p>
);
/** Cuántos de las claves `claves` están vacías en `d`. */
const faltanDe = (d: Datos, claves: string[]) => claves.filter((k) => vac(d[k])).length;
const Seccion: React.FC<{ titulo: string; children: React.ReactNode }> = ({ titulo, children }) => (
    <section className="rounded-lg border border-border bg-card">
        <p className="border-b border-border bg-muted/40 px-3 py-2 text-xs font-semibold">{titulo}</p>
        <div className="flex flex-col gap-3 p-3">{children}</div>
    </section>
);

// ── OI-FoGe-Rhu-43 · Evaluación/Entrevista de Candidato (mismas secciones que el formulario) ──────────────────────────
const CUALIDADES: (string | null)[][] = [
    ['Buena Comunicación', 'Ordenado en ideas', 'Tranquilidad'],
    ['Honestidad', 'Dinamismo', 'Proactividad'],
    ['Trabajo en equipo', 'Responsabilidad', 'Probidad'],
    ['Cordialidad', 'Respeto', 'Creatividad'],
    ['Compromiso', 'Puntualidad', 'Orden'],
    ['Trabajo en equipo', 'Disposición horas extras', 'Trabajo bajo presión'],
    ['Interés por aprender', 'Orientado al logro', null],
];

const MAX_ENTREVISTADORES = 4; // el formulario Rhu-43 tiene 4 líneas para entrevistadores
const FormRhu43: React.FC<{ d: Datos; set: (k: string, v: unknown) => void; firmaGuardada: string | null; nombreUsuario: string }> = ({ d, set, firmaGuardada, nombreUsuario }) => {
    const guardados = Array.isArray(d.entrevistadores) ? (d.entrevistadores as string[]) : [];
    // Siempre se muestra al menos una casilla; con el botón «+» se agregan más (hasta 4).
    const entrevistadores = guardados.length ? guardados : [''];
    const cualidades = new Set(Array.isArray(d.cualidades) ? (d.cualidades as string[]) : []);
    const cambiarEntrevistador = (i: number, v: string) => { const l = [...entrevistadores]; l[i] = v; set('entrevistadores', l); };
    const agregarEntrevistador = () => { if (entrevistadores.length < MAX_ENTREVISTADORES) set('entrevistadores', [...entrevistadores, '']); };
    const quitarEntrevistador = (i: number) => { const l = entrevistadores.filter((_, j) => j !== i); set('entrevistadores', l.length ? l : ['']); };
    const toggleCualidad = (k: string) => { const s = new Set(cualidades); if (s.has(k)) s.delete(k); else s.add(k); set('cualidades', [...s]); };
    // Firma con el celular (mismo sistema de QR que Fichas de Equipo y Puesta en Marcha).
    const firmaRef = useRef<CampoFirmaHandle | null>(null);
    const [qrFirma, setQrFirma] = useState(false);
    const CLAVES = ['nombre', 'fecha', 'cargo', 'cv', 'modalidad', 'link', 'observaciones', 'psicologo', 'definicion', 'fecha_cierre', 'responsable_nombre', 'responsable_cargo'];
    const faltan = faltanDe(d, CLAVES) + (entrevistadores.some((x) => x.trim()) ? 0 : 1) + (cualidades.size ? 0 : 1) + (vac(d.firma) ? 1 : 0);
    return (
        <>
            <ResumenPendientes faltan={faltan} total={CLAVES.length + 3} />
            <Seccion titulo="1.- Datos generales">
                <Campo label="Nombre Candidato *" vacio={vac(d.nombre)}><Input value={str(d.nombre)} maxLength={120} onChange={(e) => set('nombre', e.target.value)} /></Campo>
                <div className="grid gap-3 sm:grid-cols-2">
                    <Campo label="Fecha *" vacio={vac(d.fecha)}><Input type="date" value={str(d.fecha)} onChange={(e) => set('fecha', e.target.value)} /></Campo>
                    <Campo label="Cargo al que opta *" vacio={vac(d.cargo)}><Input value={str(d.cargo)} maxLength={80} onChange={(e) => set('cargo', e.target.value)} /></Campo>
                </div>
                <Campo label="Entrevistadores (al menos uno)" vacio={!entrevistadores.some((x) => x.trim())}>
                    <div className="flex flex-col gap-2">
                        {entrevistadores.map((valor, i) => (
                            <div key={i} className="flex items-center gap-2">
                                <Input value={valor} maxLength={70} placeholder={`Entrevistador ${i + 1}`}
                                    className={cn('flex-1', !valor.trim() && CLASE_VACIO)} onChange={(e) => cambiarEntrevistador(i, e.target.value)} />
                                {entrevistadores.length > 1 && (
                                    <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:text-destructive"
                                        title="Quitar este entrevistador" onClick={() => quitarEntrevistador(i)}><IconTrash size={15} /></Button>
                                )}
                            </div>
                        ))}
                        {entrevistadores.length < MAX_ENTREVISTADORES && (
                            <Button type="button" variant="outline" size="sm" className="self-start" onClick={agregarEntrevistador}>
                                <IconPlus size={14} /> Agregar entrevistador
                            </Button>
                        )}
                    </div>
                </Campo>
            </Seccion>
            <Seccion titulo="2.- Específicos entrevista">
                <Campo label="Obtención de CV" vacio={vac(d.cv)}>
                    <div className="flex flex-wrap gap-2">
                        {[['INTERNET', 'Internet'], ['CONTACTO', 'Contacto'], ['PERSONAL', 'Personal']].map(([v, t]) => <Opcion key={v} activa={d.cv === v} onClick={() => set('cv', d.cv === v ? '' : v)}>{t}</Opcion>)}
                    </div>
                </Campo>
                <Campo label="Entrevista" vacio={vac(d.modalidad)}>
                    <div className="flex flex-wrap gap-2">
                        {[['PRESENCIAL', 'Presencial'], ['VIRTUAL', 'Virtual'], ['TELEFONICA', 'Telefónica']].map(([v, t]) => <Opcion key={v} activa={d.modalidad === v} onClick={() => set('modalidad', d.modalidad === v ? '' : v)}>{t}</Opcion>)}
                    </div>
                </Campo>
                <Campo label="Link de reunión virtual" vacio={vac(d.link)}><Input value={str(d.link)} maxLength={90} onChange={(e) => set('link', e.target.value)} /></Campo>
                <Campo label="Observaciones de la entrevista" vacio={vac(d.observaciones)}><Textarea rows={4} maxLength={900} value={str(d.observaciones)} onChange={(e) => set('observaciones', e.target.value)} /></Campo>
                <p className="text-[11px] text-muted-foreground">Nota del formulario: se debe mantener registro del CV de postulación.</p>
            </Seccion>
            <Seccion titulo="3. Cualidades personales observadas en el candidato">
                <div className="grid gap-1.5 sm:grid-cols-3">
                    {CUALIDADES.flatMap((fila, f) => fila.map((c, col) => (c ? (
                        <label key={`${f}-${col}`} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-xs">
                            <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={cualidades.has(`${f}-${col}`)} onChange={() => toggleCualidad(`${f}-${col}`)} />
                            {c}
                        </label>
                    ) : null)))}
                </div>
            </Seccion>
            <Seccion titulo="4.- Entrevista Sicólogo">
                <Campo label="¿Aplica?" vacio={vac(d.psicologo)}>
                    <div className="flex flex-wrap gap-2">
                        <Opcion activa={d.psicologo === 'APLICA'} onClick={() => set('psicologo', 'APLICA')}>Aplica</Opcion>
                        <Opcion activa={d.psicologo === 'NO_APLICA'} onClick={() => set('psicologo', 'NO_APLICA')}>No aplica</Opcion>
                    </div>
                </Campo>
            </Seccion>
            <Seccion titulo="5.- Definición del proceso *">
                <Campo label="Definición" vacio={vac(d.definicion)}>
                    <div className="flex flex-wrap gap-2">
                        <Opcion activa={d.definicion === 'INICIO'} onClick={() => set('definicion', 'INICIO')}>Inicio proceso de contratación</Opcion>
                        <Opcion activa={d.definicion === 'PAUSA'} onClick={() => set('definicion', 'PAUSA')}>Pausa del proceso de selección</Opcion>
                        <Opcion activa={d.definicion === 'NO_CONTINUA'} onClick={() => set('definicion', 'NO_CONTINUA')}>No continúa proceso</Opcion>
                    </div>
                </Campo>
                <p className="text-[11px] text-muted-foreground">Inicio → pasa a la contratación (paso 2). Pausa → el proceso queda pausado en la entrevista. No continúa → el proceso termina.</p>
                <div className="grid gap-3 sm:grid-cols-3">
                    <Campo label="Fecha de cierre de proceso" vacio={vac(d.fecha_cierre)}><Input type="date" value={str(d.fecha_cierre)} onChange={(e) => set('fecha_cierre', e.target.value)} /></Campo>
                    <Campo label="Responsable de proceso *" vacio={vac(d.responsable_nombre)}><Input value={str(d.responsable_nombre)} maxLength={60} onChange={(e) => set('responsable_nombre', e.target.value)} /></Campo>
                    <Campo label="Cargo" vacio={vac(d.responsable_cargo)}><Input value={str(d.responsable_cargo)} maxLength={50} onChange={(e) => set('responsable_cargo', e.target.value)} /></Campo>
                </div>
                <CampoFirma ref={firmaRef} titulo="Firma responsable de proceso" nombre={str(d.responsable_nombre) || nombreUsuario} guardada={firmaGuardada}
                    usarGuardadaInicial={false} importable={false}
                    onChange={(f, usar) => set('firma', usar ? firmaGuardada : f)} />
                <Button type="button" variant="outline" size="sm" className="self-start gap-1.5" onClick={() => setQrFirma(true)}>
                    <IconDeviceMobile size={15} /> Firmar con el celular (QR)
                </Button>
                <FirmaCelularDialog
                    open={qrFirma}
                    onClose={() => setQrFirma(false)}
                    titulo="Firma del responsable del proceso"
                    subtitulo={str(d.responsable_nombre) || nombreUsuario}
                    slots={[{ id: 'firma', titulo: 'Firma responsable de proceso', nombre: str(d.responsable_nombre) || nombreUsuario, firmada: false }]}
                    onFirma={(_id, imagen) => { firmaRef.current?.fijar(imagen); setQrFirma(false); }}
                />
            </Seccion>
        </>
    );
};

/**
 * Formulario que todavía no se llena en ADL One: se registra como realizado. Las decisiones del flujo van aquí:
 * el Rhu-06 (paso 9) pide si aprueba y el Rhu-35 del monitoreo (paso 11) la conclusión del año.
 */
const FormRealizado: React.FC<{ codigo: string; paso: number; d: Datos; set: (k: string, v: unknown) => void }> = ({ codigo, paso, d, set }) => {
    const pideAprueba = codigo === 'Rhu-06' && paso === PASO_EVALUACION;
    const pideCumple = codigo === 'Rhu-35' && paso === PASO_MONITOREO;
    const claves = ['fecha', 'observacion', ...(pideAprueba ? ['aprueba'] : []), ...(pideCumple ? ['cumple'] : [])];
    return (
        <Seccion titulo={`${codigoFicha(codigo as CodigoRhu)} · ${NOMBRE_RHU[codigo] ?? codigo}`}>
            <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                Este formulario todavía no se llena en ADL One. A la derecha está su formato: complételo como siempre y registre aquí cuándo se realizó.
            </p>
            <ResumenPendientes faltan={faltanDe(d, claves)} total={claves.length} />
            {pideAprueba && (
                <Campo label="¿Aprueba la evaluación de capacitación? (70 % o más) *" vacio={vac(d.aprueba)}>
                    <div className="flex flex-wrap gap-2">
                        <Opcion activa={d.aprueba === 'SI'} onClick={() => set('aprueba', 'SI')}>Sí, aprueba</Opcion>
                        <Opcion activa={d.aprueba === 'NO'} onClick={() => set('aprueba', 'NO')}>No aprueba: vuelve a capacitación</Opcion>
                    </div>
                </Campo>
            )}
            {pideCumple && (
                <Campo label="Conclusión del monitoreo del año *" vacio={vac(d.cumple)}>
                    <div className="flex flex-wrap gap-2">
                        <Opcion activa={d.cumple === 'SI'} onClick={() => set('cumple', 'SI')}>Cumple</Opcion>
                        <Opcion activa={d.cumple === 'NO'} onClick={() => set('cumple', 'NO')}>No cumple: revisar competencia y reentrenar</Opcion>
                    </div>
                    {d.cumple === 'NO' && (
                        <span className="mt-1 rounded-md bg-warning/10 px-2 py-1 text-[11px] text-foreground">
                            Al cerrar el año, el proceso vuelve a detección de necesidades (paso 4). Registre la revocación que corresponda en el Rhu-04.
                        </span>
                    )}
                </Campo>
            )}
            <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
                <Campo label="Fecha en que se realizó *" vacio={vac(d.fecha)}><Input type="date" value={str(d.fecha)} max={hoyYmd()} onChange={(e) => set('fecha', e.target.value)} /></Campo>
                <Campo label="Observación" vacio={vac(d.observacion)}><Input value={str(d.observacion)} maxLength={300} onChange={(e) => set('observacion', e.target.value)} /></Campo>
            </div>
        </Seccion>
    );
};

// ── Formularios descritos por esquema (formatosRhu/Rhu-XX.json): los mismos campos que el formulario impreso ─────────
type Esquema = EsquemaFormulario;
type CampoE = CampoEsquema;
const objetoDe = (v: unknown): Record<string, string> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, string> : {});
const filasDe = (v: unknown): Record<string, string>[] => (Array.isArray(v) ? v as Record<string, string>[] : []);

/** Cuántos campos faltan y cuántos hay (una tabla cuenta cada fila; una casilla suelta no cuenta). */
const pendientesEsquema = (e: Esquema, d: Datos) => {
    let total = 0, faltan = 0;
    for (const c of e.secciones.flatMap((s) => s.campos)) {
        if (c.tipo === 'marca') continue;
        if (c.tipo === 'tabla') {
            const v = objetoDe(d[c.clave]);
            for (const f of c.filas ?? []) { total++; if (vac(v[f.clave])) faltan++; }
        } else if (c.tipo === 'lista') {
            total++; if (!filasDe(d[c.clave]).some((fila) => Object.values(fila).some((x) => !vac(x)))) faltan++;
        } else {
            total++; if (vac(d[c.clave])) faltan++;
        }
    }
    return { total, faltan };
};

/** Firma de un campo del esquema: dibujarla, usar la registrada o firmar con el celular (QR). */
const FirmaEsquema: React.FC<{ c: CampoE; d: Datos; set: (k: string, v: unknown) => void; firmaGuardada: string | null; nombreUsuario: string; firmasExtra?: boolean }> = ({ c, d, set, firmaGuardada, nombreUsuario, firmasExtra }) => {
    const ref = useRef<CampoFirmaHandle | null>(null);
    const [qr, setQr] = useState(false);
    const nombre = (c.nombreDe ? str(d[c.nombreDe]) : '') || nombreUsuario;
    const titulo = c.etiqueta ?? 'Firma';
    return (
        <div className={cn('flex flex-col gap-2 rounded-md', vac(d[c.clave]) && 'outline outline-2 outline-offset-2 outline-amber-400')}>
            <CampoFirma ref={ref} titulo={titulo} nombre={nombre} guardada={firmaGuardada} usarGuardadaInicial={false} importable={!!firmasExtra} subirImagen={!!firmasExtra}
                onChange={(f, usar) => set(c.clave, usar ? firmaGuardada : f)} />
            <Button type="button" variant="outline" size="sm" className="self-start gap-1.5" onClick={() => setQr(true)}>
                <IconDeviceMobile size={15} /> Firmar con el celular (QR)
            </Button>
            <FirmaCelularDialog open={qr} onClose={() => setQr(false)} titulo={titulo} subtitulo={nombre}
                slots={[{ id: c.clave, titulo, nombre, firmada: false }]}
                onFirma={(_id, imagen) => { ref.current?.fijar(imagen); setQr(false); }} />
        </div>
    );
};

const CampoDeEsquema: React.FC<{ c: CampoE; d: Datos; set: (k: string, v: unknown) => void; firmaGuardada: string | null; nombreUsuario: string; firmasExtra?: boolean }> = ({ c, d, set, firmaGuardada, nombreUsuario, firmasExtra }) => {
    const etiqueta = <>{c.etiqueta ?? c.clave}{c.requerido ? ' *' : ''}{c.confidencial && <Conf />}</>;
    const v = d[c.clave];
    switch (c.tipo) {
        case 'texto': case 'numero':
            return <Campo label={etiqueta} vacio={vac(v)}><Input value={str(v)} maxLength={c.max ?? 200} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} onChange={(e) => set(c.clave, e.target.value)} /></Campo>;
        case 'fecha':
            return <Campo label={etiqueta} vacio={vac(v)}><Input type="date" value={str(v)} onChange={(e) => set(c.clave, e.target.value)} /></Campo>;
        case 'area':
            return <Campo label={etiqueta} vacio={vac(v)}><Textarea rows={3} maxLength={c.max ?? 1200} value={str(v)} onChange={(e) => set(c.clave, e.target.value)} /></Campo>;
        case 'opcion':
            return (
                <Campo label={etiqueta} vacio={vac(v)}>
                    <div className="flex flex-wrap gap-2">
                        {(c.opciones ?? []).map((o) => <Opcion key={o.valor} activa={v === o.valor} onClick={() => set(c.clave, v === o.valor ? '' : o.valor)}>{o.texto}</Opcion>)}
                    </div>
                </Campo>
            );
        case 'marca':
            return (
                <label className="flex items-start gap-2 rounded-md border border-border px-2.5 py-2 text-xs">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]" checked={v === true} onChange={(e) => set(c.clave, e.target.checked)} />
                    <span>{c.etiqueta ?? c.clave}</span>
                </label>
            );
        case 'firma':
            return <FirmaEsquema c={c} d={d} set={set} firmaGuardada={firmaGuardada} nombreUsuario={nombreUsuario} firmasExtra={firmasExtra} />;
        case 'tabla': {
            const valores = objetoDe(v);
            const obs = objetoDe(d[`${c.clave}_obs`]);
            const ops = c.opciones ?? [];
            const fijar = (fila: string, valor: string) => set(c.clave, { ...valores, [fila]: valores[fila] === valor ? '' : valor });
            const todas = (valor: string) => set(c.clave, Object.fromEntries((c.filas ?? []).map((f) => [f.clave, valor])));
            return (
                <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        {c.etiqueta && <span className="font-medium text-foreground">{c.etiqueta}</span>}
                        <span className="ml-auto">Marcar todas:</span>
                        {ops.map((o) => <button key={o.valor} type="button" className="rounded border border-border px-1.5 py-0.5 hover:bg-muted" onClick={() => todas(o.valor)}>{o.texto}</button>)}
                    </div>
                    <ul className="divide-y divide-border rounded-md border border-border">
                        {(c.filas ?? []).map((f) => (
                            <li key={f.clave} className={cn('flex flex-col gap-1.5 px-2.5 py-2', vac(valores[f.clave]) && 'bg-amber-50 dark:bg-amber-500/10')}>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="min-w-0 flex-1 text-xs">{f.texto}{vac(valores[f.clave]) && <PorLlenar />}</span>
                                    <div className="flex flex-wrap gap-1">
                                        {ops.map((o) => (
                                            <button key={o.valor} type="button" onClick={() => fijar(f.clave, o.valor)}
                                                className={cn('min-w-[34px] rounded border px-1.5 py-0.5 text-xs', valores[f.clave] === o.valor ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted')}>
                                                {o.texto}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                {c.conObservacion && (
                                    <Input className="h-7 text-xs" placeholder="Observación (opcional)" maxLength={120} value={obs[f.clave] ?? ''}
                                        onChange={(e) => set(`${c.clave}_obs`, { ...obs, [f.clave]: e.target.value })} />
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            );
        }
        case 'lista': {
            const max = (c.filas ?? []).length || 1;
            const guardadas = filasDe(v);
            // Con etiquetas por fila (temas impresos), las filas son fijas: una por tema, con su nombre.
            const fijas = c.etiquetasFilas?.length ?? 0;
            if (fijas) {
                const cambiarFija = (i: number, col: string, valor: string) => {
                    const l = Array.from({ length: fijas }, (_, j) => ({ ...(guardadas[j] ?? {}) }));
                    l[i] = { ...l[i], [col]: valor };
                    set(c.clave, l);
                };
                const llena = (i: number) => Object.values(guardadas[i] ?? {}).some((x) => !vac(x));
                return (
                    <Campo label={etiqueta} vacio={!guardadas.some((fila) => Object.values(fila).some((x) => !vac(x)))}>
                        <ul className="divide-y divide-border rounded-md border border-border">
                            {c.etiquetasFilas!.map((nombre, i) => (
                                <li key={i} className={cn('flex flex-col gap-1.5 px-2.5 py-2', !llena(i) && 'bg-amber-50 dark:bg-amber-500/10')}>
                                    <span className="text-xs text-foreground">{nombre}</span>
                                    <div className="grid gap-1.5 sm:grid-cols-2">
                                        {(c.columnas ?? []).map((col) => (
                                            <Input key={col.clave} className="h-8 text-xs" type={col.tipo === 'fecha' ? 'date' : 'text'} placeholder={col.etiqueta ?? col.clave}
                                                title={col.etiqueta ?? col.clave} value={guardadas[i]?.[col.clave] ?? ''} onChange={(e) => cambiarFija(i, col.clave, e.target.value)} />
                                        ))}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </Campo>
                );
            }
            const filas = guardadas.length ? guardadas : [{}];
            const cambiar = (i: number, col: string, valor: string) => { const l = [...filas]; l[i] = { ...l[i], [col]: valor }; set(c.clave, l); };
            const quitar = (i: number) => { const l = filas.filter((_, j) => j !== i); set(c.clave, l.length ? l : [{}]); };
            return (
                <Campo label={etiqueta} vacio={!filas.some((fila) => Object.values(fila).some((x) => !vac(x)))}>
                    <div className="flex flex-col gap-2">
                        {filas.map((fila, i) => (
                            <div key={i} className="flex items-start gap-2 rounded-md border border-border p-2">
                                <span className="mt-2 w-5 shrink-0 text-center text-[11px] text-muted-foreground">{i + 1}</span>
                                <div className="grid min-w-0 flex-1 gap-1.5 sm:grid-cols-2">
                                    {(c.columnas ?? []).map((col) => (
                                        <Input key={col.clave} className="h-8 text-xs" type={col.tipo === 'fecha' ? 'date' : 'text'} placeholder={col.etiqueta ?? col.clave}
                                            value={fila[col.clave] ?? ''} onChange={(e) => cambiar(i, col.clave, e.target.value)} />
                                    ))}
                                </div>
                                {filas.length > 1 && (
                                    <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:text-destructive" title="Quitar fila" onClick={() => quitar(i)}>
                                        <IconTrash size={15} />
                                    </Button>
                                )}
                            </div>
                        ))}
                        {filas.length < max && (
                            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => set(c.clave, [...filas, {}])}>
                                <IconPlus size={14} /> Agregar fila
                            </Button>
                        )}
                    </div>
                </Campo>
            );
        }
        default:
            return null;
    }
};

/** Formulario OI-FoGe-Rhu armado desde su esquema. El Rhu-06 (paso 9) y el Rhu-35 (paso 11) piden además la decisión del flujo. */
// `firmasExtra`: las firmas ofrecen además importar la registrada de la persona o una imagen (Competencias).
export const FormEsquema: React.FC<{ esquema: Esquema; paso: number; d: Datos; set: (k: string, v: unknown) => void; firmaGuardada: string | null; nombreUsuario: string; firmasExtra?: boolean }> = ({ esquema, paso, d, set, firmaGuardada, nombreUsuario, firmasExtra }) => {
    const claves = new Set(esquema.secciones.flatMap((s) => s.campos.map((c) => c.clave)));
    const pideAprueba = esquema.codigo === 'Rhu-06' && paso === PASO_EVALUACION && !claves.has('aprueba');
    const pideCumple = esquema.codigo === 'Rhu-35' && paso === PASO_MONITOREO && !claves.has('cumple');
    const { total, faltan } = pendientesEsquema(esquema, d);
    return (
        <>
            <ResumenPendientes faltan={faltan + (pideAprueba && vac(d.aprueba) ? 1 : 0) + (pideCumple && vac(d.cumple) ? 1 : 0)} total={total + (pideAprueba ? 1 : 0) + (pideCumple ? 1 : 0)} />
            {esquema.nota && <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{esquema.nota}</p>}
            {esquema.secciones.map((s, i) => (
                <Seccion key={i} titulo={s.titulo}>
                    {s.nota && <p className="text-[11px] text-muted-foreground">{s.nota}</p>}
                    {s.campos.map((c) => <CampoDeEsquema key={c.clave} c={c} d={d} set={set} firmaGuardada={firmaGuardada} nombreUsuario={nombreUsuario} firmasExtra={firmasExtra} />)}
                </Seccion>
            ))}
            {(pideAprueba || pideCumple) && (
                <Seccion titulo="Decisión del proceso">
                    {pideAprueba && (
                        <Campo label="¿Aprueba la evaluación de capacitación? (70 % o más) *" vacio={vac(d.aprueba)}>
                            <div className="flex flex-wrap gap-2">
                                <Opcion activa={d.aprueba === 'SI'} onClick={() => set('aprueba', 'SI')}>Sí, aprueba</Opcion>
                                <Opcion activa={d.aprueba === 'NO'} onClick={() => set('aprueba', 'NO')}>No aprueba: vuelve a capacitación</Opcion>
                            </div>
                        </Campo>
                    )}
                    {pideCumple && (
                        <Campo label="Conclusión del monitoreo del año *" vacio={vac(d.cumple)}>
                            <div className="flex flex-wrap gap-2">
                                <Opcion activa={d.cumple === 'SI'} onClick={() => set('cumple', 'SI')}>Cumple</Opcion>
                                <Opcion activa={d.cumple === 'NO'} onClick={() => set('cumple', 'NO')}>No cumple: revisar competencia y reentrenar</Opcion>
                            </div>
                        </Campo>
                    )}
                </Seccion>
            )}
        </>
    );
};

/** Datos con que parte un formulario con esquema: lo que ya se sabe del proceso, según «prellenar» de cada campo. */
const prellenadoEsquema = (e: Esquema, fuentes: Record<string, string>): Datos => {
    const d: Datos = {};
    for (const c of e.secciones.flatMap((s) => s.campos)) {
        if (c.prellenar && fuentes[c.prellenar]) d[c.clave] = fuentes[c.prellenar];
    }
    return d;
};

/**
 * Campos que se repiten entre formularios del proceso con el mismo significado: se copian del último formulario que ya
 * los tenga. «proceso»: de cualquier paso (la detección de necesidades es una sola). «paso»: solo de formularios del
 * mismo paso y ronda (el relator, el lugar o el cliente de esa capacitación o supervisión; en otro paso pueden ser otros).
 */
const HEREDABLES: Record<string, 'proceso' | 'paso'> = {
    fecha_dnc: 'proceso', detalle_dnc: 'proceso',
    relator: 'paso', lugar: 'paso', cliente: 'paso', codigo_procedimiento: 'paso',
    hora_inicio: 'paso', hora_termino: 'paso', fecha_capacitacion: 'paso',
};

/** Lo que este formulario puede copiar de los formularios ya llenados en el proceso (ver HEREDABLES). */
const heredadoDePasos = (e: Esquema, proc: ContratacionDetalle, paso: number, instancia: number, cod: string): Datos => {
    const d: Datos = {};
    // Del más reciente al más antiguo.
    const otros = proc.formularios.filter((f) => f.codigo !== cod)
        .sort((a, b) => (b.fecha_modificacion ?? '').localeCompare(a.fecha_modificacion ?? ''));
    for (const c of e.secciones.flatMap((s) => s.campos)) {
        const alcance = HEREDABLES[c.clave];
        if (!alcance) continue;
        const f = otros.find((x) => (alcance === 'proceso' || (x.paso === paso && x.instancia === instancia)) && str(x.datos[c.clave]).trim());
        if (f) d[c.clave] = f.datos[c.clave];
    }
    return d;
};

// Campo con marca de «confidencial»: se guarda cifrado en la base.
const Conf: React.FC = () => (
    <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-muted px-1 text-[9px] font-semibold uppercase text-muted-foreground" title="Dato confidencial: se guarda cifrado">
        <IconLock size={9} /> cifrado
    </span>
);
const SI_NO_NA = [['C', 'Cumple'], ['NC', 'No cumple'], ['NA', 'No aplica']] as const;

// ── OI-FoGe-Rhu-02 · Ficha de Contratación (datos del candidato; algunos campos se guardan cifrados) ──────────────────
const CLAVES_RHU02 = ['nombre_completo', 'rut', 'fecha_nacimiento', 'domicilio', 'telefono', 'contacto', 'telefono_contacto',
    'estado_civil', 'hijos', 'titulo', 'banco', 'cuenta', 'afp', 'salud', 'cargo', 'tipo_contrato', 'remuneracion', 'fecha_contrato', 'observaciones'];
const FormRhu02: React.FC<{ d: Datos; set: (k: string, v: unknown) => void }> = ({ d, set }) => (
    <>
        <p className="rounded-md bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
            Algunos campos ya vienen con lo que se sabe del candidato; complete el resto. Los marcados <Conf /> se guardan cifrados en la base. A la derecha se ve la ficha con lo que escribe.
        </p>
        <ResumenPendientes faltan={faltanDe(d, CLAVES_RHU02)} total={CLAVES_RHU02.length} />
        <Seccion titulo="Antecedentes personales">
            <Campo label="Nombre completo" vacio={vac(d.nombre_completo)}><Input value={str(d.nombre_completo)} maxLength={120} onChange={(e) => set('nombre_completo', e.target.value)} /></Campo>
            <div className="grid gap-3 sm:grid-cols-2">
                <Campo label={<>RUT<Conf /></>} vacio={vac(d.rut)}><Input value={str(d.rut)} maxLength={20} onChange={(e) => set('rut', e.target.value)} /></Campo>
                <Campo label={<>Fecha de nacimiento<Conf /></>} vacio={vac(d.fecha_nacimiento)}><Input type="date" value={str(d.fecha_nacimiento)} onChange={(e) => set('fecha_nacimiento', e.target.value)} /></Campo>
            </div>
            <Campo label={<>Domicilio<Conf /></>} vacio={vac(d.domicilio)}><Input value={str(d.domicilio)} maxLength={120} onChange={(e) => set('domicilio', e.target.value)} /></Campo>
            <div className="grid gap-3 sm:grid-cols-3">
                <Campo label={<>Teléfono<Conf /></>} vacio={vac(d.telefono)}><Input value={str(d.telefono)} maxLength={30} onChange={(e) => set('telefono', e.target.value)} /></Campo>
                <Campo label={<>Contacto<Conf /></>} vacio={vac(d.contacto)}><Input value={str(d.contacto)} maxLength={60} onChange={(e) => set('contacto', e.target.value)} /></Campo>
                <Campo label={<>Tel. contacto<Conf /></>} vacio={vac(d.telefono_contacto)}><Input value={str(d.telefono_contacto)} maxLength={30} onChange={(e) => set('telefono_contacto', e.target.value)} /></Campo>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <Campo label="Estado civil" vacio={vac(d.estado_civil)}>
                    <div className="flex flex-wrap gap-2">
                        <Opcion activa={d.estado_civil === 'SOLTERO'} onClick={() => set('estado_civil', d.estado_civil === 'SOLTERO' ? '' : 'SOLTERO')}>Soltero</Opcion>
                        <Opcion activa={d.estado_civil === 'CASADO'} onClick={() => set('estado_civil', d.estado_civil === 'CASADO' ? '' : 'CASADO')}>Casado</Opcion>
                    </div>
                </Campo>
                <Campo label="N° hijos" className="w-24" vacio={vac(d.hijos)}><Input value={str(d.hijos)} maxLength={3} onChange={(e) => set('hijos', e.target.value)} /></Campo>
            </div>
            <Campo label="Título profesional" vacio={vac(d.titulo)}><Input value={str(d.titulo)} maxLength={80} onChange={(e) => set('titulo', e.target.value)} /></Campo>
            <div className="grid gap-3 sm:grid-cols-2">
                <Campo label={<>Banco<Conf /></>} vacio={vac(d.banco)}><Input value={str(d.banco)} maxLength={40} onChange={(e) => set('banco', e.target.value)} /></Campo>
                <Campo label={<>Cuenta N°<Conf /></>} vacio={vac(d.cuenta)}><Input value={str(d.cuenta)} maxLength={30} onChange={(e) => set('cuenta', e.target.value)} /></Campo>
            </div>
        </Seccion>
        <Seccion titulo="Antecedentes previsionales">
            <Campo label={<>AFP<Conf /></>} vacio={vac(d.afp)}><Input value={str(d.afp)} maxLength={40} onChange={(e) => set('afp', e.target.value)} /></Campo>
            <Campo label="Salud" vacio={vac(d.salud)}>
                <div className="flex flex-wrap items-center gap-2">
                    <Opcion activa={d.salud === 'ISAPRE'} onClick={() => set('salud', d.salud === 'ISAPRE' ? '' : 'ISAPRE')}>ISAPRE</Opcion>
                    <Opcion activa={d.salud === 'FONASA'} onClick={() => set('salud', d.salud === 'FONASA' ? '' : 'FONASA')}>FONASA</Opcion>
                    {d.salud === 'ISAPRE' && <Input className="max-w-[200px]" placeholder="¿Cuál ISAPRE?" value={str(d.isapre_nombre)} maxLength={40} onChange={(e) => set('isapre_nombre', e.target.value)} />}
                </div>
            </Campo>
        </Seccion>
        <Seccion titulo="Contratación">
            <Campo label="Cargo" vacio={vac(d.cargo)}><Input value={str(d.cargo)} maxLength={80} onChange={(e) => set('cargo', e.target.value)} /></Campo>
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <Campo label="Tipo de contrato" vacio={vac(d.tipo_contrato)}>
                    <div className="flex flex-wrap gap-2">
                        {[['TEMPORAL', 'Temporal'], ['INDEFINIDO', 'Indefinido'], ['REEMPLAZO', 'Reemplazo'], ['MEDIO_TIEMPO', 'Medio tiempo']].map(([v, t]) => (
                            <Opcion key={v} activa={d.tipo_contrato === v} onClick={() => set('tipo_contrato', d.tipo_contrato === v ? '' : v)}>{t}</Opcion>
                        ))}
                    </div>
                </Campo>
                <Campo label={<>Remuneración<Conf /></>} className="w-40" vacio={vac(d.remuneracion)}><Input value={str(d.remuneracion)} maxLength={30} onChange={(e) => set('remuneracion', e.target.value)} /></Campo>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <Campo label="Fecha de contrato" vacio={vac(d.fecha_contrato)}><Input type="date" value={str(d.fecha_contrato)} onChange={(e) => set('fecha_contrato', e.target.value)} /></Campo>
            </div>
            <Campo label="Observaciones" vacio={vac(d.observaciones)}><Textarea rows={2} maxLength={300} value={str(d.observaciones)} onChange={(e) => set('observaciones', e.target.value)} /></Campo>
        </Seccion>
    </>
);

// ── OI-FoGe-Rhu-14 · Solicitud Inicio Proceso de Contratación ───────────────────────────────────────────────────────
const DOCS_RHU14: [string, string][] = [
    ['cv', 'Curriculum Vitae'], ['titulo', 'Certificado de título / Egreso legalizado'], ['afp', 'Certificado filiación AFP'],
    ['salud', 'Certificado filiación ISAPRE / FONASA'], ['antecedentes', 'Certificado de antecedentes'],
    ['licencia', 'Fotocopia licencia de conducir'], ['hoja_vida', 'Hoja de vida del conductor'],
];
const CLAVES_RHU14 = ['nombre', 'fecha_ingreso', 'cargo', 'remuneracion', 'cuenta_banco', 'tipo_contrato', 'responsable'];
const FormRhu14: React.FC<{ d: Datos; set: (k: string, v: unknown) => void }> = ({ d, set }) => {
    const docs = (d.documentos && typeof d.documentos === 'object' ? d.documentos : {}) as Record<string, string>;
    const setDoc = (k: string, v: string) => set('documentos', { ...docs, [k]: v });
    // Faltan: los campos de información más cada documento sin marcar (C/NC/NA).
    const faltan = faltanDe(d, CLAVES_RHU14) + DOCS_RHU14.filter(([k]) => vac(docs[k])).length;
    return (
        <>
            <p className="rounded-md bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
                El nombre y el cargo vienen del proceso. Los marcados <Conf /> se guardan cifrados.
            </p>
            <ResumenPendientes faltan={faltan} total={CLAVES_RHU14.length + DOCS_RHU14.length} />
            <Seccion titulo="1.- Información del candidato seleccionado">
                <Campo label="Nombre completo" vacio={vac(d.nombre)}><Input value={str(d.nombre)} maxLength={120} onChange={(e) => set('nombre', e.target.value)} /></Campo>
                <div className="grid gap-3 sm:grid-cols-2">
                    <Campo label="Fecha de ingreso" vacio={vac(d.fecha_ingreso)}><Input type="date" value={str(d.fecha_ingreso)} onChange={(e) => set('fecha_ingreso', e.target.value)} /></Campo>
                    <Campo label="Cargo al que ingresa" vacio={vac(d.cargo)}><Input value={str(d.cargo)} maxLength={80} onChange={(e) => set('cargo', e.target.value)} /></Campo>
                    <Campo label={<>Remuneración pactada<Conf /></>} vacio={vac(d.remuneracion)}><Input value={str(d.remuneracion)} maxLength={30} onChange={(e) => set('remuneracion', e.target.value)} /></Campo>
                    <Campo label={<>N° Cuenta / Banco<Conf /></>} vacio={vac(d.cuenta_banco)}><Input value={str(d.cuenta_banco)} maxLength={60} onChange={(e) => set('cuenta_banco', e.target.value)} /></Campo>
                </div>
                <Campo label="Tipo de contrato" vacio={vac(d.tipo_contrato)}><Input value={str(d.tipo_contrato)} maxLength={40} onChange={(e) => set('tipo_contrato', e.target.value)} /></Campo>
            </Seccion>
            <Seccion titulo="2.- Documentos adjuntos a la solicitud">
                <div className="flex flex-col gap-2">
                    {DOCS_RHU14.map(([k, t]) => (
                        <div key={k} className="grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
                            <span className="flex items-center gap-1 text-xs">{t}{vac(docs[k]) && <PorLlenar />}</span>
                            <div className={cn('flex gap-1', vac(docs[k]) && 'rounded-md ring-1 ring-amber-300 dark:ring-amber-500/50')}>
                                {SI_NO_NA.map(([v, titulo]) => (
                                    <button key={v} type="button" title={titulo} onClick={() => setDoc(k, docs[k] === v ? '' : v)}
                                        className={cn('rounded border px-2 py-1 text-[11px]', docs[k] === v ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}>{v}</button>
                                ))}
                            </div>
                            <Input placeholder="Observación" value={docs[`${k}_obs`] ?? ''} maxLength={60} onChange={(e) => setDoc(`${k}_obs`, e.target.value)} />
                        </div>
                    ))}
                </div>
            </Seccion>
            <Seccion titulo="3.- Responsable de la solicitud">
                <Campo label="Nombre, cargo del responsable" vacio={vac(d.responsable)}><Input value={str(d.responsable)} maxLength={90} onChange={(e) => set('responsable', e.target.value)} /></Campo>
            </Seccion>
        </>
    );
};

// ── OI-FoGe-Rhu-01 · Contrato de trabajo (datos del candidato en el texto) ──────────────────────────────────────────
const CLAVES_RHU01 = ['ciudad', 'fecha_contrato', 'nombre', 'nacionalidad', 'fecha_nacimiento', 'rut', 'estado_civil', 'domicilio', 'cargo', 'sueldo'];
const FormRhu01: React.FC<{ d: Datos; set: (k: string, v: unknown) => void }> = ({ d, set }) => (
    <>
        <p className="rounded-md bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
            Rellena los espacios del contrato con los datos del candidato (varios vienen de la ficha Rhu-02). Los marcados <Conf /> se guardan cifrados.
        </p>
        <ResumenPendientes faltan={faltanDe(d, CLAVES_RHU01)} total={CLAVES_RHU01.length} />
        <Seccion titulo="Encabezado del contrato">
            <div className="grid gap-3 sm:grid-cols-2">
                <Campo label="Ciudad" vacio={vac(d.ciudad)}><Input value={str(d.ciudad)} maxLength={40} onChange={(e) => set('ciudad', e.target.value)} /></Campo>
                <Campo label="Fecha del contrato" vacio={vac(d.fecha_contrato)}><Input type="date" value={str(d.fecha_contrato)} onChange={(e) => set('fecha_contrato', e.target.value)} /></Campo>
            </div>
            <Campo label="Nombre del trabajador" vacio={vac(d.nombre)}><Input value={str(d.nombre)} maxLength={120} onChange={(e) => set('nombre', e.target.value)} /></Campo>
            <div className="grid gap-3 sm:grid-cols-3">
                <Campo label="Nacionalidad" vacio={vac(d.nacionalidad)}><Input value={str(d.nacionalidad)} maxLength={30} onChange={(e) => set('nacionalidad', e.target.value)} /></Campo>
                <Campo label={<>Fecha de nacimiento<Conf /></>} vacio={vac(d.fecha_nacimiento)}><Input type="date" value={str(d.fecha_nacimiento)} onChange={(e) => set('fecha_nacimiento', e.target.value)} /></Campo>
                <Campo label={<>RUT<Conf /></>} vacio={vac(d.rut)}><Input value={str(d.rut)} maxLength={20} onChange={(e) => set('rut', e.target.value)} /></Campo>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <Campo label="Estado civil" vacio={vac(d.estado_civil)}><Input value={str(d.estado_civil)} maxLength={30} onChange={(e) => set('estado_civil', e.target.value)} /></Campo>
                <Campo label={<>Domicilio<Conf /></>} vacio={vac(d.domicilio)}><Input value={str(d.domicilio)} maxLength={120} onChange={(e) => set('domicilio', e.target.value)} /></Campo>
            </div>
        </Seccion>
        <Seccion titulo="Cláusulas">
            <Campo label="Cargo (cláusula primera)" vacio={vac(d.cargo)}><Input value={str(d.cargo)} maxLength={80} onChange={(e) => set('cargo', e.target.value)} /></Campo>
            <Campo label={<>Sueldo imponible (cláusula tercera)<Conf /></>} vacio={vac(d.sueldo)}><Input value={str(d.sueldo)} maxLength={30} onChange={(e) => set('sueldo', e.target.value)} /></Campo>
        </Seccion>
    </>
);

/** Datos guardados de la ficha Rhu-02 del proceso (la fuente de los datos del candidato para los otros formularios). */
const datosRhu02 = (proc: ContratacionDetalle): Datos => proc.formularios.find((f) => f.codigo === 'Rhu-02')?.datos ?? {};
const ESTADO_CIVIL_TXT: Record<string, string> = { SOLTERO: 'Soltero', CASADO: 'Casado' };

export const ProcesoContratacion: React.FC<{
    id: number;
    area: AreaRuta;
    onBack: () => void;
    migas: { label: string; onClick?: () => void }[];
}> = ({ id, area, onBack, migas }) => {
    const { user, hasPermission } = useAuth();
    const { showToast } = useToast();
    const [p, setP] = useState<ContratacionDetalle | null>(null);
    const [sel, setSel] = useState<Seleccion | null>(null);
    const [datos, setDatos] = useState<Datos>({});
    const [ocupado, setOcupado] = useState(false);
    const [firmaGuardada, setFirmaGuardada] = useState<string | null>(null);
    // Documentos firmados del proceso (carpeta del proceso) y el que se está viendo a la derecha.
    const [docs, setDocs] = useState<DocumentoContratacion[] | null>(null);
    const [errorDocs, setErrorDocs] = useState<string | null>(null);
    const [subiendo, setSubiendo] = useState(false);
    const [verDoc, setVerDoc] = useState<DocumentoContratacion | null>(null);
    const [verExpediente, setVerExpediente] = useState(false);
    // Documento que se va a eliminar desde el expediente (pide confirmación).
    const [aEliminarExp, setAEliminarExp] = useState<DocumentoContratacion | null>(null);
    const [eliminandoExp, setEliminandoExp] = useState(false);
    // Documentos de un formulario desde su fila de la ruta (Calidad puede eliminarlos desde ahí).
    const [docsFila, setDocsFila] = useState<{ paso: number; codigo: string } | null>(null);
    const [descargando, setDescargando] = useState(false);
    // Escanear el documento firmado con el celular (QR).
    const [escaneando, setEscaneando] = useState(false);
    // Cargar documentos por código (registros previos): varias hojas que se reparten solas en sus formularios.
    const [cargando, setCargando] = useState(false);
    // «Subir documento» de un formulario del paso actual: lo completa con su documento firmado, sin llenarlo.
    const [subirCompleto, setSubirCompleto] = useState<Seleccion | null>(null);
    // Datos básicos (nombre, RUT y correo) en edición.
    const [editandoDatos, setEditandoDatos] = useState(false);
    // Paso 7: guardando la evaluación elegida (teórica, práctica o ambas).
    const [eligiendoTp, setEligiendoTp] = useState(false);
    // El formulario abierto en su ventana, la vista del PDF (a pedido) y los pasos desplegados en la ruta.
    const [editor, setEditor] = useState(false);
    // Registro previo: el formulario de un paso anterior se abrió con «Llenar» (a mano, además de poder subir su documento).
    const [modoPrevio, setModoPrevio] = useState(false);
    const [verPdf, setVerPdf] = useState(false);
    const [pasosAbiertos, setPasosAbiertos] = useState<number[]>([]);
    // Enmienda de un formulario completado (solo Gestión de Calidad): el formulario se vuelve editable y al guardar se
    // pide el motivo, obligatorio.
    const [enmendando, setEnmendando] = useState(false);
    const [confirmarEnmienda, setConfirmarEnmienda] = useState(false);
    const [motivoEnmienda, setMotivoEnmienda] = useState('');
    // Esquemas de los formularios que se llenan campo por campo (formatosRhu). En ref para el prellenado.
    const [formatos, setFormatos] = useState<Record<string, EsquemaFormulario>>({});
    const formatosRef = useRef<Record<string, EsquemaFormulario>>({});

    // Lo guardado de un formulario: en el paso en que va, el de esta ronda/año; en otro paso, su último registro.
    const guardadoDe = useCallback((proc: ContratacionDetalle, paso: number, cod: string) => {
        const delPaso = proc.formularios.filter((f) => f.paso === paso && f.codigo === cod);
        if (paso === proc.paso_actual) return delPaso.find((f) => f.instancia === instanciaDelPaso(proc, paso));
        return delPaso.at(-1);
    }, []);

    // Datos con que parte un formulario: lo guardado, o lo que ya se sabe del proceso.
    const inicial = useCallback((proc: ContratacionDetalle, paso: number, cod: string): Datos => {
        const g = guardadoDe(proc, paso, cod);
        if (g) return g.datos;
        // Prellenado con lo que ya se sabe: del proceso y de la ficha Rhu-02 (fuente de los datos del candidato).
        const m = datosRhu02(proc);
        if (cod === 'Rhu-43') return { nombre: proc.nombre, cargo: proc.cargo, fecha: hoyYmd(), responsable_nombre: user?.name ?? '', entrevistadores: [user?.name ?? ''] };
        if (cod === 'Rhu-02') return { fecha_contrato: hoyYmd(), nombre_completo: proc.nombre, rut: proc.rut ?? '', cargo: proc.cargo };
        if (cod === 'Rhu-14') return {
            fecha_ingreso: hoyYmd(), nombre: str(m.nombre_completo) || proc.nombre, cargo: str(m.cargo) || proc.cargo,
            remuneracion: str(m.remuneracion), cuenta_banco: [str(m.banco), str(m.cuenta)].filter(Boolean).join(' '),
            tipo_contrato: ({ TEMPORAL: 'Temporal', INDEFINIDO: 'Indefinido', REEMPLAZO: 'Reemplazo', MEDIO_TIEMPO: 'Medio Tiempo' } as Record<string, string>)[str(m.tipo_contrato)] ?? '',
            responsable: user?.name ?? '',
        };
        if (cod === 'Rhu-01') return {
            ciudad: 'Puerto Montt', fecha_contrato: str(m.fecha_contrato) || hoyYmd(), nombre: str(m.nombre_completo) || proc.nombre,
            nacionalidad: 'Chilena', fecha_nacimiento: str(m.fecha_nacimiento), rut: str(m.rut) || (proc.rut ?? ''),
            estado_civil: ESTADO_CIVIL_TXT[str(m.estado_civil)] ?? '', domicilio: str(m.domicilio),
            cargo: str(m.cargo) || proc.cargo, sueldo: str(m.remuneracion),
        };
        const esquema = formatosRef.current[cod];
        if (esquema) {
            const r14 = proc.formularios.find((f) => f.codigo === 'Rhu-14')?.datos ?? {};
            return {
                // Primero lo heredado de otros formularios; encima, lo que el esquema pide explícitamente con «prellenar».
                ...heredadoDePasos(esquema, proc, paso, instanciaDelPaso(proc, paso), cod),
                ...prellenadoEsquema(esquema, {
                    nombre: str(m.nombre_completo) || proc.nombre, rut: str(m.rut) || (proc.rut ?? ''), cargo: str(m.cargo) || proc.cargo,
                    hoy: hoyYmd(), usuario: user?.name ?? '', fecha_ingreso: str(r14.fecha_ingreso),
                    titulo: str(m.titulo), area: area?.unidad === 'ma' ? 'Medio Ambiente' : '',
                }),
            };
        }
        return { fecha: hoyYmd() };
    }, [guardadoDe, user?.name, area.unidad]);

    const abrir = useCallback((proc: ContratacionDetalle, paso: number, cod: string | null) => {
        setSel(cod ? { paso, codigo: cod } : null);
        setDatos(cod ? inicial(proc, paso, cod) : {});
        setVerDoc(null);
        setEnmendando(false); // al cambiar de formulario, una enmienda a medio hacer se descarta
    }, [inicial]);

    // Abre el primer formulario del paso actual que falta completar.
    const abrirPendiente = useCallback((proc: ContratacionDetalle) => {
        const cod = proc.pendientes.find((c) => guardadoDe(proc, proc.paso_actual, c)?.estado !== 'COMPLETO') ?? proc.pendientes[0] ?? null;
        abrir(proc, proc.paso_actual, cod);
    }, [abrir, guardadoDe]);

    useEffect(() => {
        let vigente = true;
        // Los esquemas primero: el formulario que se abre se prellena según su esquema.
        Promise.all([api.obtener(id), api.formatos().catch(() => ({} as Record<string, EsquemaFormulario>))])
            .then(([d, f]) => { if (vigente) { formatosRef.current = f; setFormatos(f); setP(d); abrirPendiente(d); } })
            .catch((e) => { showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir el proceso' }); onBack(); });
        firmaUsuarioService.obtener().then((f) => { if (vigente) setFirmaGuardada(f.firma); }).catch(() => undefined);
        api.documentos(id).then((d) => { if (vigente) setDocs(d); })
            .catch((e) => { if (vigente) { setDocs([]); setErrorDocs(mensajeError(e) || 'No se pudieron leer los documentos.'); } });
        return () => { vigente = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    const set = (k: string, v: unknown) => setDatos((prev) => ({ ...prev, [k]: v }));
    // Tras una carga por código: vuelve a leer el proceso (formularios digitales nuevos) y sus documentos, sin cambiar de formulario.
    const recargarProceso = useCallback(() => {
        api.obtener(id).then((d) => { setP(d); if (sel) abrir(d, sel.paso, sel.codigo); }).catch(() => undefined);
        api.documentos(id).then(setDocs).catch(() => undefined);
    }, [id, sel, abrir]);
    // Botón «Actualizar»: el proceso y sus documentos, sin tocar el formulario abierto (puede tener cambios sin guardar).
    const actualizar = useCallback(async () => {
        try {
            const [d, docsNuevos] = await Promise.all([api.obtener(id), api.documentos(id)]);
            setP(d); setDocs(docsNuevos); setErrorDocs(null);
            return true;
        } catch { return false; }
    }, [id]);
    const { recargando, version, recargar } = useRecargaSeccion(actualizar);
    const codigo = sel?.codigo ?? null;
    const guardado = p && sel ? guardadoDe(p, sel.paso, sel.codigo) : undefined;
    const soloLectura = !p || !sel || sel.paso !== p.paso_actual || !ABIERTOS.includes(p.estado) || guardado?.estado === 'COMPLETO';
    // Enmendar: solo Gestión de Calidad, sobre un formulario completado de un proceso no anulado (el servidor lo vuelve a validar).
    const puedeEnmendar = !!p && !!guardado && guardado.estado === 'COMPLETO' && p.estado !== 'ANULADO' && hasPermission(PERMISOS_GC.CONTRAT_ENMENDAR);
    // Mientras se enmienda, el formulario completado se puede editar.
    // Llenando a mano un formulario de un registro previo (no completo todavía): se edita aunque no sea del paso en curso.
    const llenandoPrevio = modoPrevio && !!p && !!sel && p.origen === 'REGISTRO_PREVIO' && p.estado !== 'ANULADO' && guardado?.estado !== 'COMPLETO';
    const bloqueado = soloLectura && !enmendando && !llenandoPrevio;
    const enmiendasDelFormulario = useMemo(() => (p?.enmiendas ?? []).filter((e) => e.id_formulario === guardado?.id_formulario), [p?.enmiendas, guardado?.id_formulario]);
    /** Nombre visible de un campo: su etiqueta en el esquema del formulario, o la clave si no tiene esquema. */
    const etiquetaCampo = useCallback((cod: string, clave: string) => formatos[cod]?.secciones.flatMap((s) => s.campos).find((c) => c.clave === clave)?.etiqueta ?? clave, [formatos]);
    const cambiosEnmienda = useMemo(() => {
        if (!enmendando || !guardado) return [];
        const antes = guardado.datos ?? {};
        return [...new Set([...Object.keys(antes), ...Object.keys(datos)])]
            .filter((k) => JSON.stringify(antes[k] ?? null) !== JSON.stringify(datos[k] ?? null));
    }, [enmendando, guardado, datos]);
    const clavePrevia = useMemo(() => `${codigo}:${JSON.stringify({ ...datos, firma: datos.firma ? String(datos.firma).length : 0 })}`, [codigo, datos]);

    const cancelarEnmienda = () => {
        setEnmendando(false);
        setDatos(guardado?.datos ?? {});
    };
    const guardarEnmienda = async () => {
        if (!p || !guardado) return;
        setOcupado(true);
        try {
            const d = await api.enmendar(p.id_contratacion, guardado.id_formulario, datos, motivoEnmienda.trim());
            setP(d);
            setEnmendando(false);
            setConfirmarEnmienda(false);
            setMotivoEnmienda('');
            showToast({ type: 'success', message: `${codigoFicha(guardado.codigo as CodigoRhu)} enmendado. El motivo quedó registrado en su historial.` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo enmendar el formulario' });
        } finally {
            setOcupado(false);
        }
    };

    const ejecutar = async (accion: 'guardar' | 'completar') => {
        if (!p || !sel) return;
        setOcupado(true);
        if (llenandoPrevio) {
            // Registro previo: se guarda en su paso, sin mover el proceso.
            try {
                const d = await api.llenarPrevio(p.id_contratacion, sel.codigo, sel.paso, datos, accion === 'completar');
                setP(d);
                showToast({ type: 'success', message: accion === 'completar' ? `${codigoFicha(sel.codigo as CodigoRhu)} completo` : 'Borrador guardado' });
                if (accion === 'completar') { setModoPrevio(false); setEditor(false); }
            } catch (e) {
                showToast({ type: 'error', message: mensajeError(e) || 'No se pudo guardar el formulario' });
            } finally {
                setOcupado(false);
            }
            return;
        }
        try {
            const d = accion === 'guardar' ? await api.guardar(p.id_contratacion, sel.codigo, datos) : await api.completar(p.id_contratacion, sel.codigo, datos);
            setP(d);
            if (accion === 'completar') {
                showToast({ type: 'success', message: mensajeAvance(p, d, sel.codigo) });
                abrirPendiente(d);
                setEditor(false);
            } else {
                showToast({ type: 'success', message: 'Borrador guardado' });
            }
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo guardar el formulario' });
        } finally {
            setOcupado(false);
        }
    };

    const eliminarDocumento = async (d: DocumentoContratacion) => {
        if (!p) return;
        try {
            setDocs(await api.eliminarDocumento(p.id_contratacion, d.id_documento));
            // Si era el que se estaba mirando a la derecha, vuelve al formulario.
            setVerDoc((v) => (v?.id_documento === d.id_documento ? null : v));
            showToast({ type: 'success', message: `Documento eliminado: ${d.archivo}` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo eliminar el documento' });
            throw e;
        }
    };

    const subirDocumento = async (archivo: File) => {
        if (!p || !sel) return;
        setSubiendo(true);
        try {
            const lista = await api.subirDocumento(p.id_contratacion, sel.paso, sel.codigo, archivo);
            setDocs(lista);
            // Muestra a la derecha el que se acaba de subir (el de versión más alta de este formulario).
            const nuevo = lista.filter((d) => d.paso === sel.paso && d.codigo === sel.codigo).sort((a, b) => b.id_documento - a.id_documento)[0];
            showToast({ type: 'success', message: `Documento guardado en la carpeta del proceso${nuevo ? `: ${nuevo.archivo}` : ''}` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo subir el documento' });
        } finally {
            setSubiendo(false);
        }
    };

    const descargarExpediente = async () => {
        if (!p) return;
        setDescargando(true);
        try {
            await api.descargarExpediente(p.id_contratacion, `${String(p.id_contratacion).padStart(6, '0')} - ${p.nombre}`);
        } catch {
            showToast({ type: 'error', message: 'No se pudo descargar el expediente' });
        } finally {
            setDescargando(false);
        }
    };

    if (!p) return <div className="p-6 text-sm text-muted-foreground">Cargando…</div>;
    const estado = ESTADO_CONTRATACION[p.estado];
    const terminado = !ABIERTOS.includes(p.estado);
    const enMonitoreo = p.estado === 'EN_MONITOREO';
    // Persona que ya trabajaba (registro previo): sin formularios llenados; sus documentos se cargan desde el papel.
    const previo = p.origen === 'REGISTRO_PREVIO';
    // Carga por código: solo Gestión de Calidad, en cualquier proceso (una hoja por formulario según el código impreso).
    const puedeCargar = p.estado !== 'ANULADO' && hasPermission(PERMISOS_GC.CONTRAT_CARGA);
    const pasoSel = sel ? PASOS_RUTA.find((x) => x.n === sel.paso) : undefined;
    const pasoActual = PASOS_RUTA.find((x) => x.n === p.paso_actual);
    const pasosRuta = PASOS_RUTA.filter((x) => !pasoSaltado(x, area));
    const pasoHecho = (n: number) => n < p.paso_actual || (enMonitoreo && n < PASO_MONITOREO);
    const hechos = pasosRuta.filter((x) => pasoHecho(x.n)).length;
    const avance = enMonitoreo ? 100 : Math.round((hechos / pasosRuta.length) * 100);
    const docsDe = (paso: number, cod: string) => (docs ?? []).filter((d) => d.paso === paso && d.codigo === cod);
    // Formularios que se muestran de un paso. En el paso 7, ya elegida la evaluación, solo los de esa evaluación (más los
    // que ya tengan algo guardado o un documento); un registro previo los ve todos, para cargar sus documentos.
    const formsDelPaso = (x: PasoRuta) => {
        const todos = formulariosDelPaso(x, area);
        if (x.n !== PASO_TP || previo || !eligeEvaluacionTp(area) || !p.evaluacion_tp) return todos;
        const elegidos = formulariosRequeridos(PASO_TP, area, p.evaluacion_tp);
        return todos.filter((c) => elegidos.includes(c) || !!guardadoDe(p, x.n, c) || docsDe(x.n, c).length > 0);
    };
    const formsSel = pasoSel ? formsDelPaso(pasoSel) : [];
    // Formularios de toda la ruta del cargo y cuántos ya tienen su documento (lo principal para un registro previo).
    const formulariosRuta = pasosRuta.flatMap((x) => formulariosDelPaso(x, area).map((c) => ({ paso: x.n, codigo: c })));
    const conDocumento = formulariosRuta.filter((f) => docsDe(f.paso, f.codigo).length > 0).length;
    const abrirFormulario = (paso: number, cod: string) => { abrir(p, paso, cod); setModoPrevio(false); setEditor(true); };
    // Registro previo: llenar a mano un formulario de su ruta (sigue pudiendo subir su documento en la misma ventana).
    const abrirLlenarPrevio = (paso: number, cod: string) => { abrir(p, paso, cod); setVerDoc(null); setModoPrevio(true); setEditor(true); };
    const puedeLlenarPrevio = (paso: number, cod: string) => previo && p.estado !== 'ANULADO' && guardadoDe(p, paso, cod)?.estado !== 'COMPLETO';
    // Un formulario que vino de un escaneo se guarda solo como documento: no tiene ficha digital.
    const esEscaneo = (paso: number, cod: string) => docsDe(paso, cod).some((d) => d.origen === 'CARGA');
    // Ver el documento cargado de un formulario desde su fila (el más reciente), sin abrir la ficha.
    const verDocumentoFila = (paso: number, cod: string) => {
        const ultimo = docsDe(paso, cod).sort((a, b) => b.version - a.version)[0];
        if (!ultimo) return;
        abrir(p, paso, cod);
        setVerDoc(ultimo);
    };
    // Formulario ya completado: si viene de un escaneo, se abre directo el documento original (no hay ficha digital que ver).
    const abrirCompletado = (paso: number, cod: string) => {
        const escaneo = docsDe(paso, cod).filter((d) => d.origen === 'CARGA').sort((a, b) => b.version - a.version)[0];
        if (!escaneo) return abrirFormulario(paso, cod);
        abrir(p, paso, cod);
        setVerDoc(escaneo);
    };
    const alternarPaso = (n: number) => setPasosAbiertos((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n]));

    // Paso 7: el cargo tiene evaluaciones teóricas y prácticas y la base guarda la elección.
    const eligeTp = p.paso_actual === PASO_TP && !terminado && eligeEvaluacionTp(area) && p.evaluacion_tp !== undefined;
    const elegirTp = async (tipo: TipoEvaluacionTp) => {
        if (tipo === p.evaluacion_tp) return;
        setEligiendoTp(true);
        try {
            const d = await api.elegirEvaluacionTp(p.id_contratacion, tipo);
            const texto = OPCIONES_TP.find((o) => o.tipo === tipo)?.texto.toLowerCase();
            showToast({
                type: 'success',
                message: d.paso_actual !== p.paso_actual ? `Evaluación ${texto}: ya está completa, sigue el paso ${d.paso_actual}` : `Evaluación ${texto}: llene sus formularios`,
            });
            setP(d);
            abrirPendiente(d);
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo guardar la evaluación elegida' });
        } finally {
            setEligiendoTp(false);
        }
    };

    // Texto del botón principal según lo que va a pasar.
    const textoCompletar = () => {
        if (codigo === 'Rhu-43' && datos.definicion === 'PAUSA') return <><IconPlayerPause size={15} /> Pausar proceso</>;
        if (codigo === 'Rhu-43' && datos.definicion === 'NO_CONTINUA') return <><IconX size={15} /> Cerrar: no continúa</>;
        if (codigo === 'Rhu-06' && sel?.paso === PASO_EVALUACION && datos.aprueba === 'NO') return <><IconRotate size={15} /> Registrar: vuelve a capacitación</>;
        if (sel?.paso === PASO_MONITOREO) return <><IconCalendarRepeat size={15} /> Registrar monitoreo</>;
        return <><IconArrowRight size={15} /> Completar y seguir</>;
    };

    /** Estado de un formulario, para la etiqueta de su fila. */
    const estadoFormulario = (paso: number, cod: string) => {
        const g = guardadoDe(p, paso, cod);
        if (g?.estado === 'COMPLETO') return { texto: 'Completo', clase: 'bg-success/15 text-success' };
        if (g) return { texto: 'Borrador', clase: 'bg-warning/15 text-warning' };
        if (previo && paso < PASO_MONITOREO) return { texto: docsDe(paso, cod).length ? 'Con documento' : 'Falta documento', clase: docsDe(paso, cod).length ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground' };
        return { texto: 'Por llenar', clase: 'bg-muted text-muted-foreground' };
    };

    /** Una fila de formulario: código, nombre, estado, documentos y el botón para abrirlo. */
    const filaFormulario = (paso: number, cod: string, destacada = false) => {
        const est = estadoFormulario(paso, cod);
        const g = guardadoDe(p, paso, cod);
        const nDocs = docsDe(paso, cod).length;
        // Solo los que se piden ahora (en el paso 7, los de la evaluación elegida).
        const editable = paso === p.paso_actual && ABIERTOS.includes(p.estado) && g?.estado !== 'COMPLETO' && p.pendientes.includes(cod);
        return (
            <li key={`${paso}-${cod}`}
                className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2.5',
                    destacada ? 'border-primary/30' : 'border-border')}>
                <IconFileText size={18} className="shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-snug">{NOMBRE_RHU[cod] ?? cod}</span>
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        {codigoFicha(cod as CodigoRhu)}
                        {nDocs > 0 && <span className="flex items-center gap-0.5"><IconPaperclip size={12} aria-hidden /> {nDocs} {nDocs === 1 ? 'documento' : 'documentos'}</span>}
                    </span>
                </span>
                <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', est.clase)}>{est.texto}</span>
                {/* En pausa solo se puede completar la entrevista (igual que al llenar). */}
                {editable && (p.estado !== 'PAUSADO' || cod === 'Rhu-43') ? (
                    <Button size="sm" variant="outline" onClick={() => setSubirCompleto({ paso, codigo: cod })} className="shrink-0"
                        title="Subir el documento ya llenado y firmado: si trae su código, el formulario queda completo sin llenarlo">
                        <IconUpload size={14} /> Subir documento
                    </Button>
                ) : null}
                {nDocs > 0 && (
                    <Button size="sm" variant="outline" onClick={() => verDocumentoFila(paso, cod)} className="shrink-0" title="Ver el documento cargado">
                        <IconEye size={14} /> Ver documento
                    </Button>
                )}
                {puedeCargar && nDocs > 0 && (
                    <Button size="sm" variant="outline" onClick={() => setDocsFila({ paso, codigo: cod })} className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        title="Ver los documentos de este formulario y eliminar el que sobre">
                        <IconTrash size={14} /> Eliminar documento
                    </Button>
                )}
                {!editable && puedeLlenarPrevio(paso, cod) && (
                    <Button size="sm" onClick={() => abrirLlenarPrevio(paso, cod)} className="shrink-0" title="Llenar este formulario a mano en ADL One">
                        <IconEdit size={14} /> {g ? 'Continuar' : 'Llenar'}
                    </Button>
                )}
                <Button size="sm" variant={editable ? 'default' : 'outline'} onClick={() => (editable ? abrirFormulario(paso, cod) : abrirCompletado(paso, cod))} className="shrink-0">
                    {editable ? <><IconEdit size={14} /> {g ? 'Continuar' : 'Llenar'}</> : previo && !g ? <><IconUpload size={14} /> Documento</> : <><IconEye size={14} /> Abrir</>}
                </Button>
            </li>
        );
    };

    return (
        <div className="shadcn-scope mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
            <PageHeader
                title={p.nombre}
                subtitle={[p.cargo, p.rut].filter(Boolean).join(' · ')}
                onBack={onBack}
                breadcrumbItems={[...migas, { label: p.nombre }]}
                rightSection={<div className="flex items-center gap-2"><BotonRecargar onRecargar={recargar} /><Badge variant={estado.variante}>{estado.texto}</Badge></div>}
            />

            <SeccionRecargable recargando={recargando}><div key={version} className="flex flex-col gap-4 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
            {/* Resumen: en qué fase va y cuánto le falta */}
            <section className="rounded-xl border border-border bg-card p-4">
                <ol className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Fases de la ruta">
                    {FASES.map((f) => {
                        const pasos = pasosRuta.filter((x) => x.fase === f);
                        const lista = pasos.every((x) => pasoHecho(x.n));
                        const actual = !terminado && pasos.some((x) => x.n === p.paso_actual);
                        return (
                            <li key={f} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-xs',
                                actual ? 'border-primary bg-primary/10 font-semibold text-primary'
                                    : lista ? 'border-success/40 bg-success/10' : 'border-border text-muted-foreground')}>
                                <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                                    lista ? 'bg-success text-white' : actual ? 'bg-primary text-white' : 'bg-muted')}>
                                    {lista ? <IconCheck size={12} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                                </span>
                                {f}
                            </li>
                        );
                    })}
                </ol>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={avance} aria-valuemin={0} aria-valuemax={100}>
                    <div className={cn('h-full rounded-full transition-all', terminado ? 'bg-muted-foreground/50' : 'bg-primary')} style={{ width: `${avance}%` }} />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm">
                        {enMonitoreo ? <><b>Competente.</b> Monitoreo anual, año {p.ciclo}</>
                            : terminado ? <>Proceso {estado.texto.toLowerCase()}</>
                                : <>Paso <b>{p.paso_actual}</b> de {TOTAL_PASOS} · {pasoActual?.titulo}</>}
                        {p.ronda > 1 && !enMonitoreo ? ` · ronda ${p.ronda}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => setEditandoDatos(true)} disabled={p.estado === 'ANULADO'}>
                            <IconUserEdit size={15} /> Datos básicos
                        </Button>
                        {puedeCargar && (
                            <Button size="sm" onClick={() => setCargando(true)}><IconFileUpload size={15} /> Cargar documentos</Button>
                        )}
                        <Button variant="outline" size="sm" onClick={() => setVerExpediente(true)}>
                            <IconFolder size={15} /> Expediente{docs?.length ? ` (${docs.length})` : ''}
                        </Button>
                    </div>
                </div>
            </section>

            {/* Faltan datos básicos: los formularios se prellenan con ellos */}
            {p.estado !== 'ANULADO' && (!p.rut || !p.correo) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                    <span>Faltan datos básicos: {[!p.rut && 'RUT', !p.correo && 'correo'].filter(Boolean).join(' y ')}. Los formularios se completan con ellos.</span>
                    <Button size="sm" variant="outline" onClick={() => setEditandoDatos(true)}><IconUserEdit size={14} /> Completar datos</Button>
                </div>
            )}

            {/* Avisos: uno a la vez, en una línea */}
            {terminado && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm">
                    {p.estado === 'NO_CONTINUA' ? 'Terminado en la entrevista: no continúa.' : `Proceso ${estado.texto.toLowerCase()}.`} Sus formularios se pueden revisar en la ruta.
                </p>
            )}
            {p.estado === 'PAUSADO' && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">Pausado en la entrevista. Cuando se defina, cambie la definición en el Rhu-43 y complételo otra vez.</p>}
            {!terminado && !enMonitoreo && p.ronda > 1 && (p.paso_actual >= 4 && p.paso_actual <= 10) && (
                <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">
                    Ronda {p.ronda}: {p.paso_actual >= 6 && !p.formularios.some((f) => f.paso === 4 && f.instancia === p.ronda)
                        ? 'no aprobó la evaluación de capacitación; se vuelve a capacitar y evaluar.'
                        : 'el monitoreo no cumplió; se reentrena desde la detección de necesidades.'}
                </p>
            )}

            {/* Ya contratado: lo principal son sus documentos firmados */}
            {previo && (
                <section className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-xs font-semibold uppercase tracking-wide text-primary">Ya trabaja en ADL</p>
                            <h3 className="text-base font-semibold">Documentos de su ruta: {conDocumento} de {formulariosRuta.length}</h3>
                            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                                Suba sus fichas firmadas: fotos del escáner o del celular, o PDF que ya estén digitales, todas juntas y en cualquier orden.
                                Cada hoja se reconoce por su código y va sola a su formulario; las firmas y huellas pasan a la copia digital.
                            </p>
                        </div>
                        {puedeCargar && <Button onClick={() => setCargando(true)}><IconFileUpload size={16} /> Cargar documentos</Button>}
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-background">
                        <div className="h-full rounded-full bg-success transition-all" style={{ width: `${formulariosRuta.length ? Math.round((conDocumento / formulariosRuta.length) * 100) : 0}%` }} />
                    </div>
                    <div className="mt-2">
                        <CargaEnCurso idContratacion={p.id_contratacion} onTermina={recargarProceso} onAbrir={() => setCargando(true)} onRevision={() => setCargando(true)} />
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">Para un formulario en particular, ábralo en la ruta de abajo y use «Subir documento firmado» o «Escanear con el celular».</p>
                </section>
            )}

            {/* Qué sigue: los formularios del paso en que va */}
            {!terminado && pasoActual && (!previo || enMonitoreo) && (
                <section className="rounded-xl border border-border bg-card p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-primary">Qué sigue</p>
                    <h3 className="text-base font-semibold">Paso {pasoActual.n} · {pasoActual.titulo}</h3>
                    <p className="mb-3 text-sm text-muted-foreground">
                        {pasoActual.bastaUno ? 'Basta uno: capacitación interna (Rhu-05) o externa (Rhu-18).' : pasoActual.detalle}
                    </p>
                    {eligeTp && (
                        <div className="mb-3 rounded-lg border border-border bg-muted/30 p-3">
                            <p className="text-sm font-medium">¿Qué evaluación se va a hacer?</p>
                            <div className="mt-2 grid gap-2 sm:grid-cols-3" role="group" aria-label="Evaluación del paso 7">
                                {OPCIONES_TP.map((o) => {
                                    const elegida = p.evaluacion_tp === o.tipo;
                                    return (
                                        <button key={o.tipo} type="button" onClick={() => elegirTp(o.tipo)} disabled={eligiendoTp} aria-pressed={elegida}
                                            className={cn('rounded-lg border px-3 py-2 text-left transition-colors disabled:opacity-60',
                                                elegida ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-border bg-card hover:bg-muted')}>
                                            <span className="flex items-center gap-1.5 text-sm font-semibold">{elegida && <IconCheck size={14} className="text-primary" />}{o.texto}</span>
                                            <span className="mt-0.5 block text-xs text-muted-foreground">
                                                {formulariosRequeridos(PASO_TP, area, o.tipo).map((c) => NOMBRE_RHU[c] ?? c).join(' · ')}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                            <p className="mt-2 text-xs text-muted-foreground">
                                {p.evaluacion_tp ? 'Se puede cambiar mientras el proceso esté en este paso.' : 'Al elegir, aquí aparecen solo los formularios de esa evaluación.'}
                            </p>
                        </div>
                    )}
                    {!(eligeTp && !p.evaluacion_tp) && (
                        <ul className="m-0 flex list-none flex-col gap-2 p-0">
                            {(p.pendientes.length ? p.pendientes : formulariosDelPaso(pasoActual, area)).map((c) => filaFormulario(pasoActual.n, c, true))}
                        </ul>
                    )}
                </section>
            )}

            {/* La ruta completa, por paso (plegada) */}
            <section className="rounded-xl border border-border bg-card">
                <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">Ruta completa</h3>
                <ol className="m-0 list-none divide-y divide-border p-0">
                    {PASOS_RUTA.map((x) => {
                        const saltado = pasoSaltado(x, area);
                        const forms = formsDelPaso(x);
                        const actual = !terminado && x.n === p.paso_actual;
                        const hecho = !saltado && !actual && pasoHecho(x.n);
                        const abierto = pasosAbiertos.includes(x.n);
                        const completos = forms.filter((c) => guardadoDe(p, x.n, c)?.estado === 'COMPLETO').length;
                        const conDocs = forms.filter((c) => docsDe(x.n, c).length).length;
                        return (
                            <li key={x.n}>
                                <button type="button" disabled={saltado || !forms.length} onClick={() => alternarPaso(x.n)} aria-expanded={abierto}
                                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 disabled:cursor-default disabled:hover:bg-transparent">
                                    <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                                        hecho ? 'bg-success text-white' : actual ? 'bg-primary text-white' : 'bg-muted text-muted-foreground')}>
                                        {hecho ? <IconCheck size={14} /> : x.n}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className={cn('block text-sm font-medium', saltado && 'text-muted-foreground line-through')}>{x.titulo}</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {saltado ? 'No aplica a este cargo: queda en el Rhu-06'
                                                : `${x.fase} · ${forms.length} ${forms.length === 1 ? 'formulario' : 'formularios'}${previo ? ` · ${conDocs} con documento` : ` · ${completos} completo${completos === 1 ? '' : 's'}`}`}
                                        </span>
                                    </span>
                                    {actual && <Badge variant="outline" className="hidden sm:inline-flex">Actual</Badge>}
                                    {!saltado && forms.length > 0 && <IconChevronDown size={16} className={cn('shrink-0 text-muted-foreground transition-transform', abierto && 'rotate-180')} />}
                                </button>
                                {abierto && (
                                    <ul className="m-0 flex list-none flex-col gap-2 px-4 pb-4 pl-4 sm:pl-14">
                                        {forms.map((c) => filaFormulario(x.n, c))}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ol>
            </section>
            </div></SeccionRecargable>

            {/* El formulario, en una ventana amplia (pantalla completa en el celular). El PDF se ve solo si se pide. */}
            <Dialog open={editor && !!sel} onOpenChange={(o) => { if (!o && !ocupado) { setEditor(false); setModoPrevio(false); if (enmendando) cancelarEnmienda(); } }}>
                <DialogContent className="shadcn-scope flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[96vh] sm:max-h-[96vh] sm:w-[96vw] sm:max-w-6xl sm:rounded-xl"
                    onInteractOutside={(e) => e.preventDefault()}>
                    {sel && (
                        <>
                            <DialogHeader className="border-b border-border px-4 py-3 pr-12 text-left sm:px-6">
                                <DialogTitle className="text-base">{NOMBRE_RHU[sel.codigo] ?? sel.codigo}</DialogTitle>
                                <DialogDescription>{codigoFicha(sel.codigo as CodigoRhu)} · paso {sel.paso}, {pasoSel?.titulo}</DialogDescription>
                                <div className="flex flex-wrap items-center gap-2 pt-2">
                                    {formsSel.length > 1 && formsSel.map((c) => {
                                        const st = guardadoDe(p, sel.paso, c)?.estado;
                                        return (
                                            <button key={c} type="button" onClick={() => abrir(p, sel.paso, c)}
                                                className={cn('flex items-center gap-1 rounded-md border px-2 py-1 text-xs', c === codigo ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted')}>
                                                {st === 'COMPLETO' ? <IconCheck size={12} className="text-success" /> : <IconFileText size={12} />} {c}
                                            </button>
                                        );
                                    })}
                                    <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => setVerPdf(true)}>
                                        <IconEye size={14} /> Ver documento
                                    </Button>
                                </div>
                            </DialogHeader>

                            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 sm:px-6">
                                {area.propuestas?.includes(codigo as CodigoRhu) && sel.paso === 8 && (
                                    <p className="text-[11px] text-muted-foreground">Asignación propuesta para este cargo, por confirmar con Calidad.</p>
                                )}
                                {soloLectura && guardado?.estado === 'COMPLETO' && !enmendando && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-success/10 px-3 py-2 text-xs">
                                        <span>
                                            Completado{guardado.fecha_completado ? ` el ${fechaCorta(guardado.fecha_completado)}` : ''}
                                            {guardado.datos?.por_documento ? ' con su documento firmado: los datos están en el documento de abajo' : ''}. Solo lectura.
                                            {enmiendasDelFormulario.length > 0 && <Badge variant="warning" className="ml-2">Enmendado {enmiendasDelFormulario.length === 1 ? '1 vez' : `${enmiendasDelFormulario.length} veces`}</Badge>}
                                        </span>
                                        {puedeEnmendar && (
                                            <Button size="sm" variant="outline" className="h-7 gap-1.5" onClick={() => setEnmendando(true)} title="Corregir un error de este formulario (solo Gestión de Calidad)">
                                                <IconEdit size={14} /> Enmendar
                                            </Button>
                                        )}
                                    </div>
                                )}
                                {llenandoPrevio && sel.paso !== p.paso_actual && (
                                    <p className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs leading-relaxed">
                                        <b>Llenando a mano un formulario del registro previo.</b> Guarde un borrador o complételo: queda en el paso {sel.paso} y el proceso sigue donde está. También puede subir aquí abajo su documento firmado.
                                    </p>
                                )}
                                {enmendando && (
                                    <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-relaxed">
                                        <b>Enmendando un formulario completado.</b> Corrija el dato con error y presione «Guardar enmienda»: se le pedirá el motivo, que queda registrado junto con quién y cuándo lo hizo.
                                    </p>
                                )}
                                {soloLectura && !guardado && sel.paso !== p.paso_actual && !llenandoPrevio && (
                                    <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                                        {previo ? 'Sin datos en ADL One: suba su documento firmado aquí abajo y la copia digital se arma sola.' : 'No se registró en este paso.'}
                                    </p>
                                )}
                                {/* Un registro previo sin datos va directo a su documento; el formulario vacío no aporta. */}
                                {/* Escaneo completado: solo el documento firmado (abajo), sin la ficha digital vacía. */}
                                {(llenandoPrevio || !(previo && !guardado && sel.paso !== p.paso_actual)) && !(guardado?.estado === 'COMPLETO' && esEscaneo(sel.paso, sel.codigo)) && (
                                    <fieldset disabled={bloqueado || ocupado} className="flex flex-col gap-3">
                                        {sel.codigo === 'Rhu-43' ? <FormRhu43 d={datos} set={set} firmaGuardada={firmaGuardada} nombreUsuario={user?.name ?? ''} />
                                            : sel.codigo === 'Rhu-02' ? <FormRhu02 d={datos} set={set} />
                                                : sel.codigo === 'Rhu-14' ? <FormRhu14 d={datos} set={set} />
                                                    : sel.codigo === 'Rhu-01' ? <FormRhu01 d={datos} set={set} />
                                                        : formatos[sel.codigo] ? <FormEsquema esquema={formatos[sel.codigo]} paso={sel.paso} d={datos} set={set} firmaGuardada={firmaGuardada} nombreUsuario={user?.name ?? ''} />
                                                            : <FormRealizado codigo={sel.codigo} paso={sel.paso} d={datos} set={set} />}
                                    </fieldset>
                                )}
                                {/* Fuera del fieldset: el documento firmado se puede subir también con el formulario ya completo. */}
                                <DocumentosFormulario
                                    docs={docs} error={errorDocs} paso={sel.paso} codigo={sel.codigo}
                                    puedeSubir={p.estado !== 'ANULADO' && (sel.paso <= p.paso_actual || !!guardado)}
                                    subiendo={subiendo} verId={verDoc?.id_documento ?? null}
                                    onSubir={subirDocumento} onVer={setVerDoc} onEscanear={() => setEscaneando(true)}
                                    onEliminar={eliminarDocumento}
                                />
                                {enmiendasDelFormulario.length > 0 && (
                                    <Seccion titulo={`Enmiendas (${enmiendasDelFormulario.length})`}>
                                        <ul className="m-0 flex list-none flex-col gap-2 p-0">
                                            {enmiendasDelFormulario.map((e) => (
                                                <li key={e.id_enmienda} className="rounded-md border border-border px-3 py-2 text-xs">
                                                    <span className="flex items-center gap-1.5 text-muted-foreground">
                                                        <IconHistory size={13} /> {fechaCorta(e.fecha_enmienda)} {e.fecha_enmienda.slice(11, 16)}{e.enmendado_por ? ` · ${e.enmendado_por}` : ''}
                                                    </span>
                                                    <span className="mt-1 block leading-relaxed"><b>Motivo:</b> {e.motivo}</span>
                                                    <span className="mt-1 block text-muted-foreground">Campos corregidos: {e.campos.map((c) => etiquetaCampo(e.codigo, c)).join(', ')}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </Seccion>
                                )}
                            </div>

                            {/* Pie fijo con las acciones */}
                            {(!soloLectura || enmendando || llenandoPrevio) && (
                                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background px-4 py-3 sm:px-6">
                                    {enmendando ? (
                                        <>
                                            <span className="mr-auto text-xs text-muted-foreground">
                                                {cambiosEnmienda.length ? `${cambiosEnmienda.length} campo(s) modificado(s)` : 'Todavía no hay cambios'}
                                            </span>
                                            <Button variant="outline" disabled={ocupado} onClick={cancelarEnmienda}><IconX size={15} /> Cancelar</Button>
                                            <Button disabled={ocupado || !cambiosEnmienda.length} onClick={() => setConfirmarEnmienda(true)}><IconEdit size={15} /> Guardar enmienda</Button>
                                        </>
                                    ) : (
                                        <>
                                            <Button variant="outline" disabled={ocupado} onClick={() => ejecutar('guardar')}><IconDeviceFloppy size={15} /> Guardar borrador</Button>
                                            <Button disabled={ocupado} onClick={() => ejecutar('completar')}>{llenandoPrevio ? <><IconCheck size={15} /> Completar formulario</> : textoCompletar()}</Button>
                                        </>
                                    )}
                                </div>
                            )}

                            {escaneando && <EscanearCelularDialog
                                abierto idContratacion={p.id_contratacion} paso={sel.paso} codigo={sel.codigo}
                                titulo={`${codigoFicha(sel.codigo as CodigoRhu)} · ${NOMBRE_RHU[sel.codigo] ?? sel.codigo}`}
                                onCerrar={() => setEscaneando(false)}
                                onListo={(lista, paginas) => {
                                    setEscaneando(false);
                                    setDocs(lista);
                                    showToast({ type: 'success', message: `Documento escaneado guardado (${paginas} ${paginas === 1 ? 'hoja' : 'hojas'})` });
                                }}
                            />}
                            <Dialog open={confirmarEnmienda} onOpenChange={(o) => { if (!o && !ocupado) setConfirmarEnmienda(false); }}>
                                <DialogContent className="shadcn-scope sm:max-w-lg">
                                    <DialogHeader>
                                        <DialogTitle>Enmendar {codigoFicha(sel.codigo as CodigoRhu)}</DialogTitle>
                                        <DialogDescription>El formulario sigue completo. Esta corrección y su motivo quedan registrados en el historial del proceso.</DialogDescription>
                                    </DialogHeader>
                                    <div className="flex flex-col gap-3">
                                        <div className="rounded-md bg-muted/50 px-3 py-2 text-xs">
                                            <b>Campos que se corrigen:</b> {cambiosEnmienda.map((c) => etiquetaCampo(sel.codigo, c)).join(', ')}
                                        </div>
                                        <label className="flex flex-col gap-1 text-sm font-medium">
                                            Motivo de la enmienda <span className="text-xs font-normal text-muted-foreground">Obligatorio. Explique qué estaba mal y por qué se corrige.</span>
                                            <Textarea value={motivoEnmienda} onChange={(e) => setMotivoEnmienda(e.target.value.slice(0, 1000))} rows={4} placeholder="Ej.: El RUT del trabajador se registró con un dígito equivocado; se corrige según su cédula de identidad." />
                                        </label>
                                        <span className="text-right text-[11px] text-muted-foreground">{motivoEnmienda.trim().length < 10 ? `Escriba al menos 10 caracteres (${motivoEnmienda.trim().length}/10)` : `${motivoEnmienda.length}/1000`}</span>
                                    </div>
                                    <div className="flex justify-end gap-2">
                                        <Button variant="outline" disabled={ocupado} onClick={() => setConfirmarEnmienda(false)}>Volver</Button>
                                        <Button disabled={ocupado || motivoEnmienda.trim().length < 10} onClick={guardarEnmienda}>
                                            <IconEdit size={15} /> {ocupado ? 'Guardando…' : 'Confirmar enmienda'}
                                        </Button>
                                    </div>
                                </DialogContent>
                            </Dialog>
                        </>
                    )}
                </DialogContent>
            </Dialog>

            {/* El documento: el formulario con lo llenado, o un documento firmado. Solo cuando se pide. */}
            <Dialog open={!!sel && (verPdf || !!verDoc)} onOpenChange={(o) => { if (!o) { setVerPdf(false); setVerDoc(null); } }}>
                <DialogContent className="shadcn-scope flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-2 rounded-none p-3 sm:h-[92vh] sm:w-[95vw] sm:max-w-[1000px] sm:rounded-xl">
                    {sel && (
                        <>
                            <DialogHeader className="pr-10 text-left">
                                <DialogTitle className="text-base">{verDoc ? `Documento firmado · ${verDoc.archivo}` : `${codigoFicha(sel.codigo as CodigoRhu)} · ${p.nombre}`}</DialogTitle>
                                <DialogDescription>{verDoc ? 'El archivo subido o escaneado.' : bloqueado && guardado ? 'El formulario con lo guardado.' : 'Vista previa con lo que lleva llenado (no guarda nada).'}</DialogDescription>
                            </DialogHeader>
                            <div className="min-h-0 flex-1">
                                <VistaPreviaPdf
                                    generar={async () => (verDoc
                                        ? { url: await api.documentoUrl(p.id_contratacion, verDoc.id_documento), nombre: `OI-FoGe-${verDoc.archivo}` }
                                        : {
                                            url: bloqueado && guardado ? await api.pdfUrl(p.id_contratacion, sel.codigo, sel.paso) : await api.vistaPreviaUrl(sel.codigo, datos),
                                            nombre: `${codigoFicha(sel.codigo as CodigoRhu)} ${p.nombre}.pdf`,
                                        })}
                                    clave={verDoc ? `doc:${verDoc.id_documento}` : bloqueado ? `guardado:${sel.paso}:${sel.codigo}:${guardado?.fecha_modificacion}` : clavePrevia}
                                    className="h-full"
                                />
                            </div>
                        </>
                    )}
                </DialogContent>
            </Dialog>

            {editandoDatos && (
                <DatosBasicosDialog proceso={p} onCerrar={() => setEditandoDatos(false)}
                    onGuardado={(d) => {
                        setP(d);
                        setEditandoDatos(false);
                        showToast({ type: 'success', message: 'Datos básicos guardados' });
                    }} />
            )}

            {subirCompleto && (
                <SubirCompletoDialog idContratacion={p.id_contratacion} paso={subirCompleto.paso} codigo={subirCompleto.codigo}
                    onCerrar={() => setSubirCompleto(null)}
                    onListo={(d, lista) => {
                        showToast({ type: 'success', message: `Documento revisado y guardado. ${mensajeAvance(p, d, subirCompleto.codigo)}` });
                        setSubirCompleto(null);
                        setP(d);
                        setDocs(lista);
                        setErrorDocs(null);
                        abrirPendiente(d);
                    }} />
            )}

            {cargando && (
                <CargaPorCodigoDialog idContratacion={p.id_contratacion} nombre={p.nombre}
                    onCerrar={() => setCargando(false)} onCambios={recargarProceso} />
            )}

            {/* Documentos de un formulario, desde su fila de la ruta: se puede eliminar cada uno (pide confirmación). */}
            <Dialog open={!!docsFila} onOpenChange={(o) => { if (!o) setDocsFila(null); }}>
                <DialogContent className="shadcn-scope sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Documentos · {docsFila ? (NOMBRE_RHU[docsFila.codigo] ?? docsFila.codigo) : ''}</DialogTitle>
                        <DialogDescription>Estos son los documentos cargados de este formulario. Puede eliminar cualquiera de ellos.</DialogDescription>
                    </DialogHeader>
                    <ul className="divide-y divide-border rounded-md border border-border">
                        {docsFila && docsDe(docsFila.paso, docsFila.codigo).map((d) => (
                            <li key={d.id_documento} className="flex items-center gap-2 px-3 py-2 text-xs">
                                <IconFileText size={15} className="shrink-0 text-primary" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">{d.archivo}</span>
                                    <span className="block text-muted-foreground">{fechaCorta(d.fecha_subida)}{d.subido_por ? ` · ${d.subido_por}` : ''} · {tamanoLegible(d.tamano)}</span>
                                </span>
                                <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" aria-label={`Eliminar ${d.archivo}`}
                                    onClick={() => { setDocsFila(null); setAEliminarExp(d); }}>
                                    <IconTrash size={14} /> Eliminar
                                </Button>
                            </li>
                        ))}
                    </ul>
                </DialogContent>
            </Dialog>

            {/* Confirmar la eliminación de un documento del expediente. */}
            <Dialog open={!!aEliminarExp} onOpenChange={(o) => { if (!o && !eliminandoExp) setAEliminarExp(null); }}>
                <DialogContent className="shadcn-scope sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>¿Eliminar este documento?</DialogTitle>
                        <DialogDescription>
                            {aEliminarExp?.archivo} se quita del proceso. El formulario vuelve a quedar sin documento y no se puede deshacer.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" disabled={eliminandoExp} onClick={() => setAEliminarExp(null)}>Cancelar</Button>
                        <Button variant="destructive" disabled={eliminandoExp} onClick={async () => {
                            if (!aEliminarExp) return;
                            setEliminandoExp(true);
                            try { await eliminarDocumento(aEliminarExp); setAEliminarExp(null); }
                            catch { /* el aviso de error ya lo muestra eliminarDocumento; el diálogo queda abierto para reintentar */ }
                            finally { setEliminandoExp(false); }
                        }}>
                            <IconTrash size={15} /> {eliminandoExp ? 'Eliminando…' : 'Eliminar'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Expediente: todos los documentos de la carpeta del proceso, por paso, y la descarga en ZIP. */}
            <Dialog open={verExpediente} onOpenChange={setVerExpediente}>
                <DialogContent className="shadcn-scope max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Expediente · {p.nombre}</DialogTitle>
                        <DialogDescription>
                            Carpeta del proceso N° {String(p.id_contratacion).padStart(6, '0')}: los documentos firmados, ordenados por paso. El ZIP trae la misma carpeta, con los formularios llenados en ADL One.
                        </DialogDescription>
                    </DialogHeader>
                    {errorDocs && <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">{errorDocs}</p>}
                    {!errorDocs && (docs ?? []).length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay documentos subidos en este proceso.</p>}
                    <div className="flex flex-col gap-3">
                        {PASOS_RUTA.map((x) => {
                            const delPaso = (docs ?? []).filter((d) => d.paso === x.n);
                            if (!delPaso.length) return null;
                            return (
                                <section key={x.n}>
                                    <p className="mb-1 text-xs font-semibold text-muted-foreground">{x.n}. {x.titulo}</p>
                                    <ul className="divide-y divide-border rounded-md border border-border">
                                        {delPaso.map((d) => (
                                            <li key={d.id_documento} className="flex items-center gap-2 px-3 py-2 text-xs">
                                                <IconFileText size={15} className="shrink-0 text-primary" />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate font-medium">
                                                        {d.archivo} <span className="font-normal text-muted-foreground">· {NOMBRE_RHU[d.codigo] ?? d.codigo}{etiquetaInstancia(d.paso, d.instancia) ? ` · ${etiquetaInstancia(d.paso, d.instancia)}` : ''}</span>
                                                    </span>
                                                    <span className="block text-muted-foreground">{fechaCorta(d.fecha_subida)}{d.subido_por ? ` · ${d.subido_por}` : ''} · {tamanoLegible(d.tamano)}</span>
                                                </span>
                                                <Button size="sm" variant="outline" onClick={() => { abrir(p, d.paso, d.codigo); setVerDoc(d); setVerExpediente(false); }}>
                                                    <IconEye size={14} /> Ver
                                                </Button>
                                                {puedeCargar && (
                                                    <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" title="Eliminar este documento" aria-label={`Eliminar ${d.archivo}`}
                                                        onClick={() => setAEliminarExp(d)}>
                                                        <IconTrash size={14} />
                                                    </Button>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            );
                        })}
                    </div>
                    <div className="flex justify-end">
                        <Button disabled={descargando || !!errorDocs} onClick={descargarExpediente}>
                            <IconDownload size={15} /> {descargando ? 'Armando el ZIP…' : 'Descargar expediente (ZIP)'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
};

export default ProcesoContratacion;
