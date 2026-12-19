'use strict';
const { httpErr, sb, sameSecret, handler } = require('./_invoice');
const C = require('../driver-compliance-core.js');

// Receives one drug test report (PDF text + the PDF) from the Google script (tools/da-inbox.gs).
// Reads it, matches it to a driver and saves it on the "Test Results" list for you to confirm. It never changes a driver's record by itself.
module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw httpErr(405, 'method', 'Use POST.');
  const secret = process.env.REMINDER_SECRET;
  if (!secret) throw httpErr(503, 'not_configured', 'REMINDER_SECRET is not set on the server.');
  if (!sameSecret(req.headers['x-reminder-secret'] || '', secret)) throw httpErr(401, 'unauthorized', 'Wrong secret.');
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  if (!b.message_id || typeof b.text !== 'string') throw httpErr(400, 'bad_request', 'message_id and text are required.');
  const p = C.parseMroReport(b.text);
  if (!p.isMro) return res.status(200).json({ ignored: true });
  const key = String(b.message_id) + ':' + String(b.file_name || 'report.pdf');
  const dup = await sb('/rest/v1/da_inbox?select=id&source_key=eq.' + encodeURIComponent(key));
  if (!dup.ok) throw httpErr(502, 'read_failed', 'Could not read the results list. Has tools/da-inbox.sql been run?');
  if ((await dup.json()).length) return res.status(200).json({ duplicate: true });

  const dr = await sb('/rest/v1/drivers?select=id,full_name,status&limit=2000');
  if (!dr.ok) throw httpErr(502, 'read_failed', 'Could not read drivers.');
  const m = p.last ? C.matchDriver(p.last, p.first, await dr.json()) : { candidates: [] };
  const problems = p.problems.slice();
  if (!m.driver) problems.push(m.candidates && m.candidates.length > 1 ? 'More than one driver matches this name' : 'No driver matches this name');

  let filePath = null;
  if (b.pdf_base64) {
    const safe = key.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120);
    filePath = 'da-inbox/' + safe;
    const up = await sb('/storage/v1/object/driver-documents/' + filePath, { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'x-upsert': 'true' }, body: Buffer.from(String(b.pdf_base64), 'base64') });
    if (!up.ok) { filePath = null; problems.push('The PDF could not be saved'); }
  }
  const urgent = ['positive', 'refusal', 'cancelled'].indexOf(p.result) > -1;
  const status = p.ok && m.driver && !problems.length ? 'new' : 'needs_look';
  const parsed = { name: p.name, last: p.last, first: p.first, kind: p.kind, reason: p.reason, result: p.result, collection: p.collection, verified: p.verified, specimen: p.specimen, problems: problems, candidates: (m.candidates || []).map((d) => d.id) };
  const row = { source_key: key, received_at: b.received || null, from_addr: String(b.from || '').slice(0, 200), subject: String(b.subject || '').slice(0, 300), file_name: b.file_name || null, file_path: filePath, parsed, driver_id: m.driver ? m.driver.id : null, status, urgent: urgent || false };
  const ins = await sb('/rest/v1/da_inbox', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(row) });
  if (!ins.ok) throw httpErr(502, 'save_failed', 'Could not save the result: ' + (await ins.text()).slice(0, 200));
  const saved = (await ins.json())[0];
  res.status(200).json({ id: saved.id, status, urgent, result: p.result, kind: p.kind, driver: m.driver ? m.driver.full_name : null, donor: p.name, problems });
});
