import nodemailer from 'nodemailer';
import { verifyAdminRequest } from '../authMiddleware.js';
import {
  getClientIp,
  getHeader,
  sendApiError,
  type ApiRequest,
  type ApiResponse,
} from '../httpTypes.js';
import {
  isAllowedNotifyOrigin,
  OrderNotifyRateLimiter,
  validateOrderNotifyPayload,
} from '../orderNotifyGuard.js';
import { getPrimaryOwnerEmail } from '../rbacLogic.js';

const orderNotifyLimiter = new OrderNotifyRateLimiter();

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim() || '';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  const from = process.env.SMTP_FROM?.trim() || user;
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL?.trim() || getPrimaryOwnerEmail();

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

export async function handleEmailStatus(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  const smtp = getSmtpConfig();
  const maskedRecipient = smtp.adminEmail.replace(/(^.).*(@.*$)/, '$1***$2');
  res.status(200).json({
    configured: smtp.configured,
    mode: smtp.configured ? 'smtp' : 'unconfigured',
    recipientHint: smtp.configured ? maskedRecipient : undefined,
  });
}

export async function handleOrderNotify(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ sent: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  if (
    !isAllowedNotifyOrigin(
      getHeader(req, 'origin'),
      getHeader(req, 'referer'),
      process.env.APP_URL,
      getHeader(req, 'x-forwarded-host') || getHeader(req, 'host')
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

  const rateResult = orderNotifyLimiter.checkAndConsume(getClientIp(req), order.orderNumber);
  if (rateResult.allowed === false) {
    res.status(429).json({ sent: false, error: rateResult.reason });
    return;
  }

  const smtp = getSmtpConfig();
  if (!smtp.configured) {
    res.status(200).json({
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
          ${
            order.couponDiscount > 0
              ? `<p style="margin:4px 0;color:#15803d;">خصم الكوبون (${escapeHtml(order.couponCode || 'COUPON')}): -${order.couponDiscount} ج.م</p>`
              : ''
          }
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

    res.status(200).json({ sent: true, configured: true, mode: 'smtp' });
  } catch (error) {
    console.error('Order notification email failed:', error);
    res.status(502).json({
      sent: false,
      configured: true,
      reason: 'EMAIL_DELIVERY_FAILED',
    });
  }
}

export async function handleEmailTest(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ sent: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    await verifyAdminRequest(req);
  } catch (err) {
    sendApiError(res, err);
    return;
  }

  const smtp = getSmtpConfig();
  if (!smtp.configured) {
    res.status(200).json({ sent: false, configured: false, reason: 'EMAIL_NOT_CONFIGURED' });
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

    res.status(200).json({ sent: true, configured: true });
  } catch (error) {
    console.error('Test email failed:', error);
    res.status(502).json({ sent: false, configured: true, reason: 'EMAIL_DELIVERY_FAILED' });
  }
}
