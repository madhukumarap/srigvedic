import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, api, setUnauthorizedHandler } from '../api/client';
import { translate } from '../i18n/translations';
import { ApiRecord, CartItem, Id, Language, User } from '../types';
import { errorMessage } from '../utils/validation';

const TOKEN_KEY = 'sgv.deliverytest.session',
  LANG_KEY = 'sgv.deliverytest.lang',
  CART_KEY = 'sgv.deliverytest.cart';
type ContextValue = {
  lang: Language;
  setLang: (v: Language) => void;
  tr: (en: string, kn: string) => string;
  user: User | null;
  token: string;
  ready: boolean;
  bootError: string;
  restore: () => Promise<void>;
  signIn: (token: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: User) => void;
  cart: CartItem[];
  addToCart: (item: ApiRecord) => void;
  setQuantity: (id: Id, quantity: number) => void;
  clearCart: () => void;
};
const Context = createContext<ContextValue | null>(null);
// Keep only fields needed by this app; backend auth endpoints currently return a raw user row.
function cleanUser(user: User): User {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    age: user.age,
    place: user.place,
    role: user.role,
    isActive: user.isActive,
  };
}
export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>('en');
  const [user, setUserState] = useState<User | null>(null);
  const [token, setToken] = useState('');
  const tokenRef = useRef('');
  const [ready, setReady] = useState(false),
    [bootError, setBootError] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const setLang = useCallback((next: Language) => {
    setLangState(next);
    void SecureStore.setItemAsync(LANG_KEY, next).catch(() => {});
  }, []);
  const setUser = useCallback((next: User) => setUserState(cleanUser(next)), []);
  const clearSession = useCallback(() => {
    tokenRef.current = '';
    setToken('');
    setUserState(null);
    setCart([]);
  }, []);
  const signOut = useCallback(async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    clearSession();
    setBootError('');
    setReady(true);
  }, [clearSession]);
  const signIn = useCallback(
    async (next: string, current: User) => {
      if (!next || !current?.id) throw new Error('The server did not return a valid session.');
      if (current.isActive === false) throw new Error('This account is inactive.');
      await SecureStore.setItemAsync(TOKEN_KEY, next);
      tokenRef.current = next;
      setToken(next);
      setUser(current);
      setBootError('');
      setReady(true);
    },
    [setUser],
  );
  const restore = useCallback(async () => {
    setReady(false);
    setBootError('');
    try {
      const sample = await api<{ token: string; user: User; product: ApiRecord; placed: boolean }>('/demo/customer');
      if (sample.user.role !== 'CUSTOMER' || sample.product.id !== 18 || !sample.token)
        throw new Error('Check the local demo API.');
      tokenRef.current = sample.token;
      setToken(sample.token);
      setUser(sample.user);
      setCart(sample.placed ? [] : [{ item: sample.product, quantity: 1 }]);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearSession();
        await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
      } else setBootError(errorMessage(e));
    } finally {
      setReady(true);
    }
  }, [clearSession, setUser]);
  useEffect(() => {
    setUnauthorizedHandler((failedToken) => {
      if (tokenRef.current === failedToken) {
        clearSession();
        void SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
      }
    });
    void restore();
    return () => setUnauthorizedHandler();
  }, [restore, clearSession]);
  useEffect(() => {
    if (ready && !bootError) void AsyncStorage.setItem(CART_KEY, JSON.stringify(cart)).catch(() => {});
  }, [cart, ready, bootError]);
  const addToCart = useCallback(
    (item: ApiRecord) =>
      setCart((old) => {
        const found = old.find((x) => String(x.item.id) === String(item.id));
        return found
          ? old.map((x) => (x === found ? { ...x, item, quantity: Math.min(99, x.quantity + 1) } : x))
          : [...old, { item, quantity: 1 }];
      }),
    [],
  );
  const setQuantity = useCallback(
    (id: Id, quantity: number) =>
      setCart((old) =>
        old.flatMap((x) =>
          String(x.item.id) !== String(id)
            ? [x]
            : quantity <= 0
              ? []
              : [{ ...x, quantity: Math.min(99, Math.floor(quantity)) }],
        ),
      ),
    [],
  );
  const clearCart = useCallback(() => setCart([]), []);
  const tr = useCallback((en: string, kn: string) => translate(lang, en, kn), [lang]);
  const value = useMemo(
    () => ({
      lang,
      setLang,
      tr,
      user,
      token,
      ready,
      bootError,
      restore,
      signIn,
      signOut,
      setUser,
      cart,
      addToCart,
      setQuantity,
      clearCart,
    }),
    [
      lang,
      setLang,
      tr,
      user,
      token,
      ready,
      bootError,
      restore,
      signIn,
      signOut,
      setUser,
      cart,
      addToCart,
      setQuantity,
      clearCart,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing AppProvider');
  return value;
}
