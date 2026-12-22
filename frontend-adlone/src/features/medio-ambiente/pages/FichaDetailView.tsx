import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { fichaService, type OpcionEnvioFoma } from '../services/ficha.service';
import { HistorialEnvios } from '../components/muestreo/HistorialEnvios';
import { EditorFotos } from '../components/muestreo/EditorFotos';
import { EditorDatos } from '../components/muestreo/EditorDatos';
import { informeLabService, type InformeLaboratorio } from '../services/informeLab.service';
import { InformeLaboratorioPanel } from '../components/InformeLaboratorioPanel';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { BOTON, BOTON_ICONO, BOTON_PRINCIPAL, LISTA, LISTA_FILA, NOTA, PILL, PILL_BASE, SUBTITULO, TABLA, TABLA_CAJA, TD, TH, TITULO } from '../components/muestreo/estilos';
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
    IconAlertTriangle,
    IconChevronLeft,
    IconDots,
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
import { formatearCoordenadasUtm } from '../utils/coordenadasUtm';

// Pestaña abierta: se recuerda en la sesión, así al recargar o volver al muestreo se sigue donde se estaba
const CLAVE_PESTANA = 'ma-muestreo-pestana';
const PESTANAS = ['resultados', 'laboratorio', 'documentos'];
// «Todos los puntos» vive dentro de Resultados y también se recuerda
const CLAVE_TODOS = 'ma-muestreo-todos';
// Pestañas subrayadas, de 44 px de alto
const PESTANA = '-mb-px h-11 flex-none rounded-none border-0 border-b-2 border-transparent bg-transparent px-1 py-0 text-sm font-medium text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none';
/** «a», «a y b», «a, b y c». */
const conY = (l: string[]) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}`);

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
    const puedeEditarMuestreo = hasPermission('EDITAR_MUESTREO');
    const [editorFotosAbierto, setEditorFotosAbierto] = useState(false);
    const [editorDatosAbierto, setEditorDatosAbierto] = useState(false);

    const [loading, setLoading] = useState(true);
    // Ya hay un punto en pantalla: al pasar a otro no se vuelve a la pantalla de carga
    const hayDatos = useRef(false);
    const [error, setError] = useState<string | null>(null);
    const [data, setData] = useState<any>(null);
    const [openedImage, setOpenedImage] = useState<string | null>(null);
    const [pestana, setPestanaEstado] = useState(() => { const g = sessionStorage.getItem(CLAVE_PESTANA) || ''; return g === 'firmas' ? 'documentos' : PESTANAS.includes(g) ? g : 'resultados'; });
    const setPestana = (p: string) => { setPestanaEstado(p); sessionStorage.setItem(CLAVE_PESTANA, p); };
    const [verTodos, setVerTodosEstado] = useState(() => sessionStorage.getItem(CLAVE_TODOS) === '1' || sessionStorage.getItem(CLAVE_PESTANA) === 'todos');
    const setVerTodos = (v: boolean) => { setVerTodosEstado(v); sessionStorage.setItem(CLAVE_TODOS, v ? '1' : '0'); };
    const [todosConLimites, setTodosConLimites] = useState(true);
    const [visor, setVisor] = useState<{ fotos: FotoVisor[]; indice: number | null }>({ fotos: [], indice: null });
    const verFotos = (fotos: FotoVisor[], indice: number) => setVisor({ fotos, indice });
    const [generarAbierto, setGenerarAbierto] = useState(false);

    const [resendModalOpen, setResendModalOpen] = useState(false);
    const [selectedDocument, setSelectedDocument] = useState<any>(null);
    // El FoMa va al cliente: se muestra a quién llegará y se pide confirmar antes de enviar (igual que en ADL SAMPLING)
    const [resendPaso, setResendPaso] = useState<1 | 2>(1);
    const [fomaDest, setFomaDest] = useState<{ centro: string | null; ya_enviado: { veces: number; fecha: string | null } | null; para: string[]; cc: string[]; por_confirmar: string[] } | null>(null);
    const [opcionesEnvio, setOpcionesEnvio] = useState<OpcionEnvioFoma[] | null>(null);
    const [opcionesElegidas, setOpcionesElegidas] = useState<number[]>([]);
    const [recargaEnvios, setRecargaEnvios] = useState(0);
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
    const [oiIdsElegidos, setOiIdsElegidos] = useState<number[]>([]);

    useEffect(() => {
        if (!confirmModalOpen || !data?.ficha?.id_agendamam) return;
        let cancelado = false;
        setOiOpciones(null);
        setOiIdsElegidos([]);
        fichaService.getOpcionesOi(Number(data.ficha.id_agendamam))
            .then((o) => { if (cancelado) return; setOiOpciones(o); setOiIdsElegidos(o?.modoPorDefecto === 'visita' ? o.puntos.map((p) => p.id_agenda) : []); })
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

    const abrirReenvio = (doc: any) => {
        setSelectedDocument(doc);
        setResendSuccess(false);
        setResendError('');
        setResendPaso(1);
        setFomaDest(null);
        setResendModalOpen(true);
        setOpcionesEnvio(null);
        setOpcionesElegidas([]);
        // El FoMa de otro punto de la visita se envía desde su propia ficha
        const idF = Number(doc?.id_ficha || selectedFichaId);
        const corr = String(doc?.correlativo || selectedCorrelativo);
        fichaService.getOpcionesEnvioFoma(idF, corr)
            .then((lista) => { setOpcionesEnvio(lista); setOpcionesElegidas(lista.map((o, i) => (o.existe ? i : -1)).filter((i) => i >= 0)); })
            .catch(() => setOpcionesEnvio(null)); // sin la lista se envía todo, como siempre
        setFomaDestCargando(true);
        fichaService.getFomaDestinatarios(idF, corr)
            .then(setFomaDest)
            .catch((e: any) => setResendError(e.response?.data?.message || 'No se pudieron leer los destinatarios del FoMa'))
            .finally(() => setFomaDestCargando(false));
    };

    const envioParcial = !!opcionesEnvio && opcionesEnvio.length > 1 && opcionesElegidas.length < opcionesEnvio.filter((o) => o.existe).length;
    const sinSeleccion = !!opcionesEnvio && opcionesEnvio.length > 1 && opcionesElegidas.length === 0;

    const handleResend = async () => {
        setResendError('');
        setResendLoading(true);
        try {
            await fichaService.enviarDocumentoManual({
                idFicha: Number(selectedDocument?.id_ficha || selectedFichaId),
                correlativo: String(selectedDocument?.correlativo || selectedCorrelativo),
                documento: selectedDocument,
                // Solo si se eligieron algunos de los FoMa de la visita; sin esto van todos
                idsPuntos: envioParcial && opcionesEnvio ? Array.from(new Set(opcionesElegidas.flatMap((i) => opcionesEnvio[i].ids))) : undefined,
            });
            setResendSuccess(true);
            setRecargaEnvios((n) => n + 1);
        } catch (e: any) {
            setResendError(e.response?.data?.message || 'Error al enviar el FoMa');
            setResendPaso(1);
        } finally {
            setResendLoading(false);
        }
    };

    useEffect(() => {
        let vigente = true;
        const fetchDetail = async () => {
            if (!selectedFichaId || !selectedCorrelativo) {
                setError('No se ha seleccionado ninguna ficha');
                setLoading(false);
                return;
            }

            try {
                if (!hayDatos.current) setLoading(true);
                const response = await apiClient.get(`/api/fichas/${selectedFichaId}/execution-detail`, {
                    params: { correlativo: selectedCorrelativo }
                });
                // Si ya se eligió otro punto, esta respuesta llegó tarde y no se muestra
                if (!vigente) return;
                const responseData = response.data.data || response.data;
                hayDatos.current = true;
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
                } else {
                    setRealizadoGem(null);
                }
                setError(null);
            } catch (err: any) {
                if (!vigente) return;
                console.error('Error fetching detail:', err);
                setError(err.response?.data?.message || 'Error al cargar los detalles de la ficha');
            } finally {
                if (vigente) setLoading(false);
            }
        };

        fetchDetail();
        return () => { vigente = false; };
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

    // Estado de envío del FoMa de cada punto ejecutado de la visita (clave = id de ficha + correlativo)
    const [enviadoPorPunto, setEnviadoPorPunto] = useState<Record<string, { veces: number; fecha: string | null } | null>>({});
    useEffect(() => {
        const lista = barra?.ejecutados || [];
        if (lista.length < 2) { setEnviadoPorPunto({}); return; }
        let vigente = true;
        Promise.all(lista.map((p) =>
            fichaService.getFomaDestinatarios(p.id_ficha, p.correlativo)
                .then((d) => [`${p.id_ficha}|${p.correlativo}`, d.ya_enviado] as const)
                .catch(() => [`${p.id_ficha}|${p.correlativo}`, null] as const)
        )).then((pares) => { if (vigente) setEnviadoPorPunto(Object.fromEntries(pares)); });
        return () => { vigente = false; };
    }, [barra, recargaEnvios]);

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

    // Los demás puntos de la visita que recibirán este mismo OI (el punto abierto siempre lo recibe). Sin ninguno, el OI es solo de este punto;
    // con todos, de toda la visita; con algunos, de los elegidos.
    const alcanceOi: 'punto' | 'visita' | 'puntos' = !oiOpciones || oiOpciones.puntos.length === 0 || oiIdsElegidos.length === 0
        ? 'punto'
        : oiIdsElegidos.length === oiOpciones.puntos.length ? 'visita' : 'puntos';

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
                hayOtrosPuntos ? { alcance: alcanceOi, idsAgenda: alcanceOi === 'puntos' ? oiIdsElegidos : [] } : undefined,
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
    // «Todos» solo existe en Resultados
    const modoTodos = hayVisita && verTodos && pestana === 'resultados';
    const renderBarraVisita = (conTodos = false) => (hayVisita ? (
        <SelectorPunto
            puntos={puntosVisita.map((p) => ({ clave: clavePunto(p), nombre: p.nombre, hora: p.hora, pendiente: p.pendiente }))}
            actual={claveActual}
            onElegir={(c) => { const p = puntosVisita.find((x) => clavePunto(x) === c); if (p) { if (verTodos) setVerTodos(false); elegirPunto(p); } }}
            conTodos={conTodos}
            todosActivo={conTodos && modoTodos}
            onTodos={() => setVerTodos(true)}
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
    const nombreObservador: string = conNombre(procesos?.instalacion?.nombreObservador) ? procesos.instalacion.nombreObservador : conNombre(procesos?.retiro?.nombreObservador) ? procesos.retiro.nombreObservador : '';
    const nombreContacto = String(ficha?.nombre_contacto || '').trim();
    const mismoObservadorYContacto = !!nombreObservador && normalizar(nombreObservador) === normalizar(nombreContacto);
    const datosVisita = [
        { etiqueta: 'Fecha', valor: fechaVisita },
        { etiqueta: isPuntual ? 'Muestreador' : 'Muestreador de instalación', valor: conNombre(muestreadorInicio) ? muestreadorInicio : '—' },
        ...(!isPuntual && conNombre(muestreadorRetiro) && muestreadorRetiro !== muestreadorInicio ? [{ etiqueta: 'Muestreador de retiro', valor: muestreadorRetiro }] : []),
        ...(mismoObservadorYContacto ? [{ etiqueta: 'Observador y contacto', valor: nombreObservador }] : [
            { etiqueta: 'Observador en terreno', valor: nombreObservador || 'Sin registrar' },
            ...(nombreContacto ? [{ etiqueta: 'Contacto', valor: nombreContacto }] : []),
        ]),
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
    const textoPendiente: Record<string, string> = {
        puntos: faltanVisita === 1 ? 'falta ejecutar 1 punto' : `faltan ejecutar ${faltanVisita} puntos`,
        observador: 'registrar la firma del observador',
        caso: 'asignar caso',
        gem: 'registrar “Realizado por GEM”',
    };
    const pendientesCierre = pasosCierre.filter((p) => !p.ok).map((p) => ({ titulo: p.titulo, pendiente: textoPendiente[p.titulo] || p.texto }));
    const esModuloGem = activeModule === 'gem' || activeModule === 'unidades-gem';
    const puedeMarcarGem = esModuloGem && isGemMamPm;
    const hayMasAcciones = (!esModuloGem && hasPermission('MA_COMERCIAL_REMUESTREAR')) || (puedeMarcarGem && !!realizadoGem?.realizado && hasPermission('GEM_USUARIOS'));
    const oiVisible = (oiInforme && oiInforme.idAgenda === Number(ficha?.id_agendamam) && ficha?.caso_adlab && oiInforme.visible.startsWith(ficha.caso_adlab) ? oiInforme.visible : ficha?.caso_adlab) || '';
    const sinLimites = mediciones.length > 0 && mediciones.every((m) => m.cumplimiento === 'sin_limite');
    const fomas = (media?.documentos || []).filter((d: any) => d.tipo === 'FoMa');
    const cadenas = (media?.documentos || []).filter((d: any) => d.tipo === 'Cadena de Custodia');
    // En una visita: el FoMa de toda la visita (o de los puntos con la misma OI) y el FoMa propio de cada punto
    const fomasVisita = fomas.filter((d: any) => d.visita && !d.id_ficha);
    const fomasPunto = fomas.filter((d: any) => d.id_ficha);
    const fomasSueltos = fomas.filter((d: any) => !d.visita && !d.id_ficha);
    type FilaFoma = { doc?: any; nombre: string; hora?: string | null; enviado: { veces: number; fecha: string | null } | null };
    const tablaFoma = (filas: FilaFoma[]) => (
        <div className={TABLA_CAJA}>
            <table className={TABLA}>
                <thead>
                    <tr>
                        <th scope="col" className={cn(TH, 'w-[46%]')}>{hayVisita ? 'Punto o ámbito' : 'Punto de muestreo'}</th>
                        <th scope="col" className={cn(TH, 'w-[16%]')}>Estado</th>
                        <th scope="col" className={cn(TH, 'w-[38%]')}><span className="sr-only">Acciones</span></th>
                    </tr>
                </thead>
                <tbody>
                    {filas.map(({ doc, nombre, hora, enviado }, i) => (
                        <tr key={doc?.ruta || `sin-${i}`}>
                            <th scope="row" className={cn(TD, 'font-normal')}>
                                <span className="font-medium">{nombre}</span>
                                {hora && <span className="ml-2 text-xs text-muted-foreground">{hora}</span>}
                                {doc && <div className="mt-1 break-all text-xs text-muted-foreground">{doc.nombre}</div>}
                                {doc?.enmienda && (
                                    <span className={cn(PILL_BASE, doc.desactualizado ? PILL.peligro : PILL.neutro, 'mt-1.5')}>
                                        {doc.desactualizado ? `Sin rehacer tras la enmienda ${doc.enmienda}` : `Vigente, con la enmienda ${doc.enmienda}`}
                                    </span>
                                )}
                            </th>
                            <td className={TD}>
                                {!doc ? <span className={cn(PILL_BASE, PILL.neutro)}>Sin FoMa</span>
                                    : enviado ? <span className={cn(PILL_BASE, PILL.exito)}>Enviado</span> : <span className={cn(PILL_BASE, PILL.neutro)}>Sin enviar</span>}
                            </td>
                            <td className={TD}>
                                {doc ? (
                                    <div className="flex flex-wrap justify-end gap-2">
                                        <button type="button" className={BOTON} aria-label={`${enviado ? 'Reenviar' : 'Enviar'} FoMa ${nombre} al cliente`} onClick={() => abrirReenvio(doc)}>{enviado ? 'Reenviar' : 'Enviar'}</button>
                                        <button type="button" className={BOTON} aria-label={`Abrir FoMa ${nombre}`} onClick={() => window.open(`${apiClient.defaults.baseURL}${doc.ruta}`, '_blank')}>Abrir</button>
                                        <button type="button" className={BOTON} aria-label={`Descargar FoMa ${nombre}`} onClick={() => handleDownload(`${apiClient.defaults.baseURL}${doc.ruta}`, doc.nombre)}>Descargar</button>
                                    </div>
                                ) : <span className="text-xs text-muted-foreground">Aún no se genera</span>}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
    const exportarPdf = async () => {
        try {
            const pdfBlob = await fichaService.downloadPdf(Number(selectedFichaId));
            const url = window.URL.createObjectURL(pdfBlob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `${ficha?.caso_adlab || selectedCorrelativo || `Ficha_${selectedFichaId}`}.pdf`);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error('Error downloading PDF:', err);
        }
    };

    return (
        <div className="shadcn-scope w-full max-w-full overflow-x-hidden">
        <main className="flex w-full flex-col gap-8 p-4">

            {/* Visita: no cambia al elegir otro punto */}
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-3">
                    <button type="button" className={BOTON_ICONO} onClick={handleBack} aria-label="Volver">
                        <IconChevronLeft size={18} aria-hidden="true" />
                    </button>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-3">
                            <h1 className="m-0 text-2xl font-semibold leading-8 tracking-[-0.02em]">{ficha?.nombre_centro || '—'}</h1>
                            <span className={cn(PILL_BASE, PILL.exito)}>Ejecutado</span>
                            {isRechazada && <span className={cn(PILL_BASE, PILL.peligro)}>Rechazada</span>}
                            {oiVisible && <span className={cn(PILL_BASE, PILL.neutro, 'tabular-nums')}>{oiVisible}</span>}
                        </div>
                        <div className="text-sm text-muted-foreground">
                            {[ficha?.nombre_empresa, ficha?.nombre_objetivomuestreo_ma, isPuntual ? 'puntual' : 'compuesta'].filter(Boolean).join(', ')}
                        </div>
                    </div>
                </div>
                <div className="flex gap-2">
                    {puedeEditarMuestreo && (
                        <button type="button" className={BOTON} onClick={() => setEditorDatosAbierto(true)}>Corregir datos</button>
                    )}
                    {hasPermission('FI_EXP_MC') && (
                        <button type="button" className={BOTON_PRINCIPAL} onClick={exportarPdf} title={isRechazada ? 'Atención: esta ficha fue rechazada' : undefined}>Exportar PDF</button>
                    )}
                    {hayMasAcciones && <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button type="button" className={BOTON_ICONO} aria-label="Más acciones">
                                <IconDots size={18} aria-hidden="true" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {!esModuloGem && hasPermission('MA_COMERCIAL_REMUESTREAR') && (
                                <DropdownMenuItem onSelect={() => setActiveSubmodule('ma-remuestreo')}>Remuestreo</DropdownMenuItem>
                            )}
                            {puedeMarcarGem && realizadoGem?.realizado && hasPermission('GEM_USUARIOS') && (
                                <DropdownMenuItem onSelect={() => setRevertirAbierto(true)}>Revertir «Realizado por GEM»</DropdownMenuItem>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>}
                </div>
            </header>

            <div className="flex flex-col gap-4">
                {/* Qué falta para cerrar la visita */}
                {pendientesCierre.length > 0 && (
                    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-warning/40 bg-warning/10 px-4 py-3 text-foreground">
                        <div className="text-sm">
                            <strong className="font-semibold">{pendientesCierre.length === 1 ? '1 pendiente' : `${pendientesCierre.length} pendientes`}:</strong> {conY(pendientesCierre.map((p) => p.pendiente))}.
                        </div>
                        {puedeMarcarGem && !realizadoGem?.realizado && (
                            <button type="button" className={cn(BOTON, 'border-warning/60')} disabled={realizadoLoading} onClick={() => setConfirmModalOpen(true)}>
                                Asignar caso
                            </button>
                        )}
                    </div>
                )}

                {/* Datos de la visita */}
                <dl className="m-0 flex flex-wrap gap-x-12 gap-y-4">
                    {datosVisita.map((d) => (
                        <div key={d.etiqueta} className="flex min-w-0 flex-col gap-1">
                            <dt className="text-xs text-muted-foreground">{d.etiqueta}</dt>
                            <dd className="m-0 break-words text-sm font-medium tabular-nums">{d.valor}</dd>
                        </div>
                    ))}
                    <div className="flex min-w-0 flex-col gap-1">
                        <dt className="text-xs text-muted-foreground">Firma</dt>
                        <dd className="m-0 text-sm font-medium">{hayObservador ? 'Firmado por el observador' : 'Sin firma del observador'}</dd>
                    </div>
                    {realizadoGem?.realizado && (
                        <div className="flex min-w-0 flex-col gap-1">
                            <dt className="text-xs text-muted-foreground">Realizado por GEM</dt>
                            <dd className="m-0 text-sm font-medium tabular-nums">{realizadoGem.userName}, {realizadoGem.fecha}</dd>
                        </div>
                    )}
                </dl>
            </div>

            {docsEstado?.puedeCambiar && (
                <div>
                    <WorkflowAlert type="warning" title="Aún no copies estos datos a ADL Soft"
                        message="El FoMa todavía no se envía al cliente, así que el muestreador puede corregir lo que ingresó. Espera a que el FoMa se envíe y copia entonces." />
                </div>
            )}
            {historialDeCambios.length > 0 && (
                <details className="rounded-xl border border-border px-4 py-3 text-sm">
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
                                    {oiOpciones && oiOpciones.puntos.length > 0 ? (
                                        <>Estás a punto de marcar como <strong>Realizado por GEM</strong> el punto <strong>{ficha?.punto_muestreo || `Ficha ${ficha?.id_fichaingresoservicio}`}</strong>, de una visita de {oiOpciones.puntos.length + 1} puntos.</>
                                    ) : (
                                        <>Estás a punto de marcar como <strong>Realizado por GEM</strong> este muestreo.</>
                                    )}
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

                        {/* A qué puntos de la visita va este OI (solo si la visita tiene más puntos): todos se ven, con su nombre */}
                        {oiOpciones && oiOpciones.puntos.length > 0 && (
                            <div>
                                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Puntos de la visita que llevan este OI</span>
                                    <span className="flex gap-3 text-[12px]">
                                        <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setOiIdsElegidos(oiOpciones.puntos.map((p) => p.id_agenda))}>Toda la visita</button>
                                        <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setOiIdsElegidos([])}>Solo el punto abierto</button>
                                    </span>
                                </div>
                                <ul className="m-0 flex list-none flex-col divide-y divide-border rounded-md border border-border p-0">
                                    <li className="flex items-center gap-2 px-3 py-2 text-[13px]">
                                        <Checkbox checked disabled aria-label="Punto abierto, siempre lleva el OI" />
                                        <span className="min-w-0 flex-1">
                                            <span className="font-medium">{ficha?.punto_muestreo || `Ficha ${ficha?.id_fichaingresoservicio}`}</span>
                                            <span className="block text-[11px] text-muted-foreground">Punto abierto: es el que se marca como Realizado por GEM</span>
                                        </span>
                                    </li>
                                    {oiOpciones.puntos.map((p) => (
                                        <li key={p.id_agenda}>
                                            <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px]">
                                                <Checkbox
                                                    checked={oiIdsElegidos.includes(p.id_agenda)}
                                                    onCheckedChange={(c) => setOiIdsElegidos((prev) => c === true ? [...prev, p.id_agenda] : prev.filter((x) => x !== p.id_agenda))}
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <span className="font-medium">{p.punto || `Ficha ${p.id_ficha}`}</span>
                                                    {p.caso_adlab ? <span className="block text-[11px] text-muted-foreground">Ya tiene {p.caso_adlab}</span> : null}
                                                    {!p.retiro_completado ? <span className="block text-[11px] text-warning">Retiro pendiente: el OI se aplicará cuando se complete</span> : null}
                                                </span>
                                            </label>
                                        </li>
                                    ))}
                                </ul>
                                <span className="mt-1.5 block text-[11px] text-muted-foreground">
                                    {alcanceOi === 'visita' ? 'Un solo OI y un informe con todos los puntos.' : alcanceOi === 'punto' ? 'Cada punto tiene su propio OI y su propio informe.' : 'Estos puntos comparten OI; los demás tienen el suyo.'}
                                    {oiOpciones.programa ? ` Lo habitual en ${oiOpciones.programa}: ${oiOpciones.modoPorDefecto === 'visita' ? 'un OI para toda la visita' : 'un OI por punto'}.` : ''}
                                </span>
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
                            disabled={realizadoLoading || !oiNumero.trim()}
                            onClick={handleConfirmRealizado}
                        >
                            {realizadoLoading && <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                            <IconCheck size={16} /> Confirmar y Guardar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Tabs value={pestana} onValueChange={setPestana} className="flex w-full min-w-0 flex-col gap-6">
                <TabsList className="h-auto w-full flex-wrap justify-start gap-6 rounded-none border-b border-border bg-transparent p-0">
                    <TabsTrigger value="resultados" className={PESTANA}>Resultados</TabsTrigger>
                    <TabsTrigger value="laboratorio" className={PESTANA}>Laboratorio</TabsTrigger>
                    <TabsTrigger value="documentos" className={PESTANA}>Documentos y firmas</TabsTrigger>
                </TabsList>

                {(pestana === 'resultados' || pestana === 'laboratorio') && (
                    <div className="flex flex-col gap-3">
                        <h2 className={TITULO}>Puntos de muestreo</h2>
                        {hayVisita ? renderBarraVisita(pestana === 'resultados') : (
                            <SelectorPunto puntos={[{ clave: 'unico', nombre: ficha?.punto_muestreo || 'Punto', hora: null, pendiente: false }]} actual="unico" onElegir={() => undefined} />
                        )}
                        {!modoTodos && (
                            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">
                                <span>{isPuntual ? `Tomado a las ${fmt(ficha?.ma_muestreo_horai)}` : `Desde ${horaPunto}`}</span>
                                {pestana === 'resultados' && (
                                    <>
                                        {(ficha?.ma_coordenadas || ficha?.latitud) && <span className="tabular-nums">{formatearCoordenadasUtm(ficha?.ma_coordenadas) || `${ficha.latitud}, ${ficha.longitud}`}</span>}
                                        {ficha?.referencia_googlemaps && (
                                            <a href={ficha.referencia_googlemaps} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">Ver en el mapa</a>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                )}

                <TabsContent value="resultados" className="mt-0 flex flex-col gap-6">
                    <section className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h2 className={TITULO}>Mediciones en terreno</h2>
                            {(modoTodos ? !todosConLimites : sinLimites) && <span className={NOTA}>Sin límites definidos</span>}
                        </div>
                        {modoTodos
                            ? <TodosLosPuntos puntos={puntosVisita} onConLimites={setTodosConLimites} onVerFotos={verFotos} />
                            : <MedicionesPunto mediciones={mediciones} todasLasFotos={todasLasFotos} onVerFotos={verFotos} />}
                    </section>
                    {!modoTodos && (
                        <div className="flex flex-wrap gap-x-16 gap-y-8 pt-2">
                            <section className="flex flex-col gap-3">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <h2 className={TITULO}>Fotos del punto</h2>
                                    {puedeEditarMuestreo && (
                                        <button type="button" className={BOTON} onClick={() => setEditorFotosAbierto(true)}>Editar fotos</button>
                                    )}
                                </div>
                                {fotosDelPunto.length > 0 ? (
                                    <div className="flex flex-wrap gap-3">
                                        {fotosDelPunto.map((f) => (
                                            <button key={f.ruta} type="button" onClick={() => verFotos(todasLasFotos, todasLasFotos.findIndex((x) => x.ruta === f.ruta))}
                                                className="h-[108px] w-40 shrink-0 overflow-hidden rounded-lg border border-border bg-background p-0 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-ring"
                                                aria-label={`Ampliar foto del punto: ${f.etiqueta}`} title={f.etiqueta}>
                                                <img src={`${apiClient.defaults.baseURL}${f.ruta}`} alt="" className="block h-full w-full object-cover" loading="lazy" />
                                            </button>
                                        ))}
                                    </div>
                                ) : <p className="m-0 text-sm text-muted-foreground">No hay fotos del punto.</p>}
                            </section>
                            <section className="flex min-w-[280px] flex-1 flex-col gap-3">
                                <h2 className={TITULO}>Condiciones</h2>
                                <dl className="m-0 flex flex-wrap gap-x-10 gap-y-4">
                                    <div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Flujo laminar</dt><dd className="m-0 text-sm font-medium">{procesos?.instalacion?.condiciones?.flujoLaminar === 'S' ? 'Sí' : 'No'}</dd></div>
                                    <div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Velocidad uniforme</dt><dd className="m-0 text-sm font-medium">{procesos?.instalacion?.condiciones?.velUniforme === 'S' ? 'Sí' : 'No'}</dd></div>
                                    {conLectura(ficha?.totalizador_inicio) && (
                                        <div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Totalizador</dt><dd className="m-0 text-sm font-medium tabular-nums">{fmt(ficha?.totalizador_inicio)}{conLectura(ficha?.totalizador_final) ? ` a ${fmt(ficha?.totalizador_final)}` : ''} m³</dd></div>
                                    )}
                                    {!isPuntual && conLectura(ficha?.vdd) && <div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">VDD</dt><dd className="m-0 text-sm font-medium tabular-nums">{fmt(ficha?.vdd)} m³/h</dd></div>}
                                    <div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Observaciones</dt><dd className="m-0 text-sm font-medium">{procesos?.instalacion?.condiciones?.observaciones || 'Sin observaciones'}</dd></div>
                                </dl>
                            </section>
                        </div>
                    )}
                    <section className="flex flex-col gap-3">
                        <h2 className={TITULO}>Equipos utilizados en el muestreo</h2>
                        {equiposInstUsados.length > 0 ? (
                            <ul className="m-0 grid list-none gap-x-6 gap-y-4 p-0" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
                                {equiposInstUsados.map((e: any) => (
                                    <li key={e.codigo || e.nombre} className="flex flex-col gap-1">
                                        <span className="text-sm font-medium">{e.nombre || e.codigo}</span>
                                        {e.nombre && e.codigo && <span className="text-xs text-muted-foreground">{e.codigo}</span>}
                                    </li>
                                ))}
                            </ul>
                        ) : <p className="m-0 text-sm text-muted-foreground">No se registraron equipos.</p>}
                    </section>
                </TabsContent>

                <TabsContent value="laboratorio" className="mt-0">
                    {idAgendaInforme > 0 && (
                        <InformeLaboratorioPanel key={realizadoGem?.realizado ? 'gem' : 'sin-gem'} idAgendamam={idAgendaInforme} puedeEditar={isGemMamPm} onCambio={alCambiarInforme} uf={showUf ? ufLaboratorio : undefined} />
                    )}
                </TabsContent>

                <TabsContent value="documentos" className="mt-0 flex flex-col gap-8">
                    <section className="flex flex-col gap-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <h2 className={TITULO}>Documentos</h2>
                            {Number(data?.ficha?.id_agendamam) > 0 && <button type="button" className={BOTON} onClick={() => setGenerarAbierto(true)}>Generar o rehacer</button>}
                        </div>

                        {fomas.length > 0 && (
                            <>
                                {hayVisita && fomasVisita.length > 0 && (
                                    <div className="flex flex-col gap-2">
                                        <h3 className={SUBTITULO}>De toda la visita</h3>
                                        {tablaFoma(fomasVisita.map((doc: any) => ({ doc, nombre: doc.label, enviado: Object.values(enviadoPorPunto).find(Boolean) ?? fomaYaEnviado })))}
                                    </div>
                                )}
                                <div className="flex flex-col gap-2">
                                    <h3 className={SUBTITULO}>{hayVisita ? 'FoMa de cada punto' : 'FoMa'}</h3>
                                    {hayVisita
                                        ? tablaFoma(puntosVisita.filter((p) => !p.pendiente).map((p) => {
                                            const doc = fomasPunto.find((d: any) => Number(d.id_ficha) === p.idFicha && agendaDe(d.correlativo) === agendaDe(p.correlativo));
                                            return { doc, nombre: p.nombre, hora: p.hora, enviado: enviadoPorPunto[`${p.idFicha}|${p.correlativo}`] ?? null };
                                        }))
                                        : tablaFoma(fomasSueltos.map((doc: any) => ({ doc, nombre: fomasSueltos.length > 1 ? doc.label : (ficha?.punto_muestreo || doc.label), enviado: fomaYaEnviado })))}
                                </div>
                            </>
                        )}

                        {hayVisita && selectedFichaId && selectedCorrelativo ? (
                            <div className="flex flex-col gap-5">
                                {puntosVisita.filter((p) => !p.pendiente).map((p) => (
                                    <HistorialEnvios key={clavePunto(p)} titulo={`Envíos al cliente: ${p.nombre}`} idFicha={p.idFicha} correlativo={p.correlativo} recargar={recargaEnvios} />
                                ))}
                            </div>
                        ) : (
                            selectedFichaId && selectedCorrelativo && (
                                <HistorialEnvios idFicha={Number(selectedFichaId)} correlativo={selectedCorrelativo as string} recargar={recargaEnvios} />
                            )
                        )}

                        {cadenas.length > 0 && (
                            <div className="flex flex-col gap-2">
                                <h3 className={SUBTITULO}>Cadenas de custodia</h3>
                                <ul className={LISTA}>
                                    {cadenas.map((doc: any) => (
                                        <li key={doc.ruta} className={LISTA_FILA}>
                                            <div className="min-w-0">
                                                <span className="font-medium">{doc.formato ? `${doc.label}, ${doc.formato}` : doc.label}</span>
                                                <div className="mt-1 break-all text-xs text-muted-foreground">{doc.nombre}</div>
                                                {doc.enmienda && (
                                                    <span className={cn(PILL_BASE, doc.desactualizado ? PILL.peligro : PILL.neutro, 'mt-1.5')}>
                                                        {doc.desactualizado ? `Sin rehacer tras la enmienda ${doc.enmienda}` : `Vigente, con la enmienda ${doc.enmienda}`}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap justify-end gap-2">
                                                <button type="button" className={BOTON} aria-label={`Abrir cadena de custodia ${doc.label}`} onClick={() => window.open(`${apiClient.defaults.baseURL}${doc.ruta}`, '_blank')}>Abrir</button>
                                                <button type="button" className={BOTON} aria-label={`Descargar cadena de custodia ${doc.label}`} onClick={() => handleDownload(`${apiClient.defaults.baseURL}${doc.ruta}`, doc.nombre)}>Descargar</button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {fomas.length === 0 && cadenas.length === 0 && (
                            <p className="m-0 text-sm text-muted-foreground">No se encontraron documentos (FoMa o cadenas de custodia) en la carpeta del correlativo.</p>
                        )}

                        <DocumentosPrevios documentos={media?.previos} />

                        {media?.documentos_anteriores?.length > 0 && (
                            <details className="rounded-xl border border-border px-4 py-3">
                                <summary className="cursor-pointer text-[13px] font-medium text-muted-foreground">
                                    Versiones anteriores a una enmienda ({media.documentos_anteriores.length}): no imprimir ni enviar
                                </summary>
                                <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                                    {media.documentos_anteriores.map((doc: any) => (
                                        <li key={doc.ruta} className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="min-w-0 text-[13px]">
                                                <span className="font-medium">{doc.label}</span>
                                                <span className="block break-all text-xs text-muted-foreground">Antes de la enmienda {doc.enmienda}. {doc.nombre}</span>
                                            </span>
                                            <button type="button" className={BOTON} onClick={() => window.open(`${apiClient.defaults.baseURL}${doc.ruta}`, '_blank')}>Abrir</button>
                                        </li>
                                    ))}
                                </ul>
                            </details>
                        )}
                    </section>

                    <section className="flex flex-col gap-3">
                        <h2 className={TITULO}>{hayVisita ? 'Firmas de la visita' : 'Firmas'}</h2>
                        {isPuntual ? (
                            <FirmasBloque proceso={procesos?.instalacion} nombreOrigen="instalacion" />
                        ) : (
                            <div className="flex flex-col gap-6">
                                <div className="flex flex-col gap-3"><h3 className={SUBTITULO}>Instalación</h3><FirmasBloque proceso={procesos?.instalacion} nombreOrigen="instalacion" /></div>
                                <div className="flex flex-col gap-3"><h3 className={SUBTITULO}>Retiro</h3><FirmasBloque proceso={procesos?.retiro} nombreOrigen="retiro" /></div>
                            </div>
                        )}
                    </section>
                </TabsContent>
            </Tabs>
        </main>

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

            {puedeEditarMuestreo && selectedFichaId && selectedCorrelativo && ficha && (
                <EditorDatos abierto={editorDatosAbierto} onCerrar={() => setEditorDatosAbierto(false)} idFicha={Number(selectedFichaId)} correlativo={selectedCorrelativo as string}
                    onGuardado={() => { recargarDocumentos(); setRecargaEnvios((n) => n + 1); }} />
            )}
            {puedeEditarMuestreo && selectedFichaId && selectedCorrelativo && (
                <EditorFotos abierto={editorFotosAbierto} onCerrar={() => setEditorFotosAbierto(false)} idFicha={Number(selectedFichaId)} correlativo={selectedCorrelativo as string}
                    onCambio={() => { recargarDocumentos(); setRecargaEnvios((n) => n + 1); }} />
            )}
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
                                            Este correo llega a clientes reales. {opcionesEnvio && opcionesEnvio.length > 1 ? 'Elige qué FoMa se adjuntan.' : 'Se adjuntan todos los FoMa de la visita, no solo este punto.'}
                                        </span>
                                    </div>

                                    {opcionesEnvio && opcionesEnvio.length > 1 && (
                                        <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
                                            <legend className="mb-1 p-0 text-[13px] font-semibold">Qué enviar</legend>
                                            {opcionesEnvio.map((o, i) => {
                                                const nombre = o.todos ? 'Toda la visita' : (o.puntos.filter(Boolean).join(', ') || 'FoMa del punto');
                                                return (
                                                    <label key={i} className={cn('flex min-h-11 items-center gap-3 text-sm', !o.existe && 'opacity-50')}>
                                                        <Checkbox
                                                            checked={opcionesElegidas.includes(i)}
                                                            disabled={!o.existe}
                                                            onCheckedChange={(v) => setOpcionesElegidas((act) => (v ? [...act, i] : act.filter((x) => x !== i)))}
                                                        />
                                                        <span>{nombre}{o.enviado ? <span className={NOTA}> · ya enviado antes</span> : null}{!o.existe ? <span className={NOTA}> · falta generarlo</span> : null}</span>
                                                    </label>
                                                );
                                            })}
                                            {sinSeleccion && <span className="text-[13px] text-destructive" role="alert">Elige al menos un FoMa para enviar.</span>}
                                        </fieldset>
                                    )}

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
                                            disabled={fomaDestCargando || !fomaDest || fomaDest.para.length === 0 || sinSeleccion}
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
    const caja = (firma: any, alt: string) => (
        <div className="flex h-[110px] items-center justify-center rounded-lg bg-muted p-2 text-[13px] text-muted-foreground">
            {firma ? <img src={`${apiClient.defaults.baseURL}${firma.ruta}`} className="max-h-full object-contain" alt={alt} /> : 'Sin firma registrada'}
        </div>
    );
    return (
        <div className="flex flex-wrap gap-8">
            <div className="flex min-w-[280px] flex-1 flex-col gap-3">
                <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">Muestreador</span>
                    <span className="text-sm font-semibold">{proceso?.nombreMuestreador || '—'}</span>
                    <span className="text-xs text-muted-foreground">Observaciones: {proceso?.observaciones || 'sin observaciones'}</span>
                </div>
                {caja(firmaMuestreador, `Firma del muestreador (${nombreOrigen})`)}
            </div>
            <div className="flex min-w-[280px] flex-1 flex-col gap-3">
                <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">Observador de terreno</span>
                    <span className="text-sm font-semibold">{tieneObservador ? proceso.nombreObservador : 'No registrado'}</span>
                    {tieneObservador && <span className="text-xs text-muted-foreground">{proceso.cargoObservador || 'Sin cargo'}</span>}
                </div>
                {caja(firmaObservador, `Firma del observador (${nombreOrigen})`)}
            </div>
        </div>
    );
}
