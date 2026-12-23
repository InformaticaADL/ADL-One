import sql from 'mssql';
import { getConnection } from '../config/database.js';
import { getConnectionReporteSernapesca } from '../config/databaseReporteSernapesca.js';
import logger from '../utils/logger.js';

const TABLA = 'dbo.sernapesca_firma_digital';
const MAX_IMAGEN = 1_500_000;
const ORIGENES = ['DIBUJADA', 'IMPORTADA'];

// Únicos firmantes autorizados para informes Sernapesca, agrupados por sede.
const FIRMANTES_HABILITADOS = new Map([
    // Puerto Montt
    [128, { sede: 'Puerto Montt', nombre: 'Claudia Cárdenas' }],
    [315, { sede: 'Puerto Montt', nombre: 'Soledad Villar' }],
    [441, { sede: 'Puerto Montt', nombre: 'Rodrigo Moreira' }],
    [58, { sede: 'Puerto Montt', nombre: 'Horst Grothusen' }],
    [53, { sede: 'Puerto Montt', nombre: 'Fernando Bustamante' }],
    // Villarrica
    [105, { sede: 'Villarrica', nombre: 'Sebastián Valderrama' }],
    [44, { sede: 'Villarrica', nombre: 'Andrea Arteaga' }],
    [164, { sede: 'Villarrica', nombre: 'Cristian Carrillo (GEM)' }],
    [424, { sede: 'Villarrica', nombre: 'Camila Canicura' }],
    // Aysén
    [305, { sede: 'Aysén', nombre: 'Jacquelinne Álvarez' }],
    [299, { sede: 'Aysén', nombre: 'Esteban Corales' }],
    [399, { sede: 'Aysén', nombre: 'Luz Rivera' }],
]);

let tablaAsegurada = false;

async function asegurarTabla(poolSernapesca) {
    if (tablaAsegurada) return;
    await poolSernapesca.request().query(`
        IF OBJECT_ID('${TABLA}', 'U') IS NULL
        BEGIN
            CREATE TABLE ${TABLA} (
                id_firma             INT IDENTITY(1, 1) PRIMARY KEY,
                id_usuario           NUMERIC(10, 0) NOT NULL,
                nombre_firmante      NVARCHAR(150)  NULL,
                cargo                NVARCHAR(150)  NULL,
                imagen               NVARCHAR(MAX)  NOT NULL,
                origen               VARCHAR(15)    NOT NULL CONSTRAINT DF_sernapesca_firma_origen DEFAULT 'IMPORTADA',
                vigente              BIT            NOT NULL CONSTRAINT DF_sernapesca_firma_vigente DEFAULT 1,
                id_usuario_registra  NUMERIC(10, 0) NULL,
                fecha_creacion       DATETIME       NOT NULL CONSTRAINT DF_sernapesca_firma_creacion DEFAULT GETDATE(),
                fecha_baja           DATETIME       NULL,
                CONSTRAINT CK_sernapesca_firma_origen CHECK (origen IN ('DIBUJADA', 'IMPORTADA'))
            );
        END;
        IF NOT EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE name = 'UX_sernapesca_firma_vigente'
              AND object_id = OBJECT_ID('${TABLA}')
        )
        BEGIN
            CREATE UNIQUE INDEX UX_sernapesca_firma_vigente
                ON ${TABLA} (id_usuario)
                WHERE vigente = 1;
        END;
    `);
    tablaAsegurada = true;
}

const validarImagen = (imagen) => {
    if (typeof imagen !== 'string' || !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(imagen)) {
        const err = new Error('La firma debe ser una imagen PNG, JPEG o WebP válida.');
        err.status = 400;
        throw err;
    }
    if (imagen.length > MAX_IMAGEN) {
        const err = new Error('La imagen de la firma es demasiado pesada (máx. ~1 MB).');
        err.status = 400;
        throw err;
    }
};

/**
 * Lista todos los usuarios activos/registrados en mae_usuario junto con su firma vigente en ReporteSernapesca.
 */
export async function listarUsuariosConFirma() {
    const [poolMain, poolSernapesca] = await Promise.all([
        getConnection(),
        getConnectionReporteSernapesca(),
    ]);
    await asegurarTabla(poolSernapesca);

    const idsPermitidos = [...FIRMANTES_HABILITADOS.keys()];

    const [usersRes, firmasRes] = await Promise.all([
        poolMain.request().query(`
            SELECT
                id_usuario,
                ISNULL(LTRIM(RTRIM(nombre_usuario)), '') AS nombre_usuario,
                ISNULL(LTRIM(RTRIM(usuario)), '') AS usuario,
                LTRIM(RTRIM(ISNULL(mam_cargo, ''))) AS cargo,
                habilitado
            FROM dbo.mae_usuario
            WHERE id_usuario IN (${idsPermitidos.join(',')})
        `),
        poolSernapesca.request().query(`
            SELECT
                id_firma,
                id_usuario,
                nombre_firmante,
                cargo,
                imagen,
                origen,
                fecha_creacion
            FROM ${TABLA}
            WHERE vigente = 1 AND id_usuario IN (${idsPermitidos.join(',')})
        `),
    ]);

    const firmaPorUsuario = new Map();
    for (const f of firmasRes.recordset) {
        firmaPorUsuario.set(Number(f.id_usuario), f);
    }

    const userPorId = new Map();
    for (const u of usersRes.recordset) {
        userPorId.set(Number(u.id_usuario), u);
    }

    return idsPermitidos.map((id) => {
        const meta = FIRMANTES_HABILITADOS.get(id);
        const u = userPorId.get(id);
        const f = firmaPorUsuario.get(id) || null;
        return {
            id_usuario: id,
            sede: meta?.sede || '',
            nombre_usuario: u?.nombre_usuario || '',
            usuario: meta?.nombre || u?.usuario || u?.nombre_usuario || `Usuario ${id}`,
            cargo: f?.cargo || u?.cargo || '',
            habilitado: u?.habilitado || 'S',
            firma: f
                ? {
                    id_firma: f.id_firma,
                    imagen: f.imagen,
                    origen: f.origen,
                    fecha_creacion: f.fecha_creacion,
                }
                : null,
        };
    });
}

/**
 * Obtiene las firmas vigentes de ReporteSernapesca para un conjunto de id_usuario.
 * @param {number[]} idsUsuario
 * @returns {Promise<Map<number, { imagen: string, nombre_firmante: string, cargo: string }>>}
 */
export async function obtenerFirmasPorIds(idsUsuario) {
    const ids = [...new Set((idsUsuario || []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))];
    const map = new Map();
    if (ids.length === 0) return map;

    try {
        const poolSernapesca = await getConnectionReporteSernapesca();
        await asegurarTabla(poolSernapesca);
        const res = await poolSernapesca.request().query(`
            SELECT id_usuario, nombre_firmante, cargo, imagen
            FROM ${TABLA}
            WHERE vigente = 1 AND id_usuario IN (${ids.join(',')})
        `);
        for (const r of res.recordset) {
            map.set(Number(r.id_usuario), r);
        }
    } catch (err) {
        logger.warn(`Error al obtener firmas desde ReporteSernapesca: ${err.message}`);
    }
    return map;
}

/**
 * Guarda (o reemplaza manteniendo historial) la firma vigente de un usuario en ReporteSernapesca.
 */
export async function guardarFirmaUsuario(idUsuario, { imagen, origen = 'IMPORTADA', cargo, idUsuarioRegistra }) {
    const id = Number(idUsuario);
    if (!Number.isInteger(id) || id <= 0) {
        const err = new Error('Usuario inválido.');
        err.status = 400;
        throw err;
    }
    validarImagen(imagen);
    const orig = ORIGENES.includes(origen) ? origen : 'IMPORTADA';

    const [poolMain, poolSernapesca] = await Promise.all([
        getConnection(),
        getConnectionReporteSernapesca(),
    ]);
    await asegurarTabla(poolSernapesca);

    const uReq = poolMain.request();
    uReq.input('id', sql.Numeric(10, 0), id);
    const uRes = await uReq.query(`
        SELECT TOP 1 LTRIM(RTRIM(usuario)) AS usuario, LTRIM(RTRIM(ISNULL(mam_cargo, ''))) AS cargo
        FROM dbo.mae_usuario
        WHERE id_usuario = @id
    `);
    const uRow = uRes.recordset[0];
    const nombreFirmante = uRow?.usuario || null;
    const cargoFinal = (cargo !== undefined && cargo !== null ? String(cargo).trim() : uRow?.cargo) || null;

    const tx = new sql.Transaction(poolSernapesca);
    await tx.begin();
    try {
        const reqBaja = new sql.Request(tx);
        reqBaja.input('id_usuario', sql.Numeric(10, 0), id);
        await reqBaja.query(`
            UPDATE ${TABLA}
            SET vigente = 0, fecha_baja = GETDATE()
            WHERE id_usuario = @id_usuario AND vigente = 1
        `);

        const reqIns = new sql.Request(tx);
        reqIns.input('id_usuario', sql.Numeric(10, 0), id);
        reqIns.input('nombre_firmante', sql.NVarChar(150), nombreFirmante);
        reqIns.input('cargo', sql.NVarChar(150), cargoFinal);
        reqIns.input('imagen', sql.NVarChar(sql.MAX), imagen);
        reqIns.input('origen', sql.VarChar(15), orig);
        reqIns.input('id_reg', sql.Numeric(10, 0), idUsuarioRegistra || null);
        await reqIns.query(`
            INSERT INTO ${TABLA} (id_usuario, nombre_firmante, cargo, imagen, origen, vigente, id_usuario_registra)
            VALUES (@id_usuario, @nombre_firmante, @cargo, @imagen, @origen, 1, @id_reg)
        `);

        await tx.commit();
        return { guardada: true };
    } catch (err) {
        await tx.rollback().catch(() => {});
        throw err;
    }
}

/**
 * Da de baja la firma vigente de un usuario en ReporteSernapesca (la conserva en historial).
 */
export async function quitarFirmaUsuario(idUsuario) {
    const id = Number(idUsuario);
    if (!Number.isInteger(id) || id <= 0) {
        const err = new Error('Usuario inválido.');
        err.status = 400;
        throw err;
    }
    const poolSernapesca = await getConnectionReporteSernapesca();
    await asegurarTabla(poolSernapesca);

    const req = poolSernapesca.request();
    req.input('id_usuario', sql.Numeric(10, 0), id);
    await req.query(`
        UPDATE ${TABLA}
        SET vigente = 0, fecha_baja = GETDATE()
        WHERE id_usuario = @id_usuario AND vigente = 1
    `);
    return { guardada: false };
}
