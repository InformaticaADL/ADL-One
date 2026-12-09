import crypto from 'crypto';

// Cifrado de datos personales confidenciales (RUT, domicilio, previsión, etc.) para guardarlos en la base: nunca quedan
// en texto plano. AES-256-GCM, que además verifica que el dato no haya sido alterado. Cada valor lleva su propio IV.
//
// La llave sale de DATA_ENCRYPTION_KEY (32 bytes en hex o base64) si está en el .env; si no, se deriva de JWT_SECRET, que
// ya es un secreto del servidor, para que funcione sin configurar nada más. Para rotarla, se define DATA_ENCRYPTION_KEY.
// Si algún día cambia la llave, lo ya cifrado con la anterior deja de poder leerse: por eso conviene fijar una dedicada.

const PREFIJO = 'enc:v1:';

let llaveCache = null;
const llave = () => {
    if (llaveCache) return llaveCache;
    const bruta = process.env.DATA_ENCRYPTION_KEY;
    if (bruta) {
        const buf = /^[0-9a-fA-F]{64}$/.test(bruta) ? Buffer.from(bruta, 'hex')
            : /^[A-Za-z0-9+/=]{44}$/.test(bruta) ? Buffer.from(bruta, 'base64') : null;
        if (!buf || buf.length !== 32) throw new Error('DATA_ENCRYPTION_KEY debe ser de 32 bytes (64 hex o 44 base64).');
        llaveCache = buf;
    } else {
        const base = process.env.JWT_SECRET;
        if (!base) throw new Error('Falta DATA_ENCRYPTION_KEY o JWT_SECRET para cifrar datos confidenciales.');
        // Derivada estable de JWT_SECRET; el «salt» fijo la ata a este uso.
        llaveCache = crypto.scryptSync(base, 'adl-one/rhu/datos-confidenciales', 32);
    }
    return llaveCache;
};

/** Para los tests: olvida la llave en memoria (p. ej. tras cambiar las variables de entorno). */
export const _reiniciarLlave = () => { llaveCache = null; };

export const esCifrado = (v) => typeof v === 'string' && v.startsWith(PREFIJO);

/** Cifra un texto. Devuelve «enc:v1:<iv>:<tag>:<datos>» en base64. Vacío o nulo se deja tal cual (no hay qué proteger). */
export const cifrar = (valor) => {
    if (valor === null || valor === undefined || valor === '') return valor;
    const texto = String(valor);
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', llave(), iv);
    const datos = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
    const tag = c.getAuthTag();
    return `${PREFIJO}${iv.toString('base64')}:${tag.toString('base64')}:${datos.toString('base64')}`;
};

/** Descifra lo que produjo `cifrar`. Lo que no venga cifrado se devuelve igual (datos viejos en texto plano). */
export const descifrar = (valor) => {
    if (!esCifrado(valor)) return valor;
    const [ivB64, tagB64, datosB64] = valor.slice(PREFIJO.length).split(':');
    const d = crypto.createDecipheriv('aes-256-gcm', llave(), Buffer.from(ivB64, 'base64'));
    d.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([d.update(Buffer.from(datosB64, 'base64')), d.final()]).toString('utf8');
};

/**
 * Cifra, dentro de un objeto, solo las claves de `confidenciales`. El resto queda igual. No altera el objeto original.
 * Los valores que no son texto (listas, booleanos) se dejan sin cifrar: los confidenciales de estos formularios son texto.
 */
export const cifrarCampos = (objeto, confidenciales) => {
    if (!objeto || typeof objeto !== 'object') return objeto;
    const salida = { ...objeto };
    for (const k of confidenciales) {
        if (typeof salida[k] === 'string' && salida[k] !== '' && !esCifrado(salida[k])) salida[k] = cifrar(salida[k]);
    }
    return salida;
};

/** Descifra las claves `confidenciales` de un objeto (las que estén cifradas). */
export const descifrarCampos = (objeto, confidenciales) => {
    if (!objeto || typeof objeto !== 'object') return objeto;
    const salida = { ...objeto };
    for (const k of confidenciales) {
        if (esCifrado(salida[k])) salida[k] = descifrar(salida[k]);
    }
    return salida;
};
