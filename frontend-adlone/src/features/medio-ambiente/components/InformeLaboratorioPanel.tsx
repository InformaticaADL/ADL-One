import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IconDeviceFloppy, IconPencil } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '../../../contexts/ToastContext';
import { normalizar } from '../utils/medicionesPunto';
import { informeLabService, type EventoInforme, type InformeLaboratorio } from '../services/informeLab.service';

interface Props {
    idAgendamam: number;
    /** Solo GEM escribe; el resto lo ve. */
    puedeEditar: boolean;
    onCambio?: (informe: InformeLaboratorio) => void;
    /** UF de cada análisis («id_agendamam|parámetro»), solo para quien puede verla. */
    uf?: Record<string, number>;
}

const claveDe = (idAgenda: number, idRef: number) => `${idAgenda}|${idRef}`;
const mensajeDe = (e: unknown, porDefecto: string) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message || porDefecto;
// «2026-11-30 16:41» → «30-11-2026 16:41»
const fechaHora = (v: string) => {
    const [dia, hora] = String(v || '').split(' ');
    return `${dia.split('-').reverse().join('-')} ${hora || ''}`.trim();
};

const lineasDe = (e: EventoInforme) => [
    ...(e.asignaOi ? [`OI asignado: ${e.oiNuevo}`] : []),
    ...(e.cambiaOi ? [`OI: ${e.oiAnterior} cambió a ${e.oiNuevo}`] : []),
    ...(e.cambios || []).map((c) => {
        const quien = c.punto ? `${c.parametro} (${c.punto})` : c.parametro;
        if (!c.antes) return `${quien}: ${c.despues}`;
        return c.despues ? `${quien}: ${c.antes} cambió a ${c.despues}` : `${quien}: se borró ${c.antes}`;
    }),
];

export const InformeLaboratorioPanel: React.FC<Props> = ({ idAgendamam, puedeEditar, onCambio, uf }) => {
    const { showToast } = useToast();
    const [informe, setInforme] = useState<InformeLaboratorio | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [borrador, setBorrador] = useState<Record<string, string>>({});
    const [porLab, setPorLab] = useState<Record<string, string>>({});
    const [oiEditado, setOiEditado] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);

    const recibir = useCallback((i: InformeLaboratorio) => {
        setInforme(i);
        setBorrador(Object.fromEntries(i.puntos.flatMap((p) => p.parametros.map((x) => [claveDe(p.id_agendamam, x.id_referenciaanalisis), x.numero]))));
        setPorLab({});
        setOiEditado(null);
        onCambio?.(i);
    }, [onCambio]);

    const cargar = useCallback(() => {
        setError(null);
        informeLabService.obtener(idAgendamam).then(recibir).catch((e) => setError(mensajeDe(e, 'No se pudo leer el informe de laboratorio.')));
    }, [idAgendamam, recibir]);
    useEffect(() => { cargar(); }, [cargar]);

    const filas = useMemo(() => (informe?.puntos || []).flatMap((p) => p.parametros.map((x) => ({ ...x, id_agendamam: p.id_agendamam, punto: p.punto, k: claveDe(p.id_agendamam, x.id_referenciaanalisis) }))), [informe]);
    const laboratorios = useMemo(() => Array.from(new Set(filas.map((f) => f.laboratorio))), [filas]);
    const cambios = filas.filter((f) => (borrador[f.k] ?? '').trim() !== f.numero);
    const cambiaOi = oiEditado !== null && !!oiEditado.trim() && `OI-${oiEditado.trim().replace(/^oi-?/i, '')}` !== informe?.oi;
    // Primera carga y completar vacíos no suben el sufijo; cambiar o borrar lo guardado, o cambiar el OI, sí. Sin OI no hay sufijo.
    const esModificacion = !!informe?.oi && (cambiaOi || cambios.some((f) => f.numero !== ''));
    const hayCambios = cambios.length > 0 || cambiaOi;
    const sinNumero = filas.filter((f) => !(borrador[f.k] ?? '').trim()).length;
    const variosPuntos = (informe?.puntos.length || 0) > 1;

    const aplicar = (laboratorio: string) => {
        const valor = (porLab[laboratorio] || '').trim();
        if (!valor) return;
        setBorrador((prev) => ({ ...prev, ...Object.fromEntries(filas.filter((f) => f.laboratorio === laboratorio).map((f) => [f.k, valor])) }));
    };

    const guardar = async () => {
        if (!informe) return;
        setGuardando(true);
        try {
            const nuevo = await informeLabService.guardar(idAgendamam, {
                ultimo_evento: informe.ultimo_evento,
                ...(cambiaOi ? { oi: oiEditado!.trim() } : {}),
                numeros: cambios.map((f) => ({ id_agendamam: f.id_agendamam, id_referenciaanalisis: f.id_referenciaanalisis, numero: (borrador[f.k] ?? '').trim() })),
            });
            recibir(nuevo);
            showToast({ type: 'success', message: `Informe de laboratorio guardado (${nuevo.oi_visible || 'sin OI'})${nuevo.documentos_regenerandose ? '. El FoMa y la Cadena de Custodia se están regenerando con el nuevo OI.' : ''}` });
        } catch (e) {
            showToast({ type: 'error', message: mensajeDe(e, 'No se pudo guardar el informe de laboratorio.') });
        } finally {
            setGuardando(false);
        }
    };

    if (error) {
        return (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
                {error} <Button variant="link" className="h-auto p-0" onClick={cargar}>Reintentar</Button>
            </div>
        );
    }
    if (!informe) return <p role="status" className="p-4 text-sm text-muted-foreground">Cargando el informe de laboratorio…</p>;

    return (
        <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <Badge variant={informe.oi ? 'secondary' : 'outline'} className="text-sm tabular-nums">{informe.oi_visible || 'Sin OI'}</Badge>
                {!informe.oi && <span className="text-sm text-muted-foreground">El OI se ingresa al marcar «Realizado por GEM»; las modificaciones se cuentan desde entonces.</span>}
                {variosPuntos && <span className="text-sm text-muted-foreground">Informe de {informe.puntos.length} puntos con el mismo OI</span>}
                {puedeEditar && informe.oi && (oiEditado === null ? (
                    <Button variant="ghost" size="sm" onClick={() => setOiEditado(informe.oi.replace(/^OI-/i, ''))}><IconPencil size={14} /> Cambiar OI</Button>
                ) : (
                    <span className="flex items-center gap-1.5 text-sm">
                        OI-
                        <Input className="h-8 w-28" inputMode="numeric" value={oiEditado} onChange={(e) => setOiEditado(e.target.value.replace(/\D/g, ''))} aria-label="Nuevo número de OI" maxLength={7} />
                        <Button variant="ghost" size="sm" onClick={() => setOiEditado(null)}>Deshacer</Button>
                    </span>
                ))}
            </div>

            {filas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Este informe no tiene parámetros de laboratorio.</p>
            ) : (
                <>
                    {laboratorios.map((lab) => {
                        const deLab = filas.filter((f) => f.laboratorio === lab);
                        return (
                            <section key={lab} className="flex flex-col gap-3">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-baseline gap-2">
                                        <h3 className="m-0 text-sm font-semibold">{lab}</h3>
                                        <span className="text-[13px] text-muted-foreground">{deLab.length} {deLab.length === 1 ? 'parámetro' : 'parámetros'}</span>
                                    </div>
                                    {puedeEditar && (
                                        <div className="flex flex-wrap gap-2">
                                            <Input className="h-9 w-52" placeholder="Mismo N° para todos" maxLength={50} value={porLab[lab] || ''} aria-label={`Número de informe para todo ${lab}`}
                                                onChange={(e) => setPorLab((p) => ({ ...p, [lab]: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') aplicar(lab); }} />
                                            <Button variant="outline" disabled={!(porLab[lab] || '').trim()} onClick={() => aplicar(lab)}>Aplicar</Button>
                                        </div>
                                    )}
                                </div>
                                <div className="overflow-x-auto rounded-xl border border-border">
                                    <Table className="min-w-[520px]">
                                        <TableHeader>
                                            <TableRow>
                                                {variosPuntos && <TableHead>Punto</TableHead>}
                                                <TableHead>Parámetro</TableHead>
                                                {uf && <TableHead className="text-right">UF</TableHead>}
                                                <TableHead className="w-60">N° de informe</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {deLab.map((f) => {
                                                const cambiado = (borrador[f.k] ?? '').trim() !== f.numero;
                                                const valorUf = uf?.[`${f.id_agendamam}|${normalizar(f.parametro)}`];
                                                return (
                                                    <TableRow key={f.k}>
                                                        {variosPuntos && <TableCell className="text-muted-foreground">{f.punto || '—'}</TableCell>}
                                                        <TableCell className="font-medium">{f.parametro}</TableCell>
                                                        {uf && <TableCell className="text-right text-xs tabular-nums text-muted-foreground">{valorUf ? valorUf.toFixed(2).replace('.', ',') : '—'}</TableCell>}
                                                        <TableCell>
                                                            {puedeEditar ? (
                                                                <Input className={cambiado ? 'h-9 border-primary' : 'h-9'} maxLength={50} value={borrador[f.k] ?? ''}
                                                                    aria-label={`Número de informe de ${f.parametro}${variosPuntos ? ` en ${f.punto}` : ''}`}
                                                                    onChange={(e) => setBorrador((p) => ({ ...p, [f.k]: e.target.value }))} />
                                                            ) : (f.numero || <span className="text-muted-foreground">Sin número</span>)}
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })}
                                        </TableBody>
                                    </Table>
                                </div>
                            </section>
                        );
                    })}
                </>
            )}

            {puedeEditar && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-muted-foreground" role="status">
                        {hayCambios
                            ? (!informe.oi ? 'Se guardan sin OI' : esModificacion ? `Al guardar, el OI pasará a ${cambiaOi ? `OI-${oiEditado!.trim()}` : informe.oi}-${informe.version + 1}` : 'Primera carga de estos números: el OI no cambia')
                            : (sinNumero ? `${sinNumero} ${sinNumero === 1 ? 'parámetro sin número' : 'parámetros sin número'}` : 'Todos los parámetros tienen número')}
                    </span>
                    <span className="flex gap-2">
                        {hayCambios && <Button variant="outline" disabled={guardando} onClick={() => recibir(informe)}>Descartar</Button>}
                        <Button disabled={!hayCambios || guardando} onClick={guardar}><IconDeviceFloppy size={16} /> {guardando ? 'Guardando…' : 'Guardar'}</Button>
                    </span>
                </div>
            )}

            {informe.historial.length > 0 && (
                <div className="flex flex-col gap-2">
                    <h4 className="m-0 text-sm font-semibold">Historial del informe</h4>
                    <ol className="m-0 flex list-none flex-col gap-2 p-0">
                        {informe.historial.map((e, i) => (
                            <li key={`${e.fecha}-${i}`} className="rounded-lg border border-border p-3 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant={e.es_modificacion ? 'warning' : 'outline'} className="tabular-nums">{e.oi_visible || 'Sin OI'}</Badge>
                                    <span className="font-medium">{e.usuario || 'Sin nombre'}</span>
                                    <span className="text-muted-foreground">{fechaHora(e.fecha)}</span>
                                </div>
                                <ul className="m-0 mt-1.5 list-none p-0 text-muted-foreground">
                                    {lineasDe(e).map((l, j) => <li key={j} className="break-words">{l}</li>)}
                                </ul>
                            </li>
                        ))}
                    </ol>
                </div>
            )}
        </div>
    );
};
