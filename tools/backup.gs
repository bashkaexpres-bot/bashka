// Bashka Express - nightly backup (Google Apps Script)
// Every night it copies your portal data into Google Drive (folder "Bashka Backups", one folder per day) and keeps 30 days.
// Setup: Script properties > add REMINDER_SECRET (same value as on Vercel). Run setup() once, then approve the permissions.
// It emails ali@bashkaexpress.com only if the backup fails.

const BASE = 'https://bashka-three.vercel.app/api/backup';
const SEND_TO = 'ali@bashkaexpress.com';
const KEEP_DAYS = 30;

function call_(secret, qs) {
  const r = UrlFetchApp.fetch(BASE + qs, { method: 'get', headers: { 'x-reminder-secret': secret }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Backup request failed (' + r.getResponseCode() + ') ' + qs + ': ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}

function nightlyBackup() {
  const secret = PropertiesService.getScriptProperties().getProperty('REMINDER_SECRET');
  if (!secret) throw new Error('Add the REMINDER_SECRET script property first.');
  try {
    const list = call_(secret, '').tables;
    const day = Utilities.formatDate(new Date(), 'America/Chicago', 'yyyy-MM-dd');
    const root = getOrCreate_(DriveApp.getRootFolder(), 'Bashka Backups');
    const dayFolder = getOrCreate_(root, day);
    const summary = [];
    list.forEach(function (t) {
      let rows = [], page = 0, missing = false;
      for (;;) {
        const o = call_(secret, '?table=' + t + '&page=' + page);
        if (o.missing) { missing = true; break; }
        rows = rows.concat(o.rows);
        if (!o.more || page > 200) break;
        page++;
      }
      if (missing) { summary.push(t + ': (no such table, skipped)'); return; }
      const name = t + '.json';
      const old = dayFolder.getFilesByName(name); while (old.hasNext()) old.next().setTrashed(true);
      dayFolder.createFile(name, JSON.stringify(rows), MimeType.PLAIN_TEXT);
      summary.push(t + ': ' + rows.length);
    });
    dayFolder.createFile('_summary.txt', summary.join('\n'), MimeType.PLAIN_TEXT);
    prune_(root);
  } catch (e) {
    MailApp.sendEmail(SEND_TO, 'Bashka Express backup FAILED', String(e).slice(0, 800));
    throw e;
  }
}

function getOrCreate_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function prune_(root) {
  const cutoff = new Date().getTime() - KEEP_DAYS * 86400000;
  const it = root.getFolders();
  while (it.hasNext()) {
    const f = it.next();
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.getName()) && new Date(f.getName() + 'T12:00:00').getTime() < cutoff) f.setTrashed(true);
  }
}

// Run this once. It sets the nightly backup at about 2 AM.
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'nightlyBackup') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('nightlyBackup').timeBased().everyDays(1).atHour(2).create();
}
