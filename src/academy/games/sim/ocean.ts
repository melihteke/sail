import * as T from 'three'
import { rad, type SimState } from './sailing'
import { seaScale } from './scenery'
import { WAVE_COUNT, heightAt, packWaves, waveField, type Wave } from './waves'

/** Late-afternoon sun: low in the west-north-west, so it glitters on the water when you look towards the city. */
const SUN_BEARING = 280 * rad, SUN_ELEVATION = 17 * rad
export const SUN = new T.Vector3(
  Math.sin(SUN_BEARING) * Math.cos(SUN_ELEVATION),
  Math.sin(SUN_ELEVATION),
  -Math.cos(SUN_BEARING) * Math.cos(SUN_ELEVATION),
)
/** Haze colour as it appears on screen; three mixes fog in after tone mapping, so the shaders here do the same. */
const HAZE = new T.Color().setRGB(0.74, 0.79, 0.82)
const FOG_DENSITY = 0.0022

const common = /* glsl */ `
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
// Value noise with its analytic gradient (xy) - one call gives a ripple normal.
vec3 noised(vec2 p){
  vec2 i=floor(p), f=fract(p);
  vec2 u=f*f*(3.-2.*f), du=6.*f*(1.-f);
  float a=hash(i), b=hash(i+vec2(1,0)), c=hash(i+vec2(0,1)), d=hash(i+1.);
  return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y,
              du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));
}
float fbm(vec2 p,int oct){
  float f=0., a=.5;
  for(int i=0;i<5;i++){ if(i>=oct) break; f+=a*noise(p); p=p*2.03+vec2(17.1,9.2); a*=.5; }
  return f;
}
// Clear late-afternoon sky in linear light: deep blue zenith, pale hazy horizon, warm glow round the sun.
vec3 skyBase(vec3 d){
  float y=max(d.y,0.);
  float mu=max(dot(d,sun),0.);
  vec3 c=mix(vec3(.56,.64,.71),vec3(.07,.19,.46),pow(y,.5));
  float towardSun=max(dot(normalize(d.xz+1e-4),normalize(sun.xz)),0.);
  c+=vec3(.95,.55,.26)*.22*exp(-y*7.)*towardSun*towardSun;
  c+=vec3(1.,.70,.42)*(.28*pow(mu,5.)+.55*pow(mu,48.)+2.2*pow(mu,900.));
  return c;
}
// Cumulus layer: coverage from fbm, lit on the sun side with a darker underside. rgb colour, a coverage.
vec4 clouds(vec3 d,int oct){
  if(d.y<=.002) return vec4(0.);
  vec2 p=d.xz/(d.y+.09)*1.25+time*vec2(.006,.0025);
  float n=fbm(p,oct);
  float cover=smoothstep(.54,.84,n);
  float lit=clamp(.62+(n-fbm(p+sun.xz*.12,oct-1))*3.2,0.,1.);
  vec3 c=mix(vec3(.42,.46,.53),vec3(1.25,1.08,.9),lit);
  c+=vec3(1.,.66,.36)*pow(max(dot(d,sun),0.),10.)*1.4*(1.-cover);
  return vec4(c,cover*smoothstep(.0,.16,d.y)*.92);
}
float haze(vec3 d){ return exp(-max(d.y,0.)*11.); }
`

/** Sky dome, Gerstner ocean with whitecaps, wake and hull foam, the sun with shadows, sky lighting and wind streaks. */
export function ocean(scene: T.Scene, renderer: T.WebGLRenderer, opts: { segments: number; shadowSize: number }) {
  const fog = new T.FogExp2(0xffffff, FOG_DENSITY)
  fog.color.copy(HAZE)
  scene.fog = fog
  const waveA = new Float32Array(WAVE_COUNT * 4), waveB = new Float32Array(WAVE_COUNT * 4)
  const uniforms = {
    sun: { value: SUN.clone() },
    sunColor: { value: new T.Color(1, 0.8, 0.56).multiplyScalar(3.2) },
    time: { value: 0 },
    offset: { value: new T.Vector2() },
    wind: { value: new T.Vector2(0, 1) },
    gust: { value: 0 },
    bow: { value: new T.Vector2(0, -1) },
    speed: { value: 0 },
    heel: { value: 0 },
    caps: { value: 0 },
    flecks: { value: 0 },
    cityRel: { value: new T.Vector2() },
    waveA: { value: waveA },
    waveB: { value: waveB },
    fogColor: { value: HAZE.clone() },
    fogDensity: { value: FOG_DENSITY },
    hazeLin: { value: HAZE.clone().convertSRGBToLinear() },
  }

  const skyVertex = `varying vec3 dir;
    void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}`
  const skyMaterial = (env: boolean) =>
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms,
      defines: env ? { ENV: 1 } : {},
      vertexShader: skyVertex,
      fragmentShader:
        common +
        `
      uniform vec3 sunColor, fogColor, hazeLin;
      varying vec3 dir;
      void main(){
        vec3 d=normalize(dir);
        vec3 col=skyBase(d);
        #ifdef ENV
          vec4 cl=clouds(d,3);
          col=mix(col,cl.rgb,cl.a);
          col=mix(col,hazeLin,haze(d));
          // Below the horizon: the dark blue-green sea lights the hull from underneath.
          if(d.y<0.) col=mix(hazeLin,vec3(.025,.075,.09),smoothstep(0.,.25,-d.y));
          gl_FragColor=vec4(col,1.);
        #else
          col+=sunColor*smoothstep(.99955,.9998,dot(d,sun))*12.;
          vec4 cl=clouds(d,5);
          col=mix(col,cl.rgb,cl.a);
          gl_FragColor=vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,haze(d));
        #endif
      }`,
    })
  const sky = new T.Mesh(new T.SphereGeometry(1000, 48, 24), skyMaterial(false))
  sky.renderOrder = -1
  sky.frustumCulled = false
  scene.add(sky)

  // Image-based lighting: bake the same sky (with a dark sea below) into a prefiltered environment map.
  const pmrem = new T.PMREMGenerator(renderer)
  const envScene = new T.Scene()
  const envSky = new T.Mesh(new T.SphereGeometry(100, 32, 16), skyMaterial(true))
  envScene.add(envSky)
  const envTarget = pmrem.fromScene(envScene, 0.02, 0.1, 500)
  scene.environment = envTarget.texture
  scene.environmentIntensity = 0.85
  envSky.geometry.dispose()
  ;(envSky.material as T.Material).dispose()
  pmrem.dispose()

  const n = opts.segments
  const grid = new T.PlaneGeometry(2, 2, n, n)
  const water = new T.Mesh(
    grid,
    new T.ShaderMaterial({
      uniforms,
      side: T.DoubleSide,
      defines: { WAVES: WAVE_COUNT, SEG: n.toFixed(1) },
      vertexShader: /* glsl */ `
      uniform vec2 offset, bow;
      uniform float time, speed, heel;
      uniform vec4 waveA[WAVES], waveB[WAVES];
      varying vec3 pos, gnormal;
      varying vec2 local;
      varying float crest;
      // Half-width of the hull waterline at a distance 'fwd' ahead of the mast area (bow at +5).
      float hullHalf(float fwd){
        float u=clamp((5.-fwd)/9.4,0.,1.);
        return 1.55*pow(max(sin(u*2.35),0.),.83);
      }
      void main(){
        vec2 q=position.xy;
        // Dense grid near the boat, stretching out to the horizon (~900 m).
        vec2 aq=abs(q);
        vec2 x=q*(21.+900.*aq*aq*aq*aq*aq);
        vec2 spacing=(21.+5400.*aq*aq*aq*aq*aq)*(2./SEG);
        float cell=max(spacing.x,spacing.y);
        vec2 p=x+offset;
        vec3 disp=vec3(x.x,0.,x.y);
        vec3 nrm=vec3(0.,1.,0.);
        crest=0.;
        for(int i=0;i<WAVES;i++){
          vec4 a=waveA[i], b=waveB[i];
          // Waves shorter than a few grid cells would alias in the distance: fade them out.
          float fade=1.-smoothstep(.16,.38,cell*a.z/6.2832);
          float f=a.z*dot(a.xy,p)-b.x*time+b.z;
          float s=sin(f), c=cos(f);
          float amp=a.w*fade, ch=b.y*fade;
          disp.xz+=a.xy*ch*c;
          disp.y+=amp*s;
          nrm.xz-=a.xy*amp*a.z*c;
          nrm.y-=ch*a.z*s;
          crest+=ch*a.z*s;
        }
        // Bow wave and stern wave pushed up by the hull, growing with speed (Kelvin pattern near the hull).
        float fwd=dot(x,bow), side=dot(x,vec2(-bow.y,bow.x));
        float half_=hullHalf(fwd)*(1.-.55*heel*sign(side));
        float out_=abs(side)-half_;
        float v=speed*speed;
        float bowWave=.19*v*exp(-out_*out_*2.2)*exp(-pow(fwd-3.,2.)*.32)*step(-.2,out_);
        float trough=-.08*v*exp(-out_*out_*1.2)*exp(-pow(fwd+.8,2.)*.2);
        float aft=-fwd-4.6;
        float sternWave=.1*v*exp(-side*side*.5)*exp(-pow(aft-1.6,2.)*.5);
        disp.y+=bowWave+trough+sternWave;
        crest+=bowWave*1.5;
        local=vec2(fwd,side);
        pos=disp;
        gnormal=normalize(nrm);
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
      }`,
      fragmentShader:
        common +
        /* glsl */ `
      uniform vec2 offset, wind, bow, cityRel;
      uniform float speed, heel, caps, gust, flecks;
      uniform vec3 sunColor, fogColor;
      uniform float fogDensity;
      varying vec3 pos, gnormal;
      varying vec2 local;
      varying float crest;
      float hullHalf(float fwd){
        float u=clamp((5.-fwd)/9.4,0.,1.);
        return 1.55*pow(max(sin(u*2.35),0.),.83);
      }
      // Bubbly foam pattern; coverage grows with the intensity i (0 = none, 1 = solid foam with a few holes).
      float foamTex(vec2 p,float i){
        if(i<=.001) return 0.;
        float n=fbm(p*2.2,4)+.18*noise(p*13.);
        return smoothstep(.76-.5*i,.94-.5*i,n)*min(1.,i*1.6)*.92;
      }
      // Amsterdam on the horizon in reflections: rooftops, the Westerkerk spire and the station towers.
      // The city stands on an arc of 235 m round its centre; cityRel is the boat's position from that centre.
      float cityMask(vec3 r){
        vec2 u=normalize(r.xz+1e-5);
        float pu=dot(cityRel,u), disc=pu*pu-dot(cityRel,cityRel)+55225.;
        if(disc<0.) return 0.;
        float d=-pu+sqrt(disc);
        if(d<1.) return 0.;
        vec2 hit=cityRel+u*d;
        float b=atan(hit.x,-hit.y);
        float y=r.y*d/235.;
        float arc=smoothstep(-1.42,-1.36,b)*(1.-smoothstep(.76,.84,b));
        float top=.05+.022*noise(vec2(b*90.,0.))+.012*noise(vec2(b*400.,3.));
        top=max(top,.27*(1.-smoothstep(.004,.016,abs(b+.5))));
        top=max(top,.17*(1.-smoothstep(.004,.014,abs(b-.31))));
        top=max(top,.3*(1.-smoothstep(.02,.034,abs(b-.68))));
        return arc*(1.-smoothstep(top-.012,top,y));
      }
      void main(){
        vec3 toCam=cameraPosition-pos;
        float dist=length(toCam);
        vec3 v=toCam/dist;
        vec2 p=pos.xz+offset;
        vec2 cross_=vec2(-wind.y,wind.x);
        // Cat's paws: darker, rougher patches of gusts racing downwind.
        float paws=smoothstep(.38,.78,noise((p-wind*time*gust*.35)*.021+3.));
        float rough=(.75+.5*paws)*clamp(gust*.09,.15,1.3);
        vec2 w=vec2(dot(p,wind),dot(p,cross_));
        vec3 r1=noised(w*vec2(.9,1.6)-vec2(time*1.3,0.));
        vec3 r2=noised(w*vec2(2.3,3.1)*1.1+vec2(-time*2.1,5.));
        vec3 r3=noised(p*5.7+time*vec2(.7,-1.1));
        vec2 g=r1.yz*vec2(.9,1.6)*.55+r2.yz*vec2(2.3,3.1)*.22+r3.yz*5.7*.035;
        g=g.x*wind+g.y*cross_;
        float fadeDetail=1./(1.+dist*.05);
        vec3 n=normalize(gnormal+vec3(-g.x,0.,-g.y)*rough*.16*fadeDetail);
        // Far away the surface flattens towards a smooth, mirror-like look.
        n=normalize(mix(n,vec3(0.,1.,0.),smoothstep(120.,700.,dist)*.6));

        float ndv=max(dot(n,v),0.);
        float fres=.02+.98*pow(1.-ndv,5.);
        vec3 r=reflect(-v,n);
        r.y=abs(r.y);
        vec3 refl=skyBase(r);
        // Clouds only matter where the water actually reflects much (skips the noise when looking down).
        if(fres>.04){ vec4 cl=clouds(r,3); refl=mix(refl,cl.rgb,cl.a); }
        refl=mix(refl,vec3(.55,.61,.66),haze(r)*.35);
        refl=mix(refl,vec3(.1,.095,.1),cityMask(r)*.8);

        // Water body: deep blue-green, with light scattering through the thin tops of waves toward the sun.
        vec3 deep=vec3(.006,.027,.036);
        vec3 scatter=vec3(.03,.12,.105);
        float back=pow(max(dot(-v.xz,normalize(sun.xz)),0.),2.);
        float thin=clamp(pos.y*1.6+crest*1.4+.25,0.,1.6);
        vec3 body=deep+scatter*thin*(.35+1.3*back)+vec3(.004,.02,.025)*max(n.y,0.);
        vec3 col=mix(body,refl,fres);

        // Sun: broad sheen plus sharp glitter on the ripples.
        vec3 h=normalize(sun+v);
        float nh=max(dot(n,h),0.);
        float spec=pow(nh,180.)*1.2+pow(nh,1500.)*10./(1.+dist*.02);
        col+=sunColor*spec*fres*4.;

        // Whitecaps break along the steep crests once the wind is up; old foam lies in faint streaks downwind.
        float capI=smoothstep(.18,.46,crest*caps-.04);
        float cap=foamTex(vec2(dot(p,wind)*1.3,dot(p,cross_)*.45)*1.4+vec2(-time*.2,0.),capI);
        cap+=smoothstep(.7,.9,noise(vec2(dot(p,cross_)*1.6,dot(p,wind)*.09+time*.05)))*smoothstep(.55,.8,noise(p*.15))*caps*.07;

        // Scattered patches of old foam and bubbles, fixed to the water so they slide past at the boat's speed.
        if(dist<160.){
          float blot=smoothstep(.6,.82,noise(p*.06+7.))*smoothstep(.45,.75,noise(p*.31+2.));
          cap=max(cap,foamTex(p*1.7+3.,blot*flecks*(1.-smoothstep(60.,160.,dist))));
        }

        // Foam the boat makes: around the waterline, the bow wave, the churned wake and the Kelvin arms.
        float fwd=local.x, side=local.y;
        float foam=cap;
        if(fwd>-70. && fwd<12. && abs(side)<35.){
        float sp=clamp(speed,0.,1.6);
        float half_=hullHalf(fwd)*(1.-.55*heel*sign(side));
        float out_=abs(side)-half_;
        float inHull=step(-5.,fwd)*step(fwd,4.9);
        float ring=exp(-max(out_,0.)*4.)*inHull*(.3+.6*sp);
        float bowFoam=exp(-max(out_,0.)*1.3)*smoothstep(-.5,3.,fwd)*inHull*sp*1.1;
        float aft=-fwd-4.6;
        float churn=exp(-side*side/(.5+max(aft,0.)*.1))*smoothstep(-.5,.5,aft)*exp(-max(aft,0.)/(7.+sp*12.))*sp;
        float arm=abs(abs(side)-(aft+6.)*.354);
        float kelvin=exp(-arm*arm*4.)*smoothstep(-4.,1.,aft)*(1.-smoothstep(8.,32.,aft))*sp*.55;
        float boatFoam=foamTex(p*1.15,clamp(ring+bowFoam+churn+kelvin,0.,1.));
        // Disturbed, aerated water right behind the hull is lighter green-blue even without foam.
        col=mix(col,vec3(.05,.2,.2),clamp(churn*.5,0.,.4));
        // Contact shadow of the hull on the water.
        col*=1.-.35*exp(-max(out_,0.)*4.)*inHull;
        foam=max(cap,boatFoam);
        }
        foam=clamp(foam,0.,.95);
        vec3 foamCol=vec3(.82,.88,.9)*(.55+.45*max(dot(n,sun),0.))+vec3(.06,.07,.09);
        col=mix(col,foamCol,foam);

        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float fd=fogDensity*dist;
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-fd*fd));
      }`,
    }),
  )
  water.frustumCulled = false
  water.renderOrder = -0.5
  scene.add(water)

  // Sun with a tight shadow frustum round the boat (the boat stays at the origin; the world moves past).
  const sun = new T.DirectionalLight(new T.Color(1, 0.86, 0.68), 3.1)
  sun.target.position.set(0, 4.5, 0)
  sun.position.copy(SUN).multiplyScalar(40).add(sun.target.position)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -9.5, right: 9.5, top: 9.5, bottom: -9.5, near: 20, far: 62 })
  sun.shadow.mapSize.set(opts.shadowSize, opts.shadowSize)
  sun.shadow.radius = 3
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  scene.add(sun, sun.target, new T.HemisphereLight(0xcfe6f5, 0x1d4a55, 0.35))

  // Wind streaks: faint lines drifting with the true wind so you can see where it blows from.
  const streaks = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array(48 * 6), 3)
  streaks.setAttribute('position', points)
  const air = new T.LineSegments(streaks, new T.LineBasicMaterial({ color: 0xe6ffff, transparent: true, opacity: 0.28, fog: false }))
  air.frustumCulled = false
  scene.add(air)

  let travel = 0, windFrom = NaN, knots = 0, sea = 0
  let waves: Wave[] = waveField(0, 0)
  const ox = { x: 0, z: 0, t: 0 }

  function update(s: SimState, t: number, dt: number) {
    // The sea follows wind changes over a few seconds rather than snapping.
    if (Number.isNaN(windFrom)) (windFrom = s.wind), (knots = s.knots), (sea = s.sea)
    const k = 1 - Math.exp(-dt / 3.5)
    windFrom += (((s.wind - windFrom + 540) % 360) - 180) * k
    knots += (s.knots - knots) * k
    sea += (s.sea - sea) * (1 - Math.exp(-dt / 1.6))
    const scale = seaScale(sea)
    waves = waveField(windFrom, knots, scale)
    packWaves(waves, waveA, waveB)
    ox.x = s.x
    ox.z = s.z
    ox.t = t
    uniforms.time.value = t
    uniforms.offset.value.set(s.x, s.z)
    uniforms.speed.value = s.speed / 6
    uniforms.heel.value = s.heel
    uniforms.gust.value = knots
    uniforms.caps.value = T.MathUtils.smoothstep(knots, 7, 24) * 1.9 * Math.min(1.4, scale)
    uniforms.flecks.value = (0.2 + 0.25 * Math.min(1, scale)) * T.MathUtils.smoothstep(knots, 1, 10)
    const wind = uniforms.wind.value.set(-Math.sin(windFrom * rad), Math.cos(windFrom * rad))
    uniforms.bow.value.set(Math.sin(s.heading * rad), -Math.cos(s.heading * rad))
    travel += s.knots * 0.51444 * dt
    for (let i = 0; i < 48; i++) {
      const a = T.MathUtils.euclideanModulo(i * 17.73 + travel - s.x * wind.x - s.z * wind.y, 40) - 20
      const b = T.MathUtils.euclideanModulo(i * 11.23 + s.x * wind.y - s.z * wind.x, 32) - 16
      const x = a * wind.x - b * wind.y, z = a * wind.y + b * wind.x, y = 0.9 + (i % 7) * 0.37
      points.setXYZ(i * 2, x, y, z)
      points.setXYZ(i * 2 + 1, x + wind.x * s.knots * 0.075, y, z + wind.y * s.knots * 0.075)
    }
    points.needsUpdate = true
    air.visible = s.knots > 0
  }

  return {
    update,
    /** Boat position relative to the city's centre, for the city's reflection in the water. */
    setCity: (x: number, z: number) => uniforms.cityRel.value.set(x, z),
    /** Smoothed sea-state wave scale (for the boat's motion and spray). */
    seaScale: () => seaScale(sea),
    setShadowSize(size: number) {
      if (sun.shadow.mapSize.x === size) return
      sun.shadow.mapSize.set(size, size)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
    },
    /** Water height at a point relative to the boat (scene coordinates), matching the shader's wave field. */
    heightAt: (x: number, z: number) => heightAt(waves, x + ox.x, z + ox.z, ox.t),
    dispose() {
      envTarget.dispose()
      scene.environment = null
    },
  }
}
