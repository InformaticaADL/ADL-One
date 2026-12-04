import { useEffect, useState } from 'react';
import apiClient from '../../../config/axios.config';

// Sedes que se ofrecen en los filtros. Quien tiene un alcance de equipos (rol «Muestreador Sede») solo ve las sedes
// de sus equipos (p. ej. solo VI en Villarrica); el resto, la lista completa de siempre. El backend igual limita los
// datos: esto solo evita botones de sedes que no le corresponden.

interface Alcance { restringido: boolean; sedes: string[] }
let pedido: Promise<Alcance> | null = null;
let deSesion: unknown = null;
const cargar = () => {
    // Se guarda por sesión: si entra otro usuario en la misma pestaña, se vuelve a pedir.
    let sesion: string | null = null;
    try { sesion = localStorage.getItem('token') || sessionStorage.getItem('token'); } catch { /* sin almacenamiento */ }
    if (sesion !== deSesion) { pedido = null; deSesion = sesion; }
    if (!pedido) {
        pedido = apiClient.get('/api/admin/equipos/mi-alcance')
            .then((r) => (r.data?.data as Alcance) ?? { restringido: false, sedes: [] })
            .catch(() => { pedido = null; return { restringido: false, sedes: [] }; });
    }
    return pedido;
};
/** Al cerrar sesión o cambiar de usuario, que se vuelva a pedir. */
export const olvidarSedesAlcance = () => { pedido = null; };

/**
 * Opciones de sede para los botones: ['', ...sedes] ('' = Todas). Con alcance, solo sus sedes y, si es una sola,
 * sin «Todas». `unica` es la sede a dejar elegida cuando solo hay una.
 */
export function useSedesAlcance(todas: string[]) {
    const [alcance, setAlcance] = useState<Alcance | null>(null);
    useEffect(() => {
        let vivo = true;
        cargar().then((a) => { if (vivo) setAlcance(a); });
        return () => { vivo = false; };
    }, []);
    if (!alcance?.restringido) return { opciones: ['', ...todas], unica: null as string | null, restringido: false };
    const sedes = alcance.sedes;
    return { opciones: sedes.length > 1 ? ['', ...sedes] : sedes, unica: sedes.length === 1 ? sedes[0] : null, restringido: true };
}
