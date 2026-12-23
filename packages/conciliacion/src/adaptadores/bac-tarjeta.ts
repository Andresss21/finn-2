import { Centavos } from '@finn/dominio/valores';
import { ErrorFormato, type Adaptador, type EstadoNormalizado } from '../tipos';
import { buscar, conReferencia, exigirColumnas, fecha, importe, normalizar } from './comun';

const celda = (f: string[] | undefined, i: number): string => (f?.[i] ?? '').trim();
const esEncabezado = (f: string[]): boolean => celda(f, 0) === 'Date';

// ─── Formato real del BAC (muestras de TU-13, pruebas/muestras/bac_tarjeta-*.csv) ──────────
//   Pro000000000000duct, Name, Date, Minimum payment/due date, ...
//   <tarjeta>, <nombre>, DD/MM/AAAA (corte), ...
//   Date, , Local, Dollars
//   , Previous balance, 0.00, <saldo anterior>
//   DD/MM/AAAA, <descripción>, <local>, <dólares>      (cargo positivo, pago negativo)
//   , BONIFICACION PAGO SALDO DOLARES, 0.00, -24.65     (sin fecha: se fecha al corte)
//   CURRENT Interest MONTH/LOCAL, CURRENT Interest MONTH/DOLLARS, Balance at cut-off /Local, Balance at cut-off /Dollars
//   0.00, <interés>, 0.00, <saldo al corte>
// El interés del mes solo viene en el pie; se agrega como movimiento al corte para que cuadre el saldo.
const esEncabezadoReal = (f: string[]): boolean => esEncabezado(f) && celda(f, 3) === 'Dollars';
const OMITIR = new Set(['Previous balance']);
export const DESCRIPCION_INTERES = 'INTERESES DEL PERIODO';

function extraerReal(filas: string[][], inicio: number): EstadoNormalizado {
  const iProducto = filas.findIndex((f) => celda(f, 0) === 'Pro000000000000duct');
  if (iProducto < 0 || iProducto >= inicio)
    throw new ErrorFormato(1, 'falta la fila "Pro000000000000duct"');
  const colCorte = (filas[iProducto] ?? []).findIndex((c) => c.trim() === 'Date');
  if (colCorte < 0) throw new ErrorFormato(iProducto + 1, 'falta la columna "Date" del corte');
  const fechaEstado = fecha(celda(filas[iProducto + 1], colCorte), iProducto + 2);

  const iPie = filas.findIndex((f, k) => k > inicio && /^CURRENT Interest/i.test(celda(f, 0)));
  if (iPie < 0) throw new ErrorFormato(filas.length, 'falta el pie "CURRENT Interest"');
  const pie = filas[iPie + 1];
  if (pie === undefined || pie.length < 4)
    throw new ErrorFormato(iPie + 2, 'falta el saldo al corte');
  const interes = importe(celda(pie, 1), iPie + 2);
  const saldoCorte = importe(celda(pie, 3), iPie + 2);

  const movimientos: EstadoNormalizado['movimientos'] = [];
  for (let i = inicio + 1; i < iPie; i++) {
    const f = filas[i] ?? [];
    const nFila = i + 1;
    if (f.length < 4) throw new ErrorFormato(nFila, 'faltan columnas');
    const descripcion = normalizar(celda(f, 1));
    if (OMITIR.has(descripcion)) continue;
    const dolares = importe(celda(f, 3), nFila);
    if (Number(dolares) === 0) continue; // avisos, millas, número de tarjeta
    const textoFecha = celda(f, 0);
    movimientos.push({
      indice: movimientos.length,
      fecha: textoFecha === '' ? fechaEstado : fecha(textoFecha, nFila),
      // Cargo positivo en el archivo = efecto negativo en la tarjeta (04 §9.4).
      monto: Centavos.negar(dolares),
      descripcion,
    });
  }
  if (Number(interes) !== 0)
    movimientos.push({
      indice: movimientos.length,
      fecha: fechaEstado,
      monto: Centavos.negar(interes),
      descripcion: DESCRIPCION_INTERES,
    });

  return {
    formato: 'bac_tarjeta',
    fechaEstado,
    saldoFinal: Centavos.negar(saldoCorte),
    movimientos,
  };
}

// ─── Formato sintético de TA-182 (⚠ S6-1) ──────────────────────────────────────────────
// Se conserva porque lo usan las pruebas, la E2E y la auditoría:
//   Pro000000000000duct,<producto> / Fecha de corte,DD/MM/AAAA / Saldo final,<deuda>
//   Date,Description,Reference,Amount
const COLUMNAS = ['Date', 'Description', 'Reference', 'Amount'];

function extraerSintetico(filas: string[][], inicio: number): EstadoNormalizado {
  exigirColumnas(filas, inicio, COLUMNAS);
  const corte = buscar(filas, 'Fecha de corte', inicio);
  const saldo = buscar(filas, 'Saldo final', inicio);

  const movimientos: EstadoNormalizado['movimientos'] = [];
  for (let i = inicio + 1; i < filas.length; i++) {
    const f = filas[i] ?? [];
    const nFila = i + 1;
    if (f.length < COLUMNAS.length) throw new ErrorFormato(nFila, 'faltan columnas');
    movimientos.push(
      conReferencia(
        {
          indice: movimientos.length,
          fecha: fecha(f[0] ?? '', nFila),
          monto: Centavos.negar(importe(f[3] ?? '', nFila)),
          descripcion: normalizar(f[1] ?? ''),
        },
        f[2],
      ),
    );
  }
  return {
    formato: 'bac_tarjeta',
    fechaEstado: fecha(corte.valor, corte.fila),
    saldoFinal: Centavos.negar(importe(saldo.valor, saldo.fila)),
    movimientos,
  };
}

export const bacTarjeta: Adaptador = {
  id: 'bac_tarjeta',
  tipoCuenta: 'tarjeta',
  detectar: (texto, filas) => texto.includes('Pro000000000000duct') || filas.some(esEncabezado),
  extraer(filas) {
    const inicio = filas.findIndex(esEncabezado);
    if (inicio < 0) throw new ErrorFormato(1, 'falta la sección "Date,"');
    return esEncabezadoReal(filas[inicio] ?? [])
      ? extraerReal(filas, inicio)
      : extraerSintetico(filas, inicio);
  },
};
