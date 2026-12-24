import { Suspense, useMemo, useRef, useEffect, type MutableRefObject } from 'react'
import { useThree, useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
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

// Stickers de la cara: reemplaza iconn por Premiere (pinta sobre el atlas "logos")
const STICKER_PR = 'data:image/webp;base64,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'
// [x, y, ancho, alto] de cada sticker dentro del atlas de 2048 px
const STICKER_SWAPS: [string, number[]][] = [
  [STICKER_PR, [2, 722, 1266, 452]],
]
// TV Azteca más chico (escala sobre su mismo centro)
const AZTECA = [8, 1193, 513, 375]
const AZTECA_SCALE = 0.7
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
    {
      const [x, y, w, h] = AZTECA.map((v) => v * k)
      const f = AZTECA_SCALE
      ctx.clearRect(x - 4 * k, y - 4 * k, w + 8 * k, h + 8 * k)
      ctx.drawImage(src, x, y, w, h, x + (w * (1 - f)) / 2, y + (h * (1 - f)) / 2, w * f, h * f)
    }
    STICKER_SWAPS.forEach(([, r], i) => {
      const [x, y, w, h] = r.map((v) => v * k)
      ctx.clearRect(x - 4 * k, y - 4 * k, w + 8 * k, h + 8 * k)
      // Premiere ahora va como calcomanía (ver FACE_DECALS); aquí solo se borra iconn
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

// Claqueta y Premiere del lado de TV Azteca (stickers proyectados sobre la piel)
const STICKER_CLAP = 'data:image/webp;base64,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'
const STICKER_CATS = 'data:image/webp;base64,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'
// Stickers proyectados sobre la cara (lado de TV Azteca): [imagen, x, y, tamaño, giro]
const FACE_DECALS: [string, number, number, number, number][] = [
  ['clap', 0.165, 0.305, 0.088, -0.12],
  ['pr', 0.225, 0.358, 0.054, 0.2],
  ['cats', 0.216, 0.296, 0.07, 0.22],
]
function addFaceDecals(root: any) {
  root.updateMatrixWorld(true)
  let head: any = null
  let ae: any = null
  root.traverse((o: any) => {
    if (o.isMesh && o.material?.name === 'Material_0.002') head = o
    if (o.isMesh && o.name === 'logo_aftereffects') ae = o.material?.map
  })
  if (!head || root.userData.faceDecals) return
  root.userData.faceDecals = true
  const clap = new THREE.TextureLoader().load(STICKER_CLAP)
  clap.colorSpace = THREE.SRGBColorSpace
  let aeTex: any = null
  if (ae) {
    aeTex = ae.clone()
    aeTex.repeat.set(1, ae.flipY ? 1 : -1)
    aeTex.offset.set(0, ae.flipY ? 0 : 1)
    aeTex.needsUpdate = true
  }
  const pr = new THREE.TextureLoader().load(STICKER_PR)
  pr.colorSpace = THREE.SRGBColorSpace
  const cats = new THREE.TextureLoader().load(STICKER_CATS)
  cats.colorSpace = THREE.SRGBColorSpace
  const maps: Record<string, any> = { clap, ae: aeTex, pr, cats }
  const ray = new THREE.Raycaster()
  const helper = new THREE.Object3D()
  FACE_DECALS.forEach(([key, x, y, size, spin]) => {
    const map = maps[key]
    if (!map) return
    ray.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1))
    const hit = ray.intersectObject(head, false)[0]
    if (!hit || !hit.face) return
    const n = hit.face.normal.clone().transformDirection(head.matrixWorld)
    helper.position.copy(hit.point)
    helper.lookAt(hit.point.clone().add(n))
    helper.rotateZ(spin)
    const geo = new DecalGeometry(head, hit.point, helper.rotation.clone(), new THREE.Vector3(size, size, size * 0.6))
    const mat = new THREE.MeshStandardMaterial({
      map, transparent: true, alphaTest: 0.3, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.5,
    })
    const m = new THREE.Mesh(geo, mat)
    m.name = 'sticker-' + key
    root.add(m)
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
    addFaceDecals(clone)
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
