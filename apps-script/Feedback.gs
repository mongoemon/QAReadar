/**
 * QAReadar feedback inbox: a STANDALONE Apps Script web app that mails what the app's "Report a bug" form sends.
 * The mail goes to the Google account that deploys it, so no email address is written in the app or this repo.
 *
 * How to install (once), signed in as the account that should receive the feedback:
 *   1. script.google.com -> New project -> paste this whole file as Code.gs -> Save.
 *   2. Deploy -> New deployment -> type "Web app" -> Execute as: Me, Who has access: Anyone -> Deploy
 *      (accept the permission prompt: it only needs to send mail as you).
 *   3. Copy the Web app URL into `endpoint` in src/main.ts (createFeedbackDialog call), then rebuild.
 *   After editing this file, use Deploy -> Manage deployments -> edit -> New version (the URL stays the same).
 *
 * The app POSTs JSON as text/plain: { kind, name, message, platform, version, website }.
 * `website` is a honeypot field people never see: bots fill it, so a non-empty value is dropped silently.
 */

var REVISION = 1;
var MAX_NAME = 80;
var MAX_MESSAGE = 2000;
var MAX_PER_HOUR = 20; // all senders together; a flood stops here instead of eating the daily mail quota
var MAX_PER_DAY = 40;  // consumer accounts may send about 100 mails a day; stay well under it
var DUPLICATE_SECONDS = 600; // the same message again within 10 minutes is ignored
var PLATFORMS = ['Web', 'Desktop'];
var KINDS = { bug: 'Bug', idea: 'Suggestion' };

/** One line only: no line breaks or control characters, so a value can never add mail headers. */
function oneLine_(value, max) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

/** Checks what the app sent and builds the mail. Returns {ok, spam?, error?, subject?, body?}. */
function parseFeedback_(raw) {
  var data;
  try { data = JSON.parse(raw); } catch (e) { return { ok: false, error: 'bad json' }; }
  if (!data || typeof data !== 'object') return { ok: false, error: 'bad json' };
  if (data.website) return { ok: false, spam: true }; // honeypot
  var message = String(data.message === null || data.message === undefined ? '' : data.message).trim().slice(0, MAX_MESSAGE);
  if (!message) return { ok: false, error: 'empty message' };
  var name = oneLine_(data.name, MAX_NAME) || 'anonymous';
  var kind = KINDS.hasOwnProperty(data.kind) ? KINDS[data.kind] : 'Feedback';
  var platform = PLATFORMS.indexOf(data.platform) >= 0 ? data.platform : 'Unknown';
  var version = oneLine_(data.version, 20);
  var app = 'QAReadar ' + platform + (version ? ' ' + version : '');
  return {
    ok: true,
    subject: '[' + app + '] ' + kind + ' from ' + name,
    body: message + '\n\n--\nType: ' + kind + '\nFrom: ' + name + '\nApp: ' + app,
  };
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Same text seen in the last DUPLICATE_SECONDS? (a double click, a retry, a copy-paste flood). Remembers it if not. */
function isDuplicate_(message) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, message, Utilities.Charset.UTF_8);
  var key = 'dup-' + Utilities.base64Encode(bytes);
  var cache = CacheService.getScriptCache();
  if (cache.get(key)) return true;
  cache.put(key, '1', DUPLICATE_SECONDS);
  return false;
}

/** True while fewer than MAX_PER_HOUR (cache) and MAX_PER_DAY (script properties) mails went out; takes a slot. */
function takeSlot_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var now = new Date();
    var cache = CacheService.getScriptCache();
    var hourKey = 'sent-' + Utilities.formatDate(now, 'UTC', 'yyyyMMddHH');
    var hourCount = Number(cache.get(hourKey) || 0);
    var props = PropertiesService.getScriptProperties();
    var day = Utilities.formatDate(now, 'UTC', 'yyyyMMdd');
    var today = props.getProperty('day') === day ? Number(props.getProperty('dayCount') || 0) : 0;
    if (hourCount >= MAX_PER_HOUR || today >= MAX_PER_DAY) return false;
    cache.put(hourKey, String(hourCount + 1), 3600);
    props.setProperties({ day: day, dayCount: String(today + 1) });
    return true;
  } finally {
    lock.releaseLock();
  }
}

function doPost(e) {
  var parsed = parseFeedback_(e && e.postData ? e.postData.contents : '');
  if (parsed.spam) return reply_({ ok: true }); // look successful so a bot learns nothing
  if (!parsed.ok) return reply_({ ok: false, error: parsed.error });
  if (isDuplicate_(parsed.body)) return reply_({ ok: true }); // already mailed: say ok, send nothing
  if (!takeSlot_()) return reply_({ ok: false, error: 'busy' });
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), parsed.subject, parsed.body);
  return reply_({ ok: true });
}

/** Opening the URL in a browser only shows that it is alive. */
function doGet() {
  return reply_({ ok: true, service: 'qareadar-feedback', revision: REVISION });
}
