// El CSV manda al conciliar una tarjeta: el banco corta durante el día, así que en el borde la fecha no dice a qué corte
// pertenece una compra; lo dice el estado. Montos del caso real del 21/12/2026 que motivó la regla.
import { describe, expect, it } from 'vitest';
import { calcular } from '../calculo/calcular';
import type { ComandoDominio, EstadoDeCuenta, Hechos, Instante, Uuid } from '../hechos';
import { clasificarConciliacion } from '../selectores/conciliacion';
import { diferenciaActual } from '../selectores/detalle-cuenta';
import { Centavos } from '../valores/centavos';
import { FechaLocal } from '../valores/fecha-local';
import { aplicar } from './aplicar';

const c = (n: number) => Centavos.desdeEntero(Math.round(n * 100));
const f = (t: string) => FechaLocal.desdeTexto(t);
const id = (t: string) => t as Uuid;
const HOY = f('2027-01-25');
const INSTANTE = '2027-01-25T15:00:00.000Z' as Instante;

let n = 0;
const correr = (h: Hechos, x: object) => {
  const k = ++n;
  let m = 0;
  const ids = { siguiente: () => id(`n${k}.${++m}`) };
  return aplicar(h, { ids, instante: INSTANTE, ...x } as unknown as ComandoDominio, HOY);
};
const con = (h: Hechos, ...xs: object[]) =>
  xs.reduce<Hechos>((y, x) => {
    const r = correr(y, x);
    if (!r.ok) throw new Error(JSON.stringify(r.rechazos));
    return r.hechosNuevos;
  }, h);
const gasto = (t: string, total: number, fecha: string, comercio?: string) => ({
  ...{ operacion: 'OP-20', id: id(t), cuentaId: id('T'), fecha: f(fecha), total: c(total) },
  lineas: [{ monto: c(total), destino: { categoriaId: id('SUPER') } }],
  ...(comercio === undefined ? {} : { comercio }),
});
const pago = (t: string, total: number, fecha: string) => ({
  ...{ operacion: 'OP-23', id: id(t), origenId: id('Ef'), tarjetaId: id('T') },
  ...{ fecha: f(fecha), total: c(total) },
});
const cuenta = (x: string, tipo: string, saldo: number, subtipo?: object) => ({
  operacion: 'OP-01',
  id: id(x),
  cuenta: {
    ...{ tipo, nombre: x, institucionId: null, ultimos4: null },
    fechaApertura: f('2026-10-01'),
  },
  ...(subtipo && { subtipo }),
  saldo: c(saldo),
});
/** Ef con 5,000 y la tarjeta T con la deuda inicial dada (positiva = deuda, OP-01). */
function base(deuda: number): Hechos {
  const vacio = Object.fromEntries(
    ['cuentas', 'tarjetas', 'prestamos', 'inversiones', 'asignaciones', 'transacciones']
      .concat(['efectos', 'lineas', 'condonaciones', 'metas', 'programadas', 'programada_lineas'])
      .concat(['ocurrencias_resueltas', 'conciliaciones', 'deudores'])
      .map((t) => [t, []]),
  );
  const grupo = (g: string, claveSistema: string | null) => ({
    ...{ id: id(g), nombre: g, orden: 1, archivado: false, claveSistema, revision: null },
  });
  const h = {
    ...vacio,
    vigencias_ciclo: [{ id: id('v'), diaInicio: 1, rigeDesde: null, revision: null }],
    grupos: [grupo('PT', 'pagos_tarjeta'), grupo('A', null)],
    categorias: [
      {
        ...{ id: id('SUPER'), grupoId: id('A'), nombre: 'Super', orden: 1, clase: 'normal' },
        ...{ tarjetaId: null, archivada: false, revision: null },
      },
    ],
  } as unknown as Hechos;
  return con(
    h,
    cuenta('Ef', 'efectivo', 5000),
    cuenta('T', 'tarjeta', deuda, {
      ...{ tipo: 'tarjeta', limiteCredito: c(5000), tasaAnualMillonesimas: null },
      ...{ diaCorte: 21, diaPago: 15, red: null, color: null },
    }),
  );
}
const estado = (
  corte: string,
  saldoFinal: number,
  movimientos: [string, number][],
): EstadoDeCuenta => ({
  fechaEstado: f(corte),
  saldoFinal: c(saldoFinal),
  movimientos: movimientos.map(([d, monto], indice) => ({ indice, fecha: f(d), monto: c(monto) })),
});
const ver = (h: Hechos, e: EstadoDeCuenta) => clasificarConciliacion(calcular(h, HOY), id('T'), e);
const terminar = (k: string, h: Hechos, e: EstadoDeCuenta) => ({
  ...{ operacion: 'OP-47', id: id(k), cuentaId: id('T'), estado: e },
  coincidencias: ver(h, e).coincidencias.map(({ transaccionId, movimientoIndice }) => ({
    transaccionId,
    movimientoIndice,
  })),
});
const ids = (xs: readonly { transaccionId: Uuid }[]) => xs.map((x) => x.transaccionId);

const DIC = estado('2026-12-21', -30, [
  ['2026-11-21', -10],
  ['2026-12-20', -20],
]);

describe('PRU-DOM-CONC-106: el estado de cuenta decide el corte', () => {
  it('PRU-DOM-CONC-106 [CB-18] una compra del día del corte que el estado no trae va al siguiente corte: no cuenta en la diferencia, ni ahora ni después de conciliarla en el estado que sí la trae', () => {
    const h = con(
      base(0),
      gasto('A', 10, '2026-11-21'), // el día del corte anterior, pero viene en este estado
      gasto('B', 20, '2026-12-20'),
      gasto('TARDE', 7, '2026-12-21'),
    );
    const r = ver(h, DIC);
    expect(ids(r.coincidencias)).toEqual(['A', 'B']);
    expect(ids(r.siguienteCorte)).toEqual(['TARDE']);
    expect(r).toMatchObject({ soloEnFinn: [], saldoFinn: c(-30), diferencia: c(0) });
    const k1 = con(h, terminar('K1', h, DIC));
    expect(k1.conciliaciones[0]?.diferenciaAceptada).toBe(c(0));
    const actual = (x: Hechos, i: number) =>
      diferenciaActual(calcular(x, HOY), x.conciliaciones[i] as Hechos['conciliaciones'][number]);
    expect(actual(k1, 0)).toBe(c(0));
    // En enero viene en el estado: coincide y las dos conciliaciones siguen en cero
    const ENE = estado('2027-01-21', -37, [['2026-12-22', -7]]);
    expect(ids(ver(k1, ENE).coincidencias)).toEqual(['TARDE']);
    const k2 = con(k1, terminar('K2', k1, ENE));
    expect([actual(k2, 0), actual(k2, 1)]).toEqual([c(0), c(0)]);
  });

  it('PRU-DOM-CONC-106 [CB-18] si el estado siguiente tampoco la trae, sobra de verdad y sale en solo en Finn', () => {
    const h = con(base(0), gasto('B', 20, '2026-12-20'), gasto('DOBLE', 20, '2026-12-20'));
    const dic = estado('2026-12-21', -20, [['2026-12-20', -20]]);
    expect(ids(ver(h, dic).siguienteCorte)).toEqual(['DOBLE']);
    const k1 = con(h, terminar('K1', h, dic));
    const r = ver(k1, estado('2027-01-21', -29, [['2026-12-22', -9]]));
    expect(ids(r.soloEnFinn)).toEqual(['DOBLE']);
    expect(r.corteAnterior).toEqual([]);
  });

  it('PRU-DOM-CONC-106 [CB-18] lo de antes del corte anterior, si ese corte no se concilió, se informa aparte y no como sobrante', () => {
    const h = con(
      base(0),
      gasto('VIEJA', 6.63, '2026-11-18'),
      gasto('A', 10, '2026-11-20'),
      gasto('SOBRA', 5, '2026-12-01'),
    );
    const r = ver(h, estado('2026-12-21', -16.63, [['2026-11-20', -10]]));
    expect(ids(r.corteAnterior)).toEqual(['VIEJA']);
    expect(ids(r.soloEnFinn)).toEqual(['SOBRA']);
    // Los $5.00 de diferencia los explica SOBRA: no queda nada de antes
    expect(r).toMatchObject({ diferencia: c(5), diferenciaPrevia: c(0) });
  });

  it('PRU-DOM-CONC-106 [CB-18] el pago de la tarjeta coincide aunque el banco lo aplique hasta 10 días después; ya conciliado, se reconoce y no se puede agregar otra vez', () => {
    const e = estado('2026-12-21', -10, [
      ['2026-11-22', 100],
      ['2026-12-01', -10],
    ]);
    const h = con(base(100), pago('P', 100, '2026-11-14'), gasto('A', 10, '2026-12-01'));
    expect(ids(ver(h, e).coincidencias)).toEqual(['P', 'A']);
    const k1 = con(h, terminar('K1', h, e));
    expect(k1.transacciones.find((t) => t.id === 'P')?.estadoBancario).toBe('conciliada');
    // Subir el mismo estado después de terminar: nada que agregar
    const r = ver(k1, e);
    expect(ids(r.yaRegistrados)).toEqual(['P', 'A']);
    expect(r).toMatchObject({ coincidencias: [], soloEnEstado: [], diferencia: c(0) });
    const otra = correr(k1, {
      ...{ operacion: 'OP-46', cuentaId: id('T'), estado: e, movimientoIndice: 0 },
      alta: {
        ids: { siguiente: () => id('z') },
        instante: INSTANTE,
        ...pago('P2', 100, '2026-11-22'),
      },
    });
    expect(otra.ok ? undefined : otra.rechazos[0]).toMatchObject({
      codigo: 'coincidencia_no_valida',
      datos: { transaccionId: 'P' },
    });
    // Una compra no tiene ese margen
    const lejos = con(base(0), gasto('L', 10, '2026-11-24'));
    expect(ver(lejos, estado('2026-12-21', -10, [['2026-12-01', -10]])).coincidencias).toEqual([]);
  });

  it('PRU-DOM-CONC-106 [CB-18, AV-21] caso real: el pago y la bonificación que ya están en el saldo no se proponen, lo que falta sí, y el ajuste deja la diferencia en cero', () => {
    const e = estado('2026-12-21', -934.58, [
      ['2026-11-22', 1376.22],
      ['2026-11-25', -918.45],
      ['2026-12-21', 24.65],
      ['2026-12-21', -16.13],
    ]);
    const compras = [gasto('C', 918.45, '2026-11-25'), gasto('I', 16.13, '2026-12-21')];
    // La cuenta se abrió con un saldo que ya descontaba el pago: Finn debe 925.59
    const abierta = con(base(0), ...compras, {
      ...{ operacion: 'OP-27', modalidad: 'entrada', id: id('X'), tarjetaId: id('T') },
      ...{ fecha: f('2026-11-01'), total: c(8.99) },
    });
    const r = ver(abierta, e);
    expect(r).toMatchObject({
      ...{ saldoFinn: c(-925.59), diferencia: c(-8.99), diferenciaPrevia: c(-8.99) },
      ...{ soloEnEstado: [0, 2], yaEnSaldo: [0, 2], soloEnFinn: [] },
    });
    const k1 = con(
      abierta,
      terminar('K1', abierta, e),
      gasto('AJ', 8.99, '2026-12-21', 'Ajuste de conciliación'),
    );
    const fila = k1.conciliaciones[0] as Hechos['conciliaciones'][number];
    expect(diferenciaActual(calcular(k1, HOY), fila)).toBe(c(0));
    // El ajuste no aparece como sobrante si se vuelve a subir el estado
    expect(ver(k1, e)).toMatchObject({ diferencia: c(0), soloEnFinn: [], siguienteCorte: [] });

    // En cambio, si el pago de verdad falta en Finn, se propone agregarlo
    const falta = ver(con(base(1376.22 + 24.65), ...compras), e);
    expect(falta).toMatchObject({ soloEnEstado: [0, 2], yaEnSaldo: [], diferenciaPrevia: c(0) });
  });

  it('PRU-DOM-CONC-107 [CB-18, AV-01] terminar con compras de un período cerrado no pide confirmar: marcar como conciliada no cambia montos ni fechas', () => {
    const h = con(base(0), gasto('A', 10, '2026-11-21'), gasto('B', 20, '2026-12-20'));
    const r = correr(h, terminar('K1', h, DIC));
    expect(r.ok && r.avisos.filter((a) => a.requiereConfirmacion)).toEqual([]);
    expect(r.ok && r.impacto.deltaLpa).toBe(c(0));
    // Cambiar un monto de ese período sí lo pide
    const g = correr(h, gasto('Z', 5, '2026-11-25'));
    expect(g.ok && g.avisos.some((a) => a.codigo === 'AV-01' && a.requiereConfirmacion)).toBe(true);
  });
});
