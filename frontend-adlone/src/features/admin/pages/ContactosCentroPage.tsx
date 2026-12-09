import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { PageHeader } from '../../../components/layout/PageHeader';
import { useToast } from '../../../contexts/ToastContext';
import {
    contactosCentroService as api,
    type CentroBusqueda, type ContactoCentro, type ContactoPorConfirmar, type CopiaFoma, type EstadoContacto,
} from '../services/contactosCentro.service';

const mensajeDe = (error: unknown, porDefecto: string) =>
    (error as { response?: { data?: { message?: string } } })?.response?.data?.message || porDefecto;

const ORIGEN: Record<string, string> = { excel: 'Excel', app: 'Terreno', adl_one: 'ADL ONE' };

interface Props { onBack?: () => void }
type Vista = 'centros' | 'confirmar' | 'copia';

/** Formulario de una línea: correo y nombre opcional. */
const FormCorreo: React.FC<{ etiqueta: string; onAgregar: (email: string, nombre: string) => Promise<void> }> = ({ etiqueta, onAgregar }) => {
    const [email, setEmail] = useState('');
    const [nombre, setNombre] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const enviar = async (e: React.FormEvent) => {
        e.preventDefault();
        setOcupado(true);
        try { await onAgregar(email, nombre); setEmail(''); setNombre(''); } finally { setOcupado(false); }
    };
    return (
        <form onSubmit={enviar} className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="correo@empresa.cl" aria-label={`Correo a agregar (${etiqueta})`} autoComplete="off" /></div>
            <div className="min-w-40 flex-1"><Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre (opcional)" aria-label="Nombre del contacto" autoComplete="off" /></div>
            <Button type="submit" size="sm" disabled={ocupado || !email.trim()}>{ocupado ? 'Agregando…' : 'Agregar'}</Button>
        </form>
    );
};

const PillEstado: React.FC<{ estado: EstadoContacto }> = ({ estado }) =>
    estado === 'confirmado' ? <Badge variant="secondary">Confirmado</Badge>
        : estado === 'por_confirmar' ? <Badge variant="outline">Por confirmar</Badge>
            : <Badge variant="destructive">Inactivo</Badge>;

export const ContactosCentroPage: React.FC<Props> = ({ onBack }) => {
    const { showToast } = useToast();
    const [vista, setVista] = useState<Vista>('centros');
    const [q, setQ] = useState('');
    const [centros, setCentros] = useState<CentroBusqueda[] | null>(null);
    const [centro, setCentro] = useState<CentroBusqueda | null>(null);
    const [contactos, setContactos] = useState<ContactoCentro[]>([]);
    const [pendientes, setPendientes] = useState<ContactoPorConfirmar[]>([]);
    const [copia, setCopia] = useState<CopiaFoma[]>([]);
    const [cargando, setCargando] = useState(false);

    const avisar = (error: unknown, porDefecto: string) => showToast({ type: 'error', message: mensajeDe(error, porDefecto) });

    const buscar = useCallback(async (texto: string) => {
        setCargando(true);
        try { setCentros(await api.buscarCentros(texto)); } catch (e) { avisar(e, 'No se pudo buscar'); } finally { setCargando(false); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const cargarContactos = useCallback(async (c: CentroBusqueda) => {
        try { setContactos(await api.listar(c.id_centro)); } catch (e) { avisar(e, 'No se pudieron leer los contactos'); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const cargarPendientes = useCallback(async () => {
        try { setPendientes(await api.porConfirmar()); } catch (e) { avisar(e, 'No se pudieron leer los contactos por confirmar'); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const cargarCopia = useCallback(async () => {
        try { setCopia(await api.listarCopia()); } catch (e) { avisar(e, 'No se pudo leer la lista de copia'); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => { cargarPendientes(); cargarCopia(); }, [cargarPendientes, cargarCopia]);
    useEffect(() => { if (centro) cargarContactos(centro); }, [centro, cargarContactos]);

    const estado = async (id: number, nuevo: EstadoContacto) => {
        try {
            await api.cambiarEstado(id, nuevo);
            await Promise.all([cargarPendientes(), centro ? cargarContactos(centro) : Promise.resolve()]);
            if (centro) buscar(q);
        } catch (e) { avisar(e, 'No se pudo cambiar el estado'); }
    };

    const vistaCentros = () => (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Card>
                <CardHeader>
                    <CardTitle>Centros</CardTitle>
                    <CardDescription>Busca por nombre de centro, empresa o código.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); buscar(q); }}>
                        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej.: Humos, Caleta Bay…" aria-label="Buscar centro" />
                        <Button type="submit" size="sm" disabled={cargando || q.trim().length < 2}>{cargando ? 'Buscando…' : 'Buscar'}</Button>
                    </form>
                    {centros && centros.length === 0 && <p className="text-sm text-muted-foreground">Ningún centro coincide.</p>}
                    <ul className="flex max-h-[28rem] flex-col gap-1 overflow-y-auto">
                        {(centros ?? []).map((c) => (
                            <li key={c.id_centro}>
                                <button type="button" onClick={() => setCentro(c)} aria-pressed={centro?.id_centro === c.id_centro}
                                    className={`flex w-full items-start justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted/60 ${centro?.id_centro === c.id_centro ? 'border-primary bg-muted/60' : 'border-border'}`}>
                                    <span className="min-w-0"><span className="block break-words font-medium text-foreground">{c.nombre_centro}</span><span className="block break-words text-xs text-muted-foreground">{c.nombre_empresa}</span></span>
                                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{c.confirmados === 0 ? 'sin correos' : c.confirmados === 1 ? '1 correo' : `${c.confirmados} correos`}{c.por_confirmar > 0 ? ` · ${c.por_confirmar} por confirmar` : ''}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </CardContent>
            </Card>
            <Card>
                <CardHeader>
                    <CardTitle>{centro ? centro.nombre_centro : 'Contactos del centro'}</CardTitle>
                    <CardDescription>{centro ? centro.nombre_empresa : 'Elige un centro para ver y agregar sus correos.'}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                    {centro && (
                        <>
                            <FormCorreo etiqueta={centro.nombre_centro} onAgregar={async (email, nombre) => {
                                try { await api.agregar(centro.id_centro, email, nombre); await cargarContactos(centro); buscar(q); showToast({ type: 'success', message: 'Contacto agregado' }); } catch (e) { avisar(e, 'No se pudo agregar'); throw e; }
                            }} />
                            {contactos.length === 0 && <p className="text-sm text-muted-foreground">Este centro aún no tiene correos. El FoMa irá solo al contacto de la empresa.</p>}
                            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                                {contactos.map((c) => (
                                    <li key={c.id_contacto_centro} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                                        <span className="min-w-0"><span className="block break-all text-foreground">{c.email}</span>
                                            <span className="block text-xs text-muted-foreground">{c.nombre ? `${c.nombre} · ` : ''}{ORIGEN[c.origen]}</span></span>
                                        <span className="flex items-center gap-2">
                                            <PillEstado estado={c.estado} />
                                            {c.estado !== 'confirmado' && <Button size="sm" variant="outline" onClick={() => estado(c.id_contacto_centro, 'confirmado')}>Confirmar</Button>}
                                            {c.estado !== 'inactivo' && <Button size="sm" variant="outline" onClick={() => estado(c.id_contacto_centro, 'inactivo')}>Desactivar</Button>}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </CardContent>
            </Card>
        </div>
    );

    const vistaConfirmar = () => (
        <Card>
            <CardHeader>
                <CardTitle>Correos escritos en terreno</CardTitle>
                <CardDescription>No se usan en los envíos hasta que los confirmes. Revisa que el correo esté bien escrito y sea del centro.</CardDescription>
            </CardHeader>
            <CardContent>
                {pendientes.length === 0 ? <p className="text-sm text-muted-foreground">No hay correos por confirmar.</p> : (
                    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                        {pendientes.map((c) => (
                            <li key={c.id_contacto_centro} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                                <span className="min-w-0"><span className="block break-all font-medium text-foreground">{c.email}</span>
                                    <span className="block break-words text-xs text-muted-foreground">{c.nombre_centro} · {c.nombre_empresa}{c.agregado_por ? ` · lo escribió ${c.agregado_por}` : ''}</span></span>
                                <span className="flex gap-2">
                                    <Button size="sm" onClick={() => estado(c.id_contacto_centro, 'confirmado')}>Confirmar</Button>
                                    <Button size="sm" variant="outline" onClick={() => estado(c.id_contacto_centro, 'inactivo')}>Descartar</Button>
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
        </Card>
    );

    const vistaCopia = () => (
        <Card>
            <CardHeader>
                <CardTitle>Copia interna del FoMa</CardTitle>
                <CardDescription>Cada FoMa que se envía al contacto de la empresa y a los contactos del centro lleva en copia a estas personas.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
                <FormCorreo etiqueta="copia del FoMa" onAgregar={async (email, nombre) => {
                    try { await api.agregarCopia(email, nombre); await cargarCopia(); } catch (e) { avisar(e, 'No se pudo agregar'); throw e; }
                }} />
                <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                    {copia.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">No hay nadie en copia: el FoMa saldrá sin copia interna.</li>}
                    {copia.map((c) => (
                        <li key={c.id_copia} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                            <span className={`min-w-0 break-all ${c.activo ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{c.email}{c.nombre ? ` · ${c.nombre}` : ''}</span>
                            <span className="flex items-center gap-3">
                                <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={c.activo} onCheckedChange={async (v) => { try { await api.cambiarCopia(c.id_copia, v); await cargarCopia(); } catch (e) { avisar(e, 'No se pudo cambiar'); } }} aria-label={`Copia activa para ${c.email}`} />{c.activo ? 'En copia' : 'Pausado'}</label>
                                <Button size="sm" variant="outline" onClick={async () => { try { await api.quitarCopia(c.id_copia); await cargarCopia(); } catch (e) { avisar(e, 'No se pudo quitar'); } }}>Quitar</Button>
                            </span>
                        </li>
                    ))}
                </ul>
            </CardContent>
        </Card>
    );

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Contactos de centro"
                subtitle="Correos a los que va el FoMa de cada centro y copia interna."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Medio Ambiente', onClick: onBack }, { label: 'Contactos de centro' }]}
            />
            <Tabs value={vista} onValueChange={(v) => setVista(v as Vista)} className="mb-4">
                <TabsList>
                    <TabsTrigger value="centros">Centros</TabsTrigger>
                    <TabsTrigger value="confirmar">Por confirmar{pendientes.length ? ` (${pendientes.length})` : ''}</TabsTrigger>
                    <TabsTrigger value="copia">Copia del FoMa</TabsTrigger>
                </TabsList>
            </Tabs>
            {vista === 'centros' ? vistaCentros() : vista === 'confirmar' ? vistaConfirmar() : vistaCopia()}
        </div>
    );
};

export default ContactosCentroPage;
