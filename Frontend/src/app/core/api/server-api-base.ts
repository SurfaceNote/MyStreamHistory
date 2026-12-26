import { environment } from '../../../environments/environment';

/** Address of the public API for requests made by the SSR server. */
export const apiBase = process.env['API_BASE_URL'] || process.env['CONTENT_API_URL'] || environment.api_url;
