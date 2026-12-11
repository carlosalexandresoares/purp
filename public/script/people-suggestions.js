// "Pessoas para seguir": amigos de quem você segue e gente das suas comunidades.
(() => {
  const token = () => localStorage.getItem('authToken');
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

  async function render(container) {
    if (!container || !token()) return;
    try {
      const response = await fetch('/api/people/suggestions', { headers: { Authorization: `Bearer ${token()}` } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      container.replaceChildren(make('h2', '', 'Pessoas para seguir'));
      if (!data.suggestions.length) { container.append(make('p', 'ps-empty', 'Participe de comunidades para receber sugestões.')); return; }
      for (const person of data.suggestions.slice(0, 6)) {
        const row = make('div', 'ps-row');
        const link = make('a', 'ps-person'); link.href = `/perfil.html?id=${encodeURIComponent(person.id)}`;
        const picture = make('span', 'ps-avatar');
        if (person.avatar) { const image = make('img'); image.src = person.avatar; image.alt = ''; picture.append(image); }
        else picture.textContent = person.username.slice(0, 1).toUpperCase();
        const info = make('span', 'ps-info'); info.append(make('strong', '', person.username), make('small', '', person.reason || `Nível ${person.level}`));
        link.append(picture, info);
        const follow = make('button', 'ps-follow', 'Seguir'); follow.type = 'button';
        follow.addEventListener('click', async () => {
          follow.disabled = true;
          try {
            const result = await fetch(`/api/users/${encodeURIComponent(person.id)}/follow`, { method: 'POST', headers: { Authorization: `Bearer ${token()}` } });
            if (!result.ok) throw new Error((await result.json().catch(() => ({}))).message || 'Não foi possível seguir.');
            follow.textContent = 'Seguindo ✓';
          } catch (error) { follow.disabled = false; follow.title = error.message; }
        });
        row.append(link, follow); container.append(row);
      }
    } catch { container.hidden = true; }
  }
  window.PurpPeopleSuggestions = { render };
})();
