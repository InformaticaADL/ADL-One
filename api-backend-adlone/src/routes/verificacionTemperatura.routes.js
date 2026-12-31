import express from 'express';
import { authenticate as verifyToken } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import { permisoConRespaldo } from '../middlewares/permisoConRespaldo.js';
import { verificacionTemperaturaController as c } from '../controllers/verificacionTemperatura.controller.js';
import { cargarAlcance, exigirAlcanceEquipo, sinAlcanceRestringido } from '../middlewares/alcanceEquipos.js';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import QRCode from 'qrcode';
import { urlPublica } from '../services/firmaRemota.service.js';
import { successResponse } from '../utils/response.js';

// Alcance de equipos (utils/alcanceEquipos.js): quien lo tiene solo ve y trabaja las fichas de sus equipos.
// Quien tiene alcance además solo abre SUS fichas (las que creó o le toca firmar): de otra, «no encontrada».
const equipoDeVerificacion = async (req) => {
    const pool = await getConnection();
    const r = await pool.request().input('id', sql.Int, Number(req.params.id))
        .query('SELECT id_equipo, id_usuario_crea, id_muestreador FROM mae_verificacion_temperatura WHERE id_verificacion = @id');
    const v = r.recordset[0];
    if (!v) return null;
    const a = req.alcanceEquipos;
    const u = Number(req.user?.id_usuario || req.user?.id);
    if (a && Number(v.id_usuario_crea) !== u && !(a.muestreador && Number(v.id_muestreador) === Number(a.muestreador))) return null;
    return v.id_equipo;
};
const enAlcance = exigirAlcanceEquipo(equipoDeVerificacion);

// Formulario OI-FoGe-39 (Verificación Intermedia de Temperatura) — Gestión de Calidad.
//
// Permisos:
//   GC_VERIF_TEMP         ver, crear, llenar y enviar a firma.
//   GC_VERIF_TEMP_FIRMAR  firmar, devolver a borrador y anular (cambian el registro
//                         del equipo o lo cierran).
//   GC_VERIF_TEMP_PATRON  registrar y corregir los errores de los termómetros patrón.
//   GC_VERIF_TEMP_ELIMINAR eliminar fichas en cualquier estado, sin dejar registro (solo Informática, para pruebas).
// Los dos últimos se crean en migrations/add_trazabilidad_verificacion_temperatura.sql
// y se asignan a los roles que ya tenían GC_VERIF_TEMP; mientras esa migración
// no corra, basta GC_VERIF_TEMP (ver permisoConRespaldo).
const router = express.Router();
export const PERMISO_BASE = 'GC_VERIF_TEMP';
export const PERMISO_FIRMAR = 'GC_VERIF_TEMP_FIRMAR';
export const PERMISO_PATRON = 'GC_VERIF_TEMP_PATRON';
// El Área Técnica valida las verificaciones que quedaron «pendiente validación técnica». Permiso por respaldo de área
// (utils/permisosCalidad.js), así que llega en los permisos del usuario al iniciar sesión.
export const PERMISO_VALIDAR = 'GC_VERIF_TEMP_VALIDAR';
const permiso = [verifyToken, verifyPermission(PERMISO_BASE)];
// Lectura: Gestión de Calidad (base) o el Área Técnica (que solo valida) pueden ver la lista y abrir las fichas.
const verLista = [verifyToken, verifyPermission([PERMISO_BASE, PERMISO_VALIDAR])];
const firmar = [verifyToken, verifyPermission(PERMISO_BASE), permisoConRespaldo(PERMISO_FIRMAR, PERMISO_BASE)];
const patron = [verifyToken, verifyPermission(PERMISO_BASE), permisoConRespaldo(PERMISO_PATRON, PERMISO_BASE)];

// Tiempo real: cada cambio que sale bien (crear, llenar, firmar, V°B°…), desde ADL One o desde el celular, avisa a las
// pantallas abiertas de Verificación de Temperatura para que recarguen la lista. Solo el aviso, sin datos de la ficha.
router.use((req, res, next) => {
    if (req.method !== 'GET') {
        res.on('finish', () => {
            if (res.statusCode < 400) global.io?.emit('verificacionTemperatura:cambio', { en: Date.now() });
        });
    }
    next();
});

// Dirección fija de la página para el celular (/firma/temperatura/, dentro de lo que publica nginx) y su QR para
// imprimir. Antes de /:id.
router.get('/qr-movil', ...permiso, async (req, res) => {
    const url = urlPublica(req, 'x').replace(/\/firma\/x$/, '/firma/temperatura/');
    const qr = await QRCode.toDataURL(url, { margin: 2, width: 900, errorCorrectionLevel: 'M' });
    return successResponse(res, { url, qr });
});

router.get('/', ...verLista, cargarAlcance, c.listar);
router.get('/acciones', ...permiso, c.acciones);
router.get('/periodos', ...verLista, cargarAlcance, c.periodos);
router.get('/equipos-elegibles', ...permiso, cargarAlcance, c.elegibles);
// Habilitar un equipo Fuera de Servicio / Dado de Baja para la verificación de temperatura (Gestión de Calidad).
router.post('/equipos/:id/habilitar', ...permiso, cargarAlcance, c.habilitarVerifTemp);
router.get('/patrones', ...verLista, c.patrones);
router.get('/resumen', ...verLista, cargarAlcance, c.resumen);
// Exportar a Excel las verificaciones del periodo elegido (con su estado y todo lo correspondiente). Antes de /:id.
router.get('/export', ...verLista, cargarAlcance, c.exportarPeriodo);
router.get('/errores-patron', ...permiso, sinAlcanceRestringido, c.erroresPatron);
router.post('/errores-patron', ...patron, c.guardarErroresPatron);
router.put('/errores-patron/:idError', ...patron, c.actualizarErrorPatron);
router.delete('/errores-patron/anio/:anio', ...patron, c.eliminarAnioErroresPatron);
router.get('/muestreadores', ...verLista, c.muestreadores);
router.get('/muestreadores/:idMuestreador/firma', ...permiso, cargarAlcance, c.firmaRegistrada);
router.post('/', ...permiso, cargarAlcance, c.crear);
router.post('/lote', ...permiso, cargarAlcance, c.crearLote);
router.get('/:id', ...verLista, enAlcance, c.obtener);
router.put('/:id', ...permiso, enAlcance, c.actualizar);
router.get('/:id/pdf', ...verLista, enAlcance, c.pdf);
router.post('/:id/enviar-firma', ...permiso, enAlcance, c.enviarFirma);
router.post('/:id/volver-borrador', ...firmar, enAlcance, c.volverBorrador);
router.post('/:id/firmar', ...firmar, enAlcance, c.firmar);
// Firma de quien REALIZA la verificación (el propio usuario responsable): queda en VALID_TECNICA y se aplica al equipo.
router.post('/:id/firmar-responsable', ...firmar, enAlcance, c.firmarResponsable);
router.post('/:id/firma-remota', ...firmar, enAlcance, c.iniciarFirmaRemota);
router.get('/:id/firma-remota/:token', ...firmar, enAlcance, c.estadoFirmaRemota);
router.post('/:id/anular', ...firmar, sinAlcanceRestringido, c.anular);
// Validación del Área Técnica de una ficha «pendiente validación técnica» (realizada y firmada por el responsable):
// la deja VALIDADA. El equipo ya quedó actualizado al firmarla; esto cierra el ciclo. Permiso base o de validación.
router.post('/:id/validar-tecnica', ...verLista, enAlcance, c.validarTecnica);
// V°B° de Gestión de Calidad (el servicio exige el permiso GC_VERIF_TEMP_VOBO).
router.post('/:id/vobo', ...permiso, sinAlcanceRestringido, c.darVobo);
router.post('/:id/rechazar', ...permiso, sinAlcanceRestringido, c.rechazarVobo);
router.delete('/:id', ...permiso, enAlcance, c.eliminar);
// Eliminar en cualquier estado: solo Informática (el servicio lo valida), sin dejar registro. Para limpiar pruebas.
router.delete('/:id/definitivo', ...permiso, sinAlcanceRestringido, c.eliminarDefinitivo);

export default router;
