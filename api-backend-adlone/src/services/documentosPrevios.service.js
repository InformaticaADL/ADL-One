import sql from 'mssql';
import { getConnection } from '../config/database.js';
import crud, { TIPOS, tipoSql } from './verificacionTerrenoCrud.service.js';
import { familiaDe } from './verificacionTerreno.service.js';
import { firmaDeMuestreador } from './firmaMuestreador.js';
import { ITEMS_VERIF_EQUIPOS, BUFFERS_PH, ITEMS_MAU, ITEMS_MATERIALES, CARACTERISTICAS } from './verificacionTerreno.items.js';
import { documentosDeVisita, tiposQueNecesita, validarDocumento, momentoDeFirma, DIAS_PARA_SUBIR, DOCUMENTOS } from './documentosPrevios.reglas.js';
import { hoyChile } from '../utils/fechaChile.js';

// Documentos previos al servicio que rellena el muestreador de instalación desde ADL SAMPLING. Un juego por visita (centro y día de la agenda):
// quedan firmados con su firma registrada, enlazados a las agendas que cubren y solo se consultan desde ADL One.

const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const LINK = 'mae_ma_documento_servicio';

/** Una visita sin hacer: pendiente, asignada a este muestreador para instalar, desde hace una semana hasta un mes adelante. */
const agendasPendientes = async (pool, idMuestreador) => (await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador)).query(`
    SELECT a.id_agendamam, a.id_fichaingresoservicio AS id_ficha, CONVERT(VARCHAR(10), a.fecha_muestreo, 23) AS fecha, f.id_centro,
           LTRIM(RTRIM(c.nombre_centro)) AS centro, LTRIM(RTRIM(e.nombre_empresa)) AS empresa,
           LTRIM(RTRIM(f.tipo_fichaingresoservicio)) AS tipo_ficha, LTRIM(RTRIM(f.ma_punto_muestreo)) AS punto,
           LTRIM(RTRIM(o.nombre_objetivomuestreo_ma)) AS programa
    FROM App_Ma_Agenda_MUESTREOS a
    JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
    JOIN mae_centro c ON c.id_centro = f.id_centro
    LEFT JOIN mae_empresa e ON e.id_empresa = f.id_empresa
    LEFT JOIN mae_objetivomuestreo_ma o ON o.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
    WHERE a.id_muestreador = @m AND a.id_estadomuestreo = 1 AND ISNULL(a.instalacion_completado, 'N') <> 'S'
      AND a.fecha_muestreo BETWEEN DATEADD(DAY, -7, CAST(GETDATE() AS DATE)) AND DATEADD(DAY, 31, CAST(GETDATE() AS DATE))
    ORDER BY a.fecha_muestreo, c.nombre_centro, a.id_agendamam`)).recordset;

/** Las agendas de una visita aunque ya se haya muestreado: para un documento firmado sin conexión que llega después. */
const agendasDeLaVisita = async (pool, idMuestreador, idCentro, fecha) => (/^\d{4}-\d{2}-\d{2}$/.test(fecha) ? (await pool.request()
    .input('m', sql.Numeric(10, 0), Number(idMuestreador)).input('c', sql.Numeric(10, 0), Number(idCentro) || 0).input('f', sql.VarChar(10), fecha).query(`
    SELECT a.id_agendamam, a.id_fichaingresoservicio AS id_ficha, CONVERT(VARCHAR(10), a.fecha_muestreo, 23) AS fecha, f.id_centro,
           LTRIM(RTRIM(c.nombre_centro)) AS centro, LTRIM(RTRIM(e.nombre_empresa)) AS empresa,
           LTRIM(RTRIM(f.tipo_fichaingresoservicio)) AS tipo_ficha, LTRIM(RTRIM(f.ma_punto_muestreo)) AS punto,
           LTRIM(RTRIM(o.nombre_objetivomuestreo_ma)) AS programa
    FROM App_Ma_Agenda_MUESTREOS a
    JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
    JOIN mae_centro c ON c.id_centro = f.id_centro
    LEFT JOIN mae_empresa e ON e.id_empresa = f.id_empresa
    LEFT JOIN mae_objetivomuestreo_ma o ON o.id_objetivomuestreo_ma = f.id_objetivomuestreo_ma
    WHERE a.id_muestreador = @m AND a.id_estadomuestreo IN (1, 3) AND f.id_centro = @c AND a.fecha_muestreo = CONVERT(DATE, @f, 23)
    ORDER BY a.id_agendamam`)).recordset : []);

const tecnicasDeTerreno = async (pool, idsFicha) => {
    const ids = [...new Set(idsFicha.map(Number).filter(Number.isInteger))];
    if (!ids.length) return new Map();
    const r = await pool.request().query(`SELECT id_fichaingresoservicio AS id_ficha, id_tecnica FROM App_Ma_FichaIngresoServicio_DET
        WHERE tipo_analisis = 'Terreno' AND activo = 1 AND id_fichaingresoservicio IN (${ids.join(',')})`);
    const mapa = new Map();
    r.recordset.forEach((x) => mapa.set(Number(x.id_ficha), [...(mapa.get(Number(x.id_ficha)) || []), Number(x.id_tecnica)]));
    return mapa;
};

/** Documentos ya enviados por el muestreador: `centro|fecha|tipo` → id. */
const enviados = async (pool, idMuestreador) => {
    const mapa = new Map();
    for (const [tipo, t] of Object.entries(TIPOS)) {
        const r = await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador)).query(`
            SELECT ${t.pk} AS id, id_centro, CONVERT(VARCHAR(10), fecha_visita, 23) AS fecha FROM ${t.tabla}
            WHERE id_muestreador = @m AND id_centro IS NOT NULL AND estado <> 'ANULADA' AND fecha_visita >= DATEADD(DAY, -${DIAS_PARA_SUBIR + 8}, CAST(GETDATE() AS DATE))`);
        r.recordset.forEach((x) => mapa.set(`${Number(x.id_centro)}|${x.fecha}|${tipo}`, Number(x.id)));
    }
    return mapa;
};

/** Visitas pendientes del muestreador con lo que pide cada una y lo ya enviado. */
const visitas = async (idMuestreador) => {
    const pool = await getConnection();
    return armarVisitas(pool, idMuestreador, await agendasPendientes(pool, idMuestreador));
};

/** Agrupa las agendas por visita (centro y día) con lo que pide cada una y lo ya enviado. */
const armarVisitas = async (pool, idMuestreador, agendas) => {
    const tecnicas = await tecnicasDeTerreno(pool, agendas.map((a) => a.id_ficha));
    const hechos = await enviados(pool, idMuestreador);
    const porVisita = new Map();
    for (const a of agendas) {
        const clave = `${Number(a.id_centro)}|${a.fecha}`;
        if (!porVisita.has(clave)) porVisita.set(clave, { id_centro: Number(a.id_centro), fecha: a.fecha, centro: a.centro, empresa: a.empresa, puntos: [] });
        porVisita.get(clave).puntos.push({ id_agendamam: Number(a.id_agendamam), punto: a.punto, programa: a.programa || null, tipo_ficha: a.tipo_ficha, tecnicas: tecnicas.get(Number(a.id_ficha)) || [] });
    }
    return [...porVisita.values()].map((v) => ({
        id_centro: v.id_centro, fecha: v.fecha, centro: v.centro, empresa: v.empresa,
        agendas: v.puntos.map((p) => p.id_agendamam),
        puntos: v.puntos.map((p) => p.punto),
        documentos: documentosDeVisita(v.puntos).map((d) => ({ ...d, hecho: hechos.get(`${v.id_centro}|${v.fecha}|${d.tipo}`) ?? null })),
    }));
};

// Misma regla que al muestrear: habilitado, sin baja y «visible para muestreadores». La asignación se comprueba aparte.
const equiposActivos = async (pool) => (await pool.request().query(`
    SELECT id_equipo, LTRIM(RTRIM(codigo)) AS codigo, LTRIM(RTRIM(nombre)) AS nombre, id_muestreador, error0, error15, error30,
           LTRIM(RTRIM(marca)) AS marca, LTRIM(RTRIM(modelo)) AS modelo, CONVERT(VARCHAR(10), fecha_vigencia, 23) AS vigencia
    FROM mae_equipo WHERE habilitado = 'S' AND visible_muestreador = 'S' AND ISNULL(Estado, '') NOT LIKE '%baja%' ORDER BY codigo`)).recordset;

/** Los equipos que ese muestreador puede usar hoy. Se aplica al armar las listas y de nuevo al recibir el documento. */
const equiposDelMuestreador = async (pool, idMuestreador) => (await equiposActivos(pool)).filter((e) => Number(e.id_muestreador) === Number(idMuestreador));

/** Solo en el pH el error de temperatura es un dato del equipo; en el resto la ficha lo trae en cero. */
const CON_ERROR_T = new Set(['ph', 'sonda_ph']);

/** Lo que la app necesita para dibujar los formularios: ítems y, de cada familia, los equipos del muestreador. */
const opciones = async (idMuestreador) => {
    const pool = await getConnection();
    const familias = { ph: [], oxigeno: [], cloro: [], mau: [], sonda_caudal: [], sonda_ph: [] };
    (await equiposDelMuestreador(pool, idMuestreador)).forEach((e) => {
        const familia = familiaDe(e.codigo);
        if (!familia) return;
        familias[familia].push({
            id_equipo: Number(e.id_equipo), codigo: e.codigo, nombre: e.nombre,
            marca: e.marca || null, modelo: e.modelo || null, vigencia: e.vigencia || null,
            errores: CON_ERROR_T.has(familia) ? [e.error0, e.error15, e.error30] : null,
        });
    });
    return { items: ITEMS_VERIF_EQUIPOS, buffers: BUFFERS_PH, mau: ITEMS_MAU, materiales: ITEMS_MATERIALES, caracteristicas: CARACTERISTICAS, equipos: familias };
};

/** El equipo elegido, comprobando que exista, esté habilitado y sea de la familia que corresponde. */
const equipoDe = (activos, id, familia) => {
    const e = activos.find((x) => Number(x.id_equipo) === Number(id) && familiaDe(x.codigo) === familia);
    if (!e) throw error('Uno de los equipos elegidos ya no está disponible. Actualiza y elige de nuevo.', 409);
    return e;
};

const horaChile = (d = new Date()) => new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).slice(0, 5);

/** Columnas de la fila según el formulario, con el código y los errores tomados del inventario (no de lo que envíe el teléfono). */
const filaDe = async (pool, tipo, limpio, visita, muestreador, momento = new Date()) => {
    const comunes = { empresa: visita.empresa, id_centro: visita.id_centro, fecha_visita: visita.fecha, id_muestreador: muestreador.id };
    if (tipo === 'materiales') return { ...limpio, ...comunes, fecha: hoyChile(momento), muestreador: muestreador.nombre };
    const activos = await equiposDelMuestreador(pool, muestreador.id);
    const base = { ...limpio, ...comunes, fecha_verificacion: hoyChile(momento), hora_verificacion: horaChile(momento), responsable_muestreo: muestreador.nombre, lugar_muestreo: visita.centro };
    const errores = (e) => ({ error_t0: e.error0, error_t15: e.error15, error_t30: e.error30 });
    if (tipo === 'mau') {
        const equipo = limpio.id_equipo ? equipoDe(activos, limpio.id_equipo, 'mau') : null;
        const sonda = limpio.id_sonda_caudal ? equipoDe(activos, limpio.id_sonda_caudal, 'sonda_caudal') : null;
        // El error de temperatura del formato es el de la sonda de pH, no el del muestreador.
        const sondaPh = limpio.id_sonda_ph ? equipoDe(activos, limpio.id_sonda_ph, 'sonda_ph') : null;
        return { ...base, codigo_equipo: equipo?.codigo ?? null, codigo_sonda_caudal: sonda?.codigo ?? null, codigo_sonda_ph: sondaPh?.codigo ?? null, ...(sondaPh ? errores(sondaPh) : {}) };
    }
    for (const parte of ['ph', 'oxigeno', 'cloro']) {
        if (!limpio[`id_equipo_${parte}`]) continue;
        const equipo = equipoDe(activos, limpio[`id_equipo_${parte}`], parte);
        base[`codigo_equipo_${parte}`] = equipo.codigo;
        if (parte === 'ph') Object.assign(base, errores(equipo));
    }
    return base;
};

/** Recibe un documento de una visita: lo valida, lo firma con la firma registrada y lo enlaza con las agendas que cubre. */
/** Lo común a la vista previa y al envío: la visita, lo escrito ya revisado y quién lo llena. */
const preparar = async (idMuestreador, tipo, body) => {
    const t = TIPOS[tipo];
    if (!t) throw error('Formulario desconocido.', 404);
    const pool = await getConnection();
    const momento = momentoDeFirma(body.firmado_en);
    const esLaVisita = (v) => v.id_centro === Number(body.id_centro) && v.fecha === String(body.fecha);
    let visita = (await visitas(idMuestreador)).find(esLaVisita);
    // Firmado sin conexión: puede llegar cuando la visita ya se muestreó.
    if (!visita && momento) visita = (await armarVisitas(pool, idMuestreador, await agendasDeLaVisita(pool, idMuestreador, body.id_centro, String(body.fecha)))).find(esLaVisita);
    if (!visita) throw error('Esta visita ya no está pendiente. Actualiza tu agenda.', 409);
    const pedido = visita.documentos.find((d) => d.tipo === tipo);
    if (!pedido) throw error(`Esta visita no pide el ${DOCUMENTOS[tipo].codigo}.`, 409);

    const { campos, error: mensaje } = validarDocumento(tipo, body.datos, pedido.partes);
    if (mensaje) throw error(mensaje);
    const m = (await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador))
        .query("SELECT LTRIM(RTRIM(nombre_muestreador)) AS nombre FROM mae_muestreador WHERE id_muestreador = @m AND ISNULL(habilitado, 'S') = 'S'")).recordset[0];
    if (!m) throw error('Muestreador no encontrado o no habilitado.', 404);
    return { t, pool, visita, pedido, campos, m, momento };
};

/** El PDF tal como quedaría, sin firma y sin guardar nada: para revisarlo antes de enviar. */
const vistaPrevia = async (idMuestreador, tipo, body = {}) => {
    const { pool, visita, campos, m } = await preparar(idMuestreador, tipo, body);
    const fila = await filaDe(pool, tipo, campos, visita, { id: Number(idMuestreador), nombre: m.nombre });
    return crud.vistaPrevia(tipo, { ...fila, nombre_firma: m.nombre });
};

const enviar = async (idMuestreador, tipo, body = {}) => {
    const { t, pool, visita, pedido, campos, m, momento } = await preparar(idMuestreador, tipo, body);
    if (pedido.hecho) return { id: pedido.hecho, ya_estaba: true }; // reintento tras perder la respuesta
    const firma = await firmaDeMuestreador(pool, idMuestreador);
    if (!firma) throw error('Aún no tienes una firma registrada. Regístrala y vuelve a enviar.', 409);

    const fila = await filaDe(pool, tipo, campos, visita, { id: Number(idMuestreador), nombre: m.nombre }, momento || new Date());
    const columnas = Object.keys(fila);
    // Cubre todos los puntos de la visita (mismo centro y día) de este muestreador, también los que ya se muestrearon: antes solo los pendientes,
    // y los puntos hechos antes de enviar el documento quedaban sin él en «Muestreos completados».
    // El documento se rellena una vez por visita, pero solo se enlaza a los puntos que lo necesitan (el FoGe-26, a los que miden pH, oxígeno o cloro).
    const filas = await agendasDeLaVisita(pool, idMuestreador, visita.id_centro, visita.fecha);
    const completa = (await armarVisitas(pool, idMuestreador, filas)).find((v) => v.id_centro === visita.id_centro && v.fecha === visita.fecha);
    const aplica = completa?.documentos.find((d) => d.tipo === tipo)?.agendas;
    const agendas = [...new Set(aplica?.length ? aplica : [...visita.agendas, ...filas.map((a) => Number(a.id_agendamam))])];
    const tx = new sql.Transaction(pool);
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
        const previa = (await new sql.Request(tx)
            .input('c', sql.Numeric(10, 0), visita.id_centro).input('f', sql.Date, visita.fecha).input('m', sql.Numeric(10, 0), Number(idMuestreador))
            .query(`SELECT TOP 1 ${t.pk} AS id FROM ${t.tabla} WITH (UPDLOCK, HOLDLOCK) WHERE id_centro = @c AND fecha_visita = @f AND id_muestreador = @m AND estado <> 'ANULADA'`)).recordset[0];
        if (previa) { await tx.rollback(); return { id: Number(previa.id), ya_estaba: true }; }

        const req = new sql.Request(tx).input('firma', sql.NVarChar(sql.MAX), firma.imagen).input('nombre', sql.NVarChar(150), m.nombre)
            // Fecha de firma en hora de Chile; sin dato del teléfono, la del servidor. fecha_creacion siempre es la de llegada.
            .input('firmado', sql.VarChar(16), momento ? `${hoyChile(momento)} ${horaChile(momento)}` : null);
        columnas.forEach((c, i) => {
            if (t.json.includes(c)) { req.input(`p${i}`, sql.NVarChar(sql.MAX), JSON.stringify(fila[c])); return; }
            const [tipoDato, valor] = tipoSql(c, fila[c]);
            req.input(`p${i}`, tipoDato, valor);
        });
        const id = Number((await req.query(`
            INSERT INTO ${t.tabla} (${columnas.join(', ')}, estado, firma, nombre_firma, fecha_firma, id_usuario_crea, nombre_crea)
            OUTPUT INSERTED.${t.pk} AS id
            VALUES (${columnas.map((_, i) => `@p${i}`).join(', ')}, 'FIRMADA', @firma, @nombre, ISNULL(CONVERT(DATETIME, @firmado + ':00', 120), GETDATE()), 0, @nombre)`)).recordset[0].id);
        for (const idAgenda of agendas) {
            await new sql.Request(tx).input('t', sql.VarChar(12), tipo).input('d', sql.Int, id).input('a', sql.Numeric(10, 0), idAgenda)
                .query(`INSERT INTO ${LINK} (tipo, id_documento, id_agendamam) VALUES (@t, @d, @a)`);
        }
        await tx.commit();
        return { id };
    } catch (e) {
        await tx.rollback().catch(() => {});
        throw e;
    }
};

/** Los tipos de documento que pide el punto de esa ficha: un documento ya hecho solo se muestra donde corresponde, no en todos los puntos de la visita. */
const tiposDeFicha = async (pool, idFicha) => {
    const f = (await pool.request().input('f', sql.Numeric(10, 0), Number(idFicha)).query(`SELECT LTRIM(RTRIM(tipo_fichaingresoservicio)) AS tipo_ficha FROM App_Ma_FichaIngresoServicio_ENC WHERE id_fichaingresoservicio = @f`)).recordset[0];
    if (!f) return null;
    const tecnicas = await tecnicasDeTerreno(pool, [idFicha]);
    return new Set(tiposQueNecesita({ tipo_ficha: f.tipo_ficha, tecnicas: tecnicas.get(Number(idFicha)) || [] }));
};

/** Muestreador de instalación o de retiro de esa agenda. */
const PARTICIPA = '(a.id_muestreador = @m OR a.id_muestreador2 = @m)';

/** El enlace sigue guardado al anular: solo cuentan los documentos que no están anulados. */
const vigente = () => `(${Object.entries(TIPOS).map(([tipo, t]) =>
    `(l.tipo = '${tipo}' AND EXISTS (SELECT 1 FROM ${t.tabla} x WHERE x.${t.pk} = l.id_documento AND x.estado <> 'ANULADA'))`).join(' OR ')})`;

/**
 * Los documentos previos de la VISITA de una agenda (mismo centro y día, del muestreador que la instala): son por visita, no por punto, así que se ven
 * igual desde cualquier punto aunque a alguno le falte el enlace. Además los enlazados a la agenda (por si el documento es de otro día). Solo para
 * quien la instala o la retira.
 */
const deAgenda = async (idMuestreador, idAgendamam) => {
    const pool = await getConnection();
    const visita = Object.entries(TIPOS).map(([tipo, t]) => `
        SELECT '${tipo}' AS tipo, x.${t.pk} AS id_documento FROM ${t.tabla} x
        WHERE x.estado <> 'ANULADA' AND x.id_centro = f.id_centro AND x.fecha_visita = a.fecha_muestreo AND x.id_muestreador = a.id_muestreador`).join(' UNION ');
    const r = await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador)).input('a', sql.Numeric(10, 0), Number(idAgendamam)).query(`
        SELECT DISTINCT d.tipo, d.id_documento FROM App_Ma_Agenda_MUESTREOS a
        JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
        CROSS APPLY (${visita}
            UNION SELECT l.tipo, l.id_documento FROM ${LINK} l WHERE l.id_agendamam = a.id_agendamam AND ${vigente()}) d
        WHERE a.id_agendamam = @a AND ${PARTICIPA}
        ORDER BY d.tipo`);
    const ficha = (await pool.request().input('a', sql.Numeric(10, 0), Number(idAgendamam)).query('SELECT id_fichaingresoservicio AS id FROM App_Ma_Agenda_MUESTREOS WHERE id_agendamam = @a')).recordset[0];
    const necesarios = ficha ? await tiposDeFicha(pool, ficha.id) : null;
    return r.recordset.filter((x) => !necesarios || necesarios.has(x.tipo)).map((x) => ({ tipo: x.tipo, hecho: Number(x.id_documento), ...DOCUMENTOS[x.tipo] }));
};

/** El PDF de un documento propio o de una agenda en la que participa. */
const pdfMuestreador = async (idMuestreador, tipo, id) => {
    const t = TIPOS[tipo];
    if (!t) throw error('Formulario desconocido.', 404);
    const pool = await getConnection();
    const propio = (await pool.request().input('id', sql.Int, Number(id)).input('m', sql.Numeric(10, 0), Number(idMuestreador))
        .input('t', sql.VarChar(12), tipo)
        .query(`SELECT 1 AS x FROM ${t.tabla} d WHERE d.${t.pk} = @id AND (d.id_muestreador = @m OR EXISTS (
            SELECT 1 FROM ${LINK} l JOIN App_Ma_Agenda_MUESTREOS a ON a.id_agendamam = l.id_agendamam
            WHERE l.tipo = @t AND l.id_documento = @id AND ${PARTICIPA}) OR EXISTS (
            -- participa en algún punto de esa visita (mismo centro, día y muestreador de instalación)
            SELECT 1 FROM App_Ma_Agenda_MUESTREOS a JOIN App_Ma_FichaIngresoServicio_ENC f ON f.id_fichaingresoservicio = a.id_fichaingresoservicio
            WHERE f.id_centro = d.id_centro AND a.fecha_muestreo = d.fecha_visita AND a.id_muestreador = d.id_muestreador AND ${PARTICIPA}))`)).recordset[0];
    if (!propio) throw error('Este documento no es suyo.', 404);
    return crud.pdf(tipo, id);
};

/** Los documentos previos enlazados a las agendas de una ficha y frecuencia, para su apartado de Documentos. */
const deFicha = async (idFicha, frecuencia) => {
    const pool = await getConnection();
    const r = await pool.request().input('ficha', sql.Numeric(10, 0), Number(idFicha)).input('corr', sql.NVarChar(100), String(frecuencia || '').trim()).query(`
        SELECT DISTINCT l.tipo, l.id_documento FROM ${LINK} l
        JOIN App_Ma_Agenda_MUESTREOS a ON a.id_agendamam = l.id_agendamam
        WHERE a.id_fichaingresoservicio = @ficha AND LTRIM(RTRIM(a.frecuencia_correlativo)) = @corr AND ${vigente()}`);
    const necesarios = await tiposDeFicha(pool, idFicha);
    return r.recordset.filter((x) => !necesarios || necesarios.has(x.tipo)).map((x) => ({ tipo: x.tipo, id: Number(x.id_documento), ...DOCUMENTOS[x.tipo] }));
};

export default { visitas, opciones, vistaPrevia, enviar, pdfMuestreador, deFicha, deAgenda };
