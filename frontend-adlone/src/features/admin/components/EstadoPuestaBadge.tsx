import React from 'react';
import { IconArrowBackUp, IconBan, IconCircleCheck, IconClock, IconEdit } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import type { AreaPuestaMarcha, EstadoPuestaMarcha } from '../services/puestaMarcha.service';

/**
 * Estado de una puesta en marcha con el paso exacto en que está: pendiente de rellenar (creada por un traspaso),
 * pendiente de la firma del Área Técnica o de Gestión de Calidad, rechazada, aprobada o anulada. Lo usan la página de
 * Puesta en Marcha y el inventario de equipos.
 */
export const EstadoPuestaBadge: React.FC<{ estado: EstadoPuestaMarcha; falta?: AreaPuestaMarcha | null }> = ({ estado, falta }) => (
    estado === 'APROBADA' ? <Badge variant="success" className="gap-1"><IconCircleCheck size={12} /> Aprobada</Badge>
        : estado === 'ANULADA' ? <Badge variant="destructive" className="gap-1"><IconBan size={12} /> Anulada</Badge>
            : estado === 'RECHAZADA' ? <Badge variant="outline" className="gap-1 border-destructive/50 text-destructive"><IconArrowBackUp size={12} /> Rechazada</Badge>
                : estado === 'POR_RELLENAR' ? <Badge variant="outline" className="gap-1 border-warning/60 text-warning"><IconEdit size={12} /> Pendiente de rellenar</Badge>
                    : falta === 'TECNICA' ? <Badge variant="warning" className="gap-1"><IconClock size={12} /> Pendiente firma Área Técnica</Badge>
                        : falta === 'CALIDAD' ? <Badge variant="warning" className="gap-1"><IconClock size={12} /> Pendiente firma Calidad</Badge>
                            : <Badge variant="warning" className="gap-1"><IconClock size={12} /> Pendiente de aprobación</Badge>
);

export default EstadoPuestaBadge;
