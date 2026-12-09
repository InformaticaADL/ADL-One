import test from 'node:test';
import assert from 'node:assert';
import { empresaPermitida, empresasFueraDeAlcance, filtroEmpresaSql } from './alcanceEmpresasGem.js';

const sinRestriccion = { restringido: false, ids: [] };
const dos = { restringido: true, ids: [60, '696'] };
const ninguna = { restringido: true, ids: [] };

test('sin restricción ve todas las empresas', () => {
    assert.strictEqual(empresaPermitida(sinRestriccion, 999), true);
    assert.strictEqual(filtroEmpresaSql(sinRestriccion), '');
});

test('con restricción solo ve las de su lista, comparando número y texto por igual', () => {
    assert.strictEqual(empresaPermitida(dos, 60), true);
    assert.strictEqual(empresaPermitida(dos, '696'), true);
    assert.strictEqual(empresaPermitida(dos, 61), false);
    assert.strictEqual(empresaPermitida(dos, null), false);
});

test('con restricción y lista vacía no ve ninguna (no cae en «ve todo»)', () => {
    assert.strictEqual(empresaPermitida(ninguna, 60), false);
    assert.strictEqual(filtroEmpresaSql(ninguna), 'AND 1 = 0');
});

test('el filtro SQL solo lleva números válidos, sin repetir', () => {
    assert.strictEqual(filtroEmpresaSql({ restringido: true, ids: [60, '696', 60, 'x', 0, '1; DROP TABLE a'] }), 'AND f.id_empresa IN (60,696)');
    assert.strictEqual(filtroEmpresaSql(dos, 'a.id_empresa'), 'AND a.id_empresa IN (60,696)');
});

test('las empresas fuera de alcance son las que no están en su lista', () => {
    assert.deepStrictEqual(empresasFueraDeAlcance(dos, [60, 61, '62', 696]), [61, 62]);
    assert.deepStrictEqual(empresasFueraDeAlcance(sinRestriccion, [1, 2]), []);
    assert.deepStrictEqual(empresasFueraDeAlcance(ninguna, [1]), [1]);
});
