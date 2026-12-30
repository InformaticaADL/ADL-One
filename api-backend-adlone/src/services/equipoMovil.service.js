import crypto from 'crypto';
import { equipoService } from './equipo.service.js';
import puestaMarchaService from './puestaMarcha.service.js';

// Información completa de un equipo para la vista móvil del QR (/firma/equipo). Junta en una sola respuesta: los datos
// del equipo, sus puestas en marcha, sus verificaciones de temperatura y caudal firmadas, y su historial. A propósito NO
// expone adjuntos ni rutas de archivos (cotizaciones, informes, documentos): solo datos y listados de solo lectura.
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

    async datosEquipo(idEquipo) {
        const id = Number(idEquipo);
        if (!Number.isInteger(id) || id <= 0) throw error('Equipo inválido.', 400);

        const equipo = await equipoService.getEquipoById(id);
        if (!equipo) throw error('Equipo no encontrado.', 404);

        const [puestas, datos, historial] = await Promise.all([
            puestaMarchaService.listar({ id_equipo: id }).catch(() => []),
            puestaMarchaService.datosEquipo(id).catch(() => ({ verificaciones_temperatura: [], verificaciones_caudal: [] })),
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
            verificaciones_temperatura: datos?.verificaciones_temperatura || [],
            verificaciones_caudal: datos?.verificaciones_caudal || [],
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
