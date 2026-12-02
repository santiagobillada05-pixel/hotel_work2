import React, { useState, useEffect } from 'react';
import { roomsApi } from '../../api/roomsApi';
import { roomBlocksApi } from '../../api/roomBlocksApi';
import { getLocalDateString, getFutureLocalDateString } from '../../api/reservationsApi';
import ImageGalleryEditor from '../../components/rooms/ImageGalleryEditor';
import { TableSkeleton } from '../../components/common/Skeletons';
import { toast, confirmAction } from '../../store/uiStore';
import {
  ROOM_STATUS_OPTIONS,
  getRoomStatusMeta,
  getBlockTypeMeta,
} from '../../lib/roomStatus';
import {
  BedDouble,
  Plus,
  Edit,
  Trash2,
  AlertCircle,
  X,
  RefreshCw,
  CalendarOff,
  Calendar,
  ShieldAlert,
} from 'lucide-react';

export default function ManageRoomsPage() {
  const [rooms, setRooms] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [blocksTableMissing, setBlocksTableMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Date block modal state
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [blockSubmitting, setBlockSubmitting] = useState(false);
  const today = getLocalDateString();
  const [blockForm, setBlockForm] = useState({
    room_id: '',
    apply_to_all: false,
    start_date: today,
    end_date: getFutureLocalDateString(3),
    block_type: 'maintenance',
    reason: '',
  });

  const initialFormData = {
    room_number: '',
    room_type: 'single',
    price_per_night: '',
    currency: 'COP',
    capacity: 1,
    description: '',
    amenities: '["WiFi", "Aire acondicionado", "Smart TV"]',
    floor: '1',
    image_urls: [''],
  };

  const [formData, setFormData] = useState(initialFormData);

  const fetchAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [roomsRes, blocksRes] = await Promise.all([
        roomsApi.getAllRooms({ per_page: 50, include_inactive: true }),
        roomBlocksApi.getRoomBlocks({ activeOnly: true }),
      ]);
      setRooms(roomsRes.data || []);
      setBlocks(blocksRes.data || []);
      setBlocksTableMissing(Boolean(blocksRes.tableMissing));
    } catch (err) {
      setError(err.message || 'Error al obtener habitaciones');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const handleOpenCreate = () => {
    setEditingRoom(null);
    setFormData(initialFormData);
    setModalOpen(true);
  };

  const handleOpenEdit = (room) => {
    setEditingRoom(room);
    const imgs =
      Array.isArray(room.image_urls) && room.image_urls.length > 0
        ? room.image_urls
        : room.image_url
        ? [room.image_url]
        : [''];
    setFormData({
      room_number: room.room_number,
      room_type: room.room_type,
      price_per_night: room.price_per_night.toString(),
      currency: room.currency || 'COP',
      capacity: room.capacity,
      description: room.description || '',
      amenities:
        typeof room.amenities === 'string'
          ? room.amenities
          : JSON.stringify(room.amenities || []),
      floor: room.floor || '',
      image_urls: imgs,
    });
    setModalOpen(true);
  };

  const handleStatusChange = async (roomId, newStatus) => {
    try {
      await roomsApi.updateRoomStatus(roomId, newStatus);
      await fetchAll();
      toast.success(`Estado actualizado a "${getRoomStatusMeta(newStatus).label}".`);
    } catch (err) {
      toast.error(err.message || 'Error al cambiar estado');
    }
  };

  const handleDelete = async (room) => {
    const ok = await confirmAction({
      title: `Desactivar Habitación ${room.room_number}`,
      message:
        '¿Deseas desactivar esta habitación (soft-delete)? No aparecerá en el catálogo para nuevas reservas, pero se conservará su historial.',
      confirmText: 'Sí, desactivar',
      cancelText: 'Cancelar',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await roomsApi.deleteRoom(room.id);
      await fetchAll();
      toast.success(`Habitación ${room.room_number} desactivada.`);
    } catch (err) {
      toast.error(err.message || 'Error al desactivar habitación');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validUrls = formData.image_urls.filter((u) => u && u.trim());
    if (validUrls.length === 0) {
      toast.warning('Debes agregar al menos 1 URL de imagen.');
      return;
    }
    setFormSubmitting(true);
    try {
      const payload = {
        ...formData,
        price_per_night: parseFloat(formData.price_per_night),
        capacity: parseInt(formData.capacity, 10),
        floor: parseInt(formData.floor || '1', 10),
        image_urls: validUrls,
      };

      if (editingRoom) {
        await roomsApi.updateRoom(editingRoom.id, payload);
        toast.success(`Habitación ${payload.room_number} actualizada.`);
      } else {
        await roomsApi.createRoom(payload);
        toast.success(`Habitación ${payload.room_number} creada exitosamente.`);
      }

      setModalOpen(false);
      await fetchAll();
    } catch (err) {
      toast.error(err.message || 'Error al guardar la habitación');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleOpenBlockModal = (room = null) => {
    setBlockForm({
      room_id: room ? String(room.id) : String(rooms.find((r) => r.is_active !== false)?.id || ''),
      apply_to_all: !room && rooms.length > 0 ? false : false,
      start_date: today,
      end_date: getFutureLocalDateString(3),
      block_type: 'maintenance',
      reason: '',
    });
    setBlockModalOpen(true);
  };

  const handleCreateBlock = async (e) => {
    e.preventDefault();
    setBlockSubmitting(true);
    try {
      await roomBlocksApi.createRoomBlock(blockForm);
      setBlockModalOpen(false);
      await fetchAll();
      toast.success('Bloqueo de fechas creado correctamente.');
    } catch (err) {
      toast.error(err.message || 'No se pudo crear el bloqueo de fechas.');
    } finally {
      setBlockSubmitting(false);
    }
  };

  const handleDeleteBlock = async (block) => {
    const ok = await confirmAction({
      title: 'Levantar bloqueo de fechas',
      message: `¿Deseas eliminar el bloqueo del ${block.start_date} al ${block.end_date} para la Habitación ${block.room?.room_number || block.room_id}?`,
      confirmText: 'Sí, desbloquear',
      cancelText: 'Cancelar',
      variant: 'warning',
    });
    if (!ok) return;

    try {
      await roomBlocksApi.deleteRoomBlock(block.id);
      await fetchAll();
      toast.success('Bloqueo eliminado. Las fechas vuelven a estar habilitadas.');
    } catch (err) {
      toast.error(err.message || 'Error al eliminar el bloqueo.');
    }
  };

  const coverImage = (room) => {
    if (Array.isArray(room.image_urls) && room.image_urls.length > 0) return room.image_urls[0];
    if (room.image_url) return room.image_url;
    return 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=150&q=80';
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900/50 py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-black text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-2.5">
              <BedDouble className="w-7 h-7 text-brand-600" />
              Gestión de Habitaciones
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
              Administra habitaciones, estados operativos y bloqueos por mantenimiento o temporada
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={fetchAll}
              className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl text-slate-700 dark:text-slate-200 shadow-sm transition-all"
              title="Actualizar"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => handleOpenBlockModal(null)}
              className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold shadow-md transition-all"
            >
              <CalendarOff className="w-4 h-4" />
              Bloquear Fechas
            </button>
            <button
              onClick={handleOpenCreate}
              className="flex items-center gap-2 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold shadow-md transition-all"
            >
              <Plus className="w-4 h-4" />
              Nueva Habitación
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Rooms Inventory Table */}
        {loading ? (
          <TableSkeleton rows={6} columns={6} />
        ) : (
          <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-4 px-6">Número / Foto</th>
                    <th className="py-4 px-6">Tipo</th>
                    <th className="py-4 px-6">Capacidad</th>
                    <th className="py-4 px-6">Tarifa / Noche</th>
                    <th className="py-4 px-6">Estado Operativo</th>
                    <th className="py-4 px-6 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50 text-sm">
                  {rooms.map((room) => {
                    const statusMeta = getRoomStatusMeta(room.status);
                    return (
                      <tr
                        key={room.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors ${
                          room.is_active === false ? 'opacity-50' : ''
                        }`}
                      >
                        <td className="py-4 px-6 flex items-center gap-3">
                          <img
                            src={coverImage(room)}
                            alt={room.room_number}
                            className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            onError={(e) => {
                              e.target.src =
                                'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=150&q=80';
                            }}
                          />
                          <div>
                            <span className="font-extrabold text-slate-900 dark:text-slate-50 block">
                              Habitación {room.room_number}
                              {room.is_active === false && (
                                <span className="ml-2 text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                                  Inactiva
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-slate-400">Piso {room.floor || 1}</span>
                            {Array.isArray(room.image_urls) && room.image_urls.length > 1 && (
                              <span className="text-[10px] text-brand-600 font-semibold block">
                                {room.image_urls.length} fotos
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-4 px-6 font-semibold text-slate-800 dark:text-slate-100 capitalize">
                          {room.room_type}
                        </td>

                        <td className="py-4 px-6 text-slate-600 dark:text-slate-300">
                          {room.capacity} persona(s)
                        </td>

                        <td className="py-4 px-6 font-extrabold text-slate-900 dark:text-slate-50 whitespace-nowrap">
                          $
                          {Number(
                            room.price_per_night > 0 && room.price_per_night < 2000
                              ? room.price_per_night * 4000
                              : room.price_per_night
                          ).toLocaleString('es-CO')}{' '}
                          COP
                        </td>

                        <td className="py-4 px-6">
                          <select
                            value={room.status}
                            onChange={(e) => handleStatusChange(room.id, e.target.value)}
                            className={`text-xs font-bold rounded-xl px-2.5 py-1.5 border focus:outline-none focus:ring-2 focus:ring-brand-500 ${statusMeta.selectClass}`}
                          >
                            {ROOM_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="py-4 px-6 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenBlockModal(room)}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                              title="Bloquear fechas (Mantenimiento / Temporada)"
                            >
                              <CalendarOff className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleOpenEdit(room)}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-brand-600 hover:bg-brand-50 rounded-lg transition-colors"
                              title="Editar"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            {room.is_active !== false && (
                              <button
                                onClick={() => handleDelete(room)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                title="Desactivar"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Active Date Blocks Section */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                <CalendarOff className="w-5 h-5 text-amber-500" />
                Bloqueos de Fechas Activos (Mantenimiento / Temporada)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Impide automáticamente que se creen o confirmen reservas en estas fechas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleOpenBlockModal(null)}
              className="self-start sm:self-auto px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo Bloqueo
            </button>
          </div>

          {blocksTableMissing ? (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Tabla `room_blocks` pendiente de crear en Supabase</p>
                <p className="mt-0.5">
                  Ejecuta el script <code>supabase_migration_v2_security_availability.sql</code> en
                  Supabase Dashboard &gt; SQL Editor para activar los bloqueos de fechas por
                  mantenimiento o temporada.
                </p>
              </div>
            </div>
          ) : blocks.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
              No hay bloqueos de fechas activos actualmente.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {blocks.map((blk) => {
                const typeMeta = getBlockTypeMeta(blk.block_type);
                return (
                  <div
                    key={blk.id}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-sm text-slate-900 dark:text-slate-50">
                          Hab. {blk.room?.room_number || `#${blk.room_id}`}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${typeMeta.badgeClass}`}
                        >
                          {typeMeta.label}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-brand-600" />
                        {blk.start_date} → {blk.end_date}
                      </div>
                      {blk.reason && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                          "{blk.reason}"
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteBlock(blk)}
                      className="w-full py-1.5 px-3 rounded-xl bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 text-xs font-bold transition-colors"
                    >
                      Quitar Bloqueo
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Create / Edit Room Modal */}
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 dark:border-slate-700/50 max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                  {editingRoom
                    ? 'Editar Habitación ' + editingRoom.room_number
                    : 'Nueva Habitación'}
                </h3>
                <button
                  onClick={() => setModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:text-slate-300 rounded-full"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Número
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      required
                      value={formData.room_number}
                      onChange={(e) =>
                        setFormData({ ...formData, room_number: e.target.value.replace(/\D/g, '') })
                      }
                      placeholder="101"
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Tipo
                    </label>
                    <select
                      value={formData.room_type}
                      onChange={(e) => setFormData({ ...formData, room_type: e.target.value })}
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    >
                      <option value="single">Individual</option>
                      <option value="double">Doble</option>
                      <option value="suite">Suite</option>
                      <option value="deluxe">Deluxe</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Tarifa
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        required
                        value={formData.price_per_night}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            price_per_night: e.target.value.replace(/\D/g, ''),
                          })
                        }
                        placeholder="150000"
                        className="w-2/3 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                      />
                      <div className="w-1/3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-xl px-2 py-2 text-xs font-bold text-center flex items-center justify-center">
                        COP ($)
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Capacidad
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      required
                      value={formData.capacity}
                      onChange={(e) =>
                        setFormData({ ...formData, capacity: e.target.value.replace(/\D/g, '') })
                      }
                      placeholder="2"
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Piso
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={formData.floor}
                      onChange={(e) =>
                        setFormData({ ...formData, floor: e.target.value.replace(/\D/g, '') })
                      }
                      placeholder="1"
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                    Fotos de la Habitación
                  </label>
                  <ImageGalleryEditor
                    images={formData.image_urls}
                    onChange={(urls) => setFormData({ ...formData, image_urls: urls })}
                    maxImages={10}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                    Descripción
                  </label>
                  <textarea
                    rows={2}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Habitación con cama king, minibar y balcón..."
                    className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                    Amenidades (JSON array)
                  </label>
                  <input
                    type="text"
                    value={formData.amenities}
                    onChange={(e) => setFormData({ ...formData, amenities: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>

                <div className="pt-3 flex gap-3">
                  <button
                    type="submit"
                    disabled={formSubmitting}
                    className="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow disabled:opacity-50"
                  >
                    {formSubmitting ? 'Guardando...' : 'Guardar Habitación'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-semibold py-2.5 rounded-xl text-sm transition-all"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Create Date Block Modal */}
        {blockModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 dark:border-slate-700/50 max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                  <CalendarOff className="w-5 h-5 text-amber-500" />
                  Bloquear Fechas por Mantenimiento / Temporada
                </h3>
                <button
                  onClick={() => setBlockModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:text-slate-300 rounded-full"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateBlock} className="space-y-4">
                <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900/40 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blockForm.apply_to_all}
                    onChange={(e) =>
                      setBlockForm({ ...blockForm, apply_to_all: e.target.checked })
                    }
                    className="rounded text-brand-600 focus:ring-brand-500"
                  />
                  Aplicar bloqueo a TODAS las habitaciones activas (Cierre general)
                </label>

                {!blockForm.apply_to_all && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Habitación
                    </label>
                    <select
                      value={blockForm.room_id}
                      onChange={(e) => setBlockForm({ ...blockForm, room_id: e.target.value })}
                      required
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    >
                      {rooms
                        .filter((r) => r.is_active !== false)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            Habitación {r.room_number} ({r.room_type})
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Fecha Inicio
                    </label>
                    <input
                      type="date"
                      min={today}
                      required
                      value={blockForm.start_date}
                      onChange={(e) => setBlockForm({ ...blockForm, start_date: e.target.value })}
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                      Fecha Fin (Reapertura)
                    </label>
                    <input
                      type="date"
                      min={blockForm.start_date || today}
                      required
                      value={blockForm.end_date}
                      onChange={(e) => setBlockForm({ ...blockForm, end_date: e.target.value })}
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                    Tipo de Bloqueo
                  </label>
                  <select
                    value={blockForm.block_type}
                    onChange={(e) => setBlockForm({ ...blockForm, block_type: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  >
                    <option value="maintenance">Mantenimiento / Reparación</option>
                    <option value="cleaning">Limpieza Profunda / Aseo</option>
                    <option value="season">Cierre de Temporada</option>
                    <option value="private_event">Evento Privado</option>
                    <option value="other">Otro Bloqueo Operativo</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1">
                    Motivo / Notas
                  </label>
                  <textarea
                    rows={2}
                    value={blockForm.reason}
                    onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })}
                    placeholder="Ej: Pintura y mantenimiento de aire acondicionado..."
                    className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="submit"
                    disabled={blockSubmitting}
                    className="flex-1 bg-amber-500 hover:bg-amber-600 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow disabled:opacity-50"
                  >
                    {blockSubmitting ? 'Bloqueando...' : 'Confirmar Bloqueo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlockModalOpen(false)}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-semibold py-2.5 rounded-xl text-sm transition-all"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
