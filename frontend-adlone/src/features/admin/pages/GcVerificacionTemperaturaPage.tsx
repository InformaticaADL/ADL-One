import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IconFilePlus, IconSearch, IconFileTypePdf, IconPencil, IconEye, IconSignature, IconLayoutColumns, IconX, IconTrash, IconThermometer, IconListDetails, IconDevices, IconQrcode, IconCircleCheck, IconUsers, IconFileSpreadsheet } from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { BotonRecargar } from '../../../components/common/BotonRecargar';
import { SeccionRecargable } from '../../../components/common/SeccionRecargable';
import { useRecargaSeccion, filaAnimada } from '../../../components/common/useRecargaSeccion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useToast } from '../../../contexts/ToastContext';
import { useNavStore } from '../../../store/navStore';
import PdfViewerModal from '../../facturacion/components/PdfViewerModal';
import { FichasEquipoDialog } from '../components/FichasEquipoDialog';
import { verificacionTemperaturaService as api, type VerificacionResumen, type EstadoVerificacion } from '../services/verificacionTemperatura.service';
import { ESTADO_META, fmtFecha, fmtErr, hoyYmd, nombrePeriodo } from '../utils/verificacionTemperatura';
import { VerificacionTempEditor, MesaVerificacionTemp, EliminarFichaDialog, EliminarFichasDialog } from '../components/verificacion-temperatura/VerificacionTempEditor';
import { CrearFichasDialog } from '../components/verificacion-temperatura/CrearFichasDialog';
import { ErroresPatronPanel } from '../components/verificacion-temperatura/ErroresPatronPanel';
import { BotonFormatoFicha } from '../components/BotonFormatoFicha';
import { useSedesAlcance } from '../utils/useSedesAlcance';
import { QrMovilDialog } from '../components/verificacion-temperatura/QrMovilDialog';
import { getNotificationSocket } from '../../../store/notificationStore';
import { useAuth } from '../../../contexts/AuthContext';
import { PERMISOS_GC } from '../utils/permisosGc';

interface Props {
    onBack: () => void;
}

type FiltroEstado = '' | EstadoVerificacion | 'NO_CUMPLE';
const SEDES = ['PM', 'VI', 'AY', 'PA'];
// Fichas que se pueden llevar a la mesa de trabajo (las que aún se llenan o firman).
const ABIERTA = (e: EstadoVerificacion) => e === 'BORRADOR' || e === 'PENDIENTE_FIRMA';
// La mesa se desplaza hacia el lado, así que caben varias; sobre este máximo se abren las primeras.
const MAX_MESA = 12;

// Sección de Gestión de Calidad que reemplaza la planilla "Guia - Verificación
// Temperatura <mes>.xlsx": cada fila es una ficha OI-FoGe-39 (lo que antes era
// una hoja por equipo) y la tabla hace de hoja "Resumen".
// Vista previa (junto a «Ver / Llenar»): responsable del equipo y responsable de la verificación,
// sin abrir la ficha.
const PreviewResponsables: React.FC<{ f: VerificacionResumen }> = ({ f }) => (
    <Popover>
        <PopoverTrigger asChild>
            <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                onClick={(e) => e.stopPropagation()}
                title="Ver responsables"
                aria-label="Ver responsables del equipo y de la verificación"
            >
                <IconUsers size={16} className="text-muted-foreground" />
            </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64" onClick={(e) => e.stopPropagation()}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{f.codigo_equipo}</p>
            <div className="space-y-2 text-sm">
                <div>
                    <p className="text-xs text-muted-foreground">Responsable del equipo</p>
                    <p className="font-medium">{f.muestreador_nombre || '—'}</p>
                </div>
                <div>
                    <p className="text-xs text-muted-foreground">Responsable de la verificación</p>
                    <p className="font-medium">{f.responsable_nombre || '—'}</p>
                </div>
            </div>
        </PopoverContent>
    </Popover>
);

export const GcVerificacionTemperaturaPage: React.FC<Props> = ({ onBack }) => {
    const { setActiveSubmodule, verifTempPendienteId, setVerifTempPendienteId } = useNavStore();
    const { showToast } = useToast();
    const [periodos, setPeriodos] = useState<{ periodo: string; total: number; firmadas: number }[]>([]);
    const [periodo, setPeriodo] = useState(hoyYmd().slice(0, 7));
    const [fichas, setFichas] = useState<VerificacionResumen[]>([]);
    const [cargando, setCargando] = useState(false);
    const [estado, setEstado] = useState<FiltroEstado>('');
    const [sede, setSede] = useState('');
    // Quien solo ve sus equipos ve solo sus sedes (p. ej. VI); con una sola, queda elegida.
    const sedesAlcance = useSedesAlcance(SEDES);
    useEffect(() => { if (sedesAlcance.unica) setSede(sedesAlcance.unica); }, [sedesAlcance.unica]);
    const [busqueda, setBusqueda] = useState('');
    const [abierta, setAbierta] = useState<number | null>(null);
    // Llegó desde un aviso (V°B° pendiente, con V°B° o rechazada): se abre esa ficha.
    useEffect(() => {
        if (verifTempPendienteId) {
            setAbierta(verifTempPendienteId);
            setVerifTempPendienteId(null);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [verifTempPendienteId]);
    const [crearAbierto, setCrearAbierto] = useState(false);
    const [exportando, setExportando] = useState(false);
    const [pdf, setPdf] = useState<{ url: string; titulo: string } | null>(null);
    // Ficha técnica del equipo (OI-FoGe-22): incluye sus verificaciones firmadas.
    const [fichaTecnica, setFichaTecnica] = useState<{ id: number; codigo: string } | null>(null);
    // Fichas del periodo o la hoja "Resumen" con estadística y gráficos.
    const [vista, setVista] = useState<'fichas' | 'patron'>('fichas');
    const [recargaPatron, setRecargaPatron] = useState(0);
    // Selección para la mesa de trabajo (varios equipos a la vez).
    const [seleccion, setSeleccion] = useState<number[]>([]);
    const [mesa, setMesa] = useState<number[]>([]);
    // Ficha en borrador que se quiere eliminar (descartar lo que se estaba llenando).
    const [aEliminar, setAEliminar] = useState<VerificacionResumen | null>(null);
    const [eliminando, setEliminando] = useState(false);
    // Eliminar una ficha (sin observación) es solo para Informática, para limpiar pruebas en cualquier estado.
    // Gestión de Calidad no puede eliminar fichas, ni siquiera en borrador.
    const { hasPermission } = useAuth();
    const eliminaTodo = hasPermission(PERMISOS_GC.VERIF_TEMP_ELIMINAR);
    const puedeEliminar = eliminaTodo;
    // Área Técnica: solo valida. No tiene el permiso base (crear/llenar/firmar), así que ve una vista reducida:
    // sin crear fichas, sin QR, sin formato de ficha, sin errores de patrón; de cada ficha solo «Ver» (PDF) y, si
    // está pendiente de validación técnica, «Validar».
    const puedeBase = hasPermission('GC_VERIF_TEMP');
    const puedeValidar = hasPermission('GC_VERIF_TEMP_VALIDAR');
    const soloValidacion = !puedeBase && puedeValidar;
    const [validando, setValidando] = useState<number | null>(null);
    const validarFicha = async (f: VerificacionResumen) => {
        setValidando(f.id_verificacion);
        try {
            await api.validarTecnica(f.id_verificacion);
            showToast({ type: 'success', message: `Verificación de ${f.codigo_equipo} validada` });
            cargar();
        } catch (err) {
            const mensaje = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            showToast({ type: 'error', message: mensaje || 'No se pudo validar la ficha' });
        } finally {
            setValidando(null);
        }
    };
    // Eliminación en lote de las seleccionadas (solo las que siguen en borrador).
    const [loteAbierto, setLoteAbierto] = useState(false);

    const eliminar = async () => {
        if (!aEliminar) return;
        setEliminando(true);
        try {
            if (aEliminar.estado === 'BORRADOR') await api.eliminar(aEliminar.id_verificacion);
            else await api.eliminarDefinitivo(aEliminar.id_verificacion);
            showToast({ type: 'success', message: `Ficha de ${aEliminar.codigo_equipo} eliminada` });
            setSeleccion((prev) => prev.filter((id) => id !== aEliminar.id_verificacion));
            setAEliminar(null);
            cargar();
        } catch (err) {
            const mensaje = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            showToast({ type: 'error', message: mensaje || 'No se pudo eliminar la ficha' });
        } finally {
            setEliminando(false);
        }
    };

    // → true si leyó las fichas (el botón «Actualizar» muestra «Actualizado» solo entonces).
    const cargar = useCallback(async () => {
        setCargando(true);
        try {
            const [lista, pers] = await Promise.all([api.listar({ periodo: periodo || undefined }), api.periodos()]);
            setFichas(lista);
            setPeriodos(pers);
            return true;
        } catch (err) {
            const mensaje = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            showToast({ type: 'error', message: mensaje || 'No se pudieron cargar las verificaciones' });
            return false;
        } finally {
            setCargando(false);
        }
    }, [periodo, showToast]);
    // «Actualizar» recarga solo las fichas: se atenúan con una barra arriba y las filas vuelven a entrar animadas.
    const { recargando, version, recargar } = useRecargaSeccion(cargar);

    useEffect(() => { cargar(); }, [cargar]);

    // Tiempo real: cualquier ficha creada, llenada o firmada (desde ADL One o desde el celular) recarga la lista.
    useEffect(() => {
        const socket = getNotificationSocket();
        if (!socket) return;
        let espera: ReturnType<typeof setTimeout> | null = null;
        const alCambiar = () => {
            if (espera) clearTimeout(espera);
            espera = setTimeout(() => { cargar(); }, 800);
        };
        socket.on('verificacionTemperatura:cambio', alCambiar);
        return () => { socket.off('verificacionTemperatura:cambio', alCambiar); if (espera) clearTimeout(espera); };
    }, [cargar]);
    const [qrAbierto, setQrAbierto] = useState(false);
    useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);

    const visibles = useMemo(() => {
        const q = busqueda.trim().toLowerCase();
        return fichas.filter((f) => {
            if (estado === 'NO_CUMPLE' ? f.cumple !== 'N' : estado && f.estado !== estado) return false;
            if (sede && f.sede !== sede) return false;
            if (q && !`${f.codigo_equipo} ${f.nombre_equipo} ${f.muestreador_nombre || ''}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [fichas, estado, sede, busqueda]);

    // Al cambiar de periodo o recargar, se descartan las que ya no se pueden abrir.
    useEffect(() => {
        setSeleccion((prev) => prev.filter((id) => fichas.some((f) => f.id_verificacion === id && ABIERTA(f.estado))));
    }, [fichas]);

    const alternar = (id: number) => setSeleccion((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    const seleccionables = visibles.filter((f) => ABIERTA(f.estado));
    const todasMarcadas = seleccionables.length > 0 && seleccionables.every((f) => seleccion.includes(f.id_verificacion));
    const algunaMarcada = seleccionables.some((f) => seleccion.includes(f.id_verificacion));
    const seleccionadas = fichas.filter((f) => seleccion.includes(f.id_verificacion));
    const borradoresSel = seleccionadas.filter((f) => f.estado === 'BORRADOR');

    const eliminarLote = async () => {
        setEliminando(true);
        const res = await Promise.allSettled(borradoresSel.map((f) => api.eliminar(f.id_verificacion)));
        const ok = borradoresSel.filter((_, i) => res[i].status === 'fulfilled').map((f) => f.id_verificacion);
        const fallidas = res.length - ok.length;
        if (ok.length) showToast({ type: 'success', message: `${ok.length} ficha${ok.length === 1 ? '' : 's'} eliminada${ok.length === 1 ? '' : 's'}` });
        if (fallidas) showToast({ type: 'error', message: `${fallidas} ficha${fallidas === 1 ? '' : 's'} no se pudo eliminar (quizá ya no estaba en borrador)` });
        setSeleccion((prev) => prev.filter((id) => !ok.includes(id)));
        setEliminando(false);
        setLoteAbierto(false);
        cargar();
    };

    // Las rechazadas por Gestión de Calidad tampoco cuentan: las reemplaza la ficha nueva.
    const activas = fichas.filter((f) => f.estado !== 'ANULADA' && f.estado !== 'RECHAZADA');
    const cuenta = (e: EstadoVerificacion) => fichas.filter((f) => f.estado === e).length;
    // "Realizadas": firmadas por muestreador con V°B°, o realizadas/firmadas por el responsable (pendientes de validación técnica o ya validadas).
    const realizadas = cuenta('FIRMADA') + cuenta('VALID_TECNICA') + cuenta('VALIDADA');
    const stats: { key: FiltroEstado; label: string; valor: number; tono: string }[] = [
        { key: '', label: 'Fichas del periodo', valor: activas.length, tono: 'text-foreground' },
        { key: 'BORRADOR', label: 'En borrador', valor: cuenta('BORRADOR'), tono: 'text-muted-foreground' },
        { key: 'PENDIENTE_FIRMA', label: 'Pendientes de firma', valor: cuenta('PENDIENTE_FIRMA'), tono: 'text-warning' },
        { key: 'PENDIENTE_VOBO', label: 'Pendientes V°B° Calidad', valor: cuenta('PENDIENTE_VOBO'), tono: 'text-warning' },
        { key: 'VALID_TECNICA', label: 'Pendiente validación técnica', valor: cuenta('VALID_TECNICA'), tono: 'text-success' },
        { key: 'FIRMADA', label: 'Firmadas', valor: cuenta('FIRMADA'), tono: 'text-success' },
        { key: 'NO_CUMPLE', label: 'No cumplen', valor: activas.filter((f) => f.cumple === 'N').length, tono: 'text-destructive' },
    ];
    const avance = activas.length ? Math.round((realizadas / activas.length) * 100) : 0;

    const opcionesPeriodo = useMemo(() => {
        const set = new Set([hoyYmd().slice(0, 7), ...periodos.map((p) => p.periodo)]);
        return [...set].sort().reverse().map((p) => ({ value: p, label: nombrePeriodo(p) }));
    }, [periodos]);

    const verPdf = async (f: VerificacionResumen) => {
        try {
            const url = await api.pdfUrl(f.id_verificacion);
            setPdf({ url, titulo: `OI-FoGe-39 · ${f.codigo_equipo}${['FIRMADA', 'VALID_TECNICA', 'VALIDADA'].includes(f.estado) ? '' : ' (vista previa, sin firma)'}` });
        } catch {
            showToast({ type: 'error', message: 'No se pudo abrir el PDF' });
        }
    };

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Verificación de Temperatura"
                subtitle="Formulario OI-FoGe-39 · Verificación intermedia de temperatura de los equipos de medición."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Medio Ambiente' }, { label: 'Equipos', onClick: () => setActiveSubmodule('gc-hub-mam') }, { label: 'Verificación de Temperatura' }]}
                rightSection={(
                    <div className="flex flex-wrap items-center gap-2">
                        <BotonRecargar
                            onRecargar={vista === 'patron' ? () => setRecargaPatron((n) => n + 1) : recargar}
                            cargando={vista === 'patron' ? false : cargando}
                        />
                        {!soloValidacion && <BotonFormatoFicha codigos={['OI-FoGe-39']} />}
                        <Button
                            variant="outline"
                            disabled={exportando || vista === 'patron'}
                            title="Descargar en Excel las verificaciones de este periodo, con su estado"
                            onClick={async () => {
                                if (!periodo) { showToast({ type: 'error', message: 'Elija un periodo para exportar' }); return; }
                                setExportando(true);
                                try {
                                    await api.exportarPeriodo(periodo);
                                } catch {
                                    showToast({ type: 'error', message: 'No se pudo exportar las verificaciones del periodo' });
                                } finally {
                                    setExportando(false);
                                }
                            }}
                        >
                            <IconFileSpreadsheet size={16} /> {exportando ? 'Exportando…' : 'Exportar periodo'}
                        </Button>
                        {!soloValidacion && (
                            <Button variant="outline" onClick={() => setQrAbierto(true)} title="Hacer la verificación desde el celular">
                                <IconQrcode size={16} /> QR para celular
                            </Button>
                        )}
                        {!soloValidacion && (
                            <Button onClick={() => setCrearAbierto(true)}>
                                <IconFilePlus size={16} /> Crear fichas
                            </Button>
                        )}
                    </div>
                )}
            />

            <QrMovilDialog open={qrAbierto} onClose={() => setQrAbierto(false)} />

            {/* Errores de patrón: solo Gestión de Calidad. El Área Técnica (solo validación) y el rol «Muestreador Sede» no lo ven. */}
            {!sedesAlcance.restringido && !soloValidacion && (
            <div className="mb-4 flex max-w-full overflow-x-auto rounded-lg border border-border bg-muted/40 p-1 md:w-fit" role="tablist">
                {([
                    { k: 'fichas', label: 'Fichas', icon: IconListDetails },
                    { k: 'patron', label: 'Errores de patrón', icon: IconThermometer },
                ] as const).map(({ k, label, icon: Icono }) => (
                    <button
                        key={k}
                        type="button"
                        role="tab"
                        aria-selected={vista === k}
                        onClick={() => setVista(k)}
                        className={cn('flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors', vista === k ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                    >
                        <Icono size={15} /> {label}
                    </button>
                ))}
            </div>
            )}

            {/* La key cambia con «Actualizar»: el panel se vuelve a montar y pide sus datos de nuevo. */}
            {vista === 'patron' && !sedesAlcance.restringido && <ErroresPatronPanel key={recargaPatron} />}

            {vista !== 'patron' && <div className="mb-4 flex flex-wrap items-end gap-3">
                <div className="w-full sm:w-52">
                    <p className="mb-1 text-xs text-muted-foreground">Periodo (campaña)</p>
                    <Combobox value={periodo} onValueChange={setPeriodo} options={opcionesPeriodo} placeholder="Periodo" />
                </div>
                {activas.length > 0 && (
                    <div className="w-full min-w-0 flex-1 sm:min-w-[220px]">
                        <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                            <span>Avance de {nombrePeriodo(periodo)}</span>
                            <span className="tabular-nums">{realizadas} de {activas.length} realizadas · {avance}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-success transition-all" style={{ width: `${avance}%` }} />
                        </div>
                    </div>
                )}
            </div>}


            {vista === 'fichas' && (<>
                <SeccionRecargable recargando={recargando} className="mb-4"><div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                    {stats.map((s) => (
                        <button
                            key={s.key || 'todas'}
                            type="button"
                            onClick={() => setEstado((prev) => (prev === s.key ? '' : s.key))}
                            className={cn(
                                'rounded-lg border bg-card px-2.5 py-1.5 text-left transition-colors hover:border-primary/40',
                                estado === s.key && s.key !== '' ? 'border-primary ring-1 ring-primary' : 'border-border',
                            )}
                        >
                            <p className="truncate text-[10.5px] leading-tight text-muted-foreground" title={s.label}>{s.label}</p>
                            <p className={cn('text-lg font-bold leading-tight tabular-nums', s.tono)}>{s.valor}</p>
                        </button>
                    ))}
                </div></SeccionRecargable>

                <div className="mb-3 flex flex-wrap items-center gap-2">
                    <div className="-mx-4 flex max-w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 sm:mx-0 sm:max-w-full sm:px-0">
                        {sedesAlcance.opciones.map((s) => (
                            <button
                                key={s || 'todas'}
                                type="button"
                                onClick={() => setSede(s)}
                                className={cn('h-8 shrink-0 whitespace-nowrap rounded-md border px-3 text-sm transition-colors', sede === s ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted')}
                            >
                                {s || 'Todas las sedes'}
                            </button>
                        ))}
                    </div>
                    {seleccion.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2 py-1">
                            <span className="text-sm"><b>{seleccion.length}</b> seleccionada{seleccion.length === 1 ? '' : 's'}</span>
                            <Button
                                size="sm"
                                className="h-7"
                                onClick={() => {
                                    if (seleccion.length > MAX_MESA) {
                                        showToast({ type: 'info', message: `Se abren las primeras ${MAX_MESA} de ${seleccion.length}; las demás quedan seleccionadas para la siguiente tanda` });
                                    }
                                    setMesa(seleccion.slice(0, MAX_MESA));
                                }}
                                title={seleccion.length > MAX_MESA ? `Se abren las primeras ${MAX_MESA} fichas lado a lado` : 'Abrir las seleccionadas lado a lado'}
                            >
                                <IconLayoutColumns size={14} /> Llenar a la vez
                            </Button>
                            {eliminaTodo && (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    onClick={() => setLoteAbierto(true)}
                                    disabled={borradoresSel.length === 0}
                                    title={borradoresSel.length === 0 ? 'Solo se pueden eliminar fichas en borrador' : 'Eliminar las fichas seleccionadas que están en borrador'}
                                >
                                    <IconTrash size={14} /> Eliminar{borradoresSel.length ? ` (${borradoresSel.length})` : ''}
                                </Button>
                            )}
                            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setSeleccion([])} title="Quitar selección">
                                <IconX size={14} />
                            </Button>
                        </div>
                    )}
                    <div className="relative w-full sm:ml-auto sm:max-w-xs">
                        <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input className="h-8 pl-8" placeholder="Buscar equipo o muestreador..." value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                    </div>
                </div>

                <SeccionRecargable recargando={recargando} className="overflow-x-auto rounded-xl border border-border bg-card">
                    {/* Celular: una tarjeta por ficha (tocarla la marca o la abre, igual que la fila). */}
                    <ul key={version} className="divide-y divide-border lg:hidden">
                        {visibles.length > 0 && seleccionables.length > 0 && (
                            <li className="flex items-center gap-2 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                                <Checkbox
                                    checked={todasMarcadas ? true : algunaMarcada ? 'indeterminate' : false}
                                    onCheckedChange={() => {
                                        const ids = seleccionables.map((f) => f.id_verificacion);
                                        setSeleccion((prev) => (todasMarcadas ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]));
                                    }}
                                    aria-label="Seleccionar todas las fichas visibles"
                                />
                                Seleccionar todas
                            </li>
                        )}
                        {visibles.map((f, i) => {
                            const meta = ESTADO_META[f.estado];
                            const marcada = seleccion.includes(f.id_verificacion);
                            const fuera = (e: number | null) => e !== null && Math.abs(e) > 0.5;
                            return (
                                <li
                                    key={f.id_verificacion}
                                    className={cn('flex flex-col gap-2 p-3', f.estado === 'ANULADA' && 'opacity-60', marcada && 'bg-primary/5', filaAnimada(i).className)}
                                    style={filaAnimada(i).style}
                                    onClick={() => (soloValidacion ? verPdf(f) : (ABIERTA(f.estado) ? alternar(f.id_verificacion) : setAbierta(f.id_verificacion)))}
                                >
                                    <div className="flex items-start gap-3">
                                        {!soloValidacion && ABIERTA(f.estado) && (
                                            <Checkbox
                                                className="mt-0.5"
                                                checked={marcada}
                                                onClick={(e) => e.stopPropagation()}
                                                onCheckedChange={() => alternar(f.id_verificacion)}
                                                aria-label={`Seleccionar ${f.codigo_equipo}`}
                                            />
                                        )}
                                        <div className="min-w-0 flex-1">
                                            <p className="font-semibold">{f.codigo_equipo}</p>
                                            <p className="truncate text-xs text-muted-foreground">{f.nombre_equipo}</p>
                                        </div>
                                        <Badge variant={meta.badge}>{meta.label}</Badge>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                        <Badge variant="outline">{f.sede}</Badge>
                                        <span>{fmtFecha(f.fecha_verificacion)}</span>
                                        <span className="min-w-0 truncate">{f.responsable_nombre || f.muestreador_nombre || 'Sin responsable'}</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <div className="grid flex-1 grid-cols-3 gap-1.5">
                                            {([['0 °C', f.error0], ['15 °C', f.error15], ['30 °C', f.error30]] as const).map(([l, e]) => (
                                                <div key={l} className="rounded-md border border-border bg-background px-2 py-1 text-center">
                                                    <p className="text-[10px] text-muted-foreground">{l}</p>
                                                    <p className={cn('text-sm tabular-nums', fuera(e) && 'font-semibold text-destructive')}>{fmtErr(e)}</p>
                                                </div>
                                            ))}
                                        </div>
                                        {f.cumple === null ? <span className="w-[72px] text-center text-xs text-muted-foreground">Incompleta</span>
                                            : <Badge variant={f.cumple === 'S' ? 'success' : 'destructive'}>{f.cumple === 'S' ? 'Cumple' : 'No cumple'}</Badge>}
                                    </div>
                                    <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                        {soloValidacion ? (
                                            <>
                                                <Button size="sm" variant="outline" onClick={() => verPdf(f)} disabled={f.estado === 'ANULADA'}>
                                                    <IconEye size={14} /> Ver
                                                </Button>
                                                {f.estado === 'VALID_TECNICA' && (
                                                    <Button size="sm" className="ml-1" onClick={() => validarFicha(f)} disabled={validando === f.id_verificacion}>
                                                        <IconCircleCheck size={14} /> {validando === f.id_verificacion ? 'Validando...' : 'Validar'}
                                                    </Button>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                {puedeEliminar && (
                                                    <Button size="icon" variant="ghost" className="h-9 w-9 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => setAEliminar(f)} aria-label={f.estado === 'BORRADOR' ? 'Eliminar ficha en borrador' : 'Eliminar ficha (Informática)'}>
                                                        <IconTrash size={16} />
                                                    </Button>
                                                )}
                                                <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => setFichaTecnica({ id: f.id_equipo, codigo: f.codigo_equipo })} aria-label="Ficha técnica del equipo (OI-FoGe-22)" title="Ficha técnica del equipo (OI-FoGe-22)">
                                                    <IconDevices size={16} className="text-muted-foreground" />
                                                </Button>
                                                {f.estado !== 'ANULADA' && (
                                                    <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => verPdf(f)} aria-label="Ver PDF">
                                                        <IconFileTypePdf size={16} className="text-red-600" />
                                                    </Button>
                                                )}
                                                <PreviewResponsables f={f} />
                                                <Button size="sm" className="ml-1" variant={f.estado === 'PENDIENTE_FIRMA' || f.estado === 'PENDIENTE_VOBO' ? 'default' : 'outline'} onClick={() => setAbierta(f.id_verificacion)}>
                                                    {f.estado === 'BORRADOR' ? <><IconPencil size={14} /> Llenar</>
                                                        : f.estado === 'PENDIENTE_FIRMA' ? <><IconSignature size={14} /> Firmar</>
                                                        : f.estado === 'PENDIENTE_VOBO' ? <><IconEye size={14} /> Revisar V°B.</>
                                                            : <><IconEye size={14} /> Ver</>}
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    <Table containerClassName="hidden lg:block">
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="w-10">
                                    {!soloValidacion && (
                                        <Checkbox
                                            checked={todasMarcadas ? true : algunaMarcada ? 'indeterminate' : false}
                                            disabled={seleccionables.length === 0}
                                            onCheckedChange={() => {
                                                const ids = seleccionables.map((f) => f.id_verificacion);
                                                setSeleccion((prev) => (todasMarcadas ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]));
                                            }}
                                            aria-label="Seleccionar todas las fichas visibles"
                                            title="Seleccionar todas las fichas visibles (en borrador o pendientes de firma)"
                                        />
                                    )}
                                </TableHead>
                                <TableHead>Equipo</TableHead>
                                <TableHead>Sede</TableHead>
                                <TableHead>Fecha verificación</TableHead>
                                <TableHead className="text-center">Error 0 °C</TableHead>
                                <TableHead className="text-center">Error 15 °C</TableHead>
                                <TableHead className="text-center">Error 30 °C</TableHead>
                                <TableHead>Resultado</TableHead>
                                <TableHead>Estado</TableHead>
                                <TableHead>Responsable verificación</TableHead>
                                <TableHead className="text-right">Acciones</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody key={version}>
                            {visibles.map((f, i) => {
                                const meta = ESTADO_META[f.estado];
                                const fuera = (e: number | null) => e !== null && Math.abs(e) > 0.5;
                                return (
                                    <TableRow
                                        key={f.id_verificacion}
                                        className={cn('cursor-pointer select-none', f.estado === 'ANULADA' && 'opacity-60', seleccion.includes(f.id_verificacion) && 'bg-primary/5 hover:bg-primary/10', filaAnimada(i).className)}
                                        style={filaAnimada(i).style}
                                        // Las fichas que se pueden seleccionar se marcan/desmarcan al hacer clic en
                                        // cualquier parte de la fila (se abren con "Llenar"/"Firmar"); las firmadas o
                                        // anuladas, que no se seleccionan, se abren con el clic.
                                        onClick={() => (soloValidacion ? verPdf(f) : (ABIERTA(f.estado) ? alternar(f.id_verificacion) : setAbierta(f.id_verificacion)))}
                                    >
                                        <TableCell>
                                            {!soloValidacion && ABIERTA(f.estado) && (
                                                <Checkbox
                                                    checked={seleccion.includes(f.id_verificacion)}
                                                    onClick={(e) => e.stopPropagation()}
                                                    onCheckedChange={() => alternar(f.id_verificacion)}
                                                    aria-label={`Seleccionar ${f.codigo_equipo}`}
                                                />
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <p className="font-semibold">{f.codigo_equipo}</p>
                                            <p className="max-w-[220px] truncate text-xs text-muted-foreground">{f.nombre_equipo}</p>
                                        </TableCell>
                                        <TableCell><Badge variant="outline">{f.sede}</Badge></TableCell>
                                        <TableCell className="whitespace-nowrap text-sm">{fmtFecha(f.fecha_verificacion)}</TableCell>
                                        {[f.error0, f.error15, f.error30].map((e, i) => (
                                            <TableCell key={i} className={cn('text-center tabular-nums', fuera(e) && 'font-semibold text-destructive')}>{fmtErr(e)}</TableCell>
                                        ))}
                                        <TableCell>
                                            {f.cumple === null ? <span className="text-xs text-muted-foreground">Incompleta</span>
                                                : <Badge variant={f.cumple === 'S' ? 'success' : 'destructive'}>{f.cumple === 'S' ? 'Cumple' : 'No cumple'}</Badge>}
                                        </TableCell>
                                        <TableCell><Badge variant={meta.badge}>{meta.label}</Badge></TableCell>
                                        <TableCell className="whitespace-normal break-words text-sm">{f.responsable_nombre || f.muestreador_nombre || '—'}</TableCell>
                                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                                            <div className="flex justify-end gap-1">
                                                {soloValidacion ? (
                                                    <>
                                                        <Button size="sm" variant="outline" onClick={() => verPdf(f)} disabled={f.estado === 'ANULADA'}>
                                                            <IconEye size={14} /> Ver
                                                        </Button>
                                                        {f.estado === 'VALID_TECNICA' && (
                                                            <Button size="sm" onClick={() => validarFicha(f)} disabled={validando === f.id_verificacion}>
                                                                <IconCircleCheck size={14} /> {validando === f.id_verificacion ? 'Validando...' : 'Validar'}
                                                            </Button>
                                                        )}
                                                    </>
                                                ) : (
                                                    <>
                                                        <PreviewResponsables f={f} />
                                                        <Button size="sm" variant={f.estado === 'PENDIENTE_FIRMA' || f.estado === 'PENDIENTE_VOBO' ? 'default' : 'outline'} onClick={() => setAbierta(f.id_verificacion)}>
                                                            {f.estado === 'BORRADOR' ? <><IconPencil size={14} /> Llenar</>
                                                                : f.estado === 'PENDIENTE_FIRMA' ? <><IconSignature size={14} /> Firmar</>
                                                        : f.estado === 'PENDIENTE_VOBO' ? <><IconEye size={14} /> Revisar V°B.</>
                                                                    : <><IconEye size={14} /> Ver</>}
                                                        </Button>
                                                        {puedeEliminar && (
                                                            <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => setAEliminar(f)} title={f.estado === 'BORRADOR' ? 'Eliminar esta ficha en borrador (no se guarda)' : 'Eliminar esta ficha (solo Informática, para pruebas)'}>
                                                                <IconTrash size={16} />
                                                            </Button>
                                                        )}
                                                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setFichaTecnica({ id: f.id_equipo, codigo: f.codigo_equipo })} title="Ficha técnica del equipo (OI-FoGe-22)">
                                                            <IconDevices size={16} className="text-muted-foreground" />
                                                        </Button>
                                                        {f.estado !== 'ANULADA' && (
                                                            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => verPdf(f)} title={f.estado === 'FIRMADA' ? 'Ver PDF firmado' : 'Vista previa PDF'}>
                                                                <IconFileTypePdf size={16} className="text-red-600" />
                                                            </Button>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                    {!cargando && visibles.length === 0 && (
                        <div className="flex flex-col items-center gap-3 py-12 text-center">
                            <p className="text-sm text-muted-foreground">
                                {fichas.length === 0 ? `Aún no hay fichas para ${nombrePeriodo(periodo)}.` : 'Ninguna ficha coincide con los filtros.'}
                            </p>
                            {fichas.length === 0 && !soloValidacion && (
                                <Button variant="outline" onClick={() => setCrearAbierto(true)}><IconFilePlus size={15} /> Crear fichas del periodo</Button>
                            )}
                        </div>
                    )}
                </SeccionRecargable>
            </>)}

            <CrearFichasDialog
                open={crearAbierto}
                onClose={() => setCrearAbierto(false)}
                onCreadas={(ids) => {
                    setCrearAbierto(false);
                    cargar();
                    if (ids.length === 1) setAbierta(ids[0]);
                }}
            />
            <VerificacionTempEditor idVerificacion={abierta} onClose={() => setAbierta(null)} onChanged={cargar} />
            <MesaVerificacionTemp
                ids={mesa}
                onClose={() => { setSeleccion((prev) => prev.filter((id) => !mesa.includes(id))); setMesa([]); }}
                onChanged={cargar}
                onQuitar={(id) => { setMesa((prev) => prev.filter((x) => x !== id)); setSeleccion((prev) => prev.filter((x) => x !== id)); }}
            />
            <EliminarFichaDialog ficha={aEliminar} eliminando={eliminando} onConfirmar={eliminar} onCancelar={() => setAEliminar(null)} />
            <EliminarFichasDialog
                fichas={loteAbierto ? borradoresSel : null}
                omitidas={seleccionadas.length - borradoresSel.length}
                eliminando={eliminando}
                onConfirmar={eliminarLote}
                onCancelar={() => setLoteAbierto(false)}
            />
            <PdfViewerModal open={!!pdf} onClose={() => setPdf(null)} url={pdf?.url ?? null} title={pdf?.titulo} />
            <FichasEquipoDialog
                tipo={fichaTecnica ? 'tecnica' : null}
                idEquipo={fichaTecnica?.id}
                equipo={fichaTecnica ? { codigo: fichaTecnica.codigo } : null}
                // Desde Verificación de Temperatura la ficha técnica es solo consulta; se edita en el Inventario de Equipos.
                soloLectura
                onClose={() => setFichaTecnica(null)}
            />
        </div>
    );
};
