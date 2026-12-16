import test from 'node:test';
import assert from 'node:assert/strict';
import { sedeSegunEquipos, sedeEfectiva, conSede } from './sedeMuestreador.service.js';

test('la sede es donde tiene más equipos', () => {
    assert.equal(sedeSegunEquipos([{ sede: 'PM', n: 37 }, { sede: 'VI', n: 1 }]), 'PM');
    assert.equal(sedeSegunEquipos([{ sede: 'PM', n: 3 }, { sede: 'VI', n: 28 }]), 'VI');
});

test('sin equipos o con empate no se decide', () => {
    assert.equal(sedeSegunEquipos([]), null);
    assert.equal(sedeSegunEquipos([{ sede: 'PM', n: 2 }, { sede: 'VI', n: 2 }]), null);
});

test('la sede asignada a mano manda sobre la de sus equipos', () => {
    assert.deepEqual(sedeEfectiva('vi', [{ sede: 'PM', n: 10 }]), { sede: 'VI', origen: 'ASIGNADA' });
    assert.deepEqual(sedeEfectiva(null, [{ sede: 'PM', n: 10 }]), { sede: 'PM', origen: 'EQUIPOS' });
    assert.deepEqual(sedeEfectiva(null, []), { sede: null, origen: null });
});

test('conSede arma la fila con el nombre de la sede', () => {
    const f = conSede({ id_muestreador: 1, sede_asignada: null, equipos_por_sede_json: '[{"sede":"PM","n":4}]' }, new Map([['PM', 'PUERTO MONTT']]));
    assert.equal(f.sede, 'PM');
    assert.equal(f.sede_nombre, 'PUERTO MONTT');
    assert.equal(f.sede_origen, 'EQUIPOS');
    assert.equal(f.equipos_por_sede_json, undefined);
});
