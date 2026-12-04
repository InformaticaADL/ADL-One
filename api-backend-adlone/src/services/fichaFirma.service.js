import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import fichasEquipoService from './fichasEquipo.service.js';
import gcDocumentosService from './gcDocumentos.service.js';
import firmaDigitalService from './firmaDigital.service.js';
import { PERMISOS_GC, puedeGc } from '../utils/permisosCalidad.js';
import { esImagen, firmaDeMuestreador } from './firmaMuestreador.js';
import { avisarEnLaApp, comoFirmante, hayTablaRecibe, insertarRecibe, leerRecibe, receptorDe, recibePorFichas, resolverRecibe } from './fichaFirmaRecibe.js';
import { aplicarHabilitacion, tieneFirmasDeUso } from './fichaFirmaHabilitacion.js';
import { FIRMO_EN_PERSONA, advertenciasDeEquipo, estadoParaQuienRecibe, faltanPorFirmar, fechaDeArea, pasosDeEntrega, puedeVerQuienRecibe } from './fichaFirmaHistorial.js';

// Fichas de equipo que se envían a firmar (migrations/add_firmas_pendientes_fichas.sql).
//
//   1. Quien prepara la ficha (asistente de Gestión de Calidad - Medio Ambiente) la revisa y la envía: crear().
//   2. Cada firmante (responsable de entrega, responsable de área) recibe una solicitud de firma: aparece en
//      "Firmas pendientes" de Solicitudes, con un aviso. Ve la ficha sin opción de guardarla ni imprimirla y la
//      firma dibujando, con su firma registrada o con el celular (QR): firmar().
//   3. Quien RECIBE el equipo, si es el muestreador que lo tiene asignado y no firmó al prepararla, la acepta desde
//      ADL SAMPLING con su firma registrada, o la rechaza (queda cancelada): aceptar() / rechazar().
//   4. Cuando firman todos, la ficha se genera con todas las firmas, se guarda en el archivo de documentos de
//      Gestión de Calidad y a quien la preparó le llega un aviso: completar().
//
// Por ahora el único tipo de ficha es la de entrega (OI-FoGe-36).

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const TEXTO_ROL = { ENTREGA: 'responsable de entrega', RESPONSABLE_AREA: 'responsable de área' };

// Campos de la ficha de entrega que viajan en la solicitud (los mismos del formulario).
const CAMPOS = ['nombre', 'marca', 'modelo', 'serie', 'codigo', 'proveedor', 'n_factura', 'fecha_factura', 'valor',
    'frecuencia_mantencion', 'fecha_adquisicion', 'area', 'seccion', 'responsable_equipo', 'fecha_recepcion',
    'observaciones', 'responsable_entrega', 'responsable_area', 'fecha_entrega', 'fecha_area'];

let hayTabla = false;
const exigirTablas = async (pool) => {
    if (hayTabla) return;
    const r = await pool.request().query("SELECT OBJECT_ID('mae_ficha_firma', 'U') AS a, OBJECT_ID('mae_ficha_firma_firmante', 'U') AS b");
    hayTabla = !!r.recordset[0]?.a && !!r.recordset[0]?.b;
    if (!hayTabla) throw error('Falta ejecutar la migración add_firmas_pendientes_fichas.sql en la base de datos.', 503);
};

const hoyYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const notificar = async (idUsuario, titulo, mensaje, idFicha) => {
    try {
        const { default: uns } = await import('./uns.service.js');
        await uns.sendWebNotification(idUsuario, titulo, mensaje, 'INFO', idFicha, 'Firmas');
    } catch (e) {
        logger.warn(`Firmas pendientes: no se pudo avisar al usuario ${idUsuario}: ${e.message}`);
    }
};

const cargarFicha = async (pool, id) => {
    const f = (await pool.request().input('id', sql.Int, Number(id)).query('SELECT * FROM mae_ficha_firma WHERE id_ficha_firma = @id')).recordset[0];
    if (!f) throw error('Solicitud de firma no encontrada', 404);
    let datos = {};
    try { datos = JSON.parse(f.datos || '{}'); } catch { datos = {}; }
    const firmantes = (await pool.request().input('id', sql.Int, Number(id))
        .query('SELECT * FROM mae_ficha_firma_firmante WHERE id_ficha_firma = @id ORDER BY id_firmante')).recordset;
    return { ...f, datos, firmantes };
};

const puedeVerPropia = (f, idUsuario) => Number(f.id_usuario_crea) === Number(idUsuario) || f.firmantes.some((x) => Number(x.id_usuario) === Number(idUsuario));

// Seguimiento de todas las solicitudes de firma: permiso GC_SEGUIMIENTO_FIRMAS (Configurar rol / permisos). Mientras
// la migración add_permiso_seguimiento_firmas.sql no lo cree, rige el rol de Gestión de Calidad (e Informática).
// Se lee de la base en cada consulta, así un cambio de permisos rige de inmediato.
const puedeSeguimiento = (pool, idUsuario) => puedeGc(pool, idUsuario, PERMISOS_GC.SEGUIMIENTO_FIRMAS);

/** Quien la envió, quien debe firmarla o quien lleva el seguimiento (solo para ver: firmar sigue siendo de cada firmante). */
// Quien recibe el equipo (el muestreador) no es usuario firmante: su firma va en la ficha (datos.firma_equipo). En el
// seguimiento cuenta igual como una firma más (la primera), para que «x de y» y «Falta:» lo incluyan siempre.
const COLS_RECIBE = `JSON_VALUE(datos, '$.responsable_equipo') AS recibe,
    CASE WHEN datos LIKE '%"firma_equipo":"data:image%' THEN 1 ELSE 0 END AS recibe_firmo`;
const firmanteRecibe = (idFicha, nombre, firmo, fecha = null) => ({
    id_ficha_firma: idFicha, rol: 'RECIBE', nombre, cargo: 'Recibe el equipo', estado: firmo ? 'FIRMADA' : 'PENDIENTE', fecha_firma: fecha,
});
/**
 * Quien recibe, como firmante (va primero: firma antes que los demás). Si se le pidió aceptar la ficha en ADL SAMPLING
 * (fila de mae_ficha_firma_recibe), manda esa (aceptada / rechazada / pendiente); si no, la firma que trae la ficha.
 */
const firmanteQueRecibe = (f, fila) => {
    const enApp = comoFirmante(fila);
    if (enApp) return { id_ficha_firma: f.id_ficha_firma, cargo: 'Recibe el equipo', ...enApp };
    return f.recibe ? firmanteRecibe(f.id_ficha_firma, f.recibe, !!f.recibe_firmo) : null;
};
const conRecibe = (f, firmantes, fila = null) => {
    const r = firmanteQueRecibe(f, fila);
    return r ? [r, ...firmantes] : firmantes;
};

const puedeVer = async (pool, f, idUsuario) => puedeVerPropia(f, idUsuario) || puedeSeguimiento(pool, idUsuario);

/** La ficha, solo si a este muestreador se le pidió aceptarla. */
const fichaDeQuienRecibe = async (pool, id, idMuestreador) => {
    await exigirTablas(pool);
    const recibe = await leerRecibe(pool, id);
    if (!recibe || Number(recibe.id_muestreador) !== Number(idMuestreador) || !puedeVerQuienRecibe(recibe)) throw error('No tiene esta ficha por recibir.', 404);
    return { f: await cargarFicha(pool, id), recibe };
};

const pdfDe = (f) => {
    const imagen = (rol) => f.firmantes.find((x) => x.rol === rol && x.estado === 'FIRMADA')?.imagen || '';
    const area = f.firmantes.find((x) => x.rol === 'RESPONSABLE_AREA');
    return fichasEquipoService.entregaPdf({ ...f.datos, ...fechaDeArea(f.datos, area), firma_entrega: imagen('ENTREGA'), firma_area: imagen('RESPONSABLE_AREA') }, null);
};

/** Quién firmó la ficha hasta ahora, como se registra en el archivo (mae_gc_documento_firma). */
const firmasParaArchivo = (f, recibe) => {
    const firmas = [];
    if (recibe?.estado === 'ACEPTADA') {
        firmas.push({ rol: 'RECIBE', tipo_firmante: 'MUESTREADOR', id_firmante: Number(recibe.id_muestreador), nombre_firmante: recibe.nombre, cargo: null, modo: 'GUARDADA', id_firma: recibe.id_firma });
    } else if (f.datos.firma_equipo) {
        firmas.push({ rol: 'RECIBE', tipo_firmante: null, id_firmante: null, nombre_firmante: f.datos.responsable_equipo || null, cargo: null, modo: 'EN_EL_MOMENTO', id_firma: null });
    }
    for (const x of f.firmantes.filter((y) => y.estado === 'FIRMADA')) {
        firmas.push({ rol: x.rol, tipo_firmante: 'USUARIO', id_firmante: x.id_usuario, nombre_firmante: x.nombre, cargo: x.cargo, modo: x.modo || 'EN_EL_MOMENTO', id_firma: x.id_firma });
    }
    return firmas;
};

/**
 * La ficha de entrega en el Archivo de Fichas, al día con sus firmas: una sola copia por solicitud de firma
 * (mae_ficha_firma.id_documento). La primera vez se adopta la que se guardó a mano para ese equipo al prepararla (si
 * la hay) o se crea; después cada firma reemplaza su PDF. Nunca interrumpe la firma: si falla, solo queda en el log.
 */
const sincronizarArchivo = async (pool, id) => {
    try {
        const f = await cargarFicha(pool, id);
        if (f.tipo_ficha !== 'ENTREGA' || f.estado !== 'PENDIENTE') return;
        const recibe = await leerRecibe(pool, id);
        const firmas = firmasParaArchivo(f, recibe);
        const pdf = await pdfDe(f);
        let idDoc = f.id_documento ? Number(f.id_documento) : null;
        if (!idDoc && f.id_equipo) {
            // La guardada a mano con «Guardar» al preparar esta misma ficha (mismo equipo y persona, hasta 3 horas de diferencia).
            idDoc = (await pool.request().input('eq', sql.Numeric(10, 0), Number(f.id_equipo))
                .input('u', sql.Numeric(10, 0), Number(f.id_usuario_crea)).input('id', sql.Int, Number(id)).query(`
                SELECT TOP 1 d.id_documento FROM mae_gc_documento d
                JOIN mae_ficha_firma ff ON ff.id_ficha_firma = @id
                WHERE d.codigo_formulario = 'OI-FoGe-36' AND d.estado = 'VIGENTE' AND d.id_entidad = @eq AND d.id_usuario = @u
                  AND ABS(DATEDIFF(MINUTE, d.fecha_creacion, ff.fecha_creacion)) <= 180
                  AND NOT EXISTS (SELECT 1 FROM mae_ficha_firma x WHERE x.id_documento = d.id_documento)
                ORDER BY ABS(DATEDIFF(SECOND, d.fecha_creacion, ff.fecha_creacion))`)).recordset[0]?.id_documento || null;
        }
        if (idDoc && (await gcDocumentosService.actualizarFichaEquipo(idDoc, { ...pdf, datos: f.datos, firmas }))) {
            if (!f.id_documento) {
                await pool.request().input('id', sql.Int, Number(id)).input('doc', sql.Int, idDoc)
                    .query('UPDATE mae_ficha_firma SET id_documento = @doc WHERE id_ficha_firma = @id');
            }
            return;
        }
        const guardada = await gcDocumentosService.guardarFichaEquipo({
            tipo: 'entrega',
            equipo: { id_equipo: f.id_equipo, codigo: f.codigo_equipo, nombre: f.nombre_equipo, sede: f.sede },
            ...pdf, datos: f.datos, usuario: { id: Number(f.id_usuario_crea), name: f.nombre_crea }, firmas,
        });
        await pool.request().input('id', sql.Int, Number(id)).input('doc', sql.Int, guardada.id_ficha)
            .query('UPDATE mae_ficha_firma SET id_documento = @doc WHERE id_ficha_firma = @id');
    } catch (e) {
        logger.warn(`Ficha de entrega ${id}: no se pudo actualizar su copia en el Archivo de Fichas: ${e.message}`);
    }
};
/** Cancelada o rechazada: su copia en el archivo queda anulada con el mismo motivo. */
const anularEnArchivo = async (pool, id, motivo, usuario = null) => {
    try {
        const doc = (await pool.request().input('id', sql.Int, Number(id))
            .query('SELECT id_documento FROM mae_ficha_firma WHERE id_ficha_firma = @id')).recordset[0]?.id_documento;
        if (doc) await gcDocumentosService.anular(doc, `Solicitud de firma cancelada: ${String(motivo || 'sin motivo').trim()}`, usuario);
    } catch (e) {
        logger.warn(`Ficha de entrega ${id}: no se pudo anular su copia en el Archivo de Fichas: ${e.message}`);
    }
};

/**
 * Firmaron quien recibe (el muestreador: en ADL SAMPLING, en persona o por QR) y el responsable de entrega (Área Técnica):
 * en ese momento se crea la Puesta en Marcha del equipo, por rellenar, sin esperar la firma del responsable de área. El
 * equipo sigue Fuera de Servicio hasta el visto bueno de Gestión de Calidad. Se crea una sola vez por ficha (si después
 * Gestión de Calidad la rechaza, la nueva la crea el rechazo). Se puede llamar después de cada firma: si aún faltan
 * firmas, o ya existe, no hace nada. Si falla, queda en el log y no corta la firma.
 */
const pedirPuestaEnMarcha = async (pool, idFicha, creador) => {
    try {
        const f = await cargarFicha(pool, idFicha);
        if (!f.id_equipo || f.estado === 'CANCELADA') return;
        if (!(await tieneFirmasDeUso(pool, idFicha, f, f.datos || {})).listas) return;
        const yaExiste = (await pool.request().input('f', sql.Int, Number(idFicha)).query(`
            IF COL_LENGTH('mae_puesta_marcha', 'id_ficha_firma') IS NOT NULL
                EXEC('SELECT TOP 1 id_puesta_marcha FROM mae_puesta_marcha WHERE id_ficha_firma = ${Number(idFicha)}')`)).recordset?.[0];
        if (yaExiste) return;
        const recibe = await leerRecibe(pool, idFicha);
        const { default: puestaMarchaService } = await import('./puestaMarcha.service.js');
        await puestaMarchaService.crearPorTraspaso({
            idEquipo: f.id_equipo, idFicha: Number(idFicha), creador,
            muestreador: recibe?.nombre || f.datos.responsable_equipo || null,
            idMuestreador: recibe?.id_muestreador || (await muestreadorQueRecibe(pool, f.id_equipo, f.datos.responsable_equipo)),
        });
    } catch (e) {
        logger.error(`Ficha de entrega ${idFicha}: no se pudo habilitar la puesta en marcha del equipo:`, e);
    }
};

/**
 * Quién recibe el equipo, cuando la recepción se firmó en persona y no hay fila de ADL SAMPLING: el muestreador que
 * figura recibiéndolo en la ficha o, si no se escribió a nadie, el que tiene asignado el equipo. Es a quien le aparece
 * la Puesta en Marcha por rellenar en la app.
 */
const muestreadorQueRecibe = async (pool, idEquipo, responsable) => {
    const limpio = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const delEquipo = (await pool.request().input('e', sql.Numeric(10, 0), Number(idEquipo)).query(`
        SELECT m.id_muestreador, m.nombre_muestreador FROM mae_equipo e JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador
        WHERE e.id_equipo = @e AND ISNULL(m.habilitado, 'S') = 'S'`)).recordset[0];
    const escrito = limpio(responsable);
    if (!escrito) return delEquipo ? Number(delEquipo.id_muestreador) : null;
    if (delEquipo && escrito === limpio(delEquipo.nombre_muestreador)) return Number(delEquipo.id_muestreador);
    // El equipo está a nombre de una base (o de otra persona) pero lo recibe un muestreador: se busca por su nombre.
    const porNombre = (await pool.request().query("SELECT id_muestreador, nombre_muestreador FROM mae_muestreador WHERE ISNULL(habilitado, 'S') = 'S'")).recordset
        .find((m) => limpio(m.nombre_muestreador) === escrito);
    return porNombre ? Number(porNombre.id_muestreador) : null;
};

/** La entrega no se hizo (anulada o rechazada): su Puesta en Marcha por rellenar se anula y el equipo vuelve a su estado. */
const anularPuestaDeLaEntrega = async (idFicha, motivo, usuario) => {
    try {
        const { default: puestaMarchaService } = await import('./puestaMarcha.service.js');
        await puestaMarchaService.anularPorTraspaso(idFicha, motivo, usuario);
    } catch (e) {
        logger.error(`Ficha de entrega ${idFicha}: no se pudo anular su puesta en marcha:`, e);
    }
};

const fichaFirmaService = {
    /** Pone al día la copia del Archivo de Fichas de una ficha de entrega en firma (también para las que ya estaban en curso). */
    async sincronizarArchivo(id) {
        const pool = await getConnection();
        await exigirTablas(pool);
        await sincronizarArchivo(pool, id);
    },

    /** Prepara y envía la ficha a firmar. body = datos de la ficha de entrega + id_equipo + id_firmante_entrega + id_firmante_area. */
    async crear(body = {}, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const idEntrega = Number(body.id_firmante_entrega);
        const idArea = Number(body.id_firmante_area);
        if (!idEntrega || !idArea) throw error('Elija el responsable de entrega y el responsable de área.');
        // Pueden ser la misma persona: entonces firma una sola vez y esa firma vale para los dos cargos.
        const lista = await fichasEquipoService.responsablesEntrega();
        const entrega = lista.find((r) => r.id_usuario === idEntrega);
        const area = lista.find((r) => r.id_usuario === idArea);
        if (!entrega || !area) throw error('Solo pueden firmar las personas de la lista de responsables de la ficha de entrega.');
        if (area.puede_area === false) throw error(`${area.nombre} firma como responsable de entrega, no como responsable de área (jefe del área).`);

        const datos = {};
        for (const c of CAMPOS) datos[c] = body[c] === undefined || body[c] === null ? '' : String(body[c]).slice(0, c === 'observaciones' ? 2000 : 300);
        datos.responsable_entrega = entrega.nombre;
        datos.responsable_area = area.nombre;
        // La firma de quien recibe el equipo (un muestreador) puede venir hecha; las demás se firman después.
        // La fecha de recepción es la de esa firma (si no se escribió otra).
        if (esImagen(body.firma_equipo)) {
            datos.firma_equipo = body.firma_equipo;
            if (!datos.fecha_recepcion) datos.fecha_recepcion = hoyYmd();
        }
        // De dónde salió: un traspaso (solicitud aplicada o «Nuevo traspaso» de G.C. MAM) o una entrega suelta.
        if (body.origen === 'TRASPASO') datos.origen = 'TRASPASO';
        // Se comprueba que la ficha se puede generar antes de enviarla a nadie.
        await fichasEquipoService.entregaPdf({ ...datos }, null);

        let idEquipo = Number(body.id_equipo) || null;
        let equipo = { codigo: datos.codigo, nombre: datos.nombre, sede: '' };
        if (idEquipo) { try { equipo = { ...equipo, ...(await fichasEquipoService.equipoBasico(idEquipo)) }; } catch { idEquipo = null; } }

        // Sin la firma de quien recibe, se le pide en ADL SAMPLING (si es el muestreador que tiene el equipo).
        const receptor = datos.firma_equipo ? null : await receptorDe(pool, idEquipo, datos.responsable_equipo);
        if (receptor && !datos.responsable_equipo) datos.responsable_equipo = receptor.nombre;

        const tx = new sql.Transaction(pool);
        await tx.begin();
        let idFicha;
        try {
            const r = await new sql.Request(tx)
                .input('eq', sql.Numeric(10, 0), idEquipo)
                .input('cod', sql.VarChar(100), String(equipo.codigo || '').slice(0, 100) || null)
                .input('nom', sql.NVarChar(200), String(equipo.nombre || '').slice(0, 200) || null)
                .input('sede', sql.VarChar(10), String(equipo.sede || '').slice(0, 10) || null)
                .input('datos', sql.NVarChar(sql.MAX), JSON.stringify(datos))
                .input('usu', sql.Numeric(10, 0), Number(usuario.id))
                .input('nomUsu', sql.NVarChar(150), usuario.name ? String(usuario.name).slice(0, 150) : null)
                .query(`INSERT INTO mae_ficha_firma (tipo_ficha, id_equipo, codigo_equipo, nombre_equipo, sede, datos, id_usuario_crea, nombre_crea)
                        OUTPUT INSERTED.id_ficha_firma
                        VALUES ('ENTREGA', @eq, @cod, @nom, @sede, @datos, @usu, @nomUsu)`);
            idFicha = r.recordset[0].id_ficha_firma;
            for (const [rol, p] of [['ENTREGA', entrega], ['RESPONSABLE_AREA', area]]) {
                await new sql.Request(tx)
                    .input('f', sql.Int, idFicha).input('rol', sql.VarChar(20), rol)
                    .input('u', sql.Numeric(10, 0), p.id_usuario)
                    .input('n', sql.NVarChar(150), p.nombre).input('c', sql.NVarChar(150), p.cargo || null)
                    .query('INSERT INTO mae_ficha_firma_firmante (id_ficha_firma, rol, id_usuario, nombre, cargo) VALUES (@f, @rol, @u, @n, @c)');
            }
            if (receptor) await insertarRecibe(tx, idFicha, receptor);
            await tx.commit();
        } catch (e) {
            await tx.rollback();
            throw e;
        }
        if (receptor) await avisarEnLaApp(receptor.id_muestreador, 'Documento por firmar', `Revise y firme la ficha de entrega de ${equipo.codigo || datos.nombre} en Documentos.`);

        // Un aviso por persona (si es la misma en los dos cargos, uno solo que nombra ambos).
        const avisados = new Map();
        for (const [rol, p] of [['ENTREGA', entrega], ['RESPONSABLE_AREA', area]]) {
            avisados.set(p.id_usuario, [...(avisados.get(p.id_usuario) || []), TEXTO_ROL[rol]]);
        }
        for (const [idUsuario, roles] of avisados) {
            await notificar(idUsuario, 'Firma pendiente: ficha de entrega',
                `${usuario.name || 'Gestión de Calidad'} le envió la ficha de entrega de ${equipo.codigo || datos.nombre} para que la firme como ${roles.join(' y ')}.`, idFicha);
        }
        // Sin la firma de quien recibe y la del responsable de entrega, el equipo queda Fuera de Servicio (fichaFirmaHabilitacion.js).
        await aplicarHabilitacion(pool, idFicha, Number(usuario.id));
        // Si esas dos firmas ya están al preparar la ficha, se crea su Puesta en Marcha (si no, al completarse; ver `firmar`/`aceptar`).
        await pedirPuestaEnMarcha(pool, idFicha, usuario);
        // Una sola copia en el Archivo de Fichas, que se irá actualizando con cada firma.
        await sincronizarArchivo(pool, idFicha);
        return { id_ficha_firma: idFicha, pide_en_app: receptor?.nombre || null };
    },

    /** Solicitudes de firma que esta persona tiene por firmar. */
    async pendientes(usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const r = await pool.request().input('u', sql.Numeric(10, 0), Number(usuario.id)).query(`
            SELECT f.id_ficha_firma, f.tipo_ficha, f.codigo_equipo, f.nombre_equipo, f.nombre_crea, f.fecha_creacion, fm.rol,
                   (SELECT COUNT(*) FROM mae_ficha_firma_firmante x WHERE x.id_ficha_firma = f.id_ficha_firma AND x.estado = 'FIRMADA') AS firmadas,
                   (SELECT COUNT(*) FROM mae_ficha_firma_firmante x WHERE x.id_ficha_firma = f.id_ficha_firma) AS total,
                   JSON_VALUE(f.datos, '$.responsable_equipo') AS recibe,
                   CASE WHEN f.datos LIKE '%"firma_equipo":"data:image%' THEN 1 ELSE 0 END AS recibe_firmo
            FROM mae_ficha_firma f
            JOIN mae_ficha_firma_firmante fm ON fm.id_ficha_firma = f.id_ficha_firma
            WHERE f.estado = 'PENDIENTE' AND fm.id_usuario = @u AND fm.estado = 'PENDIENTE'
            ORDER BY f.fecha_creacion DESC`);
        // Una persona puede ser a la vez responsable de entrega y de área: se muestra una sola vez, con sus cargos.
        const porFicha = new Map();
        const reciben = await recibePorFichas(pool, r.recordset.map((x) => x.id_ficha_firma));
        for (const { recibe, recibe_firmo, ...x } of r.recordset) {
            const q = firmanteQueRecibe({ id_ficha_firma: x.id_ficha_firma, recibe, recibe_firmo }, reciben.get(x.id_ficha_firma));
            if (q && !porFicha.has(x.id_ficha_firma)) { x.total += 1; if (q.estado === 'FIRMADA') x.firmadas += 1; }
            const previo = porFicha.get(x.id_ficha_firma);
            if (previo) previo.roles.push(x.rol); else porFicha.set(x.id_ficha_firma, { ...x, roles: [x.rol] });
        }
        return [...porFicha.values()];
    },

    /** Cuántas firmas tiene pendientes (para el contador). 0 si aún no existen las tablas. */
    async contar(usuario) {
        try { return (await this.pendientes(usuario)).length; } catch (e) { if (e.statusCode === 503) return 0; throw e; }
    },

    /**
     * Enviadas: las fichas que esta persona preparó y las que ya firmó (su firma ya va enviada), con el estado de cada
     * firma para ver quién falta. `mi_parte` dice qué hizo en cada una.
     */
    async enviadas(usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const fichas = (await pool.request().input('u', sql.Numeric(10, 0), Number(usuario.id)).query(`
            SELECT TOP 100 id_ficha_firma, tipo_ficha, codigo_equipo, nombre_equipo, estado, fecha_creacion, fecha_completa, id_documento, motivo_cancelacion,
                   nombre_crea, CAST(CASE WHEN id_usuario_crea = @u THEN 1 ELSE 0 END AS BIT) AS la_preparo,
                   ${COLS_RECIBE}
            FROM mae_ficha_firma f
            WHERE id_usuario_crea = @u
               OR EXISTS (SELECT 1 FROM mae_ficha_firma_firmante x WHERE x.id_ficha_firma = f.id_ficha_firma AND x.id_usuario = @u AND x.estado = 'FIRMADA')
            ORDER BY fecha_creacion DESC`)).recordset;
        if (!fichas.length) return [];
        const ids = fichas.map((f) => Number(f.id_ficha_firma)).join(',');
        const firmantes = (await pool.request().query(`
            SELECT id_ficha_firma, rol, nombre, cargo, estado, fecha_firma, id_usuario FROM mae_ficha_firma_firmante WHERE id_ficha_firma IN (${ids}) ORDER BY id_firmante`)).recordset;
        const reciben = await recibePorFichas(pool, fichas.map((f) => f.id_ficha_firma));
        return fichas.map(({ recibe, recibe_firmo, la_preparo, ...f }) => {
            const suyos = firmantes.filter((x) => x.id_ficha_firma === f.id_ficha_firma);
            return {
                ...f,
                mi_parte: {
                    preparo: !!la_preparo,
                    firmo_como: suyos.filter((x) => Number(x.id_usuario) === Number(usuario.id) && x.estado === 'FIRMADA').map((x) => x.rol),
                },
                firmantes: conRecibe({ ...f, recibe, recibe_firmo }, suyos.map(({ id_usuario, ...x }) => x), reciben.get(f.id_ficha_firma)),
            };
        });
    },

    /**
     * Seguimiento para Gestión de Calidad: todas las solicitudes de firma (de cualquiera que las haya enviado),
     * con el estado de cada firma. Solo lectura.
     */
    /** ¿Ve esta persona el seguimiento de firmas? (decide si Solicitudes muestra la carpeta). */
    async accesoSeguimiento(usuario) {
        const pool = await getConnection();
        return !!(await puedeSeguimiento(pool, usuario.id));
    },

    async seguimiento(usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        if (!(await puedeSeguimiento(pool, usuario.id))) throw error('No tiene el permiso de seguimiento de firmas (GC_SEGUIMIENTO_FIRMAS).', 403);
        const fichas = (await pool.request().query(`
            SELECT TOP 500 id_ficha_firma, tipo_ficha, codigo_equipo, nombre_equipo, estado, fecha_creacion, fecha_completa,
                   id_documento, motivo_cancelacion, nombre_crea, ${COLS_RECIBE}
            FROM mae_ficha_firma ORDER BY fecha_creacion DESC`)).recordset;
        if (!fichas.length) return [];
        const ids = fichas.map((f) => Number(f.id_ficha_firma)).join(',');
        const firmantes = (await pool.request().query(`
            SELECT id_ficha_firma, rol, nombre, cargo, estado, fecha_firma FROM mae_ficha_firma_firmante WHERE id_ficha_firma IN (${ids}) ORDER BY id_firmante`)).recordset;
        const reciben = await recibePorFichas(pool, fichas.map((f) => f.id_ficha_firma));
        return fichas.map(({ recibe, recibe_firmo, ...f }) => ({
            ...f,
            firmantes: conRecibe({ ...f, recibe, recibe_firmo }, firmantes.filter((x) => x.id_ficha_firma === f.id_ficha_firma), reciben.get(f.id_ficha_firma)),
        }));
    },

    /**
     * Traspasos de equipo (G.C. MAM): todas las fichas de entrega enviadas a firmar, con quien recibe y el estado de
     * cada firma. COMPLETA = firmaron todos; PENDIENTE = en proceso. El permiso lo pide la ruta.
     * Las imágenes de firma no se leen: solo se mira si la de quien recibe ya está puesta.
     */
    async traspasos() {
        const pool = await getConnection();
        await exigirTablas(pool);
        const fichas = (await pool.request().query(`
            SELECT TOP 1000 id_ficha_firma, id_equipo, codigo_equipo, nombre_equipo, sede, estado, fecha_creacion,
                   fecha_completa, motivo_cancelacion, nombre_crea,
                   JSON_VALUE(datos, '$.responsable_equipo') AS recibe,
                   JSON_VALUE(datos, '$.fecha_entrega') AS fecha_entrega,
                   JSON_VALUE(datos, '$.origen') AS origen,
                   CASE WHEN datos LIKE '%"firma_equipo":"data:image%' THEN 1 ELSE 0 END AS recibe_firmo
            FROM mae_ficha_firma WHERE tipo_ficha = 'ENTREGA' ORDER BY fecha_creacion DESC`)).recordset;
        if (!fichas.length) return [];
        const ids = fichas.map((f) => Number(f.id_ficha_firma)).join(',');
        const firmantes = (await pool.request().query(`
            SELECT id_ficha_firma, rol, nombre, cargo, estado, fecha_firma FROM mae_ficha_firma_firmante WHERE id_ficha_firma IN (${ids}) ORDER BY id_firmante`)).recordset;
        return fichas.map((f) => ({
            ...f,
            recibe_firmo: !!f.recibe_firmo,
            firmantes: firmantes.filter((x) => x.id_ficha_firma === f.id_ficha_firma),
        }));
    },

    /** PDF de un traspaso para G.C. MAM (el permiso lo pide la ruta): como está, o el archivado si ya está completo. */
    async pdfTraspaso(id) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = await cargarFicha(pool, id);
        if (f.tipo_ficha !== 'ENTREGA') throw error('No es una ficha de entrega.', 404);
        if (f.estado === 'COMPLETA' && f.id_documento) return gcDocumentosService.pdf(f.id_documento);
        return pdfDe(f);
    },

    /** Detalle para quien debe firmar, quien la envió o Gestión de Calidad (sin imágenes de firma). */
    async obtener(id, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = await cargarFicha(pool, id);
        if (!(await puedeVer(pool, f, usuario.id))) throw error('No tiene acceso a esta solicitud de firma.', 403);
        const mios = f.firmantes.filter((x) => Number(x.id_usuario) === Number(usuario.id) && x.estado === 'PENDIENTE');
        const mio = mios[0];
        const recibe = await leerRecibe(pool, id);
        const enApp = recibe?.estado === 'PENDIENTE';
        return {
            id_ficha_firma: f.id_ficha_firma,
            tipo_ficha: f.tipo_ficha,
            estado: f.estado,
            codigo_equipo: f.codigo_equipo,
            nombre_equipo: f.nombre_equipo,
            nombre_crea: f.nombre_crea,
            fecha_creacion: f.fecha_creacion,
            fecha_completa: f.fecha_completa,
            id_documento: f.id_documento,
            motivo_cancelacion: f.motivo_cancelacion,
            es_creador: Number(f.id_usuario_crea) === Number(usuario.id),
            puede_firmar: f.estado === 'PENDIENTE' && !!mio,
            mi_rol: mio?.rol || null,
            mis_roles: mios.map((x) => x.rol),
            // Quien firma como responsable de entrega también pide la firma de quien recibe el equipo (con el celular).
            requiere_firma_equipo: f.estado === 'PENDIENTE' && mios.some((x) => x.rol === 'ENTREGA') && !f.datos.firma_equipo && !enApp,
            firma_equipo_en_app: f.estado === 'PENDIENTE' && enApp,
            responsable_equipo: f.datos.responsable_equipo || '',
            fecha_entrega: f.datos.fecha_entrega || '',
            observaciones: f.datos.observaciones || '',
            firmantes: conRecibe(
                { id_ficha_firma: f.id_ficha_firma, recibe: f.datos.responsable_equipo || '', recibe_firmo: !!f.datos.firma_equipo },
                f.firmantes.map((x) => ({ rol: x.rol, nombre: x.nombre, cargo: x.cargo, estado: x.estado, modo: x.modo, fecha_firma: x.fecha_firma })),
                recibe,
            ),
        };
    },

    /** PDF de la ficha como está (con las firmas hechas hasta ahora); completa, el archivado. Solo lectura. */
    async pdf(id, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = await cargarFicha(pool, id);
        if (!(await puedeVer(pool, f, usuario.id))) throw error('No tiene acceso a esta solicitud de firma.', 403);
        if (f.estado === 'COMPLETA' && f.id_documento) return gcDocumentosService.pdf(f.id_documento);
        return pdfDe(f);
    },

    /**
     * Vista previa de la ficha con las firmas que esta persona está poniendo (aún sin guardar): la suya (dibujada,
     * registrada o del celular) y la de quien recibe el equipo. Sirve para ver la ficha como quedaría mientras se firma.
     */
    async pdfProvisional(id, usuario, { imagen, usarRegistrada = false, imagenEquipo } = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = await cargarFicha(pool, id);
        if (!(await puedeVer(pool, f, usuario.id))) throw error('No tiene acceso a esta solicitud de firma.', 403);
        if (f.estado !== 'PENDIENTE') return this.pdf(id, usuario);
        const mios = f.firmantes.filter((x) => Number(x.id_usuario) === Number(usuario.id) && x.estado === 'PENDIENTE');
        let propia = '';
        if (usarRegistrada) propia = (await firmaDigitalService.vigente('USUARIO', usuario.id))?.imagen || '';
        else if (esImagen(imagen)) propia = imagen;
        const de = (rol) => {
            const fila = f.firmantes.find((x) => x.rol === rol);
            if (fila?.estado === 'FIRMADA') return fila.imagen || '';
            return propia && mios.some((m) => m.rol === rol) ? propia : '';
        };
        const equipo = f.datos.firma_equipo || (mios.some((m) => m.rol === 'ENTREGA') && esImagen(imagenEquipo) ? imagenEquipo : '');
        const area = f.firmantes.find((x) => x.rol === 'RESPONSABLE_AREA');
        const firmandoArea = propia && mios.some((m) => m.rol === 'RESPONSABLE_AREA') ? hoyYmd() : null;
        return fichasEquipoService.entregaPdf({ ...f.datos, ...fechaDeArea(f.datos, area, firmandoArea), firma_equipo: equipo, firma_entrega: de('ENTREGA'), firma_area: de('RESPONSABLE_AREA') }, null);
    },

    /** Firma la ficha quien la tiene pendiente: con su firma registrada o con la imagen que llega (dibujada o del celular). */
    async firmar(id, usuario, { imagen, usarRegistrada = false, imagenEquipo } = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = await cargarFicha(pool, id);
        if (f.estado !== 'PENDIENTE') throw error(f.estado === 'COMPLETA' ? 'Esta ficha ya tiene todas sus firmas.' : 'Esta solicitud de firma fue cancelada.', 409);
        // Si es responsable de entrega y de área a la vez, su firma vale para los dos cargos.
        const mios = f.firmantes.filter((x) => Number(x.id_usuario) === Number(usuario.id) && x.estado === 'PENDIENTE');
        if (!mios.length) throw error('No tiene una firma pendiente en esta ficha.', 403);

        // El responsable de entrega entrega el equipo y le pide su firma a quien lo recibe: sin ella no se firma.
        // Si se le pidió en ADL SAMPLING no hace falta aquí; si igual firma en persona, vale esa firma.
        const enApp = (await leerRecibe(pool, id))?.estado === 'PENDIENTE';
        const entregaEllos = mios.some((x) => x.rol === 'ENTREGA') && !f.datos.firma_equipo;
        const pideEquipo = entregaEllos && (!enApp || esImagen(imagenEquipo));
        if (pideEquipo && !esImagen(imagenEquipo)) throw error('Falta la firma del responsable del equipo (quien recibe). Pídasela con el celular o fírmela en pantalla.');

        let img = imagen;
        let modo = 'EN_EL_MOMENTO';
        let idFirma = null;
        if (usarRegistrada) {
            const g = await firmaDigitalService.vigente('USUARIO', usuario.id);
            if (!g?.imagen) throw error('No tiene una firma registrada. Registre su firma en su Perfil o firme en pantalla.');
            img = g.imagen; modo = 'GUARDADA'; idFirma = g.id_firma;
        }
        if (!esImagen(img)) throw error('La firma debe ser una imagen PNG o JPG de tamaño razonable.');

        // La firma de quien recibe queda en los datos de la ficha (va en el PDF final), y la fecha de recepción
        // se completa sola con la de su firma.
        if (pideEquipo) {
            const conRecepcion = { ...f.datos, firma_equipo: imagenEquipo, fecha_recepcion: f.datos.fecha_recepcion || hoyYmd() };
            await pool.request().input('id', sql.Int, Number(id)).input('datos', sql.NVarChar(sql.MAX), JSON.stringify(conRecepcion))
                .query('UPDATE mae_ficha_firma SET datos = @datos WHERE id_ficha_firma = @id');
            f.datos = conRecepcion;
            if (enApp) await resolverRecibe(pool, id, 'ANULADA', { motivo: FIRMO_EN_PERSONA });
        }
        for (const m of mios) {
            await pool.request()
                .input('id', sql.Int, m.id_firmante).input('img', sql.NVarChar(sql.MAX), img)
                .input('modo', sql.VarChar(15), modo).input('idFirma', sql.Int, idFirma)
                .query(`UPDATE mae_ficha_firma_firmante SET estado = 'FIRMADA', imagen = @img, modo = @modo, id_firma = @idFirma, fecha_firma = GETDATE()
                        WHERE id_firmante = @id AND estado = 'PENDIENTE'`);
        }

        // Con la firma de quien recibe y la del responsable de entrega se crea la Puesta en Marcha; el equipo sigue Fuera de
        // Servicio hasta el visto bueno de Gestión de Calidad.
        await aplicarHabilitacion(pool, Number(id), Number(usuario.id));
        await pedirPuestaEnMarcha(pool, Number(id), usuario);
        const idsMios = new Set(mios.map((m) => m.id_firmante));
        const faltaRecibe = (await leerRecibe(pool, id))?.estado === 'PENDIENTE' ? 1 : 0;
        const faltan = f.firmantes.filter((x) => x.estado === 'PENDIENTE' && !idsMios.has(x.id_firmante)).length + faltaRecibe;
        if (faltan > 0) {
            await sincronizarArchivo(pool, id);
            return { completa: false, faltan };
        }
        try {
            await this.completar(id);
            return { completa: true, faltan: 0 };
        } catch (e) {
            logger.error(`Firmas pendientes: la ficha ${id} tiene todas las firmas pero no se pudo guardar:`, e);
            return { completa: false, faltan: 0, error: 'Todas las firmas están hechas, pero no se pudo guardar la ficha. Avise a Gestión de Calidad.' };
        }
    },

    /** Con todas las firmas: genera la ficha final, la guarda en el archivo y avisa a quien la preparó. */
    async completar(id) {
        const pool = await getConnection();
        const f = await cargarFicha(pool, id);
        if (f.estado !== 'PENDIENTE') return;
        const recibe = await leerRecibe(pool, id);
        if (recibe?.estado === 'PENDIENTE' || f.firmantes.some((x) => x.estado !== 'FIRMADA')) return;
        const de = (rol) => f.firmantes.find((x) => x.rol === rol);
        const creador = { id: Number(f.id_usuario_crea), name: f.nombre_crea };
        const body = { ...f.datos, ...fechaDeArea(f.datos, de('RESPONSABLE_AREA')), firma_entrega: de('ENTREGA')?.imagen || '', firma_area: de('RESPONSABLE_AREA')?.imagen || '' };
        const pdf = await fichasEquipoService.entregaPdf(body, creador);
        const firmas = [];
        if (recibe?.estado === 'ACEPTADA') {
            firmas.push({ rol: 'RECIBE', tipo_firmante: 'MUESTREADOR', id_firmante: Number(recibe.id_muestreador), nombre_firmante: recibe.nombre, cargo: null, modo: 'GUARDADA', id_firma: recibe.id_firma });
        } else if (f.datos.firma_equipo) {
            firmas.push({ rol: 'RECIBE', tipo_firmante: null, id_firmante: null, nombre_firmante: f.datos.responsable_equipo || null, cargo: null, modo: 'EN_EL_MOMENTO', id_firma: null });
        }
        for (const x of f.firmantes) {
            firmas.push({ rol: x.rol, tipo_firmante: 'USUARIO', id_firmante: x.id_usuario, nombre_firmante: x.nombre, cargo: x.cargo, modo: x.modo || 'EN_EL_MOMENTO', id_firma: x.id_firma });
        }
        // La copia que se fue actualizando con cada firma queda como la final; si no la hay, se crea.
        const actualizada = f.id_documento
            ? await gcDocumentosService.actualizarFichaEquipo(f.id_documento, { ...pdf, datos: body, firmas })
            : false;
        const guardada = actualizada
            ? { id_ficha: Number(f.id_documento) }
            : await gcDocumentosService.guardarFichaEquipo({
                tipo: 'entrega',
                equipo: { id_equipo: f.id_equipo, codigo: f.codigo_equipo, nombre: f.nombre_equipo, sede: f.sede },
                ...pdf, datos: body, usuario: creador, firmas,
            });
        await pool.request().input('id', sql.Int, Number(id)).input('doc', sql.Int, guardada.id_ficha)
            .query("UPDATE mae_ficha_firma SET estado = 'COMPLETA', fecha_completa = GETDATE(), id_documento = @doc WHERE id_ficha_firma = @id");
        await aplicarHabilitacion(pool, Number(id), creador.id || null);
        await pedirPuestaEnMarcha(pool, Number(id), { id: creador.id, name: creador.name });
        await notificar(creador.id, 'Ficha de entrega firmada',
            `Todos firmaron la ficha de entrega de ${f.codigo_equipo || f.nombre_equipo}. Quedó guardada en el archivo de fichas del equipo.`, Number(id));
        // Recepción en el historial. La Puesta en Marcha se pidió al completarse las firmas de quien recibe y de entrega.
        await fichasEquipoService.registrarRecepcion(f.id_equipo, recibe?.estado === 'ACEPTADA' ? { ...f.datos, firma_equipo: 'app', responsable_equipo: recibe.nombre } : f.datos, creador);
    },

    /**
     * La anula quien la envió (mientras falten firmas). Desde Traspaso de Equipos (`desdeTraspasos`, el permiso lo pide la
     * ruta) la anula también Gestión de Calidad MAM, aunque no la haya enviado: queda quién y la observación (obligatoria).
     */
    async cancelar(id, usuario, motivo = '', { desdeTraspasos = false } = {}) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = await cargarFicha(pool, id);
        const esCreador = Number(f.id_usuario_crea) === Number(usuario.id);
        if (!esCreador && !desdeTraspasos) throw error('Solo quien envió la ficha puede cancelarla.', 403);
        if (desdeTraspasos && f.tipo_ficha !== 'ENTREGA') throw error('No es una ficha de traspaso.', 404);
        if (f.estado !== 'PENDIENTE') {
            throw error(f.estado === 'COMPLETA'
                ? 'El traspaso ya está completo (firmaron todos): no se puede anular.'
                : 'Ya está anulada.', 409);
        }
        const obs = String(motivo || '').replace(/\s+/g, ' ').trim();
        if (obs.length < 3) throw error('Escriba la observación de la anulación: es obligatoria.');
        // Si la anula otra persona (desde Traspaso de Equipos), queda su nombre junto a la observación.
        const m = (esCreador ? obs : `${usuario.name || 'Gestión de Calidad'}: ${obs}`).slice(0, 300);
        const upd = await pool.request().input('id', sql.Int, Number(id)).input('m', sql.NVarChar(300), m)
            .query("UPDATE mae_ficha_firma SET estado = 'CANCELADA', motivo_cancelacion = @m, fecha_cancelacion = GETDATE() WHERE id_ficha_firma = @id AND estado = 'PENDIENTE'");
        if (!upd.rowsAffected[0]) throw error('La ficha cambió mientras la anulaba; actualice la lista.', 409);
        await anularEnArchivo(pool, id, m, usuario);
        const avisar = new Set(f.firmantes.filter((p) => p.estado === 'PENDIENTE').map((x) => Number(x.id_usuario)));
        if (!esCreador && f.id_usuario_crea) avisar.add(Number(f.id_usuario_crea));
        avisar.delete(Number(usuario.id));
        for (const idU of avisar) {
            await notificar(idU, 'Firma cancelada', `Se anuló la ficha de entrega de ${f.codigo_equipo || f.nombre_equipo}. Observación: ${m}`, Number(id));
        }
        const recibe = await leerRecibe(pool, id);
        if (recibe && await resolverRecibe(pool, id, 'ANULADA', { motivo: m })) {
            await avisarEnLaApp(recibe.id_muestreador, 'Entrega cancelada', `Se canceló la ficha de entrega de ${f.codigo_equipo || f.nombre_equipo}: ya no debe aceptarla.`);
        }
        await anularPuestaDeLaEntrega(Number(id), `Entrega anulada. ${m}`, usuario);
        await aplicarHabilitacion(pool, Number(id), Number(usuario.id)); // la entrega no se hizo: el equipo vuelve
    },

    /** Equipos que este muestreador tiene por aceptar (desde ADL SAMPLING). */
    async pendientesMuestreador(idMuestreador) {
        const pool = await getConnection();
        await exigirTablas(pool);
        if (!(await hayTablaRecibe(pool))) return { firma_registrada: false, fichas: [] };
        const r = await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador)).query(`
            SELECT f.id_ficha_firma, f.id_equipo, f.codigo_equipo, f.nombre_equipo, f.nombre_crea, f.fecha_creacion
            FROM mae_ficha_firma_recibe r JOIN mae_ficha_firma f ON f.id_ficha_firma = r.id_ficha_firma
            WHERE r.id_muestreador = @m AND r.estado = 'PENDIENTE' AND f.estado = 'PENDIENTE'
            ORDER BY f.fecha_creacion DESC`);
        return { firma_registrada: !!(await firmaDeMuestreador(pool, idMuestreador)), fichas: r.recordset };
    },

    async pdfMuestreador(id, idMuestreador) {
        const pool = await getConnection();
        const { f } = await fichaDeQuienRecibe(pool, id, idMuestreador);
        if (f.estado === 'COMPLETA' && f.id_documento) return gcDocumentosService.pdf(f.id_documento);
        return pdfDe(f);
    },

    /** Quien recibe acepta el equipo: se pone su firma registrada, sin dibujarla. */
    async aceptar(id, idMuestreador) {
        const pool = await getConnection();
        const { f, recibe } = await fichaDeQuienRecibe(pool, id, idMuestreador);
        if (recibe.estado === 'ACEPTADA') return { completa: f.estado === 'COMPLETA' };
        if (f.estado !== 'PENDIENTE' || recibe.estado !== 'PENDIENTE') throw error('Esta ficha ya no está pendiente.', 409);
        const firma = await firmaDeMuestreador(pool, idMuestreador);
        if (!firma) throw error('Aún no tiene una firma registrada. Regístrela una vez en su perfil y vuelva a aceptar.', 422);
        if (!(await resolverRecibe(pool, id, 'ACEPTADA', { idFirma: firma.idFirma }))) throw error('Esta ficha ya no está pendiente.', 409);

        const datos = { ...f.datos, firma_equipo: firma.imagen, fecha_recepcion: f.datos.fecha_recepcion || hoyYmd() };
        await pool.request().input('id', sql.Int, Number(id)).input('datos', sql.NVarChar(sql.MAX), JSON.stringify(datos))
            .query('UPDATE mae_ficha_firma SET datos = @datos WHERE id_ficha_firma = @id');
        await notificar(Number(f.id_usuario_crea), 'Equipo aceptado',
            `${recibe.nombre} aceptó la entrega de ${f.codigo_equipo || f.nombre_equipo} desde ADL SAMPLING.`, Number(id));
        // Firmó la recepción: si ya firmó también el responsable de entrega, se crea su Puesta en Marcha (la rellena desde ADL SAMPLING).
        await aplicarHabilitacion(pool, Number(id), Number(f.id_usuario_crea) || null);
        await pedirPuestaEnMarcha(pool, Number(id), { id: Number(f.id_usuario_crea), name: f.nombre_crea });
        const faltan = faltanPorFirmar(f.firmantes);
        if (faltan.length) {
            await sincronizarArchivo(pool, id);
            return { completa: false, faltan };
        }
        try {
            await this.completar(id);
            return { completa: true };
        } catch (e) {
            logger.error(`Firmas pendientes: la ficha ${id} tiene todas las firmas pero no se pudo guardar:`, e);
            return { completa: false };
        }
    },

    /** Quien recibe rechaza (no tiene el equipo, no corresponde…): la ficha queda cancelada con su motivo. */
    async rechazar(id, idMuestreador, motivo = '') {
        const pool = await getConnection();
        const { f, recibe } = await fichaDeQuienRecibe(pool, id, idMuestreador);
        const m = String(motivo || '').trim();
        if (m.length < 5) throw error('Escriba el motivo del rechazo.');
        if (f.estado !== 'PENDIENTE' || !(await resolverRecibe(pool, id, 'RECHAZADA', { motivo: m }))) throw error('Esta ficha ya no está pendiente.', 409);
        const texto = `Rechazada por ${recibe.nombre}: ${m}`.slice(0, 300);
        await pool.request().input('id', sql.Int, Number(id)).input('m', sql.NVarChar(300), texto)
            .query("UPDATE mae_ficha_firma SET estado = 'CANCELADA', motivo_cancelacion = @m, fecha_cancelacion = GETDATE() WHERE id_ficha_firma = @id");
        await anularEnArchivo(pool, id, texto);
        const avisar = new Set([Number(f.id_usuario_crea), ...f.firmantes.filter((x) => x.estado === 'PENDIENTE').map((x) => Number(x.id_usuario))]);
        for (const idUsuario of avisar) {
            await notificar(idUsuario, 'Entrega de equipo rechazada', `${f.codigo_equipo || f.nombre_equipo}. ${texto}`, Number(id));
        }
        await anularPuestaDeLaEntrega(Number(id), `Entrega rechazada. ${texto}`, { id: Number(f.id_usuario_crea), name: recibe.nombre });
        await aplicarHabilitacion(pool, Number(id), Number(f.id_usuario_crea) || null); // la entrega no se hizo: el equipo vuelve
    },

    /** Las fichas que este muestreador ya respondió (o que se cancelaron), con quién firmó, cuándo y quién falta. */
    async historialMuestreador(idMuestreador) {
        const pool = await getConnection();
        await exigirTablas(pool);
        if (!(await hayTablaRecibe(pool))) return [];
        const filas = (await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador)).query(`
            SELECT TOP 100 f.id_ficha_firma, f.id_equipo, f.codigo_equipo, f.nombre_equipo, f.nombre_crea, f.estado AS estado_ficha, f.motivo_cancelacion,
                   CONVERT(varchar(16), f.fecha_creacion, 120) AS fecha_creacion,
                   r.nombre, r.estado, r.motivo, CONVERT(varchar(16), r.fecha_respuesta, 120) AS fecha_respuesta
            FROM mae_ficha_firma_recibe r JOIN mae_ficha_firma f ON f.id_ficha_firma = r.id_ficha_firma
            WHERE r.id_muestreador = @m AND NOT (r.estado = 'PENDIENTE' AND f.estado = 'PENDIENTE')
            ORDER BY ISNULL(r.fecha_respuesta, f.fecha_creacion) DESC`)).recordset;
        if (!filas.length) return [];
        const ids = filas.map((x) => Number(x.id_ficha_firma)).join(',');
        const firmantes = (await pool.request().query(`
            SELECT id_ficha_firma, rol, nombre, estado, CONVERT(varchar(16), fecha_firma, 120) AS fecha_firma
            FROM mae_ficha_firma_firmante WHERE id_ficha_firma IN (${ids}) ORDER BY id_firmante`)).recordset;
        return filas.map((x) => {
            const estado = estadoParaQuienRecibe(x.estado_ficha, x);
            const suyos = firmantes.filter((p) => p.id_ficha_firma === x.id_ficha_firma);
            return {
                id_ficha_firma: x.id_ficha_firma,
                id_equipo: x.id_equipo,
                codigo_equipo: x.codigo_equipo,
                nombre_equipo: x.nombre_equipo,
                estado,
                motivo: estado === 'RECHAZADO' ? x.motivo : estado === 'CANCELADO' ? x.motivo_cancelacion : null,
                fecha: x.fecha_respuesta || x.fecha_creacion,
                puede_ver: puedeVerQuienRecibe(x),
                pasos: pasosDeEntrega(x, suyos, x),
            };
        }).filter((x) => x.estado);
    },

    /** Motivos para revisar el equipo antes de enviar su ficha de entrega a firmar (no impide enviarla). */
    async advertencias(idEquipo, responsable) {
        if (!Number(idEquipo)) return [];
        const pool = await getConnection();
        const e = (await pool.request().input('e', sql.Numeric(10, 0), Number(idEquipo)).query(`
            SELECT e.Estado, e.habilitado, e.modalidad_control, CONVERT(varchar(10), e.Siguiente_verificacion, 23) AS siguiente_verificacion,
                   m.nombre_muestreador AS nombre_asignado
            FROM mae_equipo e LEFT JOIN mae_muestreador m ON m.id_muestreador = e.id_muestreador WHERE e.id_equipo = @e`)).recordset[0];
        return advertenciasDeEquipo(e, responsable, hoyYmd());
    },

    /** ¿Esta persona tiene esta ficha pendiente de firma? (para generar su código QR) */
    async validarFirmante(id, usuario) {
        const pool = await getConnection();
        await exigirTablas(pool);
        const f = await cargarFicha(pool, id);
        const mios = f.firmantes.filter((x) => Number(x.id_usuario) === Number(usuario.id) && x.estado === 'PENDIENTE');
        if (f.estado !== 'PENDIENTE' || !mios.length) throw error('No tiene una firma pendiente en esta ficha.', 403);
        return {
            rol: mios[0].rol, roles: mios.map((x) => x.rol), nombre: mios[0].nombre, codigo_equipo: f.codigo_equipo,
            requiere_firma_equipo: mios.some((x) => x.rol === 'ENTREGA') && !f.datos.firma_equipo,
            responsable_equipo: f.datos.responsable_equipo || '',
        };
    },
};

export default fichaFirmaService;
