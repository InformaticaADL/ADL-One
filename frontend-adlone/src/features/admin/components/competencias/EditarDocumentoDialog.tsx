import React, { useId, useState } from 'react';
import { IconDeviceFloppy } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '../../../../contexts/ToastContext';
import {
    competenciaFlujoService, codigoFormulario, hoyISO, mensajeDeError, mensajesDeCambios,
    type DocumentoFlujo, type FlujoConCambios, type ResultadoMonitoreo,
} from '../../services/competenciaFlujo.service';
import { SelectNativo, Spinner } from './campos';

interface Props {
    documento: DocumentoFlujo;
    onListo: (flujo: FlujoConCambios) => void;
    onCerrar: () => void;
}

/**
 * Corrige los datos de un documento del flujo de competencias (nombre, fecha y, en el Rhu-39, el resultado) sin
 * volver a subirlo: por ejemplo, una fecha mal leída en un PDF escaneado.
 */
export const EditarDocumentoDialog: React.FC<Props> = ({ documento: d, onListo, onCerrar }) => {
    const { showToast } = useToast();
    const uid = useId();
    const [nombre, setNombre] = useState(d.nombre_documento);
    const [fecha, setFecha] = useState(String(d.fecha_documento || '').slice(0, 10));
    const [resultado, setResultado] = useState<ResultadoMonitoreo | ''>(d.resultado ?? '');
    const [guardando, setGuardando] = useState(false);
    const esMon39 = d.paso === 'MON39';
    const valido = !!nombre.trim() && !!fecha && fecha <= hoyISO() && (!esMon39 || !!resultado);
    const cambio = nombre.trim() !== d.nombre_documento || fecha !== String(d.fecha_documento || '').slice(0, 10) || (esMon39 && resultado !== d.resultado);

    const guardar = async () => {
        if (!valido || !cambio) return;
        setGuardando(true);
        try {
            const flujo = await competenciaFlujoService.editarDocumento(d.id_documento, {
                nombre_documento: nombre.trim(),
                fecha_documento: fecha,
                resultado: esMon39 ? (resultado as ResultadoMonitoreo) : undefined,
            });
            showToast({ type: 'success', message: 'Documento actualizado' });
            mensajesDeCambios(flujo.cambios, flujo).forEach((m) => showToast({ ...m, duration: 8000 }));
            onListo(flujo);
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo actualizar el documento') });
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !guardando) onCerrar(); }}>
            <DialogContent className="max-w-md" onInteractOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                    <DialogTitle>Editar documento</DialogTitle>
                    <DialogDescription>{codigoFormulario(d.codigo_formulario)} · se corrigen sus datos; el archivo no cambia.</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${uid}-n`} className="text-xs font-medium text-foreground">Nombre <span className="text-destructive">*</span></label>
                        <Input id={`${uid}-n`} value={nombre} maxLength={200} onChange={(e) => setNombre(e.target.value)} disabled={guardando} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${uid}-f`} className="text-xs font-medium text-foreground">Fecha del documento (en que se realizó) <span className="text-destructive">*</span></label>
                        <Input id={`${uid}-f`} type="date" max={hoyISO()} value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={guardando} />
                    </div>
                    {esMon39 && (
                        <div className="flex flex-col gap-1">
                            <label htmlFor={`${uid}-r`} className="text-xs font-medium text-foreground">Resultado <span className="text-destructive">*</span></label>
                            <SelectNativo id={`${uid}-r`} value={resultado} onChange={(e) => setResultado(e.target.value as ResultadoMonitoreo | '')} disabled={guardando}>
                                <option value="">Seleccione…</option>
                                <option value="APROBADO">Aprobado</option>
                                <option value="REPROBADO">Reprobado</option>
                            </SelectNativo>
                        </div>
                    )}
                    <p className="text-[11px] text-muted-foreground">Al guardar se vuelven a revisar las reglas del flujo (orden de las fechas, autorización y monitoreo anual).</p>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                    <Button onClick={guardar} disabled={!valido || !cambio || guardando}>
                        {guardando ? <Spinner /> : <IconDeviceFloppy size={15} />} Guardar
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
