import React, { useState, useEffect } from 'react';
import { reservationsApi } from '../../api/reservationsApi';
import { paymentsApi } from '../../api/paymentsApi';
import { roomsApi } from '../../api/roomsApi';
import { TableSkeleton } from '../../components/common/Skeletons';
import { toast } from '../../store/uiStore';
import { ROOM_STATUS_OPTIONS, getRoomStatusMeta } from '../../lib/roomStatus';
import {
  ClipboardList,
  LogIn,
  LogOut,
  CreditCard,
  AlertCircle,
  X,
  RefreshCw,
  Receipt,
  BedDouble,
  Sparkles,
} from 'lucide-react';
import ReservationReceiptModal from '../../components/reservations/ReservationReceiptModal';

export default function CheckInOutPage() {
  const [reservations, setReservations] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionLoading, setActionLoading] = useState(null);
  const [roomStatusLoading, setRoomStatusLoading] = useState(null);
  const [paymentModalData, setPaymentModalData] = useState(null);
  const [paymentModalPaymentId, setPaymentModalPaymentId] = useState(null);
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  // Payment modal state
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentCurrency, setPaymentCurrency] = useState('COP');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);

  const currencies = {
    COP: { symbol: '$', name: 'COP (Peso Colombiano)' },
  };

  const fetchAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [resList, roomsList] = await Promise.all([
        reservationsApi.getAllReservations({ per_page: 50 }),
        roomsApi.getAllRooms(),
      ]);
      const list = Array.isArray(resList?.data) ? resList.data : Array.isArray(resList) ? resList : [];
      setReservations(list);
      setRooms(roomsList?.data || []);
    } catch (err) {
      setError(err.message || 'Error al cargar reservas en recepción');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const handleCheckIn = async (id) => {
    setActionLoading(id);
    try {
      await reservationsApi.checkIn(id);
      await fetchAll();
      toast.success('Registro de entrada (Check-in) realizado exitosamente.');
    } catch (err) {
      toast.error(err.message || 'Error al registrar entrada');
    } finally {
      setActionLoading(null);
    }
  };

  const handleCheckOut = async (id) => {
    setActionLoading(id);
    try {
      await reservationsApi.checkOut(id);
      await fetchAll();
      toast.success(
        'Check-out completado. La habitación pasó a "En limpieza" y el registro se envió a Lista de Pagados.'
      );
    } catch (err) {
      toast.error(err.message || 'Error al realizar Check-out');
    } finally {
      setActionLoading(null);
    }
  };

  const handleQuickRoomStatus = async (roomId, newStatus) => {
    setRoomStatusLoading(roomId);
    try {
      await roomsApi.updateRoomStatus(roomId, newStatus);
      await fetchAll();
      toast.success(`Estado de habitación actualizado a "${getRoomStatusMeta(newStatus).label}".`);
    } catch (err) {
      toast.error(err.message || 'Error al actualizar el estado de la habitación');
    } finally {
      setRoomStatusLoading(null);
    }
  };

  const handleOpenPaymentModal = (res, paymentId) => {
    if (res.status === 'cancelled') {
      toast.warning('No se puede registrar pago para una reserva cancelada');
      return;
    }
    setPaymentModalData(res);
    setPaymentModalPaymentId(paymentId || res.payments?.[0]?.id || null);
    setPaymentCurrency('COP');
    setPaymentMethod('cash');
    const grandCop = Number(res.grand_total || res.final_total || 0);
    setPaymentAmount(
      new Intl.NumberFormat('es-CO', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(grandCop)
    );
    setPaymentRef(`EFECTIVO-REC-${Date.now().toString().slice(-4)}`);
  };

  const handleMethodChange = (newMethod) => {
    setPaymentMethod(newMethod);
    const prefixMap = {
      cash: 'EFECTIVO-REC',
      transfer: 'TRF-BANCO',
      credit_card: 'TC-POS',
      debit_card: 'TD-POS',
    };
    const prefix = prefixMap[newMethod] || 'TXN';
    setPaymentRef(`${prefix}-${Date.now().toString().slice(-4)}`);
  };

  const handleAmountChange = (e) => {
    const val = e.target.value;
    const numericVal = val.replace(/\D/g, '');
    if (!numericVal) {
      setPaymentAmount('');
      return;
    }
    setPaymentAmount(new Intl.NumberFormat('es-CO').format(parseInt(numericVal, 10)));
  };

  const handlePaymentSubmit = async (e) => {
    e.preventDefault();
    setPaymentSubmitting(true);
    try {
      let parsedAmount = paymentAmount;
      if (typeof parsedAmount === 'string') {
        parsedAmount = parseFloat(parsedAmount.replace(/\./g, '').replace(/,/g, ''));
      }

      await paymentsApi.registerOrConfirmPayment({
        reservationId: paymentModalData.id,
        paymentId: paymentModalPaymentId,
        amount: parsedAmount,
        payment_method: paymentMethod,
        transaction_ref: paymentRef,
        notes: `Pago verificado en recepción vía ${paymentMethod}`,
        userId: paymentModalData.user_id,
      });

      setPaymentModalData(null);
      setPaymentModalPaymentId(null);
      await fetchAll();
      toast.success('¡Pago registrado exitosamente! Se ha desbloqueado el Check-out para esta reserva.');
    } catch (err) {
      if (err.response?.status === 409) {
        toast.info('Este pago ya fue confirmado anteriormente.');
        setPaymentModalData(null);
        setPaymentModalPaymentId(null);
        await fetchAll();
      } else {
        toast.error(err.message || 'Error al registrar pago');
      }
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const activeReservations = reservations.filter(
    (res) => res.status !== 'checked_out' && res.status !== 'cancelled'
  );

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900/50 py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-black text-slate-900 dark:text-slate-50 tracking-tight flex items-center gap-2.5">
              <ClipboardList className="w-7 h-7 text-brand-600" />
              Recepción: Entrada, Check-out & Pagos
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
              Control de estancia de huéspedes y estado operativo de habitaciones en tiempo real.
            </p>
          </div>

          <button
            onClick={fetchAll}
            className="self-start sm:self-auto flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 shadow-sm transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar Lista
          </button>
        </div>

        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Quick Operational Room Status Strip */}
        {!loading && rooms.length > 0 && (
          <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
                <BedDouble className="w-4 h-4 text-brand-600" />
                Estado Operativo de Habitaciones ({rooms.length})
              </h2>
              <span className="text-[11px] text-slate-400">
                Cambia a "Disponible" cuando termine el aseo o mantenimiento
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {rooms.map((rm) => {
                const meta = getRoomStatusMeta(rm.status);
                return (
                  <div
                    key={rm.id}
                    className="p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-extrabold text-xs text-slate-900 dark:text-slate-50">
                        Hab. {rm.room_number}
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.dotColor }}
                        title={meta.label}
                      />
                    </div>
                    <select
                      value={rm.status}
                      disabled={roomStatusLoading === rm.id}
                      onChange={(e) => handleQuickRoomStatus(rm.id, e.target.value)}
                      className={`w-full text-[11px] font-bold rounded-xl px-2 py-1 border focus:outline-none ${meta.selectClass}`}
                    >
                      {ROOM_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {rm.status === 'cleaning' && (
                      <button
                        type="button"
                        disabled={roomStatusLoading === rm.id}
                        onClick={() => handleQuickRoomStatus(rm.id, 'available')}
                        className="w-full py-1 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold flex items-center justify-center gap-1 transition-colors"
                      >
                        <Sparkles className="w-3 h-3" />
                        Marcar Disponible
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Reservations Table */}
        {loading ? (
          <TableSkeleton rows={5} columns={6} />
        ) : (
          <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-4 px-6">Reserva / Huésped</th>
                    <th className="py-4 px-6">Habitación</th>
                    <th className="py-4 px-6">Fechas</th>
                    <th className="py-4 px-6">Total</th>
                    <th className="py-4 px-6">Estado</th>
                    <th className="py-4 px-6 text-right">Acciones de Recepción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50 text-sm">
                  {activeReservations.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-12 text-center text-slate-500 dark:text-slate-400 font-medium"
                      >
                        No hay reservas activas pendientes en recepción.
                      </td>
                    </tr>
                  ) : (
                    activeReservations.map((res) => {
                      const guestName = res.user
                        ? `${res.user.first_name || ''} ${res.user.last_name || ''}`.trim() ||
                          res.user.email
                        : `Usuario #${res.user_id}`;
                      const grandCop = Number(res.grand_total || res.final_total || 0);

                      return (
                        <tr
                          key={res.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                        >
                          <td className="py-4 px-6">
                            <span className="font-extrabold text-slate-900 dark:text-slate-50 block">
                              Reserva #{res.id} • {guestName}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {res.user?.document_id ? `CC ${res.user.document_id} • ` : ''}
                              {res.num_guests} huésped(es)
                            </span>
                          </td>

                          <td className="py-4 px-6">
                            <span className="font-bold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-700 px-2.5 py-1 rounded-lg text-xs whitespace-nowrap">
                              {res.room?.room_number
                                ? `Hab. ${res.room.room_number}`
                                : `Hab. #${res.room_id}`}
                            </span>
                          </td>

                          <td className="py-4 px-6 text-xs text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                            <div>
                              Entrada:{' '}
                              <span className="font-bold text-slate-800 dark:text-slate-100">
                                {res.check_in_date}
                              </span>
                            </div>
                            {res.estimated_arrival_time && (
                              <div className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 mt-0.5">
                                Llegada: {res.estimated_arrival_time}
                              </div>
                            )}
                            <div>
                              Salida:{' '}
                              <span className="font-bold text-slate-800 dark:text-slate-100">
                                {res.check_out_date}
                              </span>
                            </div>
                          </td>

                          <td className="py-4 px-6 whitespace-nowrap">
                            <span className="font-black text-slate-900 dark:text-slate-50">
                              ${grandCop.toLocaleString('es-CO')} COP
                            </span>
                            {Number(res.extras_total) > 0 && (
                              <span className="block text-[11px] text-brand-600 font-semibold">
                                Incluye ${Number(res.extras_total).toLocaleString('es-CO')} en servicios
                              </span>
                            )}
                            {res.is_paid ? (
                              <span className="block text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                                Pago Confirmado {res.payment_method ? `• ${res.payment_method}` : ''}
                              </span>
                            ) : (
                              <span className="block text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                                Cobro pendiente en recepción
                              </span>
                            )}
                          </td>

                          <td className="py-4 px-6">
                            <span
                              className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                                res.status === 'confirmed'
                                  ? 'bg-blue-50 text-blue-700'
                                  : res.status === 'checked_in'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {res.status === 'confirmed'
                                ? 'CONFIRMADA'
                                : res.status === 'checked_in'
                                ? 'EN EL HOTEL'
                                : res.status === 'pending'
                                ? 'PENDIENTE'
                                : res.status.toUpperCase()}
                            </span>
                          </td>

                          <td className="py-4 px-6">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {res.status === 'confirmed' && (
                                <button
                                  onClick={() => handleCheckIn(res.id)}
                                  disabled={actionLoading === res.id}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all disabled:opacity-50"
                                >
                                  <LogIn className="w-3.5 h-3.5" />
                                  Registrar Entrada
                                </button>
                              )}

                              {!res.is_paid && res.status !== 'cancelled' && (
                                <button
                                  onClick={() => handleOpenPaymentModal(res, res.payments?.[0]?.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all"
                                  title="Registrar pago del huésped para habilitar Check-out"
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                  Registrar Pago
                                </button>
                              )}

                              {res.status === 'checked_in' && (
                                <div
                                  className="inline-block"
                                  title={
                                    !res.is_paid
                                      ? 'Requiere registro de pago previo para procesar la salida'
                                      : 'Realizar salida y pasar habitación a limpieza'
                                  }
                                >
                                  <button
                                    onClick={() => handleCheckOut(res.id)}
                                    disabled={actionLoading === res.id || !res.is_paid}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold shadow-sm transition-all ${
                                      !res.is_paid
                                        ? 'bg-slate-200 dark:bg-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed border border-dashed border-slate-300 dark:border-slate-600'
                                        : 'bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50'
                                    }`}
                                  >
                                    <LogOut className="w-3.5 h-3.5" />
                                    Check-out
                                  </button>
                                </div>
                              )}

                              <button
                                onClick={() => setSelectedReceipt(res)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-brand-50 hover:bg-brand-100 text-brand-700 rounded-xl text-xs font-bold transition-all"
                                title="Ver e Imprimir Comprobante"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                Recibo
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Payment Modal */}
        {paymentModalData && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 dark:border-slate-700/50 max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-brand-600" />
                  Registrar Pago de Reserva
                </h3>
                <button
                  onClick={() => setPaymentModalData(null)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:text-slate-300 rounded-full"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="text-xs text-slate-500 dark:text-slate-400 mb-4 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                <div className="flex justify-between">
                  <span>
                    Alojamiento (IVA incl.) —{' '}
                    {paymentModalData.room?.room_number
                      ? `Hab. ${paymentModalData.room.room_number}`
                      : `#${paymentModalData.room_id}`}
                    :
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    $
                    {Number(
                      paymentModalData.room_total_with_tax ?? paymentModalData.final_total ?? 0
                    ).toLocaleString('es-CO')}{' '}
                    COP
                  </span>
                </div>
                {Number(paymentModalData.extras_total) > 0 && (
                  <div className="flex justify-between text-brand-600 font-semibold">
                    <span>Servicios adicionales:</span>
                    <span>+${Number(paymentModalData.extras_total).toLocaleString('es-CO')} COP</span>
                  </div>
                )}
                <div className="border-t border-slate-200 dark:border-slate-700 pt-1 flex justify-between font-extrabold text-sm text-slate-900 dark:text-slate-50">
                  <span>Total a Cobrar:</span>
                  <span className="text-brand-700">
                    ${Number(paymentModalData.grand_total || paymentModalData.final_total || 0).toLocaleString('es-CO')} COP
                  </span>
                </div>
              </div>

              <form onSubmit={handlePaymentSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1.5">
                    Moneda de Pago
                  </label>
                  <div className="w-full mb-4 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center justify-between">
                    <span>COP (Peso Colombiano)</span>
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                      Moneda Principal
                    </span>
                  </div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1.5">
                    Monto a Pagar (COP)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-slate-400 font-bold">
                      {currencies[paymentCurrency].symbol}
                    </span>
                    <input
                      type="text"
                      required
                      value={paymentAmount}
                      onChange={handleAmountChange}
                      className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-3 py-2 text-sm font-bold text-slate-900 dark:text-slate-50 focus:ring-2 focus:ring-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1.5">
                    Método de Pago
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => handleMethodChange(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  >
                    <option value="cash">Efectivo (Recepción)</option>
                    <option value="transfer">
                      Transferencia bancaria (Bancolombia, Nequi, Daviplata)
                    </option>
                    <option value="credit_card">Tarjeta de crédito</option>
                    <option value="debit_card">Tarjeta de débito</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-1.5">
                    Referencia de Transacción
                  </label>
                  <input
                    type="text"
                    required
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="submit"
                    disabled={paymentSubmitting}
                    className="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow disabled:opacity-50"
                  >
                    {paymentSubmitting ? 'Procesando...' : 'Confirmar Pago'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentModalData(null)}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-semibold py-2.5 rounded-xl text-sm transition-all"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Printable Receipt Modal */}
        {selectedReceipt && (
          <ReservationReceiptModal
            reservation={selectedReceipt}
            onClose={() => setSelectedReceipt(null)}
          />
        )}
      </div>
    </div>
  );
}
