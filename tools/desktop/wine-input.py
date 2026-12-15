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


args=sys.argv[1:]
platform=args.pop(0) if args and args[0] in ('linux','wine') else 'wine'
scratch=Path(os.environ.get('LEARNING_LAND_DESKTOP_WORK','work/oneclick/desktop')).resolve()
base=Path((scratch/f'last-{platform}').read_text().strip()).resolve()
assert base.parent==scratch and base.name.startswith(platform+'-')
os.environ.update(DISPLAY=(base/'display').read_text().strip(),XAUTHORITY=str(base/'xauth'))
d=display.Display()
screen=d.screen()
root=screen.root
assert (screen.width_in_pixels,screen.height_in_pixels)==(1280,900)
def is_game(w):
    if w.get_wm_name()=='Learning Land':
        return True
    prop=w.get_full_property(d.intern_atom('_NET_WM_NAME'),X.AnyPropertyType)
    return prop is not None and prop.value==b'Learning Land'


window=next(w for w in root.query_tree().children
            if w.get_attributes().map_state==X.IsViewable and is_game(w))
g=window.get_geometry()
assert 800<=g.width<=1280 and 600<=g.height<=900
# source/web/protocol.js fit(), devicePixelRatio 1, no safe-area insets.
side=g.width*3>g.height*4
unit=min((g.width-(104 if side else 0))//4,(g.height-(0 if side else 104))//3)
sw,sh=unit*4,unit*3
left=g.x+(g.width-sw)//2
top=g.y+(g.height-sh)//2
assert 0<=left<=1280-sw and 0<=top<=900-sh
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
    return round(left+x*sw/640),round(top+y*sh/480)


def move(x,y):
    xtest.fake_input(d,X.MotionNotify,x=x,y=y)
    d.sync()


for arg in args:
    if arg=='close':
        event(X.KeyPress,key('Alt_L'))
        event(X.KeyPress,key('F4'))
        event(X.KeyRelease,key('F4'))
        event(X.KeyRelease,key('Alt_L'))
    elif arg=='shortcut=print':
        event(X.KeyPress,key('Control_L'))
        event(X.KeyPress,key('p'))
        event(X.KeyRelease,key('p'))
        event(X.KeyRelease,key('Control_L'))
    elif arg.startswith('shot='):
        name=arg[5:]
        assert re.fullmatch('[a-zA-Z0-9._-]+',name)
        frame=root.get_image(left,top,sw,sh,X.ZPixmap,0xffffffff)
        pixels=Image.frombytes('RGB',(sw,sh),frame.data,'raw','BGRX')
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
