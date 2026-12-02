function getUser() {
  try {
    const raw = localStorage.getItem('clics_user');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

// A guard failure must clear the token, not just bounce. /login forwards an unexpired clics_token
// to /dashboard when clics_user is a physician or is missing/corrupt; in the second case guardRole
// fails there, so a token left in place loops forever. (/login itself discards expired tokens, and
// staff tokens go to the dashboard handoff, which /login guards for 6 s itself.)
// Throws to halt the calling page's script (the page is navigating away).
// `why` names the line /login shows (login.html AUTH_NOTICES).
function redirectToLogin(why) {
  window.expireSession(why);
  throw new Error('clics: redirecting to login');
}

function guardPage() {
  if (!localStorage.getItem('clics_token')) redirectToLogin('signin');
}

// Returns the verified user so pages can `const user = auth.guardRole(...)`.
function guardRole(...roles) {
  const user = getUser();
  if (!localStorage.getItem('clics_token') || !user || !roles.includes(user.role)) {
    redirectToLogin('incomplete');
  }
  return user;
}

window.auth = { getUser, guardPage, guardRole };
