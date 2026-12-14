// RUT chileno: se revisa el dígito verificador (módulo 11) y se guarda con el formato 12.345.678-9.

/** Dígito verificador de un cuerpo de RUT (solo números). */
export const digitoVerificador = (cuerpo) => {
    let suma = 0;
    let factor = 2;
    for (const d of String(cuerpo).split('').reverse()) {
        suma += Number(d) * factor;
        factor = factor === 7 ? 2 : factor + 1;
    }
    const dv = 11 - (suma % 11);
    return dv === 11 ? '0' : dv === 10 ? 'K' : String(dv);
};

/**
 * RUT con formato (12.345.678-9) si es válido; null si viene vacío. Si no es válido, lanza un error con statusCode 400.
 */
export const normalizarRut = (valor) => {
    const limpio = String(valor ?? '').replace(/[.\s-]/g, '').toUpperCase();
    if (!limpio) return null;
    const m = limpio.match(/^(\d{7,8})([\dK])$/);
    if (!m || digitoVerificador(m[1]) !== m[2]) {
        throw Object.assign(new Error('El RUT no es válido: revise los números y el dígito verificador.'), { statusCode: 400 });
    }
    return `${m[1].replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${m[2]}`;
};
