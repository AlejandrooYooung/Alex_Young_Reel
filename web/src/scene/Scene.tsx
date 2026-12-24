import { Suspense, useMemo, useRef, useEffect, type MutableRefObject } from 'react'
import { useThree, useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { EffectComposer, Bloom, DepthOfField, SMAA } from '@react-three/postprocessing'
import * as THREE from 'three'
import Env from './Env'
import { FOCUS_POINTS, FRAMES_PER_NODE } from '../data/focusPoints'

useGLTF.preload(`${import.meta.env.BASE_URL}models/me.glb`)

// Tono de piel más moreno (sin tocar me.glb): oscurece solo los píxeles de piel de la textura de la cara.
// Mismo ajuste que la versión 2 de la vista previa: L×0.9 y un poco menos de saturación en Lab.
const SKIN_GLSL = /* glsl */ `
vec3 skSrgbToLin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }
vec3 skLinToSrgb(vec3 c){ c=max(c,0.0); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
float skF(float t){ return t>0.008856 ? pow(t,1.0/3.0) : 7.787*t+16.0/116.0; }
float skFi(float t){ float t3=t*t*t; return t3>0.008856 ? t3 : (t-16.0/116.0)/7.787; }
vec3 skLinToLab(vec3 c){
  vec3 x = mat3(0.4124,0.2126,0.0193, 0.3576,0.7152,0.1192, 0.1805,0.0722,0.9505)*c;
  x /= vec3(0.95047,1.0,1.08883);
  vec3 f = vec3(skF(x.x),skF(x.y),skF(x.z));
  return vec3(116.0*f.y-16.0, 500.0*(f.x-f.y), 200.0*(f.y-f.z));
}
vec3 skLabToLin(vec3 l){
  float fy=(l.x+16.0)/116.0, fx=fy+l.y/500.0, fz=fy-l.z/200.0;
  vec3 x = vec3(skFi(fx),skFi(fy),skFi(fz))*vec3(0.95047,1.0,1.08883);
  return mat3(3.2406,-0.9689,0.0557, -1.5372,1.8758,-0.2040, -0.4986,0.0415,1.0570)*x;
}
vec3 skTone(vec3 lin){
  vec3 s = skLinToSrgb(lin);
  float mx=max(s.r,max(s.g,s.b)), mn=min(s.r,min(s.g,s.b)), d=mx-mn;
  float sat = mx>0.0 ? d/mx : 0.0;
  float h=0.0;
  if(d>1e-4){
    if(mx==s.r) h=mod((s.g-s.b)/d,6.0); else if(mx==s.g) h=(s.b-s.r)/d+2.0; else h=(s.r-s.g)/d+4.0;
    h*=60.0;
  }
  vec3 lab = skLinToLab(lin);
  float chroma = length(lab.yz);
  float m = max(1.0-smoothstep(42.0,46.0,h), smoothstep(338.0,342.0,h))
          * smoothstep(0.18,0.21,sat) * smoothstep(0.41,0.45,mx) * smoothstep(18.0,22.0,chroma);
  vec3 t = vec3(lab.x*0.9, lab.y*0.94, lab.z*0.96+1.0);
  return mix(lin, max(skLabToLin(t),0.0), m);
}
`
function applySkinTone(material: any) {
  material.onBeforeCompile = (shader: any) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SKIN_GLSL)
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = skTone(diffuseColor.rgb);')
  }
  material.customProgramCacheKey = () => 'skin-tone-v2'
  material.needsUpdate = true
}


// Argolla de oro en la oreja izquierda (del personaje), pegada al nodo "man" del glb
function makeEarring() {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.018, 0.0038, 16, 48),
    new THREE.MeshStandardMaterial({ color: '#e0b24a', metalness: 1, roughness: 0.22 })
  )
  ring.name = 'arete-oro'
  ring.position.set(0.288, 0.262, -0.005)
  ring.rotation.set(0, Math.PI / 2, 0.1)
  ring.castShadow = true
  return ring
}

// Stickers de la cara: reemplaza AutoZone por Photoshop e iconn por Premiere (pinta sobre el atlas "logos")
const STICKER_PS = 'data:image/webp;base64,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'
const STICKER_PR = 'data:image/webp;base64,UklGRrgIAABXRUJQVlA4WAoAAAAQAAAA3wAA3wAAQUxQSL4BAAABkFBrb91IPwRBMARDMISBYAiGYAYDIRAMQRACQRAEQTOzaZvHHP/7TkRMAE4ppfWhqmtMoqmq9l4SvsVUh8W0urZ8sdTXmF5b8nWqxiRbkytIt5hoX9Lpmsdsv8upisWEezuPjJj0NZ+keMx7O0WPqR9ymGhMvuWDZI3p93xItiDQ6wHZg8O6m1iwmHeSNWj0vI8GkS579KBSdyhBZn9JnI0or4yg0+S5EoT254yRSM+0oHQ8Ic5JlEc9SNVHxkqkrRq0LlvKi8sPKYitP3Rm9IeVmRAgBbUVqNwswODGAeMmkgS5b4Wd3tgZnR0d7LiyE79+Vnpu/9/+v/1/+//2/+3/2/9/jTZ69I+fzo7yU9jpiZ0KJydDyQEaNwPI3DQARk0CsDBjAJCZaT/AiEkbjZeBTXFayhYWVgwPEyv1Ed45WfGkOCXlGTRGBp5f+fD0Quaj4dXGxsDrgwuTHcSoyNgzOxEV+2anoWLvysKC/SsHC47MTkDFsdmnr+Jo0bmzjBP2mRuCUxabNW84q/Q5GwknTmO+1oKTF50rq7hgWnyaRsFFpeoMWUu4stTFp2a0hG8wvfWhPh2qvWacEVZQOCDUBgAA8DAAnQEq4ADgAD49HI1EIiGhk1pdRCADxLK3cLmXAAzItzQO/2GzJ5TKyOfH4gG4A+wDhAP6B/Vesz/QD2AOk4+wD2ANV68Rf2Xth/uWOa6+/nvyn5Adpz+/fMdx5+UP9PxgdsRyBMwz+6efd9Gf2b1DfmH+L/8v+A+An+Pf1T/mf3TtJegt+un//Lca73EzL1BG9AAGDRgfDbWFOIQxFt2xeJ33qLpT/smUuZ5ojZWgW/jBXs8hR8M/qW+tMNSS9412pksRD4CbFhsW9jTfG1z9dz2ymERBCnRLiXQsCxMT6ZspGSUdx0ABh0Nrb4sYSbXUqHHYJoIgvyAm/6NjDAPm0+KdDtC8+cuaxZMFLAktN9CqFSbgtb8OTwgR8c+xHELAZeZneu0lLQqBmUiCbl2Q1NZg2zzxbtJZhTwhTkB+qyeimPahX0+ew0Apu6gm5evKW+tMMfVU5lCwXnWKsk+yUt8RBt0OniqMTzj+rEhv+zUy6d4W8mpW59HyLUdNJ2EkHVQnUdfjdX5hYmuOgAD+/DvYqtvaYizwiZvK0G1ETtbz+tpSK0oDUv/EXW/nrEOssUFZYUJUUA9ES7gTnYQHnJbfREbgxPXG/VWs4tJH0N0/mD+lrW+6YeMzRRzJ2McgmfOSNLb3YtoFEPlaikX6d0Za9GNPZTx8Qn1d3/7AhMZc5L7Qj+dP1A+e92y4x7+lwRd33391K+tAba5FZOpv47pUt0eaQvAh7+Ie5/btG06SIABZ2358Scvih3zpV12N2mdbujHOj4MLeSZyIsRD23Cq9qgyzBvohHTfu2D4nWlmaHq4weqeTPMKUFvbdozrjsdJdQps3lrlT2PGHf8Fzl1zkE64JuIhN3KyUpqeb2Ty3zSv8SZfGkhNnCoR3UtC/68Ph2IIdf/bZ6jNLL/C8j7E4PWMfoL9KtK4BJD6CV7OikrfgCtMMUrlmNdL20/D+GH0AxdLd/sUCegdV5/V8ux0NqjFyGl7k8HFfrswnMkUfT/hcP5TgLpYpUKobjM6owAWbOLvPC4KtgZYAAyPsu77L3entsPhr8hGOp4RvFy/5y0tG7rgZziIrXAXh1tPt8cOyA3WrhRdzLwEWM1mvw6tH/wkzLxMaU+naW1IxJCSXV3HZrhLNK3ekNN3SQWzNcR4iclD9sB0RgU9ebhZHvt1BoZwUBBP4Afan/BTTtt3zOjPZQZ/4sBrXQDEOM6j91eza6REMZGSjFM8RF/kcePxPiXn0+x+6hjIMHhijVfW67ZrE0j9Ax1dPDhX88ObGCDtsaVFh980x/O/h+BEwfZhFu3NWzmcfpLjt2yaRnP0t+pTSy8Olt2gyRV5DXxuqMHO3pbFcLsh6hbj3d+mPmwP1cOqf5tlfIwJnSLfN5gNMjIwpRoqyymMl5wiDecAqr2ydgN/3kt70OxNkWdSc56mNYy76vX4mALszu7r0FStVa1j62M75IaloMfahLWsLDzmqfFGIxwmKYuvoP8m894ONRDeQXQUp/82Yyfa/9C7ke9KOdR2HEPbHf/gPvbJ2917qUzslsY/jrkUAkXj4t5GcdRy2cpaBFAWnAbAdoemtDa4gUEbhfGNR/hZEy/28fgOHDdkDmafO2BSxCYJ5oNdJFscSUflcU6Yicb/L9b036Dbefg3LoqF8WtFGOfyu+J/UGZz2owKwLR/TIHii9B0m6UHWLqalIVZE0IL1Ho23X0bf0esDJxCVmFZiebOjGuKizlcYUT9k08v5Nqh+4QguQG03WGhJafI/xr/RqsTTwYrvtIDfHg08IDY1OP9xNHxCxv6PIdohwbDIZK+IB1Y/hyw5iq8prr+69NjsT55fGServvtAIpbhAS1Pxj2RwCjGPWY9qzwp8IlyHvqCaWtHIMswQuUI50UqsYPrx/MlAiUvi/C90a/r1XsoGys/Cur5MkqML6s4+QgDH/LTJ34lp3PK3972r76wt2sMCXg0U4ALn4XQn7UNnuwQ+F+tCbxdFX1Suh+iqYgsqlURM6dCovciFgRglSclP/w3xUYmCt23w7b13dmbm4riV9jRn/Bgp9MSyNKQmdRrhrso5XgZvBuG0SUHbl2yx8Md6vpmbo/HhvT90it1LfTwmUU3sLnmX84fb8wz31RUOhO1QR391gLIfc7s/f/PtczW5OP7gXXWOE6eOXvtUd1i6CCjtFtxtYa7Yqq6XoytaTZ6OVMgjlwMJ1k+EHrRt2bcknFaoois8avSzmZ8fzNs9TeQtDgS4oNT9RWjltThut1s9NTuxUi7S3WBKp0B3h2DB0yh3HvbO9z1j0CV1d9251bRuPjI/ITzL7u/n1IzqyAAAA='
// [x, y, ancho, alto] de cada sticker dentro del atlas de 2048 px
const STICKER_SWAPS: [string, number[]][] = [
  [STICKER_PS, [207, 353, 631, 351]],
  [STICKER_PR, [2, 722, 1266, 452]],
]
function swapLogoStickers(root: any) {
  let mat: any = null
  root.traverse((o: any) => {
    if (o.isMesh && o.material?.name === 'logos') mat = o.material
  })
  const src = mat?.map?.image
  if (!mat || !src || mat.userData.stickersSwapped) return
  mat.userData.stickersSwapped = true
  const load = (url: string) =>
    new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image()
      im.onload = () => res(im)
      im.onerror = rej
      im.src = url
    })
  Promise.all(STICKER_SWAPS.map(([url]) => load(url))).then((imgs) => {
    const W = src.width, H = src.height, k = W / 2048
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(src, 0, 0)
    STICKER_SWAPS.forEach(([, r], i) => {
      const [x, y, w, h] = r.map((v) => v * k)
      ctx.clearRect(x - 4 * k, y - 4 * k, w + 8 * k, h + 8 * k)
      ctx.drawImage(imgs[i], x + (w - h) / 2, y, h, h)
    })
    const tex = new THREE.CanvasTexture(canvas)
    tex.flipY = mat.map.flipY
    tex.colorSpace = mat.map.colorSpace
    tex.wrapS = mat.map.wrapS
    tex.wrapT = mat.map.wrapT
    tex.anisotropy = mat.map.anisotropy
    mat.map = tex
    mat.needsUpdate = true
  })
}

// 聚焦锚点（glb 内 focus-* 空对象），顺序对应履历节点；名单是唯一真源，见 data/focusPoints.ts
const POINTS = FOCUS_POINTS as readonly string[]
const M = POINTS.length // 时间轴节点数（= 履历条数），从名单推导，不写死
const RESUME_FRAMES = M * FRAMES_PER_NODE // 履历区帧数：每节点 FRAMES_PER_NODE 帧（节点 k → 第 k·50 帧）
const WORKS_ENTRANCE = 50 // 作品区"入场"（画廊屏幕从底部滑入覆盖）占的帧数
const FPS = 24 // 所有 clip @24fps 共享时间轴；相机动画总帧数运行时从 CameraAction clip 读（见 totalFrames）
const NODE_LINE = 0.3 // 节点"终点"参考线：条目顶部到达视口该高度(从上 30%)时锁定为该节点

// 上下渐变背景球（包裹相机），两端颜色可调
function GradientBackground() {
  // glb 相机视角很窄(~23°)，只看到渐变中间一条；陡度把可见窄带拉伸出完整过渡
  const top = '#6f906f'
  const bottom = '#dbd3b5'
  const steep = 1.4

  const uniforms = useMemo(
    () => ({
      uTop: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uSteep: { value: 1 },
    }),
    []
  )
  uniforms.uTop.value.set(top)
  uniforms.uBottom.value.set(bottom)
  uniforms.uSteep.value = steep

  return (
    <mesh scale={100}>
      <sphereGeometry args={[1, 32, 32]} />
      <shaderMaterial
        side={THREE.BackSide}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `}
        fragmentShader={/* glsl */ `
          uniform vec3 uTop;
          uniform vec3 uBottom;
          uniform float uSteep;
          varying vec3 vDir;
          void main() {
            // 以地平线(y=0)为中心按陡度拉伸，narrow-fov 下也能看到完整过渡
            float t = clamp(vDir.y * uSteep * 0.5 + 0.5, 0.0, 1.0);
            gl_FragColor = vec4(mix(uBottom, uTop, t), 1.0);
          }
        `}
      />
    </mesh>
  )
}

// 所有光源（HDRI 环境 + 半球 + 主/补方向光）
function Lights() {
  const c = {
    envIntensity: 0.85,
    hemiIntensity: 1.15,
    hemiSky: '#ffffff',
    hemiGround: '#404040',
    keyIntensity: 2.35,
    keyColor: '#ffd9c6',
    keyPos: [5, 8, 5] as [number, number, number],
    fillIntensity: 2.25,
    fillColor: '#9fc6ff',
    fillPos: [-5, 4, -4] as [number, number, number],
  }

  return (
    <>
      <Env
        intensity={c.envIntensity}
        rotationX={0}
        rotationY={0}
        rotationZ={0}
        asBackground={false}
        bgIntensity={0.4}
        bgBlur={0}
      />
      <hemisphereLight args={[c.hemiSky, c.hemiGround, c.hemiIntensity]} />
      <directionalLight
        position={c.keyPos}
        intensity={c.keyIntensity}
        color={c.keyColor}
        castShadow
        shadow-mapSize={[2048, 2048]}
      />
      <directionalLight position={c.fillPos} intensity={c.fillIntensity} color={c.fillColor} />
    </>
  )
}

// me.glb：模型 + glb 自带相机动画（滚动分 5 段擦除）+ 自动对焦 + 眼睛跟随
function Man2({
  focusRef,
  frameRef,
  dofBokehRef,
  dofRangeRef,
}: {
  focusRef: MutableRefObject<THREE.Vector3>
  frameRef: MutableRefObject<number>
  dofBokehRef: MutableRefObject<number>
  dofRangeRef: MutableRefObject<number>
}) {
  const posX = 0
  const posY = 0.4
  const posZ = -0.7
  const scale = 2.25
  const rotationY = 0

  // mobilePullback：移动端相机沿「焦点→相机」方向拉远的倍率（1 = 不变，1.2 = 远 20%）
  // mobileTimelineShift：移动端「时间轴阶段」相机水平位移，单位=视距占比（正=左移，负=右移，0=关）
  const cam = {
    damping: 0.1,
    dwell: 0.35,
    parallax: 4,
    parallaxEase: 0.1,
    mobilePullback: 1.2,
    mobileTimelineShift: 0.12,
  }

  const eye = {
    enabled: true,
    gain: 3,
    maxYaw: 15,
    maxPitch: 8,
    invertX: false,
    invertY: false,
    smooth: 0.44,
    crossEye: 45,
    crossRadius: 0.25,
  }

  const get = useThree((s) => s.get)
  const { scene, animations } = useGLTF(`${import.meta.env.BASE_URL}models/me.glb`)

  // 克隆模型；收集眼睛对象、聚焦锚点对象、glb 自带相机、各锚点景深开关
  const { model, eyes, points, startPoint, glbCam, focusNode, dof } = useMemo(() => {
    const clone = scene.clone(true)
    const eyes: any[] = []
    const pmap: Record<string, any> = {}
    let startPoint: any = null
    let glbCam: any = null
    let focusNode: any = null
    clone.traverse((o: any) => {
      if (o.isMesh) {
        o.castShadow = true
        o.receiveShadow = true
        // Piel un poco más morena (cara/cuerpo)
        if (o.material?.name === 'Material_0.002') applySkinTone(o.material)
      }
      if (o.isCamera) glbCam = o
      // 首页锚点：兼容旧名 focus-start 与 intro3d 统一命名 focus-0
      if (o.name === 'focus-start' || o.name === 'focus-0') startPoint = o
      if (o.name === 'focus-works') focusNode = o
      if (POINTS.includes(o.name)) pmap[o.name] = o
      if (/eye/i.test(o.name)) {
        // 平滑着色：重算平滑顶点法线 + 关闭 flatShading
        if (o.isMesh) {
          o.geometry.computeVertexNormals()
          const mats = Array.isArray(o.material) ? o.material : [o.material]
          mats.forEach((m: any) => {
            m.flatShading = false
            m.needsUpdate = true
          })
        }
        eyes.push({ obj: o, base: o.quaternion.clone(), x: o.position.x })
      }
    })
    // 按本地 x 定左右：最左眼 sx=-1、最右眼 sx=+1，用于斗鸡眼内转方向
    if (eyes.length > 1) {
      const xs = eyes.map((e) => e.x)
      const min = Math.min(...xs)
      const max = Math.max(...xs)
      const mid = (min + max) / 2
      eyes.forEach((e) => {
        e.sx = e.x < mid ? -1 : 1
      })
    } else {
      eyes.forEach((e) => (e.sx = 0))
    }
    const man = clone.getObjectByName('man')
    if (man && !man.getObjectByName('arete-oro')) man.add(makeEarring())
    swapLogoStickers(clone)
    const pts = POINTS.map((n) => pmap[n] || null)
    // 作品区锚点：优先 focus-works（旧 glb）；缺省（intro3d 统一命名不导）则复用末时间轴节点 focus-M。
    const works = focusNode || pts[pts.length - 1] || null
    // 首页锚点：focus-start / focus-0；都没有则回退首个时间轴节点。
    const start = startPoint || pts[0] || null
    // 逐锚点景深参数（intro3d 导出写入 userData/extras）：dofBokeh 虚化强度、dofFocusRange 清晰范围、
    // dofEnabled 开关（关→有效 bokeh 记 0）。has=false（老 glb 无这些字段）→ Post2 走原全局帧混合，行为不变。
    const ud = (o: any): any => o?.userData ?? {}
    const hasDofParams = [...pts, start, works].some((o) => ud(o).dofBokeh !== undefined)
    const effBokeh = (o: any): number => (ud(o).dofEnabled === false ? 0 : (ud(o).dofBokeh ?? 0))
    const effRange = (o: any): number => ud(o).dofFocusRange ?? 0
    return {
      model: clone,
      eyes,
      points: pts,
      startPoint: start,
      glbCam,
      focusNode: works,
      dof: {
        has: hasDofParams,
        bokeh: pts.map(effBokeh),
        range: pts.map(effRange),
        startBokeh: effBokeh(start),
        startRange: effRange(start),
        worksBokeh: effBokeh(works),
        worksRange: effRange(works),
      },
    }
  }, [scene])

  // 相机动画总帧数：从 CameraAction clip 读（回退到最长 clip / 默认履历+入场+横移），不写死。
  // 作品区帧段 = [RESUME_FRAMES, totalFrames]，长度随 glb 而定（当前 me.glb 为 100 帧）。
  const totalFrames = useMemo(() => {
    const clips: any[] = animations || []
    const cam = clips.find((c: any) => c.name === 'CameraAction')
    const clip = cam || (clips.length ? clips.reduce((a, b) => (b.duration > a.duration ? b : a)) : null)
    return clip ? Math.round(clip.duration * FPS) : RESUME_FRAMES + 2 * WORKS_ENTRANCE
  }, [animations])

  // 动画混合器：把全部 clip（manAction + CameraAction）都挂上，逐帧设 time + update(0) 擦除
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  const actions = useRef<any[]>([])
  useEffect(() => {
    if (!animations || animations.length === 0) return
    mixer.stopAllAction()
    actions.current = animations.map((clip) => {
      const a = mixer.clipAction(clip)
      a.play()
      a.paused = true
      return { action: a, duration: clip.duration }
    })
    return () => {
      mixer.stopAllAction()
      actions.current = []
    }
  }, [mixer, animations])

  // 不切换激活相机（避免后处理 CoC 缓存旧相机 near/far 导致整体糊）。
  // 改为每帧把 glb 相机的世界变换 + fov 拷到默认相机上。

  // window 级鼠标输入（smouse 为缓动后的值）
  const mouse = useRef({ x: 0, y: 0 })
  const smouse = useRef({ x: 0, y: 0 })
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouse.current.x = (e.clientX / window.innerWidth) * 2 - 1
      mouse.current.y = -((e.clientY / window.innerHeight) * 2 - 1)
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  // 移动端 / 触屏（无鼠标可跟随）：关闭眼睛跟随，眼睛保持默认朝向。
  // 判定 = 触屏指针 或 窄视口（≤640px，与移动端样式断点一致）。
  const isMobile = useRef(
    typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches === true ||
        window.innerWidth <= 640)
  )

  // 履历锚点 DOM 元素（决定当前播放到第几段）
  const anchorEls = useRef<any>(null)
  // 作品区画廊 DOM 元素（决定作品入场 / 横移阶段的帧）
  const galleryEl = useRef<any>(null)

  // 复用对象，避免每帧分配
  const frameSmooth = useRef(0)
  const posA = useRef(new THREE.Vector3())
  const posB = useRef(new THREE.Vector3())

  const tmpEuler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'))
  const tmpQuat = useRef(new THREE.Quaternion())
  const desiredQuat = useRef(new THREE.Quaternion())
  const tmpVec = useRef(new THREE.Vector3())

  // 拷贝 glb 相机世界变换用
  const camPos = useRef(new THREE.Vector3())
  const camQuat = useRef(new THREE.Quaternion())
  const camScl = useRef(new THREE.Vector3())
  const paraEuler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'))
  const paraQuat = useRef(new THREE.Quaternion())

  useFrame((_, dt) => {
    const a = 1 - Math.pow(cam.damping, dt)

    // 1) 由履历锚点（文档坐标）算连续索引 s：
    //    顶部 s≈-1，sysu 居中 s=0，hotsar=1 … zooop=4
    if (!anchorEls.current) {
      anchorEls.current = POINTS.map((n) => document.querySelector(`[data-point="${n}"]`))
    }
    const els = anchorEls.current
    // 节点停顿：对每段滚动做停顿重映射——靠近某节点的一段滚动里 s 保持不变（停顿），
    // 段中部快速过渡到下一节点。只改"滚动→s"的节奏，glb 动画仍是 s 的线性函数。
    const d = THREE.MathUtils.clamp(cam.dwell, 0, 0.49)
    const dwell = (t: number) => {
      if (d <= 0) return t
      if (t < d) return 0
      if (t > 1 - d) return 1
      return THREE.MathUtils.smoothstep((t - d) / (1 - 2 * d), 0, 1)
    }
    let sTarget = THREE.MathUtils.clamp(frameSmooth.current / FRAMES_PER_NODE - 1, -1, M - 1)
    if (els && els.length === M && els.every(Boolean)) {
      // 参考线在视口 NODE_LINE 高度；锚点用条目顶部（文字位置，不含底部大 padding）
      const refLine = window.scrollY + window.innerHeight * NODE_LINE
      const tops = els.map((el: any) => el.getBoundingClientRect().top + window.scrollY)
      if (refLine <= tops[0]) {
        // 顶部 → sysu 的渐入段：scrollY=0 时 s=-1（第 0 帧），sysu 到达参考线时 s=0
        const heroScroll = Math.max(1, tops[0] - window.innerHeight * NODE_LINE)
        sTarget = -1 + dwell(THREE.MathUtils.clamp(window.scrollY / heroScroll, 0, 1))
      } else if (refLine >= tops[M - 1]) {
        sTarget = M - 1
      } else {
        for (let i = 0; i < M - 1; i++) {
          if (refLine <= tops[i + 1]) {
            const t = (refLine - tops[i]) / Math.max(1, tops[i + 1] - tops[i])
            sTarget = i + dwell(t)
            break
          }
        }
      }
    }
    // 2) 帧驱动：先算"目标帧"（履历/作品统一，交界处两侧都是 RESUME_FRAMES → 连续），
    //    再对最终帧做一次缓动——避免之前"平滑 s + 直读 rectTop"两路径不一致导致的瞬跳。
    //    履历区 0–RESUME_FRAMES（节点 i→(i+1)·50）；作品区 = 入场（屏幕滑入）+ 首板块横移，直到末帧
    let frameTarget = THREE.MathUtils.clamp((sTarget + 1) * FRAMES_PER_NODE, 0, RESUME_FRAMES)
    let inWorks = false
    if (!galleryEl.current) galleryEl.current = document.querySelector('.wk-gallery')
    if (galleryEl.current) {
      const ih = window.innerHeight
      const rectTop = galleryEl.current.getBoundingClientRect().top
      const range = Math.max(0, galleryEl.current.offsetHeight - ih)
      if (rectTop < ih) {
        inWorks = true
        // 入场段结束帧（作品屏幕完全覆盖时）：履历末尾 + 入场帧数，钳到总帧
        const entranceEnd = Math.min(RESUME_FRAMES + WORKS_ENTRANCE, totalFrames)
        if (rectTop > 0) {
          // 作品屏幕从底部(rectTop=ih)滑到完全覆盖(rectTop=0)：入场帧段
          const pA = THREE.MathUtils.clamp(1 - rectTop / ih, 0, 1)
          frameTarget = RESUME_FRAMES + (entranceEnd - RESUME_FRAMES) * pA
        } else {
          // 已钉住，首板块水平移入（前一整屏 100vw 横移）：入场结束 → 末帧，之后定格末帧
          // 竖滚与横移 1:1（px）；横移 100vw = innerWidth px
          const scrolled = THREE.MathUtils.clamp(-rectTop, 0, range)
          const pB = THREE.MathUtils.clamp(scrolled / window.innerWidth, 0, 1)
          frameTarget = entranceEnd + (totalFrames - entranceEnd) * pB
        }
      }
    }
    // 缓动程度随目标帧过渡：≤RESUME_FRAMES 正常平滑；入场段渐关；入场后 a=1（直接跟手、无 smooth）
    const smoothOff = THREE.MathUtils.smoothstep(frameTarget, RESUME_FRAMES, RESUME_FRAMES + WORKS_ENTRANCE)
    const aEff = THREE.MathUtils.lerp(a, 1, smoothOff)
    frameSmooth.current += (frameTarget - frameSmooth.current) * aEff
    const frame = frameSmooth.current
    // 所有 clip 共享时间轴：time = frame/FPS，各自钳到自身时长
    // （较短的 clip 播完后保持末帧，相机 clip CameraAction 走满 totalFrames）
    if (actions.current.length) {
      const t = frame / FPS
      for (const { action: act, duration } of actions.current) {
        act.time = Math.min(t, duration)
      }
      mixer.update(0)
    }
    if (frameRef) frameRef.current = frame

    // 履历段用于对焦的连续索引：由平滑后的帧反推，确保对焦与镜头同步
    const s = THREE.MathUtils.clamp(frame / FRAMES_PER_NODE - 1, -1, M - 1)

    // 3) 自动对焦：作品区跟随 glb focus-works 空对象；履历区按 focus 锚点插值
    //    （在 mixer.update 之后取世界坐标，保证与当前帧一致）
    if (focusRef) {
      if (inWorks && focusNode) {
        focusNode.getWorldPosition(focusRef.current)
      } else if (s < 0 && startPoint && points[0]) {
        startPoint.getWorldPosition(posA.current)
        points[0].getWorldPosition(posB.current)
        focusRef.current.lerpVectors(posA.current, posB.current, THREE.MathUtils.clamp(s + 1, 0, 1))
      } else {
        const sc = THREE.MathUtils.clamp(s, 0, M - 1)
        const iA = Math.floor(sc)
        const iB = Math.min(iA + 1, M - 1)
        const f = sc - iA
        if (points[iA] && points[iB]) {
          points[iA].getWorldPosition(posA.current)
          points[iB].getWorldPosition(posB.current)
          focusRef.current.lerpVectors(posA.current, posB.current, f)
        }
      }
    }

    // 3b) 景深：glb 带逐锚点参数（intro3d 导出）时，沿当前连续索引在相邻锚点间插值 bokeh/focusRange，
    //     写入 refs 供 Post2 直接采用（忠实还原 intro3d）；无参数（老 glb）则写哨兵 -1 → Post2 走原全局帧混合。
    if (dofBokehRef && dofRangeRef) {
      if (!dof.has) {
        dofBokehRef.current = -1
      } else {
        const sample = (arr: number[], sv: number, wv: number): number => {
          if (inWorks) return wv
          if (s < 0) return THREE.MathUtils.lerp(sv, arr[0] ?? sv, THREE.MathUtils.clamp(s + 1, 0, 1))
          const sc = THREE.MathUtils.clamp(s, 0, M - 1)
          const iA = Math.floor(sc)
          const iB = Math.min(iA + 1, M - 1)
          return THREE.MathUtils.lerp(arr[iA] ?? 0, arr[iB] ?? 0, sc - iA)
        }
        dofBokehRef.current = sample(dof.bokeh, dof.startBokeh, dof.worksBokeh)
        // focusRange 按模型 group 缩放折算到世界单位（scene 被放大 scale 倍，清晰范围需同比放大才与 intro3d 观感一致）。
        dofRangeRef.current = sample(dof.range, dof.startRange, dof.worksRange) * scale
      }
    }

    // 2b) 拷贝 glb 相机世界变换到默认相机，并绕焦点做轨道式鼠标视差（焦点屏幕位置不变）
    const camera: any = get().camera
    if (glbCam && camera.isPerspectiveCamera) {
      glbCam.updateWorldMatrix(true, false)
      glbCam.matrixWorld.decompose(camPos.current, camQuat.current, camScl.current)
      // 鼠标缓动：无限趋近目标值
      const me = 1 - Math.pow(cam.parallaxEase, dt)
      smouse.current.x += (mouse.current.x - smouse.current.x) * me
      smouse.current.y += (mouse.current.y - smouse.current.y) * me
      const ax = THREE.MathUtils.degToRad(cam.parallax)
      paraEuler.current.set(-smouse.current.y * ax, -smouse.current.x * ax, 0)
      paraQuat.current.setFromEuler(paraEuler.current)
      // 绕焦点旋转相机位置 + 同步旋转朝向 → 焦点不动，仅四周产生视差
      tmpVec.current
        .copy(camPos.current)
        .sub(focusRef.current)
        .applyQuaternion(paraQuat.current)
      // 移动端沿「焦点→相机」方向整体拉远：焦点屏幕位置不变，主体更小、留白更多
      if (isMobile.current) tmpVec.current.multiplyScalar(cam.mobilePullback)
      tmpVec.current.add(focusRef.current)
      camera.position.copy(tmpVec.current)
      camera.quaternion.multiplyQuaternions(paraQuat.current, camQuat.current)
      // 移动端「时间轴阶段」把镜头整体左移，让主体从满宽文字后错开。
      // 权重：从 Hero 渐入(s: -0.8→0.3)、进入作品区随 smoothOff 渐出 → 无跳变。
      if (isMobile.current && cam.mobileTimelineShift !== 0) {
        const tlWeight = THREE.MathUtils.smoothstep(s, -0.8, 0.3) * (1 - smoothOff)
        if (tlWeight > 0) {
          // translateX 沿局部 +X（屏幕右）；取负 → 相机左移
          const dist = camera.position.distanceTo(focusRef.current)
          camera.translateX(-dist * cam.mobileTimelineShift * tlWeight)
        }
      }
      if (camera.fov !== glbCam.fov) {
        camera.fov = glbCam.fov
        camera.updateProjectionMatrix()
      }
    }

    // 4) 眼睛跟随（用当前激活相机做屏幕投影）；移动端 / 触屏则跳过
    if (!eye.enabled || eyes.length === 0 || isMobile.current) return
    const sx = eye.invertX ? -1 : 1
    const sy = eye.invertY ? -1 : 1

    let ax = 0
    let ay = 0
    for (const e of eyes) {
      e.obj.getWorldPosition(tmpVec.current).project(camera)
      ax += tmpVec.current.x
      ay += tmpVec.current.y
    }
    ax /= eyes.length
    ay /= eyes.length

    const mx = mouse.current.x - ax
    const my = mouse.current.y - ay
    const yawBase = sx * mx * THREE.MathUtils.degToRad(eye.maxYaw) * eye.gain
    const pitch = sy * -my * THREE.MathUtils.degToRad(eye.maxPitch) * eye.gain

    const dist = Math.hypot(mx, my)
    const convWeight = THREE.MathUtils.clamp(1 - dist / eye.crossRadius, 0, 1)
    const convRad = THREE.MathUtils.degToRad(eye.crossEye) * convWeight

    for (const e of eyes) {
      const yaw = yawBase - e.sx * convRad
      tmpEuler.current.set(pitch, yaw, 0)
      tmpQuat.current.setFromEuler(tmpEuler.current)
      desiredQuat.current.copy(tmpQuat.current).multiply(e.base)
      e.obj.quaternion.slerp(desiredQuat.current, eye.smooth)
    }
  })

  return (
    <group
      position={[posX, posY, posZ]}
      rotation={[0, (rotationY * Math.PI) / 180, 0]}
      scale={scale}
    >
      <primitive object={model} />
    </group>
  )
}

// 后处理：DepthOfField → Bloom → SMAA。
// DoF 焦点逐帧跟随 focusRef（自动对焦）；30–220 帧间收紧清晰范围、加大虚化。
function Post2({
  focusRef,
  frameRef,
  dofBokehRef,
  dofRangeRef,
}: {
  focusRef: MutableRefObject<THREE.Vector3>
  frameRef: MutableRefObject<number>
  dofBokehRef: MutableRefObject<number>
  dofRangeRef: MutableRefObject<number>
}) {
  const post = {
    bloomIntensity: 0.6,
    bloomThreshold: 0.82,
    dof: true,
    startBokeh: 7.4,
    startRange: 2.0,
    focusBokeh: 11.0,
    focusRange: 0.15,
    startBlendFrame: 48,
    endBlendFrame: RESUME_FRAMES - 50, // 末节点附近回到"起始帧"景深档（原 250−50=200）
  }

  const dofRef = useRef<any>(null)
  useFrame(() => {
    const e = dofRef.current
    if (!e) return
    if (e.target && focusRef) e.target.copy(focusRef.current)
    // 权重 w=1 用"开始帧档"，w=0 用"聚焦点档"。
    // 开头(f→0)和末节点(f→RESUME_FRAMES)都取开始帧档；中间各节点取聚焦点档。
    const f = frameRef ? frameRef.current : 0
    const wStart = 1 - THREE.MathUtils.smoothstep(f, 0, post.startBlendFrame)
    const wEnd = THREE.MathUtils.smoothstep(f, post.endBlendFrame, RESUME_FRAMES)
    const w = Math.max(wStart, wEnd)
    if (dofBokehRef && dofBokehRef.current >= 0) {
      // glb 自带逐锚点景深参数（intro3d 导出）：直接采用，忠实还原 intro3d 的虚化强度/清晰范围（bokeh=0 即该点关景深）。
      e.bokehScale = dofBokehRef.current
      if (e.cocMaterial) e.cocMaterial.focusRange = Math.max(1e-4, dofRangeRef ? dofRangeRef.current : post.focusRange)
    } else {
      // 老 glb（无逐锚点参数）：沿用原全局帧混合档位。
      e.bokehScale = THREE.MathUtils.lerp(post.focusBokeh, post.startBokeh, w)
      if (e.cocMaterial) e.cocMaterial.focusRange = THREE.MathUtils.lerp(post.focusRange, post.startRange, w)
    }
  })

  return (
    <EffectComposer multisampling={0} stencilBuffer={false} depthBuffer>
      {(post.dof ? (
        <DepthOfField
          ref={dofRef}
          target={[0, 1.3, 0]}
          worldFocusRange={post.focusRange}
          bokehScale={post.focusBokeh}
          height={480}
        />
      ) : null) as any}
      <Bloom
        mipmapBlur
        intensity={post.bloomIntensity}
        luminanceThreshold={post.bloomThreshold}
        luminanceSmoothing={0.3}
      />
      <SMAA />
    </EffectComposer>
  )
}

// 场景根组件：展示 me.glb（相机由 glb 动画 + 滚动驱动）
export default function Scene() {
  const focusRef = useRef(new THREE.Vector3(0, 1.3, 0))
  const frameRef = useRef(0)
  // 逐锚点景深（intro3d 导出的 glb 携带）：Man2 每帧写、Post2 读。dofBokeh=-1 表示无参数 → Post2 走旧全局混合。
  const dofBokehRef = useRef(-1)
  const dofRangeRef = useRef(0.15)
  return (
    <>
      <GradientBackground />

      <Suspense fallback={null}>
        <Lights />
        <Man2 focusRef={focusRef} frameRef={frameRef} dofBokehRef={dofBokehRef} dofRangeRef={dofRangeRef} />
      </Suspense>

      <Post2 focusRef={focusRef} frameRef={frameRef} dofBokehRef={dofBokehRef} dofRangeRef={dofRangeRef} />
    </>
  )
}
