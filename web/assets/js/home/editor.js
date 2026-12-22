// Turns the four static listings into editable files behind one set of tabs.
import { files } from './execute.js';

const token = /(\/\/.*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(const|let|if|else|return|null|undefined|true|false|for|while|function|new)\b|\b(\d+(?:\.\d+)?)\b/g;
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function highlight(source) {
  let html = '';
  let from = 0;
  for (const match of source.matchAll(token)) {
    const kind = ['com', 'str', 'key', 'num'][match.slice(1).findIndex(Boolean)];
    html += escape(source.slice(from, match.index)) + `<span class="${kind}">${escape(match[0])}</span>`;
    from = match.index + match[0].length;
  }
  return html + escape(source.slice(from)) + '\n';
}

export function createEditor(sources, { onRun }) {
  const keys = Object.keys(files);
  const tabs = keys.map(key => document.querySelector('#tab-' + key));
  const areas = {};

  for (const key of keys) {
    const pane = document.querySelector('#file-' + key);
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', 'tab-' + key);
    const listing = pane.querySelector('pre');
    listing.removeAttribute('tabindex');
    listing.setAttribute('aria-hidden', 'true');
    const area = areas[key] = document.createElement('textarea');
    Object.assign(area, { value: sources[key], wrap: 'off', spellcheck: false, autocapitalize: 'off', autocomplete: 'off' });
    area.setAttribute('aria-label', files[key]);
    const gutter = document.createElement('div');
    gutter.className = 'gutter';
    gutter.setAttribute('aria-hidden', 'true');
    const paint = () => {
      listing.innerHTML = highlight(area.value);
      gutter.textContent = area.value.split('\n').map((_, i) => i + 1).join('\n');
      pane.classList.toggle('edited', area.value !== sources[key]);
    };
    const follow = () => {
      listing.scrollTo(area.scrollLeft, area.scrollTop);
      gutter.scrollTop = area.scrollTop;
    };
    area.addEventListener('input', () => { paint(); follow(); });
    area.addEventListener('scroll', follow);
    area.addEventListener('keydown', event => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); onRun(); }
    });
    area.paint = paint;
    pane.querySelector('.code').append(gutter, area);
    pane.querySelector('a').addEventListener('click', event => {
      const url = URL.createObjectURL(new Blob([area.value], { type: 'text/plain' }));
      event.currentTarget.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    paint();
  }

  function open(key, focus) {
    keys.forEach((name, i) => {
      const chosen = name === key;
      tabs[i].setAttribute('aria-selected', chosen);
      tabs[i].tabIndex = chosen ? 0 : -1;
      document.querySelector('#file-' + name).hidden = !chosen;
      if (chosen && focus) tabs[i].focus();
    });
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => open(keys[i]));
    tab.addEventListener('keydown', event => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      open(keys[(i + step + keys.length) % keys.length], true);
    });
  });
  const tablist = document.querySelector('.tabs');
  const stacked = matchMedia('(min-width: 62.01rem)');
  const orient = () => tablist.setAttribute('aria-orientation', stacked.matches ? 'vertical' : 'horizontal');
  orient();
  stacked.addEventListener('change', orient);
  tablist.hidden = false;
  open('generator');

  return {
    open,
    get: () => Object.fromEntries(keys.map(key => [key, areas[key].value])),
    set(values, previous) {
      for (const [key, value] of Object.entries(values)) {
        if (areas[key].value === value || (previous && areas[key].value !== previous[key])) continue;
        areas[key].value = value;
        areas[key].paint();
      }
    }
  };
}
