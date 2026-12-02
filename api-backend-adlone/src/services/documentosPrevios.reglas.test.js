import test from 'node:test';
import assert from 'node:assert';
import { documentosDeVisita, validarDocumento, momentoDeFirma } from './documentosPrevios.reglas.js';
import { ITEMS_VERIF_EQUIPOS, ITEMS_MAU } from './verificacionTerreno.items.js';

const tipos = (puntos) => documentosDeVisita(puntos).map((d) => d.tipo);
const todos = (lista, valor = 'C') => Object.fromEntries(lista.map(([c]) => [c, valor]));

test('el FoMa-19 va en todos los servicios, aunque no midan nada en terreno', () => {
    assert.deepStrictEqual(tipos([{ tipo_ficha: 'Puntual', tecnicas: [] }]), ['materiales']);
    assert.deepStrictEqual(tipos([]), ['materiales']);
});

test('el FoMa-03 solo si algún punto de la visita es compuesto', () => {
    assert.deepStrictEqual(tipos([{ tipo_ficha: 'Puntual' }, { tipo_ficha: 'Compuesta  ' }]), ['materiales', 'mau']);
});

test('el FoGe-26 solo con pH, oxígeno o cloro, y solo con esas partes', () => {
    assert.deepStrictEqual(tipos([{ tipo_ficha: 'Puntual', tecnicas: [488, 508] }]), ['materiales']); // temperatura y caudal
    const [, equipos] = documentosDeVisita([{ tipo_ficha: 'Puntual', tecnicas: [488, 466] }, { tipo_ficha: 'Puntual', tecnicas: ['363'] }]);
    assert.strictEqual(equipos.tipo, 'equipos');
    assert.deepStrictEqual(equipos.partes, ['ph', 'cloro']);
});

test('FoMa-19: descarta claves que no son del formulario y acepta que falte cualquier dato', () => {
    const r = validarDocumento('materiales', { items: { balde: true, casco: false, inventado: true }, caracteristica: 'RIL', estado: 'ANULADA' });
    assert.deepStrictEqual(r.campos.items, { balde: true });
    assert.strictEqual('estado' in r.campos, false);
    const vacio = validarDocumento('materiales', {});
    assert.strictEqual(vacio.error, undefined);
    assert.deepStrictEqual([vacio.campos.items, vacio.campos.caracteristica], [{}, null]);
});

test('FoMa-03: nada es obligatorio; solo quedan las marcas y valores válidos', () => {
    const vacio = validarDocumento('mau', {});
    assert.strictEqual(vacio.error, undefined);
    assert.deepStrictEqual([vacio.campos.id_equipo, vacio.campos.items], [null, {}]);
    const r = validarDocumento('mau', { id_equipo: 5, items: { puertos: 'NC', humedad: 'X', inventado: 'C' }, nivel_real: '12,5', hora_inicio: '25:00' });
    assert.deepStrictEqual(r.campos.items, { puertos: 'NC' });
    assert.strictEqual(r.campos.nivel_real, 12.5);
    assert.strictEqual(r.campos.hora_inicio, null);
    assert.strictEqual(todos(ITEMS_MAU.flatMap((g) => g.items)).puertos, 'C');
});

test('FoGe-26: solo guarda las partes pedidas, estén o no llenas', () => {
    const vacio = validarDocumento('equipos', {}, ['ph', 'cloro']);
    assert.strictEqual(vacio.error, undefined);
    assert.deepStrictEqual([vacio.campos.id_equipo_ph, vacio.campos.items_cloro], [null, {}]);
    const r = validarDocumento('equipos', { id_equipo_ph: 7, items_ph: todos(ITEMS_VERIF_EQUIPOS.ph), ajuste_ph: [{ ph: '4,01', lote: 'A1', otro: 'x' }] }, ['ph', 'cloro']);
    assert.strictEqual(r.campos.ajuste_ph.length, 3);
    assert.deepStrictEqual(r.campos.ajuste_ph[0], { ph: '4,01', lote: 'A1' });
    assert.strictEqual('items_oxigeno' in r.campos, false);
});

test('la hora de firma del teléfono solo se acepta si es reciente y no es futura', () => {
    const ahora = new Date('2026-12-02T18:00:00Z');
    assert.strictEqual(momentoDeFirma('2026-12-01T12:30:00.000Z', ahora).toISOString(), '2026-12-01T12:30:00.000Z');
    assert.ok(momentoDeFirma('2026-12-02T18:05:00Z', ahora)); // reloj del teléfono algo adelantado
    for (const malo of ['2026-12-02T19:00:00Z', '2026-11-01T12:00:00Z', 'ayer', '2026-13-45T99:99', null, 5]) assert.strictEqual(momentoDeFirma(malo, ahora), null, String(malo));
});

test('un tipo desconocido o un cuerpo raro no pasa', () => {
    assert.match(validarDocumento('otro', {}).error, /desconocido/);
    assert.match(validarDocumento('equipos', {}, []).error, /desconocido/);
    assert.strictEqual(validarDocumento('materiales', null).error, undefined);
});
