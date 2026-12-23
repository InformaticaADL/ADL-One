import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IconAlertTriangle, IconDownload, IconFilter } from '@tabler/icons-react';
import * as XLSX from 'xlsx';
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
    type ConfirmacionSifaCatalogos,
    type ConfirmacionSifaResponse,
} from '../services/estadistica.service';

interface Props {
    onBack?: () => void;
}

const fmtIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const fmtNum = (n: number) => Number(n || 0).toLocaleString('es-CL');

const fmtFecha = (v: string | null) => {
    if (!v) return '—';
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
        const [y, m, d] = s.slice(0, 10).split('-');
        return `${d}/${m}/${y}`;
    }
    return s;
};

const PAGE_SIZE = 100;

export const ConfirmacionSifaPage: React.FC<Props> = ({ onBack }) => {
    const hoy = useMemo(() => new Date(), []);
    const hace30 = useMemo(() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return d;
    }, []);

    const [casoAdlab, setCasoAdlab] = useState('');
    const [idEmpresaservicio, setIdEmpresaservicio] = useState('ALL');
    const [idEmpresa, setIdEmpresa] = useState('ALL');
    const [idCentro, setIdCentro] = useState('ALL');
    const [estadoCaso, setEstadoCaso] = useState('ALL');
    const [idPrograma, setIdPrograma] = useState('ALL');
    const [idLugaranalisis, setIdLugaranalisis] = useState('ALL');
    const [idTecnica, setIdTecnica] = useState('ALL');
    const [fechaDesde, setFechaDesde] = useState(fmtIso(hace30));
    const [fechaHasta, setFechaHasta] = useState(fmtIso(hoy));
    const [sinFecha, setSinFecha] = useState(false);

    const [catalogos, setCatalogos] = useState<ConfirmacionSifaCatalogos | null>(null);
    const [datos, setDatos] = useState<ConfirmacionSifaResponse | null>(null);
    const [cargando, setCargando] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pagina, setPagina] = useState(1);

    useEffect(() => {
        estadisticaService
            .getCatalogosConfirmacionSifa()
            .then(setCatalogos)
            .catch(() => {});
    }, []);

    const filtrar = useCallback(
        async (fresco = false) => {
            if (!sinFecha && fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
                setError('La Fecha Desde no puede ser mayor que la Fecha Hasta.');
                return;
            }
            setCargando(true);
            setError(null);
            try {
                const res = await estadisticaService.consultarConfirmacionSifa({
                    casoAdlab: casoAdlab.trim(),
                    idEmpresaservicio,
                    idEmpresa,
                    idCentro,
                    estadoCaso,
                    idPrograma,
                    idLugaranalisis,
                    idTecnica,
                    fechaDesde,
                    fechaHasta,
                    sinFecha,
                    fresco,
                });
                setDatos(res);
                setPagina(1);
            } catch (err: unknown) {
                const e = err as { response?: { data?: { message?: string } }; message?: string };
                setError(e?.response?.data?.message || e?.message || 'Error al consultar Confirmación SIFA.');
            } finally {
                setCargando(false);
            }
        },
        [
            casoAdlab,
            idEmpresaservicio,
            idEmpresa,
            idCentro,
            estadoCaso,
            idPrograma,
            idLugaranalisis,
            idTecnica,
            fechaDesde,
            fechaHasta,
            sinFecha,
        ]
    );

    const registros = datos?.registros ?? [];
    const totalPaginas = Math.max(1, Math.ceil(registros.length / PAGE_SIZE));
    const paginaActual = Math.min(pagina, totalPaginas);
    const filasPagina = useMemo(() => {
        const inicio = (paginaActual - 1) * PAGE_SIZE;
        return registros.slice(inicio, inicio + PAGE_SIZE);
    }, [registros, paginaActual]);

    const exportarExcel = () => {
        if (!registros.length) return;
        const filas = registros.map((r: CasoSernapesca) => ({
            'N° Caso': r.caso_adlab,
            'Empresa a Facturar': r.empresa_facturar,
            'Empresa de Servicio': r.empresa_servicio,
            Centro: r.nombre_centro,
            'Código Centro': r.codigo_centro,
            'Tipo Agua': r.nombre_tipoagua,
            'Fecha Recepción': fmtFecha(r.fecha_recepcion),
            'Fecha Informe': fmtFecha(r.fecha_informe),
            Estado: r.estado_caso,
            Programa: r.nombre_programa,
            'Laboratorio de Ingreso': r.nombre_lugaranalisis,
            'N° Muestras': r.n_totalmuestras,
            'Tipo Muestreo': r.nombre_tipomuestreosp,
            Proyecto: r.nombre_proyecto,
            'Cliente / Vet.': r.cliente_entrega,
            ...(r.nombre_tecnica
                ? {
                      Técnica: r.nombre_tecnica,
                      'Estado Técnica': r.estado ?? '',
                      Sección: r.nombre_seccion ?? '',
                  }
                : {}),
            Comentario: r.comentario,
        }));
        const ws = XLSX.utils.json_to_sheet(filas);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Confirmacion SIFA');
        XLSX.writeFile(wb, `confirmacion_sifa_${fechaDesde || 'todos'}_${fechaHasta || 'todos'}.xlsx`);
    };

    const opcionesEmpFact = useMemo(
        () => [
            { value: 'ALL', label: 'Todos' },
            ...(catalogos?.empresasFacturar ?? []).map((e) => ({
                value: String(e.id_empresaservicio),
                label: e.nombre_empresaservicios,
            })),
        ],
        [catalogos]
    );

    const opcionesEmpServ = useMemo(
        () => [
            { value: 'ALL', label: 'Todos' },
            ...(catalogos?.empresasServicio ?? []).map((e) => ({
                value: String(e.id_empresa),
                label: e.nombre_empresa,
            })),
        ],
        [catalogos]
    );

    const opcionesCentro = useMemo(
        () => [
            { value: 'ALL', label: 'Todos' },
            ...(catalogos?.centros ?? []).map((c) => ({
                value: String(c.id_centro),
                label: c.codigo_centro ? `${c.nombre_centro} (${c.codigo_centro})` : c.nombre_centro,
            })),
        ],
        [catalogos]
    );

    const opcionesEstado = useMemo(
        () => [
            { value: 'ALL', label: 'Todos' },
            ...(catalogos?.estados ?? []).map((e) => ({ value: e, label: e })),
        ],
        [catalogos]
    );

    const opcionesPrograma = useMemo(
        () => [
            { value: 'ALL', label: 'Todos' },
            ...(catalogos?.programas ?? []).map((p) => ({
                value: String(p.id_programa),
                label: p.nombre_programa,
            })),
        ],
        [catalogos]
    );

    const opcionesSede = useMemo(
        () => [
            { value: 'ALL', label: 'Todos' },
            ...(catalogos?.sedes ?? []).map((s) => ({
                value: String(s.id_lugaranalisis),
                label: s.nombre_lugaranalisis,
            })),
        ],
        [catalogos]
    );

    const opcionesTecnica = useMemo(
        () => [
            { value: 'ALL', label: 'Todos' },
            ...(catalogos?.tecnicas ?? []).map((t) => ({
                value: String(t.id_tecnica),
                label: t.nombre_tecnica,
            })),
        ],
        [catalogos]
    );

    return (
        <div className="shadcn-scope space-y-5 p-6">
            {/* Título */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h1 className="m-0 text-xl font-semibold text-foreground">Confirmación SIFA</h1>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant="outline"
                        disabled={!registros.length || cargando}
                        onClick={exportarExcel}
                    >
                        <IconDownload size={16} className="mr-1.5" />
                        Excel ({fmtNum(registros.length)})
                    </Button>
                    {onBack && (
                        <Button variant="ghost" size="sm" onClick={onBack}>
                            Salir
                        </Button>
                    )}
                </div>
            </div>

            {/* Criterios de búsqueda (réplica de confirmacion_sifa.JPG) */}
            <Card>
                <CardContent className="space-y-4 pt-5">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
                        <Campo label="N° Caso">
                            <Input
                                value={casoAdlab}
                                onChange={(e) => setCasoAdlab(e.target.value)}
                                placeholder="Todos (ej: PM-159624)"
                            />
                        </Campo>
                        <Campo label="Empresa a Facturar">
                            <SelectBuscable
                                opciones={opcionesEmpFact}
                                valor={idEmpresaservicio}
                                onChange={setIdEmpresaservicio}
                            />
                        </Campo>
                        <Campo label="Centro">
                            <SelectBuscable
                                opciones={opcionesCentro}
                                valor={idCentro}
                                onChange={setIdCentro}
                            />
                        </Campo>
                        <Campo label="Estado">
                            <SelectBuscable
                                opciones={opcionesEstado}
                                valor={estadoCaso}
                                onChange={setEstadoCaso}
                            />
                        </Campo>
                        <Campo label="Fecha Informe Desde">
                            <Input
                                type="date"
                                value={fechaDesde}
                                disabled={sinFecha}
                                onChange={(e) => setFechaDesde(e.target.value)}
                            />
                        </Campo>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
                        <Campo label="Empresa de Servicio">
                            <SelectBuscable
                                opciones={opcionesEmpServ}
                                valor={idEmpresa}
                                onChange={setIdEmpresa}
                            />
                        </Campo>
                        <Campo label="Programa">
                            <SelectBuscable
                                opciones={opcionesPrograma}
                                valor={idPrograma}
                                onChange={setIdPrograma}
                            />
                        </Campo>
                        <Campo label="Laboratorio de Ingreso">
                            <SelectBuscable
                                opciones={opcionesSede}
                                valor={idLugaranalisis}
                                onChange={setIdLugaranalisis}
                            />
                        </Campo>
                        <Campo label="Técnica">
                            <SelectBuscable
                                opciones={opcionesTecnica}
                                valor={idTecnica}
                                onChange={setIdTecnica}
                            />
                        </Campo>
                        <Campo label="Fecha Informe Hasta">
                            <div className="space-y-1.5">
                                <Input
                                    type="date"
                                    value={fechaHasta}
                                    disabled={sinFecha}
                                    onChange={(e) => setFechaHasta(e.target.value)}
                                />
                                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                                    <input
                                        type="checkbox"
                                        checked={sinFecha}
                                        onChange={(e) => setSinFecha(e.target.checked)}
                                    />
                                    <span>Todos (sin filtro de fecha)</span>
                                </label>
                            </div>
                        </Campo>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-sm text-muted-foreground">
                            N° Casos según filtro activo:{' '}
                            <strong className="text-foreground">{fmtNum(datos?.total_casos ?? 0)}</strong>
                        </div>
                        <Button onClick={() => void filtrar(true)} disabled={cargando} size="sm">
                            <IconFilter size={16} className="mr-1.5" />
                            {cargando ? 'Filtrando…' : 'Filtrar Criterios'}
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
                                La búsqueda supera los 5.000 registros; se muestran los primeros 5.000 ordenados por caso descendente.
                            </span>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Tabla */}
            <Card>
                <CardContent className="pt-5">
                    <Table containerClassName="max-h-[60vh] rounded-md border border-border">
                        <TableHeader>
                            <TableRow>
                                <TableHead>N° Caso</TableHead>
                                <TableHead>Empresa a Facturar</TableHead>
                                <TableHead>Empresa de Servicio</TableHead>
                                <TableHead>Centro</TableHead>
                                <TableHead>Fecha recepción</TableHead>
                                <TableHead>Fecha Informe</TableHead>
                                <TableHead>Estado</TableHead>
                                <TableHead>Programa</TableHead>
                                <TableHead>Lab. Ingreso</TableHead>
                                {idTecnica !== 'ALL' && <TableHead>Técnica</TableHead>}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {!datos && !cargando ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={idTecnica !== 'ALL' ? 10 : 9}
                                        className="py-10 text-center text-muted-foreground"
                                    >
                                        Selecciona los criterios y presiona <strong>Filtrar Criterios</strong> para consultar.
                                    </TableCell>
                                </TableRow>
                            ) : cargando && !datos ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={idTecnica !== 'ALL' ? 10 : 9}
                                        className="py-10 text-center text-muted-foreground"
                                    >
                                        Consultando LaboratorioADL…
                                    </TableCell>
                                </TableRow>
                            ) : filasPagina.length === 0 ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={idTecnica !== 'ALL' ? 10 : 9}
                                        className="py-10 text-center text-muted-foreground"
                                    >
                                        No hay casos para los criterios seleccionados.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                filasPagina.map((r: CasoSernapesca, idx) => (
                                    <TableRow key={`${r.id_caso}-${r.id_tecnica ?? 'x'}-${idx}`}>
                                        <TableCell className="whitespace-nowrap font-medium">
                                            {r.caso_adlab}
                                        </TableCell>
                                        <TableCell className="max-w-[200px] text-xs">
                                            <div className="truncate" title={r.empresa_facturar}>
                                                {r.empresa_facturar}
                                            </div>
                                        </TableCell>
                                        <TableCell className="max-w-[200px] text-xs">
                                            <div className="truncate" title={r.empresa_servicio}>
                                                {r.empresa_servicio}
                                            </div>
                                        </TableCell>
                                        <TableCell className="max-w-[180px] text-xs">
                                            <div className="truncate font-medium" title={r.nombre_centro}>
                                                {r.nombre_centro}
                                            </div>
                                            {r.codigo_centro && (
                                                <div className="text-[11px] text-muted-foreground">
                                                    {r.codigo_centro}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">
                                            {fmtFecha(r.fecha_recepcion)}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">
                                            {fmtFecha(r.fecha_informe)}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap">
                                            <Badge variant="outline" className="text-[11px]">
                                                {r.estado_caso || '—'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="max-w-[170px] text-xs">
                                            <div className="truncate" title={r.nombre_programa}>
                                                {r.nombre_programa}
                                            </div>
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-xs">
                                            {r.nombre_lugaranalisis}
                                        </TableCell>
                                        {idTecnica !== 'ALL' && (
                                            <TableCell className="max-w-[190px] text-xs">
                                                <div className="truncate" title={r.nombre_tecnica || ''}>
                                                    {r.nombre_tecnica || '—'}
                                                </div>
                                                <div className="text-[11px] text-muted-foreground">
                                                    {r.estado} · {r.nombre_seccion}
                                                </div>
                                            </TableCell>
                                        )}
                                    </TableRow>
                                ))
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
