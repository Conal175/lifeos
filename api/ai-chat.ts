import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAiRequest } from '../server/ai';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleAiRequest(req, res);
}
