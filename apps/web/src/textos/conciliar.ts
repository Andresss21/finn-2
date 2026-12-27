// Textos de `/cuentas/[cuentaId]/conciliar` (FT-43; 06 FT-43; 05 §12). Voseo (05 §12.2). Los rechazos de OP-45 y OP-47
// (`formato_no_reconocido`, `archivo_pdf`, `firma_vencida`, `coincidencia_no_valida`…) llegan con su mensaje desde el servidor
// (04 §7.7): aquí no se traducen. La clasificación, los saldos y la diferencia los dice el servidor (PF-3).
export const conciliar = {
  titulo: 'Conciliar',
  cuenta: (nombre: string) => `Cuenta: ${nombre}`,
  subirTitulo: 'Subí el estado de cuenta',
  subirAyuda: 'Archivo CSV que descargás del portal del banco.',
  archivo: 'Archivo CSV',
  elegirArchivo: 'Elegir archivo',
  elegirOtro: 'Elegir otro archivo',
  falta: 'Subí el archivo CSV.',
  tamano: (kb: number) => `${kb} KB`,
  revisar: 'Revisar',
  leyendo: 'Leyendo el archivo…',
  // CTA-09: lo que trae el archivo (CH-201 c), solo lectura.
  fechaCorte: 'Fecha de corte',
  saldoFinalEstado: 'Saldo final del estado',
  saldoEstado: (fecha: string, monto: string) => `Saldo del estado (${fecha}): ${monto}`,
  saldoFinn: (fecha: string, monto: string) => `Saldo de Finn (${fecha}): ${monto}`,
  diferencia: (monto: string) => `Diferencia: ${monto}`,
  coinciden: (n: number) => `Coinciden · ${n}`,
  coincidenAyuda: 'Marcá las que querés dejar conciliadas.',
  soloEnEstado: (n: number) => `Solo en el estado · ${n}`,
  soloEnEstadoNota: 'Finn no crea nada por su cuenta: estos movimientos no están en tu cuenta.',
  cuadra: 'Con esto, tu saldo en Finn es el del banco.',
  diferenciaPrevia: (monto: string) =>
    `${monto} viene de antes de este estado. Al terminar podés registrarlo como un ajuste.`,
  yaEnSaldo: (n: number) => `Ya están en tu saldo · ${n}`,
  yaEnSaldoNota:
    'Si los agregás, tu saldo se aleja del que dice el banco. No tenés que hacer nada.',
  agregarIgual: 'Agregar igual',
  yaRegistrados: (n: number) => `Ya conciliados antes · ${n}`,
  siguienteCorte: (n: number) => `Van al siguiente corte · ${n}`,
  siguienteCorteNota:
    'Compras de los últimos días que el banco no incluyó en este estado. No cuentan en la diferencia.',
  corteAnterior: (n: number) => `Del corte anterior · ${n}`,
  corteAnteriorNota: 'Son de antes de este estado. No las borres si son compras tuyas.',
  actualizando: 'Actualizando…',
  soloEnFinn: (n: number) => `Solo en Finn · ${n}`,
  soloEnFinnEtiqueta: 'solo en Finn',
  estadoBancario: { pendiente: 'pendiente', confirmada: 'confirmada', conciliada: 'conciliada' },
  editar: 'Editar',
  eliminar: 'Eliminar',
  agregar: 'Agregar',
  agregando: 'Agregando…',
  categoriaDe: (descripcion: string) => `Categoría de ${descripcion}`,
  elegirCategoria: 'Elegí una categoría.',
  agregadoComo: {
    gasto: 'Agregado como gasto',
    ingreso: 'Agregado como ingreso',
    entrada_tarjeta: 'Agregado como entrada a la tarjeta',
    pago_tarjeta: 'Agregado como pago de la tarjeta',
  },
  queEs: (descripcion: string) => `Qué es ${descripcion}`,
  esPago: 'Pago de la tarjeta',
  esEntrada: 'Bonificación o cashback',
  pagadoDesde: 'Pagado desde',
  elegirCuenta: 'Elegí la cuenta.',
  confirmarPago:
    'Este pago supera lo que tenés reservado para la tarjeta o cae en un período cerrado.',
  confirmarPeriodo: 'Este movimiento cae en un período cerrado y cambia sus números.',
  confirmarAgregar: 'Agregar igual',
  cancelarAgregar: 'Cancelar',
  nota: 'Si al terminar queda diferencia, vas a ver la propuesta de un “Ajuste de conciliación”.',
  terminar: 'Terminar',
  terminando: 'Terminando…',
  tituloListo: 'Conciliación terminada',
  guardado: (cuenta: string, fecha: string, n: number) =>
    `Conciliación guardada: ${cuenta}, al ${fecha}. ${
      n === 1 ? 'Se concilió 1 transacción.' : `Se conciliaron ${n} transacciones.`
    }`,
  sinDiferencia: 'El estado de cuenta y Finn coinciden.',
  pendientesTitulo: 'Todavía solo en Finn',
  verCuenta: 'Ver la cuenta',
  ajusteIngreso: (monto: string) =>
    `Tu banco muestra ${monto} más. Podés registrar un ingreso de ${monto} como ajuste.`,
  ajusteEntrada: (monto: string) =>
    `Tu banco muestra ${monto} menos de deuda. Podés registrar una entrada a la tarjeta de ${monto} como ajuste.`,
  ajusteGasto: (monto: string) =>
    `Tu banco muestra ${monto} menos. Podés registrar un gasto de ${monto} como ajuste.`,
  crearAjuste: 'Crear el ajuste',
  confirmarTerminar: 'Terminar igual',
  confirmarTerminarNota: 'Al terminar cambian los números de un período cerrado.',
  vencida: 'Volvé a subir el archivo: si es el mismo, se restauran tus marcas.',
} as const;
