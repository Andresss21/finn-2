// Las selecciones se eligen por el nombre de la opción, sea cual sea su forma (CH-136, CH-279, CH-305): el `<select>` nativo
// fuera de un grupo (K2, S5; `base/seleccion-nativa.tsx`), y dentro de un `GrupoCampos` la selección v3 (C-45, CAMPOS-V3 §6;
// `base/seleccion-fila.tsx`): un segmentado en su fila con 2 o 3 opciones y, si no, un disparador con su lista propia
// (`role="listbox"` en `.campo-panel`, CH-300). Las pruebas no saben cuál toca: lo decide la cantidad de opciones.
import { expect, type Locator, type Page } from '@playwright/test';

/** Dónde buscar el campo: la página o una parte de ella (una hoja, una fila). */
type Ambito = Page | Locator;
const pagina = (a: Ambito): Page => ('keyboard' in a ? a : a.page());

const exacto = (texto: string) => new RegExp(`^${texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** El segmentado v3 con esa etiqueta (`aria-label` del grupo de radios). */
const segmentado = (a: Ambito, etiqueta: string): Locator =>
  a.getByRole('radiogroup', { name: etiqueta, exact: true });

/** El disparador de la lista v3: un botón con `aria-haspopup="listbox"` nombrado por el `<label>` del campo más el valor. */
const disparador = (a: Ambito, etiqueta: string): Locator =>
  a.locator('button[aria-haspopup="listbox"]').and(a.getByLabel(etiqueta, { exact: true }));

/** El `<select>` nativo con esa etiqueta. */
const nativa = (a: Ambito, etiqueta: string): Locator =>
  a.locator('select').and(a.getByLabel(etiqueta, { exact: true }));

/** El control con esa etiqueta, en cualquiera de sus tres formas (el `<select>`, el disparador de la lista o el segmentado). */
export const seleccion = (a: Ambito, etiqueta: string): Locator =>
  nativa(a, etiqueta).or(disparador(a, etiqueta)).or(segmentado(a, etiqueta));

/** Lo elegido, como texto: la opción marcada del `<select>`, el valor del disparador o el radio marcado del segmentado. */
export const elegidaEn = (a: Ambito, etiqueta: string): Locator =>
  nativa(a, etiqueta)
    .locator('option:checked')
    .or(disparador(a, etiqueta).locator('.campo-disparador-texto'))
    .or(segmentado(a, etiqueta).locator('[role=radio][aria-checked=true]'));

/** La opción de la lista abierta por su nombre exacto: el nombre accesible lleva además el detalle («Disponible $…»). */
export const opcionDeLista = (a: Ambito, nombre: string): Locator =>
  a
    .getByRole('listbox')
    .getByRole('option')
    .filter({ has: pagina(a).locator('.campo-opcion-nombre', { hasText: exacto(nombre) }) });

const hidratado = (control: Locator) =>
  expect
    .poll(() =>
      control.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps$'))),
    )
    .toBe(true);

/**
 * Elige una opción por su nombre en la selección con esa etiqueta, después de que React hidrató el control (un cambio anterior
 * se perdería). `a` es la página o la parte donde está el campo.
 */
export async function elegirOpcion(a: Ambito, etiqueta: string, nombre: string): Promise<void> {
  const control = seleccion(a, etiqueta);
  await expect(control).toHaveCount(1);
  await hidratado(control);
  if ((await nativa(a, etiqueta).count()) === 1) {
    await control.selectOption({ label: nombre });
    return;
  }
  if ((await segmentado(a, etiqueta).count()) === 1) {
    await control.getByRole('radio', { name: nombre, exact: true }).click();
    return;
  }
  if ((await control.getAttribute('aria-expanded')) !== 'true') await control.click();
  await opcionDeLista(a, nombre).click();
}

/** [CH-279] La misma elección, con el nombre con que la conocen las pruebas de los campos v3. */
export const elegirEnFila = elegirOpcion;
