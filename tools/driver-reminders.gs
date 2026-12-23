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

// ---- Midnight route email: who has which route tonight, and which routes have no driver. ----
const ROUTE_ENDPOINT = 'https://bashka-three.vercel.app/api/route-night';

function sendRouteNight() {
  const secret = PropertiesService.getScriptProperties().getProperty('REMINDER_SECRET');
  if (!secret) throw new Error('Add the REMINDER_SECRET script property first.');
  const r = UrlFetchApp.fetch(ROUTE_ENDPOINT, { method: 'get', headers: { 'x-reminder-secret': secret }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) {
    MailApp.sendEmail(SEND_TO, 'Midnight route email could not run', 'The route check failed (code ' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
    return;
  }
  const o = JSON.parse(r.getContentText());
  if (!o.send) return;            // weekend
  MailApp.sendEmail(SEND_TO, o.subject, o.text);
}

// Run this once. It sets the check for about 12:10 AM every night (weekends send nothing).
function setupRouteNight() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendRouteNight') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendRouteNight').timeBased().everyDays(1).atHour(0).nearMinute(10).create();
}

// ---- Breakdown alerts to the phone (emails each new breakdown within about a minute) ----
const BREAKDOWN_ENDPOINT = 'https://bashka-three.vercel.app/api/breakdown-alert';
function checkBreakdowns() {
  const secret = PropertiesService.getScriptProperties().getProperty('REMINDER_SECRET');
  if (!secret) throw new Error('Add the REMINDER_SECRET script property first.');
  const r = UrlFetchApp.fetch(BREAKDOWN_ENDPOINT, { method: 'get', headers: { 'x-reminder-secret': secret }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return; // stay quiet; it tries again next minute
  const o = JSON.parse(r.getContentText());
  (o.emails || []).forEach(function (m) { MailApp.sendEmail(SEND_TO, m.subject, m.text); });
}
function setupBreakdowns() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'checkBreakdowns') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkBreakdowns').timeBased().everyMinutes(1).create();
}
