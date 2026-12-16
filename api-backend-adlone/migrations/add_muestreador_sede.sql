-- Migration: add_muestreador_sede
-- Sede de cada muestreador (Técnicos). Si queda NULL, ADL One usa la sede donde el muestreador tiene más equipos a cargo;
-- Gestión de Calidad la asigna a mano cuando no tiene equipos o la calculada no corresponde, y entonces manda la asignada.
-- Valores: sigla de mae_lugaranalisis (PM, VI, AY, PA, CA…). Se usa para saber si un préstamo de equipo es entre sedes.
--
-- Se ejecuta con un usuario que pueda modificar tablas. Se puede ejecutar más de una vez.

IF COL_LENGTH('mae_muestreador', 'sede') IS NULL
    ALTER TABLE mae_muestreador ADD sede VARCHAR(2) NULL;
GO
