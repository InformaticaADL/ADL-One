import React, { useEffect, useState } from 'react';
import { IconDeviceFloppy, IconMapPin, IconAlertTriangle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import apiClient from '../../../config/axios.config';
import { cn } from '@/lib/utils';

// Sede de un muestreador (Técnicos): se calcula con sus equipos —la sede donde tiene más— o se asigna a mano, y la asignada
// manda. Sirve para saber si un préstamo de equipo es entre sedes distintas.

export interface SedeDeMuestreador {
    id_muestreador: number;
    nombre_muestreador: string;
    sede: string | null;
    sede_nombre: string | null;
    sede_origen: 'ASIGNADA' | 'EQUIPOS' | null;
    equipos_por_sede: { sede: string; n: number }[];
}

type Sede = { sigla: string; nombre: string };
const AUTOMATICA = '';
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

/** «PUERTO MONTT» → «Puerto Montt». */
export const nombreSede = (n: string | null | undefined) =>
    String(n || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

interface Props {
    muestreador: SedeDeMuestreador;
    onCerrar: () => void;
    onGuardado: () => void;
}

export const SedeMuestreadorDialog: React.FC<Props> = ({ muestreador, onCerrar, onGuardado }) => {
    const [sedes, setSedes] = useState<Sede[]>([]);
    const [valor, setValor] = useState(muestreador.sede_origen === 'ASIGNADA' ? (muestreador.sede ?? AUTOMATICA) : AUTOMATICA);
    const [guardando, setGuardando] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const equipos = [...(muestreador.equipos_por_sede ?? [])].sort((a, b) => b.n - a.n);
    const calculada = (() => {
        if (!equipos.length || (equipos[1] && equipos[1].n === equipos[0].n)) return null;
        return equipos[0].sede;
    })();

    useEffect(() => {
        apiClient.get('/api/catalogos/lugares-analisis')
            .then((r) => setSedes((r.data.data || [])
                .filter((l: { sigla?: string; habilitado?: string }) => l.sigla && l.sigla.trim() !== 'EX' && l.habilitado !== 'N')
                .map((l: { sigla: string; nombre_lugaranalisis: string }) => ({ sigla: l.sigla.trim(), nombre: l.nombre_lugaranalisis }))))
            .catch(() => setErrorMsg('No se pudieron cargar las sedes.'));
    }, []);
    const nombreDe = (sigla: string | null) => nombreSede(sedes.find((s) => s.sigla === sigla)?.nombre) || sigla || '';

    const guardar = async () => {
        setGuardando(true);
        setErrorMsg(null);
        try {
            await apiClient.put(`/api/admin/muestreadores/${muestreador.id_muestreador}/sede`, { sede: valor || null });
            onGuardado();
        } catch (e) {
            setErrorMsg(mensajeError(e) || 'No se pudo guardar la sede.');
        } finally {
            setGuardando(false);
        }
    };

    const opcion = (v: string, titulo: React.ReactNode, detalle?: React.ReactNode) => (
        <button key={v || 'auto'} type="button" onClick={() => setValor(v)} aria-pressed={valor === v}
            className={cn('flex flex-col items-start rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                valor === v ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50')}>
            <span className="font-medium">{titulo}</span>
            {detalle && <span className="text-xs text-muted-foreground">{detalle}</span>}
        </button>
    );

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !guardando) onCerrar(); }}>
            <DialogContent className="shadcn-scope sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2"><IconMapPin size={18} aria-hidden /> Sede de {muestreador.nombre_muestreador}</DialogTitle>
                    <DialogDescription>
                        {equipos.length
                            ? <>Equipos a cargo: {equipos.map((e) => `${e.n} en ${nombreDe(e.sede)}`).join(' · ')}.</>
                            : 'No tiene equipos a cargo: su sede no se puede calcular y hay que asignarla.'}
                    </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-2">
                    {opcion(AUTOMATICA, 'Automática, según sus equipos',
                        calculada ? `Hoy: ${nombreDe(calculada)}` : (equipos.length ? 'Tiene la misma cantidad de equipos en dos sedes: asígnela.' : 'Sin equipos: quedaría sin sede.'))}
                    <div className="grid grid-cols-2 gap-2">
                        {sedes.map((s) => opcion(s.sigla, nombreSede(s.nombre), s.sigla === calculada ? 'coincide con sus equipos' : undefined))}
                    </div>
                </div>
                {errorMsg && (
                    <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
                        <IconAlertTriangle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden /> {errorMsg}
                    </p>
                )}
                <div className="flex justify-end gap-2">
                    <Button variant="outline" disabled={guardando} onClick={onCerrar}>Cancelar</Button>
                    <Button disabled={guardando} onClick={guardar}><IconDeviceFloppy size={15} /> {guardando ? 'Guardando…' : 'Guardar'}</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
};

export default SedeMuestreadorDialog;
