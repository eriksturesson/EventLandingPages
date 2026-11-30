import { onIdTokenChanged, signOut, User } from 'firebase/auth';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { auth, db } from '../utils/firebase';
import { useDbContent } from './DBContentContext';
export type UserRole = 'superuser' | 'admin' | 'content creator' | null;

interface AuthContextType {
   loggedIn: boolean | null;
   user: User | null;
   role: UserRole;
   signOutUser: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = (): AuthContextType => {
   const context = useContext(AuthContext);
   if (!context) throw new Error('useAuth must be used within AuthProvider');
   return context;
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
   const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
   const { websiteID } = useDbContent();
   const [user, setUser] = useState<User | null>(null);
   const [role, setRole] = useState<UserRole>(null);
   const signOutUser = () => {
      signOut(auth);
   };
   useEffect(() => {
      let unsubscribeRole: (() => void) | undefined;
      let disposed = false;
      setRole(null);
      setLoggedIn(null);
      setUser(null);
      if (!websiteID) return;
      const unsubscribeAuth = onIdTokenChanged(auth, (firebaseUser) => {
         if (disposed) return;
         unsubscribeRole?.();
         unsubscribeRole = undefined;
         setRole(null);
         setUser(firebaseUser);
         setLoggedIn(!!firebaseUser);
         if (!firebaseUser) return;
         const roleRef = ref(db, `admins/${websiteID}/${firebaseUser.uid}`);
         unsubscribeRole = onValue(roleRef, (snapshot) => {
            if (disposed || auth.currentUser?.uid !== firebaseUser.uid) return;
            const data = snapshot.val();
            setRole(data?.active === true && ['admin', 'superuser', 'content creator'].includes(data.role)
               ? data.role as UserRole : null);
         }, () => {
            if (!disposed && auth.currentUser?.uid === firebaseUser.uid) setRole(null);
         });
      });
      return () => {
         disposed = true;
         unsubscribeRole?.();
         unsubscribeAuth();
      };
   }, [websiteID]);

   return <AuthContext.Provider value={{ loggedIn, user, role, signOutUser }}>{children}</AuthContext.Provider>;
};
