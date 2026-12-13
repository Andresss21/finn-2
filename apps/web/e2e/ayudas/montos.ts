// `esperarMonto` (05 §14.4; 14.3): comprueba un número sin depender del formato. `formatearMontoAccesible` (10.8) llega
// con el componente `Monto`; quien lo use pasa su resultado como `textoAccesible` y la dueña lo vuelve obligatorio.
import { expect, type Locator } from '@playwright/test';

export async function esperarMonto(
  localizador: Locator,
  centavos: number,
  textoAccesible?: string,
): Promise<void> {
  await expect(localizador).toHaveAttribute('data-centavos', String(centavos));
  if (textoAccesible !== undefined) await expect(localizador).toContainText(textoAccesible);
}

/**
 * [CH-305] Cómo se lee un monto en una entrada v3 (C-45; CAMPOS-V3 §4 y §5): con comas de miles y, después de salir del campo,
 * con dos decimales. `montoV3('5000')` es «5,000.00»; `montoV3('12.5', { alSalir: false })` es «12.5». Solo cambia el formato:
 * el número es el que escribe la prueba.
 */
export function montoV3(monto: string, { alSalir = true }: { alSalir?: boolean } = {}): string {
  const [entera = '', decimales] = monto.split('.');
  const conComas = (entera === '' ? '0' : entera).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (alSalir) return `${conComas}.${(decimales ?? '').padEnd(2, '0')}`;
  return decimales === undefined ? conComas : `${conComas}.${decimales}`;
}
