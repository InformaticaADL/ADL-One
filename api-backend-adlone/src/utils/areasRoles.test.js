import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areasPorRoles, veSistemaCalidad } from './areasRoles.js';

test('Calidad de Medio Ambiente firma como Calidad pero no ve la subsección Calidad', () => {
    assert.equal(areasPorRoles(['Área Gestión de Calidad MAM']).CALIDAD, true);
    assert.equal(areasPorRoles(['Área Gestión de Calidad MAM']).TECNICA, false);
    assert.equal(veSistemaCalidad(['Área Gestión de Calidad MAM']), false);
    assert.equal(veSistemaCalidad(['Área Gestión de Calidad Medio Ambiente']), false);
});

test('Gestión de Calidad e Informática ven la subsección Calidad', () => {
    assert.equal(veSistemaCalidad(['Área Gestión de Calidad']), true);
    assert.equal(veSistemaCalidad(['Área Informática']), true);
    // Con los dos roles, ve todo.
    assert.equal(veSistemaCalidad(['Área Gestión de Calidad MAM', 'Área Gestión de Calidad']), true);
});

test('Las demás áreas no ven la subsección Calidad', () => {
    for (const rol of ['Área Técnica MAM', 'Área Coordinación MAM', 'Gerencia Tecnica', 'Área Comercial', 'Área GEM MaM']) {
        assert.equal(veSistemaCalidad([rol]), false, rol);
    }
    assert.equal(veSistemaCalidad([]), false);
    assert.equal(veSistemaCalidad(null), false);
});
