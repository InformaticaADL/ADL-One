import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoEncabezado, codigosEnTexto, evaluar } from './codigoFormulario.js';

test('lee el código del encabezado tal como lo entrega el OCR', () => {
    assert.equal(codigoEncabezado('CÓDIGO: OI-FoGe/Rhu-16(Recepción de Reglamento)'), 16);
    assert.equal(codigoEncabezado('CcODIGO: OI-FoGe/Rhu-07 (Antecedentes)'), 7);
    assert.equal(codigoEncabezado('ODIGO: OI-FoGe/Rhu-34 (Programa de Monitoreo)'), 34);
    assert.equal(codigoEncabezado('Cédigo: OI-FoGe/Rnu - 1O'), 10); // «Rnu» y la O leída en vez del cero
});

test('ignora los códigos citados en el cuerpo del formulario', () => {
    const texto = 'CÓDIGO: OI-FoGe/Rhu-09 (Detección)\nResultado Evaluación de desempeño (FoGe/Rhu-08/22/23)';
    assert.equal(codigoEncabezado(texto), 9);
    assert.equal(codigoEncabezado('Resultado Evaluación (FoGe/Rhu-08/22/23)'), null);
});

test('códigos en un texto', () => {
    assert.deepEqual([...codigosEnTexto('Rhu-16 y Rhu 3 y RHU-44')], [16, 3, 44]);
    assert.deepEqual([...codigosEnTexto('sin código')], []);
});

test('regla: al menos una hoja con el código pedido y ninguna de otro formulario', () => {
    assert.equal(evaluar('Rhu-16', [16]).valido, true);
    assert.equal(evaluar('Rhu-03', [3, null]).valido, true); // segunda hoja sin encabezado
    assert.equal(evaluar('Rhu-16', [null]).valido, false); // no se ve el código
    assert.deepEqual(evaluar('Rhu-16', [3]), { valido: false, visto: false, otros: [3] });
    assert.deepEqual(evaluar('Rhu-16', [16, 3]), { valido: false, visto: true, otros: [3] }); // hojas mezcladas
});
