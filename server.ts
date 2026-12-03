import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';

import {
  isAllowedNotifyOrigin,
  isAuthorizedIdentityLookupUser,
  OrderNotifyRateLimiter,
  validateOrderNotifyPayload,
  type IdentityLookupUser,
} from './server/orderNotifyGuard';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const orderNotifyLimiter = new OrderNotifyRateLimiter();

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim() || '';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  const from = process.env.SMTP_FROM?.trim() || user;
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL?.trim() || 'Alaa.moagaza2016@gmail.com';

  const configured = Boolean(host && user && pass && Number.isFinite(port));
  return { configured, host, port, user, pass, from, adminEmail };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getFirebaseApiKey(): string | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { apiKey?: string };
    return raw.apiKey || null;
  } catch {
    return null;
  }
}

async function verifyAdminFirebaseToken(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return false;

  const apiKey = getFirebaseApiKey();
  if (!apiKey) return false;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return false;
    const data = (await resp.json()) as {
      users?: IdentityLookupUser[];
    };
    return isAuthorizedIdentityLookupUser(data.users?.[0]);
  } catch {
    return false;
  }
}

function extractClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/email/status', (_req, res) => {
    const smtp = getSmtpConfig();
    const maskedRecipient = smtp.adminEmail.replace(/(^.).*(@.*$)/, '$1***$2');
    res.json({
      configured: smtp.configured,
      mode: smtp.configured ? 'smtp' : 'unconfigured',
      recipientHint: smtp.configured ? maskedRecipient : undefined,
    });
  });

  app.post('/api/orders/notify', async (req, res) => {
    if (
      !isAllowedNotifyOrigin(
        req.headers.origin,
        req.headers.referer,
        process.env.APP_URL
      )
    ) {
      res.status(403).json({ sent: false, error: 'FORBIDDEN_ORIGIN' });
      return;
    }

    const validation = validateOrderNotifyPayload(req.body);
    if (validation.ok === false) {
      res.status(400).json({ sent: false, error: validation.error });
      return;
    }
    const order = validation.data;

    const rateResult = orderNotifyLimiter.checkAndConsume(
      extractClientIp(req),
      order.orderNumber
    );
    if (rateResult.allowed === false) {
      res.status(429).json({ sent: false, error: rateResult.reason });
      return;
    }

    const smtp = getSmtpConfig();
    if (!smtp.configured) {
      res.json({
        sent: false,
        configured: false,
        reason: 'EMAIL_NOT_CONFIGURED',
      });
      return;
    }

    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: {
          user: smtp.user,
          pass: smtp.pass,
        },
      });

      const storeName = order.storeNameAr;
      const itemsHtml = order.items
        .map(
          (item) => `
          <tr>
            <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(item.name)}</td>
            <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${item.quantity} × ${escapeHtml(item.unit)}</td>
            <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${item.unitPrice} ج.م</td>
            <td style="padding:8px;border-bottom:1px solid #e5e7eb;font-weight:bold;">${item.lineTotal} ج.م</td>
          </tr>`
        )
        .join('');

      const html = `
        <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:640px;margin:0 auto;padding:20px;background:#fafaf4;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="color:#F97316;margin-top:0;">طلب جديد في ${escapeHtml(storeName)}</h2>
          <p style="font-size:15px;">رقم الطلب: <strong>${escapeHtml(order.orderNumber)}</strong></p>
          <div style="background:#ffffff;padding:14px;border-radius:8px;margin-bottom:16px;">
            <p style="margin:4px 0;"><strong>العميل:</strong> ${escapeHtml(order.customerName)}</p>
            <p style="margin:4px 0;"><strong>الموبايل:</strong> ${escapeHtml(order.customerPhone)}</p>
            <p style="margin:4px 0;"><strong>المنطقة:</strong> ${escapeHtml(order.deliveryArea)}</p>
            <p style="margin:4px 0;"><strong>العنوان:</strong> ${escapeHtml(order.deliveryAddress)}</p>
            ${order.landmark ? `<p style="margin:4px 0;"><strong>علامة مميزة:</strong> ${escapeHtml(order.landmark)}</p>` : ''}
            ${order.preferredDeliveryTime ? `<p style="margin:4px 0;"><strong>الوقت المفضل:</strong> ${escapeHtml(order.preferredDeliveryTime)}</p>` : ''}
            ${order.notes ? `<p style="margin:4px 0;"><strong>ملاحظات:</strong> ${escapeHtml(order.notes)}</p>` : ''}
          </div>
          <table style="width:100%;border-collapse:collapse;background:#ffffff;border-radius:8px;overflow:hidden;">
            <thead>
              <tr style="background:#14181E;color:#ffffff;text-align:right;">
                <th style="padding:8px;">المنتج</th>
                <th style="padding:8px;">الكمية</th>
                <th style="padding:8px;">السعر</th>
                <th style="padding:8px;">الإجمالي</th>
              </tr>
            </thead>
            <tbody>${itemsHtml}</tbody>
          </table>
          <div style="margin-top:16px;font-size:15px;">
            <p style="margin:4px 0;">المجموع الفرعي: ${order.subtotal} ج.م</p>
            <p style="margin:4px 0;">رسوم التوصيل: ${order.deliveryFee} ج.م</p>
            <p style="margin:8px 0;font-size:18px;color:#F97316;"><strong>الإجمالي النهائي: ${order.total} ج.م (الدفع عند الاستلام)</strong></p>
          </div>
        </div>
      `;

      await transporter.sendMail({
        from: smtp.from,
        to: smtp.adminEmail,
        subject: `طلب جديد #${order.orderNumber} — ${storeName}`,
        html,
      });

      res.json({ sent: true, configured: true, mode: 'smtp' });
    } catch (error) {
      console.error('Order notification email failed:', error);
      res.status(502).json({
        sent: false,
        configured: true,
        reason: 'EMAIL_DELIVERY_FAILED',
      });
    }
  });

  app.post('/api/email/test', async (req, res) => {
    const isAdmin = await verifyAdminFirebaseToken(req.headers.authorization);
    if (!isAdmin) {
      res.status(401).json({ sent: false, error: 'UNAUTHORIZED' });
      return;
    }

    const smtp = getSmtpConfig();
    if (!smtp.configured) {
      res.json({ sent: false, configured: false, reason: 'EMAIL_NOT_CONFIGURED' });
      return;
    }

    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: {
          user: smtp.user,
          pass: smtp.pass,
        },
      });

      await transporter.sendMail({
        from: smtp.from,
        to: smtp.adminEmail,
        subject: 'رسالة اختبار — إشعارات الصفا ماركت',
        text: 'تم التحقق من إعدادات البريد الإلكتروني لإشعارات الطلبات الجديدة في الصفا ماركت بنجاح.',
      });

      res.json({ sent: true, configured: true });
    } catch (error) {
      console.error('Test email failed:', error);
      res.status(502).json({ sent: false, configured: true, reason: 'EMAIL_DELIVERY_FAILED' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Al Safa Market server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
