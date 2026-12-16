import test from 'node:test';
import assert from 'node:assert';
import { idsDeAnulacion, resumenDeAnulacion } from './detalleAnulacion.js';

const fila = (ficha, punto) => ({ ficha, punto, empresa: 'Acme', centro: 'Taraba 2', programa: 'Autocontrol', fecha: '16/12/2026', muestreador: 'Ana', estado_caso: '' });

test('saca los ids de agenda de una solicitud de un punto o de visita', () => {
    assert.deepStrictEqual(idsDeAnulacion({ correlativo: '1213-1-Pendiente-7456' }), [7456]);
    assert.deepStrictEqual(idsDeAnulacion({ correlativo: 'x', puntos: [{ correlativo: '1-1-Pendiente-10' }, { correlativo: '2-1-Pendiente-11' }] }), [10, 11]);
    assert.deepStrictEqual(idsDeAnulacion({}), []);
});

test('el título dice si es la visita completa, parte de ella o un muestreo', () => {
    const visita = { puntos: [{}, {}], visita_completa: true };
    assert.strictEqual(resumenDeAnulacion(visita, [fila(1, 'R1'), fila(2, 'R2')]).titulo, 'Anular visita completa (2 puntos)');
    assert.strictEqual(resumenDeAnulacion({ puntos: [{}], visita_completa: false }, [fila(1, 'R1')]).titulo, 'Anular 1 punto de una visita');
    assert.strictEqual(resumenDeAnulacion({ correlativo: 'c' }, [fila(1, 'R1')]).titulo, 'Anular muestreo');
    assert.strictEqual(resumenDeAnulacion({}, []), null);
});

test('empresa y centro se muestran una sola vez', () => {
    const r = resumenDeAnulacion({ puntos: [{}, {}] }, [fila(1, 'R1'), fila(2, 'R2')]);
    assert.deepStrictEqual([r.empresa, r.centro, r.puntos.map((p) => p.punto)], ['Acme', 'Taraba 2', ['R1', 'R2']]);
});
