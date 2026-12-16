import test from 'node:test';
import assert from 'node:assert';
import { muestreoAAnular } from './anulacionSolicitada.js';

test('toma el muestreo, el motivo y la observación de la solicitud de la app', () => {
    const datos = JSON.stringify({ id_ficha: 1107, correlativo: '1107-1-Pendiente-6325', id_motivocancelacion: 3 });
    assert.deepStrictEqual(muestreoAAnular(datos, ' Local cerrado '), { idAgenda: 6325, frecuencia: '1107-1-Pendiente-6325', idMotivo: 3, observacion: 'Local cerrado' });
    assert.strictEqual(muestreoAAnular({ id_muestreo: '1107-2-Pendiente-6326', id_motivocancelacion: '3' }, '').observacion, 'Anulación solicitada desde ADL SAMPLING');
});

test('sin muestreo identificable o sin motivo no se anula nada', () => {
    assert.strictEqual(muestreoAAnular('{}', 'x'), null);
    assert.strictEqual(muestreoAAnular({ correlativo: '1107-1-Pendiente-6325' }, 'x'), null);
    assert.strictEqual(muestreoAAnular({ correlativo: '1107', id_motivocancelacion: 3 }, 'x'), null);
    assert.strictEqual(muestreoAAnular('no es json', 'x'), null);
});

import { muestreosAAnular } from './anulacionSolicitada.js';

test('una solicitud de visita completa pide anular todos sus puntos', () => {
    const datos = { id_motivocancelacion: 3, correlativo: '1107-1-Pendiente-6325', puntos: [{ id_ficha: 1107, correlativo: '1107-1-Pendiente-6325' }, { id_ficha: 1108, correlativo: '1108-1-Pendiente-6326' }] };
    const r = muestreosAAnular(datos, 'Cliente suspendió');
    assert.deepStrictEqual(r.map((p) => p.idAgenda), [6325, 6326]);
    assert.ok(r.every((p) => p.idMotivo === 3 && p.observacion === 'Cliente suspendió'));
});

test('sin lista de puntos se comporta como una solicitud de un punto', () => {
    assert.deepStrictEqual(muestreosAAnular({ correlativo: '1107-1-Pendiente-6325', id_motivocancelacion: 3 }, 'x').map((p) => p.idAgenda), [6325]);
    assert.deepStrictEqual(muestreosAAnular('{}', 'x'), []);
});

test('si un punto de la visita no se puede identificar, no se anula ninguno', () => {
    assert.deepStrictEqual(muestreosAAnular({ id_motivocancelacion: 3, puntos: [{ correlativo: '1107-1-Pendiente-6325' }, { correlativo: 'roto' }] }, 'x'), []);
});
