-- Script: limpiar_auditoria_contrataciones
-- Borra de la auditoría (App_Audit_Log) las filas de Contrataciones que se habían escrito ANTES de dejar de auditar
-- este módulo. Contrataciones ya no escribe auditoría, así que un proceso se puede eliminar sin dejar rastro; estas filas
-- viejas (con el nombre del candidato) son las únicas que quedaron.
--
-- La tabla tiene un disparador que la hace inmutable, por eso hay que deshabilitarlo mientras se borra. Es una acción
-- sensible: ejecútela un administrador, a conciencia, y SOLO para limpiar estos registros de prueba o por derecho de
-- supresión de datos personales. Revise antes qué se va a borrar con el SELECT de abajo.

-- 1) Ver qué filas se borrarían (no borra nada):
-- SELECT * FROM dbo.App_Audit_Log WHERE modulo_nombre = 'Contrataciones';

-- 2) Borrarlas:
DECLARE @trigger SYSNAME = (
    SELECT TOP 1 t.name FROM sys.triggers t
    WHERE t.parent_id = OBJECT_ID('dbo.App_Audit_Log') AND t.is_disabled = 0
);

IF @trigger IS NOT NULL
    EXEC('DISABLE TRIGGER [' + @trigger + '] ON dbo.App_Audit_Log');

DELETE FROM dbo.App_Audit_Log WHERE modulo_nombre = 'Contrataciones';
PRINT CONCAT('Filas de Contrataciones borradas de la auditoría: ', @@ROWCOUNT);

IF @trigger IS NOT NULL
    EXEC('ENABLE TRIGGER [' + @trigger + '] ON dbo.App_Audit_Log');
GO
