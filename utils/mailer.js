// Sends email through Microsoft 365 (Microsoft Graph, app-only sign-in).
// Off unless MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and MS_MAIL_FROM are all set.
const GRAPH = 'https://graph.microsoft.com/v1.0';

const config = () => {
  const { MS_TENANT_ID: tenant, MS_CLIENT_ID: clientId, MS_CLIENT_SECRET: secret, MS_MAIL_FROM: from } = process.env;
  return tenant && clientId && secret && from ? { tenant, clientId, secret, from } : null;
};

// Access tokens last about an hour; reuse one while it has at least 2 minutes left
let cached = { token: '', expiresAt: 0 };

const getToken = async (cfg) => {
  if (cached.token && cached.expiresAt - Date.now() > 120000) return cached.token;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.secret,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
    signal: AbortSignal.timeout(8000),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.access_token) {
    throw new Error(`Microsoft sign-in failed: ${body.error || res.status} ${String(body.error_description || '').split('\r\n')[0]}`.trim());
  }
  cached = { token: body.access_token, expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000 };
  return cached.token;
};

const list = (addresses) => (addresses || []).filter(Boolean).map((address) => ({ emailAddress: { address } }));

// { to: [], cc: [], bcc: [], subject, html, replyTo } -> resolves when Microsoft accepts it; throws otherwise
const sendMail = async ({ to, cc, bcc, subject, html, replyTo }) => {
  const cfg = config();
  if (!cfg) throw new Error('Email is not set up on the server (Microsoft 365 details missing).');
  if (!to?.length) throw new Error('No recipient');
  const token = await getToken(cfg);
  const res = await fetch(`${GRAPH}/users/${encodeURIComponent(cfg.from)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: String(subject || '').slice(0, 250),
        body: { contentType: 'HTML', content: html },
        toRecipients: list(to),
        ccRecipients: list(cc),
        bccRecipients: list(bcc),
        ...(replyTo ? { replyTo: list([replyTo]) } : {}),
      },
      saveToSentItems: true,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (res.status !== 202) {
    if (res.status === 401) cached = { token: '', expiresAt: 0 };
    const body = await res.json().catch(() => ({}));
    throw new Error(`Microsoft refused the email: ${res.status} ${body.error?.message || ''}`.trim());
  }
};

const fromAddress = () => config()?.from || '';

module.exports = { sendMail, config, fromAddress };
