import React, { useEffect, useId, useState } from 'react';
import { IconDeviceFloppy, IconEye, IconEyeOff } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useConfirmacion } from '@/components/ui/confirm-dialog';
import { useAuth } from '../../../../contexts/AuthContext';
import { useToast } from '../../../../contexts/ToastContext';
import { firmaUsuarioService } from '../../../../services/firmaUsuario.service';
import type { EsquemaFormulario } from '../../services/contrataciones.service';
import {
    competenciaFlujoService, codigoFormulario, hoyISO, mensajeDeError, mensajesDeCambios,
    type FlujoConCambios, type PasoFlujo, type ResultadoMonitoreo,
} from '../../services/competenciaFlujo.service';
import { FormEsquema } from '../contrataciones/ProcesoContratacion';
import { VistaPreviaPdf } from '../VistaPreviaPdf';
import { SelectNativo, Spinner } from './campos';

type Datos = Record<string, unknown>;

interface Props {
    idMuestreador: number;
    nombreMuestreador: string;
    idCompetencia?: number;
    nombreCompetencia?: string;
    paso: PasoFlujo;
    esquema: EsquemaFormulario;
    onListo: (flujo: FlujoConCambios) => void;
    onCerrar: () => void;
}

const vacio = (v: unknown) => v == null || (typeof v === 'string' && v.trim() === '')
    || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.values(v as object).every(vacio));

/** Lo que ya se sabe al abrir el formulario, según el «prellenar» de cada campo del esquema. */
const prellenado = (e: EsquemaFormulario, fuentes: Record<string, string>): Datos => {
    const d: Datos = {};
    for (const c of e.secciones.flatMap((s) => s.campos)) {
        if (c.prellenar && fuentes[c.prellenar]) d[c.clave] = fuentes[c.prellenar];
    }
    return d;
};

/**
 * Rellenar en pantalla el formulario de un paso del flujo de competencias (en vez de adjuntar el papel): los mismos
 * campos que el formulario impreso; al guardar, el servidor genera el PDF y lo deja como documento del paso.
 */
export const RellenarPasoDialog: React.FC<Props> = ({ idMuestreador, nombreMuestreador, idCompetencia, nombreCompetencia, paso, esquema, onListo, onCerrar }) => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const { confirmar, dialogo } = useConfirmacion();
    const uid = useId();
    const [datos, setDatos] = useState<Datos>(() => prellenado(esquema, {
        nombre: nombreMuestreador, hoy: hoyISO(), usuario: user?.name ?? '', cargo: 'Muestreador', area: 'Medio Ambiente',
    }));
    const [fecha, setFecha] = useState(hoyISO());
    const [resultado, setResultado] = useState<ResultadoMonitoreo | ''>('');
    const [firmaGuardada, setFirmaGuardada] = useState<string | null>(null);
    const [guardando, setGuardando] = useState(false);
    // Vista previa del documento a la derecha del formulario (se actualiza al escribir).
    const [verPrevia, setVerPrevia] = useState(false);

    useEffect(() => {
        let vigente = true;
        firmaUsuarioService.obtener().then((f) => { if (vigente) setFirmaGuardada(f.firma); }).catch(() => undefined);
        return () => { vigente = false; };
    }, []);

    const set = (k: string, v: unknown) => setDatos((d) => ({ ...d, [k]: v }));
    const esMon39 = paso.paso === 'MON39';
    const faltan = esquema.secciones.flatMap((s) => s.campos).filter((c) => c.requerido && vacio(datos[c.clave])).map((c) => c.etiqueta || c.clave);
    const valido = faltan.length === 0 && !!fecha && fecha <= hoyISO() && (!esMon39 || !!resultado);

    const guardar = async () => {
        if (!valido) return;
        if (esMon39 && resultado === 'REPROBADO') {
            const ok = await confirmar({
                titulo: 'Registrar Rhu-39 reprobado',
                mensaje: `Al registrar el monitoreo como reprobado, «${nombreCompetencia ?? 'la competencia'}» se deshabilitará y el proceso se reiniciará desde el Rhu-09. ¿Desea continuar?`,
                textoConfirmar: 'Registrar como reprobado',
                peligro: true,
            });
            if (!ok) return;
        }
        setGuardando(true);
        try {
            const flujo = await competenciaFlujoService.rellenarFormulario(idMuestreador, {
                paso: paso.paso,
                id_competencia: paso.persona ? undefined : idCompetencia,
                fecha_documento: fecha,
                resultado: esMon39 ? (resultado as ResultadoMonitoreo) : undefined,
                datos,
            });
            showToast({ type: 'success', message: `${codigoFormulario(paso.codigo)} guardado` });
            mensajesDeCambios(flujo.cambios, flujo).forEach((m) => showToast({ ...m, duration: 8000 }));
            onListo(flujo);
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo guardar el formulario') });
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !guardando) onCerrar(); }}>
            {/* Solo se cierra con la X o Cancelar: un clic fuera o Esc no pierden lo escrito. */}
            <DialogContent
                className={cn('flex max-h-[92vh] flex-col gap-4', verPrevia ? 'h-[92vh] w-[96vw] max-w-[1500px]' : 'max-w-3xl')}
                onInteractOutside={(e) => e.preventDefault()}
                onEscapeKeyDown={(e) => e.preventDefault()}
            >
                <DialogHeader className="pr-10">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                        <DialogTitle>{codigoFormulario(paso.codigo)} · {paso.nombre}</DialogTitle>
                        <Button type="button" variant={verPrevia ? 'secondary' : 'outline'} size="sm" onClick={() => setVerPrevia((v) => !v)} aria-pressed={verPrevia}>
                            {verPrevia ? <IconEyeOff size={15} /> : <IconEye size={15} />} {verPrevia ? 'Ocultar documento' : 'Ver documento'}
                        </Button>
                    </div>
                    <DialogDescription>
                        {nombreMuestreador}{!paso.persona && nombreCompetencia ? ` · ${nombreCompetencia}` : ''}.
                        {' '}Rellene el formulario en pantalla; al guardar se genera el PDF y queda como documento de este paso.
                        {paso.persona && ' Es un formulario de la persona: vale para todas sus competencias.'}
                    </DialogDescription>
                </DialogHeader>
                <div className={cn('flex min-h-0 flex-1 gap-4', verPrevia ? 'flex-col lg:flex-row' : 'flex-col')}>
                <div className={cn('-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1', verPrevia ? 'lg:w-[46%] lg:shrink-0' : 'flex-1')}>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex flex-col gap-1">
                            <label htmlFor={`${uid}-f`} className="text-xs font-medium text-foreground">Fecha del documento <span className="text-destructive">*</span></label>
                            <Input id={`${uid}-f`} type="date" max={hoyISO()} value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={guardando} />
                        </div>
                        {esMon39 && (
                            <div className="flex flex-col gap-1">
                                <label htmlFor={`${uid}-r`} className="text-xs font-medium text-foreground">Resultado del monitoreo <span className="text-destructive">*</span></label>
                                <SelectNativo id={`${uid}-r`} value={resultado} onChange={(e) => setResultado(e.target.value as ResultadoMonitoreo | '')} disabled={guardando}>
                                    <option value="">Seleccione…</option>
                                    <option value="APROBADO">Aprobado</option>
                                    <option value="REPROBADO">Reprobado</option>
                                </SelectNativo>
                            </div>
                        )}
                    </div>
                    <FormEsquema esquema={esquema} paso={0} d={datos} set={set} firmaGuardada={firmaGuardada} nombreUsuario={user?.name ?? ''} firmasExtra />
                </div>
                {verPrevia && (
                    <div className="min-h-[50vh] flex-1 lg:min-h-0">
                        <VistaPreviaPdf
                            generar={async () => ({
                                url: await competenciaFlujoService.vistaPreviaUrl(paso.codigo, datos, fecha),
                                nombre: `OI-FoGe-${paso.codigo} ${nombreMuestreador}.pdf`,
                            })}
                            clave={`${fecha}:${JSON.stringify(datos)}`}
                            className="h-full"
                        />
                    </div>
                )}
                </div>
                <DialogFooter className="items-center gap-2 sm:justify-between">
                    <p className="text-[11px] text-muted-foreground">
                        {faltan.length ? `Faltan obligatorios: ${faltan.join(', ')}` : 'Los campos que queden en blanco se imprimen con «-».'}
                    </p>
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
                        <Button onClick={guardar} disabled={!valido || guardando}>
                            {guardando ? <Spinner /> : <IconDeviceFloppy size={16} />} Guardar formulario
                        </Button>
                    </div>
                </DialogFooter>
                {dialogo}
            </DialogContent>
        </Dialog>
    );
};
