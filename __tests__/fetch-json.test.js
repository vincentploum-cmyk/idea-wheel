import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { fetchJson, NO_ANSWER } from '../lib/fetch-json';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const html = (status = 502) => ({ ok: false, status, json: async () => { throw new SyntaxError('The string did not match the expected pattern.'); } });
const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });

describe('fetchJson rides out a server restart', () => {
  test('an HTML error page and a dropped connection are tried again', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(html()).mockRejectedValueOnce(new TypeError('Load failed')).mockResolvedValueOnce(json({ a: 1 }));
    expect(await fetchJson('/x', {}, { waits: [0, 0] })).toEqual({ a: 1 });
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });
  test('a server that stays away is said in plain words', async () => {
    global.fetch = jest.fn().mockResolvedValue(html());
    await expect(fetchJson('/x', {}, { waits: [0] })).rejects.toThrow(NO_ANSWER);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
  test('the site’s own error comes back at once', async () => {
    global.fetch = jest.fn().mockResolvedValue(json({ error: 'not_found', detail: 'No such player' }, 404));
    await expect(fetchJson('/x', {}, { waits: [0] })).rejects.toThrow('No such player');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  test('a closed card stops trying', async () => {
    const stop = new AbortController();
    global.fetch = jest.fn(async () => { stop.abort(); return html(); });
    await expect(fetchJson('/x', { signal: stop.signal }, { waits: [0, 0] })).rejects.toThrow();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
