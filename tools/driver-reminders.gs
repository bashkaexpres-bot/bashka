// Bashka Express — driver compliance reminder (Google Apps Script)
// Every morning it asks the portal what is missing, overdue or about to expire, and emails you only if there is something.
// Setup: Project Settings > Script properties > add REMINDER_SECRET (same value as on Vercel). Then run setup() once.

const ENDPOINT = 'https://bashka-three.vercel.app/api/driver-reminders';
const SEND_TO = 'ali@bashkaexpress.com';

function sendReminder() {
  const secret = PropertiesService.getScriptProperties().getProperty('REMINDER_SECRET');
  if (!secret) throw new Error('Add the REMINDER_SECRET script property first.');
  const r = UrlFetchApp.fetch(ENDPOINT, { method: 'get', headers: { 'x-reminder-secret': secret }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) {
    MailApp.sendEmail(SEND_TO, 'Driver compliance reminder could not run', 'The morning check failed (code ' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
    return;
  }
  const o = JSON.parse(r.getContentText());
  if (!o.send) return;            // nothing needs you today
  MailApp.sendEmail(SEND_TO, o.subject, o.text);
}

// Run this once. It sets the daily 7 AM check.
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendReminder') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendReminder').timeBased().everyDays(1).atHour(7).create();
}
