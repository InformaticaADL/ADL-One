import test from 'node:test';
import assert from 'node:assert/strict';
import { rechazoAnteriorDe, reemplazadaPorDe } from './puestaMarcha.service.js';
import { SQL_PUESTA_ABIERTA } from '../utils/puestaMarchaAbierta.js';

// Rechazo de Gestión de Calidad en una puesta en marcha de entrega: la nueva muestra el motivo y de cuál viene; la
// rechazada sabe cuál la reemplazó. Todo sale del registro de pasos (sin columnas nuevas).

test('la puesta en marcha nueva trae el motivo del rechazo anterior y de qué puesta en marcha viene', () => {
    const eventos = [
        { accion: 'CREADA', observacion: 'Nueva puesta en marcha por el rechazo de la puesta en marcha N° 17 (ficha de entrega N° 26). Pendiente de rellenar.' },
        { accion: 'RECHAZO_PREV', observacion: 'Falta la verificación del sensor', nombre_usuario: 'Alejandra Poblete', fecha: '2026-12-03T10:00:00Z' },
    ];
    assert.deepEqual(rechazoAnteriorDe(eventos), {
        id_puesta_anterior: 17, motivo: 'Falta la verificación del sensor', nombre: 'Alejandra Poblete', fecha: '2026-12-03T10:00:00Z',
    });
});

test('una puesta en marcha que no viene de un rechazo no muestra rechazo anterior', () => {
    assert.equal(rechazoAnteriorDe([{ accion: 'CREADA', observacion: 'Angel Roa recibió el equipo (ficha de entrega N° 26). Pendiente de rellenar.' }]), null);
    assert.equal(rechazoAnteriorDe([]), null);
});

test('la rechazada sabe qué puesta en marcha la reemplazó', () => {
    const eventos = [
        { accion: 'RECHAZO', observacion: 'Falta la verificación' },
        { accion: 'REEMPLAZADA', observacion: 'Reemplazada por la puesta en marcha N° 1010, para corregirla.' },
    ];
    assert.equal(reemplazadaPorDe(eventos), 1010);
    assert.equal(reemplazadaPorDe([{ accion: 'RECHAZO', observacion: 'x' }]), null);
});

test('una puesta en marcha de entrega rechazada ya no cuenta como abierta; las demás rechazadas sí', () => {
    assert.match(SQL_PUESTA_ABIERTA, /'POR_RELLENAR', 'PENDIENTE_FIRMA', 'RECHAZADA'/);
    assert.match(SQL_PUESTA_ABIERTA, /NOT \(estado = 'RECHAZADA' AND tipo = 'ASIGNACION'\)/);
});
