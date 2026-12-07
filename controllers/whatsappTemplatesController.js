// Admin > WhatsApp: templates, sending and delivery logs, through the Aakash Dial gateway
// (docs: https://developers.aakashdial.com/docs/whatsapp/intro).
//
// Getting a template approved is two steps at the gateway: create it, then "link" it to Meta,
// which sends it to Meta for review. Creating answers 500 on the gateway's side for templates
// with variables (checked 2026-12-07); a template without variables is saved anyway. So after an
// error we look the name up, link it when it was saved, and otherwise tell staff to create it in
// the Aakash Dial panel; it then shows up here like any other template.
const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { str } = require('../utils/contentHelpers');
const { TEMPLATES, templateStatus, account, gw, sendCampaign, syncDeliveryStatus, nepalMobile } = require('../utils/whatsapp');

const dbReady = () => mongoose.connection.readyState === 1;
const notSetUp = (res) => (account() ? false : errorResponse(res, { statusCode: 503, message: 'WhatsApp is not set up: add AAKASH_WA_API_KEY and AAKASH_WA_APP_ID in the server settings.' }));
const gatewayError = (res, r, what) => errorResponse(res, { statusCode: r.status && r.status < 500 ? 400 : 502, message: `${what}: ${r.message}` });
const intId = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);

// {{1}}, {{2}} ... in a text, as numbers in order of appearance
const varsIn = (text) => [...String(text || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
const varCount = (text) => new Set(varsIn(text)).size;

const templateOut = (t) => ({
  id: t.templateId,
  name: t.templateName,
  category: String(t.category || '').toLowerCase(),
  language: t.language || '',
  type: t.templateType || 'TEXT',
  labels: t.templateLabels || '',
  body: t.body || '',
  header: t.template_header?.type && t.template_header.type !== 'none' ? { type: t.template_header.type, content: t.template_header.content || '' } : null,
  footer: t.footer || '',
  buttons: (t.buttons || []).map((b) => ({ type: b.type, label: b.label, value: b.value })),
  variables: (t.variables || []).map((v) => ({ key: v.key, value: v.value })),
  varCount: varCount(t.body),
  status: String(t.status || '').toUpperCase(),
  live: Boolean(t.live_status),
  rejectReason: t.reject_reason || '',
});

// Every template of the app (a few pages of 100)
const allTemplates = async (query = {}) => {
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const r = await gw('GET', 'template', { query: { ...query, page, limit: 100 } });
    if (!r.ok) return { ok: false, r };
    const rows = r.body?.data?.templates || [];
    out.push(...rows.map(templateOut));
    const pagesTotal = r.body?.data?.meta?.total_pages || r.body?.data?.meta?.last_page || 1;
    if (rows.length < 100 || page >= pagesTotal) break;
  }
  return { ok: true, templates: out };
};

// ---------- Templates ----------

// GET /whatsapp/templates?status=APPROVED&name=...
const listTemplates = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const status = ['PENDING', 'APPROVED', 'REJECTED', 'ERROR'].includes(String(req.query.status || '').toUpperCase()) ? String(req.query.status).toUpperCase() : undefined;
    const got = await allTemplates({ status, name: str(req.query.name, 100) || undefined });
    if (!got.ok) return gatewayError(res, got.r, 'Could not load the templates');
    const used = await templateStatus();
    const usedBy = (id) => used.filter((u) => u.templateId === id).map((u) => u.key);
    return successResponse(res, { data: { templates: got.templates.map((t) => ({ ...t, usedFor: usedBy(t.id) })), messages: used } });
  } catch (error) { next(error); }
};

// Checks a template from the admin form; answers { errors: [...], body } for the gateway
const BUTTON_TYPES = ['quick_reply', 'url', 'phone_number'];
const readTemplate = (input, { forUpdate = false } = {}) => {
  const errors = [];
  const name = str(input.name, 512).toLowerCase();
  const category = String(input.category || 'utility').toLowerCase();
  const language = str(input.language, 10) || 'en';
  const body = String(input.body || '').replace(/\r\n/g, '\n').trim();
  const footer = str(input.footer, 60);
  const headerText = str(input.headerText, 60);
  if (!forUpdate && !/^[a-z0-9_]{1,512}$/.test(name)) errors.push('Name: lower-case letters, numbers and _ only (no spaces).');
  if (!['utility', 'marketing'].includes(category)) errors.push('Category must be Utility or Marketing.');
  if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(language)) errors.push('Language must be a code such as en or ne.');
  if (!body) errors.push('The message text is empty.');
  if (body.length > 1024) errors.push('The message text is longer than 1024 characters.');
  const nums = varsIn(body);
  const distinct = [...new Set(nums)].sort((a, b) => a - b);
  if (distinct.some((n, i) => n !== i + 1)) errors.push('Variables must be numbered {{1}}, {{2}}, {{3}} ... without gaps.');
  // Meta's rule (the reason 423 and 426 were rejected): no variable at the very start or end
  const bare = body.replace(/[\s.!?,;:)"'…।]+$/u, '');
  if (/^\{\{\s*\d+\s*\}\}/.test(body) || /\{\{\s*\d+\s*\}\}$/.test(bare)) errors.push('A variable cannot be at the start or the end of the message. Add words before or after it.');
  if (/\{\{\s*\d+\s*\}\}\s*\{\{\s*\d+\s*\}\}/.test(body)) errors.push('Two variables cannot be side by side.');
  const samples = Array.isArray(input.samples) ? input.samples.map((s) => str(s, 200)) : [];
  distinct.forEach((n) => { if (!samples[n - 1]) errors.push(`Give a sample value for {{${n}}} (Meta checks it).`); });
  if (/\{\{/.test(headerText) || /\{\{/.test(footer)) errors.push('The header and footer cannot have variables.');
  const buttons = [];
  for (const b of (Array.isArray(input.buttons) ? input.buttons : []).slice(0, 3)) {
    const type = BUTTON_TYPES.includes(b?.type) ? b.type : null;
    const label = str(b?.label, 25);
    const value = str(b?.value, 2000);
    if (!type || !label) { errors.push('Each button needs a type and a label (up to 25 characters).'); continue; }
    if (type === 'url' && !/^https:\/\/\S+$/.test(value)) errors.push(`Button "${label}": the link must start with https://`);
    if (type === 'phone_number' && !/^\+\d{8,15}$/.test(value.replace(/[\s-]/g, ''))) errors.push(`Button "${label}": the phone number must look like +9779715157888`);
    buttons.push({ type, label, ...(type === 'quick_reply' ? { value: label } : { value: type === 'phone_number' ? value.replace(/[\s-]/g, '') : value, value_type: 'static' }) });
  }
  const gwBody = {
    ...(forUpdate ? {} : { templateName: name, category, language, templateLabels: str(input.labels, 100) || category }),
    templateType: 'TEXT',
    body,
    ...(footer ? { template_footer: footer } : {}),
    ...(headerText ? { template_header: { type: 'text', content: headerText } } : {}),
    ...(buttons.length ? { buttons } : {}),
    ...(distinct.length ? { variables: distinct.map((n) => ({ key: `{{${n}}}`, value: samples[n - 1] })) } : {}),
  };
  return { errors, name, body: gwBody };
};

// Send a saved template to Meta for review. "Already exists" means it was sent before: fine.
const linkToMeta = async (id) => {
  const r = await gw('POST', `template/${id}/link`);
  const msg = String(r.body?.data?.message || r.message || '');
  if (r.ok) return { linked: true, message: 'Sent to Meta for review.' };
  if (/already exists/i.test(msg)) return { linked: true, message: 'Already with Meta.' };
  return { linked: false, message: msg || 'Could not send it to Meta.' };
};

// POST /whatsapp/templates (superadmin): create and send for approval
const createTemplate = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const t = readTemplate(req.body || {});
    if (t.errors.length) return errorResponse(res, { statusCode: 400, message: t.errors[0], errors: t.errors });
    const existing = await allTemplates({ name: t.name });
    if (existing.ok && existing.templates.some((x) => x.name === t.name)) {
      return errorResponse(res, { statusCode: 409, message: `A template called "${t.name}" already exists. Choose another name.` });
    }
    const r = await gw('POST', 'template', { body: t.body, timeout: 25000 });
    let id = r.ok ? Number(r.body?.data?.template_id || r.body?.data?.templateId) || null : null;
    if (!id) {
      // The gateway sometimes saves the template and still answers an error: look it up
      const again = await allTemplates({ name: t.name });
      id = again.ok ? again.templates.find((x) => x.name === t.name)?.id || null : null;
    }
    if (!id) {
      return errorResponse(res, {
        statusCode: 502,
        message: `Aakash Dial could not create the template (${r.message}). Templates with variables have to be created in the Aakash Dial panel for now: copy the text from this form. It will then appear in this list.`,
      });
    }
    const link = await linkToMeta(id);
    return successResponse(res, {
      statusCode: 201,
      message: link.linked ? 'Template created and sent to Meta for approval. Approval usually takes from a few minutes to a day.' : `Template created (ID ${id}), but sending it to Meta failed: ${link.message} Use "Send to Meta" to try again.`,
      data: { templateId: id, linked: link.linked },
    });
  } catch (error) { next(error); }
};

// PUT /whatsapp/templates/:id (superadmin): fix a rejected template and send it again
const updateTemplate = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const id = intId(req.params.id);
    if (!id) return errorResponse(res, { statusCode: 400, message: 'Unknown template.' });
    const t = readTemplate(req.body || {}, { forUpdate: true });
    if (t.errors.length) return errorResponse(res, { statusCode: 400, message: t.errors[0], errors: t.errors });
    const r = await gw('PUT', `template/${id}`, { body: t.body, timeout: 25000 });
    if (!r.ok) return gatewayError(res, r, 'Could not update the template');
    const link = await linkToMeta(id);
    return successResponse(res, { message: link.linked ? 'Template updated and sent to Meta again.' : `Template updated. Sending it to Meta failed: ${link.message}`, data: { templateId: id, linked: link.linked } });
  } catch (error) { next(error); }
};

// POST /whatsapp/templates/:id/link (superadmin): send to Meta for review (again)
const linkTemplate = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const id = intId(req.params.id);
    if (!id) return errorResponse(res, { statusCode: 400, message: 'Unknown template.' });
    const link = await linkToMeta(id);
    if (!link.linked) return errorResponse(res, { statusCode: 502, message: link.message });
    return successResponse(res, { message: link.message, data: { templateId: id } });
  } catch (error) { next(error); }
};

// DELETE /whatsapp/templates/:id (superadmin). Also removed from Meta. Refused while a message uses it.
const deleteTemplate = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const id = intId(req.params.id);
    if (!id) return errorResponse(res, { statusCode: 400, message: 'Unknown template.' });
    const inUse = (await templateStatus()).filter((m) => m.templateId === id);
    if (inUse.length) {
      return errorResponse(res, { statusCode: 409, message: `This template is used for "${inUse.map((m) => m.label).join('", "')}". Choose another template for it first.` });
    }
    const r = await gw('DELETE', `template/${id}`);
    if (!r.ok) return gatewayError(res, r, 'Could not delete the template');
    return successResponse(res, { message: 'Template deleted.' });
  } catch (error) { next(error); }
};

// PUT /whatsapp/template-map { key, templateId } (superadmin): which template an automatic
// message uses. templateId: a number, 0 = off, null = use the server (.env / Vercel) setting.
const setTemplateMap = async (req, res, next) => {
  try {
    if (!dbReady()) return errorResponse(res, { statusCode: 503, message: 'The database is not available. Please try again shortly.' });
    const key = String(req.body?.key || '');
    const t = TEMPLATES[key];
    if (!t) return errorResponse(res, { statusCode: 400, message: 'Unknown message.' });
    const raw = req.body?.templateId;
    if (raw === null || raw === '' || raw === undefined) {
      await Setting.findOneAndUpdate({}, { $unset: { [`whatsappTemplateIds.${key}`]: 1 } }, { upsert: true, setDefaultsOnInsert: true });
      return successResponse(res, { message: `${t.label}: uses the server setting again.`, data: { messages: await templateStatus() } });
    }
    const id = intId(raw);
    if (id === null) return errorResponse(res, { statusCode: 400, message: 'Unknown template.' });
    if (id > 0) {
      if (notSetUp(res)) return;
      const got = await allTemplates();
      if (!got.ok) return gatewayError(res, got.r, 'Could not check the template');
      const tpl = got.templates.find((x) => x.id === id);
      if (!tpl) return errorResponse(res, { statusCode: 400, message: `Template ${id} does not exist.` });
      if (tpl.varCount !== t.vars.length) {
        return errorResponse(res, {
          statusCode: 400,
          message: `"${tpl.name}" has ${tpl.varCount} variable(s), but "${t.label}" fills ${t.vars.length}: ${t.vars.map((v, i) => `{{${i + 1}}} ${v}`).join(', ')}.`,
        });
      }
    }
    await Setting.findOneAndUpdate({}, { $set: { [`whatsappTemplateIds.${key}`]: id } }, { upsert: true, setDefaultsOnInsert: true });
    return successResponse(res, { message: id ? `${t.label}: uses template ${id}.` : `${t.label}: switched off.`, data: { messages: await templateStatus() } });
  } catch (error) { next(error); }
};

// ---------- Sending ----------

// POST /whatsapp/campaigns { templateId, numbers: [...], values: [...] }: an approved template to
// up to 50 numbers. Every number gets the same values. Each message costs credit.
const createCampaign = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const id = intId(req.body?.templateId);
    if (!id) return errorResponse(res, { statusCode: 400, message: 'Choose a template.' });
    const raw = Array.isArray(req.body?.numbers) ? req.body.numbers : String(req.body?.numbers || '').split(/[\s,;]+/);
    const numbers = raw.map((n) => String(n).trim()).filter(Boolean);
    if (!numbers.length) return errorResponse(res, { statusCode: 400, message: 'Add at least one number.' });
    if (numbers.length > 50) return errorResponse(res, { statusCode: 400, message: 'At most 50 numbers at a time.' });
    const bad = numbers.filter((n) => !nepalMobile(n));
    if (bad.length) return errorResponse(res, { statusCode: 400, message: `Not a Nepali mobile number: ${bad.slice(0, 3).join(', ')}` });
    const got = await allTemplates();
    if (!got.ok) return gatewayError(res, got.r, 'Could not check the template');
    const tpl = got.templates.find((x) => x.id === id);
    if (!tpl) return errorResponse(res, { statusCode: 400, message: `Template ${id} does not exist.` });
    if (tpl.status !== 'APPROVED') return errorResponse(res, { statusCode: 400, message: `"${tpl.name}" is not approved by Meta yet (${tpl.status || 'unknown'}).` });
    const values = (Array.isArray(req.body?.values) ? req.body.values : []).map((v) => str(v, 200));
    if (values.length < tpl.varCount || values.slice(0, tpl.varCount).some((v) => !v)) {
      return errorResponse(res, { statusCode: 400, message: `Fill in all ${tpl.varCount} variable(s).` });
    }
    const r = await sendCampaign({ templateId: id, templateName: tpl.name, templateText: tpl.body, numbers, values: values.slice(0, tpl.varCount), userId: req.user?._id || null });
    if (!r.ok) return errorResponse(res, { statusCode: r.status && r.status < 500 ? 400 : 502, message: `Not sent: ${r.message}` });
    return successResponse(res, {
      statusCode: 201,
      message: `Sent to ${r.sent} number(s)${r.skipped ? `; ${r.skipped} left out (replied STOP)` : ''}. Delivery shows in Delivery logs.`,
      data: { campaignId: r.campaignId, sent: r.sent, skipped: r.skipped },
    });
  } catch (error) { next(error); }
};

const pageQuery = (q) => ({ page: Math.max(1, Math.min(1000, parseInt(q.page, 10) || 1)), limit: Math.max(1, Math.min(100, parseInt(q.limit, 10) || 20)) });
const DELIVERY = ['pending', 'queued', 'processing', 'delivered', 'failed', 'refunded', 'drafted'];
const CAMPAIGN = ['inactive', 'active', 'paused', 'logged', 'completed', 'failed'];
const listOut = (d = {}) => ({ results: d.results || [], page: d.current_page || 1, lastPage: d.last_page || 1, total: d.total || 0 });

// GET /whatsapp/campaigns?status=&name=&page=
const listCampaigns = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const status = CAMPAIGN.includes(req.query.status) ? req.query.status : undefined;
    const r = await gw('GET', 'campaigns', { query: { ...pageQuery(req.query), status, name: str(req.query.name, 100) || undefined } });
    if (!r.ok) return gatewayError(res, r, 'Could not load the campaigns');
    const d = listOut(r.body?.data);
    d.results = d.results.map((c) => ({
      id: c.id, name: c.name, templateId: c.template_id, status: c.campaign_status || '', startAt: c.start_date_time || null,
      recipients: (c.info || []).length, credit: (c.info || []).reduce((s, i) => s + (Number(i.credit) || 0), 0),
      createdAt: c.created_at || null,
    }));
    return successResponse(res, { data: d });
  } catch (error) { next(error); }
};

const logOut = (l) => ({
  id: l.id, number: `+${l.country_code || '977'}${l.recipient_number || ''}`, status: l.status_label || '', credit: Number(l.credit) || 0,
  reason: l.status_label === 'failed' || l.status_label === 'refunded' ? String(l.response?.message || l.response?.error || '') : '',
  campaignId: l.campaign_id || null, campaignName: l.campaign_name || '', templateName: l.template_name || '', templateId: l.template_id || null,
  createdAt: l.created_at || null, updatedAt: l.updated_at || null,
});

// GET /whatsapp/campaigns/:id/logs
const campaignLogs = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const id = intId(req.params.id);
    if (!id) return errorResponse(res, { statusCode: 400, message: 'Unknown campaign.' });
    const r = await gw('GET', `campaigns/${id}/logs`, { query: pageQuery(req.query) });
    if (!r.ok) return gatewayError(res, r, 'Could not load the campaign');
    const d = r.body?.data || {};
    const c = d.campaignDetails || {};
    return successResponse(res, {
      data: {
        campaign: { id: c.id, name: c.name, templateName: c.template_name || c.template?.template_name || '', status: c.campaign_status || '', summary: c.logs_summary || {}, totalCredit: c.totalCredit ?? c.logs_summary?.total_credit ?? 0, createdAt: c.created_at || null },
        ...listOut({ ...d, results: (d.logs || []).map(logOut) }),
      },
    });
  } catch (error) { next(error); }
};

// GET /whatsapp/delivery-logs?status=delivered,failed&number=&from=&to=&templateId=&page=
// Also copies the latest delivered / failed answers onto the inbox messages.
const deliveryLogs = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const status = String(req.query.status || '').split(',').filter((s) => DELIVERY.includes(s)).join(',') || undefined;
    const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : undefined);
    const number = String(req.query.number || '').replace(/\D/g, '').slice(0, 15) || undefined;
    const r = await gw('GET', 'campaigns/logs', {
      query: { ...pageQuery(req.query), status, recipient_number: number, from: day(req.query.from), to: day(req.query.to), template_id: intId(req.query.templateId) || undefined },
    });
    if (!r.ok) return gatewayError(res, r, 'Could not load the delivery logs');
    syncDeliveryStatus().catch((e) => console.error('[WhatsApp] delivery sync:', e.message));
    const d = listOut(r.body?.data);
    d.results = d.results.map(logOut);
    return successResponse(res, { data: d });
  } catch (error) { next(error); }
};

// POST /whatsapp/delivery-sync: copy delivered / failed onto the inbox messages now
const syncDelivery = async (req, res, next) => {
  try {
    if (notSetUp(res)) return;
    const r = await syncDeliveryStatus();
    if (r.status === 'failed') return errorResponse(res, { statusCode: 502, message: `Could not read the delivery logs: ${r.reason}` });
    return successResponse(res, { message: `Delivery status updated (${r.updated} message(s) changed).`, data: r });
  } catch (error) { next(error); }
};

module.exports = {
  listTemplates, createTemplate, updateTemplate, linkTemplate, deleteTemplate, setTemplateMap,
  createCampaign, listCampaigns, campaignLogs, deliveryLogs, syncDelivery,
  readTemplate, varsIn,
};
