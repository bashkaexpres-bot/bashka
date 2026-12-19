'use strict';
const { httpErr, sb, sameSecret, handler } = require('./_invoice');

// Nightly off-site backup. A Google script (tools/backup.gs) asks for each table, one page at a time, and saves the data
// to Google Drive. Read-only: this never changes anything. Uses the same secret as the daily email.
// File contents (PDFs, photos) are not included here; they stay in Supabase storage.
const TABLES = ['drivers', 'driver_dqf', 'driver_files', 'driver_mvr_reviews', 'driver_ch_queries', 'driver_dot_tests', 'driver_dot_violations',
  'da_program_items', 'da_inbox', 'fuel_tx', 'vehicles', 'trailers', 'jobs', 'customers', 'repair_invoices', 'repair_lines', 'vehicle_service',
  'vehicle_documents', 'receipts', 'equipment_purchases', 'open_work', 'open_work_claims', 'company_policies', 'driver_applications',
  'driver_info_submissions', 'contact_submissions', 'trip_inspections', 'payroll_routes', 'driver_shifts', 'daily_reports', 'dot_snapshots',
  'dot_reminders', 'activity_log', 'profiles'];
const PAGE = 1000;

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') throw httpErr(405, 'method', 'Use GET.');
  const secret = process.env.REMINDER_SECRET;
  if (!secret) throw httpErr(503, 'not_configured', 'REMINDER_SECRET is not set on the server.');
  if (!sameSecret(req.headers['x-reminder-secret'] || '', secret)) throw httpErr(401, 'unauthorized', 'Wrong secret.');
  const q = req.query || {};
  if (!q.table) return res.status(200).json({ tables: TABLES, page_size: PAGE });
  if (TABLES.indexOf(String(q.table)) < 0) throw httpErr(400, 'bad_table', 'That table is not in the backup list.');
  const page = Math.max(0, parseInt(q.page, 10) || 0);
  const r = await sb('/rest/v1/' + q.table + '?select=*&limit=' + PAGE + '&offset=' + page * PAGE);
  if (!r.ok) {
    if (r.status === 404 || r.status === 400) return res.status(200).json({ table: q.table, page, missing: true, rows: [], more: false });
    throw httpErr(502, 'read_failed', 'Could not read ' + q.table + '.');
  }
  const rows = await r.json();
  res.status(200).json({ table: q.table, page, rows, more: rows.length === PAGE });
});
module.exports._test = { TABLES, PAGE };
