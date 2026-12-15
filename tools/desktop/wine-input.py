#!/usr/bin/env python3
"""Send test input only to the 1280 × 900 Xvfb started by wine.sh."""
import hashlib
import os
from pathlib import Path
import re
import sys
import time

from PIL import Image
from Xlib import display, X, XK
from Xlib.ext import xtest


base=Path(Path('work/desktop/last-wine').read_text().strip()).resolve()
assert base.parent==Path('work/desktop').resolve() and base.name.startswith('wine-')
os.environ.update(DISPLAY=(base/'display').read_text().strip(),XAUTHORITY=str(base/'xauth'))
d=display.Display()
screen=d.screen()
root=screen.root
assert (screen.width_in_pixels,screen.height_in_pixels)==(1280,900)
window=next(w for w in root.query_tree().children
            if w.get_attributes().map_state==X.IsViewable and w.get_wm_name()=='Learning Land')
g=window.get_geometry()
assert (g.x,g.y,g.width,g.height)==(84,80,1112,766)
shots=base/'state/shots'
shots.mkdir(exist_ok=True,parents=True)


def event(kind,detail):
    xtest.fake_input(d,kind,detail)
    d.sync()
    time.sleep(0.055)


def key(name):
    value=d.keysym_to_keycode(XK.string_to_keysym(name))
    assert value
    return value


def point(coords):
    x,y=map(int,coords.split(','))
    assert 0<=x<640 and 0<=y<480
    return round(g.x+52+x*1.575),round(g.y+5+y*1.575)


def move(x,y):
    xtest.fake_input(d,X.MotionNotify,x=x,y=y)
    d.sync()


for arg in sys.argv[1:]:
    if arg=='close':
        event(X.KeyPress,key('Alt_L'))
        event(X.KeyPress,key('F4'))
        event(X.KeyRelease,key('F4'))
        event(X.KeyRelease,key('Alt_L'))
    elif arg.startswith('shot='):
        name=arg[5:]
        assert re.fullmatch('[a-zA-Z0-9._-]+',name)
        frame=root.get_image(g.x+52,g.y+5,1006,756,X.ZPixmap,0xffffffff)
        pixels=Image.frombytes('RGB',(1006,756),frame.data,'raw','BGRX')
        pixels.save(shots/(name+'.png'))
        print(name,hashlib.sha256(pixels.tobytes()).hexdigest())
    elif arg.startswith('key='):
        k=key(arg[4:])
        event(X.KeyPress,k)
        event(X.KeyRelease,k)
    elif arg.startswith('wait='):
        time.sleep(float(arg[5:]))
    elif arg.startswith('drag='):
        start,end=arg[5:].split('-')
        x,y=point(start)
        x2,y2=point(end)
        move(x,y)
        time.sleep(.15)
        event(X.ButtonPress,1)
        for i in range(1,31):
            move(round(x+(x2-x)*i/30),round(y+(y2-y)*i/30))
            time.sleep(.024)
        event(X.ButtonRelease,1)
    else:
        move(*point(arg))
        time.sleep(.12)
        event(X.ButtonPress,1)
        event(X.ButtonRelease,1)
d.close()
