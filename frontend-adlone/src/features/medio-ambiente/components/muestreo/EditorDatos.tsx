import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { fichaService, type EstadoEnmienda, type PuntoEdicion } from '../../services/ficha.service';
import { catalogosService } from '../../services/catalogos.service';
import { WorkflowAlert } from '../../../../components/ui/WorkflowAlert';
import { cn } from '@/lib/utils';
import { BOTON, NOTA, SUBTITULO } from './estilos';
import { EquiposEditor } from './EquiposEditor';
import { camposEquipos, cambiosDePunto, edicionInicial, gruposDe, soloNumero, type Edicion } from './edicionPunto';

interface Props { abierto: boolean; onCerrar: () => void; idFicha: number; correlativo: string; onGuardado: () => void }

/**
 * Corregir datos de un muestreo ya subido (solo administradores con EDITAR_MUESTREO), punto por punto. Muestra todo lo que ingresó y eligió el
 * muestreador en cada punto de la visita. Antes de enviar el FoMa al cliente es una edición (queda en el historial interno); después es una
 * enmienda numerada, con motivo obligatorio, que se reenvía al cliente. Los cambios de todos los puntos se guardan juntos.
 */
export function EditorDatos({ abierto, onCerrar, idFicha, correlativo, onGuardado }: Props) {
    const [estado, setEstado] = useState<EstadoEnmienda | null>(null);
    const [errorEstado, setErrorEstado] = useState('');
    const [puntos, setPuntos] = useState<PuntoEdicion[]>([]);
    const [ediciones, setEdiciones] = useState<Record<number, Edicion>>({});
    const [seleccion, setSeleccion] = useState<number | null>(null);
    const [zonas, setZonas] = useState<string[]>([]);
    const [motivo, setMotivo] = useState('');
    const [error, setError] = useState('');
    const [guardando, setGuardando] = useState(false);
    const [resultado, setResultado] = useState('');
    const [verPdf, setVerPdf] = useState(false);

    useEffect(() => {
        if (!abierto) return;
        setEstado(null); setErrorEstado(''); setError(''); setResultado(''); setMotivo(''); setPuntos([]); setEdiciones({}); setSeleccion(null);
        fichaService.getEstadoEnmienda(idFicha, correlativo).then(setEstado).catch((e: any) => setErrorEstado(e?.response?.data?.message || 'No se pudo leer el estado de la visita.'));
        fichaService.getVisitaEdicion(idFicha, correlativo).then((lista) => {
            setPuntos(lista);
            setEdiciones(Object.fromEntries(lista.map((p) => [p.id_agendamam, edicionInicial(p)])));
            // Se abre en el punto que se estaba viendo
            const actual = lista.find((p) => p.correlativo === correlativo.trim() && !p.cancelado) || lista.find((p) => !p.cancelado) || lista[0];
            setSeleccion(actual ? actual.id_agendamam : null);
        }).catch((e: any) => setErrorEstado(e?.response?.data?.message || 'No se pudieron cargar los datos de la visita.'));
        catalogosService.getZonasUTM().then((z: any[]) => setZonas((z || []).map((x) => String(x.nombre_zonautm)))).catch(() => { /* sin zonas no se cambia la zona */ });
    }, [abierto]); // eslint-disable-line react-hooks/exhaustive-deps

    const resumen = useMemo(() => puntos.map((p) => ({ punto: p, ...cambiosDePunto(p, ediciones[p.id_agendamam] || edicionInicial(p)) })), [puntos, ediciones]);
    const total = resumen.reduce((n, r) => n + r.visibles.length, 0);
    const conError = resumen.find((r) => r.error);
    const esEnmienda = estado?.modo === 'enmienda';
    const motivoFalta = esEnmienda && motivo.trim().length < 10;

    const actual = puntos.find((p) => p.id_agendamam === seleccion) || null;
    const edicion = actual ? ediciones[actual.id_agendamam] : null;
    const errorActual = actual ? resumen.find((r) => r.punto === actual)?.error : '';
    const ponerEdicion = (cambio: (e: Edicion) => Edicion) => { if (actual) setEdiciones((s) => ({ ...s, [actual.id_agendamam]: cambio(s[actual.id_agendamam]) })); };
    const ponerValor = (campo: string, v: string) => ponerEdicion((e) => ({ ...e, valores: { ...e.valores, [campo]: v } }));

    const pedir = async (accion: 'guardar' | 'ver') => {
        setError('');
        if (accion === 'guardar') setGuardando(true); else setVerPdf(true);
        try {
            const cuerpo = {
                idFicha, correlativo, motivo: motivo.trim(),
                cambios: resumen.flatMap((r) => r.cambios), tecnicas: resumen.flatMap((r) => r.tecnicas), coordenadas: resumen.flatMap((r) => r.coordenadas),
            };
            if (accion === 'ver') {
                const r = await fichaService.borradorEnmienda(cuerpo);
                const bytes = Uint8Array.from(atob(r.pdf_base64), (c) => c.charCodeAt(0));
                window.open(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), '_blank');
            } else {
                const r = await fichaService.enmendarMuestreo(cuerpo);
                setResultado(r.modo === 'enmienda'
                    ? `Quedó como Enmienda ${r.enmienda?.numero ?? ''}. El FoMa se rehízo con lo corregido; falta enviárselo al cliente desde Documentos.`
                    : 'Los cambios quedaron guardados. Como el FoMa aún no se envía al cliente, quedan como edición en el historial y el FoMa ya incluye los datos corregidos.');
                onGuardado();
            }
        } catch (e: any) {
            setError(e?.response?.data?.message || 'No se pudo completar. No se cambió nada de lo que estaba guardado.');
        } finally { setGuardando(false); setVerPdf(false); }
    };

    return (
        <Dialog open={abierto} onOpenChange={(v) => { if (!v) onCerrar(); }}>
            <DialogContent className="max-h-[92vh] max-w-[1080px] overflow-y-auto">
                <DialogHeader><DialogTitle>Corregir datos del muestreo</DialogTitle></DialogHeader>
                {errorEstado && <WorkflowAlert type="error" title="No se puede corregir" message={errorEstado} />}
                {!estado && !errorEstado && <span className={NOTA} role="status">Leyendo el estado de la visita…</span>}
                {estado && !estado.enmendable && <WorkflowAlert type="warning" title="Todavía no se puede corregir" message={(estado.razon || '').replace(/\*\*/g, '')} />}

                {estado?.enmendable && !resultado && (
                    <>
                        <div className={cn('rounded-lg border p-3 text-[13px]', esEnmienda ? 'border-warning/40 bg-warning/10' : 'border-border bg-muted/40')}>
                            {esEnmienda
                                ? <>El FoMa <strong>ya se envió al cliente</strong>. Lo que cambie quedará como <strong>Enmienda {estado.siguiente}</strong>: se rehace el FoMa, el motivo es obligatorio y después hay que enviárselo.</>
                                : <>El FoMa <strong>aún no se envía</strong>. Lo que cambie queda como edición en el historial interno y el FoMa se rehace con los datos corregidos.</>}
                        </div>

                        {puntos.length === 0 && <span className={NOTA} role="status">Cargando lo que ingresó el muestreador…</span>}
                        {puntos.length > 0 && (
                            <div className="grid gap-4 md:grid-cols-[230px_1fr]">
                                <nav aria-label="Puntos de la visita" className="flex flex-col gap-1">
                                    <span className={NOTA}>Punto a corregir</span>
                                    {resumen.map(({ punto: p, visibles }, i) => (
                                        <button
                                            key={p.id_agendamam} type="button" disabled={p.cancelado}
                                            aria-current={p.id_agendamam === seleccion ? 'true' : undefined}
                                            onClick={() => setSeleccion(p.id_agendamam)}
                                            className={cn('flex min-h-11 flex-col items-start rounded-lg border px-3 py-2 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
                                                p.id_agendamam === seleccion ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted')}
                                        >
                                            <span className="font-medium">Punto {i + 1} de {puntos.length}</span>
                                            <span className="break-words text-muted-foreground">{p.punto}</span>
                                            {p.cancelado && <span className="text-muted-foreground">Cancelado</span>}
                                            {visibles.length > 0 && <span className="mt-1 rounded bg-warning/20 px-1.5 text-xs font-medium">{visibles.length} {visibles.length === 1 ? 'cambio' : 'cambios'}</span>}
                                        </button>
                                    ))}
                                </nav>

                                {actual && edicion && (
                                    <div className="flex min-w-0 flex-col gap-4" key={actual.id_agendamam}>
                                        <div>
                                            <h2 className="m-0 text-base font-semibold">{actual.punto}</h2>
                                            <span className={NOTA}>Punto {puntos.indexOf(actual) + 1} de {puntos.length}, correlativo {actual.correlativo}. Lo que se ve es lo que ingresó el muestreador.</span>
                                        </div>

                                        <section className="flex flex-col gap-3">
                                            <h3 className={SUBTITULO}>Ubicación del punto</h3>
                                            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
                                                <label className="flex flex-col gap-1 text-[13px]">Zona UTM
                                                    <Select value={edicion.coord.zona} onValueChange={(v) => ponerEdicion((e) => ({ ...e, coord: { ...e.coord, zona: v } }))}>
                                                        <SelectTrigger aria-label="Zona UTM"><SelectValue placeholder="Elija la zona" /></SelectTrigger>
                                                        <SelectContent>{[...new Set([...zonas, ...(edicion.coord.zona ? [edicion.coord.zona] : [])])].map((z) => <SelectItem key={z} value={z}>{z}</SelectItem>)}</SelectContent>
                                                    </Select>
                                                </label>
                                                <label className="flex flex-col gap-1 text-[13px]">UTM Este (E)
                                                    <div className="flex items-center gap-1"><Input value={edicion.coord.este} inputMode="decimal" onChange={(ev) => ponerEdicion((e) => ({ ...e, coord: { ...e.coord, este: soloNumero(ev.target.value) } }))} /><span aria-hidden="true" className="font-semibold">E</span></div>
                                                </label>
                                                <label className="flex flex-col gap-1 text-[13px]">UTM Norte (N)
                                                    <div className="flex items-center gap-1"><Input value={edicion.coord.norte} inputMode="decimal" onChange={(ev) => ponerEdicion((e) => ({ ...e, coord: { ...e.coord, norte: soloNumero(ev.target.value) } }))} /><span aria-hidden="true" className="font-semibold">N</span></div>
                                                </label>
                                            </div>
                                        </section>

                                        {gruposDe(actual).map((g) => (
                                            <section key={g.titulo} className="flex flex-col gap-3">
                                                <h3 className={SUBTITULO}>{g.titulo}</h3>
                                                <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
                                                    {g.campos.map((c) => (
                                                        <label key={c.campo} className={cn('flex flex-col gap-1 text-[13px]', c.tipo === 'texto' && c.campo.includes('observ') && 'col-span-full')}>
                                                            {c.etiqueta}
                                                            {c.tipo === 'sino' ? (
                                                                <Select value={edicion.valores[c.campo] || 'N'} onValueChange={(v) => ponerValor(c.campo, v)}>
                                                                    <SelectTrigger aria-label={c.etiqueta}><SelectValue /></SelectTrigger>
                                                                    <SelectContent><SelectItem value="S">Sí</SelectItem><SelectItem value="N">No</SelectItem></SelectContent>
                                                                </Select>
                                                            ) : c.tipo === 'texto' && c.campo.includes('observ') ? (
                                                                <Textarea rows={2} value={edicion.valores[c.campo] ?? ''} onChange={(ev) => ponerValor(c.campo, ev.target.value)} />
                                                            ) : (
                                                                <Input
                                                                    type={c.tipo === 'fecha' ? 'date' : c.tipo === 'hora' ? 'time' : 'text'}
                                                                    inputMode={c.tipo === 'numero' ? 'decimal' : undefined}
                                                                    value={edicion.valores[c.campo] ?? ''}
                                                                    onChange={(ev) => ponerValor(c.campo, c.tipo === 'numero' ? soloNumero(ev.target.value) : ev.target.value)}
                                                                />
                                                            )}
                                                        </label>
                                                    ))}
                                                </div>
                                            </section>
                                        ))}

                                        {actual.equipos
                                            ? <EquiposEditor datos={actual.equipos} campos={camposEquipos(actual)} elegidos={edicion.eq} termometro={edicion.term}
                                                onElegidos={(c, ids) => ponerEdicion((e) => ({ ...e, eq: { ...e.eq, [c]: ids } }))} onTermometro={(c, id) => ponerEdicion((e) => ({ ...e, term: { ...e.term, [c]: id } }))} />
                                            : <span className={NOTA}>Este punto no tiene equipos que corregir.</span>}

                                        {actual.tecnicas.length > 0 && (
                                            <section className="flex flex-col gap-3">
                                                <h3 className={SUBTITULO}>Parámetros de terreno</h3>
                                                <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
                                                    {actual.tecnicas.map((t) => {
                                                        const valor = edicion.tec[t.id_tecnica] ?? '';
                                                        const opciones = t.opciones ? [...new Set([...t.opciones, ...(t.valor && !t.opciones.includes(t.valor) ? [t.valor] : [])])] : null;
                                                        return (
                                                            <label key={t.id_tecnica} className="flex flex-col gap-1 text-[13px]">{t.nombre}
                                                                {opciones ? (
                                                                    <Select value={valor} onValueChange={(v) => ponerEdicion((e) => ({ ...e, tec: { ...e.tec, [t.id_tecnica]: v } }))}>
                                                                        <SelectTrigger aria-label={t.nombre}><SelectValue /></SelectTrigger>
                                                                        <SelectContent>{opciones.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                                                                    </Select>
                                                                ) : <Input value={valor} onChange={(ev) => ponerEdicion((e) => ({ ...e, tec: { ...e.tec, [t.id_tecnica]: ev.target.value } }))} />}
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            </section>
                                        )}
                                        {errorActual && <WorkflowAlert type="error" title="Revise este punto" message={errorActual} />}
                                    </div>
                                )}
                            </div>
                        )}

                        {total > 0 && (
                            <section className="flex flex-col gap-2 rounded-lg border border-border p-3" aria-label="Cambios por guardar">
                                <h3 className={SUBTITULO}>Cambios por guardar ({total})</h3>
                                {resumen.filter((r) => r.visibles.length > 0).map((r) => (
                                    <div key={r.punto.id_agendamam} className="text-[13px]">
                                        <strong>{r.punto.punto}</strong>
                                        <ul className="m-0 mt-1 flex list-disc flex-col gap-0.5 pl-5">
                                            {r.visibles.map((v, i) => <li key={i}>{v.etiqueta}: <span className="text-muted-foreground line-through">{v.antes}</span> → <strong>{v.despues}</strong></li>)}
                                        </ul>
                                    </div>
                                ))}
                            </section>
                        )}
                        <p className={cn(NOTA, 'm-0')}>La temperatura corregida y el cumplimiento de los resultados se recalculan solos.</p>

                        <label className="flex flex-col gap-1 text-[13px]">
                            Motivo {esEnmienda ? '(obligatorio, mínimo 10 caracteres; el cliente lo verá en el FoMa)' : '(opcional)'}
                            <Textarea rows={2} value={motivo} maxLength={400} onChange={(e) => setMotivo(e.target.value)} />
                        </label>
                        {conError && <WorkflowAlert type="error" title="No se puede guardar todavía" message={`${conError.punto.punto}: ${conError.error}`} />}
                        {error && <WorkflowAlert type="error" title="No se pudo" message={error} />}
                        <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" className={BOTON} onClick={onCerrar}>Cancelar</button>
                            <button type="button" className={BOTON} disabled={total === 0 || verPdf || guardando || !!conError} onClick={() => pedir('ver')}>{verPdf ? 'Preparando…' : 'Ver PDF provisional'}</button>
                            <button type="button" className={cn(BOTON, 'border-primary bg-primary text-primary-foreground')} disabled={total === 0 || motivoFalta || guardando || !!conError} onClick={() => pedir('guardar')}>
                                {guardando ? 'Guardando…' : esEnmienda ? `Guardar como enmienda ${estado?.siguiente ?? ''}` : 'Guardar cambios'}
                            </button>
                        </div>
                        {total === 0 && <span className={NOTA}>Aún no cambió ningún dato.</span>}
                    </>
                )}

                {resultado && (
                    <div className="flex flex-col gap-3">
                        <span className="text-sm" role="status">{resultado}</span>
                        <div className="flex justify-end"><button type="button" className={BOTON} onClick={onCerrar}>Cerrar</button></div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
