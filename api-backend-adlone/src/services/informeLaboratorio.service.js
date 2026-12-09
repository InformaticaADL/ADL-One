import { randomUUID } from 'node:crypto';
import sql from 'mssql';
import { getConnection } from '../config/database.js';
import logger from '../utils/logger.js';
import gemUsuariosService from './gemUsuarios.service.js';
import fichaService from './ficha.service.js';
import { clave, compararInforme, versionSiguiente, normalizarOi, oiConSufijo, textoDeCambios, MINUTOS_PARA_CORREGIR } from '../utils/informeLab.js';

// Número de informe de laboratorio por parámetro (Muestreos completados, GEM). Tablas: migrations/2026-11-30-informe-laboratorio.sql.
// El informe es el de un OI: en Certificación ASC un OI cubre todos los puntos de la visita; en los demás programas cada muestreo tiene el suyo.
// Mientras no tiene OI, el informe es el del muestreo solo y sus cambios no llevan sufijo.

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const ACCION = 'INFORME_LABORATORIO';

const SELECT_AGENDA = `
    SELECT a.id_agendamam, a.id_fichaingresoservicio, LTRIM(RTRIM(ISNULL(a.caso_adlab, ''))) AS oi, f.id_empresa, LTRIM(RTRIM(ISNULL(f.ma_punto_muestreo, ''))) AS punto
    FROM App_Ma_Agenda_MUESTREOS a INNER JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio`;

const lista = (agendas) => agendas.map((a) => Number(a.id_agendamam)).join(',');

/** El muestreo pedido y todos los que comparten su informe. `req` crea consultas (de la base o de una transacción). */
const leerInforme = async (req, idAgendamam) => {
    const propio = (await req().input('id', sql.Numeric(10, 0), Number(idAgendamam)).query(`${SELECT_AGENDA} WHERE a.id_agendamam = @id`)).recordset[0];
    if (!propio) throw error('No se encontró el muestreo.', 404);
    if (!propio.oi) return { propio, agendas: [propio], oi: '' };
    const agendas = (await req().input('oi', sql.VarChar(10), propio.oi)
        .query(`${SELECT_AGENDA} WHERE a.caso_adlab = @oi ORDER BY f.ma_punto_muestreo, a.id_agendamam`)).recordset;
    return { propio, agendas, oi: propio.oi };
};

/** Un usuario GEM con empresas asignadas solo ve los informes de esas empresas. */
const exigirEmpresa = (user, agendas) => gemUsuariosService.exigirEmpresas(user, agendas.map((a) => a.id_empresa));

const leerParametros = async (req, agendas) => (await req().query(`
    SELECT a.id_agendamam, r.id_referenciaanalisis, r.id_laboratorioensayo, LTRIM(RTRIM(t.nombre_tecnica)) AS parametro,
           LTRIM(RTRIM(ISNULL(l.nombre_laboratorioensayo, 'Sin laboratorio'))) AS laboratorio
    FROM App_Ma_Agenda_MUESTREOS a
    INNER JOIN App_Ma_Resultados r ON r.id_fichaingresoservicio = a.id_fichaingresoservicio AND r.frecuencia_correlativo = a.frecuencia_correlativo
    INNER JOIN mae_tecnica t ON t.id_tecnica = r.id_tecnica
    LEFT JOIN mae_laboratorioensayo l ON l.id_laboratorioensayo = r.id_laboratorioensayo
    WHERE a.id_agendamam IN (${lista(agendas)}) AND r.tipo_analisis = 'Laboratorio'
    ORDER BY laboratorio, parametro`)).recordset;

const leerNumeros = async (req, agendas) => new Map((await req().query(
    `SELECT id_agendamam, id_referenciaanalisis, numero_informe FROM mae_informe_lab WHERE id_agendamam IN (${lista(agendas)})`
)).recordset.map((x) => [clave(x.id_agendamam, x.id_referenciaanalisis), x.numero_informe]));

/** Números que ESTA persona guardó hace poco: los puede corregir (o borrar) sin que cuente como una modificación del informe. */
const leerCorregibles = async (req, agendas, idUsuario) => new Set((await req().input('u', sql.Numeric(10, 0), Number(idUsuario) || 0).input('min', sql.Int, MINUTOS_PARA_CORREGIR).query(
    `SELECT id_agendamam, id_referenciaanalisis FROM mae_informe_lab
     WHERE id_agendamam IN (${lista(agendas)}) AND id_usuario = @u AND fecha_modificacion >= DATEADD(MINUTE, -@min, GETDATE())`
)).recordset.map((x) => clave(x.id_agendamam, x.id_referenciaanalisis)));

const leerVersion = async (req, agendas) => (await req().query(
    `SELECT ISNULL(MAX(version), 0) AS version, ISNULL(MAX(id_evento), 0) AS ultimo FROM mae_informe_lab_evento WHERE id_agendamam IN (${lista(agendas)})`
)).recordset[0];

const anotarEvento = async (req, { lote, agenda, oi, version, esModificacion, detalle, user }) => req()
    .input('lote', sql.UniqueIdentifier, lote)
    .input('agenda', sql.Numeric(10, 0), Number(agenda.id_agendamam))
    .input('oi', sql.VarChar(10), oi)
    .input('version', sql.Int, version)
    .input('mod', sql.Bit, esModificacion ? 1 : 0)
    .input('cambios', sql.NVarChar(sql.MAX), JSON.stringify(detalle))
    .input('usuario', sql.Numeric(10, 0), Number(user?.id) || null)
    .input('nombre', sql.NVarChar(150), String(user?.name || user?.username || '').slice(0, 150) || null)
    .query(`INSERT INTO mae_informe_lab_evento (id_lote, id_agendamam, oi, version, es_modificacion, cambios, id_usuario, nombre_usuario)
            VALUES (@lote, @agenda, @oi, @version, @mod, @cambios, @usuario, @nombre)`);

const informeLaboratorioService = {
    async obtener(idAgendamam, user) {
        const pool = await getConnection();
        const req = () => pool.request();
        const { propio, agendas, oi } = await leerInforme(req, idAgendamam);
        await exigirEmpresa(user, agendas);
        const [parametros, numeros, { version, ultimo }] = await Promise.all([leerParametros(req, agendas), leerNumeros(req, agendas), leerVersion(req, agendas)]);
        const eventos = (await req().query(`
            SELECT id_lote, oi, version, es_modificacion, cambios, nombre_usuario, CONVERT(varchar(16), fecha, 120) AS fecha
            FROM mae_informe_lab_evento WHERE id_agendamam IN (${lista(agendas)}) ORDER BY id_evento DESC`)).recordset;
        // Un guardado deja una fila por muestreo: en la historia se muestra una sola vez.
        const historial = [...new Map(eventos.map((e) => [e.id_lote, e])).values()].map((e) => {
            let detalle = {};
            try { detalle = JSON.parse(e.cambios); } catch { /* fila antigua ilegible */ }
            return { fecha: e.fecha, usuario: e.nombre_usuario, oi_visible: oiConSufijo(e.oi, e.version), es_modificacion: !!e.es_modificacion, ...detalle };
        });
        return {
            id_agendamam: Number(propio.id_agendamam),
            oi,
            version,
            oi_visible: oiConSufijo(oi, version),
            ultimo_evento: ultimo,
            puntos: agendas.map((a) => ({
                id_agendamam: Number(a.id_agendamam),
                punto: a.punto,
                parametros: parametros.filter((p) => Number(p.id_agendamam) === Number(a.id_agendamam)).map((p) => ({
                    id_referenciaanalisis: Number(p.id_referenciaanalisis),
                    parametro: p.parametro,
                    laboratorio: p.laboratorio,
                    numero: numeros.get(clave(p.id_agendamam, p.id_referenciaanalisis)) || '',
                })),
            })),
            historial,
        };
    },

    /** body: { oi?, numeros: [{ id_agendamam, id_referenciaanalisis, numero }], ultimo_evento } */
    async guardar(idAgendamam, body = {}, user) {
        let cambioDeOi = null; // agendas del informe si este guardado cambió el OI (hay que regenerar sus documentos)
        const pool = await getConnection();
        const previo = await leerInforme(() => pool.request(), idAgendamam);
        await exigirEmpresa(user, previo.agendas);

        const tx = new sql.Transaction(pool);
        await tx.begin();
        const req = () => new sql.Request(tx);
        try {
            // Un guardado a la vez: el sufijo no puede repetirse.
            await req().query("EXEC sp_getapplock @Resource = 'informe_laboratorio', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000");
            const { agendas, oi } = await leerInforme(req, idAgendamam);
            const actual = await leerVersion(req, agendas);
            if (body.ultimo_evento !== undefined && Number(body.ultimo_evento) !== Number(actual.ultimo)) {
                throw error('Otra persona guardó cambios mientras editaba. Vuelva a abrir el informe.', 409);
            }
            const parametros = new Map((await leerParametros(req, agendas)).map((p) => [clave(p.id_agendamam, p.id_referenciaanalisis), p]));
            const nuevos = Array.isArray(body.numeros) ? body.numeros : [];
            if (nuevos.some((n) => !parametros.has(clave(n.id_agendamam, n.id_referenciaanalisis)))) throw error('Hay un parámetro que no es de este informe. Vuelva a abrirlo.', 409);

            // Sin OI no se asigna desde aquí: se ingresa al marcar «Realizado por GEM».
            const oiNuevo = !oi || body.oi === undefined || body.oi === null || String(body.oi).trim() === '' ? oi : normalizarOi(body.oi);
            const resultado = compararInforme({ actuales: await leerNumeros(req, agendas), nuevos, oiAnterior: oi, oiNuevo, corregibles: await leerCorregibles(req, agendas, user?.id) });
            cambioDeOi = resultado.cambiaOi ? agendas.map((a) => Number(a.id_agendamam)) : null;
            if (!resultado.hayCambios) { await tx.rollback(); return this.obtener(idAgendamam, user); }

            if (resultado.cambiaOi) {
                const otro = (await req().input('oi', sql.VarChar(10), oiNuevo)
                    .query(`SELECT TOP 1 id_agendamam FROM App_Ma_Agenda_MUESTREOS WHERE caso_adlab = @oi AND id_agendamam NOT IN (${lista(agendas)})`)).recordset[0];
                if (otro) throw error(`El código de caso «${oiNuevo}» ya está asignado a otro muestreo.`, 409);
                await req().input('oi', sql.VarChar(10), oiNuevo).input('idCaso', sql.Numeric, Number(oiNuevo.replace(/\D/g, '')))
                    .query(`UPDATE App_Ma_Agenda_MUESTREOS SET caso_adlab = @oi, id_caso = @idCaso WHERE id_agendamam IN (${lista(agendas)})`);
            }

            for (const c of resultado.cambios) {
                const p = parametros.get(clave(c.id_agendamam, c.id_referenciaanalisis));
                const agenda = agendas.find((a) => Number(a.id_agendamam) === c.id_agendamam);
                const r = req()
                    .input('agenda', sql.Numeric(10, 0), c.id_agendamam)
                    .input('ficha', sql.Numeric(10, 0), Number(agenda.id_fichaingresoservicio))
                    .input('ref', sql.Numeric(10, 0), c.id_referenciaanalisis)
                    .input('lab', sql.Numeric(10, 0), p.id_laboratorioensayo === null ? null : Number(p.id_laboratorioensayo))
                    .input('numero', sql.NVarChar(50), c.despues)
                    .input('usuario', sql.Numeric(10, 0), Number(user?.id) || null);
                if (!c.despues) {
                    await r.query('DELETE FROM mae_informe_lab WHERE id_agendamam = @agenda AND id_referenciaanalisis = @ref');
                } else {
                    await r.query(`UPDATE mae_informe_lab SET numero_informe = @numero, id_laboratorioensayo = @lab, id_usuario = @usuario, fecha_modificacion = GETDATE()
                                   WHERE id_agendamam = @agenda AND id_referenciaanalisis = @ref;
                                   IF @@ROWCOUNT = 0 INSERT INTO mae_informe_lab (id_agendamam, id_fichaingresoservicio, id_referenciaanalisis, id_laboratorioensayo, numero_informe, id_usuario)
                                   VALUES (@agenda, @ficha, @ref, @lab, @numero, @usuario)`);
                }
                Object.assign(c, { parametro: p.parametro, laboratorio: p.laboratorio, punto: agendas.length > 1 ? agenda.punto : '' });
            }

            const version = versionSiguiente(actual.version, resultado.esModificacion);
            const detalle = { cambiaOi: resultado.cambiaOi, oiAnterior: oi, oiNuevo, cambios: resultado.cambios.map(({ parametro, laboratorio, punto, antes, despues }) => ({ parametro, laboratorio, punto, antes, despues })) };
            const lote = randomUUID();
            for (const agenda of agendas) await anotarEvento(req, { lote, agenda, oi: oiNuevo, version, esModificacion: resultado.esModificacion, detalle, user });
            // Línea de tiempo de cada ficha del informe: quién, cuándo y qué.
            const texto = textoDeCambios({ ...detalle, oiVisible: oiConSufijo(oiNuevo, version) });
            for (const idFicha of new Set(agendas.map((a) => Number(a.id_fichaingresoservicio)))) {
                await fichaService.logHistorial(tx, { idFicha, idUsuario: Number(user?.id) || 0, accion: ACCION, estadoAnterior: '', estadoNuevo: '', observacion: texto });
            }
            await tx.commit();
        } catch (e) {
            try { await tx.rollback(); } catch { /* ya revertida */ }
            throw e;
        }
        // El FoMa y la Cadena de Custodia llevan el OI en su encabezado: si cambió, se regeneran con el nuevo (en segundo plano, no hacen esperar el guardado).
        if (cambioDeOi) this._regenerarDocumentosPorOi(cambioDeOi);
        const informe = await this.obtener(idAgendamam, user);
        return cambioDeOi ? { ...informe, documentos_regenerandose: true } : informe;
    },

    /** Regenera FoMa y Cadena de los muestreos de un informe, uno tras otro. Si falla alguno se anota y se sigue: el OI ya quedó guardado. */
    _regenerarDocumentosPorOi(agendas) {
        (async () => {
            for (const id of agendas) {
                try {
                    const r = await fichaService.regenerarDocumentos(id, { foma: true, cadena: true });
                    const fallos = ['foma', 'cadena'].filter((k) => r?.[k] && r[k].ok === false).map((k) => `${k}: ${r[k].error}`);
                    if (fallos.length) logger.warn(`OI cambiado: no se regeneró todo en la agenda ${id} (${fallos.join('; ')})`);
                    else logger.info(`OI cambiado: documentos regenerados en la agenda ${id}`);
                } catch (e) {
                    logger.warn(`OI cambiado: no se pudieron regenerar los documentos de la agenda ${id}: ${e.message}`);
                }
            }
        })();
    },

    /** Muestreos con su OI antes de asignarlo con «Realizado por GEM» (para saber después cuáles eran nuevos y cuáles cambiaron). */
    async oiActuales(ids) {
        const pool = await getConnection();
        const numeros = ids.map(Number).filter(Number.isInteger);
        if (!numeros.length) return [];
        return (await pool.request().query(`${SELECT_AGENDA} WHERE a.id_agendamam IN (${numeros.join(',')})`)).recordset;
    },

    /** El OI que tenían, antes de asignarlo, el muestreo y los demás puntos de su visita. Si falla, la asignación sigue igual. */
    async antesDeAsignar(idAgendamam) {
        try {
            const { propio, hermanos } = await fichaService._agendasHermanas(await getConnection(), idAgendamam);
            return propio ? await this.oiActuales([propio, ...hermanos].map((a) => a.id_agendamam)) : [];
        } catch (e) {
            logger.error('No se pudo leer el OI anterior:', e);
            return [];
        }
    },

    /** Deja en la línea de tiempo quién asignó el OI; si reemplazó a otro, sube el sufijo. No interrumpe la asignación si falla. */
    async registrarAsignacionOi(antes, user) {
        try {
            const pool = await getConnection();
            const req = () => pool.request();
            const despues = await this.oiActuales(antes.map((a) => a.id_agendamam));
            for (const agenda of despues) {
                const anterior = antes.find((a) => Number(a.id_agendamam) === Number(agenda.id_agendamam))?.oi || '';
                if (!agenda.oi || agenda.oi === anterior) continue;
                const cambia = !!anterior;
                const { agendas } = await leerInforme(req, agenda.id_agendamam);
                const version = versionSiguiente((await leerVersion(req, agendas)).version, cambia);
                await anotarEvento(req, { lote: randomUUID(), agenda, oi: agenda.oi, version, esModificacion: cambia, detalle: { cambiaOi: cambia, oiAnterior: anterior, oiNuevo: agenda.oi, asignaOi: !cambia, cambios: [] }, user });
                await fichaService.logHistorial(pool, {
                    idFicha: Number(agenda.id_fichaingresoservicio), idUsuario: Number(user?.id) || 0, accion: ACCION, estadoAnterior: '', estadoNuevo: '',
                    observacion: cambia ? `Informe de laboratorio ${oiConSufijo(agenda.oi, version)}\nOI: ${anterior} cambió a ${agenda.oi}` : `OI asignado: ${agenda.oi}`,
                });
            }
        } catch (e) {
            logger.error('No se pudo anotar la asignación del OI en la historia:', e);
        }
    },
};

export default informeLaboratorioService;
