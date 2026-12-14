'use client';
// [CH-271] Selección v3 (C-45, CAMPOS-V3 §6): dentro de `GrupoCampos`, `Seleccion` y `SeleccionNativa` son una fila con un
// disparador y una lista propia en todos los navegadores, nunca el `<select>` del sistema. Patrón *listbox* de ARIA: el foco
// pasa a la lista, que marca la activa con `aria-activedescendant`, y vuelve al disparador al cerrar. Con 2 o 3 opciones,
// segmentado, salvo `soloLista` (filas de categoría de C-49 §2, CH-280). [CH-284] Con una sola, la lista y sin preelegir: un
// segmentado de un elemento parece un botón y no deja ver si está elegido.
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Campo, MensajeError } from './campo';
import { Icono } from './icono';
import { SelectorSegmentado } from './selector-segmentado';

export interface OpcionFila {
  readonly valor: string;
  readonly etiqueta: string;
  /** Línea secundaria («Disponible $62.85»). */
  readonly detalle?: string | undefined;
  /** El detalle es un negativo: va en `--problema-texto`. Lo dice quien arma las opciones (PF-3). */
  readonly negativo?: boolean | undefined;
  /** Las opciones con el mismo grupo van juntas, bajo su rótulo. */
  readonly grupo?: string | undefined;
  /** [CH-277] No se puede elegir: el porqué va en lugar del detalle («Ya está en otra fila», C-49 §2). */
  readonly deshabilitada?: string | undefined;
}

export interface PropsSeleccionFila {
  readonly etiqueta: string;
  readonly opciones: readonly OpcionFila[];
  readonly valor: string;
  readonly alCambiar: (valor: string) => void;
  /** Lo que dice la fila sin nada elegido, en terciario. */
  readonly marcador?: string | undefined;
  readonly descripcion?: string | undefined;
  readonly error?: string | undefined;
  readonly deshabilitada?: boolean | undefined;
  /** Con nombre, el valor viaja en el formulario. */
  readonly nombre?: string | undefined;
  /** [CH-277] Filas de reparto (C-49 §2): rótulo solo para lectores, la lista abierta al aparecer y el monto a la derecha. */
  readonly etiquetaOculta?: boolean | undefined;
  readonly abiertaAlMontar?: boolean | undefined;
  readonly derecha?: ReactNode;
  /** Siempre la lista, aunque haya 3 opciones o menos: las filas de categoría de C-49 §2 son lista, monto y ×, nunca segmentado. */
  readonly soloLista?: boolean | undefined;
  /** [CH-300] La lista abierta va debajo de la fila, dentro de la hoja, en lugar de flotar sobre lo que sigue («Otra categoría…»). */
  readonly enLinea?: boolean | undefined;
}

const MINIMO_SEGMENTADO = 2;
const MAXIMO_SEGMENTADO = 3;

/** Sin tildes ni mayúsculas, para saltar con letras. */
const llano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function SeleccionFila(props: PropsSeleccionFila) {
  const n = props.opciones.length;
  if (props.soloLista !== true && n >= MINIMO_SEGMENTADO && n <= MAXIMO_SEGMENTADO)
    return <SegmentadoFila {...props} />;
  return <ListaFila {...props} />;
}

/** CAMPOS-V3 §6, pocas opciones: todas a la vista como segmentado, en su fila. */
function SegmentadoFila({
  etiqueta,
  opciones,
  valor,
  alCambiar,
  descripcion,
  error,
  nombre,
}: PropsSeleccionFila) {
  return (
    <div className="campo-fila" {...(error === undefined ? {} : { 'data-error': '' })}>
      {/* [C-45] Con nombre, el valor viaja en el formulario, como en la lista (los filtros GET de Actividad). */}
      {nombre === undefined ? null : <input type="hidden" name={nombre} value={valor} />}
      <span aria-hidden="true" className="campo-rotulo">
        {etiqueta}
      </span>
      <SelectorSegmentado
        etiqueta={etiqueta}
        opciones={opciones}
        valor={valor}
        alCambiar={alCambiar}
        llena
      />
      {descripcion === undefined ? null : <p className="campo-ayuda">{descripcion}</p>}
      {error === undefined ? null : (
        <div className="campo-error">
          <MensajeError>{error}</MensajeError>
        </div>
      )}
    </div>
  );
}

function ListaFila({
  etiqueta,
  opciones,
  valor,
  alCambiar,
  marcador,
  descripcion,
  error,
  deshabilitada = false,
  nombre,
  etiquetaOculta = false,
  abiertaAlMontar = false,
  derecha,
  enLinea = false,
}: PropsSeleccionFila) {
  const id = useId();
  const disparador = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [abierta, setAbierta] = useState(abiertaAlMontar);
  const [activa, setActiva] = useState(0);
  // El orden de la lista es el de los grupos: el teclado recorre lo que se ve.
  const grupos = [...new Set(opciones.map((o) => o.grupo))];
  const orden = grupos.flatMap((g) => opciones.filter((o) => o.grupo === g));
  const elegida = orden.find((o) => o.valor === valor);
  const idOpcion = (k: number) => `${id}-o${String(k)}`;

  // [CH-300] Solo al abrir y al mover la activa: con cada render, el desplazamiento con el dedo volvía a la activa.
  useEffect(() => {
    if (!abierta) return;
    panel.current?.focus({ preventScroll: true });
    document.getElementById(`${id}-o${String(activa)}`)?.scrollIntoView({ block: 'nearest' });
  }, [abierta, activa, id]);

  const abrir = () => {
    setActiva(Math.max(0, orden.indexOf(elegida as OpcionFila)));
    setAbierta(true);
  };
  const cerrar = () => {
    setAbierta(false);
    disparador.current?.focus();
  };
  const elegir = (o: OpcionFila | undefined) => {
    if (o?.deshabilitada !== undefined) return;
    if (o !== undefined && o.valor !== valor) alCambiar(o.valor);
    cerrar();
  };
  const alTeclear = (e: KeyboardEvent<HTMLDivElement>) => {
    const ultima = orden.length - 1;
    const destino: Record<string, number> = {
      ArrowDown: Math.min(activa + 1, ultima),
      ArrowUp: Math.max(activa - 1, 0),
      Home: 0,
      End: ultima,
    };
    if (e.key in destino) setActiva(destino[e.key] as number);
    else if (e.key === 'Enter') elegir(orden[activa]);
    else if (e.key === 'Escape') cerrar();
    else if (e.key === 'Tab') setAbierta(false);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // La siguiente opción que empieza con esa letra, dando la vuelta.
      const letra = llano(e.key);
      const siguiente = [...orden.keys()]
        .map((k) => (activa + 1 + k) % orden.length)
        .find((k) => llano(orden[k]?.etiqueta ?? '').startsWith(letra));
      if (siguiente !== undefined) setActiva(siguiente);
    } else return;
    if (e.key !== 'Tab') e.preventDefault();
  };

  return (
    <Campo
      etiqueta={etiqueta}
      requerido
      etiquetaOculta={etiquetaOculta}
      deshabilitado={deshabilitada}
      {...(descripcion === undefined ? {} : { descripcion })}
      {...(error === undefined ? {} : { error })}
    >
      {(control) => (
        <div
          className="contents"
          onBlur={(e) => {
            // Un clic afuera cierra sin cambiar ni mover el foco.
            if (!e.currentTarget.contains(e.relatedTarget)) setAbierta(false);
          }}
        >
          <Envoltura derecha={derecha}>
            <button
              ref={disparador}
              type="button"
              id={control.id}
              aria-describedby={
                [control['aria-describedby'], elegida?.detalle === undefined ? '' : `${id}-d`]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              aria-haspopup="listbox"
              aria-expanded={abierta}
              aria-labelledby={`${control.id}-l ${id}-v`}
              disabled={deshabilitada}
              className="campo-disparador"
              onClick={() => {
                if (abierta) setAbierta(false);
                else abrir();
              }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                e.preventDefault();
                abrir();
              }}
            >
              <span
                id={`${id}-v`}
                className={
                  elegida === undefined
                    ? 'campo-disparador-texto campo-marcador'
                    : 'campo-disparador-texto'
                }
              >
                {elegida?.etiqueta ?? marcador}
              </span>
              <Icono
                nombre="chevD"
                tamano={18}
                className={abierta ? 'shrink-0 rotate-180' : 'shrink-0'}
              />
            </button>
            {/* La línea secundaria va debajo del valor, fuera del botón (la referencia): describe, no nombra. */}
            {elegida?.detalle === undefined ? null : (
              <span
                id={`${id}-d`}
                className="campo-detalle"
                {...(elegida.negativo === true ? { 'data-negativo': '' } : {})}
              >
                {elegida.detalle}
              </span>
            )}
          </Envoltura>
          {nombre === undefined ? null : <input type="hidden" name={nombre} value={valor} />}
          {abierta ? (
            <div
              ref={panel}
              role="listbox"
              tabIndex={-1}
              aria-labelledby={`${control.id}-l`}
              aria-activedescendant={idOpcion(activa)}
              className="campo-panel"
              {...(enLinea ? { 'data-en-linea': '' } : {})}
              onKeyDown={alTeclear}
            >
              {grupos.map((g, i) => {
                const filas = orden.map((o, k) =>
                  o.grupo !== g ? null : (
                    <div
                      key={o.valor}
                      id={idOpcion(k)}
                      role="option"
                      aria-selected={o === elegida}
                      {...(o.deshabilitada === undefined ? {} : { 'aria-disabled': true })}
                      {...(k === activa ? { 'data-activa': '' } : {})}
                      // Las teclas las maneja la lista; el puntero elige con mousedown, que deja el foco en ella.
                      tabIndex={-1}
                      className="campo-opcion"
                      onPointerMove={(e) => {
                        // [CH-300] Con el dedo el movimiento es desplazar la lista, no marcar una opción.
                        if (e.pointerType === 'mouse') setActiva(k);
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        elegir(o);
                      }}
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="campo-opcion-nombre">{o.etiqueta}</span>
                        {(o.deshabilitada ?? o.detalle) === undefined ? null : (
                          <span
                            className="campo-detalle"
                            {...(o.negativo === true && o.deshabilitada === undefined
                              ? { 'data-negativo': '' }
                              : {})}
                          >
                            {o.deshabilitada ?? o.detalle}
                          </span>
                        )}
                      </span>
                      {o === elegida ? <Icono nombre="check" tamano={18} /> : null}
                    </div>
                  ),
                );
                return g === undefined ? (
                  <Fragment key="sin-grupo">{filas}</Fragment>
                ) : (
                  <div key={g} role="group" aria-labelledby={`${id}-g${String(i)}`}>
                    <div
                      id={`${id}-g${String(i)}`}
                      role="presentation"
                      className="campo-panel-grupo"
                    >
                      {g}
                    </div>
                    {filas}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </Campo>
  );
}

/** [CH-277] Con algo a la derecha (el monto de una fila de reparto), el disparador y su detalle van en una columna a su lado. */
function Envoltura({
  derecha,
  children,
}: {
  readonly derecha: ReactNode;
  readonly children: ReactNode;
}) {
  if (derecha === undefined) return <>{children}</>;
  return (
    <div className="reparto-linea">
      <div className="reparto-eleccion">{children}</div>
      {derecha}
    </div>
  );
}
