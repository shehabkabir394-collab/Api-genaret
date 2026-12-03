export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export type EndpointMode = 'native' | 'sandbox_js' | 'proxy' | 'static_json';

export type ParamLocation = 'query' | 'body' | 'header';

export type ParamType = 'string' | 'number' | 'boolean' | 'json';

export interface EndpointParam {
  name: string;
  location: ParamLocation;
  type: ParamType;
  required: boolean;
  defaultValue: string;
  description: string;
}

export interface PublicEndpoint {
  id: string;
  name: string;
  slug: string;
  method: HttpMethod;
  category: string;
  description: string;
  authRequired: boolean;
  mode: EndpointMode;
  parameters: EndpointParam[];
  exampleBody?: string;
  exampleResponse?: string;
  enabled: boolean;
  totalCalls: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminEndpoint extends PublicEndpoint {
  sourceCode?: string;
  upstreamUrl?: string;
  staticPayload?: string;
  nativeHandlerId?: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  active: boolean;
  isSandbox: boolean;
  rateLimitPerMin: number;
  totalCalls: number;
  allowedEndpointIds: string[];
  expiresAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface RequestLogEntry {
  id: string;
  timestamp: string;
  endpointSlug: string;
  method: HttpMethod;
  statusCode: number;
  durationMs: number;
  keyName: string;
  keyId: string | null;
}

export interface AdminStatus {
  configured: boolean;
  envOverride: boolean;
  authenticated: boolean;
}
