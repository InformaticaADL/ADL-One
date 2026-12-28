import React, { useState } from 'react';
import { IconCheck, IconCircleDashed, IconEye, IconPencil, IconPlus, IconTrash, IconUsers } from '@tabler/icons-react';
import { EditarDocumentoDialog } from './EditarDocumentoDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useConfirmacion } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';
import { useToast } from '../../../../contexts/ToastContext';
import {
    competenciaFlujoService, codigoFormulario, formatFechaISO, mensajeDeError,
    type DocumentoFlujo, type Flujo, type FlujoConCambios,
} from '../../services/competenciaFlujo.service';
import { AdjuntarPasoForm } from './AdjuntarPasoForm';
import { Spinner } from './campos';
import { ETIQUETA_ORIGEN } from './constantes';
import { useVisorFlujo } from './useVisorFlujo';

interface Props {
    idMuestreador: number;
    flujo: Flujo;
    bloqueado: boolean;
    onFlujo: (flujo: FlujoConCambios) => void;
}

// Rhu-09, Rhu-11 y Rhu-05 se adjuntan una sola vez por persona y cuentan para todas sus competencias.
export const DocumentosPersonaCard: React.FC<Props> = ({ idMuestreador, flujo, bloqueado, onFlujo }) => {
    const { showToast } = useToast();
    const { confirmar, dialogo } = useConfirmacion();
    const visor = useVisorFlujo();
    const [formPaso, setFormPaso] = useState<string | null>(null);
    const [eliminandoId, setEliminandoId] = useState<number | null>(null);
    const [editando, setEditando] = useState<DocumentoFlujo | null>(null);

    const pasos = flujo.pasos_inicial.filter((p) => p.persona);

    const eliminar = async (id: number, nombre: string) => {
        const ok = await confirmar({
            titulo: '¿Eliminar este documento?',
            mensaje: `Se borrará «${nombre}» de forma permanente y dejará de contar para todas las competencias de la persona.`,
            textoConfirmar: 'Eliminar',
            peligro: true,
        });
        if (!ok) return;
        setEliminandoId(id);
        try {
            onFlujo(await competenciaFlujoService.eliminarDocumento(id));
            showToast({ type: 'success', message: 'Documento eliminado' });
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo eliminar el documento') });
        } finally {
            setEliminandoId(null);
        }
    };

    return (
        <div className="flex flex-col gap-4">
            <header className="rounded-xl border border-border bg-card p-4">
                <h3 className="flex items-center gap-2 text-base font-semibold text-foreground"><IconUsers size={18} className="text-primary" /> Documentos de la persona</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                    Estos formularios se adjuntan una sola vez y cuentan para todas las competencias del muestreador. En un ciclo nuevo solo valen los fechados desde su inicio.
                </p>
            </header>
            <ul className="flex flex-col gap-3">
                {pasos.map((p) => {
                    const docs = flujo.documentos_persona.filter((d) => d.paso === p.paso);
                    return (
                        <li key={p.paso} className="rounded-lg border border-border bg-card p-3">
                            <div className="flex items-start gap-2">
                                <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full', docs.length > 0 ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground')} aria-hidden="true">
                                    {docs.length > 0 ? <IconCheck size={14} /> : <IconCircleDashed size={14} />}
                                </span>
                                <p className="min-w-0 flex-1 text-sm font-medium text-foreground">
                                    <span className="text-muted-foreground">{codigoFormulario(p.codigo)}</span> · {p.nombre}
                                </p>
                                <Button variant="outline" size="sm" className="h-7 shrink-0 px-2" disabled={bloqueado} onClick={() => setFormPaso(formPaso === p.paso ? null : p.paso)} aria-expanded={formPaso === p.paso}>
                                    <IconPlus size={13} /> Adjuntar
                                </Button>
                            </div>
                            {docs.length > 0 && (
                                <ul className="mt-2 flex flex-col gap-1.5 pl-8">
                                    {docs.map((d, k) => (
                                        <li key={d.id_documento} className="flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1.5">
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-xs font-medium text-foreground" title={d.nombre_documento}>{d.nombre_documento}</p>
                                                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                                    {formatFechaISO(d.fecha_documento)}
                                                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">{ETIQUETA_ORIGEN[d.origen]}</Badge>
                                                </p>
                                            </div>
                                            <Button variant="ghost" size="icon" className="h-7 w-7" disabled={visor.cargando} onClick={() => visor.abrir(docs, k, `${codigoFormulario(p.codigo)} · Documentos de la persona`)} aria-label={`Ver ${d.nombre_documento}`} title="Ver">
                                                <IconEye size={14} />
                                            </Button>
                                            {!bloqueado && (
                                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditando(d)} aria-label={`Editar ${d.nombre_documento}`} title="Editar nombre o fecha">
                                                    <IconPencil size={14} />
                                                </Button>
                                            )}
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={eliminandoId !== null} onClick={() => eliminar(d.id_documento, d.nombre_documento)} aria-label={`Eliminar ${d.nombre_documento}`} title="Eliminar">
                                                {eliminandoId === d.id_documento ? <Spinner /> : <IconTrash size={14} />}
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {formPaso === p.paso && (
                                <div className="pl-8">
                                    <AdjuntarPasoForm
                                        idMuestreador={idMuestreador}
                                        paso={p}
                                        onCancelar={() => setFormPaso(null)}
                                        onListo={(f) => { setFormPaso(null); onFlujo(f); }}
                                    />
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
            {visor.nodo}
            {dialogo}
            {editando && <EditarDocumentoDialog documento={editando} onCerrar={() => setEditando(null)} onListo={(f) => { setEditando(null); onFlujo(f); }} />}
        </div>
    );
};
