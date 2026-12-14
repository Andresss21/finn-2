// FT-18 Grupos y categorías: crear, renombrar, reordenar y eliminar (06 §2.2; 05 §2.3; 07 §17: una pantalla, una navegación o un
// flujo). Cada prueba parte de una base sembrada con operaciones reales y recorre `/presupuesto/estructura` como la persona. Los
// elementos se buscan por su rol y su nombre del catálogo (FE-51). Los rechazos con su código los prueba la integración.
import { expect, test, sembrar } from '../../configuracion/semilla.ts';
import { entrarAal2 } from '../../ayudas/sesion.ts';
import { esperarHidratacion } from '../../ayudas/esperas.ts';
import { elegidaEn } from '../../ayudas/seleccion-nativa.ts';

import { fijarRelojServidor } from '../../../../../tools/pruebas/e2e/reloj.ts';
import { estructura as t } from '../../../src/textos/estructura.ts';
import type { Escenario, Op } from '../../../../../packages/dominio/escenarios/tipos.ts';
import type { Page } from '@playwright/test';

const RUTA = '/presupuesto/estructura';
const HOY = '2027-02-05';

/** Una base con el estado inicial dado; el servidor fija el mismo instante. */
async function preparar(estadoInicial: Op[]): Promise<void> {
  fijarRelojServidor(`${HOY}T10:00:00-06:00`);
  const escenario: Escenario = {
    id: 'SEM-EST',
    titulo: 'Semilla de FT-18',
    refs: [],
    hoy: HOY,
    estadoInicial,
    pasos: [],
  };
  await sembrar(escenario, HOY);
}

async function abrir(page: Page, ruta = RUTA): Promise<void> {
  await page.goto(ruta);
  await esperarHidratacion(page);
}

/**
 * Todo control de la pantalla mide al menos 44 × 44 px (05 §11.5), con el contenido ya cargado. Se limita a `main`: «Saltar al
 * contenido» del marco solo se ve con foco y lo mide PRU-E2E-PWA-007.
 */
async function tactilEnMain(page: Page): Promise<void> {
  await expect(page.getByRole('heading').first()).toBeVisible();
  const chicos = await page
    .locator('main, [role="dialog"]')
    .locator('button, a')
    .evaluateAll((nodos) =>
      nodos.flatMap((n) => {
        const { width, height } = n.getBoundingClientRect();
        return width >= 44 && height >= 44 ? [] : [`${n.textContent} ${width}×${height}`];
      }),
    );
  expect(chicos).toEqual([]);
}

/** El enlace de edición de una fila, por el nombre accesible del catálogo. */
const editar = (page: Page, quien: string) =>
  page.getByRole('link', { name: t.editar(quien), exact: true });
/** [CH-307] «Editar grupo» se nombra «Editar grupo {grupo}»: el nombre contiene el texto visible (WCAG 2.5.3). */
const editarGrupo = (page: Page, grupo: string) =>
  page.getByRole('link', { name: t.editarGrupoDe(grupo), exact: true });
const nombre = (page: Page) => page.getByLabel(t.nombre, { exact: true });
const crear = (page: Page) => page.getByRole('button', { name: t.crear, exact: true });
const mover = (page: Page, accion: string) =>
  page.getByRole('button', { name: accion, exact: true });
/** [CH-278] La región de estado de la estructura: ahí va la frase del resultado (C-50); la etiqueta lleva una palabra. */
const anunciado = (page: Page) => page.locator('[data-anuncio="estructura"]');
/** [CH-272] Las filas que se pueden mover (con su asa, C-46), en el orden en que se ven. */
const filas = (page: Page) =>
  page.getByRole('listitem').filter({ has: page.getByRole('button', { name: /^Mover / }) });

test.describe('PRU-E2E-CATEG', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await entrarAal2(context, baseURL ?? '');
  });

  test('PRU-E2E-CATEG-101 [CA-18.1] "supermercado" en el grupo donde ya está "Supermercado" se rechaza con el nombre repetido y en otro grupo se acepta', async ({
    page,
  }) => {
    await preparar([{ op: 'OP-07', categoria: 'Supermercado' }]);
    await abrir(page);
    await page.getByRole('link', { name: t.nuevoGrupo, exact: true }).click();
    await nombre(page).fill('Hogar');
    await crear(page).click();
    await expect(anunciado(page)).toHaveText(t.grupoCreado('Hogar'));

    await abrir(page);
    await page.getByRole('link', { name: t.agregarCategoria('Gastos') }).click();
    await nombre(page).fill('supermercado');
    await crear(page).click();
    await expect(page.getByText(/ya existe/i)).toBeVisible();
    await expect(page.getByText(t.categoriaCreada('supermercado', 'Gastos'))).toHaveCount(0);

    // Desde el botón de otro grupo la categoría es de ese grupo, sin selector
    await abrir(page);
    await page.getByRole('link', { name: t.agregarCategoria('Hogar') }).click();
    await expect(page.getByText(t.enGrupo('Hogar'), { exact: true })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await nombre(page).fill('supermercado');
    await crear(page).click();
    await expect(anunciado(page)).toHaveText(t.categoriaCreada('supermercado', 'Hogar'));
    await expect(page.locator('[data-etiqueta]')).toHaveText(t.creada);
  });

  test('PRU-E2E-CATEG-733 [FT-18, C-50] después de crear una categoría en el panel, «Nueva categoría» y «Nuevo grupo» vuelven a abrir el panel sobre la lista, sin cargar la página otra vez', async ({
    page,
  }) => {
    await preparar([{ op: 'OP-07', categoria: 'Supermercado' }]);
    await abrir(page);
    // Una marca en la ventana: una carga completa de la página la borra (el bug 16 abría el segundo panel como página).
    await page.evaluate(() => {
      (window as unknown as { finnMarca?: string }).finnMarca = 'misma-carga';
    });
    const misma = () =>
      page.evaluate(() => (window as unknown as { finnMarca?: string }).finnMarca ?? null);
    const panel = page.getByRole('dialog');
    for (const nueva of ['Luz', 'Agua', 'Internet']) {
      await page.getByRole('link', { name: t.agregarCategoria('Gastos') }).click();
      await expect(panel).toBeVisible();
      await expect(panel.getByLabel(t.nombre, { exact: true })).toBeVisible();
      // La lista sigue debajo del panel: no es la página completa de «Nueva categoría».
      await expect(page.locator('section[aria-labelledby^="g-"]').first()).toBeVisible();
      await panel.getByLabel(t.nombre, { exact: true }).fill(nueva);
      await panel.getByRole('button', { name: t.crear, exact: true }).click();
      await expect(anunciado(page)).toHaveText(t.categoriaCreada(nueva, 'Gastos'));
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL(/\/presupuesto\/estructura\?resultado=categoria/);
      expect(await misma()).toBe('misma-carga');
    }
    await page.getByRole('link', { name: t.nuevoGrupo, exact: true }).click();
    await expect(panel).toBeVisible();
    expect(await misma()).toBe('misma-carga');
    // «Atrás» del navegador cierra el panel y deja la lista, no un panel anterior.
    await page.goBack();
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL(/\/presupuesto\/estructura\?resultado=categoria/);
  });

  test('PRU-E2E-CATEG-102 [CA-18.2] una categoría sin historial se elimina y desaparece; con una asignación, "Eliminar" queda deshabilitado con el motivo y los enlaces a archivar y fusionar', async ({
    page,
  }) => {
    await preparar([
      { op: 'OP-07', categoria: 'Por error' },
      { op: 'OP-07', categoria: 'Comida' },
      { op: 'OP-14', categoria: 'Comida', monto: 100 },
    ]);
    await abrir(page);
    await editar(page, 'Por error').click();
    await page.getByRole('button', { name: t.eliminarCategoria, exact: true }).click();
    await expect(page.getByText(t.eliminado)).toBeVisible();
    await abrir(page);
    await expect(editar(page, 'Por error')).toHaveCount(0);

    await editar(page, 'Comida').click();
    await expect(
      page.getByRole('button', { name: t.eliminarCategoria, exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByText('Comida tiene historial. Podés archivarla o fusionarla.'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: t.archivarCategoria, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: t.fusionarCategoria, exact: true })).toBeVisible();
  });

  test('PRU-E2E-CATEG-104 [CA-18.5] un grupo con categorías activas no se archiva y, con todas archivadas, se archiva', async ({
    page,
  }) => {
    await preparar([{ op: 'OP-07', categoria: 'Activa' }]);
    await abrir(page);
    await editarGrupo(page, 'Gastos').click();
    // Con categorías activas «Archivar grupo» no se ofrece: queda deshabilitado y dice el motivo (E4-16)
    await expect(page.getByRole('button', { name: t.archivarGrupo, exact: true })).toBeDisabled();
    await expect(page.getByText('Archivá primero todas las categorías de Gastos.')).toBeVisible();

    await preparar([
      { op: 'OP-07', categoria: 'Vieja' },
      { op: 'OP-07', categoria: 'Otra vieja' },
      { op: 'OP-09', categoria: 'Vieja' },
      { op: 'OP-09', categoria: 'Otra vieja' },
    ]);
    await abrir(page);
    await editarGrupo(page, 'Gastos').click();
    await page.getByRole('button', { name: t.archivarGrupo, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.grupoArchivado })).toBeVisible();
  });

  test('PRU-E2E-CATEG-106 [CA-18.3] "Bajar" un grupo lo pasa al segundo lugar y "Deshacer" lo devuelve; "Editar" renombra una categoría y la deja con el nombre nuevo en la lista', async ({
    page,
  }) => {
    await preparar([{ op: 'OP-07', categoria: 'Suelta' }]);
    await abrir(page);
    await page.getByRole('link', { name: t.nuevoGrupo, exact: true }).click();
    await nombre(page).fill('Hogar');
    await page.getByRole('button', { name: t.crear, exact: true }).click();
    await expect(anunciado(page)).toHaveText(t.grupoCreado('Hogar'));

    await abrir(page);
    const grupos = page.getByRole('heading', { level: 2, name: /^(Gastos|Hogar)$/ });
    await expect(grupos).toHaveText(['Gastos', 'Hogar']);
    await mover(page, t.moverGrupo('Gastos')).click();
    await mover(page, t.bajarA('Gastos')).click();
    await expect(grupos).toHaveText(['Hogar', 'Gastos']);
    await mover(page, t.deshacer).click();
    await expect(grupos).toHaveText(['Gastos', 'Hogar']);

    await editar(page, 'Suelta').click();
    await nombre(page).fill('Suelta 2');
    await page.getByRole('button', { name: t.guardar, exact: true }).click();
    await expect(page.getByText(t.guardado)).toBeVisible();
    await abrir(page);
    await expect(editar(page, 'Suelta 2')).toBeVisible();
    await expect(editar(page, 'Suelta')).toHaveCount(0);
  });

  test('PRU-E2E-CATEG-103 [CA-18.3] con cuatro categorías, "Bajar" la primera la pasa al segundo lugar, "Deshacer" la devuelve y "Subir" la última la pasa al tercer lugar; todos los controles miden lo mínimo táctil', async ({
    page,
  }) => {
    await preparar([
      { op: 'OP-07', categoria: 'Alfa' },
      { op: 'OP-07', categoria: 'Beta' },
      { op: 'OP-07', categoria: 'Gama' },
      { op: 'OP-07', categoria: 'Delta' },
    ]);
    await abrir(page);
    await expect(filas(page)).toHaveCount(4);
    await expect(filas(page)).toHaveText([/^Alfa/, /^Beta/, /^Gama/, /^Delta/]);
    await tactilEnMain(page);
    // [CH-272] Subir y Bajar viven en la barra «Mover» del asa: la primera no se sube y la última no se baja
    await mover(page, t.moverCategoria('Alfa')).click();
    await expect(mover(page, t.subirA('Alfa'))).toHaveAttribute('aria-disabled', 'true');
    await mover(page, t.bajarA('Alfa')).click();
    await expect(filas(page)).toHaveText([/^Beta/, /^Alfa/, /^Gama/, /^Delta/]);
    await mover(page, t.deshacer).click();
    await expect(filas(page)).toHaveText([/^Alfa/, /^Beta/, /^Gama/, /^Delta/]);
    await expect(mover(page, t.deshacer)).toHaveCount(0);

    await mover(page, t.moverCategoria('Delta')).click();
    await expect(mover(page, t.bajarA('Delta'))).toHaveAttribute('aria-disabled', 'true');
    await mover(page, t.subirA('Delta')).click();
    await expect(filas(page)).toHaveText([/^Alfa/, /^Beta/, /^Delta/, /^Gama/]);
    await mover(page, t.deshacer).click();
    await expect(filas(page)).toHaveText([/^Alfa/, /^Beta/, /^Gama/, /^Delta/]);
  });

  test('PRU-E2E-CATEG-105 [CA-18.4] el grupo "Pagos de tarjeta" se muestra sin acciones y no se ofrece como grupo de una categoría nueva; desde el botón de un grupo no se vuelve a pedir el grupo', async ({
    page,
  }) => {
    await preparar([{ op: 'OP-07', categoria: 'Suelta' }]);
    await abrir(page);
    await expect(page.getByText(t.delSistema)).toBeVisible();
    await expect(page.getByRole('button', { name: /Pagos de tarjeta/ })).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: t.agregarCategoria('Pagos de tarjeta') }),
    ).toHaveCount(0);
    await page.getByRole('link', { name: t.agregarCategoria('Gastos') }).click();
    await expect(nombre(page)).toBeVisible();
    await expect(page.getByText(t.enGrupo('Gastos'), { exact: true })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await tactilEnMain(page);

    // Sin `?grupo=` en la dirección, el selector ofrece los grupos elegibles, sin "Pagos de tarjeta"
    await abrir(page, `${RUTA}/categorias/nueva`);
    await expect(nombre(page)).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Pagos de tarjeta' })).toHaveCount(0);
    // [CH-307] El grupo es una selección v3 (C-45): con un solo grupo elegible, la lista con «Gastos» ya elegido (CH-284)
    await expect(elegidaEn(page, t.grupo)).toHaveText('Gastos');
    await tactilEnMain(page);
  });

  test('PRU-E2E-PRES-260 la estructura se dibuja como el diseño: cada grupo con su rótulo y «Nueva categoría», «Nuevo grupo» al final y «Listo» en el pie lleva a Presupuesto, con todo control de al menos 44 px', async ({
    page,
  }) => {
    await preparar([
      { op: 'OP-07', categoria: 'Supermercado' },
      { op: 'OP-07', categoria: 'Luz' },
    ]);
    await abrir(page);
    await expect(page.getByRole('link', { name: t.agregarCategoria('Gastos') })).toBeVisible();
    await expect(page.getByRole('link', { name: t.nuevoGrupo, exact: true })).toBeVisible();
    await expect(editarGrupo(page, 'Gastos')).toHaveText(t.editarGrupo);
    await expect(mover(page, t.moverCategoria('Supermercado'))).toBeVisible();
    await tactilEnMain(page);
    await page.getByRole('button', { name: t.listo, exact: true }).click();
    await expect(page).toHaveURL(/\/presupuesto$/);
  });
});
