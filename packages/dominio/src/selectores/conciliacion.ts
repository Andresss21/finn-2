// `seleccionar.clasificarConciliacion` (BE-48; 01 §4.17, supuesto 10; 04 §9.5): coincidencias 1 a 1
// con el criterio de `criterios/conciliacion.ts`, solo en el estado, solo en Finn, el saldo de Finn a
// la fecha del estado y la diferencia propuesta. OP-46 y OP-47 la repiten con los hechos del momento.
// Cada transacción trae su detalle (CH-201): la pantalla de 04 §6.12.6 no tiene consulta propia.
import { saldoAl } from '../calculo/saldos';
import {
  type Candidata,
  coincidenciasDeConciliacion,
  type Partida,
  TOLERANCIA_DIAS,
  TOLERANCIA_PAGO_DIAS,
} from '../criterios/conciliacion';
import type {
  Conciliacion,
  EstadoBancario,
  EstadoDeCuenta,
  Hechos,
  Instantanea,
  MovimientoDelEstado,
  Transaccion,
  Uuid,
} from '../hechos';
import { Centavos } from '../valores/centavos';
import { FechaLocal } from '../valores/fecha-local';

/** Una transacción de Finn en la clasificación (CH-201): sus datos en los hechos y su efecto en la cuenta. */
export interface TransaccionConciliacion {
  readonly transaccionId: Uuid;
  readonly fecha: FechaLocal;
  readonly comercio: string | null;
  readonly monto: Centavos; // el efecto en la cuenta (04 §9.4)
  readonly estadoBancario: EstadoBancario;
}

export interface Clasificacion {
  readonly coincidencias: readonly (TransaccionConciliacion & {
    readonly movimientoIndice: number;
  })[];
  /** Movimientos cuya transacción ya se concilió antes: no se agregan ni se marcan otra vez. */
  readonly yaRegistrados: readonly (TransaccionConciliacion & {
    readonly movimientoIndice: number;
  })[];
  readonly soloEnEstado: readonly number[]; // índices de los movimientos sin pareja
  /** De `soloEnEstado`, los abonos de tarjeta que alejarían el saldo del banco: Finn ya los tiene en su saldo. */
  readonly yaEnSaldo: readonly number[];
  readonly soloEnFinn: readonly TransaccionConciliacion[]; // candidatas del corte sin pareja
  /** Compras con tarjeta de los últimos días que el estado no trae: entran en el corte siguiente. */
  readonly siguienteCorte: readonly TransaccionConciliacion[];
  /** Transacciones de un corte anterior que nunca se concilió: no son de este estado. */
  readonly corteAnterior: readonly TransaccionConciliacion[];
  readonly saldoFinn: Centavos; // saldoAlCorte(cuenta, fechaEstado)
  readonly diferencia: Centavos; // saldo final del estado − saldo de Finn (ESC-47)
  /** La parte de la diferencia que no explica ningún movimiento de la lista: viene de antes de este estado. */
  readonly diferenciaPrevia: Centavos;
}

/** Orden de las candidatas: clave de orden y después secuencia (sin secuencia, al final) e id. */
const orden = (t: Transaccion) =>
  `${t.claveOrden}|${t.secuencia === null ? '~' : t.secuencia.padStart(20, '0')}|${t.id}`;

/** El comercio que AV-21 le pone a la transacción de ajuste: pertenece al corte que ajusta. */
export const COMERCIO_AJUSTE = 'Ajuste de conciliación';

/** Días antes del corte en que una compra puede entrar en el corte siguiente: el banco corta a media jornada. */
const DIAS_DE_BORDE = 2;

/**
 * Compras con tarjeta en el borde del corte que no son de este estado. La fecha no alcanza para saberlo (el banco corta
 * durante el día y aplica después): son del corte las emparejadas con el estado (`propias`), las conciliadas con este corte
 * o uno anterior y los ajustes. Con los hechos del momento, así que la diferencia actual (DM-8) usa la misma regla.
 */
function delSiguienteCorte(
  h: Hechos,
  cuentaId: Uuid,
  fechaEstado: FechaLocal,
  propias: ReadonlySet<string>,
): Map<string, Centavos> {
  const r = new Map<string, Centavos>();
  if (h.cuentas.find((k) => k.id === cuentaId)?.tipo !== 'tarjeta') return r;
  const borde = FechaLocal.sumarDias(fechaEstado, -DIAS_DE_BORDE);
  const cargos = new Map(
    h.efectos
      .filter((e) => e.cuentaId === cuentaId && e.monto < 0)
      .map((e) => [e.transaccionId as string, e.monto]),
  );
  const cortes = new Map(h.conciliaciones.map((c) => [c.id as string, c.fechaEstado]));
  for (const t of h.transacciones) {
    const monto = cargos.get(t.id);
    if (monto === undefined || t.fecha < borde || t.fecha > fechaEstado) continue;
    if (propias.has(t.id) || t.comercio === COMERCIO_AJUSTE) continue;
    const corte = t.conciliacionId === null ? undefined : cortes.get(t.conciliacionId);
    if (corte === undefined || corte > fechaEstado) r.set(t.id, monto);
  }
  return r;
}

/** saldo(cuenta, fechaEstado) sin las compras que entran en el corte siguiente: lo comparable con el saldo del banco. */
export function saldoAlCorte(
  h: Hechos,
  cuentaId: Uuid,
  fechaEstado: FechaLocal,
  propias: ReadonlySet<string> = new Set(),
): Centavos {
  const fuera = [...delSiguienteCorte(h, cuentaId, fechaEstado, propias).values()];
  return fuera.reduce(Centavos.restar, saldoAl(h, cuentaId, fechaEstado));
}

/** DM-8: saldo según el estado − saldo de Finn a esa fecha, siempre recalculada; con CSV, al corte. */
export const diferenciaDe = (
  h: Hechos,
  c: Pick<Conciliacion, 'cuentaId' | 'fechaEstado' | 'saldoEstado' | 'modo'>,
): Centavos =>
  Centavos.restar(
    c.saldoEstado,
    (c.modo === 'estado_cuenta' ? saldoAlCorte : saldoAl)(h, c.cuentaId, c.fechaEstado),
  );

/** Transacciones con efecto en la cuenta y fecha en [desde, hasta], en `orden`; por omisión, las no conciliadas. */
export function candidatasDeConciliacion(
  h: Hechos,
  cuentaId: Uuid,
  hasta: FechaLocal,
  desde?: FechaLocal,
  cual: (t: Transaccion) => boolean = (t) => t.estadoBancario !== 'conciliada',
): Candidata[] {
  const efecto = new Map(
    h.efectos.filter((e) => e.cuentaId === cuentaId).map((e) => [e.transaccionId, e.monto]),
  );
  return h.transacciones
    .filter((t) => efecto.has(t.id) && t.fecha <= hasta && cual(t))
    .filter((t) => desde === undefined || t.fecha >= desde)
    .sort((a, b) => (orden(a) < orden(b) ? -1 : 1))
    .map((t) => {
      const monto = efecto.get(t.id) as Centavos;
      const c = { id: t.id, cuentaId, fecha: t.fecha, monto, claveOrden: t.claveOrden };
      return t.tipo === 'pago_tarjeta' ? { ...c, tolerancia: TOLERANCIA_PAGO_DIAS } : c;
    });
}

/** El movimiento como partida del criterio; su id es el índice. */
export const partidaDe = (cuentaId: Uuid, m: MovimientoDelEstado): Partida => ({
  id: String(m.indice),
  cuentaId,
  fecha: m.fecha,
  monto: m.monto,
});

const primeraFecha = (estado: EstadoDeCuenta): FechaLocal =>
  estado.movimientos.map((m) => m.fecha).reduce((a, x) => (x < a ? x : a), estado.fechaEstado);

/** Las candidatas del estado (04 §9.5): hasta `fechaEstado` y desde la primera fecha menos la mayor tolerancia. */
export const candidatasDelEstado = (
  h: Hechos,
  cuentaId: Uuid,
  estado: EstadoDeCuenta,
  cual?: (t: Transaccion) => boolean,
): Candidata[] =>
  candidatasDeConciliacion(
    h,
    cuentaId,
    estado.fechaEstado,
    FechaLocal.sumarDias(primeraFecha(estado), -TOLERANCIA_PAGO_DIAS),
    cual,
  );

export function clasificarConciliacion(
  i: Instantanea,
  cuentaId: Uuid,
  estado: EstadoDeCuenta,
): Clasificacion {
  const h = i.hechos;
  const { fechaEstado, movimientos } = estado;
  const candidatas = candidatasDelEstado(h, cuentaId, estado);
  const partidas = movimientos.map((m) => partidaDe(cuentaId, m));
  const pares = coincidenciasDeConciliacion(partidas, candidatas);
  // Lo ya conciliado que este estado vuelve a traer: un pago, este mismo corte o una verificación de saldo.
  const previas = new Map(h.conciliaciones.map((c) => [c.id as string, c]));
  const conciliadas = candidatasDelEstado(h, cuentaId, estado, (t) => {
    const c = t.conciliacionId === null ? undefined : previas.get(t.conciliacionId);
    if (t.estadoBancario !== 'conciliada' || c === undefined) return false;
    return t.tipo === 'pago_tarjeta' || c.modo === 'saldo' || c.fechaEstado === fechaEstado;
  });
  const sinPar = partidas.filter((p) => !pares.has(p.id));
  const registrados = coincidenciasDeConciliacion(sinPar, conciliadas);
  const usadas = new Set(pares.values());
  // El detalle sale de las filas ya cargadas, en un solo recorrido; el monto es el de la candidata (su efecto)
  const porId = new Map([...candidatas, ...conciliadas].map((c) => [c.id, c]));
  const filas = new Map(
    h.transacciones.filter((t) => porId.has(t.id)).map((t) => [t.id as string, t]),
  );
  const detalle = (c: Candidata): TransaccionConciliacion => {
    const { id, fecha, comercio, estadoBancario } = filas.get(c.id) as Transaccion;
    return { transaccionId: id, fecha, comercio, monto: c.monto, estadoBancario };
  };
  const conPar = (de: ReadonlyMap<string, string>) =>
    movimientos.flatMap((m) => {
      const c = porId.get(de.get(String(m.indice)) ?? '');
      return c === undefined ? [] : [{ ...detalle(c), movimientoIndice: m.indice }];
    });

  const siguiente = delSiguienteCorte(h, cuentaId, fechaEstado, usadas);
  const saldoFinn = saldoAlCorte(h, cuentaId, fechaEstado, usadas);
  const diferencia = Centavos.restar(estado.saldoFinal, saldoFinn);
  // Sin pareja, de la ventana de siempre (3 días antes del primer movimiento). Lo que quedó de un corte anterior que nunca
  // se concilió no es de este estado; si ese corte ya se concilió, sobra de verdad y vuelve a «solo en Finn».
  const tarjeta = h.cuentas.find((k) => k.id === cuentaId)?.tipo === 'tarjeta';
  const desde = FechaLocal.sumarDias(primeraFecha(estado), -TOLERANCIA_DIAS);
  const corteAnterior = FechaLocal.sumarMeses(fechaEstado, -1);
  const revisado = h.conciliaciones.some(
    (c) =>
      c.cuentaId === cuentaId &&
      c.modo === 'estado_cuenta' &&
      c.fechaEstado < fechaEstado &&
      c.fechaEstado >= FechaLocal.sumarDias(corteAnterior, -TOLERANCIA_DIAS),
  );
  const sueltas = candidatas.filter(
    (c) => !usadas.has(c.id) && c.fecha >= desde && filas.get(c.id)?.comercio !== COMERCIO_AJUSTE,
  );
  const esAnterior = (c: Candidata) => tarjeta && !revisado && c.fecha <= corteAnterior;
  const soloEnFinn = sueltas.filter((c) => !siguiente.has(c.id) && !esAnterior(c));

  const solos = movimientos.filter(
    (m) => !pares.has(String(m.indice)) && !registrados.has(String(m.indice)),
  );
  const abs = (x: Centavos) => Centavos.max(x, Centavos.negar(x));
  const enSaldo = solos.filter(
    (m) => tarjeta && m.monto > 0 && abs(Centavos.restar(diferencia, m.monto)) > abs(diferencia),
  );
  const porAgregar = solos.filter((m) => !enSaldo.includes(m));
  return {
    coincidencias: conPar(pares),
    yaRegistrados: conPar(registrados),
    soloEnEstado: solos.map((m) => m.indice),
    yaEnSaldo: enSaldo.map((m) => m.indice),
    soloEnFinn: soloEnFinn.map(detalle),
    siguienteCorte: sueltas.filter((c) => siguiente.has(c.id)).map(detalle),
    corteAnterior: sueltas.filter((c) => !siguiente.has(c.id) && esAnterior(c)).map(detalle),
    saldoFinn,
    diferencia,
    diferenciaPrevia: soloEnFinn
      .map((c) => c.monto)
      .reduce(Centavos.sumar, porAgregar.map((m) => m.monto).reduce(Centavos.restar, diferencia)),
  };
}

/** Lo que OP-53 propone al previsualizar (04 §3.8 [CH-36]): el saldo de Finn, la diferencia y cuántas marcaría. */
export type PropuestaDeVerificacion = {
  readonly saldoFinn: Centavos;
  readonly diferencia: Centavos;
  readonly marcaria: number;
  /** [CH-252] Solo en una tarjeta: −`saldoFinn`, la deuda en positivo, para «Deuda en Finn al {fecha}» (E2-14). */
  readonly deudaFinn?: Centavos;
};

/**
 * `saldoFinn` = saldo(cuenta, fechaEstado) y `diferencia` = saldo del banco − `saldoFinn`, ambos en la convención de
 * 01 §0.4 (en una tarjeta la deuda es negativa; el usuario la escribe en positivo). `undefined` si la cuenta no es de
 * efectivo ni tarjeta: el rechazo lo da `aplicar`.
 */
export function propuestaDeVerificacion(
  h: Hechos,
  x: {
    readonly cuentaId: Uuid;
    readonly fechaEstado: FechaLocal;
    readonly saldoEstado: Centavos;
    readonly marcar: { readonly todas: true } | { readonly ids: readonly Uuid[] };
  },
): PropuestaDeVerificacion | undefined {
  const k = h.cuentas.find((c) => c.id === x.cuentaId);
  if (k === undefined || (k.tipo !== 'efectivo' && k.tipo !== 'tarjeta')) return undefined;
  const saldoFinn = saldoAl(h, k.id, x.fechaEstado);
  const banco = k.tipo === 'tarjeta' ? Centavos.negar(x.saldoEstado) : x.saldoEstado;
  const marcaria =
    'todas' in x.marcar
      ? candidatasDeConciliacion(h, k.id, x.fechaEstado).length
      : new Set(x.marcar.ids).size;
  return {
    saldoFinn,
    diferencia: Centavos.restar(banco, saldoFinn),
    marcaria,
    ...(k.tipo === 'tarjeta' ? { deudaFinn: Centavos.negar(saldoFinn) } : {}),
  };
}
