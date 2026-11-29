// Detalle del correo «Muestreo completado»: qué puntos de la visita se hicieron, cuándo y quién; los cancelados con su motivo.

const texto = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const fechaHora = (fecha, hora) => (!texto(fecha) || texto(fecha).endsWith('1900') ? '' : [texto(fecha), texto(hora)].filter(Boolean).join(' '));
const distintos = (lista) => [...new Set(lista.filter(Boolean))].join(', ');

/**
 * `filas`: agenda de las fichas de la visita (o de la ficha sola). Solo entran las del mismo número de servicio.
 * Devuelve `{ puntos, hechos, MUESTREADOR, OBSERVADOR, SUPERVISOR }`.
 */
export const detalleDeVisitaCompletada = (filas, numeroServicio) => {
    const delServicio = (filas || [])
        .filter((f) => texto(f.frecuencia_correlativo).split('-')[1] === String(numeroServicio))
        .sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0) || Number(a.ficha) - Number(b.ficha));
    const puntos = delServicio.map((f, i) => {
        const cancelado = /cancel|anul|suspend/i.test(texto(f.estado_caso));
        const inicio = fechaHora(f.fecha_inicio, f.hora_inicio);
        const termino = fechaHora(f.fecha_termino, f.hora_termino);
        const cuando = cancelado ? '' : inicio && termino && inicio !== termino ? `Inicio ${inicio}, término ${termino}` : inicio || termino;
        return {
            orden: i + 1, ficha: f.ficha, nombre: texto(f.punto) || `Punto ${i + 1}`, cancelado, motivo: cancelado ? texto(f.motivo_cancelacion) : '',
            cuando, muestreador: cancelado ? '' : texto(f.muestreador),
        };
    });
    const hechas = delServicio.filter((_, i) => !puntos[i].cancelado);
    return {
        puntos,
        hechos: hechas.length,
        MUESTREADOR: distintos(puntos.map((p) => p.muestreador)),
        OBSERVADOR: distintos(hechas.map((f) => (texto(f.observador) ? texto(f.observador) + (texto(f.cargo_observador) ? ` (${texto(f.cargo_observador)})` : '') : ''))),
        SUPERVISOR: distintos(hechas.map((f) => texto(f.supervisor))),
    };
};
