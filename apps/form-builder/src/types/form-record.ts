import { type FormField } from 'src/types/form-field';

export type FormRecord = {
  // Unique within the form, e.g. "person" or "company2".
  key: string;
  objectNameSingular: string;
  objectNamePlural: string;
  label: string;
  // UPSERT updates the record matching matchFieldName, or creates one.
  mode: 'CREATE' | 'UPSERT';
  matchFieldName?: string;
  // Whether an update also replaces what is filled in already. Without it,
  // only empty fields are filled.
  overwrite?: boolean;
  fields: FormField[];
};
