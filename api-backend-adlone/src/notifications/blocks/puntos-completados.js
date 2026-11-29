const FONT = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

const escapar = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const linea = (t, color) => (t ? `<div style="font-size:12px; color:${color}; font-family:${FONT};">${t}</div>` : '');

// Tabla, no flexbox: Outlook de escritorio no entiende display:flex.
const filaPunto = (p, ultimo) => {
    const borde = ultimo ? '' : 'border-bottom:1px solid #f1f1ef;';
    return `
    <tr>
      <td valign="top" style="padding:9px 14px; ${borde}">
        <div style="font-size:13px; font-weight:600; color:#1f1f1f; font-family:${FONT};">${p.orden}. ${escapar(p.nombre)}</div>
        ${linea(p.cancelado ? escapar(p.motivo || 'Sin motivo registrado') : escapar(p.cuando), '#6b6a66')}
        ${linea(escapar(p.muestreador), '#6b6a66')}
      </td>
      <td width="110" valign="top" align="right" style="width:110px; padding:9px 14px; ${borde} font-family:${FONT};">
        <div style="font-size:12px; font-weight:600; color:${p.cancelado ? '#c0392b' : '#1e7e45'};">${p.cancelado ? 'Cancelado' : 'Realizado'}</div>
        ${linea(p.ficha ? `Ficha ${escapar(p.ficha)}` : '', '#9b9a97')}
      </td>
    </tr>`;
};

/** Bloque «Puntos» del correo de muestreo completado. '' si el contexto no trae puntos. */
export function renderPuntosCompletados(context) {
    const puntos = context.puntos;
    if (!Array.isArray(puntos) || puntos.length === 0) return '';
    const hechos = puntos.filter((p) => !p.cancelado).length;
    const titulo = hechos === puntos.length ? `Puntos realizados (${hechos})` : `Puntos: ${hechos} de ${puntos.length} realizados`;
    return `<div style="margin-bottom:18px;">
      <div style="font-size:11px; color:#9b9a97; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:8px; font-family:${FONT};">${titulo}</div>
      <div style="border:1px solid #ededec; border-radius:10px; overflow:hidden;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%;">${puntos.map((p, i) => filaPunto(p, i === puntos.length - 1)).join('')}</table>
      </div>
    </div>`;
}
