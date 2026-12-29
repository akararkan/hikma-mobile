/* =========================================================
   React Hook Form + Zod — the one way forms are built.

   `useZodForm(schema, defaults)` is `useForm` with the Zod
   resolver pre-wired and the validation mode this app wants:
   validate on submit, then re-validate as the user types, so
   nobody is shouted at for a half-typed email.

   The payload type is the schema's OUTPUT (`z.infer`), which is
   the typed boundary the stack asks for: a handler receiving
   `SignInInput` cannot receive an untrimmed or empty string.

   Server `VALIDATION_FAILED` envelopes land back in the same
   form through `applyServerErrors`, so there is one error
   presentation (the Field's) whether the client or the server
   caught the mistake.
   ========================================================= */
import { useForm, type DefaultValues, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { fieldErrorMap } from '@/shared/api/errors.js'

export function useZodForm<S extends z.ZodType<any, any>>(
  schema: S,
  defaultValues: DefaultValues<z.input<S>>,
): UseFormReturn<z.input<S>, unknown, z.output<S>> {
  return useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(schema as any) as any,
    defaultValues,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  })
}

/** Map a server fieldErrors envelope onto form fields. `rename` maps DTO
 *  names onto the form's own keys. Returns true if anything was applied. */
export function applyServerErrors<T extends FieldValues>(
  form: UseFormReturn<T, any, any>,
  error: unknown,
  rename: Record<string, string> = {},
): boolean {
  const map = fieldErrorMap(error, rename) as Record<string, string>
  let applied = false
  for (const [name, message] of Object.entries(map)) {
    form.setError(name as Path<T>, { type: 'server', message })
    applied = true
  }
  return applied
}
