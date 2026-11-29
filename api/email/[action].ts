import type { Request, Response } from 'express';
import { bookingEmailHandler, emailStatusHandler } from '../../server/bookingEmail.js';

export default function emailHandler(req: Request, res: Response) {
  const path = req.url?.split('?', 1)[0];
  switch (path) {
    case '/api/send-booking-email':
    case '/api/email/send':
      return bookingEmailHandler(req, res);
    case '/api/email-service-status':
    case '/api/email/status':
      return emailStatusHandler(req, res);
    default:
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'Unknown email endpoint' });
  }
}
