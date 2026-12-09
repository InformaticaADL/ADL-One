// Carga única de los contactos por centro desde los Excel de «Contactos centros».
// Uso: node --import dotenv/config scripts/cargar-contactos-centro.mjs [--aplicar]
// Regla: el contacto se aplica a TODOS los centros vigentes con ese nombre dentro de la empresa. Si el nombre existe en más de una
// empresa del grupo (p. ej. «Rupanco» en dos empresas de Caleta Bay) no se carga y queda en la lista de ambiguos.
import fs from 'fs';
import sql from 'mssql';
import { createRequire } from 'module';
import { getConnection } from '../src/config/database.js';
const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');
const D = 'C:/Users/vremolcoy/Desktop/Contactos centros/';
const CAMANCHACA_JSON = process.env.CAMANCHACA_JSON; // nombres/correos de Camanchaca ya extraídos (el archivo tiene los acentos dañados)
const aplicar = process.argv.includes('--aplicar');
const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\uFFFD/g, '').toLowerCase().replace(/\b(centro|piscicultura|planta|base)\b/g, '').replace(/[^a-z0-9]/g, '');
const correos = (t) => String(t || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = /^(.*?)<([^>]+)>$/.exec(x);
    return { email: (m ? m[2] : x).trim().toLowerCase(), nombre: m ? m[1].trim() || null : null };
}).filter((c) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email));
const leerXlsx = async (f) => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(D + f); const out = [];
    wb.eachSheet((ws) => ws.eachRow((r) => { const v = r.values.slice(1).map((x) => (x && x.text) || x).filter((x) => x != null); if (v.length >= 2 && String(v[1]).includes('@')) out.push([String(v[0]).trim(), String(v[1])]); }));
    return out;
};
const grupos = [
    { nombre: 'Australis Mar', empresas: [96, 12], filas: await leerXlsx('Contactos Australis Mar (version 2).xlsx') },
    { nombre: 'Caleta Bay', empresas: [49, 378, 379, 564], filas: await leerXlsx('Contactos Caleta Bay.xlsx') },
];
if (CAMANCHACA_JSON) grupos.push({ nombre: 'Salmones Camanchaca', empresas: [14], filas: JSON.parse(fs.readFileSync(CAMANCHACA_JSON, 'utf8')) });

const pool = await getConnection();
const inserts = []; const ambiguos = []; const sinCoincidencia = [];
for (const g of grupos) {
    const C = (await pool.request().query(`SELECT id_centro,nombre_centro,nombre_corto,nombre_alternativo,codigo_centro,id_empresa FROM mae_centro WHERE vigente='S' AND id_empresa IN (${g.empresas.join(',')})`)).recordset;
    for (const [nombre, texto] of g.filas) {
        const k = norm(nombre);
        const m = k ? C.filter((c) => [c.nombre_centro, c.nombre_corto, c.nombre_alternativo, c.codigo_centro].some((x) => norm(x) === k)) : [];
        if (!m.length) { sinCoincidencia.push(`${g.nombre}: ${nombre}`); continue; }
        if (new Set(m.map((c) => Number(c.id_empresa))).size > 1) { ambiguos.push(`${g.nombre}: ${nombre} → ${m.map((c) => `${c.id_centro}(emp ${c.id_empresa})`).join(', ')}`); continue; }
        for (const c of m) for (const x of correos(texto)) inserts.push({ id_centro: Number(c.id_centro), ...x });
    }
}
const unicos = [...new Map(inserts.map((i) => [`${i.id_centro}|${i.email}`, i])).values()];
console.log(`A cargar: ${unicos.length} contactos en ${new Set(unicos.map((i) => i.id_centro)).size} centros`);
console.log(`Ambiguos (no se cargan): ${ambiguos.length}`); ambiguos.forEach((x) => console.log('  -', x));
console.log(`Sin coincidencia (no se cargan): ${sinCoincidencia.length}`); sinCoincidencia.forEach((x) => console.log('  -', x));
if (!aplicar) { console.log('\nSimulación: no se escribió nada.'); process.exit(0); }
const tx = new sql.Transaction(pool); await tx.begin();
try {
    let n = 0;
    for (const i of unicos) {
        const r = await new sql.Request(tx).input('c', sql.Numeric(10, 0), i.id_centro).input('e', sql.VarChar(200), i.email).input('n', sql.VarChar(120), i.nombre)
            .query(`IF NOT EXISTS (SELECT 1 FROM mae_contacto_centro WHERE id_centro=@c AND email=@e)
                    INSERT INTO mae_contacto_centro (id_centro,email,nombre,estado,origen) VALUES (@c,@e,@n,'confirmado','excel')`);
        n += r.rowsAffected[0] || 0;
    }
    await tx.commit(); console.log('Insertados:', n);
} catch (e) { await tx.rollback(); throw e; }
process.exit(0);
