import { createContext, useContext, useState, useEffect, ReactNode, useRef, useCallback } from 'react';
import { User } from '../types';
import { supabase, onAuthStateChange, signOut as supabaseSignOut, fetchUserProfile, updateUserProfile, SupabaseUser } from '../lib/supabase';
import { clearJournalDrafts } from '../utils/journal';

interface AppContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  profileError: unknown;
  preferenceError: unknown;
  retryProfile: () => Promise<void>;
  logout: () => void;
  updateUser: (user: Partial<User>) => Promise<boolean>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  language: 'vi' | 'en' | 'zh';
  setLanguage: (lang: 'vi' | 'en' | 'zh') => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

function deepMergeUser(target: User, source: Partial<User>): User {
  return { ...target, ...source, notifications: source.notifications ? { ...target.notifications, ...source.notifications } : target.notifications, settings: source.settings ? { ...target.settings, ...source.settings } : target.settings };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [language, setLanguageState] = useState<'vi' | 'en' | 'zh'>('vi');
  const [profileError, setProfileError] = useState<unknown>(null);
  const [preferenceError, setPreferenceError] = useState<unknown>(null);
  const mounted = useRef(true);
  const fetchedUserId = useRef<string | null>(null);
  const sessionUserRef = useRef<SupabaseUser | null>(null);
  const profileRequest = useRef<{ id: string; promise: Promise<void> } | null>(null);

  const loadProfile = useCallback((sessionUser: SupabaseUser, force = false): Promise<void> => {
    sessionUserRef.current = sessionUser;
    if (profileRequest.current?.id === sessionUser.id) return profileRequest.current.promise;
    if (!force && fetchedUserId.current === sessionUser.id) { setIsLoading(false); return Promise.resolve(); }
    setIsLoading(true); setProfileError(null);
    const request = (async () => {
      try {
        const profile = await fetchUserProfile(sessionUser.id);
        if (mounted.current && sessionUserRef.current?.id === sessionUser.id) {
          const loadedUser: User = {
            id: sessionUser.id,
            email: sessionUser.email || '',
            name: profile?.full_name || sessionUser.user_metadata?.full_name || '',
            avatar: profile?.avatar || 0,
            notifications: profile?.notifications || { email: true, push: true, reminders: true },
            settings: profile?.settings || { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1 },
          };
          setUser(loadedUser); setTheme(loadedUser.settings.theme); setLanguageState(loadedUser.settings.language);
          fetchedUserId.current = sessionUser.id;
        }
      } catch (error) {
        if (mounted.current && sessionUserRef.current?.id === sessionUser.id) {
          setProfileError(error);
          setUser(current => current?.id === sessionUser.id ? current : { id: sessionUser.id, email: sessionUser.email || '', name: sessionUser.user_metadata?.full_name || '', avatar: 0, notifications: { email: true, push: true, reminders: true }, settings: { theme: 'light', language: 'vi', currency: 'VND', fiscalYearStart: 1 } });
        }
      } finally {
        if (mounted.current && sessionUserRef.current?.id === sessionUser.id) setIsLoading(false);
      }
    })();
    profileRequest.current = { id: sessionUser.id, promise: request };
    void request.then(() => { if (profileRequest.current?.promise === request) profileRequest.current = null; });
    return request;
  }, []);

  const retryProfile = useCallback(() => sessionUserRef.current ? loadProfile(sessionUserRef.current, true) : Promise.resolve(), [loadProfile]);

  useEffect(() => {
    mounted.current = true;
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (!mounted.current) return;
      if (error) { setProfileError(error); setIsLoading(false); return; }
      if (session?.user) loadProfile(session.user);
      else setIsLoading(false);
    }).catch(error => { if (mounted.current) { setProfileError(error); setIsLoading(false); } });

    const { data: { subscription } } = onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        clearJournalDrafts(sessionUserRef.current?.id);
        if (mounted.current) {
          sessionUserRef.current = null; fetchedUserId.current = null; profileRequest.current = null;
          setUser(null); setProfileError(null); setPreferenceError(null); setIsLoading(false);
        }
      } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION' || event === 'PASSWORD_RECOVERY') && session?.user) {
        loadProfile(session.user);
      }
    });

    return () => { mounted.current = false; subscription.unsubscribe(); };
  }, [loadProfile]);

  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, [theme]);

  // ĐÃ VÁ LỖI: Hàm logout cần reset state thủ công để đảm bảo an toàn
  const logout = async () => {
    clearJournalDrafts(user?.id || sessionUserRef.current?.id);
    await supabaseSignOut();
    sessionUserRef.current = null; fetchedUserId.current = null; profileRequest.current = null;
    setUser(null); setProfileError(null); setPreferenceError(null);
  };
  
  const toggleTheme = () => { const newTheme = theme === 'light' ? 'dark' : 'light'; setPreferenceError(null); setTheme(newTheme); if (user) updateUser({ settings: { ...user.settings, theme: newTheme } }).catch(error => { setTheme(theme); setPreferenceError(error); }); };
  const setLanguage = (lang: 'vi' | 'en' | 'zh') => { const previous = language; setPreferenceError(null); setLanguageState(lang); if (user) updateUser({ settings: { ...user.settings, language: lang } }).catch(error => { setLanguageState(previous); setPreferenceError(error); }); };

  const updateUser = async (userData: Partial<User>): Promise<boolean> => {
    if (!user) return false;
    const updated = deepMergeUser(user, userData);
    await updateUserProfile(user.id, { full_name: updated.name, avatar: updated.avatar, notifications: updated.notifications, settings: updated.settings });
    setUser(updated);
    if (updated.settings.theme !== theme) setTheme(updated.settings.theme);
    if (updated.settings.language !== language) setLanguageState(updated.settings.language);
    return true;
  };

  return (
    <AppContext.Provider value={{ user, isAuthenticated: !!user, isLoading, profileError, preferenceError, retryProfile, logout, updateUser, theme, toggleTheme, language, setLanguage }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (context === undefined) throw new Error('useApp must be used within an AppProvider');
  return context;
}
