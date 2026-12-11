import React, { useState } from 'react';
import { IconRefresh } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Botón «Actualizar» de una sección: vuelve a pedir sus datos al servidor sin recargar la página completa
// (no se pierden filtros, búsqueda ni lo que esté abierto). Gira mientras carga y no deja apretarlo dos veces.

interface Props {
    /** Vuelve a cargar los datos de la sección. */
    onRecargar: () => unknown | Promise<unknown>;
    /** La sección ya está cargando por su cuenta (por ejemplo al entrar). */
    cargando?: boolean;
    /** Solo el ícono (para barras angostas). */
    soloIcono?: boolean;
    className?: string;
}

export const BotonRecargar: React.FC<Props> = ({ onRecargar, cargando = false, soloIcono = false, className }) => {
    const [propio, setPropio] = useState(false);
    const girando = cargando || propio;

    const recargar = async () => {
        if (girando) return;
        setPropio(true);
        try {
            await onRecargar();
        } finally {
            setPropio(false);
        }
    };

    return (
        <Button
            type="button"
            variant="outline"
            size={soloIcono ? 'icon' : 'default'}
            onClick={recargar}
            disabled={girando}
            title="Actualizar esta sección"
            aria-label="Actualizar esta sección"
            className={cn('shrink-0', className)}
        >
            <IconRefresh size={16} className={cn(girando && 'animate-spin')} />
            {!soloIcono && 'Actualizar'}
        </Button>
    );
};

export default BotonRecargar;
