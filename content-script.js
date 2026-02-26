(function () {
  'use strict';

  // Firefox doesn't support world: "MAIN" in manifest,
  // so we inject a <script> tag into the page context

  function buildInjectedCode(config) {
    return `
(function() {
  'use strict';

  // Prevent double injection
  if (window.__tzSpoofed) return;
  window.__tzSpoofed = true;

  const CONFIG = ${JSON.stringify(config)};

  if (!CONFIG.enabled) return;

  const TARGET_TZ = CONFIG.timezone;

  // ---- Calculate offset ----
  function calcOffset(tz) {
    const now = new Date();
    const utcStr = now.toLocaleString('en-US', { timeZone: 'UTC' });
    const tzStr = now.toLocaleString('en-US', { timeZone: tz });
    const utcDate = new Date(utcStr);
    const tzDate = new Date(tzStr);
    return (utcDate - tzDate) / 60000;
  }

  const TARGET_OFFSET = calcOffset(TARGET_TZ);

  // ---- Store originals ----
  const OrigDate = Date;
  const origGetTimezoneOffset = Date.prototype.getTimezoneOffset;
  const origToString = Date.prototype.toString;
  const origToDateString = Date.prototype.toDateString;
  const origToTimeString = Date.prototype.toTimeString;
  const origToLocaleString = Date.prototype.toLocaleString;
  const origToLocaleDateString = Date.prototype.toLocaleDateString;
  const origToLocaleTimeString = Date.prototype.toLocaleTimeString;
  const OrigIntlDateTimeFormat = Intl.DateTimeFormat;
  const origResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;

  // ---- Override getTimezoneOffset ----
  Date.prototype.getTimezoneOffset = function () {
    return TARGET_OFFSET;
  };

  // ---- Override toString ----
  Date.prototype.toString = function () {
    try {
      const offsetTotal = -TARGET_OFFSET;
      const sign = offsetTotal >= 0 ? '+' : '-';
      const absH = String(Math.floor(Math.abs(offsetTotal) / 60)).padStart(2, '0');
      const absM = String(Math.abs(offsetTotal) % 60).padStart(2, '0');
      const gmtStr = 'GMT' + sign + absH + absM;

      const parts = {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZone: TARGET_TZ
      };

      const formatted = origToLocaleString.call(this, 'en-US', parts);
      const tzName = origToLocaleString.call(this, 'en-US', {
        timeZone: TARGET_TZ,
        timeZoneName: 'short'
      }).split(' ').pop();

      return formatted + ' ' + gmtStr + ' (' + tzName + ')';
    } catch (e) {
      return origToString.call(this);
    }
  };

  // ---- Override toDateString ----
  Date.prototype.toDateString = function () {
    try {
      return origToLocaleString.call(this, 'en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        timeZone: TARGET_TZ
      });
    } catch (e) {
      return origToDateString.call(this);
    }
  };

  // ---- Override toTimeString ----
  Date.prototype.toTimeString = function () {
    try {
      const offsetTotal = -TARGET_OFFSET;
      const sign = offsetTotal >= 0 ? '+' : '-';
      const absH = String(Math.floor(Math.abs(offsetTotal) / 60)).padStart(2, '0');
      const absM = String(Math.abs(offsetTotal) % 60).padStart(2, '0');
      const gmtStr = 'GMT' + sign + absH + absM;

      const timeStr = origToLocaleString.call(this, 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZone: TARGET_TZ
      });

      const tzName = origToLocaleString.call(this, 'en-US', {
        timeZone: TARGET_TZ,
        timeZoneName: 'short'
      }).split(' ').pop();

      return timeStr + ' ' + gmtStr + ' (' + tzName + ')';
    } catch (e) {
      return origToTimeString.call(this);
    }
  };

  // ---- Override toLocaleString family ----
  function patchLocaleMethod(original) {
    return function (locales, options) {
      if (options && typeof options === 'object') {
        if (!options.timeZone) {
          options = Object.assign({}, options, { timeZone: TARGET_TZ });
        }
      } else if (!options) {
        options = { timeZone: TARGET_TZ };
      }
      return original.call(this, locales, options);
    };
  }

  Date.prototype.toLocaleString = patchLocaleMethod(origToLocaleString);
  Date.prototype.toLocaleDateString = patchLocaleMethod(origToLocaleDateString);
  Date.prototype.toLocaleTimeString = patchLocaleMethod(origToLocaleTimeString);

  // ---- Override Intl.DateTimeFormat ----
  const NewDateTimeFormat = function (locales, options) {
    const opts = Object.assign({}, options || {});
    if (!opts.timeZone) {
      opts.timeZone = TARGET_TZ;
    }
    // Use new with original constructor
    if (new.target) {
      return new OrigIntlDateTimeFormat(locales, opts);
    }
    return OrigIntlDateTimeFormat(locales, opts);
  };

  NewDateTimeFormat.prototype = OrigIntlDateTimeFormat.prototype;
  Object.setPrototypeOf(NewDateTimeFormat, OrigIntlDateTimeFormat);
  NewDateTimeFormat.supportedLocalesOf = OrigIntlDateTimeFormat.supportedLocalesOf.bind(OrigIntlDateTimeFormat);

  // Override resolvedOptions
  const origResolved = OrigIntlDateTimeFormat.prototype.resolvedOptions;
  OrigIntlDateTimeFormat.prototype.resolvedOptions = function () {
    const result = origResolved.call(this);
    // If the instance was created without explicit timezone, override
    // We detect by checking if it matches the real system timezone
    const realTz = (function() {
      try {
        const f = new OrigIntlDateTimeFormat();
        return origResolved.call(f).timeZone;
      } catch(e) { return ''; }
    })();
    if (result.timeZone === realTz) {
      result.timeZone = TARGET_TZ;
    }
    return result;
  };

  Intl.DateTimeFormat = NewDateTimeFormat;

  // ---- Override getHours/getMinutes etc for local time ----
  // These depend on the system timezone so we need to recalculate

  const origGetHours = Date.prototype.getHours;
  const origGetMinutes = Date.prototype.getMinutes;
  const origGetSeconds = Date.prototype.getSeconds;
  const origGetDate = Date.prototype.getDate;
  const origGetMonth = Date.prototype.getMonth;
  const origGetFullYear = Date.prototype.getFullYear;
  const origGetDay = Date.prototype.getDay;

  function getLocalParts(date) {
    const str = origToLocaleString.call(date, 'en-US', {
      timeZone: TARGET_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    // Format: MM/DD/YYYY, HH:MM:SS
    const match = str.match(/(\\d+)\\/(\\d+)\\/(\\d+),?\\s*(\\d+):(\\d+):(\\d+)/);
    if (!match) return null;
    return {
      month: parseInt(match[1], 10) - 1,
      day: parseInt(match[2], 10),
      year: parseInt(match[3], 10),
      hours: parseInt(match[4], 10) === 24 ? 0 : parseInt(match[4], 10),
      minutes: parseInt(match[5], 10),
      seconds: parseInt(match[6], 10)
    };
  }

  Date.prototype.getHours = function () {
    const parts = getLocalParts(this);
    return parts ? parts.hours : origGetHours.call(this);
  };

  Date.prototype.getMinutes = function () {
    const parts = getLocalParts(this);
    return parts ? parts.minutes : origGetMinutes.call(this);
  };

  Date.prototype.getSeconds = function () {
    const parts = getLocalParts(this);
    return parts ? parts.seconds : origGetSeconds.call(this);
  };

  Date.prototype.getDate = function () {
    const parts = getLocalParts(this);
    return parts ? parts.day : origGetDate.call(this);
  };

  Date.prototype.getMonth = function () {
    const parts = getLocalParts(this);
    return parts ? parts.month : origGetMonth.call(this);
  };

  Date.prototype.getFullYear = function () {
    const parts = getLocalParts(this);
    return parts ? parts.year : origGetFullYear.call(this);
  };

  Date.prototype.getDay = function () {
    const parts = getLocalParts(this);
    if (parts) {
      // Calculate day of week from parts
      const d = new OrigDate(parts.year, parts.month, parts.day);
      return origGetDay.call(d);
    }
    return origGetDay.call(this);
  };

  console.log('[TZ Spoofer] Active: ' + TARGET_TZ + ' (offset: ' + TARGET_OFFSET + ')');
})();
`;
  }

  function injectScript(config) {
    const code = buildInjectedCode(config);
    const script = document.createElement('script');
    script.textContent = code;

    // Inject before anything else runs
    const target = document.documentElement || document.head || document.body;
    if (target) {
      target.insertBefore(script, target.firstChild);
      script.remove(); // Clean up DOM
    }
  }

  // Load config and inject immediately
  browser.storage.local.get(['timezone', 'enabled']).then((result) => {
    const config = {
      timezone: result.timezone || 'America/New_York',
      enabled: result.enabled === true
    };
    injectScript(config);
  }).catch(() => {
    // Storage might fail on restricted pages, ignore
  });

  // Listen for updates from popup
  browser.runtime.onMessage.addListener((message) => {
    if (message.action === 'updateTimezone') {
      // Can't re-inject without reload, but store for next load
      // Alert user
      console.log('[TZ Spoofer] Settings updated. Reload page to apply.');
    }
  });
})();