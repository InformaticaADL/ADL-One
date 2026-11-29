import sql from 'mssql';
import firmaDigitalService from './firmaDigital.service.js';

// La firma registrada de un muestreador, la misma para todo lo que firma desde ADL SAMPLING: la de su perfil (la que registra y ve en la app) o,
// si no tiene, la de mae_firma_digital. Mismo orden que firmaDigitalService.imagenRegistrada.
const MAX_IMAGEN = 900_000;
export const esImagen = (v) => /^data:image\/(png|jpeg);base64,/.test(String(v || '')) && String(v).length <= MAX_IMAGEN;

export const firmaDeMuestreador = async (pool, idMuestreador) => {
    const m = (await pool.request().input('m', sql.Numeric(10, 0), Number(idMuestreador))
        .query('SELECT firma_muestreador FROM mae_muestreador WHERE id_muestreador = @m')).recordset[0];
    if (esImagen(m?.firma_muestreador)) return { imagen: m.firma_muestreador, idFirma: null };
    const digital = await firmaDigitalService.vigente('MUESTREADOR', idMuestreador).catch(() => null);
    return esImagen(digital?.imagen) ? { imagen: digital.imagen, idFirma: digital.id_firma } : null;
};
