import { lazy, Suspense, useEffect } from 'react';
import { MainLayout } from '../components/layout/MainLayout';
import { useNavStore } from '../store/navStore';
import { useAuth } from '../contexts/AuthContext';
import { FichasIngresoPage } from '../features/medio-ambiente/pages/FichasIngresoPage';
import { CalendarioReplicaPage } from '../features/medio-ambiente/pages/CalendarioReplicaPage';
import { FichaDetailView } from '../features/medio-ambiente/pages/FichaDetailView';
import { RemuestreoPage } from '../features/medio-ambiente/pages/RemuestreoPage';
import { HoyEnVivoPage } from '../features/medio-ambiente/pages/HoyEnVivoPage';
import { MuestreosEjecutadosListView } from '../features/medio-ambiente/components/MuestreosEjecutadosListView';
import { ProtectedContent } from '../components/auth/ProtectedContent';

import { RolesPage } from '../features/admin/pages/RolesPage';
import AdminUrsPage from '../features/admin/pages/AdminUrsPage';
import { AdminInfoHub } from '../features/admin/pages/AdminInfoHub';
import { InformaticaHub } from '../features/admin/pages/InformaticaHub';
import { UsersManagementPage } from '../features/admin/pages/UsersManagementPage';
import { AdminMenuWebPage } from '../features/admin/pages/AdminMenuWebPage';
import { MaestrosHub } from '../features/admin/pages/MaestrosHub';
import { AdminMaHub } from '../features/admin/pages/AdminMaHub';
import { AdminEstadisticaHub } from '../features/admin/pages/AdminEstadisticaHub';
import { AdminGcHub } from '../features/admin/pages/AdminGcHub';
import { MuestreadoresPage } from '../features/admin/pages/MuestreadoresPage';
import { EscaneosGlobal } from '../features/admin/components/competencias/EscaneosGlobal';
import { GemUsuariosPage } from '../features/admin/pages/GemUsuariosPage';
import { ContactosCentroPage } from '../features/admin/pages/ContactosCentroPage';

import { RevisionDuplicadosPage } from '../features/admin/pages/RevisionDuplicadosPage';
import { EquiposPage } from '../features/admin/pages/EquiposPage';
import { GcEquiposDashboardPage } from '../features/admin/pages/GcEquiposDashboardPage';
import { GcCalendarioVencimientosPage } from '../features/admin/pages/GcCalendarioVencimientosPage';
import { GcVerificacionTemperaturaPage } from '../features/admin/pages/GcVerificacionTemperaturaPage';
import { GcArchivoFichasPage } from '../features/admin/pages/GcArchivoFichasPage';
import { GcContratacionesPage, GcContratacionesMaPage } from '../features/admin/pages/GcContratacionesPage';
import { areaRutaPorId, esPantallaContrataciones, ID_CONTRATACIONES_MA } from '../features/admin/utils/rutaIngreso';
import { VER_CONTRATACIONES } from '../features/admin/utils/permisosGc';
import { GcNuevoEquipoPage } from '../features/admin/pages/GcNuevoEquipoPage';
import { GcPuestaMarchaPage } from '../features/admin/pages/GcPuestaMarchaPage';
import { GcTraspasosPage } from '../features/admin/pages/GcTraspasosPage';
import { GcVerificacionCaudalPage } from '../features/admin/pages/GcVerificacionCaudalPage';
import { GcRevisionDocumentalPage } from '../features/admin/pages/GcRevisionDocumentalPage';
import { GcDocumentosProtegidosPage } from '../features/admin/pages/GcDocumentosProtegidosPage';
import { GcVerifEquiposPage } from '../features/admin/pages/GcVerifEquiposPage';
import { GcVerifMauPage } from '../features/admin/pages/GcVerifMauPage';
import { GcListaMaterialesPage } from '../features/admin/pages/GcListaMaterialesPage';
import { GcQuejasApelacionesPage } from '../features/admin/pages/GcQuejasApelacionesPage';
import { GcDashboardPage } from '../features/admin/pages/GcDashboardPage';
import { GcQaDashboardPage } from '../features/admin/pages/GcQaDashboardPage';
import { GcListadoQaPage } from '../features/admin/pages/GcListadoQaPage';
import { GcProgramaAuditoriaPage } from '../features/admin/pages/GcProgramaAuditoriaPage';
import { GcAuditoriasPage } from '../features/admin/pages/GcAuditoriasPage';
import { GcAccionesCorrectivasPage } from '../features/admin/pages/GcAccionesCorrectivasPage';
import NewRequestPage from '../features/urs/pages/NewRequestPage';
import UniversalInbox from '../features/urs/components/UniversalInbox';
import { UserNotificationsPage } from '../features/notifications/pages/UserNotificationsPage';
import { ProfilePage } from '../features/auth/pages/ProfilePage';
// El manual (~330 KB de texto) se descarga solo cuando alguien lo abre.
const ManualUsuarioPage = lazy(() => import('../features/manual/ManualUsuarioPage'));
import ChatModule from '../features/chat/ChatModule';
import FacturacionModule from '../features/facturacion/components/FacturacionModule';
import FacturacionSaludModule from '../features/facturacion-salud/components/FacturacionSaludModule';
import { WelcomePage } from './WelcomePage';

import { NotificationsPage } from '../features/admin/pages/NotificationsPage';
import { CorreosAdminPage } from '../features/admin/pages/CorreosAdminPage';
import { BiologiaMolecularPage } from '../features/biologia-molecular/pages/BiologiaMolecularPage';
import { HistoricoBiologiaMolecularPage } from '../features/biologia-molecular/pages/HistoricoBiologiaMolecularPage';
import { TiemposRespuestaPage } from '../features/gerencia-tecnica/pages/TiemposRespuestaPage';
import { EstadisticaResumenPage } from '../features/estadistica/pages/EstadisticaResumenPage';
import { PlanillasSernapescaPage } from '../features/estadistica/pages/PlanillasSernapescaPage';
import { ConfirmacionSifaPage } from '../features/estadistica/pages/ConfirmacionSifaPage';
import { FirmasSernapescaPage } from '../features/estadistica/pages/FirmasSernapescaPage';



const DashboardPage = () => {
    const {
        activeModule,
        activeSubmodule,
        setActiveSubmodule,
        resetNavigation
    } = useNavStore();
    const { user, hasPermission } = useAuth();

    // Helper function to check if user has ANY admin info access
    // RB-08: removido AI_MA_ADMIN_ACCESO
    const hasAdminAccess = () => {
        return hasPermission('AI_ACCESO') ||
            [
                'GEM_ACCESO', 'MA_ACCESO', 'INF_ACCESO', 'NEC_ACCESO',
                'MIC_ACCESO', 'BM_ACCESO', 'CC_ACCESO', 'BAC_ACCESO',
                'SCR_ACCESO', 'DER_ACCESO', 'ATL_ACCESO', 'ID_ACCESO',
                'PVE_ACCESO', 'COM_ACCESO', 'GC_ACCESO', 'ADM_ACCESO',
                'MA_ACCESO', 'MA_A_REPORTES'
            ].some(p => hasPermission(p));
    };

    const ADMIN_SUBMODULES = ['admin-roles', 'admin-users', 'admin-notifications', 'admin-correos', 'admin-urs', 'admin-menu-web', 'admin-maestros', 'admin-revision-duplicados', 'informatica'];
    // Nota: 'admin-equipos-gestion' y 'admin-muestreadores' se verifican con sus propios permisos
    // y NO dependen de los permisos de Admin. Información

    // Security Guard: Reset navigation if user lacks permission for protected areas
    useEffect(() => {
        // Guard para módulo Admin. Información y sus submódulos internos
        const isAdminModule = activeModule === 'admin_informacion';
        const isAdminSubmodule = ADMIN_SUBMODULES.includes(activeSubmodule);
        if ((isAdminModule || isAdminSubmodule) && !hasAdminAccess()) {
            resetNavigation();
        }

        // Guard independiente para Gestión de Equipos (RB-08: removido AI_MA_ADMIN_ACCESO)
        if (activeSubmodule === 'admin-equipos-gestion' &&
            !hasPermission(['MA_A_GEST_EQUIPO', 'GC_ACCESO', 'EQ_CONSULTA_ALCANCE', 'EQ_CONSULTA'])) {
            resetNavigation();
        }

        // Guard independiente para Gestión de Muestreadores (RB-08: removido AI_MA_ADMIN_ACCESO)
        if (activeSubmodule === 'admin-muestreadores' &&
            !hasPermission(['MA_MUESTREADORES', 'GC_ACCESO'])) {
            resetNavigation();
        }

        // Guard independiente para Usuarios GEM (gestión acotada del Jefe Técnico)
        if (activeSubmodule === 'admin-usuarios-gem' && !hasPermission('GEM_USUARIOS')) {
            resetNavigation();
        }
        if (activeSubmodule === 'admin-contactos-centro' && !hasPermission('GEM_USUARIOS')) {
            resetNavigation();
        }
    }, [activeModule, activeSubmodule, user, resetNavigation]);


    // Los ayudantes de dashboard han sido removidos ya que ahora se muestra el WelcomePage por defecto.

    // Las funciones de landing dashboards específicos han sido removidas para mantener el WelcomePage como vista por defecto.

    // Renderizador de contenido dinámico
    const renderContent = () => {
        // --- 1. Submódulos Compartidos (Alta Prioridad) ---
        if (activeSubmodule === 'ma-fichas-ingreso') return <FichasIngresoPage />;
        if (activeSubmodule === 'ma-ficha-detalle') return <FichaDetailView />;
        if (activeSubmodule === 'ma-remuestreo') return <RemuestreoPage />;
        if (activeSubmodule === 'ma-hoy-en-vivo') return (
            <ProtectedContent permission="AI_MA_HOY_EN_VIVO">
                <HoyEnVivoPage />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gem-muestreos-completados') return (
            <ProtectedContent permission={['GEM_ACCESO', 'GEM_REALIZADO']}>
                <MuestreosEjecutadosListView onBackToMenu={() => setActiveSubmodule('')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'ma-calendario-replica') return <CalendarioReplicaPage onBack={() => setActiveSubmodule('medio_ambiente')} />;
        // Estos submódulos son todos de Medio Ambiente dentro de Gestión de Calidad: "volver" lleva al hub
        // de tarjetas de esa subcategoría (gc-hub-mam), no a una pantalla en blanco.
        if (activeSubmodule === 'admin-equipos-gestion') return <EquiposPage onBack={() => setActiveSubmodule('gc-hub-mam')} />;
        if (activeSubmodule === 'gc-dashboard-equipos') return <GcEquiposDashboardPage onBack={() => setActiveSubmodule('gc-hub-mam')} />;
        if (activeSubmodule === 'gc-calendario-vencimientos') return <GcCalendarioVencimientosPage onBack={() => setActiveSubmodule('gc-hub-mam')} />;
        if (activeSubmodule === 'gc-verificacion-temperatura') return (
            <ProtectedContent permission={['GC_VERIF_TEMP', 'GC_VERIF_TEMP_VALIDAR']}>
                <GcVerificacionTemperaturaPage onBack={() => setActiveSubmodule('gc-hub-mam')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-archivo-fichas') return (
            <ProtectedContent permission={['MA_A_GEST_EQUIPO', 'GC_VERIF_TEMP', 'GC_EQUIPOS', 'GC_ACCESO']}>
                <GcArchivoFichasPage onBack={() => setActiveSubmodule('gc-hub-mam')} />
            </ProtectedContent>
        );
        // Contrataciones: la ruta de ingreso y capacitación, general (gc-contrat-general) o de un área (gc-contrat-muestreador, …).
        if (esPantallaContrataciones(activeSubmodule)) return (
            <ProtectedContent permission={VER_CONTRATACIONES}>
                {activeSubmodule === ID_CONTRATACIONES_MA
                    ? <GcContratacionesMaPage onBack={() => setActiveSubmodule('')} />
                    // Un cargo de Medio Ambiente vuelve a su panel; los demás, a la portada.
                    : <GcContratacionesPage key={activeSubmodule} area={areaRutaPorId(activeSubmodule)}
                        onBack={() => setActiveSubmodule(areaRutaPorId(activeSubmodule)?.unidad === 'ma' ? ID_CONTRATACIONES_MA : '')} />}
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-nuevo-equipo') return (
            <ProtectedContent permission="AI_MA_CREAR_EQUIPO">
                <GcNuevoEquipoPage onBack={() => setActiveSubmodule('gc-hub-mam')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-verificacion-caudal') return (
            <ProtectedContent permission={['MA_A_GEST_EQUIPO', 'GC_ACCESO', 'GC_PM_FIRMA_TECNICA', 'GC_PM_FIRMA_CALIDAD']}>
                <GcVerificacionCaudalPage onBack={() => setActiveSubmodule(activeModule === 'medio_ambiente' ? '' : 'gc-hub-mam')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-traspasos') return (
            <ProtectedContent permission={['MA_A_GEST_EQUIPO', 'GC_ACCESO', 'GC_EQUIPOS']}>
                <GcTraspasosPage onBack={() => setActiveSubmodule('gc-hub-mam')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-puesta-marcha') return (
            <ProtectedContent permission={['MA_A_GEST_EQUIPO', 'GC_ACCESO', 'GC_PM_FIRMA_TECNICA', 'GC_PM_FIRMA_CALIDAD']}>
                <GcPuestaMarchaPage onBack={() => setActiveSubmodule(activeModule === 'medio_ambiente' ? '' : 'gc-hub-mam')} />
            </ProtectedContent>
        );
        // Gestión de Calidad Medio Ambiente → verificaciones de terreno: se llenan desde el folio de la planilla OI-FoMa-01.
        if (activeSubmodule === 'gc-verif-equipos-campo') return (
            <ProtectedContent permission={['MA_VERIF_TERRENO', 'GC_ACCESO', 'MA_A_GEST_EQUIPO']}>
                <GcVerifEquiposPage onBack={() => setActiveSubmodule('gc-hub-mam')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-verif-mau') return (
            <ProtectedContent permission={['MA_VERIF_TERRENO', 'GC_ACCESO', 'MA_A_GEST_EQUIPO']}>
                <GcVerifMauPage onBack={() => setActiveSubmodule('gc-hub-mam')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-lista-materiales') return (
            <ProtectedContent permission={['MA_VERIF_TERRENO', 'GC_ACCESO', 'MA_A_GEST_EQUIPO']}>
                <GcListaMaterialesPage onBack={() => setActiveSubmodule('gc-hub-mam')} />
            </ProtectedContent>
        );
        if (activeSubmodule === 'gc-revision-documental') return (
            <ProtectedContent permission={['MA_A_GEST_EQUIPO', 'GC_EQUIPOS', 'GC_ACCESO']}>
                <GcRevisionDocumentalPage onBack={() => setActiveSubmodule('gc-hub-cal')} />
            </ProtectedContent>
        );
        // Destino de cada subcategoría del menú de Gestión de Calidad: una pantalla propia con los
        // submódulos como tarjetas, igual que los demás hubs de Admin. Información.
        if (activeSubmodule === 'gc-hub-mam') return <AdminGcHub seccion="mam" onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;
        if (activeSubmodule === 'gc-hub-tecnicos') return <AdminGcHub seccion="tec" onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;
        if (activeSubmodule === 'gc-hub-cal') return <AdminGcHub seccion="cal" onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;
        // Calidad → Quejas y apelaciones (datos en la base de ADLWeb). El acceso lo valida el backend por rol
        // (Gestión de Calidad e Informática); la página muestra el aviso si el servidor lo rechaza.
        // Calidad → Documentos protegidos: solo se ven. El acceso (área de Gestión de Calidad e Informática) lo valida el backend.
        if (activeSubmodule === 'gc-documentos-protegidos') return <GcDocumentosProtegidosPage onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-dashboard') return <GcDashboardPage onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-quejas' || activeSubmodule === 'gc-quejas-apelaciones') return <GcQuejasApelacionesPage key="queja" tipo="queja" onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-apelaciones') return <GcQuejasApelacionesPage key="apelacion" tipo="apelacion" onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-qa-dashboard') return <GcQaDashboardPage onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-listado-qa') return <GcListadoQaPage onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-programa-auditoria') return <GcProgramaAuditoriaPage onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-auditorias') return <GcAuditoriasPage onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-acciones') return <GcAccionesCorrectivasPage onBack={() => setActiveSubmodule('gc-hub-cal')} />;
        if (activeSubmodule === 'gc-hub-lab') return <AdminGcHub seccion="lab" onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;
        if (activeSubmodule === 'admin-muestreadores') return <MuestreadoresPage onBack={() => setActiveSubmodule(activeModule === 'gestion_calidad' ? 'gc-hub-tecnicos' : '')} />;
        if (activeSubmodule === 'admin-usuarios-gem') return <GemUsuariosPage onBack={() => setActiveSubmodule('')} />;
        if (activeSubmodule === 'admin-contactos-centro') return <ContactosCentroPage onBack={() => setActiveSubmodule('')} />;
if (activeSubmodule === 'urs-new-request') return <NewRequestPage onBack={() => setActiveSubmodule('')} />;

        if (activeSubmodule === 'bm-consulta') {
            if (!hasPermission('BM_ACCESO') && !hasAdminAccess()) return <div className="dashboard-content" style={{ textAlign: 'center', padding: '3rem' }}><h1>🚫 Denegado</h1></div>;
            return <BiologiaMolecularPage onBack={() => setActiveSubmodule('')} />;
        }
        if (activeSubmodule === 'bm-historico') {
            const isFernandoB = (user?.username || '').trim().toUpperCase() === 'FERNANDOB';
            const isInformatica = hasPermission('INF_ACCESO') || (user?.permissions || []).includes('INF_ACCESO');
            if (!isFernandoB && !isInformatica) {
                return (
                    <div className="dashboard-content" style={{ textAlign: 'center', padding: '3rem' }}>
                        <h1>🚫 Acceso Denegado</h1>
                        <p style={{ marginTop: '0.5rem', color: 'var(--sc-muted-foreground)' }}>Esta sección histórica solo puede ser consultada por el usuario FERNANDOB y personal de Informática.</p>
                    </div>
                );
            }
            return <HistoricoBiologiaMolecularPage onBack={() => setActiveSubmodule('')} />;
        }

        if (activeSubmodule === 'gt-tiempos-respuesta') {
            return <TiemposRespuestaPage onBack={() => setActiveSubmodule('')} />;
        }
        if (activeSubmodule === 'est-planillas-sernapesca') {
            if (!hasPermission(['EST_ACCESO', 'AI_ACCESO', 'INF_ACCESO'])) {
                return <div className="dashboard-content" style={{ textAlign: 'center', padding: '3rem' }}><h1>🚫 Denegado</h1></div>;
            }
            return <PlanillasSernapescaPage onBack={() => setActiveSubmodule('')} />;
        }
        if (activeSubmodule === 'est-confirmacion-sifa') {
            if (!hasPermission(['EST_ACCESO', 'AI_ACCESO', 'INF_ACCESO'])) {
                return <div className="dashboard-content" style={{ textAlign: 'center', padding: '3rem' }}><h1>🚫 Denegado</h1></div>;
            }
            return <ConfirmacionSifaPage onBack={() => setActiveSubmodule('')} />;
        }
        if (activeSubmodule === 'est-resumen') {
            if (!hasPermission(['EST_ACCESO', 'AI_ACCESO', 'INF_ACCESO'])) {
                return <div className="dashboard-content" style={{ textAlign: 'center', padding: '3rem' }}><h1>🚫 Denegado</h1></div>;
            }
            return <EstadisticaResumenPage onBack={() => setActiveSubmodule('')} />;
        }

        // --- 2. Lógica Específica del Módulo de Administración ---
        if (activeModule === 'admin_informacion') {
            if (!hasAdminAccess()) return <div className="dashboard-content" style={{ textAlign: 'center', padding: '3rem' }}><h1>🚫 Denegado</h1></div>;

            if (activeSubmodule === 'informatica') return <InformaticaHub onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;
            if (['admin-roles', 'admin-users', 'admin-notifications', 'admin-correos', 'admin-urs', 'admin-menu-web', 'admin-maestros', 'admin-revision-duplicados'].includes(activeSubmodule)) {
                if (activeSubmodule === 'admin-roles') return <RolesPage onBack={() => setActiveSubmodule('informatica')} />;
                if (activeSubmodule === 'admin-users') return <UsersManagementPage onBack={() => setActiveSubmodule('informatica')} />;
                if (activeSubmodule === 'admin-notifications') return <NotificationsPage onBack={() => setActiveSubmodule('informatica')} />;
                if (activeSubmodule === 'admin-correos') return <CorreosAdminPage onBack={() => setActiveSubmodule('informatica')} />;
                if (activeSubmodule === 'admin-urs') return <AdminUrsPage onBack={() => setActiveSubmodule('informatica')} />;
                if (activeSubmodule === 'admin-menu-web') return <AdminMenuWebPage onBack={() => setActiveSubmodule('informatica')} />;
                if (activeSubmodule === 'admin-maestros') return <MaestrosHub onBack={() => setActiveSubmodule('informatica')} />;
                if (activeSubmodule === 'admin-revision-duplicados') return <RevisionDuplicadosPage onBack={() => setActiveSubmodule('informatica')} />;
            }

            if (activeSubmodule === 'medio_ambiente') return <AdminMaHub onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;
            if (activeSubmodule === 'estadistica') return <AdminEstadisticaHub onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;
            if (activeSubmodule === 'admin-estadistica-firmas') return <FirmasSernapescaPage onBack={() => setActiveSubmodule('estadistica')} />;
            if (activeSubmodule === 'gestion_calidad') return <AdminGcHub seccion="mam" onNavigate={(v) => setActiveSubmodule(v)} onBack={() => setActiveSubmodule('')} />;

            // RESTAURADO: Si estamos en Admin Info pero sin submódulo específico, mostrar el Hub original con las opciones
            return <AdminInfoHub onNavigate={(id) => setActiveSubmodule(id)} />;
        }

        // Facturación ahora vive en el sidebar principal como grupo desplegable
        // (ver sidebarModules.ts) en vez de tener su propio sub-sidebar interno:
        // el módulo debe renderizarse SIEMPRE, tenga o no submódulo elegido
        // (FacturacionModule decide qué pestaña mostrar según activeSubmodule).
        if (activeModule === 'facturacion') return <FacturacionModule />;
        if (activeModule === 'facturacion_salud' || (activeSubmodule && activeSubmodule.startsWith('fs-'))) {
            return <FacturacionSaludModule />;
        }

        // --- 3. Lógica de Aterrizaje (Logo de ADL One o Fallbacks) ---
        if (!activeSubmodule) {
            // Módulos que SI tienen su propia vista de aterrizaje directa (Stand-alone)
            if (activeModule === 'solicitudes') return <UniversalInbox />;
            if (activeModule === 'notificaciones') return <UserNotificationsPage />;
            if (activeModule === 'chat') return <ChatModule />;
            if (activeModule === 'perfil') return <ProfilePage />;
            if (activeModule === 'manual') return (
                <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Cargando el manual…</p>}>
                    <ManualUsuarioPage />
                </Suspense>
            );

            // Para todo lo demás (Medio Ambiente, Calidad, Inicio, etc.), mostrar el WelcomePage
            return <WelcomePage />;
        }

        // Fallback final
        return <AdminInfoHub onNavigate={(id) => setActiveSubmodule(id)} />;
    };

    return (
        <MainLayout>
            {renderContent()}
            {/* Lecturas de PDF escaneado de competencias en segundo plano: se ven en cualquier sección. */}
            <EscaneosGlobal />
        </MainLayout>
    );
};

export default DashboardPage;
