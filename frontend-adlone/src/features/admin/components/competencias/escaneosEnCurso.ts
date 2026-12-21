import { useEffect, useSyncExternalStore } from 'react';
import { competenciaFlujoService, type CargaEnCurso } from '../../services/competenciaFlujo.service';

// Cargas de PDF escaneado abiertas por el usuario. Se siguen aunque la ventana esté cerrada: mientras alguna se esté
// leyendo se consulta el servidor cada 2 s; las demás quedan a la espera de que se revisen o se descarten.
const INTERVALO_MS = 2000;

let lista: CargaEnCurso[] = [];
const oyentes = new Set<() => void>();
let temporizador: ReturnType<typeof setTimeout> | undefined;
let pidiendo: Promise<CargaEnCurso[]> | null = null;

const emitir = () => oyentes.forEach((o) => o());

const programar = () => {
    clearTimeout(temporizador);
    if (oyentes.size > 0 && lista.some((c) => c.estado === 'LEYENDO')) temporizador = setTimeout(() => { void refrescarEscaneos(); }, INTERVALO_MS);
};

/** Vuelve a pedir las cargas al servidor (también al iniciar una). Devuelve la lista nueva. */
export const refrescarEscaneos = (): Promise<CargaEnCurso[]> => {
    pidiendo ??= competenciaFlujoService.listarEscaneos()
        .then((r) => { lista = r; return r; })
        .catch(() => lista)
        .finally(() => { pidiendo = null; emitir(); programar(); });
    return pidiendo;
};

/** Saca una carga de la lista sin esperar al servidor (al guardarla o descartarla). */
export const quitarEscaneo = (token: string) => {
    lista = lista.filter((c) => c.token !== token);
    emitir();
    programar();
};

const suscribir = (oyente: () => void) => {
    oyentes.add(oyente);
    if (oyentes.size === 1) void refrescarEscaneos();
    return () => {
        oyentes.delete(oyente);
        if (oyentes.size === 0) clearTimeout(temporizador);
    };
};

/** Las cargas abiertas del usuario, al día. `activo`: false para no consultar (sin permiso). */
export const useEscaneosEnCurso = (activo = true): CargaEnCurso[] => {
    const valor = useSyncExternalStore(activo ? suscribir : suscribirNada, () => (activo ? lista : VACIA));
    // Al volver a la pestaña se pone al día (la lectura pudo terminar mientras tanto).
    useEffect(() => {
        if (!activo) return;
        const alVolver = () => { if (document.visibilityState === 'visible') void refrescarEscaneos(); };
        document.addEventListener('visibilitychange', alVolver);
        return () => document.removeEventListener('visibilitychange', alVolver);
    }, [activo]);
    return valor;
};

// ── Aviso global: abrir la carga desde cualquier sección y ocultarlo mientras la ventana de competencias está abierta ──
type PedidoAbrir = { id_muestreador: number; nombre_muestreador: string };
let pedido: PedidoAbrir | null = null;
let ventanaAbierta = false;
const oyentesUi = new Set<() => void>();
const emitirUi = () => oyentesUi.forEach((o) => o());
const suscribirUi = (o: () => void) => { oyentesUi.add(o); return () => { oyentesUi.delete(o); }; };

/** Pide abrir las competencias de ese muestreador con la carga a la vista (lo atiende la página de Muestreadores). */
export const pedirAbrirEscaneo = (p: PedidoAbrir) => { pedido = p; emitirUi(); };
/** Toma el pedido pendiente (y lo borra). */
export const tomarPedidoEscaneo = (): PedidoAbrir | null => { const p = pedido; pedido = null; if (p) emitirUi(); return p; };
export const usePedidoEscaneo = () => useSyncExternalStore(suscribirUi, () => pedido);

export const setVentanaCompetenciasAbierta = (abierta: boolean) => { if (ventanaAbierta !== abierta) { ventanaAbierta = abierta; emitirUi(); } };
export const useVentanaCompetenciasAbierta = () => useSyncExternalStore(suscribirUi, () => ventanaAbierta);

export const textoAvance =(c: Pick<CargaEnCurso, 'leidas' | 'total'>) =>
    c.total > 0 ? `Hoja ${Math.min(c.leidas + 1, c.total)} de ${c.total}` : 'Preparando las hojas…';

const VACIA: CargaEnCurso[] = [];
const suscribirNada = () => () => {};
