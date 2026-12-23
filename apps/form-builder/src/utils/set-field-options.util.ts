import { type FormDefinition } from 'src/types/form-definition';
import { type FormFieldOption } from 'src/types/form-field-option';

// Sets the choices of one field and leaves everything else as it is now.
export const setFieldOptions = (
  definition: FormDefinition,
  recordKey: string,
  fieldName: string,
  options: FormFieldOption[],
): FormDefinition => ({
  ...definition,
  records: definition.records.map((record) =>
    record.key === recordKey
      ? { ...record, fields: record.fields.map((field) => (field.name === fieldName ? { ...field, options } : field)) }
      : record,
  ),
});
