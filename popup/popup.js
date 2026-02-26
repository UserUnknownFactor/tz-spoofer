(function () {
  'use strict';

  const timezoneSelect = document.getElementById('timezone');
  const customTzInput = document.getElementById('customTz');
  const enabledCheckbox = document.getElementById('enabled');
  const saveButton = document.getElementById('save');
  const statusDiv = document.getElementById('status');
  const realTzSpan = document.getElementById('realTz');
  const realOffsetSpan = document.getElementById('realOffset');

  // Show real timezone info
  const realTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const realOffset = new Date().getTimezoneOffset();
  const offsetHours = -(realOffset / 60);
  realTzSpan.textContent = realTz;
  realOffsetSpan.textContent = `UTC${offsetHours >= 0 ? '+' : ''}${offsetHours}`;

  // Load saved settings
  browser.storage.local.get(['timezone', 'enabled']).then((result) => {
    if (result.timezone) {
      const option = timezoneSelect.querySelector(`option[value="${result.timezone}"]`);
      if (option) {
        timezoneSelect.value = result.timezone;
      } else {
        customTzInput.value = result.timezone;
      }
    }
    enabledCheckbox.checked = result.enabled !== false;
    updateStatus(result.enabled !== false, result.timezone);
  });

  saveButton.addEventListener('click', () => {
    const timezone = customTzInput.value.trim() || timezoneSelect.value;
    const enabled = enabledCheckbox.checked;

    // Validate timezone
    try {
      Intl.DateTimeFormat(undefined, { timeZone: timezone });
    } catch (e) {
      statusDiv.textContent = '❌ Invalid timezone identifier!';
      statusDiv.className = 'status disabled';
      return;
    }

    browser.storage.local.set({ timezone, enabled }).then(() => {
      updateStatus(enabled, timezone);

      // Notify all tabs
      browser.tabs.query({}).then((tabs) => {
        for (const tab of tabs) {
          if (tab.url && !tab.url.startsWith('about:')) {
            browser.tabs.sendMessage(tab.id, {
              action: 'updateTimezone',
              timezone,
              enabled
            }).catch(() => { /* tab may not have content script */ });
          }
        }
      });
    });
  });

  function updateStatus(enabled, timezone) {
    if (enabled && timezone) {
      statusDiv.textContent = `✅ Spoofing active: ${timezone}`;
      statusDiv.className = 'status enabled';
    } else {
      statusDiv.textContent = '🔴 Spoofing disabled';
      statusDiv.className = 'status disabled';
    }
  }
})();