import test from 'node:test';
import assert from 'node:assert/strict';
import winston from 'winston';
import logger from './logger.js';

// Reproduce el corte de producción del 2026-12-02: el archivo de log da EPERM (quedó "pendiente de borrar" al rotar
// mientras otro proceso lo tenía abierto). Antes, ese 'error' sin manejar cerraba el proceso.
test('un error EPERM en un archivo de log no bota el proceso y se deja de escribir en ese archivo', () => {
    const archivos = logger.transports.filter((t) => t instanceof winston.transports.File);
    assert.ok(archivos.length > 0);
    const combinado = archivos.find((t) => String(t.filename).includes('combined')) || archivos[0];
    const errorEperm = Object.assign(new Error("EPERM: operation not permitted, stat 'combined.log'"), { code: 'EPERM', syscall: 'stat' });

    const consola = console.error;
    const avisos = [];
    console.error = (...a) => avisos.push(a.join(' '));
    try {
        assert.doesNotThrow(() => combinado.emit('error', errorEperm));
        assert.doesNotThrow(() => combinado.emit('error', errorEperm)); // repetido: solo se avisa una vez
        assert.doesNotThrow(() => logger.emit('error', errorEperm));
    } finally {
        console.error = consola;
    }

    assert.equal(combinado.silent, true, 'el archivo con error deja de recibir registros');
    assert.equal(avisos.filter((a) => a.includes('No se pudo escribir')).length, 1);
    assert.doesNotThrow(() => logger.info('el logger sigue funcionando'));
});
