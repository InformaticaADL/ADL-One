import React, { useEffect, useRef, useState } from 'react';
import { IconCopy, IconDownload, IconPrinter, IconQrcode, IconRefresh } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '../../../contexts/ToastContext';
import { equipoService } from '../services/equipo.service';

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

type Datos = { url: string; qr: string; codigo: string; nombre: string; expira: string };

/**
 * QR por equipo. El código se genera SOLO al apretar «Generar código QR»: en ese momento el backend crea un token único
 * que vive 5 minutos. Al escanearlo, la persona ve toda la información del equipo (datos, puestas en marcha,
 * verificaciones e historial) de solo lectura, SIN iniciar sesión. Pasados los 5 minutos el enlace deja de funcionar.
 */
export const QrEquipoDialog: React.FC<{ equipo: { id_equipo: number; codigo?: string; nombre?: string } | null; onClose: () => void }> = ({ equipo, onClose }) => {
    const { showToast } = useToast();
    const [cargando, setCargando] = useState(false);
    const [datos, setDatos] = useState<Datos | null>(null);
    const [restante, setRestante] = useState(0); // segundos para que venza
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // Al abrir / cambiar de equipo no se genera nada: queda el botón para crearlo en el momento.
    useEffect(() => {
        setDatos(null);
        setRestante(0);
        setCargando(false);
    }, [equipo]);

    // Cuenta regresiva basada en la fecha de vencimiento que entrega el backend.
    useEffect(() => {
        if (!datos) return;
        const fin = new Date(datos.expira).getTime();
        const tick = () => {
            const s = Math.max(0, Math.round((fin - Date.now()) / 1000));
            setRestante(s);
            if (s <= 0 && timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        };
        tick();
        timerRef.current = setInterval(tick, 1000);
        return () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };
    }, [datos]);

    const generar = async () => {
        if (!equipo) return;
        setCargando(true);
        try {
            setDatos(await equipoService.getEquipoQr(equipo.id_equipo));
        } catch {
            showToast({ type: 'error', message: 'No se pudo generar el QR del equipo' });
        } finally {
            setCargando(false);
        }
    };

    const vencido = !!datos && restante <= 0;
    const activo = !!datos && !vencido;
    const codigo = datos?.codigo || equipo?.codigo || 'Equipo';
    const nombre = datos?.nombre || equipo?.nombre || '';
    const mmss = `${Math.floor(restante / 60)}:${String(restante % 60).padStart(2, '0')}`;

    const imprimir = () => {
        if (!datos) return;
        const w = window.open('', '_blank', 'width=720,height=900');
        if (!w) { showToast({ type: 'error', message: 'El navegador bloqueó la ventana de impresión' }); return; }
        w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QR equipo ${escapar(codigo)}</title>
<style>body{font-family:system-ui,Segoe UI,Roboto,sans-serif;text-align:center;color:#0f172a;margin:40px}h1{font-size:26px;margin:0 0 6px}
p{font-size:16px;color:#334155;margin:6px 0}img{width:380px;height:380px;margin:18px 0}.url{font-size:12px;color:#64748b;word-break:break-all}
.aviso{font-size:13px;color:#b91c1c;font-weight:600}ol{text-align:left;display:inline-block;font-size:15px;color:#334155}</style></head><body>
<h1>${escapar(codigo)}</h1><p>${escapar(nombre)}</p>
<img src="${datos.qr}" alt="Código QR del equipo">
<ol><li>Escanee el código con la cámara del celular.</li><li>Verá toda la información del equipo (datos, puestas en marcha, verificaciones e historial), de solo lectura.</li></ol>
<p class="aviso">Este código vence a los 5 minutos de generado.</p>
<p class="url">${escapar(datos.url)}</p></body></html>`);
        w.document.close();
        w.focus();
        setTimeout(() => w.print(), 300);
    };

    const copiar = async () => {
        if (!datos) return;
        try { await navigator.clipboard.writeText(datos.url); showToast({ type: 'success', message: 'Dirección copiada' }); } catch { showToast({ type: 'error', message: 'No se pudo copiar' }); }
    };

    return (
        <Dialog open={!!equipo} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>QR del equipo · {codigo}</DialogTitle>
                    <DialogDescription>
                        Genere el código y escanéelo con el celular: abre la ficha del equipo (datos, puestas en marcha, verificaciones e historial) de solo lectura, sin iniciar sesión. El código vence a los <b>5 minutos</b> de generado.
                    </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col items-center gap-3">
                    {!datos ? (
                        <Button onClick={generar} disabled={cargando} className="my-6">
                            {cargando
                                ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                                : <IconQrcode size={16} />} Generar código QR
                        </Button>
                    ) : vencido ? (
                        <>
                            <p className="py-6 text-center text-sm text-muted-foreground">El código QR venció (dura 5 minutos). Genere uno nuevo para volver a escanearlo.</p>
                            <Button onClick={generar} disabled={cargando}>
                                {cargando
                                    ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                                    : <IconRefresh size={16} />} Generar nuevo código
                            </Button>
                        </>
                    ) : activo && (
                        <>
                            <img src={datos.qr} alt={`Código QR del equipo ${codigo}`} className="h-64 w-64 rounded-lg border border-border bg-white p-2" />
                            <p className="text-sm font-semibold tabular-nums">Vence en {mmss}</p>
                            <p className="break-all text-center text-xs text-muted-foreground">{datos.url}</p>
                            <div className="flex flex-wrap justify-center gap-2">
                                <Button onClick={imprimir}><IconPrinter size={16} /> Imprimir</Button>
                                <Button variant="outline" asChild>
                                    <a href={datos.qr} download={`QR-${codigo.replace(/[\\/:*?"<>|]/g, '-')}.png`}><IconDownload size={16} /> Descargar</a>
                                </Button>
                                <Button variant="outline" onClick={copiar}><IconCopy size={16} /> Copiar dirección</Button>
                                <Button variant="ghost" onClick={generar} disabled={cargando}><IconRefresh size={16} /> Nuevo</Button>
                            </div>
                        </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
};
