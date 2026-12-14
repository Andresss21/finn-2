// Carga de hechos por columnas [CH-302] (04 §5.2, BE-21): la carga nueva devuelve exactamente lo mismo que la de
// antes de CH-302, que vive aquí como referencia: una consulta por tabla, un arreglo JSON por fila y los instantes
// con `to_char`. Se compara con la base recién migrada (casi todas las tablas vacías) y con los hechos de prueba de
// las 18 tablas (PRU-INT-MOTOR-101). Ninguna comparación usa el reloj de pared.
import { PrismaPg } from '@prisma/adapter-pg';
import type { TablaMotor } from '@finn/dominio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generado/prisma/client.ts';
import { cargarHechos, COLUMNAS_CARGADAS, GRUPOS } from '../src/hechos/cargar.ts';
import { instantesDesdeMilisegundos } from '../src/mapeo/fechas.ts';
import { transaccionesSobre, txPrisma, type LectorTx } from '../src/transacciones.ts';
import { crearBasePrueba } from './ayudantes/base.ts';
import { escribirHechosDePrueba, RELOJ } from './ayudantes/hechos-prueba.ts';

const TABLAS = Object.keys(COLUMNAS_CARGADAS) as TablaMotor[];
const ISO_UTC = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const camel = (c: string): string => c.replace(/_([a-z0-9])/g, (_, x: string) => x.toUpperCase());

/** La carga de antes de CH-302 (04 §5.2 original), sin el mapeo de tipos del dominio, que no cambia. */
async function cargaAnterior(tx: LectorTx): Promise<Record<TablaMotor, object[]>> {
  const p = txPrisma(tx);
  const tipos = await p.$queryRawUnsafe<{ tabla: string; columna: string; tipo: string }[]>(
    `SELECT table_name AS tabla, column_name AS columna, data_type AS tipo
     FROM information_schema.columns WHERE table_schema = 'finn'`,
  );
  const tipo = new Map(tipos.map((x) => [`${x.tabla}.${x.columna}`, x.tipo]));
  const hechos = {} as Record<TablaMotor, object[]>;
  for (const tabla of TABLAS) {
    const cols = COLUMNAS_CARGADAS[tabla];
    const exprs = cols.map((c) => {
      const t = tipo.get(`${tabla}.${c}`);
      if (t === 'timestamp with time zone') return `to_char(${c} AT TIME ZONE 'UTC', ${ISO_UTC})`;
      if (t === 'bigint') return `${c}::text`;
      return c;
    });
    const [r] = await p.$queryRawUnsafe<{ filas: string }[]>(
      `SELECT coalesce(json_agg(json_build_array(${exprs.join(', ')})), '[]')::text AS filas FROM finn.${tabla}`,
    );
    hechos[tabla] = (JSON.parse(r?.filas ?? '[]') as unknown[][]).map((fila) => {
      const obj: Record<string, unknown> = {};
      // los montos pasan por Centavos.desdeEntero, que deja +0 (n + 0)
      cols.forEach((c, i) => (obj[camel(c)] = typeof fila[i] === 'number' ? fila[i] + 0 : fila[i]));
      if (tabla === 'transacciones') obj['montoOriginal'] = null;
      return obj;
    });
  }
  return hechos;
}

const clave = (fila: object): string =>
  (fila as { id?: string }).id ?? (fila as { cuentaId: string }).cuentaId;
const ordenar = (xs: readonly object[]): object[] =>
  [...xs].sort((a, b) => clave(a).localeCompare(clave(b)));

describe('PRU-INT-MOTOR', () => {
  const base = crearBasePrueba();
  let db: PrismaClient;
  let sobre: ReturnType<typeof transaccionesSobre>;

  beforeAll(() => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: base.url, max: 3 }) });
    sobre = transaccionesSobre(db);
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  const comparar = async (): Promise<number> => {
    const { nueva, anterior } = await sobre.leer(
      async (tx) => ({ nueva: await cargarHechos(tx), anterior: await cargaAnterior(tx) }),
      RELOJ,
    );
    let filas = 0;
    for (const tabla of TABLAS) {
      expect(ordenar(nueva[tabla]), tabla).toStrictEqual(ordenar(anterior[tabla]));
      filas += anterior[tabla].length;
    }
    return filas;
  };

  it('PRU-INT-MOTOR-102 [V-13] BE-21, CH-302: la carga por columnas, con los instantes en milisegundos y las tablas en las consultas de GRUPOS, devuelve fila por fila lo mismo que la carga por filas con to_char, con las tablas vacías y con las 18 llenas', async () => {
    // cada tabla en un solo grupo, y menos consultas que tablas
    expect([...GRUPOS.flat()].sort()).toEqual([...TABLAS].sort());
    expect(GRUPOS.length).toBeLessThan(TABLAS.length);

    // los milisegundos dan el mismo texto que to_char, que trunca: también con microsegundos y antes de 1970
    const instantes = await sobre.leer(
      (tx) =>
        txPrisma(tx).$queryRawUnsafe<{ ms: number; texto: string }[]>(
          `SELECT floor(extract(epoch FROM x) * 1000)::bigint::float8 AS ms,
                  to_char(x AT TIME ZONE 'UTC', ${ISO_UTC}) AS texto
           FROM unnest(ARRAY['2026-10-14 04:04:00.549+00', '2026-10-14 04:04:00.549999+00',
                             '1969-12-31 23:59:59.9995+00', '1970-01-01 00:00:00+00',
                             '2027-02-05 23:59:59.999+00', '2000-02-29 12:00:00.0004-06']::timestamptz[]) AS x`,
        ),
      RELOJ,
    );
    expect(instantes).toHaveLength(6);
    const instante = instantesDesdeMilisegundos();
    for (const { ms, texto } of instantes) expect(instante(ms), texto).toBe(texto);

    // la base recién migrada: solo el grupo del sistema y la vigencia; las otras 16 tablas sin filas
    expect(await comparar()).toBe(2);
    await escribirHechosDePrueba(base);
    expect(await comparar()).toBeGreaterThan(50);
  });
});
