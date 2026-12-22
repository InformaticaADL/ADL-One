// node --experimental-strip-types --test src/features/medio-ambiente/utils/coordenadasUtm.test.ts
import { test } from 'node:test';
import assert from 'node:assert';
import { formatearCoordenadasUtm } from './coordenadasUtm.ts';

test('el formato guardado se muestra con la letra tras cada número', () => {
    assert.strictEqual(formatearCoordenadasUtm('18G UTM 5323803E 694735S'), '18G UTM 5323803N 694735E');
});
test('lo que no es coordenada queda igual', () => {
    assert.strictEqual(formatearCoordenadasUtm('No aplica'), 'No aplica');
    assert.strictEqual(formatearCoordenadasUtm(null), '');
});
