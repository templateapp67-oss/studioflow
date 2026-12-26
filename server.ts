import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { GoogleGenAI } from '@google/genai';

// The bundled CommonJS preview has no import.meta.url. Resolve the app root from
// the repository working directory there; keep the native ESM path for `tsx server.ts`.
const serverModulePath = typeof require === 'function'
  ? path.resolve(process.cwd(), 'server.ts')
  : fileURLToPath(import.meta.url);
const __dirname = path.dirname(serverModulePath);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

// Database layer with graceful in-memory fallback when PostgreSQL is unavailable
interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
}

interface DbLike {
  query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<QueryResult<T>>;
}

let db: DbLike;
if (process.env.DATABASE_URL) {
  try {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    pool.on('error', (err: Error) => {
      console.warn('[StudioFlow] PostgreSQL pool warning:', err.message);
    });
    db = pool as unknown as DbLike;
  } catch {
    console.warn('[StudioFlow] Database unavailable — using in-memory store');
    db = { query: async () => ({ rows: [] }) };
  }
} else {
  db = { query: async () => ({ rows: [] }) };
}

// In-memory fallback stores (ephemeral across container restarts)
interface DemoLead {
  id: string;
  salonName: string;
  ownerName: string;
  phone: string;
  city: string;
  email?: string;
  createdAt: string;
}

interface BookingRecord {
  id: string;
  salonSlug: string;
  salonName: string;
  serviceName: string;
  priceInr: number;
  depositInr: number;
  customerName: string;
  customerPhone: string;
  date: string;
  time: string;
  status: 'confirmed' | 'pending_deposit';
  createdAt: string;
}

interface PublishedSite {
  slug: string;
  templateId: string;
  salonName: string;
  city: string;
  tagline: string;
  phone: string;
  services: Array<{ name: string; priceInr: number; durationMin: number }>;
  updatedAt: string;
}

const demoLeads: DemoLead[] = [];
const bookings: BookingRecord[] = [];
const publishedSites = new Map<string, PublishedSite>();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    return new GoogleGenAI({ apiKey });
  } catch {
    return null;
  }
}

async function createAppServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      await db.query('SELECT 1');
    } catch {
      // In-memory fallback active
    }
    res.json({
      ok: true,
      status: 'ok',
      commit: process.env.STUDIOFLOW_GIT_COMMIT || process.env.GITHUB_SHA || process.env.RENDER_GIT_COMMIT || null,
      service: 'nexora-salonos',
      mode: isProd ? 'production' : 'development',
    });
  });

  // Demo lead submission & retrieval
  app.post('/api/nexora-demo-lead', (req: Request, res: Response) => {
    const { salonName, ownerName, phone, city, email } = req.body ?? {};
    if (!salonName || !phone) {
      return res.status(400).json({ error: 'Salon name and phone number are required.' });
    }
    const lead: DemoLead = {
      id: `lead_${Date.now()}`,
      salonName: String(salonName).trim(),
      ownerName: String(ownerName || 'Salon Owner').trim(),
      phone: String(phone).trim(),
      city: String(city || 'Jaipur').trim(),
      email: email ? String(email).trim() : undefined,
      createdAt: new Date().toISOString(),
    };
    demoLeads.unshift(lead);
    return res.status(201).json({ ok: true, lead });
  });

  app.get('/api/nexora-demo-leads', (_req: Request, res: Response) => {
    res.json({ leads: demoLeads });
  });

  // 25% booking deposit calculator & reservation endpoint
  app.get('/api/booking-deposit', (req: Request, res: Response) => {
    const totalInr = Math.max(0, Number(req.query.totalInr || req.query.amount || 0));
    const depositInr = Math.round(totalInr * 0.25);
    res.json({
      totalInr,
      depositPercent: 25,
      depositInr,
      balanceAtVenueInr: Math.max(0, totalInr - depositInr),
    });
  });

  app.post('/api/booking-deposit', (req: Request, res: Response) => {
    const { salonSlug, salonName, serviceName, priceInr, customerName, customerPhone, date, time } = req.body ?? {};
    if (!salonName || !serviceName || !customerName || !customerPhone) {
      return res.status(400).json({ error: 'Missing required booking fields.' });
    }
    const total = Math.max(0, Number(priceInr || 0));
    const depositInr = Math.round(total * 0.25);
    const record: BookingRecord = {
      id: `bk_${Date.now()}`,
      salonSlug: String(salonSlug || 'demo-salon'),
      salonName: String(salonName),
      serviceName: String(serviceName),
      priceInr: total,
      depositInr,
      customerName: String(customerName),
      customerPhone: String(customerPhone),
      date: String(date || new Date().toISOString().slice(0, 10)),
      time: String(time || '11:00 AM'),
      status: 'confirmed',
      createdAt: new Date().toISOString(),
    };
    bookings.unshift(record);
    return res.status(201).json({ ok: true, booking: record });
  });

  app.get('/api/bookings', (_req: Request, res: Response) => {
    res.json({ bookings });
  });

  // Published storefront persistence (in-memory)
  app.get('/api/storefront', (req: Request, res: Response) => {
    const slug = String(req.query.site || req.query.slug || '').trim().toLowerCase();
    if (!slug) {
      return res.status(400).json({ error: 'Missing site slug' });
    }
    const site = publishedSites.get(slug);
    if (!site) {
      return res.status(404).json({ error: 'Storefront not found', slug });
    }
    return res.json({ site });
  });

  app.post('/api/storefront', (req: Request, res: Response) => {
    const { slug, templateId, salonName, city, tagline, phone, services } = req.body ?? {};
    const cleanSlug = String(slug || salonName || 'my-salon')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'my-salon';
    const site: PublishedSite = {
      slug: cleanSlug,
      templateId: String(templateId || '01'),
      salonName: String(salonName || 'My Salon'),
      city: String(city || 'Jaipur'),
      tagline: String(tagline || 'Crafted care for hair, skin and rituals.'),
      phone: String(phone || '+91 98290 00000'),
      services: Array.isArray(services) ? services : [],
      updatedAt: new Date().toISOString(),
    };
    publishedSites.set(cleanSlug, site);
    return res.json({ ok: true, site });
  });

  // Server-side AI copy generation with honest local fallback
  app.post(['/api/onboarding-copy', '/api/generate-bio', '/api/generate-promo-copy'], async (req: Request, res: Response) => {
    const { salonName, category, city } = req.body ?? {};
    const safeName = String(salonName || 'Your Salon').trim();
    const safeCategory = String(category || 'Beauty Salon').trim();
    const safeCity = String(city || 'Jaipur').trim();

    const ai = getGeminiClient();
    if (ai) {
      try {
        const model = process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash';
        const response = await ai.models.generateContent({
          model,
          contents: `Write a concise, warm 2-sentence website introduction and 1 short tagline (max 8 words) for an Indian ${safeCategory} named "${safeName}" in ${safeCity}. Return valid JSON with keys "tagline" and "bio".`,
          config: { responseMimeType: 'application/json' },
        });
        const parsed = JSON.parse(response.text || '{}');
        if (parsed.tagline && parsed.bio) {
          return res.json({ source: 'ai', tagline: parsed.tagline, bio: parsed.bio });
        }
      } catch (err) {
        console.warn('[StudioFlow] Gemini fallback active:', err instanceof Error ? err.message : String(err));
      }
    }

    return res.json({
      source: 'local-fallback',
      tagline: `Signature ${safeCategory.toLowerCase()} rituals in ${safeCity}`,
      bio: `${safeName} brings thoughtful ${safeCategory.toLowerCase()} services, transparent pricing and effortless online appointment booking to guests across ${safeCity}.`,
    });
  });

  // Client error logging (no-op sink)
  app.post('/api/client-error', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  // Email & staff invite status stubs
  app.get('/api/staff-invite-status', (_req: Request, res: Response) => {
    res.json({ configured: false, mode: 'local' });
  });

  app.post('/api/send-staff-invite', (req: Request, res: Response) => {
    const { email, role } = req.body ?? {};
    res.json({ ok: true, queued: false, message: `Invite recorded for ${email || 'staff'} (${role || 'stylist'}) in local preview mode.` });
  });

  app.get('/api/sitemap.xml', (_req: Request, res: Response) => {
    res.type('application/xml').send(
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://nexorasalon.online/</loc></url></urlset>',
    );
  });

  // Serve static assets from public/
  const publicDir = path.resolve(__dirname, 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir, { index: false }));
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req: Request, res: Response, next) => {
      try {
        const url = req.originalUrl;
        const htmlFile = url.startsWith('/login') || url.startsWith('/sign-in') || url.startsWith('/sign-up')
          ? 'login.html'
          : 'index.html';
        const templatePath = path.resolve(__dirname, htmlFile);
        const rawHtml = fs.readFileSync(templatePath, 'utf-8');
        const html = await vite.transformIndexHtml(url, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req: Request, res: Response) => {
      const loginPath = path.join(distDir, 'login.html');
      const indexPath = path.join(distDir, 'index.html');
      if ((req.path.startsWith('/login') || req.path.startsWith('/sign-in') || req.path.startsWith('/sign-up')) && fs.existsSync(loginPath)) {
        return res.sendFile(loginPath);
      }
      return res.sendFile(indexPath);
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`NEXORA SalonOS server running at http://${HOST}:${PORT}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
