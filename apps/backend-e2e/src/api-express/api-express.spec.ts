import axios from 'axios';
import 'dotenv/config';

describe('backend e2e', () => {
  it('returns API welcome payload', async () => {
    const api = await axios.get(`/api`);
    expect(api.status).toBe(200);
    expect(api.data).toEqual({ message: 'Welcome to backend!' });
  });

  it('rejects dashboard without bearer token', async () => {
    await expect(
      axios.get('/api/dashboard', {
        params: {
          interval: 'monthly',
          mode: 'amount',
          view: 'category',
          year: 2026,
          month: 1,
        },
      }),
    ).rejects.toMatchObject({
      response: {
        status: 401,
      },
    });
  });
});
