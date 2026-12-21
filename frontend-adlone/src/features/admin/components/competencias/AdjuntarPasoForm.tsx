import React, { useId, useRef, useState } from 'react';
import { IconUpload } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirmacion } from '@/components/ui/confirm-dialog';
import { useToast } from '../../../../contexts/ToastContext';
import {
    competenciaFlujoService, hoyISO, mensajeDeError, mensajesDeCambios,
    type FlujoConCambios, type PasoFlujo, type ResultadoMonitoreo,
} from '../../services/competenciaFlujo.service';
import { SelectNativo, Spinner } from './campos';
import { MAX_ARCHIVO_MB, esArchivoValido } from './constantes';

interface Props {
    idMuestreador: number;
    idCompetencia?: number;
    nombreCompetencia?: string;
    paso: PasoFlujo;
    // Para los pasos de monitoreo la ficha ya los distingue (MON35/MON39).
    etiqueta?: string;
    onListo: (flujo: FlujoConCambios) => void;
    onCancelar: () => void;
}

// Formulario compacto para adjuntar un documento a un paso del flujo.
export const AdjuntarPasoForm: React.FC<Props> = ({ idMuestreador, idCompetencia, nombreCompetencia, paso, etiqueta, onListo, onCancelar }) => {
    const { showToast } = useToast();
    const { confirmar, dialogo } = useConfirmacion();
    const uid = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const [archivo, setArchivo] = useState<File | null>(null);
    const [fecha, setFecha] = useState(hoyISO());
    const [nombre, setNombre] = useState('');
    const [resultado, setResultado] = useState<ResultadoMonitoreo | ''>('');
    const [avance, setAvance] = useState<number | null>(null);
    const [subiendo, setSubiendo] = useState(false);

    const esMon39 = paso.paso === 'MON39';
    const valido = !!archivo && !!fecha && fecha <= hoyISO() && (!esMon39 || !!resultado);

    const elegir = (f: File | undefined) => {
        if (!f) return;
        if (!esArchivoValido(f)) { showToast({ type: 'error', message: 'Solo se aceptan archivos PDF, JPG o PNG' }); return; }
        if (f.size > MAX_ARCHIVO_MB * 1024 * 1024) { showToast({ type: 'error', message: `El archivo puede pesar hasta ${MAX_ARCHIVO_MB} MB` }); return; }
        setArchivo(f);
    };

    const subir = async () => {
        if (!archivo || !valido) return;
        if (esMon39 && resultado === 'REPROBADO') {
            const ok = await confirmar({
                titulo: 'Registrar Rhu-39 reprobado',
                mensaje: `Al registrar el monitoreo como reprobado, «${nombreCompetencia ?? "la competencia"}» se deshabilitará y el proceso se reiniciará desde el Rhu-09. ¿Desea continuar?`,
                textoConfirmar: 'Registrar como reprobado',
                peligro: true,
            });
            if (!ok) return;
        }
        setSubiendo(true);
        setAvance(0);
        try {
            const flujo = await competenciaFlujoService.adjuntarDocumento(idMuestreador, {
                archivo,
                paso: paso.paso,
                id_competencia: paso.persona ? undefined : idCompetencia,
                fecha_documento: fecha,
                resultado: esMon39 ? (resultado as ResultadoMonitoreo) : undefined,
                nombre_documento: nombre,
            }, setAvance);
            showToast({ type: 'success', message: `${etiqueta ?? paso.codigo} adjuntado` });
            mensajesDeCambios(flujo.cambios, flujo).forEach((m) => showToast({ ...m, duration: 8000 }));
            onListo(flujo);
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo adjuntar el documento') });
        } finally {
            setSubiendo(false);
            setAvance(null);
        }
    };

    return (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                    <label htmlFor={`${uid}-f`} className="text-xs font-medium text-foreground">Archivo <span className="text-destructive">*</span></label>
                    <input ref={inputRef} id={`${uid}-f`} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ''; }} />
                    <Button type="button" variant="outline" size="sm" className="justify-start overflow-hidden" disabled={subiendo} onClick={() => inputRef.current?.click()}>
                        <IconUpload size={14} className="shrink-0" />
                        <span className="truncate">{archivo ? archivo.name : 'Elegir PDF, JPG o PNG'}</span>
                    </Button>
                </div>
                <div className="flex flex-col gap-1">
                    <label htmlFor={`${uid}-d`} className="text-xs font-medium text-foreground">Fecha del documento <span className="text-destructive">*</span></label>
                    <Input id={`${uid}-d`} type="date" max={hoyISO()} value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={subiendo} className="h-8" />
                </div>
                {esMon39 && (
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${uid}-r`} className="text-xs font-medium text-foreground">Resultado <span className="text-destructive">*</span></label>
                        <SelectNativo id={`${uid}-r`} value={resultado} onChange={(e) => setResultado(e.target.value as ResultadoMonitoreo | '')} disabled={subiendo} className="h-8">
                            <option value="">Seleccione…</option>
                            <option value="APROBADO">Aprobado</option>
                            <option value="REPROBADO">Reprobado</option>
                        </SelectNativo>
                    </div>
                )}
                <div className="flex flex-col gap-1">
                    <label htmlFor={`${uid}-n`} className="text-xs font-medium text-foreground">Nombre (opcional)</label>
                    <Input id={`${uid}-n`} value={nombre} maxLength={200} onChange={(e) => setNombre(e.target.value)} disabled={subiendo} placeholder={archivo?.name ?? 'Nombre del documento'} className="h-8" />
                </div>
            </div>
            {paso.persona && (
                <p className="text-[11px] text-muted-foreground">Este formulario es de la persona: se adjunta una sola vez y vale para todas sus competencias.</p>
            )}
            {avance !== null && (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={avance} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${avance}%` }} />
                </div>
            )}
            <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={onCancelar} disabled={subiendo}>Cancelar</Button>
                <Button type="button" size="sm" onClick={subir} disabled={!valido || subiendo}>
                    {subiendo ? <Spinner /> : <IconUpload size={14} />}
                    {subiendo ? (avance !== null && avance < 100 ? `Subiendo ${avance}%` : 'Guardando...') : 'Adjuntar'}
                </Button>
            </div>
            {dialogo}
        </div>
    );
};
