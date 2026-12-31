import crypto from 'crypto';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import { equipoService } from './equipo.service.js';
import puestaMarchaService from './puestaMarcha.service.js';
import verificacionTemperaturaService from './verificacionTemperatura.service.js';
import verificacionCaudalService from './verificacionCaudal.service.js';

// Información completa de un equipo para la vista móvil del QR (/firma/equipo). Junta en una sola respuesta: los datos
// del equipo, sus puestas en marcha, sus verificaciones de temperatura y caudal firmadas, y su historial. Las fichas
// vinculadas al equipo (OI-FoGe-42 puesta en marcha con sus adjuntos, OI-FoGe-39 temperatura, OI-FoGe-30 caudal) se
// pueden abrir como PDF desde el mismo token del QR; cada descarga verifica que la ficha pertenezca a ese equipo.
//
// Acceso por token temporal, sin inicio de sesión: al generar el QR desde ADL One se crea un token único (32 bytes) que
// vive 5 minutos. El QR codifica ese token; pasados los 5 minutos el enlace deja de funcionar y hay que generar otro.
// Las sesiones viven en memoria (como la firma remota). El token es la única llave, por eso la página no pide login.

const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });

const DURACION_MS = 5 * 60 * 1000;
const sesiones = new Map();
const ENLACE_INVALIDO = 'Este código QR no es válido o ya venció (dura 5 minutos). Genere uno nuevo desde ADL One.';

const limpiarVencidas = () => {
    const ahora = Date.now();
    for (const [t, s] of sesiones) if (s.expira < ahora) sesiones.delete(t);
};

// Campos del equipo que sí se muestran (se dejan fuera precios, números de documento y rutas de archivos).
const CAMPOS_EQUIPO = [
    'id_equipo', 'codigo', 'nombre', 'tipo', 'es_fijo', 'ubicacion', 'estado', 'estado_equipo', 'nombre_asignado',
    'sigla', 'correlativo', 'que_mide', 'unidad_medida_textual', 'unidad_medida_sigla', 'marca', 'modelo', 'n_serie',
    'proveedor', 'fecha_compra', 'ultima_verificacion', 'siguiente_verificacion', 'vigencia', 'plazo_vigencia',
    'tiene_fc', 'error0', 'error15', 'error30', 'fc0', 'fc15', 'fc30', 'equipo_asociado', 'observacion', 'version',
];

const soloCampos = (obj, campos) => campos.reduce((o, c) => { if (obj[c] !== undefined) o[c] = obj[c]; return o; }, {});

const equipoMovilService = {
    // Crea un token temporal (5 minutos) para el QR de un equipo. Lo llama el controlador (usuario autenticado):
    // el acceso queda limitado por el tiempo de vida del token, no por inicio de sesión en el celular.
    crearToken(idEquipo) {
        limpiarVencidas();
        const id = Number(idEquipo);
        if (!Number.isInteger(id) || id <= 0) throw error('Equipo inválido.', 400);
        const token = crypto.randomBytes(32).toString('hex');
        const expira = Date.now() + DURACION_MS;
        sesiones.set(token, { idEquipo: id, expira });
        return { token, expira: new Date(expira).toISOString() };
    },

    // Celular (público): resuelve el token vigente y devuelve la información del equipo. Caduca a los 5 minutos.
    async info(token) {
        limpiarVencidas();
        const s = sesiones.get(String(token || ''));
        if (!s || s.expira < Date.now()) throw error(ENLACE_INVALIDO, 410);
        return this.datosEquipo(s.idEquipo);
    },

    // Abre, como PDF, una ficha vinculada al equipo del token del QR (sin inicio de sesión). Verifica que la ficha
    // pertenezca a ese equipo antes de entregarla, para que el token solo dé acceso a los documentos de su propio equipo.
    async documento(token, tipo, idDocumento) {
        limpiarVencidas();
        const s = sesiones.get(String(token || ''));
        if (!s || s.expira < Date.now()) throw error(ENLACE_INVALIDO, 410);

        const id = Number(idDocumento);
        if (!Number.isInteger(id) || id <= 0) throw error('Documento inválido.', 400);

        const DOCS = {
            'puesta': { tabla: 'mae_puesta_marcha', pk: 'id_puesta_marcha', obtener: () => puestaMarchaService.pdfConAdjuntos(id, { id: null, name: 'QR' }) },
            'verif-temp': { tabla: 'mae_verificacion_temperatura', pk: 'id_verificacion', obtener: () => verificacionTemperaturaService.pdf(id) },
            'verif-caudal': { tabla: 'mae_verificacion_caudal', pk: 'id_verificacion', obtener: () => verificacionCaudalService.pdf(id) },
        };
        const cfg = DOCS[String(tipo || '')];
        if (!cfg) throw error('Tipo de documento no válido.', 400);

        const pool = await getConnection();
        const dueno = (await pool.request().input('id', sql.Int, id).query(
            `IF OBJECT_ID('${cfg.tabla}') IS NOT NULL SELECT id_equipo FROM ${cfg.tabla} WHERE ${cfg.pk} = @id`)).recordset[0];
        if (!dueno) throw error('Documento no encontrado.', 404);
        if (Number(dueno.id_equipo) !== Number(s.idEquipo)) throw error('Este documento no pertenece al equipo.', 403);

        const pdf = await cfg.obtener();
        if (!pdf || !pdf.buffer) throw error('No se pudo generar el documento.', 500);
        return pdf;
    },

    // Verificaciones de temperatura (OI-FoGe-39) y de caudal (OI-FoGe-30) ya completadas del equipo, para listarlas y
    // poder abrir su PDF desde el QR. Se incluyen todos los estados con ficha definitiva (firmada / validada), no solo
    // 'FIRMADA': en el flujo del Área Técnica las verificaciones quedan en 'VALID_TECNICA' / 'VALIDADA'.
    async verificacionesDe(idEquipo) {
        const pool = await getConnection();
        const ESTADOS = "('FIRMADA','VALID_TECNICA','VALIDADA')";
        const vt = await pool.request().input('id', sql.Int, Number(idEquipo)).query(`
            IF OBJECT_ID('mae_verificacion_temperatura') IS NOT NULL
                SELECT id_verificacion, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha, cumple, patron_codigo, patron_nombre, estado
                FROM mae_verificacion_temperatura WHERE id_equipo = @id AND estado IN ${ESTADOS} ORDER BY fecha_verificacion DESC, id_verificacion DESC`);
        const vc = await pool.request().input('id', sql.Int, Number(idEquipo)).query(`
            IF OBJECT_ID('mae_verificacion_caudal') IS NOT NULL
                SELECT id_verificacion, CONVERT(VARCHAR(10), fecha_verificacion, 23) AS fecha, cumple, equipo_referencia, estado
                FROM mae_verificacion_caudal WHERE id_equipo = @id AND estado IN ${ESTADOS} ORDER BY fecha_verificacion DESC, id_verificacion DESC`);
        return { verificaciones_temperatura: vt.recordset || [], verificaciones_caudal: vc.recordset || [] };
    },

    async datosEquipo(idEquipo) {
        const id = Number(idEquipo);
        if (!Number.isInteger(id) || id <= 0) throw error('Equipo inválido.', 400);

        const equipo = await equipoService.getEquipoById(id);
        if (!equipo) throw error('Equipo no encontrado.', 404);

        const [puestas, verifs, historial] = await Promise.all([
            puestaMarchaService.listar({ id_equipo: id }).catch(() => []),
            this.verificacionesDe(id).catch(() => ({ verificaciones_temperatura: [], verificaciones_caudal: [] })),
            equipoService.getEquipoHistorial(id).catch(() => []),
        ]);

        return {
            equipo: soloCampos(equipo, CAMPOS_EQUIPO),
            // Puestas en marcha: solo metadatos (tipo, fecha, estado, muestreador, cuántos documentos tiene), sin los adjuntos.
            puestas: (puestas || []).map((p) => ({
                id_puesta_marcha: p.id_puesta_marcha,
                tipo: p.tipo,
                tipo_label: p.tipo_label,
                fecha: p.fecha,
                estado: p.estado,
                muestreador_nombre: p.muestreador_nombre || p.nombre_muestreador || null,
                n_adjuntos: p.n_adjuntos ?? 0,
            })),
            verificaciones_temperatura: verifs?.verificaciones_temperatura || [],
            verificaciones_caudal: verifs?.verificaciones_caudal || [],
            historial: (historial || []).map((h) => ({
                version: h.version,
                fecha: h.fecha_cambio,
                estado_equipo: h.estado_equipo,
                observacion: h.observacion,
            })),
        };
    },
};

export default equipoMovilService;
