// Separadores de dia nas conversas ("Hoje", "Ontem", "Quarta-feira", "3 de dezembro de 2026"),
// como no Chat-Ruvolo. Funciona sozinho: observa a lista e põe um separador antes da primeira
// mensagem de cada dia. Cada mensagem precisa ter data-created-at (data ISO).
const WEEK = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const dayKey = date => startOfDay(date).getTime();

export function dayLabel(date) {
  const diff = Math.round((startOfDay(new Date()) - startOfDay(date)) / 864e5);
  if (diff <= 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  if (diff < 7) return WEEK[date.getDay()];
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function separator(key) {
  const element = document.createElement('div');
  element.className = 'day-sep';
  element.dataset.day = String(key);
  element.setAttribute('role', 'separator');
  const label = document.createElement('span');
  label.textContent = dayLabel(new Date(key));
  element.append(label);
  return element;
}

export function watchDaySeparators(container, itemSelector) {
  if (!container || container.dataset.daySeparators) return;
  container.dataset.daySeparators = 'on';
  let scheduled = false;
  const isItem = node => node instanceof Element && node.matches(itemSelector);

  // Mexe só no que mudou, para não atrapalhar a rolagem ao carregar mensagens antigas.
  function update() {
    scheduled = false;
    observer.disconnect();
    let last = null;
    for (const child of [...container.children]) {
      if (child.classList.contains('day-sep')) {
        let next = child.nextElementSibling;
        while (next && !isItem(next) && !next.classList.contains('day-sep')) next = next.nextElementSibling;
        if (!next || !isItem(next)) child.remove();
        continue;
      }
      if (!isItem(child)) continue;
      const date = new Date(child.dataset.createdAt || '');
      if (Number.isNaN(date.getTime())) continue;
      const key = dayKey(date);
      const previous = child.previousElementSibling;
      const previousSep = previous?.classList.contains('day-sep') ? previous : null;
      if (key !== last) {
        if (previousSep?.dataset.day !== String(key)) { previousSep?.remove(); child.before(separator(key)); }
        last = key;
      } else previousSep?.remove();
    }
    observer.observe(container, { childList: true });
  }
  const schedule = () => { if (!scheduled) { scheduled = true; queueMicrotask(update); } };
  const observer = new MutationObserver(schedule);
  observer.observe(container, { childList: true });
  schedule();
  // "Hoje" vira "Ontem" depois da meia-noite.
  setInterval(() => {
    for (const element of container.querySelectorAll(':scope > .day-sep')) {
      const label = dayLabel(new Date(Number(element.dataset.day)));
      if (element.firstElementChild.textContent !== label) element.firstElementChild.textContent = label;
    }
  }, 60000);
}
