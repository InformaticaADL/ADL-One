import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import sql from 'mssql';
import logger from '../utils/logger.js';

const encrypt = (process.env.DB_SERNAPESCA_ENCRYPT ?? process.env.DB_ENCRYPT) !== 'false';
const trustServerCertificate =
  (process.env.DB_SERNAPESCA_TRUST_SERVER_CERTIFICATE ?? process.env.DB_TRUST_SERVER_CERTIFICATE) === 'true';
const rawDatabase = (process.env.DB_SERNAPESCA_DATABASE || 'ReporteSernapesca').trim();

// ============================================================================
// CANDADO ESTRICTO: SOLO SE PERMITE CONECTAR A LA BASE DE DATOS ReporteSernapesca
// ============================================================================
if (rawDatabase.toUpperCase() !== 'REPORTESERNAPESCA') {
  throw new Error(
    `[BLOQUEO DE SEGURIDAD] El pool de ReporteSernapesca solo puede conectarse a ReporteSernapesca; DB_SERNAPESCA_DATABASE="${rawDatabase}" no está permitido.`
  );
}

const configReporteSernapesca = {
  server: process.env.DB_SERNAPESCA_SERVER || process.env.DB_SERVER || 'localhost',
  port: parseInt(process.env.DB_SERNAPESCA_PORT || process.env.DB_PORT || '1433', 10),
  database: 'ReporteSernapesca',
  user: process.env.DB_SERNAPESCA_USER || process.env.DB_USER,
  password: process.env.DB_SERNAPESCA_PASSWORD || process.env.DB_PASSWORD,
  options: {
    encrypt,
    trustServerCertificate,
    enableArithAbort: true,
    useUTC: true,
  },
  pool: {
    max: 15,
    min: 1,
    idleTimeoutMillis: 60000,
    acquireTimeoutMillis: 30000,
    createTimeoutMillis: 30000,
  },
};

let poolSernapescaPromise = null;

export const getConnectionReporteSernapesca = async () => {
  if (!poolSernapescaPromise) {
    poolSernapescaPromise = new sql.ConnectionPool(configReporteSernapesca)
      .connect()
      .then(async (pool) => {
        const check = (await pool.request().query('SELECT DB_NAME() AS db, @@SERVERNAME AS srv')).recordset?.[0];
        if (String(check?.db || '').trim().toUpperCase() !== 'REPORTESERNAPESCA') {
          await pool.close();
          throw new Error(
            `[BLOQUEO DE SEGURIDAD] Conexión rechazada: la base activa "${check?.db}" en ${check?.srv} no es ReporteSernapesca.`
          );
        }
        logger.info(`✅ [ReporteSernapesca] Conectado exclusivamente a [${check.db}] en ${check.srv}`);
        return pool;
      })
      .catch((error) => {
        poolSernapescaPromise = null;
        logger.error(
          `❌ [ReporteSernapesca] Error al conectar a [${configReporteSernapesca.database}] en ${configReporteSernapesca.server}:`,
          error
        );
        throw error;
      });
  }
  return poolSernapescaPromise;
};

export const closeConnectionReporteSernapesca = async () => {
  if (poolSernapescaPromise) {
    const pool = await poolSernapescaPromise;
    await pool.close();
    poolSernapescaPromise = null;
  }
};

export default sql;
