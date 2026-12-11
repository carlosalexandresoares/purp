// "Ouvindo agora", verificação em duas etapas, dispositivos conectados e exportação de dados.
(() => {
  const $ = id => document.getElementById(id);
  const token = () => localStorage.getItem('authToken');
  if (!token()) return;

  async function api(path, options = {}) {
    const response = await fetch(`/api/auth${path}`, { ...options, headers: { Authorization: `Bearer ${token()}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (response.status === 401) { localStorage.removeItem('authToken'); location.replace('/login.html'); throw new Error('Sessão encerrada.'); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Não foi possível concluir a ação.');
    return data;
  }
  function say(id, text, type = '') { const element = $(id); element.textContent = text; element.className = `form-message ${type}`; }
  const when = value => new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  /* ---------- Ouvindo agora e estado da 2FA ---------- */
  async function loadMe() {
    const { user } = await api('/me');
    $('now-playing').value = user.nowPlaying || '';
    $('twofa-state').textContent = user.totpEnabled
      ? 'Ligada. Ao entrar, além da senha, pediremos um código do seu aplicativo autenticador.'
      : 'Desligada. Ligue para que só quem tem o seu celular consiga entrar, mesmo sabendo sua senha.';
    $('twofa-start').classList.toggle('hidden', user.totpEnabled);
    $('twofa-disable-form').classList.toggle('hidden', !user.totpEnabled);
    $('twofa-setup').classList.add('hidden');
  }
  async function saveNowPlaying(value) {
    try { await api('/now-playing', { method: 'PATCH', body: JSON.stringify({ nowPlaying: value }) }); say('now-playing-status', value ? 'Salvo no seu perfil.' : 'Removido do perfil.', 'success'); }
    catch (error) { say('now-playing-status', error.message, 'error'); }
  }
  $('now-playing-form').addEventListener('submit', event => { event.preventDefault(); saveNowPlaying($('now-playing').value.trim() || null); });
  $('now-playing-clear').addEventListener('click', () => { $('now-playing').value = ''; saveNowPlaying(null); });

  $('twofa-start').addEventListener('click', async () => {
    try {
      const data = await api('/2fa/setup', { method: 'POST' });
      $('twofa-secret').textContent = data.secret.replace(/(.{4})/g, '$1 ').trim();
      $('twofa-link').href = data.otpauthUrl;
      $('twofa-setup').classList.remove('hidden'); $('twofa-start').classList.add('hidden');
      $('twofa-enable-code').focus(); say('twofa-status', '');
    } catch (error) { say('twofa-status', error.message, 'error'); }
  });
  $('twofa-enable-form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      await api('/2fa/enable', { method: 'POST', body: JSON.stringify({ code: $('twofa-enable-code').value.trim() }) });
      $('twofa-enable-code').value = ''; await loadMe(); say('twofa-status', 'Verificação em duas etapas ligada.', 'success');
    } catch (error) { say('twofa-status', error.message, 'error'); }
  });
  $('twofa-disable-form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      await api('/2fa/disable', { method: 'POST', body: JSON.stringify({ password: $('twofa-disable-password').value, code: $('twofa-disable-code').value.trim() }) });
      $('twofa-disable-password').value = ''; $('twofa-disable-code').value = '';
      await loadMe(); say('twofa-status', 'Verificação em duas etapas desligada.', 'success');
    } catch (error) { say('twofa-status', error.message, 'error'); }
  });

  /* ---------- Dispositivos ---------- */
  async function loadSessions() {
    const list = $('session-list');
    try {
      const data = await api('/sessions');
      list.replaceChildren();
      if (data.legacyCurrent) {
        const note = document.createElement('p'); note.className = 'account-help';
        note.textContent = 'Este aparelho entrou antes da lista de dispositivos existir. Ele aparece aqui depois que você entrar de novo ou usar “Sair de todos os outros dispositivos”.';
        list.append(note);
      }
      for (const session of data.sessions) {
        const item = document.createElement('div'); item.className = 'session-item';
        const info = document.createElement('div');
        const name = document.createElement('strong'); name.textContent = session.label;
        const detail = document.createElement('small');
        detail.textContent = `Entrou em ${when(session.createdAt)} · ativo em ${when(session.lastSeenAt)}`;
        info.append(name, detail); item.append(info);
        if (session.current) { const current = document.createElement('span'); current.className = 'session-current'; current.textContent = 'Este aparelho'; item.append(current); }
        else {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'account-danger'; button.textContent = 'Encerrar';
          button.addEventListener('click', async () => {
            button.disabled = true;
            try { await api(`/sessions/${encodeURIComponent(session.id)}`, { method: 'DELETE' }); say('session-status', 'Sessão encerrada.', 'success'); await loadSessions(); }
            catch (error) { say('session-status', error.message, 'error'); button.disabled = false; }
          });
          item.append(button);
        }
        list.append(item);
      }
      if (!data.sessions.length && !data.legacyCurrent) list.textContent = 'Nenhum dispositivo conectado.';
    } catch (error) { say('session-status', error.message, 'error'); }
  }
  $('sessions-revoke-others').addEventListener('click', async () => {
    if (!confirm('Sair da sua conta em todos os outros aparelhos?')) return;
    try {
      const data = await api('/sessions/revoke-others', { method: 'POST' });
      if (data.token) localStorage.setItem('authToken', data.token);
      say('session-status', 'Pronto. Só este aparelho continua conectado.', 'success'); await loadSessions();
    } catch (error) { say('session-status', error.message, 'error'); }
  });

  /* ---------- Exportar ---------- */
  $('export-data').addEventListener('click', async () => {
    const button = $('export-data'); button.disabled = true; say('export-status', 'Preparando o arquivo…');
    try {
      const response = await fetch('/api/auth/export', { headers: { Authorization: `Bearer ${token()}` } });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || 'Não foi possível exportar.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url;
      link.download = `purp-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      say('export-status', 'Arquivo baixado.', 'success');
    } catch (error) { say('export-status', error.message, 'error'); }
    finally { button.disabled = false; }
  });

  const start = () => { loadMe().catch(error => say('twofa-status', error.message, 'error')); loadSessions(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
