import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import authService from '../services/auth.service.js';
import { authenticate } from '../middlewares/auth.middleware.js';
import { contextMiddleware } from '../middlewares/context.middleware.js';
import { resumenAlcance } from '../utils/alcanceEquipos.js';
import verificacionTemperaturaRoutes, { PERMISO_BASE } from './verificacionTemperatura.routes.js';
import { successResponse, errorResponse } from '../utils/response.js';
import logger from '../utils/logger.js';

// Verificación de Temperatura desde el celular (QR fijo impreso). Montada en /firma/temperatura: dentro de /firma/, que
// es lo que publica nginx, para que funcione desde cualquier red. La persona entra con su usuario y contraseña de
// ADL One (mismo inicio de sesión, con el bloqueo por intentos fallidos) y la página usa la MISMA API de verificaciones
// (/api/v → verificacionTemperatura.routes.js) con su token: mismos permisos, alcance por sede y reglas.
const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../public/temperatura-movil');

router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // Igual que la firma con el celular, sin «upgrade-insecure-requests» (la red local va por http).
    res.setHeader('Content-Security-Policy', [
        "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
        "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '));
    res.removeHeader('Cross-Origin-Opener-Policy');
    res.removeHeader('Origin-Agent-Cluster');
    res.removeHeader('Strict-Transport-Security');
    next();
});
// Se monta antes del express.json global: las firmas (imagen) caben en 2 MB.
router.use(express.json({ limit: '2mb' }));
router.use(contextMiddleware);

router.get('/', (req, res) => {
    // Sin la barra final, «app.js» se buscaría en /firma/: se redirige a /firma/temperatura/.
    const [ruta, query] = req.originalUrl.split('?');
    if (!ruta.endsWith('/')) return res.redirect(301, `${ruta}/${query ? `?${query}` : ''}`);
    return res.sendFile(path.join(DIR, 'index.html'));
});
router.get('/app.js', (req, res) => res.sendFile(path.join(DIR, 'app.js')));
router.get('/app.css', (req, res) => res.sendFile(path.join(DIR, 'app.css')));

// Inicio de sesión con el usuario de ADL One. Solo entra quien tiene acceso a Verificación de Temperatura.
router.post('/api/login', async (req, res) => {
    const usuario = String(req.body?.usuario || '').trim();
    const clave = String(req.body?.clave || '').trim();
    if (!usuario || !clave) return errorResponse(res, 'Ingrese su usuario y contraseña.', 400);
    try {
        const r = await authService.login(usuario, clave, false);
        if (!r) return errorResponse(res, 'Usuario o contraseña incorrectos.', 401);
        if (!(r.user.permissions || []).includes(PERMISO_BASE)) {
            return errorResponse(res, 'Su usuario no tiene acceso a Verificación de Temperatura.', 403);
        }
        return successResponse(res, { token: r.token, usuario: { nombre: r.user.name || r.user.username, usuario: r.user.username } }, 'Sesión iniciada');
    } catch (e) {
        if (e.code === 'USER_NOT_FOUND') return errorResponse(res, 'Usuario o contraseña incorrectos.', 401);
        if (e.code === 'BAD_PASSWORD') return errorResponse(res, e.message || 'Usuario o contraseña incorrectos.', 401);
        if (e.code === 'ACCOUNT_LOCKED') return errorResponse(res, e.message, e.statusCode || 423);
        if (e.message === 'Usuario deshabilitado') return errorResponse(res, 'Su usuario está deshabilitado.', 403);
        logger.error('[TemperaturaMovil] login:', e);
        return errorResponse(res, 'No se pudo iniciar sesión. Intente de nuevo.', 500);
    }
});

// Sedes que puede ver (perfiles de sede) y su muestreador.
router.get('/api/alcance', authenticate, async (req, res) => {
    try {
        return successResponse(res, await resumenAlcance(req.user.id_usuario || req.user.id));
    } catch (e) {
        logger.error('[TemperaturaMovil] alcance:', e);
        return errorResponse(res, 'No se pudo leer su alcance', 500);
    }
});

// La API de siempre (mismos permisos y reglas).
router.use('/api/v', verificacionTemperaturaRoutes);

export default router;
