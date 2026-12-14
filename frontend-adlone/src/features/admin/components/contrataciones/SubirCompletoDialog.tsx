import React, { useRef, useState } from 'react';
import { IconFileUpload, IconUpload, IconAlertTriangle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { contratacionesService as api, type ContratacionDetalle, type DocumentoContratacion } from '../../services/contrataciones.service';
import { NOMBRE_RHU, PASO_EVALUACION, PASO_MONITOREO, codigoFicha, type CodigoRhu } from '../../utils/rutaIngreso';

// «Subir documento» de un formulario del paso actual: en vez de llenarlo en ADL One, se sube el documento ya llenado y
// firmado (PDF o foto). El servidor revisa que traiga impreso su código (OI-FoGe/Rhu-XX) y, si corresponde, lo guarda en
// la carpeta del proceso y da el formulario por completo. Si el formulario decide el camino (entrevista, evaluación,
// monitoreo), se pide esa decisión: el papel no se lee.

type Opcion = { valor: string; texto: string };
type Decision = { campo: 'definicion' | 'aprueba' | 'cumple'; pregunta: string; opciones: Opcion[] };

const decisionDe = (codigo: string, paso: number): Decision | null => {
    if (codigo === 'Rhu-43') return {
        campo: 'definicion', pregunta: 'Definición del proceso (punto 5 del formulario)',
        opciones: [{ valor: 'INICIO', texto: 'Inicia el proceso' }, { valor: 'PAUSA', texto: 'En pausa' }, { valor: 'NO_CONTINUA', texto: 'No continúa' }],
    };
    if (codigo === 'Rhu-06' && paso === PASO_EVALUACION) return {
        campo: 'aprueba', pregunta: '¿Aprueba la evaluación para capacitación?',
        opciones: [{ valor: 'SI', texto: 'Aprobado' }, { valor: 'NO', texto: 'No aprobado' }],
    };
    if (codigo === 'Rhu-35' && paso === PASO_MONITOREO) return {
        campo: 'cumple', pregunta: 'Conclusión del monitoreo',
        opciones: [{ valor: 'SI', texto: 'Cumple' }, { valor: 'NO', texto: 'No cumple' }],
    };
    return null;
};

const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

interface Props {
    idContratacion: number;
    paso: number;
    codigo: string;
    onCerrar: () => void;
    onListo: (proceso: ContratacionDetalle, documentos: DocumentoContratacion[]) => void;
}

export const SubirCompletoDialog: React.FC<Props> = ({ idContratacion, paso, codigo, onCerrar, onListo }) => {
    const [archivo, setArchivo] = useState<File | null>(null);
    const [valor, setValor] = useState('');
    const [enviando, setEnviando] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const decision = decisionDe(codigo, paso);
    const ficha = codigoFicha(codigo as CodigoRhu);
    const listo = !!archivo && (!decision || !!valor);

    const enviar = async () => {
        if (!archivo || !listo) return;
        setEnviando(true);
        setErrorMsg(null);
        try {
            const r = await api.completarConDocumento(idContratacion, codigo, archivo, decision ? { [decision.campo]: valor } : {});
            onListo(r.proceso, r.documentos);
        } catch (e) {
            setErrorMsg(mensajeError(e) || 'No se pudo subir el documento. Intente de nuevo.');
        } finally {
            setEnviando(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !enviando) onCerrar(); }}>
            <DialogContent className="shadcn-scope sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                    <DialogTitle>Subir documento · {NOMBRE_RHU[codigo] ?? codigo}</DialogTitle>
                    <DialogDescription>
                        Suba el {ficha} ya llenado y firmado (PDF o foto). Se revisa que traiga impreso su código y, si corresponde, el formulario queda completo sin llenarlo aquí.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-4">
                    {decision && (
                        <fieldset disabled={enviando} className="flex flex-col gap-2">
                            <legend className="mb-1 text-sm font-medium">{decision.pregunta}</legend>
                            <div className="flex flex-wrap gap-2">
                                {decision.opciones.map((o) => (
                                    <button key={o.valor} type="button" onClick={() => setValor(o.valor)} aria-pressed={valor === o.valor}
                                        className={cn('rounded-md border px-3 py-1.5 text-sm transition-colors',
                                            valor === o.valor ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}>
                                        {o.texto}
                                    </button>
                                ))}
                            </div>
                            <span className="text-xs text-muted-foreground">Lo que marcó en el papel: de esto depende el paso siguiente.</span>
                        </fieldset>
                    )}

                    <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden"
                        onChange={(e) => { setArchivo(e.target.files?.[0] ?? null); setErrorMsg(null); e.target.value = ''; }} />
                    <button type="button" disabled={enviando} onClick={() => input.current?.click()}
                        className="flex flex-col items-center gap-1 rounded-lg border-2 border-dashed border-border px-4 py-6 text-center hover:bg-muted/50 disabled:opacity-60">
                        <IconFileUpload size={28} className="text-primary" aria-hidden />
                        {archivo
                            ? <><span className="text-sm font-medium break-all">{archivo.name}</span><span className="text-xs text-muted-foreground">Toque para elegir otro</span></>
                            : <><span className="text-sm font-medium">Elegir el documento</span><span className="text-xs text-muted-foreground">PDF, JPG o PNG · hasta 100 MB</span></>}
                    </button>

                    {errorMsg && (
                        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
                            <IconAlertTriangle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden /> {errorMsg}
                        </p>
                    )}
                </div>

                <div className="flex justify-end gap-2">
                    <Button variant="outline" disabled={enviando} onClick={onCerrar}>Cancelar</Button>
                    <Button disabled={!listo || enviando} onClick={enviar} aria-busy={enviando}>
                        <IconUpload size={15} /> {enviando ? 'Revisando el documento…' : 'Subir y completar'}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
};

export default SubirCompletoDialog;
