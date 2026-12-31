import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTINGS,
  loadSettings,
  updateSettings,
} from '../services/center-settings.service';
import { call, signUp } from './api.fixture';

afterEach(() => updateSettings({ name: DEFAULT_SETTINGS.name }));

const createFamily = async (name: string) => {
  const owner = await signUp('cn');
  const res = await call('POST', '/families', { token: owner.token, body: { name } });
  return { owner, res };
};

describe('center name', () => {
  it('is neutral until a family names it, never Famic', async () => {
    expect(DEFAULT_SETTINGS.name).toBe('Family center');
    expect((await loadSettings()).name).toBe('Family center');
  });

  it('takes the name of the family created in it', async () => {
    const { res } = await createFamily('Rahman family');
    expect(res.status).toBe(200);
    expect((await loadSettings(Date.now() + 60_000)).name).toBe('Rahman family');
  });

  it('follows a family rename, but not a name the admin set separately', async () => {
    const { owner, res } = await createFamily('Rahmans');
    const id = res.body.family.id as string;
    await call('PATCH', `/families/${id}`, { token: owner.token, body: { name: 'The Rahmans' } });
    expect((await loadSettings(Date.now() + 60_000)).name).toBe('The Rahmans');

    await updateSettings({ name: 'Home base' });
    await call('PATCH', `/families/${id}`, { token: owner.token, body: { name: 'Rahmans 2' } });
    expect((await loadSettings(Date.now() + 120_000)).name).toBe('Home base');
  });

  it('refuses Famic as a family name or a center name, in any case', async () => {
    const owner = await signUp('cn');
    for (const name of ['Famic', ' famic ', 'FAMIC']) {
      const res = await call('POST', '/families', { token: owner.token, body: { name } });
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('other than Famic');
    }
    expect(
      (await call('POST', '/families', { token: owner.token, body: { name: 'Famic Rahman' } }))
        .status,
    ).toBe(200);
  });
});
