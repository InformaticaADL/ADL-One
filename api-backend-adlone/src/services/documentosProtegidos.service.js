import fs from 'fs';
import path from 'path';
import auditService from './audit.service.js';

// Documentos protegidos de G. Calidad → Calidad: se ven en ADL One pero no se descargan, guardan ni imprimen.
//
// El PDF nunca sale del servidor. Se prepara una vez con scripts/preparar_documento_protegido.py, que deja cada página
// como imagen en <UPLOAD_PATH>/documentos-protegidos/<id>/ con su meta.json; el visor pide las páginas de a una (con la
// sesión) y las pinta sobre un lienzo con una marca de agua con el nombre de quien mira. Cada apertura queda en el
// registro de uso (App_Audit_Log).
//
// Límite honesto: nada impide fotografiar la pantalla o hacer una captura; la marca de agua identifica a quien lo hizo.

const carpeta = () => path.join(process.env.UPLOAD_PATH || path.join(process.cwd(), 'uploads'), 'documentos-protegidos');
const error = (mensaje, statusCode = 400) => Object.assign(new Error(mensaje), { statusCode });
const ID_VALIDO = /^[a-z0-9-]{1,60}$/;

const leerMeta = (id) => {
    if (!ID_VALIDO.test(String(id || ''))) throw error('Documento no encontrado.', 404);
    const archivo = path.join(carpeta(), id, 'meta.json');
    if (!fs.existsSync(archivo)) throw error('Documento no encontrado.', 404);
    const m = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    return { id, titulo: String(m.titulo || id), paginas: Number(m.paginas) || 0, ancho: Number(m.ancho) || 1600, alto: Number(m.alto) || 900, publicado: m.publicado || null };
};

const documentosProtegidosService = {
    listar() {
        const base = carpeta();
        if (!fs.existsSync(base)) return [];
        return fs.readdirSync(base, { withFileTypes: true })
            .filter((d) => d.isDirectory() && ID_VALIDO.test(d.name) && fs.existsSync(path.join(base, d.name, 'meta.json')))
            .map((d) => leerMeta(d.name))
            .sort((a, b) => String(b.publicado).localeCompare(String(a.publicado)));
    },

    /** Datos para abrir el visor. Queda registrado quién lo abrió. */
    abrir(id, usuario) {
        const meta = leerMeta(id);
        auditService.log({
            usuario_id: Number(usuario.id),
            area_key: 'calidad',
            modulo_nombre: 'Documentos protegidos',
            evento_tipo: 'VISUALIZACION',
            entidad_nombre: 'documento_protegido',
            entidad_id: meta.id,
            descripcion_humana: `${usuario.name || 'Usuario'} abrió «${meta.titulo}» (solo lectura)`.slice(0, 500),
            severidad: 1,
        });
        return meta;
    },

    /** Ruta de la imagen de una página (1..n), validada para no salir de la carpeta del documento. */
    pagina(id, n) {
        const meta = leerMeta(id);
        const num = Number(n);
        if (!Number.isInteger(num) || num < 1 || num > meta.paginas) throw error('Página no encontrada.', 404);
        const archivo = path.join(carpeta(), id, `pagina-${String(num).padStart(3, '0')}.jpg`);
        if (!fs.existsSync(archivo)) throw error('Página no encontrada.', 404);
        return archivo;
    },
};

export default documentosProtegidosService;
