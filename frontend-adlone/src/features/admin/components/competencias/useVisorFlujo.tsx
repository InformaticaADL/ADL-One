import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DocumentoViewerModal, type DocumentoVisor } from '../DocumentoViewerModal';
import { useToast } from '../../../../contexts/ToastContext';
import {
    competenciaFlujoService, formatFechaISO, mensajeDeError, rutaParaVisor, type DocumentoFlujo,
} from '../../services/competenciaFlujo.service';

// Los archivos del flujo son privados: se piden con el token y se muestran
// desde un object URL. Las urls se guardan por documento y se liberan al desmontar.
export const useVisorFlujo = () => {
    const { showToast } = useToast();
    const urls = useRef<Map<number, string>>(new Map());
    const [visor, setVisor] = useState<{ docs: DocumentoVisor[]; indice: number; subtitulo: string } | null>(null);
    const [cargando, setCargando] = useState(false);

    useEffect(() => {
        const mapa = urls.current;
        return () => { mapa.forEach((u) => URL.revokeObjectURL(u)); mapa.clear(); };
    }, []);

    const urlDe = useCallback(async (d: DocumentoFlujo) => {
        const previa = urls.current.get(d.id_documento);
        if (previa) return previa;
        const blob = await competenciaFlujoService.obtenerArchivo(d.id_documento);
        const url = URL.createObjectURL(blob);
        urls.current.set(d.id_documento, url);
        return url;
    }, []);

    const abrir = useCallback(async (docs: DocumentoFlujo[], indice: number, subtitulo: string) => {
        setCargando(true);
        try {
            const visibles = await Promise.all(docs.map(async (d): Promise<DocumentoVisor> => ({
                id: d.id_documento,
                nombre: d.nombre_documento,
                url: await urlDe(d),
                ruta: rutaParaVisor(d),
                fecha: formatFechaISO(d.fecha_documento),
            })));
            setVisor({ docs: visibles, indice, subtitulo });
        } catch (err) {
            showToast({ type: 'error', message: await mensajeDeError(err, 'No se pudo abrir el documento') });
        } finally {
            setCargando(false);
        }
    }, [urlDe, showToast]);

    // Visor de imágenes sueltas ya descargadas (hojas de un escaneo).
    const abrirUrls = useCallback((docs: DocumentoVisor[], indice: number, subtitulo: string) => setVisor({ docs, indice, subtitulo }), []);

    const nodo = (
        <DocumentoViewerModal
            documentos={visor?.docs ?? []}
            indice={visor?.indice ?? null}
            onIndiceChange={(i) => setVisor((prev) => (prev && i !== null ? { ...prev, indice: i } : null))}
            subtitulo={visor?.subtitulo}
        />
    );

    return { abrir, abrirUrls, cargando, nodo: nodo as React.ReactNode };
};
