import { useState } from 'react';
import { BOTON, LISTA, LISTA_FILA, SUBTITULO } from './muestreo/estilos';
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
            <h3 className={SUBTITULO}>Previos a la visita</h3>
            <ul className={LISTA}>
                {documentos.map((d) => (
                    <li key={`${d.tipo}-${d.id}`} className={LISTA_FILA}>
                        <div className="min-w-0">
                            <span className="font-medium">{d.nombre}</span>
                            <div className="mt-1 text-xs text-muted-foreground">{d.codigo}</div>
                        </div>
                        <button type="button" className={BOTON} aria-label={`Abrir ${d.nombre}`} disabled={abriendo === `${d.tipo}-${d.id}`} onClick={() => abrir(d)}>
                            {abriendo === `${d.tipo}-${d.id}` ? 'Abriendo…' : 'Abrir'}
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
