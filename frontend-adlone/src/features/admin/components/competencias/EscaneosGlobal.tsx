import React from 'react';
import { useAuth } from '../../../../contexts/AuthContext';
import { useNavStore } from '../../../../store/navStore';
import { EscaneosSegundoPlano } from './EscaneosSegundoPlano';
import { pedirAbrirEscaneo, useVentanaCompetenciasAbierta } from './escaneosEnCurso';

// Aviso flotante de las lecturas de PDF escaneado en segundo plano, en todas las secciones de ADL One. «Ver» / «Revisar»
// lleva a Muestreadores y abre las competencias de esa persona con la carga a la vista.
export const EscaneosGlobal: React.FC = () => {
    const { hasPermission } = useAuth();
    const { setActiveModule, setActiveSubmodule } = useNavStore();
    const ventanaAbierta = useVentanaCompetenciasAbierta();

    return (
        <EscaneosSegundoPlano
            activo={hasPermission('MU_COMPETENCIAS')}
            oculto={ventanaAbierta}
            onAbrir={(c) => {
                pedirAbrirEscaneo({ id_muestreador: c.id_muestreador, nombre_muestreador: c.nombre_muestreador });
                setActiveModule('gestion_calidad');
                setActiveSubmodule('admin-muestreadores');
            }}
        />
    );
};

export default EscaneosGlobal;
