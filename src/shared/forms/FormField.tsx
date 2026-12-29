/* =========================================================
   FormField — binds the design-system <Field> to a React Hook
   Form control. Error text, danger border and the assertive
   announcement all stay owned by <Field>; this only wires
   value / onChange / onBlur / error and forwards the ref so
   `returnKeyType="next"` chains keep working.
   ========================================================= */
import React from 'react'
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form'
import { Field, type FieldProps } from '@/shared/ui/Field'

type Props<T extends FieldValues> = Omit<FieldProps, 'value' | 'onChangeText' | 'onBlur' | 'error'> & {
  control: Control<T, any, any>
  name: Path<T>
}

function FormFieldInner<T extends FieldValues>(
  { control, name, ...rest }: Props<T>,
  ref: React.Ref<any>,
) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field
          {...rest}
          ref={ref}
          value={field.value ?? ''}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={fieldState.error?.message ?? null}
        />
      )}
    />
  )
}

export const FormField = React.forwardRef(FormFieldInner) as <T extends FieldValues>(
  props: Props<T> & { ref?: React.Ref<any> },
) => React.ReactElement
