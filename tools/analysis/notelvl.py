"""Level (dB) of each semitone (MIDI LO_MIDI to HI_MIDI, within 35 cents of the note plus TUNE
cents) per N bars, from a long-window average spectrum. One row per block, to follow each held
pitch's level over a song.
Usage: notelvl.py PATH BPM DOWN N LO_MIDI HI_MIDI [TUNE=0] [BAR0 BAR1] [N_FFT=8192]"""
import sys, numpy as np
SR=22050
a=sys.argv; p,bpm,down,Nb,lo,hi=a[1],float(a[2]),float(a[3]),int(a[4]),int(a[5]),int(a[6])
tune=float(a[7]) if len(a)>7 else 0
x=np.fromfile(p,np.float32).reshape(-1,2).mean(1)
bar=240/bpm; nb=int((len(x)/SR-down)/bar)
b0=int(a[8]) if len(a)>8 else 1; b1=int(a[9]) if len(a)>9 else nb
NF=int(a[10]) if len(a)>10 else 8192
w=np.hanning(NF); f=np.fft.rfftfreq(NF,1/SR)
NM=["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"]
notes=list(range(lo,hi+1))
cen=[440*2**((n-69+tune/100)/12) for n in notes]
masks=[(f>c*2**(-0.35/12))&(f<c*2**(0.35/12)) for c in cen]
print("bar   "+"".join(f"{NM[n%12]+str(n//12-1):>5}" for n in notes))
for b in range(b0,b1+1,Nb):
    s0=int((down+(b-1)*bar)*SR); s1=int((down+(b-1+Nb)*bar)*SR)
    acc=np.zeros(len(f)); c=0
    for s in range(s0,min(s1,len(x))-NF,NF//2): acc+=np.abs(np.fft.rfft(x[s:s+NF]*w))**2; c+=1
    if c==0: continue
    acc/=c
    print(f"{b:4d}  "+"".join(f"{10*np.log10(acc[m].sum()+1e-12):5.0f}" for m in masks))
