-- OI-FoMa-03: sonda de pH usada con el muestreador automático (su error de temperatura va en el formato).
-- Solo agrega columnas opcionales; se puede ejecutar más de una vez.
IF COL_LENGTH('mae_ma_verif_mau', 'id_sonda_ph') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD id_sonda_ph NUMERIC(10, 0) NULL;

IF COL_LENGTH('mae_ma_verif_mau', 'codigo_sonda_ph') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD codigo_sonda_ph VARCHAR(100) NULL;
