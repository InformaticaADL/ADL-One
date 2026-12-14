import React, { useRef, useState } from 'react';
import { IconFileOff, IconFileUpload, IconUpload, IconAlertTriangle, IconArrowLeft, IconArrowRight } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { revisionDocumentalService as api, type RevisionesDocumentales } from '../services/revisionDocumental.service';

// Revisión documental · dejar obsoleto un formato. Dos pasos en el mismo cuadro:
//   1. la observación de por qué queda obsoleto;
//   2. subir el documento nuevo (PDF, Word, Excel o foto) con su versión y vigencia.
// El servidor revisa que el documento nuevo traiga el mismo código en su encabezado; si no, no cambia nada. Si calza, el
// formato anterior queda obsoleto (tachado en rojo) y el nuevo queda vigente, también en el encabezado de los PDF.
// Una ficha de Contrataciones (OI-FoGe-Rhu) se sube en PDF: es el documento sobre el que Contrataciones la llena. Su
// versión y vigencia se leen de lo impreso en el encabezado (los campos solo se usan si no se pueden leer).

const hoyYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

/** «Versión 01» → «Versión 02» (mantiene los ceros); si no trae número, «Versión 02». */
const versionSiguiente = (actual: string) => {
    const m = String(actual || '').match(/^(.*?)(\d+)\s*$/);
    if (!m) return 'Versión 02';
    const n = String(Number(m[2]) + 1).padStart(m[2].length, '0');
    return `${m[1]}${n}`;
};

/** Lo que el cuadro necesita del formato que queda obsoleto. */
export interface FormatoAObsoletar {
    codigo: string;
    nombre: string;
    version: string | null;
    fecha_vigencia: string | null;
    /** Ficha de Contrataciones: solo PDF, versión leída del encabezado. */
    rhu?: boolean;
    /** Contrataciones la llena en ADL One encima de su PDF. */
    llenaEnAdlone?: boolean;
}

type Resultado = RevisionesDocumentales & { verificado: boolean; version: string; aviso: string | null };

interface Props {
    doc: FormatoAObsoletar;
    onCerrar: () => void;
    onListo: (r: Resultado) => void;
}

export const ObsoletarFormatoDialog: React.FC<Props> = ({ doc, onCerrar, onListo }) => {
    const [paso, setPaso] = useState<1 | 2>(1);
    const [observacion, setObservacion] = useState('');
    const [archivo, setArchivo] = useState<File | null>(null);
    const [version, setVersion] = useState(versionSiguiente(doc.version || ''));
    const [vigencia, setVigencia] = useState(hoyYmd());
    const [enviando, setEnviando] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const obsLista = observacion.trim().length >= 5;
    const listo = obsLista && !!archivo && !!version.trim() && !!vigencia;

    const enviar = async () => {
        if (!archivo || !listo) return;
        setEnviando(true);
        setErrorMsg(null);
        try {
            const r = await api.reemplazar(doc.codigo, archivo, { observacion: observacion.trim(), version: version.trim(), fecha_vigencia: vigencia });
            onListo(r);
        } catch (e) {
            setErrorMsg(mensajeError(e) || 'No se pudo reemplazar el formato. Intente de nuevo.');
        } finally {
            setEnviando(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !enviando) onCerrar(); }}>
            <DialogContent className="shadcn-scope sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <IconFileOff size={18} className="text-destructive" aria-hidden /> Dejar obsoleto · {doc.codigo}
                    </DialogTitle>
                    <DialogDescription>
                        {doc.nombre}{doc.version ? ` · ${doc.version}` : ''}. {paso === 1
                            ? 'Paso 1 de 2: escriba por qué este formato queda obsoleto.'
                            : `Paso 2 de 2: suba ${doc.rhu ? 'la ficha nueva en PDF' : 'el formato nuevo'}. Debe traer el código ${doc.codigo} en su encabezado.`}
                    </DialogDescription>
                </DialogHeader>

                {paso === 1 ? (
                    <div className="flex flex-col gap-3">
                        <label className="flex flex-col gap-1 text-sm font-medium">
                            Observación
                            <Textarea value={observacion} maxLength={500} rows={4} autoFocus
                                placeholder="Ej.: se agrega el campo de calibración externa y cambia el responsable de la revisión."
                                onChange={(e) => setObservacion(e.target.value)} />
                            <span className="text-xs font-normal text-muted-foreground">Queda registrada junto al formato obsoleto. {observacion.length}/500</span>
                        </label>
                        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                            El formato actual sigue vigente hasta que se suba el nuevo en el paso siguiente.
                        </p>
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
                            <Button disabled={!obsLista} onClick={() => setPaso(2)}>Continuar <IconArrowRight size={15} /></Button>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col gap-4">
                        {doc.rhu && doc.llenaEnAdlone && (
                            <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
                                <IconAlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
                                <span>Contrataciones llena esta ficha en ADL One encima del PDF: desde ahora usará el nuevo, con los datos en las mismas posiciones. Si cambió la distribución de los campos, avise a Informática. Las fichas ya completadas se siguen viendo con la versión anterior.</span>
                            </p>
                        )}
                        <input ref={input} type="file" className="hidden"
                            accept={doc.rhu ? 'application/pdf' : 'application/pdf,image/jpeg,image/png,.docx,.xlsx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}
                            onChange={(e) => { setArchivo(e.target.files?.[0] ?? null); setErrorMsg(null); e.target.value = ''; }} />
                        <button type="button" disabled={enviando} onClick={() => input.current?.click()}
                            className="flex flex-col items-center gap-1 rounded-lg border-2 border-dashed border-border px-4 py-6 text-center hover:bg-muted/50 disabled:opacity-60">
                            <IconFileUpload size={28} className="text-primary" aria-hidden />
                            {archivo
                                ? <><span className="text-sm font-medium break-all">{archivo.name}</span><span className="text-xs text-muted-foreground">Toque para elegir otro</span></>
                                : <><span className="text-sm font-medium">Subir el formato nuevo</span><span className="text-xs text-muted-foreground">{doc.rhu ? 'PDF' : 'PDF, Word (.docx), Excel (.xlsx), JPG o PNG'} · hasta 50 MB</span></>}
                        </button>
                        {doc.rhu && <p className="-mb-2 text-xs text-muted-foreground">La versión y la vigencia se leen del encabezado del PDF; estos campos se usan solo si no se pueden leer.</p>}
                        <fieldset disabled={enviando} className="grid gap-3 sm:grid-cols-2">
                            <label className="flex flex-col gap-1 text-sm font-medium">
                                Versión nueva
                                <Input value={version} maxLength={20} placeholder="Versión 02" onChange={(e) => setVersion(e.target.value)} />
                            </label>
                            <label className="flex flex-col gap-1 text-sm font-medium">
                                Vigente desde
                                <Input type="date" value={vigencia} min={doc.fecha_vigencia ?? undefined} onChange={(e) => setVigencia(e.target.value)} />
                            </label>
                        </fieldset>
                        {errorMsg && (
                            <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
                                <IconAlertTriangle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden /> {errorMsg}
                            </p>
                        )}
                        <div className="flex justify-between gap-2">
                            <Button variant="ghost" disabled={enviando} onClick={() => setPaso(1)}><IconArrowLeft size={15} /> Observación</Button>
                            <div className="flex gap-2">
                                <Button variant="outline" disabled={enviando} onClick={onCerrar}>Cancelar</Button>
                                <Button variant="destructive" disabled={!listo || enviando} onClick={enviar} aria-busy={enviando}>
                                    <IconUpload size={15} /> {enviando ? 'Revisando el código…' : 'Dejar obsoleto y subir'}
                                </Button>
                            </div>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
};

export default ObsoletarFormatoDialog;
