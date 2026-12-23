import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    IconCheck,
    IconPencil,
    IconSearch,
    IconSignature,
    IconTrash,
    IconUpload,
} from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { PageHeader } from '../../../components/layout/PageHeader';
import {
    SignaturePad,
    type SignaturePadHandle,
} from '../../admin/components/verificacion-temperatura/SignaturePad';
import {
    estadisticaService,
    type UsuarioFirmaSernapesca,
} from '../services/estadistica.service';

interface Props {
    onBack: () => void;
}

const leerImagenComoDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
        reader.onload = () => {
            const raw = String(reader.result || '');
            const img = new Image();
            img.onerror = () => reject(new Error('El archivo no es una imagen válida.'));
            img.onload = () => {
                const maxW = 900;
                const scale = img.width > maxW ? maxW / img.width : 1;
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(raw);
                    return;
                }
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/png'));
            };
            img.src = raw;
        };
        reader.readAsDataURL(file);
    });

export const FirmasSernapescaPage: React.FC<Props> = ({ onBack }) => {
    const [usuarios, setUsuarios] = useState<UsuarioFirmaSernapesca[]>([]);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [busqueda, setBusqueda] = useState('');
    const [filtroEstado, setFiltroEstado] = useState<'todos' | 'con_firma' | 'sin_firma'>('todos');

    const [seleccionado, setSeleccionado] = useState<UsuarioFirmaSernapesca | null>(null);
    const [modo, setModo] = useState<'importar' | 'dibujar'>('importar');
    const [cargo, setCargo] = useState('');
    const [previewImg, setPreviewImg] = useState<string | null>(null);
    const [padVacio, setPadVacio] = useState(true);
    const [guardando, setGuardando] = useState(false);
    const [modalError, setModalError] = useState<string | null>(null);

    const padRef = useRef<SignaturePadHandle>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const cargar = useCallback(async () => {
        setCargando(true);
        setError(null);
        try {
            const lista = await estadisticaService.listarFirmas();
            setUsuarios(lista);
        } catch (err: unknown) {
            const e = err as { response?: { data?: { message?: string } }; message?: string };
            setError(e?.response?.data?.message || e?.message || 'Error al cargar firmas.');
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        void cargar();
    }, [cargar]);

    const filtrados = useMemo(() => {
        const q = busqueda.trim().toLowerCase();
        return usuarios.filter((u) => {
            if (filtroEstado === 'con_firma' && !u.firma) return false;
            if (filtroEstado === 'sin_firma' && u.firma) return false;
            if (!q) return true;
            return (
                String(u.id_usuario).includes(q) ||
                (u.sede || '').toLowerCase().includes(q) ||
                (u.usuario || '').toLowerCase().includes(q) ||
                (u.nombre_usuario || '').toLowerCase().includes(q) ||
                (u.cargo || '').toLowerCase().includes(q)
            );
        });
    }, [usuarios, busqueda, filtroEstado]);

    const abrirModal = (u: UsuarioFirmaSernapesca) => {
        setSeleccionado(u);
        setCargo(u.cargo || '');
        setPreviewImg(u.firma?.imagen || null);
        setModo('importar');
        setPadVacio(true);
        setModalError(null);
    };

    const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (!f) return;
        setModalError(null);
        try {
            const dataUrl = await leerImagenComoDataUrl(f);
            setPreviewImg(dataUrl);
        } catch (err: unknown) {
            const ex = err as { message?: string };
            setModalError(ex?.message || 'Error al procesar la imagen.');
        } finally {
            e.target.value = '';
        }
    };

    const guardar = async () => {
        if (!seleccionado) return;
        setModalError(null);

        let imagenFinal: string | null = null;
        let origen: 'DIBUJADA' | 'IMPORTADA' = 'IMPORTADA';

        if (modo === 'dibujar') {
            imagenFinal = padRef.current?.toDataURL() || null;
            origen = 'DIBUJADA';
        } else {
            imagenFinal = previewImg;
            origen = 'IMPORTADA';
        }

        if (!imagenFinal) {
            setModalError(
                modo === 'dibujar'
                    ? 'Debe dibujar la firma antes de guardar.'
                    : 'Debe importar una imagen de firma antes de guardar.'
            );
            return;
        }

        setGuardando(true);
        try {
            await estadisticaService.guardarFirma(seleccionado.id_usuario, {
                imagen: imagenFinal,
                origen,
                cargo: cargo.trim() || undefined,
            });
            setSeleccionado(null);
            await cargar();
        } catch (err: unknown) {
            const e = err as { response?: { data?: { message?: string } }; message?: string };
            setModalError(e?.response?.data?.message || e?.message || 'Error al guardar la firma.');
        } finally {
            setGuardando(false);
        }
    };

    const quitar = async () => {
        if (!seleccionado?.firma) return;
        setGuardando(true);
        setModalError(null);
        try {
            await estadisticaService.quitarFirma(seleccionado.id_usuario);
            setSeleccionado(null);
            await cargar();
        } catch (err: unknown) {
            const e = err as { response?: { data?: { message?: string } }; message?: string };
            setModalError(e?.response?.data?.message || e?.message || 'Error al quitar la firma.');
        } finally {
            setGuardando(false);
        }
    };

    const totalConFirma = useMemo(() => usuarios.filter((u) => !!u.firma).length, [usuarios]);

    return (
        <div className="shadcn-scope space-y-5 p-4 md:p-6">
            <PageHeader
                title="Firmas Sernapesca"
                subtitle="Firmas digitales dedicadas en ReporteSernapesca para informes de Jefe de Laboratorio y GEM."
                onBack={onBack}
                breadcrumbItems={[
                    { label: 'Admin. Info' },
                    { label: 'Estadística', onClick: onBack },
                    { label: 'Firmas Sernapesca' },
                ]}
                rightSection={
                    <Badge variant="secondary">
                        {totalConFirma} firma(s) registrada(s)
                    </Badge>
                }
            />

            <Card>
                <CardContent className="space-y-4 pt-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="relative max-w-sm flex-1">
                            <IconSearch
                                size={15}
                                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                            />
                            <Input
                                placeholder="Buscar por ID, nombre o usuario..."
                                value={busqueda}
                                onChange={(e) => setBusqueda(e.target.value)}
                                className="pl-9"
                            />
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                            {(
                                [
                                    ['todos', 'Todos'],
                                    ['con_firma', 'Con firma'],
                                    ['sin_firma', 'Sin firma'],
                                ] as const
                            ).map(([id, label]) => (
                                <Button
                                    key={id}
                                    size="sm"
                                    variant={filtroEstado === id ? 'default' : 'outline'}
                                    onClick={() => setFiltroEstado(id)}
                                >
                                    {label}
                                </Button>
                            ))}
                        </div>
                    </div>

                    {error && (
                        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                            {error}
                        </div>
                    )}

                    <div className="overflow-x-auto rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-20">ID</TableHead>
                                    <TableHead>Sede</TableHead>
                                    <TableHead>Nombre</TableHead>
                                    <TableHead>Usuario</TableHead>
                                    <TableHead>Cargo</TableHead>
                                    <TableHead>Firma vigente</TableHead>
                                    <TableHead className="text-right">Acción</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {cargando ? (
                                    <TableRow>
                                        <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                                            Cargando usuarios...
                                        </TableCell>
                                    </TableRow>
                                ) : filtrados.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                                            No se encontraron usuarios.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    filtrados.map((u) => (
                                        <TableRow key={u.id_usuario}>
                                            <TableCell className="font-mono text-xs">{u.id_usuario}</TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <Badge variant="outline">{u.sede || '—'}</Badge>
                                            </TableCell>
                                            <TableCell className="font-medium">{u.usuario}</TableCell>
                                            <TableCell className="text-muted-foreground">{u.nombre_usuario}</TableCell>
                                            <TableCell className="text-muted-foreground">{u.cargo || '—'}</TableCell>
                                            <TableCell>
                                                {u.firma ? (
                                                    <div className="flex items-center gap-2">
                                                        <img
                                                            src={u.firma.imagen}
                                                            alt={`Firma ${u.usuario}`}
                                                            className="h-8 max-w-[110px] rounded border bg-white object-contain p-0.5"
                                                        />
                                                        <Badge variant="outline" className="text-[11px]">
                                                            {u.firma.origen === 'DIBUJADA' ? 'Dibujada' : 'Importada'}
                                                        </Badge>
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-muted-foreground">Sin firma</span>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => abrirModal(u)}
                                                >
                                                    <IconSignature size={15} className="mr-1.5" />
                                                    {u.firma ? 'Actualizar' : 'Registrar'}
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>

            <Dialog open={!!seleccionado} onOpenChange={(open) => !open && setSeleccionado(null)}>
                <DialogContent className="shadcn-scope max-w-lg">
                    <DialogHeader>
                        <DialogTitle>
                            Firma digital — {seleccionado?.usuario || seleccionado?.nombre_usuario || ''} (ID {seleccionado?.id_usuario})
                        </DialogTitle>
                        <DialogDescription className="sr-only">
                            Registrar, importar o dibujar la firma digital del usuario seleccionado.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-2">
                        <div>
                            <label className="mb-1 block text-xs font-medium text-muted-foreground">
                                Cargo (opcional)
                            </label>
                            <Input
                                value={cargo}
                                onChange={(e) => setCargo(e.target.value)}
                                placeholder="Ej. Jefe de Laboratorio / Encargado GEM"
                            />
                        </div>

                        <div className="flex gap-2">
                            <Button
                                type="button"
                                size="sm"
                                variant={modo === 'importar' ? 'default' : 'outline'}
                                onClick={() => setModo('importar')}
                            >
                                <IconUpload size={15} className="mr-1.5" />
                                Importar imagen
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={modo === 'dibujar' ? 'default' : 'outline'}
                                onClick={() => setModo('dibujar')}
                            >
                                <IconPencil size={15} className="mr-1.5" />
                                Dibujar firma
                            </Button>
                        </div>

                        {modo === 'importar' ? (
                            <div className="space-y-3">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    className="hidden"
                                    onChange={(e) => void onFileChange(e)}
                                />
                                <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-muted/20 p-4">
                                    {previewImg ? (
                                        <img
                                            src={previewImg}
                                            alt="Vista previa firma"
                                            className="max-h-32 max-w-full rounded border bg-white object-contain p-2"
                                        />
                                    ) : (
                                        <p className="text-xs text-muted-foreground">
                                            Selecciona una imagen PNG o JPG de la firma.
                                        </p>
                                    )}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => fileInputRef.current?.click()}
                                    >
                                        <IconUpload size={15} className="mr-1.5" />
                                        {previewImg ? 'Cambiar imagen' : 'Seleccionar archivo'}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div>
                                <SignaturePad
                                    ref={padRef}
                                    alto="h-40"
                                    onChange={(vacio) => setPadVacio(vacio)}
                                />
                                {padVacio && (
                                    <p className="mt-1 text-[11px] text-muted-foreground">
                                        Dibuja la firma en el recuadro superior.
                                    </p>
                                )}
                            </div>
                        )}

                        {modalError && (
                            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                {modalError}
                            </div>
                        )}
                    </div>

                    <DialogFooter className="flex items-center justify-between gap-2 sm:justify-between">
                        <div>
                            {seleccionado?.firma && (
                                <Button
                                    type="button"
                                    variant="destructive"
                                    size="sm"
                                    disabled={guardando}
                                    onClick={() => void quitar()}
                                >
                                    <IconTrash size={15} className="mr-1.5" />
                                    Quitar firma
                                </Button>
                            )}
                        </div>
                        <div className="flex gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={guardando}
                                onClick={() => setSeleccionado(null)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                disabled={guardando}
                                onClick={() => void guardar()}
                            >
                                <IconCheck size={15} className="mr-1.5" />
                                {guardando ? 'Guardando...' : 'Guardar firma'}
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
};
