import { type Memo } from 'src/types/memo';

export const createMemo = (): Memo => {
  const values = new Map<string, unknown>();

  return {
    get: async <T>(key: string) => (values.get(key) ?? null) as T | null,
    set: async (key, value) => void values.set(key, value),
    delete: async (key) => values.delete(key),
  };
};
