import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChefHat, Clock, CheckCircle2, ChevronLeft, ArrowRight } from 'lucide-react';
import { userApiService } from '../services/userApiService';
import { formatCurrency, formatDate } from '@/shared/utils/formatters';
import { BottomNav } from '../components/BottomNav';
import { Button } from '@/shared/components/Button';
import { Badge } from '@/shared/components/Badge';

export function OrdersPage() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    userApiService.getOrderHistory().then((data) => {
      setOrders(data);
      setLoading(false);
    });
  }, []);

  return (
    <div className="min-h-screen bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start sm:p-4 md:p-6 transition-colors">
      <div className="w-full max-w-md bg-white min-h-screen sm:min-h-0 sm:rounded-3xl sm:border sm:border-zinc-200/80 sm:shadow-xl flex flex-col p-5 sm:p-7 pb-24 relative overflow-hidden">
        {/* Header */}
        <header className="flex items-center justify-between py-2 border-b border-zinc-100 mb-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/user/home')}
              className="p-1 -ml-1 text-zinc-700 hover:text-zinc-950 cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6 stroke-[2]" />
            </button>
            <h1 className="text-base font-bold text-zinc-900 tracking-tight">Your Orders</h1>
          </div>
          <Badge variant="verified">Live Tracking</Badge>
        </header>

        <div className="flex-1 pb-6">
          {loading ? (
            <div className="py-12 text-center text-xs text-zinc-400">Loading orders...</div>
          ) : orders.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center p-6 space-y-3 py-16">
              <div className="w-14 h-14 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-400">
                <ChefHat className="w-7 h-7 stroke-[1.8]" />
              </div>
              <h3 className="text-sm font-bold text-zinc-800">No active orders yet</h3>
              <p className="text-xs text-zinc-500 max-w-xs">
                Orders placed from your table will show up here with real-time status.
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate('/user/menu')}
                rightIcon={ArrowRight}
              >
                Explore Menu
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((ord) => (
                <div
                  key={ord.orderId}
                  className="bg-white border border-zinc-200/80 rounded-2xl p-4 shadow-2xs space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
                    <div>
                      <span className="text-xs font-extrabold text-zinc-900">{ord.orderId}</span>
                      <span className="text-[10px] text-zinc-400 block">{formatDate(ord.createdAt)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 text-amber-700 rounded-full text-xs font-semibold">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{ord.status}</span>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs">
                    {ord.items.map((item) => (
                      <div key={item.id} className="flex justify-between text-zinc-700">
                        <span>
                          {item.quantity}x {item.name}
                        </span>
                        <span className="font-semibold">{formatCurrency(item.price * item.quantity)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-zinc-100 pt-2 flex items-center justify-between text-xs">
                    <span className="font-bold text-zinc-900">Total Paid:</span>
                    <span className="font-black text-zinc-950 text-sm">{formatCurrency(ord.totalAmount)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <BottomNav />
      </div>
    </div>
  );
}

export default OrdersPage;
