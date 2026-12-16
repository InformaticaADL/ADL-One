// Qué falta para enviar una solicitud de préstamo de equipo (lo usan el formulario y la página de nueva solicitud).

/** Lo que falta para enviar el préstamo, con el nombre que ve quien lo llena. Lo usa la página al intentar enviar. */
export const faltantesPrestamo = (d: Record<string, unknown> | null | undefined): string[] => {
    const faltan: string[] = [];
    if (!d?.id_equipo) faltan.push('equipo');
    if (!d?.id_muestreador_destino) faltan.push('muestreador que recibe');
    if (!d?.dias) faltan.push('días de préstamo (de 1 al máximo)');
    if (String(d?.motivo ?? '').trim().length < 15) faltan.push('motivo (mínimo 15 letras)');
    return faltan;
};
