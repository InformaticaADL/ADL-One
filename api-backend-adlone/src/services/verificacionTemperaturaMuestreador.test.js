import test from 'node:test';
import assert from 'node:assert';
import servicio, { resumenParaLaApp, revisarPropia } from './verificacionTemperaturaMuestreador.js';

const ficha = (extra = {}) => ({ id_verificacion: 7, id_muestreador: 258, estado: 'PENDIENTE_FIRMA', codigo_equipo: 'PHP.01/MA.PM', nombre_equipo: 'pHmetro', ...extra });

test('el resumen para la app lleva equipo, fecha, error de cada rango y si cumple', () => {
    const r = resumenParaLaApp(ficha({
        fecha_verificacion: '2026-11-28', observacion: '- 28/11/2026 sin novedad', responsable_nombre: 'Manuel Sanchez',
        calculo: { cumple: true, rangos: { 0: { promedio: 0.1 }, 15: { promedio: -0.2 }, 30: { promedio: null } } },
    }));
    assert.deepEqual(r, {
        id_verificacion: 7, codigo_equipo: 'PHP.01/MA.PM', nombre_equipo: 'pHmetro', fecha_verificacion: '2026-11-28', enviada_por: 'Manuel Sanchez',
        cumple: true, errores: [{ rango: 0, error: 0.1 }, { rango: 15, error: -0.2 }, { rango: 30, error: null }], observacion: '- 28/11/2026 sin novedad',
    });
});

test('solo la ve el muestreador que debe firmarla, y no si está en borrador o anulada', () => {
    assert.equal(revisarPropia(ficha(), 258).id_verificacion, 7);
    assert.equal(revisarPropia(ficha({ estado: 'FIRMADA' }), '258').estado, 'FIRMADA');
    for (const mala of [null, ficha({ id_muestreador: 300 }), ficha({ estado: 'BORRADOR' }), ficha({ estado: 'ANULADA' })]) {
        assert.throws(() => revisarPropia(mala, 258), (e) => e.statusCode === 404);
    }
});

test('sin FIRMA_EQUIPO_EN_APP=1 la app no recibe verificaciones por firmar (ni se consulta la base)', async () => {
    const antes = process.env.FIRMA_EQUIPO_EN_APP;
    delete process.env.FIRMA_EQUIPO_EN_APP;
    assert.deepEqual(await servicio.pendientes(258), []);
    if (antes !== undefined) process.env.FIRMA_EQUIPO_EN_APP = antes;
});

test('devolver con un error exige explicar qué está mal', async () => {
    await assert.rejects(() => servicio.observar(7, 258, ' no '), (e) => e.statusCode === 400);
});
