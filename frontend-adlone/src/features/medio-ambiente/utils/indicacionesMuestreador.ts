// «Observación para el muestreador»: una para toda la visita y, si hace falta, una distinta en algún punto. Se guarda por ficha (punto).

export const LARGO_INDICACION = 500;

export interface Indicaciones {
    general: string;
    /** Puntos que no usan la general (texto propio, o '' = sin observación). */
    propias: Record<string, string>;
}

export const sinIndicaciones = (): Indicaciones => ({ general: '', propias: {} });

/** Lo que se guarda en ese punto. */
export const indicacionDe = (v: Indicaciones, id: string | number): string => (v.propias[String(id)] ?? v.general).trim();

/** Caracteres que puede sumar un área bajo lo ya escrito (el servidor antepone «Área: » en una línea aparte). */
export const espacioParaSumar = (actual: string, area: string): number =>
    Math.max(0, LARGO_INDICACION - (actual.trim() ? actual.trim().length + 1 : 0) - area.length - 2);

/** Reconstruye la general y las propias a partir de lo guardado en cada punto: la más repetida pasa a ser la general. */
export const desdeGuardadas = (porId: Record<string, string | null | undefined>): Indicaciones => {
    const textos = Object.entries(porId).map(([id, t]) => [id, String(t ?? '').trim()] as const);
    const veces = new Map<string, number>();
    textos.forEach(([, t]) => { if (t) veces.set(t, (veces.get(t) || 0) + 1); });
    const general = [...veces.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    return { general, propias: Object.fromEntries(textos.filter(([, t]) => t !== general)) };
};
