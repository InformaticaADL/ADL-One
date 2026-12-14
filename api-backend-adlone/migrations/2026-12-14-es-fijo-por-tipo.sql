-- «Fijo / Portátil» por tipo de equipo (catálogo). Un equipo fijo queda instalado en el punto durante una compuesta y
-- ocupado hasta el retiro; uno portátil se puede usar en varios puntos de la misma visita. Se administra en ADL ONE
-- (Catálogo de equipos) y se aplica a todos los equipos del tipo (mae_equipo.es_fijo, que lee ADL SAMPLING).
IF COL_LENGTH('mae_equipo_catalogo', 'es_fijo') IS NULL
    ALTER TABLE mae_equipo_catalogo ADD es_fijo BIT NULL;
GO

-- Valor inicial: los 7 tipos que quedan instalados (lista que usaba ADL ONE); el resto, portátil.
UPDATE mae_equipo_catalogo
SET es_fijo = CASE WHEN UPPER(LTRIM(RTRIM(tipo_equipo))) COLLATE Latin1_General_CI_AI IN
        ('MUESTREADOR AUTOMATICO', 'SONDA CAUDAL', 'SONDA PH/TEMPERATURA', 'BATERIA', 'POWER PACK', 'FILTRO', 'PEDESTAL')
    THEN 1 ELSE 0 END
WHERE es_fijo IS NULL;
GO
