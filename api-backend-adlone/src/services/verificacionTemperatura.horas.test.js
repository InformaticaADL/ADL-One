import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bloquearTpRegistradas } from './verificacionTemperatura.service.js';

const vacias = () => ({
    0: Array.from({ length: 5 }, () => ({ tp: 0, tc: null, hora: '' })),
    15: Array.from({ length: 5 }, () => ({ tp: 15, tc: null, hora: '' })),
    30: Array.from({ length: 5 }, () => ({ tp: 30, tc: null, hora: '' })),
});
const copiar = (x) => JSON.parse(JSON.stringify(x));

test('la 1.ª lectura del rango toma la hora enviada y las siguientes van al minuto correlativo', () => {
    let previas = vacias();
    // 1.ª lectura de 0 °C a las 16:26.
    let nuevas = copiar(previas);
    nuevas[0][0] = { tp: 0.1, tc: null, hora: '16:26' };
    previas = bloquearTpRegistradas(previas, nuevas);
    assert.equal(previas[0][0].hora, '16:26');
    // Las demás se registran más tarde, pero quedan a las 16:27…16:30.
    for (let i = 1; i < 5; i++) {
        nuevas = copiar(previas);
        nuevas[0][i] = { tp: 0.1, tc: null, hora: '16:41' };
        previas = bloquearTpRegistradas(previas, nuevas);
    }
    assert.deepEqual(previas[0].map((f) => f.hora), ['16:26', '16:27', '16:28', '16:29', '16:30']);
});

test('cada rango parte de nuevo con la hora real de su 1.ª lectura', () => {
    let previas = vacias();
    let nuevas = copiar(previas);
    nuevas[0][0] = { tp: 0.1, tc: null, hora: '16:26' };
    previas = bloquearTpRegistradas(previas, nuevas);
    nuevas = copiar(previas);
    nuevas[15][0] = { tp: 15.2, tc: null, hora: '16:45' };
    nuevas[15][1] = { tp: 15.2, tc: null, hora: '16:50' };
    previas = bloquearTpRegistradas(previas, nuevas);
    assert.equal(previas[15][0].hora, '16:45');
    assert.equal(previas[15][1].hora, '16:46');
    assert.equal(previas[0][0].hora, '16:26');
});

test('una lectura ya registrada no cambia su hora; sin la 1.ª, usa su propia hora', () => {
    let previas = vacias();
    let nuevas = copiar(previas);
    nuevas[30][2] = { tp: 30, tc: null, hora: '10:05' };
    previas = bloquearTpRegistradas(previas, nuevas);
    assert.equal(previas[30][2].hora, '10:05');
    nuevas = copiar(previas);
    nuevas[30][0] = { tp: 30, tc: null, hora: '10:20' };
    previas = bloquearTpRegistradas(previas, nuevas);
    assert.equal(previas[30][2].hora, '10:05');
    assert.equal(previas[30][0].hora, '10:20');
});

test('el correlativo pasa la medianoche', () => {
    const previas = vacias();
    const nuevas = copiar(previas);
    nuevas[0][0] = { tp: 0, tc: null, hora: '23:58' };
    nuevas[0][3] = { tp: 0, tc: null, hora: '00:10' };
    const r = bloquearTpRegistradas(previas, nuevas);
    assert.equal(r[0][3].hora, '00:01');
});
