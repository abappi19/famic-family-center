import { CORS_HEADERS, CORS_METHODS } from '@famic/center/consts/http.const';
import { isAllowedOrigin } from '@famic/center/services/center-settings.service';

const ALLOW_HEADERS = CORS_HEADERS.join(', ');
const ALLOW_METHODS = CORS_METHODS.join(', ');

/** CORS as `@elysiajs/cors` sends it with app.ts's options. */
export function cors(request: Request, headers: Record<string, string>) {
  const origin = request.headers.get('origin') ?? '';
  headers.vary = 'Origin';
  if (isAllowedOrigin(origin)) headers['access-control-allow-origin'] = origin || '*';
  headers['access-control-allow-headers'] = ALLOW_HEADERS;
  const method =
    request.method === 'OPTIONS'
      ? request.headers.get('access-control-request-method')
      : request.method;
  if (method) headers['access-control-allow-methods'] = ALLOW_METHODS;
  const names = [...request.headers.keys()];
  headers['access-control-expose-headers'] = names.join(request.method === 'OPTIONS' ? ',' : ', ');
}
