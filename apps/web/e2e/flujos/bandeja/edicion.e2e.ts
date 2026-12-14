// FT-35 Revisar y aprobar, edición completa (06 §2.5; 05 §2.5; 07 §17: una pantalla o un flujo es una E2E). Cada prueba parte de
// una base sembrada con operaciones reales de 01 §8 (DP-17) y del reloj del servidor fijo (DP-04). Los números los pone el motor:
// la prueba abre el presupuesto y comprueba que los dibuja (PF-3). Los textos salen del catálogo (FE-51).
import { expect, test, sembrar } from '../../configuracion/semilla.ts';
import { entrarAal2 } from '../../ayudas/sesion.ts';
import { elegirOpcion, opcionDeLista } from '../../ayudas/seleccion-nativa.ts';
import { esperarContenido } from '../../ayudas/esperas.ts';
import { esperarMonto } from '../../ayudas/montos.ts';
import { fijarRelojServidor } from '../../../../../tools/pruebas/e2e/reloj.ts';
import { bandeja as t } from '../../../src/textos/bandeja.ts';
import { base } from '../../../src/textos/base.ts';
import { registrarGasto as g } from '../../../src/textos/registrar-gasto.ts';
import type { Escenario, Op } from '../../../../../packages/dominio/escenarios/tipos.ts';
import type { Page } from '@playwright/test';

const DIA_20 = '2027-02-20';
// Dos categorías con $50.00 cada una en P1, la tarjeta T y un SMS de $30.00 de «Super» a las 7 pm
const ESTADO: Op[] = [
  { op: 'OP-01', cuenta: 'Ahorro' },
  { op: 'OP-01', cuenta: 'T', tipo: 'tarjeta', ultimos4: '1234' },
  { op: 'OP-07', categoria: 'Super' },
  { op: 'OP-07', categoria: 'Casa' },
  { op: 'OP-21', monto: 500 },
  // Una compra anterior por cobrar a Ana: ya existe como persona
  { op: 'OP-20', cuenta: 'T', monto: 5, lineas: [{ deudor: 'Ana', monto: 5 }] },
  { op: 'OP-14', categoria: 'Super', monto: 50, periodo: 'P1' },
  { op: 'OP-14', categoria: 'Casa', monto: 50, periodo: 'P1' },
  {
    op: 'OP-35',
    etiqueta: 'sms',
    cuenta: 'T',
    monto: 30,
    comercio: 'Super',
    recibido: `${DIA_20}T19:00`,
    fecha: DIA_20,
  },
];

async function abrirElMovimiento(page: Page): Promise<void> {
  fijarRelojServidor(`${DIA_20}T20:00:00-06:00`);
  const escenario: Escenario = {
    id: 'SEM-BAND-35C',
    titulo: 'Semilla de FT-35, edición completa',
    refs: [],
    hoy: DIA_20,
    estadoInicial: ESTADO,
    pasos: [],
  };
  await sembrar(escenario, DIA_20);
  await page.goto('/bandeja');
  await esperarContenido(page);
  await page.locator('[data-movimiento]').getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: t.revisar.titulo })).toBeVisible();
}

// [CH-305] Un gasto se revisa con «¿Quién paga?» y «¿En qué categorías?» de Registrar gasto (C-45 §4.8, C-49; CH-292).
const montoPara = (page: Page, categoria: string) =>
  page.getByRole('textbox', { name: g.montoPara(categoria), exact: true });

/** «Varias»: la primera queda como «Lo que queda» y la segunda, que abre su lista sola, lleva su monto. */
async function enDosCategorias(page: Page, primera: string, segunda: string, monto: string) {
  await elegirOpcion(page, g.categoria, primera);
  await elegirOpcion(page, g.cuantasCategorias, g.varias);
  await opcionDeLista(page, segunda).click();
  await montoPara(page, segunda).fill(monto);
}

/** «Con alguien» con la persona ya elegida o escrita, y todo el gasto para ella: tu parte en cero (sin categoría). */
async function todoPorCobrar(page: Page, nombre: string, elegirPersona: () => Promise<void>) {
  await page.getByRole('radio', { name: g.conAlguien }).click();
  await elegirPersona();
  await elegirOpcion(page, g.comoRepartirPersonas, g.montos);
  await page.getByRole('textbox', { name: g.tuParte, exact: true }).fill('0');
  await page.getByRole('textbox', { name: g.montoDe(nombre), exact: true }).fill('30');
}

async function disponible(page: Page, categoria: string, centavos: number): Promise<void> {
  await page.goto('/presupuesto');
  await esperarContenido(page);
  await esperarMonto(
    page
      .locator('[data-fila-categoria]')
      .filter({ hasText: categoria })
      .locator('[data-centavos]')
      .first(),
    centavos,
  );
}

test.describe('PRU-E2E-BAND', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await entrarAal2(context, baseURL ?? '');
  });

  test('PRU-E2E-BAND-132 el flujo trae el movimiento completo y al aprobar guarda lo que se cambió: el comercio y el monto salen en el resultado y en el presupuesto', async ({
    page,
  }) => {
    await abrirElMovimiento(page);
    await expect(page.getByRole('textbox', { name: t.revisar.monto, exact: true })).toHaveValue(
      '30.00',
    );
    await expect(page.getByRole('textbox', { name: g.comercio })).toHaveValue('Super');

    await page.getByRole('textbox', { name: g.comercio }).fill('Tienda');
    await page.getByRole('textbox', { name: t.revisar.monto, exact: true }).fill('20');
    await elegirOpcion(page, g.categoria, 'Super');
    await page.getByRole('button', { name: t.revisar.aprobar }).click();

    await expect(page.getByTestId('resultado')).toContainText(
      t.aprobado('Tienda', '$20.00', 'T', 'Super'),
    );
    await disponible(page, 'Super', 3000);
  });

  test('PRU-E2E-BAND-133 dividir en dos partes reparte el gasto entre dos categorías y el resultado dice «Dividido en 2 partes»', async ({
    page,
  }) => {
    await abrirElMovimiento(page);

    await enDosCategorias(page, 'Super', 'Casa', '10');
    await expect(montoPara(page, 'Super')).toHaveValue('20.00');
    await expect(page.locator('.reparto-resumen')).toHaveText(g.repartido('$30.00', '$30.00'));
    await page.getByRole('button', { name: t.revisar.aprobar }).click();

    await expect(page.getByTestId('resultado')).toContainText(t.dividido(2));
    await disponible(page, 'Super', 3000);
    await disponible(page, 'Casa', 4000);
  });

  test('PRU-E2E-BAND-134 una parte que no suma el total se rechaza con suma_lineas_distinta, no se crea la transacción y la Bandeja sigue con el movimiento', async ({
    page,
  }) => {
    await abrirElMovimiento(page);

    // Super deja de ser «Lo que queda» al escribirle: $15.00 y $5.00 no llegan a $30.00
    await enDosCategorias(page, 'Super', 'Casa', '5');
    await montoPara(page, 'Super').fill('15');
    await expect(page.locator('.reparto-resumen')).toHaveText(g.faltaRepartirV3('$10.00'));
    // Apagado (`aria-disabled`, C-45 §11) sigue tocable: Playwright lo toma por deshabilitado, así que el clic se fuerza
    await page.getByRole('button', { name: t.revisar.aprobar }).click({ force: true });

    await expect(page.getByTestId('resultado')).toHaveCount(0);
    await page.goto('/bandeja');
    await esperarContenido(page);
    await expect(page.locator('[data-movimiento]')).toHaveCount(1);
  });

  test('PRU-E2E-BAND-135 una parte por cobrar a una persona que ya existe deja la deuda a su nombre', async ({
    page,
  }) => {
    await abrirElMovimiento(page);

    await todoPorCobrar(page, 'Ana', () =>
      page.getByRole('checkbox', { name: 'Ana', exact: true }).click(),
    );
    await page.getByRole('button', { name: t.revisar.aprobar }).click();

    await expect(page.getByTestId('resultado')).toContainText(t.porCobrarA('Ana'));
  });
  test('PRU-E2E-BAND-140 una parte por cobrar a «Otra persona» crea a la persona nueva y deja la deuda a su nombre', async ({
    page,
  }) => {
    await abrirElMovimiento(page);

    await todoPorCobrar(page, 'Beto', async () => {
      await page.getByRole('button', { name: base.otraPersona }).click();
      await page.getByRole('textbox', { name: base.nombreDeLaPersona }).fill('Beto');
      await page.getByRole('button', { name: base.agregar, exact: true }).click();
    });
    await page.getByRole('button', { name: t.revisar.aprobar }).click();

    await expect(page.getByTestId('resultado')).toContainText(t.porCobrarA('Beto'));
  });
});
