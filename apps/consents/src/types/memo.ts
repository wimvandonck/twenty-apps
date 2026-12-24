// What the hourly run remembers between runs.
export type Memo = {
  get: <T>(key: string) => Promise<T | null>;
  set: <T>(key: string, value: T) => Promise<void>;
};
