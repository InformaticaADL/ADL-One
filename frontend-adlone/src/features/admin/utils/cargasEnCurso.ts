// Cargas por código que se están leyendo en el servidor, recordadas en el navegador. Lo que se guarda es solo el token y el
// proceso: el archivo ya está en el servidor (localStorage no admite PDFs de decenas de MB). Así, si se cierra la ventana,
// al volver se sigue el avance. Puede haber una carga por proceso; varios procesos pueden cargarse a la vez.

export interface CargaGuardada {
    idContratacion: number;
    token: string;
    nombre: string;
    iniciada: string;
    /** Ya se avisó que la lectura terminó y espera revisión (para no repetir el aviso). */
    avisadaRevision?: boolean;
}

const CLAVE = 'adl.cargasEnCurso';
const EVENTO = 'adl:cargas-cambio';

const leer = (): CargaGuardada[] => {
    try {
        const v = JSON.parse(localStorage.getItem(CLAVE) ?? '[]');
        return Array.isArray(v) ? v : [];
    } catch {
        return [];
    }
};

const escribir = (lista: CargaGuardada[]) => {
    try {
        localStorage.setItem(CLAVE, JSON.stringify(lista));
    } catch {
        // Sin almacenamiento (navegador privado o bloqueado): la carga sigue en el servidor; solo no se recuerda aquí.
    }
    window.dispatchEvent(new Event(EVENTO));
};

export const cargasEnCurso = {
    todas: (): CargaGuardada[] => leer(),
    de: (idContratacion: number): CargaGuardada | null => leer().find((c) => c.idContratacion === idContratacion) ?? null,
    guardar: (carga: CargaGuardada) => escribir([...leer().filter((c) => c.idContratacion !== carga.idContratacion), carga]),
    quitar: (idContratacion: number) => escribir(leer().filter((c) => c.idContratacion !== idContratacion)),
    /** Avisa cuando cambian las cargas (en esta pestaña o en otra). Devuelve la función para dejar de avisar. */
    suscribir: (avisar: () => void) => {
        window.addEventListener(EVENTO, avisar);
        window.addEventListener('storage', avisar);
        return () => {
            window.removeEventListener(EVENTO, avisar);
            window.removeEventListener('storage', avisar);
        };
    },
};
