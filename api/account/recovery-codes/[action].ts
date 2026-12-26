import type { Request, Response } from 'express';
import { makeSecurityCenterHandler } from '../../../server/securityCenter.mjs';
import { claimSecurityCenterUserBudget } from '../../../server/securityCenterBudget.js';
import { rateLimit, rateLimitLocalProbe } from '../../../server/rateLimit.js';
import { recoveryActiveHandler, recoveryConsumeHandler } from '../../../server/recoveryCodes.js';

const securityCenterHandler = makeSecurityCenterHandler({ userBudget: claimSecurityCenterUserBudget });
// Both mounts use the local bounded probe and fail-closed distributed POST budget.
const securityCenterLimit = rateLimit({ name: 'security-center', windowMs: 60_000, max: 60 });
const securityCenterProbeLimit = rateLimitLocalProbe({ name: 'security-center-probe', windowMs: 60_000, max: 60 });

export default function accountSecurityHandler(req: Request, res: Response) {
  const path = req.url?.split('?', 1)[0];

  switch (path) {
    case '/api/security-center':
    case '/api/account/recovery-codes/security-center':
      const limit = req.method === 'GET' || req.method === 'HEAD' ? securityCenterProbeLimit : securityCenterLimit;
      return limit(req, res, () => {
        void securityCenterHandler(req, res);
      });
    case '/api/account/recovery-codes/active':
      return recoveryActiveHandler(req, res);
    case '/api/account/recovery-codes/consume':
      return recoveryConsumeHandler(req, res);
    default:
      res.setHeader?.('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'Unknown API endpoint' });
  }
}
