import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
    IconTemperature, IconDeviceFloppy, IconFileTypePdf, IconSignature, IconArrowBackUp,
    IconBan, IconCircleCheck, IconAlertTriangle, IconInfoCircle, IconLock, IconChevronDown, IconLayoutColumns, IconX, IconTrash, IconRestore,
    IconClock,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Combobox } from '@/components/ui/combobox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import { useAuth } from '../../../../contexts/AuthContext';
import PdfViewerModal from '../../../facturacion/components/PdfViewerModal';
import {
    verificacionTemperaturaService as api,
    type VerificacionDetalle, type PatronTemp, type MuestreadorFirma, type LecturasTemp, type AntecedentesPatron,
} from '../../services/verificacionTemperatura.service';
import { RANGOS, TOLERANCIA, calcular, fmtNum, fmtFecha, nombrePeriodo, parseNum, hoyYmd, ESTADO_META } from '../../utils/verificacionTemperatura';
import { FirmaMuestreadorDialog } from './FirmaMuestreadorDialog';
import { useAccionesVerifTemp } from './useAccionesVerifTemp';
import { useMediaQuery } from '../../../../hooks/useMediaQuery';

// Máxima división del termómetro verificado y del patrón: siempre 5 (el backend la fija igual).
const MAXIMA_DIVISION_FIJA = '5';
const INTERVALO_FIJO = '1 Minuto';

type Rango = '0' | '15' | '30';
type FilaTexto = { tp: string; tc: string; hora: string };

// Campos de "Antecedentes del Termómetro Patrón", en el orden de la hoja Excel.
type CampoPatron = keyof AntecedentesPatron;
const CAMPOS_PATRON: { campo: CampoPatron; label: string; tipo?: 'date'; placeholder?: string; fijo?: string }[] = [
    { campo: 'patron_marca', label: 'Marca' },
    { campo: 'patron_modelo', label: 'Modelo' },
    { campo: 'patron_serie', label: 'N° Serie' },
    { campo: 'patron_identificacion', label: 'Identificación especial' },
    { campo: 'patron_intervalo', label: 'Intervalo Indicación', fijo: INTERVALO_FIJO },
    { campo: 'patron_fecha_calibracion', label: 'Fecha Calibración', tipo: 'date' },
    { campo: 'patron_empresa', label: 'Empresa' },
    { campo: 'patron_maxima_division', label: 'Máxima división', fijo: MAXIMA_DIVISION_FIJA },
];
type AntecedentesTexto = Record<CampoPatron, string>;
const antecedentesTexto = (a?: Partial<AntecedentesPatron> | null): AntecedentesTexto =>
    Object.fromEntries(CAMPOS_PATRON.map(({ campo, fijo }) => [campo, fijo ?? (a?.[campo] ?? '').toString().slice(0, campo === 'patron_fecha_calibracion' ? 10 : undefined)])) as AntecedentesTexto;
type LecturasTexto = Record<Rango, FilaTexto[]>;

const aTexto = (l: LecturasTemp): LecturasTexto => Object.fromEntries(
    RANGOS.map((r) => [String(r), (l[String(r) as Rango] || []).map((f) => ({
        tp: f.tp === null ? '' : String(f.tp).replace('.', ','),
        tc: f.tc === null ? '' : String(f.tc).replace('.', ','),
        hora: f.hora || '',
    }))]),
) as LecturasTexto;

const aNumeros = (t: LecturasTexto): LecturasTemp => Object.fromEntries(
    RANGOS.map((r) => [String(r), t[String(r) as Rango].map((f) => ({ tp: parseNum(f.tp), tc: parseNum(f.tc), hora: f.hora }))]),
) as LecturasTemp;

// Comienzo de la observación: "- dd/mm/aaaa " con la fecha de la verificación.
const RE_FECHA_OBS = /^\s*-[ \t]*\d{1,2}[./-]\d{1,2}[./-]\d{4}[ \t]*/;
const prefijoObservacion = (ymd: string) => {
    const [y, m, d] = ymd.slice(0, 10).split('-');
    return `- ${d}/${m}/${y} `;
};

// Hora y minuto en que se registra una temperatura TP.
const horaAhora = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
// Hora correlativa del rango (igual que el servidor): la 1.ª lectura toma la hora real; la 2.ª a la 5.ª, la de la 1.ª
// más 1, 2, 3 y 4 minutos. Cada rango parte de nuevo con la hora real de su 1.ª lectura.
const horaCorrelativa = (horaPrimera: string | undefined, i: number) => {
    if (i === 0 || !/^\d{1,2}:\d{2}$/.test(horaPrimera ?? '')) return horaAhora();
    const [h, m] = (horaPrimera as string).split(':').map(Number);
    const t = (((h * 60 + m + i) % 1440) + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * Reloj para las mediciones: la hora actual (con segundos) y, al llenar, cuál es la siguiente lectura y a qué hora
 * queda (la 1.ª del rango a la hora real; las demás, correlativas). Se actualiza solo, sin redibujar el formulario.
 */
const RelojMediciones: React.FC<{ lecturas: LecturasTexto | null; editable: boolean; compacto?: boolean }> = ({ lecturas, editable, compacto }) => {
    const [ahora, setAhora] = useState(() => new Date());
    useEffect(() => {
        const t = setInterval(() => setAhora(new Date()), 1000);
        return () => clearInterval(t);
    }, []);
    const hhmmss = [ahora.getHours(), ahora.getMinutes(), ahora.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
    let siguiente: string | null = null;
    let esperar = false;
    if (editable && lecturas) {
        for (const r of ['0', '15', '30'] as Rango[]) {
            const i = lecturas[r].findIndex((f) => !f.hora);
            if (i < 0) continue;
            const primera = lecturas[r][0]?.hora;
            // Rango anterior completo y este sin empezar: esperar la estabilización antes de medir.
            esperar = r !== '0' && lecturas[r].every((f) => !f.hora);
            siguiente = esperar
                ? 'espere que el equipo se estabilice'
                : `${r} °C · lectura ${i + 1} · ${i > 0 && primera ? horaCorrelativa(primera, i) : 'hora real'}`;
            break;
        }
    }
    return (
        <div className={cn('flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3', compacto ? 'py-1' : 'py-1.5')} role="timer" aria-live="off">
            <IconClock size={compacto ? 16 : 18} className="text-primary" />
            <div className="leading-tight">
                <p className={cn('font-semibold tabular-nums text-foreground', compacto ? 'text-sm' : 'text-lg')}>{hhmmss}</p>
                {siguiente && <p className={cn('text-[11px]', esperar ? 'font-medium text-warning' : 'text-muted-foreground')}>Siguiente: {siguiente}</p>}
            </div>
        </div>
    );
};

const mensajeError = (err: unknown, def: string) =>
    (err as { response?: { data?: { message?: string } } })?.response?.data?.message || def;

export interface FichaTempPanelHandle {
    guardar: () => Promise<void>;
}

// Avance de una ficha, para la tira de navegación de la mesa.
export interface ProgresoFicha {
    codigo: string;
    nombre: string;
    lecturas: number;
    estado: VerificacionDetalle['estado'];
    cumple: boolean | null;
    // Borrador con todo lo necesario para firmar.
    lista: boolean;
}

interface PanelProps {
    idVerificacion: number;
    // Mesa de trabajo: varias fichas lado a lado, antecedentes plegados.
    compacto?: boolean;
    onChanged: () => void;
    onSucioChange?: (sucio: boolean) => void;
    onProgreso?: (p: ProgresoFicha) => void;
    onAnulada?: () => void;
    // Ficha en borrador eliminada (descartada): quien la abrió la saca de pantalla.
    onEliminada?: () => void;
}

// Formulario web del OI-FoGe-39. Mismas secciones que la hoja Excel: antecedentes
// del termómetro, termómetro patrón, mediciones (5 por rango), resumen y
// observación. Los cálculos se ven en vivo; el backend los recalcula al guardar.
//
// Cada lectura se registra al escribir su temperatura TP: se marca la hora y
// minuto de ese momento y la TP queda bloqueada (se guarda sola en segundos).
export const FichaTempPanel = forwardRef<FichaTempPanelHandle, PanelProps>(({ idVerificacion, compacto, onChanged, onSucioChange, onProgreso, onAnulada, onEliminada }, ref) => {
    const { showToast } = useToast();
    const raizRef = useRef<HTMLDivElement>(null);
    const [v, setV] = useState<VerificacionDetalle | null>(null);
    const [patrones, setPatrones] = useState<PatronTemp[]>([]);
    const [muestreadores, setMuestreadores] = useState<MuestreadorFirma[]>([]);
    const [cargando, setCargando] = useState(false);

    const [fecha, setFecha] = useState('');
    const [idPatron, setIdPatron] = useState('');
    const [idMuestreador, setIdMuestreador] = useState('');
    const [observacion, setObservacion] = useState('');
    const [antecedentes, setAntecedentes] = useState<AntecedentesTexto>(() => antecedentesTexto(null));
    const [lecturas, setLecturas] = useState<LecturasTexto | null>(null);
    // Aviso al terminar las 5 lecturas de un rango (0 °C o 15 °C): esperar antes de medir el siguiente.
    const [esperaRango, setEsperaRango] = useState<{ terminado: Rango; siguiente: Rango } | null>(null);
    const [sucio, setSucio] = useState(false);
    const [verAntecedentes, setVerAntecedentes] = useState(!compacto);

    const [accion, setAccion] = useState<string | null>(null);
    const [pdfUrl, setPdfUrl] = useState<string | null>(null);
    const [pdfAbierto, setPdfAbierto] = useState(false);
    const [firmaAbierta, setFirmaAbierta] = useState(false);
    const [anularAbierto, setAnularAbierto] = useState(false);
    const [motivoAnular, setMotivoAnular] = useState('');
    const [rechazoAbierto, setRechazoAbierto] = useState(false);
    const [motivoRechazo, setMotivoRechazo] = useState('');
    const [eliminarAbierto, setEliminarAbierto] = useState(false);
    // Firmar, devolver a borrador y anular requieren GC_VERIF_TEMP_FIRMAR.
    const puede = useAccionesVerifTemp();
    // La validación técnica (cerrar una ficha «pendiente validación técnica») es del Área Técnica.
    const { hasPermission } = useAuth();
    const puedeValidar = hasPermission('GC_VERIF_TEMP_VALIDAR');

    // Cada edición suma 1: si llega la respuesta de un guardado y hubo cambios
    // mientras tanto, no se pisan con lo que devolvió el servidor.
    const cambiosRef = useRef(0);
    const colaRef = useRef<Promise<unknown>>(Promise.resolve());
    const autoguardadoRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const marcar = () => { cambiosRef.current += 1; setSucio(true); };

    useEffect(() => { onSucioChange?.(sucio); }, [sucio, onSucioChange]);

    const cargarEn = useCallback((d: VerificacionDetalle) => {
        setV(d);
        setFecha(d.fecha_verificacion);
        setIdPatron(d.id_patron ? String(d.id_patron) : '');
        setIdMuestreador(d.id_muestreador ? String(d.id_muestreador) : '');
        setObservacion(d.observacion || '');
        setAntecedentes(antecedentesTexto(d));
        setLecturas(aTexto(d.lecturas));
        setSucio(false);
    }, []);

    useEffect(() => {
        setCargando(true);
        Promise.all([api.obtener(idVerificacion), api.patrones(), api.muestreadores()])
            .then(([d, p, m]) => { cargarEn(d); setPatrones(p); setMuestreadores(m); })
            .catch((err) => showToast({ type: 'error', message: mensajeError(err, 'No se pudo abrir la ficha') }))
            .finally(() => setCargando(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idVerificacion]);

    useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);
    useEffect(() => () => { if (autoguardadoRef.current) clearTimeout(autoguardadoRef.current); }, []);

    const editable = v?.estado === 'BORRADOR';

    // Error del patrón para el cálculo en vivo: el guardado en la ficha, o el
    // actual del patrón si se acaba de elegir otro.
    const errPatron = useMemo(() => {
        if (!v) return { 0: 0, 15: 0, 30: 0 };
        const elegido = patrones.find((p) => String(p.id_equipo) === idPatron);
        if (elegido && Number(idPatron) !== v.id_patron) return { 0: elegido.error0, 15: elegido.error15, 30: elegido.error30 };
        return { 0: v.patron_error0, 15: v.patron_error15, 30: v.patron_error30 };
    }, [v, patrones, idPatron]);

    const calc = useMemo(() => (lecturas ? calcular(aNumeros(lecturas), errPatron) : null), [lecturas, errPatron]);

    // Los guardados van en fila: el automático (al registrar una TP) y el del
    // botón nunca se cruzan.
    const guardarAhora = async (silencioso: boolean) => {
        if (!v || !lecturas || v.estado !== 'BORRADOR') return null;
        const marca = cambiosRef.current;
        const d = await api.actualizar(v.id_verificacion, {
            fecha_verificacion: fecha,
            maxima_division: MAXIMA_DIVISION_FIJA,
            id_patron: idPatron ? Number(idPatron) : undefined,
            lecturas: aNumeros(lecturas),
            observacion,
            id_muestreador: idMuestreador ? Number(idMuestreador) : null,
            // Solo con permiso de patrón: lo que se guarda pasa a ser lo vigente del patrón.
            ...(puede.patron ? {
                patron_antecedentes: Object.fromEntries(CAMPOS_PATRON.map(({ campo }) => [campo, antecedentes[campo].trim() || null])) as unknown as AntecedentesPatron,
            } : {}),
        });
        if (cambiosRef.current === marca) cargarEn(d); else setV(d);
        onChanged();
        if (!silencioso) showToast({ type: 'success', message: `Ficha de ${d.codigo_equipo} guardada` });
        return d;
    };
    const guardarRef = useRef(guardarAhora);
    guardarRef.current = guardarAhora;
    const guardar = (silencioso = false) => {
        const p = colaRef.current.then(() => guardarRef.current(silencioso));
        colaRef.current = p.catch(() => undefined);
        return p;
    };

    useImperativeHandle(ref, () => ({ guardar: async () => { await guardar(true); } }));

    const programarAutoguardado = () => {
        if (autoguardadoRef.current) clearTimeout(autoguardadoRef.current);
        autoguardadoRef.current = setTimeout(() => {
            guardar(true).catch((err) => showToast({ type: 'error', message: mensajeError(err, 'No se pudo guardar la temperatura registrada') }));
        }, 600);
    };

    // TP: al confirmarla (Enter o salir de la celda) se registra con la hora
    // actual y queda bloqueada.
    const registrarTp = (r: Rango, i: number, valor: string) => {
        if (parseNum(valor) === null) return;
        // Al completar las 5 lecturas de 0 °C o de 15 °C: aviso de esperar antes de pasar al rango siguiente.
        const siguienteRango: Rango | null = r === '0' ? '15' : r === '15' ? '30' : null;
        if (lecturas && siguienteRango && !lecturas[r][i]?.hora
            && lecturas[r].every((f, k) => k === i || !!f.hora)
            && !lecturas[siguienteRango].some((f) => !!f.hora)) {
            setEsperaRango({ terminado: r, siguiente: siguienteRango });
        }
        setLecturas((prev) => prev && ({
            ...prev,
            [r]: prev[r].map((f, k) => (k === i && !f.hora ? { ...f, tp: valor, hora: horaCorrelativa(prev[r][0]?.hora, i) } : f)),
        }));
        marcar();
        programarAutoguardado();
    };

    // × en una TP registrada: se borra junto con su hora y la lectura vuelve a
    // quedar por registrar (TP nominal del rango).
    const borrarTp = (r: Rango, i: number) => {
        setLecturas((prev) => prev && ({
            ...prev,
            [r]: prev[r].map((f, k) => (k === i ? { ...f, tp: r, hora: '' } : f)),
        }));
        marcar();
        programarAutoguardado();
        setTimeout(() => raizRef.current?.querySelector<HTMLInputElement>(`[data-celda="tp-${r}-${i}"]`)?.focus(), 0);
    };

    const setTc = (r: Rango, i: number, valor: string) => {
        setLecturas((prev) => prev && ({ ...prev, [r]: prev[r].map((f, k) => (k === i ? { ...f, tc: valor } : f)) }));
        marcar();
    };

    const ejecutar = async (nombre: string, fn: () => Promise<void>) => {
        setAccion(nombre);
        try { await fn(); } catch (err) { showToast({ type: 'error', message: mensajeError(err, 'No se pudo completar la acción') }); } finally { setAccion(null); }
    };

    const verPdf = () => ejecutar('pdf', async () => {
        if (editable && sucio) await guardar(true);
        const url = await api.pdfUrl(v!.id_verificacion);
        setPdfUrl(url);
        setPdfAbierto(true);
    });

    // "Firmar": si está en borrador la cierra (pasa a pendiente de firma) y abre
    // la firma. Solo esta ficha cambia; las demás de la mesa siguen abiertas.
    const firmar = () => ejecutar('firmar', async () => {
        if (v!.estado === 'BORRADOR') {
            if (sucio) await guardar(true);
            const d = await api.enviarFirma(v!.id_verificacion);
            cargarEn(d);
            onChanged();
        }
        setFirmaAbierta(true);
    });

    const volverBorrador = () => ejecutar('volver', async () => {
        const d = await api.volverBorrador(v!.id_verificacion);
        cargarEn(d);
        onChanged();
    });

    // Descartar cambios: vuelve a lo último guardado (las TP ya registradas se
    // guardan solas, así que esas quedan).
    const descartar = () => ejecutar('descartar', async () => {
        if (autoguardadoRef.current) { clearTimeout(autoguardadoRef.current); autoguardadoRef.current = null; }
        await colaRef.current;
        cambiosRef.current += 1;
        cargarEn(await api.obtener(idVerificacion));
        showToast({ type: 'info', message: 'Cambios descartados' });
    });

    const eliminar = () => ejecutar('eliminar', async () => {
        if (autoguardadoRef.current) { clearTimeout(autoguardadoRef.current); autoguardadoRef.current = null; }
        await colaRef.current;
        await api.eliminar(idVerificacion);
        setEliminarAbierto(false);
        setSucio(false);
        onChanged();
        showToast({ type: 'success', message: `Ficha de ${v?.codigo_equipo ?? ''} eliminada` });
        onEliminada?.();
    });

    // V°B° de Gestión de Calidad: con el V°B° la ficha se aplica al equipo; al rechazar se crea otra en borrador.
    const darVobo = () => ejecutar('vobo', async () => {
        const d = await api.darVobo(v!.id_verificacion);
        cargarEn(d);
        onChanged();
        showToast({ type: 'success', message: `V°B° registrado: ${d.codigo_equipo} quedó actualizado` });
    });
    // Validación del Área Técnica: cierra una ficha «pendiente validación técnica» → Validada.
    const validar = () => ejecutar('validar', async () => {
        const d = await api.validarTecnica(v!.id_verificacion);
        cargarEn(d);
        onChanged();
        showToast({ type: 'success', message: `Verificación de ${d.codigo_equipo} validada` });
    });
    const rechazar = () => ejecutar('rechazar', async () => {
        const r = await api.rechazar(v!.id_verificacion, motivoRechazo.trim());
        setRechazoAbierto(false);
        setMotivoRechazo('');
        cargarEn(await api.obtener(v!.id_verificacion));
        onChanged();
        showToast({ type: 'success', message: `Ficha rechazada. Se creó la ficha N° ${r.id_verificacion_nueva} en borrador para corregirla.` });
    });

    const anular = () => ejecutar('anular', async () => {
        await api.anular(v!.id_verificacion, motivoAnular.trim());
        setAnularAbierto(false);
        setMotivoAnular('');
        onChanged();
        showToast({ type: 'success', message: 'Ficha anulada' });
        if (onAnulada) onAnulada();
        else cargarEn(await api.obtener(v!.id_verificacion));
    });

    // Enter baja por la misma columna: en TP salta siempre a la siguiente TP por
    // registrar (se salta las ya bloqueadas; al pasar la 5ª sigue en el rango
    // siguiente); en TC, a la TC siguiente. Flecha arriba sube. Solo dentro de esta ficha.
    const navegarCelda = (celda: string, paso: 1 | -1) => {
        const [col, rango, fila] = celda.split('-');
        const orden = RANGOS.map(String);
        let ri = orden.indexOf(rango);
        let i = Number(fila);
        const raiz = raizRef.current;
        for (let n = 0; n < 15; n++) {
            i += paso;
            if (i > 4) { ri += 1; i = 0; }
            if (i < 0) { ri -= 1; i = 4; }
            if (ri < 0 || ri >= orden.length) return;
            const destino = raiz?.querySelector<HTMLInputElement>(`[data-celda="${col}-${orden[ri]}-${i}"]`);
            if (destino && !destino.disabled) { destino.focus(); return; }
        }
    };

    const meta = v ? ESTADO_META[v.estado] : null;
    const muestreadorNombre = muestreadores.find((m) => String(m.id_muestreador) === idMuestreador)?.nombre_muestreador;
    const tpPendientes = lecturas ? RANGOS.reduce<number>((s, r) => s + lecturas[String(r) as Rango].filter((f) => !f.hora).length, 0) : 15;
    const tcPendientes = calc ? RANGOS.reduce<number>((s, r) => s + (5 - calc.rangos[r].completas), 0) : 15;
    const lecturasCompletas = !!calc && tpPendientes === 0 && tcPendientes === 0;
    const textoObservacion = observacion.replace(RE_FECHA_OBS, '').trim();
    // "- dd/mm/aaaa " del comienzo (null si la observación aún no lo tiene).
    const fechaObservacion = observacion.match(RE_FECHA_OBS)?.[0] ?? null;

    // Al completar las 15 lecturas, la observación se empieza con "- dd/mm/aaaa "
    // (fecha de la verificación) y queda por escribir el texto. Si cambia la
    // fecha, la del comienzo la sigue.
    useEffect(() => {
        if (!editable || !lecturasCompletas || !fecha) return;
        const prefijo = prefijoObservacion(fecha);
        if (!observacion.trim()) { setObservacion(prefijo); marcar(); return; }
        const m = observacion.match(RE_FECHA_OBS);
        if (!m) { setObservacion(prefijo + observacion.trim()); marcar(); return; }
        if (m[0].trim() !== prefijo.trim()) { setObservacion(prefijo + observacion.slice(m[0].length)); marcar(); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editable, lecturasCompletas, fecha]);

    const faltaParaFirmar = !calc ? 'Cargando'
        : tpPendientes > 0 ? `Faltan ${tpPendientes} temperatura(s) TP por registrar`
            : tcPendientes > 0 ? `Faltan ${tcPendientes} lectura(s) TC`
                : !textoObservacion ? 'Escriba la observación después de la fecha'
                    : null;

    // Lecturas completas: TP registrada (con hora) y TC escrita.
    const lecturasHechas = lecturas ? RANGOS.reduce<number>((s, r) => s + lecturas[String(r) as Rango].filter((f) => !!f.hora && parseNum(f.tc) !== null).length, 0) : 0;
    const cumpleCalc = calc?.cumple ?? null;
    useEffect(() => {
        if (!v || !onProgreso) return;
        onProgreso({ codigo: v.codigo_equipo, nombre: v.nombre_equipo, lecturas: lecturasHechas, estado: v.estado, cumple: cumpleCalc, lista: v.estado === 'BORRADOR' && !faltaParaFirmar });
    }, [v, lecturasHechas, cumpleCalc, faltaParaFirmar, onProgreso]);

    if (cargando || !v || !lecturas || !calc) {
        return (
            <div className="flex h-full min-h-[200px] flex-1 items-center justify-center">
                <span className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            </div>
        );
    }

    const resumenAntecedentes = [
        v.patron_codigo ? `Patrón ${v.patron_codigo}` : 'Sin patrón',
        `Máx. división ${MAXIMA_DIVISION_FIJA}`,
        muestreadorNombre || v.muestreador_nombre ? `Firma ${muestreadorNombre || v.muestreador_nombre}` : 'Sin muestreador',
    ].join(' · ');

    return (
        <div ref={raizRef} className="@container flex min-h-0 flex-1 flex-col">
            {/* Encabezado de la ficha */}
            <div className={cn('flex shrink-0 flex-wrap items-center gap-3 border-b border-border', compacto ? 'bg-muted/40 px-3 py-2' : 'px-5 py-3 pr-12')}>
                {!compacto && (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <IconTemperature size={22} />
                    </div>
                )}
                <div className="min-w-0 flex-1 text-left">
                    <p className={cn('truncate font-semibold', compacto ? 'text-sm' : 'text-base')}>
                        {compacto ? v.codigo_equipo : 'OI-FoGe-39 · Verificación Intermedia de Temperatura'}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                        {compacto
                            ? `${v.nombre_equipo} · Sede ${v.sede} · ${lecturasHechas}/15 lecturas`
                            : `${v.codigo_equipo} · ${v.nombre_equipo} · Sede ${v.sede} · ${nombrePeriodo(v.periodo)} · Ficha N° ${v.id_verificacion}`}
                    </p>
                </div>
                <RelojMediciones lecturas={lecturas} editable={editable} compacto={compacto} />
                {calc.cumple !== null && compacto && <Badge variant={calc.cumple ? 'success' : 'destructive'}>{calc.cumple ? 'Cumple' : 'No cumple'}</Badge>}
                {meta && <Badge variant={meta.badge}>{meta.label}</Badge>}
                {sucio && editable && <span className="text-xs text-warning">Sin guardar</span>}
            </div>
            <Dialog open={!!esperaRango} onOpenChange={(o) => { if (!o) setEsperaRango(null); }}>
                <DialogContent className="max-w-md gap-5">
                    <DialogHeader className="items-center text-center sm:text-center">
                        <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-warning/15 text-warning">
                            <IconClock size={26} />
                        </div>
                        <DialogTitle>Mediciones de {esperaRango ? fmt1(Number(esperaRango.terminado)) : ''} °C terminadas</DialogTitle>
                        <DialogDescription>
                            Espere antes de realizar la siguiente medición: deje que el equipo y el termómetro patrón se estabilicen. Luego registre la primera lectura de ese rango; tomará la hora en que la registre.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="sm:justify-center">
                        <Button onClick={() => setEsperaRango(null)}>Entendido</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            {compacto && (
                <div className="h-1 shrink-0 bg-muted" title={`${lecturasHechas} de 15 lecturas`}>
                    <div
                        className={cn('h-full transition-all', calc.cumple === false ? 'bg-destructive' : lecturasHechas === 15 ? 'bg-success' : 'bg-primary')}
                        style={{ width: `${(lecturasHechas / 15) * 100}%` }}
                    />
                </div>
            )}

            <div className={cn('min-h-0 flex-1 overflow-y-auto bg-muted/30', compacto ? 'p-3' : 'p-4 md:p-5')}>
                {v.estado === 'ANULADA' && (
                    <p className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
                        <IconBan size={16} /> Ficha anulada{v.motivo_anulacion ? `: ${v.motivo_anulacion}` : ''}.
                    </p>
                )}
                {v.rechazo_anterior && v.estado !== 'FIRMADA' && (
                    <p className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
                        <IconBan size={16} className="mt-0.5 shrink-0 text-destructive" />
                        <span>
                            Ficha nueva por el rechazo de la N° {v.rechazo_anterior.id_verificacion}
                            {v.rechazo_anterior.nombre ? <> ({v.rechazo_anterior.nombre}, Gestión de Calidad)</> : null}. Motivo: <b>{v.rechazo_anterior.motivo || 'sin motivo'}</b>.
                        </span>
                    </p>
                )}
                {v.estado === 'RECHAZADA' && (
                    <p className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
                        <IconBan size={16} className="mt-0.5 shrink-0 text-destructive" />
                        <span>
                            Rechazada por Gestión de Calidad{v.nombre_rechazo ? <> ({v.nombre_rechazo})</> : null}. Motivo: <b>{v.motivo_rechazo || 'sin motivo'}</b>.
                            {v.id_verificacion_nueva ? <> Se creó la ficha N° {v.id_verificacion_nueva} en borrador para corregirla.</> : null} El equipo no cambió.
                        </span>
                    </p>
                )}
                {v.estado === 'PENDIENTE_VOBO' && (
                    <p className="mb-4 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm">
                        <IconSignature size={16} className="shrink-0 text-warning" />
                        <span>Firmada por <b>{v.muestreador_nombre || 'el muestreador'}</b>. Falta el <b>V°B° de Gestión de Calidad</b>: recién con él se registra en el equipo.</span>
                    </p>
                )}
                {v.estado === 'PENDIENTE_FIRMA' && (
                    <p className="mb-4 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm">
                        <IconSignature size={16} className="shrink-0 text-warning" />
                        <span>Lecturas cerradas. Falta la firma de <b>{v.muestreador_nombre || 'el muestreador'}</b>.</span>
                    </p>
                )}
                {v.estado === 'FIRMADA' && (
                    <p className="mb-4 flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-4 py-3 text-sm">
                        <IconCircleCheck size={16} className="shrink-0 text-success" />
                        <span>
                            Firmada por <b>{v.muestreador_nombre}</b>{v.nombre_vobo ? <> y con V°B° de Gestión de Calidad (<b>{v.nombre_vobo}</b>)</> : null}. El PDF quedó como documento de la revisión de {v.codigo_equipo};
                            siguiente revisión: <b>{fmtFecha(v.siguiente_verificacion)}</b>.
                        </span>
                    </p>
                )}
                {v.estado === 'VALID_TECNICA' && (
                    <p className="mb-4 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm">
                        <IconSignature size={16} className="shrink-0 text-warning" />
                        <span>
                            Verificación realizada y firmada por <b>{v.responsable_nombre || v.muestreador_nombre}</b> · <b>pendiente validación técnica</b>.
                            Ya quedó registrada en el equipo ({v.codigo_equipo}) con su nueva versión y observación; siguiente revisión: <b>{fmtFecha(v.siguiente_verificacion)}</b>.
                        </span>
                    </p>
                )}
                {v.estado === 'VALIDADA' && (
                    <p className="mb-4 flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-4 py-3 text-sm">
                        <IconCircleCheck size={16} className="shrink-0 text-success" />
                        <span>
                            Verificación realizada por <b>{v.responsable_nombre || v.muestreador_nombre}</b> y <b>validada por el Área Técnica</b>{v.nombre_vobo ? <> (<b>{v.nombre_vobo}</b>)</> : null}.
                            Registrada en {v.codigo_equipo}; siguiente revisión: <b>{fmtFecha(v.siguiente_verificacion)}</b>.
                        </span>
                    </p>
                )}

                {/* Antecedentes (B18:H28 de la hoja), con el estilo de las tarjetas de Mediciones. */}
                <section className={cn('rounded-xl border border-border bg-background', compacto ? 'p-3' : 'p-4')}>
                    <div className={cn('flex flex-wrap items-center gap-2', verAntecedentes && 'mb-3')}>
                        <button
                            type="button"
                            className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary"
                            onClick={() => setVerAntecedentes((x) => !x)}
                            title={verAntecedentes ? 'Ocultar antecedentes' : 'Ver antecedentes'}
                        >
                            <IconChevronDown size={14} className={cn('transition-transform', !verAntecedentes && '-rotate-90')} />
                            Antecedentes
                        </button>
                        {!verAntecedentes && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{resumenAntecedentes}</span>}
                        {verAntecedentes && <span className="text-xs text-muted-foreground">Termómetro verificado y termómetro patrón utilizado</span>}
                        <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                            Fecha
                            <Input type="date" className="h-8 w-40 text-sm" value={fecha} max={hoyYmd()} disabled={!editable} onChange={(e) => { setFecha(e.target.value); marcar(); }} />
                        </label>
                    </div>
                    {verAntecedentes && (
                        <>
                            <div className="grid gap-4 @4xl:grid-cols-[2fr_3fr]">
                                <Tarjeta titulo="Antecedentes del Térmómetro">
                                    <div className="-mb-px">
                                        <FilaDato label="Equipo"><span className="block truncate text-sm font-medium">{v.nombre_equipo}</span></FilaDato>
                                        <FilaDato label="Código"><span className="block text-sm font-semibold">{v.codigo_equipo}</span></FilaDato>
                                        <FilaDato label="Máxima división"><ValorFijo valor={MAXIMA_DIVISION_FIJA} /></FilaDato>
                                        <FilaDato label="Responsable / muestreador">
                                            {editable ? (
                                                <Combobox
                                                    value={idMuestreador}
                                                    onValueChange={(x) => { setIdMuestreador(x); marcar(); }}
                                                    placeholder="Opcional: muestreador que firma"
                                                    searchPlaceholder="Buscar muestreador..."
                                                    options={muestreadores.map((m) => ({ value: String(m.id_muestreador), label: `${m.nombre_muestreador}${m.habilitado !== 'S' ? ' (Inactivo)' : ''}` }))}
                                                />
                                            ) : <span className="block truncate text-sm">{v.muestreador_nombre || v.responsable_nombre || muestreadorNombre || '—'}</span>}
                                        </FilaDato>
                                    </div>
                                </Tarjeta>

                                <Tarjeta
                                    titulo="Antecedentes del Térmómetro Patrón"
                                    accion={editable && Number(idPatron) !== v.id_patron && idPatron
                                        ? <span className="flex items-center gap-1 text-[11px] text-warning"><IconInfoCircle size={12} /> Se tomará su error actual</span>
                                        : undefined}
                                >
                                    <div className="border-b border-border/60 px-3 py-2">
                                        {editable ? (
                                            <Combobox
                                                value={idPatron}
                                                onValueChange={(x) => {
                                                    setIdPatron(x);
                                                    setAntecedentes(antecedentesTexto(patrones.find((p) => String(p.id_equipo) === x)?.antecedentes));
                                                    marcar();
                                                }}
                                                placeholder="Seleccione el patrón"
                                                options={patrones.map((p) => ({ value: String(p.id_equipo), label: `${p.nombre} (${p.codigo})` }))}
                                            />
                                        ) : <span className="block text-sm font-medium">{v.patron_nombre} ({v.patron_codigo})</span>}
                                    </div>
                                    {/* 2 columnas solo si hay ancho (ventana de una ficha); en la mesa, una: cada dato se lee completo. */}
                                    <div className="-mb-px grid @2xl:grid-cols-2">
                                        {CAMPOS_PATRON.map(({ campo, label, tipo, placeholder, fijo }) => (
                                            <FilaDato key={campo} label={label} angosta={!compacto}>
                                                {fijo ? <ValorFijo valor={fijo} /> : (
                                                    <Input
                                                        type={tipo || 'text'}
                                                        className="h-8 text-sm"
                                                        value={antecedentes[campo]}
                                                        placeholder={editable && puede.patron ? placeholder : undefined}
                                                        // Lo que el patrón ya trae es fijo: solo se completa lo que falta.
                                                        disabled={!editable || !puede.patron || !!patrones.find((p) => String(p.id_equipo) === idPatron)?.antecedentes?.[campo]}
                                                        max={tipo === 'date' ? hoyYmd() : undefined}
                                                        onChange={(e) => { setAntecedentes((prev) => ({ ...prev, [campo]: e.target.value })); marcar(); }}
                                                    />
                                                )}
                                            </FilaDato>
                                        ))}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 border-t bg-muted/40 px-3 py-2">
                                        <span className="text-xs text-muted-foreground">Error</span>
                                        <div className="ml-auto grid grid-cols-3 gap-2">
                                            {RANGOS.map((r) => (
                                                <div key={r} className="min-w-[72px] rounded-md border border-border bg-background px-2 py-1 text-center">
                                                    <p className="text-[10px] text-muted-foreground">{({ 0: '0,0 °', 15: '15,0°', 30: '30,0°' } as Record<number, string>)[r]}</p>
                                                    <p className="text-sm font-bold tabular-nums">{fmt1(errPatron[r])}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </Tarjeta>
                            </div>
                            {editable && (
                                <p className="mt-2 text-[11px] text-muted-foreground">
                                    El error del patrón (el de su certificado vigente en la fecha de la verificación) se descuenta de cada lectura TP.{' '}
                                    {puede.patron
                                        ? 'Los antecedentes se guardan con el patrón: la próxima ficha que lo use los trae ya llenos.'
                                        : 'Los antecedentes del patrón los actualiza quien tiene el permiso de patrón (en «Errores de patrón»).'}
                                </p>
                            )}
                        </>
                    )}
                </section>

                {/* Mediciones */}
                <section className={cn('mt-4 rounded-xl border border-border bg-background', compacto ? 'p-3' : 'p-4')}>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-primary">Mediciones</h3>
                        <span className="text-xs text-muted-foreground">
                            Al escribir la TP se marca la hora y queda fija · TFP = TP − error patrón · Error = TC − TFP
                        </span>
                        {editable && (tpPendientes > 0 || tcPendientes > 0) && (
                            <Badge variant="warning" className="ml-auto">{Math.max(tpPendientes, tcPendientes)} lectura(s) por completar</Badge>
                        )}
                    </div>
                    <div className="grid gap-4 @6xl:grid-cols-3">
                        {RANGOS.map((r) => {
                            const k = String(r) as Rango;
                            const d = calc.rangos[r];
                            return (
                                <div key={r} className={cn('overflow-hidden rounded-lg border', d.cumple === false ? 'border-destructive/40' : 'border-border')}>
                                    <div className="flex items-center justify-between gap-2 bg-muted/60 px-3 py-2">
                                        <span className="text-sm font-semibold">{r.toFixed(1)}°C</span>
                                    </div>
                                    {/* Mismas columnas y orden que la hoja Excel (C31:H31); en gris las que se calculan. */}
                                    {/* En celular la tabla se desplaza hacia el lado en vez de apretar las celdas. */}
                                    <div className="overflow-x-auto">
                                    <table className="w-full min-w-[480px] table-fixed text-sm">
                                        <colgroup>
                                            <col className="w-6" />
                                            <col />
                                            <col className="w-[13%]" />
                                            <col className="w-[13%]" />
                                            <col />
                                            <col className="w-[15%]" />
                                            <col className="w-[13%]" />
                                        </colgroup>
                                        <thead>
                                            <tr className="border-b border-border text-[10.5px] leading-tight text-muted-foreground">
                                                <th className="py-1.5 font-medium">#</th>
                                                <th className="py-1.5 font-medium">Temperatura<br />termómetro<br />patrón (TP)</th>
                                                <th className="bg-muted/50 py-1.5 font-medium">Error<br />termometro<br />patrón</th>
                                                <th className="bg-muted/50 py-1.5 font-medium">Temperatura final<br />termómetro<br />patrón (TFP)</th>
                                                <th className="py-1.5 font-medium">Temperatura<br />termómetro<br />calibrando (TC)</th>
                                                <th className="py-1.5 font-medium">Hora</th>
                                                <th className="bg-muted/50 py-1.5 font-medium">Error de medición<br />TC-TFP</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {lecturas[k].map((f, i) => {
                                                const c = d.filas[i];
                                                const registrada = !!f.hora;
                                                const fuera = registrada && c.error !== null && Math.abs(c.error) > TOLERANCIA;
                                                // Con la 1.ª lectura del rango registrada, las demás ya muestran su hora correlativa.
                                                const primera = lecturas[k][0]?.hora;
                                                const horaFila = f.hora || (i > 0 && primera ? horaCorrelativa(primera, i) : '');
                                                return (
                                                    <tr key={i} className="border-b border-border/60 last:border-0">
                                                        <td className="text-center text-xs text-muted-foreground">{i + 1}</td>
                                                        <td className="p-1">
                                                            <CeldaTp
                                                                valor={f.tp}
                                                                registrada={registrada}
                                                                hora={f.hora}
                                                                nominal={fmt1(r)}
                                                                disabled={!editable}
                                                                onRegistrar={(x) => registrarTp(k, i, x)}
                                                                onBorrar={() => borrarTp(k, i)}
                                                                celda={`tp-${k}-${i}`}
                                                                onNavegar={navegarCelda}
                                                            />
                                                        </td>
                                                        <td className="bg-muted/50 px-1 text-center text-sm tabular-nums text-muted-foreground">{fmt1(errPatron[r])}</td>
                                                        <td className="bg-muted/50 px-1 text-center text-sm tabular-nums">{registrada ? fmt1(c.tfp) : ''}</td>
                                                        <td className="p-1"><CeldaNum value={f.tc} disabled={!editable} onChange={(x) => setTc(k, i, x)} destacar={registrada} celda={`tc-${k}-${i}`} onNavegar={navegarCelda} /></td>
                                                        <td className={cn('px-1 text-center text-xs tabular-nums', horaFila ? 'font-medium' : 'text-muted-foreground')}
                                                            title={registrada ? `TP registrada a las ${f.hora}` : horaFila ? `Hora correlativa: queda a las ${horaFila} al registrar la TP` : 'Se marca al escribir la TP'}>
                                                            {horaFila || '—'}
                                                        </td>
                                                        <td className={cn('bg-muted/50 px-1 text-center font-semibold tabular-nums', fuera && 'text-destructive')}>{registrada ? fmt1(c.error) : ''}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                    </div>
                                    <div className={cn('flex items-center justify-between border-t px-3 py-2', d.cumple === false ? 'border-destructive/30 bg-destructive/5' : d.cumple ? 'border-success/20 bg-success/5' : 'border-border bg-muted/40')}>
                                        <span className="text-xs text-muted-foreground">Promedio · FC {fmtNum(d.fc)}</span>
                                        <span className="flex items-center gap-2">
                                            <span className="text-base font-bold tabular-nums">{fmtNum(d.promedio)}</span>
                                            {d.cumple !== null && <Badge variant={d.cumple ? 'success' : 'destructive'}>{d.cumple ? 'Cumple' : 'No cumple'}</Badge>}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* Resumen y Cumple / No Cumple (E53:F61 de la hoja) + observación, con el estilo de Mediciones. */}
                <section className={cn('mt-4 rounded-xl border border-border bg-background', compacto ? 'p-3' : 'p-4')}>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-primary">Resultado</h3>
                        <span className="text-xs text-muted-foreground">
                            Rango de aceptación: Error de medición <b className="text-foreground">≤ +/- {fmt1(TOLERANCIA)}°C</b>
                        </span>
                        {calc.cumple === null && <Badge variant="outline" className="ml-auto">Se marca al completar las 15 lecturas</Badge>}
                    </div>
                    <div className="grid gap-4 @3xl:grid-cols-[minmax(240px,300px)_minmax(200px,240px)_1fr]">
                        <Tarjeta titulo="Resumen">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="border-b border-border text-[11px] text-muted-foreground">
                                        <th className="py-1.5 font-medium">Rango Temperatura</th>
                                        <th className="py-1.5 font-medium">Error</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {RANGOS.map((r) => {
                                        const d = calc.rangos[r];
                                        return (
                                            <tr key={r} className="border-b border-border/60 last:border-0">
                                                <td className="py-2 text-center font-medium">{fmt1(r)}°</td>
                                                <td className={cn('py-2 text-center font-bold tabular-nums', d.cumple === false && 'text-destructive')}>
                                                    {fmt1(d.promedio) || '—'}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </Tarjeta>

                        <Tarjeta titulo="Cumple / No Cumple">
                            {[
                                { label: 'Cumple', marcado: calc.cumple === true, tono: 'border-success/40 bg-success/15 text-success' },
                                { label: 'No Cumple', marcado: calc.cumple === false, tono: 'border-destructive/40 bg-destructive/15 text-destructive' },
                            ].map((o) => (
                                <div key={o.label} className={cn('flex items-center justify-between border-b border-border/60 px-3 py-2.5 last:border-0', o.marcado && 'bg-muted/30')}>
                                    <span className={cn('text-sm', o.marcado ? 'font-semibold' : 'text-muted-foreground')}>{o.label}</span>
                                    <span className={cn('flex h-7 w-7 items-center justify-center rounded-md border text-sm font-bold', o.marcado ? o.tono : 'border-border bg-background')}>
                                        {o.marcado ? 'X' : ''}
                                    </span>
                                </div>
                            ))}
                        </Tarjeta>

                        <Tarjeta
                            titulo="Observación"
                            accion={editable
                                ? <span className={cn('text-[11px]', lecturasCompletas && !textoObservacion ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                                    {lecturasCompletas ? (textoObservacion ? 'Obligatoria' : 'Escriba la observación después de la fecha') : 'Se fecha al completar las lecturas'}
                                </span>
                                : undefined}
                            className="flex flex-col"
                        >
                            <div className="flex flex-1 flex-col gap-1.5 p-2">
                                {/* La fecha del comienzo es fija (no se puede borrar): el cuadro solo tiene el texto. */}
                                {fechaObservacion && (
                                    <span className="flex w-fit items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-1 text-sm font-medium tabular-nums" title="Fecha de la verificación: se agrega sola y no se puede borrar">
                                        {fechaObservacion.trim()}
                                        <IconLock size={11} className="text-muted-foreground" />
                                    </span>
                                )}
                                <Textarea
                                    rows={compacto ? 3 : 5}
                                    maxLength={2000 - (fechaObservacion?.length ?? 0)}
                                    className={cn('flex-1 resize-none', editable && lecturasCompletas && !textoObservacion && 'border-destructive/50')}
                                    placeholder={lecturasCompletas ? 'Ej: Sonda nueva, cambio de cartridge, se envía a servicio técnico...' : 'Al completar las 15 lecturas se agrega la fecha y se escribe la observación.'}
                                    value={fechaObservacion ? observacion.slice(fechaObservacion.length) : observacion}
                                    disabled={!editable}
                                    onChange={(e) => { setObservacion((fechaObservacion ?? '') + e.target.value); marcar(); }}
                                />
                            </div>
                        </Tarjeta>
                    </div>
                </section>
            </div>

            {/* Acciones de esta ficha */}
            <div className={cn('flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-background', compacto ? 'px-3 py-2' : 'px-5 py-3')}>
                {/* Borrador: se elimina (no queda registro). Enviada a firma: se anula. */}
                {editable && (
                    <Button variant="ghost" size={compacto ? 'sm' : 'default'} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setEliminarAbierto(true)} disabled={!!accion} title="Eliminar esta ficha en borrador sin guardarla">
                        <IconTrash size={15} /> Eliminar
                    </Button>
                )}
                {v.estado === 'PENDIENTE_FIRMA' && puede.firmar && (
                    <Button variant="ghost" size={compacto ? 'sm' : 'default'} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setAnularAbierto(true)} disabled={!!accion}>
                        <IconBan size={15} /> Anular
                    </Button>
                )}
                {editable && sucio && (
                    <Button variant="ghost" size={compacto ? 'sm' : 'default'} onClick={descartar} disabled={!!accion} title="Volver a lo último guardado">
                        {accion === 'descartar' ? <Spinner /> : <IconRestore size={15} />} Descartar cambios
                    </Button>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-2">
                    {v.estado !== 'ANULADA' && (
                        <Button variant="outline" size={compacto ? 'sm' : 'default'} onClick={verPdf} disabled={!!accion}>
                            {accion === 'pdf' ? <Spinner /> : <IconFileTypePdf size={15} />}
                            {compacto ? 'PDF' : v.estado === 'FIRMADA' ? 'Ver PDF' : 'Vista previa PDF'}
                        </Button>
                    )}
                    {editable && (
                        <Button variant="outline" size={compacto ? 'sm' : 'default'} onClick={() => ejecutar('guardar', async () => { await guardar(); })} disabled={!!accion || !sucio}>
                            {accion === 'guardar' ? <Spinner /> : <IconDeviceFloppy size={15} />} Guardar
                        </Button>
                    )}
                    {v.estado === 'PENDIENTE_FIRMA' && puede.firmar && (
                        <Button variant="outline" size={compacto ? 'sm' : 'default'} onClick={volverBorrador} disabled={!!accion}>
                            {accion === 'volver' ? <Spinner /> : <IconArrowBackUp size={15} />} Volver a editar
                        </Button>
                    )}
                    {(editable || v.estado === 'PENDIENTE_FIRMA') && puede.firmar && (
                        <Button
                            size={compacto ? 'sm' : 'default'}
                            onClick={firmar}
                            disabled={!!accion || (editable && !!faltaParaFirmar)}
                            title={editable && faltaParaFirmar ? faltaParaFirmar : `Firmar la ficha de ${v.codigo_equipo}`}
                        >
                            {accion === 'firmar' ? <Spinner light /> : <IconSignature size={15} />} Firmar
                        </Button>
                    )}
                    {v.estado === 'PENDIENTE_FIRMA' && !puede.firmar && (
                        <Button size={compacto ? 'sm' : 'default'} variant="outline" disabled className="disabled:opacity-100" title="Firmar, anular o devolver a borrador requiere el permiso GC_VERIF_TEMP_FIRMAR">
                            <IconLock size={15} /> Pendiente de firma
                        </Button>
                    )}
                    {v.estado === 'PENDIENTE_VOBO' && puede.vobo && (
                        <>
                            <Button variant="ghost" size={compacto ? 'sm' : 'default'} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setRechazoAbierto(true)} disabled={!!accion}>
                                <IconBan size={15} /> Rechazar
                            </Button>
                            <Button size={compacto ? 'sm' : 'default'} onClick={darVobo} disabled={!!accion}>
                                {accion === 'vobo' ? <Spinner light /> : <IconCircleCheck size={15} />} Dar V°B.
                            </Button>
                        </>
                    )}
                    {v.estado === 'PENDIENTE_VOBO' && !puede.vobo && (
                        <Button size={compacto ? 'sm' : 'default'} variant="outline" disabled className="disabled:opacity-100" title="El V°B° lo da Gestión de Calidad">
                            <IconLock size={15} /> Esperando V°B° de Calidad
                        </Button>
                    )}
                    {v.estado === 'VALID_TECNICA' && puedeValidar && (
                        <Button size={compacto ? 'sm' : 'default'} onClick={validar} disabled={!!accion}>
                            {accion === 'validar' ? <Spinner light /> : <IconCircleCheck size={15} />} Validar (Área Técnica)
                        </Button>
                    )}
                    {v.estado === 'VALID_TECNICA' && !puedeValidar && (
                        <Button size={compacto ? 'sm' : 'default'} variant="outline" disabled className="disabled:opacity-100" title="La validación técnica la hace el Área Técnica">
                            <IconLock size={15} /> Pendiente validación técnica
                        </Button>
                    )}
                    {v.estado === 'VALIDADA' && (
                        <Button size={compacto ? 'sm' : 'default'} variant="outline" disabled className="border-success/40 text-success disabled:opacity-100">
                            <IconCircleCheck size={15} /> Validada
                        </Button>
                    )}
                    {v.estado === 'RECHAZADA' && (
                        <Button size={compacto ? 'sm' : 'default'} variant="outline" disabled className="border-destructive/40 text-destructive disabled:opacity-100">
                            <IconBan size={15} /> Rechazada
                        </Button>
                    )}
                    {v.estado === 'FIRMADA' && (
                        <Button size={compacto ? 'sm' : 'default'} variant="outline" disabled className="border-success/40 text-success disabled:opacity-100">
                            <IconCircleCheck size={15} /> Firmada
                        </Button>
                    )}
                </div>
            </div>

            <PdfViewerModal
                open={pdfAbierto}
                onClose={() => setPdfAbierto(false)}
                url={pdfUrl}
                title={`OI-FoGe-39 · ${v.codigo_equipo}${['FIRMADA', 'VALID_TECNICA', 'VALIDADA'].includes(v.estado) ? '' : ' (vista previa, sin firma)'}`}
            />

            <FirmaMuestreadorDialog
                verificacion={firmaAbierta ? v : null}
                onClose={() => setFirmaAbierta(false)}
                onFirmado={(d) => {
                    setFirmaAbierta(false);
                    cargarEn(d);
                    onChanged();
                    showToast({ type: 'success', message: `Ficha de ${d.codigo_equipo} firmada` });
                }}
            />

            <EliminarFichaDialog
                ficha={eliminarAbierto ? v : null}
                eliminando={accion === 'eliminar'}
                onConfirmar={eliminar}
                onCancelar={() => setEliminarAbierto(false)}
            />

            <Dialog open={rechazoAbierto} onOpenChange={(o) => { if (!o && accion !== 'rechazar') setRechazoAbierto(false); }}>
                <DialogContent className="max-w-md gap-4">
                    <DialogHeader>
                        <DialogTitle>¿Rechazar esta ficha?</DialogTitle>
                        <DialogDescription>
                            {v.codigo_equipo} · {nombrePeriodo(v.periodo)}. El equipo no cambia: la ficha queda rechazada con el motivo y se crea otra
                            en borrador con los mismos datos para corregirla. Se avisa a quien la creó, al Área Técnica y al muestreador.
                        </DialogDescription>
                    </DialogHeader>
                    <Textarea rows={3} autoFocus placeholder="Motivo del rechazo (obligatorio)" value={motivoRechazo} onChange={(e) => setMotivoRechazo(e.target.value)} className="resize-none" />
                    <DialogFooter className="gap-2">
                        <Button variant="outline" onClick={() => setRechazoAbierto(false)} disabled={accion === 'rechazar'}>Cancelar</Button>
                        <Button variant="destructive" onClick={rechazar} disabled={motivoRechazo.trim().length < 3 || accion === 'rechazar'}>
                            {accion === 'rechazar' ? <Spinner light /> : <IconBan size={15} />} Rechazar ficha
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={anularAbierto} onOpenChange={(o) => { if (!o && accion !== 'anular') setAnularAbierto(false); }}>
                <DialogContent className="max-w-md gap-4">
                    <DialogHeader>
                        <DialogTitle>¿Anular esta ficha?</DialogTitle>
                        <DialogDescription>{v.codigo_equipo} · {nombrePeriodo(v.periodo)}. La ficha queda registrada como anulada y no afecta al equipo.</DialogDescription>
                    </DialogHeader>
                    <Textarea rows={3} autoFocus placeholder="Motivo de la anulación (obligatorio)" value={motivoAnular} onChange={(e) => setMotivoAnular(e.target.value)} className="resize-none" />
                    <DialogFooter className="gap-2">
                        <Button variant="outline" onClick={() => setAnularAbierto(false)} disabled={accion === 'anular'}>Cancelar</Button>
                        <Button variant="destructive" onClick={anular} disabled={!motivoAnular.trim() || accion === 'anular'}>
                            {accion === 'anular' ? <Spinner light /> : <IconBan size={15} />} Anular ficha
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
});
FichaTempPanel.displayName = 'FichaTempPanel';

// Confirmación para eliminar una ficha en borrador (desde la ficha o desde la lista).
export const EliminarFichaDialog: React.FC<{
    ficha: { codigo_equipo: string; nombre_equipo?: string; periodo: string; estado?: string } | null;
    eliminando: boolean; onConfirmar: () => void; onCancelar: () => void;
}> = ({ ficha, eliminando, onConfirmar, onCancelar }) => (
    <Dialog open={!!ficha} onOpenChange={(o) => { if (!o && !eliminando) onCancelar(); }}>
        <DialogContent className="max-w-md gap-5" showCloseButton={!eliminando}>
            <DialogHeader className="items-center text-center sm:text-center">
                <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                    <IconTrash size={24} />
                </div>
                <DialogTitle>¿Eliminar la ficha de {ficha?.codigo_equipo}?</DialogTitle>
                <DialogDescription>
                    {ficha?.nombre_equipo ? `${ficha.nombre_equipo} · ` : ''}{ficha ? nombrePeriodo(ficha.periodo) : ''}.
                    {ficha?.estado && ficha.estado !== 'BORRADOR' ? (
                        <>
                            Eliminación de Informática: la ficha ({ficha.estado.replace('_', ' ').toLowerCase()}) se borra por completo, sin dejar registro, y se puede volver a crear.
                            {ficha.estado === 'FIRMADA' && <b className="mt-2 block text-destructive">Ya está firmada: lo que aplicó al equipo (errores, FC, próxima verificación y la línea del historial) no se deshace; corríjalo en el equipo si hace falta.</b>}
                        </>
                    ) : (
                        <>Se borra todo lo ingresado (lecturas, antecedentes y observación) y no queda guardada. El equipo no cambia y se puede volver a crear su ficha.</>
                    )}
                </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:justify-center">
                <Button variant="outline" onClick={onCancelar} disabled={eliminando}>Cancelar</Button>
                <Button variant="destructive" onClick={onConfirmar} disabled={eliminando}>
                    {eliminando ? <Spinner light /> : <IconTrash size={15} />} Eliminar ficha
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
);

// Confirmación para eliminar varias fichas en borrador a la vez (desde la lista).
export const EliminarFichasDialog: React.FC<{
    fichas: { id_verificacion: number; codigo_equipo: string }[] | null;
    omitidas: number; eliminando: boolean; onConfirmar: () => void; onCancelar: () => void;
}> = ({ fichas, omitidas, eliminando, onConfirmar, onCancelar }) => {
    const n = fichas?.length ?? 0;
    const muestra = (fichas ?? []).slice(0, 8).map((f) => f.codigo_equipo);
    return (
        <Dialog open={!!fichas} onOpenChange={(o) => { if (!o && !eliminando) onCancelar(); }}>
            <DialogContent className="max-w-md gap-5" showCloseButton={!eliminando}>
                <DialogHeader className="items-center text-center sm:text-center">
                    <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                        <IconTrash size={24} />
                    </div>
                    <DialogTitle>¿Eliminar {n} ficha{n === 1 ? '' : 's'} en borrador?</DialogTitle>
                    <DialogDescription>
                        {muestra.join(', ')}{n > muestra.length ? ` y ${n - muestra.length} más` : ''}.
                        Se borra todo lo ingresado en ellas y no quedan guardadas. Los equipos no cambian y se pueden volver a crear sus fichas.
                        {omitidas > 0 && <><br /><br />{omitidas} de las seleccionadas ya están pendientes de firma: esas no se eliminan (se anulan desde la ficha).</>}
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter className="gap-2 sm:justify-center">
                    <Button variant="outline" onClick={onCancelar} disabled={eliminando}>Cancelar</Button>
                    <Button variant="destructive" onClick={onConfirmar} disabled={eliminando || n === 0}>
                        {eliminando ? <Spinner light /> : <IconTrash size={15} />} Eliminar {n} ficha{n === 1 ? '' : 's'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

// Ventana "¿Hay cambios sin guardar?" al cerrar (una ficha o la mesa completa).
const ConfirmarCierre: React.FC<{
    open: boolean; detalle: React.ReactNode; guardando: boolean;
    onGuardarYCerrar: () => void; onCerrarSinGuardar: () => void; onSeguir: () => void;
}> = ({ open, detalle, guardando, onGuardarYCerrar, onCerrarSinGuardar, onSeguir }) => (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !guardando) onSeguir(); }}>
        <DialogContent className="max-w-md gap-5" showCloseButton={!guardando}>
            <DialogHeader className="items-center text-center sm:text-center">
                <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-warning/15 text-warning">
                    <IconAlertTriangle size={24} />
                </div>
                <DialogTitle>Hay cambios sin guardar</DialogTitle>
                <DialogDescription>{detalle}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
                <Button onClick={onGuardarYCerrar} disabled={guardando}>
                    {guardando ? <Spinner light /> : <IconDeviceFloppy size={15} />}
                    {guardando ? 'Guardando...' : 'Guardar y cerrar'}
                </Button>
                <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onCerrarSinGuardar} disabled={guardando}>
                    Cerrar sin guardar
                </Button>
                <Button variant="ghost" onClick={onSeguir} disabled={guardando}>Seguir editando</Button>
            </div>
        </DialogContent>
    </Dialog>
);

interface Props {
    idVerificacion: number | null;
    onClose: () => void;
    onChanged: () => void;
}

// Una ficha sola, en ventana completa.
export const VerificacionTempEditor: React.FC<Props> = ({ idVerificacion, onClose, onChanged }) => {
    const { showToast } = useToast();
    const panelRef = useRef<FichaTempPanelHandle>(null);
    const [sucio, setSucio] = useState(false);
    const [confirmar, setConfirmar] = useState(false);
    const [guardando, setGuardando] = useState(false);

    useEffect(() => { setSucio(false); setConfirmar(false); }, [idVerificacion]);

    const cerrar = () => { if (sucio) setConfirmar(true); else onClose(); };
    const guardarYCerrar = async () => {
        setGuardando(true);
        try {
            await panelRef.current?.guardar();
            setConfirmar(false);
            onClose();
        } catch (err) {
            showToast({ type: 'error', message: mensajeError(err, 'No se pudo guardar la ficha') });
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open={!!idVerificacion} onOpenChange={(open) => { if (!open) cerrar(); }}>
            <DialogContent className="flex h-[95vh] w-[98vw] max-w-[1680px] flex-col gap-0 overflow-hidden p-0">
                <DialogTitle className="sr-only">OI-FoGe-39 · Verificación Intermedia de Temperatura</DialogTitle>
                <DialogDescription className="sr-only">Ficha de verificación de temperatura</DialogDescription>
                {idVerificacion && (
                    <FichaTempPanel ref={panelRef} idVerificacion={idVerificacion} onChanged={onChanged} onSucioChange={setSucio} onAnulada={onClose} onEliminada={onClose} />
                )}
            </DialogContent>
            <ConfirmarCierre
                open={confirmar}
                detalle="Modificó la ficha y aún no la guardó. Si cierra sin guardar, se perderán los datos ingresados desde el último guardado."
                guardando={guardando}
                onGuardarYCerrar={guardarYCerrar}
                onCerrarSinGuardar={() => { setConfirmar(false); onClose(); }}
                onSeguir={() => setConfirmar(false)}
            />
        </Dialog>
    );
};

// Mesa de trabajo: varias fichas lado a lado para llenar los equipos que están
// en la mesa al mismo tiempo. Cada ficha se guarda y se firma por separado; al
// firmar una, las demás siguen abiertas.
// Cuántas fichas se ven a la vez en la mesa (se recuerda en este navegador).
const CLAVE_POR_VISTA = 'adlone:mesa-temp:por-vista';
const leerPorVista = () => {
    try { const n = Number(localStorage.getItem(CLAVE_POR_VISTA)); return [1, 2, 3, 4].includes(n) ? n : 3; } catch { return 3; }
};
const GAP_MESA = 12;

// Color del avance de una ficha en la tira de la mesa.
const tonoFicha = (p?: ProgresoFicha) => {
    if (!p) return { punto: 'bg-muted-foreground/30', barra: 'bg-primary', texto: 'Cargando' };
    if (p.estado === 'FIRMADA') return { punto: 'bg-success', barra: 'bg-success', texto: 'Firmada' };
    if (p.estado === 'ANULADA') return { punto: 'bg-muted-foreground/40', barra: 'bg-muted-foreground/40', texto: 'Anulada' };
    if (p.cumple === false) return { punto: 'bg-destructive', barra: 'bg-destructive', texto: 'No cumple' };
    if (p.estado === 'PENDIENTE_FIRMA') return { punto: 'bg-warning', barra: 'bg-warning', texto: 'Pendiente de firma' };
    if (p.estado === 'PENDIENTE_VOBO') return { punto: 'bg-warning', barra: 'bg-warning', texto: 'Pendiente V°B° Calidad' };
    if (p.estado === 'RECHAZADA') return { punto: 'bg-destructive', barra: 'bg-destructive', texto: 'Rechazada' };
    if (p.lista) return { punto: 'bg-primary', barra: 'bg-success', texto: 'Lista para firmar' };
    return { punto: p.lecturas > 0 ? 'bg-primary/60' : 'bg-muted-foreground/30', barra: 'bg-primary', texto: p.lecturas > 0 ? 'En curso' : 'Sin empezar' };
};

export const MesaVerificacionTemp: React.FC<{ ids: number[]; onClose: () => void; onChanged: () => void; onQuitar: (id: number) => void }> = ({ ids, onClose, onChanged, onQuitar }) => {
    const { showToast } = useToast();
    const refs = useRef<Record<number, FichaTempPanelHandle | null>>({});
    const columnas = useRef<Record<number, HTMLDivElement | null>>({});
    const [sucias, setSucias] = useState<Record<number, boolean>>({});
    const [progreso, setProgreso] = useState<Record<number, ProgresoFicha>>({});
    const [activa, setActiva] = useState<number | null>(null);
    const [porVista, setPorVista] = useState(leerPorVista);
    const [confirmar, setConfirmar] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [guardandoTodo, setGuardandoTodo] = useState(false);

    useEffect(() => { setSucias({}); setConfirmar(false); }, [ids]);

    const cambiar = useMemo(
        () => Object.fromEntries(ids.map((id) => [id, (s: boolean) => setSucias((prev) => (prev[id] === s ? prev : { ...prev, [id]: s }))])),
        [ids],
    ) as Record<number, (s: boolean) => void>;
    const reportar = useMemo(
        () => Object.fromEntries(ids.map((id) => [id, (p: ProgresoFicha) => setProgreso((prev) => ({ ...prev, [id]: p }))])),
        [ids],
    ) as Record<number, (p: ProgresoFicha) => void>;

    // En celular, una ficha a la vez a todo el ancho (se pasa de una a otra con la tira o deslizando).
    const ancho = useMediaQuery('(min-width: 640px)');
    const vista = ancho ? Math.min(porVista, Math.max(ids.length, 1)) : 1;
    const elegirVista = (n: number) => {
        setPorVista(n);
        try { localStorage.setItem(CLAVE_POR_VISTA, String(n)); } catch { /* sin almacenamiento */ }
    };
    const ir = (id: number) => {
        columnas.current[id]?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
        setActiva(id);
    };

    const avances = ids.map((id) => progreso[id]);
    const firmadas = avances.filter((p) => p?.estado === 'FIRMADA').length;
    const listas = avances.filter((p) => p?.lista).length;
    const lecturasTotal = avances.reduce((s, p) => s + (p?.lecturas ?? 0), 0);

    const pendientes = ids.filter((id) => sucias[id]);
    const guardarTodo = async () => {
        setGuardandoTodo(true);
        try {
            for (const id of pendientes) await refs.current[id]?.guardar();
            showToast({ type: 'success', message: `${pendientes.length} ficha${pendientes.length === 1 ? '' : 's'} guardada${pendientes.length === 1 ? '' : 's'}` });
        } catch (err) {
            showToast({ type: 'error', message: mensajeError(err, 'No se pudo guardar una de las fichas') });
        } finally {
            setGuardandoTodo(false);
        }
    };
    const cerrar = () => { if (pendientes.length) setConfirmar(true); else onClose(); };
    const guardarYCerrar = async () => {
        setGuardando(true);
        try {
            for (const id of pendientes) await refs.current[id]?.guardar();
            setConfirmar(false);
            onClose();
        } catch (err) {
            showToast({ type: 'error', message: mensajeError(err, 'No se pudo guardar una de las fichas') });
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open={ids.length > 0} onOpenChange={(open) => { if (!open) cerrar(); }}>
            <DialogContent className="flex h-[96vh] w-[99vw] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
                <DialogHeader className="shrink-0 space-y-0 border-b border-border px-5 py-3 pr-12">
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <IconLayoutColumns size={20} />
                        </div>
                        <div className="min-w-0 flex-1 text-left">
                            <DialogTitle className="text-base">Mesa de verificación · {ids.length} equipo{ids.length === 1 ? '' : 's'}</DialogTitle>
                            <DialogDescription className="text-xs">
                                Cada TP marca su hora al escribirla y se guarda sola; cada equipo se firma por separado.
                            </DialogDescription>
                        </div>
                        {/* Avance general */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                            <div className="flex flex-col items-end gap-1">
                                <span className="text-muted-foreground"><b className="tabular-nums text-foreground">{lecturasTotal}</b> de {ids.length * 15} lecturas</span>
                                <span className="h-1.5 w-36 overflow-hidden rounded-full bg-muted">
                                    <span className="block h-full rounded-full bg-primary transition-all" style={{ width: `${ids.length ? (lecturasTotal / (ids.length * 15)) * 100 : 0}%` }} />
                                </span>
                            </div>
                            <span className="hidden h-8 w-px bg-border sm:block" />
                            <span className="text-muted-foreground"><b className="tabular-nums text-foreground">{listas}</b> lista{listas === 1 ? '' : 's'} para firmar</span>
                            <span className="text-muted-foreground"><b className="tabular-nums text-success">{firmadas}</b> firmada{firmadas === 1 ? '' : 's'}</span>
                        </div>
                        {ids.length > 1 && ancho && (
                            <div className="flex items-center gap-1.5">
                                <span className="text-xs text-muted-foreground">Ver</span>
                                <div className="flex rounded-md border border-border p-0.5">
                                    {[1, 2, 3, 4].filter((n) => n <= ids.length).map((n) => (
                                        <button
                                            key={n}
                                            type="button"
                                            onClick={() => elegirVista(n)}
                                            aria-pressed={vista === n}
                                            title={`Ver ${n} ficha${n === 1 ? '' : 's'} a la vez`}
                                            className={cn('h-7 min-w-7 rounded px-2 text-xs font-medium tabular-nums transition-colors', vista === n ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}
                                        >
                                            {n}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {pendientes.length > 0 && (
                            <Button size="sm" variant="outline" onClick={guardarTodo} disabled={guardandoTodo}>
                                {guardandoTodo ? <Spinner /> : <IconDeviceFloppy size={15} />} Guardar todo ({pendientes.length})
                            </Button>
                        )}
                    </div>
                </DialogHeader>

                {/* Tira de fichas: avance de cada una; al presionarla se va a su columna. */}
                {ids.length > 1 && (
                    <div className="flex shrink-0 gap-2 overflow-x-auto border-b border-border bg-background px-5 py-2">
                        {ids.map((id) => {
                            const p = progreso[id];
                            const t = tonoFicha(p);
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => ir(id)}
                                    title={`${p ? `${p.codigo} · ${p.nombre}` : `Ficha N° ${id}`} — ${t.texto}${sucias[id] ? ' · sin guardar' : ''}`}
                                    className={cn(
                                        'flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors hover:bg-muted',
                                        activa === id ? 'border-primary bg-primary/5' : 'border-border',
                                    )}
                                >
                                    <span className={cn('h-2 w-2 shrink-0 rounded-full', t.punto)} />
                                    <span className="flex flex-col gap-1">
                                        <span className="font-mono text-xs font-semibold leading-none">{p?.codigo ?? `Ficha ${id}`}</span>
                                        <span className="flex items-center gap-1.5">
                                            <span className="h-1 w-14 overflow-hidden rounded-full bg-muted">
                                                <span className={cn('block h-full rounded-full transition-all', t.barra)} style={{ width: `${((p?.lecturas ?? 0) / 15) * 100}%` }} />
                                            </span>
                                            <span className="text-[10px] leading-none tabular-nums text-muted-foreground">
                                                {p?.estado === 'FIRMADA' ? 'Firmada' : `${p?.lecturas ?? 0}/15`}
                                            </span>
                                        </span>
                                    </span>
                                    {sucias[id] && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />}
                                </button>
                            );
                        })}
                    </div>
                )}

                <div className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto bg-muted/40 p-3 scroll-pl-3" style={{ gap: GAP_MESA }}>
                    {ids.map((id) => (
                        <div
                            key={id}
                            ref={(el) => { columnas.current[id] = el; }}
                            onFocusCapture={() => setActiva(id)}
                            style={{ width: `calc((100% - ${(vista - 1) * GAP_MESA}px) / ${vista})` }}
                            className={cn(
                                'flex min-h-0 shrink-0 snap-start flex-col sm:min-w-[440px] overflow-hidden rounded-xl border bg-background shadow-sm transition-shadow',
                                activa === id ? 'border-primary/50 ring-2 ring-primary/15' : 'border-border',
                            )}
                        >
                            <FichaTempPanel
                                ref={(h) => { refs.current[id] = h; }}
                                idVerificacion={id}
                                compacto
                                onChanged={onChanged}
                                onSucioChange={cambiar[id]}
                                onProgreso={reportar[id]}
                                onEliminada={() => onQuitar(id)}
                            />
                        </div>
                    ))}
                </div>
            </DialogContent>
            <ConfirmarCierre
                open={confirmar}
                detalle={`Hay ${pendientes.length} ficha(s) con cambios sin guardar. Si cierra sin guardar, se perderán los datos ingresados desde el último guardado.`}
                guardando={guardando}
                onGuardarYCerrar={guardarYCerrar}
                onCerrarSinGuardar={() => { setConfirmar(false); onClose(); }}
                onSeguir={() => setConfirmar(false)}
            />
        </Dialog>
    );
};

// Tarjeta con barra de título gris, igual a las de cada rango en Mediciones.
const Tarjeta: React.FC<{ titulo: React.ReactNode; accion?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ titulo, accion, className, children }) => (
    <div className={cn('overflow-hidden rounded-lg border border-border', className)}>
        <div className="flex min-h-[40px] items-center justify-between gap-2 bg-muted/60 px-3 py-2">
            <span className="text-sm font-semibold">{titulo}</span>
            {accion}
        </div>
        {children}
    </div>
);

// Fila etiqueta / valor con separador suave, como las filas de lecturas.
const FilaDato: React.FC<{ label: string; angosta?: boolean; children: React.ReactNode }> = ({ label, angosta, children }) => (
    <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5">
        <span className={cn('shrink-0 text-xs text-muted-foreground', angosta ? 'w-28' : 'w-36')}>{label}</span>
        <div className="min-w-0 flex-1">{children}</div>
    </div>
);

// Valor fijo del formulario (no se edita).
const ValorFijo: React.FC<{ valor: string }> = ({ valor }) => (
    <span className="flex h-8 items-center gap-1.5 text-sm font-semibold" title="Valor fijo del formulario, no se modifica">
        {valor}
        <IconLock size={12} className="text-muted-foreground" />
    </span>
);

// Formato de la planilla (#,##0.0): siempre 1 decimal.
const fmt1 = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(Number(n))
    ? ''
    : (Math.round(Number(n) * 10) / 10 + 0).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

// TP: mientras no se registra, la celda está vacía (el nominal del rango queda
// de guía). Al confirmar con Enter o al salir de la celda se registra: la fila
// toma la hora actual y la TP queda bloqueada. No se edita: solo se puede
// borrar con la × (borra también la hora) y volver a escribir.
const CeldaTp: React.FC<{
    valor: string; registrada: boolean; hora: string; nominal: string; disabled?: boolean;
    onRegistrar: (v: string) => void; onBorrar: () => void; celda: string; onNavegar: (celda: string, paso: 1 | -1) => void;
}> = ({ valor, registrada, hora, nominal, disabled, onRegistrar, onBorrar, celda, onNavegar }) => {
    const [borrador, setBorrador] = useState('');
    if (registrada) {
        return (
            <div className="group relative flex h-8 items-center justify-center gap-1 rounded-md bg-muted/50 px-1.5 text-sm font-medium tabular-nums" title={`Registrada a las ${hora}. No se puede modificar.`}>
                {valor}
                <IconLock size={11} className="shrink-0 text-muted-foreground" />
                {!disabled && (
                    <button
                        type="button"
                        onClick={onBorrar}
                        className="absolute right-1 flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                        title="Borrar esta TP y su hora para volver a registrarla"
                        aria-label="Borrar temperatura TP"
                    >
                        <IconX size={13} />
                    </button>
                )}
            </div>
        );
    }
    const registrar = () => {
        if (parseNum(borrador) !== null) onRegistrar(borrador);
        setBorrador('');
    };
    return (
        <Input
            inputMode="decimal"
            data-celda={celda}
            title="Escriba la temperatura del patrón: al confirmarla se marca la hora y queda fija."
            className={cn('h-8 px-1.5 text-center text-sm tabular-nums', !disabled && 'border-primary/40 bg-primary/5')}
            value={borrador}
            placeholder={nominal}
            disabled={disabled}
            onBlur={registrar}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Tab') {
                    if (e.key === 'Enter') e.preventDefault();
                    registrar();
                    if (e.key === 'Enter') onNavegar(celda, 1);
                }
                if (e.key === 'ArrowUp') { e.preventDefault(); onNavegar(celda, -1); }
            }}
            onChange={(e) => setBorrador(e.target.value.replace(/[^0-9.,-]/g, ''))}
        />
    );
};

// TC: celda numérica libre. Enter / flecha abajo pasan a la TP de la lectura
// siguiente; flecha arriba, a la TC anterior.
const CeldaNum: React.FC<{
    value: string; onChange: (v: string) => void; disabled?: boolean; destacar?: boolean;
    celda: string; onNavegar: (celda: string, paso: 1 | -1) => void;
}> = ({ value, onChange, disabled, destacar, celda, onNavegar }) => (
    <Input
        inputMode="decimal"
        data-celda={celda}
        className={cn('h-8 px-1.5 text-center text-sm tabular-nums', destacar && !value && !disabled && 'border-primary/40 bg-primary/5')}
        value={value}
        disabled={disabled}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); onNavegar(celda, 1); }
            if (e.key === 'ArrowUp') { e.preventDefault(); onNavegar(celda, -1); }
        }}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.,-]/g, ''))}
    />
);

const Spinner: React.FC<{ light?: boolean }> = ({ light }) => (
    <span className={cn('h-3.5 w-3.5 animate-spin rounded-full border-2 border-t-transparent', light ? 'border-primary-foreground' : 'border-current')} />
);
