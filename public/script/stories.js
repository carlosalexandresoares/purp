// Stories de 24 horas: fileira no feed, visualizador em tela cheia e criação de story de texto ou foto.
(() => {
  const token = () => localStorage.getItem('authToken');
  const BACKGROUNDS = [['aurora', 'Aurora'], ['sunset', 'Pôr do sol'], ['ocean', 'Oceano'], ['forest', 'Floresta'], ['night', 'Noite'], ['candy', 'Doce']];
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  let me = null;

  async function api(path, options = {}) {
    const response = await fetch(`/api/stories${path}`, { ...options, headers: { Authorization: `Bearer ${token()}`,
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Não foi possível concluir a ação.');
    return data;
  }
  async function currentUser() {
    if (me) return me;
    const response = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token()}` } });
    me = (await response.json()).user; return me;
  }
  function avatar(user, size = 56) {
    const circle = make('span', 'st-avatar'); circle.style.setProperty('--size', `${size}px`);
    if (user.avatar) { const image = make('img'); image.src = user.avatar; image.alt = ''; circle.append(image); }
    else circle.textContent = (user.username || '?').slice(0, 1).toUpperCase();
    return circle;
  }
  // Fotos de celular chegam com vários MB (ou em HEIC): reduz para no máximo 1920 px e converte para JPEG antes de enviar.
  async function shrinkPhoto(file) {
    const MAX = 1920;
    let source = null; let cleanup = () => {};
    try { source = await createImageBitmap(file, { imageOrientation: 'from-image' }); cleanup = () => source.close?.(); }
    catch {
      const url = URL.createObjectURL(file);
      source = await new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = url; })
        .catch(() => null);
      cleanup = () => URL.revokeObjectURL(url);
    }
    if (!source) {
      if (['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && file.size <= 5 * 1024 * 1024) return file;
      throw new Error('Não foi possível abrir esta foto. Tente outra imagem (JPG, PNG ou WebP).');
    }
    try {
      const width = source.naturalWidth || source.width; const height = source.naturalHeight || source.height;
      const scale = Math.min(1, MAX / Math.max(width, height));
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d'); context.fillStyle = '#000'; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
      if (!blob) throw new Error('Não foi possível preparar a foto.');
      return new File([blob], 'story.jpg', { type: 'image/jpeg' });
    } finally { cleanup(); }
  }
  const ago = value => {
    const minutes = Math.max(1, Math.round((Date.now() - new Date(value)) / 60000));
    return minutes < 60 ? `há ${minutes} min` : `há ${Math.round(minutes / 60)} h`;
  };

  /* ---------- Visualizador ---------- */
  let viewer = null;
  function openViewer(groups, groupIndex, onClose) {
    closeViewer();
    let gi = groupIndex; let si = Math.max(0, groups[gi].stories.findIndex(story => !story.seen));
    let timer = null; let paused = false; let started = 0; let elapsed = 0; let duration = 5000; let objectUrl = null;
    viewer = make('div', 'st-viewer'); viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-modal', 'true'); viewer.setAttribute('aria-label', 'Stories');
    const frame = make('div', 'st-frame');
    const bars = make('div', 'st-bars');
    const head = make('div', 'st-head');
    const body = make('div', 'st-body');
    const foot = make('div', 'st-foot');
    const prev = make('button', 'st-nav st-prev'); prev.type = 'button'; prev.setAttribute('aria-label', 'Story anterior');
    const next = make('button', 'st-nav st-next'); next.type = 'button'; next.setAttribute('aria-label', 'Próximo story');
    const close = make('button', 'st-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fechar stories');
    frame.append(bars, head, body, prev, next, foot, close); viewer.append(frame); document.body.append(viewer);
    document.body.classList.add('st-open');

    const finish = () => { clearTimeout(timer); if (objectUrl) URL.revokeObjectURL(objectUrl); closeViewer(); onClose?.(); };
    const go = step => {
      clearTimeout(timer);
      si += step;
      if (si >= groups[gi].stories.length) { gi += 1; si = 0; }
      if (si < 0) { gi -= 1; si = gi >= 0 ? groups[gi].stories.length - 1 : 0; }
      if (gi < 0 || gi >= groups.length) { finish(); return; }
      show();
    };
    const schedule = () => { clearTimeout(timer); started = Date.now(); timer = setTimeout(() => go(1), duration - elapsed); };
    const setPaused = value => {
      paused = value; viewer.classList.toggle('paused', value);
      if (value) { clearTimeout(timer); elapsed += Date.now() - started; }
      else schedule();
    };

    async function show() {
      const group = groups[gi]; const story = group.stories[si];
      elapsed = 0; paused = false; viewer.classList.remove('paused');
      if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
      bars.replaceChildren(...group.stories.map((item, index) => {
        const bar = make('span', 'st-bar'); const fill = make('i');
        if (index < si) fill.style.width = '100%';
        if (index === si) { fill.className = 'st-running'; }
        bar.append(fill); return bar;
      }));
      head.replaceChildren(avatar(group.user, 36), make('strong', '', group.user.username), make('small', '', ago(story.createdAt)));
      body.replaceChildren(); body.className = `st-body st-bg-${story.background || 'aurora'}`;
      if (story.type === 'IMAGE') {
        body.classList.add('st-image');
        const image = make('img'); image.alt = story.content || `Story de ${group.user.username}`;
        body.append(image);
        try {
          const response = await fetch(`/api/stories/${encodeURIComponent(story.id)}/media`, { headers: { Authorization: `Bearer ${token()}` } });
          if (!response.ok) throw new Error();
          objectUrl = URL.createObjectURL(await response.blob()); image.src = objectUrl;
        } catch { image.replaceWith(make('p', 'st-text', 'Imagem indisponível.')); }
        if (story.content) body.append(make('p', 'st-caption', story.content));
      } else body.append(make('p', 'st-text', story.content));
      duration = story.type === 'IMAGE' ? 6500 : Math.min(9000, 4500 + story.content.length * 25);
      bars.querySelector('.st-running')?.style.setProperty('--duration', `${duration}ms`);
      foot.replaceChildren();
      const user = await currentUser();
      if (group.user.id === user.id) {
        const views = make('button', 'st-views', '👁 Quem viu'); views.type = 'button';
        views.addEventListener('click', async () => {
          setPaused(true);
          try {
            const { viewers } = await api(`/${encodeURIComponent(story.id)}/viewers`);
            const list = make('div', 'st-viewers');
            list.append(make('strong', '', viewers.length === 1 ? '1 pessoa viu' : `${viewers.length} pessoas viram`));
            for (const item of viewers) { const row = make('div', 'st-viewer-row'); row.append(avatar(item, 28), make('span', '', item.username)); list.append(row); }
            const back = make('button', '', 'Voltar'); back.type = 'button';
            back.addEventListener('click', () => { list.remove(); setPaused(false); });
            list.append(back); frame.append(list);
          } catch (error) { alert(error.message); setPaused(false); }
        });
        const remove = make('button', 'st-delete', 'Excluir'); remove.type = 'button';
        remove.addEventListener('click', async () => {
          setPaused(true);
          if (!confirm('Excluir este story?')) { setPaused(false); return; }
          try { await api(`/${encodeURIComponent(story.id)}`, { method: 'DELETE' }); group.stories.splice(si, 1);
            if (!group.stories.length) { groups.splice(gi, 1); si = 0; if (gi >= groups.length) { finish(); return; } } else if (si >= group.stories.length) si = group.stories.length - 1;
            show(); }
          catch (error) { alert(error.message); setPaused(false); }
        });
        foot.append(views, remove);
      } else {
        const form = make('form', 'st-reply');
        const input = make('input'); input.maxLength = 500; input.placeholder = `Responder ${group.user.username}…`; input.setAttribute('aria-label', 'Responder story');
        const send = make('button', '', 'Enviar'); send.type = 'submit';
        input.addEventListener('focus', () => setPaused(true));
        input.addEventListener('blur', () => { if (!input.value.trim()) setPaused(false); });
        form.addEventListener('submit', async event => {
          event.preventDefault();
          const content = input.value.trim(); if (!content) return;
          send.disabled = true;
          try {
            const result = await api(`/${encodeURIComponent(story.id)}/reply`, { method: 'POST', body: JSON.stringify({ content }) });
            input.value = ''; input.placeholder = result.sent === 'direct' ? 'Resposta enviada no privado ✓' : 'Resposta enviada ✓';
            input.blur(); setPaused(false);
          } catch (error) { alert(error.message); }
          finally { send.disabled = false; }
        });
        form.append(input, send); foot.append(form);
        if (!story.seen) { story.seen = true; api(`/${encodeURIComponent(story.id)}/view`, { method: 'POST' }).catch(() => {}); }
      }
      schedule();
    }
    prev.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));
    close.addEventListener('click', finish);
    body.addEventListener('pointerdown', () => setPaused(true));
    body.addEventListener('pointerup', () => setPaused(false));
    viewer.addEventListener('keydown', event => {
      if (event.target.matches('input')) return;
      if (event.key === 'Escape') finish(); if (event.key === 'ArrowRight') go(1); if (event.key === 'ArrowLeft') go(-1);
    });
    viewer.tabIndex = -1; viewer.focus();
    show();
  }
  function closeViewer() { viewer?.remove(); viewer = null; document.body.classList.remove('st-open'); }

  /* ---------- Criar story ---------- */
  let composer = null;
  function openComposer(onDone) {
    composer?.remove();
    composer = make('dialog', 'st-composer'); composer.setAttribute('aria-labelledby', 'st-composer-title');
    const head = make('div', 'st-composer-head'); const title = make('h2', '', 'Novo story'); title.id = 'st-composer-title';
    const close = make('button', 'st-close-inline', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fechar');
    close.addEventListener('click', () => composer.close()); head.append(title, close);
    const tabs = make('div', 'st-tabs');
    const textTab = make('button', 'active', 'Texto'); textTab.type = 'button';
    const photoTab = make('button', '', 'Foto'); photoTab.type = 'button';
    tabs.append(textTab, photoTab);
    let background = 'aurora'; let file = null; let mode = 'TEXT';
    const preview = make('div', 'st-preview st-bg-aurora');
    const text = make('textarea'); text.maxLength = 300; text.rows = 4; text.placeholder = 'Escreva algo para seus seguidores…'; text.setAttribute('aria-label', 'Texto do story');
    preview.append(text);
    const picker = make('div', 'st-bg-picker');
    for (const [id, label] of BACKGROUNDS) {
      const button = make('button', `st-bg-${id}${id === background ? ' active' : ''}`); button.type = 'button'; button.setAttribute('aria-label', `Fundo ${label}`); button.title = label;
      button.addEventListener('click', () => { background = id; preview.className = `st-preview st-bg-${id}`; picker.querySelectorAll('button').forEach(item => item.classList.toggle('active', item === button)); });
      picker.append(button);
    }
    const photo = make('div', 'st-photo hidden');
    const input = make('input'); input.type = 'file'; input.accept = 'image/*'; input.setAttribute('aria-label', 'Escolher foto');
    const image = make('img'); image.alt = 'Prévia da foto'; image.hidden = true;
    const caption = make('input'); caption.maxLength = 300; caption.placeholder = 'Legenda (opcional)'; caption.setAttribute('aria-label', 'Legenda');
    input.addEventListener('change', () => { file = input.files[0] || null; if (file) { image.src = URL.createObjectURL(file); image.hidden = false; } });
    photo.append(input, image, caption);
    const status = make('p', 'st-status'); status.setAttribute('role', 'status');
    const publish = make('button', 'st-publish', 'Publicar por 24 horas'); publish.type = 'button';
    textTab.addEventListener('click', () => { mode = 'TEXT'; textTab.classList.add('active'); photoTab.classList.remove('active'); preview.classList.remove('hidden'); picker.classList.remove('hidden'); photo.classList.add('hidden'); });
    photoTab.addEventListener('click', () => { mode = 'IMAGE'; photoTab.classList.add('active'); textTab.classList.remove('active'); preview.classList.add('hidden'); picker.classList.add('hidden'); photo.classList.remove('hidden'); });
    publish.addEventListener('click', async () => {
      publish.disabled = true; status.textContent = 'Publicando…'; let created = null;
      try {
        if (mode === 'TEXT') {
          if (!text.value.trim()) throw new Error('Escreva algo para o story.');
          created = (await api('', { method: 'POST', body: JSON.stringify({ content: text.value.trim(), background }) })).story;
        } else {
          if (!file) throw new Error('Escolha uma foto.');
          status.textContent = 'Preparando a foto…';
          const photoFile = await shrinkPhoto(file);
          status.textContent = 'Publicando…';
          const form = new FormData(); form.append('content', caption.value.trim()); form.append('file', photoFile, photoFile.name || 'story.jpg');
          created = (await api('/image', { method: 'POST', body: form })).story;
        }
        composer.close(); onDone?.(created);
      } catch (error) { status.textContent = error.message; publish.disabled = false; }
    });
    composer.append(head, tabs, preview, picker, photo, status, publish);
    composer.addEventListener('close', () => composer?.remove());
    document.body.append(composer); composer.showModal(); text.focus();
  }

  /* ---------- Fileira de stories ---------- */
  async function renderRow(container, preset = null) {
    let data = preset;
    if (!data) {
      try { [data] = await Promise.all([api('/feed'), currentUser().catch(() => null)]); } catch { container.hidden = true; return; }
    }
    const user = await currentUser().catch(() => null);
    container.hidden = false; container.replaceChildren();
    // Story recém-publicado entra na fileira na hora, sem esperar outra busca no servidor.
    const refresh = story => {
      if (!story || !user) { renderRow(container); return; }
      const groups = data.groups.slice(); let own = groups.find(group => group.user.id === user.id);
      if (!own) { own = { user: { id: user.id, username: user.username, avatar: user.avatar }, stories: [], allSeen: true }; groups.unshift(own); }
      own.stories = [...own.stories, { ...story, seen: true }];
      renderRow(container, { ...data, groups, mine: true });
    };
    const ownIndex = data.groups.findIndex(group => group.user.id === user?.id);
    // Primeiro item: o seu story (abre o seu) ou o botão de criar.
    const own = make('div', `st-own${ownIndex >= 0 ? ' has-story' : ''}`);
    const open = make('button', 'st-item st-add'); open.type = 'button';
    open.setAttribute('aria-label', ownIndex >= 0 ? 'Ver seu story' : 'Criar story');
    const picture = avatar(user || { username: '+' });
    if (ownIndex < 0) picture.append(make('b', 'st-plus', '+'));
    open.append(picture, make('small', '', 'Seu story'));
    open.addEventListener('click', () => ownIndex >= 0 ? openViewer(data.groups, ownIndex, refresh) : openComposer(refresh));
    own.append(open);
    if (ownIndex >= 0) {
      const extra = make('button', 'st-new', '+'); extra.type = 'button'; extra.setAttribute('aria-label', 'Adicionar outro story');
      extra.addEventListener('click', () => openComposer(refresh));
      own.append(extra);
    }
    container.append(own);
    data.groups.forEach((group, index) => {
      if (index === ownIndex) return;
      const item = make('button', `st-item${group.allSeen ? ' seen' : ''}`); item.type = 'button';
      item.setAttribute('aria-label', `Stories de ${group.user.username}${group.allSeen ? '' : ', novo'}`);
      item.append(avatar(group.user), make('small', '', group.user.username));
      item.addEventListener('click', () => openViewer(data.groups, index, refresh));
      container.append(item);
    });
  }

  // Abre os stories de uma pessoa (usado no perfil).
  async function openUser(user) {
    const { stories } = await api(`/users/${encodeURIComponent(user.id)}`);
    if (!stories.length) return false;
    openViewer([{ user, stories }], 0);
    return true;
  }

  window.PurpStories = { renderRow, openUser, openComposer };
})();
