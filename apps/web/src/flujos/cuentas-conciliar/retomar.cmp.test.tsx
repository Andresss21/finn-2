// Conciliar no se pierde al salir a corregir una transacción, y un abono de la tarjeta se agrega como lo que es (FT-43).
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../app/globals.css';
import { conciliar as t } from '../../textos/conciliar';
import { FormularioConciliar } from './formulario';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ replace: vi.fn(), back: vi.fn() }),
}));
vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  const Enlace = ({ href, children, ...resto }: { href: string; children?: ReactNode }) =>
    createElement('a', { href, ...resto }, children);
  return Object.assign(Enlace, { default: Enlace, useLinkStatus: () => ({ pending: false }) });
});

const montados: { raiz: Root; nodo: HTMLElement }[] = [];
const desmontar = () => {
  for (const { raiz, nodo } of montados.splice(0)) {
    raiz.unmount();
    nodo.remove();
  }
};
beforeEach(() => {
  window.sessionStorage.clear();
});
afterEach(desmontar);

const tx = (transaccionId: string, comercio: string, monto: number) => ({
  ...{ transaccionId, comercio, monto, fecha: '2026-12-01', estadoBancario: 'pendiente' },
});
const VACIA = {
  ...{ saldoFinn: -92559, diferencia: -899, diferenciaPrevia: -899 },
  ...{ coincidencias: [], yaRegistrados: [], soloEnEstado: [], yaEnSaldo: [] },
  ...{ soloEnFinn: [], siguienteCorte: [], corteAnterior: [] },
};
const PAGO = {
  ...{ indice: 0, fecha: '2026-11-22', monto: 137622 },
  descripcion: 'SU PAGO RECIBIDO GRACIAS',
};
const leido = (clasificacion: object) => ({
  ok: true as const,
  valor: {
    ...{ fechaEstado: '2026-12-21', saldoFinal: -93458, movimientos: [PAGO], carga: 'firma' },
    clasificacion: { ...VACIA, ...clasificacion },
  },
  yaAplicada: false as const,
  avisos: [],
});
function montar(iniciar: ReturnType<typeof vi.fn>, agregar = vi.fn(), terminar = vi.fn()) {
  const nodo = document.createElement('div');
  document.body.append(nodo);
  const raiz = createRoot(nodo);
  montados.push({ raiz, nodo });
  raiz.render(
    <FormularioConciliar
      iniciar={iniciar as never}
      terminar={terminar as never}
      agregar={agregar as never}
      cuentaId="c1"
      cuenta="BAC"
      categorias={[]}
      origenes={[{ id: 'o1', nombre: 'Corriente' }]}
      origenPropuesto="o1"
      tiposAlta={{ cargo: ['gasto'], abono: ['pago_tarjeta', 'entrada_tarjeta'] }}
    />,
  );
  return nodo;
}
const boton = (nodo: HTMLElement, texto: string) =>
  [...nodo.querySelectorAll('button')].find((b) => b.textContent === texto);
async function subir(nodo: HTMLElement) {
  await expect.poll(() => nodo.querySelector('input[type="file"]')).not.toBeNull();
  const entrada = nodo.querySelector('input[type="file"]') as HTMLInputElement;
  const datos = new DataTransfer();
  datos.items.add(new File(['a,ñ\n'], 'estado.csv'));
  entrada.files = datos.files;
  entrada.dispatchEvent(new Event('change', { bubbles: true }));
  await expect.poll(() => nodo.textContent).toContain('estado.csv');
  boton(nodo, t.revisar)?.click();
  await expect.poll(() => nodo.querySelector('[data-diferencia]')).not.toBeNull();
}

describe('PRU-CMP-CONC-901 retomar la conciliación', () => {
  it('PRU-CMP-CONC-901 [CA-43.7] al volver de editar, el mismo archivo se clasifica otra vez solo y lo desmarcado sigue desmarcado; «Elegir otro archivo» lo olvida', async () => {
    const iniciar = vi.fn(() =>
      Promise.resolve(
        leido({
          coincidencias: [
            { ...tx('a', 'A', -100), movimientoIndice: 1 },
            { ...tx('b', 'B', -200), movimientoIndice: 2 },
          ],
          soloEnFinn: [tx('s', 'SOBRA', -300)],
        }),
      ),
    );
    const nodo = montar(iniciar);
    await subir(nodo);
    const enlaces = [...nodo.querySelectorAll('[data-solo-en-finn] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(enlaces).toEqual([
      '/actividad/s/editar?volver=%2Fcuentas%2Fc1%2Fconciliar',
      '/actividad/s/eliminar?volver=%2Fcuentas%2Fc1%2Fconciliar',
    ]);
    const casillas = (n: HTMLElement) =>
      [...n.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].map((x) => x.checked);
    expect(casillas(nodo)).toEqual([true, true]);
    nodo.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]?.click();
    await expect.poll(() => casillas(nodo)).toEqual([true, false]);
    desmontar();

    const vuelta = montar(iniciar);
    await expect.poll(() => vuelta.querySelector('[data-diferencia]')).not.toBeNull();
    expect(iniciar).toHaveBeenCalledTimes(2);
    const [primera, segunda] = iniciar.mock.calls.map(
      (c) => (c as unknown as [{ archivo: Uint8Array }])[0].archivo,
    );
    expect([...(segunda ?? [])]).toEqual([...(primera ?? [])]);
    expect(casillas(vuelta)).toEqual([true, false]);

    boton(vuelta, t.elegirOtro)?.click();
    await expect.poll(() => vuelta.querySelector('[data-zona-archivo]')).not.toBeNull();
    desmontar();
    const limpia = montar(iniciar);
    await expect.poll(() => limpia.querySelector('[data-zona-archivo]')).not.toBeNull();
    expect(iniciar).toHaveBeenCalledTimes(2);
  });

  it('PRU-CMP-CONC-902 [CA-43.5] el pago de la tarjeta se agrega como pago desde la cuenta propuesta y la conciliación se vuelve a clasificar', async () => {
    const iniciar = vi
      .fn()
      .mockResolvedValueOnce(leido({ soloEnEstado: [0] }))
      .mockResolvedValue(leido({ diferencia: 0, diferenciaPrevia: 0 }));
    const agregar = vi.fn(() =>
      Promise.resolve({ ok: true, valor: { id: 'n' }, yaAplicada: false, avisos: [] }),
    );
    const nodo = montar(iniciar, agregar);
    await subir(nodo);
    boton(nodo, t.agregar)?.click();
    await expect.poll(() => nodo.textContent).toContain(t.cuadra);
    expect(agregar).toHaveBeenCalledWith(
      expect.objectContaining({
        operacion: 'OP-23',
        movimientoIndice: 0,
        datos: expect.objectContaining({
          ...{ origenId: 'o1', tarjetaId: 'c1', total: '1376.22', fecha: '2026-11-22' },
        }) as unknown,
      }),
    );
    expect(iniciar).toHaveBeenCalledTimes(2);
  });

  it('PRU-CMP-CONC-903 [CA-43.5] un abono que ya está en el saldo se informa aparte, sin formulario para agregarlo salvo que se pida', async () => {
    const nodo = montar(vi.fn(() => Promise.resolve(leido({ soloEnEstado: [0], yaEnSaldo: [0] }))));
    await subir(nodo);
    expect(nodo.querySelector('[data-solo-en-estado]')).toBeNull();
    const fila = nodo.querySelector('[data-ya-en-saldo]') as HTMLElement;
    expect(nodo.textContent).toContain(t.yaEnSaldo(1));
    expect(fila.querySelectorAll('button')).toHaveLength(1);
    boton(fila, t.agregarIgual)?.click();
    await expect.poll(() => boton(fila, t.agregar)).toBeDefined();
  });

  it('PRU-CMP-CONC-904 [CA-43.2] si el servidor pide confirmar al terminar, la pantalla lo dice y deja terminar', async () => {
    const pide = {
      ok: false,
      error: {
        ...{ categoria: 'REQUIERE_CONFIRMACION', codigo: 'requiere_confirmacion', mensaje: '' },
        previsualizacion: { revisionVista: 'r', huellaImpacto: 'h', avisos: [] },
      },
    };
    const terminar = vi.fn((e: { huellaImpacto?: string }) =>
      Promise.resolve(
        e.huellaImpacto === 'h'
          ? { ok: true, valor: { id: 'k' }, yaAplicada: false, avisos: [] }
          : pide,
      ),
    );
    const nodo = montar(
      vi.fn(() => Promise.resolve(leido({}))),
      vi.fn(),
      terminar,
    );
    await subir(nodo);
    boton(nodo, t.terminar)?.click();
    await expect.poll(() => boton(nodo, t.confirmarTerminar)).toBeDefined();
    boton(nodo, t.confirmarTerminar)?.click();
    await expect.poll(() => nodo.querySelector('[data-testid=resultado]')).not.toBeNull();
  });
});
