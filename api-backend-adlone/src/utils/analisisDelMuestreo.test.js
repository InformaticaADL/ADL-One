import test from 'node:test';
import assert from 'node:assert';
import { sqlAnalisisVigentes, sqlQuitarSobrantes } from './analisisDelMuestreo.js';

test('al asignar se copian solo los análisis vigentes de la ficha, en su orden', () => {
    const s = sqlAnalisisVigentes();
    assert.match(s, /FROM App_Ma_FichaIngresoServicio_DET/);
    assert.match(s, /id_fichaingresoservicio = @idFicha AND activo = 1/);
    assert.match(s, /ORDER BY item/);
});

test('solo se borran sobrantes sin resultado y de un muestreo que no ha empezado', () => {
    const s = sqlQuitarSobrantes();
    assert.match(s, /DELETE r FROM App_Ma_Resultados r/);
    assert.match(s, /r\.id_fichaingresoservicio = @idFicha AND r\.frecuencia_correlativo = @correlativo/);
    assert.match(s, /ISNULL\(r\.estado, ''\) = '' AND ISNULL\(r\.cumplimiento, ''\) = ''/);
    for (const marca of ['id_estadomuestreo = 3', 'instalacion_completado', 'retiro_completado', 'realizado_por_gem', 'caso_adlab']) assert.ok(s.includes(marca), marca);
});
