-- Migration: add_rhu_contratacion_evaluacion_tp
-- Paso 7 de la ruta de ingreso (Evaluación teórica y/o práctica): qué evaluación se va a hacer en cada proceso.
--
--   evaluacion_tp: 'TEORICA'  → solo las evaluaciones teóricas del cargo (Rhu-31, Rhu-25 o Rhu-26);
--                  'PRACTICA' → solo las prácticas (Rhu-20 y Rhu-42, Rhu-27 o Rhu-24);
--                  'AMBAS'    → todas;
--                  NULL       → todavía no se elige (en el paso 7, «Qué sigue» pide elegirlo antes de llenar).
-- Un cargo que solo tiene evaluación teórica (Jefe de Terreno) no necesita elegir.
--
-- Requiere add_esquema_rhu_contrataciones.sql. Se ejecuta con un usuario que pueda modificar tablas. Se puede ejecutar más de una vez.

IF COL_LENGTH('rhu.contratacion', 'evaluacion_tp') IS NULL
BEGIN
    ALTER TABLE rhu.contratacion ADD evaluacion_tp VARCHAR(10) NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_rhu_contratacion_evaluacion_tp')
BEGIN
    ALTER TABLE rhu.contratacion ADD CONSTRAINT CK_rhu_contratacion_evaluacion_tp
        CHECK (evaluacion_tp IS NULL OR evaluacion_tp IN ('TEORICA', 'PRACTICA', 'AMBAS'));
END
GO
