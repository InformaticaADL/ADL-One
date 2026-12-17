import React, { useEffect, useState } from 'react';
import { IconBuilding, IconUser, IconUserCheck, IconX, IconInfoCircle } from '@tabler/icons-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '../../../contexts/ToastContext';
import { alcanceEquiposService as api, type AlcanceUsuario, type FilaAlcance } from '../services/alcanceEquipos.service';

// Alcance de equipos de un usuario: qué equipos ve y con cuáles trabaja (Inventario, Calendario, Verificación de
// Temperatura, solicitudes). Sin ninguna fila, ve todos los equipos.

interface Props {
    usuario: { id_usuario: number; nombre_usuario: string; nombre_real?: string } | null;
    onClose: () => void;
}

const errorDe = (e: unknown, porDefecto: string) =>
    (e as { response?: { data?: { message?: string } } })?.response?.data?.message || porDefecto;

export const AlcanceEquiposDialog: React.FC<Props> = ({ usuario, onClose }) => {
    const { showToast } = useToast();
    const [datos, setDatos] = useState<AlcanceUsuario | null>(null);
    const [sedes, setSedes] = useState<string[]>([]);
    const [responsables, setResponsables] = useState<number[]>([]);
    const [propio, setPropio] = useState<string>('');
    const [guardando, setGuardando] = useState(false);
    const [falla, setFalla] = useState<string | null>(null);
    const id = usuario?.id_usuario ?? null;

    useEffect(() => {
        if (!id) return;
        let vigente = true;
        api.obtener(id).then((r) => {
            if (!vigente) return;
            setDatos(r);
            setFalla(null);
            setSedes(r.filas.filter((f) => f.tipo === 'SEDE').map((f) => f.valor));
            setResponsables(r.filas.filter((f) => f.tipo === 'RESPONSABLE').map((f) => Number(f.valor)));
            setPropio(r.filas.find((f) => f.tipo === 'MUESTREADOR')?.valor ?? '');
        }).catch((e) => { if (vigente) { setDatos(null); setFalla(errorDe(e, 'No se pudo leer el alcance del usuario')); } });
        return () => { vigente = false; };
    }, [id]);

    const cargando = !!id && !datos && !falla;
    const muestreadores = datos?.opciones.muestreadores ?? [];
    const nombreM = (n: number) => muestreadores.find((m) => m.id === n)?.nombre ?? `#${n}`;
    const opcionesM = muestreadores.map((m) => ({ value: String(m.id), label: `${m.nombre}${m.sede ? ` · ${m.sede}` : ''}${m.habilitado === 'N' ? ' (deshabilitado)' : ''}` }));
    const sinRestriccion = !sedes.length && !responsables.length && !propio;

    const guardar = async () => {
        if (!id) return;
        const filas: FilaAlcance[] = [
            ...sedes.map((s) => ({ tipo: 'SEDE' as const, valor: s })),
            ...responsables.map((r) => ({ tipo: 'RESPONSABLE' as const, valor: String(r) })),
            ...(propio ? [{ tipo: 'MUESTREADOR' as const, valor: propio }] : []),
        ];
        setGuardando(true);
        try {
            await api.guardar(id, filas);
            showToast({ type: 'success', message: sinRestriccion ? 'Alcance quitado: el usuario ve todos los equipos' : 'Alcance de equipos guardado' });
            onClose();
        } catch (e) {
            showToast({ type: 'error', message: errorDe(e, 'No se pudo guardar el alcance') });
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open={!!usuario} onOpenChange={(o) => { if (!o && !guardando) onClose(); }}>
            <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Alcance de equipos</DialogTitle>
                    <DialogDescription>
                        <span className="font-semibold text-foreground">{usuario?.nombre_real || usuario?.nombre_usuario}</span>: qué equipos ve y con cuáles trabaja.
                        Sin nada marcado, ve todos los equipos.
                    </DialogDescription>
                </DialogHeader>

                {cargando && <div className="flex justify-center py-10"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div>}
                {falla && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{falla}</p>}

                {datos && (
                    <div className="flex flex-col gap-5">
                        <div className={sinRestriccion ? 'flex items-start gap-2 rounded-md border border-border bg-muted/40 p-3 text-sm' : 'flex items-start gap-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm'}>
                            <IconInfoCircle size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                            {sinRestriccion ? 'Sin restricción: ve todos los equipos.' : 'Restringido: solo ve los equipos que cumplan alguna de estas condiciones.'}
                        </div>

                        {/* Sedes */}
                        <section className="flex flex-col gap-2">
                            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><IconBuilding size={16} /> Sedes completas</h3>
                            <p className="text-xs text-muted-foreground">Todos los equipos de la sede.</p>
                            <div className="flex flex-wrap gap-2">
                                {datos.opciones.sedes.map((s) => (
                                    <label key={s.sede} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted/50">
                                        <Checkbox checked={sedes.includes(s.sede)}
                                            onCheckedChange={(v) => setSedes((p) => (v === true ? [...p, s.sede] : p.filter((x) => x !== s.sede)))} />
                                        <span className="font-semibold">{s.sede}</span>
                                        <span className="text-xs text-muted-foreground">{s.equipos} equipos</span>
                                    </label>
                                ))}
                            </div>
                        </section>

                        {/* Responsables */}
                        <section className="flex flex-col gap-2">
                            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><IconUser size={16} /> Equipos a cargo de</h3>
                            <p className="text-xs text-muted-foreground">Los equipos cuyo responsable es este muestreador (por ejemplo «Base Villarrica»).</p>
                            <Combobox
                                options={opcionesM.filter((o) => !responsables.includes(Number(o.value)))}
                                value=""
                                onValueChange={(v) => v && setResponsables((p) => [...p, Number(v)])}
                                placeholder="Agregar responsable…"
                                searchPlaceholder="Buscar muestreador…"
                            />
                            {responsables.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                    {responsables.map((r) => (
                                        <span key={r} className="flex items-center gap-1 rounded-full border border-border bg-muted/40 py-1 pl-3 pr-1 text-xs">
                                            {nombreM(r)}
                                            <button type="button" aria-label={`Quitar ${nombreM(r)}`} onClick={() => setResponsables((p) => p.filter((x) => x !== r))}
                                                className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-muted"><IconX size={12} /></button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </section>

                        {/* Muestreador propio */}
                        <section className="flex flex-col gap-2">
                            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><IconUserCheck size={16} /> Es el muestreador</h3>
                            <p className="text-xs text-muted-foreground">Si el usuario es un muestreador: ve sus equipos y firma como él (por ejemplo, en la Verificación de Temperatura).</p>
                            <div className="flex items-center gap-2">
                                <Combobox
                                    className="flex-1"
                                    options={opcionesM}
                                    value={propio}
                                    onValueChange={setPropio}
                                    placeholder="No es muestreador"
                                    searchPlaceholder="Buscar muestreador…"
                                />
                                {propio && <Button type="button" variant="ghost" size="sm" onClick={() => setPropio('')}>Quitar</Button>}
                            </div>
                        </section>
                    </div>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={guardando}>Cancelar</Button>
                    <Button onClick={guardar} disabled={!datos || guardando} aria-busy={guardando}>{guardando ? 'Guardando…' : 'Guardar alcance'}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

export default AlcanceEquiposDialog;
