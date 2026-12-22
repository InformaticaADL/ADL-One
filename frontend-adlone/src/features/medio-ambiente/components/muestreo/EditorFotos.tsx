import { useCallback, useEffect, useRef, useState } from 'react';
import { IconArrowsExchange, IconPhotoPlus, IconRefresh, IconTrash } from '@tabler/icons-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { fichaService, type FotoEdicion, type PuntoConFotos } from '../../services/ficha.service';
import { WorkflowAlert } from '../../../../components/ui/WorkflowAlert';
import apiClient from '../../../../config/axios.config';
import { cn } from '@/lib/utils';
import { BOTON, NOTA, PILL, PILL_BASE, SUBTITULO } from './estilos';

const FASE: Record<string, string> = { instalacion: 'Instalación', retiro: 'Retiro', muestreo: 'Muestreo' };

interface Props { abierto: boolean; onCerrar: () => void; idFicha: number; correlativo: string; onCambio?: () => void }

/**
 * Agregar, quitar, reemplazar y mover fotos de los puntos de una visita (solo administradores con el permiso EDITAR_MUESTREO).
 * El servidor las guarda en la carpeta del punto con el nombre que corresponde y lo quitado queda en «_quitadas». Las fotos no van al
 * cliente: no se crea enmienda ni se rehacen documentos.
 */
export function EditorFotos({ abierto, onCerrar, idFicha, correlativo, onCambio }: Props) {
    const [puntos, setPuntos] = useState<PuntoConFotos[] | null>(null);
    const [error, setError] = useState('');
    const [aviso, setAviso] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [confirmaQuitar, setConfirmaQuitar] = useState<{ idAgenda: number; foto: FotoEdicion } | null>(null);
    const [moviendo, setMoviendo] = useState<{ idAgenda: number; foto: FotoEdicion } | null>(null);
    const [destino, setDestino] = useState('');
    const entradaAgregar = useRef<HTMLInputElement>(null);
    const entradaReemplazo = useRef<HTMLInputElement>(null);
    const objetivo = useRef<{ idAgenda: number; foto?: FotoEdicion; fase?: string } | null>(null);

    const cargar = useCallback(async () => {
        try {
            setError('');
            setPuntos(await fichaService.getFotosEdicion(idFicha, correlativo));
        } catch (e: any) {
            setError(e?.response?.data?.message || 'No se pudieron leer las fotos de la visita.');
        }
    }, [idFicha, correlativo]);

    useEffect(() => { if (abierto) { setPuntos(null); setAviso(''); cargar(); } }, [abierto, cargar]);

    const ejecutar = async (accion: () => Promise<unknown>, ok: string) => {
        setOcupado(true); setError(''); setAviso('');
        try {
            await accion();
            setAviso(ok);
            await cargar();
            onCambio?.();
        } catch (e: any) {
            setError(e?.response?.data?.message || 'No se pudo completar la acción. Intente de nuevo.');
        } finally { setOcupado(false); }
    };

    const alElegirArchivo = (e: React.ChangeEvent<HTMLInputElement>, modo: 'agregar' | 'reemplazar') => {
        const archivo = e.target.files?.[0];
        e.target.value = '';
        const o = objetivo.current;
        if (!archivo || !o) return;
        if (modo === 'agregar') ejecutar(() => fichaService.agregarFotoEdicion(o.idAgenda, o.fase || 'instalacion', archivo), 'Foto agregada.');
        else if (o.foto) ejecutar(() => fichaService.reemplazarFotoEdicion(o.idAgenda, o.foto!.nombre, archivo), 'Foto reemplazada.');
    };

    return (
        <Dialog open={abierto} onOpenChange={(v) => { if (!v) onCerrar(); }}>
            <DialogContent className="max-h-[90vh] max-w-[860px] overflow-y-auto">
                <DialogHeader><DialogTitle>Editar fotos de la visita</DialogTitle></DialogHeader>
                <p className={cn(NOTA, 'm-0')}>Las fotos no las ve el cliente: cambiarlas no genera enmienda ni rehace documentos. Lo que se quita o reemplaza no se borra: queda guardado aparte en la carpeta del punto.</p>
                {error && <WorkflowAlert type="error" title="No se pudo" message={error} />}
                {aviso && <span className="text-[13px] text-success" role="status">{aviso}</span>}
                {!puntos && !error && <span className={NOTA} role="status">Leyendo las fotos…</span>}
                <input ref={entradaAgregar} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => alElegirArchivo(e, 'agregar')} />
                <input ref={entradaReemplazo} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => alElegirArchivo(e, 'reemplazar')} />

                {puntos?.map((p) => (
                    <section key={p.id_agendamam} className="flex flex-col gap-3 border-t border-border pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className={SUBTITULO}>{p.punto || `Punto ${p.id_agendamam}`}</h3>
                            <div className="flex flex-wrap gap-2">
                                {(p.puntual ? ['muestreo'] : ['instalacion', 'retiro']).map((fase) => (
                                    <button key={fase} type="button" className={BOTON} disabled={ocupado}
                                        aria-label={`Agregar foto de ${FASE[fase].toLowerCase()} a ${p.punto || 'este punto'}`}
                                        onClick={() => { objetivo.current = { idAgenda: p.id_agendamam, fase }; entradaAgregar.current?.click(); }}>
                                        <IconPhotoPlus size={16} /> Agregar {p.puntual ? 'foto' : `(${FASE[fase].toLowerCase()})`}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {p.fotos.length === 0 && <span className={NOTA}>Este punto no tiene fotos.</span>}
                        <ul className="m-0 grid list-none gap-3 p-0" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
                            {p.fotos.map((f) => (
                                <li key={f.nombre} className="flex flex-col gap-2 rounded-lg border border-border p-2">
                                    <img src={`${apiClient.defaults.baseURL}${f.ruta}?v=${encodeURIComponent(f.fecha)}`} alt={`Foto ${f.nombre}`} className="h-32 w-full rounded-md object-cover" loading="lazy" />
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className={cn(PILL_BASE, PILL.neutro)}>{FASE[f.fase] || f.fase}</span>
                                        {f.tipo === 'medicion' && <span className={cn(PILL_BASE, PILL.alerta)}>Medición</span>}
                                    </div>
                                    <span className="break-all text-[11px] text-muted-foreground">{f.nombre}</span>
                                    <div className="flex flex-wrap gap-1.5">
                                        <button type="button" className={cn(BOTON, 'h-9 px-2 text-[13px]')} disabled={ocupado} aria-label={`Reemplazar ${f.nombre}`}
                                            onClick={() => { objetivo.current = { idAgenda: p.id_agendamam, foto: f }; entradaReemplazo.current?.click(); }}><IconRefresh size={15} /> Reemplazar</button>
                                        {f.tipo === 'general' && puntos.length > 1 && (
                                            <button type="button" className={cn(BOTON, 'h-9 px-2 text-[13px]')} disabled={ocupado} aria-label={`Mover ${f.nombre} a otro punto`}
                                                onClick={() => { setMoviendo({ idAgenda: p.id_agendamam, foto: f }); setDestino(''); }}><IconArrowsExchange size={15} /> Mover</button>
                                        )}
                                        <button type="button" className={cn(BOTON, 'h-9 px-2 text-[13px] text-destructive')} disabled={ocupado} aria-label={`Quitar ${f.nombre}`}
                                            onClick={() => setConfirmaQuitar({ idAgenda: p.id_agendamam, foto: f })}><IconTrash size={15} /> Quitar</button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}

                <Dialog open={!!confirmaQuitar} onOpenChange={(v) => { if (!v) setConfirmaQuitar(null); }}>
                    <DialogContent className="max-w-[440px]">
                        <DialogHeader><DialogTitle>¿Quitar esta foto?</DialogTitle></DialogHeader>
                        <p className="m-0 break-all text-sm">{confirmaQuitar?.foto.nombre}</p>
                        <p className={cn(NOTA, 'm-0')}>Deja de verse en el punto. No se borra: queda guardada aparte en la carpeta del punto.</p>
                        <div className="flex justify-end gap-2">
                            <button type="button" className={BOTON} onClick={() => setConfirmaQuitar(null)}>Cancelar</button>
                            <button type="button" className={cn(BOTON, 'border-destructive text-destructive')} disabled={ocupado}
                                onClick={() => { const c = confirmaQuitar!; setConfirmaQuitar(null); ejecutar(() => fichaService.quitarFotoEdicion(c.idAgenda, c.foto.nombre), 'Foto quitada.'); }}>Quitar foto</button>
                        </div>
                    </DialogContent>
                </Dialog>

                <Dialog open={!!moviendo} onOpenChange={(v) => { if (!v) setMoviendo(null); }}>
                    <DialogContent className="max-w-[440px]">
                        <DialogHeader><DialogTitle>Mover la foto a otro punto</DialogTitle></DialogHeader>
                        <p className="m-0 break-all text-sm">{moviendo?.foto.nombre}</p>
                        <Select value={destino} onValueChange={setDestino}>
                            <SelectTrigger aria-label="Punto de destino"><SelectValue placeholder="Elija el punto de destino" /></SelectTrigger>
                            <SelectContent>
                                {puntos?.filter((p) => p.id_agendamam !== moviendo?.idAgenda).map((p) => (
                                    <SelectItem key={p.id_agendamam} value={String(p.id_agendamam)}>{p.punto || `Punto ${p.id_agendamam}`}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p className={cn(NOTA, 'm-0')}>La foto se renombra con el número siguiente del punto de destino y deja de estar en el de origen.</p>
                        <div className="flex justify-end gap-2">
                            <button type="button" className={BOTON} onClick={() => setMoviendo(null)}>Cancelar</button>
                            <button type="button" className={cn(BOTON, 'border-primary bg-primary text-primary-foreground')} disabled={ocupado || !destino}
                                onClick={() => { const m = moviendo!; setMoviendo(null); ejecutar(() => fichaService.moverFotoEdicion(m.idAgenda, m.foto.nombre, Number(destino)), 'Foto movida.'); }}>Mover foto</button>
                        </div>
                    </DialogContent>
                </Dialog>
            </DialogContent>
        </Dialog>
    );
}
