// The desktop shell grants only the fullscreen permission (toolbar button).
// Up to 1.1.5 every request was denied, so the toolbar's fullscreen button did nothing.
// The Wine-only repaint after size changes must not switch on for Windows or Linux.
import assert from 'node:assert/strict';
import { allowPermission, underWine } from './shell/main.mjs';

assert.equal(allowPermission('fullscreen'),true);
for (const p of ['media','mediaKeySystem','geolocation','notifications','midi','midiSysex','pointerLock',
                 'keyboardLock','openExternal','clipboard-read','clipboard-sanitized-write','display-capture',
                 'idle-detection','window-management','fileSystem','hid','serial','usb','unknown',''])
  assert.equal(allowPermission(p),false,p);
const wine={WINELOADER:'/usr/bin/wine',WINECONFIGDIR:'/home/user/.wine'};
assert.equal(underWine('win32',wine),true);
assert.equal(underWine('win32',{}),false);
assert.equal(underWine('win32',{WINELOADER:'/usr/bin/wine'}),false);
assert.equal(underWine('linux',wine),false);
assert.equal(underWine('darwin',wine),false);
console.log('Desktop permissions: fullscreen only; Wine repaint only under Wine');
