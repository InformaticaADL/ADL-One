import React, { useState } from 'react';
import { IconDeviceFloppy, IconAlertTriangle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { contratacionesService as api, type ContratacionDetalle } from '../../services/contrataciones.service';

// Datos básicos de una persona en Contrataciones (nombre, RUT y correo): para completarlos o corregirlos. El servidor
// revisa el RUT con su dígito verificador y lo guarda con formato (12.345.678-9).

/** Dígito verificador (módulo 11) de un cuerpo de RUT. */
const dv = (cuerpo: string) => {
    let suma = 0;
    let factor = 2;
    for (const d of cuerpo.split('').reverse()) {
        suma += Number(d) * factor;
        factor = factor === 7 ? 2 : factor + 1;
    }
    const r = 11 - (suma % 11);
    return r === 11 ? '0' : r === 10 ? 'K' : String(r);
};
/** RUT con formato si es válido; '' si está vacío; null si no es válido. */
const formatearRut = (valor: string): string | null => {
    const limpio = valor.replace(/[.\s-]/g, '').toUpperCase();
    if (!limpio) return '';
    const m = limpio.match(/^(\d{7,8})([\dK])$/);
    if (!m || dv(m[1]) !== m[2]) return null;
    return `${m[1].replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${m[2]}`;
};
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

interface Props {
    proceso: ContratacionDetalle;
    onCerrar: () => void;
    onGuardado: (p: ContratacionDetalle) => void;
}

export const DatosBasicosDialog: React.FC<Props> = ({ proceso, onCerrar, onGuardado }) => {
    const [nombre, setNombre] = useState(proceso.nombre ?? '');
    const [rut, setRut] = useState(proceso.rut ?? '');
    const [correo, setCorreo] = useState(proceso.correo ?? '');
    const [guardando, setGuardando] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const rutFormateado = formatearRut(rut);
    const correoMal = !!correo.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo.trim());
    const listo = !!nombre.trim() && rutFormateado !== null && !correoMal;

    const guardar = async () => {
        if (!listo) return;
        setGuardando(true);
        setErrorMsg(null);
        try {
            onGuardado(await api.actualizarDatos(proceso.id_contratacion, { nombre: nombre.trim(), rut: rutFormateado || '', correo: correo.trim() }));
        } catch (e) {
            setErrorMsg(mensajeError(e) || 'No se pudieron guardar los datos.');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !guardando) onCerrar(); }}>
            <DialogContent className="shadcn-scope sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Datos básicos</DialogTitle>
                    <DialogDescription>
                        {proceso.cargo}. Los formularios que se llenen desde ahora usan estos datos; los ya completados no cambian.
                    </DialogDescription>
                </DialogHeader>
                <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
                    <fieldset disabled={guardando} className="flex flex-col gap-3">
                        <label className="flex flex-col gap-1 text-sm font-medium">
                            Nombre completo
                            <Input value={nombre} maxLength={150} onChange={(e) => setNombre(e.target.value)} autoFocus={!!proceso.rut} />
                        </label>
                        <label className="flex flex-col gap-1 text-sm font-medium">
                            RUT
                            <Input value={rut} maxLength={12} placeholder="12.345.678-9" inputMode="text" autoFocus={!proceso.rut}
                                aria-invalid={rutFormateado === null}
                                onChange={(e) => setRut(e.target.value)}
                                onBlur={() => { if (rutFormateado) setRut(rutFormateado); }} />
                            {rutFormateado === null && <span className="text-xs font-normal text-destructive">El RUT no es válido: revise los números y el dígito verificador.</span>}
                        </label>
                        <label className="flex flex-col gap-1 text-sm font-medium">
                            Correo
                            <Input type="email" value={correo} maxLength={150} placeholder="nombre@correo.cl" aria-invalid={correoMal} onChange={(e) => setCorreo(e.target.value)} />
                            {correoMal && <span className="text-xs font-normal text-destructive">El correo no es válido.</span>}
                        </label>
                    </fieldset>
                    {errorMsg && (
                        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
                            <IconAlertTriangle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden /> {errorMsg}
                        </p>
                    )}
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" disabled={guardando} onClick={onCerrar}>Cancelar</Button>
                        <Button type="submit" disabled={!listo || guardando}><IconDeviceFloppy size={15} /> {guardando ? 'Guardando…' : 'Guardar'}</Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
};

export default DatosBasicosDialog;
