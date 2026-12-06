// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ApiError, localizedApiMessage, parseApiError } from './services/api';

describe('centralized API error handling', () => {
  it('preserves the stable code and request ID from the response envelope', () => {
    const error = parseApiError({
      success: false,
      error: {
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
        details: null,
        request_id: 'request-123',
      },
    }, 401);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('AUTH_INVALID_CREDENTIALS');
    expect(error.status).toBe(401);
    expect(error.requestId).toBe('request-123');
  });

  it('maps unknown codes to a generic localized fallback', () => {
    const t = (key: string) => ({
      'errors.UNKNOWN': 'An unknown error occurred.',
      'errors.requestId': 'Request ID: {{id}}',
    } as Record<string, string>)[key] || key;
    const error = new ApiError('', 'NOT_A_REAL_CODE', 500, 'request-456');
    expect(localizedApiMessage(error, t)).toContain('An unknown error occurred.');
    expect(localizedApiMessage(error, t)).not.toContain('request-456');
  });

  it('explains an unrecognized student creation endpoint without showing its request ID inline', () => {
    const t = (key: string) => ({
      'errors.STUDENT_ENDPOINT_NOT_FOUND': 'The server did not recognize the student account endpoint.',
      'errors.UNKNOWN': 'Something went wrong.',
    } as Record<string, string>)[key] || key;
    const error = parseApiError({ error: { code: 'RESOURCE_NOT_FOUND', request_id: 'debug-request-id' } }, 404, undefined, '/auth/students');
    expect(localizedApiMessage(error, t)).toBe('The server did not recognize the student account endpoint.');
    expect(localizedApiMessage(error, t)).not.toContain('debug-request-id');
    expect(error.requestId).toBe('debug-request-id');
  });

  it('derives legacy status codes without exposing raw backend text', () => {
    const error = parseApiError({ detail: 'database password and SQL statement' }, 503);
    expect(error.code).toBe('DATABASE_UNAVAILABLE');
  });
});
