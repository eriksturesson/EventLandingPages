import { Alert, Box, Button, TextField, Typography } from '@mui/material';
import { Auth, createUserWithEmailAndPassword, getAuth, sendEmailVerification, signInWithEmailAndPassword } from 'firebase/auth';
import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useDbContent } from '../contexts/DBContentContext';
import { createAdminURL } from '../utils/firebase';

async function createUserOrSignIn(auth: Auth, email: string, password: string) {
   try {
      return await createUserWithEmailAndPassword(auth, email, password);
   } catch (error: unknown) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code === 'auth/email-already-in-use' || code === 'auth/email-already-exists') {
         return signInWithEmailAndPassword(auth, email, password);
      }
      throw error;
   }
}

const CreateAdmin = () => {
   const location = useLocation();
   const navigate = useNavigate();
   const searchParams = new URLSearchParams(location.search);
   const id = searchParams.get('id');
   const email = searchParams.get('email') ?? '';
   const [password, setPassword] = useState('');
   const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
   const [busy, setBusy] = useState(false);
   const inFlight = useRef(false);
   const { websiteID } = useDbContent();
   const auth = getAuth();

   const handleCreate = async (event: React.FormEvent) => {
      event.preventDefault();
      if (inFlight.current) return;
      if (!id || !email || !password || !websiteID) {
         setMessage({ type: 'error', text: 'A valid invitation, site, email and password are required.' });
         return;
      }
      inFlight.current = true;
      setBusy(true);
      setMessage(null);
      try {
         const userCredential = await createUserOrSignIn(auth, email, password);
         await userCredential.user.reload();
         if (!userCredential.user.emailVerified) {
            await sendEmailVerification(userCredential.user);
            setMessage({ type: 'success', text: 'Verification email sent. Verify your address, then return here and submit again.' });
            return;
         }
         const idToken = await userCredential.user.getIdToken(true);
         const response = await fetch(createAdminURL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ email, inviteID: id, websiteID }),
            signal: AbortSignal.timeout(20000),
         });
         if (!response.ok) {
            // Never render an arbitrary upstream response or provider exception.
            setMessage({ type: 'error', text: response.status === 403 || response.status === 409
               ? 'This invitation cannot be accepted. Check your verified email or ask the site administrator for a new invitation.'
               : 'Could not accept the invitation. Please try again.' });
            return;
         }
         setPassword('');
         navigate('/admin', { replace: true });
      } catch {
         setMessage({ type: 'error', text: 'Could not continue. Check your password and try again. If the problem persists, contact the site administrator.' });
      } finally {
         inFlight.current = false;
         setBusy(false);
      }
   };

   if (!id || !email) {
      return <Box sx={{ p: 3 }}><Typography variant="h6" color="error">Missing required invitation parameters.</Typography></Box>;
   }

   return (
      <Box component="form" onSubmit={handleCreate} aria-busy={busy} sx={{ maxWidth: 400, mx: 'auto', mt: 8, p: 3, border: '1px solid #ddd', borderRadius: 2, boxShadow: 1, backgroundColor: 'background.paper' }}>
         <Typography variant="h5" gutterBottom>Create Admin Account</Typography>
         <TextField label="Email" type="email" value={email} fullWidth disabled margin="normal" />
         <TextField label="Set Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} fullWidth margin="normal" autoFocus autoComplete="current-password" disabled={busy} required />
         {message && <Alert severity={message.type} sx={{ mt: 2 }}>{message.text}</Alert>}
         <Button type="submit" variant="contained" color="primary" fullWidth sx={{ mt: 3 }} disabled={busy || !websiteID}>
            {busy ? 'Please wait…' : 'Create Admin'}
         </Button>
      </Box>
   );
};

export default CreateAdmin;
