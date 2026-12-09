import test from 'node:test';
import assert from 'node:assert/strict';
import { clave, compararInforme, versionSiguiente, normalizarOi, textoDeCambios } from './informeLab.js';

test('antes de tener OI nada cuenta como modificación y el OI no se puede cambiar desde el informe', () => {
    const actuales = new Map([[clave(1, 10), 'H-1']]);
    const r = compararInforme({ actuales, nuevos: [{ id_agendamam: 1, id_referenciaanalisis: 10, numero: 'H-2' }], oiAnterior: '', oiNuevo: '' });
    assert.deepEqual([r.hayCambios, r.cambiaOi, r.esModificacion], [true, false, false]);
});

test('línea de tiempo sin OI', () => {
    const texto = textoDeCambios({ oiVisible: '', cambiaOi: false, cambios: [{ parametro: 'Cobre', punto: '', antes: '', despues: 'H-1' }] });
    assert.equal(texto, 'Informe de laboratorio (sin OI)\nCobre: H-1');
});

const actuales = new Map([[clave(10, 1), 'H-100'], [clave(10, 2), 'H-100']]);
const n = (idAgenda, idRef, numero) => ({ id_agendamam: idAgenda, id_referenciaanalisis: idRef, numero });

test('la primera carga y completar los vacíos no son modificaciones', () => {
    const primera = compararInforme({ actuales: new Map(), nuevos: [n(10, 1, ' H-100 '), n(10, 2, 'H-100')], oiAnterior: 'OI-5', oiNuevo: 'OI-5' });
    assert.equal(primera.esModificacion, false);
    assert.deepEqual(primera.cambios.map((c) => [c.antes, c.despues]), [['', 'H-100'], ['', 'H-100']]);
    const completar = compararInforme({ actuales, nuevos: [n(10, 3, 'A-7')], oiAnterior: 'OI-5', oiNuevo: 'OI-5' });
    assert.equal(completar.esModificacion, false);
    assert.equal(completar.cambios.length, 1);
});

test('cambiar o borrar un número guardado, o cambiar el OI, es una modificación', () => {
    assert.equal(compararInforme({ actuales, nuevos: [n(10, 1, 'H-101')], oiAnterior: 'OI-5', oiNuevo: 'OI-5' }).esModificacion, true);
    const borrar = compararInforme({ actuales, nuevos: [n(10, 2, '')], oiAnterior: 'OI-5', oiNuevo: 'OI-5' });
    assert.deepEqual([borrar.esModificacion, borrar.cambios[0].despues], [true, '']);
    const oi = compararInforme({ actuales, nuevos: [], oiAnterior: 'OI-5', oiNuevo: 'OI-6' });
    assert.deepEqual([oi.esModificacion, oi.cambiaOi, oi.hayCambios], [true, true, true]);
});

test('guardar lo mismo no es un cambio', () => {
    const r = compararInforme({ actuales, nuevos: [n(10, 1, 'H-100'), n(10, 3, '  ')], oiAnterior: 'OI-5', oiNuevo: 'OI-5' });
    assert.deepEqual([r.hayCambios, r.cambios.length, r.esModificacion], [false, 0, false]);
});

test('el sufijo sube de a uno por guardado, sin importar cuántos parámetros cambien', () => {
    assert.equal(versionSiguiente(0, false), 0);
    assert.equal(versionSiguiente(0, true), 1);
    assert.equal(versionSiguiente(1, true), 2);
    assert.equal(versionSiguiente(2, false), 2);
});

test('el OI se escribe con o sin prefijo y no puede pasar de 10 caracteres', () => {
    assert.equal(normalizarOi('12345'), 'OI-12345');
    assert.equal(normalizarOi(' oi-12345 '), 'OI-12345');
    assert.equal(normalizarOi(''), '');
    assert.throws(() => normalizarOi('12345678'), /10 caracteres/);
    assert.throws(() => normalizarOi('ABC'), /solo números/);
});

test('la línea de tiempo dice qué se escribió, cambió o borró', () => {
    const texto = textoDeCambios({
        oiAnterior: 'OI-5', oiNuevo: 'OI-6', cambiaOi: true, oiVisible: 'OI-6-1',
        cambios: [
            { parametro: 'Aceites y Grasas', punto: 'Efluente', antes: '', despues: 'H-1' },
            { parametro: 'Cinc Total', punto: 'Efluente', antes: 'H-1', despues: 'H-2' },
            { parametro: 'Cobre', punto: 'Efluente', antes: 'H-3', despues: '' },
        ],
    });
    assert.equal(texto, 'Informe de laboratorio OI-6-1\nOI: OI-5 cambió a OI-6\nAceites y Grasas (Efluente): H-1\nCinc Total (Efluente): H-1 cambió a H-2\nCobre (Efluente): se borró H-3');
});

test('corregir o borrar un número que la misma persona guardó hace poco no es una modificación', () => {
    const actuales = new Map([[clave(1, 10), 'H-1'], [clave(1, 11), 'H-2']]);
    const corregibles = new Set([clave(1, 10)]);
    const corregido = compararInforme({ actuales, nuevos: [{ id_agendamam: 1, id_referenciaanalisis: 10, numero: 'H-9' }], oiAnterior: 'OI-5', oiNuevo: 'OI-5', corregibles });
    assert.strictEqual(corregido.hayCambios, true);
    assert.strictEqual(corregido.esModificacion, false);
    const borrado = compararInforme({ actuales, nuevos: [{ id_agendamam: 1, id_referenciaanalisis: 10, numero: '' }], oiAnterior: 'OI-5', oiNuevo: 'OI-5', corregibles });
    assert.strictEqual(borrado.esModificacion, false);
});

test('un número que no es de esa ventana sigue contando, y mezclar ambos también', () => {
    const actuales = new Map([[clave(1, 10), 'H-1'], [clave(1, 11), 'H-2']]);
    const corregibles = new Set([clave(1, 10)]);
    const otro = compararInforme({ actuales, nuevos: [{ id_agendamam: 1, id_referenciaanalisis: 11, numero: 'H-8' }], oiAnterior: 'OI-5', oiNuevo: 'OI-5', corregibles });
    assert.strictEqual(otro.esModificacion, true);
    const mezcla = compararInforme({ actuales, nuevos: [{ id_agendamam: 1, id_referenciaanalisis: 10, numero: 'H-9' }, { id_agendamam: 1, id_referenciaanalisis: 11, numero: 'H-8' }], oiAnterior: 'OI-5', oiNuevo: 'OI-5', corregibles });
    assert.strictEqual(mezcla.esModificacion, true);
});

test('cambiar el OI siempre es una modificación, aunque los números sean corregibles', () => {
    const actuales = new Map([[clave(1, 10), 'H-1']]);
    const r = compararInforme({ actuales, nuevos: [{ id_agendamam: 1, id_referenciaanalisis: 10, numero: 'H-9' }], oiAnterior: 'OI-5', oiNuevo: 'OI-6', corregibles: new Set([clave(1, 10)]) });
    assert.strictEqual(r.esModificacion, true);
});

test('sin ventana de corrección (como antes) corregir un número guardado cuenta', () => {
    const r = compararInforme({ actuales: new Map([[clave(1, 10), 'H-1']]), nuevos: [{ id_agendamam: 1, id_referenciaanalisis: 10, numero: 'H-9' }], oiAnterior: 'OI-5', oiNuevo: 'OI-5' });
    assert.strictEqual(r.esModificacion, true);
});
