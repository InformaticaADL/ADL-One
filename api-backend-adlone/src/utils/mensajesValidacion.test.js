import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminValidationSchemas, fichaValidationSchemas, ursValidationSchemas } from '../middlewares/validate.middleware.js';
import { mensajeDeValidacion } from './mensajesValidacion.js';

const revisar = (esquema, body, extra = {}) =>
    mensajeDeValidacion(esquema.validate({ body, query: {}, params: {}, ...extra }, { abortEarly: false, stripUnknown: true }).error);
const nuevo = (cambios) => revisar(adminValidationSchemas.createMuestreador, { nombre: 'Ana', correo: 'ana@adl.cl', clave: '12345', ...cambios });

test('una contraseña corta se dice tal cual', () => {
    assert.equal(nuevo({ clave: '123' }), 'La contraseña es demasiado corta: mínimo 5 caracteres.');
    assert.equal(nuevo({ clave: '1234567' }), 'La contraseña es demasiado larga: máximo 6 caracteres.');
    assert.equal(nuevo({ clave: '' }), 'Falta la contraseña.');
});

test('varios problemas se dicen todos', () => {
    assert.equal(nuevo({ nombre: undefined, correo: 'ana' }), 'Falta el nombre. El correo no es válido. Debe tener la forma nombre@dominio.cl.');
});

test('plurales, horas y filas', () => {
    assert.equal(revisar(fichaValidationSchemas.approve, { observaciones: 'a'.repeat(5001) }, { params: { id: '1' } }),
        'Las observaciones son demasiado largas: máximo 5000 caracteres.');
    assert.equal(revisar(fichaValidationSchemas.updateAgenda, { hora_inicio: '8' }, { params: { id: '1' } }),
        'La hora de inicio debe escribirse como HH:mm (por ejemplo, 08:30).');
    assert.match(revisar(fichaValidationSchemas.createGrupo, { antecedentes: {}, analisis: [], puntosAdicionales: [{ puntoMuestreo: '' }] }), /Falta el punto de muestreo \(fila 1\)\./);
});

test('falta uno de varios y valores no aceptados', () => {
    assert.equal(revisar(ursValidationSchemas.createRequest, { id_tipo: '1' }), 'Falta un dato obligatorio: los datos del formulario.');
    assert.equal(revisar(ursValidationSchemas.updateStatus, { estado: 'XX' }, { params: { id: '1' } }), 'El estado tiene un valor que no se acepta.');
});

test('nunca queda un mensaje en inglés ni vacío', () => {
    assert.equal(mensajeDeValidacion({ details: [{ type: 'algo.nuevo', path: ['body', 'campoRaro'], context: {} }] }), 'El campo «campoRaro» no es válido.');
    assert.equal(mensajeDeValidacion({ details: [] }), 'Revisa los datos ingresados.');
});
