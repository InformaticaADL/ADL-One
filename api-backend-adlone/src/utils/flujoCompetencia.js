// Flujo de documentos de una competencia del muestreador (Gestión de Calidad). Solo reglas: no lee ni guarda nada
// (se prueba aparte, ver flujoCompetencia.test.js). El servicio es services/competenciaFlujo.service.js.
//
// Primer año (capacitación), en este orden:
//   Rhu-09 → Rhu-11 → Rhu-05 → Rhu-06 práctica → Rhu-20 → Rhu-06 supervisión → Rhu-35 → Rhu-04.
//   Rhu-09, Rhu-11 y Rhu-05 son de la persona: se adjuntan una vez y cuentan para todas sus competencias (en un ciclo
//   que se reinició, solo los de fecha igual o posterior al reinicio). Los demás son de cada competencia.
//   Con todos los pasos cumplidos la competencia queda autorizada (fecha: la del Rhu-04) y se habilita sola.
// Años siguientes (monitoreo): Rhu-35 → Rhu-39, cada año desde la autorización o el último Rhu-39 aprobado.
//   Un Rhu-39 reprobado cierra el ciclo (la competencia se deshabilita) y abre otro que parte otra vez en el Rhu-09.

export const PASOS_INICIAL = [
    { paso: 'RHU09', codigo: 'Rhu-09', nombre: 'Detección e identificación de necesidades de capacitación', persona: true },
    { paso: 'RHU11', codigo: 'Rhu-11', nombre: 'Plan de entrenamiento', persona: true },
    { paso: 'RHU05', codigo: 'Rhu-05', nombre: 'Capacitación interna', persona: true },
    { paso: 'RHU06P', codigo: 'Rhu-06', nombre: 'Evaluación práctica', persona: false },
    { paso: 'RHU20', codigo: 'Rhu-20', nombre: 'Evaluación de eficacia del muestreo', persona: false },
    { paso: 'RHU06S', codigo: 'Rhu-06', nombre: 'Evaluación por supervisión', persona: false },
    { paso: 'RHU35', codigo: 'Rhu-35', nombre: 'Supervisión / monitoreo de proceso', persona: false },
    { paso: 'RHU04', codigo: 'Rhu-04', nombre: 'Autorización de competencia', persona: false },
];
export const PASOS_MONITOREO = [
    { paso: 'MON35', codigo: 'Rhu-35', nombre: 'Supervisión / monitoreo de proceso', persona: false },
    { paso: 'MON39', codigo: 'Rhu-39', nombre: 'Supervisión integral (monitoreo anual)', persona: false },
];
export const PASOS = [...PASOS_INICIAL, ...PASOS_MONITOREO];
export const pasoPorClave = (clave) => PASOS.find((p) => p.paso === clave) || null;
export const esPasoPersona = (clave) => !!pasoPorClave(clave)?.persona;
export const esPasoMonitoreo = (clave) => PASOS_MONITOREO.some((p) => p.paso === clave);
/** Pasos que puede ocupar un formulario según su código (el Rhu-06 tiene dos; el Rhu-35, capacitación o monitoreo). */
export const pasosDeCodigo = (codigo) => PASOS.filter((p) => p.codigo === codigo).map((p) => p.paso);
export const CODIGOS_FLUJO = [...new Set(PASOS.map((p) => p.codigo))];

export const DIAS_POR_VENCER = 30;

const ymd = (f) => (f ? String(f instanceof Date ? f.toISOString() : f).slice(0, 10) : null);
/** Un año después de una fecha 'YYYY-MM-DD' (29/02 → 28/02 del año siguiente). */
export const unAnioDespues = (fecha) => {
    const [a, m, d] = ymd(fecha).split('-').map(Number);
    const ultimo = new Date(Date.UTC(a + 1, m, 0)).getUTCDate();
    return `${a + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
};
const diasEntre = (desde, hasta) => Math.round((Date.parse(`${ymd(hasta)}T00:00:00Z`) - Date.parse(`${ymd(desde)}T00:00:00Z`)) / 86400000);
const porFecha = (a, b) => String(ymd(a.fecha_documento) || '').localeCompare(String(ymd(b.fecha_documento) || '')) || (a.id_documento || 0) - (b.id_documento || 0);

/** ¿Este documento de la persona cuenta en el ciclo? En un ciclo reiniciado, solo los de la fecha de reinicio en adelante. */
export const cuentaEnCiclo = (doc, ciclo) => !ciclo.fecha_inicio || (!!doc.fecha_documento && ymd(doc.fecha_documento) >= ymd(ciclo.fecha_inicio));

/**
 * Monitoreos anuales de un ciclo autorizado, en orden: cada Rhu-39 cierra un monitoreo con los Rhu-35 que vinieron antes
 * de él. Si hay Rhu-35 después del último Rhu-39, queda un monitoreo «en curso».
 */
export const monitoreosDe = (docs) => {
    const lista = [];
    let actual = { rhu35: [], rhu39: null };
    for (const d of [...docs].filter((x) => esPasoMonitoreo(x.paso)).sort(porFecha)) {
        if (d.paso === 'MON35') actual.rhu35.push(d);
        else {
            actual.rhu39 = d;
            lista.push(actual);
            actual = { rhu35: [], rhu39: null };
        }
    }
    if (actual.rhu35.length) lista.push(actual);
    return lista.map((m, i) => ({
        numero: i + 1,
        rhu35: m.rhu35,
        rhu39: m.rhu39,
        resultado: m.rhu39 ? m.rhu39.resultado : null,
        fecha: ymd(m.rhu39?.fecha_documento || m.rhu35.at(-1)?.fecha_documento),
        // Un Rhu-39 sin su Rhu-35 antes: el monitoreo queda registrado, pero incompleto.
        falta_rhu35: !!m.rhu39 && !m.rhu35.length,
    }));
};

/** Hasta cuándo está al día el monitoreo de un ciclo autorizado: un año desde la autorización o el último Rhu-39 aprobado. */
export const venceMonitoreo = (ciclo, monitoreos) => {
    if (ciclo.estado !== 'AUTORIZADA' || !ciclo.fecha_autorizacion) return null;
    const aprobados = monitoreos.filter((m) => m.resultado === 'APROBADO' && m.fecha).map((m) => m.fecha).sort();
    const base = [ymd(ciclo.fecha_autorizacion), ...aprobados].sort().at(-1);
    return unAnioDespues(base);
};

export const estadoVencimiento = (vence, hoy) => {
    if (!vence) return null;
    const dias = diasEntre(hoy, vence);
    if (dias < 0) return 'VENCIDO';
    if (dias <= DIAS_POR_VENCER) return 'POR_VENCER';
    return 'AL_DIA';
};

/**
 * Estado de un ciclo: cada paso del primer año con sus documentos y si está cumplido, qué falta, si ya se puede
 * autorizar, los monitoreos y el vencimiento. `docsCiclo`: los de la competencia en este ciclo; `docsPersona`: los
 * Rhu-09/11/05 de la persona (se filtran por la fecha de inicio del ciclo).
 */
export const estadoCiclo = (ciclo, docsCiclo, docsPersona, hoy) => {
    const pasos = PASOS_INICIAL.map((p) => {
        const documentos = (p.persona
            ? docsPersona.filter((d) => d.paso === p.paso && cuentaEnCiclo(d, ciclo))
            : docsCiclo.filter((d) => d.paso === p.paso)).sort(porFecha);
        return { ...p, documentos, cumplido: documentos.length > 0, fecha: ymd(documentos[0]?.fecha_documento) };
    });
    const faltan = pasos.filter((p) => !p.cumplido).map((p) => p.paso);
    // Orden: cada paso cumplido no debería tener fecha anterior a la de un paso que va antes. Solo se avisa.
    const advertencias = [];
    let previo = null;
    for (const p of pasos.filter((x) => x.fecha)) {
        if (previo && p.fecha < previo.fecha) advertencias.push(`${p.codigo} (${p.nombre}) tiene fecha anterior a ${previo.codigo} (${previo.nombre}).`);
        else previo = p;
    }
    const monitoreos = monitoreosDe(docsCiclo);
    const vence = venceMonitoreo(ciclo, monitoreos);
    const rhu04 = pasos.find((p) => p.paso === 'RHU04').documentos;
    return {
        ...ciclo,
        fecha_inicio: ymd(ciclo.fecha_inicio),
        fecha_autorizacion: ymd(ciclo.fecha_autorizacion),
        fecha_cierre: ymd(ciclo.fecha_cierre),
        pasos,
        faltan,
        completo: faltan.length === 0,
        // Fecha con que se autoriza: la del último Rhu-04.
        fecha_para_autorizar: faltan.length === 0 ? ymd(rhu04.at(-1)?.fecha_documento) : null,
        advertencias,
        monitoreos,
        vence_monitoreo: vence,
        estado_monitoreo: estadoVencimiento(vence, hoy),
        // Un Rhu-39 reprobado después de la autorización: el ciclo se cierra y se parte de nuevo.
        rhu39_reprobado: ciclo.estado === 'AUTORIZADA'
            ? monitoreos.find((m) => m.resultado === 'REPROBADO' && m.rhu39)?.rhu39 ?? null
            : null,
    };
};
