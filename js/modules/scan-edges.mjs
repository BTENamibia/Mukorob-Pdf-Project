// Work only on a small video sample until the shutter fires. Coordinates are
// relative to the visible camera frame and start at the top left, clockwise.
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function detectPage({data,width:w,height:h}){
  const total=w*h,gray=new Uint8Array(total),hist=new Uint32Array(256);
  for(let i=0;i<total;i++){
    const k=4*i;
    gray[i]=(77*data[k]+150*data[k+1]+29*data[k+2])>>8;
    hist[gray[i]]++;
  }
  function percentile(q){
    let sum=0;
    for(let i=0;i<256;i++)if((sum+=hist[i])>=total*q)return i;
  }
  const dark=percentile(.12),light=percentile(.88);
  if(light-dark<24)return null;
  const seen=new Uint8Array(total),queue=new Int32Array(total);
  let best=null,largest=total*.16;
  // A page must have four long, contrasting edges and substantial interior area.
  // This rejects light walls, fingers, narrow text boxes and clipped sheets.
  function inspect(threshold){
    seen.fill(0);
    for(let i=0;i<total;i++){
      if(seen[i]||gray[i]<threshold)continue;
      let n=1,clipped=false,tl,br,tr,bl,lo=Infinity,hi=-Infinity,left=Infinity,right=-Infinity;
      queue[0]=i;seen[i]=1;
      for(let j=0;j<n;j++){
        const k=queue[j],x=k%w,y=Math.floor(k/w);
        if(x<2||x>w-3||y<2||y>h-3)clipped=true;
        if(x+y<lo){lo=x+y;tl={x,y};}
        if(x+y>hi){hi=x+y;br={x,y};}
        if(x-y<left){left=x-y;bl={x,y};}
        if(x-y>right){right=x-y;tr={x,y};}
        if(x&&!seen[k-1]&&gray[k-1]>=threshold){seen[k-1]=1;queue[n++]=k-1;}
        if(x<w-1&&!seen[k+1]&&gray[k+1]>=threshold){seen[k+1]=1;queue[n++]=k+1;}
        if(y&&!seen[k-w]&&gray[k-w]>=threshold){seen[k-w]=1;queue[n++]=k-w;}
        if(y<h-1&&!seen[k+w]&&gray[k+w]>=threshold){seen[k+w]=1;queue[n++]=k+w;}
      }
      if(clipped||n<total*.13)continue;
      const q=[tl,tr,br,bl];
      let area=0,strong=0;
      for(let k=0;k<4;k++){
        const a=q[k],b=q[(k+1)%4],c=q[(k+2)%4],len=distance(a,b);
        const dx=b.x-a.x,dy=b.y-a.y;
        if(len<Math.min(w,h)*.28||dx*(c.y-b.y)-dy*(c.x-b.x)<.60*len*distance(b,c))break;
        area+=(a.x*b.y-b.x*a.y)/2;
        let votes=0;
        for(let m=1;m<=10;m++){
          const x=a.x+dx*m/11,y=a.y+dy*m/11;
          const sample=t=>gray[Math.round(y+dx*t/len)*w+Math.round(x-dy*t/len)];
          if(sample(3)-sample(-3)>=15)votes++;
        }
        if(votes>=6)strong++;
      }
      if(strong!==4||area<largest||n<area*.55||n>area*1.16)continue;
      largest=area;
      best=q.map(p=>({x:(p.x+.5)/w,y:(p.y+.5)/h}));
    }
  }
  inspect(dark+(light-dark)*.52);
  if(!best)inspect(dark+(light-dark)*.76);
  return best;
}

// Wait for a stable outline across multiple frames. A single stationary sheet
// cannot fire twice. A blank interval or an explicit new scan re-arms it.
export function shutter(locked=false){
  let anchor=null,start=0,last=0,frames=0,missing=0;
  return (quad,now)=>{
    if(!quad){
      anchor=null;
      if(++missing>=4)locked=false;
      return 'search';
    }
    missing=0;
    if(locked)return 'next';
    if(!anchor||now-last>450||quad.some((p,k)=>distance(p,anchor[k])>.023)){
      start=now;anchor=quad;frames=0;
    }
    last=now;frames++;
    if(frames>=6&&now-start>=950){locked=true;return 'capture';}
    return 'steady';
  };
}

// Inverse projective sampling avoids stretching one side of a photographed sheet.
export function straighten(source,quad){
  const w=source.width,h=source.height;
  const [a,b,c,d]=quad.map(p=>({x:p.x*w,y:p.y*h}));
  const out=document.createElement('canvas');
  out.width=Math.max(1,Math.round(Math.max(distance(a,b),distance(c,d))));
  out.height=Math.max(1,Math.round(Math.max(distance(a,d),distance(b,c))));
  const dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x;
  const dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y;
  const det=dx1*dy2-dx2*dy1;
  if(Math.abs(det)<1)throw Error('Page corners overlap. Try again.');
  const g=(dx3*dy2-dx2*dy3)/det,k=(dx1*dy3-dx3*dy1)/det;
  const xx=b.x-a.x+g*b.x,xy=d.x-a.x+k*d.x;
  const yx=b.y-a.y+g*b.y,yy=d.y-a.y+k*d.y;
  const src=source.getContext('2d').getImageData(0,0,w,h).data;
  const ctx=out.getContext('2d',{alpha:false}),pixels=ctx.createImageData(out.width,out.height);
  for(let y=0,t=0;y<out.height;y++){
    const v=(y+.5)/out.height;
    for(let x=0;x<out.width;x++,t+=4){
      const u=(x+.5)/out.width,z=g*u+k*v+1;
      const sx=Math.max(0,Math.min(w-1.001,(xx*u+xy*v+a.x)/z-.5));
      const sy=Math.max(0,Math.min(h-1.001,(yx*u+yy*v+a.y)/z-.5));
      const x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0;
      const i=(y0*w+x0)*4,j=i+w*4;
      for(let channel=0;channel<3;channel++){
        const p=i+channel,q=j+channel;
        pixels.data[t+channel]=(src[p]*(1-fx)+src[p+4]*fx)*(1-fy)+(src[q]*(1-fx)+src[q+4]*fx)*fy;
      }
      pixels.data[t+3]=255;
    }
  }
  ctx.putImageData(pixels,0,0);
  return out;
}
