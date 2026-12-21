import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoCiclo, monitoreosDe, unAnioDespues, estadoVencimiento, pasosDeCodigo, cuentaEnCiclo } from './flujoCompetencia.js';
import { agruparHojas, competenciasDelTexto, fechaDeHoja } from '../services/competenciaFlujo.service.js';

let id = 0;
const doc = (paso, fecha, extra = {}) => ({ id_documento: ++id, paso, fecha_documento: fecha, ...extra });
const persona = [doc('RHU09', '2025-01-10'), doc('RHU11', '2025-01-15'), doc('RHU05', '2025-02-01')];
const primerAnio = [doc('RHU06P', '2025-02-10'), doc('RHU20', '2025-02-20'), doc('RHU06S', '2025-03-01'), doc('RHU35', '2025-03-10'), doc('RHU04', '2025-03-15')];
const ciclo = (extra = {}) => ({ id_ciclo: 1, numero: 1, estado: 'EN_CAPACITACION', fecha_inicio: null, fecha_autorizacion: null, ...extra });

test('con los 8 pasos cumplidos el ciclo se puede autorizar, con la fecha del Rhu-04', () => {
    const e = estadoCiclo(ciclo(), primerAnio, persona, '2025-04-01');
    assert.equal(e.completo, true);
    assert.deepEqual(e.faltan, []);
    assert.equal(e.fecha_para_autorizar, '2025-03-15');
    assert.deepEqual(e.advertencias, []);
});

test('sin el Rhu-04 (o cualquier paso) no se autoriza y dice qué falta', () => {
    const e = estadoCiclo(ciclo(), primerAnio.filter((d) => d.paso !== 'RHU04' && d.paso !== 'RHU20'), persona, '2025-04-01');
    assert.equal(e.completo, false);
    assert.deepEqual(e.faltan, ['RHU20', 'RHU04']);
    assert.equal(e.fecha_para_autorizar, null);
});

test('los documentos de la persona cuentan para todas las competencias; en un ciclo reiniciado, solo los posteriores', () => {
    assert.equal(estadoCiclo(ciclo(), primerAnio, persona, '2025-04-01').completo, true);
    const reiniciado = ciclo({ numero: 2, fecha_inicio: '2026-05-01' });
    const e = estadoCiclo(reiniciado, primerAnio, persona, '2026-06-01');
    assert.deepEqual(e.faltan, ['RHU09', 'RHU11', 'RHU05']);
    assert.equal(cuentaEnCiclo(doc('RHU09', '2026-05-01'), reiniciado), true);
    assert.equal(cuentaEnCiclo(doc('RHU09', null), reiniciado), false);
});

test('avisa si un paso tiene fecha anterior al paso previo (no bloquea)', () => {
    const desordenado = primerAnio.map((d) => (d.paso === 'RHU20' ? { ...d, fecha_documento: '2025-01-01' } : d));
    const e = estadoCiclo(ciclo(), desordenado, persona, '2025-04-01');
    assert.equal(e.completo, true);
    assert.equal(e.advertencias.length, 1);
    assert.match(e.advertencias[0], /Rhu-20/);
});

test('monitoreos: cada Rhu-39 cierra uno con sus Rhu-35; Rhu-35 sueltos quedan en curso', () => {
    const m = monitoreosDe([
        doc('MON35', '2026-02-01'), doc('MON39', '2026-03-01', { resultado: 'APROBADO' }),
        doc('MON39', '2027-03-01', { resultado: 'APROBADO' }), doc('MON35', '2028-01-10'),
    ]);
    assert.equal(m.length, 3);
    assert.equal(m[0].rhu35.length, 1);
    assert.equal(m[0].resultado, 'APROBADO');
    assert.equal(m[1].falta_rhu35, true);
    assert.equal(m[2].rhu39, null);
    assert.equal(m[2].resultado, null);
});

test('vencimiento: un año desde la autorización o el último Rhu-39 aprobado', () => {
    const autorizada = ciclo({ estado: 'AUTORIZADA', fecha_autorizacion: '2025-03-15' });
    assert.equal(estadoCiclo(autorizada, primerAnio, persona, '2025-04-01').vence_monitoreo, '2026-03-15');
    const conMonitoreo = [...primerAnio, doc('MON35', '2026-02-01'), doc('MON39', '2026-03-01', { resultado: 'APROBADO' })];
    const e = estadoCiclo(autorizada, conMonitoreo, persona, '2027-02-20');
    assert.equal(e.vence_monitoreo, '2027-03-01');
    assert.equal(e.estado_monitoreo, 'POR_VENCER');
    assert.equal(estadoVencimiento('2027-03-01', '2027-03-02'), 'VENCIDO');
    assert.equal(estadoVencimiento('2027-03-01', '2026-12-01'), 'AL_DIA');
    assert.equal(unAnioDespues('2024-02-29'), '2025-02-28');
    // En capacitación no hay monitoreo que vencer.
    assert.equal(estadoCiclo(ciclo(), primerAnio, persona, '2027-01-01').vence_monitoreo, null);
});

test('un Rhu-39 reprobado en un ciclo autorizado marca el reinicio', () => {
    const autorizada = ciclo({ estado: 'AUTORIZADA', fecha_autorizacion: '2025-03-15' });
    const r39 = doc('MON39', '2026-03-01', { resultado: 'REPROBADO' });
    const e = estadoCiclo(autorizada, [...primerAnio, doc('MON35', '2026-02-01'), r39], persona, '2026-03-02');
    assert.equal(e.rhu39_reprobado.id_documento, r39.id_documento);
    // El reprobado no corre el vencimiento.
    assert.equal(e.vence_monitoreo, '2026-03-15');
});

test('pasos posibles de cada código', () => {
    assert.deepEqual(pasosDeCodigo('Rhu-06'), ['RHU06P', 'RHU06S']);
    assert.deepEqual(pasosDeCodigo('Rhu-35'), ['RHU35', 'MON35']);
    assert.deepEqual(pasosDeCodigo('Rhu-39'), ['MON39']);
});

test('escaneo: el archivo completo se separa en los de la persona y un bloque por competencia', () => {
    const l = (codigo) => ({ codigo });
    // Como «DNC - Angel Roa.pdf»: Rhu-09/11/05 una vez y tres bloques 06 → 20 → 06 → 35 → 04.
    const bloque = [6, 6, 20, 20, 6, 35, 35, 4];
    const { grupos, sinAsignar, bloques } = agruparHojas([9, 9, 11, 5, ...bloque, ...bloque, ...bloque, null, 43].map(l));
    assert.equal(bloques.length, 3);
    assert.deepEqual(bloques.map((b) => b.tipo), ['CAPACITACION', 'CAPACITACION', 'CAPACITACION']);
    assert.deepEqual(grupos.filter((g) => g.bloque === null).map((g) => [g.paso, g.hojas]), [['RHU09', [1, 2]], ['RHU11', [3]], ['RHU05', [4]]]);
    assert.deepEqual(grupos.filter((g) => g.bloque === 2).map((g) => [g.paso, g.hojas]), [
        ['RHU06P', [13, 14]], ['RHU20', [15, 16]], ['RHU06S', [17]], ['RHU35', [18, 19]], ['RHU04', [20]],
    ]);
    assert.deepEqual(sinAsignar.map((s) => s.hoja), [29, 30]);
    assert.match(sinAsignar[1].motivo, /Rhu-43 no es del flujo/);
});

test('escaneo: un bloque que cierra con Rhu-39 es monitoreo (su Rhu-35 va al monitoreo)', () => {
    const { grupos, bloques } = agruparHojas([35, 35, 39, 35, 39].map((codigo) => ({ codigo })));
    assert.deepEqual(bloques.map((b) => b.tipo), ['MONITOREO', 'MONITOREO']);
    assert.deepEqual(grupos.map((g) => g.paso), ['MON35', 'MON39', 'MON35', 'MON39']);
});

test('escaneo: la competencia de un bloque sale del código del procedimiento (o de palabras clave)', () => {
    const comps = [
        { id_competencia: 1, nombre_competencia: 'Muestreo y medición de Agua Residual (OI-PoMa-02)' },
        { id_competencia: 5, nombre_competencia: 'Muestreo y medición de Agua Potable (OI-PoMa-08)' },
        { id_competencia: 13, nombre_competencia: 'Muestreo y medición PTAS (OI-InMa-31)' },
        { id_competencia: 17, nombre_competencia: 'Muestreo de Lodos' },
    ];
    assert.deepEqual(competenciasDelTexto(['Pauta OI-PoMa-02 ...'], comps, 'Actividad 1 : _Muestreo agua de OI-PoMa-08 |'), { ids: [5], detectado: 'OI-PoMa-08' });
    assert.deepEqual(competenciasDelTexto(['según InMa 31', 'InMa-31'], comps).ids, [13]);
    assert.deepEqual(competenciasDelTexto(['Muestreo de lodos en planta'], comps).ids, [17]);
    assert.deepEqual(competenciasDelTexto(['nada reconocible'], comps), { ids: [], detectado: null });
});

test('escaneo: fecha de la hoja sin las del encabezado ni la de ingreso; manda la que sigue a «Fecha»', () => {
    const w = (texto, y = 500) => ({ texto, y });
    const alto = 1000;
    assert.equal(fechaDeHoja([w('Vigencia', 120), w('20/06/2016', 120), w('12/01/2026', 120), w('Ingreso'), w('a'), w('la'), w('Empresa'), w(':'), w('04/03/2026'),
        w('Actividad'), w('17-04-2026')], alto), '2026-04-17');
    // Hoja apaisada: el encabezado (versión + dos fechas) queda más abajo del 22 %.
    assert.equal(fechaDeHoja([w('Version', 290), w('00', 290), w('01/06/2019', 290), w('12/01/2026', 290), w('OI-PoMa-08'), w('Supervisar/Monitorear:'), w('y'), w('Fecha:'), w('05-05-2026')], alto), '2026-05-05');
    assert.equal(fechaDeHoja([w('04-03-2026'), w('FECHA'), w('31-03-2026')], alto), '2026-03-31');
    assert.equal(fechaDeHoja([w('65-05-2026')], alto), null);
});
