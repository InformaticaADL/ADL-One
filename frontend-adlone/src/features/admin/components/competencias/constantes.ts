export const ETIQUETA_ORIGEN = { MANUAL: 'Subido', CONTRATACION: 'Contrataciones', ESCANEO: 'Escaneado', FORMULARIO: 'Rellenado' } as const;

export const ETIQUETA_RESULTADO = { APROBADO: 'Aprobado', REPROBADO: 'Reprobado' } as const;

export const MAX_ARCHIVO_MB = 200;
export const esArchivoValido = (f: File) => f.type === 'application/pdf' || f.type === 'image/jpeg' || f.type === 'image/png';
