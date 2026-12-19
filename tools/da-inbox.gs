// Bashka Express — test results from email (Google Apps Script)
// Every 15 minutes it looks for new emails from Back to Health (dotbacktohealth@gmail.com) with a PDF, reads the PDF, and sends it to the portal.
// The portal keeps only drug test reports (anything else is ignored) and puts them on Driver Compliance > Test Results for you to confirm.
// A positive, refusal or cancelled result also sends you an urgent email right away.
//
// Setup: 1) Services (+) > add "Drive API" (v3).  2) Project Settings > Script properties > add REMINDER_SECRET (same value as on Vercel).
//        3) Run setup() once and allow access.

const ENDPOINT = 'https://bashka-three.vercel.app/api/da-inbox';
const SEND_TO = 'ali@bashkaexpress.com';
const DONE_LABEL = 'Bashka-Imported';
// Only emails from Back to Health are read. To change it, add a script property named SEARCH.
const DEFAULT_SEARCH = 'from:dotbacktohealth@gmail.com has:attachment filename:pdf newer_than:7d';

function checkResults() {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('REMINDER_SECRET');
  if (!secret) throw new Error('Add the REMINDER_SECRET script property first.');
  const label = GmailApp.getUserLabelByName(DONE_LABEL) || GmailApp.createLabel(DONE_LABEL);
  const query = (props.getProperty('SEARCH') || DEFAULT_SEARCH) + ' -label:' + DONE_LABEL;
  const threads = GmailApp.search(query, 0, 30);
  const problems = [];
  threads.forEach(function (th) {
    let allOk = true;
    th.getMessages().forEach(function (msg) {
      msg.getAttachments().forEach(function (att) {
        if (att.getContentType() !== 'application/pdf' && !/\.pdf$/i.test(att.getName())) return;
        if (att.getSize() > 8 * 1024 * 1024) return;
        try {
          const text = pdfText(att);
          const body = { message_id: msg.getId(), from: msg.getFrom(), subject: msg.getSubject(), received: msg.getDate().toISOString(), file_name: att.getName(), text: text, pdf_base64: Utilities.base64Encode(att.getBytes()) };
          const r = UrlFetchApp.fetch(ENDPOINT, { method: 'post', contentType: 'application/json', headers: { 'x-reminder-secret': secret }, payload: JSON.stringify(body), muteHttpExceptions: true });
          if (r.getResponseCode() !== 200) { allOk = false; problems.push(att.getName() + ': code ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 150)); return; }
          const o = JSON.parse(r.getContentText());
          if (o.urgent) MailApp.sendEmail(SEND_TO, 'URGENT: ' + String(o.result).toUpperCase() + ' drug test result' + (o.driver ? ' for ' + o.driver : ''), 'A ' + o.result + ' result just arrived' + (o.driver ? ' for ' + o.driver : ' (driver not matched: ' + o.donor + ')') + '.\n\nIf positive or a refusal, the driver must be removed from driving now. Open the portal > Driver Compliance > Test Results: https://bashka-three.vercel.app');
        } catch (e) { allOk = false; problems.push(att.getName() + ': ' + e.message); }
      });
    });
    if (allOk) th.addLabel(label);
  });
  if (problems.length) MailApp.sendEmail(SEND_TO, 'Test results import had a problem', problems.slice(0, 5).join('\n'));
}

// Turns a PDF into text using Google's built-in reading (OCR). The temporary copy is deleted right away.
function pdfText(blob) {
  const f = Drive.Files.create({ name: 'tmp-result', mimeType: 'application/vnd.google-apps.document' }, blob.copyBlob().setContentType('application/pdf'), { ocrLanguage: 'en' });
  try { return DocumentApp.openById(f.id).getBody().getText(); } finally { try { Drive.Files.remove(f.id); } catch (e) { } }
}

// Run this once. It sets the 15-minute check.
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'checkResults') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkResults').timeBased().everyMinutes(15).create();
}
