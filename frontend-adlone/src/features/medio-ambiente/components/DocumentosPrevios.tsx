import { useState } from 'react';
import { IconExternalLink, IconFileText } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useToast } from '../../../contexts/ToastContext';
import verificacionTerrenoService, { type TipoFormulario } from '../../admin/services/verificacionTerreno.service';

export interface DocumentoPrevio {
    tipo: TipoFormulario;
    id: number;
    codigo: string;
    nombre: string;
}

/** Documentos que el muestreador rellenó antes de la visita (materiales, muestreador automático y verificación de equipos). Solo consulta. */
export default function DocumentosPrevios({ documentos }: { documentos?: DocumentoPrevio[] }) {
    const { showToast } = useToast();
    const [abriendo, setAbriendo] = useState<string | null>(null);
    if (!documentos?.length) return null;

    const abrir = async (d: DocumentoPrevio) => {
        // La pestaña se abre al hacer clic (si se abre después de la espera, el navegador la bloquea)
        const pestana = window.open('', '_blank');
        setAbriendo(`${d.tipo}-${d.id}`);
        try {
            const { url } = await verificacionTerrenoService.pdf(d.tipo, d.id);
            if (pestana) pestana.location.href = url;
            else window.open(url, '_blank');
        } catch (e) {
            pestana?.close();
            const sinPermiso = (e as { response?: { status?: number } })?.response?.status === 403;
            showToast({ message: sinPermiso ? 'Estos documentos los ven Gestión de Calidad y el Área Técnica.' : 'No se pudo abrir el documento.', type: 'error' });
        } finally {
            setAbriendo(null);
        }
    };

    return (
        <div className="flex flex-col gap-2">
            <h5 className="m-0 text-sm font-semibold text-foreground">Documentos previos a la visita</h5>
            {documentos.map((d) => (
                <Card key={`${d.tipo}-${d.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="flex min-w-0 items-center gap-2">
                        <IconFileText size={18} className="shrink-0 text-muted-foreground" aria-hidden />
                        <div className="min-w-0">
                            <span className="block text-[13px] font-semibold">{d.nombre}</span>
                            <span className="text-xs text-muted-foreground">{d.codigo}</span>
                        </div>
                    </div>
                    <Button size="sm" variant="outline" disabled={abriendo === `${d.tipo}-${d.id}`} onClick={() => abrir(d)}>
                        <IconExternalLink size={12} /> {abriendo === `${d.tipo}-${d.id}` ? 'Abriendo…' : 'Abrir'}
                    </Button>
                </Card>
            ))}
        </div>
    );
}
