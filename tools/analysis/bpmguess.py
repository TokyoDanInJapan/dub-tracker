"""A first tempo, to give fold.py as BPM0: the onset autocorrelation of three bands (30-120 Hz,
120-2000 Hz and 4-11 kHz) from T0 to T1 s, scored at 1, 2 and 4 beats, for 60 to 180 BPM.
Prints each band's six best tempos, at least 0.5 BPM apart. Half and double tempos often score
close, so choose by ear. A stretch of 30 to 60 s with drums is enough.
Usage: bpmguess.py PATH T0 T1"""
import sys, numpy as np
SR=22050; path=sys.argv[1]; t0=float(sys.argv[2]); t1=float(sys.argv[3])
x=np.fromfile(path,np.float32).reshape(-1,2).mean(1)[int(t0*SR):int(t1*SR)]
n,hop=1024,128; fps=SR/hop; w=np.hanning(n)
fr=1+(len(x)-n)//hop; f=np.fft.rfftfreq(n,1/SR)
for lo,hi in ((30,120),(120,2000),(4000,11000)):
    e=np.empty(fr)
    for i in range(0,fr,4096):
        idx=np.arange(i,min(fr,i+4096))[:,None]*hop+np.arange(n)[None,:]
        p=np.abs(np.fft.rfft(x[idx]*w,axis=1))**2; e[i:i+len(idx)]=p[:,(f>=lo)&(f<hi)].sum(1)
    o=np.maximum(np.diff(np.log1p(e/np.median(e)*10),prepend=0),0); o-=o.mean()
    F=np.fft.rfft(o,2*len(o)); ac=np.fft.irfft(np.abs(F)**2)[:len(o)]  # autocorrelation
    best=[]
    for bpm in np.arange(60,180,0.05):
        lag=60/bpm*fps; L=[lag*k for k in (1,2,4)]
        s=sum(np.interp(l,np.arange(len(ac)),ac) for l in L)
        best.append((s,bpm))
    best.sort(reverse=True); picks = []
    for _, b in best:
        if all(abs(b - q) > 0.5 for q in picks): picks.append(b)
        if len(picks) == 6: break
    print(f"{lo}-{hi} Hz: " + " ".join(f"{b:.2f}" for b in picks))
