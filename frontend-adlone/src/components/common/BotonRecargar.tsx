import React, { useEffect, useRef, useState } from 'react';
import { IconCheck, IconRefresh } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Botón «Actualizar» de una sección: vuelve a pedir sus datos al servidor sin recargar la página completa
// (no se pierden filtros, búsqueda ni lo que esté abierto). Para que se note que recargó, aunque el servidor responda al
// instante: el ícono gira al menos GIRO_MINIMO_MS y al terminar muestra un visto verde («Actualizado») por un momento.
// No deja apretarlo dos veces. Si la recarga falla, vuelve a su estado normal sin el visto (el aviso lo da la sección).

const GIRO_MINIMO_MS = 700;
const LISTO_MS = 1400;

interface Props {
    /** Vuelve a cargar los datos de la sección. */
    onRecargar: () => unknown | Promise<unknown>;
    /** La sección ya está cargando por su cuenta (por ejemplo al entrar). */
    cargando?: boolean;
    /** Solo el ícono (para barras angostas). */
    soloIcono?: boolean;
    /** Texto del botón (por defecto «Actualizar»). */
    etiqueta?: string;
    variant?: 'outline' | 'ghost' | 'secondary';
    size?: 'default' | 'sm';
    className?: string;
    disabled?: boolean;
}

export const BotonRecargar: React.FC<Props> = ({ onRecargar, cargando = false, soloIcono = false, etiqueta = 'Actualizar', variant = 'outline', size = 'default', className, disabled }) => {
    const [propio, setPropio] = useState(false);
    const [listo, setListo] = useState(false);
    const montado = useRef(true);
    const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => { montado.current = false; clearTimeout(temporizador.current); }, []);
    const girando = cargando || propio;

    const recargar = async () => {
        if (girando) return;
        clearTimeout(temporizador.current);
        setListo(false);
        setPropio(true);
        const inicio = Date.now();
        let ok = true;
        try {
            await onRecargar();
        } catch {
            ok = false;
        } finally {
            // Que el giro alcance a verse aunque la respuesta sea inmediata.
            const falta = GIRO_MINIMO_MS - (Date.now() - inicio);
            if (falta > 0) await new Promise((r) => setTimeout(r, falta));
            if (montado.current) {
                setPropio(false);
                if (ok) {
                    setListo(true);
                    temporizador.current = setTimeout(() => { if (montado.current) setListo(false); }, LISTO_MS);
                }
            }
        }
    };

    const titulo = girando ? 'Actualizando…' : listo ? 'Actualizado' : 'Actualizar esta sección';
    return (
        <Button
            type="button"
            variant={variant}
            size={soloIcono ? 'icon' : size}
            onClick={recargar}
            disabled={girando || disabled}
            title={titulo}
            aria-label={titulo}
            aria-busy={girando}
            className={cn('shrink-0 transition-colors', listo && 'border-success/50 text-success', className)}
        >
            {listo
                ? <IconCheck size={16} className="animate-in zoom-in-50 fade-in duration-200" />
                : <IconRefresh size={16} className={cn(girando && 'animate-spin')} />}
            {!soloIcono && (girando ? 'Actualizando…' : listo ? 'Actualizado' : etiqueta)}
            <span className="sr-only" aria-live="polite">{listo ? 'Sección actualizada' : ''}</span>
        </Button>
    );
};

export default BotonRecargar;
