import React from 'react';
import { IconSignature } from '@tabler/icons-react';
import { useAuth } from '../../../contexts/AuthContext';
import { PageHeader } from '../../../components/layout/PageHeader';
import { HubGrid, type HubOption } from '../components/HubGrid';

interface Props {
    onNavigate: (view: string) => void;
    onBack: () => void;
}

export const AdminEstadisticaHub: React.FC<Props> = ({ onNavigate, onBack }) => {
    const { hasPermission } = useAuth();

    const OPTIONS: HubOption[] = [
        {
            id: 'admin-estadistica-firmas',
            label: 'Firmas Sernapesca',
            icon: <IconSignature size={19} stroke={1.75} />,
            description:
                'Gestión de firmas digitales (Jefe de Laboratorio y GEM) almacenadas en ReporteSernapesca para los informes PDF.',
        },
    ];

    const visibleOptions = OPTIONS.filter(() =>
        hasPermission(['EST_ACCESO', 'AI_ACCESO', 'INF_ACCESO'])
    );

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Estadística"
                subtitle="Configuración y recursos del área de Estadística y Reportes Sernapesca."
                onBack={onBack}
                breadcrumbItems={[
                    { label: 'Admin. Info', onClick: onBack },
                    { label: 'Estadística' },
                ]}
            />

            <HubGrid options={visibleOptions} onNavigate={onNavigate} />
        </div>
    );
};
