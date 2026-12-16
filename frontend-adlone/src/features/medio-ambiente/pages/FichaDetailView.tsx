import { useCallback, useEffect, useState } from 'react';
import { fichaService } from '../services/ficha.service';
import { informeLabService, type InformeLaboratorio } from '../services/informeLab.service';
import { InformeLaboratorioPanel } from '../components/InformeLaboratorioPanel';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Radio } from '@/components/ui/radio';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { WorkflowAlert } from '../../../components/ui/WorkflowAlert';
import { cn } from '@/lib/utils';
import {
    IconArrowLeft,
    IconDatabase,
    IconTool,
    IconPhoto,
    IconSignature,
    IconCalendarTime,
    IconMapPin,
    IconFlask,
    IconFileText,
    IconDownload,
    IconExternalLink,
    IconSend,
    IconChevronDown,
    IconChevronUp,
    IconRefresh,
    IconCheck,
    IconMailForward,
    IconInfoCircle,
    IconAlertTriangle
} from '@tabler/icons-react';
import { useNavStore } from '../../../store/navStore';
import apiClient from '../../../config/axios.config';
import { ProtectedContent } from '../../../components/auth/ProtectedContent';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import DocumentosPrevios from '../components/DocumentosPrevios';
import CadenasGenerar from '../components/CadenasGenerar';

// El backend (mssql) devuelve los datetime guardados con GETDATE() (hora local del servidor)
// como si fueran UTC. Usamos los componentes UTC para evitar que el navegador
// reste el offset horario nuevamente.
const formatFechaHoraServidor = (value: string | Date) => {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};

function KV({ label, value, color }: { label: string; value: React.ReactNode; color?: string }) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="text-[13px] text-muted-foreground">{label}</span>
            <span className="text-[13px] font-semibold" style={color ? { color } : undefined}>{value}</span>
        </div>
    );
}

export const FichaDetailView = () => {
    const {
        selectedFichaId,
        selectedCorrelativo,
        setSelectedFicha,
        setActiveSubmodule,
        activeModule,
        setHelpCenterOpen,
    } = useNavStore();
    const { hasPermission, user } = useAuth();
    const { showToast } = useToast();
    const isGemMamPm = hasPermission('GEM_REALIZADO');

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [data, setData] = useState<any>(null);
    const [openedImage, setOpenedImage] = useState<string | null>(null);
    const [expandedDocs, setExpandedDocs] = useState<string[]>([]);

    const [resendModalOpen, setResendModalOpen] = useState(false);
    const [selectedDocument, setSelectedDocument] = useState<any>(null);
    // El FoMa va al cliente: se muestra a quién llegará y se pide confirmar antes de enviar (igual que en ADL SAMPLING)
    const [resendPaso, setResendPaso] = useState<1 | 2>(1);
    const [fomaDest, setFomaDest] = useState<{ centro: string | null; ya_enviado: { veces: number; fecha: string | null } | null; para: string[]; cc: string[]; por_confirmar: string[] } | null>(null);
    const [fomaYaEnviado, setFomaYaEnviado] = useState<{ veces: number; fecha: string | null } | null>(null);
    const [fomaDestCargando, setFomaDestCargando] = useState(false);
    const [resendLoading, setResendLoading] = useState(false);
    const [resendError, setResendError] = useState('');
    const [resendSuccess, setResendSuccess] = useState(false);

    const [realizadoGem, setRealizadoGem] = useState<{realizado: boolean, userName: string, fecha: string} | null>(null);
    // OI como se muestra en ADL ONE (con el sufijo de las modificaciones del informe de laboratorio)
    const [oiInforme, setOiInforme] = useState<{ idAgenda: number; visible: string } | null>(null);
    const alCambiarInforme = useCallback((i: InformeLaboratorio) => {
        setOiInforme({ idAgenda: i.id_agendamam, visible: i.oi_visible });
        // Si GEM cambió el OI desde el informe, el resto de la pantalla usa el nuevo
        setData((prev: any) => (prev?.ficha && Number(prev.ficha.id_agendamam) === i.id_agendamam && i.oi && prev.ficha.caso_adlab !== i.oi
            ? { ...prev, ficha: { ...prev.ficha, caso_adlab: i.oi } } : prev));
    }, []);
    const idAgendaInforme = Number(data?.ficha?.id_agendamam) || 0;
    const oiGuardado = data?.ficha?.caso_adlab || '';
    useEffect(() => {
        if (!idAgendaInforme || !oiGuardado) return undefined;
        let vigente = true;
        informeLabService.obtener(idAgendaInforme)
            .then((i) => { if (vigente) setOiInforme({ idAgenda: i.id_agendamam, visible: i.oi_visible }); })
            .catch(() => { /* se muestra el OI sin sufijo */ });
        return () => { vigente = false; };
    }, [idAgendaInforme, oiGuardado]);
    const [confirmModalOpen, setConfirmModalOpen] = useState(false);
    // Deshacer «Realizado por GEM» (solo Jefatura Técnica): pide un motivo que queda en el historial.
    const [revertirAbierto, setRevertirAbierto] = useState(false);
    const [motivoRevertir, setMotivoRevertir] = useState('');
    const [revirtiendo, setRevirtiendo] = useState(false);
    const [realizadoLoading, setRealizadoLoading] = useState(false);
    const [oiNumero, setOiNumero] = useState('');
    const [oiError, setOiError] = useState('');
    const [generarFoma, setGenerarFoma] = useState(true);
    const [generarCadena, setGenerarCadena] = useState(true);
    // A qué puntos de la visita va el OI: solo este, toda la visita o los que se elijan. El valor por defecto depende del programa
    // (Certificación ASC: un OI para toda la visita; el resto, un OI por punto).
    const [oiOpciones, setOiOpciones] = useState<{ programa: string | null; modoPorDefecto: 'punto' | 'visita'; puntos: { id_agenda: number; id_ficha: number; punto: string | null; retiro_completado: boolean; caso_adlab: string | null }[] } | null>(null);
    const [oiAlcance, setOiAlcance] = useState<'punto' | 'visita' | 'puntos'>('punto');
    const [oiIdsElegidos, setOiIdsElegidos] = useState<number[]>([]);

    useEffect(() => {
        if (!confirmModalOpen || !data?.ficha?.id_agendamam) return;
        let cancelado = false;
        setOiOpciones(null);
        setOiIdsElegidos([]);
        fichaService.getOpcionesOi(Number(data.ficha.id_agendamam))
            .then((o) => { if (cancelado) return; setOiOpciones(o); setOiAlcance(o?.modoPorDefecto === 'visita' ? 'visita' : 'punto'); })
            .catch(() => { if (!cancelado) setOiOpciones(null); }); // sin las opciones el OI se asigna como siempre (valor por defecto del servidor)
        return () => { cancelado = true; };
    }, [confirmModalOpen, data?.ficha?.id_agendamam]);

    // FoMa de la visita en el formato elegido
    const [generandoFoma, setGenerandoFoma] = useState<'oi' | 'visita' | null>(null);
    const generarFomaDeVisita = async (formato: 'oi' | 'visita') => {
        const idAgenda = Number(data?.ficha?.id_agendamam);
        if (!idAgenda) return;
        setGenerandoFoma(formato);
        try {
            const r = await fichaService.generarFomaVisita(idAgenda, formato);
            const n = r?.data?.archivos?.length || 1;
            showToast({ type: 'success', message: n > 1 ? `Se generaron ${n} FoMa` : 'FoMa generado' });
            const response = await apiClient.get(`/api/fichas/${selectedFichaId}/execution-detail`, { params: { correlativo: selectedCorrelativo } });
            setData(response.data.data || response.data);
        } catch (e: any) {
            showToast({ type: 'error', message: e?.response?.data?.message || 'No se pudo generar el FoMa' });
        } finally {
            setGenerandoFoma(null);
        }
    };

    // Tras generar una cadena se relee el detalle para que aparezca (o se actualice) en la lista
    const recargarDocumentos = async () => {
        const response = await apiClient.get(`/api/fichas/${selectedFichaId}/execution-detail`, { params: { correlativo: selectedCorrelativo } });
        setData(response.data.data || response.data);
    };

    // Rehace el FoMa y las cadenas ya generadas con los datos que hay hoy (por ejemplo, tras corregir la temperatura o los equipos)
    const [rehaciendo, setRehaciendo] = useState(false);
    const rehacerDocumentos = async () => {
        const idAgenda = Number(data?.ficha?.id_agendamam);
        if (!idAgenda || rehaciendo) return;
        if (!window.confirm('Se volverán a crear el FoMa y las cadenas de custodia ya generados de este muestreo, con los datos guardados hoy. ¿Continuar?')) return;
        setRehaciendo(true);
        try {
            const r = await fichaService.regenerarDocumentos(idAgenda, { foma: true, cadena: true });
            const fallos = [r?.data?.foma, r?.data?.cadena].filter((x) => x && x.ok === false).map((x) => x?.error || 'error desconocido');
            if (fallos.length) showToast({ type: 'warning', message: `No se pudieron rehacer todos los documentos: ${fallos.join('; ')}` });
            else showToast({ type: 'success', message: 'Documentos rehechos con los datos actuales' });
            await recargarDocumentos();
        } catch (e: any) {
            showToast({ type: 'error', message: e?.response?.data?.message || 'No se pudieron rehacer los documentos' });
        } finally {
            setRehaciendo(false);
        }
    };

    useEffect(() => {
        setFomaYaEnviado(null);
        if (!selectedFichaId || !selectedCorrelativo) return;
        let vigente = true;
        fichaService.getFomaDestinatarios(Number(selectedFichaId), selectedCorrelativo as string)
            .then((d) => { if (vigente) setFomaYaEnviado(d.ya_enviado); })
            .catch(() => { /* el aviso es informativo */ });
        return () => { vigente = false; };
    }, [selectedFichaId, selectedCorrelativo]);

    const toggleDoc = (docId: string) => {
        setExpandedDocs(prev =>
            prev.includes(docId) ? prev.filter(id => id !== docId) : [...prev, docId]
        );
    };

    const abrirReenvio = (doc: any) => {
        setSelectedDocument(doc);
        setResendSuccess(false);
        setResendError('');
        setResendPaso(1);
        setFomaDest(null);
        setResendModalOpen(true);
        setFomaDestCargando(true);
        fichaService.getFomaDestinatarios(Number(selectedFichaId), selectedCorrelativo as string)
            .then(setFomaDest)
            .catch((e: any) => setResendError(e.response?.data?.message || 'No se pudieron leer los destinatarios del FoMa'))
            .finally(() => setFomaDestCargando(false));
    };

    const handleResend = async () => {
        setResendError('');
        setResendLoading(true);
        try {
            await fichaService.enviarDocumentoManual({
                idFicha: Number(selectedFichaId),
                correlativo: selectedCorrelativo as string,
                documento: selectedDocument,
            });
            setResendSuccess(true);
        } catch (e: any) {
            setResendError(e.response?.data?.message || 'Error al enviar el FoMa');
            setResendPaso(1);
        } finally {
            setResendLoading(false);
        }
    };

    useEffect(() => {
        const fetchDetail = async () => {
            if (!selectedFichaId || !selectedCorrelativo) {
                setError('No se ha seleccionado ninguna ficha');
                setLoading(false);
                return;
            }

            try {
                setLoading(true);
                const response = await apiClient.get(`/api/fichas/${selectedFichaId}/execution-detail`, {
                    params: { correlativo: selectedCorrelativo }
                });
                const responseData = response.data.data || response.data;
                setData(responseData);
                // Load realizado GEM state from agenda data
                const agendaData = responseData?.ficha;
                if (agendaData?.realizado_por_gem) {
                    setRealizadoGem({
                        realizado: true,
                        userName: agendaData.realizado_por_gem,
                        fecha: agendaData.fecha_realizado_gem
                            ? formatFechaHoraServidor(agendaData.fecha_realizado_gem)
                            : ''
                    });
                }
                setError(null);
            } catch (err: any) {
                console.error('Error fetching detail:', err);
                setError(err.response?.data?.message || 'Error al cargar los detalles de la ficha');
            } finally {
                setLoading(false);
            }
        };

        fetchDetail();
    }, [selectedFichaId, selectedCorrelativo]);

    // Se mantiene al día sin recargar la página (por ejemplo, el aviso "Falta registrar la firma" desaparece al registrarla en la app).
    const [refrescos, setRefrescos] = useState(0);
    useEffect(() => {
        if (!selectedFichaId || !selectedCorrelativo) return;
        let activo = true;
        let ultima = Date.now();
        const refrescar = async () => {
            if (document.visibilityState !== 'visible' || Date.now() - ultima < 10000) return;
            ultima = Date.now();
            try {
                const response = await apiClient.get(`/api/fichas/${selectedFichaId}/execution-detail`, { params: { correlativo: selectedCorrelativo } });
                if (!activo) return;
                setData(response.data.data || response.data);
                setRefrescos((n) => n + 1);
            } catch { /* si falla se conserva lo que ya se ve */ }
        };
        const intervalo = window.setInterval(refrescar, 45000);
        document.addEventListener('visibilitychange', refrescar);
        window.addEventListener('focus', refrescar);
        return () => {
            activo = false;
            window.clearInterval(intervalo);
            document.removeEventListener('visibilitychange', refrescar);
            window.removeEventListener('focus', refrescar);
        };
    }, [selectedFichaId, selectedCorrelativo]);

    // Si este muestreo es parte de una visita con varios puntos, los otros puntos ya ejecutados quedan a un clic. La barra guarda TODA la visita
    // (incluido el punto abierto) y sigue en pantalla al pasar de un punto a otro: antes se vaciaba y desaparecía mientras cargaba.
    type PuntoBarra = { id_ficha: number; punto: string | null; correlativo: string; hora?: string | null; observador?: boolean };
    const [barra, setBarra] = useState<{ ejecutados: PuntoBarra[]; pendientes: PuntoBarra[]; acompanante: string | null } | null>(null);
    const idAgendaActual = data?.ficha?.id_agendamam;
    useEffect(() => {
        const f = data?.ficha;
        if (!idAgendaActual || !f) return;
        let cancelado = false;
        const idFicha = Number(f.id_fichaingresoservicio);
        // La firma del observador es una por visita: basta con que algún punto la tenga registrada
        const conNombre = (n: unknown) => !!n && n !== 'S/D';
        const abierto: PuntoBarra = {
            id_ficha: idFicha,
            punto: f.punto_muestreo || null,
            correlativo: String(f.frecuencia_correlativo || ''),
            hora: f.ma_muestreo_fechai && f.ma_muestreo_horai ? `${String(f.ma_muestreo_fechai).slice(0, 10)} ${String(f.ma_muestreo_horai).slice(0, 5)}` : null,
            observador: conNombre(data?.procesos?.instalacion?.nombreObservador) || conNombre(data?.procesos?.retiro?.nombreObservador),
        };
        Promise.all([
            fichaService.getPuntosVisita(Number(idAgendaActual), 'ejecutados').catch(() => null),
            fichaService.getPuntosVisita(Number(idAgendaActual), 'cancelables').catch(() => null),
            fichaService.getAcompanante(idFicha).catch(() => null),
        ]).then(([otros, pendientes, acompanante]) => {
            // Si falla una lectura se conserva lo que ya se ve
            if (cancelado || !otros || !pendientes) return;
            setBarra({ ejecutados: [abierto, ...otros], pendientes, acompanante: acompanante?.nombre || null });
        });
        return () => { cancelado = true; };
    }, [idAgendaActual, refrescos]); // eslint-disable-line react-hooks/exhaustive-deps

    // Vale mientras el muestreo abierto sea uno de los de la barra (el último tramo del correlativo es su agenda y no cambia)
    const agendaDe = (correlativo: string | null | undefined) => String(correlativo || '').trim().split('-').pop();
    const barraVigente = barra && barra.ejecutados.some((p) => p.id_ficha === Number(selectedFichaId) && agendaDe(p.correlativo) === agendaDe(selectedCorrelativo)) ? barra : null;
    const otrosPuntosEjecutados = barraVigente ? barraVigente.ejecutados.filter((p) => p.id_ficha !== Number(selectedFichaId)) : [];
    const puntosPendientesVisita = barraVigente ? barraVigente.pendientes : [];

    const handleBack = () => {
        if (activeModule === 'gem' || activeModule === 'unidades-gem') {
            setActiveSubmodule('gem-muestreos-completados');
        } else {
            setActiveSubmodule('ma-fichas-ingreso');
        }
    };

    const handleRevertirRealizado = async () => {
        if (!ficha?.id_agendamam || motivoRevertir.trim().length < 3) return;
        setRevirtiendo(true);
        try {
            await fichaService.revertirRealizadoGem(Number(ficha.id_agendamam), motivoRevertir.trim());
            setRealizadoGem(null);
            setRevertirAbierto(false);
            setMotivoRevertir('');
            showToast({ type: 'success', message: 'Se revirtió «Realizado por GEM». El OI no cambió.' });
        } catch (e) {
            showToast({ type: 'error', message: (e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'No se pudo revertir.' });
        } finally {
            setRevirtiendo(false);
        }
    };

    const handleConfirmRealizado = async () => {
        if (!ficha?.id_agendamam) return;

        // Validate OI input
        const trimmed = oiNumero.trim();
        if (!trimmed) {
            setOiError('Debes ingresar el ID de caso generado por ADL Soft.');
            return;
        }
        const fullCode = `OI-${trimmed}`;
        if (fullCode.length > 10) {
            setOiError(`El código "${fullCode}" supera los 10 caracteres permitidos.`);
            return;
        }

        setOiError('');
        setRealizadoLoading(true);
        try {
            // 1. Marcar como realizado por GEM
            await fichaService.updateRealizadoGem(Number(ficha.id_agendamam), true);
            // 2. Asignar el código OI (debe quedar guardado en BD antes de regenerar
            // documentos, porque el PDF lee caso_adlab en vivo desde la base de datos)
            const hayOtrosPuntos = !!oiOpciones && oiOpciones.puntos.length > 0;
            const oiRes = await fichaService.updateCasoAdlab(
                Number(ficha.id_agendamam), fullCode,
                hayOtrosPuntos ? { alcance: oiAlcance, idsAgenda: oiAlcance === 'puntos' ? oiIdsElegidos : [] } : undefined,
            );
            // En una visita con varios puntos el OI se aplica al mismo muestreo de los demás puntos que ya tienen el retiro completado.
            const oiAplicados: number = oiRes?.data?.aplicados ?? 1;
            const oiPendientes: { punto: string | null; id_ficha: number }[] = oiRes?.data?.pendientes ?? [];

            // Update local state so header reflects the new OI
            setData((prev: any) => {
                if (!prev || !prev.ficha) return prev;
                return {
                    ...prev,
                    ficha: {
                        ...prev.ficha,
                        caso_adlab: fullCode,
                        id_caso: parseInt(trimmed, 10)
                    }
                };
            });

            setRealizadoGem({
                realizado: true,
                userName: user?.name || user?.username || 'Usuario',
                fecha: new Date().toLocaleString('es-CL')
            });
            setConfirmModalOpen(false);
            setOiNumero('');
            showToast({
                type: oiPendientes.length > 0 ? 'warning' : 'success',
                message: oiAplicados > 1 || oiPendientes.length > 0
                    ? `Muestreo marcado como realizado. Caso ${fullCode} asignado a ${oiAplicados} punto(s) de la visita.` +
                      (oiPendientes.length > 0
                          ? ` Faltan por completar el retiro: ${oiPendientes.map(p => p.punto || `ficha ${p.id_ficha}`).join(', ')} (al completarlo, asigne el mismo OI).`
                          : '')
                    : `Muestreo marcado como realizado. Caso ${fullCode} asignado correctamente.`
            });

            // 3. Regenerar documentos (FoMa / Cadena de Custodia) con el nuevo ID Caso,
            // si el usuario dejó los switches marcados. No bloquea el flujo si falla.
            if (generarFoma || generarCadena) {
                try {
                    const regenResult = await fichaService.regenerarDocumentos(Number(ficha.id_agendamam), {
                        foma: generarFoma,
                        cadena: generarCadena
                    });
                    const fallos: string[] = [];
                    if (generarFoma && regenResult?.data?.foma && !regenResult.data.foma.ok) {
                        fallos.push(`FoMa: ${regenResult.data.foma.error || 'error desconocido'}`);
                    }
                    if (generarCadena && regenResult?.data?.cadena && !regenResult.data.cadena.ok) {
                        fallos.push(`Cadena de Custodia: ${regenResult.data.cadena.error || 'error desconocido'}`);
                    }
                    if (fallos.length > 0) {
                        showToast({ type: 'warning', message: `Caso ${fullCode} guardado, pero no se pudo regenerar: ${fallos.join('; ')}` });
                    }
                } catch (regenErr: any) {
                    console.error('Error al regenerar documentos:', regenErr);
                    showToast({ type: 'warning', message: `Caso ${fullCode} guardado, pero falló la regeneración de documentos.` });
                }
            }
        } catch (err: any) {
            console.error('Error al marcar como realizado:', err);
            const message = err.response?.data?.message || 'Ocurrió un error al guardar. Intenta nuevamente.';
            setOiError(message);
            showToast({ type: 'error', message });
        } finally {
            setRealizadoLoading(false);
        }
    };

    const handleDownload = async (url: string, fileName: string) => {
        try {
            const response = await fetch(url);
            const blob = await response.blob();
            const blobUrl = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(blobUrl);
        } catch (error) {
            console.error('Error downloading file:', error);
        }
    };

    const renderBarraVisita = () => {
        if (!barraVigente || (barraVigente.ejecutados.length < 2 && barraVigente.pendientes.length === 0)) return null;
        // Todos los puntos de la visita, ordenados por la hora en que se hicieron (el primero que se hizo es el Punto 1)
        const puntos = [...barraVigente.ejecutados].sort((a, b) => (a.hora && b.hora ? a.hora.localeCompare(b.hora) : a.hora ? -1 : b.hora ? 1 : a.id_ficha - b.id_ficha));
        const actual = String(Number(selectedFichaId));
        const hayObservador = barraVigente.ejecutados.some((p) => p.observador);
        return (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                <IconMapPin size={16} className="shrink-0 text-primary" />
                <span className="font-medium text-foreground">
                    Visita con {puntos.length + puntosPendientesVisita.length} puntos
                    {puntosPendientesVisita.length > 0 && (
                        <span className="font-normal text-muted-foreground"> ({puntos.length} ejecutado{puntos.length === 1 ? '' : 's'}, {puntosPendientesVisita.length} pendiente{puntosPendientesVisita.length === 1 ? '' : 's'})</span>
                    )}
                </span>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Punto de la visita">
                    {puntos.map((p, i) => (
                        <button
                            key={p.id_ficha}
                            type="button"
                            aria-pressed={String(p.id_ficha) === actual}
                            onClick={() => { if (String(p.id_ficha) !== actual) setSelectedFicha(p.id_ficha, p.correlativo); }}
                            className={cn(
                                'flex items-center gap-2 rounded-lg border bg-background px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-accent',
                                String(p.id_ficha) === actual ? 'border-foreground ring-1 ring-foreground' : 'border-border'
                            )}
                        >
                            <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-success text-[10px] font-semibold text-white">✓</span>
                            <span>
                                <span className="block font-medium">Punto {i + 1}{p.punto ? `: ${p.punto}` : ''}</span>
                                {p.hora && <span className="block text-[11.5px] text-muted-foreground">{p.hora.slice(11)}</span>}
                            </span>
                        </button>
                    ))}
                    {puntosPendientesVisita.map((p, i) => (
                        <div
                            key={`pendiente-${p.id_ficha}`}
                            title="Este punto todavía no se ejecuta: no tiene datos que ver"
                            className="flex cursor-default items-center gap-2 rounded-lg border border-dashed border-border bg-background px-3 py-1.5 text-left text-[13px] text-muted-foreground"
                        >
                            <span className="grid h-[18px] w-[18px] place-items-center rounded-full border-[1.5px] border-border text-[10px] font-semibold" aria-hidden="true">{puntos.length + i + 1}</span>
                            <span>
                                <span className="block font-medium">Punto {puntos.length + i + 1}{p.punto ? `: ${p.punto}` : ''}</span>
                                <span className="block text-[11.5px]">Pendiente</span>
                            </span>
                        </div>
                    ))}
                </div>
                {barraVigente.acompanante && (
                    <span className="text-[13px] text-muted-foreground">Acompañante: <span className="font-medium text-foreground">{barraVigente.acompanante}</span></span>
                )}
                {!hayObservador && (
                    <span className="flex items-center gap-1.5 text-[13px] font-medium text-amber-700">
                        <IconAlertTriangle size={15} className="shrink-0" />
                        Falta registrar la firma del observador: la visita no se puede dar por cerrada.
                    </span>
                )}
            </div>
        );
    };

    if (loading) {
        return (
            <div className="shadcn-scope w-full max-w-full overflow-x-hidden p-4">
                {renderBarraVisita()}
                <div className="flex h-[50vh] flex-col items-center justify-center gap-4">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                    <span className="text-base">Cargando detalles de la ejecución...</span>
                </div>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="shadcn-scope w-full p-8">
                <WorkflowAlert type="error" title="Error" message={error || 'No se pudo cargar la información'} />
                <Button variant="outline" className="mt-4" onClick={handleBack}>
                    <IconArrowLeft size={16} /> Volver
                </Button>
            </div>
        );
    }

    const { ficha, equipos, analisis, media, procesos } = data;
    type CumplimientoCambiado = { parametro: string; punto: string; antes: string | null; despues: string | null };
    type RegistroDeCambio = { numero: number | null; motivo: string; resumen: string; usuario: string; origen: string; fecha: string; enviada_en: string | null };
    const docsEstado = (data as any)?.documentos as {
        fomaEnviado: boolean;
        puedeCambiar: boolean;
        // Enmiendas: cambios hechos con el FoMa ya enviado al cliente
        enmiendas: Array<RegistroDeCambio & { cumplimiento: CumplimientoCambiado[] }>;
        // Historial interno: todo cambio hecho después de subir (ediciones antes de enviar el FoMa, y enmiendas)
        historial: Array<RegistroDeCambio & { tipo: 'EDICION' | 'ENMIENDA'; cambios: Array<{ campo: string; antes: string | null; despues: string | null }>; cumplimiento: CumplimientoCambiado[] }>;
    } | null | undefined;
    const enmiendasHechas = docsEstado?.enmiendas || [];
    const historialDeCambios = docsEstado?.historial || [];
    // Nombres de los datos que el muestreador puede corregir (los mismos que ve en la app)
    const ETIQUETA_CAMPO: Record<string, string> = {
        ma_muestreo_fechai: 'Fecha de muestreo', ma_muestreo_horai: 'Hora de muestreo', ma_muestreo_fechat: 'Fecha de término', ma_muestreo_horat: 'Hora de término',
        ma_fecha_compuesta: 'Fecha de la muestra compuesta', ma_hora_compuesta: 'Hora de la muestra compuesta',
        ma_temperaturai: 'Temperatura', ma_temperaturat: 'Temperatura de término', ma_temperatura_compuesta: 'Temperatura compuesta',
        ma_phi: 'pH', ma_pht: 'pH de término', ma_ph_compuesta: 'pH compuesto', totalizador_inicio: 'Totalizador de inicio', totalizador_final: 'Totalizador final',
        vdd: 'VDD', id_archivo_terreno: 'ID del archivo de terreno', observaciones_muestreador: 'Observaciones de instalación', observaciones_muestreador2: 'Observaciones de retiro',
        condicionmedicion_flujolaminar: 'Flujo laminar', condicionmedicion_velocidaduniforme: 'Velocidad uniforme', condicionmedicion_observacion: 'Observaciones de las condiciones de medición',
        equipos_instalacion: 'Equipos de instalación', equipos_retiro: 'Equipos de retiro', temperatura_fc: 'Termómetro', temperatura_fc_instalacion: 'Termómetro de instalación',
    };
    const etiquetaDeCampo = (c: string) => ETIQUETA_CAMPO[c] || (c.startsWith('tecnica_') ? 'Parámetro de terreno' : c);

    // ✅ PUNTUAL = un solo proceso, una sola fecha (no se divide en instalación/retiro).
    // El backend duplica los mismos valores en las columnas *i (instalación) y *t (retiro),
    // así que para Puntual basta con leer los campos *i / "instalacion" como el único muestreo.
    const isPuntual = (ficha?.tipo_fichaingresoservicio || '').toString().trim().toLowerCase() === 'puntual';

    // Helper to format values consistently
    const fmt = (v: any) => (v !== null && v !== undefined && v !== '' ? String(v) : '—');

    // Improved date formatter DD-MM-YYYY
    // Totalizador: 0 es el relleno de la agenda (no se usó), no una lectura
    const conLectura = (v: any) => Number(String(v ?? '').replace(',', '.')) > 0;

    const parseFechaStr = (str: string) => {
        if (!str || str === 'Invalid Date' || str === '—') return '—';
        try {
            // Handle YYYY-MM-DD from backend
            const [year, month, day] = str.split('-');
            if (year && month && day && year.length === 4) {
                return `${day}-${month}-${year}`;
            }
            // Fallback for DD/MM/YYYY
            return str.replace(/\//g, '-');
        } catch (e) {
            return str;
        }
    };

    const isRechazada = (ficha?.estado_ficha || '').toUpperCase().includes('RECHAZADA');
    const showUf = hasPermission('FI_EXP_VER_UF');

    const equiposInstUsados = equipos?.filter((e: any) => e.usado_instalacion === 'S' || e.usado_retiro === 'S')
        .filter((e: any, idx: number, arr: any[]) => arr.findIndex((o: any) => o.codigo === e.codigo) === idx) || [];
    const equiposInstalacion = equipos?.filter((e: any) => e.usado_instalacion === 'S') || [];
    const equiposRetiro = equipos?.filter((e: any) => e.usado_retiro === 'S') || [];

    const analisisTerreno = analisis?.filter((item: any) => item.tipo_analisis !== 'Laboratorio' && item.tipo_analisis !== 'CostoOperativo') || [];
    // La columna «Observación» solo aparece si algún parámetro de terreno trae una (la escribe el muestreador en Olor, Color, Sólidos flotantes…)
    const hayObservacionesTerreno = analisisTerreno.some((item: any) => String(item.observacion || '').trim() !== '');
    const analisisLaboratorio = analisis?.filter((item: any) => item.tipo_analisis === 'Laboratorio') || [];

    // En las fichas Puntuales las fotos se guardan como "_muestreo" (las anteriores, como "_instalacion")
    const esFotoInstalacion = (p: string) => p.toLowerCase().includes('instalacion') || /_muestreo\.[a-z0-9]+$/i.test(p);
    const fotosPuntual = media?.ma_fotografia?.split(';').filter((p: string) => esFotoInstalacion(p) || p.toLowerCase().includes('retiro'))
        .filter((p: string, idx: number, arr: string[]) => arr.indexOf(p) === idx);
    const fotosInstalacion = media?.ma_fotografia?.split(';').filter(esFotoInstalacion);
    const fotosRetiro = media?.ma_fotografia?.split(';').filter((p: string) => p.toLowerCase().includes('retiro'));
    // Foto obligatoria de cada medición hecha en terreno; el nombre del archivo trae el parámetro
    const fotosMedicion: { ruta: string; parametro: string; fase: string | null }[] = media?.fotos_medicion || [];

    return (
        <div className="shadcn-scope w-full max-w-full overflow-x-hidden p-4">

            {renderBarraVisita()}

            {/* Aviso para quien copia los datos a ADL Soft: mientras el FoMa no se envía al cliente, el muestreador puede enmendar lo que ingresó */}
            {docsEstado?.puedeCambiar && (
                <div className="mb-3">
                    <WorkflowAlert
                        type="warning"
                        title="Aún no copies estos datos a ADL Soft"
                        message="El FoMa todavía no se envía al cliente, así que el muestreador puede corregir lo que ingresó (horas, temperaturas, pH, observaciones). Espera a que el FoMa se envíe y copia entonces. Si ya copiaste algo, revisa las enmiendas de abajo."
                    />
                </div>
            )}
            {enmiendasHechas.length > 0 && (
                <div className="mb-3 flex flex-col gap-2">
                    {enmiendasHechas.map((e) => (
                        <WorkflowAlert
                            key={e.numero}
                            type="info"
                            title={`Enmienda - ${e.numero}, por ${e.usuario || 'ADL'}${e.origen === 'ADLONE' ? ' (ADL)' : ''}, ${e.fecha ? new Date(e.fecha).toLocaleString('es-CL') : ''}`}
                            message={`${e.motivo}${e.resumen ? ' ' + e.resumen : ''}${e.cumplimiento?.length ? ' Cambió el cumplimiento: ' + e.cumplimiento.map((c) => `${c.parametro} en ${c.punto} pasó de «${c.antes || 'sin dato'}» a «${c.despues || 'sin dato'}»`).join('; ') + '.' : ''} ${e.enviada_en ? `Enviada al cliente el ${new Date(e.enviada_en).toLocaleString('es-CL')}.` : 'Aún no se envía al cliente.'}${docsEstado?.fomaEnviado ? ' Si ya copiaste estos datos a ADL Soft, vuelve a copiarlos.' : ''}`}
                        />
                    ))}
                </div>
            )}
            {historialDeCambios.length > 0 && (
                <details className="mb-3 rounded-md border bg-card px-3 py-2 text-sm">
                    <summary className="cursor-pointer font-medium">
                        Historial de cambios del muestreador ({historialDeCambios.length})
                    </summary>
                    <p className="mt-2 text-xs text-muted-foreground">
                        Todo lo que se corrigió después de subir el muestreo. Antes de enviar el FoMa son ediciones (el cliente no las ve); después son enmiendas.
                    </p>
                    <ol className="mt-2 flex flex-col gap-3">
                        {historialDeCambios.map((h, i) => (
                            <li key={`${h.fecha}-${i}`} className="rounded border-l-2 border-border pl-3">
                                <div className="font-medium">
                                    {h.tipo === 'ENMIENDA' ? `Enmienda - ${h.numero}` : 'Edición'}
                                    <span className="font-normal text-muted-foreground">
                                        {` · ${h.usuario || 'ADL'}${h.origen === 'ADLONE' ? ' (ADL)' : ''} · ${h.fecha ? new Date(h.fecha).toLocaleString('es-CL') : ''}`}
                                    </span>
                                </div>
                                {h.motivo && <div className="text-muted-foreground">{h.motivo}</div>}
                                {h.cambios.length > 0 ? (
                                    <ul className="mt-1 list-disc pl-5">
                                        {h.cambios.map((c, j) => (
                                            <li key={`${c.campo}-${j}`}>
                                                <span className="font-medium">{etiquetaDeCampo(c.campo)}:</span>{' '}
                                                <span className="text-muted-foreground line-through">{c.antes ?? 'sin dato'}</span>{' → '}
                                                <span>{c.despues ?? 'sin dato'}</span>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    h.resumen && <div className="text-muted-foreground">{h.resumen}</div>
                                )}
                                {h.cumplimiento?.length > 0 && (
                                    <div className="mt-1 text-xs text-muted-foreground">
                                        Cambió el cumplimiento: {h.cumplimiento.map((c) => `${c.parametro} en ${c.punto} pasó de «${c.antes || 'sin dato'}» a «${c.despues || 'sin dato'}»`).join('; ')}.
                                    </div>
                                )}
                            </li>
                        ))}
                    </ol>
                </details>
            )}

            {/* Cabecera: identidad del muestreo y acciones. El detalle de datos va en el panel "Resumen" */}
            <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-2">
                    <Button variant="ghost" size="icon" className="mt-0.5" onClick={handleBack}>
                        <IconArrowLeft size={20} />
                    </Button>
                    <div className="min-w-0">
                        <h2 className="m-0 truncate text-2xl font-semibold tracking-tight">{ficha?.nombre_empresa || '—'}</h2>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                            <Badge variant="secondary" className="tabular-nums">{(oiInforme && oiInforme.idAgenda === Number(ficha?.id_agendamam) && ficha?.caso_adlab && oiInforme.visible.startsWith(ficha.caso_adlab) ? oiInforme.visible : ficha?.caso_adlab) || 'Sin caso'}</Badge>
                            <Badge variant="success">EJECUTADO</Badge>
                            {isRechazada && <Badge variant="destructive">RECHAZADA</Badge>}
                            <span>{ficha?.nombre_centro || '—'}</span><span>·</span><span>{ficha?.nombre_objetivomuestreo_ma || '—'}</span>
                            <span>·</span><span className="tabular-nums" title="Correlativo">{ficha?.frecuencia_correlativo || 'Correlativo S/N'}</span>
                        </div>
                    </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                        {/* Botón Información — abre el HelpCenter */}
                        <Button variant="outline" className="font-medium" onClick={() => setHelpCenterOpen(true)}>
                            <IconInfoCircle size={14} /> Información
                        </Button>

                        {!(activeModule === 'gem' || activeModule === 'unidades-gem') && (
                            <ProtectedContent permission="MA_COMERCIAL_REMUESTREAR">
                                <Button variant="outline" className="text-accent-violet hover:text-accent-violet" onClick={() => setActiveSubmodule('ma-remuestreo')}>
                                    <IconRefresh size={18} /> Remuestreo
                                </Button>
                            </ProtectedContent>
                        )}
                        <ProtectedContent permission="FI_EXP_MC">
                            <Button
                                variant={isRechazada ? 'destructive' : 'outline'}
                                title={isRechazada ? 'Atención: Esta ficha ha sido rechazada' : 'Descargar PDF'}
                                onClick={async () => {
                                    try {
                                        const pdfBlob = await fichaService.downloadPdf(Number(selectedFichaId));
                                        const url = window.URL.createObjectURL(pdfBlob);
                                        const link = document.createElement('a');
                                        const fileName = ficha?.caso_adlab || selectedCorrelativo || `Ficha_${selectedFichaId}`;
                                        link.href = url;
                                        link.setAttribute('download', `${fileName}.pdf`);
                                        document.body.appendChild(link);
                                        link.click();
                                        document.body.removeChild(link);
                                        window.URL.revokeObjectURL(url);
                                    } catch (err) {
                                        console.error('Error downloading PDF:', err);
                                    }
                                }}
                            >
                                <IconDownload size={16} /> Exportar PDF
                            </Button>
                        </ProtectedContent>

                        {/* Realizado por GEM - solo visible para rol GEM MAM PM */}
                        {(activeModule === 'gem' || activeModule === 'unidades-gem') && isGemMamPm && (
                            <div className={cn('rounded-lg border px-3 py-1.5', realizadoGem?.realizado ? 'border-success bg-success/10' : 'border-border')}>
                                <div className="flex flex-col items-center gap-1">
                                    <span className={cn('text-center text-[11px] font-semibold', realizadoGem?.realizado ? 'text-success' : 'text-muted-foreground')}>
                                        Realizado por GEM
                                    </span>
                                    <Switch
                                        checked={realizadoGem?.realizado || false}
                                        disabled={realizadoGem?.realizado || realizadoLoading}
                                        onCheckedChange={() => { if (!realizadoGem?.realizado) setConfirmModalOpen(true); }}
                                    />
                                    {realizadoGem?.realizado && (
                                        <div className="flex flex-col items-center">
                                            <span className="text-[10px] font-semibold text-success">✓ Confirmado</span>
                                            <span className="text-[10px] text-muted-foreground"><strong>Por:</strong> {realizadoGem.userName}</span>
                                            <span className="text-[10px] text-muted-foreground"><strong>Fecha:</strong> {realizadoGem.fecha}</span>
                                            {hasPermission('GEM_USUARIOS') && (
                                                <Button variant="outline" size="sm" className="mt-1 h-7 px-2 text-[11px]" onClick={() => setRevertirAbierto(true)}>Revertir</Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
            </div>

            {/* Deshacer «Realizado por GEM»: motivo obligatorio */}
            <Dialog open={revertirAbierto} onOpenChange={(abierto) => { if (!abierto && !revirtiendo) { setRevertirAbierto(false); setMotivoRevertir(''); } }}>
                <DialogContent className="max-w-[460px]">
                    <DialogHeader>
                        <DialogTitle>Revertir «Realizado por GEM»</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-3 text-sm">
                        <p className="m-0 text-muted-foreground">El muestreo vuelve a «Listo para marcar». El OI no se cambia (se corrige aparte, en el informe de laboratorio). Queda registrado en el historial con su motivo.</p>
                        <label className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Motivo</span>
                            <Textarea rows={3} maxLength={300} value={motivoRevertir} onChange={(e) => setMotivoRevertir(e.target.value)} placeholder="Por qué se revierte" autoFocus />
                        </label>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={revirtiendo} onClick={() => { setRevertirAbierto(false); setMotivoRevertir(''); }}>Cancelar</Button>
                        <Button variant="destructive" disabled={revirtiendo || motivoRevertir.trim().length < 3} onClick={handleRevertirRealizado}>{revirtiendo ? 'Revirtiendo…' : 'Revertir'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Modal de confirmación Realizado por GEM + OI */}
            <Dialog
                open={confirmModalOpen}
                onOpenChange={(open) => {
                    if (!open) { setConfirmModalOpen(false); setOiNumero(''); setOiError(''); setGenerarFoma(true); setGenerarCadena(true); }
                }}
            >
                <DialogContent className="max-w-[520px]">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-warning">
                            <IconAlertTriangle size={18} />
                            Confirmar ingreso en ADL Soft
                        </DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-6">
                        {/* Texto explicativo */}
                        <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 p-3.5 text-warning">
                            <IconAlertTriangle size={16} className="mt-0.5 shrink-0" />
                            <div className="text-[13px]">
                                <p className="m-0">
                                    Estás a punto de marcar como <strong>Realizado por GEM</strong> este muestreo.
                                    Esto significa que la información ya fue ingresada <strong>correctamente</strong> en el sistema{' '}
                                    <strong>ADL Soft</strong>.
                                </p>
                                {docsEstado?.puedeCambiar && (
                                    <p className="m-0 mt-2 font-semibold">
                                        Ojo: el FoMa aún no se envía al cliente y el muestreador todavía puede enmendar sus datos. Si copiaste algo ahora, puede quedar distinto al FoMa final.
                                    </p>
                                )}
                                <p className="m-0 mt-2">
                                    Si es así, ingresa el <strong>ID de caso</strong> generado por ADL Soft:
                                </p>
                            </div>
                        </div>

                        {/* Input OI */}
                        <div>
                            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Código de caso (ADL Soft)</span>
                            <div className="flex items-start">
                                {/* Prefijo fijo */}
                                <div className="flex h-9 select-none items-center whitespace-nowrap rounded-l-md border border-r-0 border-border bg-muted px-3 text-[15px] font-extrabold tracking-wide text-primary">
                                    OI-
                                </div>
                                {/* Input numérico */}
                                <Input
                                    placeholder="ingrese el id"
                                    value={oiNumero}
                                    onChange={(e) => {
                                        setOiError('');
                                        setOiNumero(e.target.value.replace(/\D/g, ''));
                                    }}
                                    className={cn('flex-1 rounded-l-none text-[15px] font-bold tracking-wide', oiError && 'border-destructive')}
                                    maxLength={7}
                                    autoFocus
                                    onKeyDown={(e) => { if (e.key === 'Enter' && oiNumero.trim()) handleConfirmRealizado(); }}
                                />
                            </div>
                            {oiError && <span className="mt-1 block text-[11px] text-destructive">{oiError}</span>}
                            {/* Preview */}
                            {oiNumero.trim() && !oiError && (
                                <span className="mt-1.5 block text-xs font-semibold text-primary">
                                    Resultado: <strong>OI-{oiNumero.trim()}</strong>
                                </span>
                            )}
                        </div>

                        {/* A qué puntos de la visita va este OI (solo si la visita tiene más puntos) */}
                        {oiOpciones && oiOpciones.puntos.length > 0 && (
                            <div>
                                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">¿A qué puntos de la visita aplica este OI?</span>
                                <div className="flex flex-col gap-2">
                                    {([
                                        { v: 'punto', t: 'Solo este punto', d: 'Cada punto tiene su propio OI y su propio informe.' },
                                        { v: 'visita', t: `Toda la visita (${oiOpciones.puntos.length + 1} puntos)`, d: 'Un solo OI y un informe con todos los puntos.' },
                                        { v: 'puntos', t: 'Elegir puntos', d: 'Agrupa en este OI solo los puntos que elijas.' },
                                    ] as const).map((o) => (
                                        <label key={o.v} className="flex cursor-pointer items-start gap-2">
                                            <Radio checked={oiAlcance === o.v} onChange={() => setOiAlcance(o.v)} className="mt-0.5" />
                                            <div>
                                                <span className="block text-[13px]">{o.t}{o.v === oiOpciones.modoPorDefecto ? <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">(lo habitual en {oiOpciones.programa || 'este programa'})</span> : null}</span>
                                                <span className="text-[11px] text-muted-foreground">{o.d}</span>
                                            </div>
                                        </label>
                                    ))}
                                </div>
                                {oiAlcance === 'puntos' && (
                                    <div className="mt-2 flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-md border border-border p-2.5">
                                        {oiOpciones.puntos.map((p) => (
                                            <label key={p.id_agenda} className="flex cursor-pointer items-center gap-2 text-[13px]">
                                                <Checkbox
                                                    checked={oiIdsElegidos.includes(p.id_agenda)}
                                                    onCheckedChange={(c) => setOiIdsElegidos((prev) => c === true ? [...prev, p.id_agenda] : prev.filter((x) => x !== p.id_agenda))}
                                                />
                                                <span>{p.punto || `Ficha ${p.id_ficha}`}</span>
                                                {p.caso_adlab ? <span className="text-[11px] text-muted-foreground">· ya tiene {p.caso_adlab}</span> : null}
                                                {!p.retiro_completado ? <span className="text-[11px] text-warning">· retiro pendiente</span> : null}
                                            </label>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        <div>
                            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Regenerar documentos con este Caso</span>
                            <div className="flex flex-col gap-2">
                                <div className="flex items-start gap-2">
                                    <Switch checked={generarFoma} onCheckedChange={setGenerarFoma} />
                                    <div>
                                        <span className="block text-[13px]">Generar FoMa</span>
                                        <span className="text-[11px] text-muted-foreground">Reemplaza el encabezado 'Folio' por 'ID CASO' en el FoMa ya generado por la app móvil.</span>
                                    </div>
                                </div>
                                <div className="flex items-start gap-2">
                                    <Switch checked={generarCadena} onCheckedChange={setGenerarCadena} />
                                    <div>
                                        <span className="block text-[13px]">Generar Cadena de Custodia</span>
                                        <span className="text-[11px] text-muted-foreground">Regenera todas las Cadenas de Custodia ya generadas (una por laboratorio) con el nuevo encabezado.</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="h-px bg-border" />
                    </div>
                    <DialogFooter>
                        <Button
                            variant="outline"
                            disabled={realizadoLoading}
                            onClick={() => { setConfirmModalOpen(false); setOiNumero(''); setOiError(''); setGenerarFoma(true); setGenerarCadena(true); }}
                        >
                            Cancelar
                        </Button>
                        <Button
                            className="bg-primary text-white hover:bg-primary/90"
                            disabled={realizadoLoading || !oiNumero.trim() || (oiAlcance === 'puntos' && !!oiOpciones && oiOpciones.puntos.length > 0 && oiIdsElegidos.length === 0)}
                            onClick={handleConfirmRealizado}
                        >
                            {realizadoLoading && <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            <IconCheck size={16} /> Confirmar y Guardar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-5 max-lg:grid-cols-1">
            <Tabs defaultValue="resultados" className="w-full min-w-0">
                <TabsList className="h-auto flex-wrap justify-start">
                    <TabsTrigger value="resultados" className="gap-1.5">
                        <IconDatabase size={16} /> Resultados
                    </TabsTrigger>
                    <TabsTrigger value="informe" className="gap-1.5">
                        <IconFlask size={16} /> Informe de laboratorio
                    </TabsTrigger>
                    <TabsTrigger value="fotos" className="gap-1.5">
                        <IconPhoto size={16} /> Fotos
                    </TabsTrigger>
                    <TabsTrigger value="firmas" className="gap-1.5">
                        <IconSignature size={16} /> Firmas
                    </TabsTrigger>
                    <TabsTrigger value="documentos" className="gap-1.5">
                        <IconFileText size={16} /> Documentos
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="informe" className="mt-4">
                    {idAgendaInforme > 0 && (
                        <InformeLaboratorioPanel key={`${idAgendaInforme}-${realizadoGem?.realizado ? 'gem' : ''}`} idAgendamam={idAgendaInforme} puedeEditar={isGemMamPm} onCambio={alCambiarInforme} />
                    )}
                </TabsContent>

                <TabsContent value="resultados" className="mt-4 flex flex-col gap-4">
                            <div data-seccion="equipos">
                                <div className="p-4">
                                    {isPuntual ? (
                                        <div>
                                            <div className="mb-4 flex items-center gap-2">
                                                <IconTool className="text-accent-orange" size={20} />
                                                <h5 className="m-0 text-base font-semibold">Equipos Utilizados</h5>
                                            </div>
                                            <div className="flex flex-col gap-2">
                                                {equiposInstUsados.length > 0 ? (
                                                    equiposInstUsados.map((eq: any, i: number) => (
                                                        <div key={i} className="rounded-md border border-border p-2">
                                                            <span className="block text-[13px] font-semibold">{eq.nombre}</span>
                                                            <span className="text-xs text-muted-foreground">Código: {eq.codigo}</span>
                                                        </div>
                                                    ))
                                                ) : <span className="text-[13px] italic text-muted-foreground">No hay equipos registrados.</span>}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
                                            <div>
                                                <div className="mb-4 flex items-center gap-2">
                                                    <IconTool className="text-accent-orange" size={20} />
                                                    <h5 className="m-0 text-base font-semibold">Equipos Instalación</h5>
                                                </div>
                                                <div className="flex flex-col gap-2">
                                                    {equiposInstalacion.length > 0 ? (
                                                        equiposInstalacion.map((eq: any, i: number) => (
                                                            <div key={i} className="rounded-md border border-border p-2">
                                                                <span className="block text-[13px] font-semibold">{eq.nombre}</span>
                                                                <span className="text-xs text-muted-foreground">Código: {eq.codigo}</span>
                                                            </div>
                                                        ))
                                                    ) : <span className="text-[13px] italic text-muted-foreground">No hay equipos registrados.</span>}
                                                </div>
                                            </div>
                                            <div>
                                                <div className="mb-4 flex items-center gap-2">
                                                    <IconTool className="text-accent-blue" size={20} />
                                                    <h5 className="m-0 text-base font-semibold">Equipos Retiro</h5>
                                                </div>
                                                <div className="flex flex-col gap-2">
                                                    {equiposRetiro.length > 0 ? (
                                                        equiposRetiro.map((eq: any, i: number) => (
                                                            <div key={i} className="rounded-md border border-border p-2">
                                                                <span className="block text-[13px] font-semibold">{eq.nombre}</span>
                                                                <span className="text-xs text-muted-foreground">Código: {eq.codigo}</span>
                                                            </div>
                                                        ))
                                                    ) : <span className="text-[13px] italic text-muted-foreground">No hay equipos registrados.</span>}
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                    <div className="my-6 flex items-center gap-3">
                                        <hr className="flex-1 border-t border-border" />
                                        <span className="text-xs text-muted-foreground">Condiciones de Medición</span>
                                        <hr className="flex-1 border-t border-border" />
                                    </div>
                                    <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                                        <div>
                                            <span className="block text-[11px] font-semibold text-muted-foreground">FLUJO LAMINAR</span>
                                            <Badge variant={procesos?.instalacion?.condiciones?.flujoLaminar === 'S' ? 'success' : 'outline'}>
                                                {procesos?.instalacion?.condiciones?.flujoLaminar === 'S' ? 'SÍ' : 'NO'}
                                            </Badge>
                                        </div>
                                        <div>
                                            <span className="block text-[11px] font-semibold text-muted-foreground">VELOCIDAD UNIFORME</span>
                                            <Badge variant={procesos?.instalacion?.condiciones?.velUniforme === 'S' ? 'success' : 'outline'}>
                                                {procesos?.instalacion?.condiciones?.velUniforme === 'S' ? 'SÍ' : 'NO'}
                                            </Badge>
                                        </div>
                                    </div>
                                    <span className="mt-4 block text-[11px] font-semibold text-muted-foreground">OBSERVACIONES TÉCNICAS</span>
                                    <span className="text-[13px] italic text-muted-foreground">{procesos?.instalacion?.condiciones?.observaciones || 'Sin observaciones.'}</span>
                                </div>
                            </div>

                            <div data-seccion="datos">
                                <div className="p-4">
                                    <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
                                        {isPuntual ? (
                                            <div style={{ maxWidth: 360 }}>
                                                <h5 className="mb-2 text-base font-semibold text-accent-orange">Muestreo</h5>
                                                <div className="rounded-lg border border-border p-4">
                                                    <div className="flex flex-col gap-2">
                                                        <KV label="Fecha Muestreo" value={parseFechaStr(ficha?.ma_muestreo_fechai)} />
                                                        <KV label="Hora Muestreo" value={fmt(ficha?.ma_muestreo_horai)} />
                                                        <KV label="Temperatura" value={`${fmt(ficha?.ma_temperaturai)} °C`} color="var(--sc-warning)" />
                                                        <KV label="Temperatura corregida" value={`${fmt(ficha?.temperatura_corregidai)} °C`} color="var(--sc-warning)" />
                                                        <KV label="pH" value={fmt(ficha?.ma_phi)} color="var(--sc-warning)" />
                                                        {conLectura(ficha?.totalizador_inicio) && <KV label="Totalizador Inicio" value={`${fmt(ficha?.totalizador_inicio)} m³`} />}
                                                        {conLectura(ficha?.totalizador_final) && <KV label="Totalizador Término" value={`${fmt(ficha?.totalizador_final)} m³`} />}
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <div>
                                                    <h5 className="mb-2 text-base font-semibold text-accent-orange">Instalación</h5>
                                                    <div className="rounded-lg border border-border p-4">
                                                        <div className="flex flex-col gap-2">
                                                            <KV label="Fecha Inicio" value={parseFechaStr(ficha?.ma_muestreo_fechai)} />
                                                            <KV label="Hora Inicio" value={fmt(ficha?.ma_muestreo_horai)} />
                                                            <KV label="Temp. Inicio" value={`${fmt(ficha?.ma_temperaturai)} °C`} color="var(--sc-warning)" />
                                                            <KV label="Temp. Inicio corregida" value={`${fmt(ficha?.temperatura_corregidai)} °C`} color="var(--sc-warning)" />
                                                            <KV label="pH Inicio" value={fmt(ficha?.ma_phi)} color="var(--sc-warning)" />
                                                            {conLectura(ficha?.totalizador_inicio) && <KV label="Totalizador Inicio" value={`${fmt(ficha?.totalizador_inicio)} m³`} />}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div>
                                                    <h5 className="mb-2 text-base font-semibold text-primary">Retiro</h5>
                                                    <div className="rounded-lg border border-border p-4">
                                                        <div className="flex flex-col gap-2">
                                                            <KV label="Fecha Término" value={parseFechaStr(ficha?.ma_muestreo_fechat)} />
                                                            <KV label="Hora Término" value={fmt(ficha?.ma_muestreo_horat)} />
                                                            <KV label="Temp. Término" value={`${fmt(ficha?.ma_temperaturat)} °C`} color="var(--sc-primary)" />
                                                            <KV label="Temp. Término corregida" value={`${fmt(ficha?.temperatura_corregidat)} °C`} color="var(--sc-primary)" />
                                                            <KV label="pH Término" value={fmt(ficha?.ma_pht)} color="var(--sc-primary)" />
                                                            {conLectura(ficha?.totalizador_final) && <KV label="Totalizador Final" value={`${fmt(ficha?.totalizador_final)} m³`} />}
                                                        </div>
                                                    </div>
                                                </div>
                                            </>
                                        )}

                                        {/* Datos Compuestos / VDD */}
                                        {ficha?.tipo_fichaingresoservicio !== 'Puntual' && (
                                            <div>
                                                <h5 className="mb-2 text-base font-semibold text-accent-cyan">Datos Compuestos / VDD</h5>
                                                <div className="rounded-lg border border-border p-4">
                                                    <div className="flex flex-col gap-2">
                                                        <KV label="Fecha Compuesta" value={parseFechaStr(ficha?.ma_fecha_compuesta)} />
                                                        <KV label="Hora Compuesta" value={fmt(ficha?.ma_hora_compuesta)} />
                                                        <KV label="Temp. Compuesta" value={`${fmt(ficha?.ma_temperatura_compuesta)} °C`} color="var(--sc-primary)" />
                                                        <KV label="Temp. Compuesta corregida" value={`${fmt(ficha?.temperatura_corregidacompuesta)} °C`} color="var(--sc-primary)" />
                                                        <KV label="pH Compuesto" value={fmt(ficha?.ma_ph_compuesta)} color="var(--sc-primary)" />
                                                        <div className="flex justify-between">
                                                            <span className="text-[13px] font-semibold text-muted-foreground">VDD</span>
                                                            <span className="text-[15px] font-semibold text-primary">{conLectura(ficha?.totalizador_inicio) || conLectura(ficha?.totalizador_final) ? `${fmt(ficha?.vdd)} m³/h` : 'No aplica'}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div data-seccion="analisis">
                                <div className="p-4">
                                    <div className="flex flex-col gap-6">
                                        {/* Análisis de Terreno */}
                                        <div>
                                            <div className="mb-4 flex items-center gap-2">
                                                <IconTool className="text-accent-cyan" size={20} />
                                                <h5 className="m-0 text-base font-semibold">Análisis de Terreno</h5>
                                            </div>
                                            <div className="overflow-auto rounded-lg border border-border">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow className="bg-primary/5 hover:bg-primary/5">
                                                            <TableHead>Parámetro</TableHead>
                                                            <TableHead className="text-center">Valor</TableHead>
                                                            {hayObservacionesTerreno && <TableHead>Observación</TableHead>}
                                                            {showUf && <TableHead className="text-center">UF</TableHead>}
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {analisisTerreno.map((item: any, i: number) => (
                                                            <TableRow key={i}>
                                                                <TableCell className="font-semibold">{item.parametro}</TableCell>
                                                                <TableCell className="text-center"><Badge variant="outline">{item.valor}</Badge></TableCell>
                                                                {hayObservacionesTerreno && <TableCell className="max-w-[320px] whitespace-normal text-[13px] text-muted-foreground">{item.observacion ? String(item.observacion) : '—'}</TableCell>}
                                                                {showUf && (
                                                                    <TableCell className="text-center font-semibold">{item.uf_individual > 0 ? Number(item.uf_individual).toFixed(2) : '—'}</TableCell>
                                                                )}
                                                            </TableRow>
                                                        ))}
                                                        {analisisTerreno.length === 0 && (
                                                            <TableRow>
                                                                <TableCell colSpan={2 + (showUf ? 1 : 0) + (hayObservacionesTerreno ? 1 : 0)} className="text-center">
                                                                    <span className="text-[13px] italic text-muted-foreground">No hay parámetros de terreno registrados.</span>
                                                                </TableCell>
                                                            </TableRow>
                                                        )}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        </div>

                                        {/* Análisis de Laboratorio */}
                                        <div>
                                            <div className="mb-4 flex items-center gap-2">
                                                <IconFlask className="text-accent-blue" size={20} />
                                                <h5 className="m-0 text-base font-semibold">Análisis de Laboratorio</h5>
                                            </div>
                                            <div className="overflow-auto rounded-lg border border-border">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow className="bg-primary/5 hover:bg-primary/5">
                                                            <TableHead>Parámetro</TableHead>
                                                            <TableHead>Laboratorio Asignado</TableHead>
                                                            {showUf && <TableHead className="text-center">UF</TableHead>}
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {analisisLaboratorio.map((item: any, i: number) => (
                                                            <TableRow key={i}>
                                                                <TableCell className="font-semibold">{item.parametro}</TableCell>
                                                                <TableCell>
                                                                    <span className="text-xs" style={{ color: item.id_laboratorioensayo_2 > 0 ? 'var(--sc-warning)' : 'var(--sc-primary)' }}>
                                                                        {item.nombre_laboratorioensayo || '—'}
                                                                    </span>
                                                                </TableCell>
                                                                {showUf && (
                                                                    <TableCell className="text-center font-semibold">{item.uf_individual > 0 ? Number(item.uf_individual).toFixed(2) : '—'}</TableCell>
                                                                )}
                                                            </TableRow>
                                                        ))}
                                                        {analisisLaboratorio.length === 0 && (
                                                            <TableRow>
                                                                <TableCell colSpan={showUf ? 3 : 2} className="text-center">
                                                                    <span className="text-[13px] italic text-muted-foreground">No hay parámetros de laboratorio registrados.</span>
                                                                </TableCell>
                                                            </TableRow>
                                                        )}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                </TabsContent>

                            <TabsContent value="fotos" className="mt-4">
                                <div className="p-4">
                                    {isPuntual ? (
                                        <div>
                                            <div className="mb-4 flex items-center gap-2">
                                                <IconPhoto className="text-accent-orange" size={20} />
                                                <h5 className="m-0 text-base font-semibold">Fotos Muestreo</h5>
                                            </div>
                                            <div className="rounded-lg border border-border p-4">
                                                <PhotoGrid
                                                    photos={fotosPuntual}
                                                    emptyText="No hay fotos de muestreo."
                                                    onOpen={setOpenedImage}
                                                />
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-6">
                                            <div>
                                                <div className="mb-4 flex items-center gap-2">
                                                    <IconPhoto className="text-accent-orange" size={20} />
                                                    <h5 className="m-0 text-base font-semibold">Fotos Instalación</h5>
                                                </div>
                                                <div className="rounded-lg border border-border p-4">
                                                    <PhotoGrid
                                                        photos={fotosInstalacion}
                                                        emptyText="No hay fotos de instalación."
                                                        onOpen={setOpenedImage}
                                                    />
                                                </div>
                                            </div>
                                            <hr className="border-t border-border" />
                                            <div>
                                                <div className="mb-4 flex items-center gap-2">
                                                    <IconPhoto className="text-accent-blue" size={20} />
                                                    <h5 className="m-0 text-base font-semibold">Fotos Retiro</h5>
                                                </div>
                                                <div className="rounded-lg border border-border p-4">
                                                    <PhotoGrid
                                                        photos={fotosRetiro}
                                                        emptyText="No hay fotos de retiro."
                                                        onOpen={setOpenedImage}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                    <div className="mt-6">
                                        <div className="mb-4 flex items-center gap-2">
                                            <IconPhoto className="text-primary" size={20} />
                                            <h5 className="m-0 text-base font-semibold">Fotos de las mediciones</h5>
                                        </div>
                                        <div className="rounded-lg border border-border p-4">
                                            <MedicionPhotoGrid fotos={fotosMedicion} mostrarFase={!isPuntual} onOpen={setOpenedImage} />
                                        </div>
                                    </div>
                                </div>
                            </TabsContent>

                            <TabsContent value="firmas" className="mt-4">
                                <div className="p-4">
                                    {isPuntual ? (
                                        <FirmasBloque proceso={procesos?.instalacion} nombreOrigen="instalacion" />
                                    ) : (
                                        <Tabs defaultValue="instalacion_f" className="w-full">
                                            <div className="flex justify-center">
                                                <TabsList>
                                                    <TabsTrigger value="instalacion_f">Instalación</TabsTrigger>
                                                    <TabsTrigger value="retiro_f">Retiro</TabsTrigger>
                                                </TabsList>
                                            </div>
                                            <TabsContent value="instalacion_f">
                                                <FirmasBloque proceso={procesos?.instalacion} nombreOrigen="instalacion" />
                                            </TabsContent>
                                            <TabsContent value="retiro_f">
                                                <FirmasBloque proceso={procesos?.retiro} nombreOrigen="retiro" />
                                            </TabsContent>
                                        </Tabs>
                                    )}
                                </div>
                            </TabsContent>

                <TabsContent value="documentos" className="mt-4">
                    <Card className="w-full p-5">
                        <div className="flex flex-col gap-6">
                            <div>
                                <h4 className="m-0 text-lg font-semibold text-primary">Documentos de Respaldo</h4>
                                <span className="text-xs text-muted-foreground">Archivos PDF generados para el cliente y laboratorios</span>
                            </div>

                            {isPuntual && (otrosPuntosEjecutados.length > 0 || puntosPendientesVisita.length > 0) && (
                                <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
                                    <span className="text-[13px] font-semibold text-foreground">Generar el FoMa de la visita</span>
                                    <span className="text-xs text-muted-foreground">Según el OI: uno por punto, y uno solo para los puntos que comparten OI (en Certificación ASC, uno para toda la visita mientras no haya OI).</span>
                                    <div className="flex flex-wrap gap-2">
                                        <Button size="sm" variant="outline" disabled={!!generandoFoma} onClick={() => generarFomaDeVisita('oi')}>
                                            {generandoFoma === 'oi' ? 'Generando...' : 'Según el OI'}
                                        </Button>
                                        <Button size="sm" variant="outline" disabled={!!generandoFoma} onClick={() => generarFomaDeVisita('visita')}>
                                            {generandoFoma === 'visita' ? 'Generando...' : 'Uno con todos los puntos'}
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {Number(data?.ficha?.id_agendamam) > 0 && (
                                <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
                                    <span className="text-[13px] font-semibold text-foreground">Rehacer los documentos</span>
                                    <span className="text-xs text-muted-foreground">Vuelve a crear el FoMa y las cadenas de custodia ya generados con los datos guardados hoy. Úselo si se corrigió la temperatura, los equipos u otro dato después de generarlos.</span>
                                    <div>
                                        <Button size="sm" variant="outline" disabled={rehaciendo} onClick={rehacerDocumentos}>
                                            {rehaciendo ? 'Rehaciendo...' : 'Rehacer documentos'}
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {Number(data?.ficha?.id_agendamam) > 0 && (
                                <CadenasGenerar idAgendamam={Number(data?.ficha?.id_agendamam)} onGenerada={recargarDocumentos} />
                            )}

                            <DocumentosPrevios documentos={media?.previos} />

                            {media?.documentos && media.documentos.length > 0 ? (
                                <div className="flex flex-col gap-6">
                                    {/* FoMa Group */}
                                    {media.documentos.filter((d: any) => d.tipo === 'FoMa').length > 0 && (
                                        <div>
                                            <SectionDivider label="FOMA" />
                                            <div className="flex flex-col gap-2">
                                                {media.documentos.filter((d: any) => d.tipo === 'FoMa').map((doc: any, index: number) => (
                                                    <Card key={`foma-${index}`} className="p-3">
                                                        <div className="flex flex-nowrap justify-between">
                                                            <div className="flex flex-nowrap items-center gap-2">
                                                                <IconWrap color="var(--sc-destructive)" bg="color-mix(in srgb, var(--sc-destructive) 10%, transparent)"><IconFileText size={18} /></IconWrap>
                                                                <div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-[13px] font-semibold">{doc.label}</span>
                                                                        {doc.enmienda && (
                                                                        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', doc.desactualizado ? 'bg-destructive/10 text-destructive' : 'bg-success/15 text-success')}>
                                                                        {doc.desactualizado ? `Sin rehacer tras la enmienda ${doc.enmienda}` : `Vigente, con la enmienda ${doc.enmienda}`}
                                                                        </span>
                                                                        )}
                                                                    </div>
                                                                    <span className="text-xs text-muted-foreground">{doc.nombre}</span>
                                                                </div>
                                                            </div>
                                                            <div className="flex gap-2">
                                                                <Button size="sm" variant="outline" onClick={() => window.open(`${apiClient.defaults.baseURL}${doc.ruta}`, '_blank')}>
                                                                    <IconExternalLink size={12} /> Abrir
                                                                </Button>
                                                                {doc.tipo === 'FoMa' && fomaYaEnviado && (
                                                                    <span className="self-center rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success">Ya fue enviado al cliente</span>
                                                                )}
                                                                {doc.tipo === 'FoMa' && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline"
                                                                    className="text-accent-green hover:text-accent-green"
                                                                    onClick={(e) => { e.stopPropagation(); abrirReenvio(doc); }}
                                                                >
                                                                    <IconSend size={12} /> Enviar al cliente
                                                                </Button>
                                                                )}
                                                                <Button
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    onClick={() => handleDownload(`${apiClient.defaults.baseURL}${doc.ruta}`, doc.nombre)}
                                                                >
                                                                    <IconDownload size={12} /> Descargar
                                                                </Button>
                                                            </div>
                                                        </div>
                                                    </Card>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Cadena de Custodia Group */}
                                    {media.documentos.filter((d: any) => d.tipo === 'Cadena de Custodia').length > 0 && (
                                        <div>
                                            <SectionDivider label="CADENAS DE CUSTODIA" />
                                            <div className="flex flex-col gap-2">
                                                {media.documentos.filter((d: any) => d.tipo === 'Cadena de Custodia').map((doc: any, index: number) => {
                                                    const isExpanded = expandedDocs.includes(doc.nombre);
                                                    const labTests = analisis?.filter((a: any) =>
                                                        a.tipo_analisis === 'Laboratorio' &&
                                                        doc.label && a.nombre_laboratorioensayo &&
                                                        (a.nombre_laboratorioensayo.toLowerCase().includes(doc.label.toLowerCase()) ||
                                                            doc.label.toLowerCase().includes(a.nombre_laboratorioensayo.toLowerCase()))
                                                    ) || [];

                                                    return (
                                                        <Card key={`cadena-${index}`} className="overflow-hidden p-0">
                                                            <div className="cursor-pointer p-2" onClick={() => toggleDoc(doc.nombre)}>
                                                                <div className="flex flex-nowrap justify-between">
                                                                    <div className="flex flex-nowrap items-center gap-2">
                                                                        <IconWrap color="var(--sc-primary)" bg="color-mix(in srgb, var(--sc-primary) 10%, transparent)"><IconFileText size={18} /></IconWrap>
                                                                        <div>
                                                                            <div className="flex items-center gap-2">
                                                                                <span className="text-[13px] font-semibold">{doc.label}</span>
                                                                                {doc.enmienda && (
                                                                                <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', doc.desactualizado ? 'bg-destructive/10 text-destructive' : 'bg-success/15 text-success')}>
                                                                                {doc.desactualizado ? `Sin rehacer tras la enmienda ${doc.enmienda}` : `Vigente, con la enmienda ${doc.enmienda}`}
                                                                                </span>
                                                                                )}
                                                                                {doc.formato && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{doc.formato}</span>}
                                                                                {isExpanded ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                                                                            </div>
                                                                            <span className="text-xs text-muted-foreground">{doc.nombre}</span>
                                                                        </div>
                                                                    </div>
                                                                    <div className="flex gap-2">
                                                                        <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); window.open(`${apiClient.defaults.baseURL}${doc.ruta}`, '_blank'); }}>
                                                                            <IconExternalLink size={12} /> Abrir
                                                                        </Button>
                                                                        {doc.tipo === 'FoMa' && fomaYaEnviado && (
                                                                    <span className="self-center rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success">Ya fue enviado al cliente</span>
                                                                )}
                                                                        {doc.tipo === 'FoMa' && (
                                                                        <Button
                                                                            size="sm"
                                                                            variant="outline"
                                                                            className="text-accent-green hover:text-accent-green"
                                                                            onClick={(e) => { e.stopPropagation(); abrirReenvio(doc); }}
                                                                        >
                                                                            <IconSend size={12} /> Enviar al cliente
                                                                        </Button>
                                                                        )}
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="sm"
                                                                            onClick={(e) => { e.stopPropagation(); handleDownload(`${apiClient.defaults.baseURL}${doc.ruta}`, doc.nombre); }}
                                                                        >
                                                                            <IconDownload size={12} /> Descargar
                                                                        </Button>
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {isExpanded && (
                                                                <div className="border-t border-border bg-muted/40 p-4">
                                                                    <span className="mb-2 block text-[11px] font-semibold text-muted-foreground">ANÁLISIS ASOCIADOS A ESTA CADENA:</span>
                                                                    {labTests.length > 0 ? (
                                                                        <div className="overflow-hidden rounded-md border border-border bg-card">
                                                                            <Table>
                                                                                <TableHeader>
                                                                                    <TableRow><TableHead>Parámetro</TableHead></TableRow>
                                                                                </TableHeader>
                                                                                <TableBody>
                                                                                    {labTests.map((t: any, idx: number) => (
                                                                                        <TableRow key={idx}><TableCell>{t.parametro}</TableCell></TableRow>
                                                                                    ))}
                                                                                </TableBody>
                                                                            </Table>
                                                                        </div>
                                                                    ) : (
                                                                        <span className="text-xs italic text-muted-foreground">No se pudieron vincular análisis automáticamente por nombre.</span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </Card>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="flex flex-col items-center gap-2 py-8">
                                    <IconFileText size={40} className="text-muted-foreground" />
                                    <span className="text-muted-foreground">No se encontraron documentos (FoMa/Cadenas) en la carpeta del correlativo.</span>
                                </div>
                            )}

                            {media?.documentos_anteriores?.length > 0 && (
                                <details className="rounded-lg border border-border bg-muted/40 p-3">
                                    <summary className="cursor-pointer text-[13px] font-semibold text-muted-foreground">
                                        Versiones anteriores a una enmienda ({media.documentos_anteriores.length}): no imprimir ni enviar
                                    </summary>
                                    <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                                        {media.documentos_anteriores.map((doc: any) => (
                                            <li key={doc.ruta} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
                                                <span className="min-w-0 text-[13px]">
                                                    <span className="font-semibold">{doc.label}</span>
                                                    <span className="block break-all text-xs text-muted-foreground">Antes de la enmienda {doc.enmienda}. {doc.nombre}</span>
                                                </span>
                                                <Button size="sm" variant="ghost" onClick={() => window.open(`${apiClient.defaults.baseURL}${doc.ruta}`, '_blank')}>
                                                    <IconExternalLink size={12} /> Abrir
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                </details>
                            )}
                        </div>
                    </Card>
                </TabsContent>
            </Tabs>

            <aside className="flex flex-col gap-4 lg:sticky lg:top-3">
                <Card className="p-4">
                    <h4 className="m-0 mb-3 text-sm font-semibold tracking-tight">Resumen</h4>
                    <dl className="m-0 grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                        <dt className="text-muted-foreground">Empresa</dt><dd className="m-0 break-words font-medium">{ficha?.nombre_empresa || '—'}</dd>
                        <dt className="text-muted-foreground">Contacto</dt><dd className="m-0 break-words font-medium">{ficha?.nombre_contacto || '—'}</dd>
                        <dt className="text-muted-foreground">Centro</dt><dd className="m-0 break-words font-medium">{ficha?.nombre_centro || '—'}</dd>
                        <dt className="text-muted-foreground">Objetivo</dt><dd className="m-0 break-words font-medium">{ficha?.nombre_objetivomuestreo_ma || '—'}</dd>
                        <dt className="text-muted-foreground">Ubicación</dt>
                        <dd className="m-0 flex items-start gap-1 break-words font-medium tabular-nums">
                            <span>{ficha?.latitud ? `${ficha.latitud}, ${ficha.longitud}` : (ficha?.ma_coordenadas || '—')}</span>
                            {ficha?.referencia_googlemaps && (
                                <a href={ficha.referencia_googlemaps} target="_blank" rel="noopener noreferrer" className="text-primary" title="Abrir en el mapa"><IconMapPin size={14} /></a>
                            )}
                        </dd>
                        {isPuntual ? (
                            <>
                                <dt className="text-muted-foreground">Fecha</dt><dd className="m-0 font-medium tabular-nums">{parseFechaStr(ficha?.ma_muestreo_fechai)}</dd>
                                <dt className="text-muted-foreground">Muestreador</dt><dd className="m-0 font-medium">{procesos?.instalacion?.nombreMuestreador || '—'}</dd>
                            </>
                        ) : (
                            <>
                                <dt className="text-muted-foreground">Inicio</dt><dd className="m-0 font-medium tabular-nums">{parseFechaStr(ficha?.ma_muestreo_fechai)}<span className="block font-normal text-muted-foreground">{procesos?.instalacion?.nombreMuestreador || '—'}</span></dd>
                                <dt className="text-muted-foreground">Término</dt><dd className="m-0 font-medium tabular-nums">{parseFechaStr(ficha?.ma_muestreo_fechat)}<span className="block font-normal text-muted-foreground">{procesos?.retiro?.nombreMuestreador || '—'}</span></dd>
                            </>
                        )}
                    </dl>
                </Card>
                {(() => {
                    const nombreObs = (n: any) => !!n && n !== 'S/D';
                    const hayObs = nombreObs(procesos?.instalacion?.nombreObservador) || nombreObs(procesos?.retiro?.nombreObservador) || otrosPuntosEjecutados.some((p) => p.observador);
                    const ejecutados = 1 + otrosPuntosEjecutados.length;
                    const faltan = puntosPendientesVisita.length;
                    const pasos: { titulo: string; ok: boolean; detalle: string }[] = [
                        { titulo: 'Puntos ejecutados', ok: faltan === 0, detalle: faltan > 0 ? `${ejecutados} de ${ejecutados + faltan} puntos` : `${ejecutados} ${ejecutados === 1 ? 'punto' : 'puntos'}` },
                        { titulo: 'Firma del observador', ok: hayObs, detalle: hayObs ? 'Registrada' : 'Falta registrarla' },
                        { titulo: 'Caso asignado', ok: !!ficha?.caso_adlab, detalle: ficha?.caso_adlab || 'Sin asignar' },
                        { titulo: 'Realizado por GEM', ok: !!realizadoGem?.realizado, detalle: realizadoGem?.realizado ? realizadoGem.userName : 'Pendiente' },
                    ];
                    return (
                        <Card className="p-4">
                            <h4 className="m-0 mb-2 text-sm font-semibold tracking-tight">Cierre del muestreo</h4>
                            <div className="divide-y divide-border">
                                {pasos.map((p) => (
                                    <div key={p.titulo} className="flex items-start gap-2.5 py-2 text-[13px]">
                                        <span className={cn('mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-[1.5px] text-[10px] font-semibold', p.ok ? 'border-success bg-success text-white' : 'border-warning text-warning')}>{p.ok ? '✓' : '!'}</span>
                                        <div>
                                            <div className="font-medium">{p.titulo}</div>
                                            <div className="text-xs text-muted-foreground">{p.detalle}</div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    );
                })()}
            </aside>
            </div>

            <Dialog open={!!openedImage} onOpenChange={(open) => { if (!open) setOpenedImage(null); }}>
                <DialogContent className="max-w-[80vw] p-0">
                    {openedImage && (
                        <img
                            src={openedImage}
                            className="max-h-[90vh] w-full object-contain"
                            alt=""
                        />
                    )}
                </DialogContent>
            </Dialog>

            <Dialog open={resendModalOpen} onOpenChange={setResendModalOpen}>
                <DialogContent className="max-w-[520px]">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-primary">
                            <IconWrap color="var(--sc-primary)" bg="color-mix(in srgb, var(--sc-primary) 10%, transparent)" size={28}><IconSend size={16} /></IconWrap>
                            Enviar el FoMa al cliente
                        </DialogTitle>
                    </DialogHeader>
                    {selectedDocument && (
                        <div className="flex flex-col gap-4">
                            {resendSuccess ? (
                                <div className="flex flex-col items-center gap-4 py-8">
                                    <IconWrap color="var(--sc-success)" bg="color-mix(in srgb, var(--sc-success) 15%, transparent)" size={80}><IconCheck size={40} /></IconWrap>
                                    <h3 className="m-0 text-center text-xl font-semibold">FoMa enviado</h3>
                                    <span className="text-center text-muted-foreground">El correo salió al cliente con copia al equipo de ADL.</span>
                                    <Button variant="outline" className="mt-4" onClick={() => setResendModalOpen(false)}>
                                        Cerrar y volver a la ficha
                                    </Button>
                                </div>
                            ) : resendPaso === 2 ? (
                                <>
                                    <div className="flex flex-col gap-2">
                                        <h3 className="m-0 text-lg font-semibold">¿Revisaste el informe?</h3>
                                        <span className="text-[13px] text-muted-foreground">
                                            Una vez enviado, el FoMa llega al cliente y no se puede deshacer. Si aún no lo revisas, cierra esta ventana, ábrelo con «Abrir» y vuelve a enviar.
                                        </span>
                                    </div>
                                    {resendError && <WorkflowAlert type="error" title="Error de envío" message={resendError} />}
                                    <div className="flex justify-end gap-2">
                                        <Button variant="outline" disabled={resendLoading} onClick={() => setResendPaso(1)}>Aún no</Button>
                                        <Button className="bg-success text-white hover:bg-success/90" disabled={resendLoading} onClick={handleResend}>
                                            {resendLoading && <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                                            <IconSend size={16} /> Sí, enviar
                                        </Button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3">
                                        <IconMailForward size={16} className="mt-0.5 shrink-0" />
                                        <span className="text-[13px]">
                                            Este correo llega a clientes reales. Se adjuntan todos los FoMa de la visita, no solo este punto.
                                        </span>
                                    </div>

                                    {fomaDest && fomaDest.ya_enviado && (
                                        <div className="flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-[13px]">
                                            <IconSend size={16} className="mt-0.5 shrink-0" />
                                            <span>
                                                Ya fue enviado al cliente{fomaDest.ya_enviado.veces > 1 ? ` (${fomaDest.ya_enviado.veces} veces)` : ''}
                                                {fomaDest.ya_enviado.fecha ? `, el último el ${new Date(fomaDest.ya_enviado.fecha).toLocaleDateString('es-CL')}` : ''}. Si continúa, el cliente recibirá otro correo.
                                            </span>
                                        </div>
                                    )}
                                    {fomaDestCargando && <span className="text-[13px] text-muted-foreground">Leyendo los destinatarios…</span>}
                                    {resendError && <WorkflowAlert type="error" title="No se pudo continuar" message={resendError} />}

                                    {fomaDest && (
                                        <div className="flex flex-col gap-3">
                                            <div>
                                                <span className="mb-1 block text-[13px] font-semibold">Para{fomaDest.centro ? `: ${fomaDest.centro}` : ''}</span>
                                                {fomaDest.para.length === 0
                                                    ? <span className="text-[13px] text-destructive">Este muestreo no tiene correo de empresa ni contactos confirmados del centro. No se puede enviar.</span>
                                                    : <ul className="m-0 list-none p-0 text-[13px]">{fomaDest.para.map((c) => <li key={c} className="break-all">{c}</li>)}</ul>}
                                            </div>
                                            <div>
                                                <span className="mb-1 block text-[13px] font-semibold">Con copia al equipo de ADL</span>
                                                {fomaDest.cc.length === 0
                                                    ? <span className="text-[13px] text-muted-foreground">Sin copia interna.</span>
                                                    : <ul className="m-0 list-none p-0 text-[13px]">{fomaDest.cc.map((c) => <li key={c} className="break-all">{c}</li>)}</ul>}
                                            </div>
                                            {fomaDest.por_confirmar.length > 0 && (
                                                <div>
                                                    <span className="mb-1 block text-[13px] font-semibold">Por confirmar (no recibirán el FoMa)</span>
                                                    <ul className="m-0 list-none p-0 text-[13px] text-muted-foreground">{fomaDest.por_confirmar.map((c) => <li key={c} className="break-all">{c}</li>)}</ul>
                                                    <span className="text-[11px] text-muted-foreground">Se aprueban en Administración, Contactos de centro.</span>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    <div className="flex justify-end gap-2">
                                        <Button variant="outline" onClick={() => setResendModalOpen(false)}>Cancelar</Button>
                                        <Button
                                            className="bg-success text-white hover:bg-success/90"
                                            disabled={fomaDestCargando || !fomaDest || fomaDest.para.length === 0}
                                            onClick={() => setResendPaso(2)}
                                        >
                                            <IconSend size={16} /> Continuar
                                        </Button>
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
};

function IconWrap({ children, color, bg, size = 24 }: { children: React.ReactNode; color: string; bg: string; size?: number }) {
    return (
        <div
            className="flex shrink-0 items-center justify-center rounded-full"
            style={{ width: size, height: size, backgroundColor: bg, color }}
        >
            {children}
        </div>
    );
}

function SectionDivider({ label }: { label: string }) {
    return (
        <div className="mb-4 flex items-center gap-3">
            <span className="text-[11px] font-semibold text-muted-foreground">{label}</span>
            <hr className="flex-1 border-t border-border" />
        </div>
    );
}

// Un muestreo puntual no tiene inicio ni término: es una sola medición («muestreo»). El nombre del archivo trae «inicio» porque así lo guarda la app.
const etiquetaDeFoto = (parametro: string, puntual: boolean) => (puntual ? parametro.replace(/^(pH|Temperatura)\s+inicio$/i, '$1 muestreo') : parametro);

function MedicionPhotoGrid({ fotos, mostrarFase, onOpen }: { fotos: { ruta: string; parametro: string; fase: string | null }[]; mostrarFase: boolean; onOpen: (url: string) => void }) {
    if (!fotos || fotos.length === 0) {
        return <span className="text-[13px] italic text-muted-foreground">No hay fotos de mediciones.</span>;
    }
    return (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
            {fotos.map((foto, idx) => {
                const url = `${apiClient.defaults.baseURL}${foto.ruta}`;
                const etiqueta = etiquetaDeFoto(foto.parametro, !mostrarFase); // sin fases = punto puntual
                return (
                    <Card key={idx} className="cursor-pointer p-1 transition-shadow hover:shadow-md" onClick={() => onOpen(url)}>
                        <img
                            src={url}
                            className="h-[140px] w-full rounded object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).src = 'https://placehold.co/400x300?text=Sin+Imagen'; }}
                            alt={etiqueta}
                        />
                        <span className="mt-1 block truncate px-1 text-xs font-medium" title={etiqueta}>{etiqueta}</span>
                        {mostrarFase && foto.fase && <span className="block px-1 text-[10px] capitalize text-muted-foreground">{foto.fase === 'instalacion' ? 'Instalación' : 'Retiro'}</span>}
                    </Card>
                );
            })}
        </div>
    );
}

function PhotoGrid({ photos, emptyText, onOpen }: { photos?: string[]; emptyText: string; onOpen: (url: string) => void }) {
    if (!photos || photos.length === 0) {
        return <span className="text-[13px] italic text-muted-foreground">{emptyText}</span>;
    }
    return (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
            {photos.map((photo, idx) => {
                const url = `${apiClient.defaults.baseURL}${photo}`;
                return (
                    <Card key={idx} className="cursor-pointer p-1 transition-shadow hover:shadow-md" onClick={() => onOpen(url)}>
                        <img
                            src={url}
                            className="h-[140px] w-full rounded object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).src = 'https://placehold.co/400x300?text=Sin+Imagen'; }}
                            alt=""
                        />
                    </Card>
                );
            })}
        </div>
    );
}

function FirmasBloque({ proceso, nombreOrigen }: { proceso: any; nombreOrigen: string }) {
    const firmaMuestreador = proceso?.firmas?.find((f: any) => f.rol === 'muestreador');
    const firmaObservador = proceso?.firmas?.find((f: any) => f.rol === 'observador');
    const tieneObservador = proceso?.nombreObservador && proceso?.nombreObservador !== 'S/D';

    return (
        <div className="flex flex-col gap-6">
            <Card className="p-5">
                <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
                    <div>
                        <span className="mb-1 block text-xs font-semibold text-muted-foreground">MUESTREADOR</span>
                        <span className="text-base font-semibold">{proceso?.nombreMuestreador || '—'}</span>
                        <div className="mt-4 flex min-h-[120px] items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 p-2">
                            {firmaMuestreador ? (
                                <img src={`${apiClient.defaults.baseURL}${firmaMuestreador.ruta}`} className="h-[100px] object-contain" alt={`Firma muestreador ${nombreOrigen}`} />
                            ) : <span className="text-xs italic text-muted-foreground">Sin firma registrada.</span>}
                        </div>
                    </div>
                    <div>
                        <span className="mb-1 block text-xs font-semibold text-muted-foreground">OBSERVACIONES MUESTREADOR</span>
                        <div className="h-40 overflow-y-auto rounded-lg bg-muted/40 p-4">
                            <span className="text-[13px] italic">
                                {proceso?.observaciones || 'Sin observaciones.'}
                            </span>
                        </div>
                    </div>
                </div>
            </Card>

            <SectionDivider label="Observador de terreno" />

            {tieneObservador ? (
                <Card className="p-5">
                    <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
                        <div>
                            <span className="mb-1 block text-xs font-semibold text-muted-foreground">NOMBRE OBSERVADOR</span>
                            <span className="text-sm font-semibold">{proceso.nombreObservador}</span>
                            <span className="mb-1 mt-4 block text-xs font-semibold text-muted-foreground">CARGO</span>
                            <span className="text-[13px]">{proceso.cargoObservador || '—'}</span>
                        </div>
                        <div>
                            <span className="mb-1 block text-xs font-semibold text-muted-foreground">FIRMA OBSERVADOR</span>
                            <div className="flex min-h-[120px] items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 p-2">
                                {firmaObservador ? (
                                    <img src={`${apiClient.defaults.baseURL}${firmaObservador.ruta}`} className="h-[100px] object-contain" alt={`Firma observador ${nombreOrigen}`} />
                                ) : <span className="text-xs italic text-muted-foreground">Sin firma registrada.</span>}
                            </div>
                        </div>
                    </div>
                </Card>
            ) : (
                <WorkflowAlert type="info" title="Observador de terreno no registrado en el proceso" message="No se registró un observador de terreno para este proceso." />
            )}
        </div>
    );
}
