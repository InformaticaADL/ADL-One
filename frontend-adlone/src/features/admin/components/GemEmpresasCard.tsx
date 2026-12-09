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

/**
 * Clientes (y con ellos sus empresas) que ve una persona del rol GEM en «Muestreos completados».
 * La lista es UNA sola y vive en ADL WEB GO (Administración → Resp. solicitudes): aquí se lee y se cambia por su API, así que
 * lo que se guarda aquí se ve allá y al revés.
 */
export const GemEmpresasCard: React.FC<{ idUsuario: number }> = ({ idUsuario }) => {
    const { showToast } = useToast();
    const [datos, setDatos] = useState<AsignacionGem | null>(null);
    const [elegidos, setElegidos] = useState<number[]>([]);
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
            setElegidos(r.ids_cliente);
        } catch (error) {
            setDatos(null);
            setFallo(mensajeDe(error, 'No se pudo leer la lista de empresas en ADL WEB GO.'));
        } finally {
            setCargando(false);
        }
    }, [idUsuario]);

    useEffect(() => { cargar(); }, [cargar]);

    const visibles = useMemo(() => {
        const t = buscar.trim().toLowerCase();
        return (datos?.clientes ?? []).filter((c) => !t || c.nombre.toLowerCase().includes(t));
    }, [datos, buscar]);

    const hayCambios = !!datos && !mismos(elegidos, datos.ids_cliente);
    const alternar = (id: number) => setElegidos((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id]));

    const guardar = async () => {
        setGuardando(true);
        try {
            await gemUsuariosService.setEmpresas(idUsuario, elegidos);
            showToast({ type: 'success', message: 'Empresas actualizadas en ADL WEB GO' });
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
        if (!datos.cuenta) {
            return <p className="text-sm text-foreground">Esta persona no tiene cuenta en ADL WEB GO, así que hoy <strong>no ve ninguna empresa</strong>. Hay que crearle la cuenta allá (con su mismo correo) y luego asignarle clientes aquí o en Administración → Resp. solicitudes.</p>;
        }
        if (datos.acceso_total || datos.jefatura) {
            return <p className="text-sm text-foreground">{datos.acceso_total ? 'Tiene Acceso total' : 'Está en la jefatura de solicitudes'} en ADL WEB GO: <strong>ve todas las empresas</strong>. Eso se administra allá.</p>;
        }
        if (!datos.puede_asignarse) {
            return <p className="text-sm text-foreground">Su cuenta de ADL WEB GO no tiene acceso al área Medio Ambiente, así que no se le pueden asignar clientes. Hoy <strong>no ve ninguna empresa</strong>.</p>;
        }
        return (
            <div className="flex flex-col gap-3">
                <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" />
                {elegidos.length === 0 && (
                    <p className="text-sm text-destructive" role="status">Sin clientes asignados no verá ninguna empresa.</p>
                )}
                <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto rounded-md border border-border p-1">
                    {visibles.length === 0 && <li className="px-2 py-3 text-sm text-muted-foreground">Ningún cliente coincide.</li>}
                    {visibles.map((c) => (
                        <li key={c.id}>
                            <label className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted/60">
                                <Checkbox checked={elegidos.includes(c.id)} onCheckedChange={() => alternar(c.id)} />
                                <span className="min-w-0 flex-1 break-words text-foreground">{c.nombre}</span>
                                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{c.empresas === 1 ? '1 empresa' : `${c.empresas} empresas`}</span>
                            </label>
                        </li>
                    ))}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{elegidos.length === 1 ? '1 cliente asignado' : `${elegidos.length} clientes asignados`}</span>
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" disabled={!hayCambios || guardando} onClick={() => setElegidos(datos.ids_cliente)}>Deshacer</Button>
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
                    Define qué muestreos completados ve esta persona. La lista es la misma de ADL WEB GO (Administración → Resp. solicitudes): lo que cambies aquí se ve allá. Se guarda aparte del resto del formulario.
                </CardDescription>
            </CardHeader>
            <CardContent>{cuerpo()}</CardContent>
        </Card>
    );
};

export default GemEmpresasCard;
