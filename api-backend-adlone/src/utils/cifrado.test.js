import { test, before } from 'node:test';
import assert from 'node:assert/strict';

// Llave fija para las pruebas (32 bytes en hex), antes de importar el módulo.
process.env.DATA_ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const { cifrar, descifrar, esCifrado, cifrarCampos, descifrarCampos, _reiniciarLlave } = await import('./cifrado.js');

before(() => _reiniciarLlave());

test('cifra y descifra; el texto cifrado no revela el original', () => {
    const rut = '12.345.678-9';
    const token = cifrar(rut);
    assert.ok(esCifrado(token));
    assert.ok(!token.includes(rut));
    assert.equal(descifrar(token), rut);
});

test('cada cifrado es distinto (IV por valor) pero descifra al mismo valor', () => {
    const a = cifrar('Av. Siempre Viva 742');
    const b = cifrar('Av. Siempre Viva 742');
    assert.notEqual(a, b);
    assert.equal(descifrar(a), descifrar(b));
});

test('vacío y nulo no se cifran; texto no cifrado se devuelve igual', () => {
    assert.equal(cifrar(''), '');
    assert.equal(cifrar(null), null);
    assert.equal(descifrar('texto plano'), 'texto plano');
});

test('detecta alteración del dato (GCM)', () => {
    const token = cifrar('secreto');
    const roto = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    assert.throws(() => descifrar(roto));
});

test('cifra solo los campos confidenciales de un objeto', () => {
    const CONF = ['rut', 'domicilio'];
    const datos = { nombre_completo: 'Tito', rut: '11.111.111-1', domicilio: 'Calle 1', estado_civil: 'Soltero', hijos: 2 };
    const guardado = cifrarCampos(datos, CONF);
    assert.equal(guardado.nombre_completo, 'Tito');      // no confidencial: queda legible
    assert.equal(guardado.estado_civil, 'Soltero');
    assert.equal(guardado.hijos, 2);                     // no-texto: sin tocar
    assert.ok(esCifrado(guardado.rut));
    assert.ok(esCifrado(guardado.domicilio));
    assert.deepEqual(descifrarCampos(guardado, CONF), datos); // ida y vuelta
    assert.deepEqual(datos.rut, '11.111.111-1');         // no mutó el original
});

test('cifrarCampos no vuelve a cifrar lo ya cifrado', () => {
    const CONF = ['rut'];
    const una = cifrarCampos({ rut: '9.999.999-9' }, CONF);
    const dos = cifrarCampos(una, CONF);
    assert.equal(una.rut, dos.rut);
    assert.equal(descifrar(dos.rut), '9.999.999-9');
});
