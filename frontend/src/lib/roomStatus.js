export const ROOM_STATUS_META = {
  available: {
    value: 'available',
    label: 'Disponible',
    shortLabel: 'Disponible',
    description: 'Lista para reservar y recibir huéspedes.',
    selectClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    bannerClass: 'bg-emerald-600/90 text-white',
    dotColor: '#10B981',
    allowsDateReservation: true,
  },
  reserved: {
    value: 'reserved',
    label: 'Reservada',
    shortLabel: 'Reservada',
    description: 'Tiene una reserva confirmada o próxima; disponible en otras fechas libres.',
    selectClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    bannerClass: 'bg-amber-600/90 text-white',
    dotColor: '#F59E0B',
    allowsDateReservation: true,
  },
  occupied: {
    value: 'occupied',
    label: 'Ocupada',
    shortLabel: 'Ocupada',
    description: 'Actualmente ocupada por un huésped en el hotel.',
    selectClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
    bannerClass: 'bg-blue-600/90 text-white',
    dotColor: '#3B82F6',
    allowsDateReservation: false,
  },
  cleaning: {
    value: 'cleaning',
    label: 'En limpieza',
    shortLabel: 'En limpieza',
    description: 'En proceso de alistamiento y aseo tras check-out.',
    selectClass: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800',
    badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800',
    bannerClass: 'bg-cyan-600/90 text-white',
    dotColor: '#06B6D4',
    allowsDateReservation: false,
  },
  maintenance: {
    value: 'maintenance',
    label: 'Mantenimiento',
    shortLabel: 'Mantenimiento',
    description: 'Fuera de servicio por mantenimiento o remodelación.',
    selectClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
    bannerClass: 'bg-rose-600/90 text-white',
    dotColor: '#F43F5E',
    allowsDateReservation: false,
  },
};

export const ROOM_STATUS_OPTIONS = [
  ROOM_STATUS_META.available,
  ROOM_STATUS_META.reserved,
  ROOM_STATUS_META.occupied,
  ROOM_STATUS_META.cleaning,
  ROOM_STATUS_META.maintenance,
];

export function getRoomStatusMeta(status) {
  return ROOM_STATUS_META[status] || ROOM_STATUS_META.available;
}

export const BLOCK_TYPE_META = {
  maintenance: {
    value: 'maintenance',
    label: 'Mantenimiento',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
  },
  cleaning: {
    value: 'cleaning',
    label: 'Limpieza Profunda',
    badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800',
  },
  season: {
    value: 'season',
    label: 'Cierre de Temporada',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  private_event: {
    value: 'private_event',
    label: 'Evento Privado',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
  },
  other: {
    value: 'other',
    label: 'Bloqueo Operativo',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
};

export function getBlockTypeMeta(type) {
  return BLOCK_TYPE_META[type] || BLOCK_TYPE_META.other;
}
