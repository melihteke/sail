import * as T from 'three'
import { rad, type SimState } from './sailing'

const atmosphere = `
uniform vec3 sun;
uniform float time;
float hash(vec2 p){
  vec3 q=fract(p.xyx*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
vec3 sky(vec3 d){
  float light=max(dot(d,sun),0.);
  vec3 c=mix(vec3(.74,.87,.91),vec3(.055,.32,.64),smoothstep(0.,.63,d.y));
  c+=vec3(1.,.75,.43)*(.48*pow(light,10.)+2.*pow(light,320.)+6.*pow(light,6500.));
  return c;
}`

/** Sky dome, shader ocean with wake and wind streaks, sun + sky light. Returns a per-frame update giving the swell height at the boat. */
export function ocean(scene: T.Scene) {
  const uniforms = {
    sun: {value:new T.Vector3(-.91,.32,-.25).normalize()},
    time: {value:0}, offset: {value:new T.Vector2()}, wind: {value:new T.Vector2()},
    bow: {value:new T.Vector2()}, speed: {value:0}, swell: {value:1}
  }
  const sky = new T.Mesh(new T.SphereGeometry(900,48,32), new T.ShaderMaterial({
    side:T.BackSide, uniforms,
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: atmosphere + `
      varying vec3 dir;
      void main(){
        vec3 d=normalize(dir);
        vec2 p=d.xz/max(.03,d.y)*1.6+time*.012;
        float n=noise(p)*.55+noise(p*2.4)*.25+noise(p*5.)*.13+noise(p*12.)*.07;
        vec3 col=mix(sky(d),vec3(1.,.97,.91),smoothstep(.53,.79,n)*smoothstep(.02,.21,d.y)*.78);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  }))
  scene.add(sky)
  const grid = new T.PlaneGeometry(2,2,300,300)
  const water = new T.Mesh(grid,new T.ShaderMaterial({
    uniforms, side:T.DoubleSide,
    vertexShader:`
      uniform vec2 offset,wind;
      uniform float time,swell;
      varying vec3 pos;
      varying vec2 slope;
      float wave(vec2 d,float k,float a,vec2 p){
        float f=k*dot(d,p)-sqrt(9.81*k)*time;
        slope+=d*(a*k*cos(f));
        return a*sin(f);
      }
      void main(){
        vec2 q=position.xy;
        vec2 x=q*(21.+580.*pow(abs(q),vec2(5.)));
        vec2 p=x+offset;
        vec2 crosswind=vec2(-wind.y,wind.x);
        slope=vec2(0.);
        float h=wave(wind,.59,.17,p);
        h+=wave(.85*wind+.53*crosswind,1.13,.084,p);
        h+=wave(.8*wind-.6*crosswind,1.81,.044,p);
        h+=wave(crosswind,3.7,.016,p);
        slope*=swell;
        pos=vec3(x.x,h*swell,x.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
      }`,
    fragmentShader:atmosphere+`
      uniform vec2 offset,wind,bow;
      uniform float speed,swell;
      varying vec3 pos;
      varying vec2 slope;
      float detail(vec2 p){
        return noise(p)*.62+noise(p*2.37+time*.51)*.27+noise(p*5.73-time)*.11;
      }
      void main(){
        vec3 v=cameraPosition-pos;
        float dist=length(v);
        v=normalize(v);
        vec2 p=pos.xz+offset;
        vec2 uv=vec2(dot(p,wind),dot(p,vec2(-wind.y,wind.x)))*vec2(3.8,1.9);
        uv.x-=time*2.8;
        vec2 ripple=vec2(detail(uv),detail(uv.yx+43.))-.5;
        vec2 grad=slope+ripple*.58*swell/(1.+dist*.018);
        vec3 n=normalize(vec3(-grad.x,1.,-grad.y));
        vec3 r=reflect(-v,n);
        float fres=.025+.88*pow(1.-max(0.,dot(n,v)),4.);
        vec3 base=mix(vec3(.002,.052,.115),vec3(.006,.34,.36),smoothstep(-.32,.41,pos.y+grad.x*.48));
        vec3 col=mix(base,sky(vec3(r.x,abs(r.y),r.z)),fres);
        float glint=max(dot(r,sun),0.);
        col+=vec3(1.,.86,.62)*(pow(glint,140.)*.48+pow(glint,1600.)*6.);
        float aft=-dot(pos.xz,bow);
        float side=abs(dot(pos.xz,vec2(bow.y,-bow.x)));
        col*=1.-.62*exp(-side*side*.43-aft*aft*.067);
        float wake=abs(side-(aft+4.8)*.32);
        float foam=exp(-wake*wake*4.)*smoothstep(-5.,-1.,aft)*(1.-smoothstep(2.,22.,aft));
        foam+=exp(-side*side*.42)*smoothstep(4.,6.,aft)*(1.-smoothstep(6.,21.,aft));
        col=mix(col,vec3(.75,.99,1.),clamp(foam*speed*smoothstep(.27,.73,detail(p*3.)),0.,.94));
        col=mix(col,vec3(.66,.82,.87),smoothstep(55.,470.,dist));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  }))
  water.frustumCulled=false
  scene.add(water)
  const sun = new T.DirectionalLight(0xffefd6,2.25)
  sun.position.copy(uniforms.sun.value).multiplyScalar(32)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-16,right:16,top:16,bottom:-16,far:60})
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias=.025
  scene.add(sun,new T.HemisphereLight(0xe2f6ff,0x79aebb,1.65))

  const streaks = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array(48*6),3)
  streaks.setAttribute('position',points)
  const air = new T.LineSegments(streaks,new T.LineBasicMaterial({color:0xcaffff,transparent:true,opacity:.42}))
  air.frustumCulled=false
  scene.add(air)
  let travel=0
  return (s: SimState, t: number, dt: number) => {
    uniforms.time.value=t
    uniforms.offset.value.set(s.x,s.z)
    uniforms.speed.value=s.speed/6
    uniforms.swell.value=.15+s.knots/19
    const wind=uniforms.wind.value.set(-Math.sin(s.wind*rad),Math.cos(s.wind*rad))
    uniforms.bow.value.set(Math.sin(s.heading*rad),-Math.cos(s.heading*rad))
    travel+=s.knots*.51444*dt
    for(let i=0;i<48;i++){
      const a=T.MathUtils.euclideanModulo(i*17.73+travel-s.x*wind.x-s.z*wind.y,40)-20
      const b=T.MathUtils.euclideanModulo(i*11.23+s.x*wind.y-s.z*wind.x,32)-16
      const x=a*wind.x-b*wind.y,z=a*wind.y+b*wind.x,y=.55+i%7*.37
      points.setXYZ(i*2,x,y,z)
      points.setXYZ(i*2+1,x+wind.x*s.knots*.075,y,z+wind.y*s.knots*.075)
    }
    points.needsUpdate=true
    const p=new T.Vector2(s.x,s.z)
    const h=(k: number)=>Math.sin(k*p.dot(wind)-Math.sqrt(9.81*k)*t)
    return .17*h(.59)*uniforms.swell.value
  }
}
