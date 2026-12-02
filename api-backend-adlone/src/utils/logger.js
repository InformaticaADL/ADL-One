import winston from 'winston';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Define log format
const logFormat = winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
);

// Console format for development
const consoleFormat = winston.format.combine(
    winston.format.colorize(),
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
        let msg = `${timestamp} [${level}]: ${message}`;
        if (Object.keys(meta).length > 0) {
            msg += ` ${JSON.stringify(meta)}`;
        }
        return msg;
    })
);

// Create logger instance
const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: logFormat,
    defaultMeta: { service: 'adl-one-api' },
    transports: [
        // Write all logs to console
        new winston.transports.Console({
            format: consoleFormat,
        }),
        // Write all logs with level 'error' to error.log
        new winston.transports.File({
            filename: path.join(__dirname, '../../logs/error.log'),
            level: 'error',
            maxsize: 5242880, // 5MB
            maxFiles: 5,
        }),
        // Write all logs to combined.log
        new winston.transports.File({
            filename: path.join(__dirname, '../../logs/combined.log'),
            maxsize: 5242880, // 5MB
            maxFiles: 5,
        }),
    ],
});

// If not in production, log to console with more detail
if (process.env.NODE_ENV !== 'production') {
    logger.add(new winston.transports.Console({
        format: consoleFormat,
    }));
}

// Un problema con un archivo de log nunca debe botar el servidor. En Windows, si al rotar (5 MB) otro proceso
// todavía tiene abierto el archivo, éste queda "pendiente de borrar" y cada acceso da EPERM. Ese error llegaba como
// evento 'error' sin manejar y Node cerraba el proceso: PM2 lo reiniciaba y volvía a caer (2026-12-02, producción).
// Ahora se avisa una vez por la consola (que PM2 guarda en logs/adl-one-backend-error.log) y se deja de escribir en
// ese archivo hasta el próximo reinicio; el resto del log sigue por la consola y por los demás archivos.
export const desactivarArchivoDeLog = (transporte, err) => {
    if (transporte._desactivado) return;
    transporte._desactivado = true;
    // No se quita con logger.remove(): winston vuelve a agregar un transporte que da 'error' si no está en el logger.
    // Silenciado, winston no le pasa más registros y no vuelve a tocar el archivo.
    transporte.silent = true;
    console.error(`[logger] No se pudo escribir en ${transporte.filename || 'el archivo de log'} (${err?.code || err?.message || err}); se sigue registrando por consola.`);
};
for (const transporte of logger.transports) {
    if (transporte instanceof winston.transports.File) {
        transporte.on('error', (err) => desactivarArchivoDeLog(transporte, err));
    }
}
logger.on('error', (err) => console.error('[logger] Error del registro:', err?.code || err?.message || err));

export default logger;
