import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useToast } from '../../../contexts/ToastContext';
import { normalizar } from '../utils/medicionesPunto';
import { BOTON, BOTON_PRINCIPAL, LISTA, LISTA_FILA, NOTA, PILL, PILL_BASE, SUBTITULO, TABLA, TABLA_CAJA, TD, TH, TH_FILA, TITULO } from './muestreo/estilos';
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
        <div className="flex min-w-0 flex-col gap-6">
            <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-3">
                    <h2 className={TITULO}>Informes de laboratorio</h2>
                    {informe.oi && <span className={cn(PILL_BASE, PILL.neutro, 'tabular-nums')}>{informe.oi_visible}</span>}
                    {puedeEditar && informe.oi && (oiEditado === null ? (
                        <button type="button" className="text-[13px] font-medium underline-offset-2 hover:underline" onClick={() => setOiEditado(informe.oi.replace(/^OI-/i, ''))}>Cambiar OI</button>
                    ) : (
                        <span className="flex items-center gap-1.5 text-sm">
                            OI-
                            <Input className="h-11 w-28" inputMode="numeric" value={oiEditado} onChange={(e) => setOiEditado(e.target.value.replace(/\D/g, ''))} aria-label="Nuevo número de OI" maxLength={7} />
                            <button type="button" className={BOTON} onClick={() => setOiEditado(null)}>Deshacer</button>
                        </span>
                    ))}
                </div>
                {!informe.oi && <span className={NOTA}>Sin OI: se ingresa al marcar «Realizado por GEM». Las modificaciones se cuentan desde entonces.</span>}
                {informe.oi && variosPuntos && <span className={NOTA}>Informe de {informe.puntos.length} puntos con el mismo OI.</span>}
            </div>

            {filas.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">Este informe no tiene parámetros de laboratorio.</p>
            ) : laboratorios.map((lab) => {
                const deLab = filas.filter((f) => f.laboratorio === lab);
                return (
                    <section key={lab} className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-baseline gap-2">
                                <h3 className={SUBTITULO}>{lab}</h3>
                                <span className={NOTA}>{deLab.length} {deLab.length === 1 ? 'parámetro' : 'parámetros'}</span>
                            </div>
                            {puedeEditar && (
                                <div className="flex flex-wrap gap-2">
                                    <Input className="h-11 w-[220px] rounded-lg" placeholder="Mismo N° para todos" maxLength={50} value={porLab[lab] || ''} aria-label={`N° de informe para todo ${lab}`}
                                        onChange={(e) => setPorLab((p) => ({ ...p, [lab]: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') aplicar(lab); }} />
                                    <button type="button" className={BOTON} disabled={!(porLab[lab] || '').trim()} onClick={() => aplicar(lab)}>Aplicar</button>
                                </div>
                            )}
                        </div>
                        <div className={TABLA_CAJA}>
                            <table className={TABLA}>
                                <thead>
                                    <tr>
                                        {variosPuntos && <th scope="col" className={TH}>Punto</th>}
                                        <th scope="col" className={cn(TH, 'w-[65%]')}>Parámetro</th>
                                        {uf && <th scope="col" className={cn(TH, 'text-right')}>UF</th>}
                                        <th scope="col" className={cn(TH, 'w-[35%]')}>N° de informe</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {deLab.map((f) => {
                                        const cambiado = (borrador[f.k] ?? '').trim() !== f.numero;
                                        const valorUf = uf?.[`${f.id_agendamam}|${normalizar(f.parametro)}`];
                                        return (
                                            <tr key={f.k}>
                                                {variosPuntos && <td className={cn(TD, 'whitespace-nowrap text-muted-foreground')}>{f.punto || '—'}</td>}
                                                <th scope="row" className={TH_FILA}>{f.parametro}</th>
                                                {uf && <td className={cn(TD, 'text-right text-xs tabular-nums text-muted-foreground')}>{valorUf ? valorUf.toFixed(2).replace('.', ',') : '—'}</td>}
                                                <td className={TD}>
                                                    {puedeEditar ? (
                                                        <Input className={cn('h-11 w-full rounded-lg', cambiado && 'border-foreground')} maxLength={50} value={borrador[f.k] ?? ''}
                                                            aria-label={`N° de informe de ${f.parametro}${variosPuntos ? ` en ${f.punto}` : ''}`}
                                                            onChange={(e) => setBorrador((p) => ({ ...p, [f.k]: e.target.value }))} />
                                                    ) : (f.numero || <span className="text-muted-foreground">Sin número</span>)}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                );
            })}

            {puedeEditar && filas.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className={NOTA} role="status">
                        {hayCambios
                            ? (!informe.oi ? 'Se guardan sin OI' : esModificacion ? `Al guardar, el OI pasará a ${cambiaOi ? `OI-${oiEditado!.trim()}` : informe.oi}-${informe.version + 1}` : 'Primera carga de estos números: el OI no cambia')
                            : (sinNumero ? `${sinNumero} ${sinNumero === 1 ? 'parámetro sin número' : 'parámetros sin número'}` : 'Todos los parámetros tienen número')}
                    </span>
                    <span className="flex gap-2">
                        {hayCambios && <button type="button" className={BOTON} disabled={guardando} onClick={() => recibir(informe)}>Descartar</button>}
                        <button type="button" className={BOTON_PRINCIPAL} disabled={!hayCambios || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
                    </span>
                </div>
            )}

            {informe.historial.length > 0 && (
                <section className="flex flex-col gap-3">
                    <h3 className={SUBTITULO}>Historial del informe</h3>
                    <ol className={LISTA}>
                        {informe.historial.map((e, i) => (
                            <li key={`${e.fecha}-${i}`} className={cn(LISTA_FILA, 'flex-col items-start gap-1')}>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className={cn(PILL_BASE, e.es_modificacion ? PILL.alerta : PILL.neutro, 'tabular-nums')}>{e.oi_visible || 'Sin OI'}</span>
                                    <span className="font-medium">{e.usuario || 'Sin nombre'}</span>
                                    <span className="text-muted-foreground">{fechaHora(e.fecha)}</span>
                                </div>
                                <ul className="m-0 list-none p-0 text-[13px] text-muted-foreground">
                                    {lineasDe(e).map((l, j) => <li key={j} className="break-words">{l}</li>)}
                                </ul>
                            </li>
                        ))}
                    </ol>
                </section>
            )}
        </div>
    );
};
