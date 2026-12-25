declare module 'pg' {
  export class Pool {
    constructor(config?: { connectionString?: string });
    on(event: string, listener: (err: Error) => void): this;
    query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  }
}
