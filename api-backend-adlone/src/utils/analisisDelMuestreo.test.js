import test from 'node:test';
import assert from 'node:assert';
import { sqlAnalisisVigentes, sqlQuitarSobrantes, muestreoSinEmpezar, tieneCopiaDeAnalisis, sqlMuestreosDeLaFicha, sqlBorrarCopiaSinResultado, sqlInsertarVigentes } from './analisisDelMuestreo.js';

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

// ── Editar los análisis de una ficha que ya tiene muestreos hechos: solo cambian los que no han empezado ──────────────────────────

const pendiente = { id_estadomuestreo: 1, estado_caso: null, realizado_por_gem: null, instalacion_completado: 'N', retiro_completado: 'N', foma_enviado: 'N', cadena_enviada: 'N', caso_adlab: '' };

test('un muestreo pendiente, sin nada empezado, se ajusta a los análisis nuevos', () => {
    assert.equal(muestreoSinEmpezar(pendiente), true);
    assert.equal(muestreoSinEmpezar({ ...pendiente, id_estadomuestreo: 0 }), true);   // por asignar
});

test('un muestreo ejecutado, empezado, con documentos o con caso de laboratorio NO se toca', () => {
    assert.equal(muestreoSinEmpezar({ ...pendiente, id_estadomuestreo: 3 }), false);
    assert.equal(muestreoSinEmpezar({ ...pendiente, realizado_por_gem: 'S' }), false);
    assert.equal(muestreoSinEmpezar({ ...pendiente, instalacion_completado: 'S' }), false);
    assert.equal(muestreoSinEmpezar({ ...pendiente, retiro_completado: 'SI' }), false);
    assert.equal(muestreoSinEmpezar({ ...pendiente, foma_enviado: 'S' }), false);
    assert.equal(muestreoSinEmpezar({ ...pendiente, cadena_enviada: '1' }), false);
    assert.equal(muestreoSinEmpezar({ ...pendiente, caso_adlab: 'PM-123' }), false);
});

test('un muestreo cancelado o realizado tampoco se toca', () => {
    assert.equal(muestreoSinEmpezar({ ...pendiente, estado_caso: 'CANCELADO' }), false);
    assert.equal(muestreoSinEmpezar({ ...pendiente, estado_caso: 'REALIZADO' }), false);
});

test('solo los muestreos ya asignados tienen una copia que ajustar', () => {
    assert.equal(tieneCopiaDeAnalisis({ frecuencia_correlativo: '368-2-Pendiente-2155' }), true);
    assert.equal(tieneCopiaDeAnalisis({ frecuencia_correlativo: 'PorAsignar' }), false);
    assert.equal(tieneCopiaDeAnalisis({ frecuencia_correlativo: '' }), false);
    assert.equal(tieneCopiaDeAnalisis({ frecuencia_correlativo: null }), false);
});

test('el ajuste solo borra análisis SIN resultado y de UN muestreo, y vuelve a copiar los vigentes de la ficha', () => {
    const borrar = sqlBorrarCopiaSinResultado();
    assert.match(borrar, /DELETE FROM App_Ma_Resultados/);
    assert.match(borrar, /id_fichaingresoservicio = @idFicha AND frecuencia_correlativo = @correlativo/);
    assert.match(borrar, /ISNULL\(estado, ''\) = '' AND ISNULL\(cumplimiento, ''\) = ''/);
    const insertar = sqlInsertarVigentes();
    assert.match(insertar, /INSERT INTO App_Ma_Resultados/);
    assert.match(insertar, /d\.id_fichaingresoservicio = @idFicha AND d\.activo = 1/);
    assert.match(insertar, /NOT EXISTS \(SELECT 1 FROM App_Ma_Resultados r WHERE r\.id_fichaingresoservicio = @idFicha AND r\.frecuencia_correlativo = @correlativo AND r\.item = d\.item\)/);
    assert.match(sqlMuestreosDeLaFicha(), /WHERE id_fichaingresoservicio = @idFicha/);
});
