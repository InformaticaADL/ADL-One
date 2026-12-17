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
import { MedicionesPunto } from '../components/muestreo/MedicionesPunto';
import { SelectorPunto } from '../components/muestreo/SelectorPunto';
import { TodosLosPuntos, clavePunto, type PuntoVisita } from '../components/muestreo/TodosLosPuntos';
import { VisorFotos, type FotoVisor } from '../components/muestreo/VisorFotos';
import { armarMediciones, normalizar } from '../utils/medicionesPunto';

// Pestaña abierta: se recuerda en la sesión, así al recargar o volver al muestreo se sigue donde se estaba
const CLAVE_PESTANA = 'ma-muestreo-pestana';
const PESTANAS = ['todos', 'resultados', 'laboratorio', 'documentos', 'firmas'];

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
    const [pestana, setPestanaEstado] = useState(() => { const g = sessionStorage.getItem(CLAVE_PESTANA) || ''; return PESTANAS.includes(g) ? g : 'resultados'; });
    const setPestana = (p: string) => { setPestanaEstado(p); sessionStorage.setItem(CLAVE_PESTANA, p); };
    const [visor, setVisor] = useState<{ fotos: FotoVisor[]; indice: number | null }>({ fotos: [], indice: null });
    const verFotos = (fotos: FotoVisor[], indice: number) => setVisor({ fotos, indice });
    const [generarAbierto, setGenerarAbierto] = useState(false);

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

    // Puntos de la visita en el orden en que se hicieron (el primero que se hizo es el Punto 1); los pendientes, al final
    const puntosVisita: PuntoVisita[] = barraVigente ? [
        ...[...barraVigente.ejecutados]
            .sort((a, b) => (a.hora && b.hora ? a.hora.localeCompare(b.hora) : a.hora ? -1 : b.hora ? 1 : a.id_ficha - b.id_ficha))
            .map((p) => ({ idFicha: p.id_ficha, correlativo: p.correlativo, nombre: p.punto || `Ficha ${p.id_ficha}`, hora: p.hora ? p.hora.slice(11, 16) : null, pendiente: false })),
        ...puntosPendientesVisita.map((p) => ({ idFicha: p.id_ficha, correlativo: p.correlativo || `pendiente-${p.id_ficha}`, nombre: p.punto || `Ficha ${p.id_ficha}`, hora: null, pendiente: true })),
    ] : [];
    const hayVisita = puntosVisita.length > 1;
    const puntoAbierto = puntosVisita.find((p) => !p.pendiente && p.idFicha === Number(selectedFichaId) && agendaDe(p.correlativo) === agendaDe(selectedCorrelativo));
    const claveActual = puntoAbierto ? clavePunto(puntoAbierto) : '';
    const elegirPunto = (p: PuntoVisita) => { if (!p.pendiente && clavePunto(p) !== claveActual) setSelectedFicha(p.idFicha, p.correlativo); };
    const renderBarraVisita = () => (hayVisita ? (
        <SelectorPunto
            puntos={puntosVisita.map((p) => ({ clave: clavePunto(p), nombre: p.nombre, hora: p.hora, pendiente: p.pendiente }))}
            actual={claveActual}
            onElegir={(c) => { const p = puntosVisita.find((x) => clavePunto(x) === c); if (p) elegirPunto(p); }}
        />
    ) : null);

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

    // Mediciones del punto con su equipo, cumplimiento, fotos y correcciones
    const { mediciones, otrasFotos } = armarMediciones(data);
    const fotosGenerales: FotoVisor[] = isPuntual
        ? (fotosPuntual || []).map((ruta: string) => ({ ruta, etiqueta: 'Foto del punto' }))
        : [...(fotosInstalacion || []).map((ruta: string) => ({ ruta, etiqueta: 'Instalación' })), ...(fotosRetiro || []).map((ruta: string) => ({ ruta, etiqueta: 'Retiro' }))];
    const fotosDelPunto: FotoVisor[] = [...fotosGenerales, ...otrasFotos];
    const todasLasFotos: FotoVisor[] = [...mediciones.flatMap((m) => m.fotos), ...fotosDelPunto];
    const codigosUsados = new Set(mediciones.map((m) => m.equipo?.codigo).filter(Boolean));
    const otrosEquipos: string[] = equiposInstUsados.filter((e: any) => !codigosUsados.has(String(e.codigo || '').trim())).map((e: any) => String(e.codigo || e.nombre || '').trim()).filter(Boolean);
    const ufLaboratorio: Record<string, number> = Object.fromEntries(analisisLaboratorio.map((a: any) => [`${ficha?.id_agendamam}|${normalizar(a.parametro)}`, Number(a.uf_individual) || 0]));

    const horaPunto = isPuntual
        ? [parseFechaStr(ficha?.ma_muestreo_fechai), fmt(ficha?.ma_muestreo_horai)].join(', ')
        : `${parseFechaStr(ficha?.ma_muestreo_fechai)} ${fmt(ficha?.ma_muestreo_horai)} hasta ${parseFechaStr(ficha?.ma_muestreo_fechat)} ${fmt(ficha?.ma_muestreo_horat)}`;
    const horasVisita = (barraVigente?.ejecutados || []).map((p) => p.hora).filter((h): h is string => !!h).sort();
    const fechaVisita = hayVisita && horasVisita.length
        ? (horasVisita[0].slice(0, 10) === horasVisita[horasVisita.length - 1].slice(0, 10)
            ? `${parseFechaStr(horasVisita[0].slice(0, 10))}, ${horasVisita[0].slice(11, 16)} a ${horasVisita[horasVisita.length - 1].slice(11, 16)}`
            : `${parseFechaStr(horasVisita[0].slice(0, 10))} al ${parseFechaStr(horasVisita[horasVisita.length - 1].slice(0, 10))}`)
        : isPuntual ? horaPunto : `${parseFechaStr(ficha?.ma_muestreo_fechai)} al ${parseFechaStr(ficha?.ma_muestreo_fechat)}`;
    const conNombre = (n: any) => !!n && n !== 'S/D';
    const muestreadorInicio = procesos?.instalacion?.nombreMuestreador;
    const muestreadorRetiro = procesos?.retiro?.nombreMuestreador;
    const datosVisita = [
        { etiqueta: 'Fecha', valor: fechaVisita },
        { etiqueta: isPuntual ? 'Muestreador' : 'Muestreador de instalación', valor: conNombre(muestreadorInicio) ? muestreadorInicio : '—' },
        ...(!isPuntual && conNombre(muestreadorRetiro) && muestreadorRetiro !== muestreadorInicio ? [{ etiqueta: 'Muestreador de retiro', valor: muestreadorRetiro }] : []),
        { etiqueta: 'Observador en terreno', valor: conNombre(procesos?.instalacion?.nombreObservador) ? procesos.instalacion.nombreObservador : conNombre(procesos?.retiro?.nombreObservador) ? procesos.retiro.nombreObservador : 'Sin registrar' },
        { etiqueta: 'Contacto', valor: ficha?.nombre_contacto || '—' },
        ...(barraVigente?.acompanante ? [{ etiqueta: 'Acompañante', valor: barraVigente.acompanante }] : []),
    ];
    const hayObservador = conNombre(procesos?.instalacion?.nombreObservador) || conNombre(procesos?.retiro?.nombreObservador) || otrosPuntosEjecutados.some((p) => p.observador);
    const ejecutadosVisita = 1 + otrosPuntosEjecutados.length;
    const faltanVisita = puntosPendientesVisita.length;
    const pasosCierre = [
        { titulo: 'puntos', ok: faltanVisita === 0, texto: hayVisita ? `${ejecutadosVisita} de ${ejecutadosVisita + faltanVisita} puntos ejecutados` : 'Muestreo ejecutado', detalle: '' },
        { titulo: 'observador', ok: hayObservador, texto: hayObservador ? 'Firma del observador' : 'Falta la firma del observador', detalle: hayObservador ? '' : 'Sin ella la visita no se puede dar por cerrada' },
        { titulo: 'caso', ok: !!ficha?.caso_adlab, texto: ficha?.caso_adlab ? 'Caso asignado' : 'Sin caso asignado', detalle: ficha?.caso_adlab || '' },
        { titulo: 'gem', ok: !!realizadoGem?.realizado, texto: realizadoGem?.realizado ? 'Realizado por GEM' : 'Realizado por GEM pendiente', detalle: realizadoGem?.realizado ? `${realizadoGem.userName}, ${realizadoGem.fecha}` : '' },
    ];

    return (
        <div className="shadcn-scope w-full max-w-full overflow-x-hidden p-4">

            {/* Visita: no cambia al elegir otro punto */}
            <div className="mb-3 flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-2">
                    <Button variant="ghost" size="icon" className="mt-0.5" onClick={handleBack} aria-label="Volver">
                        <IconArrowLeft size={20} />
                    </Button>
                    <div className="min-w-0">
                        <h2 className="m-0 truncate text-2xl font-semibold tracking-tight">{ficha?.nombre_centro || '—'}</h2>
                        <div className="text-sm text-muted-foreground">{ficha?.nombre_empresa || '—'}</div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                            <Badge variant="secondary" className="tabular-nums">{(oiInforme && oiInforme.idAgenda === Number(ficha?.id_agendamam) && ficha?.caso_adlab && oiInforme.visible.startsWith(ficha.caso_adlab) ? oiInforme.visible : ficha?.caso_adlab) || 'Sin caso'}</Badge>
                            <Badge variant="success">Ejecutado</Badge>
                            {isRechazada && <Badge variant="destructive">Rechazada</Badge>}
                            <span>{[ficha?.nombre_objetivomuestreo_ma, isPuntual ? 'puntual' : 'compuesta'].filter(Boolean).join(', ')}</span>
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

            {/* Cierre del muestreo */}
            <ul className="m-0 mb-4 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-[13px]" aria-label="Cierre del muestreo">
                {pasosCierre.map((p) => (
                    <li key={p.titulo} className="flex items-center gap-1.5" title={p.detalle}>
                        <span className={cn('grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-bold', p.ok ? 'bg-success text-white' : 'border-[1.5px] border-warning text-warning')} aria-hidden="true">{p.ok ? '✓' : '!'}</span>
                        <span>{p.texto}</span>
                    </li>
                ))}
            </ul>

            {/* Datos de la visita */}
            <Card className="mb-4 grid gap-x-5 gap-y-3 p-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
                {datosVisita.map((d) => (
                    <div key={d.etiqueta} className="min-w-0">
                        <div className="text-xs text-muted-foreground">{d.etiqueta}</div>
                        <div className="break-words text-sm font-medium tabular-nums">{d.valor}</div>
                    </div>
                ))}
            </Card>

            {docsEstado?.puedeCambiar && (
                <div className="mb-3">
                    <WorkflowAlert type="warning" title="Aún no copies estos datos a ADL Soft"
                        message="El FoMa todavía no se envía al cliente, así que el muestreador puede corregir lo que ingresó. Espera a que el FoMa se envíe y copia entonces." />
                </div>
            )}
            {historialDeCambios.length > 0 && (
                <details className="mb-4 rounded-md border bg-card px-3 py-2 text-sm">
                    <summary className="cursor-pointer font-medium">Historial de correcciones ({historialDeCambios.length})</summary>
                    <p className="mt-2 text-xs text-muted-foreground">Lo que se corrigió después de subir el muestreo. Antes de enviar el FoMa son ediciones (el cliente no las ve); después, enmiendas.</p>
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
                                {h.tipo === 'ENMIENDA' && <div className="text-xs text-muted-foreground">{h.enviada_en ? `Enviada al cliente el ${new Date(h.enviada_en).toLocaleString('es-CL')}.` : 'Aún no se envía al cliente.'}{docsEstado?.fomaEnviado ? ' Si ya copiaste estos datos a ADL Soft, vuelve a copiarlos.' : ''}</div>}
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

            <Tabs value={pestana === 'todos' && !hayVisita ? 'resultados' : pestana} onValueChange={setPestana} className="w-full min-w-0">
                {/* Barra del punto: queda a la vista al bajar */}
                <div className="sticky top-0 z-10 mb-5 border-b border-border bg-background pb-3 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        {renderBarraVisita()}
                        <TabsList className="h-auto flex-wrap justify-start">
                            {hayVisita && <TabsTrigger value="todos">Todos los puntos</TabsTrigger>}
                            <TabsTrigger value="resultados">Resultados</TabsTrigger>
                            <TabsTrigger value="laboratorio">Laboratorio</TabsTrigger>
                            <TabsTrigger value="documentos">Documentos</TabsTrigger>
                            <TabsTrigger value="firmas">Firmas</TabsTrigger>
                        </TabsList>
                    </div>
                    {(pestana === 'resultados' || pestana === 'laboratorio' || (pestana === 'todos' && !hayVisita)) && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
                            <span>Punto <span className="font-medium text-foreground">{ficha?.punto_muestreo || '—'}</span></span>
                            <span>{isPuntual ? 'Hora' : 'Desde'} <span className="font-medium tabular-nums text-foreground">{horaPunto}</span></span>
                            <span>Coordenadas <span className="font-medium tabular-nums text-foreground">{ficha?.latitud ? `${ficha.latitud}, ${ficha.longitud}` : (ficha?.ma_coordenadas || '—')}</span></span>
                            {ficha?.referencia_googlemaps && (
                                <a href={ficha.referencia_googlemaps} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                                    <IconMapPin size={14} /> Ver en el mapa
                                </a>
                            )}
                        </div>
                    )}
                </div>

                {hayVisita && (
                    <TabsContent value="todos" className="mt-0">
                        <TodosLosPuntos puntos={puntosVisita} actual={claveActual} onElegir={(p) => { elegirPunto(p); setPestana('resultados'); }} />
                    </TabsContent>
                )}

                <TabsContent value="resultados" className="mt-0 flex flex-col gap-7">
                    <section className="flex flex-col gap-2.5">
                        <h3 className="m-0 text-sm font-semibold">Mediciones en terreno</h3>
                        <MedicionesPunto mediciones={mediciones} todasLasFotos={todasLasFotos} onVerFotos={verFotos} />
                    </section>
                    <section className="flex flex-col gap-2.5">
                        <h3 className="m-0 text-sm font-semibold">Fotos del punto</h3>
                        {fotosDelPunto.length > 0 ? (
                            <div className="flex flex-wrap gap-3">
                                {fotosDelPunto.map((f) => (
                                    <button key={f.ruta} type="button" onClick={() => verFotos(todasLasFotos, todasLasFotos.findIndex((x) => x.ruta === f.ruta))}
                                        className="overflow-hidden rounded-lg border border-border text-left transition-opacity hover:opacity-85" aria-label={`Ver foto: ${f.etiqueta}`}>
                                        <img src={`${apiClient.defaults.baseURL}${f.ruta}`} alt="" className="h-24 w-36 object-cover" loading="lazy" />
                                        <span className="block max-w-36 truncate px-2 py-1 text-xs text-muted-foreground">{f.etiqueta}</span>
                                    </button>
                                ))}
                            </div>
                        ) : <p className="m-0 text-sm text-muted-foreground">No hay fotos generales del punto.</p>}
                    </section>
                    <section className="flex flex-col gap-2.5">
                        <h3 className="m-0 text-sm font-semibold">Condiciones</h3>
                        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
                            <span>Flujo laminar <span className="font-medium text-foreground">{procesos?.instalacion?.condiciones?.flujoLaminar === 'S' ? 'Sí' : 'No'}</span></span>
                            <span>Velocidad uniforme <span className="font-medium text-foreground">{procesos?.instalacion?.condiciones?.velUniforme === 'S' ? 'Sí' : 'No'}</span></span>
                            {conLectura(ficha?.totalizador_inicio) && <span>Totalizador <span className="font-medium tabular-nums text-foreground">{fmt(ficha?.totalizador_inicio)}{conLectura(ficha?.totalizador_final) ? ` a ${fmt(ficha?.totalizador_final)}` : ''} m³</span></span>}
                            {!isPuntual && conLectura(ficha?.vdd) && <span>VDD <span className="font-medium tabular-nums text-foreground">{fmt(ficha?.vdd)} m³/h</span></span>}
                            {otrosEquipos.length > 0 && <span>Otros equipos <span className="font-medium text-foreground">{otrosEquipos.join(', ')}</span></span>}
                        </div>
                        {procesos?.instalacion?.condiciones?.observaciones && <p className="m-0 text-sm text-muted-foreground">{procesos.instalacion.condiciones.observaciones}</p>}
                    </section>
                </TabsContent>

                <TabsContent value="laboratorio" className="mt-0">
                    {idAgendaInforme > 0 && (
                        <InformeLaboratorioPanel key={`${idAgendaInforme}-${realizadoGem?.realizado ? 'gem' : ''}`} idAgendamam={idAgendaInforme} puedeEditar={isGemMamPm} onCambio={alCambiarInforme} uf={showUf ? ufLaboratorio : undefined} />
                    )}
                </TabsContent>

                <TabsContent value="documentos" className="mt-0">
                    <div className="flex flex-col gap-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <h3 className="m-0 text-sm font-semibold">Documentos</h3>
                            {Number(data?.ficha?.id_agendamam) > 0 && <Button variant="outline" onClick={() => setGenerarAbierto(true)}><IconRefresh size={16} /> Generar o rehacer</Button>}
                        </div>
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
                                                                        {hayVisita && <Badge variant="secondary">{doc.visita ? 'De la visita' : 'Solo de este punto'}</Badge>}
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
                                                                        {hayVisita && <Badge variant="secondary">{doc.visita ? 'De la visita' : 'Solo de este punto'}</Badge>}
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
                        <DocumentosPrevios documentos={media?.previos} />
                    </div>
                </TabsContent>

                            <TabsContent value="firmas" className="mt-0">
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
            </Tabs>

            {/* Generar o rehacer documentos: solo si un documento está mal o hace falta otro */}
            <Dialog open={generarAbierto} onOpenChange={setGenerarAbierto}>
                <DialogContent className="max-h-[90vh] max-w-[640px] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Generar o rehacer documentos</DialogTitle>
                    </DialogHeader>
                    <p className="m-0 text-sm text-muted-foreground">Úselo solo si un documento está mal o necesita otro. Los generados aparecen en la lista al terminar.</p>
                    <div className="flex flex-col gap-4">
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


                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setGenerarAbierto(false)}>Cerrar</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <VisorFotos fotos={visor.fotos} indice={visor.indice} onCambiar={(i) => setVisor((v) => ({ ...v, indice: i }))} />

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
