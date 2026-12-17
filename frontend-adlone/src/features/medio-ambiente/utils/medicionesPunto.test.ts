// node --experimental-strip-types --test src/features/medio-ambiente/utils/medicionesPunto.test.ts
import { test } from 'node:test';
import assert from 'node:assert';
import { armarMediciones, cumplimientoDe, textoLimite, conComa, normalizar } from './medicionesPunto.ts';

const base = {
    ficha: { tipo_fichaingresoservicio: 'Puntual', temperatura_fc: 16, ma_temperaturai: '8.8', temperatura_corregidai: '9', ma_phi: '6.9' },
    analisis: [
        { parametro: 'pH', valor: '6.9', tipo_analisis: 'Terreno', id_tecnica: 466, cumplimiento: '', limitemax_d: 6, limitemax_h: 9 },
        { parametro: 'Temperatura', valor: '9.0', tipo_analisis: 'Terreno', id_tecnica: 488, cumplimiento: 'Cumple', limitemax_d: -30, limitemax_h: 40 },
        { parametro: 'Oxígeno Disuelto', valor: '8.4', tipo_analisis: 'Terreno', id_tecnica: 600, cumplimiento: '', limitemax_d: 0, limitemax_h: 0 },
        { parametro: 'Amonio', valor: 'Lab', tipo_analisis: 'Laboratorio', id_tecnica: 1 },
    ],
    equipos: [
        { id_equipo: 16, nombre: 'MEDIDOR PH PORTÁTIL', codigo: 'pHp.117/MA.PM', que_mide: 'pH y Temperatura', usado_instalacion: 'S' },
        { id_equipo: 218, nombre: 'SONDA OXIGENO DISUELTO', codigo: 'SOD.09/MA.PM', que_mide: 'Oxígeno Disuelto, Presión Barométrica, DBO y Temperatura', usado_instalacion: 'S' },
        { id_equipo: 189, nombre: 'GPS', codigo: 'GPS.30', que_mide: 'Coordenadas', usado_instalacion: 'S' },
    ],
    media: { fotos_medicion: [
        { ruta: '/f/t.jpg', parametro: 'Temperatura inicio', fase: 'instalacion' },
        { ruta: '/f/p.jpg', parametro: 'pH inicio', fase: 'instalacion' },
        { ruta: '/f/o.jpg', parametro: 'Oxigeno Disuelto', fase: 'instalacion' },
        { ruta: '/f/x.jpg', parametro: 'Color', fase: 'instalacion' },
    ] },
    documentos: { historial: [{ tipo: 'EDICION' as const, numero: null, motivo: 'tipeo', usuario: 'Ana', fecha: '2026-12-16', cambios: [{ campo: 'ma_temperaturai', antes: '8.6', despues: '8.8' }] }] },
};

test('arma temperatura con lectura, corrección, termómetro, foto y corrección hecha', () => {
    const { mediciones, otrasFotos } = armarMediciones(base);
    assert.deepStrictEqual(mediciones.map((m) => m.nombre), ['Temperatura', 'pH', 'Oxígeno Disuelto']);
    const t = mediciones[0];
    assert.deepStrictEqual(t.lecturas, [{ fase: null, valor: '9', leida: '8,8', correccion: '+0,2' }]);
    assert.strictEqual(t.equipo?.codigo, 'pHp.117/MA.PM');
    assert.strictEqual(t.cumplimiento, 'cumple');
    assert.strictEqual(t.limite, '-30 a 40');
    assert.deepStrictEqual(t.fotos.map((f) => f.ruta), ['/f/t.jpg']);
    assert.strictEqual(t.correcciones[0].antes, '8.6');
    assert.deepStrictEqual(otrasFotos.map((f) => f.ruta), ['/f/x.jpg']);
});

test('pH y oxígeno: equipo por lo que mide; sin límite no se inventa cumplimiento', () => {
    const [, ph, ox] = armarMediciones(base).mediciones;
    assert.strictEqual(ph.equipo?.codigo, 'pHp.117/MA.PM');
    assert.strictEqual(ph.cumplimiento, 'cumple');
    assert.strictEqual(ox.equipo?.codigo, 'SOD.09/MA.PM');
    assert.strictEqual(ox.cumplimiento, 'sin_limite');
    assert.strictEqual(ox.lecturas[0].valor, '8,4');
});

test('compuesta: una lectura por momento, con su corrección', () => {
    const ficha = { tipo_fichaingresoservicio: 'Compuesta', temperatura_fc: 16, ma_temperaturai: '12.2', temperatura_corregidai: '12.4', ma_temperaturat: '12.9', temperatura_corregidat: '13.1', ma_temperatura_compuesta: '12.6', temperatura_corregidacompuesta: '12.8', ma_phi: '7.1', ma_pht: '7.4', ma_ph_compuesta: '7.2' };
    const [t, ph] = armarMediciones({ ...base, ficha }).mediciones;
    assert.deepStrictEqual(t.lecturas.map((l) => [l.fase, l.valor, l.correccion]), [['Instalación', '12,4', '+0,2'], ['Retiro', '13,1', '+0,2'], ['Compuesta', '12,8', '+0,2']]);
    assert.deepStrictEqual(ph.lecturas.map((l) => l.valor), ['7,1', '7,4', '7,2']);
});

test('cumplimiento y límites', () => {
    assert.strictEqual(cumplimientoDe('No Cumple', '7', 6, 9), 'no_cumple');
    assert.strictEqual(cumplimientoDe('', '9.2', 6, 8.5), 'no_cumple');
    assert.strictEqual(cumplimientoDe('', 'Ausencia', 6, 8.5), 'sin_limite');
    assert.strictEqual(textoLimite(0, 0), null);
    assert.strictEqual(textoLimite(6.5, 8.5), '6,5 a 8,5');
    assert.strictEqual(conComa('Ausencia'), 'Ausencia');
    assert.strictEqual(normalizar(' Óxígeno  Disuelto '), 'oxigeno disuelto');
});

test('un corrección negativa se muestra con signo menos', () => {
    const ficha = { ...base.ficha, ma_temperaturai: '9.2', temperatura_corregidai: '9.0' };
    assert.strictEqual(armarMediciones({ ...base, ficha }).mediciones[0].lecturas[0].correccion, '−0,2');
});
