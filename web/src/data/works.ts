// 作品集数据。增删板块 / 作品只改本文件，Works.tsx 仅负责渲染。

export interface WorkListItem {
  name: string
  meta?: string
  tags?: string[]
  link?: string
  slug?: string
}

export interface WorkGroup {
  heading: string
  items: string[]
}

export interface WorkSection {
  id: string
  no: string
  title: string
  tagline: string
  items?: WorkListItem[]
  groups?: WorkGroup[]
  awards?: string[]
  footer?: string
}

export interface WorksLang {
  title: string
  closeLabel: string
  openLabel: string
  hint: string
  awardsLabel: string
  visitLabel: string
  detailPlaceholder: string
  phImageLabel: string
  phButtonLabel: string
  countLabel: (n: number) => string
  sections: WorkSection[]
}

// ✏️ Tus trabajos. Cada sección es una tarjeta; agrega proyectos en items:
//   { name: 'Nombre del proyecto', meta: '2024 · Cliente', link: 'https://...' }
const WORKS_ES: WorksLang = {
  title: 'Trabajos',
  closeLabel: 'Regresar',
  openLabel: 'Ver proyectos',
  hint: 'Sigue bajando',
  awardsLabel: 'Premios',
  visitLabel: 'Ver proyecto',
  detailPlaceholder: 'Descripción del proyecto',
  phImageLabel: 'Imagen / Video',
  phButtonLabel: 'Ver más',
  countLabel: (n) => `${n} ${n === 1 ? 'proyecto' : 'proyectos'}`,
  sections: [
    { id: 'motion', no: '01', title: 'Motion Graphics', tagline: 'Animación y diseño en movimiento', items: [{ name: 'Próximamente', meta: 'Proyectos en preparación' }] },
    { id: 'tv', no: '02', title: 'Grafismo Televisivo', tagline: 'Paquetes gráficos · Transmisiones en vivo', items: [{ name: 'Próximamente', meta: 'Proyectos en preparación' }] },
    { id: 'post', no: '03', title: 'Edición y Postproducción', tagline: 'Comerciales · Cortometrajes · Corporativos', items: [{ name: 'Próximamente', meta: 'Proyectos en preparación' }] },
    { id: 'ia', no: '04', title: 'IA Audiovisual', tagline: 'Flujos de producción con inteligencia artificial', items: [{ name: 'Próximamente', meta: 'Proyectos en preparación' }] },
  ],
}
export const WORKS: Record<'zh' | 'en', WorksLang> = { zh: WORKS_ES, en: WORKS_ES }

// Portadas: pon una imagen por sección en public/works/covers/ y descomenta la línea.
export const SECTION_COVERS: Record<string, string> = {
  // motion: `${import.meta.env.BASE_URL}works/covers/motion.jpg`,
}

// 统计一个板块的作品数（items 或 groups 求和），用于索引行 hover 显示
export function sectionCount(section: WorkSection): number {
  if (section.items) return section.items.length
  if (section.groups) return section.groups.reduce((n, g) => n + g.items.length, 0)
  return 0
}
