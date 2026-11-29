import test from 'node:test';
import assert from 'node:assert/strict';
import { sumarIndicacion, completarHistorial } from './indicacionMuestreador.js';

const creacion = { id_historial: 1, accion: 'CREACION_FICHA', nombre_real: 'Ana Soto', estado_nuevo: 'Pendiente Técnica', observacion: 'No Aplica' };

test('una ficha sin la observación anotada la muestra junto a su creación', () => {
    const r = completarHistorial([{ id_historial: 2, accion: 'APROBACION_TECNICA' }, creacion], 'Llevar llave\nTécnica: Frasco ámbar');
    assert.deepEqual(r.map((f) => f.accion), ['APROBACION_TECNICA', 'CREACION_FICHA', 'OBSERVACION_MUESTREADOR']);
    assert.equal(r[2].observacion, 'Observación para el muestreador: Llevar llave');
    assert.equal(r[2].nombre_real, 'Ana Soto');
});

test('si ya está anotada, no hay texto de creación o falta la creación, el historial queda igual', () => {
    const anotada = [{ id_historial: 3, accion: 'OBSERVACION_MUESTREADOR', observacion: 'Observación para el muestreador: Llevar llave' }, creacion];
    assert.equal(completarHistorial(anotada, 'Llevar llave'), anotada);
    const soloArea = [creacion];
    assert.equal(completarHistorial(soloArea, 'Coordinación: Antes de las 9'), soloArea);
    assert.equal(completarHistorial(soloArea, null), soloArea);
    assert.deepEqual(completarHistorial([], 'Llevar llave'), []);
});

test('sin texto no se cambia nada', () => {
    assert.equal(sumarIndicacion('Llevar llave', '   ', 'tecnica'), null);
    assert.equal(sumarIndicacion(null, undefined, 'coordinacion'), null);
});

test('si no había observación, queda la del área', () => {
    assert.equal(sumarIndicacion(null, ' Usar frasco ámbar ', 'tecnica'), 'Técnica: Usar frasco ámbar');
});

test('se suma debajo de lo que ya escribieron otros', () => {
    const conTecnica = sumarIndicacion('Llevar llave del portón', 'Usar frasco ámbar', 'tecnica');
    assert.equal(sumarIndicacion(conTecnica, 'Llegar antes de las 9', 'coordinacion'),
        'Llevar llave del portón\nTécnica: Usar frasco ámbar\nCoordinación: Llegar antes de las 9');
});

test('aprobar de nuevo con el mismo texto no lo repite, tampoco si tiene varias líneas', () => {
    const una = sumarIndicacion('Llevar llave', 'Frasco ámbar\r\nSin cloro', 'tecnica');
    assert.equal(sumarIndicacion(una, 'Frasco ámbar\nSin cloro', 'tecnica'), null);
});

test('el mismo texto de otra área sí se agrega', () => {
    assert.equal(sumarIndicacion('Técnica: Sin cloro', 'Sin cloro', 'coordinacion'), 'Técnica: Sin cloro\nCoordinación: Sin cloro');
});
