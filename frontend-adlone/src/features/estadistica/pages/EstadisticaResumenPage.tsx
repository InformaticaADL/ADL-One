import React from 'react';
import { IconChartPie } from '@tabler/icons-react';
import { Card } from '@/components/ui/card';
import { PageHeader } from '../../../components/layout/PageHeader';

interface Props {
    onBack?: () => void;
}

// Portada de la unidad Estadística. Las vistas (gráficos, tablas, exportes) se agregan como
// nuevos enlaces del módulo 'estadistica' (mae_menu_link + sidebarModules.ts + DashboardPage.tsx).
export const EstadisticaResumenPage: React.FC<Props> = ({ onBack }) => (
    <div className="dashboard-content">
        <PageHeader title="Estadística" subtitle="Indicadores y análisis de datos de ADL" onBack={onBack} />
        <Card className="flex flex-col items-center gap-2 p-10 text-center">
            <IconChartPie size={32} stroke={1.5} className="text-muted-foreground" />
            <p className="text-sm text-muted-foreground">La unidad está lista. Aún no hay indicadores configurados.</p>
        </Card>
    </div>
);
