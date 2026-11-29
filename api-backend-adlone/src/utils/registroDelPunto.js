// «Informe completo» y «Ciclo finalizado» se envían por cada ficha: su asunto debe nombrar ese punto y no la visita completa.

/** El contexto de la notificación, hablando de la ficha y su punto: ««Centro» · Punto (ficha #1106)». */
export const comoAvisoDePunto = (contexto, punto) => {
    const nombrePunto = String(punto || '').trim();
    const centro = String(contexto?.FUENTE_EMISORA || '').trim();
    const partes = [centro && !/^(no aplica|desconocido)$/i.test(centro) ? `«${centro}»` : '', nombrePunto].filter(Boolean).join(' · ');
    return {
        ...contexto,
        TIPO_REGISTRO: 'Ficha',
        TIPO_REGISTRO_MIN: 'ficha',
        REGISTRO: partes ? `${partes} (ficha #${contexto.ID_FICHA})` : `#${contexto.ID_FICHA}`,
        PUNTO_FICHA: nombrePunto,
        LISTA_PUNTOS_VISITA: '',
    };
};
