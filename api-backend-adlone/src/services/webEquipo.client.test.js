import test from 'node:test';
import assert from 'node:assert';
import { configuracionWeb } from './webEquipo.client.js';

test('usa la llave del servidor (WEBCLIENTES_SOLICITUDES_KEY) y quita la barra final de la dirección', () => {
    assert.deepStrictEqual(configuracionWeb({ WEBCLIENTES_API_URL: 'http://localhost:8025/', WEBCLIENTES_SOLICITUDES_KEY: ' sk_12_x ' }), { base: 'http://localhost:8025', llave: 'sk_12_x' });
});

test('acepta WEBCLIENTES_API_KEY como respaldo, pero la del servidor manda', () => {
    assert.strictEqual(configuracionWeb({ WEBCLIENTES_API_URL: 'http://a', WEBCLIENTES_API_KEY: 'sk_4_y' }).llave, 'sk_4_y');
    assert.strictEqual(configuracionWeb({ WEBCLIENTES_API_URL: 'http://a', WEBCLIENTES_API_KEY: 'sk_4_y', WEBCLIENTES_SOLICITUDES_KEY: 'sk_12_x' }).llave, 'sk_12_x');
});

test('sin dirección o sin llave no hay configuración (el servicio avisa que no está disponible)', () => {
    assert.strictEqual(configuracionWeb({ WEBCLIENTES_SOLICITUDES_KEY: 'sk_12_x' }), null);
    assert.strictEqual(configuracionWeb({ WEBCLIENTES_API_URL: 'http://a' }), null);
    assert.strictEqual(configuracionWeb({}), null);
});
