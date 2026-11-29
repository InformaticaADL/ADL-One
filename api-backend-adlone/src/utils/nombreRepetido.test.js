import test from 'node:test';
import assert from 'node:assert';
import { filaConElMismoNombre } from './nombreRepetido.js';

const filas = [{ id: 1, nombre: 'Hidrolab', habilitado: 'S' }, { id: 4, nombre: 'Aguas Patagonia de Aysén S.A.', habilitado: 'N' }];
const buscar = (nombre, idActual) => filaConElMismoNombre(filas, { columnaId: 'id', columnaNombre: 'nombre', nombre, idActual })?.id;

test('no distingue mayúsculas, acentos ni espacios de más', () => {
    assert.strictEqual(buscar('  HIDROLAB '), 1);
    assert.strictEqual(buscar('aguas  patagonia de aysen s.a.'), 4);
});

test('un nombre distinto o vacío no choca', () => {
    assert.strictEqual(buscar('UMAG'), undefined);
    assert.strictEqual(buscar(''), undefined);
});

test('al editar, no choca consigo mismo ni si el nombre no cambió', () => {
    assert.strictEqual(buscar('Hidrolab', 1), undefined);
    const repetidos = [{ id: 1, nombre: 'X' }, { id: 2, nombre: 'X' }];
    assert.strictEqual(filaConElMismoNombre(repetidos, { columnaId: 'id', columnaNombre: 'nombre', nombre: 'x', idActual: 2 }), undefined);
    assert.strictEqual(buscar('Hidrolab', 4), 1);
});
