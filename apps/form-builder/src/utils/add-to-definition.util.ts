import { type FormDefinition } from 'src/types/form-definition';
import { type FormPicker } from 'src/types/form-picker';
import { type FormRecord } from 'src/types/form-record';
import { type ObjectMetadata } from 'src/types/object-metadata';
import { suggestPayment } from 'src/utils/suggest-payment.util';

// The payment settings with what a record or picker added later brings: a
// form can have its total from before. Settings made by hand stay.
const extendPayment = (
  payment: FormDefinition['payment'],
  records: FormRecord[],
  pickers: FormPicker[],
  objects: ObjectMetadata[],
): FormDefinition['payment'] => {
  if (payment === null) {
    return null;
  }

  const added = suggestPayment(records, pickers, objects);

  return {
    ...payment,
    totalFields: payment.totalFields.length === 0 ? added.totalFields : payment.totalFields,
    paymentLinks: [...payment.paymentLinks, ...added.paymentLinks],
    payerRecordKey: payment.payerRecordKey ?? added.payerRecordKey,
  };
};

// Lets the lines of the pickers point at a record added after them.
const linkPickers = (pickers: FormPicker[], record: FormRecord, objects: ObjectMetadata[]): FormPicker[] =>
  pickers.map((picker) => {
    const taken = [
      picker.line.sourceJoinColumnName,
      ...picker.line.links.map(({ joinColumnName }) => joinColumnName),
      ...picker.line.copies.map(({ lineJoinColumnName }) => lineJoinColumnName),
    ];
    const columns = (objects.find(({ namePlural }) => namePlural === picker.line.objectNamePlural)?.fields ?? []).flatMap((field) =>
      field.isActive &&
      field.type === 'RELATION' &&
      field.relationType === 'MANY_TO_ONE' &&
      field.relationTargetObjectNameSingular === record.objectNameSingular &&
      field.joinColumnName !== null &&
      !taken.includes(field.joinColumnName)
        ? [field.joinColumnName]
        : [],
    );

    return columns.length === 0
      ? picker
      : {
          ...picker,
          line: { ...picker.line, links: [...picker.line.links, ...columns.map((joinColumnName) => ({ joinColumnName, recordKey: record.key }))] },
        };
  });

export const addRecordToDefinition = (
  definition: FormDefinition,
  record: FormRecord,
  objects: ObjectMetadata[],
): Pick<FormDefinition, 'records' | 'pickers' | 'payment'> => ({
  records: [...definition.records, record],
  pickers: linkPickers(definition.pickers, record, objects),
  payment: extendPayment(definition.payment, [record], [], objects),
});

export const addPickerToDefinition = (
  definition: FormDefinition,
  picker: FormPicker,
  objects: ObjectMetadata[],
): Pick<FormDefinition, 'pickers' | 'payment'> => ({
  pickers: [...definition.pickers, picker],
  payment: extendPayment(definition.payment, [], [picker], objects),
});
