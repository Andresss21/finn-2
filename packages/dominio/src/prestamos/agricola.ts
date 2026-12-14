// Modelo "Banco Agrícola" (01 Anexo A.2). Los puntos marcados "validar" en A.2 quedan como están:
// PRU-MAN-CTA-001 los contrasta con un estado de cuenta real (07 §22.1). Interés y seguro usan la
// proporción mitad hacia arriba de `Centavos` (01 §0.4, ADR-15 [CH-17]).
import type { Hechos, Prestamo, Uuid } from '../hechos';
import { Centavos } from '../valores/centavos';
import { FechaLocal } from '../valores/fecha-local';
import type {
  AbonoProyectado,
  ComparacionCuota,
  CondicionesModelo,
  CuotaProyectada,
  DesgloseConTotal,
  DesgloseCuota,
  Emparejamiento,
  EstadoCuota,
  FilaProyeccion,
  ModeloCalculo,
  PagoPrestamo,
} from './contrato';

/** Base del interés: 365 días por la tasa en millonésimas (regla 2, 03 DB-13). */
const DEN_INTERES = 365_000_000;
/** Ventana del emparejamiento por fecha, en días (regla 7). */
const VENTANA_DIAS = 10;

/**
 * Condiciones del modelo de un préstamo (2.2.5): solo Banco Agrícola, mensual y con tasa. [CH-261] En un préstamo en curso
 * (P13), `saldoInicial` es el capital pendiente registrado, y la tabla arranca en la cuota siguiente a las pagadas. [CH-264]
 * Si los datos no cierran (alguna cuota no amortiza: Q ≤ I_k + Seg_k), no hay tabla: el préstamo queda como sin modelo.
 */
export function condicionesAgricola(
  p: Prestamo,
  apertura: FechaLocal,
  saldoInicial: Centavos = p.montoOriginal,
): CondicionesModelo | null {
  if (p.modeloCalculo !== 'banco_agricola' || p.frecuencia !== 'mensual') return null;
  if (p.tasaNominalAnualMillonesimas === null) return null;
  const c: CondicionesModelo = {
    montoOriginal: p.montoOriginal,
    fechaApertura: apertura,
    tasaNominalAnualMillonesimas: p.tasaNominalAnualMillonesimas,
    seguroPrimerMes: p.seguroPrimerMes ?? Centavos.cero,
    cuotaPactada: p.cuotaPactada,
    plazoCuotas: p.plazoCuotas,
    ...(p.cuotasPagadasAlCrear === 0
      ? {}
      : { cuotasPagadas: p.cuotasPagadasAlCrear, saldoInicial }),
  };
  return cierra(c) ? c : null;
}

/**
 * [CH-264] Los datos cierran si cada cuota de la proyección sin pagos amortiza capital: así el capital nunca es negativo y el
 * saldo nunca crece (un abono solo baja el saldo y con él el interés y el seguro). Se detiene en la primera que no amortiza,
 * antes de que el saldo crezca.
 */
function cierra(c: CondicionesModelo): boolean {
  let saldo = c.saldoInicial ?? c.montoOriginal;
  for (let k = pagadasAntes(c) + 1; k <= c.plazoCuotas && saldo > 0; k++) {
    const { capital } = desglose(c, k, saldo);
    if (capital <= 0) return false;
    saldo = Centavos.restar(saldo, capital);
  }
  return true;
}

/** [CH-261] Las condiciones del préstamo con su apertura y su saldo inicial (P13) desde los hechos; `null` sin modelo. */
export function condicionesDe(h: Hechos, p: Prestamo): CondicionesModelo | null {
  const apertura = h.cuentas.find((k) => k.id === p.cuentaId)?.fechaApertura;
  if (apertura === undefined) return null;
  const iniciales = new Set(
    h.transacciones.filter((t) => t.tipo === 'saldo_inicial').map((t) => t.id),
  );
  const saldoInicial = h.efectos
    .filter((e) => e.cuentaId === p.cuentaId && iniciales.has(e.transaccionId))
    .reduce((s, e) => Centavos.sumar(s, e.monto), Centavos.cero);
  return condicionesAgricola(p, apertura, saldoInicial);
}

/** [CH-261] Cuotas pagadas antes de Finn (p₀); 0 en un préstamo nuevo. */
const pagadasAntes = (c: CondicionesModelo): number => c.cuotasPagadas ?? 0;

/**
 * F_k = F₀ + k meses, recortado al último día del mes (regla 1). [CH-264] F₀ es la fecha original del préstamo también en uno en
 * curso: las cuotas 1 a p₀ ya vencieron y se pagaron antes de Finn.
 */
const fechaCuota = (c: CondicionesModelo, k: number): FechaLocal =>
  FechaLocal.sumarMeses(c.fechaApertura, k);

/**
 * [CH-310] Interés de Σ Bₛ × dₛ (centavos·día, reglas 2 y 5): redondeo(Σ Bₛ × i / 365 × dₛ), con un solo redondeo al final.
 */
const interesDe = (c: CondicionesModelo, saldoPorDias: number): Centavos =>
  Centavos.proporcionMitadArriba(
    Centavos.desdeEntero(saldoPorDias),
    c.tasaNominalAnualMillonesimas,
    DEN_INTERES,
  );

/** [CH-310] El saldo corrido desde `desde`: lo acumulado antes (Σ Bₛ × dₛ) y la fecha desde la que corre el saldo actual. */
interface Tramo {
  readonly antes: number;
  readonly desde: FechaLocal;
}

/** [CH-310] Regla 5: cada abono cierra el tramo del saldo anterior y el saldo reducido corre desde su fecha. */
function tramoTrasAbono(t: Tramo, saldo: Centavos, fecha: FechaLocal): Tramo {
  if (FechaLocal.comparar(fecha, t.desde) <= 0) return t;
  return { antes: t.antes + saldo * FechaLocal.diasEntre(t.desde, fecha), desde: fecha };
}

/** Reglas 2 a 4 para la cuota k con saldo B; [CH-310] con abonos en el intervalo, el interés es proporcional (regla 5). */
function desglose(
  c: CondicionesModelo,
  k: number,
  saldo: Centavos,
  tramo: Tramo = { antes: 0, desde: fechaCuota(c, k - 1) },
): DesgloseCuota & { dias: number } {
  const fecha = fechaCuota(c, k);
  const dias = FechaLocal.diasEntre(fechaCuota(c, k - 1), fecha);
  const interes = interesDe(c, tramo.antes + saldo * FechaLocal.diasEntre(tramo.desde, fecha));
  const seguro = Centavos.proporcionMitadArriba(saldo, c.seguroPrimerMes, c.montoOriginal);
  const resto = Centavos.restar(Centavos.restar(c.cuotaPactada, interes), seguro);
  return { dias, interes, seguro, capital: Centavos.min(resto, saldo) };
}

/**
 * [CH-310] El tramo hasta `hasta` con los abonos de `[desde, hasta)` (o `[desde, hasta]` si `incluido`), sobre el saldo
 * registrado de hoy: antes de cada abono el saldo era el de hoy más su capital y los de después.
 */
function tramoRegistrado(
  saldo: Centavos,
  desde: FechaLocal,
  hasta: FechaLocal,
  pagos: readonly PagoPrestamo[],
  incluido = false,
): { tramo: Tramo; saldo: Centavos } {
  const fin = incluido ? 1 : 0;
  const abonos = ordenar(pagos).filter(
    (p) =>
      p.tipo === 'abono' &&
      FechaLocal.comparar(p.fecha, desde) >= 0 &&
      FechaLocal.comparar(p.fecha, hasta) < fin,
  );
  let b = abonos.reduce((s, p) => Centavos.sumar(s, p.capital), saldo);
  let tramo: Tramo = { antes: 0, desde };
  for (const p of abonos) {
    tramo = tramoTrasAbono(tramo, b, p.fecha);
    b = Centavos.restar(b, p.capital);
  }
  return { tramo, saldo: b };
}

/**
 * [CH-283] Las cuotas 1 a p₀ de un préstamo en curso, pagadas antes de Finn, calculadas desde el monto original con las reglas
 * 1 a 4 (B₀ = M). Son solo presentación: no se proyectan, no se emparejan ni quedan atrasadas, y no cambian la proyección, que
 * sigue saliendo del capital registrado. Vacío sin cuotas pagadas, sin monto original o si desde M alguna no amortiza (CH-264).
 */
export function cuotasAntesDeFinn(c: CondicionesModelo): CuotaProyectada[] {
  const filas: CuotaProyectada[] = [];
  let saldo = c.montoOriginal;
  for (let k = 1; k <= Math.min(pagadasAntes(c), c.plazoCuotas) && saldo > 0; k++) {
    const { dias, interes, seguro, capital } = desglose(c, k, saldo);
    if (capital <= 0) return [];
    const saldoFinal = Centavos.restar(saldo, capital);
    filas.push({
      tipo: 'cuota',
      numero: k,
      fecha: fechaCuota(c, k),
      dias,
      saldoInicial: saldo,
      interes,
      seguro,
      capital,
      saldoFinal,
    });
    saldo = saldoFinal;
  }
  return filas;
}

/** Orden determinista de los pagos reales: (fecha, id), sin depender del orden de llegada. */
const ordenar = (pagos: readonly PagoPrestamo[]): PagoPrestamo[] =>
  [...pagos].sort((a, b) => FechaLocal.comparar(a.fecha, b.fecha) || (a.id < b.id ? -1 : 1));

/**
 * Reglas 1 a 5. Un abono reduce B desde la primera cuota con fecha posterior a la suya; Q se
 * mantiene y el plazo se acorta. [CH-310] Esa cuota cobra el interés en proporción: el saldo anterior hasta el abono y el
 * reducido desde él. La proyección termina con B = 0 o en la cuota n.
 */
function proyectar(c: CondicionesModelo, pagos: readonly PagoPrestamo[]): FilaProyeccion[] {
  const abonos = ordenar(pagos.filter((p) => p.tipo === 'abono'));
  const filas: FilaProyeccion[] = [];
  let saldo = c.saldoInicial ?? c.montoOriginal; // [CH-261] B_p₀ en un préstamo en curso
  let a = 0;
  for (let k = pagadasAntes(c) + 1; k <= c.plazoCuotas && saldo > 0; k++) {
    const fecha = fechaCuota(c, k);
    let tramo: Tramo = { antes: 0, desde: fechaCuota(c, k - 1) };
    for (
      let ab = abonos[a];
      ab !== undefined && FechaLocal.comparar(ab.fecha, fecha) < 0;
      ab = abonos[++a]
    ) {
      const capital = Centavos.min(ab.capital, saldo);
      tramo = tramoTrasAbono(tramo, saldo, ab.fecha);
      const fila: AbonoProyectado = {
        tipo: 'abono',
        pagoId: ab.id,
        fecha: ab.fecha,
        saldoInicial: saldo,
        capital,
        saldoFinal: Centavos.restar(saldo, capital),
      };
      filas.push(fila);
      saldo = fila.saldoFinal;
    }
    if (saldo <= 0) break;
    const { dias, interes, seguro, capital } = desglose(c, k, saldo, tramo);
    const saldoFinal = Centavos.restar(saldo, capital);
    filas.push({
      tipo: 'cuota',
      numero: k,
      fecha,
      dias,
      saldoInicial: saldo,
      interes,
      seguro,
      capital,
      saldoFinal,
    });
    saldo = saldoFinal;
  }
  return filas;
}

const totalDe = (d: DesgloseCuota): Centavos =>
  Centavos.sumar(Centavos.sumar(d.interes, d.seguro), d.capital);

/**
 * Regla 6: pagada cuando lo emparejado es ≥ 0.99 × Q, en enteros (100·pagado ≥ 99·Q). La última
 * cuota, menor que Q (regla 4), se mide contra su propio monto.
 */
const pagada = (c: CondicionesModelo, cuota: CuotaProyectada, pagado: Centavos): boolean =>
  100 * pagado >= 99 * Centavos.min(c.cuotaPactada, totalDe(cuota));

interface Asignacion {
  readonly emparejamientos: Emparejamiento[];
  readonly porCuota: Map<number, PagoPrestamo[]>;
}

/**
 * Regla 7, sobre las cuotas en orden (fecha, id): por número de cuota si se indicó; si no, con la
 * cuota no pagada a ±10 días o menos de su fecha, la más cercana (a igual distancia, la primera).
 */
function asignar(
  cuotas: readonly CuotaProyectada[],
  c: CondicionesModelo,
  pagos: readonly PagoPrestamo[],
): Asignacion {
  const porCuota = new Map<number, PagoPrestamo[]>();
  const pagadoDe = (k: number): Centavos =>
    (porCuota.get(k) ?? []).reduce((s, p) => Centavos.sumar(s, totalDe(p)), Centavos.cero);
  const emparejamientos: Emparejamiento[] = [];
  for (const p of ordenar(pagos.filter((x) => x.tipo === 'cuota'))) {
    let elegida: CuotaProyectada | undefined;
    if (p.numeroCuota !== null) elegida = cuotas.find((q) => q.numero === p.numeroCuota);
    else {
      let mejor = VENTANA_DIAS + 1;
      for (const q of cuotas) {
        const distancia = Math.abs(FechaLocal.diasEntre(q.fecha, p.fecha));
        if (distancia < mejor && !pagada(c, q, pagadoDe(q.numero)))
          [elegida, mejor] = [q, distancia];
      }
    }
    if (elegida !== undefined)
      porCuota.set(elegida.numero, [...(porCuota.get(elegida.numero) ?? []), p]);
    emparejamientos.push({ pagoId: p.id, numero: elegida?.numero ?? null });
  }
  return { emparejamientos, porCuota };
}

const soloCuotas = (filas: readonly FilaProyeccion[]): CuotaProyectada[] =>
  filas.filter((f): f is CuotaProyectada => f.tipo === 'cuota');

function sumarDesgloses(pagos: readonly PagoPrestamo[]): DesgloseConTotal {
  const suma = (campo: keyof DesgloseCuota): Centavos =>
    pagos.reduce((s, p) => Centavos.sumar(s, p[campo]), Centavos.cero);
  const d = { interes: suma('interes'), seguro: suma('seguro'), capital: suma('capital') };
  return { ...d, total: totalDe(d) };
}

function estado(
  c: CondicionesModelo,
  q: CuotaProyectada,
  pagado: Centavos,
  hoy: FechaLocal,
): EstadoCuota {
  if (pagada(c, q, pagado)) return 'pagada';
  if (FechaLocal.comparar(q.fecha, hoy) < 0) return 'atrasada';
  return pagado > 0 ? 'parcial' : 'pendiente';
}

/**
 * [CH-310] Salida 7: el interés que corre desde el último corte hasta `fecha`, sobre el capital pendiente registrado y en
 * proporción a los abonos de por medio (regla 5). El corte es la fecha de la última cuota pagada (regla 6), o la de la p₀ o F₀
 * si no hay ninguna; si esa cuota se pagó antes de su fecha y `fecha` no la alcanza, no corre interés. El seguro no se devenga
 * por día: no entra.
 */
function interesAlDia(
  c: CondicionesModelo,
  pagos: readonly PagoPrestamo[],
  fecha: FechaLocal,
  capitalPendiente: Centavos,
): Centavos {
  const cuotas = soloCuotas(proyectar(c, pagos));
  const { porCuota } = asignar(cuotas, c, pagos);
  const pagadas = cuotas.filter((q) =>
    pagada(c, q, sumarDesgloses(porCuota.get(q.numero) ?? []).total),
  );
  const corte = fechaCuota(c, Math.max(pagadasAntes(c), ...pagadas.map((q) => q.numero)));
  if (FechaLocal.comparar(corte, fecha) >= 0) return Centavos.cero;
  const r = tramoRegistrado(capitalPendiente, corte, fecha, pagos, true);
  return interesDe(c, r.tramo.antes + r.saldo * FechaLocal.diasEntre(r.tramo.desde, fecha));
}

export const bancoAgricola: ModeloCalculo = {
  proyectar,
  /**
   * Regla 8: con B = capital pendiente registrado y las fechas programadas F_{k−1} y F_k. [CH-310] Con abonos registrados entre
   * esas fechas, el interés es proporcional (regla 5): antes de cada abono, B más lo abonado desde entonces.
   */
  desglosePropuesto: (c, numero, capitalPendiente, pagos = []) => {
    const desde = fechaCuota(c, numero - 1);
    const r = tramoRegistrado(capitalPendiente, desde, fechaCuota(c, numero), pagos);
    const { interes, seguro, capital } = desglose(c, numero, r.saldo, r.tramo);
    return { interes, seguro, capital };
  },
  interesAlDia,
  emparejar: (c, pagos) => asignar(soloCuotas(proyectar(c, pagos)), c, pagos).emparejamientos,
  comparar: (c, pagos, hoy) => {
    const cuotas = soloCuotas(proyectar(c, pagos));
    const { porCuota } = asignar(cuotas, c, pagos);
    return cuotas.map((q): ComparacionCuota => {
      const suyos = porCuota.get(q.numero) ?? [];
      const pagado = sumarDesgloses(suyos);
      return {
        numero: q.numero,
        fecha: q.fecha,
        estado: estado(c, q, pagado.total, hoy),
        pagos: suyos.map((p): Uuid => p.id),
        proyectado: { interes: q.interes, seguro: q.seguro, capital: q.capital, total: totalDe(q) },
        pagado,
      };
    });
  },
};
