'use client';
// `/cuentas/[cuentaId]/conciliar` (FT-43, OP-45 y OP-47; 06 FT-43; 05 §2.7, §4.11): subir el CSV, ver la clasificación que dice el
// servidor, marcar las coincidencias y terminar. La carga firmada vive solo en el estado del componente; el borrador (en el
// `sessionStorage` de la pestaña, se borra al terminar y al salir) guarda el archivo, su huella SHA-256 y lo que se desmarcó: al
// volver de editar una transacción, o después de agregar un movimiento, el archivo se clasifica otra vez solo. No calcula montos (PF-3).
// «Agregar» desde el estado (OP-46) lo arma `agregar.tsx`.
// [C-45] Las coincidencias son casillas en fila dentro de un `GrupoCampos` (CAMPOS-V3 §8); «Revisar» sin archivo se ve apagado,
// sigue tocable y lleva el foco a «Elegir archivo» (§5 y §11). Los enlaces van sin subrayado (C-33).
import type { SalidaOp45 } from '@finn/aplicacion/operaciones/conciliacion';
import type { Centavos } from '@finn/dominio/valores';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AvisoEnLinea } from '../../componentes/base/aviso';
import { ErrorDeFlujo } from '../../componentes/formularios/error-de-flujo';
import { Boton } from '../../componentes/base/boton';
import { GrupoCampos } from '../../componentes/base/campo';
import { Casilla } from '../../componentes/base/controles-fila';
import { Icono } from '../../componentes/base/icono';
import { Resultado } from '../../componentes/base/resultado';
import { Monto } from '../../componentes/dominio/monto';
import { EnlaceFinn } from '../../componentes/navegacion/enlace-finn';
import { PaginaFlujoDeRuta } from '../../componentes/navegacion/flujo-de-ruta';
import { almacen } from '../../cliente/almacen';
import { centavosATextoDecimal, formatearFecha, formatearMonto } from '../../formato';
import { claveDeBorrador } from '../../formularios/use-borrador';
import { useOperacion, type AccionEscritura } from '../../formularios/use-operacion';
import { conciliar as t } from '../../textos/conciliar';
import { dominio } from '../../textos/dominio';
import { formularios } from '../../textos/formularios';
import { ALTAS_SOPORTADAS, Agregar, type TipoAlta } from './agregar';

export interface PropsFormularioConciliar {
  /** `iniciarConciliacion` (OP-45) y `terminarConciliacion` (OP-47): las pone el lector, así el formulario se prueba sin servidor. */
  readonly iniciar: AccionEscritura;
  readonly terminar: AccionEscritura;
  /** `agregarDesdeEstado` (OP-46). */
  readonly agregar: AccionEscritura;
  readonly cuentaId: string;
  readonly cuenta: string;
  readonly categorias: readonly { readonly id: string; readonly nombre: string }[];
  /** Las cuentas de efectivo para registrar el pago de una tarjeta, y la que propone el servidor. */
  readonly origenes: readonly { readonly id: string; readonly nombre: string }[];
  readonly origenPropuesto: string;
  /** Los tipos de alta que admite un movimiento de esta cuenta según su signo (04 §6.14.4, CP-16). */
  readonly tiposAlta: { readonly cargo: readonly string[]; readonly abono: readonly string[] };
}

interface Ajuste {
  readonly operacion: string;
  readonly monto: Centavos;
  readonly fecha: string;
  readonly comercio: string;
}
interface Borrador {
  readonly version: 2;
  readonly huella: string;
  /** Lo desmarcado, no lo marcado: una coincidencia nueva (recién agregada o corregida) nace marcada. */
  readonly desmarcadas: readonly string[];
  /** El CSV en base64, para retomar; no está si pasa de MAXIMO_GUARDADO o después de «Elegir otro archivo». */
  readonly archivo?: { readonly nombre: string; readonly base64: string };
}

/** Un estado de cuenta pesa unos KB; uno enorme no se guarda y se vuelve a subir. */
const MAXIMO_GUARDADO = 512 * 1024;

const REINTENTABLES = ['OCUPADO', 'INCIERTO', 'INTERNO'];
/** La ruta del flujo que crea el ajuste de AV-21 (FD-06) según la operación que propone el servidor. */
const RUTA_AJUSTE: Readonly<Record<string, string | undefined>> = {
  'OP-20': 'gasto',
  'OP-21': 'ingreso',
  'OP-27': 'entrada-tarjeta',
};
const conSigno = (monto: Centavos): string => `${monto > 0 ? '+' : ''}${formatearMonto(monto)}`;

async function huellaDe(bytes: Uint8Array): Promise<string> {
  try {
    const h = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

const aBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const deBase64 = (texto: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(texto), (x) => x.charCodeAt(0));

function leerBorrador(clave: string): Borrador | null {
  const texto = almacen.leer(clave);
  if (texto === null) return null;
  try {
    const b = JSON.parse(texto) as Partial<Borrador> | null;
    return b?.version === 2 && typeof b.huella === 'string' && Array.isArray(b.desmarcadas)
      ? (b as Borrador)
      : null;
  } catch {
    return null;
  }
}

const CAJA = 'flex min-h-11 items-center gap-3 rounded-contenedor bg-superficie px-3.5';
const CAJA_AGREGAR =
  'flex min-h-11 flex-wrap items-center gap-3 rounded-contenedor bg-superficie px-3.5';

function Fila({
  comercio,
  fecha,
  monto,
  nota,
  children,
}: {
  readonly comercio: string;
  readonly fecha: string;
  readonly monto: Centavos;
  readonly nota?: string;
  readonly children?: React.ReactNode;
}) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{comercio}</span>
        <span className="text-cuerpo-pequeno text-texto-secundario">
          {formatearFecha(fecha)}
          {nota === undefined ? '' : ` · ${nota}`}
        </span>
      </span>
      <Monto centavos={monto} rol="cifra" />
      {children}
    </>
  );
}

export function FormularioConciliar({
  iniciar,
  terminar,
  agregar,
  cuentaId,
  cuenta,
  categorias,
  origenes,
  origenPropuesto,
  tiposAlta,
}: PropsFormularioConciliar) {
  const rutaPadre = `/cuentas/${cuentaId}`;
  const claveBorrador = claveDeBorrador(`${rutaPadre}/conciliar`);
  const subida = useOperacion({ accion: iniciar });
  const fin = useOperacion({ accion: terminar });
  const [archivo, setArchivo] = useState<File | null>(null);
  const entradaArchivo = useRef<HTMLInputElement>(null);
  const zonaArchivo = useRef<HTMLDivElement>(null);
  const [marcadas, setMarcadas] = useState<ReadonlySet<string>>(new Set());
  const [ajuste, setAjuste] = useState<Ajuste>();
  const huella = useRef('');
  const idConciliacion = useRef(crypto.randomUUID());
  const [leida, setLeida] = useState<SalidaOp45>();
  const [conAgregar, setConAgregar] = useState<ReadonlySet<number>>(new Set());
  const contenido = useRef<{ nombre: string; bytes: Uint8Array<ArrayBuffer> }>(undefined);

  const guardarBorrador = useCallback(
    (desmarcadas: readonly string[]) => {
      if (huella.current === '') return;
      const x = contenido.current;
      const b: Borrador = {
        version: 2,
        huella: huella.current,
        desmarcadas,
        ...(x === undefined || x.bytes.length > MAXIMO_GUARDADO
          ? {}
          : { archivo: { nombre: x.nombre, base64: aBase64(x.bytes) } }),
      };
      almacen.escribir(claveBorrador, JSON.stringify(b));
    },
    [claveBorrador],
  );

  // Al llegar una clasificación (la primera o la que sigue a un cambio): todas las coincidencias marcadas, menos las que el
  // borrador del mismo archivo tiene desmarcadas (CA-43.7). Mientras llega la siguiente, la anterior queda a la vista.
  const respuesta =
    subida.estado === 'listo' ? (subida.exito?.valor as SalidaOp45 | undefined) : undefined;
  const nuevaLectura = useRef<SalidaOp45 | undefined>(undefined);
  useEffect(() => {
    if (respuesta === undefined || nuevaLectura.current === respuesta) return;
    nuevaLectura.current = respuesta;
    const ids = respuesta.clasificacion.coincidencias.map((c) => c.transaccionId);
    const b = leerBorrador(claveBorrador);
    const mismo = b !== null && huella.current !== '' && b.huella === huella.current;
    const fuera = mismo ? b.desmarcadas : [];
    guardarBorrador(fuera);
    setMarcadas(new Set(ids.filter((id) => !fuera.includes(id))));
    setLeida(respuesta);
  }, [respuesta, claveBorrador, guardarBorrador]);

  const alternar = (id: string) => {
    const m = new Set(marcadas);
    if (!m.delete(id)) m.add(id);
    setMarcadas(m);
    guardarBorrador(
      (leida?.clasificacion.coincidencias ?? [])
        .map((c) => c.transaccionId as string)
        .filter((x) => !m.has(x)),
    );
  };

  const { enviar: enviarArchivo } = subida;
  const clasificar = useCallback(
    async (nombre: string, bytes: Uint8Array<ArrayBuffer>) => {
      contenido.current = { nombre, bytes };
      huella.current = await huellaDe(bytes);
      await enviarArchivo({ cuentaId, archivo: bytes });
    },
    [enviarArchivo, cuentaId],
  );
  // Dos altas seguidas: la segunda llega con una clasificación en vuelo, así que se repite al terminar esa.
  const enCurso = useRef(false);
  const otraVez = useRef(false);
  const reclasificar = useCallback(async () => {
    otraVez.current = true;
    if (enCurso.current) return;
    enCurso.current = true;
    while (otraVez.current && contenido.current !== undefined) {
      otraVez.current = false;
      await clasificar(contenido.current.nombre, contenido.current.bytes);
    }
    enCurso.current = false;
  }, [clasificar]);

  const alAgregar = useCallback(() => void reclasificar(), [reclasificar]);

  // Al volver a la pantalla (de editar o eliminar una transacción), la conciliación sigue donde estaba.
  const retomada = useRef(false);
  useEffect(() => {
    if (retomada.current) return;
    retomada.current = true;
    const guardado = leerBorrador(claveBorrador)?.archivo;
    if (guardado === undefined) return;
    try {
      const bytes = deBase64(guardado.base64);
      setArchivo(new File([bytes], guardado.nombre));
      void clasificar(guardado.nombre, bytes);
    } catch {
      almacen.borrar(claveBorrador);
    }
  }, [claveBorrador, clasificar]);

  const revisar = async () => {
    if (archivo === null) {
      zonaArchivo.current?.querySelector('button')?.focus();
      return;
    }
    await clasificar(archivo.name, new Uint8Array(await archivo.arrayBuffer()));
  };

  const elegirOtro = () => {
    // Sin el archivo, para no retomarlo; la huella y las marcas quedan por si se sube el mismo (CA-43.7)
    contenido.current = undefined;
    guardarBorrador(leerBorrador(claveBorrador)?.desmarcadas ?? []);
    setArchivo(null);
    setLeida(undefined);
    subida.volverAEditar();
    fin.volverAEditar();
  };

  const terminarConciliacion = async () => {
    if (leida === undefined) return;
    const entrada = {
      id: idConciliacion.current,
      cuentaId,
      carga: leida.carga,
      coincidencias: leida.clasificacion.coincidencias
        .filter((c) => marcadas.has(c.transaccionId))
        .map((c) => ({ transaccionId: c.transaccionId, movimientoIndice: c.movimientoIndice })),
    };
    // El ajuste de AV-21 lo propone el servidor: se pide en la previsualización y no cambia nada (OP-47 no confirma antes).
    try {
      const previa = await terminar({ ...entrada, modo: 'previsualizar' });
      const avisos = previa.ok
        ? ((
            previa.valor as {
              avisos?: readonly { codigo: string; datos?: Record<string, unknown> }[];
            }
          ).avisos ?? [])
        : [];
      const datos = avisos.find((a) => a.codigo === 'AV-21')?.datos;
      setAjuste(
        datos === undefined
          ? undefined
          : {
              operacion: String(datos['operacion']),
              monto: datos['monto'] as Centavos,
              fecha: String(datos['fechaEstado']),
              comercio: String(datos['comercio']),
            },
      );
    } catch {
      setAjuste(undefined);
    }
    await fin.enviar(entrada);
  };

  useEffect(() => {
    if (fin.estado === 'listo') almacen.borrar(claveBorrador);
  }, [fin.estado, claveBorrador]);

  const soloEnFinn = leida?.clasificacion.soloEnFinn ?? [];
  // Terminada, no hay conciliación que retomar: se vuelve a la cuenta
  const volver = encodeURIComponent(fin.estado === 'listo' ? rutaPadre : `${rutaPadre}/conciliar`);
  const listaSoloEnFinn = (
    <ul className="flex flex-col gap-1">
      {soloEnFinn.map((x) => (
        <li key={x.transaccionId} data-solo-en-finn={x.transaccionId} className={CAJA}>
          <Fila
            comercio={x.comercio ?? dominio.sinComercio}
            fecha={x.fecha}
            monto={x.monto}
            nota={`${t.soloEnFinnEtiqueta} · ${t.estadoBancario[x.estadoBancario]}`}
          >
            {(['editar', 'eliminar'] as const).map((accion) => (
              <EnlaceFinn
                key={accion}
                href={`/actividad/${x.transaccionId}/${accion}?volver=${volver}`}
                className="inline-flex min-h-11 items-center font-bold text-enlace"
              >
                {t[accion]}
              </EnlaceFinn>
            ))}
          </Fila>
        </li>
      ))}
    </ul>
  );

  /** Una lista que solo informa: no pide nada y no cuenta como pendiente. */
  const informativa = (
    clave: string,
    titulo: string,
    nota: string | undefined,
    filas: readonly {
      readonly transaccionId: string;
      readonly comercio: string | null;
      readonly fecha: string;
      readonly monto: Centavos;
    }[],
  ) =>
    filas.length === 0 ? null : (
      <section className="flex flex-col gap-2" data-informativa={clave}>
        <h2 className="text-titulo-seccion">{titulo}</h2>
        {nota === undefined ? null : (
          <p className="text-cuerpo-pequeno text-texto-secundario">{nota}</p>
        )}
        <ul className="flex flex-col gap-1">
          {filas.map((x) => (
            <li key={x.transaccionId} className={CAJA}>
              <Fila comercio={x.comercio ?? dominio.sinComercio} fecha={x.fecha} monto={x.monto} />
            </li>
          ))}
        </ul>
      </section>
    );

  if (fin.estado === 'listo' && leida !== undefined) {
    const ruta = ajuste === undefined ? undefined : RUTA_AJUSTE[ajuste.operacion];
    const monto = ajuste === undefined ? '' : formatearMonto(ajuste.monto);
    // Valores iniciales del alta (FD-06): la cuenta, la fecha del estado, el monto y el comercio que fija el servidor
    const valores =
      ajuste === undefined
        ? ''
        : new URLSearchParams({
            cuenta: cuentaId,
            fecha: ajuste.fecha,
            total: centavosATextoDecimal(ajuste.monto),
            comercio: ajuste.comercio,
          }).toString();
    const texto =
      ajuste?.operacion === 'OP-21'
        ? t.ajusteIngreso(monto)
        : ajuste?.operacion === 'OP-27'
          ? t.ajusteEntrada(monto)
          : t.ajusteGasto(monto);
    return (
      <PaginaFlujoDeRuta titulo={t.tituloListo} rutaPadre={rutaPadre}>
        <div className="flex flex-col gap-4">
          <Resultado
            texto={t.guardado(cuenta, formatearFecha(leida.fechaEstado), marcadas.size)}
            enlace={
              <EnlaceFinn
                href={rutaPadre}
                className="inline-flex min-h-11 items-center font-bold text-enlace"
              >
                {t.verCuenta}
              </EnlaceFinn>
            }
          />
          {ruta === undefined ? (
            <AvisoEnLinea estado="positivo">{t.sinDiferencia}</AvisoEnLinea>
          ) : (
            <AvisoEnLinea
              estado="advertencia"
              aparecioDespues
              accion={
                <EnlaceFinn
                  href={`/registrar/${ruta}?${valores}`}
                  className="inline-flex min-h-11 items-center font-bold text-enlace"
                >
                  {t.crearAjuste}
                </EnlaceFinn>
              }
            >
              {texto}
            </AvisoEnLinea>
          )}
          {soloEnFinn.length === 0 ? null : (
            <section className="flex flex-col gap-2">
              <h2 className="text-titulo-seccion">{t.pendientesTitulo}</h2>
              {listaSoloEnFinn}
            </section>
          )}
        </div>
      </PaginaFlujoDeRuta>
    );
  }

  if (leida !== undefined) {
    const c = leida.clasificacion;
    const fecha = formatearFecha(leida.fechaEstado);
    const fallo =
      fin.estado === 'error' ? fin.error : subida.estado === 'error' ? subida.error : undefined;
    const reintentar = fin.estado === 'error' ? fin.reintentar : subida.reintentar;
    const actualizando = subida.estado === 'enviando';
    const porAgregar = c.soloEnEstado.filter((i) => !c.yaEnSaldo.includes(i));
    const filaDelEstado = (i: number) => {
      const m = leida.movimientos.find((x) => x.indice === i);
      if (m === undefined) return null;
      const tipo = ALTAS_SOPORTADAS.find((a: TipoAlta) =>
        (m.monto < 0 ? tiposAlta.cargo : tiposAlta.abono).includes(a),
      );
      const enSaldo = c.yaEnSaldo.includes(i);
      return (
        <li
          key={i}
          {...(enSaldo ? { 'data-ya-en-saldo': i } : { 'data-solo-en-estado': i })}
          className={CAJA_AGREGAR}
        >
          <Fila comercio={m.descripcion} fecha={m.fecha} monto={m.monto} />
          {tipo === undefined ? null : enSaldo && !conAgregar.has(i) ? (
            <Boton
              variante="secundaria"
              onClick={() => {
                setConAgregar(new Set([...conAgregar, i]));
              }}
            >
              {t.agregarIgual}
            </Boton>
          ) : (
            <Agregar
              agregar={agregar}
              cuentaId={cuentaId}
              carga={leida.carga}
              movimiento={m}
              tipo={tipo}
              categorias={categorias}
              origenes={origenes}
              origenPropuesto={origenPropuesto}
              alAgregar={alAgregar}
            />
          )}
        </li>
      );
    };
    return (
      <PaginaFlujoDeRuta
        titulo={t.titulo}
        rutaPadre={rutaPadre}
        // [CH-263] Desde 1280 px, lo que no coincide y «Terminar» van en la columna derecha.
        lateral={
          <>
            {porAgregar.length === 0 ? null : (
              <section className="flex flex-col gap-2">
                <h2 className="text-titulo-seccion">{t.soloEnEstado(porAgregar.length)}</h2>
                <p className="text-cuerpo-pequeno text-texto-secundario">{t.soloEnEstadoNota}</p>
                <ul className="flex flex-col gap-1">{porAgregar.map(filaDelEstado)}</ul>
              </section>
            )}
            {soloEnFinn.length === 0 ? null : (
              <section className="flex flex-col gap-2">
                <h2 className="text-titulo-seccion">{t.soloEnFinn(soloEnFinn.length)}</h2>
                {listaSoloEnFinn}
              </section>
            )}
            {c.yaEnSaldo.length === 0 ? null : (
              <section className="flex flex-col gap-2">
                <h2 className="text-titulo-seccion">{t.yaEnSaldo(c.yaEnSaldo.length)}</h2>
                <p className="text-cuerpo-pequeno text-texto-secundario">{t.yaEnSaldoNota}</p>
                <ul className="flex flex-col gap-1">{c.yaEnSaldo.map(filaDelEstado)}</ul>
              </section>
            )}
            {informativa(
              'registrados',
              t.yaRegistrados(c.yaRegistrados.length),
              undefined,
              c.yaRegistrados,
            )}
            {informativa(
              'siguiente',
              t.siguienteCorte(c.siguienteCorte.length),
              t.siguienteCorteNota,
              c.siguienteCorte,
            )}
            {informativa(
              'anterior',
              t.corteAnterior(c.corteAnterior.length),
              t.corteAnteriorNota,
              c.corteAnterior,
            )}
            <p className="text-cuerpo-pequeno text-texto-secundario">{t.nota}</p>
            {fallo === undefined ? null : (
              <AvisoEnLinea
                estado="problema"
                aparecioDespues
                {...(REINTENTABLES.includes(fallo.categoria)
                  ? {
                      accion: (
                        <Boton variante="secundaria" onClick={() => void reintentar()}>
                          {formularios.intentarDeNuevo}
                        </Boton>
                      ),
                    }
                  : {})}
              >
                {fallo.mensaje}
                {fallo.codigo === 'firma_vencida' || fallo.codigo === 'firma_no_valida'
                  ? ` ${t.vencida}`
                  : ''}
              </AvisoEnLinea>
            )}
            {fin.estado === 'confirmando' ? (
              <AvisoEnLinea
                estado="advertencia"
                aparecioDespues
                accion={
                  <Boton variante="secundaria" onClick={() => void fin.confirmar()}>
                    {t.confirmarTerminar}
                  </Boton>
                }
              >
                {t.confirmarTerminarNota}
              </AvisoEnLinea>
            ) : null}
            <div className="flex gap-3">
              <Boton
                enviando={fin.estado === 'enviando'}
                textoEnviando={t.terminando}
                deshabilitado={!fin.enLinea || actualizando}
                onClick={() => void terminarConciliacion()}
              >
                {t.terminar}
              </Boton>
              <Boton variante="secundaria" onClick={elegirOtro}>
                {t.elegirOtro}
              </Boton>
            </div>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <p>{t.cuenta(cuenta)}</p>
          <dl className="flex flex-col gap-1 rounded-contenedor bg-superficie px-3.5 py-2">
            <div className="flex justify-between gap-3" data-fecha-corte>
              <dt className="text-texto-secundario">{t.fechaCorte}</dt>
              <dd className="font-semibold">{fecha}</dd>
            </div>
            <div className="flex justify-between gap-3" data-saldo-final>
              <dt className="text-texto-secundario">{t.saldoFinalEstado}</dt>
              <dd>
                <Monto centavos={leida.saldoFinal} rol="cifra" />
              </dd>
            </div>
          </dl>
          <div className="flex flex-col gap-1">
            <p data-saldo-estado>{t.saldoEstado(fecha, formatearMonto(leida.saldoFinal))}</p>
            <p data-saldo-finn>{t.saldoFinn(fecha, formatearMonto(c.saldoFinn))}</p>
            <p data-diferencia className="font-bold">
              {t.diferencia(conSigno(c.diferencia))}
            </p>
            {actualizando ? (
              <p role="status" className="text-cuerpo-pequeno text-texto-secundario">
                {t.actualizando}
              </p>
            ) : c.diferencia === 0 ? (
              <AvisoEnLinea estado="positivo">{t.cuadra}</AvisoEnLinea>
            ) : c.diferenciaPrevia === 0 ? null : (
              <p data-diferencia-previa className="text-cuerpo-pequeno text-texto-secundario">
                {t.diferenciaPrevia(conSigno(c.diferenciaPrevia))}
              </p>
            )}
          </div>
          <section className="flex flex-col gap-2">
            <h2 className="text-titulo-seccion">{t.coinciden(c.coincidencias.length)}</h2>
            <p className="text-cuerpo-pequeno text-texto-secundario">{t.coincidenAyuda}</p>
            {c.coincidencias.length === 0 ? null : (
              <GrupoCampos etiqueta={t.coincidenAyuda}>
                {c.coincidencias.map((x) => (
                  <Casilla
                    key={x.transaccionId}
                    atributos={{ 'data-coincidencia': x.transaccionId }}
                    etiqueta={x.comercio ?? dominio.sinComercio}
                    descripcion={formatearFecha(x.fecha)}
                    cifra={formatearMonto(x.monto)}
                    marcada={marcadas.has(x.transaccionId)}
                    alCambiar={() => {
                      alternar(x.transaccionId);
                    }}
                  />
                ))}
              </GrupoCampos>
            )}
          </section>
        </div>
      </PaginaFlujoDeRuta>
    );
  }

  const fallo = subida.estado === 'error' ? subida.error : undefined;
  return (
    <PaginaFlujoDeRuta titulo={t.titulo} rutaPadre={rutaPadre}>
      <div className="flex flex-col gap-5">
        <p>{t.cuenta(cuenta)}</p>
        <div
          ref={zonaArchivo}
          data-zona-archivo
          className={[
            'flex flex-col items-center gap-2 rounded-contenedor border-2 border-dashed p-6 text-center',
            fallo === undefined ? 'border-borde-control' : 'border-problema-borde',
          ].join(' ')}
        >
          <Icono nombre="in" tamano={24} />
          {archivo === null ? (
            <>
              <h2 className="text-titulo-seccion">{t.subirTitulo}</h2>
              <p className="text-cuerpo-pequeno text-texto-secundario">{t.subirAyuda}</p>
            </>
          ) : (
            <>
              <p className="text-cuerpo font-bold">{archivo.name}</p>
              <p className="text-cuerpo-pequeno text-texto-secundario">
                {t.tamano(Math.max(1, Math.round(archivo.size / 1024)))}
              </p>
            </>
          )}
          {/* El control nativo habla en el idioma del navegador: va oculto tras un botón de Finn (CTA-09). */}
          <label htmlFor="archivo-estado" className="sr-only">
            {t.archivo}
          </label>
          <input
            ref={entradaArchivo}
            id="archivo-estado"
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              setArchivo(e.target.files?.[0] ?? null);
            }}
          />
          <Boton
            variante="secundaria"
            onClick={() => {
              entradaArchivo.current?.click();
            }}
          >
            {archivo === null ? t.elegirArchivo : t.elegirOtro}
          </Boton>
        </div>
        {fallo === undefined ? null : (
          <ErrorDeFlujo tipo="largo" error={fallo} alReintentar={() => void subida.reintentar()} />
        )}
        <Boton
          enviando={subida.estado === 'enviando'}
          textoEnviando={t.leyendo}
          deshabilitado={!subida.enLinea}
          apagado={archivo === null}
          {...(subida.motivoSinEnvio === undefined
            ? archivo === null
              ? { motivoDeshabilitado: t.falta }
              : {}
            : { motivoDeshabilitado: subida.motivoSinEnvio })}
          onClick={() => void revisar()}
        >
          {t.revisar}
        </Boton>
      </div>
    </PaginaFlujoDeRuta>
  );
}
