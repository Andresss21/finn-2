// «Otra categoría…» de la Bandeja (FT-78, CA-78.11): en el teléfono la lista de categorías tiene que desplazarse con el dedo
// dentro de la hoja inferior. La lista es la propia de la selección v3 (C-45), con alto máximo dentro de la ventana visible y
// desplazamiento propio; el teclado llega hasta la última categoría y la deja a la vista.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import '../../globals.css';
import { OtraCategoria } from './otra-categoria';

const entorno = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
function conAct(accion: () => void): void {
  entorno.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    act(accion);
  } finally {
    entorno.IS_REACT_ACT_ENVIRONMENT = false;
  }
}

const montados: Root[] = [];
afterEach(() => {
  for (const raiz of montados.splice(0))
    conAct(() => {
      raiz.unmount();
    });
  document.body.replaceChildren();
});

// Las categorías del dueño: más de las que entran en la hoja de un teléfono de 390 × 664.
const NOMBRES: Record<string, readonly string[]> = {
  Deudas: ['Pago BAC Dorada', 'Compras a plazo', 'Préstamo'],
  Hogar: ['Supermercado', 'Luz', 'Agua', 'Internet', 'Alquiler'],
  Suscripciones: ['Streaming', 'Música', 'Nube'],
  Salud: ['Farmacia', 'Consultas', 'Seguro médico'],
  Ahorros: ['Emergencias', 'Viaje', 'Navidad'],
  Transporte: ['Gasolina', 'Mantenimiento', 'Parqueo'],
  Oseo: ['Restaurantes', 'Cine', 'Oseo'],
};
const GRUPOS = Object.entries(NOMBRES).map(([grupo, categorias], g) => ({
  grupo: { id: `g${String(g)}`, nombre: grupo },
  categorias: categorias.map((nombre, c) => ({ id: `c${String(g)}-${String(c)}`, nombre })),
}));

function montar(alElegir: (id: string) => void) {
  const nodo = document.createElement('div');
  document.body.append(nodo);
  const raiz = createRoot(nodo);
  montados.push(raiz);
  conAct(() => {
    raiz.render(
      <OtraCategoria
        grupos={GRUPOS}
        alElegir={alElegir}
        alCerrar={() => {
          /* la prueba no cierra */
        }}
      />,
    );
  });
}

const disparador = () => {
  const boton = document.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]');
  if (boton === null) throw new Error('sin disparador de la lista');
  return boton;
};
const listaAbierta = () => {
  const lista = document.querySelector<HTMLElement>('[role="listbox"]');
  if (lista === null) throw new Error('la lista no está abierta');
  return lista;
};
const esperar = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

describe('PRU-CMP-BAND-947 la lista de «Otra categoría…» se desplaza', () => {
  it('PRU-CMP-BAND-947 [FT-78] CA-78.11: abierta en la hoja, la lista de categorías es la propia, con alto máximo dentro de la ventana visible, overflow-y auto y sin touch-action none; un touchmove dentro de la lista no se cancela y la lista se desplaza', async () => {
    montar(vi.fn());
    expect(document.querySelector('select')).toBeNull();
    await userEvent.click(disparador());
    const lista = listaAbierta();
    const estilo = getComputedStyle(lista);
    expect(estilo.overflowY).toBe('auto');
    expect(estilo.touchAction).not.toBe('none');
    expect(estilo.overscrollBehaviorY).toBe('contain');
    const alto = lista.getBoundingClientRect().height;
    expect(alto).toBeLessThanOrEqual(Math.min(340, window.innerHeight * 0.5) + 1);
    // Hay más categorías que alto: la lista tiene desplazamiento propio y se mueve.
    expect(lista.scrollHeight).toBeGreaterThan(lista.clientHeight);
    lista.scrollTop = lista.scrollHeight;
    expect(lista.scrollTop).toBeGreaterThan(0);
    // Ningún manejador de la lista ni de la hoja se come el gesto.
    const opcion = lista.querySelector('[role="option"]');
    if (opcion === null) throw new Error('sin opciones');
    const toque = new Touch({ identifier: 1, target: opcion, clientX: 100, clientY: 100 });
    const movimiento = new TouchEvent('touchmove', {
      bubbles: true,
      cancelable: true,
      touches: [toque],
      targetTouches: [toque],
      changedTouches: [toque],
    });
    opcion.dispatchEvent(movimiento);
    expect(movimiento.defaultPrevented).toBe(false);
    // La hoja no corta la lista: está entera dentro de la ventana.
    const caja = lista.getBoundingClientRect();
    expect(caja.top).toBeGreaterThanOrEqual(0);
    expect(caja.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
  });

  it('PRU-CMP-BAND-948 [FT-78] CA-78.11: con el teclado se llega a la última categoría (Oseo, del grupo Oseo), queda visible dentro de la lista y con Intro se elige', async () => {
    const alElegir = vi.fn();
    montar(alElegir);
    await userEvent.click(disparador());
    const lista = listaAbierta();
    const opciones = [...lista.querySelectorAll<HTMLElement>('[role="option"]')];
    for (let k = 0; k < opciones.length; k++) await userEvent.keyboard('{ArrowDown}');
    await esperar();
    const ultima = opciones.at(-1);
    if (ultima === undefined) throw new Error('sin opciones');
    expect(ultima.textContent).toBe('Oseo');
    expect(lista.getAttribute('aria-activedescendant')).toBe(ultima.id);
    const caja = lista.getBoundingClientRect();
    const fila = ultima.getBoundingClientRect();
    expect(fila.top).toBeGreaterThanOrEqual(caja.top - 1);
    expect(fila.bottom).toBeLessThanOrEqual(caja.bottom + 1);
    await userEvent.keyboard('{Enter}');
    expect(alElegir).toHaveBeenCalledWith('c6-2');
  });
});
