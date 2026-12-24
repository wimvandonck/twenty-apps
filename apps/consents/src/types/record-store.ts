// Field values a record must equal. null matches an empty field, an array any
// of its values.
export type RecordWhere = Record<string, string | boolean | null | string[]>;

export type RecordFindOptions = {
  orderBy?: { field: string; direction: 'asc' | 'desc' };
  limit?: number;
};

export type StoredRecord = { id: string } & Record<string, unknown>;

export type RecordPageOptions = { orderBy: string; until: string; after: string | null; limit: number };

export type RecordPage = { records: StoredRecord[]; endCursor: string | null; hasNextPage: boolean };

// The record operations the app needs, so its flows can be tested without a
// Twenty server.
export type RecordStore = {
  find: (objectNamePlural: string, where: RecordWhere, options?: RecordFindOptions) => Promise<StoredRecord[]>;
  // One page of the records whose date field is at most `until`, oldest first,
  // from after an earlier page's endCursor.
  page: (objectNamePlural: string, options: RecordPageOptions) => Promise<RecordPage>;
  findOne: (objectNamePlural: string, id: string) => Promise<StoredRecord | null>;
  create: (objectNamePlural: string, data: Record<string, unknown>) => Promise<StoredRecord>;
  update: (objectNamePlural: string, id: string, data: Record<string, unknown>) => Promise<void>;
  remove: (objectNamePlural: string, id: string) => Promise<void>;
};
