// Para que ningún aviso quede en «Error al guardar» sin más: se anota por qué falló la última consulta y el aviso de error lo agrega.
import type { AxiosInstance } from 'axios';

const VIGENCIA_MS = 500; // el aviso se muestra en el mismo instante en que falla la consulta
let ultimo: { texto: string; momento: number } | null = null;

/** El motivo de un error de red o del servidor, en palabras para la persona; null si no hay nada útil que decir. */
export const describirError = (error: any): string | null => {
    const respuesta = error?.response;
    if (!respuesta) {
        if (!error?.request) return null;
        return error.code === 'ECONNABORTED' ? 'El servidor tardó demasiado en responder. Inténtalo de nuevo.' : 'No hay conexión con el servidor. Revisa tu red e inténtalo de nuevo.';
    }
    const { status, data } = respuesta;
    const delServidor = [data?.message, data?.error].find((t) => typeof t === 'string' && t.trim());
    if (status === 401) return null; // la sesión la maneja AuthContext
    if (status === 413) return 'El archivo es demasiado grande.';
    if (status === 403) return delServidor || 'No tienes permiso para hacer esto.';
    if (status === 429) return delServidor || 'Demasiados intentos seguidos. Espera un momento.';
    if (status >= 400 && status < 500) return delServidor || null;
    return null;
};

export const registrarError = (error: any) => {
    if (error?.code === 'ERR_CANCELED') return;
    const texto = describirError(error);
    ultimo = texto ? { texto, momento: Date.now() } : null;
};

/** El aviso con el motivo agregado, si acaba de fallar una consulta y el texto no lo dice ya. */
export const conDetalle = (mensaje: string, ahora = Date.now()): string => {
    if (!ultimo || ahora - ultimo.momento > VIGENCIA_MS) return mensaje;
    const { texto } = ultimo;
    ultimo = null;
    const limpio = (t: string) => t.toLowerCase().replace(/[\s.:!]+$/, '');
    if (limpio(mensaje).includes(limpio(texto))) return mensaje;
    return `${mensaje.replace(/[\s.:]+$/, '')}. ${texto}`;
};

export const escucharErrores = (cliente: Pick<AxiosInstance, 'interceptors'>) => {
    cliente.interceptors.response.use((r) => r, (error) => { registrarError(error); return Promise.reject(error); });
};
