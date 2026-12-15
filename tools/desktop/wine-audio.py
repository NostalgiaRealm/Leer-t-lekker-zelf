"""Cross-correlate the isolated 22.05 kHz mono monitor with specific disc clips.
Adapted from tools/validation/retail-speech.py. Normalized coefficients are for 0.6s energetic windows downmixed and sampled at one sixth rate.
"""
import os
from pathlib import Path
import numpy as np, wave, json, hashlib, sys, re
scratch=Path(os.environ.get('LEARNING_LAND_DESKTOP_WORK','work/oneclick/desktop'))
base=Path(sys.argv[1]) if len(sys.argv)>1 else Path((scratch/'last-wine').read_text().strip())
record=base/'route.pcm'
rate=22050;step=6;sec=rate//step
def reduce_rate(samples):
    return samples[:len(samples)//step*step].reshape(-1,step).mean(axis=1)
with record.open('rb') as f:raw=f.read()
x=reduce_rate(np.frombuffer(raw[:len(raw)&~1],dtype='<i2').astype('float64'))
bins=2**18
block=bins-8192
frames=[(i,np.fft.rfft(x[i:i+block+3072],bins))for i in range(0,len(x),block)]
square=np.concatenate(([0.],np.cumsum(x*x)))
results=[]
for p in sorted(Path('work/nl/files/1/1/AUDIO').glob('M01_*.WAV')):
    if not re.match(r'M01_0(4[345][0-9]|2[89][0-9]|3[01][0-9])\.',p.name):continue
    with wave.open(str(p)) as f:
        assert (f.getframerate(),f.getsampwidth(),f.getnchannels())==(rate,2,1)
        y=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype(float)
    y=reduce_rate(y);m=min(int(sec*.60),len(y));sy=np.concatenate(([0.],np.cumsum(y*y)))
    start=int(np.argmax(sy[m:]-sy[:-m]));q=y[start:start+m]
    pattern=np.conj(np.fft.rfft(q,bins));energy=np.sum(q*q)
    if energy<=0:continue
    for i,X in frames:
        end=min(len(x)-m+1,i+block)
        if end<=i:continue
        z=np.fft.irfft(X*pattern,bins)[:end-i]/np.sqrt(np.maximum(1,square[i+m:end+m]-square[i:end])*energy)
        while np.max(z)>.55:
            j=int(np.argmax(z));t=(i+j-start)/sec
            results.append(dict(file=p.name,sha256=hashlib.sha256(p.read_bytes()).hexdigest(),sample_time=round(t,3),window_score=round(float(z[j]),4)))
            z[max(0,j-sec):j+sec]=0
results.sort(key=lambda t:t['sample_time'])
(base/'route-speech.json').write_text(json.dumps(dict(sample_rate=rate,bytes=len(raw),matches=results),indent=2)+'\n')
print([(v['file'][4:8],v['sample_time'],v['window_score'])for v in results][-22:])
