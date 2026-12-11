const form = document.getElementById("login-form");
const messageElement = document.getElementById("form-message");
const submitButton = document.getElementById("submit-button");

function showMessage(message, type) {
  messageElement.textContent = message;
  messageElement.className = `form-message ${type}`;
}

const twoFactorForm = document.getElementById('two-factor-form');
const twoFactorMessage = document.getElementById('two-factor-message');
let twoFactorTicket = null;

function finishLogin(data) {
  localStorage.setItem("authToken", data.token);
  showMessage("Login realizado! Redirecionando...", "success");
  twoFactorMessage.textContent = 'Login realizado! Redirecionando...';
  setTimeout(() => {
    const invite = sessionStorage.getItem('purpInviteReturn');
    sessionStorage.removeItem('purpInviteReturn');
    window.location.href = invite && /^\/index\.html\?convite=[a-zA-Z0-9_-]{32}$/.test(invite)
      ? invite : "/perfil.html";
  }, 1000);
}

function showTwoFactor(show) {
  form.hidden = show; form.classList.toggle('hidden', show);
  twoFactorForm.hidden = !show; twoFactorForm.classList.toggle('hidden', !show);
  if (show) document.getElementById('two-factor-code').focus();
}

twoFactorForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.getElementById('two-factor-submit');
  button.disabled = true; twoFactorMessage.className = 'form-message'; twoFactorMessage.textContent = '';
  try {
    const response = await fetch('/api/auth/login/2fa', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: twoFactorTicket, code: document.getElementById('two-factor-code').value.trim() }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Código incorreto.');
    finishLogin(data);
  } catch (error) {
    twoFactorMessage.className = 'form-message error'; twoFactorMessage.textContent = error.message;
  } finally { button.disabled = false; }
});
document.getElementById('two-factor-cancel').addEventListener('click', () => { twoFactorTicket = null; showTwoFactor(false); });

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = document
    .getElementById("email")
    .value
    .trim()
    .toLowerCase();

  const password = document.getElementById("password").value;

  showMessage("", "");
  submitButton.disabled = true;
  submitButton.textContent = "Entrando...";

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",

      headers: {
        "Content-Type": "application/json"
      },

      body: JSON.stringify({
        email,
        password
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Não foi possível entrar.");
    }

    if (data.twoFactorRequired) {
      twoFactorTicket = data.ticket;
      showTwoFactor(true);
      return;
    }

    finishLogin(data);
  } catch (error) {
    showMessage(error.message, "error");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Entrar";
  }
});
