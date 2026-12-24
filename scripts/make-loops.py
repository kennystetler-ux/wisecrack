# Turns a finished song into a loopable web/src/music file, and prints the loopStart/loopEnd for
# web/src/common/sound.ts. It finds two matching bars 40+ s apart and crossfades one into the other.
# Usage: uv run --with numpy --with librosa python scripts/make-loops.py song.mp3 slug
# (needs ffmpeg). Also writes a 10 s preview of the join to .loops/<slug>.join.mp3.
import os, re, sys, json, subprocess, numpy as np, librosa, warnings, time
warnings.filterwarnings("ignore")
T0=time.time(); src,slug=sys.argv[1],sys.argv[2]; os.makedirs(".loops",exist_ok=True)
SR=48000
raw=subprocess.run(["ffmpeg","-v","error","-i",src,"-f","f32le","-ac","2","-ar",str(SR),"-"],capture_output=True).stdout
x=np.frombuffer(raw,np.float32).reshape(-1,2).copy()
sr=16000; y=librosa.resample(x.mean(1),orig_sr=SR,target_sr=sr,res_type="polyphase"); hop=160; dur=len(y)/sr
S=np.abs(librosa.stft(y,n_fft=2048,hop_length=hop))**2
oe=librosa.onset.onset_strength(S=librosa.power_to_db(librosa.feature.melspectrogram(S=S,sr=sr,n_mels=64)),sr=sr,hop_length=hop)
tempo,beats=librosa.beat.beat_track(onset_envelope=oe,sr=sr,hop_length=hop,tightness=100)
bt=beats*hop/sr
C=librosa.util.normalize(librosa.feature.chroma_stft(S=S,sr=sr,n_fft=2048,tuning=0),axis=0)
M=librosa.power_to_db(librosa.feature.melspectrogram(S=S,sr=sr,n_mels=32)); M=(M-M.mean(1,keepdims=True))/M.std()
C=(C-C.mean(1,keepdims=True))*3
rms=librosa.feature.rms(S=S)[0]
def smooth(F,k=8): return np.apply_along_axis(lambda r:np.convolve(r,np.ones(k)/k,"same"),1,F)
F=np.vstack([smooth(C),smooth(M),(oe-oe.mean())/oe.std()*1.5])
n=F.shape[1]; pre,post=int(1.5*sr/hop),int(3.5*sr/hop)
def seg(i,p,q): return F[:,i-p:i+q].ravel()
def cos(A,B): return float(A@B/np.sqrt((A@A)*(B@B)+1e-9))
res=[]
for ai,a in enumerate(beats):
    if a<pre or a*hop/sr>25: continue
    A=seg(a,pre,post)
    for bi in range(ai+4,len(beats),4):
        b=beats[bi]
        if (b-a)*hop/sr<40 or b+post>=n: continue
        L=(b-a)*hop/sr
        res.append((cos(A,seg(b,pre,post))+0.0015*(L-40),ai,bi,L))
res.sort(reverse=True)
s0,ai,bi,L=res[0]
# fine alignment: 1 ms onset envelope over +-2.5 s around the join
h2=16; e=np.abs(librosa.stft(y,n_fft=256,hop_length=h2)); fl=np.maximum(0,np.diff(np.log1p(50*e),axis=1)).sum(0); fl=np.convolve(fl,np.hanning(9),"same")
ca,cb=beats[ai]*hop//h2,beats[bi]*hop//h2; w=2000
A=fl[max(0,ca-w):ca+w]; w0=ca-max(0,ca-w); best=max(range(-60,61),key=lambda d:np.corrcoef(A,fl[cb-w0+d:cb+w+d][:len(A)])[0,1])
a=int(ca*h2/sr*SR); b=int((cb+best)*h2/sr*SR); L=b-a
cc=np.corrcoef(A,fl[cb-w0+best:cb+w+best][:len(A)])[0,1]
# crossfade ends just before the beat, so the beat itself is clean
xf=int(.12*SR); pad=int(.012*SR); tail=int(.4*SR)
out=np.concatenate([x[:b-pad],x[a-pad:a+tail]]).copy()
t=np.linspace(0,np.pi/2,xf)[:,None]
out[b-pad-xf:b-pad]=x[b-pad-xf:b-pad]*np.cos(t)+x[a-pad-xf:a-pad]*np.sin(t)
log=subprocess.run(["ffmpeg","-hide_banner","-nostats","-i",src,"-af","ebur128","-f","null","-"],capture_output=True,text=True).stderr
lufs=float(re.findall(r"I:\s+(-?[\d.]+) LUFS",log)[-1])
g=10**((-17-lufs)/20); out*=g
g_db=20*np.log10(g)
pk=np.abs(out).max()
f0=int(.15*SR); ls,le=(a+f0)/SR,(b+f0)/SR
subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ac","2","-ar",str(SR),"-i","-","-map_metadata","-1","-c:a","libmp3lame","-b:a","128k",f"web/src/music/{slug}.mp3"],input=out.astype(np.float32).tobytes())
# a preview of just the join: 5 s before, 5 s after
j=np.concatenate([out[:b+f0],out[a+f0:a+f0+6*SR]])[b-5*SR:b+5*SR]
subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ac","2","-ar",str(SR),"-i","-","-b:a","160k",f".loops/{slug}.join.mp3"],input=j.astype(np.float32).tobytes())
r=lambda i,k:float(np.sqrt((x[i:i+k]**2).mean()))
print(json.dumps(dict(slug=slug,bpm=round(float(60/np.median(np.diff(bt))),1),score=round(s0,3),alt=[round(q[0],3) for q in res[1:4]],ls=round(ls,4),le=round(le,4),len=round(le-ls,2),beats=int(bi-ai),shift_ms=best,align=round(float(cc),3),peak=round(float(pk),3),
 lvl_before_db=round(20*np.log10(r(b-2*SR,2*SR)),1),lvl_after_db=round(20*np.log10(r(a,2*SR)),1),step_at_wrap=round(float(np.abs(out[a+f0]-out[b+f0]).max()),5),secs=round(time.time()-T0,1))))
