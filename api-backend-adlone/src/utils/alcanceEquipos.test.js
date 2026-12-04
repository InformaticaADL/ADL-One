import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alcanceDeFilas, equipoDentro, condicionAlcance } from './alcanceEquipos.js';

// Los cuatro casos del rol «Muestreador Sede» (migrations/add_alcance_equipos_usuario.sql).
const BASE_VILLARRICA = 1025;
const SEDE_VILLARRICA = 1026;
const villarrica = (propio) => alcanceDeFilas([
    { tipo: 'MUESTREADOR', valor: String(propio) },
    { tipo: 'RESPONSABLE', valor: String(BASE_VILLARRICA) },
    { tipo: 'RESPONSABLE', valor: String(SEDE_VILLARRICA) },
]);
const liseth = alcanceDeFilas([{ tipo: 'MUESTREADOR', valor: '1011' }, { tipo: 'SEDE', valor: 'AY' }]);

test('sin filas no hay restricción', () => {
    assert.equal(alcanceDeFilas([]), null);
    assert.equal(equipoDentro(null, { sede: 'PM', id_muestreador: 5 }), true);
});

test('Villarrica: sus equipos y los de Base / Sede Villarrica, nada más', () => {
    const boris = villarrica(1005);
    assert.equal(boris.muestreador, 1005);
    assert.equal(equipoDentro(boris, { sede: 'VI', id_muestreador: 1005 }), true);
    assert.equal(equipoDentro(boris, { sede: 'VI', id_muestreador: BASE_VILLARRICA }), true);
    assert.equal(equipoDentro(boris, { sede: 'VI', id_muestreador: SEDE_VILLARRICA }), true);
    // Equipo de Mario o de otra sede: fuera.
    assert.equal(equipoDentro(boris, { sede: 'VI', id_muestreador: 1014 }), false);
    assert.equal(equipoDentro(boris, { sede: 'AY', id_muestreador: 1011 }), false);
    // Un equipo suyo que está en otra sede sigue siendo suyo.
    assert.equal(equipoDentro(boris, { sede: 'PM', id_muestreador: 1005 }), true);
});

test('Aysén: toda la sede AY y los suyos', () => {
    assert.equal(liseth.muestreador, 1011);
    assert.equal(equipoDentro(liseth, { sede: 'AY', id_muestreador: 1023 }), true);
    assert.equal(equipoDentro(liseth, { ubicacion: ' ay ', id_muestreador: 1019 }), true);
    assert.equal(equipoDentro(liseth, { sede: 'PM', id_muestreador: 1011 }), true);
    assert.equal(equipoDentro(liseth, { sede: 'VI', id_muestreador: SEDE_VILLARRICA }), false);
});

test('equipo inexistente o alcance vacío: fuera', () => {
    assert.equal(equipoDentro(liseth, undefined), false);
    const vacio = alcanceDeFilas([{ tipo: 'SEDE', valor: '' }]);
    assert.deepEqual(vacio, { sedes: [], responsables: [], muestreador: null });
    assert.equal(equipoDentro(vacio, { sede: 'AY', id_muestreador: 1 }), false);
});

test('condición SQL con sus parámetros', () => {
    const params = [];
    const req = { input: (nombre, _tipo, valor) => params.push([nombre, valor]) };
    assert.equal(condicionAlcance(null, req), '1 = 1');
    assert.equal(condicionAlcance({ sedes: [], responsables: [], muestreador: null }, req), '1 = 0');
    const cond = condicionAlcance(liseth, req, 'e');
    assert.equal(cond, '(UPPER(LTRIM(RTRIM(e.sede))) IN (@alc_s0) OR e.id_muestreador IN (@alc_r0))');
    assert.deepEqual(params, [['alc_s0', 'AY'], ['alc_r0', 1011]]);
});
