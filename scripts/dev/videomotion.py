# How fast a video's camera moves, in frame-widths per second, and how many frames keep neighbours alike.
# python3 scripts/dev/videomotion.py VIDEO   (needs numpy and ffmpeg). Phase correlation on 90x160 grey frames:
# it under-reads moves over half a frame, so fast stretches are worse than it says.
import sys, subprocess, numpy as np
v=sys.argv[1]; W,H=90,160
raw=subprocess.run(['ffmpeg','-v','error','-i',v,'-vf',f'scale={W}:{H},format=gray','-f','rawvideo','-'],capture_output=True).stdout
F=np.frombuffer(raw,np.uint8).reshape(-1,H,W).astype(np.float32)
win=np.outer(np.hanning(H),np.hanning(W))
def shift(a,b):
  A=np.fft.fft2((a-a.mean())*win);B=np.fft.fft2((b-b.mean())*win);R=A*np.conj(B);R/=np.abs(R)+1e-6
  r=np.abs(np.fft.ifft2(R));y,x=np.unravel_index(r.argmax(),r.shape)
  if y>H/2:y-=H
  if x>W/2:x-=W
  return x/W, y/H
fps=30000/1001
m=np.array([np.hypot(*shift(F[i],F[i+1])) for i in range(len(F)-1)])  # frame-widths moved per video frame
cum=np.concatenate([[0],np.cumsum(m)])
print('frames',len(F),'total motion (frame widths)',round(cum[-1],1))
for step in (0.1,0.2,0.33): print(f'keyframes needed at <= {step} frame per pick:', int(cum[-1]/step)+1)
# even 239 picks
idx=np.linspace(0,len(F)-1,239).astype(int); d=np.diff(cum[idx])
print('239 picks: move between picks median %.2f, p90 %.2f, max %.2f; picks moving >1/3 frame: %d'%(np.median(d),np.percentile(d,90),d.max(),(d>0.33).sum()))
sec=np.arange(len(m))/fps; speed=np.convolve(m,np.ones(15)/15,'same')*fps
for t in range(0,84,4): print(f'{t:3d}s speed {speed[int(t*fps):int((t+4)*fps)].mean():.2f} frame/s')
