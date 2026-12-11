import test from 'node:test';
import assert from 'node:assert';
import { documentosDeVisita, tiposQueNecesita, validarDocumento, momentoDeFirma, foliosDeFoma } from './documentosPrevios.reglas.js';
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
    assert.match(validarDocumento('materiales', {}).error, /en blanco/); // sin ningún dato no se recibe
    const casiVacio = validarDocumento('materiales', { lote_lavado: 'L1' });
    assert.strictEqual(casiVacio.error, undefined);
    assert.deepStrictEqual([casiVacio.campos.items, casiVacio.campos.caracteristica], [{}, null]);
});

test('FoMa-03: nada es obligatorio; solo quedan las marcas y valores válidos', () => {
    assert.match(validarDocumento('mau', {}).error, /en blanco/);
    const casiVacio = validarDocumento('mau', { acepta_nivel: false });
    assert.strictEqual(casiVacio.error, undefined); // un «no» también es una respuesta
    assert.deepStrictEqual([casiVacio.campos.id_equipo, casiVacio.campos.items], [null, {}]);
    const r = validarDocumento('mau', { id_equipo: 5, items: { puertos: 'NC', humedad: 'X', inventado: 'C' }, nivel_real: '12,5', hora_inicio: '25:00' });
    assert.deepStrictEqual(r.campos.items, { puertos: 'NC' });
    assert.strictEqual(r.campos.nivel_real, 12.5);
    assert.strictEqual(r.campos.hora_inicio, null);
    assert.strictEqual(todos(ITEMS_MAU.flatMap((g) => g.items)).puertos, 'C');
});

test('FoGe-26: solo guarda las partes pedidas, estén o no llenas', () => {
    assert.match(validarDocumento('equipos', {}, ['ph', 'cloro']).error, /en blanco/);
    assert.match(validarDocumento('equipos', { items_ph: {}, ajuste_ph: [{}, {}, {}] }, ['ph', 'cloro']).error, /en blanco/);
    const poco = validarDocumento('equipos', { id_equipo_ph: 7 }, ['ph', 'cloro']);
    assert.strictEqual(poco.error, undefined); // solo la parte pedida y sin marcar el resto
    assert.deepStrictEqual([poco.campos.id_equipo_ph, poco.campos.items_cloro], [7, {}]);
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
    assert.match(validarDocumento('materiales', null).error, /en blanco/);
});

const punto = (id, folio, extra = {}) => ({ id, folio, grupo: 7, servicio: 1, programa: 'Certificación ASC', tipo: 'Puntual', oi: null, hecho: `2026-12-01 1${id}:00`, ...extra });

test('Certificación ASC: un FoMa para toda la visita, un solo folio (el del primer punto muestreado)', () => {
    assert.deepStrictEqual(foliosDeFoma([punto(1, 500488, { hecho: '2026-12-01 12:00' }), punto(2, 500487, { hecho: '2026-12-01 09:00' }), punto(3, 500490)]), ['500487']);
});

test('los demás programas llevan un FoMa por punto, salvo los que comparten OI', () => {
    const otro = { programa: 'Agua Potable' };
    assert.deepStrictEqual(foliosDeFoma([punto(1, 500473, otro), punto(2, 500474, otro)]), ['500473', '500474']);
    assert.deepStrictEqual(foliosDeFoma([punto(1, 500473, { ...otro, oi: '900' }), punto(2, 500474, { ...otro, oi: '900' }), punto(3, 500475, otro)]), ['500473', '500475']);
});

test('sin grupo o con una compuesta en la visita, cada punto conserva su folio; sin folio no aparece nada', () => {
    assert.deepStrictEqual(foliosDeFoma([punto(1, 11, { grupo: null }), punto(2, 12, { grupo: null })]), ['11', '12']);
    assert.deepStrictEqual(foliosDeFoma([punto(1, 11), punto(2, 12, { tipo: 'Compuesta' })]), ['11', '12']);
    assert.deepStrictEqual(foliosDeFoma([punto(1, null), punto(2, 0)]), []);
});

test('FoMa-19: cada «Otro» marcado guarda lo escrito, sin límite de largo', () => {
    const largo = 'Llave de paso '.repeat(30).trim();
    const r = validarDocumento('materiales', { items: {
        otro_riles: true, otro_riles_texto: `  ${largo}  `,
        eq_otro: true, eq_otro_2: true, eq_otro_2_texto: 'Dron\nacuático', eq_otro_3: true, eq_otro_3_texto: '   ',
        otro_aguas_texto: 'sin marcar', casco: true, casco_texto: 'no es un Otro',
    } });
    assert.deepStrictEqual(r.campos.items, {
        otro_riles: true, otro_riles_texto: largo, eq_otro: true,
        eq_otro_2: true, eq_otro_2_texto: 'Dron acuático', eq_otro_3: true, casco: true,
    });
});

test('cada documento dice a qué puntos aplica: el FoGe-26 solo a los que miden pH, oxígeno o cloro', () => {
    const puntos = [
        { id_agendamam: 1, punto: 'Borde Aze 1', programa: 'Certificación ASC', tipo_ficha: 'Puntual', tecnicas: [488] },
        { id_agendamam: 2, punto: 'Llave Cocina', programa: 'Agua potable', tipo_ficha: 'Puntual', tecnicas: [466, 363, 488] },
    ];
    const [materiales, equipos] = documentosDeVisita(puntos);
    assert.deepStrictEqual(materiales.agendas, [1, 2]); // el FoMa-19 va en todos
    assert.deepStrictEqual(equipos.agendas, [2]);
    assert.deepStrictEqual(equipos.donde, [{ id_agendamam: 2, punto: 'Llave Cocina', programa: 'Agua potable' }]);
    assert.deepStrictEqual(tiposQueNecesita(puntos[0]), ['materiales']);
    assert.deepStrictEqual(tiposQueNecesita(puntos[1]), ['materiales', 'equipos']);
});

test('el FoMa-03 solo aplica a los puntos compuestos', () => {
    const puntos = [{ id_agendamam: 1, tipo_ficha: 'Puntual', tecnicas: [] }, { id_agendamam: 2, tipo_ficha: 'Compuesta', tecnicas: [] }];
    assert.deepStrictEqual(documentosDeVisita(puntos).find((d) => d.tipo === 'mau').agendas, [2]);
});
