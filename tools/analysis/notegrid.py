"""Per bar, the strongest note at each 16th (or 32nd), by harmonic sum (f0 + 2f0 + 3f0) over the
candidate notes LO_MIDI to HI_MIDI. A dot marks a step more than GATE dB under the loudest step
of the range. One line per bar, to read a line and see where it varies. A note that reads in two
octaves by turns needs partials.py.
Usage: notegrid.py PATH BPM DOWN BAR0 BAR1 LO_MIDI HI_MIDI [DIV=16] [N=2048] [GATE=20] [OFF=0.25]
OFF is where in the step the centred frame sits (0.25 is a quarter step in)."""
import sys, numpy as np
SR=22050
a=sys.argv; p,bpm,down,b0,b1,lo,hi=a[1],float(a[2]),float(a[3]),int(a[4]),int(a[5]),int(a[6]),int(a[7])
DIV=int(a[8]) if len(a)>8 else 16; N=int(a[9]) if len(a)>9 else 2048; GATE=float(a[10]) if len(a)>10 else 20
OFF=float(a[11]) if len(a)>11 else 0.25
x=np.fromfile(p,np.float32).reshape(-1,2).mean(1)
bar=240/bpm; st=bar/DIV; w=np.hanning(N); Z=8*N; f=np.fft.rfftfreq(Z,1/SR)
NM=["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"]
notes=np.arange(lo,hi+1); f0=440*2**((notes-69)/12)
def score(spec):
    s=np.zeros(len(notes))
    for h,wt in ((1,1.0),(2,0.7),(3,0.5)):
        for j,fr in enumerate(f0*h):
            m=(f>fr*2**(-0.5/12))&(f<fr*2**(0.5/12)); s[j]+=wt*spec[m].max() if m.any() else 0
    return s
rows=[]
for b in range(b0,b1+1):
    r=[]
    for k in range(DIV):
        t=down+(b-1)*bar+(k+OFF)*st; c=int(t*SR)
        seg=x[c-N//2:c+N//2]
        if len(seg)<N: r.append((None,-200)); continue
        sp=np.abs(np.fft.rfft(seg*w,Z))**2; s=score(sp); j=int(np.argmax(s))
        r.append((notes[j],10*np.log10(s[j]+1e-15)))
    rows.append((b,r))
top=max(v for _,r in rows for _,v in r)
for b,r in rows:
    print(f"{b:4d} "+" ".join((f"{NM[n%12]}{n//12-1}" if v>top-GATE else ".").rjust(4) for n,v in r))
