// Quién canceló un muestreo, cuándo, por qué y con qué fotos; y la opción de reactivarlo. Deshacer no borra: queda en el historial.
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ProtectedContent } from '../../../components/auth/ProtectedContent';
import { useToast } from '../../../contexts/ToastContext';
import apiClient from '../../../config/axios.config';

interface Cancelacion {
    id_cancelacion: number;
    origen: 'APP' | 'ADL';
    nombre_usuario: string | null;
    observacion: string | null;
    motivo: string | null;
    fecha: string;
    deshecha_por: string | null;
    deshecha_en: string | null;
    fotos: { id_foto: number; nombre_archivo: string }[];
}

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

interface Props {
    idAgenda: number;
    /** Se llama después de reactivar, para recargar la vista. */
    onReactivado?: () => void;
}

export const CancelacionesMuestreo: React.FC<Props> = ({ idAgenda, onReactivado }) => {
    const { showToast } = useToast();
    const [lista, setLista] = useState<Cancelacion[] | null>(null);
    const [error, setError] = useState(false);
    const [confirmando, setConfirmando] = useState(false);
    const [reactivando, setReactivando] = useState(false);
    const [version, setVersion] = useState(0);

    useEffect(() => {
        let activo = true;
        setError(false);
        apiClient.get(`/api/fichas/agenda/${idAgenda}/cancelaciones`)
            .then((r) => { if (activo) setLista(r.data?.data ?? []); })
            .catch(() => { if (activo) setError(true); });
        return () => { activo = false; };
    }, [idAgenda, version]);

    const verFoto = async (idFoto: number) => {
        try {
            const r = await apiClient.get(`/api/fichas/cancelaciones/foto/${idFoto}`, { responseType: 'blob' });
            const url = URL.createObjectURL(r.data);
            window.open(url, '_blank', 'noopener');
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch {
            showToast({ type: 'error', message: 'No se pudo abrir la foto.' });
        }
    };

    const reactivar = async () => {
        setReactivando(true);
        try {
            await apiClient.post(`/api/fichas/agenda/${idAgenda}/reactivar`);
            showToast({ type: 'success', message: 'Muestreo reactivado.' });
            setConfirmando(false);
            setVersion((v) => v + 1);
            onReactivado?.();
        } catch (e) {
            const mensaje = (e as { response?: { data?: { message?: string } } }).response?.data?.message;
            showToast({ type: 'error', message: mensaje || 'No se pudo reactivar el muestreo.' });
        } finally {
            setReactivando(false);
        }
    };

    if (error) return <p role="alert" className="text-[13px] text-destructive">No se pudo cargar quién canceló este muestreo.</p>;
    if (lista === null) return <p role="status" className="text-[13px] text-muted-foreground">Cargando la cancelación…</p>;
    if (lista.length === 0) return <p className="text-[13px] text-muted-foreground">Sin detalle registrado (cancelación anterior a este registro).</p>;

    const vigente = lista.find((c) => !c.deshecha_en);

    return (
        <div className="flex flex-col gap-2">
            {lista.map((c) => (
                <div key={c.id_cancelacion} className={`rounded-md border p-3 text-[13px] ${c.deshecha_en ? 'border-border opacity-70' : 'border-destructive/30 bg-destructive/5'}`}>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{c.origen === 'APP' ? 'Cancelado en terreno' : 'Cancelado en ADL'} por {c.nombre_usuario || 'sin nombre'}</span>
                        <span className="text-muted-foreground">{fechaHora(c.fecha)}</span>
                        {c.deshecha_en && <Badge variant="outline">Deshecha</Badge>}
                    </div>
                    <div className="mt-1">{c.motivo || 'Sin motivo'}{c.observacion ? `: ${c.observacion}` : ''}</div>
                    {c.fotos.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-2">
                            {c.fotos.map((f, i) => (
                                <Button key={f.id_foto} variant="outline" size="sm" onClick={() => verFoto(f.id_foto)}>Ver foto {i + 1}</Button>
                            ))}
                        </div>
                    )}
                    {c.deshecha_en && <div className="mt-1 text-muted-foreground">Deshecha por {c.deshecha_por || 'sin nombre'} el {fechaHora(c.deshecha_en)}</div>}
                </div>
            ))}
            {vigente && (
                <ProtectedContent permission="MA_CALENDARIO_CANCELAR">
                    {confirmando ? (
                        <div className="flex flex-wrap items-center gap-2 text-[13px]">
                            <span>Vuelve al estado que tenía antes de cancelarse. ¿Reactivar?</span>
                            <Button size="sm" disabled={reactivando} onClick={reactivar}>{reactivando ? 'Reactivando…' : 'Sí, reactivar'}</Button>
                            <Button size="sm" variant="outline" disabled={reactivando} onClick={() => setConfirmando(false)}>No</Button>
                        </div>
                    ) : (
                        <Button variant="outline" size="sm" className="self-start" onClick={() => setConfirmando(true)}>Reactivar muestreo</Button>
                    )}
                </ProtectedContent>
            )}
        </div>
    );
};
