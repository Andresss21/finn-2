'use client';
// `/cuentas/[cuentaId]/cuota` (FT-54, OP-24; 05 §2.7): pagar la cuota de un préstamo o abonar a capital. El desglose propuesto se
// recalcula al cambiar la fecha si la persona no lo editó. No calcula montos (PF-3): el servidor decide la suma y los avisos;
// [CH-311] la única excepción es proponer el interés de una liquidación como el total escrito menos el capital.
// [C-45] El pago y el desglose son dos `GrupoCampos` (CAMPOS-V3 §2): «Pagar con» en segmentado o en la lista según cuántas
// cuentas hay (§6), la categoría con su disponible y los montos en fila con «$». Guardar sigue §5 y §11.
import type { ErrorFinn } from '@finn/aplicacion/errores';
import type { Centavos, FechaLocal } from '@finn/dominio/valores';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AvisoEnLinea } from '../../componentes/base/aviso';
import { ErrorDeFlujo } from '../../componentes/formularios/error-de-flujo';
import { Boton } from '../../componentes/base/boton';
import { GrupoCampos } from '../../componentes/base/campo';
import { Resultado } from '../../componentes/base/resultado';
import { Seleccion } from '../../componentes/base/seleccion';
import { ConfirmacionImpacto } from '../../componentes/formularios/confirmacion-impacto';
import { EntradaFecha } from '../../componentes/formularios/entrada-fecha';
import { EntradaMonto } from '../../componentes/formularios/entrada-monto';
import { PaginaFlujoDeRuta } from '../../componentes/navegacion/flujo-de-ruta';
import { useReemplazarBusqueda } from '../../componentes/navegacion/use-reemplazar-busqueda';
import { centavosATextoDecimal, formatearMonto, formatearMontoTexto } from '../../formato';
import { useGuardarV3 } from '../../formularios/guardar-v3';
import { useFormularioFinn } from '../../formularios/use-formulario-finn';
import { alcanza, faltaRepartir } from '../../formularios/normalizar-monto';
import { useOperacion, type AccionEscritura } from '../../formularios/use-operacion';
import { pagarCuotaPrestamo } from '../../servidor/acciones/transacciones';
import { cuentasCuota as t } from '../../textos/cuentas-cuota';
import { formularios } from '../../textos/formularios';
import {
  CAMPOS_PROPUESTOS,
  aEntradaDeAccion,
  contratoDe,
  valoresIniciales,
  type Campos,
  type Liquidacion,
  type Modalidad,
  type Propuesta,
} from './campos';

export interface PropsFormularioCuentasCuota {
  readonly modalidad: Modalidad;
  readonly prestamoId: string;
  readonly prestamoNombre: string;
  readonly hoy: FechaLocal;
  /** La fecha con que abre: la de `?fecha=` o `hoy`. */
  readonly fecha: string;
  readonly origenes: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly tarjeta: boolean;
  }[];
  readonly categorias: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly grupo: string;
    readonly disponible: Centavos;
  }[];
  readonly capitalPendiente: Centavos;
  readonly cuotaPactada: string;
  readonly tieneModelo: boolean;
  readonly propuesta: Propuesta | undefined;
  /** [CH-310] En un abono con modelo: lo que se debe para liquidar a la fecha del formulario. */
  readonly liquidacion?: Liquidacion | undefined;
  readonly categoriaPropuesta: string | undefined;
}

interface Previsualizacion {
  readonly impacto?: { readonly deltaLpa: Centavos } | null;
  readonly avisos?: readonly { readonly codigo: string }[];
}

/** Un rechazo que ya se muestra en su campo no se repite como aviso. */
const enSuCampo = (e: ErrorFinn): boolean => Object.values(e.campos ?? {}).includes(e.mensaje);

export function FormularioCuentasCuota(props: PropsFormularioCuentasCuota) {
  const { modalidad, prestamoId, prestamoNombre, hoy, origenes, categorias, propuesta } = props;
  const esCuota = modalidad === 'cuota';
  const titulo = esCuota ? t.tituloCuota : t.tituloAbono;
  const rutaPadre = `/cuentas/${prestamoId}`;
  const reemplazarBusqueda = useReemplazarBusqueda();
  // [CH-310] Un abono que alcanza el capital pendiente liquida: se registra como cuota con el interés al día.
  const liquidarRef = useRef(false);
  const enviar: AccionEscritura = (payload) =>
    pagarCuotaPrestamo(
      aEntradaDeAccion(liquidarRef.current ? 'cuota' : modalidad, prestamoId, payload),
    );
  const operacion = useOperacion({ accion: enviar, creacion: true });
  const [inicial] = useState(() =>
    valoresIniciales(
      props.fecha,
      props.categoriaPropuesta,
      propuesta,
      props.cuotaPactada,
      modalidad,
    ),
  );
  const contrato = useMemo(() => contratoDe(modalidad), [modalidad]);
  const formulario = useFormularioFinn<Campos>({ contrato, valoresIniciales: inicial, operacion });
  const { setValue, formState } = formulario;
  const c = formulario.watch();

  // Lo que la persona ya escribió no se pisa con una propuesta nueva (05 §2.7).
  const editados = useRef(new Set<keyof Campos>());
  useEffect(() => {
    if (propuesta === undefined) return;
    for (const n of CAMPOS_PROPUESTOS)
      if (!editados.current.has(n)) setValue(n, propuesta[n], { shouldDirty: false });
  }, [propuesta, setValue]);

  const { liquidacion } = props;
  const liquidar =
    !esCuota && liquidacion !== undefined && alcanza(c.total, props.capitalPendiente);
  liquidarRef.current = liquidar;
  // [CH-311] Al llegar al capital, el total escrito se queda (el banco manda): se proponen capital = el pendiente, interés = el
  // resto si no es negativo y seguro 0, salvo lo que la persona ya corrigió. La `liquidacion` del servidor es solo referencia.
  const { total, capital: capitalEscrito } = c;
  useEffect(() => {
    if (!liquidar) return;
    const ed = editados.current;
    const capital = ed.has('capital') ? capitalEscrito : liquidacion.capital;
    if (!ed.has('capital')) setValue('capital', capital, { shouldDirty: true });
    if (!ed.has('seguro')) setValue('seguro', liquidacion.seguro, { shouldDirty: true });
    const resto = faltaRepartir(total, [capital]);
    if (!ed.has('interes') && resto !== undefined && resto >= 0)
      setValue('interes', centavosATextoDecimal(resto), { shouldDirty: true });
  }, [liquidar, liquidacion, total, capitalEscrito, setValue]);
  const usarLiquidacion = () => {
    if (liquidacion === undefined) return;
    for (const n of CAMPOS_PROPUESTOS) {
      editados.current.delete(n);
      setValue(n, liquidacion[n], { shouldDirty: true, shouldValidate: formState.isSubmitted });
    }
  };

  const poner = (n: keyof Campos) => (valor: string) => {
    if ((CAMPOS_PROPUESTOS as readonly string[]).includes(n)) editados.current.add(n);
    setValue(n, valor as never, { shouldDirty: true, shouldValidate: formState.isSubmitted });
  };
  const cambiarFecha = (fecha: string) => {
    setValue('fecha', fecha, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    // [CH-310] el abono también relee: la liquidación es a la fecha elegida
    if (props.tieneModelo) reemplazarBusqueda({ modalidad, fecha });
  };
  const error = (n: keyof Campos): string | undefined => formState.errors[n]?.message;
  const conError = (n: keyof Campos): { error?: string } => {
    const mensaje = error(n);
    return mensaje === undefined ? {} : { error: mensaje };
  };

  const guardar = useGuardarV3({
    contrato,
    campos: c,
    intentos: formState.submitCount,
    motivoSinEnvio: operacion.motivoSinEnvio,
  });
  const { estado, error: fallo, exito } = operacion;
  const vista = (operacion.previsualizacion ?? {}) as Previsualizacion;

  if (estado === 'listo' && exito !== undefined) {
    const monto = formatearMontoTexto(c.total);
    return (
      <PaginaFlujoDeRuta
        titulo={esCuota ? t.listoCuota : liquidar ? t.listoLiquidacion : t.listoAbono}
        rutaPadre={rutaPadre}
      >
        <div className="flex flex-col gap-4">
          <Resultado
            texto={(esCuota || liquidar ? t.cuotaGuardada : t.abonoGuardado)(monto, prestamoNombre)}
          />
          {exito.avisos.map((a) => (
            <AvisoEnLinea key={a.codigo} estado="informacion" aparecioDespues>
              {t.avisos[a.codigo] ?? a.mensaje}
            </AvisoEnLinea>
          ))}
        </div>
      </PaginaFlujoDeRuta>
    );
  }

  return (
    <PaginaFlujoDeRuta titulo={titulo} rutaPadre={rutaPadre}>
      {estado === 'confirmando' ? (
        <ConfirmacionImpacto
          titulo={t.revisar}
          {...(operacion.impactoCambio ? { nota: formularios.impactoCambio } : {})}
          impacto={
            vista.impacto
              ? [
                  t.impactoLpa(
                    `${vista.impacto.deltaLpa > 0 ? '+' : ''}${formatearMonto(vista.impacto.deltaLpa)}`,
                  ),
                ]
              : []
          }
          avisos={(vista.avisos ?? []).map((a) => t.avisos[a.codigo] ?? a.codigo)}
          textoConfirmar={t.confirmar}
          textoVolver={t.volverAEditar}
          enviando={false}
          alConfirmar={() => void operacion.confirmar()}
          alVolver={operacion.volverAEditar}
        />
      ) : (
        <form
          ref={guardar.forma}
          onSubmit={(e) => void formulario.enviar(e)}
          noValidate
          className="flex flex-col gap-5"
        >
          <p>{t.capitalPendiente(formatearMonto(props.capitalPendiente))}</p>
          <GrupoCampos>
            <Seleccion
              etiqueta={t.origen}
              opciones={origenes.map((x) => ({
                valor: x.id,
                etiqueta: x.nombre,
                descripcion: x.tarjeta ? t.tarjeta : t.efectivo,
              }))}
              valor={c.origenId}
              alCambiar={poner('origenId')}
              {...conError('origenId')}
            />
            <EntradaFecha
              nombre="fecha"
              etiqueta={t.fecha}
              valor={c.fecha as FechaLocal}
              alCambiar={cambiarFecha}
              maxima={hoy}
              hoy={hoy}
              error={error('fecha')}
              requerido
            />
            <Seleccion
              etiqueta={t.categoria}
              opciones={categorias.map((x) => ({
                valor: x.id,
                etiqueta: x.nombre,
                descripcion: t.disponibleDe(x.grupo, formatearMonto(x.disponible)),
              }))}
              valor={c.categoriaId}
              alCambiar={poner('categoriaId')}
              {...conError('categoriaId')}
            />
            <EntradaMonto
              nombre="total"
              etiqueta={t.total}
              valor={c.total}
              alCambiar={poner('total')}
              error={error('total')}
              requerido
            />
          </GrupoCampos>
          {esCuota || liquidar ? (
            <>
              <p>
                {liquidar
                  ? t.liquidarNota(
                      formatearMontoTexto(liquidacion.total),
                      formatearMontoTexto(liquidacion.interes),
                    )
                  : propuesta !== undefined
                    ? t.propuestaCuota(String(propuesta.numeroCuota))
                    : props.tieneModelo
                      ? t.sinPropuesta
                      : t.sinModelo}
              </p>
              {liquidar ? (
                <Boton variante="secundaria" onClick={usarLiquidacion}>
                  {t.usarLiquidacion(formatearMontoTexto(liquidacion.total))}
                </Boton>
              ) : null}
              <GrupoCampos>
                {(['capital', 'interes', 'seguro'] as const).map((n) => (
                  <EntradaMonto
                    key={n}
                    nombre={n}
                    etiqueta={t[n]}
                    valor={c[n]}
                    alCambiar={poner(n)}
                    error={error(n)}
                    requerido
                  />
                ))}
              </GrupoCampos>
            </>
          ) : (
            <p>{t.abonoNota(formatearMontoTexto('0'))}</p>
          )}
          {estado === 'error' && fallo !== undefined && !enSuCampo(fallo) ? (
            <ErrorDeFlujo
              tipo="largo"
              error={fallo}
              alReintentar={() => void operacion.reintentar()}
            />
          ) : null}
          <Boton
            tipo="submit"
            enviando={estado === 'enviando'}
            textoEnviando={t.guardando}
            deshabilitado={!operacion.enLinea}
            className="w-full"
            {...guardar.boton}
          >
            {esCuota ? t.guardarCuota : liquidar ? t.guardarLiquidacion : t.guardarAbono}
          </Boton>
        </form>
      )}
    </PaginaFlujoDeRuta>
  );
}
