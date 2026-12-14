import test from 'node:test';
import assert from 'node:assert/strict';
import { esTipoFijo, fijoSegunTipo } from './equipoFijo.js';

// pool de mentira: responde a COL_LENGTH y a la consulta del catálogo
const pool = (catalogo, columna = true) => ({
    request() {
        const p = {};
        const req = { input(k, _t, v) { p[k] = v; return req; }, async query(q) {
            if (q.includes('COL_LENGTH')) return { recordset: [{ c: columna ? 1 : null }] };
            const fila = catalogo.find((c) => (p.sigla && c.sigla === p.sigla) || (p.tipo && c.tipo_equipo.toUpperCase() === p.tipo.toUpperCase()));
            return { recordset: fila ? [{ f: fila.es_fijo }] : [] };
        } };
        return req;
    },
});

test('lista de respaldo: quedan fijos los que se dejan instalados', () => {
    for (const t of ['MUESTREADOR AUTOMÁTICO', 'Sonda Caudal', ' SONDA PH/TEMPERATURA ', 'BATERIA', 'POWER PACK', 'FILTRO', 'Pedestal']) assert.equal(esTipoFijo(t), true, t);
    for (const t of ['Medidor de pH', 'GPS', '', null]) assert.equal(esTipoFijo(t), false, String(t));
});

test('manda lo definido en el catálogo para el tipo', async () => {
    const cat = [{ sigla: 'pHp', tipo_equipo: 'Medidor de pH', es_fijo: 1 }, { sigla: 'MAU', tipo_equipo: 'MUESTREADOR AUTOMÁTICO', es_fijo: 0 }];
    assert.equal(await fijoSegunTipo(pool(cat), { codigo: 'pHp.71/MA.PM', tipo: 'Medidor de pH' }), true);
    assert.equal(await fijoSegunTipo(pool(cat), { codigo: 'MAU.01/MA.PM', tipo: 'MUESTREADOR AUTOMÁTICO' }), false);
});

test('tipo fuera del catálogo o sin migración: usa la lista de respaldo', async () => {
    assert.equal(await fijoSegunTipo(pool([]), { tipo: 'Sonda Caudal' }), true);
    assert.equal(await fijoSegunTipo(pool([]), { tipo: 'GPS' }), false);
});
