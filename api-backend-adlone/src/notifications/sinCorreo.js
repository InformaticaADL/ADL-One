// Avisos que NUNCA salen por correo, aunque una regla o la configuración lo pidan: quedan en la campana de la web y en la app.
// Los mensajes del chat de una solicitud pueden ser muchos seguidos y cada uno mandaba un correo a todos los involucrados.
const SOLO_AVISO = new Set(['SOLICITUD_COMENTARIO_NUEVO']);

export const enviaCorreo = (codigoEvento) => !SOLO_AVISO.has(codigoEvento);
