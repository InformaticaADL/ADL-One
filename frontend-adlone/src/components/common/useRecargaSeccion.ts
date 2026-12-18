import { useCallback, useState } from 'react';

// Recarga de una sola sección (ver SeccionRecargable.tsx): estado de la recarga y cómo animar sus filas al llegar.

// El servidor suele responder en décimas de segundo: sin un mínimo, el atenuado y la animación pasan tan rápido que no se
// ven y parece que el botón no hizo nada. Dura al menos lo mismo que el giro del botón (BotonRecargar, 700 ms).
const MINIMO_MS = 700;

/** `cargar` devuelve true si leyó los datos; si devuelve false, el botón no muestra «Actualizado». */
export const useRecargaSeccion = (cargar: () => Promise<boolean>) => {
    const [recargando, setRecargando] = useState(false);
    // Cambia en cada recarga correcta: como `key` de la lista, hace que sus filas vuelvan a entrar animadas.
    const [version, setVersion] = useState(0);
    const recargar = useCallback(async () => {
        setRecargando(true);
        const inicio = Date.now();
        let ok = false;
        try {
            ok = await cargar();
        } finally {
            const falta = MINIMO_MS - (Date.now() - inicio);
            if (falta > 0) await new Promise((r) => setTimeout(r, falta));
            setRecargando(false);
            // Al quitar el atenuado, las filas vuelven a entrar animadas (solo si leyó bien).
            if (ok) setVersion((v) => v + 1);
        }
        if (!ok) throw new Error('No se pudo recargar la sección');
    }, [cargar]);
    return { recargando, version, recargar };
};

/** Clases y estilo de una fila para que entre animada, escalonada según su posición (solo si el usuario no pidió menos movimiento). */
export const filaAnimada = (indice: number) => ({
    className: 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-500 motion-safe:ease-out',
    style: { animationDelay: `${Math.min(indice, 12) * 40}ms`, animationFillMode: 'both' as const },
});
