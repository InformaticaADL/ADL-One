import test from 'node:test';
import assert from 'node:assert';
import { detalleDeVisitaCompletada } from './visitaCompletada.js';

const fila = (orden, extra = {}) => ({
    ficha: 1100 + orden, frecuencia_correlativo: `${1100 + orden}-1-Ejecutado-${orden}`, estado_caso: 'PROCESO', orden, punto: `  Punto ${orden}  `,
    fecha_inicio: '27/11/2026', hora_inicio: '14:06', fecha_termino: '27/11/2026', hora_termino: '14:06', muestreador: 'Cristian Mellado ',
    observador: 'Javiera González', cargo_observador: 'Jefa de turno', supervisor: null, ...extra,
});

test('lista los puntos hechos en orden, con fecha, hora y quién muestreó', () => {
    const r = detalleDeVisitaCompletada([fila(2), fila(1)], '1');
    assert.deepStrictEqual(r.puntos.map((p) => [p.nombre, p.cuando, p.muestreador, p.cancelado]), [
        ['Punto 1', '27/11/2026 14:06', 'Cristian Mellado', false],
        ['Punto 2', '27/11/2026 14:06', 'Cristian Mellado', false],
    ]);
    assert.strictEqual(r.hechos, 2);
    assert.strictEqual(r.MUESTREADOR, 'Cristian Mellado');
    assert.strictEqual(r.OBSERVADOR, 'Javiera González (Jefa de turno)');
    assert.strictEqual(r.SUPERVISOR, '');
});

test('un punto cancelado aparece con su motivo y no cuenta como hecho', () => {
    const r = detalleDeVisitaCompletada([fila(1), fila(2, { estado_caso: 'CANCELADO', motivo_cancelacion: 'Clima' })], '1');
    assert.strictEqual(r.hechos, 1);
    assert.deepStrictEqual([r.puntos[1].cancelado, r.puntos[1].motivo, r.puntos[1].cuando], [true, 'Clima', '']);
});

test('solo entra el mismo número de servicio, sin fechas de relleno', () => {
    const otro = fila(1, { frecuencia_correlativo: '1101-2-Pendiente-9' });
    const r = detalleDeVisitaCompletada([otro, fila(1, { fecha_inicio: '01/01/1900', fecha_termino: null, hora_termino: '' })], '1');
    assert.strictEqual(r.puntos.length, 1);
    assert.strictEqual(r.puntos[0].cuando, '');
});

test('una compuesta muestra inicio y término; varios muestreadores se nombran una vez', () => {
    const r = detalleDeVisitaCompletada([
        fila(1, { fecha_inicio: '26/11/2026', hora_inicio: '10:00', fecha_termino: '27/11/2026', hora_termino: '10:00' }),
        fila(2, { muestreador: 'Franco Rivas' }), fila(3),
    ], '1');
    assert.strictEqual(r.puntos[0].cuando, 'Inicio 26/11/2026 10:00, término 27/11/2026 10:00');
    assert.strictEqual(r.MUESTREADOR, 'Cristian Mellado, Franco Rivas');
});
