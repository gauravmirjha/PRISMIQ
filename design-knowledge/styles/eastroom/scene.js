import { shader } from "kit";
// Afternoon sun through a tall window with a branch outside, falling on a plaster wall.
// Near the glass the shadow is sharp; further off it softens, as real light does.
shader(document.getElementById("light"), `
float bar(float x,float w,float b){return smoothstep(w+b,w-b,abs(x));}
float pane(vec2 q,float b){float v=bar(q.x,.44,b)*bar(q.y,.72,b);v*=1.-bar(q.x,.018,b);v*=1.-bar(q.y-.2,.018,b);v*=1.-bar(q.y+.28,.018,b);return v;}
float leaf(vec2 p,float a,float b){float c=cos(a),s=sin(a);p=mat2(c,-s,s,c)*p;p.x-=.075;float w=.03*(1.-pow(abs(p.x)/.078,2.));return smoothstep(b,-b,abs(p.y)-max(w,0.))*step(abs(p.x),.085);}
float branch(vec2 q,float b){float sh=0.;q+=vec2(.012*sin(time*.7+q.y*3.),.014*sin(time*.52+q.x*2.));
  float stem=q.y-(.34+.3*q.x+.22*q.x*q.x);sh=max(sh,smoothstep(.011+b,.011-b,abs(stem))*step(-.62,q.x));
  for(int i=0;i<13;i++){float f=float(i),x=-.55+f*.092,side=mod(f,2.)*2.-1.;vec2 at=vec2(x,.34+.3*x+.22*x*x);sh=max(sh,leaf(q-at,-(.38+side*(.75+.16*sin(f*2.3)))-.05*sin(time*.9+f),b));
    if(mod(f,3.)<1.)sh=max(sh,leaf(q-at-vec2(.02,-.05),1.5+.07*sin(time*.8+f*1.7),b));}
  return sh;}
vec3 paint(vec2 uv){
  float wide=size.x/size.y;vec2 p=uv;p.x-=wide>1.?.36*wide/1.6:.02;p.y-=wide>1.?.02:.2;
  // The window's light, stretched and slanted by a low sun. The pointer moves the sun a little.
  float sl=.42+.05*mouse.x;vec2 q=vec2(p.x-p.y*sl,p.y*1.02+p.x*.3+.02*mouse.y);if(wide<1.)q*=1.45;
  float far=smoothstep(.65,-.75,p.y),b=mix(.006,.05,far);
  float lit=pane(q,b)*(1.-.86*branch(q,b*.8+.004));
  float tex=fbm(uv*vec2(5.,6.))*.5+noise(uv*90.)*.25+noise(uv*220.)*.2;
  vec3 wall=mix(vec3(.735,.69,.68),vec3(.83,.785,.75),uv.y+.55+.12*uv.x);
  wall*=.955+.07*tex;
  vec3 sun=vec3(1.,.905,.76)*(.99+.05*tex);
  vec3 c=mix(wall,sun,lit*.93);
  float glow=exp(-3.4*dot(p*vec2(.9,.62),p));c+=vec3(.07,.045,.015)*glow;
  // Floor line, so it is a room and not a gradient
  float y=-.43;if(uv.y<y&&wide>1.){float d=y-uv.y;vec3 f=mix(vec3(.52,.43,.4),vec3(.6,.5,.45),noise(vec2(uv.x*3.+d*2.,d*60.))*.7);c=mix(f,f*vec3(1.5,1.4,1.2),lit*.5);c*=.78+.22*smoothstep(0.,.02,d);}
  return c;}
`);
