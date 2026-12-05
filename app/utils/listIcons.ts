export const LIST_ICONS = {
  todo: 'i-lucide-list-todo',
  home: 'i-lucide-house',
  work: 'i-lucide-briefcase-business',
  school: 'i-lucide-graduation-cap',
  reading: 'i-lucide-book-open',
  writing: 'i-lucide-notebook-pen',
  ideas: 'i-lucide-lightbulb',
  goals: 'i-lucide-target',
  shopping: 'i-lucide-shopping-cart',
  food: 'i-lucide-utensils',
  coffee: 'i-lucide-coffee',
  gifts: 'i-lucide-gift',
  birthdays: 'i-lucide-cake',
  party: 'i-lucide-party-popper',
  events: 'i-lucide-calendar',
  someday: 'i-lucide-hourglass',
  fitness: 'i-lucide-dumbbell',
  running: 'i-lucide-footprints',
  health: 'i-lucide-heart-pulse',
  medicine: 'i-lucide-pill',
  mind: 'i-lucide-brain',
  sleep: 'i-lucide-bed',
  nutrition: 'i-lucide-apple',
  selfCare: 'i-lucide-bath',
  money: 'i-lucide-wallet',
  savings: 'i-lucide-piggy-bank',
  bills: 'i-lucide-receipt',
  admin: 'i-lucide-landmark',
  documents: 'i-lucide-file-text',
  mail: 'i-lucide-mail',
  calls: 'i-lucide-phone',
  insurance: 'i-lucide-shield-check',
  travel: 'i-lucide-plane',
  car: 'i-lucide-car',
  packing: 'i-lucide-luggage',
  trips: 'i-lucide-map',
  camping: 'i-lucide-tent',
  outdoors: 'i-lucide-mountain',
  garden: 'i-lucide-sprout',
  pets: 'i-lucide-paw-print',
  kids: 'i-lucide-baby',
  family: 'i-lucide-house-heart',
  love: 'i-lucide-heart',
  music: 'i-lucide-music',
  art: 'i-lucide-palette',
  photos: 'i-lucide-camera',
  games: 'i-lucide-gamepad-2',
  movies: 'i-lucide-film',
  code: 'i-lucide-code',
  repairs: 'i-lucide-wrench',
  cleaning: 'i-lucide-spray-can',
  clothes: 'i-lucide-shirt',
  deliveries: 'i-lucide-package',
  projects: 'i-lucide-rocket',
  wins: 'i-lucide-trophy',
  languages: 'i-lucide-languages',
} as const

export type ListIcon = keyof typeof LIST_ICONS

export const LIST_ICON_IDS = Object.keys(LIST_ICONS) as ListIcon[]

export function isListIcon(value: unknown): value is ListIcon {
  return typeof value === 'string' && Object.hasOwn(LIST_ICONS, value)
}

export function resolveListIcon(value: unknown): string | undefined {
  return isListIcon(value) ? LIST_ICONS[value] : undefined
}

export const LIST_ICON_COLUMNS = 8

export function iconGridStep(key: string, isRtl: boolean): number | undefined {
  const forward = isRtl ? -1 : 1
  if (key === 'ArrowRight') return forward
  if (key === 'ArrowLeft') return -forward
  if (key === 'ArrowDown') return LIST_ICON_COLUMNS
  if (key === 'ArrowUp') return -LIST_ICON_COLUMNS
  return undefined
}
