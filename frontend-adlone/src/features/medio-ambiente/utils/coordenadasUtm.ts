// Las fichas guardan la ubicación como «<zona> UTM <norte>E <este>S» (formato antiguo: la «E» y la «S» son solo separadores; el primer número
// es el UTM Norte y el segundo el UTM Este). Para mostrarla: «<zona> UTM <norte>N <este>E». Lo que no calza con ese formato se devuelve igual.
const FORMATO_GUARDADO = /^\s*(.*?)\s*UTM\s+([\d.,]+)\s*E\s+([\d.,]+)\s*S\s*$/i;

export function formatearCoordenadasUtm(texto: unknown): string {
    const s = String(texto ?? '');
    const m = s.match(FORMATO_GUARDADO);
    if (!m) return s;
    return `${m[1] ? `${m[1]} ` : ''}UTM ${m[2]}N ${m[3]}E`;
}
