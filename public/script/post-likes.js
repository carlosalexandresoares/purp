// Janela "Quem curtiu": lista as pessoas que curtiram uma publicação (GET /api/posts/:id/likes).
(() => {
  let dialog;
  let postId = null;
  let cursor = null;
  let loading = false;

  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'likes-dialog';
    dialog.setAttribute('aria-labelledby', 'likes-dialog-title');
    dialog.innerHTML = '<div class="likes-dialog-head"><h2 id="likes-dialog-title">Curtidas</h2>' +
      '<button type="button" class="likes-dialog-close" aria-label="Fechar">&#10005;</button></div>' +
      '<ul class="likes-list"></ul><p class="likes-status" role="status"></p>' +
      '<button type="button" class="likes-more hidden">Carregar mais</button>';
    dialog.querySelector('.likes-dialog-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.querySelector('.likes-more').addEventListener('click', () => load());
    document.body.append(dialog);
  }

  function row(user) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = `/perfil.html?id=${encodeURIComponent(user.id)}`;
    const avatar = document.createElement('span');
    avatar.className = 'likes-avatar';
    if (user.avatar) {
      const image = document.createElement('img'); image.src = user.avatar; image.alt = ''; image.loading = 'lazy';
      avatar.append(image);
    } else avatar.textContent = (user.username || '?')[0].toUpperCase();
    const name = document.createElement('strong'); name.textContent = user.username;
    link.append(avatar, name);
    if (window.PurpLevel) link.append(window.PurpLevel.badge(user.level, { size: 22 }));
    else link.append(Object.assign(document.createElement('small'), { textContent: `LV ${user.level}` }));
    item.append(link);
    return item;
  }

  async function load() {
    if (loading || !postId) return;
    loading = true;
    const status = dialog.querySelector('.likes-status');
    const more = dialog.querySelector('.likes-more');
    status.textContent = 'Carregando...';
    more.classList.add('hidden');
    const requested = postId;
    try {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
      const response = await fetch(`/api/posts/${encodeURIComponent(requested)}/likes${query}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Não foi possível carregar as curtidas.');
      if (requested !== postId) return;
      dialog.querySelector('#likes-dialog-title').textContent = `Curtidas (${data.total})`;
      const list = dialog.querySelector('.likes-list');
      for (const user of data.users) list.append(row(user));
      cursor = data.nextCursor;
      more.classList.toggle('hidden', !cursor);
      status.textContent = list.childElementCount ? '' : 'Ninguém curtiu ainda.';
    } catch (error) {
      status.textContent = error.message;
    } finally { loading = false; }
  }

  function open(id) {
    if (!dialog) build();
    postId = id; cursor = null;
    dialog.querySelector('.likes-list').replaceChildren();
    dialog.querySelector('#likes-dialog-title').textContent = 'Curtidas';
    if (!dialog.open) dialog.showModal();
    load();
  }

  window.PurpLikes = { open };
})();
