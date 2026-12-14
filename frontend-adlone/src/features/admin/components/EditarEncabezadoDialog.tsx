import React, { useEffect, useState } from 'react';
import { IconDeviceFloppy } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../contexts/ToastContext';
import { revisionDocumentalService as api, type RevisionesDocumentales, type DocumentoControlado } from '../services/revisionDocumental.service';

const hoyYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mensajeError = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

// Editar el encabezado de un documento: versión, vigencia y (si se modificó a mitad de año) su revisión propia.
export const EditarDocumentoDialog: React.FC<{ doc: DocumentoControlado; onClose: () => void; onGuardado: (r: RevisionesDocumentales) => void }> = ({ doc, onClose, onGuardado }) => {
    const { showToast } = useToast();
    const [nombre, setNombre] = useState(doc.nombre);
    const [version, setVersion] = useState(doc.version);
    const [vigencia, setVigencia] = useState(doc.fecha_vigencia);
    const [revision, setRevision] = useState(doc.fecha_revision || '');
    const [motivo, setMotivo] = useState(doc.motivo || '');
    const [guardando, setGuardando] = useState(false);
    // Vista previa (derecha): el formulario con logo y encabezado tal como saldría, se regenera tras cada cambio.
    const conFormulario = doc.codigo !== 'OI-FoGe-23';
    const [previa, setPrevia] = useState<string | null>(null);
    const [generando, setGenerando] = useState(false);
    useEffect(() => {
        if (!conFormulario) return;
        let vigente = true;
        const t = setTimeout(async () => {
            setGenerando(true);
            try {
                const url = await api.vistaPreviaUrl(doc.codigo, { nombre: nombre.trim(), version: version.trim(), fecha_vigencia: vigencia, fecha_revision: revision || null });
                if (!vigente) { URL.revokeObjectURL(url); return; }
                setPrevia((antes) => { if (antes) URL.revokeObjectURL(antes); return url; });
            } catch { /* la vista previa queda como estaba */ }
            finally { if (vigente) setGenerando(false); }
        }, 500);
        return () => { vigente = false; clearTimeout(t); };
    }, [conFormulario, doc.codigo, nombre, version, vigencia, revision]);
    useEffect(() => () => { setPrevia((antes) => { if (antes) URL.revokeObjectURL(antes); return null; }); }, []);

    const guardar = async () => {
        setGuardando(true);
        try {
            onGuardado(await api.guardarDocumento(doc.codigo, { nombre: nombre.trim(), version: version.trim(), fecha_vigencia: vigencia, fecha_revision: revision || null, motivo: motivo.trim() || undefined }));
            showToast({ type: 'success', message: `Encabezado de ${doc.codigo} guardado` });
            onClose();
        } catch (e) {
            showToast({ type: 'error', message: mensajeError(e) || 'No se pudo guardar el encabezado' });
        } finally {
            setGuardando(false);
        }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !guardando) onClose(); }}>
            <DialogContent className={cn('shadcn-scope flex max-h-[94vh] w-[97vw] flex-col gap-3 overflow-hidden',
                conFormulario ? 'h-[94vh] max-w-[1300px] sm:max-w-[1300px]' : 'sm:max-w-lg')}>
                <DialogHeader>
                    <DialogTitle>{doc.codigo} · {doc.nombre}</DialogTitle>
                    <DialogDescription>
                        Lo que se guarde aquí sale en el encabezado de los PDF que se generen desde ahora. Las fichas ya guardadas no cambian.
                        {conFormulario && ' A la derecha se ve cómo queda el formulario.'}
                    </DialogDescription>
                </DialogHeader>
                <div className={cn('grid min-h-0 flex-1 gap-4', conFormulario && 'lg:grid-cols-[minmax(0,420px)_1fr]')}>
                <div className="grid content-start gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-2">
                        Nombre del documento
                        <Input value={nombre} maxLength={200} onChange={(e) => setNombre(e.target.value)} />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                        Versión
                        <Input value={version} maxLength={20} placeholder="Versión 02" onChange={(e) => {
                            const v = e.target.value;
                            setVersion(v);
                            // Nueva versión: vigencia y revisión pasan a ser la fecha del cambio (hasta la próxima revisión anual).
                            if (v.trim() !== doc.version) { setVigencia(hoyYmd()); setRevision(hoyYmd()); }
                            else { setVigencia(doc.fecha_vigencia); setRevision(doc.fecha_revision || ''); }
                        }} />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                        Fecha Vigencia
                        <Input type="date" value={vigencia} onChange={(e) => setVigencia(e.target.value)} />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-2">
                        Fecha Revisión propia (opcional)
                        <Input type="date" value={revision} onChange={(e) => setRevision(e.target.value)} />
                        <span className="text-[11px]">La fecha de la modificación del documento. Rige hasta la próxima revisión anual, que la vuelve a alinear con los demás. Vacía = rige la revisión anual.</span>
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-2">
                        Motivo del cambio (opcional)
                        <Input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} />
                    </label>
                </div>
                {conFormulario && (
                    <div className="relative hidden min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-muted/30 lg:flex">
                        <div className="flex items-center justify-between border-b border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
                            <span>Vista previa · {doc.codigo}</span>
                            {generando && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />}
                        </div>
                        {previa
                            ? <iframe title={`Vista previa del formulario ${doc.codigo}`} src={`${previa}#toolbar=0&navpanes=0&view=FitH`} className="min-h-0 w-full flex-1 bg-white" />
                            : <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Generando vista previa…</div>}
                    </div>
                )}
                </div>
                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onClose} disabled={guardando}>Cancelar</Button>
                    <Button onClick={guardar} disabled={guardando || !nombre.trim() || !version.trim() || !vigencia}><IconDeviceFloppy size={15} /> Guardar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};


export default EditarDocumentoDialog;
