import React, { useEffect, useState } from 'react';
import { IconFileText, IconAlertTriangle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import apiClient from '../../../config/axios.config';

// «Ver formato de ficha»: el formulario en blanco, con el encabezado vigente de Revisión documental, sólo para
// revisar cómo es. No guarda ni crea nada. Si la página usa varios formularios, se elige cuál mirar.

/** Formularios que la aplicación sabe generar en blanco (ver FORMULARIO_EN_BLANCO en revisionDocumental.service.js). */
const NOMBRE_FORMATO: Record<string, string> = {
    'OI-FoGe-22': 'Ficha Técnica de Equipos',
    'OI-FoGe-24': 'Historial de equipo',
    'OI-FoGe-30': 'Verificación Intermedia Sonda Caudal',
    'OI-FoGe-36': 'Ficha Entrega de Equipo',
    'OI-FoGe-39': 'Verificación Intermedia de Temperatura',
    'OI-FoGe-42': 'Recepción, Puesta en Marcha y Verificación de Equipo',
    'OI-FoGe-02': 'Acción Correctiva',
    'OI-FoGe-06': 'Listado de Quejas y Apelaciones',
    'OI-FoGe-07': 'Programa Anual de Auditorías Internas',
    'OI-FoGe-08': 'Plan de Auditoría Interna',
    'OI-FoGe-09': 'Hallazgos de Auditoría',
    'OI-FoGe-10': 'Reunión Inicial y Final Auditoría Interna',
    'OI-FoGe-11': 'Informe de Auditorías Internas',
    'OI-FoGe-26': 'Verificación intermedia de equipo pH, oxígeno y cloro',
    'OI-FoMa-03': 'Lista de Verificación Muestreador Automático',
    'OI-FoMa-19': 'Lista de Verificación Materiales y equipos de muestreo',
};

interface Props {
    /** Códigos de los formularios que usa la página; si son varios, en el diálogo se elige cuál mirar. */
    codigos: string[];
    className?: string;
}

export const BotonFormatoFicha: React.FC<Props> = ({ codigos, className }) => {
    const formatos = codigos.filter((c) => NOMBRE_FORMATO[c]).map((c) => ({ codigo: c, nombre: NOMBRE_FORMATO[c] }));
    const [abierto, setAbierto] = useState(false);
    const [codigo, setCodigo] = useState(formatos[0]?.codigo || '');
    const [url, setUrl] = useState<string | null>(null);
    const [cargando, setCargando] = useState(false);
    const [falla, setFalla] = useState(false);

    // Se libera la URL anterior cada vez que cambia, y la última al desmontar.
    useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

    const cargar = async (cod: string) => {
        setCodigo(cod);
        setCargando(true);
        setFalla(false);
        try {
            const r = await apiClient.get(`/api/revision-documental/formato/${encodeURIComponent(cod)}`, { responseType: 'blob' });
            setUrl(URL.createObjectURL(r.data as Blob));
        } catch {
            setUrl(null);
            setFalla(true);
        } finally {
            setCargando(false);
        }
    };

    if (!formatos.length) return null;
    const actual = formatos.find((f) => f.codigo === codigo) || formatos[0];

    return (
        <>
            <Button size="sm" variant="outline" className={className} onClick={() => { setAbierto(true); cargar(codigo); }}>
                <IconFileText size={14} /> Ver formato de ficha
            </Button>
            <Dialog open={abierto} onOpenChange={setAbierto}>
                <DialogContent className="flex h-[90vh] max-w-5xl flex-col gap-3">
                    <DialogHeader>
                        <DialogTitle>Formato de ficha · {actual.codigo}</DialogTitle>
                        <DialogDescription>
                            {actual.nombre}. Formulario en blanco, sólo para revisar el formato; no se guarda nada.
                        </DialogDescription>
                    </DialogHeader>
                    {formatos.length > 1 && (
                        <div className="flex flex-wrap gap-1">
                            {formatos.map((f) => (
                                <button
                                    key={f.codigo}
                                    type="button"
                                    onClick={() => cargar(f.codigo)}
                                    title={f.nombre}
                                    className={cn('rounded-md border px-2 py-1 text-xs transition-colors',
                                        f.codigo === codigo ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-border hover:bg-muted')}
                                >
                                    {f.codigo}
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-muted/30">
                        {cargando && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Generando formato…</p>}
                        {falla && !cargando && (
                            <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-destructive">
                                <IconAlertTriangle size={16} /> No se pudo generar el formato.
                            </p>
                        )}
                        {url && !cargando && <iframe title={`Formato ${actual.codigo}`} src={url} className="h-full w-full" />}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
};

export default BotonFormatoFicha;
