// The desktop shell grants only the fullscreen permission (toolbar button).
// Up to 1.1.5 every request was denied, so the toolbar's fullscreen button did nothing.
import assert from 'node:assert/strict';
import { allowPermission } from './shell/main.mjs';

assert.equal(allowPermission('fullscreen'),true);
for (const p of ['media','mediaKeySystem','geolocation','notifications','midi','midiSysex','pointerLock',
                 'keyboardLock','openExternal','clipboard-read','clipboard-sanitized-write','display-capture',
                 'idle-detection','window-management','fileSystem','hid','serial','usb','unknown',''])
  assert.equal(allowPermission(p),false,p);
console.log('Desktop permissions: fullscreen only');
