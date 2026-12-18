import React from 'react';
import { cn } from '@/lib/utils';

// Recarga de una sola sección, como si se recargara la página pero sin tocar el resto: mientras pide los datos, la
// sección se atenúa con una barra de progreso arriba (sigue a la vista, no queda en blanco); al llegar, sus filas
// vuelven a entrar con una animación corta para que se note que se actualizó. Filtros, búsqueda y lo abierto no se pierden.
//
//   const { recargando, version, recargar } = useRecargaSeccion(cargar);   // cargar() → true si leyó bien
//   <BotonRecargar onRecargar={recargar} />
//   <SeccionRecargable recargando={recargando}> … <TableBody key={version}> … </SeccionRecargable>

interface Props {
    recargando: boolean;
    className?: string;
    children: React.ReactNode;
}

export const SeccionRecargable: React.FC<Props> = ({ recargando, className, children }) => (
    <div className={cn('relative', className)} aria-busy={recargando}>
        {recargando && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden" role="progressbar" aria-label="Actualizando la sección">
                <div className="barra-indeterminada h-full w-1/3 bg-primary" />
            </div>
        )}
        <div className={cn('transition-opacity duration-200', recargando && 'pointer-events-none opacity-40')}>{children}</div>
    </div>
);

export default SeccionRecargable;
