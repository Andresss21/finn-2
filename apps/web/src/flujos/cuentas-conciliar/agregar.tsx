'use client';
// «Agregar» de un movimiento «solo en el estado» (OP-46; 06 FT-43 CA-43.5): el alta que admite su signo, con la fecha y el monto
// del estado. La carga firmada la trae el formulario; aquí solo se arma la entrada (el servidor reclasifica y fija la fecha, 04 §9.1).
// No calcula montos (PF-3): el texto del monto es el del movimiento, sin signo.
import type { Centavos } from '@finn/dominio/valores';
import { useEffect, useRef, useState } from 'react';
import { AvisoEnLinea } from '../../componentes/base/aviso';
import { Boton } from '../../componentes/base/boton';
import { GrupoCampos } from '../../componentes/base/campo';
import { Seleccion } from '../../componentes/base/seleccion';
import { centavosATextoDecimal } from '../../formato';
import { useOperacion, type AccionEscritura } from '../../formularios/use-operacion';
import { conciliar as t } from '../../textos/conciliar';

/** Los tipos de alta que esta pantalla sabe armar con lo que trae el movimiento, en el orden en que se prefieren. */
export const ALTAS_SOPORTADAS = ['gasto', 'ingreso', 'entrada_tarjeta', 'pago_tarjeta'] as const;
export type TipoAlta = (typeof ALTAS_SOPORTADAS)[number];

/** El banco llama «pago recibido» al pago de la tarjeta; «bonificación pago…» es un reembolso, no un pago. */
const PARECE_PAGO = /^(?!.*bonific).*\bpago\b/i;

export interface MovimientoDelEstado {
  readonly indice: number;
  readonly fecha: string;
  readonly monto: Centavos;
  readonly descripcion: string;
}

export interface PropsAgregar {
  readonly agregar: AccionEscritura;
  readonly cuentaId: string;
  readonly carga: string;
  readonly movimiento: MovimientoDelEstado;
  readonly tipo: TipoAlta;
  /** Las cuentas de efectivo desde las que se paga la tarjeta, y la propuesta. */
  readonly origenes: readonly { readonly id: string; readonly nombre: string }[];
  readonly origenPropuesto: string;
  /** Se agregó: la conciliación se vuelve a clasificar. */
  readonly alAgregar: () => void;
  readonly categorias: readonly { readonly id: string; readonly nombre: string }[];
}

export function Agregar({
  agregar,
  cuentaId,
  carga,
  movimiento: m,
  tipo: propuesto,
  categorias,
  origenes,
  origenPropuesto,
  alAgregar,
}: PropsAgregar) {
  const operacion = useOperacion({ accion: agregar });
  const idAlta = useRef(crypto.randomUUID());
  const [categoriaId, setCategoriaId] = useState('');
  const [falta, setFalta] = useState(false);
  // El abono de una tarjeta es un pago desde una cuenta tuya o una entrada (bonificación, cashback)
  const abono = propuesto === 'entrada_tarjeta';
  const [esPago, setEsPago] = useState(PARECE_PAGO.test(m.descripcion));
  const [origenId, setOrigenId] = useState(origenPropuesto);
  const tipo: TipoAlta = abono && esPago ? 'pago_tarjeta' : propuesto;

  const avisado = useRef(false);
  useEffect(() => {
    if (operacion.estado !== 'listo' || avisado.current) return;
    avisado.current = true;
    alAgregar();
  }, [operacion.estado, alAgregar]);

  if (operacion.estado === 'listo')
    return <span className="font-semibold">{t.agregadoComo[tipo]}</span>;

  const enviar = () => {
    if ((tipo === 'gasto' && categoriaId === '') || (tipo === 'pago_tarjeta' && origenId === '')) {
      setFalta(true);
      return;
    }
    setFalta(false);
    const total = centavosATextoDecimal(m.monto).replace('-', '');
    const base = { id: idAlta.current, fecha: m.fecha, total };
    const alta =
      tipo === 'gasto'
        ? {
            operacion: 'OP-20',
            datos: {
              ...base,
              cuentaId,
              comercio: m.descripcion,
              lineas: [{ monto: total, destino: { categoriaId } }],
            },
          }
        : tipo === 'ingreso'
          ? { operacion: 'OP-21', datos: { ...base, cuentaId, comercio: m.descripcion } }
          : tipo === 'pago_tarjeta'
            ? {
                operacion: 'OP-23',
                datos: { ...base, origenId, tarjetaId: cuentaId, comercio: m.descripcion },
              }
            : {
                operacion: 'OP-27',
                datos: {
                  ...base,
                  modalidad: 'entrada',
                  tarjetaId: cuentaId,
                  comercio: m.descripcion,
                },
              };
    void operacion.enviar({ cuentaId, carga, movimientoIndice: m.indice, ...alta });
  };

  const fallo = operacion.estado === 'error' ? operacion.error : undefined;
  return (
    <div className="flex basis-full flex-col gap-2 pb-2">
      {/* [C-45] La categoría, una fila v3 con la lista propia o el segmentado (CAMPOS-V3 §6). */}
      {tipo === 'gasto' ? (
        <GrupoCampos>
          <Seleccion
            etiqueta={t.categoriaDe(m.descripcion)}
            opciones={categorias.map((c) => ({ valor: c.id, etiqueta: c.nombre }))}
            valor={categoriaId}
            alCambiar={(v) => {
              idAlta.current = crypto.randomUUID();
              setCategoriaId(v);
            }}
            {...(falta ? { error: t.elegirCategoria } : {})}
          />
        </GrupoCampos>
      ) : null}
      {abono ? (
        <GrupoCampos>
          <Seleccion
            etiqueta={t.queEs(m.descripcion)}
            opciones={[
              { valor: 'pago', etiqueta: t.esPago },
              { valor: 'entrada', etiqueta: t.esEntrada },
            ]}
            valor={esPago ? 'pago' : 'entrada'}
            alCambiar={(v) => {
              idAlta.current = crypto.randomUUID();
              setEsPago(v === 'pago');
            }}
          />
          {esPago ? (
            <Seleccion
              etiqueta={t.pagadoDesde}
              opciones={origenes.map((o) => ({ valor: o.id, etiqueta: o.nombre }))}
              valor={origenId}
              alCambiar={(v) => {
                idAlta.current = crypto.randomUUID();
                setOrigenId(v);
              }}
              {...(falta ? { error: t.elegirCuenta } : {})}
            />
          ) : null}
        </GrupoCampos>
      ) : null}
      {fallo === undefined ? null : (
        <AvisoEnLinea estado="problema" aparecioDespues>
          {fallo.mensaje}
        </AvisoEnLinea>
      )}
      {operacion.estado === 'confirmando' ? (
        <AvisoEnLinea
          estado="advertencia"
          aparecioDespues
          accion={
            <>
              <Boton onClick={() => void operacion.confirmar()}>{t.confirmarAgregar}</Boton>
              <Boton variante="secundaria" onClick={operacion.volverAEditar}>
                {t.cancelarAgregar}
              </Boton>
            </>
          }
        >
          {tipo === 'pago_tarjeta' ? t.confirmarPago : t.confirmarPeriodo}
        </AvisoEnLinea>
      ) : (
        <Boton
          variante="secundaria"
          enviando={operacion.estado === 'enviando'}
          textoEnviando={t.agregando}
          deshabilitado={!operacion.enLinea}
          onClick={enviar}
        >
          {t.agregar}
        </Boton>
      )}
    </div>
  );
}
