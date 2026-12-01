import test from 'node:test';
import assert from 'node:assert/strict';
import { enviaCorreo } from './sinCorreo.js';

test('un mensaje del chat de una solicitud no envía correo', () => {
    assert.equal(enviaCorreo('SOLICITUD_COMENTARIO_NUEVO'), false);
});

test('los demás avisos de solicitudes y fichas siguen enviando correo', () => {
    ['SOLICITUD_NUEVA', 'SOLICITUD_ESTADO_CAMBIO', 'SOLICITUD_DERIVACION', 'AVISO_CONSULTA_EQUIPO_NUEVA', 'FICHA_CREADA'].forEach((c) => assert.equal(enviaCorreo(c), true, c));
});
