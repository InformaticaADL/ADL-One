import ExcelJS from 'exceljs';
import logger from '../utils/logger.js';
import equipoService from './equipo.service.js';
import { adminService } from './admin.service.js';
import { normalizarEstadoEquipo } from '../utils/estadoEquipo.js';
import { reglaDeEquipo } from '../utils/reglasControlEquipo.js';
import { advertenciaActivacion } from '../utils/activacionEquipo.js';

// Quita tildes, pasa a mayúsculas y colapsa espacios — usado tanto para
// encabezados de columna como para comparar valores de texto. Exportado
// porque equipo-temperatura-import.service.js reutiliza este mismo helper
// (y toYYYYMMDD/parseCellValue/esSiNo más abajo) en vez de duplicarlo.

/**
 * Dos filas del Excel con el mismo código: se usa la que está Operativa (activa); si las dos están en el mismo estado
 * (las dos operativas o las dos no), la última del Excel. → { usar, motivo }
 */
export const elegirFilaRepetida = (anterior, nueva) => {
    const opAnterior = anterior.estado === 'Activo';
    const opNueva = nueva.estado === 'Activo';
    if (opAnterior && !opNueva) return { usar: anterior, motivo: `es la que está ${anterior.estado_equipo || 'Operativo'}` };
    if (opNueva && !opAnterior) return { usar: nueva, motivo: `es la que está ${nueva.estado_equipo || 'Operativo'}` };
    return { usar: nueva, motivo: 'las dos están en el mismo estado: se usa la última' };
};

export const normalize = (value) => {
    if (value === null || value === undefined) return '';
    return String(value)
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();
};


// ── Observaciones ──────────────────────────────────────────────────────────────────────────────
// La observación del Excel suele ser un historial de varias líneas con fecha propia. Se compara
// línea por línea contra lo que ya tiene el equipo, y solo las líneas que no están se agregan.
// Dos líneas son la misma si coinciden en texto Y en fecha: "22.01.25 Dado de baja" y
// "22/01/2025 dado de baja" son la misma; con otra fecha ya son distintas. Se ignora el
// prefijo "- [dd/mm/aaaa]" que agrega el propio sistema al actualizar.
const RE_FECHA_EN_LINEA = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/g;
export const claveLineaObservacion = (linea) => {
    const sinPrefijo = String(linea ?? '').replace(/^\s*-?\s*\[\d{1,2}\/\d{1,2}\/\d{4}\]\s*/, '');
    const conFechas = sinPrefijo.replace(RE_FECHA_EN_LINEA, (_m, d, m, a) =>
        `${a.length === 2 ? '20' + a : a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
    return normalize(conFechas).replace(/^-\s*/, '');
};
// «Sin observaciones», «No aplica», «N/A»… es una celda sin observación, no una observación: ni cuenta
// como diferencia ni se agrega al equipo.
const RE_SIN_OBSERVACION = /^(SIN (OBSERVACIONES?|COMENTARIOS?|NOVEDADES?|DATOS?)|NO APLICA|N ?\/ ?A|S ?\/ ?O|NINGUN[AO]|NO HAY|NO TIENE|NO REGISTRA)[ .]*$/;
export const esSinObservacion = (clave) => !clave || /^[-.\s]*$/.test(clave) || RE_SIN_OBSERVACION.test(clave);
export const lineasNuevasObservacion = (excel, bd) => {
    const existentes = String(bd ?? '').split(/\r?\n/).map(claveLineaObservacion).filter(Boolean);
    // Todo lo que ya tiene el equipo, de corrido: una línea del Excel también "ya está" si la observación
    // del sistema la trae partida en otras líneas o pegada dentro de un párrafo más largo.
    const todo = existentes.join(' ');
    // Una línea ya está si coincide con una existente o si está contenida en ella (la existente puede
    // traer más texto, ej. "Dado de baja 16.02.26 Informado por X" frente a "Dado de baja 16.02.26").
    const yaEsta = (k) => existentes.some((e) => e.includes(k)) || (k.length >= 15 && todo.includes(k));
    const vistas = new Set();
    return String(excel ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => {
        const k = claveLineaObservacion(l);
        if (esSinObservacion(k) || yaEsta(k) || vistas.has(k)) return false;
        vistas.add(k);
        return true;
    });
};

// Nombres que aparecen distintos en los Excel pero corresponden al mismo
// muestreador ya registrado en el sistema con otro nombre (ej. "Ernesto
// Lira" en los archivos es en realidad "Javier Lira"). Se resuelven antes de
// buscar por nombre_muestreador, tanto en el analizador de Inventario como
// en el de Temperaturas.
// "Sede Puerto Montt"/"Base Puerto Montt" y "Base Villarrica"/"Sede Villarrica"
// existen como dos muestreadores distintos en el sistema, y cada Excel usa uno
// diferente: sin alias, cada análisis reasignaba cientos de equipos de uno al
// otro. Se resuelven al que ya tienen asignado la mayoría de los equipos.
const ALIAS_MUESTREADOR = {
    'ERNESTO LIRA': 'JAVIER LIRA',
    'NELSON DELGADO': 'FELIPE DELGADO',
    'SEDE PUERTO MONTT': 'BASE PUERTO MONTT',
    'BASE VILLARRICA': 'SEDE VILLARRICA',
};

// Un Excel desactualizado no debe retroceder la verificación ya registrada.
export const esVerificacionMasAntigua = (excel, bd) => {
    const bdYmd = toYYYYMMDD(bd);
    return !!(excel && bdYmd && excel < bdYmd);
};

export const resolveNombreMuestreador = (nombreExcel) => {
    const n = normalize(nombreExcel);
    return ALIAS_MUESTREADOR[n] || n;
};

// Agrega a cada ítem del análisis el responsable tal como viene en el Excel y el muestreador del sistema
// al que se resolvió (para poder buscar y ver por responsable).
export const anotarResponsables = (items, parsedRows, muestreadores) => {
    const filas = new Map(parsedRows.map((r) => [r.rowNumber, r]));
    const nombrePorId = new Map((muestreadores || []).map((m) => [Number(m.id_muestreador), m.nombre_muestreador]));
    for (const item of items) {
        const idRes = item.excelData?.id_muestreador;
        item.responsable_excel = filas.get(item.rowNumber)?.responsable_nombre || null;
        item.responsable_sistema = idRes != null ? (nombrePorId.get(Number(idRes)) || null) : null;
    }
    return items;
};

// Un muestreador está inactivo si `habilitado` es 'N' / false (mismo criterio que el formulario de equipos).
const muestreadorActivo = (m) => !(m.habilitado === 'N' || m.habilitado === 'n' || m.habilitado === false || m.habilitado === 0);

// Nombre normalizado → muestreador. Si el mismo nombre existe más de una vez (por ejemplo uno
// activo y uno dado de baja), se queda con el ACTIVO; entre iguales, el de menor id. Antes ganaba
// el último de la lista, fuera activo o no.
export const mapaMuestreadoresPorNombre = (muestreadores) => {
    const mapa = new Map();
    const ordenados = [...(muestreadores || [])]
        .filter((m) => m.nombre_muestreador)
        .sort((a, b) => Number(a.id_muestreador) - Number(b.id_muestreador));
    for (const m of ordenados) {
        const k = normalize(m.nombre_muestreador);
        const actual = mapa.get(k);
        if (!actual || (!muestreadorActivo(actual) && muestreadorActivo(m))) mapa.set(k, m);
    }
    return mapa;
};

// Cada campo que nos interesa, con los fragmentos (ya normalizados) que
// identifican su columna en el inventario real (OI-FoGe-21). Se usa
// "includes" en vez de igualdad estricta para tolerar pequeños cambios de
// redacción del header entre versiones del archivo.
const HEADER_KEYWORDS = {
    codigo: ['CODIGO'],
    nombre: ['NOMBRE DE EQUIPO', 'NOMBRE DEL EQUIPO'],
    marca: ['MARCA'],
    modelo: ['MODELO'],
    serie: ['SERIE'],
    influencia_significativa: ['INFLUENCIA SIGNIFICATIVA', 'INFLUENCIA'],
    justificacion_influencia: ['JUSTIFICACION'],
    ubicacion: ['SEDE'],
    estado_equipo: ['ESTADO'],
    observacion: ['OBSERVACION'],
    responsable_nombre: ['RESPONSABLE'],
    // Tres ciclos de verificación distintos que trae el inventario (la
    // prioridad entre ellos se resuelve en parseEquiposExcel, no acá).
    contrastacion_ultima: ['ULTIMA CONTRASTACION'],
    contrastacion_proxima: ['PROXIMA CONTRASTACION'],
    mantencion_ultima: ['ULTIMA MANTENCION'],
    mantencion_proxima: ['PROXIMA MANTENCION'],
    trimestral_ultima: ['ULTIMA VERIFICACION TRIMESTRAL'],
    trimestral_proxima: ['PROXIMA VERIFICACION TRIMESTRAL'],
    // Datos de compra/baja (columnas O-S y AA del inventario real). "Fecha"
    // (col. 16, de compra) es un header genérico que también es substring de
    // "Fecha dado de baja" (col. 27) — como el escaneo de encabezados es
    // izquierda a derecha y cada campo solo toma la PRIMERA columna que
    // matchee, fecha_compra ya queda fijado en la col. 16 antes de llegar a
    // la 27, así que no hay colisión.
    proveedor: ['PROVEEDOR'],
    fecha_compra: ['FECHA'],
    documento_compra: ['DOCUMENTO'],
    n_documento_compra: ['DOCTO'],
    valor_unitario: ['VALOR UNITARIO'],
    fecha_baja: ['FECHA DADO DE BAJA'],
};

// Campos que se comparan contra la BD para decidir "coincide" vs "difiere".
// Los de inventario (marca, modelo, serie, influencia) se suman solo si la BD
// ya tiene esas columnas (migrations/add_equipo_datos_inventario.sql).
const CAMPOS_INVENTARIO = ['marca', 'modelo', 'n_serie', 'influencia_significativa', 'justificacion_influencia'];
// «Visible para Muestreador» no se compara ni se toma del Excel: la fija el tipo del equipo al guardar
// (utils/visibilidadMuestreador.js), así que un valor viejo en la planilla no aparece como cambio.
const CAMPOS_COMPARABLES = [
    'nombre', 'tipo', 'ubicacion', 'estado', 'sigla', 'correlativo',
    'tiene_fc', 'error0', 'error15', 'error30', 'equipo_asociado',
    'que_mide', 'unidad_medida_textual', 'unidad_medida_sigla',
    'informe', 'ultima_verificacion', 'siguiente_verificacion', 'plazo_vigencia',
    'estado_equipo', 'observacion', 'id_muestreador',
    'proveedor', 'fecha_compra', 'documento_compra', 'n_documento_compra', 'valor_unitario', 'fecha_baja',
];

const ETIQUETAS_CAMPO = {
    nombre: 'Nombre', tipo: 'Tipo', ubicacion: 'Sede / Ubicación', estado: 'Estado',
    sigla: 'Sigla', correlativo: 'Correlativo', tiene_fc: 'Tiene Factor de Corrección',
    error0: 'Error 0', error15: 'Error 15', error30: 'Error 30',
    equipo_asociado: 'Equipo Asociado', visible_muestreador: 'Visible para Muestreador',
    que_mide: 'Qué Mide', unidad_medida_textual: 'Unidad de Medida (texto)',
    unidad_medida_sigla: 'Unidad de Medida (sigla)', informe: 'Incluir en Informe',
    ultima_verificacion: 'Última Verificación', siguiente_verificacion: 'Siguiente Verificación',
    plazo_vigencia: 'Plazo de Vigencia', estado_equipo: 'Estado Operativo',
    observacion: 'Observación', id_muestreador: 'Responsable',
    proveedor: 'Proveedor', fecha_compra: 'Fecha de Compra', documento_compra: 'Documento',
    n_documento_compra: 'N° Documento', valor_unitario: 'Valor Unitario', fecha_baja: 'Fecha Dado de Baja',
    marca: 'Marca', modelo: 'Modelo', n_serie: 'N° de Serie',
    influencia_significativa: 'Influencia Significativa', justificacion_influencia: 'Justificación',
};

// "ALTA" / "alta" → "Alta" (el inventario mezcla mayúsculas).
const capitalizar = (v) => {
    if (v === null || v === undefined) return null;
    const t = String(v).trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : null;
};
const textoONull = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());

const CAMPOS_SI_NO = ['tiene_fc', 'visible_muestreador', 'informe'];
const CAMPOS_NUMERICOS = ['correlativo', 'error0', 'error15', 'error30', 'id_muestreador', 'valor_unitario'];
const CAMPOS_FECHA = ['ultima_verificacion', 'siguiente_verificacion', 'fecha_compra', 'fecha_baja'];

export const toYYYYMMDD = (value) => {
    if (!value) return null;
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return null;
        return value.toISOString().slice(0, 10);
    }
    const str = String(value).trim();
    if (!str) return null;
    // Formatos esperados: DD/MM/AAAA (plantilla) o AAAA-MM-DD (ya normalizado por la BD)
    const ddmmyyyy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (ddmmyyyy) {
        const [, d, m, y] = ddmmyyyy;
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    const iso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) {
        const [, y, m, d] = iso;
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    // Cualquier otra cosa no es una fecha real — "No Aplica", "N/I", "-", etc.
    // (habituales en el inventario real para campos sin dato). Devolverla tal
    // cual la haría compararse como si fuera una fecha válida y generaría
    // diferencias falsas contra la fecha real que ya tiene el equipo en la BD.
    return null;
};

export const parseCellValue = (raw) => {
    if (raw === null || raw === undefined) return null;
    if (raw instanceof Date) return raw;
    if (typeof raw === 'object') {
        if (raw.result !== undefined) return raw.result;
        if (Array.isArray(raw.richText)) return raw.richText.map((rt) => rt.text).join('');
        if (raw.text !== undefined) return raw.text;
        return null;
    }
    return raw;
};

export const esSiNo = (value) => {
    const n = normalize(value);
    return n === 'SI' || n === 'S' || n === 'TRUE' || n === '1';
};

// Devuelve true si la fila no trae ningún dato útil (para cortar al llegar
// a filas vacías al final de la hoja).
const filaVacia = (valores) => Object.values(valores).every((v) => v === null || v === '' || v === undefined);

class EquipoExcelImportService {
    /**
     * Lee el inventario real (OI-FoGe-21) subido y devuelve las filas
     * mapeadas a los nombres de campo que usan createEquipo/updateEquipo.
     * No toca la base de datos.
     */
    async parseEquiposExcel(fileBuffer) {
        const workbook = new ExcelJS.Workbook();
        try {
            await workbook.xlsx.load(fileBuffer);
        } catch (err) {
            throw new Error('El archivo no es un Excel (.xlsx) válido.');
        }

        const worksheet = workbook.getWorksheet('EQUIPOS MUESTREO') || workbook.worksheets[0];
        if (!worksheet) {
            throw new Error('El archivo Excel no tiene ninguna hoja con datos.');
        }

        // El inventario trae un bloque de membrete (logo, código del formulario,
        // fecha de vigencia) de alto variable antes de la tabla real — en vez de
        // asumir una fila fija, se busca la primera fila que tenga a la vez
        // "Código" y "Nombre de Equipo", que es la fila de encabezados real.
        let headerRowIndex = null;
        let columnaPorCampo = {};
        const maxScan = Math.min(20, worksheet.rowCount);
        for (let r = 1; r <= maxScan; r++) {
            const candidato = {};
            worksheet.getRow(r).eachCell({ includeEmpty: false }, (cell, colNumber) => {
                const header = normalize(parseCellValue(cell.value));
                if (!header) return;
                for (const [campo, keywords] of Object.entries(HEADER_KEYWORDS)) {
                    if (candidato[campo]) continue; // ya encontrado en esta fila, no sobrescribir
                    if (keywords.some((kw) => header.includes(kw))) {
                        candidato[campo] = colNumber;
                    }
                }
            });
            if (candidato.codigo && candidato.nombre) {
                headerRowIndex = r;
                columnaPorCampo = candidato;
                break;
            }
        }

        if (!headerRowIndex) {
            throw new Error('No se encontraron las columnas esperadas (Código, Nombre de Equipo) en el archivo. ¿Es el inventario OI-FoGe-21?');
        }

        const getValor = (row, campo) => {
            const col = columnaPorCampo[campo];
            if (!col) return null;
            const parsed = parseCellValue(row.getCell(col).value);
            if (parsed === null || parsed === undefined) return null;
            if (typeof parsed === 'string') {
                const trimmed = parsed.trim();
                return trimmed === '' ? null : trimmed;
            }
            return parsed;
        };

        const rows = [];
        const rowErrors = [];
        // rowCount es el número de la última fila; actualRowCount es solo cuántas filas tienen datos
        // (las vacías del membrete lo achican y se perdían los últimos equipos del archivo).
        const lastRow = worksheet.rowCount;

        for (let rowNumber = headerRowIndex + 1; rowNumber <= lastRow; rowNumber++) {
            const row = worksheet.getRow(rowNumber);

            const valoresCrudos = {};
            for (const campo of Object.keys(HEADER_KEYWORDS)) {
                valoresCrudos[campo] = getValor(row, campo);
            }
            if (filaVacia(valoresCrudos)) continue;

            const codigo = valoresCrudos.codigo ? String(valoresCrudos.codigo).trim() : null;

            try {
                // Prioridad entre los ciclos de verificación que trae el inventario:
                // Contrastación Semestral primero (la calibración "oficial"), luego
                // Mantención Anual y por último Verificación Trimestral T° (el único
                // ciclo de las sondas pH/T°, que traen las otras dos en "No Aplica").
                // Solo se usa un ciclo si tiene AMBAS fechas (última Y
                // próxima) — así nunca se mezcla la última de un ciclo con la próxima de
                // otro. Si ninguno trae el par completo, se deja null a propósito: el
                // fallback a hoy/+90 días es solo para crear equipos nuevos y se aplica
                // en el frontend, no acá — si lo pusiéramos acá, cada equipo sin fecha
                // real en el Excel se marcaría "difiere" contra la fecha real que ya
                // tiene guardada en la BD.
                const contrastacionUltima = toYYYYMMDD(valoresCrudos.contrastacion_ultima);
                const contrastacionProxima = toYYYYMMDD(valoresCrudos.contrastacion_proxima);
                const mantencionUltima = toYYYYMMDD(valoresCrudos.mantencion_ultima);
                const mantencionProxima = toYYYYMMDD(valoresCrudos.mantencion_proxima);
                const trimestralUltima = toYYYYMMDD(valoresCrudos.trimestral_ultima);
                const trimestralProxima = toYYYYMMDD(valoresCrudos.trimestral_proxima);
                let ultimaVerificacion = null;
                let siguienteVerificacion = null;
                // Si el nombre tiene regla (reglasControlEquipo.js) manda la regla: solo
                // se mira el ciclo que le corresponde (la sonda de caudal o el molinete
                // toman el que traiga fechas entre los dos permitidos; los termómetros
                // patrón guardan su calibración anual en las columnas trimestrales; los
                // complementos no llevan fechas). Sin regla, se usa el orden de arriba.
                const paresPorModalidad = {
                    CONTRASTACION_SEMESTRAL: [contrastacionUltima, contrastacionProxima],
                    MANTENCION_ANUAL: [mantencionUltima, mantencionProxima],
                    VERIFICACION_TRIMESTRAL: [trimestralUltima, trimestralProxima],
                    CALIBRACION_ANUAL: [trimestralUltima, trimestralProxima],
                };
                let modalidadControl = null;
                const reglaControl = reglaDeEquipo(valoresCrudos.nombre);
                if (reglaControl) {
                    const elegida = reglaControl.permitidas.find((m) => paresPorModalidad[m]?.[0] && paresPorModalidad[m]?.[1]);
                    modalidadControl = elegida || reglaControl.defecto;
                    if (elegida) [ultimaVerificacion, siguienteVerificacion] = paresPorModalidad[elegida];
                } else if (contrastacionUltima && contrastacionProxima) {
                    ultimaVerificacion = contrastacionUltima;
                    siguienteVerificacion = contrastacionProxima;
                } else if (mantencionUltima && mantencionProxima) {
                    ultimaVerificacion = mantencionUltima;
                    siguienteVerificacion = mantencionProxima;
                } else if (trimestralUltima && trimestralProxima) {
                    ultimaVerificacion = trimestralUltima;
                    siguienteVerificacion = trimestralProxima;
                }

                // Activo/Inactivo se deriva del texto de Estado — el inventario no trae
                // una columna separada para esto. "Fuera de Servicio" cuenta como
                // Inactivo igual que "Dado de Baja" (mismo criterio que ahora aplica
                // también equipo.service.js al crear/editar).
                // Variantes de la planilla ("Operativa", "De Baja"…) → uno de los 3 estados oficiales.
                const estadoEquipo = normalizarEstadoEquipo(valoresCrudos.estado_equipo);
                const estadoTexto = normalize(estadoEquipo);
                const estado = (estadoTexto.includes('BAJA') || estadoTexto.includes('FUERA DE SERVICIO')) ? 'Inactivo' : 'Activo';

                const parsedRow = {
                    rowNumber,
                    codigo,
                    nombre: valoresCrudos.nombre,
                    ubicacion: valoresCrudos.ubicacion,
                    estado,
                    estado_equipo: estadoEquipo,
                    responsable_nombre: valoresCrudos.responsable_nombre,
                    observacion: valoresCrudos.observacion,
                    ultima_verificacion: ultimaVerificacion,
                    siguiente_verificacion: siguienteVerificacion,
                    modalidad_control: modalidadControl,
                    proveedor: valoresCrudos.proveedor,
                    fecha_compra: toYYYYMMDD(valoresCrudos.fecha_compra),
                    documento_compra: valoresCrudos.documento_compra,
                    // El Excel mezcla número ("208691") y texto ("N/I") en esta columna.
                    n_documento_compra: valoresCrudos.n_documento_compra !== null ? String(valoresCrudos.n_documento_compra) : null,
                    // "N/I" / "Pendiente" no son un monto: mandarlos a la columna numérica
                    // hacía fallar el update completo del equipo.
                    valor_unitario: Number.isFinite(Number(valoresCrudos.valor_unitario)) && valoresCrudos.valor_unitario !== null
                        ? Number(valoresCrudos.valor_unitario) : null,
                    fecha_baja: toYYYYMMDD(valoresCrudos.fecha_baja),
                    marca: textoONull(valoresCrudos.marca),
                    modelo: textoONull(valoresCrudos.modelo),
                    n_serie: textoONull(valoresCrudos.serie),
                    influencia_significativa: capitalizar(valoresCrudos.influencia_significativa),
                    justificacion_influencia: textoONull(valoresCrudos.justificacion_influencia),
                    referencia: {
                        marca: valoresCrudos.marca,
                        modelo: valoresCrudos.modelo,
                        serie: valoresCrudos.serie,
                    },
                };
                const previa = parsedRow.codigo ? rows.findIndex((r) => r.codigo === parsedRow.codigo) : -1;
                if (previa >= 0) {
                    // Código repetido: se queda la fila Operativa; si las dos están en el mismo estado, la última.
                    const { usar, motivo } = elegirFilaRepetida(rows[previa], parsedRow);
                    rowErrors.push({
                        rowNumber,
                        message: `El código ${parsedRow.codigo} está repetido en el Excel (filas ${rows[previa].rowNumber} y ${rowNumber}); se usará la fila ${usar.rowNumber} (${motivo}).`,
                    });
                    if (usar === parsedRow) rows.splice(previa, 1, parsedRow);
                } else {
                    rows.push(parsedRow);
                }
            } catch (err) {
                rowErrors.push({ rowNumber, message: `No se pudo leer la fila: ${err.message}` });
            }
        }

        return { rows, rowErrors };
    }

    /**
     * Compara las filas ya parseadas contra los equipos reales de la BD
     * (match por código) y devuelve el resumen + detalle de diferencias.
     */
    async compararConBD(parsedRows) {
        const { data: equiposDB } = await equipoService.getEquipos({ page: 1, limit: 100000 });
        const equiposPorCodigo = new Map(
            (equiposDB || [])
                .filter((e) => e.codigo)
                .map((e) => [normalize(e.codigo), e])
        );

        let muestreadores = [];
        try {
            muestreadores = await adminService.getMuestreadores('', '');
        } catch (err) {
            logger.error('[EquipoExcelImport] No se pudo cargar muestreadores:', err);
        }
        const muestreadorPorNombre = mapaMuestreadoresPorNombre(muestreadores);

        // El inventario no trae Tipo / Qué Mide / Unidad de Medida — se resuelven
        // desde el catálogo de equipos por coincidencia de Nombre (el mismo que ya
        // usa EquipoForm al autocompletar esos campos al elegir un nombre).
        let catalogo = [];
        try {
            catalogo = await equipoService.getEquipoCatalogo();
        } catch (err) {
            logger.error('[EquipoExcelImport] No se pudo cargar el catálogo de equipos:', err);
        }
        const catalogoPorNombre = new Map(
            (catalogo || [])
                .filter((c) => c.nombre)
                .map((c) => [normalize(c.nombre), c])
        );

        // Con la migración aplicada, getEquipos ya trae estas columnas.
        const conInventario = (equiposDB || []).some((e) => Object.prototype.hasOwnProperty.call(e, 'marca'));
        const comparables = conInventario ? [...CAMPOS_COMPARABLES, ...CAMPOS_INVENTARIO] : CAMPOS_COMPARABLES;

        const items = parsedRows.map((row) => {
            const warnings = [];

            let idMuestreadorResuelto = null;
            if (row.responsable_nombre) {
                const match = muestreadorPorNombre.get(resolveNombreMuestreador(row.responsable_nombre));
                if (match) {
                    idMuestreadorResuelto = match.id_muestreador;
                } else {
                    warnings.push(`Responsable "${row.responsable_nombre}" no fue encontrado en el sistema; selecciónelo manualmente al editar.`);
                }
            }

            const catalogoMatch = row.nombre ? catalogoPorNombre.get(normalize(row.nombre)) : null;
            if (row.nombre && !catalogoMatch) {
                warnings.push(`Nombre "${row.nombre}" no está en el catálogo de equipos; complete Tipo manualmente al editar.`);
            }

            const excelData = {
                codigo: row.codigo,
                nombre: row.nombre,
                tipo: catalogoMatch?.tipo_equipo || null,
                que_mide: catalogoMatch?.que_mide || null,
                unidad_medida_textual: catalogoMatch?.unidad_medida_textual || null,
                unidad_medida_sigla: catalogoMatch?.unidad_medida_sigla || null,
                ubicacion: row.ubicacion,
                estado: row.estado,
                estado_equipo: row.estado_equipo,
                ultima_verificacion: row.ultima_verificacion,
                siguiente_verificacion: row.siguiente_verificacion,
                modalidad_control: row.modalidad_control,
                observacion: row.observacion,
                id_muestreador: idMuestreadorResuelto,
                proveedor: row.proveedor,
                fecha_compra: row.fecha_compra,
                documento_compra: row.documento_compra,
                n_documento_compra: row.n_documento_compra,
                valor_unitario: row.valor_unitario,
                fecha_baja: row.fecha_baja,
                marca: row.marca,
                modelo: row.modelo,
                n_serie: row.n_serie,
                influencia_significativa: row.influencia_significativa,
                justificacion_influencia: row.justificacion_influencia,
            };

            if (!row.codigo) {
                return {
                    rowNumber: row.rowNumber,
                    codigo: null,
                    nombre: row.nombre,
                    status: 'no_existe',
                    id_equipo: null,
                    excelData,
                    diffs: [],
                    warnings: [...warnings, 'La fila no trae Código: no se puede verificar si ya existe, se tratará como equipo nuevo.'],
                    referencia: row.referencia,
                };
            }

            const equipoDB = equiposPorCodigo.get(normalize(row.codigo));

            if (!equipoDB) {
                return {
                    rowNumber: row.rowNumber,
                    codigo: row.codigo,
                    nombre: row.nombre,
                    status: 'no_existe',
                    id_equipo: null,
                    excelData,
                    diffs: [],
                    warnings,
                    referencia: row.referencia,
                };
            }

            // El Excel tiene prioridad: aunque su verificación sea más antigua que
            // la registrada, sus fechas se ofrecen para actualizar (solo se avisa).
            if (esVerificacionMasAntigua(excelData.ultima_verificacion, equipoDB.ultima_verificacion)) {
                warnings.push(`El Excel trae una verificación más antigua (${excelData.ultima_verificacion}) que la registrada (${toYYYYMMDD(equipoDB.ultima_verificacion)}); al actualizar se usan las fechas del Excel.`);
            }

            // Si el Excel lo trae Activo y el sistema lo tiene Inactivo pero las fechas no
            // cambian (o siguen vencidas), actualizar el estado no basta: se avisa primero.
            const avisoActivacion = advertenciaActivacion(excelData, equipoDB, new Date().toISOString().slice(0, 10));
            if (avisoActivacion) warnings.unshift(avisoActivacion);

            const diffs = [];
            for (const campo of comparables) {
                const valorExcel = excelData[campo];
                const valorBD = equipoDB[campo];
                if (!sonEquivalentes(campo, valorExcel, valorBD)) {
                    diffs.push({
                        campo,
                        etiqueta: ETIQUETAS_CAMPO[campo] || campo,
                        valorExcel,
                        valorBD,
                    });
                }
            }

            return {
                rowNumber: row.rowNumber,
                codigo: row.codigo,
                nombre: row.nombre,
                status: diffs.length > 0 ? 'difiere' : 'coincide',
                id_equipo: equipoDB.id_equipo,
                excelData,
                diffs,
                warnings,
                referencia: row.referencia,
                // Ficha actual del equipo, para el panel "Ver" del análisis.
                equipo: equipoDB,
            };
        });
        anotarResponsables(items, parsedRows, muestreadores);

        // Equipos que están en el sistema pero NO en el Excel: solo para
        // consultarlos (no se actualizan ni se crean desde el análisis).
        const codigosExcel = new Set(parsedRows.filter((r) => r.codigo).map((r) => normalize(r.codigo)));
        const soloEnBD = (equiposDB || []).filter((e) => !e.codigo || !codigosExcel.has(normalize(e.codigo)));

        const resumen = {
            total: items.length,
            coinciden: items.filter((i) => i.status === 'coincide').length,
            difieren: items.filter((i) => i.status === 'difiere').length,
            noExisten: items.filter((i) => i.status === 'no_existe').length,
            soloEnBD: soloEnBD.length,
        };

        return { resumen, items, soloEnBD };
    }
}

function sonEquivalentes(campo, valorExcel, valorBD) {
    // Si el Excel no trae el campo (celda vacía), no se considera una
    // diferencia — solo se compara lo que el usuario efectivamente llenó.
    // Debe ir antes que las ramas por tipo: de lo contrario un Error0/Tiene FC
    // vacío se comparaba como 0/NO literal y generaba diferencias falsas.
    if (valorExcel === null || valorExcel === undefined || valorExcel === '') return true;

    if (CAMPOS_SI_NO.includes(campo)) {
        return esSiNo(valorExcel) === esSiNo(valorBD);
    }
    if (CAMPOS_FECHA.includes(campo)) {
        return (toYYYYMMDD(valorExcel) || null) === (toYYYYMMDD(valorBD) || null);
    }
    if (CAMPOS_NUMERICOS.includes(campo)) {
        const a = Number(valorExcel);
        const b = valorBD === null || valorBD === undefined || valorBD === '' ? 0 : Number(valorBD);
        if (Number.isNaN(a) || Number.isNaN(b)) return normalize(valorExcel) === normalize(valorBD);
        // Tolerancia: los errores se guardan con 1 decimal y el Excel trae ruido de
        // punto flotante (-0.0600000000000008 vs -0.1 ya redondeado).
        return Math.abs(a - b) < 0.005;
    }
    if (campo === 'observacion') {
        // La observación se AGREGA (nunca se sobreescribe — ver appendObservacion
        // en el frontend), así que después de actualizarla una vez el valor en
        // BD nunca vuelve a ser idéntico al del Excel. Si ya quedó incluida como
        // substring, no es una diferencia real — compararla por igualdad exacta
        // la marcaría como "distinta" para siempre y la agregaría de nuevo en
        // cada reanálisis.
        return lineasNuevasObservacion(valorExcel, valorBD).length === 0;
    }
    return normalize(valorExcel) === normalize(valorBD);
}

export default new EquipoExcelImportService();
