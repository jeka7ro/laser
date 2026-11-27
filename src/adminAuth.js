// Laser Magic - Back-Office Staff Authentication Controller (Supabase Auth + Local Demo Guard)
import { IS_DEMO_MODE, store } from './store.js';
import {
  isSupabaseConfigured,
  getAdminSession,
  signInAdmin,
  signOutAdmin,
  resetAdminPassword,
  onAdminAuthChange
} from './supabaseClient.js';

let currentSession = null;

export function isAdminAuthStrictlyRequired() {
  const isLocalHost = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const forceAuth = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_FORCE_ADMIN_AUTH) === 'true';
  return isSupabaseConfigured && (!isLocalHost || forceAuth || !IS_DEMO_MODE);
}

export function getCurrentAdminSession() {
  return currentSession;
}

export function openAdminAuthDialog() {
  const dialog = document.getElementById('admin-auth-dialog');
  if (!dialog) return;

  const dismissBtn = document.getElementById('btn-admin-auth-dismiss');
  const strictMode = isAdminAuthStrictlyRequired();
  if (dismissBtn) {
    dismissBtn.hidden = strictMode;
  }

  dialog.setAttribute('closedby', strictMode ? 'none' : 'closerequest');

  const errorEl = document.getElementById('admin-auth-error');
  if (errorEl) {
    errorEl.hidden = true;
    errorEl.textContent = '';
  }

  const pwdInput = document.getElementById('admin-login-password');
  if (pwdInput) {
    pwdInput.value = '';
    pwdInput.removeAttribute('aria-invalid');
  }

  const emailInput = document.getElementById('admin-login-email');
  if (emailInput) {
    emailInput.removeAttribute('aria-invalid');
  }

  if (!dialog.open) {
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }
}

export function closeAdminAuthDialog() {
  const dialog = document.getElementById('admin-auth-dialog');
  if (!dialog || !dialog.open) return;
  if (typeof dialog.close === 'function') {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

function updateTopbarAuthChip(session) {
  const initialsEl = document.getElementById('admin-user-initials');
  const nameEl = document.getElementById('admin-user-name');
  const roleEl = document.getElementById('admin-user-role');
  const signOutBtn = document.getElementById('btn-admin-signout');

  if (session && session.user) {
    const email = session.user.email || 'staff@lasermagic.be';
    const prefix = email.split('@')[0] || 'LM';
    const initials = prefix.slice(0, 2).toUpperCase();
    if (initialsEl) initialsEl.textContent = initials;
    if (nameEl) nameEl.textContent = email;
    if (roleEl) roleEl.textContent = 'Staff Authentifié';
    if (signOutBtn) signOutBtn.style.display = 'inline-flex';
  } else if (!isSupabaseConfigured || IS_DEMO_MODE) {
    if (initialsEl) initialsEl.textContent = 'DM';
    if (nameEl) nameEl.textContent = 'Mode Démo Local';
    if (roleEl) roleEl.textContent = isSupabaseConfigured ? 'Connexion Staff disponible' : 'Local Storage';
    if (signOutBtn) signOutBtn.style.display = 'none';
  } else {
    if (initialsEl) initialsEl.textContent = 'LM';
    if (nameEl) nameEl.textContent = 'Connexion requise';
    if (roleEl) roleEl.textContent = 'Accès verrouillé';
    if (signOutBtn) signOutBtn.style.display = 'none';
  }
}

export async function initAdminAuthGate({ onAuthenticated, onSignedOut } = {}) {
  const dialog = document.getElementById('admin-auth-dialog');
  const form = document.getElementById('admin-login-form');
  const emailInput = document.getElementById('admin-login-email');
  const pwdInput = document.getElementById('admin-login-password');
  const toggleBtn = document.getElementById('toggle-admin-password');
  const submitBtn = document.getElementById('btn-admin-signin');
  const forgotBtn = document.getElementById('btn-admin-forgot-pwd');
  const dismissBtn = document.getElementById('btn-admin-auth-dismiss');
  const errorEl = document.getElementById('admin-auth-error');
  const authChipBtn = document.getElementById('btn-admin-auth-chip');
  const signOutBtn = document.getElementById('btn-admin-signout');

  const showError = (msg, focusTarget = null) => {
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.hidden = false;
    }
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    }
  };

  const clearError = () => {
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }
  };

  if (emailInput) {
    emailInput.addEventListener('input', () => {
      emailInput.removeAttribute('aria-invalid');
      clearError();
    });
  }
  if (pwdInput) {
    pwdInput.addEventListener('input', () => {
      pwdInput.removeAttribute('aria-invalid');
      clearError();
    });
  }

  if (toggleBtn && pwdInput) {
    toggleBtn.addEventListener('click', () => {
      const showing = pwdInput.type === 'text';
      pwdInput.type = showing ? 'password' : 'text';
      toggleBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
      toggleBtn.setAttribute('aria-label', showing ? 'Afficher le mot de passe' : 'Masquer le mot de passe');
      const eyeOpen = toggleBtn.querySelector('.icon-eye-open');
      const eyeClosed = toggleBtn.querySelector('.icon-eye-closed');
      if (eyeOpen && eyeClosed) {
        eyeOpen.style.display = showing ? 'block' : 'none';
        eyeClosed.style.display = showing ? 'none' : 'block';
      }
    });
  }

  if (dialog) {
    dialog.addEventListener('cancel', (e) => {
      if (isAdminAuthStrictlyRequired() && !currentSession) {
        e.preventDefault();
        showError('Veuillez vous connecter avec votre compte personnel Laser Magic pour continuer.');
      }
    });
  }

  if (dismissBtn) {
    dismissBtn.addEventListener('click', () => {
      if (!isAdminAuthStrictlyRequired()) {
        closeAdminAuthDialog();
      }
    });
  }

  if (forgotBtn && emailInput) {
    forgotBtn.addEventListener('click', async () => {
      const email = emailInput.value.trim();
      if (!email || !emailInput.checkValidity()) {
        emailInput.setAttribute('aria-invalid', 'true');
        showError('Indiquez d’abord votre adresse e-mail professionnelle pour recevoir le lien de réinitialisation.', emailInput);
        return;
      }
      forgotBtn.disabled = true;
      const { error } = await resetAdminPassword(email);
      forgotBtn.disabled = false;
      if (error) {
        showError(`Impossible d’envoyer le lien de réinitialisation : ${error.message}`);
      } else {
        showError(`Un lien de réinitialisation a été envoyé à ${email} (vérifiez vos spams).`);
      }
    });
  }

  if (form && emailInput && pwdInput && submitBtn) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();

      const email = emailInput.value.trim();
      const password = pwdInput.value;

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        emailInput.setAttribute('aria-invalid', 'true');
        showError('Veuillez saisir une adresse e-mail professionnelle valide.', emailInput);
        return;
      }

      if (!password || password.length < 6) {
        pwdInput.setAttribute('aria-invalid', 'true');
        showError('Veuillez saisir votre mot de passe (minimum 6 caractères).', pwdInput);
        return;
      }

      const originalLabel = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Connexion…';

      const { data, error } = await signInAdmin(email, password);
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;

      if (error || !data?.session) {
        pwdInput.setAttribute('aria-invalid', 'true');
        showError(
          error?.message
            ? `Identifiants refusés (${error.message}). Vérifiez votre e-mail et mot de passe.`
            : 'Identifiants invalides. Réessayez.',
          pwdInput
        );
        return;
      }

      currentSession = data.session;
      updateTopbarAuthChip(currentSession);
      closeAdminAuthDialog();
      if (typeof store.initSupabaseSync === 'function') {
        store.initSupabaseSync();
      }
      if (typeof onAuthenticated === 'function') {
        onAuthenticated(currentSession);
      }
    });
  }

  if (authChipBtn) {
    authChipBtn.addEventListener('click', () => {
      openAdminAuthDialog();
    });
  }

  if (signOutBtn) {
    signOutBtn.addEventListener('click', async () => {
      await signOutAdmin();
      currentSession = null;
      updateTopbarAuthChip(null);
      if (typeof onSignedOut === 'function') {
        onSignedOut();
      }
      if (isAdminAuthStrictlyRequired()) {
        openAdminAuthDialog();
      }
    });
  }

  currentSession = await getAdminSession();
  updateTopbarAuthChip(currentSession);

  onAdminAuthChange((session) => {
    currentSession = session;
    updateTopbarAuthChip(session);
  });

  if (isAdminAuthStrictlyRequired() && !currentSession) {
    openAdminAuthDialog();
  }

  window.openAdminAuthDialog = openAdminAuthDialog;
  window.closeAdminAuthDialog = closeAdminAuthDialog;
  return currentSession;
}
