import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    IconCheck, IconDeviceFloppy, IconArrowRight, IconPlayerPause, IconX, IconFileText, IconRotate, IconCalendarRepeat,
    IconUpload, IconFolder, IconDownload, IconEye, IconLock, IconPlus, IconTrash, IconDeviceMobile,
} from '@tabler/icons-react';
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
} from '../../services/contrataciones.service';
import {
    PASOS_RUTA, NOMBRE_RHU, TOTAL_PASOS, PASO_EVALUACION, PASO_MONITOREO, codigoFicha, formulariosDelPaso, pasoSaltado, instanciaDelPaso,
    type AreaRuta, type CodigoRhu,
} from '../../utils/rutaIngreso';

// Un proceso de contratación, paso a paso: arriba los 11 pasos; a la izquierda el formulario del paso en que va; a la
// derecha el documento (el formulario original con lo que se va llenando). Al completar un paso, sigue el próximo.
// Un mismo formulario puede ir en dos pasos (ej. Rhu-35 en supervisión y en monitoreo), por eso se elige por paso y código.

type Datos = Record<string, unknown>;
type Seleccion = { paso: number; codigo: string };
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
const hoyYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const ABIERTOS = ['EN_CURSO', 'PAUSADO', 'EN_MONITOREO'];
const fechaCorta = (s: string | null | undefined) => (s ? `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}` : '');
const tamanoLegible = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
/** «ronda 2» o «año 1» según el paso (los pasos 1 a 3 no se repiten). */
const etiquetaInstancia = (paso: number, instancia: number) => (paso === PASO_MONITOREO ? `año ${instancia}` : paso >= 4 ? `ronda ${instancia}` : '');

/** Documentos firmados de un formulario del paso: lista (la versión más nueva arriba), ver y subir otro. */
const DocumentosFormulario: React.FC<{
    docs: DocumentoContratacion[] | null; error: string | null; paso: number; codigo: string;
    puedeSubir: boolean; subiendo: boolean; verId: number | null;
    onSubir: (f: File) => void; onVer: (d: DocumentoContratacion) => void;
}> = ({ docs, error, paso, codigo, puedeSubir, subiendo, verId, onSubir, onVer }) => {
    const input = useRef<HTMLInputElement>(null);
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
                        </li>
                    ))}
                </ul>
            )}
            {!error && docs !== null && lista.length === 0 && <p className="text-xs text-muted-foreground">Todavía no hay documento subido para este formulario.</p>}
            {puedeSubir && !error && (
                <>
                    <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onSubir(f); }} />
                    <Button variant="outline" size="sm" className="self-start" disabled={subiendo} onClick={() => input.current?.click()}>
                        <IconUpload size={14} /> {subiendo ? 'Subiendo…' : lista.length ? 'Subir versión nueva' : 'Subir documento firmado'}
                    </Button>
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
    const { user } = useAuth();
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
    const [descargando, setDescargando] = useState(false);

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
        return { fecha: hoyYmd() };
    }, [guardadoDe, user?.name]);

    const abrir = useCallback((proc: ContratacionDetalle, paso: number, cod: string | null) => {
        setSel(cod ? { paso, codigo: cod } : null);
        setDatos(cod ? inicial(proc, paso, cod) : {});
        setVerDoc(null);
    }, [inicial]);

    // Abre el primer formulario del paso actual que falta completar.
    const abrirPendiente = useCallback((proc: ContratacionDetalle) => {
        const cod = proc.pendientes.find((c) => guardadoDe(proc, proc.paso_actual, c)?.estado !== 'COMPLETO') ?? proc.pendientes[0] ?? null;
        abrir(proc, proc.paso_actual, cod);
    }, [abrir, guardadoDe]);

    useEffect(() => {
        let vigente = true;
        api.obtener(id).then((d) => { if (vigente) { setP(d); abrirPendiente(d); } })
            .catch((e) => { showToast({ type: 'error', message: mensajeError(e) || 'No se pudo abrir el proceso' }); onBack(); });
        firmaUsuarioService.obtener().then((f) => { if (vigente) setFirmaGuardada(f.firma); }).catch(() => undefined);
        api.documentos(id).then((d) => { if (vigente) setDocs(d); })
            .catch((e) => { if (vigente) { setDocs([]); setErrorDocs(mensajeError(e) || 'No se pudieron leer los documentos.'); } });
        return () => { vigente = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    const set = (k: string, v: unknown) => setDatos((prev) => ({ ...prev, [k]: v }));
    const codigo = sel?.codigo ?? null;
    const guardado = p && sel ? guardadoDe(p, sel.paso, sel.codigo) : undefined;
    const soloLectura = !p || !sel || sel.paso !== p.paso_actual || !ABIERTOS.includes(p.estado) || guardado?.estado === 'COMPLETO';
    const clavePrevia = useMemo(() => `${codigo}:${JSON.stringify({ ...datos, firma: datos.firma ? String(datos.firma).length : 0 })}`, [codigo, datos]);

    const ejecutar = async (accion: 'guardar' | 'completar') => {
        if (!p || !sel) return;
        setOcupado(true);
        try {
            const d = accion === 'guardar' ? await api.guardar(p.id_contratacion, sel.codigo, datos) : await api.completar(p.id_contratacion, sel.codigo, datos);
            setP(d);
            if (accion === 'completar') {
                let mensaje = `${codigoFicha(sel.codigo as CodigoRhu)} completo`;
                if (d.estado !== p.estado || d.paso_actual !== p.paso_actual || d.ronda !== p.ronda || d.ciclo !== p.ciclo) {
                    if (d.ronda > p.ronda && d.paso_actual === 6) mensaje = 'No aprueba: vuelve a la capacitación (paso 6) en una ronda nueva';
                    else if (d.ronda > p.ronda && d.paso_actual === 4) mensaje = 'Monitoreo no cumple: vuelve a detección de necesidades (paso 4)';
                    else if (d.estado === 'EN_MONITOREO' && p.estado !== 'EN_MONITOREO') mensaje = 'Competencia entregada: el proceso pasa a monitoreo anual';
                    else if (d.ciclo > p.ciclo) mensaje = `Monitoreo del año ${p.ciclo} cerrado: sigue el año ${d.ciclo}`;
                    else if (ABIERTOS.includes(d.estado) && d.estado !== 'PAUSADO') mensaje = `Paso ${p.paso_actual} completo: sigue el paso ${d.paso_actual}`;
                    else mensaje = `Proceso ${ESTADO_CONTRATACION[d.estado].texto.toLowerCase()}`;
                }
                showToast({ type: 'success', message: mensaje });
                abrirPendiente(d);
            } else {
                showToast({ type: 'success', message: 'Borrador guardado' });
            }
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo guardar el formulario' });
        } finally {
            setOcupado(false);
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
            if (nuevo) setVerDoc(nuevo);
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
    const pasoSel = sel ? PASOS_RUTA.find((x) => x.n === sel.paso) : undefined;
    const formsSel = pasoSel ? formulariosDelPaso(pasoSel, area) : [];

    // Texto del botón principal según lo que va a pasar.
    const textoCompletar = () => {
        if (codigo === 'Rhu-43' && datos.definicion === 'PAUSA') return <><IconPlayerPause size={15} /> Pausar proceso</>;
        if (codigo === 'Rhu-43' && datos.definicion === 'NO_CONTINUA') return <><IconX size={15} /> Cerrar: no continúa</>;
        if (codigo === 'Rhu-06' && sel?.paso === PASO_EVALUACION && datos.aprueba === 'NO') return <><IconRotate size={15} /> Registrar: vuelve a capacitación</>;
        if (sel?.paso === PASO_MONITOREO) return <><IconCalendarRepeat size={15} /> Registrar monitoreo</>;
        return <><IconArrowRight size={15} /> Completar y seguir</>;
    };

    return (
        <div className="shadcn-scope flex w-full flex-col gap-4 p-4 md:p-6 lg:h-[calc(100vh-64px)]">
            <PageHeader
                title={p.nombre}
                subtitle={[
                    p.cargo,
                    enMonitoreo ? `monitoreo anual · año ${p.ciclo}` : `paso ${p.paso_actual} de ${TOTAL_PASOS}`,
                    p.ronda > 1 ? `ronda ${p.ronda}` : '',
                ].filter(Boolean).join(' · ')}
                onBack={onBack}
                breadcrumbItems={[...migas, { label: p.nombre }]}
                rightSection={(
                    <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => setVerExpediente(true)}>
                            <IconFolder size={15} /> Expediente{docs?.length ? ` (${docs.length})` : ''}
                        </Button>
                        <Badge variant={estado.variante}>{estado.texto}</Badge>
                    </div>
                )}
            />

            {/* Los 11 pasos */}
            <ol className="flex shrink-0 flex-wrap gap-1.5">
                {PASOS_RUTA.map((x) => {
                    const actual = !terminado && x.n === p.paso_actual;
                    const saltado = pasoSaltado(x, area);
                    const hecho = !saltado && !actual && (x.n < p.paso_actual || (enMonitoreo && x.n < PASO_MONITOREO));
                    const forms = formulariosDelPaso(x, area);
                    const elegido = sel?.paso === x.n;
                    return (
                        <li key={x.n}>
                            <button type="button" disabled={saltado || (!hecho && !actual)} onClick={() => forms[0] && abrir(p, x.n, forms[0])}
                                title={saltado ? 'Este cargo no tiene evaluación teórica/práctica propia: queda en el Rhu-06' : x.detalle}
                                className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors disabled:cursor-default',
                                    actual ? 'border-primary bg-primary/10 font-semibold text-primary'
                                        : hecho ? 'border-success/40 bg-success/10 text-foreground hover:bg-success/20'
                                            : 'border-border text-muted-foreground',
                                    elegido && !actual && 'ring-2 ring-primary/40', saltado && 'line-through opacity-50')}>
                                <span className={cn('flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                                    hecho ? 'bg-success text-white' : actual ? 'bg-primary text-white' : 'bg-muted text-muted-foreground')}>
                                    {hecho ? <IconCheck size={12} /> : x.n}
                                </span>
                                {x.titulo}
                            </button>
                        </li>
                    );
                })}
            </ol>

            {terminado && (
                <p className="shrink-0 rounded-lg bg-destructive/10 px-3 py-2 text-sm">
                    {p.estado === 'NO_CONTINUA' ? 'Proceso terminado en la entrevista: no continúa.' : `Proceso ${estado.texto.toLowerCase()}.`} Puede revisar cada formulario en los pasos de arriba.
                </p>
            )}
            {p.estado === 'PAUSADO' && <p className="shrink-0 rounded-lg bg-warning/10 px-3 py-2 text-sm">Proceso pausado en la entrevista. Cuando se defina, cambie la definición del proceso en el Rhu-43 y complételo otra vez.</p>}
            {enMonitoreo && (
                <p className="shrink-0 rounded-lg bg-success/10 px-3 py-2 text-sm">
                    Competencia entregada. Monitoreo anual, año {p.ciclo}: registre el programa (Rhu-34), el monitoreo (Rhu-35, con su conclusión) y la supervisión integral con la imparcialidad (Rhu-39).
                </p>
            )}
            {!terminado && !enMonitoreo && p.ronda > 1 && (p.paso_actual >= 4 && p.paso_actual <= 10) && (
                <p className="shrink-0 rounded-lg bg-warning/10 px-3 py-2 text-sm">
                    Ronda {p.ronda}: {p.paso_actual >= 6 && !p.formularios.some((f) => f.paso === 4 && f.instancia === p.ronda)
                        ? 'no aprobó la evaluación de capacitación; se vuelve a capacitar y evaluar.'
                        : 'el monitoreo no cumplió; se revisa la competencia y se reentrena desde la detección de necesidades.'}
                </p>
            )}

            {sel && (
                <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
                    {/* Izquierda: el formulario */}
                    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
                        {/* Formularios del paso */}
                        <div className="flex flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-muted-foreground">Paso {sel.paso} · {pasoSel?.titulo}</span>
                                {formsSel.length > 1 && formsSel.map((c) => {
                                    const st = guardadoDe(p, sel.paso, c)?.estado;
                                    return (
                                        <button key={c} type="button" onClick={() => abrir(p, sel.paso, c)}
                                            className={cn('flex items-center gap-1 rounded-md border px-2 py-1 text-xs', c === codigo ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted')}>
                                            {st === 'COMPLETO' ? <IconCheck size={12} className="text-success" /> : <IconFileText size={12} />} {c}
                                        </button>
                                    );
                                })}
                            </div>
                            {pasoSel?.bastaUno && <p className="text-[11px] text-muted-foreground">Basta uno: capacitación interna (Rhu-05) o externa (Rhu-18).</p>}
                            {area.propuestas?.includes(codigo as CodigoRhu) && sel.paso === 8 && (
                                <p className="text-[11px] text-muted-foreground">Asignación propuesta para este cargo, por confirmar con Calidad.</p>
                            )}
                        </div>
                        {soloLectura && guardado?.estado === 'COMPLETO' && (
                            <p className="rounded-md bg-success/10 px-3 py-2 text-xs">Completado{guardado.fecha_completado ? ` el ${guardado.fecha_completado.slice(8, 10)}-${guardado.fecha_completado.slice(5, 7)}-${guardado.fecha_completado.slice(0, 4)}` : ''}. Solo lectura.</p>
                        )}
                        {soloLectura && !guardado && sel.paso !== p.paso_actual && (
                            <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">No se registró en este paso.</p>
                        )}
                        <fieldset disabled={soloLectura || ocupado} className="flex flex-col gap-3">
                            {sel.codigo === 'Rhu-43' ? <FormRhu43 d={datos} set={set} firmaGuardada={firmaGuardada} nombreUsuario={user?.name ?? ''} />
                                : sel.codigo === 'Rhu-02' ? <FormRhu02 d={datos} set={set} />
                                    : sel.codigo === 'Rhu-14' ? <FormRhu14 d={datos} set={set} />
                                        : sel.codigo === 'Rhu-01' ? <FormRhu01 d={datos} set={set} />
                                            : <FormRealizado codigo={sel.codigo} paso={sel.paso} d={datos} set={set} />}
                        </fieldset>
                        {/* Fuera del fieldset: el documento firmado se puede subir también con el formulario ya completo. */}
                        <DocumentosFormulario
                            docs={docs} error={errorDocs} paso={sel.paso} codigo={sel.codigo}
                            puedeSubir={p.estado !== 'ANULADO' && (sel.paso <= p.paso_actual || !!guardado)}
                            subiendo={subiendo} verId={verDoc?.id_documento ?? null}
                            onSubir={subirDocumento} onVer={setVerDoc}
                        />
                        {!soloLectura && (
                            <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-border bg-background/95 py-3">
                                <Button variant="outline" disabled={ocupado} onClick={() => ejecutar('guardar')}><IconDeviceFloppy size={15} /> Guardar borrador</Button>
                                <Button disabled={ocupado} onClick={() => ejecutar('completar')}>{textoCompletar()}</Button>
                            </div>
                        )}
                    </div>

                    {/* Derecha: el documento (el firmado que se eligió, o el formulario con lo llenado) */}
                    <div className="flex min-h-[60vh] flex-col gap-2 lg:min-h-0">
                        {verDoc && (
                            <div className="flex shrink-0 items-center justify-between gap-2 rounded-md bg-primary/5 px-3 py-1.5 text-xs">
                                <span className="truncate">Documento firmado: <b>{verDoc.archivo}</b></span>
                                <Button size="sm" variant="ghost" onClick={() => setVerDoc(null)}><IconX size={14} /> Volver al formulario</Button>
                            </div>
                        )}
                        <div className="min-h-0 flex-1">
                            <VistaPreviaPdf
                                generar={async () => (verDoc
                                    ? { url: await api.documentoUrl(p.id_contratacion, verDoc.id_documento), nombre: `OI-FoGe-${verDoc.archivo}` }
                                    : {
                                        url: soloLectura && guardado ? await api.pdfUrl(p.id_contratacion, sel.codigo, sel.paso) : await api.vistaPreviaUrl(sel.codigo, datos),
                                        nombre: `${codigoFicha(sel.codigo as CodigoRhu)} ${p.nombre}.pdf`,
                                    })}
                                clave={verDoc ? `doc:${verDoc.id_documento}` : soloLectura ? `guardado:${sel.paso}:${sel.codigo}:${guardado?.fecha_modificacion}` : clavePrevia}
                                className="h-full"
                            />
                        </div>
                    </div>
                </div>
            )}
            {!sel && !terminado && <p className="text-sm text-muted-foreground">Este paso no tiene formularios.</p>}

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
