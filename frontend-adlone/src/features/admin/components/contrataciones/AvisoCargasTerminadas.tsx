import { useEffect } from 'react';
import { useToast } from '../../../../contexts/ToastContext';
import { contratacionesService as api } from '../../services/contrataciones.service';
import { cargasEnCurso, type CargaGuardada } from '../../utils/cargasEnCurso';

// Vigila las cargas por código que siguen en el servidor, desde cualquier pantalla. Cuando una termina muestra un aviso
// («Carga de … realizada») y avisa a las pantallas que la muestran para que se actualicen. Es el único que quita la carga
// de la lista de cargas en curso, así el aviso nunca se pierde. Se monta solo con sesión iniciada.

export const EVENTO_CARGA_TERMINADA = 'adl:carga-terminada';
const CADA_MS = 2000;

export const AvisoCargasTerminadas = () => {
    const { showToast } = useToast();

    useEffect(() => {
        let vivo = true;
        const seguidas = new Set<string>(); // tokens que ya se están vigilando

        const terminar = (c: CargaGuardada, type: 'success' | 'error' | 'warning', message: string) => {
            seguidas.delete(c.token);
            cargasEnCurso.quitar(c.idContratacion);
            window.dispatchEvent(new CustomEvent(EVENTO_CARGA_TERMINADA, { detail: c.idContratacion }));
            showToast({ type, message, duration: 8000 });
        };

        const seguir = async (c: CargaGuardada) => {
            try {
                const e = await api.estadoCarga(c.idContratacion, c.token);
                if (!vivo) return;
                if (e.estado === 'LISTO') return terminar(c, 'success', `Carga de ${c.nombre} realizada`);
                // Lectura terminada: espera que la persona revise y vincule las hojas. Se avisa una sola vez.
                if (e.estado === 'REVISION' && !c.avisadaRevision) {
                    c.avisadaRevision = true;
                    cargasEnCurso.guardar({ ...c, avisadaRevision: true });
                    showToast({ type: 'info', message: `Lectura de ${c.nombre} terminada: entre a su ficha para revisar y vincular las hojas`, duration: 10000 });
                }
                if (e.estado === 'ERROR') return terminar(c, 'error', `La carga de ${c.nombre} terminó con error: ${e.mensaje ?? 'revise el proceso'}`);
            } catch (err) {
                if (!vivo) return;
                // 404: el servidor ya no tiene la carga (se reinició o venció). Otros fallos: se vuelve a intentar.
                if ((err as { response?: { status?: number } })?.response?.status === 404) {
                    return terminar(c, 'warning', `Se perdió la carga de ${c.nombre}: vuelva a subir sus documentos.`);
                }
            }
            if (vivo) setTimeout(() => seguir(c), CADA_MS);
        };

        const vigilar = () => {
            for (const c of cargasEnCurso.todas()) {
                if (seguidas.has(c.token)) continue;
                seguidas.add(c.token);
                seguir(c);
            }
        };

        vigilar();
        const dejarDeAvisar = cargasEnCurso.suscribir(vigilar);
        return () => { vivo = false; dejarDeAvisar(); };
    }, [showToast]);

    return null;
};

export default AvisoCargasTerminadas;
