import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleGoogleCalendarRequest } from '../../server/google-calendar.js';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleGoogleCalendarRequest(req, res, process.env, true);
}
