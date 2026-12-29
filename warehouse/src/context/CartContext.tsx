import { useAuth } from './AuthContext';
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import api from '../api';
import { useToast } from './ToastContext';

const STORAGE_KEY = 'kmj_warehouse_cart';

export interface CartItemData {
  _id: string;
  coating: string;
  lensType: string;
  powerKey: string;
  quantity: number;
  price?: number;
  available?: number;
  fogMark?: string;
  createdAt?: string;
}

function itemKey(coating: string, lensType: string, powerKey: string) {
  return `${coating}::${lensType}::${powerKey}`;
}

interface CartContextType {
  items: CartItemData[];
  count: number;
  loading: boolean;
  addToCart: (
    coating: string,
    lensType: string,
    powerKey: string,
    quantity?: number
  ) => Promise<boolean>;
  updateQty: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  removeByDetails: (coating: string, lensType: string, powerKey: string) => Promise<void>;
  setFogMark: (itemId: string, fogMark: string) => Promise<void>;
  clearCart: () => Promise<void>;
  withdraw: () => Promise<{ withdrawn: number; errors: string[] } | null>;
  isInCart: (coating: string, lensType: string, powerKey: string) => boolean;
  getItemQty: (coating: string, lensType: string, powerKey: string) => number;
}

const CartContext = createContext<CartContextType | null>(null);

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}

export function useCartCount() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCartCount must be used within CartProvider');
  return ctx.count;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return (
    <AccountCart key={user?._id || 'anonymous'} signedIn={!!user?._id}>
      {children}
    </AccountCart>
  );
}

function AccountCart({ children, signedIn }: { children: React.ReactNode; signedIn: boolean }) {
  const [items, setItems] = useState<CartItemData[]>([]);
  const [loading, setLoading] = useState(signedIn);
  const { toast } = useToast();
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage disabled */
    }
    if (!signedIn) return;
    let active = true;
    const load = async () => {
      try {
        const res = await api.get<CartItemData[]>('/api/cart');
        if (!active) return;
        if (!res.success || !Array.isArray(res.data)) throw new Error();
        const loaded = res.data;
        setItems((existing) => [
          ...loaded.filter((item) => !existing.some((other) => other._id === item._id)),
          ...existing,
        ]);
      } catch {
        if (active) toast('Could not load cart. Refresh and try again.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [signedIn, toast]);

  const count = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items]);

  const keyMap = useMemo(() => {
    const map = new Map<string, CartItemData>();
    for (const item of items) {
      map.set(itemKey(item.coating, item.lensType, item.powerKey), item);
    }
    return map;
  }, [items]);

  const addToCart = useCallback(
    async (
      coating: string,
      lensType: string,
      powerKey: string,
      quantity: number = 1
    ): Promise<boolean> => {
      const res = await api.post<CartItemData>('/api/cart', {
        coating,
        lensType,
        powerKey,
        quantity,
      });
      if (res.success && res.data) {
        setItems((prev) => {
          const key = itemKey(coating, lensType, powerKey);
          const idx = prev.findIndex((i) => itemKey(i.coating, i.lensType, i.powerKey) === key);
          let next: CartItemData[];
          if (idx >= 0) {
            next = [...prev];
            next[idx] = res.data!;
          } else {
            next = [...prev, res.data!];
          }
          return next;
        });
        return true;
      }
      toast(res.message || 'Failed to add to cart', 'error');
      return false;
    },
    [toast]
  );

  const updateQty = useCallback(
    async (itemId: string, quantity: number) => {
      const previous = itemsRef.current.find((item) => item._id === itemId);
      if (!previous) return;
      if (quantity < 1) {
        const res = await api.del('/api/cart/' + itemId);
        if (res.success) setItems((items) => items.filter((item) => item._id !== itemId));
        else toast(res.message || 'Could not remove item', 'error');
        return;
      }
      const res = await api.put<CartItemData>('/api/cart/' + itemId, { quantity });
      if (res.success && res.data)
        setItems((items) =>
          items.map((item) =>
            item._id === itemId
              ? { ...item, quantity: res.data!.quantity, available: res.data!.available }
              : item
          )
        );
      else toast(res.message || 'Could not change quantity', 'error');
    },
    [toast]
  );
  const removeItem = useCallback(
    async (itemId: string) => {
      const removed = itemsRef.current.find((i) => i._id === itemId);
      setItems((prev) => {
        const next = prev.filter((i) => i._id !== itemId);
        return next;
      });
      const res = await api.del(`/api/cart/${itemId}`);
      if (!res.success && removed) {
        setItems((prev) => {
          const next = [...prev, removed];
          return next;
        });
        toast(res.message || 'Failed to remove', 'error');
      }
    },
    [toast]
  );

  const removeByDetails = useCallback(
    async (coating: string, lensType: string, powerKey: string) => {
      const key = itemKey(coating, lensType, powerKey);
      const item = keyMap.get(key);
      if (item) {
        const removed = item;
        setItems((prev) => {
          const next = prev.filter((i) => i._id !== item._id);
          return next;
        });
        const res = await api.del(`/api/cart/${item._id}`);
        if (!res.success) {
          setItems((prev) => {
            const next = [...prev, removed];
            return next;
          });
          toast(res.message || 'Failed to remove', 'error');
        }
      }
    },
    [keyMap, toast]
  );

  const setFogMark = useCallback(
    async (itemId: string, fogMark: string) => {
      const item = itemsRef.current.find((i) => i._id === itemId);
      if (!item) return;
      setItems((prev) => {
        const next = prev.map((i) => (i._id === itemId ? { ...i, fogMark } : i));
        return next;
      });
      const res = await api.put(`/api/cart/${itemId}`, { fogMark });
      if (!res.success) {
        setItems((prev) => {
          const next = prev.map((i) => (i._id === itemId ? { ...i, fogMark: item.fogMark } : i));
          return next;
        });
        toast(res.message || 'Failed to update fog mark', 'error');
      }
    },
    [toast]
  );

  const clearCart = useCallback(async () => {
    const prev = itemsRef.current;
    setItems([]);
    const res = await api.del('/api/cart');
    if (!res.success) {
      setItems(prev);
      toast(res.message || 'Failed to clear cart', 'error');
    }
  }, [toast]);

  const withdraw = useCallback(async (): Promise<{
    withdrawn: number;
    errors: string[];
  } | null> => {
    const res = await api.post<{
      withdrawn: number;
      totalQuantity?: number;
      completed?: string[];
      errors: string[];
    }>('/api/cart/withdraw', {});
    if (res.success && res.data) {
      const completed = res.data.completed;
      if (completed) setItems((prev) => prev.filter((item) => !completed.includes(item._id)));
      else setItems([]);
      const amount =
        res.data.totalQuantity === undefined
          ? res.data.withdrawn + ' lines'
          : res.data.totalQuantity / 2 + 'p';
      if (res.data.errors.length > 0) {
        toast(`${amount} withdrawn, ${res.data.errors[0]}`, 'error');
      } else {
        toast(`${amount} withdrawn`, 'success');
      }
      return res.data;
    }
    toast(res.message || 'Failed to withdraw', 'error');
    return null;
  }, [toast]);

  const isInCart = useCallback(
    (coating: string, lensType: string, powerKey: string): boolean => {
      return keyMap.has(itemKey(coating, lensType, powerKey));
    },
    [keyMap]
  );

  const getItemQty = useCallback(
    (coating: string, lensType: string, powerKey: string): number => {
      const item = keyMap.get(itemKey(coating, lensType, powerKey));
      return item?.quantity || 0;
    },
    [keyMap]
  );

  const value = useMemo<CartContextType>(
    () => ({
      items,
      count,
      loading,
      addToCart,
      updateQty,
      removeItem,
      removeByDetails,
      setFogMark,
      clearCart,
      withdraw,
      isInCart,
      getItemQty,
    }),
    [
      items,
      count,
      loading,
      addToCart,
      updateQty,
      removeItem,
      removeByDetails,
      setFogMark,
      clearCart,
      withdraw,
      isInCart,
      getItemQty,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
