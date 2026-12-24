/** Un punto que la visita ya tiene, tal como se edita en la tabla de puntos. */
export interface FilaPunto { id: number; punto: string; zona: string; utmNorte: string; utmEste: string; refGoogle: string }

export const sinCoordenadas = (zona: string) => !zona || /^\s*(no\s*aplica|n\/?a)\s*$/i.test(zona);
