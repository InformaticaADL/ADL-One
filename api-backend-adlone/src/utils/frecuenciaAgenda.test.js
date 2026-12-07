import test from 'node:test';
import assert from 'node:assert/strict';
import { filaVigente, textoCambioFrecuencia } from './frecuenciaAgenda.js';

const fila = (id_frecuencia, total_servicios, estado_caso = null) => ({ id_frecuencia, total_servicios, estado_caso });

test('al bajar de mensual a bimestral manda la fila activa y no la cancelada', () => {
    const filas = [fila(11, 6, ''), fila(11, 6), fila(3, 12, 'CANCELADO')];
    assert.equal(filaVigente(filas).id_frecuencia, 11);
});

test('sin filas activas no hay vigente', () => {
    assert.equal(filaVigente([fila(3, 12, 'CANCELADO')]), null);
    assert.equal(filaVigente([]), null);
});

const mensual = { idFrecuencia: 3, nombre: 'Mensual', frecuencia: 1, total: 12 };
const bimestral = { idFrecuencia: 11, nombre: 'Bimestral', frecuencia: 1, total: 6 };

test('el historial describe el cambio', () => {
    assert.equal(textoCambioFrecuencia(mensual, bimestral), 'Cambio de frecuencia: de Mensual (12 servicios) a Bimestral (6 servicios).');
    assert.equal(textoCambioFrecuencia({ ...mensual, total: 1 }, { ...mensual, frecuencia: 2, total: 24 }),
        'Cambio de frecuencia: de Mensual (1 servicio) a Mensual, 2 veces por periodo (24 servicios).');
});

test('sin cambios (o sin agenda previa) no se anota nada', () => {
    assert.equal(textoCambioFrecuencia(mensual, { ...mensual, total: '12' }), null);
    assert.equal(textoCambioFrecuencia(null, mensual), null);
});
