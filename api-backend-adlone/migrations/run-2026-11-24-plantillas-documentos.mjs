// Reemplaza el HTML de las plantillas de documentos al cliente (cadena de custodia y FoMa) por el diseño común.
// Ejecutar con: node migrations/run-2026-11-24-plantillas-documentos.mjs   (desde api-backend-adlone). Se puede repetir.
// Respaldo de las plantillas anteriores: tablas-notificaciones.json (carpeta de respaldo del 2026-11-24).
import 'dotenv/config';
import sql from 'mssql';
import { getConnection } from '../src/config/database.js';
import { plantillaDocumentoCliente } from '../src/notifications/system-emails.js';

const pool = await getConnection();
for (const tipo of ['FOMA', 'CADENA']) {
    const p = plantillaDocumentoCliente(tipo);
    const r = await pool.request()
        .input('codigo', sql.VarChar(50), p.codigo)
        .input('asunto', sql.NVarChar(sql.MAX), p.asunto)
        .input('html', sql.NVarChar(sql.MAX), p.html)
        .query('UPDATE mae_evento_notificacion SET asunto_template = @asunto, cuerpo_template_html = @html WHERE codigo_evento = @codigo; SELECT @@ROWCOUNT n');
    console.log(`${p.codigo}: ${r.recordset[0].n} fila actualizada`);
}
process.exit(0);
