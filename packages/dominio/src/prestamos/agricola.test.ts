import { describe, expect, it } from 'vitest';
import type { Prestamo, Uuid } from '../hechos';
import { op48 } from '../operaciones/op-48';
import { Centavos } from '../valores/centavos';
import { FechaLocal } from '../valores/fecha-local';
import { bancoAgricola, condicionesAgricola, cuotasAntesDeFinn } from './agricola';
import type { CondicionesModelo, PagoPrestamo } from './contrato';

const m = (t: string) => Centavos.desdeTexto(t);
const f = (t: string) => FechaLocal.desdeTexto(t);
const id = (t: string) => t as Uuid;

/** Ejemplo numérico de 01 A.2: M = 10,000; i = 12 %; S₁ = 5.00; Q = 350; F₀ = 15 ene 2027. */
const ejemplo: CondicionesModelo = {
  montoOriginal: m('10000.00'),
  fechaApertura: f('2027-01-15'),
  tasaNominalAnualMillonesimas: 120_000,
  seguroPrimerMes: m('5.00'),
  cuotaPactada: m('350.00'),
  plazoCuotas: 36,
};

const pago = (
  pid: string,
  fecha: string,
  total: string,
  numeroCuota: number | null = null,
): PagoPrestamo => ({
  id: id(pid),
  tipo: 'cuota',
  fecha: f(fecha),
  capital: m(total),
  interes: Centavos.cero,
  seguro: Centavos.cero,
  numeroCuota,
});

const abono: PagoPrestamo = {
  id: id('abono'),
  tipo: 'abono',
  fecha: f('2027-03-20'),
  capital: m('500.00'),
  interes: Centavos.cero,
  seguro: Centavos.cero,
  numeroCuota: null,
};

const prestamo: Prestamo = {
  cuentaId: id('pr'),
  tipo: 'prestamo',
  contraparte: 'Banco',
  montoOriginal: m('10000.00'),
  tasaNominalAnualMillonesimas: 120_000,
  tipoTasa: 'fija',
  seguroPrimerMes: m('5.00'),
  comision: null,
  frecuencia: 'mensual',
  frecuenciaDias: null,
  cuotaPactada: m('350.00'),
  plazoCuotas: 36,
  modeloCalculo: 'banco_agricola',
  cuotasPagadasAlCrear: 0,
  revision: null,
};

describe('PRU-DOM-CTA', () => {
  it('PRU-DOM-CTA-101 [CA-55.1, CA-55.2] MOT-AnexoA OP-48@dom: ejemplo de 01 A.2 al centavo (cuotas 1 a 3 con el abono del 20 de marzo), redondeo mitad hacia arriba de la proporción (CH-17), emparejamiento por número y por fecha (±10 días), umbral 0.99 × Q y OP-48 sin efecto presupuestario', () => {
    // Borde del redondeo (01 §0.4, 02 ADR-15 [CH-17]): ⌊(2·B·num + den) / (2·den)⌋, exacto en bigint.
    const p = Centavos.proporcionMitadArriba;
    expect(p(m('0.05'), 1, 2)).toBe(3); // 2.5 → 3
    expect(p(m('1.49'), 1, 100)).toBe(1); // 1.49 → 1
    expect(p(m('1.50'), 1, 100)).toBe(2); // 1.5 → 2
    expect(p(m('10.00'), 500, 1_000_000)).toBe(1); // seguro de $10.00 de saldo: 0.5 → 1
    expect(p(m('9.99'), 500, 1_000_000)).toBe(0); // 0.4995 → 0
    expect(p(Centavos.cero, 7, 3)).toBe(0);
    // 10,000 × 0.12 / 365 × 31 = 101.9178 → 101.92 (A.2), y un saldo cuyo producto pasa 2^53.
    expect(p(m('10000.00'), 120_000 * 31, 365_000_000)).toBe(10_192);
    expect(p(Centavos.desdeEntero(9_999_999_999), 120_000 * 31, 365_000_000)).toBe(101_917_808);
    expect(() => p(m('-1.00'), 1, 2)).toThrow(RangeError);
    expect(() => p(m('1.00'), -1, 2)).toThrow(RangeError);
    expect(() => p(m('1.00'), 1, 0)).toThrow(RangeError);
    expect(() => p(m('1.00'), 0.5, 2)).toThrow(RangeError);

    // Tabla de A.2 con el abono a capital del 20 de marzo (reglas 1 a 5, [CH-310]).
    const tabla = bancoAgricola.proyectar(ejemplo, [abono]);
    expect(tabla.slice(0, 4)).toEqual([
      {
        tipo: 'cuota',
        numero: 1,
        fecha: f('2027-02-15'),
        dias: 31,
        saldoInicial: m('10000.00'),
        interes: m('101.92'),
        seguro: m('5.00'),
        capital: m('243.08'),
        saldoFinal: m('9756.92'),
      },
      {
        tipo: 'cuota',
        numero: 2,
        fecha: f('2027-03-15'),
        dias: 28,
        saldoInicial: m('9756.92'),
        interes: m('89.82'),
        seguro: m('4.88'),
        capital: m('255.30'),
        saldoFinal: m('9501.62'),
      },
      {
        tipo: 'abono',
        pagoId: id('abono'),
        fecha: f('2027-03-20'),
        saldoInicial: m('9501.62'),
        capital: m('500.00'),
        saldoFinal: m('9001.62'),
      },
      {
        tipo: 'cuota',
        numero: 3,
        fecha: f('2027-04-15'),
        dias: 31,
        saldoInicial: m('9001.62'),
        // [CH-310] regla 5 proporcional: 9,501.62 × 5 días + 9,001.62 × 26 días, a 12 % / 365 = 92.5644 → 92.56
        interes: m('92.56'),
        seguro: m('4.50'),
        capital: m('252.94'),
        saldoFinal: m('8748.68'),
      },
    ]);

    // Q se mantiene y el plazo se acorta (regla 5); la última cuota puede ser menor que Q (regla 4).
    const cuotasSinAbono = bancoAgricola.proyectar(ejemplo, []);
    const cuotasConAbono = tabla.filter((x) => x.tipo === 'cuota');
    expect(cuotasConAbono.length).toBeLessThan(cuotasSinAbono.length);
    const ultima = cuotasConAbono.at(-1);
    expect(ultima?.saldoFinal).toBe(0);
    expect(ultima !== undefined && ultima.interes + ultima.seguro + ultima.capital).toBeLessThan(
      m('350.00'),
    );
    // Recorte al último día del mes (regla 1) y un abono que salda todo antes de la cuota.
    const fin = { ...ejemplo, fechaApertura: f('2027-01-31') };
    expect(
      bancoAgricola
        .proyectar(fin, [])
        .slice(0, 2)
        .map((x) => x.fecha),
    ).toEqual([f('2027-02-28'), f('2027-03-31')]);
    const total = { ...abono, fecha: f('2027-01-20'), capital: m('20000.00') };
    expect(bancoAgricola.proyectar(ejemplo, [total])).toEqual([
      {
        tipo: 'abono',
        pagoId: id('abono'),
        fecha: f('2027-01-20'),
        saldoInicial: m('10000.00'),
        capital: m('10000.00'),
        saldoFinal: Centavos.cero,
      },
    ]);

    // Desglose propuesto con el capital pendiente registrado y las fechas programadas (regla 8).
    expect(bancoAgricola.desglosePropuesto(ejemplo, 3, m('9001.62'))).toEqual({
      interes: m('91.74'),
      seguro: m('4.50'),
      capital: m('253.76'),
    });
    expect(bancoAgricola.desglosePropuesto(ejemplo, 1, m('100.00'))).toEqual({
      interes: m('1.02'),
      seguro: m('0.05'),
      capital: m('100.00'),
    });

    // Emparejamiento (regla 7) y umbral 0.99 × Q (regla 6, CA-55.4): $346.50 en dos pagos.
    const pagos = [
      pago('b', '2027-02-20', '146.50'), // a 5 días de la cuota 1
      pago('a', '2027-02-14', '200.00'), // a 1 día de la cuota 1
      pago('c', '2027-02-23', '10.00'), // cuota 1 ya pagada; la 2 está a 20 días: sin cuota
      pago('d', '2027-03-25', '100.00'), // a 10 días de la cuota 2: borde incluido
      pago('e', '2027-05-26', '50.00'), // a 11 días de la cuota 4: fuera
      pago('g', '2027-01-01', '346.49', 3), // por número, aunque la fecha esté lejos
      pago('h', '2027-02-14', '5.00', 99), // número de cuota que no existe
    ];
    // Los abonos no se emparejan con cuotas; los pagos se procesan por (fecha, id).
    expect(bancoAgricola.emparejar(ejemplo, [...pagos, abono])).toEqual([
      { pagoId: id('g'), numero: 3 },
      { pagoId: id('a'), numero: 1 },
      { pagoId: id('h'), numero: null },
      { pagoId: id('b'), numero: 1 },
      { pagoId: id('c'), numero: null },
      { pagoId: id('d'), numero: 2 },
      { pagoId: id('e'), numero: null },
    ]);
    // El orden de llegada no cambia el resultado; con la cuota 1 sin completar, el 18 feb va a ella.
    const dos = [pago('a', '2027-02-14', '200.00'), pago('c', '2027-02-18', '10.00')];
    expect(bancoAgricola.emparejar(ejemplo, [...dos].reverse())).toEqual([
      { pagoId: id('a'), numero: 1 },
      { pagoId: id('c'), numero: 1 },
    ]);

    // Estados y comparación (salidas 4 y 5): pagada (≥ 346.50), parcial, atrasada y pendiente.
    const comparacion = bancoAgricola.comparar(ejemplo, [...pagos, abono], f('2027-04-01'));
    expect(comparacion.slice(0, 4).map((x) => [x.numero, x.estado, x.pagado.total])).toEqual([
      [1, 'pagada', m('346.50')],
      [2, 'atrasada', m('100.00')],
      [3, 'parcial', m('346.49')],
      [4, 'pendiente', Centavos.cero],
    ]);
    expect(comparacion[0]?.pagos).toEqual([id('a'), id('b')]);
    expect(comparacion[0]?.proyectado).toEqual({
      interes: m('101.92'),
      seguro: m('5.00'),
      capital: m('243.08'),
      total: m('350.00'),
    });
    expect(comparacion[0]?.pagado).toEqual({
      interes: Centavos.cero,
      seguro: Centavos.cero,
      capital: m('346.50'),
      total: m('346.50'),
    });
    // La última cuota, menor que Q, se paga con el 99 % de su propio monto.
    const n = cuotasConAbono.length;
    const ultimaFecha = cuotasConAbono.at(-1)?.fecha ?? f('2000-01-01');
    const pagoUltima: PagoPrestamo = {
      ...pago('u', ultimaFecha, '0.00', n),
      capital: ultima?.capital ?? Centavos.cero,
      interes: ultima?.interes ?? Centavos.cero,
      seguro: ultima?.seguro ?? Centavos.cero,
    };
    const conUltima = bancoAgricola.comparar(ejemplo, [abono, pagoUltima], ultimaFecha);
    expect(conUltima.at(-1)).toMatchObject({ numero: n, estado: 'pagada', pagos: [id('u')] });

    // Condiciones de un préstamo (2.2.5): solo Banco Agrícola, mensual y con tasa.
    expect(condicionesAgricola(prestamo, f('2027-01-15'))).toEqual(ejemplo);
    expect(condicionesAgricola({ ...prestamo, seguroPrimerMes: null }, f('2027-01-15'))).toEqual({
      ...ejemplo,
      seguroPrimerMes: Centavos.cero,
    });
    expect(condicionesAgricola({ ...prestamo, modeloCalculo: null }, f('2027-01-15'))).toBeNull();
    expect(condicionesAgricola({ ...prestamo, frecuencia: 'semanal' }, f('2027-01-15'))).toBeNull();
    expect(
      condicionesAgricola({ ...prestamo, tasaNominalAnualMillonesimas: null }, f('2027-01-15')),
    ).toBeNull();

    // OP-48: solo actualiza la fila de `prestamos` con los campos que cambian; sin efecto presupuestario.
    const comando = {
      operacion: 'OP-48',
      prestamoId: id('pr'),
      campos: { cuotaPactada: m('360.00'), plazoCuotas: 36, modeloCalculo: null },
      esperado: { cuotaPactada: m('350.00'), plazoCuotas: 36, modeloCalculo: 'banco_agricola' },
    } as const;
    expect(op48([prestamo], comando)).toEqual([
      {
        tipo: 'actualizar',
        tabla: 'prestamos',
        id: id('pr'),
        campos: { cuotaPactada: m('360.00'), modeloCalculo: null },
      },
    ]);
    expect(op48([prestamo], { ...comando, campos: { plazoCuotas: 36 } })).toEqual([]);
    expect(op48([], comando)).toEqual({
      codigo: 'cuenta_tipo_no_valido',
      campo: 'prestamoId',
      datos: { prestamoId: id('pr') },
    });
  });

  it('PRU-DOM-CTA-870 [CA-54.5, CA-55.1] [CH-310] la cuota que sigue a un abono cobra el interés en proporción (regla 5) también en el desglose propuesto (regla 8), y el interés al día para liquidar corre desde la última cuota pagada, con los abonos de por medio, a una fecha pasada o futura', () => {
    // Regla 8 con el abono del 20 de marzo: el mismo desglose de la cuota 3 que la tabla de A.2 recalculada.
    expect(bancoAgricola.desglosePropuesto(ejemplo, 3, m('9001.62'), [abono])).toEqual({
      interes: m('92.56'),
      seguro: m('4.50'),
      capital: m('252.94'),
    });
    // Un abono fuera del intervalo de la cuota (antes del 15 mar) ya está en el capital registrado: no cambia la cuota 3.
    const viejo = { ...abono, fecha: f('2027-03-01') };
    expect(bancoAgricola.desglosePropuesto(ejemplo, 3, m('9001.62'), [viejo])).toEqual({
      interes: m('91.74'),
      seguro: m('4.50'),
      capital: m('253.76'),
    });

    // Sin cuotas pagadas el corte es F₀: del 15 al 25 ene, 10,000 × 12 % / 365 × 10 = 32.8767 → 32.88.
    expect(bancoAgricola.interesAlDia(ejemplo, [], f('2027-01-25'), m('10000.00'))).toBe(
      m('32.88'),
    );
    // Cuotas 1 y 2 pagadas: el corte es el 15 mar; 9,501.62 × 5 días hasta el abono y 9,001.62 × 16 días hasta el 5 abr.
    const pagadas = [
      pago('p1', '2027-02-15', '350.00', 1),
      pago('p2', '2027-03-15', '350.00', 2),
      abono,
    ];
    expect(bancoAgricola.interesAlDia(ejemplo, pagadas, f('2027-04-05'), m('9001.62'))).toBe(
      m('62.97'),
    );
    // A una fecha anterior (la del abono) corre solo el saldo anterior: 9,501.62 × 5 días = 15.6191 → 15.62.
    expect(bancoAgricola.interesAlDia(ejemplo, pagadas, f('2027-03-20'), m('9001.62'))).toBe(
      m('15.62'),
    );
    // La cuota 1 pagada antes de su fecha cubre el interés hasta el 15 feb: el 12 feb no corre nada.
    const adelantada = [pago('p1', '2027-02-10', '350.00', 1)];
    expect(bancoAgricola.interesAlDia(ejemplo, adelantada, f('2027-02-12'), m('9756.92'))).toBe(
      Centavos.cero,
    );
    // El modelo calcula a cualquier fecha (el formulario la limita a hoy): con la cuota 1 vencida sin pagar, el corte sigue en
    // F₀ y corren 41 días: 10,000 × 12 % / 365 × 41 = 134.7945 → 134.79.
    expect(bancoAgricola.interesAlDia(ejemplo, [], f('2027-02-25'), m('10000.00'))).toBe(
      m('134.79'),
    );
  });

  it('PRU-DOM-CTA-840 [Q-detalleCuenta, FT-55] las cuotas pagadas antes de Finn se calculan desde el monto original con las reglas de A.2: el préstamo del usuario de $6,295.00 al 8.25 %, seguro $4.97, apertura 08/05/2026 y 6 de 18 pagadas da las cuotas 1 a 6 al centavo y el saldo $4,280.21 tras la 6, aunque el capital registrado sea otro (CH-283)', () => {
    const real: CondicionesModelo = {
      montoOriginal: m('6295.00'),
      fechaApertura: f('2026-05-08'),
      tasaNominalAnualMillonesimas: 82_500,
      seguroPrimerMes: m('4.97'),
      cuotaPactada: m('377.98'),
      plazoCuotas: 18,
      cuotasPagadas: 6,
      saldoInicial: m('3934.62'),
    };
    const cuotas = cuotasAntesDeFinn(real);
    expect(cuotas.map((q) => q.numero)).toEqual([1, 2, 3, 4, 5, 6]);
    // La cuota k vence en F₀ + k meses (A.2 regla 1).
    expect(cuotas.map((q) => q.fecha)).toEqual(
      ['2026-06-08', '2026-07-08', '2026-08-08', '2026-09-08', '2026-10-08', '2026-11-08'].map(f),
    );
    // Los intereses de la app anterior del usuario y del banco, al centavo.
    expect(cuotas.map((q) => q.interes)).toEqual(
      ['44.11', '40.46', '39.47', '37.13', '33.65', '32.39'].map(m),
    );
    // Capital, interés, seguro y saldo de la tabla del banco: las cuotas 1 a 3, iguales.
    expect(cuotas.slice(0, 3).map((q) => [q.capital, q.interes, q.seguro, q.saldoFinal])).toEqual(
      [
        ['328.90', '44.11', '4.97', '5966.10'],
        ['332.81', '40.46', '4.71', '5633.29'],
        ['334.06', '39.47', '4.45', '5299.23'],
      ].map((fila) => fila.map(m)),
    );
    // Diferencia conocida (CH-283): en la 4 el banco cobra seguro 4.19 y la regla 3 da 4.1839 → 4.18, así que desde ahí el
    // modelo queda 1 centavo abajo del banco (capital 336.67 contra 336.66 y saldo 4,962.56 contra 4,962.57).
    expect(cuotas.slice(3).map((q) => [q.capital, q.interes, q.seguro, q.saldoFinal])).toEqual(
      [
        ['336.67', '37.13', '4.18', '4962.56'],
        ['340.41', '33.65', '3.92', '4622.15'],
        ['341.94', '32.39', '3.65', '4280.21'],
      ].map((fila) => fila.map(m)),
    );
    expect(cuotas[0]).toMatchObject({ dias: 31, saldoInicial: m('6295.00'), seguro: m('4.97') });
    expect(cuotas.at(-1)?.saldoFinal).toBe(m('4280.21'));
    // Cada cuota cierra con la cuota pactada y encadena el saldo.
    for (const [k, q] of cuotas.entries()) {
      expect(Centavos.sumar(Centavos.sumar(q.interes, q.seguro), q.capital)).toBe(m('377.98'));
      expect(q.saldoFinal).toBe(Centavos.restar(q.saldoInicial, q.capital));
      if (k > 0) expect(q.saldoInicial).toBe(cuotas[k - 1]?.saldoFinal);
    }
    // La proyección (las próximas, desde el capital registrado) no cambia: sigue en la 7.
    expect(bancoAgricola.proyectar(real, [])[0]).toMatchObject({
      numero: 7,
      saldoInicial: m('3934.62'),
    });

    // Sin cuotas pagadas al crear, o con un monto original en 0, no hay cuotas antes de Finn.
    expect(cuotasAntesDeFinn(ejemplo)).toEqual([]);
    expect(cuotasAntesDeFinn({ ...real, montoOriginal: Centavos.cero })).toEqual([]);
    // Si desde el monto original alguna no amortiza (Q ≤ I_k + Seg_k), tampoco: nunca capital negativo (CH-264).
    expect(cuotasAntesDeFinn({ ...real, cuotaPactada: m('40.00') })).toEqual([]);
  });
});
