import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaPorId, formulariosDelPaso, pasoSiguiente, instanciaDe, avance, rutaDocumento, AREAS_RUTA, formulariosRequeridos, eligeEvaluacionTp } from './rutaIngreso.js';

test('ruta de un documento: carpeta del proceso / paso / ronda o año / código con versión', () => {
    assert.equal(rutaDocumento({ id: 123, paso: 1, instancia: 1, codigo: 'Rhu-43', version: 1, ext: 'pdf' }), 'contrataciones/000123/01-entrevista/Rhu-43.pdf');
    assert.equal(rutaDocumento({ id: 123, paso: 6, instancia: 2, codigo: 'Rhu-05', version: 1, ext: 'pdf' }), 'contrataciones/000123/06-capacitacion/ronda-2/Rhu-05.pdf');
    assert.equal(rutaDocumento({ id: 7, paso: 11, instancia: 3, codigo: 'Rhu-35', version: 2, ext: 'jpg' }), 'contrataciones/000007/11-monitoreo/anio-3/Rhu-35_v2.jpg');
});

const muestreador = areaPorId('gc-contrat-muestreador');
const comercial = areaPorId('gc-contrat-asistente-comercial');
const proc = (paso, extra = {}) => ({ paso_actual: paso, estado: 'EN_CURSO', ronda: 1, ciclo: 1, ...extra });
const hecho = (paso, codigo, instancia = 1, datos = {}) => ({ paso, codigo, instancia, estado: 'COMPLETO', datos });

test('todos los cargos tienen plan y supervisión; el paso 6 lleva interna y externa', () => {
    for (const a of AREAS_RUTA) {
        assert.ok(formulariosDelPaso(5, a).length, `${a.id} sin plan`);
        assert.ok(formulariosDelPaso(8, a).length, `${a.id} sin supervisión`);
    }
    assert.deepEqual(formulariosDelPaso(6, muestreador), ['Rhu-05', 'Rhu-18']);
    assert.deepEqual(formulariosDelPaso(11, comercial), ['Rhu-34', 'Rhu-35', 'Rhu-39']);
});

test('el paso 7 se salta solo si el cargo no tiene evaluación teórica/práctica', () => {
    assert.equal(pasoSiguiente(6, muestreador), 7);
    assert.equal(pasoSiguiente(6, comercial), 8);
    assert.equal(pasoSiguiente(11, muestreador), 11);
});

test('instancia: pasos 1 a 3 una vez; 4 a 10 por ronda; 11 por año de monitoreo', () => {
    const c = { ronda: 3, ciclo: 2 };
    assert.equal(instanciaDe(c, 3), 1);
    assert.equal(instanciaDe(c, 4), 3);
    assert.equal(instanciaDe(c, 10), 3);
    assert.equal(instanciaDe(c, 11), 2);
});

test('entrevista: inicio pasa a contratación; pausa y no continúa no avanzan', () => {
    assert.deepEqual(avance(proc(1), muestreador, 'Rhu-43', { definicion: 'INICIO' }, []), { paso: 2, estado: 'EN_CURSO', ronda: 1, ciclo: 1 });
    assert.equal(avance(proc(1), muestreador, 'Rhu-43', { definicion: 'PAUSA' }, []).estado, 'PAUSADO');
    assert.equal(avance(proc(1), muestreador, 'Rhu-43', { definicion: 'NO_CONTINUA' }, []).estado, 'NO_CONTINUA');
});

test('un paso avanza solo con todos sus formularios; el 6 con uno basta', () => {
    const parcial = [hecho(2, 'Rhu-14'), hecho(2, 'Rhu-02')];
    assert.equal(avance(proc(2), muestreador, 'Rhu-02', {}, parcial).paso, 2);
    assert.equal(avance(proc(2), muestreador, 'Rhu-01', {}, [...parcial, hecho(2, 'Rhu-01')]).paso, 3);
    assert.equal(avance(proc(6), muestreador, 'Rhu-18', {}, [hecho(6, 'Rhu-18')]).paso, 7);
    assert.equal(avance(proc(6), comercial, 'Rhu-05', {}, [hecho(6, 'Rhu-05')]).paso, 8);
});

test('no aprueba (Rhu-06): vuelve al paso 6 en una ronda nueva', () => {
    assert.deepEqual(avance(proc(9), muestreador, 'Rhu-06', { aprueba: 'NO' }, [hecho(9, 'Rhu-06')]), { paso: 6, estado: 'EN_CURSO', ronda: 2, ciclo: 1 });
    // Aprueba: espera el Rhu-07 y luego entrega de competencia.
    assert.equal(avance(proc(9), muestreador, 'Rhu-06', { aprueba: 'SI' }, [hecho(9, 'Rhu-06')]).paso, 9);
    assert.equal(avance(proc(9), muestreador, 'Rhu-07', {}, [hecho(9, 'Rhu-06'), hecho(9, 'Rhu-07')]).paso, 10);
});

test('en la ronda 2 cuentan solo los formularios de esa ronda', () => {
    const c = proc(9, { ronda: 2 });
    assert.equal(avance(c, muestreador, 'Rhu-07', {}, [hecho(9, 'Rhu-06', 1), hecho(9, 'Rhu-07', 2)]).paso, 9);
    assert.equal(avance(c, muestreador, 'Rhu-07', {}, [hecho(9, 'Rhu-06', 2), hecho(9, 'Rhu-07', 2)]).paso, 10);
});

test('entrega de competencia deja el proceso en monitoreo', () => {
    assert.deepEqual(avance(proc(10), muestreador, 'Rhu-04', {}, [hecho(10, 'Rhu-04')]), { paso: 11, estado: 'EN_MONITOREO', ronda: 1, ciclo: 1 });
});

test('monitoreo: cumple → año siguiente; no cumple → vuelve a detección (paso 4) y reentrena', () => {
    const c = proc(11, { estado: 'EN_MONITOREO' });
    const anio = (cumple) => [hecho(11, 'Rhu-34'), hecho(11, 'Rhu-35', 1, { cumple }), hecho(11, 'Rhu-39')];
    assert.deepEqual(avance(c, muestreador, 'Rhu-39', {}, anio('SI')), { paso: 11, estado: 'EN_MONITOREO', ronda: 1, ciclo: 2 });
    assert.deepEqual(avance(c, muestreador, 'Rhu-39', {}, anio('NO')), { paso: 4, estado: 'EN_CURSO', ronda: 2, ciclo: 2 });
    // Sin los tres, no se cierra el año.
    assert.equal(avance(c, muestreador, 'Rhu-34', {}, [hecho(11, 'Rhu-34')]).ciclo, 1);
    // El Rhu-35 de supervisión (paso 8) no cuenta como monitoreo.
    assert.equal(avance(c, muestreador, 'Rhu-39', {}, [hecho(8, 'Rhu-35'), hecho(11, 'Rhu-34'), hecho(11, 'Rhu-39')]).ciclo, 1);
});

test('paso 7: teórica, práctica o ambas según lo elegido', () => {
    const m = areaPorId('gc-contrat-muestreador');
    assert.equal(eligeEvaluacionTp(m), true);
    assert.deepEqual(formulariosRequeridos(7, m, 'TEORICA'), ['Rhu-31']);
    assert.deepEqual(formulariosRequeridos(7, m, 'PRACTICA'), ['Rhu-20', 'Rhu-42']);
    assert.deepEqual(formulariosRequeridos(7, m, 'AMBAS'), ['Rhu-31', 'Rhu-20', 'Rhu-42']);
    assert.deepEqual(formulariosRequeridos(7, m, null), []); // sin elegir
    assert.deepEqual(formulariosRequeridos(7, m, undefined), ['Rhu-31', 'Rhu-20', 'Rhu-42']); // base sin la columna: como antes
    assert.deepEqual(formulariosRequeridos(8, m, 'TEORICA'), formulariosDelPaso(8, m)); // los otros pasos no cambian
    // Jefe de Terreno solo tiene teórica: no se elige.
    const jt = areaPorId('gc-contrat-jefe-terreno');
    assert.equal(eligeEvaluacionTp(jt), false);
    assert.deepEqual(formulariosRequeridos(7, jt, null), ['Rhu-31']);
});

test('paso 7: se cierra con los formularios de la evaluación elegida', () => {
    const m = areaPorId('gc-contrat-muestreador');
    const c = { paso_actual: 7, estado: 'EN_CURSO', ronda: 1, ciclo: 1 };
    const r31 = [{ paso: 7, codigo: 'Rhu-31', instancia: 1, estado: 'COMPLETO' }];
    assert.equal(avance({ ...c, evaluacion_tp: 'TEORICA' }, m, 'Rhu-31', {}, r31).paso, 8);
    assert.equal(avance({ ...c, evaluacion_tp: 'AMBAS' }, m, 'Rhu-31', {}, r31).paso, 7);
    assert.equal(avance({ ...c, evaluacion_tp: null }, m, 'Rhu-31', {}, r31).paso, 7);
    const practicas = [{ paso: 7, codigo: 'Rhu-20', instancia: 1, estado: 'COMPLETO' }, { paso: 7, codigo: 'Rhu-42', instancia: 1, estado: 'COMPLETO' }];
    assert.equal(avance({ ...c, evaluacion_tp: 'PRACTICA' }, m, 'Rhu-42', {}, practicas).paso, 8);
});
