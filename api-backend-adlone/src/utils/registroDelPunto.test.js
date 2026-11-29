import test from 'node:test';
import assert from 'node:assert';
import { comoAvisoDePunto } from './registroDelPunto.js';

const visita = { TIPO_REGISTRO: 'Visita', TIPO_REGISTRO_MIN: 'visita', REGISTRO: '«Chincui» (2 puntos)', LISTA_PUNTOS_VISITA: 'Llave Casino, Llave Cocina', PUNTO_FICHA: '', ID_FICHA: '1106', FUENTE_EMISORA: 'Chincui' };

test('un aviso de una sola ficha nombra su punto, aunque sea parte de una visita', () => {
    const r = comoAvisoDePunto(visita, 'Llave Casino');
    assert.strictEqual(r.REGISTRO, '«Chincui» · Llave Casino (ficha #1106)');
    assert.deepStrictEqual([r.TIPO_REGISTRO, r.TIPO_REGISTRO_MIN, r.PUNTO_FICHA, r.LISTA_PUNTOS_VISITA], ['Ficha', 'ficha', 'Llave Casino', '']);
});

test('sin centro o sin nombre de punto no deja huecos', () => {
    assert.strictEqual(comoAvisoDePunto({ ...visita, FUENTE_EMISORA: 'No aplica' }, 'Efluente').REGISTRO, 'Efluente (ficha #1106)');
    assert.strictEqual(comoAvisoDePunto(visita, '  ').REGISTRO, '«Chincui» (ficha #1106)');
    assert.strictEqual(comoAvisoDePunto({ ID_FICHA: '9' }, '').REGISTRO, '#9');
});
