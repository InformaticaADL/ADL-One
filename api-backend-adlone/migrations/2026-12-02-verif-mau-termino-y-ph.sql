-- OI-FoMa-03: fila «Término» de la verificación de nivel y volumen, y tabla de ajuste/verificación de pH.
-- Solo agrega columnas opcionales; se puede ejecutar más de una vez.
IF COL_LENGTH('mae_ma_verif_mau', 'nivel_real_termino') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD nivel_real_termino DECIMAL(12, 3) NULL;
IF COL_LENGTH('mae_ma_verif_mau', 'nivel_equipo_termino') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD nivel_equipo_termino DECIMAL(12, 3) NULL;
IF COL_LENGTH('mae_ma_verif_mau', 'acepta_nivel_termino') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD acepta_nivel_termino BIT NULL;
IF COL_LENGTH('mae_ma_verif_mau', 'volumen_obtenido_termino') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD volumen_obtenido_termino DECIMAL(12, 3) NULL;
IF COL_LENGTH('mae_ma_verif_mau', 'volumen_real_termino') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD volumen_real_termino DECIMAL(12, 3) NULL;
IF COL_LENGTH('mae_ma_verif_mau', 'acepta_volumen_termino') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD acepta_volumen_termino BIT NULL;
IF COL_LENGTH('mae_ma_verif_mau', 'tabla_ph') IS NULL
    ALTER TABLE mae_ma_verif_mau ADD tabla_ph NVARCHAR(MAX) NULL;
