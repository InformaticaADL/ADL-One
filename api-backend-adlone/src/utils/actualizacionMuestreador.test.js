import test from 'node:test';
import assert from 'node:assert/strict';
import { cambiosDeMuestreador } from './actualizacionMuestreador.js';

const columnas = (d) => cambiosDeMuestreador(d).map((c) => c.columna);

test('editar sin escribir clave no toca la clave guardada', () => {
    assert.deepEqual(columnas({ nombre: 'Ana', correo: 'ana@x.cl', firma: 'data:image/png;base64,AA' }), ['nombre_muestreador', 'correo_electronico', 'firma_muestreador']);
    assert.ok(!columnas({ nombre: 'Ana', clave: '' }).includes('clave_usuario'));
    assert.ok(!columnas({ nombre: 'Ana', clave: '   ' }).includes('clave_usuario'));
});

test('con clave nueva sí se cambia', () => {
    const [c] = cambiosDeMuestreador({ clave: '12345' });
    assert.deepEqual([c.columna, c.valor], ['clave_usuario', '12345']);
});

test('lo que no viene no se borra (la firma se conserva)', () => {
    assert.deepEqual(columnas({ correo: 'ana@x.cl' }), ['correo_electronico']);
    assert.deepEqual(columnas({}), []);
});
