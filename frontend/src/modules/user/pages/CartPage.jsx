import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, ChevronRight, CheckCircle2, CreditCard, Banknote, Smartphone, ShieldCheck } from 'lucide-react';
import { UserHeader } from '../components/UserHeader';
import { CartItemRow } from '../components/CartItemRow';
import { EmptyState } from '@/shared/components/EmptyState';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/Button';
import { useUserCart } from '../context/UserCartContext';
import { useUserSession } from '../context/UserSessionContext';
import { formatCurrency } from '@/shared/utils/formatters';
import { userApiService } from '../services/userApiService';

export function CartPage() {
  const navigate = useNavigate();
  const { items, updateQuantity, removeFromCart, clearCart, cartTotal, cartCount } = useUserCart();
  const { session } = useUserSession();

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('upi'); // 'upi' | 'card' | 'counter'
  const [isProcessing, setIsProcessing] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(null);

  const handleClear = () => {
    clearCart();
    setClearConfirmOpen(false);
  };

  const handleProceedPayment = () => {
    setPaymentModalOpen(true);
  };

  const handleConfirmOrder = async () => {
    setIsProcessing(true);
    try {
      const orderPayload = {
        tableNumber: session.tableNumber,
        guestName: session.guestName || 'Guest',
        phone: session.phone || 'N/A',
        items,
        totalAmount: cartTotal,
        paymentMethod,
        paymentStatus: paymentMethod === 'counter' ? 'Pending at Counter' : 'Paid Online',
        cafeSlug: session.cafeId,
        cafeName: session.cafeName,
      };

      const placed = await userApiService.placeOrder(orderPayload);
      clearCart();
      setIsProcessing(false);
      setPaymentModalOpen(false);
      setOrderSuccess(placed);
    } catch (e) {
      setIsProcessing(false);
      alert('Order could not be processed. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start sm:p-4 md:p-6 pb-28 transition-colors">
      <div className="w-full max-w-md bg-white min-h-screen sm:min-h-0 sm:rounded-3xl sm:border sm:border-zinc-200/80 sm:shadow-xl flex flex-col justify-between p-5 sm:p-7 pb-28">
        <div>
          {/* Top Bar: Back, "Your Cart", Trash Icon */}
          <UserHeader
            variant="cart"
            onClearCart={items.length > 0 ? () => setClearConfirmOpen(true) : undefined}
          />

          {items.length === 0 ? (
            <div className="py-16">
              <EmptyState
                title="Your cart is empty"
                description="Explore our menu and add items to your dining table."
                actionLabel="Explore Menu"
                onAction={() => navigate('/user/menu')}
              />
            </div>
          ) : (
            <div className="space-y-4 pt-3">
              {/* Cart Items List */}
              <div className="space-y-3">
                {items.map((item) => (
                  <CartItemRow
                    key={item.id}
                    item={item}
                    onUpdateQuantity={updateQuantity}
                    onRemove={removeFromCart}
                  />
                ))}
              </div>

              {/* Add More Items Row */}
              <button
                type="button"
                onClick={() => navigate('/user/menu')}
                className="w-full bg-white border border-dashed border-zinc-300 rounded-2xl p-3.5 flex items-center justify-between text-zinc-800 hover:bg-zinc-50 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-6 h-6 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-700">
                    <Plus className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-bold">Add more items</span>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>

              {/* Table Reference Note */}
              <div className="text-[11px] text-zinc-400 text-center pt-2">
                Serving to <strong className="text-zinc-700">Table {session.tableNumber}</strong>
                {session.guestName ? ` for ${session.guestName}` : ''}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Bottom Bar: Total Amount & Proceed to Payment */}
        {items.length > 0 && (
          <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-zinc-200/80 p-4 max-w-md mx-auto sm:rounded-b-3xl space-y-3 shadow-xl">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-zinc-600">Total Amount</span>
              <span className="text-lg font-black text-zinc-950">
                {formatCurrency(cartTotal)}
              </span>
            </div>

            <Button
              variant="primary"
              size="full"
              onClick={handleProceedPayment}
              className="rounded-full shadow-md text-sm font-bold py-3.5"
            >
              Proceed to Payment
            </Button>
          </div>
        )}
      </div>

      {/* Clear Cart Confirmation Modal */}
      <Modal
        isOpen={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        title="Clear Cart?"
      >
        <div className="space-y-4">
          <p className="text-xs text-zinc-500">
            Are you sure you want to remove all items from your cart?
          </p>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setClearConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={handleClear}>
              Clear All
            </Button>
          </div>
        </div>
      </Modal>

      {/* Payment Selection & Checkout Modal */}
      <Modal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title="Complete Payment"
      >
        <div className="space-y-4">
          <div className="bg-zinc-50 p-3 rounded-xl flex justify-between items-center text-xs">
            <span className="text-zinc-500">Payable Amount:</span>
            <span className="text-base font-extrabold text-zinc-950">
              {formatCurrency(cartTotal)}
            </span>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-zinc-700 block">
              Select Payment Method:
            </label>

            {/* UPI Option */}
            <div
              onClick={() => setPaymentMethod('upi')}
              className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                paymentMethod === 'upi'
                  ? 'border-zinc-900 bg-zinc-900/5'
                  : 'border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-zinc-700" />
                <div>
                  <span className="text-xs font-bold block text-zinc-900">Instant UPI</span>
                  <span className="text-[10px] text-zinc-500">GPay, PhonePe, Paytm</span>
                </div>
              </div>
              <input type="radio" checked={paymentMethod === 'upi'} readOnly />
            </div>

            {/* Card Option */}
            <div
              onClick={() => setPaymentMethod('card')}
              className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                paymentMethod === 'card'
                  ? 'border-zinc-900 bg-zinc-900/5'
                  : 'border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 text-zinc-700" />
                <div>
                  <span className="text-xs font-bold block text-zinc-900">Credit / Debit Card</span>
                  <span className="text-[10px] text-zinc-500">Visa, Mastercard, RuPay</span>
                </div>
              </div>
              <input type="radio" checked={paymentMethod === 'card'} readOnly />
            </div>

            {/* Pay at Counter Option */}
            <div
              onClick={() => setPaymentMethod('counter')}
              className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                paymentMethod === 'counter'
                  ? 'border-zinc-900 bg-zinc-900/5'
                  : 'border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Banknote className="w-4 h-4 text-zinc-700" />
                <div>
                  <span className="text-xs font-bold block text-zinc-900">Pay at Counter (Cash)</span>
                  <span className="text-[10px] text-zinc-500">Pay after meal at billing counter</span>
                </div>
              </div>
              <input type="radio" checked={paymentMethod === 'counter'} readOnly />
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 justify-center pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Encrypted 256-Bit Restaurant Gateway</span>
          </div>

          <Button
            variant="primary"
            size="full"
            isLoading={isProcessing}
            onClick={handleConfirmOrder}
            className="rounded-full font-bold"
          >
            {paymentMethod === 'counter' ? 'Place Order & Pay at Counter' : `Pay ${formatCurrency(cartTotal)}`}
          </Button>
        </div>
      </Modal>

      {/* Order Confirmed Success Modal */}
      <Modal
        isOpen={Boolean(orderSuccess)}
        onClose={() => {
          setOrderSuccess(null);
          navigate('/user/orders');
        }}
        title="Order Received!"
      >
        <div className="text-center space-y-4 py-2">
          <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8 stroke-[2.5]" />
          </div>
          <div>
            <h3 className="text-base font-bold text-zinc-900">
              Kitchen is Preparing Your Food!
            </h3>
            <p className="text-xs text-zinc-500 mt-1">
              Order ID: <strong className="text-zinc-800">{orderSuccess?.orderId}</strong>
            </p>
            <p className="text-xs text-zinc-500 mt-0.5">
              Directly delivering to <strong className="text-zinc-800">Table {orderSuccess?.tableNumber}</strong>
            </p>
          </div>

          <div className="pt-2">
            <Button
              variant="primary"
              size="full"
              className="rounded-full"
              onClick={() => {
                setOrderSuccess(null);
                navigate('/user/orders');
              }}
            >
              Track Live Order Status
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default CartPage;
