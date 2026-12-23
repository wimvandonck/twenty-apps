import { PROTECTED_RELATION_TARGETS } from 'src/constants/protected-relation-targets';
import { type ObjectMetadata } from 'src/types/object-metadata';

// The objects a picker may offer records of: its choices are published on the
// form, so never the objects a form must not point at.
export const getPickerSourceObjects = (objects: ObjectMetadata[]): ObjectMetadata[] =>
  objects.filter(
    ({ isSelectable, nameSingular }) => isSelectable && !PROTECTED_RELATION_TARGETS.some(({ singular }) => singular === nameSingular),
  );
