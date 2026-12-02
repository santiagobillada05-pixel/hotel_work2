import React, { useState } from 'react';
import {
  X,
  Printer,
  Hotel,
  CheckCircle2,
  Clock,
  Receipt,
  Share2,
  Copy,
  Check,
  CreditCard,
  User,
  BedDouble,
} from 'lucide-react';
import { getActiveHotelInfo } from '../../lib/tenant';
import { toast } from '../../store/uiStore';

const STATUS_LABELS = {
  pending: { label: 'Pendiente de Confirmación', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  confirmed: { label: 'Confirmada', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  checked_in: { label: 'En el Hotel (Check-in)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  checked_out: { label: 'Completada (Check-out)', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  cancelled: { label: 'Cancelada', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const PAYMENT_METHOD_LABELS = {
  cash: 'Efectivo',
  transfer: 'Transferencia bancaria',
  credit_card: 'Tarjeta de crédito',
  debit_card: 'Tarjeta de débito',
};

const ROOM_TYPE_LABELS = {
  single: 'Individual',
  double: 'Doble',
  suite: 'Suite',
  deluxe: 'Deluxe',
};

export default function ReservationReceiptModal({ reservation, onClose }) {
  const [copied, setCopied] = useState(false);

  if (!reservation) return null;

  const hotel = getActiveHotelInfo();

  const nights = Math.max(
    1,
    Math.round(
      (new Date(reservation.check_out_date) - new Date(reservation.check_in_date)) /
        (1000 * 60 * 60 * 24)
    )
  );

  const rawFinal = Number(reservation.final_total || 0);
  const isLegacy = rawFinal > 0 && rawFinal < 2000;
  const mult = isLegacy ? 4000 : 1;

  const baseTotal = Math.round(Number(reservation.base_total || 0) * mult);
  const discountAmount = Math.round(Number(reservation.discount_amount || 0) * mult);
  const taxAmount = Math.round(Number(reservation.tax_amount || 0) * mult);

  const extrasList = Array.isArray(reservation.extras) ? reservation.extras : [];
  const extrasSum = extrasList.reduce(
    (s, e) => s + (Number(e.subtotal !== undefined ? e.subtotal : (e.unit_price || 0) * (e.quantity || 1)) || 0),
    0
  );

  const roomWithTax =
    reservation.room_total_with_tax !== undefined
      ? Number(reservation.room_total_with_tax)
      : baseTotal > 0
      ? Math.max(0, baseTotal + taxAmount - discountAmount)
      : Math.max(0, Math.round(rawFinal * mult) - extrasSum);

  const grandTotal =
    reservation.grand_total !== undefined
      ? Number(reservation.grand_total)
      : baseTotal > 0
      ? roomWithTax + extrasSum
      : Math.max(Math.round(rawFinal * mult), extrasSum);

  const fmtCop = (amt) =>
    amt != null ? `$${Math.round(Number(amt)).toLocaleString('es-CO')} COP` : '$0 COP';

  const guest = reservation.user;
  const guestFullName = guest
    ? `${guest.first_name || ''} ${guest.last_name || ''}`.trim() || guest.email
    : `Huésped Registrado #${reservation.user_id}`;

  const room = reservation.room;
  const roomTitle = room?.room_number
    ? `Habitación ${room.room_number}${room.room_type ? ` (${ROOM_TYPE_LABELS[room.room_type] || room.room_type})` : ''}`
    : `Habitación #${reservation.room_id}`;

  const statusMeta = STATUS_LABELS[reservation.status] || {
    label: reservation.status,
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  const completedPayment =
    reservation.completed_payment ||
    (Array.isArray(reservation.payments)
      ? reservation.payments.find((p) => p.status === 'completed')
      : null);
  const isPaid = Boolean(reservation.is_paid || completedPayment);
  const paymentMethodLabel = completedPayment?.payment_method
    ? PAYMENT_METHOD_LABELS[completedPayment.payment_method] || completedPayment.payment_method
    : reservation.payment_method
    ? PAYMENT_METHOD_LABELS[reservation.payment_method] || reservation.payment_method
    : null;

  const receiptCode = `#HW-${String(reservation.id).padStart(5, '0')}`;

  const buildShareText = () => {
    const lines = [
      `COMPROBANTE DE RESERVA ${receiptCode} - ${hotel.name}`,
      `Huésped: ${guestFullName}`,
      ...(guest?.document_id ? [`Documento: ${guest.document_id}`] : []),
      `Habitación: ${roomTitle}`,
      `Fechas: ${reservation.check_in_date} al ${reservation.check_out_date} (${nights} noche${nights > 1 ? 's' : ''})`,
      ...(reservation.estimated_arrival_time ? [`Llegada estimada: ${reservation.estimated_arrival_time}`] : []),
      `Estado reserva: ${statusMeta.label}`,
      `Alojamiento: ${fmtCop(baseTotal)}`,
      `IVA (19%): ${fmtCop(taxAmount)}`,
      ...(extrasSum > 0 ? [`Servicios adicionales: ${fmtCop(extrasSum)}`] : []),
      `Total General: ${fmtCop(grandTotal)}`,
      `Estado de pago: ${isPaid ? `PAGADO (${paymentMethodLabel || 'Recepción'})` : 'Pendiente de pago en recepción'}`,
    ];
    return lines.join('\n');
  };

  const handlePrint = () => {
    window.print();
  };

  const handleShareOrCopy = async () => {
    const text = buildShareText();
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Comprobante ${receiptCode} - ${hotel.name}`,
          text,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Resumen del comprobante copiado al portapapeles.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('No se pudo copiar el resumen automáticamente.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm print:static print:p-0 print:bg-white animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="receipt-print-sheet bg-white dark:bg-slate-800 rounded-3xl max-w-2xl w-full p-5 sm:p-8 shadow-2xl border border-slate-100 dark:border-slate-700/50 max-h-[92vh] overflow-y-auto print:max-h-none print:overflow-visible print:shadow-none print:border-none print:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Controls - Hidden when printing */}
        <div className="flex flex-wrap justify-between items-center gap-3 pb-5 mb-6 border-b border-slate-100 dark:border-slate-700/50 print:hidden">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            <Receipt className="w-4 h-4 text-brand-600" />
            Comprobante de Reserva & Pago
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShareOrCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-100 rounded-xl text-xs font-bold transition-all"
              title="Compartir o copiar resumen"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copiado
                </>
              ) : typeof navigator !== 'undefined' && navigator.share ? (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  Compartir
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold shadow transition-all"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:text-slate-300 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              aria-label="Cerrar comprobante"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Letterhead Area */}
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-brand-600 text-white rounded-2xl flex items-center justify-center font-bold text-xl shadow-md shrink-0">
                <Hotel className="w-7 h-7" />
              </div>
              <div>
                <h2 className="text-xl font-black text-slate-900 dark:text-slate-50 tracking-tight leading-none">
                  {hotel.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Gestión & Hospitalidad Hotelera
                </p>
                <p className="text-[11px] text-slate-400">
                  NIT: {hotel.nit} • {hotel.email}
                </p>
              </div>
            </div>

            <div className="sm:text-right">
              <span className="text-xs font-bold text-slate-400 block uppercase tracking-wider">
                Comprobante / Recibo
              </span>
              <span className="text-lg font-black text-slate-900 dark:text-slate-50">
                {receiptCode}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                Emisión:{' '}
                {reservation.created_at
                  ? new Date(reservation.created_at).toLocaleDateString('es-CO')
                  : new Date().toLocaleDateString('es-CO')}
              </span>
            </div>
          </div>

          {/* Payment Status Banner */}
          <div
            className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
              isPaid
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {isPaid ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <Clock className="w-5 h-5 text-amber-600 shrink-0" />
              )}
              <div>
                <p className="font-extrabold uppercase tracking-wider text-[11px]">
                  Estado de Pago: {isPaid ? 'PAGADO' : 'PENDIENTE DE PAGO EN RECEPCIÓN'}
                </p>
                {isPaid ? (
                  <p className="text-[11px] opacity-90">
                    Método: <strong>{paymentMethodLabel || 'Recepción'}</strong>
                    {completedPayment?.transaction_reference
                      ? ` • Ref: ${completedPayment.transaction_reference}`
                      : ''}
                    {completedPayment?.paid_at
                      ? ` • Fecha: ${new Date(completedPayment.paid_at).toLocaleDateString('es-CO')}`
                      : ''}
                  </p>
                ) : (
                  <p className="text-[11px] opacity-90">
                    El valor total se cancela en recepción al momento del check-in (efectivo, transferencia o tarjeta).
                  </p>
                )}
              </div>
            </div>
            <span
              className={`self-start sm:self-center px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${statusMeta.cls}`}
            >
              {statusMeta.label}
            </span>
          </div>

          {/* Guest & Reservation Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-700/80 text-xs">
            <div className="space-y-1">
              <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 mb-1">
                <User className="w-3.5 h-3.5 text-brand-600" />
                Datos del Huésped
              </span>
              <p className="font-extrabold text-slate-900 dark:text-slate-50 text-sm">
                {guestFullName}
              </p>
              {guest?.document_id && (
                <p className="text-slate-600 dark:text-slate-300">
                  Documento: <span className="font-semibold">{guest.document_id}</span>
                </p>
              )}
              {guest?.email && (
                <p className="text-slate-600 dark:text-slate-300 break-all">
                  Correo: <span className="font-semibold">{guest.email}</span>
                </p>
              )}
              {guest?.phone && (
                <p className="text-slate-600 dark:text-slate-300">
                  Teléfono: <span className="font-semibold">{guest.phone}</span>
                </p>
              )}
              <p className="text-slate-600 dark:text-slate-300">
                Huéspedes: <span className="font-semibold">{reservation.num_guests || 1}</span>
              </p>
            </div>

            <div className="space-y-1">
              <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 mb-1">
                <BedDouble className="w-3.5 h-3.5 text-brand-600" />
                Detalles de Estancia
              </span>
              <p className="text-slate-900 dark:text-slate-50 font-extrabold text-sm">
                {roomTitle}
              </p>
              {room?.floor && (
                <p className="text-slate-600 dark:text-slate-300">Piso {room.floor}</p>
              )}
              <p className="text-slate-600 dark:text-slate-300">
                Entrada: <span className="font-bold">{reservation.check_in_date}</span>
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                Salida: <span className="font-bold">{reservation.check_out_date}</span> ({nights}{' '}
                noche{nights > 1 ? 's' : ''})
              </p>
              {reservation.estimated_arrival_time && (
                <p className="text-slate-600 dark:text-slate-300">
                  Llegada estimada:{' '}
                  <span className="font-semibold">{reservation.estimated_arrival_time}</span>
                </p>
              )}
            </div>
          </div>

          {/* Breakdown Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 uppercase tracking-wider font-bold">
                  <th className="py-2.5">Concepto</th>
                  <th className="py-2.5 text-center">Cant. / Noches</th>
                  <th className="py-2.5 text-right">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                <tr>
                  <td className="py-3">
                    <span className="font-bold text-slate-800 dark:text-slate-100 block">
                      Alojamiento — {roomTitle}
                    </span>
                    <span className="text-slate-400 text-[11px]">
                      Tarifa base antes de IVA ({fmtCop(Math.round(baseTotal / nights))} / noche)
                    </span>
                  </td>
                  <td className="py-3 text-center font-semibold text-slate-700 dark:text-slate-200">
                    {nights} noche{nights > 1 ? 's' : ''}
                  </td>
                  <td className="py-3 text-right font-extrabold text-slate-900 dark:text-slate-50">
                    {fmtCop(baseTotal)}
                  </td>
                </tr>

                {discountAmount > 0 && (
                  <tr className="text-emerald-700 dark:text-emerald-400">
                    <td className="py-2.5 font-medium">Descuento aplicado</td>
                    <td className="py-2.5 text-center">-</td>
                    <td className="py-2.5 text-right font-bold">-{fmtCop(discountAmount)}</td>
                  </tr>
                )}

                <tr>
                  <td className="py-2.5 text-slate-600 dark:text-slate-300 font-semibold">
                    IVA (19%) — Impuesto al Valor Agregado
                  </td>
                  <td className="py-2.5 text-center text-slate-500">19%</td>
                  <td className="py-2.5 text-right font-semibold text-slate-800 dark:text-slate-100">
                    {fmtCop(taxAmount)}
                  </td>
                </tr>

                {/* Extras */}
                {extrasList.length > 0 && (
                  <>
                    <tr>
                      <td className="py-2 pt-3" colSpan="3">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          Servicios Adicionales
                        </span>
                      </td>
                    </tr>
                    {extrasList.map((extra, idx) => {
                      const qty = Number(extra.quantity) || 1;
                      const lineTotal =
                        extra.subtotal !== undefined
                          ? Number(extra.subtotal)
                          : (Number(extra.unit_price) || 0) * qty;
                      return (
                        <tr key={idx} className="text-slate-600 dark:text-slate-300">
                          <td className="py-2">
                            {extra.extra_service?.name || `Servicio #${extra.extra_service_id}`}
                          </td>
                          <td className="py-2 text-center">{qty}</td>
                          <td className="py-2 text-right font-semibold">{fmtCop(lineTotal)}</td>
                        </tr>
                      );
                    })}
                  </>
                )}
              </tbody>
              <tfoot>
                <tr className="text-slate-600 dark:text-slate-300 text-xs border-t border-slate-200 dark:border-slate-700">
                  <td className="pt-2.5" colSpan="2">
                    Subtotal Alojamiento (IVA 19% incluido)
                  </td>
                  <td className="pt-2.5 text-right font-semibold">{fmtCop(roomWithTax)}</td>
                </tr>
                {extrasSum > 0 && (
                  <tr className="text-slate-600 dark:text-slate-300 text-xs">
                    <td className="pt-1.5" colSpan="2">
                      Subtotal Servicios Adicionales
                    </td>
                    <td className="pt-1.5 text-right font-semibold">{fmtCop(extrasSum)}</td>
                  </tr>
                )}
                <tr className="border-t-2 border-slate-900 dark:border-slate-500 font-extrabold text-sm text-slate-900 dark:text-slate-50">
                  <td className="pt-3" colSpan="2">
                    {isPaid ? 'Total Pagado' : 'Total a Pagar en Recepción'}
                  </td>
                  <td className="pt-3 text-right text-brand-700 dark:text-brand-400 text-base font-black">
                    {fmtCop(grandTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {reservation.clean_special_requests && (
            <div className="p-3 bg-slate-50 dark:bg-slate-900/40 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                Notas / Peticiones especiales:{' '}
              </span>
              {reservation.clean_special_requests}
            </div>
          )}

          {/* Footer note */}
          <div className="pt-5 border-t border-slate-100 dark:border-slate-700/50 text-center text-[11px] text-slate-400 space-y-1">
            <p className="flex items-center justify-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
              <CreditCard className="w-3.5 h-3.5" />
              Medios aceptados en recepción: Efectivo, Transferencia bancaria, Tarjeta débito/crédito.
            </p>
            <p>Gracias por elegir {hotel.name}. Esperamos que disfrute plenamente de su estancia.</p>
            <p className="text-[10px]">
              Documento generado por {hotel.name} PMS • Comprobante {receiptCode}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
