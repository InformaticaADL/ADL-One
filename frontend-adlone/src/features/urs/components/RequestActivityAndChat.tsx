import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Attachment, AttachmentGroup, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription, AttachmentActions, AttachmentAction, AttachmentTrigger } from '@/components/ui/attachment';
import { cn } from '@/lib/utils';
import { IconMessage, IconSend, IconPaperclip, IconX, IconLock } from '@tabler/icons-react';
import { ursService } from '../../../services/urs.service';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import FileIcon from './FileIcon';

interface RequestActivityAndChatProps {
    request: any;
    onReload: () => void;
}

const RequestActivityAndChat: React.FC<RequestActivityAndChatProps> = ({ request, onReload }) => {
    const [comment, setComment] = useState('');
    const [sending, setSending] = useState(false);
    const [files, setFiles] = useState<File[]>([]);
    const viewport = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { token } = useAuth();
    const { showToast } = useToast();

    // Chat en vivo: mientras la solicitud está abierta y la pestaña visible, se piden los mensajes cada pocos segundos (los muestreadores
    // responden desde ADL SAMPLING). Solo se actualiza el chat; el resto del panel se recarga únicamente si cambió el estado.
    const [enVivo, setEnVivo] = useState<{ id: number; conversacion: any[] } | null>(null);
    const conversacion = enVivo?.id === request.id_solicitud ? enVivo!.conversacion : (request.conversacion || []);
    const recargar = useRef(onReload);
    recargar.current = onReload;
    useEffect(() => {
        setEnVivo(null);
        let activo = true;
        let consultando = false;
        const consultar = async () => {
            if (consultando || document.hidden) return;
            consultando = true;
            try {
                const datos = await ursService.getRequestDetail(request.id_solicitud);
                if (!activo) return;
                setEnVivo({ id: request.id_solicitud, conversacion: datos.conversacion || [] });
                if (datos.estado !== request.estado) recargar.current();
            } catch { /* sin conexión: se reintenta en la próxima vuelta */ } finally { consultando = false; }
        };
        const reloj = window.setInterval(consultar, REVISAR_CADA_MS);
        return () => { activo = false; window.clearInterval(reloj); };
    }, [request.id_solicitud, request.estado, request.conversacion]);

    const scrollToBottom = () => { viewport.current?.scrollTo({ top: viewport.current.scrollHeight, behavior: 'smooth' }); };
    const chatMessages = useMemo(() => conversacion.filter((m: any) => !m.es_sistema), [conversacion]);
    const ultimo = chatMessages.length ? chatMessages[chatMessages.length - 1].id_comentario : 0;
    useEffect(() => { scrollToBottom(); }, [ultimo, request.id_solicitud]);

    const handleSendMessage = async () => {
        if (!comment.trim() && files.length === 0) return;
        setSending(true);
        try {
            await ursService.addComment(request.id_solicitud, comment, false, files);
            setComment('');
            setFiles([]);
            onReload();
        } catch {
            showToast({ type: 'error', message: 'Error al enviar el mensaje' });
        } finally { setSending(false); }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendMessage(); }
    };

    const removeFile = (index: number) => setFiles(prev => prev.filter((_, i) => i !== index));

    const getUserColor = (userId: any) => {
        const idStr = String(userId || '0');
        let hash = 0;
        for (let i = 0; i < idStr.length; i++) hash = idStr.charCodeAt(i) + ((hash << 5) - hash);
        return BUBBLE_COLORS[Math.abs(hash) % BUBBLE_COLORS.length];
    };

    const getDateLabel = (dateStr: string): string => {
        const d = new Date(dateStr);
        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);
        if (d.toDateString() === today.toDateString()) return 'Hoy';
        if (d.toDateString() === yesterday.toDateString()) return 'Ayer';
        return d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
    };

    return (
        <div className="flex h-full flex-col overflow-hidden bg-background">
            <div className="flex shrink-0 items-center gap-2 border-b border-border p-3">
                <span className="flex h-[26px] w-[26px] items-center justify-center rounded-md bg-primary/10 text-primary">
                    <IconMessage size={15} />
                </span>
                <h4 className="m-0 text-xs font-bold uppercase tracking-wide text-muted-foreground">Chat de comunicación</h4>
            </div>

            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3" ref={viewport}>
                {chatMessages.length > 0 ? (
                    chatMessages.map((msg: any, i: number) => {
                        const isOwn = msg.es_mio;
                        const userColor = getUserColor(msg.id_usuario);
                        const msgDate = new Date(msg.fecha).toDateString();
                        const prevDate = i > 0 ? new Date(chatMessages[i - 1].fecha).toDateString() : null;
                        const showDateSep = msgDate !== prevDate;
                        return (
                            <React.Fragment key={msg.id_comentario ?? i}>
                                {showDateSep && (
                                    <div className="my-1 flex items-center gap-2">
                                        <div className="h-px flex-1 bg-border" />
                                        <span className="text-[11px] font-semibold capitalize text-muted-foreground">{getDateLabel(msg.fecha)}</span>
                                        <div className="h-px flex-1 bg-border" />
                                    </div>
                                )}
                                <div className={cn('flex max-w-[85%] flex-col', isOwn ? 'self-end items-end' : 'self-start items-start')}>
                                    <div className="mb-0.5 flex items-center gap-1.5">
                                        <span className="text-[11px] font-bold" style={{ color: isOwn ? 'var(--sc-primary)' : userColor }}>
                                            {msg.nombre_rol === 'Muestreador' ? `Muestreador ${msg.nombre_usuario}` : msg.nombre_usuario}
                                        </span>
                                        <span className="text-[11px] text-muted-foreground">{fechaYHora(msg.fecha)}</span>
                                    </div>
                                    <div className={cn(
                                        'whitespace-pre-wrap break-words rounded-xl border border-border px-3 py-2 text-sm leading-relaxed',
                                        isOwn ? 'rounded-br-sm bg-primary/10' : 'rounded-bl-sm bg-muted'
                                    )}>
                                        {msg.mensaje}
                                        {msg.adjuntos && msg.adjuntos.length > 0 && (
                                            <div className="mt-1.5 flex flex-col gap-1.5">
                                                {msg.adjuntos.map((file: any) => (
                                                    <Attachment key={file.id_adjunto} size="xs" className="max-w-[220px]">
                                                        <AttachmentTrigger asChild>
                                                            <a
                                                                target="_blank" rel="noreferrer"
                                                                href={`${import.meta.env.VITE_API_URL}/api/urs/download/${file.id_adjunto}?token=${token}`}
                                                                aria-label={`Descargar ${file.nombre_archivo}`}
                                                            />
                                                        </AttachmentTrigger>
                                                        <AttachmentMedia>
                                                            <FileIcon mimetype={file.tipo_archivo} filename={file.nombre_archivo} />
                                                        </AttachmentMedia>
                                                        <AttachmentContent>
                                                            <AttachmentTitle>{file.nombre_archivo}</AttachmentTitle>
                                                        </AttachmentContent>
                                                    </Attachment>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </React.Fragment>
                        );
                    })
                ) : (
                    <div className="py-10 text-center text-xs italic text-muted-foreground">Sin mensajes aún.</div>
                )}
            </div>

            {/* Escriben solo quien creó la solicitud, quien la gestiona o a quien está derivada (el backend también lo exige). */}
            {request.can_chat === false ? (
                <div className="flex shrink-0 items-center justify-center gap-1.5 border-t border-border p-3 text-xs text-muted-foreground">
                    <IconLock size={14} /> Solo lectura: no participa en esta solicitud.
                </div>
            ) : (
            <div className="flex shrink-0 flex-col gap-2 border-t border-border p-3">
                {files.length > 0 && (
                    <AttachmentGroup>
                        {files.map((f, i) => (
                            <Attachment key={i} size="xs">
                                <AttachmentMedia>
                                    <FileIcon filename={f.name} mimetype={f.type} />
                                </AttachmentMedia>
                                <AttachmentContent>
                                    <AttachmentTitle>{f.name}</AttachmentTitle>
                                    <AttachmentDescription>{(f.size / 1024).toFixed(0)} KB</AttachmentDescription>
                                </AttachmentContent>
                                <AttachmentActions>
                                    <AttachmentAction aria-label="Quitar archivo" onClick={() => removeFile(i)}>
                                        <IconX size={12} />
                                    </AttachmentAction>
                                </AttachmentActions>
                            </Attachment>
                        ))}
                    </AttachmentGroup>
                )}
                <div className="flex items-end gap-2">
                    <input ref={fileInputRef} type="file" multiple hidden
                        accept="image/*,application/pdf,.xlsx,.xls,.doc,.docx,.txt,.csv"
                        onChange={(e) => { const list = Array.from(e.target.files || []); setFiles(prev => [...prev, ...list]); e.target.value = ''; }} />
                    <Button variant="ghost" size="icon" title="Adjuntar archivo" onClick={() => fileInputRef.current?.click()}>
                        <IconPaperclip size={18} />
                    </Button>
                    <Textarea placeholder="Escribe un mensaje..." rows={1} className="flex-1 resize-none"
                        value={comment} onChange={(e) => setComment(e.target.value)} onKeyDown={handleKeyDown} />
                    <Button size="icon" disabled={sending || (!comment.trim() && files.length === 0)} onClick={handleSendMessage}>
                        {sending ? (
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                        ) : (
                            <IconSend size={18} />
                        )}
                    </Button>
                </div>
            </div>
            )}
        </div>
    );
};

const REVISAR_CADA_MS = 4000;

/** «30-11-2026 13:24», en la hora del equipo. */
const fechaYHora = (valor: string) => {
    const d = new Date(valor);
    const dos = (n: number) => String(n).padStart(2, '0');
    return Number.isNaN(d.getTime()) ? '' : `${dos(d.getDate())}-${dos(d.getMonth() + 1)}-${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
};

const BUBBLE_COLORS = ['#1677ff', '#389e0d', '#d46b08', '#722ed1', '#c41d7f', '#2f54eb', '#08979c', '#7cb305', '#531dab'];

export default RequestActivityAndChat;
