'use client';
// FT-78 (CA-78.11): «Otra categoría…» termina el arrastre sin aprobar y abre este selector para el movimiento; elegir una
// categoría ejecuta la misma variante de OP-37 que soltar sobre ella, sin volver a arrastrar. Las categorías son las de
// `destinosArrastre.grupos` (CF-22), agrupadas. [CH-300] Es la selección v3 (C-45) con su lista propia dentro de la hoja,
// no el `<select>` del sistema: en el iPhone la lista del sistema abierta sobre la hoja no se desplazaba.
import { GrupoCampos } from '../../../componentes/base/campo';
import { SeleccionFila, type OpcionFila } from '../../../componentes/base/seleccion-fila';
import { Superpuesto } from '../../../componentes/marco/superpuesto';
import { bandeja } from '../../../textos/bandeja';
import type { DestinosArrastre } from './arrastre';

const t = bandeja.arrastre.selector;

export function OtraCategoria({
  grupos,
  alElegir,
  alCerrar,
}: {
  readonly grupos: DestinosArrastre['grupos'];
  readonly alElegir: (categoriaId: string) => void;
  readonly alCerrar: () => void;
}) {
  const opciones: OpcionFila[] = grupos.flatMap((g) =>
    g.categorias.map((c) => ({ valor: c.id, etiqueta: c.nombre, grupo: g.grupo.nombre })),
  );
  return (
    <Superpuesto titulo={t.titulo} alCerrar={alCerrar}>
      <GrupoCampos>
        <SeleccionFila
          etiqueta={t.etiqueta}
          marcador={t.marcador}
          opciones={opciones}
          valor=""
          alCambiar={alElegir}
          soloLista
          enLinea
        />
      </GrupoCampos>
    </Superpuesto>
  );
}
