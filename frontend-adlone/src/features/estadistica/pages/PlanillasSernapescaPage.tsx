import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    IconAlertTriangle,
    IconDownload,
    IconFileTypePdf,
    IconRefresh,
    IconTableExport,
} from '@tabler/icons-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Campo, SelectBuscable } from '../../facturacion-salud/components/compartido';
import {
    estadisticaService,
    type CasoSernapesca,
    type CasosSernapescaResponse,
    type SernapescaCatalogos,
} from '../services/estadistica.service';

interface Props {
    onBack?: () => void;
}

const PLANILLAS_SERNAPESCA = [
    { id: '1', label: 'PVA - Programa Vigilancia Activa', frecuencia: 'mensual' as const },
    { id: '5', label: 'ISA - Contingencia ISA', frecuencia: 'semanal' as const },
    { id: '10', label: 'PSEVC - Piscirickettsiosis', frecuencia: 'mensual' as const },
    { id: '2', label: 'Screening', frecuencia: 'mensual' as const },
    { id: '3', label: 'PVP - Programa Vigilancia Pasiva', frecuencia: 'mensual' as const },
];

const esProgramaSemanal = (progId: string) => progId === '5';

const MESES = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
];

const fmtIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const rangoMes = (anio: number, mesIdx: number) => {
    const inicio = new Date(anio, mesIdx, 1);
    const fin = new Date(anio, mesIdx + 1, 1);
    return { desde: fmtIso(inicio), hasta: fmtIso(fin) };
};

const fmtCorto = (iso: string) => {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
};

interface SemanaOpcion {
    value: string;
    label: string;
    desde: string;
    hasta: string;
}

const generarSemanasAnio = (anio: number): SemanaOpcion[] => {
    const semanas: SemanaOpcion[] = [];
    const primeroEnero = new Date(anio, 0, 1);
    const ultimoDic = new Date(anio, 11, 31);
    // Lunes de la semana que contiene el 1 de enero
    const diaSem = primeroEnero.getDay(); // 0=dom, 1=lun...
    const offsetLunes = diaSem === 0 ? -6 : 1 - diaSem;
    let cursor = new Date(anio, 0, 1 + offsetLunes);
    let idx = 1;
    while (cursor <= ultimoDic) {
        const lunes = new Date(cursor);
        const domingo = new Date(cursor);
        domingo.setDate(domingo.getDate() + 6);
        const desde = fmtIso(lunes);
        const hasta = fmtIso(domingo);
        semanas.push({
            value: `W${idx}`,
            label: `Semana ${idx} (${fmtCorto(desde)} - ${fmtCorto(hasta)})`,
            desde,
            hasta,
        });
        cursor.setDate(cursor.getDate() + 7);
        idx += 1;
    }
    return semanas;
};

const periodoMensualPorDefecto = (hoy: Date) => {
    // Los mensuales se sacan el día 1 de cada mes respecto al mes recién cerrado
    const ref = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    return { anio: ref.getFullYear(), mesIdx: ref.getMonth() };
};

const periodoSemanalPorDefecto = (hoy: Date) => {
    const ref = new Date(hoy);
    ref.setDate(ref.getDate() - 7); // última semana cerrada
    const anio = ref.getFullYear();
    const semanas = generarSemanasAnio(anio);
    const refIso = fmtIso(ref);
    const encontrada = semanas.find((s) => refIso >= s.desde && refIso <= s.hasta) ?? semanas[semanas.length - 1];
    return { anio, semana: encontrada };
};

const fmtNum = (n: number) => Number(n || 0).toLocaleString('es-CL');

const fmtFecha = (v: string | null) => {
    if (!v) return '—';
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
        const [y, m, d] = s.slice(0, 10).split('-');
        return `${d}-${m}-${y}`;
    }
    return s.replace(/\//g, '-');
};

const PAGE_SIZE = 100;

export const PlanillasSernapescaPage: React.FC<Props> = ({ onBack }) => {
    const hoy = useMemo(() => new Date(), []);
    const defMensual = useMemo(() => periodoMensualPorDefecto(hoy), [hoy]);

    const [idPrograma, setIdPrograma] = useState('1'); // PVA por defecto (mensual)
    const semanal = esProgramaSemanal(idPrograma);

    const [anio, setAnio] = useState(String(defMensual.anio));
    const [periodo, setPeriodo] = useState(String(defMensual.mesIdx));
    const inicial = useMemo(() => rangoMes(defMensual.anio, defMensual.mesIdx), [defMensual]);

    const [fechaDesde, setFechaDesde] = useState(inicial.desde);
    const [fechaHasta, setFechaHasta] = useState(inicial.hasta);
    const [idLugaranalisis, setIdLugaranalisis] = useState('1'); // Puerto Montt por defecto

    const [catalogos, setCatalogos] = useState<SernapescaCatalogos | null>(null);
    const [datos, setDatos] = useState<CasosSernapescaResponse | null>(null);
    const [cargando, setCargando] = useState(false);
    const [exportandoSrs, setExportandoSrs] = useState(false);
    const [exportandoPdf, setExportandoPdf] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pagina, setPagina] = useState(1);

    useEffect(() => {
        estadisticaService
            .getCatalogosSernapesca()
            .then(setCatalogos)
            .catch(() => {});
    }, []);

    const consultar = useCallback(
        async (opts?: {
            desde?: string;
            hasta?: string;
            sede?: string;
            prog?: string;
            fresco?: boolean;
        }) => {
            const d = opts?.desde ?? fechaDesde;
            const h = opts?.hasta ?? fechaHasta;
            if (!d || !h) {
                setError('Debes indicar Fecha Informe Desde y Hasta.');
                return;
            }
            if (d > h) {
                setError('La Fecha Desde no puede ser mayor que la Fecha Hasta.');
                return;
            }
            setCargando(true);
            setError(null);
            try {
                const res = await estadisticaService.consultarCasosSernapesca({
                    fechaDesde: d,
                    fechaHasta: h,
                    idLugaranalisis: opts?.sede ?? idLugaranalisis,
                    idPrograma: opts?.prog ?? idPrograma,
                    fresco: opts?.fresco,
                });
                setDatos(res);
                setPagina(1);
            } catch (err: unknown) {
                const e = err as { response?: { data?: { message?: string } }; message?: string };
                setError(e?.response?.data?.message || e?.message || 'Error al consultar Sernapesca.');
            } finally {
                setCargando(false);
            }
        },
        [fechaDesde, fechaHasta, idLugaranalisis, idPrograma]
    );

    useEffect(() => {
        void consultar();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const semanasAnio = useMemo(() => generarSemanasAnio(Number(anio)), [anio]);

    const cambiarAnioOPeriodo = (nuevoAnio: string, nuevoPeriodo: string, progId = idPrograma) => {
        const y = Number(nuevoAnio);
        setAnio(nuevoAnio);
        if (esProgramaSemanal(progId)) {
            const lista = generarSemanasAnio(y);
            const sem = lista.find((s) => s.value === nuevoPeriodo) ?? lista[0];
            if (!sem) return;
            setPeriodo(sem.value);
            setFechaDesde(sem.desde);
            setFechaHasta(sem.hasta);
            void consultar({ desde: sem.desde, hasta: sem.hasta, prog: progId });
        } else {
            const mesIdx = Number.isFinite(Number(nuevoPeriodo)) && !nuevoPeriodo.startsWith('W')
                ? Number(nuevoPeriodo)
                : 0;
            setPeriodo(String(mesIdx));
            const { desde, hasta } = rangoMes(y, mesIdx);
            setFechaDesde(desde);
            setFechaHasta(hasta);
            void consultar({ desde, hasta, prog: progId });
        }
    };

    const cambiarPrograma = (nuevoProg: string) => {
        const eraSemanal = esProgramaSemanal(idPrograma);
        const seraSemanal = esProgramaSemanal(nuevoProg);
        setIdPrograma(nuevoProg);

        if (eraSemanal === seraSemanal) {
            void consultar({ prog: nuevoProg });
            return;
        }

        if (seraSemanal) {
            const def = periodoSemanalPorDefecto(hoy);
            setAnio(String(def.anio));
            setPeriodo(def.semana.value);
            setFechaDesde(def.semana.desde);
            setFechaHasta(def.semana.hasta);
            void consultar({ desde: def.semana.desde, hasta: def.semana.hasta, prog: nuevoProg });
        } else {
            const def = periodoMensualPorDefecto(hoy);
            setAnio(String(def.anio));
            setPeriodo(String(def.mesIdx));
            const { desde, hasta } = rangoMes(def.anio, def.mesIdx);
            setFechaDesde(desde);
            setFechaHasta(hasta);
            void consultar({ desde, hasta, prog: nuevoProg });
        }
    };

    const registros = datos?.registros ?? [];
    const totalPaginas = Math.max(1, Math.ceil(registros.length / PAGE_SIZE));
    const paginaActual = Math.min(pagina, totalPaginas);
    const filasPagina = useMemo(() => {
        const inicio = (paginaActual - 1) * PAGE_SIZE;
        return registros.slice(inicio, inicio + PAGE_SIZE);
    }, [registros, paginaActual]);

    const exportarExcelCasos = () => {
        if (!registros.length) return;
        const progSlug =
            idPrograma === '1'
                ? 'pva'
                : idPrograma === '5'
                  ? 'isav'
                  : idPrograma === '10'
                    ? 'srs'
                    : idPrograma === '2'
                      ? 'scree'
                      : 'pvp';
        const sedeNombre =
            idLugaranalisis === 'ALL'
                ? 'todas'
                : (
                      catalogos?.sedes.find((s) => String(s.id_lugaranalisis) === idLugaranalisis)
                          ?.nombre_lugaranalisis || 'sede'
                  )
                      .trim()
                      .toLowerCase();
        const periodoTexto = semanal
            ? `periodo ${periodo.replace(/^W/i, '')}`
            : `periodo ${(MESES[Number(periodo)] || periodo).toLowerCase()}`;
        const nombreArchivo = `sifa-${progSlug}-${sedeNombre}-${periodoTexto}-${anio}.xls`;

        try {
            const ws = XLSX.utils.json_to_sheet(registros);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, `sifa-${progSlug}`);
            XLSX.writeFile(wb, nombreArchivo);
            toast.success(`Excel descargado: ${nombreArchivo} (${fmtNum(registros.length)} registros).`);
        } catch (err: unknown) {
            const e = err as { message?: string };
            toast.error(e?.message || 'Error al descargar el archivo Excel.');
        }
    };

    const exportarSrsEstadio = async () => {
        setExportandoSrs(true);
        setError(null);
        try {
            const filas = await estadisticaService.consultarSrsEstadio({
                fechaDesde,
                fechaHasta,
                idLugaranalisis,
            });
            if (!filas.length) {
                toast.error('No se encontraron registros de SRS Estadío en el rango seleccionado.');
                return;
            }
            const data = filas.map((f) => ({
                'Caso ADLab': f.caso_adlab,
                'Especie Sernapesca': f.sernapesca_especie,
                'Estadío Sernapesca': f.sernapesca_estadio,
                'Muestras x Estadío': f.muestras_x_estadio,
            }));
            const ws = XLSX.utils.json_to_sheet(data);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'SRS Estadio');
            const nombreSrs = `sernapesca_srs_estadio_${fechaDesde}_${fechaHasta}.xlsx`;
            XLSX.writeFile(wb, nombreSrs);
            toast.success(`Excel SRS Estadío descargado: ${nombreSrs}.`);
        } catch (err: unknown) {
            const e = err as { response?: { data?: { message?: string } }; message?: string };
            toast.error(e?.response?.data?.message || e?.message || 'Error al exportar SRS Estadío.');
        } finally {
            setExportandoSrs(false);
        }
    };

    const opcionesSede = useMemo(
        () =>
            (catalogos?.sedes ?? [])
                .filter((s) => s.nombre_lugaranalisis.trim().toUpperCase() !== 'CASTRO')
                .map((s) => ({
                    value: String(s.id_lugaranalisis),
                    label: s.nombre_lugaranalisis,
                })),
        [catalogos]
    );

    const opcionesAnio = useMemo(() => {
        const y = hoy.getFullYear();
        return [y, y - 1, y - 2, y - 3].map((a) => ({ value: String(a), label: String(a) }));
    }, [hoy]);

    const opcionesPeriodo = useMemo(
        () =>
            semanal
                ? semanasAnio.map((s) => ({ value: s.value, label: s.label }))
                : MESES.map((m, i) => ({ value: String(i), label: m })),
        [semanal, semanasAnio]
    );

    const tieneRevisarEstadio =
        idPrograma === '10' &&
        registros.some((r) => r.marca2 === 'S' || r.etapa_desarrollo === 'REVISAR ESTADÍO');

    const casosPositivos = useMemo(() => {
        const esPositivo = (r: CasoSernapesca): boolean => {
            if (idPrograma === '5') return Number(r.resultado_positivo_isav || 0) > 0;
            if (idPrograma === '10') return Number(r.resultado_positivo_srs || 0) > 0;
            if (idPrograma === '3') return Number(r.resultado_positivo_pvp || 0) > 0;
            if (idPrograma === '2') {
                return (
                    r.filtro_positivos === 'S' ||
                    Number(r.isa_n_machos || 0) +
                        Number(r.isa_n_hembras || 0) +
                        Number(r.ipnv_n_machos || 0) +
                        Number(r.ipnv_n_hembras || 0) +
                        Number(r.bkd_n_machos || 0) +
                        Number(r.bkd_n_hembras || 0) >
                        0
                );
            }
            return (
                Number(r.n_pos_ihn || 0) +
                    Number(r.n_pos_pd || 0) +
                    Number(r.n_pos_pcmv || 0) +
                    Number(r.n_pos_ihnv || 0) +
                    Number(r.n_pos_vhsv || 0) +
                    Number(r.n_pos_ehnv || 0) >
                0
            );
        };

        const set = new Set<string>();
        for (const r of registros) {
            if (esPositivo(r) && r.n_informe) {
                const c = String(r.n_informe).trim();
                if (c) set.add(c);
            }
        }
        return Array.from(set);
    }, [registros, idPrograma]);

    const exportarPdfPositivos = async () => {
        if (!casosPositivos.length) return;
        setExportandoPdf(true);
        setError(null);

        const prefijo =
            PLANILLAS_SERNAPESCA.find((p) => p.id === idPrograma)
                ?.label.split(' ')[0]
                ?.toLowerCase() || 'sernapesca';
        const nombreCarpeta = `casos-positivos-${prefijo}-${fechaDesde}-a-${fechaHasta}`;

        type DirHandle = {
            getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirHandle>;
            getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
                createWritable: () => Promise<{ write: (data: Uint8Array) => Promise<void>; close: () => Promise<void> }>;
            }>;
        };
        const picker = (
            window as unknown as {
                showDirectoryPicker?: (opts?: {
                    id?: string;
                    mode?: 'read' | 'readwrite';
                    startIn?: 'downloads' | 'documents' | 'desktop';
                }) => Promise<DirHandle>;
            }
        ).showDirectoryPicker;

        try {
            if (typeof picker === 'function' && window.isSecureContext) {
                let rootDir: DirHandle;
                try {
                    rootDir = await picker({
                        id: 'adl-casos-positivos',
                        mode: 'readwrite',
                        startIn: 'downloads',
                    });
                } catch (pickErr: unknown) {
                    const pe = pickErr as { name?: string };
                    if (pe?.name === 'AbortError') return;
                    throw pickErr;
                }

                const { archivos, noEncontrados } =
                    await estadisticaService.obtenerInformesPositivosPorCaso(casosPositivos, idPrograma);
                const targetDir = await rootDir.getDirectoryHandle(nombreCarpeta, { create: true });

                for (const arch of archivos) {
                    const binStr = atob(arch.base64);
                    const bytes = new Uint8Array(binStr.length);
                    for (let i = 0; i < binStr.length; i++) {
                        bytes[i] = binStr.charCodeAt(i);
                    }
                    const fileHandle = await targetDir.getFileHandle(arch.filename, { create: true });
                    const writable = await fileHandle.createWritable();
                    await writable.write(bytes);
                    await writable.close();
                }

                const extra = noEncontrados.length
                    ? ` (sin datos en BD: ${noEncontrados.join(', ')})`
                    : '';
                toast.success(
                    `Se guardaron ${archivos.length} PDF(s) individuales en "${nombreCarpeta}"${extra}.`
                );
                return;
            }

            // Fallback si el navegador o contexto HTTP no soporta showDirectoryPicker: ZIP con la carpeta dentro
            const blob = await estadisticaService.descargarInformesPositivosZip(
                casosPositivos,
                nombreCarpeta,
                idPrograma
            );
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${nombreCarpeta}.zip`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            toast.success(
                `Se descargó "${nombreCarpeta}.zip" con ${casosPositivos.length} PDF(s) individuales.`
            );
        } catch (err: unknown) {
            const e = err as { response?: { data?: { message?: string } }; message?: string };
            toast.error(
                e?.response?.data?.message || e?.message || 'Error al generar PDFs de casos positivos.'
            );
        } finally {
            setExportandoPdf(false);
        }
    };

    return (
        <div className="shadcn-scope space-y-5 p-6">
            {/* Título + botones principales */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h1 className="m-0 text-xl font-semibold text-foreground">
                    Exporta datos - Planillas Sernapesca
                </h1>

                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        disabled={!registros.length || cargando}
                        onClick={exportarExcelCasos}
                    >
                        <IconDownload size={16} className="mr-1.5" />
                        Excel ({fmtNum(registros.length)})
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={!casosPositivos.length || exportandoPdf || cargando}
                        title={
                            casosPositivos.length
                                ? `Descargar informes en PDF de ${casosPositivos.length} caso(s) positivo(s)`
                                : 'No hay casos positivos en el filtro actual'
                        }
                        onClick={() => void exportarPdfPositivos()}
                    >
                        <IconFileTypePdf size={16} className="mr-1.5" />
                        {exportandoPdf ? 'Generando PDF…' : `PDF Positivos (${fmtNum(casosPositivos.length)})`}
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={!tieneRevisarEstadio || exportandoSrs || cargando}
                        title={
                            tieneRevisarEstadio
                                ? 'Exportar desglose de estadíos (srs_pool1)'
                                : 'Solo se habilita en PSEVC - Piscirickettsiosis cuando existen casos con REVISAR ESTADÍO'
                        }
                        onClick={() => void exportarSrsEstadio()}
                    >
                        <IconTableExport size={16} className="mr-1.5" />
                        {exportandoSrs ? 'Exportando SRS…' : 'SRS Estadío'}
                    </Button>
                    {onBack && (
                        <Button variant="ghost" size="sm" onClick={onBack}>
                            Salir
                        </Button>
                    )}
                </div>
            </div>

            {/* Formulario original */}
            <Card>
                <CardContent className="space-y-4 pt-5">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
                        <Campo label="Sede">
                            <SelectBuscable
                                opciones={opcionesSede}
                                valor={idLugaranalisis}
                                onChange={(v) => {
                                    setIdLugaranalisis(v);
                                    void consultar({ sede: v });
                                }}
                                placeholder="Seleccionar sede"
                            />
                        </Campo>
                        <Campo label="Año">
                            <SelectBuscable
                                opciones={opcionesAnio}
                                valor={anio}
                                onChange={(v) => cambiarAnioOPeriodo(v, periodo)}
                            />
                        </Campo>
                        <Campo label={semanal ? 'Periodo (Semanal)' : 'Periodo (Mensual)'}>
                            <SelectBuscable
                                opciones={opcionesPeriodo}
                                valor={periodo}
                                onChange={(v) => cambiarAnioOPeriodo(anio, v)}
                            />
                        </Campo>
                        <Campo label="Fecha Informe: Desde">
                            <Input
                                type="date"
                                value={fechaDesde}
                                onChange={(e) => setFechaDesde(e.target.value)}
                            />
                        </Campo>
                        <Campo label="Fecha Informe: Hasta">
                            <Input
                                type="date"
                                value={fechaHasta}
                                onChange={(e) => setFechaHasta(e.target.value)}
                            />
                        </Campo>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                            {PLANILLAS_SERNAPESCA.map((p) => (
                                <label
                                    key={p.id}
                                    className="flex cursor-pointer items-center gap-1.5 text-sm text-foreground"
                                >
                                    <input
                                        type="radio"
                                        name="planilla-sernapesca"
                                        checked={idPrograma === p.id}
                                        onChange={() => cambiarPrograma(p.id)}
                                        className="accent-primary"
                                    />
                                    <span>{p.label}</span>
                                </label>
                            ))}
                        </div>

                        <Button
                            onClick={() => void consultar({ fresco: true })}
                            disabled={cargando}
                            size="sm"
                        >
                            <IconRefresh size={16} className={`mr-1.5 ${cargando ? 'animate-spin' : ''}`} />
                            {cargando ? 'Consultando…' : 'Consultar'}
                        </Button>
                    </div>

                    {error && (
                        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                            {error}
                        </div>
                    )}

                    {datos?.total_truncado && (
                        <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                            <IconAlertTriangle size={15} className="shrink-0" />
                            <span>
                                El rango supera los 5.000 registros; se muestran los primeros 5.000 ordenados por caso descendente.
                            </span>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Tabla de datos recuperados */}
            <Card>
                <CardContent className="pt-5">
                    <Table containerClassName="max-h-[60vh] rounded-md border border-border">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Caso</TableHead>
                                <TableHead>Estado</TableHead>
                                <TableHead>F. Informe</TableHead>
                                <TableHead>Sede</TableHead>
                                <TableHead>Cód. RNA</TableHead>
                                <TableHead>Especie / Estadío</TableHead>
                                <TableHead>Tipo Muestra</TableHead>
                                <TableHead>Técnica / Agente</TableHead>
                                <TableHead className="text-right">Resultado / Pos.</TableHead>
                                <TableHead className="text-right">Peces</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {cargando && !datos ? (
                                <TableRow>
                                    <TableCell colSpan={10} className="py-10 text-center text-muted-foreground">
                                        Consultando LaboratorioADL…
                                    </TableCell>
                                </TableRow>
                            ) : filasPagina.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={10} className="py-10 text-center text-muted-foreground">
                                        No hay casos para los filtros seleccionados.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                filasPagina.map((r: CasoSernapesca, idx) => {
                                    const detalleTecnica =
                                        r.tecnica ||
                                        r.agente ||
                                        r.tecnica_pd ||
                                        r.isa_tecnica ||
                                        '—';
                                    const subDetalle =
                                        r.variante_tecnica ||
                                        r.variante ||
                                        r.tipo_muestreo ||
                                        r.muestreo_1_2 ||
                                        '';
                                    const resultado =
                                        r.resultado_positivo_isav ??
                                        r.resultado_positivo_srs ??
                                        r.resultado_positivo_pvp ??
                                        r.n_pos_pd ??
                                        r.filtro_positivos ??
                                        '—';

                                    return (
                                        <TableRow key={`${r.n_informe || idx}-${idx}`}>
                                            <TableCell className="whitespace-nowrap font-medium">
                                                {r.n_informe}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <Badge variant="outline" className="text-[11px]">
                                                    {r.estado_caso || '—'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                <div>{fmtFecha(r.fecha_informe)}</div>
                                                <div className="text-[11px] text-muted-foreground">
                                                    Muest: {fmtFecha(r.fecha_muestreo)}
                                                </div>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {r.sede || '—'}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap font-mono text-xs">
                                                {r.codigo_rna || '—'}
                                            </TableCell>
                                            <TableCell className="max-w-[200px] text-xs">
                                                <div className="truncate font-medium" title={r.especie || ''}>
                                                    {r.especie || '—'}
                                                </div>
                                                <div className="truncate text-[11px] text-muted-foreground">
                                                    {r.etapa_desarrollo || '—'}
                                                </div>
                                            </TableCell>
                                            <TableCell className="max-w-[190px] text-xs">
                                                <div className="truncate" title={r.tipo_muestra || ''}>
                                                    {r.tipo_muestra || r.conformacion_analisis || '—'}
                                                </div>
                                            </TableCell>
                                            <TableCell className="max-w-[200px] text-xs">
                                                <div className="truncate" title={String(detalleTecnica)}>
                                                    {detalleTecnica}
                                                </div>
                                                {subDetalle ? (
                                                    <div className="truncate text-[11px] text-muted-foreground">
                                                        {subDetalle}
                                                    </div>
                                                ) : null}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-right font-mono text-xs">
                                                {String(resultado)}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-right font-mono text-xs">
                                                {fmtNum(r.n_total_peces_muestreados)}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>

                    {totalPaginas > 1 && (
                        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                            <span>
                                Página {paginaActual} de {totalPaginas} ({fmtNum(registros.length)} registros)
                            </span>
                            <div className="flex items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={paginaActual <= 1}
                                    onClick={() => setPagina((p) => Math.max(1, p - 1))}
                                >
                                    Anterior
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={paginaActual >= totalPaginas}
                                    onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                                >
                                    Siguiente
                                </Button>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
};
