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

const conRespuesta = async (status, cuerpo, fn) => {
    const original = globalThis.fetch;
    process.env.WEBCLIENTES_API_URL = 'http://web.local';
    process.env.WEBCLIENTES_SOLICITUDES_KEY = 'sk_12_x';
    globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => { if (cuerpo === undefined) throw new Error('sin JSON'); return cuerpo; } });
    try { return await fn(); } finally { globalThis.fetch = original; }
};

test('un 404 sin mensaje (la ruta no existe) se explica como web desactualizada', async () => {
    const { llamarWeb } = await import('./webEquipo.client.js');
    await conRespuesta(404, undefined, async () => {
        await assert.rejects(() => llamarWeb('equipo/asignacion?email=a@b.c'), (e) => e.codigo === 'WEB_DESACTUALIZADA' && /actualizarla/.test(e.message) && e.statusCode === 502);
    });
});

test('un 404 con mensaje de la web (por ejemplo persona sin cuenta) pasa tal cual', async () => {
    const { llamarWeb } = await import('./webEquipo.client.js');
    await conRespuesta(404, { error: 'Esa persona no tiene cuenta activa en ADL WEB GO.' }, async () => {
        await assert.rejects(() => llamarWeb('equipo/asignacion', { method: 'PUT', cuerpo: {} }), (e) => e.statusCode === 404 && /no tiene cuenta/.test(e.message));
    });
});
