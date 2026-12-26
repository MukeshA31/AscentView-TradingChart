import { expect, test } from '@playwright/test';

test('anonymous clients cannot acquire an admin session', async ({ request }) => {
  const mode = await request.get('/api/v1/auth/mode');
  expect(await mode.json()).toMatchObject({ requireLogin: true, localNoLogin: false });
  const refresh = await request.post('/api/v1/auth/refresh', { data: {} });
  expect(refresh.status()).toBe(401);
  const me = await request.get('/api/v1/auth/me');
  expect(me.status()).toBe(401);
});
