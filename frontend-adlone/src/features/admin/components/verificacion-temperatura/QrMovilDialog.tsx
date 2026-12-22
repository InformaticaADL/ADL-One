import React, { useEffect, useState } from 'react';
import { IconCopy, IconDownload, IconPrinter } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '../../../../contexts/ToastContext';
import { verificacionTemperaturaService as api } from '../../services/verificacionTemperatura.service';

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/**
 * QR fijo para hacer la Verificación de Temperatura desde el celular: se imprime y se pega en el laboratorio o la sede.
 * Al escanearlo se entra con el usuario de ADL One (mismos permisos y alcance por sede).
 */
export const QrMovilDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
    const { showToast } = useToast();
    const [datos, setDatos] = useState<{ url: string; qr: string } | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        if (!open || datos) return;
        let vigente = true;
        api.qrMovil().then((d) => { if (vigente) setDatos(d); }).catch(() => { if (vigente) setError(true); });
        return () => { vigente = false; };
    }, [open, datos]);

    const imprimir = () => {
        if (!datos) return;
        const w = window.open('', '_blank', 'width=720,height=900');
        if (!w) { showToast({ type: 'error', message: 'El navegador bloqueó la ventana de impresión' }); return; }
        w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QR Verificación de Temperatura</title>
<style>body{font-family:system-ui,Segoe UI,Roboto,sans-serif;text-align:center;color:#0f172a;margin:40px}h1{font-size:26px;margin:0 0 6px}
p{font-size:16px;color:#334155;margin:6px 0}img{width:380px;height:380px;margin:18px 0}.url{font-size:12px;color:#64748b;word-break:break-all}
ol{text-align:left;display:inline-block;font-size:15px;color:#334155}</style></head><body>
<h1>Verificación de Temperatura</h1><p>ADL One · OI-FoGe-39</p>
<img src="${datos.qr}" alt="Código QR">
<ol><li>Escanee el código con la cámara del celular.</li><li>Ingrese con su usuario y contraseña de ADL One.</li><li>Toque «Crear ficha», elija la sede y el equipo, y registre las temperaturas.</li></ol>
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
        <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>QR para el celular</DialogTitle>
                    <DialogDescription>
                        Imprímalo y péguelo en el laboratorio o la sede. Al escanearlo, cada persona entra con su usuario de ADL One y puede crear y llenar fichas desde el celular; aparecen aquí al instante.
                    </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col items-center gap-3">
                    {datos ? (
                        <>
                            <img src={datos.qr} alt="Código QR de Verificación de Temperatura" className="h-64 w-64 rounded-lg border border-border bg-white p-2" />
                            <p className="break-all text-center text-xs text-muted-foreground">{datos.url}</p>
                            <div className="flex flex-wrap justify-center gap-2">
                                <Button onClick={imprimir}><IconPrinter size={16} /> Imprimir</Button>
                                <Button variant="outline" asChild>
                                    <a href={datos.qr} download="QR-verificacion-temperatura.png"><IconDownload size={16} /> Descargar</a>
                                </Button>
                                <Button variant="outline" onClick={copiar}><IconCopy size={16} /> Copiar dirección</Button>
                            </div>
                        </>
                    ) : error ? (
                        <p className="py-8 text-sm text-destructive">No se pudo generar el QR.</p>
                    ) : (
                        <span className="my-10 h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
};
