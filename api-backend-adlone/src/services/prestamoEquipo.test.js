import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoVisible, validarDias, esSolicitudPrestamo } from './prestamoEquipo.service.js';

test('misma sede: activo es «en préstamo» y devuelto es «finalizado»', () => {
    assert.equal(estadoVisible({ estado: 'ACTIVO', entre_sedes: false }), 'EN_PRESTAMO');
    assert.equal(estadoVisible({ estado: 'DEVUELTO', entre_sedes: false }), 'FINALIZADO');
});

test('entre sedes: se espera la puesta en marcha al prestar y al devolver', () => {
    assert.equal(estadoVisible({ estado: 'ACTIVO', entre_sedes: true, estado_pm_inicio: 'POR_RELLENAR' }), 'EN_PUESTA_MARCHA');
    assert.equal(estadoVisible({ estado: 'ACTIVO', entre_sedes: true, estado_pm_inicio: 'PENDIENTE_FIRMA' }), 'EN_PUESTA_MARCHA');
    assert.equal(estadoVisible({ estado: 'ACTIVO', entre_sedes: true, estado_pm_inicio: 'APROBADA' }), 'EN_PRESTAMO');
    assert.equal(estadoVisible({ estado: 'DEVUELTO', entre_sedes: true, id_pm_devolucion: 7, estado_pm_devolucion: 'POR_RELLENAR' }), 'DEVUELTO_PM');
    assert.equal(estadoVisible({ estado: 'DEVUELTO', entre_sedes: true, id_pm_devolucion: 7, estado_pm_devolucion: 'APROBADA' }), 'FINALIZADO');
});

test('los días van de 1 al máximo', () => {
    assert.equal(validarDias('3', 5), 3);
    assert.equal(validarDias(5, 5), 5);
    assert.throws(() => validarDias(6, 5), /hasta 5 días/);
    assert.throws(() => validarDias(0, 5), /al menos 1/);
    assert.throws(() => validarDias(2.5, 5), /al menos 1/);
});

test('reconoce la solicitud de préstamo por su formulario', () => {
    assert.equal(esSolicitudPrestamo({ _form_type: 'PRESTAMO_EQUIPO' }), true);
    assert.equal(esSolicitudPrestamo({ _form_type: 'TRASPASO_EQUIPO' }), false);
    assert.equal(esSolicitudPrestamo(null), false);
});
