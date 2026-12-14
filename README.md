# ADL One — Sistema de Gestión Empresarial

Sistema empresarial profesional desarrollado con arquitectura moderna y escalable para ADL Diagnostic Chile SpA.

---

## 🏗️ Arquitectura del Proyecto

### Backend — Node.js + Express + SQL Server

```
api-backend-adlone/
├── src/
│   ├── config/              # Configuración de base de datos y servicios
│   ├── controllers/         # Manejadores de peticiones HTTP
│   │   ├── health.controller.js
│   │   ├── ficha.controller.js
│   │   ├── bulk-ficha.controller.js
│   │   ├── rutas-planificadas.controller.js
│   │   ├── admin.controller.js
│   │   ├── solicitud.controller.js
│   │   ├── catalogos.controller.js
│   │   ├── menu.controller.js
│   │   └── auth.controller.js
│   ├── services/            # Lógica de negocio
│   │   ├── ficha.service.js
│   │   ├── bulk-ficha.service.js
│   │   ├── admin.service.js
│   │   ├── notification.service.js
│   │   ├── uns.service.js
│   │   ├── urs.service.js
│   │   ├── menu.service.js
│   │   ├── kpi-analyst.service.js
│   │   └── auth.service.js
│   ├── routes/              # Definición de endpoints de la API
│   ├── middlewares/         # Auth, validación, errores, logging
│   ├── utils/               # Funciones de ayuda (logger, response)
│   └── server.js            # Punto de entrada de la aplicación
├── logs/                    # Logs de la aplicación (auto-generados)
├── .env                     # Variables de entorno
└── package.json
```

### Frontend — React + TypeScript + Mantine UI

```
frontend-adlone/
├── src/
│   ├── components/          # Componentes reutilizables
│   ├── contexts/            # AuthContext, ThemeContext
│   ├── pages/               # Vistas principales por módulo
│   ├── services/            # Capa de comunicación con la API
│   ├── stores/              # State management con Zustand
│   └── App.tsx              # Punto de entrada del frontend
└── package.json
```

---

## 🚀 Tecnologías Utilizadas

### Backend
| Tecnología | Propósito |
|---|---|
| **Node.js** | Runtime de JavaScript |
| **Express** | Framework web RESTful |
| **SQL Server (mssql)** | Base de datos principal |
| **Winston** | Sistema de logging profesional |
| **JWT (jsonwebtoken)** | Autenticación stateless |
| **Joi** | Validación de esquemas |
| **Bcrypt** | Encriptación de contraseñas |
| **Nodemailer** | Envío de correos (SMTP) |
| **Socket.io** | Comunicación en tiempo real |
| **Helmet / CORS** | Seguridad HTTP |

### Frontend
| Tecnología | Propósito |
|---|---|
| **React 18** | Biblioteca de UI |
| **TypeScript** | Tipado estático |
| **Vite** | Build tool y dev server |
| **Mantine UI v7** | Componentes y sistema de temas |
| **Zustand** | State management ligero y persistente |
| **Leaflet / React-Leaflet** | Mapas interactivos para planificación de rutas |
| **Recharts** | Visualización de datos y dashboards |
| **Vanilla CSS** | Estilos modernos con glassmorphism y animaciones |

---

## 🎯 Características del Sistema

### Backend
✅ **Arquitectura en Capas** — Controllers → Services → BD + Middlewares  
✅ **Motor de Notificaciones Universal (UNS)** — Email + Web + Socket.io  
✅ **Autenticación y Autorización RBAC** — JWT + permisos granulares  
✅ **Auditoría Completa** — Registro de IP, usuario y cambios por acción  
✅ **Menús Dinámicos** — Navegación definida por backend según permisos  

### Frontend
✅ **Arquitectura Modular** — Componentes organizados por features  
✅ **Diseño Premium** — Mobile First, glassmorphism, micro-animaciones  
✅ **Dashboard Inteligente** — KPIs, gráficos Recharts, análisis automático  
✅ **Chat en Tiempo Real** — Mensajería directa y grupal vía Socket.io  

---

## 📋 Historial de Versiones

### 1. Sistema de Autenticación (Enero 2026) 🔐
- **Login Page**: Interfaz moderna con validación en tiempo real.
- **AuthContext**: Manejo de sesión global persistente en cliente.
- **Auditoría**: Todas las acciones registran el ID real del usuario en la base de datos.

### 2. Flujo de Trabajo Área Técnica (Enero 2026) 🧪
- Vista de detalle ReadOnly para fichas comerciales.
- Botones de **Aceptar** y **Rechazar** integrados con procedimientos almacenados.
- Actualización de estados (`id_validaciontecnica`) y registro de observaciones.

### 3. Notificaciones por Correo (Enero 2026) 📧
- Motor Nodemailer con transporte SMTP seguro (SSL/TLS).
- Listas de distribución configurables por entorno (`.env`).
- Capacidad de redirigir todos los correos a cuenta de desarrollador en modo DEV.

### 4. Corrección de Errores y Estabilidad (Enero 2026) 🛠️
- Manejo de errores en carga de datos asíncronos.
- Restauración de variables de estado críticas en formularios complejos.
- Corrección de discrepancias en nombres de columnas de la BD.

### 5. Módulo de Planificación y Asignación (Enero 2026) 🗓️
- Visualización integral de fichas, estados, fechas y responsables.
- Asignación masiva e individual de muestreadores (Instalación/Retiro).
- Lógica de guardado UPSERT con prevención de duplicados.
- Integridad de datos en procedimientos almacenados de coordinación.

### 6. Estandarización de Filtros Avanzados (Enero 2026) 🔍
- Componente `SearchableSelect` reutilizable con autocompletado dinámico.
- Botón "Limpiar Todo" global y limpieza individual por filtro (X).
- Ordenamiento inteligente por urgencia en módulo de Asignación.

### 6.8 Refactorización Módulo Medio Ambiente (Mayo 2026) 🗺️
- Simplificación de Fichas de Ingreso (removidas tarjetas y dependencias innecesarias de "Empresas de Servicio").
- Campo de "Referencia Google Maps" modificado como opcional en Fichas. Si no se ingresa, la ficha se excluye de generación de rutas.
- Actualización de importaciones dinámicas para componentes ligeros.

### 7. Mejoras de UI/UX y Responsividad Móvil (Enero 2026) 📱
- Eliminación de flickers con estados de carga full-screen.
- Layouts adaptables en vistas de detalle para móviles y tablets.
- Fix de fondo morado persistente en `App.css`.
- Tablas compactas tipo "Tarjeta" en pantallas pequeñas.

### 8. Modo de Edición Comercial y Línea de Tiempo (Enero 2026) 🆕
- **Edición Comercial**: Soporte completo de edición en "Antecedentes" y "Análisis" con Soft Delete y auditoría (`EDICION_COMERCIAL`).
- **Línea de Tiempo de Observaciones**: Componente `ObservationTimeline.tsx` que traza el ciclo de vida completo de una ficha.
- Optimización de rendimiento con `useMemo` y `React.memo`.

### 9. Estandarización de UI y Refactorización (Febrero 2026) 🎨
- Sistema unificado de colores de estado: Morado, Ámbar, Azul, Verde.
- Formato Title Case en todos los estados.
- Anchos de columna fijos (`table-layout: fixed`) para evitar saltos de layout.

### 10. Flujo de Trabajo e Integridad de Datos (Febrero 2026) 🔄
- **Sistema de Alertas en Cascada**: Bloqueo contextual de acciones según estado del flujo en las áreas Técnica, Coordinación y Comercial.
- **Gestión de Frecuencia Correlativo**: Generación automática con formato `{id_ficha}-{frecuencia}-{estado}-{id_agenda}`, reactivación inteligente al aumentar frecuencia y anulación suave al reducirla.
- **Corrección de Carga de Análisis**: Migración a `LEFT JOIN` en SP para cargar análisis correctamente.
- Estabilidad de ancho de columnas y reinicio inteligente de paginación.

### 11. Mejoras en Notificaciones y Diseño de Email (Febrero 2026) 📧
- Plantillas HTML dinámicas con logo corporativo (compatible con Outlook).
- `FICHA_ASIGNADA`: Desglose completo de servicios asignados con fechas y muestreadores.
- Corrección de desfase de zona horaria (-1 día) mediante uso estricto de UTC.
- Atribución correcta del usuario asignador con lógica en cascada.

### 12. Mejoras en Login y Gestión de Sesión (Febrero 2026) 🔐
- **Recuérdame**: Persistencia de credenciales en `localStorage` por 30 días.
- **Seguridad**: Migración a `sessionStorage` como almacenamiento por defecto para tokens JWT.
- **Modal de Contraseña Olvidada**: Con información de contacto de informática.
- **Reset de Navegación en Logout**: Previene que el siguiente usuario herede la sesión anterior.
- **Guards de Permisos RBAC**: Validación granular por permiso (`MA_ADMIN_ACCESO`).

### 13. Módulo de Gestión de Equipos y Solicitudes (Febrero 2026) 🏗️
- Gestión centralizada de solicitudes: **ALTA**, **TRASPASO** y **BAJA**.
- Flujo de aprobación administrativa con diálogos de confirmación.
- Sistema de **Snapshots** automáticos en `mae_equipo_historial` para auditoría.
- Generación automática de Siglas y Correlativos por Tipo de Equipo y Sede.

### 14. Seguridad y Smart Fill (Febrero 2026) 🔒
- **Interceptor Axios 401**: Gestión global de sesiones expiradas.
- **Auto-completado Inteligente**: Al crear o aprobar un equipo, auto-puebla campos técnicos desde el catálogo maestro.

### 15. Notificaciones Proactivas y Gestión Integrada (Febrero 2026) 🔔
- El `EquipoForm` integra sección de Solicitudes Pendientes para aprobar/rechazar sin salir de la ficha.
- **Centro de Notificaciones**: Redirección por rol y persistencia del resultado de solicitudes.
- Iconos de alerta `⚠️` para trámites en curso y prevención de ediciones conflictivas.

### 16. Mejoras de UI/UX y Headers Responsivos (Febrero 2026) 🎨📱
- Implementación de cabeceras responsivas (`PageHeader`) con navegación por migas de pan (breadcrumbs).
- Alineación de tarjetas y badges en Hubs administrativos (`AdminMaHub`, `AdminGcHub`, `EquiposHub`).
- Badges de "pendientes" inteligentes por rol (Técnica vs. Calidad).

### 17. Permisos Granulares y Seguridad de Reportes (Febrero 2026) 🔐📊
- Nuevos permisos: `MA_A_REPORTES_DETALLE` y `MA_A_REPORTES_REVISION`.
- Corrección de visibilidad global: usuarios con permisos de reportes omiten el filtro por sección.

### 18. Diferenciación de Eventos en Calendario (Marzo 2026) 📅🔀
- Eventos separados de **Instalación** (`INICIO`) y **Retiro** (`RETIRO`) con colores e indicadores distintos.
- El modal muestra el muestreador correcto según el tipo de evento seleccionado.

### 19. Actualización de Filtros y Fuentes de Datos del Calendario (Marzo 2026) 🔍📊
- Empresa: datos desde `sc_empresa`; Muestreadores: solo activos desde `mae_muestreador`.
- **Fix**: Migración de `INNER JOIN` a `LEFT JOIN` en SP `MAM_FichaComercial_ConsultaCoordinador` para mostrar fichas sin agenda asignada.

### 20. Flujo de Cancelación de Muestreos (Marzo 2026) ❌📋
- Cancelación con motivo desde el modal del evento en calendario.
- Visualización de estado cancelado con motivo registrado.
- Bloqueo de acciones en eventos cancelados o con `id_validaciontecnica = 7`.

### 21. Equipos Duales por Muestreador y Versionamiento (Marzo 2026) 🔧📦
- Registro de equipos tanto del muestreador de instalación como del de retiro.
- Nueva columna `version` en `App_Ma_Equipos_MUESTREOS`.
- **Prompt de Versión en Reagendamiento**: Diálogo para mantener versión original o actualizar al maestro.

### 22. Ordenamiento de Servicios en Notificaciones (Marzo 2026) 📧🔢
- **Fix**: Los servicios asignados ahora se listan en orden numérico (1, 2, 3…) en lugar de lexicográfico.

### 23. Gestión de Muestreadores — Habilitación y Validación (Marzo 2026) 👤✅
- **Botón Habilitar**: Para muestreadores inactivos, con modal de confirmación.
- **Validación de Duplicados**: Al crear un muestreador, verifica nombre y correo existentes.
- Endpoints: `PUT /api/admin/muestreadores/:id/enable` y `GET /api/admin/muestreadores/check-duplicate`.

### 24. Gestión de Solicitudes y Resolución de Identidades (Marzo 2026) 📝👤
- Columna CÓDIGO/NOMBRE con código real de equipo, eliminando fallbacks `N/A`.
- **Estrategia de Resolución en Cascada**: Precarga de usuarios y muestreadores, mapeo de IDs y alias para mostrar nombres reales.
- Fix de modales dobles y pantalla en blanco por tag React mal cerrado.

### 25. Refinamiento de Notificaciones y Metadatos (Marzo 2026) 📧✨
- **Enriquecimiento de Metadatos SQL**: Inclusión de `{CLIENTE}`, `{PLANTA}`, `{CONTACTO_EMPRESA}`, `{CORREO_CONTACTO}`, `{MONITOREO}`, `{OBJETIVO}`.
- **Filtrado Inteligente de Servicios en Reprogramación**: Solo muestra servicios con cambios reales, con comparativa visual ~~Antiguo~~ ➔ **Nuevo**.
- Prevención de correos vacíos si no hay cambios detectados.

### 26. Resolución de Errores Críticos de Backend (Marzo 2026) 🛠️🔒
- **Fix Error 500 (batch-agenda)**: Corrección de nombres de tablas y columnas incorrectas.
- Propagación correcta de `correo_empresa` y datos de contacto hacia el servicio de notificaciones.

### 27. Finalización de Módulo de Fichas y Planificación (Marzo 2026) 🛠️📋
- Diferenciación de Cliente (a facturar) vs. Empresa de Servicio.
- Actualización del catálogo de Instrumento Ambiental con nuevas opciones normativas.
- Validaciones de integridad: al menos 1 servicio y 1 normativa por ficha.
- Selección de laboratorio por parámetro individual.
- Control de visibilidad de valores en UF (solo Área Comercial).
- Corrección del cálculo de Fechas Recomendadas y sincronización de Fecha Retiro.

### 28. Dashboards Especializados y Analítica Avanzada (Marzo 2026) 📊📈
- Dashboards dedicados para **Gestión Operativa**, **Servicios y Clientes** y **Logística y Centros**.
- Gráficos Recharts: Radar, Treemap, Composed Charts.
- Filtros dinámicos con drill-down temporal y geográfico.

### 29. Refuerzo de Auditoría Global (Marzo 2026) 🛡️🔍
- Captura automática de `ip_address`, `trace_id` y `metadatos_extra` en `App_Audit_Log`.
- Middleware de contexto global que propaga la identidad del usuario a todas las capas del servicio.

### 30. Validación Estricta y Auto-Completado de Equipos (Marzo 2026) 📋⚡
- Campos de nombre de equipo, parámetros y unidades funcionan como selectores (sin texto libre).
- Al elegir un equipo, se auto-pueblan "Qué Mide" y "Unidad de Medida" desde el catálogo maestro.

### 31. Módulo de Administración de Información y Exportador de Datos (Marzo 2026) 📊
- `AdminInfoHub.tsx`: Exportación de tablas maestras, fichas, solicitudes y equipos a Excel (`.xlsx`).
- Generación de reportes personalizada por área de negocio.
- Acceso restringido por permiso `AI_MA_ADMIN_ACCESO`.

### 32. Rediseño Minimalista del Catálogo Maestro (Marzo 2026) ✨🛠️
- Refactorización de `EquipoCatalogoView.tsx` con clases CSS `catalog-*-refined`.
- Scroll automático tras 6 elementos en la tabla principal.
- Columna **Sigla** visible en la lista de catálogo.
- Formularios en cuadrículas de 2 columnas con micro-animaciones (fadeIn).

### 33. Motor de Notificaciones Universal (UNS) (Marzo 2026) 🔔🔄
- Servicio unificado para alertas en tiempo real (Socket.io) y correos (Nodemailer).
- **Priorización de Reglas**: Usuario > Rol > Aplicación.
- Sincronización total entre el Hub administrativo y la tabla `mae_notificacion_regla`.
- **Toast Shield**: Escudo de 5 segundos durante el arranque para evitar notificaciones fantasmas.
- Diseño corporativo de correos con compatibilidad total para Outlook y móviles.

### 34. Resiliencia, Seguridad y Centro de Ayuda (Marzo 2026) 🛡️✨
- **Gestión Avanzada de Contraseñas**: Indicador de fortaleza en tiempo real, validación de coincidencia instantánea.
- **Landing Page Unificada**: Al seleccionar un módulo, muestra la WelcomePage con avisos relevantes.
- **ErrorBoundary Global** en `App.tsx` con ErrorPage de glassmorphism.
- **HelpCenter Modal**: Acceso a soporte vía WhatsApp y Email, con FAQ de acordeones.

### 35. Personalización y Perfil de Usuario (Marzo 2026) 👤✨
- Página "Mi Perfil" con encabezado de degradado dinámico adaptado al tema visual.
- Información dividida en tarjetas: "Información Personal" y "Seguridad y Rol".
- Panel de preferencias con atajos de configuración integrados.

### 36. Módulo de Chat General en Tiempo Real (Marzo 2026) 💬⚡
- Chats directos (uno a uno) y grupos de trabajo con múltiples integrantes.
- Motor Socket.io con entrega inmediata de mensajes y avisos de "escribiendo...".

### 37. Accesibilidad y Usabilidad Móvil (Marzo 2026) 📱🚀
- Filas cliqueables en tablas de gestión de roles para móviles.
- Clase `.mobile-hide` para ocultar elementos no críticos en pantallas pequeñas.

### 38. Fidelidad y Estandarización de Notificaciones URS (Abril 2026) 🔔📧
- Resolución de identidad real del técnico solicitante (elimina el genérico "Sistema").
- **Remapeo Automático**: Solicitudes Tipo 13 (General) se reclasifican automáticamente a Tipo 14 (Equipo) o Tipo 15 (Servicio/Ficha).
- Correlativos de negocio en notificaciones (ej. `123-1-Pendiente-1835`) en lugar de IDs internos.
- Actualización masiva de 7 plantillas URS al diseño corporativo premium.

### 39. Optimización de Flujos, Identidad y Experiencia Visual (Abril 2026) 🚀🎨
- **Resolución de Identidad Móvil (URS)**: Cruce de `id_tecnico` con tabla de usuarios para identificar nombres reales.
- **Auto-Jump por Rol**: Redirección automática al área de trabajo al acceder a Fichas de Ingreso con acceso único.
- **ConfirmModal** con colores verdes e iconos de éxito para aprobaciones técnicas.
- Corrección de desbordes en el Sidebar para nombres/correos largos.

### 40. Consolidación del Módulo Medio Ambiente y Menús Dinámicos (Abril 2026) 🚀📋
- **Explorador de Fichas Universal** (`FichasExploradorView.tsx`): Unifica las vistas de Comercial, Técnica y Coordinación.
- **Sistema de Menús Dinámicos**: Motor en `menu.service.js` que entrega navegación según permisos del usuario.
- **Refactorización de Sidebar**: Consume el API de menús para cambios de navegación sin despliegues.

### 41. Planificación de Evolución del Ecosistema (Abril 2026) 🏗️🚀
- Definición de la nueva arquitectura: **Monolito Modular** con NestJS y PostgreSQL.
- Motor de **Backend-Driven UI** basado en JSON Schema.
- Esquema "Zero" de base de datos con integridad referencial estricta y soporte JSONB.

### 42. Refinamiento del Planificador de Rutas (Abril 2026) 🗺️🚗
- **Selección Precisa de Correlativos**: Selector desplegable para elegir exactamente qué servicio se asocia a la ruta.
- **Smart Zoom**: Auto-ajuste del mapa con zoom máximo 15 para grupos y 16 para marcadores individuales.
- **Fix SQL Server**: Validación `getFullYear() > 1900` para discriminar fechas dummy `1900-01-01`.
- Refactorización de estado para evitar duplicación de Toasts en React Strict Mode.

### 43. Dashboard Inteligente y Analítica de KPIs (Abril 2026) 📊🚀
- `KpiAnalystDashboardView.tsx`: Centraliza métricas de rendimiento operativo.
- Algoritmos de detección automática de riesgos y alertas operativas.
- Insights estratégicos: narrativas automáticas basadas en la data.
- Visualización con tendencias temporales y distribución por clientes.

### 44. Planificador de Rutas y Logística Geográfica (Abril 2026) 🗺️🚗
- `RouteMapPlannerView.tsx`: Mapa interactivo Leaflet para agrupar servicios en rutas lógicas.
- `RutasListView.tsx`: Seguimiento de rutas planificadas, vehículos y estados.
- Backend `rutas-planificadas.service.js` para persistencia de datos geográficos.
- Scripts SQL de creación de tablas de rutas.

### 45. Sistema de Carga Masiva — Bulk Ficha Creator (Abril 2026) 📑⚡
- `BulkFichaCreator.tsx`: Ingreso de múltiples servicios en un solo flujo.
- `BulkReviewGrid.tsx`: Validación exhaustiva antes del guardado definitivo.
- Motor `bulk-ficha.service.js` con parsing de PDFs (`pdf-parse`) y archivos Excel.

### 46. Gestión de Maestros de Empresas de Servicio (Abril 2026) 🏢🛠️
- `EmpresaServicioFormView.tsx`: Gestión centralizada de empresas prestadoras de muestreo.
- Filtrado por estados para mostrar solo proveedores activos.
- Sincronización de datos de contacto y correos electrónicos de proveedores.

### 47. Estabilización de Carga Masiva y Navegación (Mayo 2026) 🛠️🚀
- Soporte de archivos Excel junto a PDF en el módulo de carga masiva.
- **Fix Bug Sidebar**: Corrección del bug que eliminaba permisos al navegar al inicio.
- **Fix Batch-Agenda 400**: Ajuste del schema Joi para manejar correctamente las asignaciones masivas.

### 48. Mejoras en Chat Interno y Plantillas de Correo (Mayo 2026) 💬📧
- **Fix ChatSidebar**: Exclusión del usuario autenticado de los resultados de búsqueda de contactos.
- Estandarización visual de correos de aprobación/rechazo de fichas.
- Incorporación del campo **Hora** en notificaciones de fichas para mayor trazabilidad.

### 49. Correcciones Críticas de Permisos y Seguridad (Mayo 2026) 🔐🛡️
- **Fix 400 GET `/api/admin/muestreadores`**: Schema Joi actualizado para aceptar `ACTIVOS`, `INACTIVOS` y `TODOS`.
- **SQL Directo en Muestreadores**: Reemplazo del SP por consulta directa con mapeo correcto de estados.
- **Permisos Alternativos**: Ruta acepta `MA_MUESTREADORES` OR `MA_A_GEST_EQUIPO`.
- **Fix Crítico — Logout por 403**: El interceptor Axios ahora solo hace logout en errores **401**; los 403 se propagan sin cerrar la sesión.
- **Desacoplamiento de Guards**: `admin-equipos-gestion` y `admin-muestreadores` fuera del guard general, con verificaciones independientes.
- **Fix idValue = 0**: Validación corregida de `!idValue` a `=== undefined || === null` en `catalogos.controller.js`.

### 50. Efectos Visuales — Glassmorphism en Dashboard (Mayo 2026) 🎨🔒
- Overlay de privacidad con `backdrop-filter: grayscale(100%) blur(2px)` en tarjetas inactivas.
- Bloqueo de interacciones con `pointer-events: none` en secciones en desarrollo.
- Preservación de la imagen principal en color dentro del overlay.

### 51. Refinamiento en Asignación de Rutas (Mayo 2026) 🗺️🚫
- Validación estricta de correlativos antes de guardar la ruta.
- Bloqueo y ocultamiento de fichas en estado `AGENDADO` o `en_ruta` para prevenir duplicidad.
- **Fix SQL**: Evaluación del estado de ruta por exclusión lógica (`NOT IN ('COMPLETADA', 'CANCELADA', 'ANULADA')`).

### 52. Georeferenciación, RBAC Estricto y UI Premium (Mayo 2026) ✨🚀
- **Fix Error 500 en Rutas**: `LEFT JOIN` a `mae_centro` para obtener coordenadas reales.
- **Algoritmo de Extracción Tri-Fase**: Parsing de Google Maps, goo.gl y fallback a columnas legadas.
- **Migración a RBAC Estricto**: Permiso atómico `GEM_REALIZADO` reemplaza validación por nombre de rol.
- **Loader Inteligente para KPIs**: Pantalla de transición con `Loader` de Mantine tipo bars.
- **Menús Animados**: Reemplazo de Framer Motion por animaciones CSS para evitar pantalla en blanco.
- Expansión del catálogo de Maestros con nuevas entidades: "Orígenes", "Tipos de Instalación", "Medio".

### 53. Sincronización de Equipo y Módulo de Ejecución de Rutas (Mayo 2026) 🤝🚀
- Implementación generalizada de `PageHeader` y breadcrumbs en todo el módulo de Medio Ambiente.
- **Módulo `rutas-ejecuciones`**: Gestión del ciclo de vida y estados de servicios en terreno.
- **KPI Analyst — Fix de CPU**: Cálculos asíncronos con `setImmediate` para evitar bloqueo del Event Loop.
- Protección de rutas previamente desprotegidas (subidas de archivos, catálogos).
- Actualización atómica de rutas planificadas con endpoint `PUT /:id` dentro de una transacción.

### 54. Estética Global Premium y Alertas de Equipos (Mayo 2026) 🎨📋
- Fondo blanco puro (`#ffffff`) en `App.css`, `index.css` y `MainLayout.tsx`.
- **Alertas Accionables en Equipos por Vencer**: Botón de acción que aplica filtros automáticos.
- **Ordenamiento Priorizado**: Equipos con solicitudes pendientes y próximos a vencer al tope de la tabla.

### 55. Empresas de Servicio, Filtros Adaptativos y Catálogos (Mayo 2026) 🏢🔍
- `EmpresaServicioFormView.tsx` con scroll inteligente tras 11 registros.
- **Tipos de Muestra** (`mae_tipomuestra`): Campos `modo_ingreso`, `aplicado_a`, `nombre_sernapesca`, `metodologia`, `realiza_screening`, `guia`.
- **Sistema de Filtros Adaptativos** en `MaestroDataManager.tsx`: Selectores automáticos por clave foránea, con filtros por Cliente, Empresa, Cargo, Componente y Lugar de Análisis.

### 56. Corrección de Numeración de Servicios y Estilo de Bloques (Mayo 2026) 📧✏️
- **Fix numeración doble**: Los servicios en correos de `FICHA_MUESTREO_REAGENDADO_REASIGNADO` ya no muestran el número duplicado (ej. `36 36`), sino solo uno.
- **Estilo compacto del bloque de metadata**: Las filas de "Modificado por", "Fecha" y "Hora" ahora usan `padding:4px` y `line-height:1.2` igualando el estilo de todos los demás templates.
- Aplicado a todos los templates: Cancelado, Reasignado, Reagendado y Reagendado+Reasignado.

### 57. Motor de Observaciones y Limpieza de Datos en Correos (Mayo 2026) 🧹📧
- **Fix Observaciones en Reasignado**: El bloque "Observaciones" ahora solo aparece cuando hay texto real ingresado por el usuario; la `glosa` comercial del servicio ya no se filtra como observación.
- **Fix Usuario en Correo Cancelado**: El campo "Cancelado por" resuelve correctamente el nombre del usuario real que realizó la acción.
- **Corrección de Correo Reagendado**: El correo de reagendado ahora se envía correctamente (fix del pipeline de contexto enriquecido).

### 58. Auto-Cálculo de Fecha de Retiro y Display Inteligente (Mayo 2026) 📅🔧
- **Auto-cálculo automático**: Al cambiar solo la Fecha de Instalación, el sistema calcula automáticamente la nueva Fecha de Retiro manteniendo el mismo intervalo de días del registro histórico.
  - Ej.: instalación cambia del 21 al 22 → retiro pasa del 22 al 23 automáticamente.
  - Si la fecha de retiro histórica era inválida (`1900-01-01`), el auto-cálculo se omite.
- **Ocultamiento de fechas inválidas**: Las filas "📅 Fecha Retiro" y "📤 Muestreador Ret." ya no se muestran si el valor es `null`, vacío o la fecha dummy de SQL Server.

### 59. Armonización Visual de Bloques de Metadata en Correos (Mayo 2026) 🎨📧
- **Filas vacías eliminadas en runtime**: Post-render en `notification.service.js` elimina filas `<tr>` donde la celda de valor queda vacía después del reemplazo de placeholders (ej. "Empresa Servicio:" sin valor).
- **Fix estructural de tabla** (`FICHA_ASIGNADA`): Migración de `padding`/`background-color`/`border-radius` desde el elemento `<table>` (no soportado en Outlook) hacia un `<td>` wrapper externo — exactamente la misma estructura correcta del template Cancelado.
- **Normalización global de padding**: Todas las filas de detail tables usan `padding:3px`, `line-height:1.2` y `vertical-align:middle` para un aspecto compacto y armonioso.
- **Fix `border-collapse`**: Cambio de `separate` → `collapse` en todas las tablas internas, eliminando el espacio implícito entre filas.
- **`{COLOR_PRINCIPAL}` resuelto en runtime**: Cualquier placeholder de color residual se reemplaza por `#0062a8` durante el render.
- **Actualización masiva en BD**: 73 templates actualizados con el nuevo estilo compacto.

### 60. Optimización de Correos, Permisos RBAC y Limpieza (Mayo 2026) 📧🔐
- **Limpieza de Proyecto**: Eliminación de scripts de diagnóstico (`scratch/`) y optimización del repositorio.
- **Armonización de Plantillas**: Unificación de notificaciones de reagendamiento, separación en plantillas específicas y solución del bloque de observaciones ('Sin observaciones').
- **Permisos y RBAC**: Correcciones en la gestión y validación de permisos de roles (RBAC) en las rutas del backend y módulo URS.

### 61. Sincronización y Refinamiento de Planificador de Rutas y Formularios (Mayo 2026) 🗺️📝
- **Resolución de Enlaces de Google Maps**: Nueva utilidad `resolverGoogleMapsLink.js` para extraer coordenadas precisas a partir de URLs cortas y enriquecer la planificación.
- **Refinamiento de Formularios**: Actualizaciones en componentes de Medio Ambiente (`AnalysisForm`, `AntecedentesForm`, `FichaCreateForm`, `BulkReviewGrid`) optimizando validación y experiencia de usuario.
- **Gestión Avanzada de Rutas**: Ajustes en backend (`ficha`, `rutas-planificadas`, `rutas-ejecuciones`) para una ejecución y trazabilidad operativa más robusta.
- **Integración de Cambios**: Sincronización transparente con el módulo de administración de usuarios remoto.

### 62. Sistema Completo de Recuperación de Contraseña (Mayo 2026) 🔐📧
- **S-14 a S-17 — Flujo de Reset por Email**: Implementación completa del ciclo de vida de recuperación de contraseña con token de un solo uso.
  - `auth.service.js` — `requestPasswordReset`, `validateResetToken`, `consumeResetToken` con hashing SHA-256 y expiración configurable (60 min).
  - `auth.controller.js` — Endpoints `POST /forgot-password`, `GET /validate-reset-token`, `POST /reset-password`; respuesta genérica siempre `200` para no filtrar existencia de emails (S-15).
  - `auth.routes.js` — Rutas públicas sin autenticación.
  - `email.service.js` — Método `sendPasswordReset` con plantilla HTML corporativa, botón de acción y versión de texto plano.
  - `ResetPasswordPage.tsx` — Página frontend con flujo de 2 pasos: ingreso de nueva contraseña + confirmación visual.
  - `App.tsx` — Detección de ruta `/reset-password` para renderizar la página antes del login.
  - `LoginForm.tsx` — Modal de "Recuperar Contraseña" completamente rehecho: formulario de email funcional con `forgotSent` para feedback post-envío; reemplaza la pantalla estática de contacto informática.
- **S-17**: Invalidación automática de tokens previos al solicitar uno nuevo.
- **S-13 — Bloqueo de Cuenta**: `auth.service.js` incrementa intentos fallidos y bloquea tras N intentos; `clearFailedLoginAttempts` se llama tras reset exitoso; `auth.controller.js` retorna HTTP 423 con código `ACCOUNT_LOCKED`.
- **Migración de Base de Datos** (`db-migrations/phase5-auth-tables.sql`):
  - Tabla `mae_login_attempts` — Registra intentos fallidos con bloqueo temporal.
  - Tabla `mae_password_reset_tokens` — Tokens hash SHA-256 con `expires_at`, `used_at` e IP del solicitante.
  - Columna `permisos_version` en `mae_usuario` — Invalida JWTs al deshabilitar o cambiar permisos de un usuario (RB-04 / RB-07).

### 63. Correcciones de Integridad en Asignación y Cancelación de Muestreos (Mayo 2026) 🛠️🔒
- **A-05 / A-06 — COALESCE en UPDATE**: La asignación de muestreos ahora usa `COALESCE(@param, columna_actual)`, preservando el valor previo cuando el frontend envía `null` para un campo no modificado.
- **C-04 / C-05 — Validación pre-cancelación**: El backend valida el estado actual antes de cancelar; lanza error descriptivo si el muestreo ya está `CANCELADO`, `ANULADO` o `REALIZADO` (id_estadomuestreo = 3).
- **M-06 — Datos de ejecución en PDF**: La ficha PDF incluye una nueva sección "Datos de Ejecución del Muestreo" con fechas reales de instalación/retiro, totalizadores inicio/final y nombre del ejecutor GEM, visible solo cuando hay muestreos ejecutados.
- **MS-04 — Asignaciones futuras del muestreador**: Nuevo endpoint y consulta SQL `getMuestreadorFutureAssignments` que retorna la lista de servicios futuros activos antes de desactivar un muestreador.
- **MS-05 — Conservación de clave en edición**: Al actualizar un muestreador sin cambiar la clave, el servicio lee y reenvía la clave actual para no sobrescribirla con vacío.
- **Refinamiento de FichaUniversalView, AssignmentDetailView, EnProcesoCalendarView, RutasListView**: Mejoras de UI, manejo de estados y visualización de datos de ejecución en el frontend.
- **notificationStore.ts**: Store Zustand dedicado para el centro de notificaciones con persistencia y conteo de no leídas.

### 64. Hardening de Seguridad — RBAC Estricto y Protección de Sesión (Mayo 2026) 🔐🛡️
- **RB-04 — Deshabilitación Instantánea**: `auth.middleware.js` verifica `habilitado` en cada request vía `getUserAuthState` (TTL cache 5s). Si el admin deshabilita un usuario, la sesión se corta en máx. 5 segundos con HTTP 401.
- **RB-07 — permisos_version en cada request**: La validación de `permisos_version` se ejecuta siempre (antes solo en token con versión). Cambios de permisos fuerzan re-login inmediato.
- **`permVersionCache.js` — Refactorización**: `getPermVersion` reemplazado por `getUserAuthState` que trae `habilitado` + `permisos_version` juntos con TTL reducido de 2 min → 5 seg. Compatible con código existente mediante alias.
- **RB-08 — Eliminación de Bypass Super-Admin**: `solicitud.controller.js` y `AdminGcHub.tsx` eliminaron el bypass `isSuperAdmin` por nombre de rol; reemplazado por permisos atómicos (`GC_ACCESO`, `GC_EQUIPOS`).
- **S-13 — Bloqueo de cuenta robusto**: `recordFailedLoginAttempt` reescrito con INSERT/UPDATE explícitos en lugar de MERGE (compatibilidad con todos los niveles de isolation). Logging detallado del conteo y timestamp de bloqueo.
- **S-14/S-15 — Mensajes específicos en reset**: El negocio decidió dar feedback explícito (sistema interno). `auth.service.js` lanza errores con código (`EMAIL_NOT_FOUND`, `USER_DISABLED`, `EMAIL_MISSING`); `auth.controller.js` los mapea a 404/403/400 respectivamente; `LoginForm.tsx` actualizado para mostrar esos mensajes.
- **AuthContext.tsx — Mensajes de logout diferenciados**: El interceptor Axios 401 muestra mensajes específicos según causa: cambio de permisos, cuenta deshabilitada, sesión inválida o token expirado. Rutas de reset-password excluidas del auto-logout.
- **`solicitud.controller.js` — Refactorización RBAC completa**: Todos los métodos (`create`, `getAll`, `updateStatus`, `reviewTechnical`, `acceptForReview`, `getHistorial`, `getSolicitudesByEquipo`) eliminan el bypass por rol y usan permisos atómicos explícitos.
- **`AdminGcHub.tsx` — Permiso correcto para Equipos GC**: Removido `AI_MA_ADMIN_ACCESO` del filtro; solo acepta `GC_ACCESO`, `GC_EQUIPOS`, `MA_A_GEST_EQUIPO`.

### 65. Correcciones de Datos, Filtros y Globalización de UI (Mayo 2026) 🛠️🌐
- **MA-05 — Filter defensivo global en Mantine**: `main.tsx` registra `filter` defensivo en `Select`, `MultiSelect` y `Autocomplete` que tolera `label`/`value` nulos desde BD. Previene crashes al buscar en selectores con opciones parcialmente nulas.
- **F-01b — Enriquecimiento de detalles con normativas**: `ficha.service.js` hace JOIN adicional a `mae_normativa` y `mae_normativareferencia` al cargar detalles de ficha, resolviendo `nombre_normativa` y `nombre_normativareferencia` directamente en el backend.
- **F-01f — Campo "Otro" en Instrumento Ambiental**: En `AntecedentesForm.tsx`, cuando se selecciona "Otro" como instrumento, el campo número acepta texto libre y el año se deshabilita (no obligatorio). El bloque `onKeyDown` bloquea teclas no numéricas solo para instrumentos convencionales.
- **C-01 (revisado) — Filtro de calendario simplificado**: La consulta de fichas coordinadas filtra solo por `fecha_muestreo` (instalación), eliminando la condición doble de retiro que provocaba duplicados en el calendario.
- **isNoAplicaValue helper en AntecedentesForm**: Nueva función que detecta correctamente valores "No Aplica" en selectores de Medición de Caudal, Modalidad, Forma Canal y Dispositivo Hidráulico, deshabilitando cascadas de forma semántica.
- **Refinamientos de UI**: `AdminInfoHub.tsx`, `EquiposPage.tsx`, `MuestreadoresPage.tsx`, `UsersManagementPage.tsx`, `ChatWindow.tsx`, `DashboardPage.tsx`, `FichaUniversalView.tsx`, `EmpresaServicioFormView.tsx` — ajustes menores de layout, estados y manejo de datos.
- **Scripts de pre-producción** (`db-migrations/pre-production-cleanup.sql`, `pre-production-cleanup.html`): Script SQL transaccional por bloques para limpiar datos de prueba antes de producción (fichas, rutas, solicitudes, chat, auditoría, tokens), preservando todos los maestros.

### 66. Ayuda Contextual, Control de Avatares y Mejoras de Usabilidad (Mayo 2026) ℹ️👤
- **Centro de Ayuda Contextual (HelpCenter & FieldHelp)**:
  - Implementación del nuevo componente `FieldLabel` (`FieldHelp.tsx`) para proveer ayuda en tiempo real (tooltips) en los campos de formulario más críticos de `AntecedentesForm.tsx`.
  - Rediseño y enriquecimiento de `HelpCenter.tsx` agregando acordeones de consejos útiles y tarjetas directas de soporte TI (Correo e integración directa con WhatsApp) habilitadas en el flujo global.
  - Integración global del modal de ayuda mediante el estado `helpCenterOpen` y la acción `setHelpCenterOpen` definidos centralizadamente en `navStore.ts`.
  - Botón "Información" incorporado en las cabeceras principales (`PageHeader.tsx`) y en la vista de detalles (`FichaDetailView.tsx`) para invocar el centro de ayuda.
  - Actualización de navegación y estilo del icono del menú de ayuda en `Sidebar.tsx`.
- **Gestión de Avatar de Usuario**:
  - Backend habilitado en `user.controller.js` para permitir la eliminación de fotos de perfil (seteando el avatar a `null`).
  - Botón "Eliminar foto actual" añadido en la vista de perfil de usuario (`ProfilePage.tsx`).
- **Mejoras Generales y Corrección de Token**:
  - `analysis.service.ts`: Añadido interceptor de requests para asegurar que el token de autenticación del usuario se incluya correctamente en las peticiones al microservicio de análisis.
  - `KpiAnalystDashboardView.tsx`: Optimización de responsive en el encabezado de KPIs, ocultamiento inteligente del timestamp de actualización en móviles y ajuste estético de botones.

### 67. Costo Operativo y Corrección de Correlativo en Documentos (Mayo 2026) 💰📄
- **Fila Costo Operativo (`tipo_analisis='CostoOperativo'`)**:
  - `ficha.service.js` — Al crear una ficha, se inserta automáticamente una fila de Costo Operativo en `App_Ma_FichaIngresoServicio_DET` (UF=0 cuando no aplica).
  - `ficha.service.js` — Al editar, se realiza un **UPSERT** de la fila Costo Operativo: UPDATE si ya existe, INSERT si no, preservando integridad sin duplicados.
  - `bulk-ficha.service.js` / `bulk-excel.service.js` — Misma lógica de inserción de Costo Operativo integrada en el flujo de carga masiva.
  - `AnalysisForm.tsx` — Nuevo control toggle/input para habilitar el Costo Operativo y definir su valor en UF, disponible en modo edición y remuestreo.
  - `FichaCreateForm.tsx` — Integración del estado `costoOperativo` en el payload de creación de ficha.
  - `FichaUniversalView.tsx` — Vista de detalle: la fila Costo Operativo se muestra siempre al fondo de la tabla de análisis (fondo amarillo si tiene UF, gris si no aplica); se filtra de las filas regulares en modo lectura.
  - `FichaDetailView.tsx` — Filtros de tabla actualizados para excluir `tipo_analisis='CostoOperativo'` de las vistas de parámetros de terreno.
  - `RemuestreoPage.tsx` — Al cargar un remuestreo, se recupera y pre-rellena el Costo Operativo de la ficha original; el estado se propaga al payload de guardado.
  - `AssignmentDetailView.tsx` — Exclusión defensiva de la fila Costo Operativo en listas de análisis de asignación.
- **Fix Correlativo en Documentos PDF (FoMa / Cadena de Custodia)**:
  - `ficha.service.js` — El asunto y cuerpo del correo de documentos ahora usan `frecuencia_correlativo` como identificador principal en lugar de `caso_adlab`, alineando la referencia del PDF con el correlativo que ve el usuario en la app móvil.
  - Soporte para placeholder `{CORRELATIVO}` en templates de BD, manteniendo `{CASO_ADLAB}` como alias de compatibilidad.

### 68. Mapeo de Muestreadores Inactivos, Ayuda Contextual en Equipos y Regla de Expiración a Fin de Mes (Junio 2026) 🛠️ℹ️📅
- **Visualización de Muestreadores Inactivos**:
  - `EquipoForm.tsx` — Carga todos los muestreadores (activos e inactivos) del backend, etiquetando los inactivos con `(Inactivo)` para permitir visualizar y mantener asignaciones previas sin perder datos.
  - `validate.middleware.js` — Ajuste al validador Joi para permitir un valor de `estado: ''` (vacío = sin filtro), evitando errores 400 (Bad Request).
- **Ayuda Contextual en Equipos**:
  - `EquipoForm.tsx` — Integración del componente `FieldLabel` para mostrar tooltips descriptivos de ayuda contextual en tiempo real en los campos del formulario de equipos.
- **Sincronización de Vigencia (`fecha_vigencia`)**:
  - `EquipoForm.tsx` — Sincronización automática mediante `useEffect` del campo `vigencia` con `siguiente_verificacion`. El campo `Vigencia` se configuró como de solo lectura (`readOnly`) y `Siguiente Verificación` como obligatorio (`required`).
  - Sincronización integrada en el editor masivo (bulk creation) y script de migración SQL para equiparar los registros existentes en la base de datos `PruebasInformatica`.
- **Regla de Vencimiento a Fin de Mes**:
  - `equipo.service.js` / `admin.service.js` — Modificación de las consultas del contador por vencer, indicador de dashboard y tarea automática de inactivación (`inactivateExpiredEquipos`) utilizando `EOMONTH(fecha_vigencia)` de SQL Server, de modo que el equipo solo pase a estado inactivo al expirar el último día del mes correspondiente.

### 69. Refinamiento de la Gestión de Equipos y Control de Errores (Junio 2026) 🛠️🔒⚠️
- **Prevención de Errores por Opciones Duplicadas en Mantine**:
  - `EquipoForm.tsx` — Implementación de lógica de deduplicación de opciones en el selector de **Equipo Asociado** y el helper **MantineHybridSelect** para evitar el error de renderizado crítico de Mantine Core al encontrar llaves duplicadas.
- **Prevención de Warnings por Campos Textarea Nulos**:
  - `EquipoForm.tsx` / `ObservacionesForm.tsx` — Se añadieron valores de respaldo (fallback) vacíos (`|| ''`) en los atributos `value` de los componentes `<Textarea>` (como `observacion` y `plazo_vigencia`) para evitar advertencias de React al procesar campos nulos provenientes de la base de datos.
- **Filtrado Inteligente de Responsables (Muestreadores)**:
  - `EquipoForm.tsx` — Al crear un equipo nuevo, el selector de responsables solo muestra muestreadores activos. Al editar un equipo existente, muestra los activos más el responsable actual (incluso si está inactivo), agregando la etiqueta `(Inactivo)`.
- **Bloqueo del Correlativo de Equipos**:
  - `EquipoForm.tsx` — El campo **Correlativo** se configuró como deshabilitado (`disabled`) para impedir que los usuarios lo alteren manualmente, manteniéndolo coherente con la auto-generación del código.
- **Notificaciones Dinámicas de Advertencia en Edición**:
  - `EquipoForm.tsx` — Implementación de un panel unificado de advertencias (`warningsAlert`) en la parte superior que alerta si la vigencia del equipo está vencida (indicando si debe estar inactivo), próxima a vencer, o si el responsable asignado se encuentra inactivo.

### 70. Reactivación de Servicios Cancelados en Calendario (Junio 2026) 🔄📅
- **Detección de Servicios Cancelados en "Guardar Cambios"**:
  - `EnProcesoCalendarView.tsx` — El botón "Guardar Cambios" detecta automáticamente si algún servicio del día tiene estado `CANCELADO`, bloqueando el guardado directo y derivando al flujo de confirmación de reactivación.
- **Modal de Confirmación de Reactivación**:
  - `EnProcesoCalendarView.tsx` — Modal dedicado con listado de servicios cancelados, requiriendo confirmación explícita del usuario antes de reactivar. Soporta reactivación masiva y selectiva.
- **Flag `reactivating` en `batchUpdateAgenda`**:
  - `rutas-ejecuciones.service.js` / backend — El endpoint `batchUpdateAgenda` acepta el flag `reactivating: true` para omitir la validación de estado cancelado, permitiendo reactivaciones autorizadas.
- **Corrección del método de servicio (Task 5)**:
  - `ficha.service.js` — Fix en la firma del método de llamada: `userData` se pasa correctamente como parte del objeto `data`, resolviendo error de tipo en la reactivación.
- **Mejoras de Legibilidad y Seguridad de Tipos**:
  - `EnProcesoCalendarView.tsx` — Extracción de lógica de construcción de payload a función separada y tipado más estricto para evitar errores en runtime.

### 71. Gestión de Competencias y Documentos de Muestreadores (Junio 2026) 👤📋📄
- **Módulo de Competencias (Maestro)**:
  - `admin.service.js` — CRUD completo para `mae_competencia`: crear, editar, soft-delete (inactivar), reactivar y listar. Validación de duplicados por nombre (case-insensitive). La eliminación conserva asignaciones previas para auditoría.
  - `admin.controller.js` / `admin.routes.js` — Nuevos endpoints `GET/POST /api/admin/competencias`, `PUT/DELETE /api/admin/competencias/:id`, `PUT /api/admin/competencias/:id/reactivar`.
- **Asignación de Competencias a Muestreadores**:
  - `admin.service.js` — `getCompetenciasMuestreador` y `setCompetenciasMuestreador` con transacción SQL Server: reemplaza solo las competencias activas asignadas, preservando siempre las inactivas para trazabilidad histórica.
  - `admin.controller.js` / `admin.routes.js` — Endpoints `GET/PUT /api/admin/muestreadores/:id/competencias`.
  - `MuestreadorForm.tsx` — Selector multi-opción de competencias integrado en el formulario de creación y edición. Muestra chips de competencias activas del muestreador.
  - `MuestreadoresPage.tsx` — Columna y sección "Competencias" en vista de lista y detalle, con renderizado de chips coloreados.
  - `admin.service.ts` (frontend) — Métodos `getCompetencias`, `createCompetencia`, `updateCompetencia`, `deleteCompetencia`, `reactivateCompetencia`, `getCompetenciasMuestreador`, `setCompetenciasMuestreador`.
- **Documentos Adjuntos por Muestreador**:
  - `admin.service.js` — `getDocumentosMuestreador`, `addDocumentoMuestreador`, `deleteDocumentoMuestreador` con limpieza física del archivo del servidor al eliminar.
  - `admin.controller.js` / `admin.routes.js` — Endpoints `GET/POST /api/admin/muestreadores/:id/documentos`, `DELETE /api/admin/muestreadores/documentos/:idDoc`. Soporte para subida de archivos (`multipart/form-data`).
  - `admin.service.ts` (frontend) — Métodos `getDocumentosMuestreador`, `uploadDocumentoMuestreador`, `deleteDocumentoMuestreador`.
- **Estado de Entrenamiento de Muestreadores**:
  - `admin.service.js` — `setEntrenamiento`: toggle `en_entrenamiento` ('S'/'N') en `mae_muestreador` vía `PATCH`.
  - `admin.controller.js` / `admin.routes.js` — Endpoint `PATCH /api/admin/muestreadores/:id/entrenamiento`.
  - `MuestreadoresPage.tsx` — Badge interactivo "En entrenamiento / Operativo" con ícono 🎓 en lista y tarjeta de detalle. Click directo cambia el estado con confirmación inmediata.
  - `admin.service.ts` (frontend) — Método `setEntrenamiento`.
- **Mejoras de Carga Masiva y Servicios**:
  - `bulk-excel.service.js` / `bulk-ficha.service.js` — Refactorización significativa del parsing y validación de plantillas Excel para robustez en casos borde.
  - `MuestreosEjecutadosListView.tsx` / `RutasListView.tsx` / `RouteMapPlannerView.tsx` — Mejoras de UI, manejo de estados y visualización de datos de ejecución y rutas.
- **Mejoras de Infraestructura**:
  - `database.js` / `env.js` — Ajustes de configuración de conexión y variables de entorno.
  - `auth.middleware.js` / `rbac.service.js` — Correcciones menores de seguridad y autorización.
  - `MaestroDataManager.tsx` / `MaestrosHub.tsx` — Integración de la gestión de competencias en el hub administrativo de maestros.
  - `chatStore.ts` / `notificationStore.ts` / `AuthContext.tsx` / `main.tsx` — Mejoras de estado y estabilidad global de la aplicación.

### 72. Importación Masiva, Normalización y Control de Vigencia de Equipos (Junio 2026) 🏗️⚙️📅
- **Importación Limpia e Integridad de Datos**:
  - `import_all_equipos.js` — Script de vaciado (`TRUNCATE`) y repoblación controlada para cargar los 666 equipos definitivos desde el archivo Excel.
  - Mapeo estático de respaldo para los 32 equipos que presentaban la columna `id_muestreador` vacía en el Excel, previniendo campos nulos en BD.
  - `generate_insert_sql.js` — Generador del script SQL definitivo con todos los mapeos y normalizaciones aplicados.
  - `insert_all_equipos.sql` (en proyecto y Escritorio) — Script SQL autogenerado para recrear y poblar la tabla `mae_equipo` desde cero.
- **Normalización de Sede**:
  - Implementación de reglas de limpieza para abreviaturas con punto en `sede`: `.A` / `.a` ➔ `AY`, `.P` / `.p` ➔ `PM`, y `.V` / `.v` ➔ `VI`, tanto en los scripts de migración en lote como en las importaciones en tiempo de ejecución.
- **Flujo de Extensión de Vigencia (Calidad)**:
  - `VigenciaExtensionForm.tsx` — Rediseño del formulario frontend: reemplazo del campo manual de fecha de vigencia por un DatePicker interactivo de "Fecha de Revisión / Verificación" con autocalculo instantáneo (+90 días) y despliegue estético de la nueva vigencia en tarjeta Teal.
  - `solicitud.service.js` — Actualización dual al aprobar solicitudes `VIGENCIA_PROXIMA`: guarda `ultima_verificacion` (fecha de revisión) y calcula/sincroniza `siguiente_verificacion` y `fecha_vigencia`.

### 73. Indicadores de Estado y Filtros Rápidos en Gestión de Equipos (Junio 2026) 📊⚙️📋
- **Tarjetas de Estadísticas e Indicadores (KPIs)**:
  - Implementación de tarjetas superiores dinámicas e interactivas en la vista de Equipos (`EquiposPage.tsx`) que funcionan como filtros rápidos al hacer clic sobre ellas.
  - *Activos con vigencia vencida*: Filtra de forma inmediata los equipos habilitados cuya vigencia ya expiró.
  - *Equipos con muestreadores vencidos*: Filtra los equipos activos asignados a un muestreador que ha sido inhabilitado (inactivo) en el sistema.
  - *Próximos a Vencer*: Muestra y filtra los equipos activos cuya vigencia expira dentro de los siguientes 30 días.
- **Visualización de Muestreadores Inactivos**:
  - Incorporación de la etiqueta roja `Inactivo` al lado del nombre del responsable en el listado de equipos cuando corresponda.
  - Mapeo visual dinámico de los muestreadores deshabilitados como `(Inactivo)` en los filtros y selectores del sistema (incluyendo el modal de exportación `EquipmentExportModal.tsx`).
- **Migración a Siguiente Verificación**:
  - Actualización estructural en consultas SQL del backend (`equipo.service.js` y `admin.service.js`) para usar el campo `Siguiente_verificacion` como la columna de fecha de vigencia real del equipo para reportes, filtros, alertas y la exportación de tablas maestras a Excel.
- **Flujo Simplificado de Registro de Revisión**:
  - Incorporación del botón "Registrar Revisión" en `EquipoForm.tsx` para permitir al usuario registrar de manera directa la revisión del equipo con la fecha de hoy, auto-calculando automáticamente la próxima verificación a +90 días.
- **Paginación y Filtros Adaptativos**:
  - Corrección que restablece la página de paginación a 1 de forma automática al cambiar cualquier filtro de búsqueda en el listado de Equipos, solucionando la visualización de listas vacías.
- **Hardening de Formularios y Alertas**:
  - Bloqueo de edición del correlativo generado automáticamente en el formulario.
  - Alertas visuales dinámicas que advierten si un equipo está vencido, por vencer o tiene un responsable inactivo.
  - Tooltip explicativo en el botón de guardado que detalla los campos obligatorios pendientes de completar.
  - Actualización de la documentación interactiva en `HelpCenter.tsx` explicando el funcionamiento de los nuevos filtros, colores e indicadores de vigencia de los equipos.
- **Diseño Responsivo (Páginas Grandes)**:
  - Implementación de layouts apilables en `PageHeader.tsx` para anchos de pantalla menores a 1250px, evitando el solapamiento o desborde de botones de acción mediante clases personalizadas en `index.css`.

### 74. Comparación de Versiones, Debounce y Advertencias de Asociación en Equipos (Junio 2026) 🔍🔄⚠️
- **Comparador Visual de Historial (Diff Tool)**:
  - Implementación de un modal de comparación interactivo y estéticamente premium (`EquipoForm.tsx`) para contrastar el estado actual de los campos del equipo frente a cualquier versión histórica previa.
  - Resaltado visual de diferencias (verde para valores actuales y rojo para los antiguos) y botón directo de restauración de versión histórica.
  - Adaptación en backend (`equipo.service.js`) para retornar los campos clave de verificación técnica, plazos, observaciones y estados en la consulta de historial de cambios.
- **Advertencias en Desactivación y Baja por Asociación Activa**:
  - Incorporación de selectores que comprueban si un equipo está configurado como `equipo_asociado` activo en otras unidades del sistema.
  - Alertas informativas dinámicas de advertencia (`<Alert>`) en español dentro de los modals de desactivación de estado y baja administrativa de equipos (`showStatusConfirmModal` y `showConfirmBajaModal`), listando explícitamente los equipos afectados para evitar pérdidas de relación accidental.
- **Debounce Optimizado en Búsqueda de Equipos**:
  - Configuración de un retraso de 400ms (`localSearchTerm`) en el campo de búsqueda de la página de equipos (`EquiposPage.tsx`) para mitigar la sobrecarga de solicitudes API duplicadas al escribir en tiempo real.
- **Optimización y Ampliación de Exportación a PDF**:
  - En la ficha de ingreso de servicio (`ficha.service.js`), se agregaron los datos reales ingresados durante el muestreo (parámetros de terreno de `App_Ma_Resultados`, equipos utilizados de `App_Ma_Equipos_MUESTREOS`, observaciones del muestreador y condiciones de medición).
  - En el listado de equipos (`EquipmentExportModal.tsx`), se transformó la exportación PDF a orientación horizontal (landscape), incorporando las columnas faltantes (Responsable asignado, ¿Qué Mide? y Fecha de creación) con un formato de fecha DD/MM/YYYY limpio.

### 75. Rediseño del Motor de Notificaciones por Email (Junio 2026) 📧✨

- **Nuevo Renderer Modular (`renderer.js`)**:
  - Arquitectura en capas: `config/` + `layout/` + `blocks/` + `placeholders.js` + `outcomes.js`.
  - `renderEmail(eventCode, context)` combina la configuración del evento, el layout base y bloques especiales para generar el HTML final.
  - Fallback automático al motor legacy para eventos no migrados, garantizando compatibilidad total.
- **Layout Base Notion-Style (`base-layout.js`)**:
  - Layout con cabecera corporativa, bloque de contenido principal, tabla de detalle de servicios y pie de página estándar.
  - Generación de tabla de metadatos a partir de pares clave-valor dinámicos.
- **Bloque Especial de Servicios (`ficha-servicios.js`)**:
  - Renderiza la lista de servicios de una ficha con detalle de parámetros, fechas y muestreadores asignados.
  - Soporte para formato de fechas corregido (UTC) para evitar desfase de zona horaria en servidor SQL Server.
- **Catálogo de Placeholders y Outcomes**:
  - `placeholders.js` — Resolución de tokens `{VARIABLE}` desde el contexto de la notificación.
  - `outcomes.js` — Catálogo de badges de resultado (ej. `APROBADO`, `RECHAZADO`, `PENDIENTE`) con estilos inline compatibles con Outlook.
- **Configuración de Eventos FICHA (`ficha.config.js`)**:
  - Definición declarativa de todos los eventos de Fichas (`FICHA_ASIGNADA`, `FICHA_REAGENDADA`, `FICHA_CANCELADA`, etc.) con metadatos, campos y orden de placeholders.
- **Fix APP_URL en Producción**:
  - `uns.service.js` — `context.APP_URL` se establece antes de llamar a `renderEmail()` para evitar que los botones CTA apunten a `localhost` en producción.
- **Script de Preview Visual (`preview-ficha-emails.js`)**:
  - Endpoint temporal `/api/notifications/preview/:eventCode` para visualizar correos en el navegador durante el desarrollo.

### 76. Notificación FICHA_MUESTREO_COMPLETADO (Junio 2026) 🔔✅

- **Polling de Muestreos Completados (`scheduler.js`)**:
  - Nueva tarea programada que consulta periódicamente muestreos en estado `REALIZADO` sin notificación enviada.
  - Supresión robusta de errores por migración pendiente de la columna `notificado_completado` (falla silenciosa si la columna aún no existe en la BD).
- **Trigger de Notificación (`ficha.service.js`)**:
  - Al detectar un muestreo completado, envía la notificación `FICHA_MUESTREO_COMPLETADO` al dueño de la ficha con el resumen del servicio ejecutado.
- **Configuración del Evento (`ficha.config.js`)**:
  - Nuevo evento `FICHA_MUESTREO_COMPLETADO` con template de email dedicado, placeholders de ejecución y badge de outcome `COMPLETADO`.
- **Migraciones de Base de Datos**:
  - `add_muestreo_completado_event.sql` — Inserta el nuevo evento en `mae_evento_notificacion`.
  - `add_notificado_completado.sql` — Agrega columna `notificado_completado` a la tabla de muestreos para tracking del envío.

### 77. Mejoras en FichaDetailView y Navegación de Notificaciones (Junio 2026) 🗺️🔔

- **FichaDetailView — Ingreso de OI (Orden de Ingreso)**:
  - Validación en frontend del campo OI con prefijo automático `OI-` y límite de 10 caracteres.
  - Helper `formatFechaHoraServidor` para mostrar fechas/horas correctamente compensando el offset UTC del servidor SQL Server.
  - Integración de iconos `IconInfoCircle` / `IconAlertTriangle` para alertas visuales en el detalle de la ficha.
- **Navegación Inteligente desde Notificaciones (`notificationNavigation.ts`)**:
  - Lógica de navegación diferenciada por tipo de notificación: notificaciones de `muestreo completado` dirigen al listado de **Muestreos Ejecutados** (`list_ejecutados`) en lugar del detalle de la ficha.
  - Constantes de permisos `FICHA_DETALLE_PERMS` y `FICHA_EJECUTADOS_PERMS` para validación RBAC antes de navegar.
  - Feedback de error vía `showToast` si el usuario no tiene permisos para el destino de la notificación.
- **NotificationPopover y UserNotificationsPage**:
  - Reciben `setFichasMode` y `hasPermission` como props para soportar la nueva navegación contextual.
  - Sincronización del estado `fichasMode` con el store de navegación global (`navStore`).
- **AssignmentDetailView y MuestreosEjecutadosListView**:
  - Mejoras de UI en la visualización de datos de ejecución de muestreos.
  - `MuestreosEjecutadosListView.tsx` — Refinamientos de estados de carga, manejo de errores y columnas de datos ejecutados.
- **RouteMapPlannerView**:
  - Refactorización significativa del planificador de rutas para mejorar rendimiento y manejo de estados complejos.

### 78. Soporte de Fichas Tipo Puntual en FichaDetailView (Junio 2026) 📋🔬

- **Detección de tipo de ficha (`isPuntual`)**:
  - `FichaDetailView.tsx` — Variable derivada `isPuntual` que identifica fichas tipo `Puntual` a partir del campo `tipo_fichaingresoservicio`, adaptando dinámicamente la interfaz de detalle.
- **Header adaptativo**:
  - En fichas Puntuales, el bloque "Detalle Actividad" muestra solo la Fecha de Muestreo y el muestreador (sin columna de Término/Retiro), eliminando datos no aplicables.
- **Sub-tab Fotos — Vista Puntual**:
  - En fichas tipo Puntual, el tab de Fotos muestra una galería unificada de imágenes del muestreo (sin separar por Instalación/Retiro), con mensaje cuando no hay fotos registradas.
- **Sub-tab Firmas — Vista Puntual**:
  - En fichas tipo Puntual, el tab de Firmas muestra directamente la firma e información del muestreador y, si existe, del observador de terreno (nombre, cargo, firma), evitando el selector de sub-tabs Instalación/Retiro innecesario.
  - Si el observador no está registrado en el proceso, se muestra un `Alert` informativo en lugar de la sección vacía.
- **Comportamiento dual sin ruptura**:
  - Todas las secciones existentes (Equipos, Datos, Análisis, Fotos, Firmas) mantienen su comportamiento original para fichas de tipo **Continua** u otros tipos no-Puntual mediante condicional `isPuntual ? ... : ...`.

### 79. Optimización de UI Móvil para Rutas y Notificaciones (Julio 2026) 📱🚀

- **Planificador de Rutas en Móvil (`RutasListView.tsx`)**:
  - Reestructuración del layout en pantallas pequeñas (modo flex-columna).
  - El mapa de ruta ahora se presenta en formato cuadrado fijo (`height: 350px`) en la parte superior.
  - La lista del orden de paradas aparece inmediatamente debajo del mapa con altura automática (`h="auto"`).
  - El botón "Cerrar Mapa" se ancla justo debajo de la lista de paradas, acompañando el crecimiento dinámico del `scroll` a medida que aumentan los puntos de la ruta.
- **Panel Flotante de Notificaciones en Móvil (`NotificationPopover.tsx`)**:
  - Restauración del diseño original flotante (`Portal` + `fixed`), ubicando el panel de forma precisa debajo del botón de apertura (gracias a `getBoundingClientRect`).
  - Incorporación de un botón interactivo "X" en la cabecera derecha (exclusivo para vista móvil) para un cierre manual cómodo.
  - **Hardening de Touch Events**: Solución a un problema crítico en dispositivos móviles (Safari/Chrome Mobile) donde el componente `ScrollArea` interceptaba los toques. Se implementó `onPointerDown={(e) => e.preventDefault()}` y `e.stopPropagation()` para asegurar que la presión sobre una notificación registre el evento "clic" inmediatamente en lugar de confundirlo con un desplazamiento (scroll).
  - **Corrección de Condición de Carrera en Enrutamiento**: Refactorización profunda de la lógica de selección en teléfonos. Ahora los cambios de estado global de navegación (`setActiveModule`, `setPendingRequestId`) ocurren de forma **100% síncrona** y sin latencia, _antes_ de despachar el evento que cierra el menú lateral (`close-mobile-sidebar`). Esto garantiza que la transición visual de pantalla sea exacta, responsiva e idéntica a la experiencia fluida de una computadora de escritorio.

### 80. Importador y Analizador Excel de Equipos y Correcciones de Integridad en Fichas (Octubre 2026) 📊🛠️📋

- **Módulo de Análisis y Validación de Equipos desde Excel (`EquipoExcelAnalysisModal.tsx`)**:
  - **Servicio de Comparación en Memoria (`equipo-excel-import.service.js`)**: Lectura y parsing de plantillas Excel (`.xlsx`) mediante `ExcelJS`, con normalización de encabezados y valores (tildes, mayúsculas, formatos de fecha `DD/MM/AAAA` o ISO, booleanos `SI/NO` y números).
  - **Cotejo contra Base de Datos**: Identificación de equipos por código o combinación correlativo/sede/sigla en `mae_equipo`, clasificándolos en tres estados visuales:
    - `Coincide`: Datos idénticos a los almacenados en la base de datos.
    - `Difiere`: Equipo existente pero con discrepancias en uno o más atributos comparables, generando un desglose visual campo por campo (valor Excel vs. valor BD).
    - `No existe`: Equipos nuevos en la plantilla listos para ser incorporados al sistema.
  - **Endpoints y Permisos Seguros**:
    - Nuevo permiso atómico `EQ_IMPORT_EXCEL` ('Importar y Validar Equipos desde Excel') para acceso exclusivo del área administradora/informática (`add_eq_import_excel_permission.sql`).
    - Endpoint `POST /api/admin/equipos/import-excel/analizar` con subida multipart en memoria (sin persistencia temporal en disco) y control de tamaño máximo (10 MB).
    - Fix en `equipo.service.js`: Corrección en `createEquipo` para evitar doble declaración del parámetro `@habilitado` en mssql al procesar equipos con estado de baja.
  - **Interfaz de Usuario Interactiva**:
    - Componente modal en `EquiposPage.tsx` con zona dropzone de carga de archivos, tarjetas de resumen de métricas, filtrado por estado y visualizador de discrepancias detalladas.
    - Acciones directas para editar o crear equipos de forma asistida reutilizando el formulario maestro `EquipoForm.tsx`.

- **Persistencia de Pestañas y Guardado en FichaUniversalView (`FichaUniversalView.tsx`)**:
  - **Uso de `forceMount` en Radix Tabs**: Se configuró `forceMount` junto a la clase utilitaria `data-[state=inactive]:hidden` en el tab `antecedentes`. Esto evita que Radix desmonte el componente del DOM al navegar hacia las pestañas de "Análisis" u "Observaciones", preservando activa la referencia `antecedentesRef` para que el botón "Guardar Cambios" funcione de manera confiable desde cualquier pestaña activa.
  - **Feedback Defensivo**: Alerta de error mediante `showToast` si por alguna anomalía la referencia del formulario no estuviese disponible.

- **Validación Condicional de Coordenadas UTM (`AntecedentesForm.tsx`)**:
  - **Soporte para "No aplica" en Zona UTM**: Cuando la Zona UTM se marca como "No aplica", los campos de UTM Norte y UTM Este se deshabilitan. Se ajustaron las reglas de validación en `block3Complete` y el método `validate()` para excluir estas coordenadas de los campos obligatorios bajo esta condición, evitando bloqueos que impedían guardar el formulario.

- **Visualización Integral de Equipos Asignados en Ficha (`FichaDetailView.tsx` y `ficha.service.js`)**:
  - **Eliminación de Filtro Excluyente en Backend**: Se removió la condición restrictiva `e.seleccionado = 'S'` en la consulta de equipos asociados al muestreo en `ficha.service.js`, garantizando que se listen todos los equipos asignados incluso si la aplicación móvil de terreno no alcanzó a marcar el flag de selección.
  - **Sección "Otros Equipos Asignados"**: Se ajustó `FichaDetailView.tsx` para no omitir equipos que carecen de las banderas explícitas `usado_instalacion` o `usado_retiro`, desplegándolos en un bloque dedicado para asegurar la visibilidad de todos los activos asignados.

### 81. Corrección de Bugs Críticos de Datos y Formulario de Equipos (Octubre 2026) 🐛🔧

- **Fix de Protocolo TDS — Normalización de `tienefc`**:
  - `equipo.service.js` — Se detectaron 655 equipos con el valor legado `tienefc='Si'` (2 caracteres) en `mae_equipo`, previo a la normalización a un solo carácter ('S'/'N'). Bindear ese valor crudo contra un parámetro SQL `VarChar(1)` rompía el protocolo TDS con el error *"Data type 0xA7 has an invalid data length or metadata length"*.
  - Se aplicó el helper ya existente `flagSN()` (usado correctamente en `insertHistorialSnapshot`) en los 3 puntos que aún bindeaban el valor crudo: `updateEquipo` (fallback a `current.tienefc`), el archivado a historial dentro de `deleteEquipo`, y `restoreVersion`.
  - Causa raíz reproducida y verificada de forma aislada antes y después del fix contra la base de datos real.
- **Campo "Siguiente Revisión" editable (`EquipoForm.tsx`)**:
  - El `<Input type="date">` de "Siguiente Revisión (Vigente hasta:)" tenía `readOnly` sin ningún `onChange` asociado, impidiendo modificarlo manualmente pese a que su propio texto de ayuda indicaba que era editable. Se agregó el handler correspondiente.
- **Flexibilización de la Validación de Edición (`EquipoForm.tsx`)**:
  - Se eliminó la exigencia de registrar una nueva "Última Verificación" o adjuntar un documento como condición obligatoria para poder guardar una edición de equipo — bloqueaba ediciones simples (ej. corregir el Estado o la Observación) que no implican una revisión real.

### 82. Analizador de Equipos sobre el Inventario Real y Nuevo Analizador de Temperatura (Octubre 2026) 📊🌡️

- **Migración del Parser al Inventario Real (`equipo-excel-import.service.js`)**:
  - Reemplazo de la plantilla genérica original por el parseo directo del inventario real mantenido por el área (**OI-FoGe-21 — Inventario de Equipos Medio Ambiente**, hoja "EQUIPOS MUESTREO"), con detección dinámica de la fila de encabezados (tolerante a cambios en el bloque de membrete superior).
  - **Resolución automática de Tipo / Qué Mide / Unidad de Medida**: el inventario no trae estas columnas — se resuelven por coincidencia exacta de "Nombre de Equipo" contra el catálogo `mae_equipo_catalogo`, con advertencia explícita cuando un nombre no tiene match.
  - **Prioridad entre ciclos de verificación**: el inventario trae dos ciclos distintos (Contrastación Semestral, Mantención Anual); se usa el primero que tenga ambas fechas completas, dejando el campo en `null` (no comparable) si ninguno aplica, para no generar diferencias falsas contra equipos sin fecha real registrada. El fallback hoy/+90 días solo se aplica al crear un equipo nuevo, nunca en la comparación.
  - **Estado Activo/Inactivo derivado del texto**: "Dado de Baja" y "Fuera de Servicio" marcan el equipo como inactivo (antes solo se detectaba "baja"), tanto en el parser como en la sincronización de `habilitado` dentro de `createEquipo`/`updateEquipo`.
  - **Fix de parseo de fechas**: `toYYYYMMDD()` trataba texto no-fecha ("No Aplica", "N/I") como si fuera una fecha válida, generando cientos de diferencias falsas contra la BD — corregido para devolver `null` en esos casos.
- **Nuevo Analizador de Temperatura (`equipo-temperatura-import.service.js`, `EquipoTemperaturaAnalysisModal.tsx`)**:
  - Analizador independiente para el archivo **Resumen Verificaciones Intermedias T°**, que compara Error 0°/15°/30° y Factor de Corrección contra lo almacenado en `mae_equipo`.
  - A diferencia del analizador de equipos, **no crea equipos nuevos** (el archivo no trae nombre/tipo/sede) — solo ofrece actualizar los que ya existen; los códigos no encontrados quedan marcados como advertencia.
  - Nuevo endpoint `POST /api/admin/equipos/import-excel/analizar-temperatura`, protegido por el mismo permiso `EQ_IMPORT_EXCEL`.
- **Acciones Directas de Guardado**:
  - Botones "Subir" (crea el equipo directamente con los datos del Excel, sin pasar por el formulario) y "Actualizar" (update parcial solo con los campos que trae el Excel) por fila, además de "Subir Todo"/"Actualizar Todo" para procesar en lote de forma secuencial.

### 83. Sistema de Filtros, Confirmación de Lotes y Diseño Unificado en Analizadores de Excel (Octubre 2026) 🔍📋🎨

- **Componentes Compartidos (`excelAnalysisShared.tsx`)**: nueva librería de piezas visuales reutilizadas entre ambos analizadores (Equipos y Temperatura) para evitar duplicación.
  - `DiffDetailView`: vista "Ver" con dos paneles lado a lado — "Actual (Base de Datos)" vs. "Nuevo (Excel)" — por cada campo con diferencia, con botón "Volver a resultados" que no reanaliza ni pierde el estado de la lista.
  - `StatCard` clicable: los contadores (Coinciden/Difieren/No existen) funcionan como filtro rápido por estado.
  - `BusquedaFlotante`: botón de lupa que despliega un cuadro de búsqueda (Popover) para filtrar por código o nombre en memoria.
  - `LoteResultadoView`: pantalla de confirmación al terminar un lote ("Subir Todo"/"Actualizar Todo"), con detalle de los ítems fallidos y botón "Reintentar" por fila.
- **Filtros Client-Side**: filtro por sede (Equipos), toggle "Solo con advertencias" y contador de resultados filtrados — todo sobre el array ya cargado en memoria, sin golpear el backend.
- **Confirmación de Lotes con Respaldo en `localStorage`**:
  - El modal bloquea su cierre (`DialogContent` con nuevo prop `showCloseButton`, interceptando `onInteractOutside`/`onEscapeKeyDown`) mientras un lote está en curso, con aviso nativo del navegador (`beforeunload`) ante un cierre accidental de pestaña.
  - El progreso de cada ítem procesado se respalda en `localStorage`; si el navegador se cierra o recarga a mitad de un lote, al reabrir el modal se recupera la pantalla de confirmación con el resultado exacto donde quedó.
- **Alineación Visual con `EquiposPage.tsx`**: badges de estado sin ícono (texto plano, igual que el resto de la app), contenedor de tabla `rounded-xl`/`bg-card`, y estilo de columnas Código/Nombre igualado al de la tabla principal de equipos.

### 84. Integridad Referencial y Prevención de Huérfanos en Equipos (Octubre 2026) 🔗🧹

- **Renombrado en Cascada de `equipo_asociado` (`equipo.service.js`)**: al cambiar el código de un equipo dentro de `updateEquipo`, cualquier otro equipo que lo tuviera guardado como "equipo asociado" se actualiza automáticamente al código nuevo en la misma transacción, evitando que el vínculo quede apuntando en silencio a un código inexistente. Verificado con un par real de la base de datos (renombrado y reversión).
- **Corrección de Anchos de Columna (`sigla`, `equipo_asociado`)**: los 5 caminos de escritura de `mae_equipo` (`createEquipo`, `createEquiposBulk`, `updateEquipo`, `deleteEquipo`, `restoreVersion`) bindeaban `sigla` y `equipo_asociado` con anchos `VarChar` más angostos que las columnas reales (confirmado contra `import_all_equipos.js`), generando el mismo error de protocolo TDS que `tienefc` ante valores reales que los superaban. Corregido a los anchos reales en la tabla principal, y con `clip()` en los inserts a `mae_equipo_historial` (columnas más angostas por diseño).
- **Carga Diferida de Documentos (`EquipoForm.tsx`)**: el documento de mantención ya no se sube al servidor al seleccionarlo, sino recién al guardar el equipo — evita que cancelar el formulario o quitar el documento antes de guardar deje archivos huérfanos en disco.

### 85. Dashboard de Equipos GC, Calendario de Vencimientos y Filtrado GEM por Empresa (Octubre 2026) 📊📅🔬

- **Dashboard de Equipos de Gestión de Calidad (`GcEquiposDashboardPage.tsx`, `EquiposDashboard.tsx`)**:
  - Nueva vista de analítica y métricas para el inventario de equipos en GC: total de equipos, activos vs. inactivos, conteo de vencidos y por vencer en los próximos 30 días, y desglose por sede y categoría.
- **Calendario Mensual Interactivo de Vencimientos (`GcCalendarioVencimientosPage.tsx`)**:
  - Vista de calendario por mes con badges cromáticos de estado (*Vencido*, *Por vencer*, *Vigente*), panel lateral de detalle del día seleccionado y buscador rápido por código, nombre o responsable.
  - Accesos directos integrados en el Hub de Gestión de Calidad (`AdminGcHub.tsx`) y enrutamiento central (`DashboardPage.tsx`).
- **Auto-extracción de Sigla y Correlativo (`equipo.service.js`)**:
  - En la creación de equipos, si no se especifican explícitamente `sigla` o `correlativo`, se extraen automáticamente mediante regex del código institucional (ej. `BAT.222/MA.PM` → sigla: `BAT`, correlativo: `222`).
- **Mejoras en Visualización de Documentos de Equipos (`EquiposPage.tsx`)**:
  - Optimización del diálogo de previsualización de documentos adjuntos (PDFs e imágenes) con botón de descarga directo y layout ajustado.
- **Filtrado de Muestreos Ejecutados para Usuarios GEM (`ficha.controller.js`, `ficha.service.js`)**:
  - Detección del rol GEM en el usuario autenticado para filtrar los muestreos ejecutados (`getMuestreosEjecutados`) únicamente según sus empresas cliente asignadas en `rel_usuario_empresa_asignada`.

### 86. Modalidades de Control de Fechas por Tipo de Equipo y Nuevos Filtros (Noviembre 2026) 🗓️🔍🔧

- **Reglas por tipo de equipo (`reglasControlEquipo.js`, con tests)**: fuente única para backend y formulario, definida a partir del inventario OI-FoGe-21 (36 tipos de equipo). Cada equipo rige por **una** modalidad y `Ultima_verificacion` / `Siguiente_verificacion` guardan las fechas de esa modalidad:
  - `MANTENCION_ANUAL` (12 meses): muestreador automático; molinete (opcional).
  - `CONTRASTACION_SEMESTRAL` (6 meses): sonda de caudal (por defecto); molinete (por defecto).
  - `VERIFICACION_TRIMESTRAL` (3 meses): pH, oxígeno disuelto, multiparámetro, termocupla; sonda de caudal (opcional).
  - `CALIBRACION_ANUAL` (12 meses): termómetro patrón y sonda termómetro patrón.
  - `SIN_VENCIMIENTO`: complementos (baterías, botellas, cargadores, cables, etc.); no generan vencimientos y solo se dan de baja manualmente.
  - Sonda de caudal y molinete son a elección y excluyentes: solo rige la modalidad elegida. La próxima fecha se calcula por meses de calendario (31-ago + 6 meses = 28/29-feb).
- **Migración `add_modalidad_control_equipo.sql`**: agrega `modalidad_control` a `mae_equipo` y `mae_equipo_historial` y rellena los equipos existentes según su nombre. Es idempotente; sin ella el sistema sigue funcionando como antes.
- **Backend (`equipo.service.js`, `equipo-excel-import.service.js`)**:
  - Al crear, editar o restaurar un equipo se guarda la modalidad que le corresponde por nombre.
  - Nuevo estado de vigencia `sin_vencimiento`; los complementos nunca cuentan como vencidos. La definición del estado de vigencia quedó en una sola función (`estadoVigenciaCase`) compartida por el listado, el resumen de calidad y el filtro.
  - Nuevo endpoint `GET /api/admin/equipos/reglas-control` con modalidades, frecuencias y familias.
  - El importador de Excel respeta la regla de cada tipo (los termómetros patrón se leen como calibración anual; los complementos entran sin fechas).
- **Formulario de equipos (`EquipoForm.tsx`)**: bloque "Control de fechas del equipo" con selector para sonda de caudal y molinete; la siguiente fecha se recalcula con la frecuencia de la modalidad y los complementos no exigen fecha de vencimiento.
- **Gestión de Equipos (`EquiposPage.tsx`)**:
  - Filtros nuevos en el panel lateral: Control de fechas, Estado de vigencia, Familia (9 grupos) y Documento adjunto, combinables entre sí.
  - Botonera de pestañas rediseñada con el mismo estilo segmentado de los demás listados; Dashboard y Calendario quedan aparte y no usan la búsqueda ni los filtros.
  - Título del panel y botón de limpiar alineados con el resto de las secciones.
  - El Calendario de Vencimientos y el Dashboard tratan a los complementos como "Sin vencimiento".
  - Nueva pestaña **Plan** (`EquiposPlanificacion.tsx`): revisiones que vencen por mes y sede según el tipo de control, con las atrasadas aparte.
  - La columna Vigencia muestra bajo la fecha el tipo de control de cada equipo.
- **Tareas automáticas y consistencia**: la inactivación diaria, los avisos de vencimiento y el contador del panel excluyen a los complementos "sin vencimiento" (`sinVencimientoSql.js`). Al crear un equipo el código no puede repetirse (tampoco con equipos dados de baja ni dentro de un mismo lote). El Excel de exportación suma las columnas "Control de fechas" y "Familia".
- **Solicitudes que cambian un equipo (`solicitudEquipo.service.js`, `AplicarSolicitudDialog.tsx`)**: al aceptar una solicitud de Traspaso, Baja, Extensión de vigencia o Reporte de problema, Calidad llega de inmediato a Gestión de Equipos. Pantalla dividida: a la izquierda lo que hay que cambiar y la observación escrita al aceptar; a la derecha el equipo con los campos que cambian en verde. **Actualizar** aplica los cambios (en un traspaso también en los equipos asociados), deja esa observación fechada debajo de las anteriores y marca la solicitud como realizada; después de un traspaso se abre la ficha de entrega, cuyo responsable de entrega y de área se eligen entre Pablo Flores, Mario Jofré, Gastón Teneb y Carlos Gamboa.
- **Fichas enviadas a firmar (`fichaFirma.service.js`, `FirmasPendientesView.tsx`, migración `add_firmas_pendientes_fichas.sql`)**: quien prepara la ficha de entrega la revisa y la envía; el responsable de entrega y el de área reciben una solicitud en Solicitudes > Firmas pendientes (y una notificación), ven la ficha sin opción de guardar ni imprimir y firman en pantalla, con su firma registrada o con el celular (QR). Cuando firman todos, la ficha se guarda en el archivo de documentos de Gestión de Calidad y a quien la preparó le llega un aviso.
- **Importador de Excel**: si el Excel trae un equipo Activo y el sistema lo tiene Inactivo por vigencia vencida sin fechas nuevas, el análisis muestra una alerta explicando por qué no se mantendría activo (`activacionEquipo.js`).

### 87. Mejoras de Gestión de Calidad según «Avance y Observaciones» (Noviembre 2026) 📑🧰✅

- **Verificación de Temperatura**: los equipos dados de baja ya no se listan ni se les crea ficha (solo Operativos y Fuera de Servicio). Con un termómetro patrón elegido, sus antecedentes quedan fijos (solo se completa lo que falta) y el Intervalo de Indicación es siempre «1 Minuto». Un equipo Fuera de Servicio o Dado de Baja puede guardarse con vigencia vencida.
- **Revisión documental (`revisionDocumental.service.js`, migración `add_revision_documental.sql`)**: sección propia en G. Calidad con la fecha de revisión de cada año (cada una rige hasta el día anterior a la siguiente). La «Fecha Revisión» del encabezado de las fichas sale de ahí; el historial usa la de su año. Sin la migración se usan 26/12/2023, 06/01/2025 y 12/01/2026.
- **Historial (OI-FoGe-24)**: las observaciones se asignan al periodo de la revisión que regía ese día (no al año calendario), incluye las de los equipos asociados (comparten historial) y el PDF ya no lleva la línea «Equipo / Código interno / Año» sobre la tabla.
- **Nuevo Equipo (`GcNuevoEquipoPage.tsx`)**: pantalla aparte del inventario, con «Equipo existente» (código correlativo automático) y «Equipo nuevo» (se digita el código `SIGLA.NN/MA.SEDE` y se reconocen sigla y correlativo). El botón de crear se quitó de Equipos. Menú lateral de G. Calidad: `add_menu_gc_nuevo_equipo_revision.sql`.
- **Puesta en Marcha (`puestaMarcha.service.js`, `GcPuestaMarchaPage.tsx`, migración `add_puesta_en_marcha.sql`)**: registro propio del formulario OI-FoGe-42. Se cita el equipo y la fecha (el resto sale del inventario); tipos: equipo nuevo, retorno de servicio externo, cambio de sede y reactivación; Recepción Cumple / No cumple con Funcionamiento Operativo / No operativo automático; patrón de referencia obligatorio si cumple (equipo o buffer 4.0 / 7.0 / 10.0); verificación de temperatura o de caudal vinculable; documentos adjuntables después. La verifica y valida otra persona del área contraria (Técnica ↔ Calidad): con las dos firmas queda aprobada y entra al historial del equipo. No cambia el estado del equipo (eso se decide en el inventario).
- **Formulario OI-FoGe-42 (`FichasEquipoDialog.tsx`)**: Estado de recepción Cumple / No Cumple y Funcionamiento Operativo / No Operativo (automático según la recepción), «Se registra» se marca solo al llenar cada parte, atajos de buffer 4.0 / 7.0 / 10.0 en el patrón de referencia y, arriba, las puestas en marcha ya realizadas al equipo (`PuestasMarchaEquipo.tsx`).
- **Inventario de Equipos**: «Equipos» / «Gestión de Equipos» pasa a llamarse **Inventario de Equipos** (título, ruta, hub, ayuda y menú lateral: `rename_menu_inventario_equipos.sql`).
- **Verificación de T°**: un equipo dado de baja no aparece al crear fichas (no hay casilla para marcarlo) y el servidor lo rechaza con un mensaje explícito.
- **Una sola vía para la puesta en marcha**: en el Inventario de Equipos, «Recepción y puesta en marcha (OI-FoGe-42)» abre el módulo Puesta en Marcha con el equipo ya elegido (`PuestaMarchaEquipoDialog.tsx`): sus puestas en marcha, registrar una nueva y firmarla. El formulario libre queda como «Formulario libre (sin registro)», con aviso de que no crea registro ni escribe en el historial, y sin pedir reemplazar la ficha del año (un equipo puede tener varias). Al aprobarse, el OI-FoGe-42 firmado se guarda también en el Archivo de Fichas (con quién realizó y quién validó). Si al aprobar falla la escritura en el historial, se reintenta al abrir la puesta en marcha. El autocompletado del formulario libre ignora las líneas que escribe el módulo.
- **Encabezado de cada documento (Revisión documental, migración `add_documentos_control.sql`)**: la sección administra la Versión, la Fecha Vigencia y la Fecha Revisión de cada formulario (OI-FoGe-22, 24, 36, 39 y 42), que salen en los PDF. La Fecha Revisión es la revisión anual vigente o, si el documento se modificó a mitad de año, su revisión propia (hasta que la revisión anual siguiente la reemplace). Las fichas ya guardadas no cambian. Sin la migración se usan los valores actuales de cada formulario.
- **Nueva puesta en marcha con vista previa**: el diálogo queda en dos columnas, con el formulario a la izquierda y el OI-FoGe-42 a la derecha, que se regenera mientras se llena (`POST /api/puestas-marcha/vista-previa`, no guarda nada). Ahora registra también los ítems del formulario (caja, embalaje, manual, cable, accesorios, otros, interruptor, comandos y encendido, con «Todo conforme»), que salen en el PDF (migración `alter_puesta_marcha_items.sql`; sin ella se registra igual, sin esos ítems).
- **G. Calidad responsiva**: en el celular, Puesta en Marcha, Revisión documental y el Archivo de Fichas muestran tarjetas en vez de tablas (el Archivo, hasta escritorio); filtros, pestañas y botones de sede se deslizan de lado en vez de amontonarse; el calendario de vencimientos muestra puntos de color por día (tocarlos abre los equipos del día); el Dashboard usa el encabezado común; los botones de cada muestreador pasan a una segunda fila. El diálogo base (`components/ui/dialog.tsx`, toda la aplicación) deja margen a los lados y hace scroll si su contenido es más alto que la pantalla. La ruta de navegación muestra el nombre del Dashboard, el Calendario y el Archivo en vez de su identificador interno.
- **Definiciones de Gestión de Calidad (respuestas a las consultas de desarrollo)**:
  - *Puesta en Marcha*: las tres partes del formulario se marcan siempre; el estado de recepción y el funcionamiento los elige quien registra (puede no cumplir y quedar operativo); firman por Calidad su personal y por Medio Ambiente los roles Área Técnica MAM, Coordinación MAM y Gerencia Técnica, o un muestreador con competencias (con su firma registrada o dibujada); el patrón de referencia se elige de la lista de equipos patrón (termómetros patrón, molinetes, muestreadores automáticos) o se escribe el buffer. Ya aprobada, solo Calidad la edita (con motivo), adjunta o quita documentos; un documento adjuntado después con su observación complementa la línea del historial, y los cambios internos quedan en el registro de uso (App_Audit_Log), visible solo para Calidad en el detalle. Migración `alter_puesta_marcha_adjunto_obs.sql`.
  - *Revisión documental*: se administran los documentos de equipos OI-FoGe-22, 23, 24, 30, 36, 39 y 42 (nombre editable); una versión nueva lleva la Fecha Vigencia y la Fecha Revisión a la fecha del cambio, hasta que la revisión anual siguiente la alinee.
  - *Nuevo Equipo*: el tipo nuevo exige el código SIGLA.NN/MA.SEDE con sigla de 3 letras que no use otro tipo y la sede del equipo (`utils/codigoEquipo.js`, con tests); al crearlo queda en el catálogo para que los siguientes equipos iguales tomen el correlativo automático. El formulario avisa los documentos que exige la norma (certificado de calibración en lo que mide temperatura; certificado o verificación semestral inicial en sondas de caudal; informe técnico y puesta en marcha obligatoria en muestreadores automáticos).
  - *Cambio de sede*: el código se mantiene y solo cambia la sede final (MAU.01/MA.PM → MAU.01/MA.VI); el historial registra el cambio con quién lo solicitó y el motivo. La ficha técnica anterior se conserva y la más reciente se marca «Ficha actual».
- **Verificación Sonda Caudal (OI-FoGe-30) digitalizada** (`verificacionCaudal.service.js`, `GcVerificacionCaudalPage.tsx`, migración `add_verificacion_caudal.sql`): sección en G. Calidad para verificar las sondas de caudal contra el molinete. Se anotan el caudal de referencia (L/s o m³/h) y hasta 10 lecturas de la sonda; el sistema calcula el caudal promedio, el % de desviación y el índice (caudal menor / caudal mayor) con su grado de correlación, y se acepta un índice > 0,90 (±10 %) (`utils/verificacionCaudal.calc.js`, con tests). Formulario en dos columnas con vista previa del PDF en vivo; se guarda en borrador y el V°B° (Calidad o Medio Ambiente) la aplica al equipo: si cumple, registra la última y la próxima verificación (según el control de fechas del equipo, semestral o trimestral) y extiende la vigencia; si no cumple, el equipo pasa a Fuera de Servicio. Queda una línea en el historial y el PDF firmado en el Archivo de Fichas. En Puesta en Marcha, la verificación de caudal vinculada se elige de las que tienen V°B° (o, de respaldo, código y fecha de una hecha fuera del sistema).
- **Habilitación para la verificación de temperatura** (`utils/habilitacionVerifTemp.js`, con tests; migración `alter_equipo_habilitado_verif_temp.sql`): en Verificación de Temperatura aparecen siempre los equipos Operativos; los Fuera de Servicio y Dados de Baja solo si Gestión de Calidad los habilitó desde el Inventario de Equipos (acción «Habilitar para verificación de T°», que queda en la auditoría y se marca con «Verif. T°» junto al estado). Sin la migración, los Fuera de Servicio y Dados de Baja no aparecen.
- **Permisos de Gestión de Calidad** (`utils/permisosCalidad.js`, migración `add_permisos_gestion_calidad.sql`): las acciones que dependían del nombre del rol pasan a asignarse en Configurar rol / permisos: `GC_PM_FIRMA_CALIDAD` y `GC_PM_FIRMA_TECNICA` (firmar la Puesta en Marcha por cada parte), `GC_PM_EDITAR` (editarla, documentos de una aprobada y registro interno), `GC_CAUDAL_VOBO` (V°B° de la verificación de caudal) y `GC_CREAR_TIPO` (registrar un tipo de equipo nuevo). La migración se los da a los roles que ya hacían cada acción; mientras no se ejecute, rige el nombre del rol. El backend los lee de la base en cada acción; el formulario (casilla de tipo nuevo) los toma de la sesión.
- **N° de documento de compra obligatorio**: mientras no se trabaje con Adquisiciones, Gestión de Calidad ingresa el N° de documento (factura u orden de compra) al crear un equipo; el formulario y el servidor lo exigen (la subida del inventario en Excel carga lo que traiga).
- **🔜 A mejorar en el futuro**: la secuencia que se escribe en el historial al aprobar una puesta en marcha (fecha, acción, conector, vinculación) es una primera versión y se detallará más adelante; toda su redacción está en `lineaHistorial` (`puestaMarcha.service.js`). Tampoco está definido cómo se registran las modificaciones posteriores (hoy los documentos adjuntados después no entran al historial). Otras ideas del documento sin implementar: conexión con Adquisiciones (que el equipo tome los datos de la factura u orden de compra) y apartado documental ampliado a todos los documentos de Medio Ambiente.

### 88. G. Calidad por subcategorías y mejoras según «Observaciones app» (Noviembre 2026) 🧭🧰📋

- **Menú de G. Calidad por subcategorías** (migración `add_menu_link_subgrupo.sql`): nueva columna `subgrupo` en `mae_menu_link` (editable en la administración del menú). En el sidebar, G. Calidad muestra **G.C. MAM** (Medio Ambiente) y **G.C. LAB** (Laboratorio), cada una con su pantalla de tarjetas (`gc-hub-mam` / `gc-hub-lab`, `AdminGcHub.tsx`), y **Muestreadores** como enlace directo. Las tarjetas de G.C. MAM se agrupan en Equipos, Verificaciones y Documentación (`HubGrid` acepta `grupo`, en dos columnas en pantallas anchas). Laboratorio queda pendiente de definir.
- **Ruta y «Volver» en G.C. MAM**: las pantallas de Medio Ambiente (Inventario, Nuevo Equipo, Puesta en Marcha, Dashboard, Calendario, Verificaciones, Archivo de Fichas y Revisión documental) muestran «Inicio / G. Calidad / G.C. MAM / …» y «Volver» lleva al panel de tarjetas.
- **Inventario de Equipos**: orden «Últimos equipos creados». **Revisión documental**: la confirmación de eliminar una revisión usa un diálogo propio en vez del del navegador.
- **Alta de equipo según Gestión de Calidad** (migración `add_mejoras_calidad_observaciones.sql`):
  - Al crear ya no se piden Error 0/15/30 ni Fecha dado de baja; el «Factor de corrección» se reemplaza por **¿Requiere verificación?** (Temperatura, Caudal, Cloro, Oxígeno, Funcionamiento). Cloro y Oxígeno son la verificación diaria en terreno: solo se registra.
  - **La vigencia nace con la Puesta en Marcha**: un equipo creado en la app nace Fuera de Servicio, sin vigencia y «pendiente de puesta en marcha» (`mae_equipo.pendiente_pm`), con sus requisitos (`mae_equipo.requisitos`). Al aprobar la Puesta en Marcha se calcula la vigencia: mantención anual y contrastación semestral desde la fecha de la PM; calibración anual de patrón desde la fecha del informe del proveedor (`mae_puesta_marcha.fecha_calibracion`); la trimestral la fija la Verificación de Temperatura. Los equipos anteriores a la app (y los importados desde Excel) conservan su estado y fechas.
  - Inventario, dashboard y calendario muestran «Pendiente de PM» y no lo cuentan como vencido; nuevo filtro de vigencia.
  - **Influencia y justificación por tipo** en `mae_equipo_catalogo`, cargadas desde la hoja «Influencia» del OI-FoGe-21 (37 tipos): se completan solas y no se editan, salvo en un tipo nuevo. Marca, modelo y proveedor sugieren los valores del inventario (variantes unificadas). El documento de compra sigue siendo texto libre.
  - Creación masiva: N° de serie por equipo, sin vigencia.
- **Puesta en Marcha**: patrón de referencia solo termómetros patrón y molinetes (o «No aplica»); los buffers se escriben en la Observación; nuevo tipo **Recepción por asignación a muestreador**.
- **Fichas**: ficha técnica con observación por defecto «Responsable del Equipo, Jefe Técnico de Medio Ambiente» y autorización de uso por cargos de Medio Ambiente; la de un código anterior aparece como **OBSOLETO**. Ficha de entrega con los datos del inventario de solo lectura; la fecha de recepción se completa con la firma de quien recibe (también al enviar a firmar); la recepción queda en el historial y se ofrece registrar la Puesta en Marcha por recepción (aviso `PuestaMarchaRecepcion`). Responsable de área: solo Pablo Flores y Mario Jofré (el backend lo exige).

### 89. Módulo Integral de Auditorías Internas ISO 17020 y Seguimiento de Firmas (Noviembre 2026) 📑🔍✅

- **Seguimiento de Firmas de Fichas de Entrega (`FirmasPendientesView.tsx`, `UniversalInbox.tsx`)**:
  - Nueva carpeta y pestaña de **Seguimiento de firmas** en Solicitudes (URS) exclusiva para usuarios con permiso `GC_SEGUIMIENTO_FIRMAS` (o rol Calidad/Informática).
  - Permite monitorear el estado global de firmas de todas las fichas emitidas, con buscador en tiempo real, filtro por estado (*Todas*, *Pendientes*, *Completas*, *Canceladas*) y panel resumen de firmas pendientes por persona.
  - Endpoints backend en `fichaFirma.routes.js` y `fichaFirma.service.js`: `GET /api/firmas-fichas/seguimiento` y `GET /api/firmas-fichas/seguimiento/acceso`. Migración SQL: `add_permiso_seguimiento_firmas.sql`.
- **Programa Anual de Auditorías Internas (OI-FoGe-07) (`GcProgramaAuditoriaPage.tsx`, `calidadPrograma.service.js`)**:
  - Matriz anual por elemento del sistema de calidad (ISO 17020) vs. meses (Enero a Diciembre).
  - Catálogo de elementos ISO en `mae_gc_iso_elemento` (referencias 4.1 a 8.8) con soporte para agregar elementos propios o dar seguimiento a auditorías previas.
  - Guardado del programa anual (`mae_gc_programa_auditoria` y `mae_gc_programa_item`), generación de PDF oficial OI-FoGe-07 y vista previa interactiva en vivo sin guardar.
  - Creación directa de auditoría interna a partir de un mes programado con bloqueo del ítem.
- **Auditorías Internas — Plan, Reunión y Hallazgos (`GcAuditoriasPage.tsx`, `calidadAuditoria.service.js`)**:
  - **Plan de Auditoría (OI-FoGe-08)**: Folio correlativo anual (`AI-AAAA-NN`), objetivos, alcance, auditor líder, fecha y agenda detallada por horario, área, criterio y auditor. Generación de PDF y vista previa.
  - **Reunión Inicial y Final (OI-FoGe-10)**: Registro de fechas, aspectos tratados y lista de participantes/asistentes con opción de firma digitalizada y generación de PDF.
  - **Hallazgos de Auditoría (OI-FoGe-09)**: Hojas de trabajo por área/proceso con evaluación de requisitos (Conforme, No Conforme, Observación), detalle de evidencias y generación de PDF oficial.
  - **Informe de Auditoría (OI-FoGe-11)**: Conclusiones, resumen cuantitativo de conformidades / NC / observaciones y emisión de informe final en PDF.
- **Acciones Correctivas (OI-FoGe-02) (`GcAccionesCorrectivasPage.tsx`, `calidadAccionCorrectiva.service.js`)**:
  - Apertura automática de Acción Correctiva (`mae_gc_accion_correctiva`) directamente desde una No Conformidad (NC) detectada en hallazgos de auditoría (o apertura manual independiente con folio `AC-AAAA-NNN`).
  - Metodología de análisis de causa raíz (técnica aplicada, 5 Porqués, espina de pescado), corrección inmediata, plan de acción propuesto, responsable y plazos.
  - Seguimiento periódico con evaluación de cumplimiento de plazos, evaluación de eficacia, verificación de eliminación de causa raíz, levantamiento de la NC y cierre formal con PDF oficial OI-FoGe-02.
- **Archivo y Listado de Quejas y Apelaciones (OI-FoGe-06) (`GcListadoQaPage.tsx`, `calidadArchivo.service.js`)**:
  - Sincronización y archivo local en `mae_gc_qa_archivo` de quejas y apelaciones que se cierran en ADLWeb.
  - Generación del Listado Oficial consolidado OI-FoGe-06 en PDF con filtros por año y tipo (Queja o Apelación).
- **Seguridad RBAC y Migraciones SQL**:
  - Nuevos permisos atómicos en `permisosCalidad.js`: `GC_AUDITORIAS` (ver) y `GC_AUDITORIAS_EDITAR` (crear/modificar).
  - Migración completa idempotente `add_calidad_auditorias.sql` con las 10 tablas del sistema de calidad. Rutas montadas en `/api/calidad`.

### 90. Aprobación por áreas, Traspaso de Equipos, Programa de Mantención y ajustes de G. Calidad (Noviembre 2026) ✅🔁🧰

- **Puesta en Marcha con aprobación por áreas** (`puestaMarcha.service.js`, `GcPuestaMarchaPage.tsx`, migración `add_puesta_marcha_evento.sql`): la crean Área Técnica (Mario Jofré, Pablo Flores) o Gestión de Calidad y siempre la aprueba **el área contraria**, con la firma de otra persona (Informática es la excepción y puede firmar las dos partes). El área sale del permiso de quien crea (`GC_PM_FIRMA_TECNICA` / `GC_PM_FIRMA_CALIDAD`); solo quien tiene los dos la elige.
  - **Rechazar**: el área que aprueba rechaza con **observación obligatoria**; la puesta en marcha vuelve a quien la creó, que **corrige la misma y la reenvía** (`POST /api/puestas-marcha/:id/rechazar` y `/:id/reenviar`). Estado nuevo `RECHAZADA` (cabe en la columna actual).
  - **Anular**: quien la creó (o Calidad con permiso de edición) la anula con observación obligatoria, también estando rechazada. Una aprobada no se anula.
  - **Registro de pasos** (`mae_puesta_marcha_evento`): creada, firma, rechazo, corrección, reenvío, anulación y aprobación, con quién, cuándo y su observación; se ve en el panel «Registro» del detalle. Solo lo aprobado entra al historial del equipo.
  - **Avisos**: al crear o reenviar, al área que aprueba; al aprobar o rechazar, a quien la creó; al anular, al área que debía aprobar.
- **Verificación de caudal con envío al V°B°** (`verificacionCaudal.service.js`, `GcVerificacionCaudalPage.tsx`): Área Técnica la llena (Borrador) y la **envía al V°B°** (`POST /api/verificaciones-caudal/:id/enviar-vobo`); queda «Pendiente V°B°», ya no se edita y Gestión de Calidad recibe el aviso. El V°B° lo da **solo Gestión de Calidad** y solo sobre las enviadas; al firmarse se aplica al equipo como antes. Filtro «Pendientes V°B°» e indicador en el dashboard de caudal. `GC_CAUDAL_VOBO` se quitó a Área Técnica MAM, Coordinación MAM y Gerencia Técnica (la regla de respaldo de `permisosCalidad.js` también queda solo para Calidad).
- **Área Técnica en la unidad Medio Ambiente**: Puesta en Marcha y Verificación Caudal se agregaron al menú de **Medio Ambiente** (bajo Muestreadores, `mae_menu_link`), visibles con `GC_PM_FIRMA_TECNICA` / `GC_PM_FIRMA_CALIDAD`. Área Técnica ya no ve el módulo Gestión de Calidad. Las pantallas, el breadcrumb, «Volver» y los avisos se adaptan al módulo desde el que se entra.
- **Traspaso de Equipos** (`GcTraspasosPage.tsx`, `fichaFirma.service.js`): tarjeta nueva en G.C. MAM con las fichas de entrega (OI-FoGe-36) de cada traspaso y sus firmas (Recibe / Entrega / Área), filtros *En proceso*, *Completados* y *Cancelados*, PDF y «Nuevo traspaso» con buscador de equipos (`GET /api/firmas-fichas/traspasos`). Un traspaso en proceso se puede **anular con observación obligatoria** (`POST /api/firmas-fichas/traspasos/:id/anular`); queda quién anuló y se avisa a los firmantes pendientes y a quien lo envió.
- **Traspaso → Puesta en Marcha**: al enviar a firma una ficha de traspaso se pregunta «¿Realizar la puesta en marcha?» (Sí / No). Con Sí se abre la Puesta en Marcha por asignación con el equipo, la fecha y la observación ya completos.
- **Quien recibe cuenta como firma**: en el seguimiento de firmas, «Enviadas», el detalle y el contador «x de y», el responsable del equipo cuenta como la primera firma (antes una ficha mostraba «0 de 2» en vez de «0 de 3»). Si se le pidió aceptar la ficha en ADL SAMPLING, manda esa respuesta; si no, la firma que trae la ficha (sin contarla dos veces).
- **Firmas proporcionales en los PDF** (`fichasEquipo.pdf.js`): toda firma se recorta de su lienzo vacío antes de dibujarse (ignorando puntitos sueltos en los bordes), así el trazo llena su casilla. En la ficha de entrega, la casilla «FIRMA» de quien recibe es más alta cuando hay firma. Dependencia `pngjs` declarada en `package.json`.
- **Programa de Mantención y Calibración Externa (OI-FoGe-23)** (`programaMantencion.service.js`, `programaMantencion.pdf.js`, `ProgramaMantencionDialog.tsx`): se arma solo desde el inventario y las revisiones registradas, por año, con las X en el mes de cada revisión y su proyección (trimestral, semestral o anual en meses calendario), MOD+SOD y MPA+SON en una fila, y exclusión de dados de baja y de equipos que aún no ingresan. Se abre desde Inventario > Plan y desde Revisión documental; se descarga o se guarda como versión oficial (`/api/programa-mantencion`).
- **Historial por año (OI-FoGe-24)**: cada observación tiene un lápiz para **corregirla en el mismo lugar**, sin crear una línea nueva (`PUT /api/admin/equipos/:id/fichas/historial/observacion`). Debe conservar su fecha; si la línea es de un equipo asociado, se corrige en ese equipo, y la versión anterior queda en el historial de cambios.
- **Ver formato de ficha** (`BotonFormatoFicha.tsx`): botón en las pantallas de G. Calidad que muestra el formulario en blanco con el encabezado vigente de Revisión documental, sin guardar nada.
- **Visible para muestreadores por tipo** (`utils/visibilidadMuestreador.js`, migración `add_visible_muestreador_catalogo.sql`): la marca se define una vez por tipo en el catálogo y se copia a cada equipo al crearlo, editarlo o subir el Excel. En la carga del inventario manda la columna del Excel si dice Sí o No; vacía, se conserva la del equipo, y si este no tiene, sale de su tipo.
- **Eliminación definitiva de equipos de informática**: un computador o PC ya no queda bloqueado por sus fichas anuladas; esas fichas se borran con el equipo y su resumen queda en el registro de la eliminación.
- **Consultas de equipo**: las notificaciones de una solicitud solo llegan a quien la gestiona (o al destino de una derivación), y quien no participa la ve **solo lectura**, sin poder escribir en su chat (`canActOnRequest` en `addComment`).
- **Nombres completos**: «Gestión de Calidad», «Gestión de Calidad Medio Ambiente» y «Gestión de Calidad Laboratorio» en menú, paneles, rutas y avisos.

### 91. Contrataciones (esquema `rhu`), perfiles de sede, V°B° de verificaciones y ajustes de Gestión de Calidad (Diciembre 2026) 🧑‍💼🔐✅

**Equipos, verificaciones y Puesta en Marcha**
- **Rol «Muestreador Sede»** (rol 28): usuarios de las sedes Villarrica y Aysén limitados a sus propios equipos por el alcance (`rel_usuario_alcance_equipo`, `utils/alcanceEquipos.js`). Tipos de alcance: `SEDE` (todos los equipos de una sede, ej. `AY`), `RESPONSABLE` y `MUESTREADOR` (equipos a cargo de ese muestreador). Ven Inventario (solo lectura), Calendario de Vencimientos y Verificación de Temperatura, que firman con su propio muestreador.
- **V°B° de Gestión de Calidad en las verificaciones**: la verificación de temperatura firmada por el muestreador queda `PENDIENTE_VOBO`; recién con el V°B° se aplica al equipo y queda `FIRMADA`. Si Calidad la rechaza, queda `RECHAZADA` y se crea otra en borrador.
- **Equipo fuera de servicio hasta completar el proceso**: un equipo entregado queda fuera de servicio hasta que firman quien recibe y quien entrega, y hasta que Gestión de Calidad aprueba su Puesta en Marcha. Un equipo con fecha de baja se da de baja solo al llegar esa fecha.
- **Puesta en Marcha al muestreador**: al firmar la recepción del equipo, el muestreador recibe la Puesta en Marcha «Por rellenar» en ADL SAMPLING; después la firma el Área Técnica y Gestión de Calidad da el visto bueno. El aviso de una puesta en marcha abre directamente ese registro.
- **Historial por año (OI-FoGe-24)**: las observaciones se pueden eliminar con motivo, cambiar de año al corregir su fecha y revisar en un registro interno de eliminadas. Los muestreadores con alcance lo ven **solo en lectura** (años, observaciones y PDF), sin agregar, editar, eliminar ni guardar (`FichasEquipoDialog` con `soloLectura`); el backend ya lo limitaba a su alcance.
- **Archivo de Fichas**: cada ficha de entrega se mantiene al día en el archivo a medida que se firma.
- **Exportar a Excel**: el inventario de equipos y el resumen de temperaturas se exportan en los mismos formatos que se suben para el análisis.

**Formularios y documentos**
- **Formularios de terreno** OI-FoGe-26, OI-FoMa-03 y OI-FoMa-19 impresos con el diseño de sus documentos Word; OI-FoGe-30 sin la tabla Elaboró/Revisó/Aprobó y con «ADL ONE» en el pie del documento controlado. Formularios previos a la visita que llena el muestreador e historial de solicitudes.
- **Documentos protegidos de Calidad**: visor de documentos protegidos; Informática y administradores los agregan y quitan desde la pantalla Documentos.
- **Resumen de Calidad de Medio Ambiente** en la página de inicio.
- **Informes de laboratorio por análisis** con sufijo de versión de la OI (se pueden ingresar antes de que el muestreo tenga OI), botón único **Exportar** (PDF o Excel) para fichas y calendario, historial de firmas, chat en vivo de solicitudes para muestreadores y mensajes de validación en español.

**Manual de usuario (Inicio → Abrir manual)**
- Contenido en `frontend-adlone/src/features/manual/manual.json`; pantalla `ManualUsuarioPage.tsx`. **Cada perfil ve lo mismo que su menú**: cada pantalla del manual lleva `requiere.pantallas` (las opciones del menú que la abren, ids de `mae_menu_link` o de los paneles con tarjetas) y solo se muestra si alguna está en el menú del usuario. El panel de Equipos usa la misma regla que el manual (`features/admin/utils/equiposVisibles.ts`).
- `requiere.permisos` (alguno de esos permisos), `requiere.calidad` (sistema de calidad, sin MAM) y `requiere.areaCalidad` (cualquier área de Gestión de Calidad, MAM incluida) afinan por dentro. Cada **tarea** puede llevar su propio `requiere` con el permiso del botón que usa: quien no lo tiene no ve esa tarea.
- `rutas` y `capitulos` por módulo: si el usuario llega a la pantalla solo por otro módulo, ve esa ruta y la pantalla se ubica en ese capítulo (ej. Área Técnica ve Puesta en Marcha, Verificación Caudal y Muestreadores en Medio Ambiente).
- Al agregar una pantalla al menú o un permiso a un botón, agregar o ajustar aquí su `requiere`.

**Contrataciones (Gestión de Calidad → Contrataciones)**
- **Ruta de ingreso de 11 pasos** (`utils/rutaIngreso.js`, espejo en `frontend-adlone/src/features/admin/utils/rutaIngreso.ts`): las 38 fichas OI-FoGe-Rhu ordenadas por paso y por cargo, con las reglas de avance (entrevista, rondas de Rhu-06, monitoreo Rhu-39 en el paso 11 para todos los cargos y reentrenamiento si no cumple). Tests en `rutaIngreso.test.js`.
- **Esquema SQL `rhu`** (migraciones, en este orden: `add_esquema_rhu_contrataciones.sql`, `add_rhu_contratacion_documento.sql`, `add_rhu_contratacion_enmienda.sql` y `add_rhu_contratacion_registro_previo.sql`): `rhu.contratacion`, `rhu.contratacion_formulario`, `rhu.contratacion_documento` y `rhu.contratacion_enmienda`, separados de las fichas de equipos y de Medio Ambiente. Cada contratación tiene su carpeta y su **expediente** se descarga en ZIP (`utils/zip.js`).
- **Enmendar un formulario completado**: un formulario completo queda en solo lectura. Si tiene un error, **solo Gestión de Calidad** (roles de Gestión de Calidad; Informática también, por soporte) lo corrige con el botón **«Enmendar»**, con un **motivo obligatorio** (mínimo 10 caracteres). El formulario sigue completo, con su fecha original, y no cambia el paso del proceso. Cada enmienda queda en `rhu.contratacion_enmienda`: quién, cuándo, por qué, qué campos cambió y el formulario como estaba antes (confidenciales cifrados). El historial se ve bajo el formulario. Al eliminar un proceso, sus enmiendas se eliminan con él. Endpoint `POST /api/contrataciones/:id/formularios/:idFormulario/enmendar`.
- **Registro previo del personal que ya trabaja en ADL** (todos los cargos de Contrataciones; lo hacen Gestión de Calidad e Informática): en cualquier cargo, «Agregar ya registrado» (`POST /api/contrataciones/registrado`) crea a una persona con nombre, RUT y correo como registro previo (paso 11, «Competente · en monitoreo», sin duplicar por RUT o nombre en el cargo). En Muestreador Medio Ambiente, además, la lista se **sincroniza sola** con los muestreadores **operativos** de `mae_muestreador` (habilitado = 'S' y en_entrenamiento = 'N') cada vez que se lee: agrega a los que falten y quita a los traídos que dejaron de ser operativos solo si no tienen formularios ni documentos (`sincronizarOperativos`; `POST /api/contrataciones/importar-registrados` fuerza la sincronización). Cada uno queda con `origen = 'REGISTRO_PREVIO'`, `id_muestreador`, paso 11 y estado «Competente · en monitoreo» (índice único filtrado: no se duplica). La lista muestra la etiqueta «Registro previo», el contador «x de N documentos» y filtros. El paso 11 se sigue llenando normal.
- **Carga por código** (`services/cargaCodigo.service.js`, solo registros previos): se suben de una vez hasta 60 fotos o PDF (100 MB c/u, 200 hojas; toda la ruta de un muestreador son ~66 hojas y cabe en un solo PDF escaneado) a `POST /api/contrataciones/:id/documentos/carga`; corre en segundo plano y la pantalla pregunta el avance (`GET …/carga/:token`). Cada hoja se lee con OCR local (tesseract.js) y va al formulario cuyo código trae en el encabezado; las hojas de un mismo formulario se juntan en un solo documento aunque vengan separadas; una hoja sin código legible se reconoce por su contenido (palabras impresas comparadas con cada página de los formatos de la ruta, con caché en disco de los formatos) y, si no es claro, sigue al formulario anterior; las demás quedan «sin asignar» para elegir su formulario (`…/asignar`) o descartarlas (`…/descartar`). Por formulario se guarda el documento (`origen = 'CARGA'`) y una **copia digital**: el texto viene de los datos del proceso (nombre, RUT, cargo), **no se lee de la foto**; solo se copian **firmas y huellas** (`services/firmasPapel.js`: alinea la foto con el formato por palabras de referencia + RANSAC, recorta cada zona y le resta lo impreso). Esas firmas quedan solo en los datos de ese formulario; nunca pasan a la firma registrada de nadie. Las zonas de huella están en `marcas` del esquema (Rhu-13, Rhu-15, Rhu-17). Tests en `cargaCodigo.test.js`. Hasta que se ejecute la migración, estas rutas responden 503.
- **Datos confidenciales cifrados** (`utils/cifrado.js`, AES-256-GCM, formato `enc:v1:…`): los datos personales sensibles de cada formulario se guardan cifrados y se descifran al leer. La llave sale de `DATA_ENCRYPTION_KEY` o, si no está, se deriva de `JWT_SECRET`. Tests en `cifrado.test.js`.
- **Formularios Rhu-02, Rhu-14 y Rhu-01** autocompletados y editables, con los campos confidenciales marcados, los campos vacíos resaltados en el formulario abierto, entrevistadores dinámicos (hasta 4) y llenado sobre el PDF original. Firma dibujada, importada o **con el celular**, recortada y centrada en su línea.
- **Nuevo candidato**: el diálogo se cierra solo con la X y recupera el borrador. La **eliminación** de una contratación la hace solo el área de **Informática**, no deja registro de auditoría ni envía avisos (`scripts/limpiar_auditoria_contrataciones.sql` limpia registros antiguos). Contrataciones no envía notificaciones.
- **Información General**: diagrama de flujo de la ruta, «Qué cambia en cada cargo» (al elegir un cargo se refleja en el diagrama) y las **Fichas de Gestión de Calidad** por tema en acordeón, que se abren en una ventana mostrando el formato. Buscador general dentro del contenido de todas las fichas (`GET /api/fichas-gestion-calidad/buscar`). Se quitó el menú «Fichas» independiente.

**Solicitudes, firmas y otros**
- **Solicitudes de los Muestreadores de Sede pasan primero por el Área Técnica** (`urs.service.js`, `createRequest`): sea cual sea el tipo, entran con área `TECNICA` y derivadas al rol Área Técnica MAM (rol 3), que puede aprobar o cerrar, rechazar o derivar a Gestión de Calidad (o a donde corresponda). Para el resto de los usuarios el ruteo no cambia. La migración `add_ruteo_tecnica_muestreador_sede.sql` agrega «derivar a Gestión de Calidad» en Baja, Traspaso, Reporte de Problema y Solicitud de Baja. No se da gestión global al Área Técnica, para que no vea las solicitudes de otros.
- **Una solicitud no la ve un área hasta que se le deriva.**
- **Firma de ADL SAMPLING en el perfil** (`firmaDigital.service.js` → `firmaDePerfil`): ADL SAMPLING guarda la firma del muestreador en `mae_muestreador.firma_muestreador` (misma base de datos). Si el usuario no tiene firma propia en ADL One y está vinculado a un muestreador, su Perfil muestra esa firma. La firma propia de ADL One tiene prioridad.
- **Firma con el celular en Puesta en Marcha**: la firma que llega del teléfono ahora se fija en el campo de la web.
- **Tareas automáticas solo en producción**: los avisos programados (solicitudes, muestreos, vencimientos) corren solo con `EMAIL_PRODUCCION=1`, para que una copia local que comparte la base no tome los avisos pendientes.
- **Recuperación de contraseña**: el enlace apunta a la raíz del sitio publicado. La contraseña del muestreador se cambia solo a pedido.
- **Logs**: el backend sigue funcionando aunque no pueda escribir un archivo de log.

---

## 🔧 Configuración para Desarrollo

### Variables de Entorno — Base de Datos
```env
DB_SERVER=192.168.x.x
DB_DATABASE=NombreBD
DB_USER=usuario
DB_PASSWORD=contraseña
DB_PORT=1433
```

### Variables de Entorno — SMTP
```env
SMTP_HOST=mail.server.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=sender@server.com
SMTP_PASS=password
```

### Variables de Entorno — Email (Desarrollo)
Para evitar el envío a usuarios reales durante el desarrollo:
```env
EMAIL_TO_LIST=tu_correo_dev@adldiagnostic.cl
EMAIL_TO_REJECT_LIST=tu_correo_dev@adldiagnostic.cl
EMAIL_BCC_LIST=tu_correo_dev@adldiagnostic.cl
```

### Variables de Entorno — Seguridad / Auth
```env
FRONTEND_URL=http://localhost:5173   # URL base del frontend (usada en links de reset de contraseña)
EMAIL_FROM=no-reply@adldiagnostic.cl # Dirección remitente de correos del sistema
DATA_ENCRYPTION_KEY=                 # Llave dedicada (32 bytes en hex o base64) para cifrar datos confidenciales de Contrataciones. Si falta, se deriva de JWT_SECRET; cambiarla impide leer lo ya cifrado
```

### Variables de Entorno — Producción
```env
EMAIL_PRODUCCION=1   # SOLO en el servidor: apaga la redirección de correos y activa las tareas automáticas (avisos y vencimientos)
```

### Ejecución Local
```bash
# Backend
cd api-backend-adlone
npm install
npm run dev       # Puerto 8002

# Frontend
cd frontend-adlone
npm install
npm run dev       # Puerto 5173
```

---

## 📈 Próximos Pasos (Hoja de Ruta 2026)
1. **Bootstrapping ADL ECOSISTEMA**: Inicio del nuevo repositorio unificado en NestJS.
2. **Implementación de ADL Sampling**: Desarrollo de la nueva App de shell dinámico para terreno.
3. **Módulos de Facturación y Abastecimiento**: Desarrollo de los primeros procesos operativos integrados.

---

## 📄 Estado del Proyecto

| Componente | Tecnología | Estado |
|---|---|---|
| **Backend API** | Node.js + Express (RESTful, Auth, UNS, Chat) | ✅ Estable |
| **Frontend** | React + TypeScript + Mantine UI | ✅ Estable |
| **Base de Datos** | SQL Server (Esquema Legacy estabilizado) | ✅ Estable |
| **Notificaciones** | Nodemailer + Socket.io + 73 plantillas HTML | ✅ Estable |
| **Chat** | Socket.io (tiempo real, grupos y directos) | ✅ Estable |
| **Rutas Logísticas** | Leaflet + Backend geoespacial | ✅ Estable |
| **KPI Dashboard** | Recharts + Análisis automático | ✅ Estable |
| **Recuperación de Contraseña** | Token SHA-256 + Nodemailer + ResetPasswordPage | ✅ Implementado |
| **Seguridad de Cuenta (S-13)** | Bloqueo por intentos fallidos + permisos_version JWT | ✅ Implementado |
| **Ayuda Contextual** | Componente Tooltip + Modal Global de Soporte (WhatsApp/Email) | ✅ Implementado |
| **Reactivación de Cancelados** | EnProcesoCalendarView + flag reactivating en batchUpdateAgenda | ✅ Implementado |
| **Competencias de Muestreadores** | CRUD mae_competencia + asignación transaccional + UI chips | ✅ Implementado |
| **Documentos de Muestreadores** | Subida multipart + gestión física de archivos en servidor | ✅ Implementado |
| **Estado de Entrenamiento** | Toggle en_entrenamiento + badge interactivo en listado | ✅ Implementado |
| **Importación e Integridad de Equipos** | Importación limpia de 666 equipos + mapeo de muestreadores de respaldo + normalización de sedes | ✅ Implementado |
| **Control de Vigencia de Equipos** | Flujo de revisión con autocalculo (+90 días) + sincronización dual de fecha de verificación | ✅ Implementado |
| **Indicadores y Filtros de Equipos** | Tarjetas KPI interactivas (por vencer, vencidos y con responsable inactivo) con filtros de clic, badges de inactividad de muestreadores y registro directo de revisión diaria | ✅ Implementado |
| **Cabeceras Adaptativas (PageHeader)** | Layouts responsivos y apilables para vistas de administración complejas en pantallas intermedias y móviles | ✅ Implementado |
| **Comparador de Historial (Equipos)** | Modal interactivo de diferencias de campos (Diff Tool) + restauración directa de versión histórica | ✅ Implementado |
| **Advertencias por Asociación Activa** | Alertas de dependencia en modals de baja y desactivación para evitar pérdida accidental de relaciones | ✅ Implementado |
| **Búsqueda con Debounce** | Debounce de 400ms en búsqueda de equipos para optimizar el rendimiento y llamadas de API | ✅ Implementado |
| **Motor de Email Modular (UNS v2)** | Renderer config/layout/blocks + fallback legacy + Outlook-safe | ✅ Implementado |
| **FICHA_MUESTREO_COMPLETADO** | Polling scheduler + notificación al dueño de ficha + migración BD | ✅ Implementado |
| **Navegación Contextual de Notificaciones** | RBAC-aware routing por tipo de evento + deep-link list_ejecutados | ✅ Implementado |
| **Soporte Fichas Tipo Puntual (FichaDetailView)** | Detección `isPuntual` + UI adaptativa en Fotos y Firmas sin romper flujo Continua | ✅ Implementado |
| **Optimización UI Móvil de Rutas** | Mapa cuadrado fijo superior + lista dinámica inferior + botón anclado | ✅ Implementado |
| **Estabilidad de Notificaciones en Móvil** | Prevención de Touch-Cancel (onPointerDown) + enrutamiento síncrono antes del cierre + Botón X de cerrado manual | ✅ Implementado |
| **Importación y Análisis Excel (Equipos)** | Parseo del inventario real OI-FoGe-21 + resolución de catálogo + comparador BD + Modal con Diffs + Permiso EQ_IMPORT_EXCEL | ✅ Implementado |
| **Persistencia de Tabs en FichaUniversal** | forceMount en Radix TabsContent + preservación de antecedentesRef | ✅ Implementado |
| **Validación Condicional UTM** | Exclusión de UTM Norte/Este cuando Zona es "No aplica" | ✅ Implementado |
| **Visibilidad Integral de Equipos en Ficha** | Eliminación de filtro restrictivo seleccionado='S' + sección Otros Equipos | ✅ Implementado |
| **Normalización de Datos Legados (tienefc)** | Helper flagSN aplicado en updateEquipo/deleteEquipo/restoreVersion — fix de error TDS 0xA7 | ✅ Implementado |
| **Analizador de Temperatura (Equipos)** | Comparador de Error 0/15/30 contra "Resumen Verificaciones Intermedias T°" + solo actualización (sin alta) | ✅ Implementado |
| **Confirmación de Lotes con localStorage** | Bloqueo de cierre durante Subir/Actualizar Todo + pantalla de confirmación + reintento por fila + respaldo ante cierre accidental | ✅ Implementado |
| **Filtros y Búsqueda en Analizadores Excel** | StatCards clicables, filtro por sede, toggle de advertencias, búsqueda flotante por código/nombre | ✅ Implementado |
| **Integridad de equipo_asociado** | Renombrado en cascada al cambiar el código de un equipo dentro de la misma transacción | ✅ Implementado |
| **Carga Diferida de Documentos de Equipo** | Subida del archivo recién al guardar (no al seleccionar) — elimina archivos huérfanos en disco | ✅ Implementado |
| **Dashboard y Calendario GC + Filtro GEM** | Dashboard de equipos GC, calendario de vencimientos y filtrado de muestreos por empresas asignadas GEM | ✅ Implementado |
| **Modalidades de Control de Equipos** | Ciclos mantención anual / contrastación semestral / verificación trimestral / calibración anual de patrón / sin vencimiento por tipo, con opción excluyente en sonda de caudal y molinete + migración `modalidad_control` | ✅ Implementado (requiere migración) |
| **Filtros de Gestión de Equipos** | Filtros por control de fechas, estado de vigencia, familia y documento + pestañas segmentadas; Dashboard y Calendario independientes de los filtros | ✅ Implementado |
| **Subcategorías de G. Calidad** | Menú G.C. MAM / G.C. LAB con paneles de tarjetas, Muestreadores directo y ruta «G.C. MAM» + migración `add_menu_link_subgrupo.sql` | ✅ Implementado |
| **Vigencia desde la Puesta en Marcha** | Alta pendiente de PM, requisitos del equipo, vigencia al aprobar la PM, influencia por tipo, recepción por asignación + migración `add_mejoras_calidad_observaciones.sql` | ✅ Implementado |
| **Seguimiento de Firmas URS** | Carpeta y pestaña de seguimiento global de firmas en Solicitudes con buscador y filtros por persona + permiso `GC_SEGUIMIENTO_FIRMAS` | ✅ Implementado |
| **Programa Anual Auditorías (OI-FoGe-07)** | Matriz anual ISO 17020 vs meses, edición de elementos, generación PDF oficial y vista previa | ✅ Implementado |
| **Auditorías Internas (OI-FoGe-08/09/10/11)** | Plan de auditoría, reunión inicial/final con firmas, hojas de hallazgos (C/NC/OBS) e informe final en PDF | ✅ Implementado |
| **Acciones Correctivas (OI-FoGe-02)** | Apertura desde NC de auditoría, 5 Porqués / espina de pescado, seguimiento de eficacia y cierre formal con PDF | ✅ Implementado |
| **Archivo Quejas y Apelaciones (OI-FoGe-06)** | Sincronización y archivo local de casos cerrados en ADLWeb + emisión de listado consolidado PDF | ✅ Implementado |
| **Aprobación por áreas (Puesta en Marcha)** | Crea Técnica o Calidad, aprueba el área contraria; rechazo con corrección y reenvío, anulación con observación, registro de pasos y avisos + migración `add_puesta_marcha_evento.sql` | ✅ Implementado (requiere migración) |
| **V°B° de caudal por envío** | Área Técnica envía, solo Gestión de Calidad firma (estado `PENDIENTE_VOBO`) | ✅ Implementado |
| **Traspaso de Equipos** | Fichas de entrega con estado de firmas, nuevo traspaso con buscador, anulación con observación y paso a Puesta en Marcha | ✅ Implementado |
| **Programa de Mantención (OI-FoGe-23)** | Programa anual generado del inventario y las revisiones, PDF y versiones oficiales | ✅ Implementado |
| **Firmas proporcionales en PDF** | Recorte automático del lienzo vacío de cada firma (`pngjs`) | ✅ Implementado |
| **Rol Muestreador Sede** | Usuarios de sede limitados a sus equipos por alcance (`SEDE` / `RESPONSABLE` / `MUESTREADOR`); inventario de lectura, calendario, verificación de temperatura e historial por año en solo lectura | ✅ Implementado |
| **V°B° de Calidad en Verificaciones** | Verificación firmada queda `PENDIENTE_VOBO`; Calidad da el V°B° o la rechaza | ✅ Implementado |
| **Contrataciones (esquema `rhu`)** | Ruta de ingreso de 11 pasos, 38 fichas por cargo, formularios Rhu-02/14/01, carpeta y expediente ZIP por contratación, enmiendas de Gestión de Calidad con motivo + migraciones `add_esquema_rhu_contrataciones.sql`, `add_rhu_contratacion_documento.sql`, `add_rhu_contratacion_enmienda.sql` y `add_rhu_contratacion_registro_previo.sql`; registro previo de muestreadores con carga por código (firmas y huellas a la copia digital) | ✅ Implementado (requiere migración) |
| **Cifrado de datos confidenciales** | AES-256-GCM a nivel de campo (`utils/cifrado.js`), llave `DATA_ENCRYPTION_KEY` | ✅ Implementado |
| **Buscador de Fichas de Calidad** | Búsqueda dentro del contenido de todas las fichas PDF desde Información General | ✅ Implementado |
| **Solicitudes de sede por Área Técnica** | Derivación automática al Área Técnica de lo que envía un Muestreador Sede; Técnica aprueba, rechaza o deriva a Calidad + migración `add_ruteo_tecnica_muestreador_sede.sql` | ✅ Implementado (requiere migración) |
| **Firma de ADL SAMPLING en el perfil** | El perfil refleja la firma del muestreador vinculado si el usuario no tiene una propia | ✅ Implementado |

---

*ADL One — Fase de personalización finalizada. En evolución hacia la Plataforma Digital Unificada ADL Diagnostic.*
