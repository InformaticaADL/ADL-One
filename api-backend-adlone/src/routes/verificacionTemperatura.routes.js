import express from 'express';
import { authenticate as verifyToken } from '../middlewares/auth.middleware.js';
import { verifyPermission } from '../middlewares/verifyPermission.js';
import { permisoConRespaldo } from '../middlewares/permisoConRespaldo.js';
import { verificacionTemperaturaController as c } from '../controllers/verificacionTemperatura.controller.js';
import { cargarAlcance, exigirAlcanceEquipo, sinAlcanceRestringido } from '../middlewares/alcanceEquipos.js';
import sql from 'mssql';
import { getConnection } from '../config/database.js';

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
//   GC_VERIF_TEMP         ver, crear, llenar, enviar a firma y eliminar borradores.
//   GC_VERIF_TEMP_FIRMAR  firmar, devolver a borrador y anular (cambian el registro
//                         del equipo o lo cierran).
//   GC_VERIF_TEMP_PATRON  registrar y corregir los errores de los termómetros patrón.
// Los dos últimos se crean en migrations/add_trazabilidad_verificacion_temperatura.sql
// y se asignan a los roles que ya tenían GC_VERIF_TEMP; mientras esa migración
// no corra, basta GC_VERIF_TEMP (ver permisoConRespaldo).
const router = express.Router();
export const PERMISO_BASE = 'GC_VERIF_TEMP';
export const PERMISO_FIRMAR = 'GC_VERIF_TEMP_FIRMAR';
export const PERMISO_PATRON = 'GC_VERIF_TEMP_PATRON';
const permiso = [verifyToken, verifyPermission(PERMISO_BASE)];
const firmar = [verifyToken, verifyPermission(PERMISO_BASE), permisoConRespaldo(PERMISO_FIRMAR, PERMISO_BASE)];
const patron = [verifyToken, verifyPermission(PERMISO_BASE), permisoConRespaldo(PERMISO_PATRON, PERMISO_BASE)];

router.get('/', ...permiso, cargarAlcance, c.listar);
router.get('/acciones', ...permiso, c.acciones);
router.get('/periodos', ...permiso, cargarAlcance, c.periodos);
router.get('/equipos-elegibles', ...permiso, cargarAlcance, c.elegibles);
router.get('/patrones', ...permiso, c.patrones);
router.get('/resumen', ...permiso, cargarAlcance, c.resumen);
router.get('/errores-patron', ...permiso, sinAlcanceRestringido, c.erroresPatron);
router.post('/errores-patron', ...patron, c.guardarErroresPatron);
router.put('/errores-patron/:idError', ...patron, c.actualizarErrorPatron);
router.delete('/errores-patron/anio/:anio', ...patron, c.eliminarAnioErroresPatron);
router.get('/muestreadores', ...permiso, c.muestreadores);
router.get('/muestreadores/:idMuestreador/firma', ...permiso, cargarAlcance, c.firmaRegistrada);
router.post('/', ...permiso, cargarAlcance, c.crear);
router.post('/lote', ...permiso, cargarAlcance, c.crearLote);
router.get('/:id', ...permiso, enAlcance, c.obtener);
router.put('/:id', ...permiso, enAlcance, c.actualizar);
router.get('/:id/pdf', ...permiso, enAlcance, c.pdf);
router.post('/:id/enviar-firma', ...permiso, enAlcance, c.enviarFirma);
router.post('/:id/volver-borrador', ...firmar, enAlcance, c.volverBorrador);
router.post('/:id/firmar', ...firmar, enAlcance, c.firmar);
router.post('/:id/firma-remota', ...firmar, enAlcance, c.iniciarFirmaRemota);
router.get('/:id/firma-remota/:token', ...firmar, enAlcance, c.estadoFirmaRemota);
router.post('/:id/anular', ...firmar, sinAlcanceRestringido, c.anular);
// V°B° de Gestión de Calidad (el servicio exige el permiso GC_VERIF_TEMP_VOBO).
router.post('/:id/vobo', ...permiso, sinAlcanceRestringido, c.darVobo);
router.post('/:id/rechazar', ...permiso, sinAlcanceRestringido, c.rechazarVobo);
router.delete('/:id', ...permiso, enAlcance, c.eliminar);

export default router;
