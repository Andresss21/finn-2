// Carga de hechos (04 §5.2, BE-21; 03 §1.1): las 18 tablas [M] de 03 §0.4 en `Hechos`. [CH-302] Cada tabla sale
// por columnas: un arreglo JSON con un arreglo por columna (`json_agg` de cada una, en el orden de `ESPECIFICACION`),
// y las tablas se juntan con `json_build_object` en las pocas consultas de `GRUPOS`. No ordena: el motor no depende
// del orden de entrada (inv. 26). Fechas: `date` ya sale como 'AAAA-MM-DD' (una `FechaLocal`, sin `Date`);
// instantes: milisegundos desde la época, que Node pasa a ISO UTC con milisegundos (04 §13.1); montos: números
// JSON; `bigint` (secuencia, revisión): texto.
import { Centavos, FechaLocal } from '@finn/dominio/valores';
import type { FilasPorTabla, Hechos, TablaMotor } from '@finn/dominio';
import { Prisma } from '../generado/prisma/client.ts';
import { instantesDesdeMilisegundos } from '../mapeo/fechas.ts';
import { txPrisma, type LectorTx } from '../transacciones.ts';

/** Tipo de cada columna: define el SQL que la serializa y la conversión a tipos del dominio. */
type Clase =
  | 'texto' // text, enums, uuid
  | 'entero' // integer, smallint
  | 'logico' // boolean
  | 'centavos' // integer en centavos
  | 'fecha' // date
  | 'instante' // timestamptz
  | 'bigint'; // bigint, como texto

type Col<T extends TablaMotor> = readonly [campo: keyof FilasPorTabla[T] & string, clase: Clase];
type Especificacion = { readonly [T in TablaMotor]: readonly Col<T>[] };

const REV = ['revision', 'bigint'] as const;

/**
 * Columnas que usa el motor por tabla, con el nombre del campo del modelo (03 §10.3); la columna SQL es el mismo
 * nombre en snake_case. Fuera de aquí queda `transacciones.monto_original` (informativo, 03 §3.12;
 * `COLUMNAS_NO_CARGADAS`).
 */
const ESPECIFICACION: Especificacion = {
  vigencias_ciclo: [['id', 'texto'], ['diaInicio', 'entero'], ['rigeDesde', 'fecha'], REV],
  cuentas: [
    ['id', 'texto'],
    ['tipo', 'texto'],
    ['nombre', 'texto'],
    ['institucionId', 'texto'],
    ['ultimos4', 'texto'],
    ['subtipoEfectivo', 'texto'], // [CH-224] lo usa BE-41
    ['fechaApertura', 'fecha'],
    ['orden', 'entero'],
    ['archivada', 'logico'],
    ['archivadaEl', 'fecha'], // [CH-254] «Archivada el {fecha}»
    REV,
  ],
  tarjetas: [
    ['cuentaId', 'texto'],
    ['tipo', 'texto'],
    ['limiteCredito', 'centavos'],
    ['tasaAnualMillonesimas', 'entero'],
    ['diaCorte', 'entero'],
    ['diaPago', 'entero'],
    ['red', 'texto'],
    ['color', 'texto'],
    REV,
  ],
  prestamos: [
    ['cuentaId', 'texto'],
    ['tipo', 'texto'],
    ['contraparte', 'texto'],
    ['montoOriginal', 'centavos'],
    ['tasaNominalAnualMillonesimas', 'entero'],
    ['tipoTasa', 'texto'],
    ['seguroPrimerMes', 'centavos'],
    ['comision', 'centavos'],
    ['frecuencia', 'texto'],
    ['frecuenciaDias', 'entero'],
    ['cuotaPactada', 'centavos'],
    ['plazoCuotas', 'entero'],
    ['modeloCalculo', 'texto'],
    ['cuotasPagadasAlCrear', 'entero'],
    REV,
  ],
  inversiones: [
    ['cuentaId', 'texto'],
    ['tipo', 'texto'],
    ['rendimientoAnualEsperadoMillonesimas', 'entero'],
    REV,
  ],
  grupos: [
    ['id', 'texto'],
    ['nombre', 'texto'],
    ['orden', 'entero'],
    ['archivado', 'logico'],
    ['claveSistema', 'texto'],
    REV,
  ],
  categorias: [
    ['id', 'texto'],
    ['grupoId', 'texto'],
    ['nombre', 'texto'],
    ['orden', 'entero'],
    ['clase', 'texto'],
    ['tarjetaId', 'texto'],
    ['archivada', 'logico'],
    ['archivadaEl', 'fecha'], // [CH-254] «archivada el {fecha}»
    REV,
  ],
  asignaciones: [
    ['id', 'texto'],
    ['categoriaId', 'texto'],
    ['periodoInicio', 'fecha'],
    ['monto', 'centavos'],
    REV,
  ],
  deudores: [['id', 'texto'], ['nombre', 'texto'], REV],
  transacciones: [
    ['id', 'texto'],
    ['tipo', 'texto'],
    ['fecha', 'fecha'],
    ['horaRegistro', 'instante'],
    ['claveOrden', 'instante'],
    ['secuencia', 'bigint'],
    ['origen', 'texto'],
    ['estadoBancario', 'texto'],
    ['conciliacionId', 'texto'],
    ['comercio', 'texto'],
    ['nota', 'texto'],
    ['total', 'centavos'],
    ['monedaOriginal', 'texto'],
    ['lineaCobradaId', 'texto'],
    REV,
  ],
  efectos: [
    ['id', 'texto'],
    ['transaccionId', 'texto'],
    ['cuentaId', 'texto'],
    ['monto', 'centavos'],
    ['interes', 'centavos'],
    ['seguro', 'centavos'],
    REV,
  ],
  lineas: [
    ['id', 'texto'],
    ['transaccionId', 'texto'],
    ['orden', 'entero'],
    ['monto', 'centavos'],
    ['categoriaId', 'texto'],
    ['deudorId', 'texto'],
    ['lineaOriginalId', 'texto'],
    REV,
  ],
  condonaciones: [
    ['id', 'texto'],
    ['lineaId', 'texto'],
    ['fecha', 'fecha'],
    ['monto', 'centavos'],
    ['claveOrden', 'instante'],
    ['secuencia', 'bigint'],
    ['categoriaId', 'texto'],
    REV,
  ],
  metas: [
    ['id', 'texto'],
    ['categoriaId', 'texto'],
    ['tipo', 'texto'],
    ['modo', 'texto'],
    ['monto', 'centavos'],
    ['fechaObjetivo', 'fecha'],
    ['fechaCreacion', 'fecha'],
    REV,
  ],
  programadas: [
    ['id', 'texto'],
    ['tipo', 'texto'],
    ['cuentaId', 'texto'],
    ['cuentaDestinoId', 'texto'],
    ['comercio', 'texto'],
    ['monto', 'centavos'],
    ['tolerancia', 'centavos'],
    ['frecuencia', 'texto'],
    ['frecuenciaDias', 'entero'],
    ['primeraFecha', 'fecha'],
    ['fechaFin', 'fecha'],
    ['registroAutomatico', 'logico'],
    ['activa', 'logico'],
    ['reactivadaDesde', 'fecha'],
    REV,
  ],
  programada_lineas: [
    ['id', 'texto'],
    ['programadaId', 'texto'],
    ['orden', 'entero'],
    ['monto', 'centavos'],
    ['categoriaId', 'texto'],
    REV,
  ],
  ocurrencias_resueltas: [
    ['id', 'texto'],
    ['programadaId', 'texto'],
    ['fechaEsperada', 'fecha'],
    ['estado', 'texto'],
    ['transaccionId', 'texto'],
    REV,
  ],
  conciliaciones: [
    ['id', 'texto'],
    ['cuentaId', 'texto'],
    ['fechaEstado', 'fecha'],
    ['saldoEstado', 'centavos'],
    ['terminadaEn', 'instante'],
    ['diferenciaAceptada', 'centavos'],
    ['modo', 'texto'],
    REV,
  ],
};

/** Columnas de una tabla [M] que `cargarHechos` no lee a propósito (04 §5.2; 03 §3.12). */
export const COLUMNAS_NO_CARGADAS: Readonly<Partial<Record<TablaMotor, readonly string[]>>> = {
  transacciones: ['monto_original'],
};

const snake = (campo: string): string => campo.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

/** Los nombres de columna SQL que lee cada tabla, en el orden de su consulta. */
export const COLUMNAS_CARGADAS: Readonly<Record<TablaMotor, readonly string[]>> =
  Object.fromEntries(
    Object.entries(ESPECIFICACION).map(([t, cols]) => [t, cols.map(([campo]) => snake(campo))]),
  ) as Record<TablaMotor, string[]>;

/**
 * [CH-302] Una columna como `json_agg`. Los instantes, en milisegundos desde la época: `floor` da el mismo
 * milisegundo que `to_char(… 'MS')`, que trunca (y en la base ya están en milisegundos, 04 §13.1.2), y el servidor
 * no arma un texto por celda (TA-554 midió −40 % en el servidor con este formato).
 */
function columna([campo, clase]: readonly [string, Clase]): string {
  const col = snake(campo);
  if (clase === 'instante') return `json_agg(floor(extract(epoch FROM ${col}) * 1000)::bigint)`;
  if (clase === 'bigint') return `json_agg(${col}::text)`;
  return `json_agg(${col})`;
}

/** Una tabla por columnas: un arreglo JSON con un arreglo por columna; sin filas, `null` en cada una. */
const columnasDe = (tabla: TablaMotor): string =>
  `json_build_array(${(ESPECIFICACION[tabla] as readonly (readonly [string, Clase])[]).map(columna).join(', ')})`;

/** El SQL de una tabla sola, por columnas, como texto (04 §5.2). Lo usa la prueba de humo H-09. */
export function consultaDe(tabla: TablaMotor): string {
  return `SELECT ${columnasDe(tabla)}::text AS filas FROM finn.${tabla}`;
}

/**
 * [CH-302] Las consultas de la carga: las 15 tablas chicas juntas y cada una de las tres grandes en la suya. Son 4
 * viajes en lugar de 18, y la tubería de `cargarHechos` sigue solapando la conversión en Node de un grupo con el
 * JSON del siguiente en la base, que una sola consulta para todo perdería.
 */
const GRANDES: readonly TablaMotor[] = ['transacciones', 'lineas', 'efectos'];
export const GRUPOS: readonly (readonly TablaMotor[])[] = [
  (Object.keys(ESPECIFICACION) as TablaMotor[]).filter((t) => !GRANDES.includes(t)),
  ...GRANDES.map((t) => [t]),
];

/** El SQL de un grupo: un objeto JSON con las columnas de cada tabla, como texto. */
export const consultaDeGrupo = (tablas: readonly TablaMotor[]): string =>
  `SELECT json_build_object(${tablas
    .map((t) => `'${t}', (SELECT ${columnasDe(t)} FROM finn.${t})`)
    .join(', ')})::text AS hechos`;

const ENTERO_SIN_SIGNO = /^\d{1,19}$/;

const mal = (clase: Clase, v: unknown, ubicacion: string): never => {
  throw new TypeError(`${ubicacion}: valor inesperado ${JSON.stringify(v)} para ${clase}`);
};

/**
 * Lo que una carga recuerda. `fechas`: las fechas ya validadas, por su texto. Una carga de 10 años tiene unas
 * 3.650 fechas distintas en ~60.000 celdas: cada una se valida una vez y las filas comparten el mismo texto
 * [CH-233]. `instante`: milisegundos a ISO, con el texto de cada día armado una vez [CH-302].
 */
type Memo = { readonly fechas: Map<string, FechaLocal>; readonly instante: (ms: number) => string };

function convertir(clase: Clase, v: unknown, ubicacion: string, memo: Memo): unknown {
  if (v === null) return null;
  switch (clase) {
    case 'texto':
      return typeof v === 'string' ? v : mal(clase, v, ubicacion);
    case 'entero':
      return typeof v === 'number' && Number.isSafeInteger(v) ? v : mal(clase, v, ubicacion);
    case 'logico':
      return typeof v === 'boolean' ? v : mal(clase, v, ubicacion);
    case 'centavos':
      return typeof v === 'number' ? Centavos.desdeEntero(v) : mal(clase, v, ubicacion);
    case 'fecha': {
      if (typeof v !== 'string') return mal(clase, v, ubicacion);
      let f = memo.fechas.get(v);
      if (f === undefined) memo.fechas.set(v, (f = FechaLocal.desdeTexto(v)));
      return f;
    }
    case 'instante':
      return typeof v === 'number' ? memo.instante(v) : mal(clase, v, ubicacion);
    case 'bigint':
      return typeof v === 'string' && ENTERO_SIN_SIGNO.test(v) ? v : mal(clase, v, ubicacion);
  }
}

/** [CH-302] Las filas de una tabla desde su arreglo por columnas (todas del mismo largo; sin filas, `null`). */
function filasDe<T extends TablaMotor>(
  tabla: T,
  columnas: unknown,
  memo: Memo,
): FilasPorTabla[T][] {
  const cols = ESPECIFICACION[tabla] as readonly (readonly [string, Clase])[];
  if (!Array.isArray(columnas) || columnas.length !== cols.length)
    throw new TypeError(`${tabla}: se esperaban ${cols.length} columnas`);
  const n = Array.isArray(columnas[0]) ? columnas[0].length : 0;
  const valores = columnas.map((c: unknown): unknown[] => {
    if (c === null && n === 0) return [];
    if (Array.isArray(c) && c.length === n) return c as unknown[];
    throw new TypeError(`${tabla}: columnas de distinto largo`);
  });
  const ubicaciones = cols.map(([campo]) => `${tabla}.${campo}`);
  const filas = new Array<FilasPorTabla[T]>(n);
  for (let r = 0; r < n; r++) {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < cols.length; i++) {
      const [campo, clase] = cols[i] as readonly [string, Clase];
      obj[campo] = convertir(clase, (valores[i] as unknown[])[r], ubicaciones[i] as string, memo);
    }
    // `monto_original` no se carga (informativo, 03 §3.12): el motor nunca lo lee
    if (tabla === 'transacciones') obj['montoOriginal'] = null;
    filas[r] = obj as unknown as FilasPorTabla[T];
  }
  return filas;
}

/**
 * Las 18 tablas [M] de la instantánea de `tx` (la de `leer()`, 04 §5.1), en las consultas de `GRUPOS` [CH-302].
 * Los `Uuid` y `BigintTexto` son los textos de la base; los `Instante`, el ISO UTC de sus milisegundos; los montos
 * pasan por `Centavos.desdeEntero`.
 */
export async function cargarHechos(tx: LectorTx): Promise<Hechos> {
  const prisma = txPrisma(tx);
  const hechos: Partial<Record<TablaMotor, unknown>> = {};
  const memo: Memo = { fechas: new Map(), instante: instantesDesdeMilisegundos() };
  const consultar = (grupo: readonly TablaMotor[]) => {
    const p = prisma.$queryRaw<{ hechos: string }[]>(Prisma.raw(consultaDeGrupo(grupo)));
    p.catch(() => undefined); // si falla la conversión anterior, su rechazo no queda sin manejar
    return p;
  };
  // [CH-233] En tubería: la consulta del grupo siguiente sale antes de convertir el actual, así la base arma su
  // JSON mientras Node lee el anterior. Misma conexión y misma instantánea: las consultas corren en orden dentro
  // de la transacción de `leer()`.
  let siguiente = consultar(GRUPOS[0] as readonly TablaMotor[]);
  for (let g = 0; g < GRUPOS.length; g++) {
    const grupo = GRUPOS[g] as readonly TablaMotor[];
    const [r] = await siguiente;
    if (g + 1 < GRUPOS.length) siguiente = consultar(GRUPOS[g + 1] as readonly TablaMotor[]);
    if (!r) throw new Error(`La consulta de ${grupo.join(', ')} no devolvió fila`);
    const porTabla = JSON.parse(r.hechos) as Record<string, unknown>;
    for (const tabla of grupo) hechos[tabla] = filasDe(tabla, porTabla[tabla], memo);
  }
  return hechos as Hechos;
}
