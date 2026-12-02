import ExcelJS from 'exceljs';
import logger from '../utils/logger.js';
import equipoService from './equipo.service.js';
import { adminService } from './admin.service.js';
import { resolverModalidad, calcularSiguiente, MODALIDADES } from '../utils/reglasControlEquipo.js';
import { lineasNuevasObservacion, normalize, toYYYYMMDD, parseCellValue, esSiNo, resolveNombreMuestreador, mapaMuestreadoresPorNombre, anotarResponsables, esVerificacionMasAntigua } from './equipo-excel-import.service.js';

// Columnas del "Resumen Verificaciones Intermedias T°". Los puntos de Error
// (0,0°C / 15,0°C / 30,0°C) vienen ANTES que su espejo "Factor de Corrección"
// (mismo prefijo numérico, sin el "C"), así que al escanear encabezados de
// izquierda a derecha el primer match para error0/15/30 siempre es la columna
// de Error real — la de Factor de Corrección queda sin mapear a propósito,
// porque es solo el valor de Error con el signo invertido, no se guarda aparte.
const HEADER_KEYWORDS = {
    codigo: ['CODIGO'],
    ubicacion: ['SEDE'],
    responsable_nombre: ['RESPONSABLE'],
    fecha: ['FECHA'],
    error0: ['0,0'],
    error15: ['15,0'],
    error30: ['30,0'],
    estado_equipo: ['ESTADO'],
    observacion: ['OBSERVACION'],
    equipo_asociado: ['ASOCIADO'],
};

// 'ubicacion' usa el mismo nombre de campo y la misma columna "Sede" que el
// analizador de Inventario (mae_equipo.sede) — mismo criterio de comparación:
// solo aparece como diferencia si no coincide con lo que ya tiene el equipo.
const CAMPOS_COMPARABLES = [
    'ubicacion', 'error0', 'error15', 'error30', 'tiene_fc', 'ultima_verificacion', 'siguiente_verificacion',
    'estado_equipo', 'observacion', 'equipo_asociado', 'id_muestreador',
];

const ETIQUETAS_CAMPO = {
    ubicacion: 'Sede / Ubicación',
    error0: 'Error 0', error15: 'Error 15', error30: 'Error 30',
    tiene_fc: 'Tiene Factor de Corrección', ultima_verificacion: 'Última Verificación', siguiente_verificacion: 'Siguiente Revisión',
    estado_equipo: 'Estado Operativo', observacion: 'Observación',
    equipo_asociado: 'Equipo Asociado', id_muestreador: 'Responsable',
};

const CAMPOS_NUMERICOS = ['error0', 'error15', 'error30', 'id_muestreador'];
const CAMPOS_FECHA = ['ultima_verificacion', 'siguiente_verificacion'];
const CAMPOS_SI_NO = ['tiene_fc'];

const filaVacia = (valores) => Object.values(valores).every((v) => v === null || v === '' || v === undefined);

class EquipoTemperaturaImportService {
    /**
     * Lee el "Resumen Verificaciones Intermedias T°" y devuelve las filas
     * mapeadas. No toca la base de datos. No crea equipos: este archivo no
     * trae nombre/tipo/sede, no hay con qué dar de alta uno nuevo válido.
     */
    async parseTemperaturaExcel(fileBuffer) {
        const workbook = new ExcelJS.Workbook();
        try {
            await workbook.xlsx.load(fileBuffer);
        } catch (err) {
            throw new Error('El archivo no es un Excel (.xlsx) válido.');
        }

        const worksheet = workbook.getWorksheet('Verif. T°') || workbook.worksheets[0];
        if (!worksheet) {
            throw new Error('El archivo Excel no tiene ninguna hoja con datos.');
        }

        let headerRowIndex = null;
        let columnaPorCampo = {};
        const maxScan = Math.min(15, worksheet.rowCount);
        for (let r = 1; r <= maxScan; r++) {
            const candidato = {};
            worksheet.getRow(r).eachCell({ includeEmpty: false }, (cell, colNumber) => {
                const header = normalize(parseCellValue(cell.value));
                if (!header) return;
                for (const [campo, keywords] of Object.entries(HEADER_KEYWORDS)) {
                    if (candidato[campo]) continue;
                    if (keywords.some((kw) => header.includes(kw))) {
                        candidato[campo] = colNumber;
                    }
                }
            });
            if (candidato.codigo && candidato.error0) {
                headerRowIndex = r;
                columnaPorCampo = candidato;
                break;
            }
        }

        if (!headerRowIndex) {
            throw new Error('No se encontraron las columnas esperadas (Codigo Interno, Error 0,0°C, etc.) en el archivo. ¿Es el "Resumen Verificaciones Intermedias T°"?');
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
            if (!codigo) {
                rowErrors.push({ rowNumber, message: 'La fila no trae Código Interno, se omite.' });
                continue;
            }

            try {
                // El factor de corrección se guarda con 1 decimal: se redondea acá para no
                // arrastrar el ruido de punto flotante del Excel (-0.0600000000000008).
                const aError = (v) => (v !== null ? Math.round(Number(v) * 10) / 10 : null);
                const error0 = aError(valoresCrudos.error0);
                const error15 = aError(valoresCrudos.error15);
                const error30 = aError(valoresCrudos.error30);
                rows.push({
                    rowNumber,
                    codigo,
                    ubicacion: valoresCrudos.ubicacion,
                    responsable_nombre: valoresCrudos.responsable_nombre,
                    ultima_verificacion: toYYYYMMDD(valoresCrudos.fecha),
                    error0,
                    error15,
                    error30,
                    // Si vino al menos un punto de error, se asume que el equipo sí
                    // tiene factor de corrección registrado para esta verificación.
                    tiene_fc: (error0 !== null || error15 !== null || error30 !== null) ? 'SI' : null,
                    estado_equipo: valoresCrudos.estado_equipo,
                    observacion: valoresCrudos.observacion,
                    equipo_asociado: valoresCrudos.equipo_asociado,
                });
            } catch (err) {
                rowErrors.push({ rowNumber, message: `No se pudo leer la fila: ${err.message}` });
            }
        }

        return { rows, rowErrors };
    }

    /**
     * Compara las filas ya parseadas contra los equipos reales de la BD
     * (match por código). Solo compara los campos de temperatura/estado que
     * trae este archivo — nunca nombre/tipo/ubicación, que no vienen acá.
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
            logger.error('[EquipoTemperaturaImport] No se pudo cargar muestreadores:', err);
        }
        const muestreadorPorNombre = mapaMuestreadoresPorNombre(muestreadores);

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

            const excelData = {
                ubicacion: row.ubicacion,
                error0: row.error0,
                error15: row.error15,
                error30: row.error30,
                tiene_fc: row.tiene_fc,
                ultima_verificacion: row.ultima_verificacion,
                estado_equipo: row.estado_equipo,
                observacion: row.observacion,
                equipo_asociado: row.equipo_asociado,
                id_muestreador: idMuestreadorResuelto,
            };

            const equipoDB = equiposPorCodigo.get(normalize(row.codigo));

            if (!equipoDB) {
                return {
                    rowNumber: row.rowNumber,
                    codigo: row.codigo,
                    nombre: null,
                    status: 'no_encontrado',
                    id_equipo: null,
                    excelData,
                    diffs: [],
                    warnings: [...warnings, 'No existe ningún equipo con este código en el sistema.'],
                };
            }

            // La fecha del Excel es la de la verificación (cuándo se hizo). Según el control
            // del equipo (reglasControlEquipo.js) se guarda como Última y la Siguiente se
            // calcula con su frecuencia: 3 meses la verificación trimestral de T°, 12 meses la
            // calibración anual de los termómetros patrón. Si el equipo lleva otro control
            // (mantención anual, contrastación semestral) o no vence, esta fecha no le
            // corresponde y no se toca: solo se avisa.
            const modalidad = resolverModalidad(equipoDB.nombre, equipoDB.modalidad_control) || 'VERIFICACION_TRIMESTRAL';
            if (excelData.ultima_verificacion) {
                if (modalidad === 'VERIFICACION_TRIMESTRAL' || modalidad === 'CALIBRACION_ANUAL') {
                    excelData.siguiente_verificacion = calcularSiguiente(excelData.ultima_verificacion, modalidad);
                    if (excelData.siguiente_verificacion && excelData.siguiente_verificacion < new Date().toISOString().slice(0, 10)) {
                        warnings.push(`Con la fecha del Excel (${excelData.ultima_verificacion}) la Siguiente revisión (${MODALIDADES[modalidad].corto}) quedaría el ${excelData.siguiente_verificacion}, que ya venció; el equipo seguirá vencido hasta registrar una verificación más reciente.`);
                    }
                } else {
                    warnings.push(`La fecha de verificación del Excel (${excelData.ultima_verificacion}) no se aplica: este equipo lleva ${MODALIDADES[modalidad].nombre}, no verificación trimestral de T°.`);
                    excelData.ultima_verificacion = null;
                }
            }

            // El Excel tiene prioridad: aunque su verificación sea más antigua que
            // la registrada, su fecha se ofrece para actualizar (solo se avisa).
            if (esVerificacionMasAntigua(excelData.ultima_verificacion, equipoDB.ultima_verificacion)) {
                warnings.push(`El Excel trae una verificación más antigua (${excelData.ultima_verificacion}) que la registrada (${toYYYYMMDD(equipoDB.ultima_verificacion)}); al actualizar se usa la fecha del Excel.`);
            }

            const diffs = [];
            for (const campo of CAMPOS_COMPARABLES) {
                const valorExcel = excelData[campo];
                const valorBD = equipoDB[campo];

                if (campo === 'equipo_asociado') {
                    // Solo se ofrece agregar el equipo asociado cuando en la BD ese
                    // campo está vacío para este equipo (nunca se sobreescribe uno ya
                    // cargado) y cuando el código que trae el Excel corresponde a un
                    // equipo real del sistema (nunca se deja un vínculo a un código
                    // que no existe).
                    if (!valorExcel) continue;
                    const bdVacio = !valorBD || valorBD === '0' || normalize(String(valorBD)) === 'NO APLICA';
                    const referenciaExiste = equiposPorCodigo.has(normalize(String(valorExcel)));
                    if (bdVacio && referenciaExiste) {
                        diffs.push({ campo, etiqueta: ETIQUETAS_CAMPO[campo], valorExcel, valorBD });
                    }
                    continue;
                }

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
                nombre: equipoDB.nombre,
                status: diffs.length > 0 ? 'difiere' : 'coincide',
                id_equipo: equipoDB.id_equipo,
                excelData,
                diffs,
                warnings,
            };
        });
        anotarResponsables(items, parsedRows, muestreadores);

        const resumen = {
            total: items.length,
            coinciden: items.filter((i) => i.status === 'coincide').length,
            difieren: items.filter((i) => i.status === 'difiere').length,
            noEncontrados: items.filter((i) => i.status === 'no_encontrado').length,
        };

        return { resumen, items };
    }
}

function sonEquivalentes(campo, valorExcel, valorBD) {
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
        // Igual que en el analizador de Inventario: la observación se AGREGA,
        // nunca se sobreescribe, así que comparar por igualdad exacta la
        // marcaría como "distinta" para siempre tras la primera actualización.
        return lineasNuevasObservacion(valorExcel, valorBD).length === 0;
    }
    return normalize(valorExcel) === normalize(valorBD);
}

export default new EquipoTemperaturaImportService();
