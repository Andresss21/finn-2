// Fechas e instantes entre la base y el dominio (04 §13.2, §13.1.2; ADR-16; V-14, V-17). Único módulo que usa
// `Date`, y `Date` nunca sale de @finn/db: los repositorios convierten aquí y entregan texto al dominio.
// Solo métodos UTC: con otra zona del proceso, `getDate()` y compañía devuelven el día anterior (V-14).
import { FechaLocal } from '@finn/dominio/valores';

/** Lectura con Prisma de una columna `@db.Date`: medianoche UTC → 'AAAA-MM-DD'. */
export const fechaLocalDeDate = (d: Date): FechaLocal =>
  FechaLocal.desdeTexto(d.toISOString().slice(0, 10));

/** Escritura con Prisma de una columna `@db.Date`: la medianoche UTC de la fecha. */
export const dateDeFechaLocal = (f: FechaLocal): Date => new Date(`${f}T00:00:00.000Z`);

const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Lectura de un `timestamptz` (sesión en UTC, 04 §13.6): texto ISO UTC con milisegundos (un `Instante`). */
export const instanteDeDate = (d: Date): string => d.toISOString();

// Años 0000 a 9999: fuera de ahí `toISOString` cambia de formato (±AAAAAA)
const MS_MIN = -62_167_219_200_000;
const MS_MAX = 253_402_300_799_999;
const MS_DIA = 86_400_000;
const dos = (n: number): string => `${n < 10 ? '0' : ''}${n}`;
const tres = (n: number): string => `${n < 10 ? '00' : n < 100 ? '0' : ''}${n}`;

/**
 * [CH-302] Lectura de los `timestamptz` que la carga de hechos trae como milisegundos enteros desde la época
 * (04 §5.2): el mismo texto que `toISOString` y que `to_char(… 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` en UTC. Cada
 * carga crea el suyo: arma el texto de cada día una vez (en 10 años hay ~3.650 días para ~100.000 instantes) y la
 * hora con aritmética, a menos de la mitad del costo de un `Date` por instante. Repite el último texto si el valor
 * se repite: `hora_registro` y `clave_orden` de una transacción suelen ser el mismo instante (04 §13.1.2).
 */
export function instantesDesdeMilisegundos(): (ms: number) => string {
  const dias = new Map<number, string>();
  let ultimo = NaN;
  let texto = '';
  return (ms) => {
    if (ms === ultimo) return texto;
    if (!Number.isSafeInteger(ms) || ms < MS_MIN || ms > MS_MAX)
      throw new RangeError(`instante fuera de rango: ${ms}`);
    const d = Math.floor(ms / MS_DIA);
    let dia = dias.get(d);
    if (dia === undefined) dias.set(d, (dia = new Date(d * MS_DIA).toISOString().slice(0, 11)));
    let r = ms - d * MS_DIA;
    const h = Math.floor(r / 3_600_000);
    r -= h * 3_600_000;
    const m = Math.floor(r / 60_000);
    r -= m * 60_000;
    const s = Math.floor(r / 1000);
    ultimo = ms;
    texto = `${dia}${dos(h)}:${dos(m)}:${dos(s)}.${tres(r - s * 1000)}Z`;
    return texto;
  };
}

/** Escritura de un `timestamptz`: acepta solo el formato de 04 §13.3 (`2026-10-14T04:04:00.549Z`). */
export function dateDeInstante(i: string): Date {
  const d = new Date(i);
  if (!INSTANTE.test(i) || Number.isNaN(d.getTime()) || d.toISOString() !== i)
    throw new RangeError(`instante con formato inválido: "${i}"`);
  return d;
}
