import { useTemaNeutro } from '../../../hooks/useTemaNeutro';
import React, { useState, useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import {
    IconBuildingStore,
    IconBuilding,
    IconMapPin,
    IconUser,
    IconTarget,
    IconFlask,
    IconTable,
    IconHierarchy2,
    IconRun,
    IconChevronRight,
    IconId,
    IconUsers,
    IconBriefcase,
    IconDroplet,
    IconUserCheck,
    IconTruckDelivery,
    IconUserStar,
    IconHistory,
    IconActivity,
    IconDeviceAnalytics,
    IconTool,
    IconRuler2,
    IconMicroscope,
    IconArrowMerge,
    IconWaveSine,
    IconSettings,
    IconLayoutGrid,
    IconSearch,
    IconShield,
    IconBell,
    IconBolt,
    IconAward,
    IconTestPipe,
    IconScale,
    IconListDetails,
    IconLink,
    IconAlertOctagon
} from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { MaestroDataManager, TecnicaReferencias, ReferenciasNormativasView } from '../components';
import { EmpresaServicioFormView } from '../../medio-ambiente/components/EmpresaServicioFormView';

type MaestroArea = 'general' | 'medio-ambiente' | 'logistica' | 'tecnica' | 'sistema';

interface MaestroConfig {
    id: string;
    label: string;
    icon: React.ReactNode;
    color: string;
    description: string;
    tableName: string;
    idName: string;
    area: MaestroArea;
    displayColumn?: string;
    summaryColumns?: string[];
    statusColumn?: string;
    dependsOn?: string;
    lookups?: {
        [fieldName: string]: {
            tableName: string;
            idColumn: string;
            displayColumn: string;
            noCreate?: boolean;
            /** Al elegir una opción, copia al formulario las columnas del registro elegido que se llamen igual (solo equipos). */
            autofill?: boolean;
        };
    };
    fixedOptions?: { [fieldName: string]: { value: string; label: string }[] };
    /** Nombre visible de un campo, cuando el de la columna no se entiende. */
    labels?: { [fieldName: string]: string };
    /** Largo máximo que admite la base en cada campo de texto. */
    maxLengths?: { [fieldName: string]: number };
    /** Columnas que no se editan aquí (se administran en otra pantalla). */
    noEditables?: string[];
    /** Filas de sistema que no se muestran (p. ej. la fila vacía con id 0). */
    hiddenIds?: number[];
}

interface Props {
    onBack: () => void;
}

export const MaestrosHub: React.FC<Props> = ({ onBack }) => {
    useTemaNeutro({ escala: true });
    const [selectedMaestro, setSelectedMaestro] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<string>('general');
    const [hubSearch, setHubSearch] = useState('');

    const MAESTROS_CONFIG = useMemo(() => ([
        // AREA: GESTIÓN ORGANIZACIONAL
        {
            id: 'clientes',
            label: 'Clientes',
            icon: <IconBuildingStore size={24} />,
            color: 'blue',
            description: 'Gestión de empresas mandantes para facturación.',
            tableName: 'mae_empresa',
            idName: 'id_empresa',
            area: 'general',
            displayColumn: 'nombre_empresa',
            summaryColumns: ['nombre_empresa', 'direccion_empresa', 'email_empresa', 'id_empresaservicio'],
            statusColumn: 'habilitado',
            lookups: {
                id_empresaservicio: { tableName: 'mae_empresaservicios', idColumn: 'id_empresaservicio', displayColumn: 'nombre_empresaservicios' }
            }
        },
        {
            id: 'empresas-servicio',
            label: 'Empresas de Servicio',
            icon: <IconBuilding size={24} />,
            color: 'teal',
            description: 'Empresas que prestan el servicio de muestreo.',
            tableName: 'mae_empresaservicios',
            idName: 'id_empresaservicio',
            area: 'general',
            displayColumn: 'nombre_empresaservicios',
            summaryColumns: ['nombre_empresaservicios', 'email_empresaservicios'],
            lookups: {
                id_comuna: { tableName: 'mae_comuna', idColumn: 'id_comuna', displayColumn: 'nombre_comuna', noCreate: true }
            },
            statusColumn: 'habilitado'
        },
        {
            id: 'contactos',
            label: 'Contactos',
            icon: <IconUser size={24} />,
            color: 'indigo',
            description: 'Personas de contacto en empresas mandantes.',
            tableName: 'mae_contacto',
            idName: 'id_contacto',
            area: 'general',
            displayColumn: 'nombre_contacto',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_contacto', 'email_contacto', 'fono_contacto', 'id_empresa', 'id_empresaservicio', 'id_cargo'],
            lookups: {
                id_empresa: { tableName: 'mae_empresa', idColumn: 'id_empresa', displayColumn: 'nombre_empresa' },
                id_empresaservicio: { tableName: 'mae_empresaservicios', idColumn: 'id_empresaservicio', displayColumn: 'nombre_empresaservicios' },
                id_cargo: { tableName: 'mae_cargo', idColumn: 'id_cargo', displayColumn: 'nombre_cargo' }
            }
        },
        {
            id: 'cargos',
            label: 'Cargos',
            icon: <IconBriefcase size={24} />,
            color: 'blue',
            description: 'Definición de cargos para el personal.',
            tableName: 'mae_cargo',
            idName: 'id_cargo',
            area: 'general',
            displayColumn: 'nombre_cargo',
            summaryColumns: ['nombre_cargo', 'lab', 'mam', 'obsterreno', 'cliente']
        },
        {
            id: 'roles',
            label: 'Roles de Sistema',
            icon: <IconId size={24} />,
            color: 'violet',
            description: 'Perfiles y niveles de acceso al sistema.',
            tableName: 'mae_rol',
            idName: 'id_rol',
            area: 'general',
            displayColumn: 'nombre_rol'
        },
        {
            id: 'usuarios',
            label: 'Usuarios',
            icon: <IconUsers size={24} />,
            color: 'blue',
            description: 'Cuentas de usuario para acceso a la plataforma.',
            tableName: 'mae_usuario',
            idName: 'id_usuario',
            area: 'general',
            displayColumn: 'nombre_usuario',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_usuario', 'usuario', 'correo_electronico', 'id_cargo', 'id_lugaranalisis'],
            lookups: {
                id_cargo: { tableName: 'mae_cargo', idColumn: 'id_cargo', displayColumn: 'nombre_cargo' },
                id_lugaranalisis: { tableName: 'mae_lugaranalisis', idColumn: 'id_lugaranalisis', displayColumn: 'nombre_lugaranalisis' }
            }
        },

        // AREA: MEDIO AMBIENTE
        {
            id: 'componentes',
            label: 'Tipo de Muestra',
            icon: <IconFlask size={24} />,
            color: 'green',
            description: 'Opciones del campo «Tipo Muestra» de la ficha (Puntual, Compuesta, Agua Residual…). Se guarda en id_tipomuestra_ma.',
            tableName: 'mae_tipomuestra_ma',
            idName: 'id_tipomuestra_ma',
            area: 'medio-ambiente',
            displayColumn: 'nombre_tipomuestra_ma',
            statusColumn: 'habilitado'
        },
        {
            id: 'subareas',
            label: 'Sub Áreas',
            icon: <IconHierarchy2 size={24} />,
            color: 'cyan',
            description: 'Opciones del campo «Sub Área» de la ficha: divisiones de cada Componente Ambiental. Se guarda en id_subarea.',
            tableName: 'mae_subarea',
            idName: 'id_subarea',
            area: 'medio-ambiente',
            displayColumn: 'nombre_subarea',
            dependsOn: 'componentes',
            statusColumn: 'activo',
            summaryColumns: ['nombre_subarea', 'id_tipomuestra', 'metodologia'],
            lookups: {
                id_tipomuestra: { tableName: 'mae_tipomuestra', idColumn: 'id_tipomuestra', displayColumn: 'nombre_tipomuestra' }
            }
        },
        {
            id: 'objetivos',
            label: 'Objetivos de Muestreo',
            icon: <IconTarget size={24} />,
            color: 'red',
            description: 'Opciones del campo «Objetivo del Muestreo» de la ficha: los programas de monitoreo. Se guarda en id_objetivomuestreo_ma.',
            tableName: 'mae_objetivomuestreo_ma',
            idName: 'id_objetivomuestreo_ma',
            area: 'medio-ambiente',
            displayColumn: 'nombre_objetivomuestreo_ma',
            statusColumn: 'habilitado'
        },
        {
            id: 'tipos-muestreo',
            label: 'Tipos de Muestreo',
            icon: <IconTable size={24} />,
            color: 'grape',
            description: 'Opciones del campo «Tipo Muestreo» de la ficha (Manual, Automático, Dirigido…). Se guarda en id_tipomuestreo.',
            tableName: 'mae_tipomuestreo',
            idName: 'id_tipomuestreo',
            area: 'medio-ambiente',
            displayColumn: 'nombre_tipomuestreo',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_tipomuestreo', 'aplicado_a']
        },
        {
            id: 'tipos-muestra',
            label: 'Componentes Ambientales',
            icon: <IconDroplet size={24} />,
            color: 'blue',
            description: 'Opciones del campo «Componente Ambiental» de la ficha (Agua, Agua superficial, Suelo). De cada uno dependen las Sub Áreas. Se guarda en id_tipomuestra.',
            tableName: 'mae_tipomuestra',
            idName: 'id_tipomuestra',
            area: 'medio-ambiente',
            displayColumn: 'nombre_tipomuestra',
            statusColumn: 'activo',
            summaryColumns: [
                'nombre_tipomuestra',
                'modo_ingreso',
                'aplicado_a',
                'nombre_sernapesca',
                'metodologia',
                'realiza_screening',
                'guia'
            ]
        },
        {
            id: 'actividades',
            label: 'Actividades de Muestreo',
            icon: <IconRun size={24} />,
            color: 'pink',
            description: 'Opciones del campo «Actividad» de la ficha (Muestreo, Medición, Muestreo y Medición). Se guarda en id_actividadmuestreo.',
            tableName: 'mae_actividadmuestreo',
            idName: 'id_actividadmuestreo',
            area: 'medio-ambiente',
            displayColumn: 'nombre_actividadmuestreo',
            statusColumn: 'activo'
        },
        {
            id: 'tipos-descarga',
            label: 'Tipos de Descarga',
            icon: <IconDroplet size={24} />,
            color: 'blue',
            description: 'Opciones del campo «Tipo Descarga» de la ficha. Se guarda en id_tipodescarga.',
            tableName: 'mae_tipodescarga',
            idName: 'id_tipodescarga',
            area: 'medio-ambiente',
            displayColumn: 'nombre_tipodescarga'
        },
        {
            id: 'inspectores',
            label: 'Inspectores Ambientales',
            icon: <IconUserCheck size={24} />,
            color: 'teal',
            description: 'Personal autorizado para inspecciones.',
            tableName: 'mae_inspectorambiental',
            idName: 'id_inspectorambiental',
            area: 'medio-ambiente',
            displayColumn: 'nombre_inspector',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_inspector', 'rut_inspector', 'cargo', 'direccion']
        },

        // AREA: LOGÍSTICA Y TERRENO
        {
            id: 'muestreadores',
            label: 'Muestreadores',
            icon: <IconTruckDelivery size={24} />,
            color: 'orange',
            description: 'Técnicos encargados de la toma de muestras.',
            tableName: 'mae_muestreador',
            idName: 'id_muestreador',
            area: 'logistica',
            displayColumn: 'nombre_muestreador',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_muestreador', 'correo_electronico', 'id_supervisor'],
            lookups: {
                id_supervisor: { tableName: 'mae_muestreador', idColumn: 'id_muestreador', displayColumn: 'nombre_muestreador', noCreate: true }
            }
        },
        {
            id: 'coordinadores',
            label: 'Coordinadores',
            icon: <IconUserStar size={24} />,
            color: 'yellow',
            description: 'Responsables de la coordinación de terreno.',
            tableName: 'mae_coordinador',
            idName: 'id_coordinador',
            area: 'logistica',
            displayColumn: 'nombre_coordinador',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_coordinador']
        },
        {
            id: 'competencias',
            label: 'Competencias',
            icon: <IconAward size={24} />,
            color: 'grape',
            description: 'Competencias técnicas que pueden tener los muestreadores.',
            tableName: 'mae_competencia',
            idName: 'id_competencia',
            area: 'logistica',
            displayColumn: 'nombre_competencia',
            statusColumn: 'activo',
            summaryColumns: ['nombre_competencia', 'descripcion', 'orden']
        },
        {
            id: 'centros',
            label: 'Fuentes Emisoras (Centros)',
            icon: <IconMapPin size={24} />,
            color: 'orange',
            description: 'Puntos de monitoreo específicos por cliente.',
            tableName: 'mae_centro',
            idName: 'id_centro',
            area: 'logistica',
            displayColumn: 'nombre_centro',
            statusColumn: 'vigente',
            summaryColumns: ['codigo_centro', 'nombre_centro', 'ubicacion', 'id_empresa'],
            lookups: {
                id_empresa: { tableName: 'mae_empresa', idColumn: 'id_empresa', displayColumn: 'nombre_empresa' },
                id_comuna: { tableName: 'mae_comuna', idColumn: 'id_comuna', displayColumn: 'nombre_comuna', noCreate: true },
                id_region: { tableName: 'mae_region', idColumn: 'id_region', displayColumn: 'nombre_region', noCreate: true },
                id_tipoagua: { tableName: 'mae_tipoagua', idColumn: 'id_tipoagua', displayColumn: 'nombre_tipoagua', noCreate: true },
                id_barrio: { tableName: 'mae_barrio', idColumn: 'id_barrio', displayColumn: 'nombre_barrio', noCreate: true },
                id_zona: { tableName: 'mae_zonas', idColumn: 'id_zona', displayColumn: 'nombre_zona', noCreate: true },
                id_zonageografica: { tableName: 'mae_zonageografica', idColumn: 'id_zonageografica', displayColumn: 'nombre_zonageografica', noCreate: true }
            }
        },
        {
            id: 'modalidades',
            label: 'Modalidades',
            icon: <IconLayoutGrid size={24} />,
            color: 'indigo',
            description: 'Opciones del campo «Modalidad» de la ficha (Volumétrico, Área velocidad…). Se guarda en id_modalidad.',
            tableName: 'mae_modalidad',
            idName: 'id_modalidad',
            area: 'logistica',
            displayColumn: 'nombre_modalidad'
        },
        {
            id: 'frecuencias',
            label: 'Frecuencias de Periodo',
            icon: <IconHistory size={24} />,
            color: 'gray',
            description: 'Periodicidades de monitoreo.',
            tableName: 'mae_frecuencia',
            idName: 'id_frecuencia',
            area: 'logistica',
            displayColumn: 'nombre_frecuencia',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_frecuencia', 'multiplicadopor', 'cantidad', 'dias', 'orden']
        },
        {
            id: 'estados-muestreo',
            label: 'Estados de Muestreo',
            icon: <IconActivity size={24} />,
            color: 'lime',
            description: 'Ciclo de vida de una muestra.',
            tableName: 'mae_estadomuestreo',
            idName: 'id_estadomuestreo',
            area: 'logistica',
            displayColumn: 'nombre_estadomuestreo',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_estadomuestreo', 'orden', 'perfil_muestreador', 'perfil_coordinador']
        },
        {
            id: 'motivos-cancelacion',
            label: 'Motivos de Cancelación',
            icon: <IconAlertOctagon size={24} />,
            color: 'red',
            description: 'Motivos para cancelar un muestreo (ADL ONE y ADL Sampling). Agrega, edita, ordena o deshabilita opciones.',
            tableName: 'mae_motivocancelacion',
            idName: 'id_motivocancelacion',
            area: 'logistica',
            displayColumn: 'nombre_motivo',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_motivo', 'aplica_a', 'orden'],
            fixedOptions: {
                aplica_a: [
                    { value: 'ambos', label: 'Ambos (ADL ONE y ADL Sampling)' },
                    { value: 'terreno', label: 'Solo terreno (ADL Sampling)' },
                    { value: 'coordinacion', label: 'Solo coordinación (ADL ONE)' },
                ],
            }
        },

        // AREA: INSTRUMENTAL Y TÉCNICA
        {
            id: 'equipos',
            label: 'Equipos',
            icon: <IconDeviceAnalytics size={24} />,
            color: 'blue',
            description: 'Inventario de equipos de medición y monitoreo.',
            tableName: 'mae_equipo',
            idName: 'id_equipo',
            area: 'tecnica',
            displayColumn: 'nombre',
            statusColumn: 'habilitado',
            summaryColumns: ['codigo', 'nombre', 'tipoequipo', 'sede', 'id_muestreador'],
            // «Fijo / Portátil» lo define el tipo (Catálogo de equipos) y lo guarda el servidor: no se edita por equipo
            noEditables: ['es_fijo'],
            lookups: {
                id_muestreador: { tableName: 'mae_muestreador', idColumn: 'id_muestreador', displayColumn: 'nombre_muestreador' },
                id_equipocatalogo: { tableName: 'mae_equipo_catalogo', idColumn: 'id_equipocatalogo', displayColumn: 'nombre', autofill: true },
                tipoequipo: { tableName: 'mae_equipo_catalogo', idColumn: 'tipo_equipo', displayColumn: 'tipo_equipo', autofill: true },
                nombre: { tableName: 'mae_equipo_catalogo', idColumn: 'nombre', displayColumn: 'nombre', autofill: true },
                sede: { tableName: 'mae_lugaranalisis', idColumn: 'sigla', displayColumn: 'sigla' },
                Estado: { tableName: 'mae_estado_equipo', idColumn: 'nombre', displayColumn: 'nombre' }
            }
        },
        {
            id: 'instrumentos',
            label: 'Instrumentos Ambientales',
            icon: <IconTool size={24} />,
            color: 'teal',
            description: 'Instrumental específico para análisis ambiental.',
            tableName: 'mae_instrumentoambiental',
            idName: 'id',
            area: 'tecnica',
            displayColumn: 'nombre',
            statusColumn: 'estado',
            summaryColumns: ['nombre']
        },
        {
            id: 'unidades',
            label: 'Unidades de Medida',
            icon: <IconRuler2 size={24} />,
            color: 'indigo',
            description: 'Estándares de medición del sistema.',
            tableName: 'mae_umedida',
            idName: 'id_umedida',
            area: 'tecnica',
            displayColumn: 'nombre_umedida',
            summaryColumns: ['nombre_umedida']
        },
        {
            id: 'estado-equipo',
            label: 'Estados de Equipo',
            icon: <IconSettings size={24} />,
            color: 'blue',
            description: 'Estados operativos que pueden tener los equipos.',
            tableName: 'mae_estado_equipo',
            idName: 'id_estado_equipo',
            area: 'tecnica',
            displayColumn: 'nombre',
            statusColumn: 'activo',
            summaryColumns: ['nombre', 'activo']
        },
        {
            id: 'equipo-catalogo',
            label: 'Catálogo de Modelos (Equipos)',
            icon: <IconDeviceAnalytics size={24} />,
            color: 'teal',
            description: 'Catálogo de modelos de equipos, variables de medición y unidades de medida.',
            tableName: 'mae_equipo_catalogo',
            idName: 'id_equipocatalogo',
            area: 'tecnica',
            displayColumn: 'nombre',
            summaryColumns: ['nombre', 'tipo_equipo', 'que_mide', 'unidad_medida_textual', 'unidad_medida_sigla'],
            // Se cambia en el Catálogo de equipos, que además lo aplica a todos los equipos del tipo
            noEditables: ['es_fijo'],
        },
        {
            id: 'tecnicas',
            label: 'Técnicas',
            icon: <IconTestPipe size={24} />,
            color: 'green',
            description: 'Técnicas de análisis con su sección, precios, metodología y plazos.',
            tableName: 'mae_tecnica',
            idName: 'id_tecnica',
            area: 'tecnica',
            displayColumn: 'nombre_tecnica',
            summaryColumns: ['nombre_tecnica', 'grupotecnica', 'tipotecnica', 'id_seccion', 'metodologia', 'precio_lista'],
            lookups: {
                id_seccion: { tableName: 'mae_seccion', idColumn: 'id_seccion', displayColumn: 'nombre_seccion', noCreate: true },
                id_umedida: { tableName: 'mae_umedida', idColumn: 'id_umedida', displayColumn: 'nombre_umedida' }
            }
        },
        {
            id: 'normativas',
            label: 'Normativas',
            icon: <IconScale size={24} />,
            color: 'red',
            description: 'Normativas de referencia (DS 90, DS 46, etc) aplicables a las técnicas.',
            tableName: 'mae_normativa',
            idName: 'id_normativa',
            area: 'tecnica',
            displayColumn: 'nombre_normativa',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_normativa']
        },
        {
            id: 'normativas-referencia',
            label: 'Tablas de Normativa',
            icon: <IconListDetails size={24} />,
            color: 'orange',
            description: 'Tablas de referencia de cada normativa (Tabla 1, Tabla 2, etc).',
            tableName: 'mae_normativareferencia',
            idName: 'id_normativareferencia',
            area: 'tecnica',
            displayColumn: 'nombre_normativareferencia',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_normativareferencia', 'id_normativa'],
            lookups: {
                id_normativa: { tableName: 'mae_normativa', idColumn: 'id_normativa', displayColumn: 'nombre_normativa' }
            }
        },
        {
            id: 'tecnicas-normativas',
            label: 'Técnicas por Normativa',
            icon: <IconLink size={24} />,
            color: 'green',
            description: 'Vista unificada: a qué normativa y tabla pertenece cada técnica, con sus límites.',
            tableName: 'App_Ma_ReferenciaAnalisis',
            idName: 'id_referenciaanalisis',
            area: 'tecnica',
            displayColumn: 'id_tecnica',
            summaryColumns: ['id_tecnica', 'id_normativa', 'id_normativareferencia', 'limitemax_d', 'limitemax_h'],
            lookups: {
                id_tecnica: { tableName: 'mae_tecnica', idColumn: 'id_tecnica', displayColumn: 'nombre_tecnica', noCreate: true },
                id_normativa: { tableName: 'mae_normativa', idColumn: 'id_normativa', displayColumn: 'nombre_normativa', noCreate: true },
                id_normativareferencia: { tableName: 'mae_normativareferencia', idColumn: 'id_normativareferencia', displayColumn: 'nombre_normativareferencia', noCreate: true }
            }
        },
        {
            id: 'laboratorios-ensayo',
            label: 'Laboratorios de Ensayo',
            icon: <IconFlask size={24} />,
            color: 'teal',
            description: 'Laboratorios a los que se derivan los análisis de una ficha. Al deshabilitar uno deja de ofrecerse en fichas nuevas.',
            tableName: 'mae_laboratorioensayo',
            idName: 'id_laboratorioensayo',
            area: 'tecnica',
            displayColumn: 'nombre_laboratorioensayo',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_laboratorioensayo', 'correo_electronico', 'etfa'],
            labels: { nombre_laboratorioensayo: 'Nombre del laboratorio', correo_electronico: 'Correo electrónico', etfa: 'ETFA' },
            maxLengths: { nombre_laboratorioensayo: 50, correo_electronico: 100 },
            hiddenIds: [0],
            fixedOptions: { etfa: [{ value: 'N', label: 'No' }, { value: 'S', label: 'Sí' }] }
        },
        {
            id: 'lugares-analisis',
            label: 'Lugares de Análisis',
            icon: <IconMicroscope size={24} />,
            color: 'cyan',
            description: 'Laboratorios y puntos de procesamiento.',
            tableName: 'mae_lugaranalisis',
            idName: 'id_lugaranalisis',
            area: 'tecnica',
            displayColumn: 'nombre_lugaranalisis',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_lugaranalisis', 'sigla', 'cod_contable']
        },
        {
            id: 'formas-canal',
            label: 'Formas de Canal',
            icon: <IconArrowMerge size={24} />,
            color: 'blue',
            description: 'Geometría de canales de vertido.',
            tableName: 'mae_formacanal',
            idName: 'id_formacanal',
            area: 'tecnica',
            displayColumn: 'nombre_formacanal'
        },
        {
            id: 'dispositivos',
            label: 'Dispositivos Hidráulicos',
            icon: <IconWaveSine size={24} />,
            color: 'blue',
            description: 'Elementos de control hidráulico.',
            tableName: 'mae_dispositivohidraulico',
            idName: 'id_dispositivohidraulico',
            area: 'tecnica',
            displayColumn: 'nombre_dispositivohidraulico'
        },
        {
            id: 'zonas-utm',
            label: 'Zonas UTM',
            icon: <IconMapPin size={24} />,
            color: 'orange',
            description: 'Zonas UTM para referenciación geográfica.',
            tableName: 'mae_zonautm',
            idName: 'id_zonautm',
            area: 'tecnica',
            displayColumn: 'nombre_zonautm',
            statusColumn: 'habilitado',
            summaryColumns: ['nombre_zonautm']
        },

        // AREA: SISTEMA
        {
            id: 'tipos-solicitud',
            label: 'Tipos de Solicitud (URS)',
            icon: <IconSettings size={24} />,
            color: 'dark',
            description: 'Configuración de tipos de requerimiento de servicio.',
            tableName: 'mae_solicitud_tipo',
            idName: 'id_tipo',
            area: 'sistema',
            displayColumn: 'nombre',
            statusColumn: 'estado',
            summaryColumns: ['nombre', 'area_destino', 'modulo_destino', 'cod_permiso_crear']
        },
        {
            id: 'permisos',
            label: 'Permisos del Sistema',
            icon: <IconShield size={24} />,
            color: 'red',
            description: 'Define qué acciones puede realizar cada rol en la plataforma.',
            tableName: 'mae_permiso',
            idName: 'id_permiso',
            area: 'sistema',
            displayColumn: 'nombre',
            summaryColumns: ['codigo', 'nombre', 'modulo', 'submodulo', 'tipo']
        },
        {
            id: 'notificacion-reglas',
            label: 'Reglas de Notificación',
            icon: <IconBell size={24} />,
            color: 'yellow',
            description: 'Configura cuándo y a quién se envían alertas automáticas.',
            tableName: 'mae_notificacion_regla',
            idName: 'id_regla',
            statusColumn: 'estado',
            area: 'sistema',
            displayColumn: 'codigo_evento',
            summaryColumns: ['codigo_evento', 'id_tipo_solicitud', 'id_usuario_destino', 'id_rol_destino', 'envia_web', 'envia_email'],
            lookups: {
                id_usuario_destino: { tableName: 'mae_usuario', idColumn: 'id_usuario', displayColumn: 'nombre_usuario' },
                id_rol_destino: { tableName: 'mae_rol', idColumn: 'id_rol', displayColumn: 'nombre_rol' },
                id_tipo_solicitud: { tableName: 'mae_solicitud_tipo', idColumn: 'id_tipo', displayColumn: 'nombre' }
            }
        },
        {
            id: 'eventos-notificacion',
            label: 'Eventos de Notificación',
            icon: <IconBolt size={24} />,
            color: 'orange',
            description: 'Catálogo de eventos del sistema que pueden disparar notificaciones.',
            tableName: 'mae_evento_notificacion',
            idName: 'id_evento',
            area: 'sistema',
            displayColumn: 'codigo_evento',
            summaryColumns: ['codigo_evento', 'descripcion', 'modulo', 'es_transaccional']
        }
    ] as MaestroConfig[]), []);

    // Hook must be declared before any conditional return
    const filteredBySearch = useMemo(() => {
        const q = hubSearch.toLowerCase();
        if (!q) return MAESTROS_CONFIG;
        return MAESTROS_CONFIG.filter(m =>
            m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)
        );
    }, [hubSearch, MAESTROS_CONFIG]);

    if (selectedMaestro) {
        const config = MAESTROS_CONFIG.find(m => m.id === selectedMaestro);
        if (!config) {
            setSelectedMaestro(null);
            return null;
        }

        // ESPECIALIZADO: Si es Empresa de Servicio, usar el componente premium dedicado
        if (config?.tableName === 'mae_empresaservicios') {
            return (
                <EmpresaServicioFormView
                    onBack={() => setSelectedMaestro(null)}
                />
            );
        }

        // ESPECIALIZADO: las técnicas se editan junto a sus normativas y tablas de referencia
        const extraTab = config.tableName === 'mae_tecnica'
            ? {
                label: 'Normativas y Referencias',
                icon: <IconScale size={16} />,
                render: (item: any) => <TecnicaReferencias idTecnica={Number(item.id_tecnica)} />
            }
            : undefined;

        // ESPECIALIZADO: vista unificada técnica ↔ normativa ↔ tabla de referencia
        if (config.tableName === 'App_Ma_ReferenciaAnalisis') {
            return <ReferenciasNormativasView onBack={() => setSelectedMaestro(null)} />;
        }

        return (
            <MaestroDataManager
                config={config}
                onBack={() => setSelectedMaestro(null)}
                extraTab={extraTab}
            />
        );
    }

    const renderGrid = (area: MaestroArea) => {
        const filtered = filteredBySearch.filter(m => m.area === area);

        if (filtered.length === 0) {
            return (
                <p className="mt-8 py-8 text-center text-sm text-muted-foreground">
                    No se encontraron maestros para "{hubSearch}" en esta área.
                </p>
            );
        }

        return (
            <Card className="mt-6 divide-y divide-border overflow-hidden p-0">
                {filtered.map((m) => (
                    <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMaestro(m.id)}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted"
                    >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                            {m.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-foreground">{m.label}</p>
                            <p className="truncate text-xs text-muted-foreground">{m.description}</p>
                        </div>
                        <IconChevronRight size={16} className="shrink-0 text-muted-foreground" />
                    </button>
                ))}
            </Card>
        );
    };

    const tabDefs: { key: MaestroArea; label: string; icon: React.ReactNode }[] = [
        { key: 'general', label: 'Organización', icon: <IconUsers size={15} /> },
        { key: 'medio-ambiente', label: 'Medio Ambiente', icon: <IconFlask size={15} /> },
        { key: 'logistica', label: 'Logística', icon: <IconTruckDelivery size={15} /> },
        { key: 'tecnica', label: 'Técnica', icon: <IconTool size={15} /> },
        { key: 'sistema', label: 'Configuración', icon: <IconSettings size={15} /> },
    ];

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Gestión de Maestros"
                subtitle="Administración completa de tablas de referencia del ecosistema ADL ONE."
                onBack={onBack}
                breadcrumbItems={[
                    { label: 'Informática', onClick: onBack },
                    { label: 'Maestros Hub' }
                ]}
            />

            <div className="relative mt-4 max-w-[450px]">
                <IconSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                    placeholder="Buscar maestro por nombre o descripción..."
                    value={hubSearch}
                    onChange={(e) => setHubSearch(e.target.value)}
                    className="h-9 pl-9"
                />
            </div>

            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as MaestroArea)} className="mt-8">
                <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-none border-b border-border bg-transparent p-0">
                    {tabDefs.map((t) => (
                        <TabsTrigger key={t.key} value={t.key} className="-mb-px gap-1.5 rounded-none border-b-2 border-transparent px-4 py-2.5 text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none">
                            {t.icon} {t.label}
                        </TabsTrigger>
                    ))}
                </TabsList>
                {tabDefs.map((t) => (
                    <TabsContent key={t.key} value={t.key}>
                        {renderGrid(t.key)}
                    </TabsContent>
                ))}
            </Tabs>
        </div>
    );
};
