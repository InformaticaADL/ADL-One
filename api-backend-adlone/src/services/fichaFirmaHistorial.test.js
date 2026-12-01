import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoParaQuienRecibe, puedeVerQuienRecibe, pasosDeEntrega, faltanPorFirmar, advertenciasDeEquipo, fechaDeArea } from './fichaFirmaHistorial.js';

const recibe = (estado, extra = {}) => ({ nombre: 'Cristian Mellado', estado, fecha_respuesta: '2026-11-30 16:41', motivo: null, ...extra });
const firmantes = [
    { rol: 'ENTREGA', nombre: 'Mario Jofré', estado: 'FIRMADA', fecha_firma: '2026-11-30 17:00' },
    { rol: 'RESPONSABLE_AREA', nombre: 'Pablo Flores', estado: 'PENDIENTE', fecha_firma: null },
];

test('estado de la ficha visto por quien recibe', () => {
    assert.equal(estadoParaQuienRecibe('PENDIENTE', recibe('PENDIENTE')), null); // está en «Por firmar»
    assert.equal(estadoParaQuienRecibe('PENDIENTE', recibe('ACEPTADA')), 'EN_ESPERA');
    assert.equal(estadoParaQuienRecibe('PENDIENTE', recibe('ANULADA', { motivo: 'Firmó en persona' })), 'EN_ESPERA');
    assert.equal(estadoParaQuienRecibe('COMPLETA', recibe('ACEPTADA')), 'COMPLETO');
    assert.equal(estadoParaQuienRecibe('CANCELADA', recibe('RECHAZADA')), 'RECHAZADO');
    assert.equal(estadoParaQuienRecibe('CANCELADA', recibe('ACEPTADA')), 'CANCELADO');
    assert.equal(estadoParaQuienRecibe('CANCELADA', recibe('ANULADA', { motivo: 'Equipo equivocado' })), 'CANCELADO');
});

test('no puede abrir una entrega que se canceló antes de que respondiera', () => {
    assert.ok(puedeVerQuienRecibe(recibe('ACEPTADA')));
    assert.ok(puedeVerQuienRecibe(recibe('RECHAZADA')));
    assert.ok(puedeVerQuienRecibe(recibe('ANULADA', { motivo: 'Firmó en persona' })));
    assert.ok(!puedeVerQuienRecibe(recibe('ANULADA', { motivo: 'Equipo equivocado' })));
    assert.ok(!puedeVerQuienRecibe(null));
});

test('los pasos dicen quién firmó, cuándo y quién falta', () => {
    const pasos = pasosDeEntrega({ nombre_crea: 'Manuel Sanchez', fecha_creacion: '2026-11-27 14:29' }, firmantes, recibe('ACEPTADA'));
    assert.deepEqual(pasos.map((p) => [p.texto, p.nombre, p.estado, p.fecha]), [
        ['Enviado', 'Manuel Sanchez', 'HECHO', '2026-11-27 14:29'],
        ['Recibe el equipo', 'Cristian Mellado', 'HECHO', '2026-11-30 16:41'],
        ['Responsable de entrega', 'Mario Jofré', 'HECHO', '2026-11-30 17:00'],
        ['Responsable de área', 'Pablo Flores', 'PENDIENTE', null],
    ]);
    const rechazada = pasosDeEntrega({}, [], recibe('RECHAZADA'));
    assert.equal(rechazada[1].estado, 'RECHAZADO');
});

test('después de firmar se nombra a quienes faltan, sin repetirlos', () => {
    assert.deepEqual(faltanPorFirmar(firmantes), ['Pablo Flores']);
    assert.deepEqual(faltanPorFirmar([{ nombre: 'Mario Jofré', estado: 'PENDIENTE' }, { nombre: 'Mario Jofré', estado: 'PENDIENTE' }]), ['Mario Jofré']);
    assert.deepEqual(faltanPorFirmar([]), []);
});

const equipo = (extra = {}) => ({ Estado: 'Operativo', habilitado: 'S', modalidad_control: 'CONTRASTACION_SEMESTRAL', siguiente_verificacion: '2027-02-17', nombre_asignado: 'Angel Roa ', ...extra });

test('un equipo en regla y asignado a quien recibe no tiene advertencias', () => {
    assert.deepEqual(advertenciasDeEquipo(equipo(), 'angel roa', '2026-11-30'), []);
    assert.deepEqual(advertenciasDeEquipo(equipo({ modalidad_control: 'SIN_VENCIMIENTO', siguiente_verificacion: '2020-01-01' }), '', '2026-11-30'), []);
});

test('avisa equipo fuera de servicio, deshabilitado, vencido o asignado a otro', () => {
    assert.deepEqual(advertenciasDeEquipo(equipo({ Estado: 'Fuera de Servicio', habilitado: 'N', siguiente_verificacion: '2026-09-28' }), 'Angel Roa', '2026-11-30'), [
        'El equipo figura como «Fuera de Servicio».', 'El equipo está deshabilitado.', 'Su verificación venció el 28-09-2026.',
    ]);
    assert.deepEqual(advertenciasDeEquipo(equipo({ nombre_asignado: 'Base Puerto Montt' }), 'Angel Roa', '2026-11-30'), [
        'En el sistema el equipo está asignado a Base Puerto Montt, no a Angel Roa. No se le podrá pedir la firma en ADL SAMPLING.',
    ]);
    assert.deepEqual(advertenciasDeEquipo(equipo({ nombre_asignado: null }), 'Angel Roa', '2026-11-30'), [
        'El equipo no tiene a nadie asignado en el sistema. No se le podrá pedir la firma en ADL SAMPLING.',
    ]);
    assert.deepEqual(advertenciasDeEquipo(null, 'Angel Roa', '2026-11-30'), []);
});

test('la fecha bajo el responsable de área aparece cuando firma', () => {
    const area = (estado, fecha_firma = null) => ({ rol: 'RESPONSABLE_AREA', estado, fecha_firma });
    assert.deepEqual(fechaDeArea({ fecha_area: '' }, area('PENDIENTE')), { fecha_area: '', area_por_firmar: true });
    assert.deepEqual(fechaDeArea({ fecha_area: '' }, area('FIRMADA', new Date('2026-12-01T09:00:00Z'))), { fecha_area: '2026-12-01' });
    assert.deepEqual(fechaDeArea({ fecha_area: '2026-11-27' }, area('PENDIENTE')), {});
    assert.deepEqual(fechaDeArea({ fecha_area: '' }, area('PENDIENTE'), '2026-12-02'), { fecha_area: '2026-12-02' });
});
