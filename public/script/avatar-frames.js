// Molduras de avatar. As de imagem ficam em /image/frames/<token>.svg (geradas por
// scripts/generate-avatar-frames.js) e são desenhadas por cima do avatar, 1,5625× maior.
(() => {
  const images = new Set(['lilac-ring', 'sakura', 'starlight', 'cute-skulls', 'cat-hood', 'crimson-clouds', 'gothic-bats',
    'neon-pulse', 'galaxy-orbit', 'dancing-skulls', 'moon-crows', 'ghost-cat', 'violet-flames', 'sakura-storm', 'energy-portal']);
  const animated = new Set(['neon-pulse', 'galaxy-orbit', 'dancing-skulls', 'moon-crows', 'ghost-cat', 'violet-flames',
    'sakura-storm', 'energy-portal']);
  const cssFrames = new Set(['amethyst', 'ember']); // molduras antigas, só contorno em CSS

  const url = token => (images.has(token) ? `/image/frames/${token}.svg` : '');

  // wrap: elemento com position:relative que contém o avatar (classe .avatar-frame-wrap).
  // avatar: o elemento redondo do avatar, que recebe as classes das molduras em CSS.
  function apply(wrap, avatar, token) {
    wrap.querySelector(':scope > .avatar-frame')?.remove();
    wrap.classList.remove('has-frame');
    for (const name of cssFrames) avatar.classList.remove(`frame-${name}`);
    if (cssFrames.has(token)) { avatar.classList.add(`frame-${token}`); return; }
    if (!images.has(token)) return;
    const image = document.createElement('img');
    image.className = 'avatar-frame';
    image.src = url(token);
    image.alt = '';
    image.decoding = 'async';
    image.setAttribute('aria-hidden', 'true');
    wrap.classList.add('has-frame');
    wrap.append(image);
  }

  // Envolve um avatar pequeno (mensagens, listas) num contêiner e aplica a moldura. Devolve o contêiner.
  function frameAvatar(avatar, token) {
    if (!avatar || !(images.has(token) || cssFrames.has(token))) return avatar;
    let wrap = avatar.parentElement?.classList.contains('pt-frame-wrap') ? avatar.parentElement : null;
    if (!wrap) {
      wrap = document.createElement('span'); wrap.className = 'pt-frame-wrap';
      if (avatar.parentNode) avatar.replaceWith(wrap);
      wrap.append(avatar);
    }
    apply(wrap, avatar, token);
    return wrap;
  }

  window.PurpFrames = { apply, frameAvatar, url, isAnimated: token => animated.has(token), has: token => images.has(token) || cssFrames.has(token) };
})();
