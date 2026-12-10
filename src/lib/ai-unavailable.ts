/**
 * Response body for endpoints that need an AI provider when the server has
 * none configured. Says which setting is missing and whose problem it is.
 */
export const AI_NOT_CONFIGURED_BODY = {
  error: 'AI features not configured',
  missing: ['GROQ_API_KEY'],
  message:
    'This endpoint needs an AI provider and this server has none configured. The server operator must set the GROQ_API_KEY environment variable (a free key is available at https://console.groq.com/keys). Nothing is wrong with your request.',
} as const;

export function aiNotConfiguredResponse(): Response {
  return Response.json(AI_NOT_CONFIGURED_BODY, {
    status: 503,
    headers: { 'Cache-Control': 'no-store', 'Retry-After': '3600' },
  });
}
