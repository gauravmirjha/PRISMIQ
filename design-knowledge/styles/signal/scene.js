import { shader } from "kit";
// Folds of lit silk: height from bent waves, then real light on the slope of that height.
shader(document.getElementById("field"), `
float fold(vec2 p){float t=time*.11;vec2 q=p;q+=.42*vec2(sin(1.7*q.y+t*2.1),cos(1.3*q.x-t*1.7));q+=.26*vec2(sin(3.1*q.y-t*2.7+.8),cos(2.7*q.x+t*2.3));
  float push=exp(-3.*dot(p-mouse*vec2(size.x/size.y*.5,.5),p-mouse*vec2(size.x/size.y*.5,.5)));
  return sin(q.x*3.1+q.y*2.2+push*1.3)*.5+.22*sin(q.x*6.3-q.y*4.4+t*3.)+.05*fbm(q*3.);}
vec3 paint(vec2 uv){
  vec2 p=uv*1.18+vec2(.25,.1);float e=.004,h=fold(p);vec2 g=vec2(fold(p+vec2(e,0.))-h,fold(p+vec2(0.,e))-h)/e;
  vec3 n=normalize(vec3(-g*.34,1.)),l=normalize(vec3(.55,.6,.5)),l2=normalize(vec3(-.8,-.1,.35));
  float d=max(dot(n,l),0.),d2=max(dot(n,l2),0.),s=pow(max(dot(reflect(-l,n),vec3(0.,0.,1.)),0.),22.);
  vec3 c=vec3(.052,.026,.15);c+=vec3(.96,.2,.42)*pow(d,1.7)*1.02;c+=vec3(.16,.2,.86)*pow(d2,1.6)*.85;c+=vec3(1.,.74,.5)*s*.95;
  c*=.66+.46*smoothstep(-.9,.8,h);
  // Darker where the words are
  float quiet=smoothstep(.15,-.5,uv.y)*smoothstep(1.2,-.4,uv.x);c*=1.-.62*quiet;c*=1.-.35*smoothstep(.34,.5,uv.y);
  return c/(1.+c*.22);}
`, {}, 0.8);
