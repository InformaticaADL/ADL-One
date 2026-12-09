import apiClient from '../config/axios.config';

export const adminService = {
    // --- MUESTREADORES ---
    getMuestreadores: async (nombre?: string, estado: string = 'ACTIVOS') => {
        const response = await apiClient.get('/api/admin/muestreadores', {
            params: { nombre, estado }
        });
        return response.data;
    },
    createMuestreador: async (data: any) => {
        const response = await apiClient.post('/api/admin/muestreadores', data);
        return response.data;
    },

    // Notifica a quienes sí tienen permiso de crear muestreadores — no crea nada.
    solicitarNuevoMuestreador: async (nombre: string, origen: string) => {
        const response = await apiClient.post('/api/admin/muestreadores/solicitar', { nombre, origen });
        return response.data;
    },

    getUsuarios: async () => {
        // Points to rbac users endpoint, returns all internal users
        const response = await apiClient.get('/api/rbac/users');
        return response.data;
    },

    updateMuestreador: async (id: number, data: any) => {
        const response = await apiClient.put(`/api/admin/muestreadores/${id}`, data);
        return response.data;
    },

    disableMuestreador: async (id: number) => {
        const response = await apiClient.delete(`/api/admin/muestreadores/${id}`);
        return response.data;
    },

    disableWithReassignment: async (id: number, reassignmentOptions: any) => {
        const response = await apiClient.post(`/api/admin/muestreadores/${id}/disable-with-reassignment`, {
            reassignmentOptions
        });
        return response.data;
    },

    enableMuestreador: async (id: number) => {
        const response = await apiClient.put(`/api/admin/muestreadores/${id}/enable`);
        return response.data;
    },

    // --- ENTRENAMIENTO & DOCUMENTOS ---
    setEntrenamiento: async (id: number, en_entrenamiento: 'S' | 'N') => {
        const response = await apiClient.patch(`/api/admin/muestreadores/${id}/entrenamiento`, { en_entrenamiento });
        return response.data;
    },
    getDocumentosMuestreador: async (id: number) => {
        const response = await apiClient.get(`/api/admin/muestreadores/${id}/documentos`);
        return response.data.data;
    },
    uploadDocumentoMuestreador: async (id: number, file: File, nombre_documento: string, descripcion?: string, id_competencia?: number, onProgreso?: (porcentaje: number) => void) => {
        const form = new FormData();
        form.append('archivo', file);
        form.append('nombre_documento', nombre_documento);
        if (descripcion) form.append('descripcion', descripcion);
        if (id_competencia) form.append('id_competencia', String(id_competencia));
        const response = await apiClient.post(`/api/admin/muestreadores/${id}/documentos`, form, {
            headers: { 'Content-Type': 'multipart/form-data' },
            // Un PDF grande puede tardar varios minutos: sin el corte de 30 s del cliente.
            timeout: 0,
            onUploadProgress: (e) => { if (onProgreso && e.total) onProgreso(Math.round((e.loaded / e.total) * 100)); },
        });
        return response.data.data;
    },
    deleteDocumentoMuestreador: async (idDoc: number) => {
        const response = await apiClient.delete(`/api/admin/muestreadores/documentos/${idDoc}`);
        return response.data;
    },

    // --- COMPETENCIAS ---
    getCompetencias: async (incluirInactivas = false) => {
        const response = await apiClient.get('/api/admin/competencias', { params: incluirInactivas ? { incluirInactivas: 1 } : {} });
        return response.data.data;
    },
    createCompetencia: async (data: { nombre_competencia: string; descripcion?: string; orden?: number }) => {
        const response = await apiClient.post('/api/admin/competencias', data);
        return response.data;
    },
    updateCompetencia: async (id: number, data: { nombre_competencia: string; descripcion?: string; orden?: number }) => {
        const response = await apiClient.put(`/api/admin/competencias/${id}`, data);
        return response.data;
    },
    deleteCompetencia: async (id: number) => {
        const response = await apiClient.delete(`/api/admin/competencias/${id}`);
        return response.data;
    },
    reactivateCompetencia: async (id: number) => {
        const response = await apiClient.put(`/api/admin/competencias/${id}/reactivar`);
        return response.data;
    },
    getCompetenciasMuestreador: async (id: number) => {
        const response = await apiClient.get(`/api/admin/muestreadores/${id}/competencias`);
        return response.data.data;
    },
    setCompetenciasMuestreador: async (id: number, ids: number[]) => {
        const response = await apiClient.put(`/api/admin/muestreadores/${id}/competencias`, { ids });
        return response.data;
    },
    habilitarCompetenciaMuestreador: async (id: number, idCompetencia: number, observacion: string) => {
        const response = await apiClient.post(`/api/admin/muestreadores/${id}/competencias/${idCompetencia}`, { observacion });
        return response.data;
    },
    deshabilitarCompetenciaMuestreador: async (id: number, idCompetencia: number, observacion: string) => {
        const response = await apiClient.delete(`/api/admin/muestreadores/${id}/competencias/${idCompetencia}`, { data: { observacion } });
        return response.data;
    },
    getHistorialCompetenciasMuestreador: async (id: number) => {
        const response = await apiClient.get(`/api/admin/muestreadores/${id}/competencias/historial`);
        return response.data.data;
    },

    // --- PERFIL / RENDIMIENTO ---
    getEstadisticasMuestreador: async (id: number, fechaInicio: string, fechaFin: string) => {
        const response = await apiClient.get(`/api/admin/muestreadores/${id}/estadisticas`, {
            params: { fecha_inicio: fechaInicio, fecha_fin: fechaFin }
        });
        return response.data.data;
    },
    getAgendaMuestreador: async (id: number, fechaInicio: string, fechaFin: string) => {
        const response = await apiClient.get(`/api/admin/muestreadores/${id}/agenda`, {
            params: { fecha_inicio: fechaInicio, fecha_fin: fechaFin }
        });
        return response.data.data;
    },

    checkDuplicateMuestreador: async (nombre: string, correo: string) => {
        const response = await apiClient.get('/api/admin/muestreadores/check-duplicate', {
            params: { nombre, correo }
        });
        return response.data;
    },

    // --- SOLICITUDES ---
    createSolicitud: async (data: any) => {
        const response = await apiClient.post('/api/admin/solicitudes', data);
        return response.data;
    },

    getSolicitudes: async (params?: { estado?: string; solo_mias?: boolean; origen_solicitud?: string; estado_tecnica?: string; id_equipo?: number | string }) => {
        const response = await apiClient.get('/api/admin/solicitudes', {
            params
        });
        return response.data;
    },

    getSolicitudesByEquipo: async (idEquipo: number | string) => {
        const response = await apiClient.get(`/api/admin/equipos/${idEquipo}/solicitudes`);
        return response.data;
    },

    getSolicitudHistorial: async (id: number) => {
        const response = await apiClient.get(`/api/admin/solicitudes/${id}/historial`);
        return response.data;
    },

    updateSolicitudStatus: async (id: number, estado: string, feedback: string, datos_json?: any, id_equipo_procesado?: string | number, accion_item?: 'APROBADO' | 'RECHAZADO' | 'ACTIVAR_EQUIPO') => {
        const response = await apiClient.put(`/api/admin/solicitudes/${id}/status`, {
            estado,
            feedback_admin: feedback,
            datos_json,
            id_equipo_procesado,
            accion_item
        });
        return response.data;
    },

    reviewSolicitudTechnical: async (id: number, estado_tecnica: string, feedback: string, datos_json?: any) => {
        const response = await apiClient.put(`/api/admin/solicitudes/${id}/technical-review`, {
            estado_tecnica,
            feedback,
            datos_json
        });
        return response.data;
    },

    acceptSolicitudForReview: async (id: number, feedback?: string) => {
        const response = await apiClient.post(`/api/admin/solicitudes/${id}/accept-review`, { feedback });
        return response.data;
    },

    // --- EQUIPOS ---
    updateEquipo: async (id: number | string, data: any) => {
        const response = await apiClient.put(`/api/admin/equipos/${id}`, data);
        return response.data;
    },


    getDashboardStats: async () => {
        const response = await apiClient.get('/api/admin/dashboard/stats');
        return response.data;
    },

    // --- CALENDARIO REPLICA ---
    getCalendarioReplica: async (mes?: number, ano?: number) => {
        const response = await apiClient.get('/api/admin/calendario', {
            params: { mes, ano }
        });
        return response.data;
    },

    getExportPdf: async (params: any = {}) => {
        try {
            const response = await apiClient.get('/api/admin/export-pdf', {
                params: { 
                    params: JSON.stringify(params) 
                },
                responseType: 'blob'
            });
            return response.data;
        } catch (error) {
            console.error('Error in getExportPdf:', error);
            throw error;
        }
    },

    getMuestreadoresPdf: async (nombre?: string, estado?: string) => {
        const response = await apiClient.get('/api/admin/muestreadores/export-pdf', {
            params: { nombre, estado },
            responseType: 'blob'
        });
        return response.data;
    },

    getEquipmentComparison: async (idOriginal: number | string, idNueva: number | string, idMuestreador: number | string) => {
        const response = await apiClient.get('/api/admin/equipos/comparison-resampling', {
            params: { idOriginal, idNueva, idMuestreador }
        });
        return response.data;
    }
};
