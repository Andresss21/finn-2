// [CH-308] Mover dinero en página completa (05 §1.4, §4.4; FT-11): con la previsualización a la vista, tocar «Mover» confirma
// y cierra el flujo hacia Presupuesto. Tocar el botón saca el foco del monto y la máscara v3 completa los decimales al salir
// («600» → «600.00», CAMPOS-V3 §5): eso no es un cambio de lo elegido y no vuelve a pedir el impacto, que se tragaba el toque.
import type { Centavos } from '@finn/dominio/valores';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import '../../app/globals.css';
import { moverDinero } from '../../servidor/acciones/presupuesto';
import { presupuestoMover as tm } from '../../textos/presupuesto-mover';
import { FormularioMover } from './formulario';

const enrutador = vi.hoisted(() => ({
  replace: vi.fn(),
  back: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => enrutador }));
vi.mock('../../servidor/acciones/presupuesto', () => ({ moverDinero: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const montados: { raiz: Root; nodo: HTMLElement }[] = [];
afterEach(() => {
  for (const { raiz, nodo } of montados.splice(0)) {
    act(() => {
      raiz.unmount();
    });
    nodo.remove();
  }
  sessionStorage.clear();
  vi.mocked(moverDinero).mockReset();
  enrutador.replace.mockClear();
});

async function montar(ui: ReactNode): Promise<HTMLElement> {
  const nodo = document.createElement('div');
  document.body.append(nodo);
  const raiz = createRoot(nodo);
  await act(() => {
    raiz.render(ui);
    return Promise.resolve();
  });
  montados.push({ raiz, nodo });
  return nodo;
}

const ok = (valor: unknown) =>
  Promise.resolve({ ok: true as const, valor, yaAplicada: false as const, avisos: [] });
const modo = (llamada: readonly unknown[]): string => (llamada[0] as { modo: string }).modo;

const CATEGORIAS = [
  { id: 'c1', nombre: 'Super', asignado: 25000, disponible: 25000 },
  { id: 'c2', nombre: 'Salidas', asignado: 0, disponible: 0 },
  { id: 'c3', nombre: 'Ropa', asignado: 2000, disponible: 100 },
  { id: 'c4', nombre: 'Gas', asignado: 0, disponible: 0 },
] as unknown as readonly { id: string; nombre: string; asignado: Centavos; disponible: Centavos }[];

const de = (nodo: HTMLElement, etiqueta: string): HTMLElement =>
  [...nodo.querySelectorAll('label')]
    .filter((l) => l.textContent.trim().startsWith(etiqueta))
    .map((l) => l.control)
    .find((c): c is HTMLElement => c instanceof HTMLElement) as HTMLElement;

async function elegir(disparador: HTMLElement, nombre: string): Promise<void> {
  await userEvent.click(disparador);
  const opcion = [...document.querySelectorAll<HTMLElement>('[role=option]')].find((o) =>
    o.textContent.startsWith(nombre),
  ) as HTMLElement;
  await userEvent.click(opcion);
}

describe('PRU-CMP-PRES-836 Mover dinero confirma al primer toque', () => {
  it('PRU-CMP-PRES-836 [FT-11, CA-11.2, CA-E4-18] con el monto sin decimales y el impacto a la vista, tocar «Mover» confirma con la previsualización y vuelve a Presupuesto, sin pedir el impacto otra vez', async () => {
    vi.mocked(moverDinero).mockImplementation(((entrada: { modo: string }) =>
      entrada.modo === 'previsualizar'
        ? ok({
            revisionVista: 'r1',
            huellaImpacto: 'h1',
            impacto: {
              deltaLpa: 0,
              deltaDisponible: [
                { categoriaId: 'c1', antes: 25000, despues: -35000 },
                { categoriaId: 'c2', antes: 0, despues: 60000 },
              ],
            },
            avisos: [],
            rechazos: [],
          })
        : ok({ asignacionOrigen: -35000, asignacionDestino: 60000 })) as never);
    const nodo = await montar(
      <FormularioMover
        periodoInicio="2027-02-01"
        categorias={CATEGORIAS}
        origenInicial=""
        destinoInicial=""
        rutaPadre="/presupuesto"
        superpuesto={false}
      />,
    );
    await elegir(de(nodo, tm.origen), 'Super');
    await elegir(de(nodo, tm.destino), 'Salidas');
    const monto = de(nodo, tm.monto) as HTMLInputElement;
    await userEvent.type(monto, '600');
    await vi.waitFor(() => {
      expect(nodo.textContent).toContain('−$350.00');
    });
    const antes = vi.mocked(moverDinero).mock.calls.length;
    expect(vi.mocked(moverDinero).mock.calls.map(modo).at(-1)).toBe('previsualizar');

    const mover = [...nodo.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === tm.mover,
    ) as HTMLButtonElement;
    await userEvent.click(mover);

    await vi.waitFor(() => {
      expect(enrutador.replace).toHaveBeenCalledWith('/presupuesto');
    });
    expect(vi.mocked(moverDinero).mock.calls.slice(antes).map(modo)).toEqual(['confirmar']);
    expect(moverDinero).toHaveBeenLastCalledWith(
      expect.objectContaining({
        origenId: 'c1',
        destinoId: 'c2',
        monto: '600',
        modo: 'confirmar',
        revisionVista: 'r1',
        huellaImpacto: 'h1',
      }),
    );
  });
});
