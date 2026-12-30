import './config/env.js';
import express from 'express';
import jwt from 'jsonwebtoken';

import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { getConnection } from './config/database.js';
import logger from './utils/logger.js';
import { requestLogger } from './middlewares/logger.middleware.js';
import { contextMiddleware } from './middlewares/context.middleware.js';
import { auditMiddleware } from './middlewares/audit.middleware.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.middleware.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'http';
import { Server } from 'socket.io';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Import routes
import healthRoutes from './routes/health.routes.js';
import catalogosRoutes from './routes/catalogos.routes.js';
import analysisRoutes from './routes/analysis.routes.js';
import kpiAnalystRoutes from './routes/kpi-analyst.routes.js';
import fichaRoutes from './routes/ficha.routes.js';
import authRoutes from './routes/auth.routes.js';
import rbacRoutes from './routes/rbac.routes.js';
import adminRoutes from './routes/admin.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import uploadRoutes from './routes/upload.routes.js';
import ursRoutes from './routes/urs.routes.js';
import unsRoutes from './routes/notificacion.routes.js';
import userRoutes from './routes/user.routes.js';
import generalChatRoutes from './routes/general-chat.routes.js';
import menuRoutes from './routes/menu.routes.js';
import bulkFichaRoutes from './routes/bulk-ficha.routes.js';
import rutasPlanificadasRoutes from './routes/rutas-planificadas.routes.js';
import rutasEjecucionesRoutes from './routes/rutas-ejecuciones.routes.js';
import trackingRoutes from './routes/tracking.routes.js';
import facturacionRoutes from './routes/facturacion.routes.js';
import facturacionSaludRoutes from './routes/facturacion-salud.routes.js';
import revisionDuplicadosRoutes from './routes/revision-duplicados.routes.js';
import biologiaMolecularRoutes from './routes/biologia-molecular.routes.js';
import gerenciaTecnicaRoutes from './routes/gerencia-tecnica.routes.js';
import estadisticaRoutes from './routes/estadistica.routes.js';
import verificacionTemperaturaRoutes from './routes/verificacionTemperatura.routes.js';
import temperaturaMovilRoutes from './routes/temperaturaMovil.routes.js';
import equipoMovilRoutes from './routes/equipoMovil.routes.js';
import firmaRemotaRoutes from './routes/firmaRemota.routes.js';
import escaneoRemotoRoutes from './routes/escaneoRemoto.routes.js';
import fichaFirmaRoutes from './routes/fichaFirma.routes.js';
import fichaFirmaInternaRoutes from './routes/fichaFirmaInterna.routes.js';
import ursInternaRoutes from './routes/ursInterna.routes.js';
import informeLaboratorioRoutes from './routes/informeLaboratorio.routes.js';
import exportacionesRoutes from './routes/exportaciones.routes.js';
import revisionDocumentalRoutes from './routes/revisionDocumental.routes.js';
import puestaMarchaRoutes from './routes/puestaMarcha.routes.js';
import verificacionCaudalRoutes from './routes/verificacionCaudal.routes.js';
import quejasApelacionesRoutes from './routes/quejasApelaciones.routes.js';
import calidadRoutes from './routes/calidad.routes.js';
import fichasGestionCalidadRoutes from './routes/fichasGestionCalidad.routes.js';
import contratacionesRoutes from './routes/contrataciones.routes.js';
import verificacionTerrenoRoutes from './routes/verificacionTerreno.routes.js';
import programaMantencionRoutes from './routes/programaMantencion.routes.js';

const app = express();
const httpServer = createServer(app);
// Subidas grandes (PDF de cientos de MB con conexiones lentas): Node corta por defecto a los 5 minutos.
httpServer.requestTimeout = 30 * 60 * 1000;

// CORS: whitelist from env, fallback to localhost dev origins
const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map(o => o.trim())
    : ['http://localhost:5173'];

const corsOptions = {
    origin: (origin, callback) => {
        // Allow requests with no origin (mobile apps, curl, Postman)
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            logger.warn(`CORS blocked request from origin: ${origin}`);
            callback(new Error('Not allowed by CORS'));
        }
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    // Nombre del PDF generado (formularios de equipo): el navegador solo deja
    // leer las cabeceras que se exponen.
    exposedHeaders: ['X-Nombre-Archivo', 'Content-Disposition'],
    credentials: true,
};

const io = new Server(httpServer, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST', 'PUT', 'DELETE'],
        credentials: true,
    }
});

// Make io accessible via the socketManager module
import { setIo, getIo } from './utils/socketManager.js';
import sql from 'mssql';
setIo(io);

// Require valid JWT for all Socket.IO connections
io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace('Bearer ', '');
    if (!token) return next(new Error('Authentication required'));
    try {
        socket.user = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch {
        next(new Error('Invalid token'));
    }
});

io.on('connection', (socket) => {
    logger.info(`New client connected: ${socket.id}`);

    socket.on('join', (userId) => {
        socket.join(`user_${userId}`);
        logger.info(`User ${userId} joined their notification room`);
    });

    socket.on('disconnect', () => {
        logger.info('Client disconnected');
    });

    // General Chat: join/leave conversation rooms — verify participation first
    socket.on('joinChat', async (conversationId) => {
        try {
            const pool = await getConnection();
            const check = await pool.request()
                .input('convId', sql.Numeric(10, 0), Number(conversationId))
                .input('userId', sql.Numeric(10, 0), socket.user.id)
                .query(`SELECT 1 FROM rel_chat_participante WHERE id_conversacion = @convId AND id_usuario = @userId AND activo = 1`);
            if (check.recordset.length > 0) {
                socket.join(`chat_${conversationId}`);
            }
        } catch (err) {
            logger.warn(`joinChat auth failed for user ${socket.user?.id}: ${err.message}`);
        }
    });

    socket.on('leaveChat', (conversationId) => {
        socket.leave(`chat_${conversationId}`);
    });

    // Hoy en Vivo: unirse a la sala de tracking en vivo solo si el usuario
    // tiene el permiso AI_MA_HOY_EN_VIVO (embebido en el JWT decodificado en
    // el middleware io.use de arriba — sin round-trip a BD, igual que
    // verifyPermission en las rutas HTTP).
    socket.on('joinTracking', () => {
        const permissions = socket.user?.permissions || [];
        if (!permissions.includes('AI_MA_HOY_EN_VIVO')) {
            logger.warn(`User ${socket.user?.id} intentó unirse a hoy_en_vivo sin permiso`);
            return;
        }
        socket.join('hoy_en_vivo');
        logger.info(`User ${socket.user?.id} joined hoy_en_vivo room`);
    });

    socket.on('leaveTracking', () => {
        socket.leave('hoy_en_vivo');
    });

    // Typing indicators — delivered via user rooms (consistent with message delivery)
    socket.on('typingStart', async ({ conversationId }) => {
        try {
            const pool = await getConnection();
            const check = await pool.request()
                .input('convId', sql.Numeric(10, 0), Number(conversationId))
                .input('userId', sql.Numeric(10, 0), socket.user.id)
                .query(`SELECT 1 FROM rel_chat_participante WHERE id_conversacion = @convId AND id_usuario = @userId AND activo = 1`);
            if (check.recordset.length === 0) return;

            const [others, senderInfo] = await Promise.all([
                pool.request()
                    .input('convId', sql.Numeric(10, 0), Number(conversationId))
                    .input('userId', sql.Numeric(10, 0), socket.user.id)
                    .query(`SELECT id_usuario FROM rel_chat_participante WHERE id_conversacion = @convId AND id_usuario <> @userId AND activo = 1`),
                pool.request()
                    .input('uid', sql.Numeric(10, 0), socket.user.id)
                    .query(`SELECT usuario FROM mae_usuario WHERE id_usuario = @uid`)
            ]);

            const payload = {
                conversationId: Number(conversationId),
                userId: socket.user.id,
                name: senderInfo.recordset[0]?.usuario || 'Alguien'
            };
            for (const p of others.recordset) {
                getIo().to(`user_${p.id_usuario}`).emit('chatTyping', payload);
            }
        } catch (_) { /* typing is non-critical, swallow silently */ }
    });

    socket.on('typingStop', async ({ conversationId }) => {
        try {
            const pool = await getConnection();
            const others = await pool.request()
                .input('convId', sql.Numeric(10, 0), Number(conversationId))
                .input('userId', sql.Numeric(10, 0), socket.user.id)
                .query(`SELECT id_usuario FROM rel_chat_participante WHERE id_conversacion = @convId AND id_usuario <> @userId AND activo = 1`);
            const payload = { conversationId: Number(conversationId), userId: socket.user.id };
            for (const p of others.recordset) {
                getIo().to(`user_${p.id_usuario}`).emit('chatStopTyping', payload);
            }
        } catch (_) { /* non-critical */ }
    });
});

import { initScheduler } from './utils/scheduler.js';
import { motivoSinTareas } from './config/redireccionCorreo.js';

// Las tareas automáticas (avisos pendientes, vencimientos, sondeos) las ejecuta solo la instancia de producción (ver motivoSinTareas).
const sinTareas = motivoSinTareas();
if (sinTareas) {
    logger.warn(`Scheduler DESACTIVADO (${sinTareas}): esta instancia no ejecuta tareas automáticas.`);
} else {
    logger.info('Scheduler ACTIVADO: esta instancia ejecuta las tareas automáticas.');
    initScheduler();
}

const PORT = process.env.PORT || 4000;
const HOST = process.env.HOST || '0.0.0.0';

// Global Middlewares
app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", 'data:', 'blob:'],
            connectSrc: ["'self'"],
            fontSrc: ["'self'", 'data:'],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
        },
    },
}));
// Página pública de firma por celular (QR de la verificación de temperatura).
// Va ANTES de CORS: la página la sirve este mismo backend (mismo origen), pero
// el navegador manda "Origin" en el POST de la firma y el filtro global lo
// rechazaba por no estar en CORS_ORIGIN (la IP del servidor cambia según la red).
// Página pública para escanear un documento con el celular (Contrataciones). Va DENTRO de /firma/ porque en el servidor
// nginx publica solo /firma/ (FIRMA_REMOTA_URL_BASE): así el QR funciona igual que el de firma. Antes de /firma (si no,
// el router de firma tomaría «escaneo» como un token) y antes de CORS por lo mismo que /firma.
app.use('/firma/escaneo', escaneoRemotoRoutes);
app.use('/firma/temperatura', temperaturaMovilRoutes); // Verificación de Temperatura desde el celular (QR fijo)
app.use('/firma/equipo', equipoMovilRoutes); // Ficha del equipo desde el celular (QR único por equipo)
app.use('/firma', firmaRemotaRoutes);
app.use(cors(corsOptions));
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(contextMiddleware);
app.use(requestLogger);
app.use(auditMiddleware);

// Routes
app.use('/api/health', healthRoutes);
app.use('/api/catalogos', catalogosRoutes);
app.use('/api/verificaciones-caudal', verificacionCaudalRoutes); // verificación intermedia sonda caudal (OI-FoGe-30)
app.use('/api/puestas-marcha', puestaMarchaRoutes); // puestas en marcha de equipos (OI-FoGe-42)
app.use('/api/revision-documental', revisionDocumentalRoutes); // fechas de revisión documental de los formularios
app.use('/api/calidad/quejas-apelaciones', quejasApelacionesRoutes); // G. Calidad → Calidad: quejas y apelaciones (datos en la base de ADLWeb)
app.use('/api/calidad', calidadRoutes); // G. Calidad → Calidad: archivo de quejas cerradas, listado OI-FoGe-06 y auditorías internas (base ADL-One)
app.use('/api/fichas-gestion-calidad', fichasGestionCalidadRoutes); // G. Calidad → Fichas Gestión de Calidad: formularios OI-FoGe-Rhu (solo ver)
app.use('/api/contrataciones', contratacionesRoutes); // G. Calidad → Contrataciones: ruta de ingreso y capacitación paso a paso
app.use('/api/programa-mantencion', programaMantencionRoutes); // OI-FoGe-23: programa de mantención y calibración externa (Plan y Revisión documental)
app.use('/api/verificaciones-terreno', verificacionTerrenoRoutes); // G.C. MAM: OI-FoGe-26, OI-FoMa-03 y OI-FoMa-19, llenados desde el folio del muestreo
app.use('/api/urs-interno', ursInternaRoutes); // chat de solicitudes desde ADL SAMPLING (clave interna)
app.use('/api/firmas-fichas-interno', fichaFirmaInternaRoutes); // quien recibe un equipo, desde ADL SAMPLING (clave interna)
app.use('/api/firmas-fichas', fichaFirmaRoutes); // fichas de equipo enviadas a firmar (Solicitudes > Firmas pendientes)
app.use('/api/informe-laboratorio', informeLaboratorioRoutes); // N° de informe de laboratorio por parámetro (GEM)
app.use('/api/exportaciones', exportacionesRoutes); // botón «Exportar»: fichas y calendario, en PDF o Excel
app.use('/api/analysis', analysisRoutes);
app.use('/api/analysis', kpiAnalystRoutes);
app.use('/api/fichas', bulkFichaRoutes); // Must be BEFORE fichaRoutes (/:id would swallow /bulk-*)
app.use('/api/fichas', fichaRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/rbac', rbacRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/urs', ursRoutes);
app.use('/api/uns', unsRoutes);
app.use('/api/users', userRoutes);
app.use('/api/gchat', generalChatRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/rutas-planificadas', rutasPlanificadasRoutes);
app.use('/api/rutas-ejecuciones', rutasEjecucionesRoutes);
app.use('/api/tracking', trackingRoutes);
app.use('/api/facturacion', facturacionRoutes);
app.use('/api/facturacion-salud', facturacionSaludRoutes);
app.use('/api/revision-duplicados', revisionDuplicadosRoutes);
app.use('/api/biologia-molecular', biologiaMolecularRoutes);
app.use('/api/gerencia-tecnica', gerenciaTecnicaRoutes);
app.use('/api/estadistica', estadisticaRoutes);
app.use('/api/verificaciones-temperatura', verificacionTemperaturaRoutes);

// Avatares predefinidos del sistema: viven en el repo (van versionados en git),
// por lo que SIEMPRE están disponibles y viajan solos al migrar de equipo —
// no dependen de UPLOAD_PATH ni hay que copiarlos manualmente.
// Se registra ANTES del static general de /uploads para que tenga prioridad.
app.use('/uploads/avatars', express.static(path.join(__dirname, '../uploads/avatars')));

// Serve uploads directory as static (archivos subidos por usuarios)
// Algunos de estos archivos (p.ej. los PDF de Facturación) se muestran en
// un <iframe> embebido del propio frontend. El CSP frame-ancestors 'none'
// y el X-Frame-Options que helmet aplica globalmente bloquean eso incluso
// para el propio frontend (distinto puerto/origen en dev) — se relaja
// SOLO para esta ruta, permitiendo únicamente los orígenes ya confiables
// de CORS (allowedOrigins), nunca "*".
app.use('/uploads', (req, res, next) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', `frame-ancestors 'self' ${allowedOrigins.join(' ')}`);
    next();
});
const uploadPath = process.env.UPLOAD_PATH || path.join(__dirname, '../uploads');
app.use('/uploads', express.static(uploadPath));

// Serve fotos directory as static
const fotosPath = process.env.RUTA_FOTOS;
if (fotosPath) {
    app.use('/fotos', express.static(fotosPath));
} else {
    logger.warn('RUTA_FOTOS no configurada — /fotos no disponible');
}

// Serve profile pictures from custom path if defined
// (los avatares del sistema ya se sirven arriba desde el repo)
const profilePicsPath = process.env.PROFILE_PICS_PATH;
if (profilePicsPath) {
    app.use('/uploads/profile_pics', express.static(profilePicsPath));
}

// Root endpoint
app.get('/', (_req, res) => {
    res.json({
        message: '🚀 ADL One API - Backend Server',
        version: '1.0.0',
        status: 'running',
        environment: process.env.NODE_ENV || 'development',
        endpoints: {
            health: '/api/health',
        },
    });
});

// 404 handler
app.use(notFoundHandler);

// Error handler (must be last)
app.use(errorHandler);

// Start server
const startServer = async () => {
    try {
        // Try to test database connection
        try {
            await getConnection();
            logger.info('✅ Database connection successful');
        } catch (dbError) {
            logger.warn('⚠️  Database connection failed - server will start without database');
            logger.warn(`   Error: ${dbError.message}`);
        }

        httpServer.listen(PORT, HOST, () => {
            logger.info('\n🚀 ADL One Backend Server Started!');
            logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            logger.info(`📡 Server running on http://${HOST}:${PORT}`);
            logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            logger.info(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
            logger.info(`📊 Database: ${process.env.DB_DATABASE}`);
            logger.info(`🔐 JWT: Configured`);
            logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
        });
    } catch (error) {
        logger.error('❌ Failed to start server:', error);
        process.exit(1);
    }
};

startServer();

export default app;
