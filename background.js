browser.runtime.onInstalled.addListener(() => {
  browser.storage.local.get(['timezone', 'enabled']).then((result) => {
    if (!result.timezone) {
      browser.storage.local.set({
        timezone: 'America/New_York',
        enabled: false
      });
    }
  });
});