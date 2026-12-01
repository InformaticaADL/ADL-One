import test from 'node:test';
import assert from 'node:assert/strict';
import { idMuestreadorDeApp, nombreComoMuestreador } from './solicitanteApp.js';

test('solicitud de la app: el solicitante es el muestreador', () => {
    assert.equal(idMuestreadorDeApp({ id_solicitante: 256 }, { origen_solicitud: 'MUESTREADOR', id_tecnico: 256 }), 256);
    assert.equal(idMuestreadorDeApp({ id_solicitante: 21 }, { origen_solicitud: 'MUESTREADOR' }), 21);
});

test('solicitud de la web: no se toma como muestreador aunque el número coincida', () => {
    assert.equal(idMuestreadorDeApp({ id_solicitante: 21 }, {}), null);
    assert.equal(idMuestreadorDeApp({ id_solicitante: 21 }, { id_tecnico: 21 }), null);
});

test('el nombre se presenta como «Muestreador …»', () => {
    assert.equal(nombreComoMuestreador(' Nicolas Soto '), 'Muestreador Nicolas Soto');
    assert.equal(nombreComoMuestreador(''), null);
});
