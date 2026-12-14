// [CH-306] El contrato que piden `useGuardarV3` y `motivoQueFalta`: lo que tienen en común un esquema de Zod y
// `textosObligatorios`. Instituciones y Formatos no usan React Hook Form; si importaran Zod, Zod dejaría de ser parte de la
// biblioteca de formularios de 05 §13.1 (la cargarían rutas sin formulario) y sus 30 KB contarían en cada ruta.

export interface ProblemaContrato {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}
export type ResultadoContrato =
  | { readonly success: true }
  | { readonly success: false; readonly error: { readonly issues: readonly ProblemaContrato[] } };
export interface ContratoV3 {
  safeParse(valores: unknown): ResultadoContrato;
}

/**
 * Campos de texto obligatorios, en orden: lo mismo que `z.object({ campo: z.string().min(1, mensaje) })`, con `.trim()`
 * antes del mínimo si `recortar`.
 */
export function textosObligatorios(
  campos: Readonly<Record<string, { readonly mensaje: string; readonly recortar: boolean }>>,
): ContratoV3 {
  return {
    safeParse(valores) {
      const v = (typeof valores === 'object' && valores !== null ? valores : {}) as Record<
        string,
        unknown
      >;
      const issues = Object.entries(campos)
        .filter(([campo, { recortar }]) => {
          const x = v[campo];
          return typeof x !== 'string' || (recortar ? x.trim() : x).length === 0;
        })
        .map(([campo, { mensaje }]) => ({ path: [campo], message: mensaje }));
      return issues.length === 0 ? { success: true } : { success: false, error: { issues } };
    },
  };
}
