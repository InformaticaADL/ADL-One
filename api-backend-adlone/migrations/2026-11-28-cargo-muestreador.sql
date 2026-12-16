-- Cargo de los muestreadores desde el maestro de cargos (mae_cargo), para el timbre de la cadena de custodia.
-- Crea el cargo «Muestreador Medio Ambiente», enlaza mae_muestreador.id_cargo, se lo asigna a las personas y lo deja por defecto para
-- los muestreadores nuevos. Se puede ejecutar más de una vez. Ejecutar completo, antes de desplegar api-app-mam.
-- Deshacer: ALTER TABLE dbo.mae_muestreador DROP CONSTRAINT FK_mae_muestreador_cargo, DF_mae_muestreador_id_cargo; ALTER TABLE dbo.mae_muestreador DROP COLUMN id_cargo;

IF COL_LENGTH('dbo.mae_muestreador', 'id_cargo') IS NULL
    ALTER TABLE dbo.mae_muestreador ADD id_cargo NUMERIC(10, 0) NULL;
GO

SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @id NUMERIC(10, 0) = (SELECT TOP 1 id_cargo FROM dbo.mae_cargo WHERE LTRIM(RTRIM(nombre_cargo)) = 'Muestreador Medio Ambiente' ORDER BY id_cargo);
IF @id IS NULL
BEGIN
    SELECT @id = MAX(id_cargo) + 1 FROM dbo.mae_cargo WITH (UPDLOCK, HOLDLOCK);
    INSERT INTO dbo.mae_cargo (id_cargo, nombre_cargo, lab, mam, obsterreno, cliente)
    VALUES (@id, 'Muestreador Medio Ambiente', 'S', 'S', 'N', 'N');
END

-- Solo personas: no las bases, las sedes ni los registros genéricos
UPDATE dbo.mae_muestreador SET id_cargo = @id
WHERE id_cargo IS NULL
  AND id_muestreador > 0
  AND LTRIM(RTRIM(ISNULL(nombre_muestreador, ''))) <> ''
  AND nombre_muestreador NOT LIKE 'Base %'
  AND nombre_muestreador NOT LIKE 'Sede %'
  AND LTRIM(RTRIM(nombre_muestreador)) NOT IN ('Cliente', 'Por asignar', 'prueba muestreador')
  AND nombre_muestreador NOT LIKE 'Sin supervisi%';

-- Los muestreadores nuevos lo reciben solos
IF OBJECT_ID('dbo.DF_mae_muestreador_id_cargo') IS NULL
BEGIN
    DECLARE @sql NVARCHAR(300) = N'ALTER TABLE dbo.mae_muestreador ADD CONSTRAINT DF_mae_muestreador_id_cargo DEFAULT ' + CAST(@id AS NVARCHAR(12)) + N' FOR id_cargo';
    EXEC (@sql);
END

IF OBJECT_ID('dbo.FK_mae_muestreador_cargo') IS NULL
    ALTER TABLE dbo.mae_muestreador ADD CONSTRAINT FK_mae_muestreador_cargo FOREIGN KEY (id_cargo) REFERENCES dbo.mae_cargo (id_cargo);

COMMIT TRANSACTION;
GO

-- Resultado esperado: 42 personas con «Muestreador Medio Ambiente» y 10 registros sin cargo
SELECT ISNULL(RTRIM(c.nombre_cargo), '(sin cargo)') AS cargo, COUNT(*) AS muestreadores
FROM dbo.mae_muestreador m LEFT JOIN dbo.mae_cargo c ON c.id_cargo = m.id_cargo
GROUP BY RTRIM(c.nombre_cargo);
