import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(__dirname, '../../scripts/seed-demo-data.mjs');

describe('removing the demo data', () => {
  let folder: string;
  let server: Server;
  let url: string;
  let requests: Array<{ query: string; variables: unknown }>;
  let refused: string | null;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'demo-data-'));
    requests = [];
    refused = null;
    server = createServer((request, response) => {
      let body = '';

      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        const call = JSON.parse(body);
        const mutation = /destroy\w+/.exec(call.query)?.[0] ?? '';

        requests.push(call);
        response.end(JSON.stringify(mutation === refused ? { errors: [{ message: 'no' }] } : { data: { [mutation]: [] } }));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.close();
    rmSync(folder, { recursive: true });
  });

  const clean = () =>
    new Promise<number | null>((done) => {
      spawn(process.execPath, [SCRIPT, '--clean'], { cwd: folder, env: { ...process.env, TWENTY_API_URL: url, TWENTY_API_KEY: 'k' } }).on('close', done);
    });
  const log = () => JSON.parse(readFileSync(join(folder, '.demo-data.json'), 'utf8'));
  const writeLog = (content: unknown) => writeFileSync(join(folder, '.demo-data.json'), JSON.stringify(content));

  it('deletes nothing without the list of created records', async () => {
    expect(await clean()).toBe(1);
    writeLog({ 'https://other.test': [['Products', 'Product', ['x']]] });
    expect(await clean()).toBe(1);
    expect(requests).toEqual([]);
    expect(existsSync(join(folder, '.demo-data.json'))).toBe(true);
  });

  it('deletes the created records by id, the last created first', async () => {
    writeLog({ [url]: [['People', 'Person', ['p1', 'p2']], ['Orders', 'Order', ['o1']]], 'https://other.test': [['Products', 'Product', ['x']]] });

    expect(await clean()).toBe(0);
    expect(requests).toEqual([
      { query: 'mutation ($filter: OrderFilterInput!) { destroyOrders(filter: $filter) { id } }', variables: { filter: { id: { in: ['o1'] } } } },
      { query: 'mutation ($filter: PersonFilterInput!) { destroyPeople(filter: $filter) { id } }', variables: { filter: { id: { in: ['p1', 'p2'] } } } },
    ]);
    expect(log()).toEqual({ [url]: [], 'https://other.test': [['Products', 'Product', ['x']]] });
  });

  it('keeps what it could not delete, for a next try', async () => {
    refused = 'destroyPeople';
    writeLog({ [url]: [['People', 'Person', ['p1']], ['Orders', 'Order', ['o1']]] });

    expect(await clean()).not.toBe(0);
    expect(log()).toEqual({ [url]: [['People', 'Person', ['p1']]] });
  });
});
