import { describe, expect, it } from 'vitest';
import { aiNotConfiguredResponse } from '@/lib/ai-unavailable';

describe('aiNotConfiguredResponse', () => {
  it('answers 503 and names the missing setting in plain terms', async () => {
    const res = aiNotConfiguredResponse();
    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body.missing).toEqual(['GROQ_API_KEY']);
    expect(body.message).toMatch(/GROQ_API_KEY/);
    expect(body.message).toMatch(/server operator/i);
    expect(body.message).toMatch(/Nothing is wrong with your request/);
  });
});
