-- Competencias: una capacitación iniciada se puede cancelar con una observación obligatoria. El ciclo queda como registro
-- en estado CANCELADA (fecha_cierre y motivo_cierre con quién y por qué) y la competencia puede iniciar un ciclo nuevo.
SET XACT_ABORT ON;

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_mmcc_estado')
    ALTER TABLE mae_muestreador_competencia_ciclo DROP CONSTRAINT CK_mmcc_estado;

ALTER TABLE mae_muestreador_competencia_ciclo WITH CHECK
    ADD CONSTRAINT CK_mmcc_estado CHECK (estado IN ('EN_CAPACITACION', 'AUTORIZADA', 'REPROBADA', 'CANCELADA'));
