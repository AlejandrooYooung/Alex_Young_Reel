// 时间轴聚焦锚点：glb 内 `focus-*` 空对象的名字，按顺序对应履历 entries（Resume.tsx）。
// 相机动画帧约定：第 0 帧首页；第 50·k 帧第 k 个时间轴节点；最后一帧作品区。
// 必须与 glb 里的时间轴 focus 空对象名一一对应、且数量 = Resume.tsx 的 entries 数。
// Trayectoria de 4 etapas → 4 paradas de cámara.
export const FOCUS_POINTS = ['focus-1', 'focus-2', 'focus-3', 'focus-4'] as const

// 每个时间轴节点在相机动画里占的帧数（节点 k 落在第 k·FRAMES_PER_NODE 帧）。
export const FRAMES_PER_NODE = 50
