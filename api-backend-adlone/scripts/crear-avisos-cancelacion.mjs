// Crea los avisos «cancelado en terreno» y «cancelación deshecha» con el mismo diseño del aviso de anulación. Idempotente: solo agrega.
// Uso (desde api-backend-adlone):   node scripts/crear-avisos-cancelacion.mjs
import 'dotenv/config';
import sql from 'mssql';
const { getConnection } = await import('../src/config/database.js');
const pool = await getConnection();

const fila = (etiqueta, valor) => `    <tr><td style="padding: 4px 0; font-size: 14px; color: #1e293b; font-family: Arial, sans-serif;"><strong>${etiqueta}:</strong> <span style="color: #475569;">${valor}</span></td></tr>`;
const cuerpo = (quien, cuando) => `<table width="100%" border="0" cellspacing="0" cellpadding="0" style="width: 100%; margin-bottom: 24px; font-family: Arial, sans-serif;">
${[['Empresa', '{EMPRESA}'], ['Centro', '{CENTRO}'], ['Programa', '{PROGRAMA}'], ['Fecha de muestreo', '{FECHA_MUESTREO}'], ['Puntos', '{PUNTOS}'],
    ['Ficha', '{FICHA}'], [quien, '{PERSONA}'], [cuando, '{MOMENTO}'], ['Motivo', '{MOTIVO}']].map(([e, v]) => fila(e, v)).join('\n')}
</table>

{BLOQUE_OBSERVACION|{ETIQUETA_OBSERVACION}}`;

const avisos = [
    ['AVISO_CANCELACION_TERRENO', 'Muestreo cancelado en terreno', 'Cancelado en terreno: {CANTIDAD}, {CENTRO}', cuerpo('Canceló', 'Fecha y hora')],
    ['AVISO_CANCELACION_DESHECHA', 'Cancelación en terreno deshecha', 'Cancelación deshecha: {CANTIDAD}, {CENTRO}', cuerpo('Deshizo', 'Fecha y hora')],
];
for (const [codigo, descripcion, asunto, html] of avisos) {
    const r = await pool.request()
        .input('c', sql.VarChar(50), codigo).input('d', sql.NVarChar(200), descripcion)
        .input('a', sql.NVarChar(300), asunto).input('h', sql.NVarChar(sql.MAX), html)
        .query(`IF NOT EXISTS (SELECT 1 FROM mae_evento_notificacion WHERE codigo_evento = @c)
                INSERT INTO mae_evento_notificacion (codigo_evento, descripcion, asunto_template, cuerpo_template_html, modulo, id_funcionalidad, es_transaccional, oculto_en_hub)
                SELECT @c, @d, @a, @h, modulo, id_funcionalidad, es_transaccional, oculto_en_hub FROM mae_evento_notificacion WHERE codigo_evento = 'AVISO_CANCELACION_NUEVA'`);
    console.log(codigo, r.rowsAffected[0] ? 'creado' : 'ya existía');
}
process.exit(0);
