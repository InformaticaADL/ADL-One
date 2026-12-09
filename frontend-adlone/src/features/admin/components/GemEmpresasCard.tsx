import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useToast } from '../../../contexts/ToastContext';
import { gemUsuariosService, type AsignacionGem } from '../services/gemUsuarios.service';

const mensajeDe = (error: unknown, porDefecto: string) =>
    (error as { response?: { data?: { message?: string } } })?.response?.data?.message || porDefecto;

const mismos = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

const AVISO_WEB: Record<string, string> = {
    sin_cuenta: 'Se guardó, pero la persona no tiene cuenta en ADL WEB GO, así que allá no se aplicó.',
    sin_acceso_mam: 'Se guardó, pero su cuenta de ADL WEB GO no tiene acceso al área Medio Ambiente, así que allá no se aplicó.',
    web_no_disponible: 'Se guardó, pero ADL WEB GO no respondió: allá no se aplicó todavía.',
};

/**
 * Empresas que ve una persona del rol GEM en «Muestreos completados». Se asignan aquí, por empresa del laboratorio (todas las
 * empresas, tengan o no acceso a ADL WEB GO), y lo que se guarda se aplica en ADL WEB GO (Resp. solicitudes) a los clientes
 * que contienen alguna de esas empresas. Las empresas que no están en la web se omiten allá.
 */
export const GemEmpresasCard: React.FC<{ idUsuario: number }> = ({ idUsuario }) => {
    const { showToast } = useToast();
    const [datos, setDatos] = useState<AsignacionGem | null>(null);
    const [elegidos, setElegidos] = useState<number[]>([]);
    const [veTodas, setVeTodas] = useState(false);
    const [fallo, setFallo] = useState('');
    const [cargando, setCargando] = useState(true);
    const [guardando, setGuardando] = useState(false);
    const [buscar, setBuscar] = useState('');

    const cargar = useCallback(async () => {
        setCargando(true);
        setFallo('');
        try {
            const r = await gemUsuariosService.getEmpresas(idUsuario);
            setDatos(r);
            setElegidos(r.ids_empresa);
            setVeTodas(r.ve_todas);
        } catch (error) {
            setDatos(null);
            setFallo(mensajeDe(error, 'No se pudo leer la lista de empresas.'));
        } finally {
            setCargando(false);
        }
    }, [idUsuario]);

    useEffect(() => { cargar(); }, [cargar]);

    const visibles = useMemo(() => {
        const t = buscar.trim().toLowerCase();
        return (datos?.empresas ?? []).filter((e) => !t || e.nombre.toLowerCase().includes(t) || e.rut.toLowerCase().includes(t));
    }, [datos, buscar]);

    const hayCambios = !!datos && (veTodas !== datos.ve_todas || (!veTodas && !mismos(elegidos, datos.ids_empresa)));
    const alternar = (id: number) => setElegidos((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));

    const guardar = async () => {
        setGuardando(true);
        try {
            const r = await gemUsuariosService.setEmpresas(idUsuario, veTodas, elegidos);
            if (r.web.aplicado) showToast({ type: 'success', message: 'Empresas actualizadas (también en ADL WEB GO)' });
            else showToast({ type: 'warning', message: AVISO_WEB[r.web.motivo ?? ''] ?? 'Se guardó, pero no se pudo aplicar en ADL WEB GO.' });
            await cargar();
        } catch (error) {
            showToast({ type: 'error', message: mensajeDe(error, 'No se pudieron guardar las empresas') });
        } finally {
            setGuardando(false);
        }
    };

    const cuerpo = () => {
        if (cargando) return <p className="text-sm text-muted-foreground" role="status">Cargando…</p>;
        if (fallo || !datos) {
            return (
                <div className="flex flex-col items-start gap-3">
                    <p className="text-sm text-foreground" role="alert">{fallo}</p>
                    <Button variant="outline" size="sm" onClick={cargar}>Reintentar</Button>
                </div>
            );
        }
        return (
            <div className="flex flex-col gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                    <Checkbox checked={veTodas} onCheckedChange={(v) => setVeTodas(v === true)} />
                    <span>Ve todas las empresas, también las que se creen después</span>
                </label>
                {!veTodas && (
                    <>
                        <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar empresa o RUT" aria-label="Buscar empresa" />
                        {elegidos.length === 0 && (
                            <p className="text-sm text-destructive" role="status">Sin empresas asignadas no verá ninguna.</p>
                        )}
                        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto rounded-md border border-border p-1">
                            {visibles.length === 0 && <li className="px-2 py-3 text-sm text-muted-foreground">Ninguna empresa coincide.</li>}
                            {visibles.map((e) => (
                                <li key={e.id}>
                                    <label className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted/60">
                                        <Checkbox checked={elegidos.includes(e.id)} onCheckedChange={() => alternar(e.id)} />
                                        <span className="min-w-0 flex-1 break-words text-foreground">{e.nombre}</span>
                                        {e.rut && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{e.rut}</span>}
                                    </label>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                        {veTodas ? 'Ve todas las empresas' : elegidos.length === 1 ? '1 empresa asignada' : `${elegidos.length} empresas asignadas`}
                    </span>
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" disabled={!hayCambios || guardando} onClick={() => { setElegidos(datos.ids_empresa); setVeTodas(datos.ve_todas); }}>Deshacer</Button>
                        {!hayCambios && (
                            <Button variant="outline" size="sm" disabled={guardando} onClick={guardar} title="Vuelve a aplicar esta lista en ADL WEB GO, sin cambiar nada">
                                {guardando ? 'Sincronizando…' : 'Sincronizar con la web'}
                            </Button>
                        )}
                        <Button size="sm" disabled={!hayCambios || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar empresas'}</Button>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <Card className="h-fit lg:sticky lg:top-4">
            <CardHeader>
                <CardTitle>Empresas que ve</CardTitle>
                <CardDescription>
                    Define qué muestreos completados ve esta persona. Se asigna por empresa y se aplica en ADL WEB GO (Resp. solicitudes) a los clientes que tengan alguna de ellas. Lo que ahí se había asignado a mano para esta persona se reemplaza. Se guarda aparte del resto del formulario.
                </CardDescription>
            </CardHeader>
            <CardContent>{cuerpo()}</CardContent>
        </Card>
    );
};

export default GemEmpresasCard;
