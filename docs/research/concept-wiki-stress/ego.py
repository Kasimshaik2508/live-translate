import math,json
# radial ego layout: hub centre, k neighbours on a ring; labels 7px/char; measure overlap pairs on 360px phone vs 1000px desktop
def run(k,W,lab=18):
    R=min(W,360)/2-lab*3.2
    pts=[(W/2+R*math.cos(2*math.pi*i/k),W/2+R*math.sin(2*math.pi*i/k),lab) for i in range(k)]
    c=0
    for i in range(k):
        for j in range(i+1,k):
            a,b=pts[i],pts[j]
            if abs(a[0]-b[0])*2<(a[2]+b[2])*7 and abs(a[1]-b[1])*2<28:c+=1
    return c
for W in (360,1000):
    print(W,{k:run(k,W) for k in (6,12,20,40)})
