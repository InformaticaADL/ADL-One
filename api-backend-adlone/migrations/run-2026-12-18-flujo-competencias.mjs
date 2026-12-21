// Ejecutar con: node migrations/run-2026-12-18-flujo-competencias.mjs
// (desde C:\Users\vremolcoy\Desktop\ADL ONE\api-backend-adlone)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mssql from 'mssql';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const config = {
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER || 'localhost',
    port: parseInt(process.env.DB_PORT) || 1433,
    database: 'PruebasInformatica', // Siempre PruebasInformatica, no DB_DATABASE
    options: {
        encrypt: process.env.DB_ENCRYPT !== 'false',
        trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE === 'true',
        enableArithAbort: true,
    },
};

async function main() {
    const sql = fs.readFileSync(
        path.join(__dirname, '2026-12-18-flujo-competencias.sql'),
        'utf8'
    );
    const pool = await mssql.connect(config);
    console.log('Conectado a PruebasInformatica');
    // Separado por GO: el ALTER que agrega columnas va en su propio lote antes del índice que las usa.
    for (const lote of sql.split(/^s*GOs*$/m).map((x) => x.trim()).filter(Boolean)) await pool.request().query(lote);
    console.log('Migración aplicada: flujo de documentos por competencia');
    await pool.close();
    process.exit(0);
}

main().catch((e) => {
    console.error('Error en migración:', e.message);
    process.exit(1);
});
