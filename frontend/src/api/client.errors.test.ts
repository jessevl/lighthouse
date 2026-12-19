import { describe, expect, it } from 'vitest';
import { apiErrorMessage } from './client';

describe('apiErrorMessage', () => {
  it("gives the server's error_message", () => {
    const err = new Error('API Error 502: {"error_message":"The feed host refused the request from this server (403)."}');
    expect(apiErrorMessage(err, 'x')).toBe('The feed host refused the request from this server (403).');
  });

  it("gives PocketBase's message for its own /api routes (sign-in, claim)", () => {
    expect(apiErrorMessage(new Error('API Error 400: {"status":400,"message":"Failed to authenticate.","data":{}}'), 'x')).toBe('Failed to authenticate.');
    // /v1 wins when a body somehow has both.
    expect(apiErrorMessage(new Error('API Error 502: {"error_message":"mine","message":"theirs"}'), 'x')).toBe('mine');
  });

  it('falls back when the body is not the server JSON, and keeps other messages', () => {
    expect(apiErrorMessage(new Error('API Error 500: <html>oops</html>'), 'Could not search.')).toBe('Could not search.');
    expect(apiErrorMessage(new Error('Not authenticated'), 'x')).toBe('Not authenticated');
    expect(apiErrorMessage('nope', 'Could not search.')).toBe('Could not search.');
  });
});
