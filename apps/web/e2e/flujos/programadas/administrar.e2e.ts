// FT-40 Administrar programadas (06 FT-40; 05 §2 y §7; 07 §17: un flujo es una E2E). Cada prueba parte de una base sembrada con las operaciones
// reales de un escenario de 01 §8 (DP-17) y del reloj del servidor fijo (DP-04), y recorre el flujo como la persona. Los números los pone el
// motor: la prueba solo comprueba que el flujo los dibuja y los envía (PF-3). También completa de punta a punta CA-19.1 y CA-19.5 (DT-27,
// `pruebas/pendientes-e2e.json`): el efecto de archivar una categoría sobre sus programadas se ve en `/programadas`.
import { expect, test, sembrar } from '../../configuracion/semilla.ts';
import { entrarAal2 } from '../../ayudas/sesion.ts';
import { esperarContenido } from '../../ayudas/esperas.ts';
import { elegirEnFila } from '../../ayudas/seleccion-nativa.ts';
import { esperarMonto } from '../../ayudas/montos.ts';
import { fijarRelojServidor } from '../../../../../tools/pruebas/e2e/reloj.ts';
import type { Escenario, Op } from '../../../../../packages/dominio/escenarios/tipos.ts';
import type { Page } from '@playwright/test';

const BASE: Op[] = [
  { op: 'OP-01', cuenta: 'Ahorro' },
  { op: 'OP-01', cuenta: 'Visa Oro', tipo: 'tarjeta' },
  { op: 'OP-07', categoria: 'Streaming' },
  { op: 'OP-21', monto: 1000 },
];
const NETFLIX: Op = {
  op: 'OP-42',
  etiqueta: 'netflix',
  cuenta: 'Visa Oro',
  comercio: 'Netflix',
  monto: 15.49,
  categoria: 'Streaming',
  primeraFecha: '2027-02-17',
};
// ESC-44 paso 0: Gimnasio con $70.00 en P1, el débito de $30.00 del 2 de febrero, $30.00 en P3 (futuro) y una programada activa.
const ESC44_PASO0: Op[] = [
  { op: 'OP-01', cuenta: 'Ahorro' },
  { op: 'OP-07', categoria: 'Gimnasio' },
  { op: 'OP-21', monto: 700, fecha: '2027-01-25', hoy: '2027-01-25' },
  { op: 'OP-14', categoria: 'Gimnasio', monto: 70, periodo: 'P1', hoy: '2027-01-25' },
  {
    op: 'OP-20',
    cuenta: 'Ahorro',
    monto: 30,
    categoria: 'Gimnasio',
    fecha: '2027-02-02',
    hoy: '2027-02-02',
    etiqueta: 'gimnasio',
  },
  { op: 'OP-14', categoria: 'Gimnasio', monto: 30, periodo: 'P3' },
  {
    op: 'OP-42',
    etiqueta: 'gimnasio',
    cuenta: 'Ahorro',
    comercio: 'Gimnasio',
    monto: 30,
    categoria: 'Gimnasio',
    primeraFecha: '2027-03-10',
  },
];

/** Siembra las operaciones con `hoy` y deja el reloj del servidor en `hoyServidor` (por defecto, el mismo día). */
async function sembrarOps(ops: Op[], hoy: string, hoyServidor = hoy): Promise<void> {
  fijarRelojServidor(`${hoyServidor}T10:00:00-06:00`);
  const escenario: Escenario = {
    id: 'SEM-PROG',
    titulo: 'Semilla de FT-40',
    refs: [],
    hoy,
    estadoInicial: ops,
    pasos: [],
  };
  await sembrar(escenario, hoy);
}

async function abrir(page: Page, ruta: string): Promise<void> {
  await page.goto(ruta);
  await esperarContenido(page);
}

const lpa = (page: Page) => page.locator('[data-resumen-lpa] [data-centavos]').first();
const fila = (page: Page, comercio: string) =>
  page.locator('[data-programada]').filter({ has: page.getByText(comercio, { exact: true }) });

/** Llena el formulario de una programada de gasto mensual y la crea. */
async function crearNetflix(page: Page): Promise<void> {
  await abrir(page, '/programadas/nueva');
  await elegirEnFila(page, 'Cuenta', 'Visa Oro');
  await page.getByLabel('Comercio', { exact: true }).fill('Netflix');
  await page.getByLabel('Monto', { exact: true }).fill('15.49');
  await elegirEnFila(page, 'Categoría', 'Streaming');
  await page.getByLabel('Primera fecha').fill('17/02/2027');
  await page.getByRole('button', { name: 'Crear programada' }).click();
  await expect(page).toHaveURL(/\/programadas(\?resultado=.*)?$/);
  await esperarContenido(page);
}

test.describe('PRU-E2E-PROG administrar programadas', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await entrarAal2(context, baseURL ?? '');
  });

  test('PRU-E2E-PROG-101 [CA-40.1] RUTA-/programadas/nueva RUTA-/programadas crear la Netflix mensual de $15.49 el día 17 con Visa Oro a Streaming la deja en Programadas a 7 días y en los próximos pagos de Inicio, y una a 20 días solo en Programadas', async ({
    page,
  }) => {
    await sembrarOps(
      [...BASE, { ...NETFLIX, etiqueta: 'luz', comercio: 'Luz', primeraFecha: '2027-03-02' }],
      '2027-02-10',
    );
    await crearNetflix(page);
    await expect(fila(page, 'Netflix')).toHaveCount(1);
    await expect(page.locator('[data-seccion="proximos"] [data-proximo]')).toHaveCount(2);
    await abrir(page, '/');
    const proximos = page.locator('[data-seccion="proximos-pagos"]');
    await expect(proximos).toContainText('Netflix');
    await expect(proximos).not.toContainText('Luz');
  });

  test('PRU-E2E-PROG-102 [CA-40.2] RUTA-/programadas/[programadaId] con una ocurrencia registrada el día y la frecuencia quedan sin edición con el motivo de calendario_con_historial y cambiar el monto sí se guarda', async ({
    page,
  }) => {
    await sembrarOps(
      [
        ...BASE,
        NETFLIX,
        { op: 'OP-43', modo: 'toque', programada: 'netflix', fecha: '2027-02-17' },
      ],
      '2027-02-20',
    );
    await abrir(page, '/programadas');
    await fila(page, 'Netflix').getByRole('link').click();
    await esperarContenido(page);
    // E4-16, E4-19: con historial son datos fijos con su motivo, no controles deshabilitados
    await expect(page.locator('[data-dato-fijo="primeraFecha"]')).toContainText('17/02/2027');
    await expect(page.locator('[data-dato-fijo="frecuencia"]')).toBeVisible();
    await expect(page.getByLabel('Primera fecha')).toHaveCount(0);
    await expect(page.getByLabel('Frecuencia')).toHaveCount(0);
    await expect(page.getByText(/ya tiene pagos registrados/)).toBeVisible();
    await page.getByLabel('Monto', { exact: true }).fill('17.99');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page).toHaveURL(/\/programadas(\?resultado=.*)?$/);
    await esperarContenido(page);
    await expect(fila(page, 'Netflix')).toContainText('$17.99');
  });

  test('PRU-E2E-PROG-103 [CA-40.3] RUTA-/programadas/[programadaId] una programada sin historial se elimina y desaparece, y con historial Eliminar no se ofrece', async ({
    page,
  }) => {
    await sembrarOps(
      [
        ...BASE,
        NETFLIX,
        { op: 'OP-43', modo: 'toque', programada: 'netflix', fecha: '2027-02-17' },
        { ...NETFLIX, etiqueta: 'gym', comercio: 'Gimnasio', primeraFecha: '2027-03-05' },
      ],
      '2027-02-20',
    );
    await abrir(page, '/programadas');
    await fila(page, 'Netflix').getByRole('link').click();
    await esperarContenido(page);
    await expect(
      page.getByRole('button', { name: 'Eliminar programada', exact: true }),
    ).toHaveCount(0);
    await abrir(page, '/programadas');
    await fila(page, 'Gimnasio').getByRole('link').click();
    await esperarContenido(page);
    await page.getByRole('button', { name: 'Eliminar programada', exact: true }).click();
    await expect(page.getByText(/^¿Eliminás la programada de/)).toBeVisible();
    await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
    await expect(page).toHaveURL(/\/programadas(\?resultado=.*)?$/);
    await esperarContenido(page);
    await expect(fila(page, 'Gimnasio')).toHaveCount(0);
    await expect(fila(page, 'Netflix')).toHaveCount(1);
  });

  test('PRU-E2E-PROG-104 [CA-40.4] RUTA-/programadas/nueva una cuota con registro automático hacia un préstamo sin modelo se rechaza con registro_automatico_sin_modelo', async ({
    page,
  }) => {
    await sembrarOps(
      [
        ...BASE,
        {
          op: 'OP-01',
          cuenta: 'Préstamo',
          tipo: 'prestamo',
          saldo: 5000,
          prestamo: {
            contraparte: 'Banco',
            montoOriginal: 6000,
            cuota: 210,
            plazoCuotas: 60,
            cuotasPagadas: 10,
          },
        },
        { op: 'OP-07', categoria: 'Cuotas' },
      ],
      '2027-02-10',
    );
    await abrir(page, '/programadas/nueva');
    // [CH-305] Exacto: la categoría «Cuotas» también es un radio del segmentado v3
    await page.getByRole('radio', { name: 'Cuota', exact: true }).click();
    await elegirEnFila(page, 'Cuenta', 'Ahorro');
    await elegirEnFila(page, 'Cuenta de destino', 'Préstamo');
    await page.getByLabel('Comercio', { exact: true }).fill('Cuota del préstamo');
    await page.getByLabel('Monto', { exact: true }).fill('210');
    await elegirEnFila(page, 'Categoría', 'Cuotas');
    await page.getByLabel('Primera fecha').fill('20/02/2027');
    await page.getByRole('switch', { name: 'Registrar sola en su fecha' }).check();
    await page.getByRole('button', { name: 'Crear programada' }).click();
    await expect(
      page.getByText('Para registrar sola una cuota, el préstamo necesita un modelo de cálculo.'),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/programadas\/nueva/);
  });

  test('PRU-E2E-PROG-107 [CA-40.8] RUTA-/programadas/nueva crear, editar y desactivar una programada no cambia Listo para asignar', async ({
    page,
  }) => {
    await sembrarOps(BASE, '2027-02-10');
    await abrir(page, '/presupuesto');
    await esperarMonto(lpa(page), 100000);
    await crearNetflix(page);
    await fila(page, 'Netflix').getByRole('link').click();
    await esperarContenido(page);
    await page.getByLabel('Monto', { exact: true }).fill('20');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page).toHaveURL(/\/programadas(\?resultado=.*)?$/);
    await fila(page, 'Netflix').getByRole('link').click();
    await esperarContenido(page);
    await page.getByRole('button', { name: 'Desactivar', exact: true }).click();
    // [CH-281] C-50: desactivar vuelve a la lista con «Desactivada» en la fila
    await expect(page).toHaveURL(/\/programadas\?resultado=desactivada/);
    await expect(fila(page, 'Netflix').getByRole('status')).toContainText('Desactivaste Netflix');
    await abrir(page, '/presupuesto');
    await esperarMonto(lpa(page), 100000);
  });

  test('PRU-E2E-PROG-108 [CA-19.1, ESC-44] RUTA-/programadas archivar Gimnasio con la programada desactivada la deja inactiva en Programadas', async ({
    page,
  }) => {
    await sembrarOps(ESC44_PASO0, '2027-03-05');
    await abrir(page, '/presupuesto/estructura');
    await page.getByRole('link', { name: 'Editar Gimnasio', exact: true }).click();
    await page.getByRole('link', { name: 'Archivar', exact: true }).click();
    await page
      .getByRole('radiogroup', { name: /Programada Gimnasio/ })
      .getByRole('radio', { name: 'Desactivarla' })
      .click();
    await page.getByRole('button', { name: 'Archivar Gimnasio', exact: true }).click();
    await expect(page).toHaveURL(/\/presupuesto\/categorias\/[0-9a-f-]+$/);

    await abrir(page, '/programadas');
    await expect(fila(page, 'Gimnasio')).toContainText('Desactivada');
    await expect(fila(page, 'Gimnasio').getByRole('button', { name: 'Reactivar' })).toBeVisible();
    await expect(page.locator('[data-seccion="proximos"] [data-proximo]')).toHaveCount(0);
  });

  test('PRU-E2E-PROG-109 [CA-19.5, ESC-44] RUTA-/programadas archivar una categoría con una programada activa trae «Desactivarla» elegida de entrada (E4-24); sin tocar «Archivar» la programada sigue activa en Programadas', async ({
    page,
  }) => {
    await sembrarOps(ESC44_PASO0, '2027-03-05');
    await abrir(page, '/presupuesto/estructura');
    await page.getByRole('link', { name: 'Editar Gimnasio', exact: true }).click();
    await page.getByRole('link', { name: 'Archivar', exact: true }).click();
    // E4-24 (manda sobre el dibujo de FT-19): la decisión viene elegida («Desactivarla»); `programada_sin_decision` (CA-19.5) sigue
    // siendo la defensa del servidor (PRU-INT-CATEG-112). Sin tocar «Archivar» nada cambia
    await expect(
      page
        .getByRole('radiogroup', { name: /Programada Gimnasio/ })
        .getByRole('radio', { name: 'Desactivarla' }),
    ).toBeChecked();
    await expect(page).toHaveURL(/\/archivar/);

    await abrir(page, '/programadas');
    await expect(fila(page, 'Gimnasio')).not.toContainText('Desactivada');
    await expect(page.locator('[data-seccion="proximos"] [data-proximo]')).toHaveCount(1);
  });
});
