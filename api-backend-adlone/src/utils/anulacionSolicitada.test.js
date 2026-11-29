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
