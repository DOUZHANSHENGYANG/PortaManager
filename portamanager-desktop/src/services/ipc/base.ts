import type {
  ErrorBody,
  JsonValue,
  RequestEnvelope,
  ResponseEnvelope,
} from './types';

const SCHEMA_VERSION = '1.0.0';

export class GatewayError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: JsonValue;

  constructor(error: ErrorBody) {
    super(error.message);
    this.name = 'GatewayError';
    this.code = error.code;
    this.retryable = error.retryable;
    this.details = error.details;
  }
}

export function createRequest(action: string, payload: JsonValue = {}): RequestEnvelope {
  return {
    meta: {
      request_id: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
      schema_version: SCHEMA_VERSION,
      auth_mode: 'OFF',
    },
    action,
    payload,
    context: {
      locale: navigator.language,
    },
  };
}

export function unwrapData<TData>(response: ResponseEnvelope<JsonValue>): TData {
  if (response.error) {
    throw new GatewayError(response.error);
  }

  if (response.data === null || response.data === undefined) {
    throw new Error('gateway response missing data');
  }

  return response.data as TData;
}

export function okResponse(request: RequestEnvelope, data: JsonValue): ResponseEnvelope<JsonValue> {
  return {
    meta: {
      request_id: request.meta.request_id,
      timestamp: new Date().toISOString(),
      schema_version: SCHEMA_VERSION,
    },
    data,
    error: null,
  };
}

export function errorResponse(
  request: RequestEnvelope,
  code: string,
  message: string,
  retryable = false,
  details?: JsonValue,
): ResponseEnvelope<JsonValue> {
  return {
    meta: {
      request_id: request.meta.request_id,
      timestamp: new Date().toISOString(),
      schema_version: SCHEMA_VERSION,
    },
    data: null,
    error: {
      code,
      message,
      retryable,
      details,
    },
  };
}
