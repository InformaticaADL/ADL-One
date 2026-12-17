import React, { useEffect, useRef, useState } from 'react';
import { contratacionesService as api, type EstadoCarga } from '../../services/contrataciones.service';
import { cargasEnCurso, type CargaGuardada } from '../../utils/cargasEnCurso';
import { cn } from '@/lib/utils';

// Avance de la carga por código de un proceso que sigue en el servidor (aunque se haya cerrado la ventana). Se muestra
// en la ficha del proceso y en su tarjeta de la lista. Pregunta el estado cada 1,5 s hasta que termina.

interface Props {
    idContratacion: number;
    /** Versión chica para la tarjeta de la lista. */
    compacta?: boolean;
    /** La carga terminó (o se perdió): recargar lo que muestra la pantalla. */
    onTermina?: () => void;
    /** Abrir el diálogo de carga para ver el detalle. */
    onAbrir?: () => void;
    /** La lectura terminó y espera revisión: se llama una vez (para abrir la revisión al entrar a la ficha). */
    onRevision?: () => void;
}

export const CargaEnCurso: React.FC<Props> = ({ idContratacion, compacta = false, onTermina, onAbrir, onRevision }) => {
    const [guardada, setGuardada] = useState<CargaGuardada | null>(() => cargasEnCurso.de(idContratacion));
    const [estado, setEstado] = useState<EstadoCarga | null>(null);

    useEffect(() => cargasEnCurso.suscribir(() => setGuardada(cargasEnCurso.de(idContratacion))), [idContratacion]);

    const token = guardada?.token ?? null;
    // Para llamar onRevision una sola vez por carga, con la versión más reciente de la función.
    const revisionAvisada = useRef<string | null>(null);
    const onRevisionRef = useRef(onRevision);
    useEffect(() => { onRevisionRef.current = onRevision; }, [onRevision]);
    useEffect(() => {
        if (!token) return undefined;
        let vigente = true;
        let espera: ReturnType<typeof setTimeout> | undefined;
        const mirar = async () => {
            try {
                const e = await api.estadoCarga(idContratacion, token);
                if (!vigente) return;
                setEstado(e);
                // Lista para revisar: se avisa una vez a la pantalla (abre la revisión).
                if (e.estado === 'REVISION' && revisionAvisada.current !== token) {
                    revisionAvisada.current = token;
                    onRevisionRef.current?.();
                }
                // Terminada: el aviso general (AvisoCargasTerminadas) la quita y avisa; aquí solo se deja de preguntar.
                if (e.estado === 'LISTO' || e.estado === 'ERROR') return;
            } catch (err) {
                if (!vigente) return;
                // 404: el aviso general la da por perdida. Otros fallos: se vuelve a intentar.
                if ((err as { response?: { status?: number } })?.response?.status === 404) return;
            }
            espera = setTimeout(mirar, 1500);
        };
        mirar();
        return () => { vigente = false; if (espera) clearTimeout(espera); };
    }, [token, idContratacion]);

    // Cuando el aviso general da por terminada esta carga, la pantalla que la muestra se actualiza.
    useEffect(() => {
        const alTerminar = (ev: Event) => { if ((ev as CustomEvent<number>).detail === idContratacion) onTermina?.(); };
        window.addEventListener('adl:carga-terminada', alTerminar);
        return () => window.removeEventListener('adl:carga-terminada', alTerminar);
    }, [idContratacion, onTermina]);

    if (!guardada) return null;

    const total = estado?.total ?? 0;
    const revision = estado?.estado === 'REVISION';
    const leidas = estado?.leidas ?? 0;
    const guardando = estado?.estado === 'GUARDANDO';
    const porcentaje = guardando || revision ? 100 : total ? Math.round((leidas / total) * 100) : 0;
    const texto = !estado ? 'Iniciando la lectura…'
        : revision ? 'Esperando su revisión del reparto'
        : guardando ? 'Guardando los formularios…'
            : total ? `Leyendo hoja ${Math.min(leidas + 1, total)} de ${total}…` : 'Preparando las hojas…';
    const sinTotal = !guardando && !revision && !total;

    return (
        <span role="status" aria-live="polite"
            className={cn('flex flex-col gap-1.5 rounded-lg border border-primary/30 bg-primary/5', compacta ? 'px-2 py-1.5' : 'px-3 py-2')}>
            <span className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate font-medium">Carga en proceso · {texto}</span>
                {onAbrir && (
                    <button type="button" onClick={onAbrir} className="shrink-0 text-primary underline underline-offset-2">Ver</button>
                )}
            </span>
            <span className="relative block h-1.5 overflow-hidden rounded-full bg-muted">
                {sinTotal
                    ? <span className="barra-indeterminada absolute inset-y-0 left-0 w-1/3 rounded-full bg-primary" />
                    : <span className="relative block h-full overflow-hidden rounded-full bg-primary transition-all duration-500" style={{ width: `${porcentaje}%` }}>
                        <span className="barra-indeterminada absolute inset-y-0 left-0 w-1/3 rounded-full bg-white/30" />
                    </span>}
            </span>
        </span>
    );
};

export default CargaEnCurso;
