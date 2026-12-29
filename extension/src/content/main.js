'use strict';

// The value is the running version, so a reload can be confirmed from the page.
document.documentElement.setAttribute('data-ytdb-loaded', browser.runtime.getManifest().version);
